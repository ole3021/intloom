import { z } from "zod";
import { LoomError } from "../../errors.ts";
import { effortSchema, modelSchema, type Model } from "../contracts.ts";
import { providerRequest } from "../http.ts";
import { chatGPTResource } from "./target.ts";

const listSchema = z
  .object({
    models: z.array(
      z.object({
        visibility: z.string(),
        slug: modelSchema.shape.id,
        display_name: modelSchema.shape.name.catch(undefined),
        context_window: z.int().positive().optional().catch(undefined),
        supported_reasoning_levels: z
          .array(z.object({ effort: effortSchema }))
          .optional()
          .catch(undefined),
        default_reasoning_level: effortSchema.optional().catch(undefined),
      }),
    ),
  })
  .transform(({ models }) =>
    models
      .filter((model) => model.visibility === "list")
      .map<Model>((row) => {
        const model: Model = { id: row.slug };
        if (row.display_name) model.name = row.display_name;
        if (row.context_window)
          model.limits = { contextWindowTokens: row.context_window };
        if (row.supported_reasoning_levels) {
          const choices = [
            ...new Set(
              row.supported_reasoning_levels.map((item) => item.effort),
            ),
          ];
          const level = row.default_reasoning_level;
          if (choices.some((value) => value !== "none"))
            model.capabilities = { reasoning: true };
          model.parameters = {
            reasoningEffort: {
              choices,
              ...(level && choices.includes(level) && { default: level }),
            },
          };
        }
        return model;
      }),
  );

export async function listAccountModels(access: string): Promise<Model[]> {
  const response = await providerRequest(`${chatGPTResource}/models`, access, {
    signal: AbortSignal.timeout(20000),
  });
  const list = listSchema.safeParse(await response.json());
  if (!list.success)
    throw new LoomError(
      "execution",
      "ChatGPT returned an invalid account model list",
    );
  return list.data;
}
