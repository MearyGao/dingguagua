"""Versioned workflow canvas models and publish-time configuration schemas."""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

NodeType = Literal["start", "agent", "tool", "condition", "approval", "supplement", "end"]
Operator = Literal["eq", "ne", "gt", "gte", "lt", "lte", "empty", "not_empty", "contains", "exists"]
Identifier = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_][A-Za-z0-9_-]{0,99}$")]
RequiredText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
TimeoutSeconds = Annotated[int, Field(ge=1, le=900, strict=True)]


class GraphModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Position(GraphModel):
    x: float = 0
    y: float = 0


class WorkflowNode(GraphModel):
    id: Identifier
    type: NodeType
    name: str
    position: Position = Field(default_factory=Position)
    # A draft can contain incomplete config. Validate its node-specific schema at publish time.
    config: dict[str, Any] = Field(default_factory=dict)


class Rule(GraphModel):
    path: str
    operator: Operator
    value: Any = None


class EdgeCondition(GraphModel):
    mode: Literal["all", "any"] = "all"
    rules: list[Rule] = Field(default_factory=list)


class WorkflowEdge(GraphModel):
    id: Identifier
    source: Identifier
    target: Identifier
    label: str = ""
    action: Literal["", "approve", "return", "reject"] = ""
    is_default: bool = False
    condition: EdgeCondition | None = None


class WorkflowGraph(GraphModel):
    schema_version: Literal[1] = 1
    nodes: list[WorkflowNode] = Field(default_factory=list)
    edges: list[WorkflowEdge] = Field(default_factory=list)


class ValidationIssue(GraphModel):
    code: str
    message: str
    node_id: str | None = None
    edge_id: str | None = None


class ValidationResult(GraphModel):
    valid: bool
    issues: list[ValidationIssue] = Field(default_factory=list)


class FieldDefinition(GraphModel):
    name: Identifier
    label: str = ""
    type: Literal["text", "textarea", "number", "date", "select", "file"] = "text"
    required: bool = False
    default: Any = None
    options: list[Any] = Field(default_factory=list)


class StartConfig(GraphModel):
    fields: list[FieldDefinition] = Field(default_factory=list)


class AgentConfig(GraphModel):
    agent_id: RequiredText
    prompt: RequiredText
    inputs: dict[str, Any] = Field(default_factory=dict)
    output_schema: dict[str, Any] = Field(default_factory=dict)
    timeout: TimeoutSeconds = 120


class ResultQuery(GraphModel):
    server_name: RequiredText
    tool_name: RequiredText
    inputs: dict[str, Any] = Field(default_factory=dict)
    success_path: RequiredText
    success_value: Any


class ToolConfig(GraphModel):
    agent_id: RequiredText
    server_name: RequiredText
    tool_name: RequiredText
    inputs: dict[str, Any] = Field(default_factory=dict)
    operation: Literal["read", "write"] = "read"
    idempotency_field: str = ""
    result_query: ResultQuery | None = None
    timeout: TimeoutSeconds = 120
    retries: Annotated[int, Field(ge=0, le=10, strict=True)] = 0


class TaskConfig(GraphModel):
    assignee_id: Annotated[int, Field(gt=0, strict=True)] | None = None
    candidate_group_id: Identifier | None = None
    document_id: str | int | dict[str, Any] | None = None

    @model_validator(mode="after")
    def exactly_one_handler(self) -> "TaskConfig":
        if (self.assignee_id is None) == (self.candidate_group_id is None):
            raise ValueError("Exactly one assignee_id or candidate_group_id is required")
        return self


class ApprovalConfig(TaskConfig):
    document_version: str | int | dict[str, Any] | None = None


class SupplementConfig(TaskConfig):
    fields: list[FieldDefinition] = Field(default_factory=list)
    mode: Literal["supplement", "revise"] = "supplement"


class EndConfig(GraphModel):
    result: dict[str, Any] = Field(default_factory=dict)
    outcome: Literal["success", "rejected"] = "success"
