import { FlowFolderSchema } from "@/lib/schemas";
import {
  assertCreatedFlow,
  assertFlowDetail,
  assertFlowList,
  assertStartResponse,
} from "@/lib/validation";
import type { CreateFlowRequest } from "@/types/flow";
import { z } from "zod";
import { api } from "./client";

const bundleResult = z.object({
  workflows: z.number(),
  folders: z.number(),
  custom_nodes: z.number(),
});

export interface SaveFlowRequest {
  name?: string;
  description?: string;
  canvas_nodes: unknown[];
  canvas_edges: unknown[];
  viewport: { x: number; y: number; zoom: number };
}

export const flowsApi = {
  list: () => api.get("flows").json<unknown>().then(assertFlowList),

  createFolder: (name: string) =>
    api
      .post("folders", { json: { name } })
      .json<unknown>()
      .then((data) => FlowFolderSchema.parse(data)),

  move: async (id: string, folderId: string | null) => {
    await api.put(`flows/${id}/folder`, { json: { folder_id: folderId } });
  },

  // Validate at the boundary: the editor casts canvas_nodes/canvas_edges to
  // arrays and maps over them, so a malformed shape must fail fast here.
  get: (id: string) =>
    api.get(`flows/${id}`).json<unknown>().then(assertFlowDetail),

  create: (data: CreateFlowRequest) =>
    api.post("flows", { json: data }).json<unknown>().then(assertCreatedFlow),

  update: (id: string, data: SaveFlowRequest) =>
    api
      .put(`flows/${id}`, { json: data })
      .json<{ id: string; updated_at: string }>(),

  delete: (id: string) => api.delete(`flows/${id}`).json<{ deleted: string }>(),

  start: (id: string, runOnce = false) =>
    api.post(`flows/${id}/start`, { searchParams: runOnce ? { run_once: "true" } : undefined })
      .json<unknown>().then(assertStartResponse),

  stop: (id: string) =>
    api.post(`flows/${id}/stop`).json<{ flow_id: string; status: string }>(),

  export: (id: string) => api.get(`flows/${id}/export`).json<unknown>(),

  exportBundle: (folderId?: string) =>
    api
      .get("flows/bundle", {
        searchParams: folderId ? { folder_id: folderId } : undefined,
        timeout: 60_000,
      })
      .blob(),

  importBundle: async (data: unknown) =>
    bundleResult.parse(
      await api
        .post("flows/bundle/import", { json: data, timeout: 60_000 })
        .json<unknown>(),
    ),

  import: (data: unknown) =>
    api
      .post("flows/import", { json: data })
      .json<unknown>()
      .then(assertCreatedFlow),
};
