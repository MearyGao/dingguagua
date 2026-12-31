"""Workflow publication, run acceptance and task authorization."""

from __future__ import annotations

import hashlib
from datetime import date
from typing import TYPE_CHECKING, Any

from pydantic import ValidationError

from octop.infra.db.repos.workflows import LOCAL_ENGINE, WorkflowRow
from octop.infra.db.services import SharedServices
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.users.identity import User
from octop.infra.users.permissions import user_has_permission
from octop.infra.utils.ulid import new_ulid
from octop.infra.workflows.models import FieldDefinition, StartConfig, TaskConfig, WorkflowGraph
from octop.infra.workflows.validation import validate_graph
from octop.infra.workflows.variables import json_equal

if TYPE_CHECKING:
    from octop.infra.users.manager import UserManager


def parse_graph(value: Any) -> WorkflowGraph:
    try:
        return WorkflowGraph.model_validate(value)
    except ValidationError as exc:
        raise OctopError(ErrorCode.WORKFLOW_GRAPH_INVALID, "Invalid workflow graph") from exc


def require_definition(services: SharedServices, workflow_id: str, user: User) -> WorkflowRow:
    row = services.workflow_repo.get_definition(workflow_id)
    if row is None or (not user.is_admin and row["owner_id"] != user.id):
        raise OctopError(ErrorCode.NOT_FOUND, "Workflow not found")
    return row


def validate_or_raise(graph: WorkflowGraph) -> None:
    result = validate_graph(graph)
    if not result.valid:
        raise OctopError(
            ErrorCode.WORKFLOW_GRAPH_INVALID,
            "Workflow graph validation failed",
            details={"issues": [item.model_dump(mode="json") for item in result.issues]},
        )


def publish(
    services: SharedServices, user: User, workflow_id: str, revision: int, note: str
) -> WorkflowRow:
    row = require_definition(services, workflow_id, user)
    if row["revision"] != revision or row["archived"]:
        raise OctopError(ErrorCode.WORKFLOW_CONFLICT, "Draft changed or was archived")
    graph = parse_graph(row["graph"])
    validate_or_raise(graph)
    try:
        return services.workflow_repo.publish_version(
            version_id=new_ulid(),
            workflow_id=workflow_id,
            revision=revision,
            graph=graph.model_dump(mode="json"),
            note=note,
            published_by=user.id,
            engine_definition_id=LOCAL_ENGINE,
            engine_deployment_id="",
        )
    except ValueError as exc:
        raise OctopError(ErrorCode.WORKFLOW_CONFLICT, "Publication conflict") from exc


def _valid_field(field: FieldDefinition, value: Any) -> bool:
    if field.type == "file":
        return isinstance(value, dict) and isinstance(value.get("file_id"), str)
    if field.type == "number":
        return type(value) in {int, float}
    if not isinstance(value, str):
        return False
    if field.type == "date":
        try:
            return date.fromisoformat(value).isoformat() == value
        except ValueError:
            return False
    if field.type == "select":
        return any(
            value == (option.get("value") if isinstance(option, dict) else option)
            for option in field.options
        )
    return True


def validate_fields(
    fields: list[FieldDefinition], values: dict[str, Any], *, strict: bool = False
) -> dict[str, Any]:
    if strict and values.keys() - {field.name for field in fields}:
        raise OctopError(ErrorCode.WORKFLOW_CONFIG_INVALID, "Unknown task form fields")
    result = dict(values)
    for field in fields:
        value = result.get(field.name, field.default)
        if value is None or value == "":
            if field.required:
                raise OctopError(
                    ErrorCode.WORKFLOW_CONFIG_INVALID,
                    "Missing workflow form field",
                    details={"field": field.name},
                )
        elif not _valid_field(field, value):
            raise OctopError(
                ErrorCode.WORKFLOW_CONFIG_INVALID,
                "Invalid workflow form value",
                details={"field": field.name},
            )
        if value is not None:
            result[field.name] = value
    return result


