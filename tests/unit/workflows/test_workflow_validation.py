from octop.infra.workflows.models import WorkflowGraph
from octop.infra.workflows.validation import validate_graph


def test_graph_validation_with_approval() -> None:
    graph = WorkflowGraph.model_validate(
        {
            "nodes": [
                {"id": "start", "type": "start", "name": "Start"},
                {
                    "id": "approval",
                    "type": "approval",
                    "name": "Review",
                    "config": {"assignee_id": 1},
                },
                {"id": "end", "type": "end", "name": "End"},
            ],
            "edges": [
                {"id": "approve", "source": "start", "target": "approval"},
                {"id": "a", "source": "approval", "target": "end", "action": "approve"},
                {"id": "r", "source": "approval", "target": "end", "action": "return"},
                {"id": "x", "source": "approval", "target": "end", "action": "reject"},
            ],
        }
    )
    assert validate_graph(graph).valid


def test_condition_requires_default() -> None:
    graph = WorkflowGraph.model_validate(
        {
            "nodes": [
                {"id": "start", "type": "start", "name": "s"},
                {"id": "c", "type": "condition", "name": "c"},
                {"id": "end", "type": "end", "name": "e"},
            ],
            "edges": [
                {"id": "a", "source": "start", "target": "c"},
                {
                    "id": "b",
                    "source": "c",
                    "target": "end",
                    "condition": {"rules": [{"path": "input.ok", "operator": "eq", "value": True}]},
                },
            ],
        }
    )
    assert any(issue.code == "default_count" for issue in validate_graph(graph).issues)
