from unittest.mock import AsyncMock

import pytest

from octop.infra.errors import ErrorCode, OctopError
from octop.infra.workflows.execution import execute_tool
from octop.infra.workflows.models import ToolConfig


async def test_write_timeout_and_restart_query_original_request(monkeypatch):
    config = ToolConfig.model_validate(
        {
            "agent_id": "expert",
            "server_name": "orders",
            "tool_name": "create_order",
            "operation": "write",
            "idempotency_field": "request_id",
            "result_query": {
                "server_name": "orders",
                "tool_name": "find_request",
                "inputs": {"request_id": {"$ref": "system.request_id"}},
                "success_path": "submitted",
                "success_value": True,
            },
        }
    )
    pending = {"submitted": False}
    confirmed = {"submitted": True, "order_id": "ORDER-17"}
    invoke = AsyncMock(side_effect=[TimeoutError(), pending, confirmed])
    monkeypatch.setattr("octop.infra.workflows.execution._invoke_tool", invoke)
    context = {"system": {}}
    request_id = "run-1:2"

    with pytest.raises(OctopError) as error:
        await execute_tool(None, None, config, context, request_id, recovering=False)
    assert error.value.code == ErrorCode.WORKFLOW_RESULT_UNKNOWN
    result = await execute_tool(None, None, config, context, request_id, recovering=True)
    assert result == confirmed
    assert [call.args[4:6] for call in invoke.await_args_list] == [
        ("create_order", {"request_id": request_id}),
        ("find_request", {"request_id": request_id}),
        ("find_request", {"request_id": request_id}),
    ]


async def test_mcp_node_uses_structured_result_and_detects_reported_error(monkeypatch):
    import asyncio

    from langchain_core.tools import StructuredTool, ToolException

    from octop.infra.connectors.mcp_tool_cache import wrap_tools_for_shared_use
    from octop.infra.workflows.execution import _invoke_tool

    async def lookup(order_id: str):
        if not order_id:
            raise ToolException("Missing order")
        return "summary", {"structured_content": {"order_id": order_id}}

    tool = StructuredTool.from_function(
        coroutine=lookup,
        name="lookup",
        description="Look up an order",
        response_format="content_and_artifact",
        handle_tool_error=True,
    )
    wrapped = wrap_tools_for_shared_use([tool], asyncio.Lock())
    monkeypatch.setattr(
        "octop.infra.workflows.execution.authorized_tools", AsyncMock(return_value=wrapped)
    )
    assert await _invoke_tool(None, None, "expert", "orders", "lookup", {"order_id": "17"}, 1) == {
        "order_id": "17"
    }
    with pytest.raises(ValueError, match="MCP tool returned an error"):
        await _invoke_tool(None, None, "expert", "orders", "lookup", {"order_id": ""}, 1)
