"""Read-only, administrator-scoped views of user-owned experts and connectors."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from octop.api.deps import get_server, require_permission
from octop.infra.connectors.auth_status import custom_auth_status
from octop.infra.connectors.custom_mcp import (
    expand_custom_instances,
    extract_servers,
    shared_synthetic_instance_id,
)
from octop.infra.connectors.service import ConnectorService

router = APIRouter(prefix="/resources", tags=["admin-resources"])


class ExpertResource(BaseModel):
    agent_id: str
    name: str
    description: str | None
    kind: str
    owner_user_id: int
    owner_username: str
    owner_display_name: str | None
    default_model: str | None
    enabled: bool
    state: str
    loaded: bool
    created_at: int
    updated_at: int


class ConnectorResource(BaseModel):
    instance_id: str
    display_name: str
    kind: str
    status: str
    mcp_server_name: str
    owner_user_id: int
    owner_username: str
    owner_display_name: str | None
    shared: bool
    visibility: str | None = None
    has_credentials: bool
    auth_status: Literal["ok", "required", "expired"] | None = None
    created_at: int
    updated_at: int


def _owners(server: Any) -> dict[int, Any]:
    return {int(row.id): row for row in server.services.user_repo.list(include_disabled=True)}


@router.get(
    "/experts",
    response_model=list[ExpertResource],
    summary="List all user-created experts for administrators",
)
async def list_experts(
    _: Any = Depends(require_permission("admin_resources")),
    server: Any = Depends(get_server),
) -> list[dict[str, Any]]:
    owners = _owners(server)
    runtime = server.app_runtime
    registry = runtime.agent_registry if runtime is not None else None
    items: list[dict[str, Any]] = []
    for row in server.services.agent_repo.list_all(include_disabled=True):
        if row.user_id is None:
            continue
        owner = owners.get(int(row.user_id))
        if owner is None:
            continue
        items.append(
            {
                "agent_id": row.agent_id,
                "name": row.name,
                "description": row.description,
                "kind": row.kind,
                "owner_user_id": int(row.user_id),
                "owner_username": owner.username,
                "owner_display_name": owner.display_name,
                "default_model": row.default_model,
                "enabled": bool(row.enabled),
                "state": row.last_state or "unknown",
                "loaded": bool(registry is not None and registry.is_loaded(row.agent_id)),
                "created_at": row.created_at,
                "updated_at": row.updated_at,
            }
        )
    return items


@router.get(
    "/connectors",
    response_model=list[ConnectorResource],
    summary="List all user-owned connectors for administrators",
)
async def list_connectors(
    _: Any = Depends(require_permission("admin_resources")),
    server: Any = Depends(get_server),
) -> list[dict[str, Any]]:
    owners = _owners(server)
    repo = server.services.repos.connector_repo
    service = ConnectorService(
        repo=repo,
        secret_repo=server.services.secret_repo,
        settings_repo=server.services.settings_repo,
        config=server.services.config,
    )
    items: list[dict[str, Any]] = []
    for instance in repo.list_all():
        owner = owners.get(int(instance.user_id))
        if owner is None:
            continue
        if instance.kind == "custom-mcp":
            if not instance.has_credentials:
                continue
            payload = service.decrypt(instance.instance_id)
            servers = extract_servers(payload)
            expanded = expand_custom_instances(parent=instance, servers=servers)
            for row in expanded:
                spec = servers.get(str(row.get("mcp_server_name") or ""))
                items.append(
                    {
                        "instance_id": shared_synthetic_instance_id(
                            instance.instance_id, str(row.get("mcp_server_name") or "")
                        ),
                        "display_name": str(row.get("display_name") or ""),
                        "kind": str(row.get("kind") or ""),
                        "status": str(row.get("status") or "unknown"),
                        "mcp_server_name": str(row.get("mcp_server_name") or ""),
                        "owner_user_id": int(instance.user_id),
                        "owner_username": owner.username,
                        "owner_display_name": owner.display_name,
                        "shared": bool(row.get("shared")),
                        "visibility": row.get("visibility"),
                        "has_credentials": True,
                        "auth_status": custom_auth_status(spec) if isinstance(spec, dict) else None,
                        "created_at": int(row.get("created_at") or 0),
                        "updated_at": int(row.get("updated_at") or 0),
                    }
                )
            continue
        items.append(
            {
                "instance_id": instance.instance_id,
                "display_name": instance.display_name,
                "kind": instance.kind,
                "status": instance.status,
                "mcp_server_name": instance.mcp_server_name,
                "owner_user_id": int(instance.user_id),
                "owner_username": owner.username,
                "owner_display_name": owner.display_name,
                "shared": instance.shared,
                "visibility": "all" if instance.shared else "owner",
                "has_credentials": instance.has_credentials,
                "auth_status": None,
                "created_at": instance.created_at,
                "updated_at": instance.updated_at,
            }
        )
    return items
