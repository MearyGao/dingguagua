"""Static publish checks for graph structure, references, and supported paths."""

from collections import defaultdict, deque
from typing import Any

from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError

from octop.infra.workflows.models import (
    AgentConfig,
    ApprovalConfig,
    EndConfig,
    StartConfig,
    SupplementConfig,
    ToolConfig,
    ValidationIssue,
    ValidationResult,
    WorkflowEdge,
    WorkflowGraph,
    WorkflowNode,
)
from octop.infra.workflows.variables import (
    WorkflowReferenceError,
    iter_references,
    prompt_references,
    reference_parts,
)

_NODE_CONFIG = {
    "start": StartConfig,
    "agent": AgentConfig,
    "tool": ToolConfig,
    "approval": ApprovalConfig,
    "supplement": SupplementConfig,
    "end": EndConfig,
}


def _issue(
    issues: list[ValidationIssue],
    code: str,
    message: str,
    node_id: str | None = None,
    edge_id: str | None = None,
) -> None:
    issues.append(ValidationIssue(code=code, message=message, node_id=node_id, edge_id=edge_id))


def _reference_issues(graph: WorkflowGraph, issues: list[ValidationIssue]) -> None:
    ids = {node.id for node in graph.nodes}
    outputs = {
        node.id: set(schema.get("properties") or {})
        for node in graph.nodes
        if node.type == "agent"
        and isinstance(schema := node.config.get("output_schema"), dict)
        and isinstance(schema.get("properties"), dict)
    }
    for node in graph.nodes:
        values: list[Any] = [
            {key: value for key, value in node.config.items() if key != "output_schema"}
        ]
        if node.type == "agent" and isinstance(node.config.get("prompt"), str):
            values.extend(prompt_references(node.config["prompt"]))
        for value in values:
            try:
                refs = [value] if isinstance(value, str) else iter_references(value)
                for path in refs:
                    reference_parts(path)
                    parts = path.split(".")
                    if parts[0] == "nodes" and (parts[1] not in ids or parts[1] == node.id):
                        _issue(
                            issues,
                            "reference_scope",
                            "Node output must refer to a prior node",
                            node.id,
                        )
                    if (
                        parts[0] == "nodes"
                        and len(parts) > 3
                        and parts[1] in outputs
                        and parts[3] not in outputs[parts[1]]
                    ):
                        _issue(
                            issues,
                            "reference_field",
                            "Referenced output field is not declared",
                            node.id,
                        )
            except WorkflowReferenceError as exc:
                _issue(issues, "reference_invalid", str(exc), node.id)


def _path_checks(
    graph: WorkflowGraph,
    issues: list[ValidationIssue],
    starts: list[WorkflowNode],
    ends: list[WorkflowNode],
) -> None:
    outgoing: dict[str, list[str]] = defaultdict(list)
    incoming: dict[str, list[str]] = defaultdict(list)
    for edge in graph.edges:
        outgoing[edge.source].append(edge.target)
        incoming[edge.target].append(edge.source)
    reached: set[str] = set()
    queue: deque[str] = deque([starts[0].id]) if starts else deque()
    while queue:
        node_id = queue.popleft()
        if node_id in reached:
            continue
        reached.add(node_id)
        queue.extend(outgoing[node_id])
    for graph_node in graph.nodes:
        if graph_node.id not in reached:
            _issue(issues, "unreachable", "Node cannot be reached from start", graph_node.id)
    can_end = {node.id for node in ends}
    queue = deque(can_end)
    while queue:
        node_id = queue.popleft()
        for predecessor in incoming[node_id]:
            if predecessor not in can_end:
                can_end.add(predecessor)
                queue.append(predecessor)
    for graph_node in graph.nodes:
        if graph_node.id not in can_end and graph_node.type not in {"approval", "supplement"}:
            _issue(issues, "dead_end", "Node has no path to an end node", graph_node.id)


