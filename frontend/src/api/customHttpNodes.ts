import { z } from "zod";
import { api } from "./client";

const httpRequestConfig = z.object({
  url: z.string(),
  method: z.string(),
  headers: z.record(z.string(), z.string()),
  bodyPath: z.string(),
  timeout: z.number().int().nonnegative(),
});

const customHttpNodeSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  config: httpRequestConfig,
  editable_fields: z.array(httpRequestConfig.keyof()),
});

export type CustomHttpNode = z.infer<typeof customHttpNodeSchema>;

export const customHttpNodesApi = {
  async list(signal: AbortSignal) {
    return z
      .array(customHttpNodeSchema)
      .parse(await api.get("custom-nodes/http", { signal }).json<unknown>());
  },

  async create(node: {
    name: string;
    config: Record<string, unknown>;
    editable_fields: (keyof CustomHttpNode["config"])[];
  }) {
    return customHttpNodeSchema.parse(
      await api.post("custom-nodes/http", { json: node }).json<unknown>(),
    );
  },
};
