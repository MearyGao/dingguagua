"""Execute authorized expert and MCP nodes in the Octop process."""

from __future__ import annotations

import asyncio
import json
from typing import TYPE_CHECKING, Any

from jsonschema import Draft202012Validator
from langchain_core.messages import AIMessage, ToolMessage

from octop.infra.agents.managed import is_managed_agent
from octop.infra.agents.teams import is_team_agent
from octop.infra.connectors.mcp_tool_cache import SharedMcpTool
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.gateway.process.harness_request import build_harness_request
from octop.infra.users.access import user_may_access_agent
from octop.infra.users.identity import User
from octop.infra.users.permissions import user_has_permission
from octop.infra.utils.llm_text import strip_thinking
from octop.infra.utils.ulid import new_ulid
from octop.infra.workflows.models import AgentConfig, ToolConfig
from octop.infra.workflows.variables import (
    MISSING,
    json_equal,
    lookup_value,
    render_prompt,
    resolve_mapping,
)

if TYPE_CHECKING:
    from octop.infra.server import OctopServer


def require_runtime(server: OctopServer, agent_id: str, user: User) -> Any:
    runtime = server.app_runtime
    services = server.services
    assert runtime is not None and services is not None
    row = runtime.agent_registry.get_row(agent_id)
    if row is None or not user_may_access_agent(row, user, repos=services.repos):
        raise OctopError(ErrorCode.RESOURCE_NOT_ALLOWED, "Workflow expert is not accessible")
    if is_managed_agent(row) or is_team_agent(row):
        raise OctopError(ErrorCode.WORKFLOW_CONFIG_INVALID, "Select a standard expert")
    return runtime


async def authorized_tools(
    server: OctopServer, agent_id: str, server_name: str, user: User
) -> list[SharedMcpTool]:
    manager = require_runtime(server, agent_id, user).agent_registry
    manager.validate_mcp_servers(user.id, [server_name])
    configs = await manager.connector_service.mcp_configs_for_user(user.id)
    if server_name not in configs:
        raise OctopError(ErrorCode.CONNECTOR_NOT_BOUND, "Workflow connector is not available")
    tools: list[SharedMcpTool] = await manager._get_or_load_mcp_tools(
        user.id, server_name, configs[server_name]
    )
    return tools


async def execute_expert(
    server: OctopServer, user: User, config: AgentConfig, context: dict[str, Any], thread_id: str
) -> Any:
    runtime = require_runtime(server, config.agent_id, user)
    inputs = resolve_mapping(config.inputs, context)
    prompt = render_prompt(config.prompt, context)
    if inputs:
        prompt += "\n\nInput JSON:\n" + json.dumps(inputs, ensure_ascii=False)
    if config.output_schema:
        prompt += "\n\nReturn only JSON matching this schema:\n" + json.dumps(
            config.output_schema, ensure_ascii=False
        )
    request = build_harness_request(
        thread_id=thread_id,
        user_id=user.id,
        agent_id=config.agent_id,
        source="workflow",
        text=prompt,
        auto_route=True,
        allowed_tools=[],
    )
    async with asyncio.timeout(config.timeout):
        result = await runtime.agent_registry.call(config.agent_id, request)
    messages = result.get("messages", [])
    last = messages[-1] if messages else None
    if result.get("__interrupt__") or not isinstance(last, AIMessage) or last.tool_calls:
        raise ValueError("The expert did not return a final response")
    content = strip_thinking(last.text).strip()
    if not config.output_schema:
        return {"text": content}
    if content.startswith("```") and content.endswith("```") and "\n" in content:
        content = content.split("\n", 1)[1][:-3].strip()
    output: Any = json.loads(content)
    Draft202012Validator(config.output_schema).validate(output)
    return output


async def _invoke_tool(
    server: OctopServer,
    user: User,
    agent_id: str,
    server_name: str,
    tool_name: str,
    args: dict[str, Any],
    timeout: int,
) -> Any:
    async with asyncio.timeout(timeout):
        tools = await authorized_tools(server, agent_id, server_name, user)
        tool = next((item for item in tools if item.name == tool_name), None)
        if tool is None:
            raise OctopError(ErrorCode.CONNECTOR_NOT_FOUND, "Workflow tool is not available")
        result = await tool.invoke_with_result(
            {"type": "tool_call", "id": new_ulid(), "name": tool_name, "args": args}
        )
    if isinstance(result, ToolMessage):
        if result.status == "error":
            raise ValueError("MCP tool returned an error")
        artifact = result.artifact
        if isinstance(artifact, dict) and "structured_content" in artifact:
            return artifact["structured_content"]
        result = artifact if artifact is not None else result.content
    if isinstance(result, list) and len(result) == 1 and isinstance(result[0], dict):
        part = result[0]
        if part.get("type") == "text":
            result = part.get("text", "")
    if isinstance(result, str):
        try:
            return json.loads(result)
        except json.JSONDecodeError:
            return {"text": result}
    return result


async def execute_tool(
    server: OctopServer,
    user: User,
    config: ToolConfig,
    context: dict[str, Any],
    request_id: str,
    *,
    recovering: bool,
) -> Any:
    args = resolve_mapping(config.inputs, context)
    if config.operation == "read":
        for attempt in range(config.retries + 1):
            try:
                return await _invoke_tool(
                    server,
                    user,
                    config.agent_id,
                    config.server_name,
                    config.tool_name,
                    args,
                    config.timeout,
                )
            except (TimeoutError, OSError):
                if attempt == config.retries:
                    raise
    else:
        args[config.idempotency_field] = request_id
        if not recovering:
            try:
                return await _invoke_tool(
                    server,
                    user,
                    config.agent_id,
                    config.server_name,
                    config.tool_name,
                    args,
                    config.timeout,
                )
            except Exception:
                # A remote failure can be returned after the business operation commits.
                pass
        query = config.result_query
        if query is not None:
            query_context = {**context, "system": {**context["system"], "request_id": request_id}}
            try:
                result = await _invoke_tool(
                    server,
                    user,
                    config.agent_id,
                    query.server_name,
                    query.tool_name,
                    resolve_mapping(query.inputs, query_context),
                    config.timeout,
                )
                confirmed = lookup_value(query.success_path, result)
                if confirmed is not MISSING and json_equal(confirmed, query.success_value):
                    return result
            except Exception:
                pass
        raise OctopError(ErrorCode.WORKFLOW_RESULT_UNKNOWN, "Business write requires verification")
    raise AssertionError("Unreachable tool execution")


def execution_user(server: OctopServer, user_id: int) -> User:
    manager = server.user_manager
    user = manager.get_by_id(user_id) if manager is not None else None
    if user is None or not user_has_permission(user, "workflow_run"):
        raise OctopError(ErrorCode.FORBIDDEN, "Workflow initiator is no longer authorized")
    return user
