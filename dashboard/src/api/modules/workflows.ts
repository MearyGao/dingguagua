import { request, requestBlob, requestUpload } from "../request";

export const nodeTypes = [
  "start",
  "agent",
  "tool",
  "condition",
  "approval",
  "supplement",
  "end",
] as const;
export type NodeType = (typeof nodeTypes)[number];
export type Data = Record<string, unknown>;
export type FieldType =
  | "text"
  | "textarea"
  | "number"
  | "date"
  | "select"
  | "file";
export interface WorkflowField {
  name: string;
  label: string;
  type: FieldType;
  required: boolean;
  default?: unknown;
  options?: (string | { label: string; value: string })[];
}
export interface WorkflowFile {
  file_id: string;
  name: string;
  size: number;
  content_type: string;
}
export interface WorkflowNode {
  id: string;
  type: NodeType;
  name: string;
  position: { x: number; y: number };
  config: Data;
}
export const ruleOperators = [
  "eq",
  "ne",
  "gt",
  "gte",
  "lt",
  "lte",
  "empty",
  "not_empty",
  "contains",
  "exists",
] as const;
export type RuleOperator = (typeof ruleOperators)[number];
export interface WorkflowRule {
  path: string;
  operator: RuleOperator;
  value: unknown;
}
export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  action: string;
  is_default: boolean;
  condition: { mode: "all" | "any"; rules: WorkflowRule[] } | null;
}
export interface WorkflowGraph {
  schema_version: 1;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
}
export interface WorkflowDefinition {
  workflow_id: string;
  owner_id: number;
  name: string;
  description: string;
  category: string;
  graph: WorkflowGraph;
  revision: number;
  published_version: number | null;
  enabled: boolean;
  archived: boolean;
  has_runs?: boolean;
  created_at: number;
  updated_at: number;
}
export type WorkflowMetadata = Pick<
  WorkflowDefinition,
  "name" | "description" | "category"
>;
export interface WorkflowVersion {
  version_id: string;
  workflow_id: string;
  version: number;
  graph: WorkflowGraph;
  note: string;
  published_by: number;
  created_at: number;
}
export interface WorkflowIssue {
  node_id?: string | null;
  edge_id?: string | null;
  code: string;
  message: string;
}
export interface WorkflowValidation {
  valid: boolean;
  issues: WorkflowIssue[];
}
export const runStatuses = [
  "queued",
  "running",
  "waiting",
  "failed",
  "cancelling",
  "cancelled",
  "completed",
] as const;
export type RunStatus = (typeof runStatuses)[number];
export interface WorkflowRun {
  run_id: string;
  workflow_id: string;
  name: string;
  version: number | null;
  status: RunStatus;
  is_test: boolean;
  initiator_id: number;
  input: Data;
  output: Data | null;
  current_node_id: string | null;
  engine_definition_id: string | null;
  engine_instance_id: string | null;
  error: string | null;
  created_at: number;
  updated_at: number;
  finished_at: number | null;
}
export interface WorkflowNodeRun {
  node_run_id: string;
  node_id: string;
  node_name: string;
  status: string;
  attempt: number;
  input: Data;
  output: unknown;
  error: string | null;
  created_at: number;
  finished_at: number | null;
  thread_id: string | null;
}
export type TaskAction = "approve" | "return" | "reject" | "complete";
export interface WorkflowTask {
  task_id: string;
  run_id: string;
  workflow_id: string;
  workflow_name: string;
  node_id: string;
  node_name: string;
  type: "approval" | "supplement";
  status: string;
  assignee_id: number | null;
  candidate_group_id: string | null;
  claimed_by: number | null;
  input: Data;
  fields: WorkflowField[];
  document_id: string | null;
  document_version: string | number | null;
  action: TaskAction | null;
  comment: string;
  created_at: number;
  completed_at: number | null;
}
export interface WorkflowRunDetail extends WorkflowRun {
  graph: WorkflowGraph;
  node_runs: WorkflowNodeRun[];
  tasks: WorkflowTask[];
  timeline: WorkflowRunEvent[];
}
export interface WorkflowRunEvent {
  event_id: string;
  event_type: string;
  message: string;
  data: Data | null;
  created_at: number;
}
export interface WorkflowTool {
  agent_id: string;
  server_name: string;
  name: string;
  description: string;
  input_schema: Data;
  read_only: boolean;
}
export interface WorkflowResources {
  agents: { agent_id: string; name: string; running: boolean }[];
  users: { user_id: number; username: string; display_name: string | null }[];
  groups: { group_id: string; name: string }[];
  tools: WorkflowTool[];
  servers?: { name: string; label: string }[];
}

