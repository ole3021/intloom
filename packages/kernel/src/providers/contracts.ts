import { z } from "zod";

const text = z
  .string()
  .trim()
  .min(1)
  .refine((s) => !/[\p{Cc}]/u.test(s));
export const identifier = z
  .string()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/)
  .refine((x) => !Object.hasOwn(Object.prototype, x));
const modelId = text.refine((x) => !Object.hasOwn(Object.prototype, x));
export const effortSchema = identifier;
const protocol = z.enum(["responses", "chat_completions"]);
const authMethod = z.enum(["chatgpt_oauth", "api_key", "none"]);
const endpoint = text.refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    /^https?:\/\//.test(value) &&
    !!url.hostname &&
    !url.username &&
    !url.password &&
    !/[?#\\]/.test(value)
  );
}, "Expected an HTTP(S) API root without credentials, query or fragment");

export const modelRefSchema = z.strictObject({
  type: identifier,
  instance: identifier,
  model: modelId,
  options: z
    .strictObject({ reasoningEffort: effortSchema.nullable().optional() })
    .optional(),
});
export type ModelRef = z.infer<typeof modelRefSchema>;

export const capabilitiesSchema = z.strictObject({
  json: z.boolean().optional(),
  tools: z.boolean().optional(),
  toolsWithJson: z.boolean().optional(),
  reasoning: z.boolean().optional(),
});
const positive = z.int().positive();
const description = z.strictObject({
  name: text.optional(),
  capabilities: capabilitiesSchema.optional(),
  limits: z
    .strictObject({
      contextWindowTokens: positive.optional(),
      maxInputTokens: positive.optional(),
      maxOutputTokens: positive.optional(),
    })
    .optional(),
  parameters: z
    .strictObject({
      reasoningEffort: z
        .strictObject({
          choices: z.array(effortSchema),
          default: effortSchema.optional(),
        })
        .refine(
          ({ choices, default: d }) =>
            new Set(choices).size === choices.length &&
            (d === undefined || choices.includes(d)),
          "Invalid effort choices or default",
        )
        .optional(),
    })
    .optional(),
});
export const modelSchema = description.extend({ id: modelId });
export type Model = z.infer<typeof modelSchema>;
const modelMap = z.record(modelId, description);
export const providerInstanceSchema = z
  .strictObject({
    name: text.optional(),
    authMethod: authMethod.optional(),
    baseUrl: endpoint.optional(),
    protocol: protocol.optional(),
    organizationId: identifier.optional(),
    projectId: identifier.optional(),
    models: modelMap.optional(),
    modelHints: modelMap.optional(),
  })
  .refine(
    (v) => !(v.models && v.modelHints),
    "Use either models or modelHints",
  );
export type ProviderInstance = z.infer<typeof providerInstanceSchema>;
export const projectProvidersSchema = z.record(
  identifier,
  z.record(
    identifier,
    providerInstanceSchema.safeExtend({
      apiKeyEnv: z
        .string()
        .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/)
        .optional(),
    }),
  ),
);
export const providersSchema = z.strictObject({
  schemaVersion: z.literal(1),
  providers: z.record(identifier, z.record(identifier, providerInstanceSchema)),
});
const field = z
  .strictObject({
    type: z.enum(["string", "url"]),
    fixed: text.optional(),
    required: z.boolean().optional(),
    choices: z.array(text).min(1).optional(),
    default: text.optional(),
    advanced: z.boolean().optional(),
  })
  .refine(
    (f) =>
      f.fixed !== undefined
        ? !f.required && !f.choices && f.default === undefined
        : (!f.choices || new Set(f.choices).size === f.choices.length) &&
          (f.default === undefined ||
            (!f.required && (!f.choices || f.choices.includes(f.default)))),
    "Invalid field rule",
  );
export type ProviderField = z.infer<typeof field>;
const catalogSource = z.enum(["shared", "account", "manual"]);
export const catalogSchema = z.strictObject({
  schemaVersion: z.literal(2),
  revision: positive,
  providers: z.record(
    identifier,
    z.strictObject({
      name: text,
      fields: z.record(identifier, field),
      catalog: z.strictObject({
        source: catalogSource,
        allowManualIds: z.boolean(),
        modelsByProtocol: z.record(identifier, modelMap),
      }),
    }),
  ),
});
export type ProviderCatalog = z.infer<typeof catalogSchema>;
export const providerKey = z.strictObject({
  type: identifier,
  instance: identifier,
});
export const providerQuery = providerKey
  .partial()
  .extend({ refresh: z.boolean().optional() });
export const removeInput = providerKey.extend({
  previous: providerInstanceSchema.optional(),
});
export const saveInput = removeInput.extend({
  instance: identifier.optional(),
  create: z.boolean(),
  config: providerInstanceSchema,
});
export const connectionSchema = providerKey.extend({
  dataDir: text,
  projectKey: z.strictObject({ directory: text, variable: text }).optional(),
  authMethod,
  protocol,
  baseUrl: endpoint,
  organizationId: identifier.optional(),
  projectId: identifier.optional(),
});
export type ProviderConnection = z.infer<typeof connectionSchema>;
export const catalogStatusSchema = z.enum([
  "not_loaded",
  "synced",
  "stale",
  "error",
]);
export const providerInfoSchema = connectionSchema
  .omit({
    dataDir: true,
    projectKey: true,
    organizationId: true,
    projectId: true,
  })
  .extend({
    name: text,
    config: providerInstanceSchema,
    status: z.enum(["authorized", "required", "none", "unavailable"]),
    models: z.array(modelSchema),
    candidates: z.array(modelSchema),
    catalogSource,
    catalogStatus: catalogStatusSchema.optional(),
    catalogError: z.string().optional(),
  });
export type ProviderInfo = z.infer<typeof providerInfoSchema>;