def accept_run(
    services: SharedServices,
    user: User,
    workflow_id: str,
    *,
    request_id: str,
    inputs: dict[str, Any],
    is_test: bool,
    revision: int | None,
) -> WorkflowRow:
    definition = require_definition(services, workflow_id, user)
    repo = services.workflow_repo
    if is_test and not user_has_permission(user, "workflow_edit"):
        raise OctopError(ErrorCode.FORBIDDEN, "Editing permission is needed to test a draft")
    previous = repo.find_run_request(workflow_id, user.id, request_id)
    if previous:
        graph = parse_graph(previous["graph"])
        start = next(node for node in graph.nodes if node.type == "start")
        values = validate_fields(StartConfig.model_validate(start.config).fields, inputs)
        if (
            previous["is_test"] != is_test
            or not json_equal(previous["input"], values)
            or (is_test and revision is not None and revision != previous["version"])
        ):
            raise OctopError(
                ErrorCode.WORKFLOW_CONFLICT, "Run request was already accepted with another payload"
            )
        return previous
    version = definition if is_test else repo.get_version(workflow_id)
    if definition["archived"] or version is None or (not is_test and not definition["enabled"]):
        raise OctopError(ErrorCode.WORKFLOW_CONFIG_INVALID, "Workflow is unavailable for new runs")
    if is_test and revision is not None and definition["revision"] != revision:
        raise OctopError(ErrorCode.WORKFLOW_CONFLICT, "Draft revision changed")
    graph = parse_graph(version["graph"])
    validate_or_raise(graph)
    start = next(node for node in graph.nodes if node.type == "start")
    values = validate_fields(StartConfig.model_validate(start.config).fields, inputs)
    try:
        run, inserted = repo.accept_run(
            run_id=new_ulid(),
            workflow_id=workflow_id,
            initiator_id=user.id,
            request_id=request_id,
            version=definition["revision"] if is_test else version["version"],
            name=definition["name"],
            graph=graph.model_dump(mode="json"),
            input=values,
            is_test=is_test,
            engine_definition_id=LOCAL_ENGINE,
        )
    except ValueError as exc:
        raise OctopError(ErrorCode.WORKFLOW_CONFLICT, "Run acceptance conflict") from exc
    if inserted:
        repo.add_event(
            event_id=run["run_id"],
            run_id=run["run_id"],
            workflow_id=workflow_id,
            actor_id=user.id,
            event_type="accepted",
            message=definition["name"],
        )
    return run


def event_request_id(source: str, event_id: str) -> str:
    return "event_" + hashlib.sha256(repr((source, event_id)).encode()).hexdigest()


def active_group_ids(services: SharedServices, user_id: int) -> list[str]:
    return [
        group_id
        for group_id in services.repos.user_group_member_repo.group_ids_for_user(user_id)
        if (group := services.repos.user_group_repo.get(group_id)) is not None and group.enabled
    ]


def eligible_handler(
    services: SharedServices, manager: UserManager | None, config: TaskConfig
) -> bool:
    if manager is None:
        return False
    if config.assignee_id is not None:
        candidates = [config.assignee_id]
    else:
        group = services.repos.user_group_repo.get(config.candidate_group_id or "")
        if group is None or not group.enabled:
            return False
        candidates = services.repos.user_group_member_repo.user_ids_for_group(group.user_group_id)
    return any(
        (user := manager.get_by_id(user_id)) is not None
        and user_has_permission(user, "workflow_tasks")
        for user_id in candidates
    )


def require_run(services: SharedServices, run_id: str, user: User) -> WorkflowRow:
    row = services.workflow_repo.get_run(run_id)
    if row and (
        user.is_admin
        or row["initiator_id"] == user.id
        or user_has_permission(user, "workflow_operate")
    ):
        return row
    # The inbox already carries the approved subset of run data. Do not grant the
    # full workflow definition or execution log to a task candidate automatically.
    raise OctopError(ErrorCode.NOT_FOUND, "Workflow run not found")


def require_task(services: SharedServices, task_id: str, user: User) -> WorkflowRow:
    task = services.workflow_repo.get_task(task_id)
    if task is None:
        raise OctopError(ErrorCode.NOT_FOUND, "Workflow task not found")
    permitted = task["assignee_id"] == user.id or task["candidate_group_id"] in active_group_ids(
        services, user.id
    )
    if not (user.is_admin or permitted or task["decision_user_id"] == user.id):
        raise OctopError(ErrorCode.NOT_FOUND, "Workflow task not found")
    if task["claimed_by"] not in {None, user.id} and task["decision_user_id"] != user.id:
        raise OctopError(
            ErrorCode.WORKFLOW_TASK_INVALID, "Workflow task was claimed by another user"
        )
    return task


def check_pending_run(services: SharedServices, task: WorkflowRow) -> None:
    run = services.workflow_repo.get_run(task["run_id"])
    if not run or run["engine_definition_id"] != LOCAL_ENGINE or run["status"] != "waiting":
        raise OctopError(
            ErrorCode.WORKFLOW_TASK_INVALID, "Workflow is no longer waiting for this task"
        )


def submit_decision(
    services: SharedServices,
    task_id: str,
    user: User,
    *,
    request_id: str,
    action: str,
    comment: str,
    data: dict[str, Any],
    document_version: int | None,
) -> WorkflowRow:
    task = require_task(services, task_id, user)
    actions = {"approve", "return", "reject"} if task["type"] == "approval" else {"complete"}
    if action not in actions or (action in {"return", "reject"} and not comment.strip()):
        raise OctopError(ErrorCode.WORKFLOW_TASK_INVALID, "Decision or comment is invalid")
    if document_version is None or document_version != task["document_version"]:
        raise OctopError(ErrorCode.WORKFLOW_TASK_INVALID, "Task document version changed")
    if task["status"] == "pending":
        check_pending_run(services, task)
    fields = [FieldDefinition.model_validate(field) for field in task["fields"]]
    values = validate_fields(fields, data, strict=True)
    try:
        result, _ = services.workflow_repo.decide_task(
            task_id,
            user_id=user.id,
            request_id=request_id,
            action=action,
            comment=comment.strip(),
            data=values,
            document_version=document_version,
        )
    except ValueError as exc:
        raise OctopError(ErrorCode.WORKFLOW_TASK_INVALID, "Task decision conflicts") from exc
    return result