const base = "/workflows";
const definition = (id: string) => base + "/" + encodeURIComponent(id);
const run = (id: string) => base + "/runs/" + encodeURIComponent(id);
const task = (id: string) => base + "/tasks/" + encodeURIComponent(id);

function body(method: string, data: unknown): RequestInit {
  return { method, body: JSON.stringify(data) };
}

export const workflowsApi = {
  resources: (signal?: AbortSignal) =>
    request<WorkflowResources>(base + "/resources", { signal }),
  tools: (agentId: string, serverName: string, signal?: AbortSignal) =>
    request<WorkflowTool[]>(
      base +
        "/resources/tools?agent_id=" +
        encodeURIComponent(agentId) +
        "&server_name=" +
        encodeURIComponent(serverName),
      { signal },
    ),
  list: (signal?: AbortSignal) =>
    request<WorkflowDefinition[]>(base, { signal }),
  create: (data: WorkflowMetadata & { graph?: WorkflowGraph }) =>
    request<WorkflowDefinition>(base, body("POST", data)),
  get: (id: string, signal?: AbortSignal) =>
    request<WorkflowDefinition>(definition(id), { signal }),
  save: (
    id: string,
    data: WorkflowMetadata & { graph: WorkflowGraph; revision: number },
  ) => request<WorkflowDefinition>(definition(id), body("PUT", data)),
  patch: (
    id: string,
    data: Partial<Pick<WorkflowDefinition, "enabled" | "archived">>,
  ) => request<WorkflowDefinition>(definition(id), body("PATCH", data)),
  remove: (id: string) => request<void>(definition(id), { method: "DELETE" }),
  copy: (id: string, name?: string) =>
    request<WorkflowDefinition>(
      definition(id) + "/copy",
      body("POST", { name }),
    ),
  validate: (id: string, graph?: WorkflowGraph) =>
    request<WorkflowValidation>(
      definition(id) + "/validate",
      body("POST", { graph }),
    ),
  publish: (id: string, revision: number, note: string) =>
    request<WorkflowVersion>(
      definition(id) + "/publish",
      body("POST", { revision, note }),
    ),
  versions: (id: string, signal?: AbortSignal) =>
    request<WorkflowVersion[]>(definition(id) + "/versions", { signal }),
  start: (
    id: string,
    params: {
      request_id: string;
      input: Data;
      is_test: boolean;
      revision?: number;
    },
  ) => request<WorkflowRun>(definition(id) + "/runs", body("POST", params)),
  runs: (
    params: {
      workflow_id?: string;
      status?: RunStatus;
      q?: string;
      limit?: number;
      offset?: number;
    },
    signal?: AbortSignal,
  ) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") query.set(key, String(value));
    }
    return request<WorkflowRun[]>(base + "/runs?" + query, { signal });
  },
  run: (id: string, signal?: AbortSignal) =>
    request<WorkflowRunDetail>(run(id), { signal }),
  cancel: (id: string) =>
    request<WorkflowRun>(run(id) + "/cancel", body("POST", {})),
  retry: (id: string) =>
    request<WorkflowRun>(run(id) + "/retry", body("POST", {})),
  tasks: (status: "pending" | "processed", signal?: AbortSignal) =>
    request<WorkflowTask[]>(base + "/tasks?status=" + status, { signal }),
  claim: (id: string) =>
    request<WorkflowTask>(task(id) + "/claim", body("POST", {})),
  complete: (
    id: string,
    data: {
      request_id: string;
      action: TaskAction;
      comment: string;
      data: Data;
      document_version: WorkflowTask["document_version"];
    },
  ) => request<WorkflowTask>(task(id) + "/complete", body("POST", data)),
  upload: (file: File, context: { workflowId?: string; runId?: string }) => {
    const data = new FormData();
    data.append("file", file);
    if (context.workflowId) data.append("workflow_id", context.workflowId);
    if (context.runId) data.append("run_id", context.runId);
    return requestUpload<WorkflowFile>(base + "/files", data);
  },
  download: (id: string) =>
    requestBlob(base + "/files/" + encodeURIComponent(id)),
};
