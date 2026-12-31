from octop.infra.workflows.models import EdgeCondition, Rule, WorkflowEdge
from octop.infra.workflows.variables import (
    MISSING,
    choose_condition_edge,
    render_prompt,
    resolve_mapping,
    resolve_path,
)


def test_references_and_prompt_are_restricted() -> None:
    context = {"input": {"count": 0, "ok": False}, "nodes": {"lookup": {"output": {"name": "A"}}}}
    assert resolve_path("input.count", context) == 0
    assert resolve_mapping({"$ref": "nodes.lookup.output.name"}, context) == "A"
    assert render_prompt("Count={{ input.count }}", context) == "Count=0"
    assert resolve_path("input.missing", context) is MISSING


def test_condition_uses_first_match_then_default() -> None:
    edges = [
        WorkflowEdge(
            id="no",
            source="c",
            target="n",
            condition=EdgeCondition(rules=[Rule(path="input.ok", operator="eq", value=True)]),
        ),
        WorkflowEdge(id="yes", source="c", target="y", is_default=True),
    ]
    assert choose_condition_edge(edges, {"input": {"ok": False}}).id == "yes"
