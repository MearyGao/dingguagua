import { request } from "../request";

export interface AdminExpertResource {
  agent_id: string;
  name: string;
  description: string | null;
  kind: string;
  owner_user_id: number;
  owner_username: string;
  owner_display_name: string | null;
  default_model: string | null;
  enabled: boolean;
  state: string;
  loaded: boolean;
  created_at: number;
  updated_at: number;
}

export interface AdminConnectorResource {
  instance_id: string;
  display_name: string;
  kind: string;
  status: string;
  mcp_server_name: string;
  owner_user_id: number;
  owner_username: string;
  owner_display_name: string | null;
  shared: boolean;
  visibility: string | null;
  has_credentials: boolean;
  auth_status: "ok" | "required" | "expired" | null;
  created_at: number;
  updated_at: number;
}

export const adminResourcesApi = {
  experts: (signal?: AbortSignal) =>
    request<AdminExpertResource[]>("/admin/resources/experts", { signal }),
  connectors: (signal?: AbortSignal) =>
    request<AdminConnectorResource[]>("/admin/resources/connectors", {
      signal,
    }),
};