def validate_graph(graph: WorkflowGraph) -> ValidationResult:
    issues: list[ValidationIssue] = []
    nodes = {node.id: node for node in graph.nodes}
    starts = [node for node in graph.nodes if node.type == "start"]
    ends = [node for node in graph.nodes if node.type == "end"]
    node_ids: set[str] = set()
    for node in graph.nodes:
        if node.id in node_ids:
            _issue(issues, "node_duplicate", "Node ID must be unique", node.id)
        node_ids.add(node.id)
    if len(starts) != 1:
        _issue(issues, "start_count", "Graph must contain exactly one start node")
    if not ends:
        _issue(issues, "end_missing", "Graph must contain an end node")
    seen_edges: set[str] = set()
    for edge in graph.edges:
        if edge.id in seen_edges:
            _issue(issues, "edge_duplicate", "Edge ID must be unique", edge_id=edge.id)
        seen_edges.add(edge.id)
        if edge.source not in nodes or edge.target not in nodes:
            _issue(issues, "edge_endpoint", "Edge endpoint does not exist", edge_id=edge.id)
        if edge.target in nodes and nodes[edge.target].type == "start":
            _issue(issues, "start_entry", "Start must not have an incoming edge", edge_id=edge.id)
        if edge.condition is not None:
            if edge.source in nodes and nodes[edge.source].type != "condition":
                _issue(
                    issues,
                    "condition_forbidden",
                    "Only condition edges may define rules",
                    edge_id=edge.id,
                )
            for rule in edge.condition.rules:
                try:
                    for path in (rule.path, *iter_references(rule.value)):
                        parts = reference_parts(path)
                        if parts[0] == "nodes" and (
                            parts[1] not in nodes or parts[1] == edge.source
                        ):
                            raise WorkflowReferenceError("Rule must refer to a prior node")
                except WorkflowReferenceError as exc:
                    _issue(issues, "reference_invalid", str(exc), edge_id=edge.id)
        if edge.source == edge.target:
            _issue(issues, "cycle_self", "Self cycles are unsupported", edge_id=edge.id)
    outgoing: dict[str, list[WorkflowEdge]] = defaultdict(list)
    for edge in graph.edges:
        outgoing[edge.source].append(edge)
    for node in graph.nodes:
        config_model = _NODE_CONFIG.get(node.type)
        if config_model is not None:
            try:
                config_model.model_validate(node.config)  # type: ignore[attr-defined]
            except Exception as exc:
                _issue(issues, "config_invalid", str(exc).split("\n", 1)[0], node.id)
        branches = outgoing[node.id]
        defaults = [edge for edge in branches if edge.is_default]
        if any(edge.is_default and edge.condition is not None for edge in branches):
            _issue(
                issues, "default_condition", "Default edge cannot also have a condition", node.id
            )
        if node.type in {"start", "agent", "tool", "supplement"} and len(branches) != 1:
            _issue(issues, "single_exit", "Node must have exactly one outgoing edge", node.id)
        if node.type == "end" and branches:
            _issue(issues, "end_exit", "End must not have outgoing edges", node.id)
        if node.type == "condition":
            if len(defaults) != 1:
                _issue(
                    issues, "default_count", "Condition must have exactly one default edge", node.id
                )
            if len(branches) < 2:
                _issue(
                    issues,
                    "branch_count",
                    "Condition must have at least two outgoing edges",
                    node.id,
                )
            for edge in branches:
                if not edge.is_default and (edge.condition is None or not edge.condition.rules):
                    _issue(
                        issues,
                        "branch_condition",
                        "Non-default condition edge needs rules",
                        edge_id=edge.id,
                    )
        elif defaults:
            _issue(
                issues,
                "default_forbidden",
                "Only condition edges may be default",
                edge_id=defaults[0].id,
            )
        if node.type == "approval":
            actions = {edge.action for edge in branches}
            if actions != {"approve", "return", "reject"}:
                _issue(
                    issues,
                    "approval_exits",
                    "Approval needs approve, return, and reject exits",
                    node.id,
                )
            if len(branches) != 3:
                _issue(
                    issues,
                    "approval_exit_count",
                    "Approval needs exactly three outgoing edges",
                    node.id,
                )
        elif any(edge.action for edge in branches):
            _issue(issues, "action_forbidden", "Only approval edges may define actions", node.id)
        if node.type == "tool" and node.config.get("operation") == "write":
            field = node.config.get("idempotency_field")
            query = node.config.get("result_query")
            if not isinstance(field, str) or not field.strip() or not query:
                _issue(
                    issues,
                    "write_recovery",
                    "A write requires an idempotency field and a result query",
                    node.id,
                )
        if node.type == "agent" and isinstance(schema := node.config.get("output_schema"), dict):
            try:
                Draft202012Validator.check_schema(schema)
                _validate_schema_refs(schema)
            except (SchemaError, ValueError):
                _issue(
                    issues,
                    "output_schema",
                    "Use a valid JSON Schema with local references",
                    node.id,
                )
    _reference_issues(graph, issues)
    if starts:
        _path_checks(graph, issues, starts, ends)
    automatic = {node.id for node in graph.nodes if node.type not in {"approval", "supplement"}}
    incoming = dict.fromkeys(automatic, 0)
    successors: dict[str, list[str]] = defaultdict(list)
    for edge in graph.edges:
        if edge.source in automatic and edge.target in automatic:
            incoming[edge.target] += 1
            successors[edge.source].append(edge.target)
    ready = deque(node_id for node_id, count in incoming.items() if count == 0)
    while ready:
        node_id = ready.popleft()
        del incoming[node_id]
        for target in successors[node_id]:
            incoming[target] -= 1
            if incoming[target] == 0:
                ready.append(target)
    if incoming:
        _issue(issues, "automatic_cycle", "A cycle requires an approval or supplement step")
    return ValidationResult(valid=not issues, issues=issues)


def _validate_schema_refs(value: Any) -> None:
    if isinstance(value, dict):
        for key, child in value.items():
            if key in {"$ref", "$dynamicRef", "$recursiveRef"} and (
                not isinstance(child, str) or not child.startswith("#")
            ):
                raise ValueError("Remote JSON Schema references are unsupported")
            _validate_schema_refs(child)
    elif isinstance(value, list):
        for child in value:
            _validate_schema_refs(child)
