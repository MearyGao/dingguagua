"""Workflow REST API. HTTP validation stays here, orchestration stays in infra.workflows."""
# Existing repository routers expose untyped repo dictionaries. Keep strict checking for the
# domain and allow those adapter returns here until typed response models are introduced.
# mypy: disable-error-code=no-any-return

from __future__ import annotations

import mimetypes
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from octop.api.common.content_disposition import content_disposition
from octop.api.common.upload_limit import read_upload_capped
from octop.api.deps import get_server, require_any_permission, require_permission
from octop.infra.db.repos.workflows import LOCAL_ENGINE
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.users.permissions import user_has_permission
from octop.infra.utils.ulid import new_ulid as make_ulid
from octop.infra.workflows.execution import authorized_tools
from octop.infra.workflows.service import (
    accept_run,
    active_group_ids,
    check_pending_run,
    event_request_id,
    parse_graph,
    publish,
    require_definition,
    require_run,
    require_task,
    submit_decision,
)
from octop.infra.workflows.validation import validate_graph

router = APIRouter(prefix="/workflows", tags=["workflows"])


class DefinitionBody(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = ""
    category: str = "业务流程"
    graph: dict[str, Any] | None = None
    revision: int | None = None


class StateBody(BaseModel):
    enabled: bool | None = None
    archived: bool | None = None


class PublishBody(BaseModel):
    revision: int
    note: str = ""


class RunBody(BaseModel):
    request_id: str = Field(min_length=1, max_length=120)
    input: dict[str, Any] = Field(default_factory=dict)
    is_test: bool = False
    revision: int | None = None


class EventBody(BaseModel):
    source: str = Field(min_length=1, max_length=120)
    event_id: str = Field(min_length=1, max_length=200)
    input: dict[str, Any] = Field(default_factory=dict)


class TaskBody(BaseModel):
    request_id: str = Field(min_length=1, max_length=120)
    action: str
    comment: str = ""
    data: dict[str, Any] = Field(default_factory=dict)
    document_version: int | None = None


def _route_permission(permission: str) -> Any:
    return Depends(require_permission(permission))


def _wake_worker(server: Any) -> None:
    runtime = server.app_runtime
    if runtime is not None and runtime.workflow_worker is not None:
        runtime.workflow_worker.wake()


@router.get("/resources", summary="List workflow resources")
async def resources(
    user: Any = _route_permission("workflow_edit"), server: Any = Depends(get_server)
) -> dict[str, Any]:
    runtime = server.app_runtime
    agents: list[dict[str, Any]] = []
    if runtime is not None:
        for row in runtime.agent_registry.list_agents(user.id):
            agents.append(
                {
                    "agent_id": str(row.agent_id),
                    "name": str(row.name),
                    "running": runtime.agent_registry.is_loaded(row.agent_id),
                }
            )
    users = [
        {"user_id": int(row.id), "username": row.username, "display_name": row.display_name}
        for row in server.services.user_repo.list()
    ]
    groups = [
        {"group_id": row.user_group_id, "name": row.name}
        for row in server.services.repos.user_group_repo.list_all()
    ]
    servers: list[dict[str, str]] = []
    if runtime is not None:
        for name in runtime.agent_registry.connector_service.list_active_mcp_server_names(user.id):
            servers.append({"name": name, "label": name})
    return {"agents": agents, "users": users, "groups": groups, "tools": [], "servers": servers}


@router.get("/resources/tools", summary="List tools for a workflow node")
async def resource_tools(
    agent_id: str,
    server_name: str,
    user: Any = _route_permission("workflow_edit"),
    server: Any = Depends(get_server),
) -> list[dict[str, Any]]:
    tools = await authorized_tools(server, agent_id, server_name, user)
    return [
        {
            "agent_id": agent_id,
            "server_name": server_name,
            "name": str(getattr(item, "name", "")),
            "description": str(getattr(item, "description", "")),
            "input_schema": schema
            if isinstance(schema := getattr(item, "args_schema", None), dict)
            else getattr(schema, "model_json_schema", lambda: {})(),
            "read_only": (getattr(item, "metadata", None) or {}).get("readOnlyHint") is True,
        }
        for item in tools
    ]


@router.get("", summary="List workflows")
async def list_workflows(
    user: Any = Depends(
        require_any_permission("workflows", "workflow_edit", "workflow_publish", "workflow_run")
    ),
    server: Any = Depends(get_server),
) -> list[dict[str, Any]]:
    return server.services.workflow_repo.list_definitions(None if user.is_admin else user.id)


@router.post("", status_code=201, summary="Create workflow")
async def create_workflow(
    body: DefinitionBody,
    user: Any = _route_permission("workflow_edit"),
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    graph = parse_graph(body.graph or {}).model_dump(mode="json")
    return server.services.workflow_repo.create_definition(
        workflow_id=make_ulid(),
        owner_id=user.id,
        name=body.name.strip(),
        description=body.description.strip(),
        category=body.category.strip(),
        graph=graph,
    )


@router.get("/runs", summary="List workflow runs")
async def list_runs(
    workflow_id: str | None = None,
    status: str | None = None,
    q: str = "",
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: Any = Depends(require_any_permission("workflow_run", "workflow_operate")),
    server: Any = Depends(get_server),
) -> list[dict[str, Any]]:
    return server.services.workflow_repo.list_runs(
        None if user.is_admin or user_has_permission(user, "workflow_operate") else user.id,
        workflow_id=workflow_id,
        status=status,
        q=q,
        limit=limit,
        offset=offset,
    )


@router.get("/tasks", summary="List workflow tasks")
async def list_tasks(
    status: str = Query("pending", pattern="^(pending|processed)$"),
    user: Any = _route_permission("workflow_tasks"),
    server: Any = Depends(get_server),
) -> list[dict[str, Any]]:
    groups = active_group_ids(server.services, user.id)
    return server.services.workflow_repo.list_tasks(
        user_id=None if user.is_admin else user.id, group_ids=groups, status=status
    )


@router.post("/files", summary="Upload workflow file")
async def upload_workflow_file(
    file: UploadFile = File(...),
    workflow_id: str | None = None,
    run_id: str | None = None,
    user: Any = _route_permission("workflow_run"),
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    data = await read_upload_capped(file, max_bytes=int(server.services.config.max_upload_bytes))
    file_id = make_ulid()
    filename = Path(file.filename or "upload.bin").name
    server.services.control_file_repo.replace_tree(
        "workflow", f"{user.id}:{file_id}", [(filename, data)]
    )
    return {
        "file_id": file_id,
        "name": filename,
        "size": len(data),
        "content_type": file.content_type
        or mimetypes.guess_type(filename)[0]
        or "application/octet-stream",
    }


@router.get("/files/{file_id}", summary="Download workflow file")
async def download_workflow_file(
    file_id: str, user: Any = _route_permission("workflow_run"), server: Any = Depends(get_server)
) -> Response:
    repo = server.services.control_file_repo
    files = repo.list_files("workflow", f"{user.id}:{file_id}")
    if not files:
        owner = str(user.id)
        for path in repo.paths("workflow", owner):
            if path.startswith(f"files/{file_id}/"):
                data = repo.get("workflow", owner, path)
                if data is not None:
                    files.append((path, data))
                break
    if files:
        path, data = files[0]
        return Response(
            data,
            media_type=mimetypes.guess_type(path)[0] or "application/octet-stream",
            headers={"Content-Disposition": content_disposition(Path(path).name)},
        )
    raise OctopError(ErrorCode.NOT_FOUND, "workflow file not found")


@router.get("/{workflow_id}", summary="Get workflow")
async def get_workflow(
    workflow_id: str,
    user: Any = Depends(
        require_any_permission("workflows", "workflow_edit", "workflow_publish", "workflow_run")
    ),
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    return require_definition(server.services, workflow_id, user)


@router.put("/{workflow_id}", summary="Save workflow draft")
async def save_workflow(
    workflow_id: str,
    body: DefinitionBody,
    user: Any = _route_permission("workflow_edit"),
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    row = require_definition(server.services, workflow_id, user)
    graph = parse_graph(body.graph if body.graph is not None else row["graph"]).model_dump(
        mode="json"
    )
    if body.revision is None:
        raise OctopError(ErrorCode.WORKFLOW_CONFLICT, "revision is required")
    try:
        return server.services.workflow_repo.save_definition(
            workflow_id,
            revision=body.revision,
            name=body.name.strip(),
            description=body.description.strip(),
            category=body.category.strip(),
            graph=graph,
        )
    except ValueError as exc:
        if str(exc) == "conflict":
            raise OctopError(ErrorCode.WORKFLOW_CONFLICT, "workflow revision conflict") from exc
        raise


@router.patch("/{workflow_id}", summary="Enable or archive workflow")
async def patch_workflow(
    workflow_id: str,
    body: StateBody,
    user: Any = _route_permission("workflow_edit"),
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    require_definition(server.services, workflow_id, user)
    return server.services.workflow_repo.set_definition_state(
        workflow_id, enabled=body.enabled, archived=body.archived
    )


@router.delete("/{workflow_id}", summary="Delete workflow draft")
async def delete_workflow(
    workflow_id: str,
    user: Any = _route_permission("workflow_edit"),
    server: Any = Depends(get_server),
) -> dict[str, bool]:
    require_definition(server.services, workflow_id, user)
    try:
        server.services.workflow_repo.delete_definition(workflow_id)
    except ValueError as exc:
        raise OctopError(
            ErrorCode.WORKFLOW_CONFLICT, "workflow is referenced and cannot be deleted"
        ) from exc
    return {"deleted": True}


@router.post("/{workflow_id}/validate", summary="Validate workflow graph")
async def validate_workflow(
    workflow_id: str,
    body: dict[str, Any] | None = None,
    user: Any = _route_permission("workflow_edit"),
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    row = require_definition(server.services, workflow_id, user)
    graph = parse_graph((body or {}).get("graph") or row["graph"])
    result = validate_graph(graph)
    return result.model_dump(mode="json")


@router.post("/{workflow_id}/publish", summary="Publish workflow version")
async def publish_workflow(
    workflow_id: str,
    body: PublishBody,
    user: Any = _route_permission("workflow_publish"),
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    return publish(server.services, user, workflow_id, body.revision, body.note)


@router.get("/{workflow_id}/versions", summary="List workflow versions")
async def versions(
    workflow_id: str,
    user: Any = Depends(require_any_permission("workflows", "workflow_edit", "workflow_publish")),
    server: Any = Depends(get_server),
) -> list[dict[str, Any]]:
    require_definition(server.services, workflow_id, user)
    return server.services.workflow_repo.list_versions(workflow_id)


@router.post("/{workflow_id}/copy", summary="Copy workflow")
async def copy_workflow(
    workflow_id: str,
    body: dict[str, Any] | None = None,
    user: Any = _route_permission("workflow_edit"),
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    row = require_definition(server.services, workflow_id, user)
    return server.services.workflow_repo.create_definition(
        workflow_id=make_ulid(),
        owner_id=user.id,
        name=str((body or {}).get("name") or row["name"] + "（副本）"),
        description=row["description"],
        category=row["category"],
        graph=row["graph"],
    )


@router.post("/{workflow_id}/runs", status_code=201, summary="Start workflow run")
async def start_workflow(
    workflow_id: str,
    body: RunBody,
    user: Any = _route_permission("workflow_run"),
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    run = accept_run(
        server.services,
        user,
        workflow_id,
        request_id=body.request_id,
        inputs=body.input,
        is_test=body.is_test,
        revision=body.revision,
    )
    _wake_worker(server)
    return run


@router.get("/runs/{run_id}", summary="Get workflow run")
async def get_run(
    run_id: str,
    user: Any = Depends(require_any_permission("workflow_run", "workflow_operate")),
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    row = require_run(server.services, run_id, user)
    row["node_runs"] = server.services.workflow_repo.list_node_runs(run_id)
    row["tasks"] = server.services.workflow_repo.list_run_tasks(run_id)
    row["timeline"] = server.services.workflow_repo.list_events(run_id)
    return row


@router.post("/runs/{run_id}/cancel", summary="Cancel workflow run")
async def cancel_run(
    run_id: str,
    user: Any = _route_permission("workflow_operate"),
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    row = require_run(server.services, run_id, user)
    if row["engine_definition_id"] != LOCAL_ENGINE:
        raise OctopError(
            ErrorCode.WORKFLOW_CONFIG_INVALID, "Historical run belongs to the former engine"
        )
    repo = server.services.workflow_repo
    if row["status"] in {"queued", "running", "waiting", "failed"}:
        repo.update_run(run_id, expected_status=row["status"], status="cancelling")
        _wake_worker(server)
    return repo.get_run(run_id) or row


@router.post("/runs/{run_id}/retry", summary="Retry a failed workflow node")
async def retry_run(
    run_id: str,
    user: Any = _route_permission("workflow_operate"),
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    row = require_run(server.services, run_id, user)
    if row["engine_definition_id"] != LOCAL_ENGINE or row["status"] != "failed":
        raise OctopError(ErrorCode.WORKFLOW_CONFLICT, "Only failed local runs can be retried")
    if row["error"] == ErrorCode.WORKFLOW_RESULT_UNKNOWN.value:
        raise OctopError(
            ErrorCode.WORKFLOW_RESULT_UNKNOWN, "The write outcome requires manual verification"
        )
    repo = server.services.workflow_repo
    if not repo.update_run(
        run_id, expected_status="failed", status="queued", error=None, finished_at=None
    ):
        raise OctopError(ErrorCode.WORKFLOW_CONFLICT, "Run state changed")
    _wake_worker(server)
    return repo.get_run(run_id) or row


@router.post("/tasks/{task_id}/claim", summary="Claim workflow task")
async def claim_task(
    task_id: str, user: Any = _route_permission("workflow_tasks"), server: Any = Depends(get_server)
) -> dict[str, Any]:
    task = require_task(server.services, task_id, user)
    check_pending_run(server.services, task)
    try:
        return server.services.workflow_repo.claim_task(task_id, user_id=user.id)
    except ValueError as exc:
        raise OctopError(ErrorCode.WORKFLOW_TASK_INVALID, "Task cannot be claimed") from exc


@router.post("/tasks/{task_id}/complete", summary="Complete workflow task")
async def complete_task(
    task_id: str,
    body: TaskBody,
    user: Any = _route_permission("workflow_tasks"),
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    result = submit_decision(
        server.services,
        task_id,
        user,
        request_id=body.request_id,
        action=body.action,
        comment=body.comment,
        data=body.data,
        document_version=body.document_version,
    )
    _wake_worker(server)
    return result


@router.post("/{workflow_id}/events", status_code=201, summary="Start workflow from business event")
async def event_run(
    workflow_id: str,
    body: EventBody,
    user: Any = _route_permission("workflow_run"),
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    return await start_workflow(
        workflow_id,
        RunBody(
            request_id=event_request_id(body.source, body.event_id), input=body.input, is_test=False
        ),
        user,
        server,
    )
