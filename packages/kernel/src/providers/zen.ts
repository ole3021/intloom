import { z } from "zod";
import {
  effortSchema,
  modelSchema,
  type Model,
  type ProviderConnection,
} from "./contracts.ts";
import { providerRequest } from "./http.ts";
import catalog from "./provider-catalog.json" with { type: "json" };

export function zenConnection(connection: ProviderConnection) {
  const { fields } = catalog.providers.opencode_zen_api_key;
  return (
    connection.type === "opencode_zen_api_key" &&
    connection.authMethod === fields.authMethod.fixed &&
    connection.baseUrl === fields.baseUrl.fixed &&
    connection.protocol === fields.protocol.fixed
  );
}

const price = z.object({ price: z.number() }).optional();
const supported = z.boolean().optional();
const list = z.object({
  data: z.array(
    z.object({
      id: modelSchema.shape.id,
      type: z.string(),
      name: modelSchema.shape.name.catch(undefined),
      capabilities: z
        .object({
          structured_output: supported,
          tools: z.object({ supported }).optional(),
          reasoning: z
            .object({
              supported,
              effort: z.array(effortSchema).optional(),
            })
            .optional(),
        })
        .optional(),
      cost: z
        .object({
          text: z.object({ input: price, output: price }).optional(),
        })
        .optional(),
    }),
  ),
});

export async function listZenModels(key: string): Promise<Model[]> {
  const response = await providerRequest(
    "https://opencode.ai/inference/v1/models",
    key,
    {
      signal: AbortSignal.timeout(20000),
    },
  );
  const { data } = list.parse(await response.json());
  const models: Model[] = [];
  for (const row of data) {
    const cost = row.cost?.text;
    // The free chat tier is reserved for the OpenCode client.
    if (
      row.type !== "chat" ||
      (cost?.input?.price === 0 && cost.output?.price === 0)
    )
      continue;
    const model: Model = { id: row.id };
    if (row.name) model.name = row.name;
    const { tools, reasoning, structured_output } = row.capabilities ?? {};
    if (row.capabilities) {
      model.capabilities = {
        ...(tools?.supported !== undefined && { tools: tools.supported }),
        ...(reasoning?.supported !== undefined && {
          reasoning: reasoning.supported,
        }),
        ...(structured_output !== undefined && { json: structured_output }),
      };
    }
    if (reasoning?.effort)
      model.parameters = {
        reasoningEffort: { choices: [...new Set(reasoning.effort)] },
      };
    models.push(model);
  }
  return models;
}
