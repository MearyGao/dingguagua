import type {
  WorkflowEdgeJSON,
  WorkflowJSON,
  WorkflowNodeJSON,
} from "@flowgram.ai/free-layout-editor";
import {
  nodeTypes,
  type Data,
  type NodeType,
  type WorkflowEdge,
  type WorkflowField,
  type WorkflowGraph,
  type WorkflowNode,
} from "../../api/modules/workflows";

export const emptyGraph: WorkflowGraph = {
  schema_version: 1,
  nodes: [],
  edges: [],
};

// Web Crypto UUID helpers are unavailable on some plain-HTTP self-hosted installs.
export function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function record(value: unknown): Data {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Data)
    : {};
}

export function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function fields(value: unknown): WorkflowField[] {
  return Array.isArray(value) ? (value as WorkflowField[]) : [];
}

export function toCanvasNode(node: WorkflowNode): WorkflowNodeJSON {
  return {
    id: node.id,
    type: node.type,
    meta: { position: node.position },
    data: { name: node.name, config: record(node.config) },
  };
}

export function toCanvasGraph(graph: WorkflowGraph): WorkflowJSON {
  return {
    nodes: graph.nodes.map(toCanvasNode),
    edges: graph.edges.map(({ source, target, ...data }) => ({
      sourceNodeID: source,
      targetNodeID: target,
      data,
    })),
  };
}

export function fromCanvasEdge(edge: WorkflowEdgeJSON): WorkflowEdge {
  const data = record(edge.data);
  return {
    id: stringValue(data.id) || edge.sourceNodeID + "_to_" + edge.targetNodeID,
    source: edge.sourceNodeID,
    target: edge.targetNodeID,
    label: stringValue(data.label),
    action: stringValue(data.action),
    is_default: data.is_default === true,
    condition:
      (data.condition as WorkflowEdge["condition"] | undefined) ?? null,
  };
}

export function fromCanvasGraph(canvas: WorkflowJSON): WorkflowGraph {
  return {
    schema_version: 1,
    nodes: canvas.nodes.flatMap((node) => {
      if (!nodeTypes.includes(node.type as NodeType)) return [];
      const data = record(node.data);
      return [
        {
          id: node.id,
          type: node.type as NodeType,
          name: stringValue(data.name),
          position: node.meta?.position ?? { x: 0, y: 0 },
          config: record(data.config),
        },
      ];
    }),
    edges: canvas.edges.map(fromCanvasEdge),
  };
}

const initialConfig: Record<NodeType, Data> = {
  start: { fields: [] },
  agent: {
    agent_id: "",
    prompt: "",
    inputs: {},
    output_schema: { type: "object", properties: {} },
    timeout: 120,
  },
  tool: {
    agent_id: "",
    server_name: "",
    tool_name: "",
    inputs: {},
    operation: "read",
    timeout: 60,
    retries: 0,
  },
  condition: {},
  approval: {},
  supplement: { fields: [], mode: "supplement" },
  end: { result: {}, outcome: "success" },
};

export function createNode(type: NodeType, name: string): WorkflowNode {
  return {
    id: "node_" + newId(),
    type,
    name,
    position: { x: 0, y: 0 },
    config: structuredClone(initialConfig[type]),
  };
}

export function referencePaths(graph: WorkflowGraph, nodeId: string): string[] {
  const upstream = new Set<string>();
  const pending = [nodeId];
  for (const target of pending) {
    for (const edge of graph.edges) {
      if (
        edge.target !== target ||
        edge.source === nodeId ||
        upstream.has(edge.source)
      )
        continue;
      upstream.add(edge.source);
      pending.push(edge.source);
    }
  }
  return graph.nodes.flatMap((node) => {
    if (node.type === "start") {
      return fields(node.config.fields)
        .filter((field) => field.name)
        .map((field) => "input." + field.name);
    }
    if (!upstream.has(node.id)) return [];
    const prefix = "nodes." + node.id + ".output";
    const output = record(record(node.config.output_schema).properties);
    const properties = Object.keys(output).concat(
      fields(node.config.fields).map((field) => field.name),
    );
    return [
      prefix,
      ...properties.filter(Boolean).map((property) => prefix + "." + property),
    ];
  });
}
