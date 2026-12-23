import { z } from "zod";

const limits = new Set([
  "min_length",
  "max_length",
  "length_equals",
  "greater_than",
  "less_than",
  "multiple_of",
  "number_format",
]);

// A successful JSON Schema export alone cannot detect refinements, coercion,
// stripping, or in-place transforms. Check the Zod 4 definitions before export.
function check(
  schema: z.ZodType,
  field: boolean,
  path: string[],
  active: Set<z.ZodType>,
) {
  function reject(rule: string): never {
    throw new Error(
      `Unsupported Workflow schema at ${path.join(".") || "root"}: ${rule}`,
    );
  }
  function child(value: unknown, key: string, optional = false) {
    if (!(value instanceof z.ZodType)) return reject("expected a Zod schema");
    check(value, optional, [...path, key], active);
  }
  if (active.has(schema)) reject("recursive schema");
  active.add(schema);
  const def = schema.def;
  if ("coerce" in def && def.coerce) reject("coercion");
  for (const key of Object.keys(schema.meta() ?? {}))
    if (key !== "description" && key !== "title") reject(`metadata '${key}'`);
  for (const {
    _zod: { def: rule },
  } of def.checks ?? []) {
    // The built-in length guard belongs to the Loom's copy of Zod.
    if (
      rule.when &&
      (!(schema instanceof z.ZodString || schema instanceof z.ZodArray) ||
        rule.when !== schema.min(0).def.checks?.at(-1)?._zod.def.when)
    )
      reject("conditional check");
    if (limits.has(rule.check)) continue;
    if (
      rule.check === "string_format" &&
      "format" in rule &&
      rule.format === "regex" &&
      "pattern" in rule &&
      rule.pattern instanceof RegExp &&
      !/[^u]/.test(rule.pattern.flags)
    )
      continue;
    reject(`${rule.check}; put conversions and custom checks in Map or Code`);
  }
  if (schema instanceof z.ZodObject) {
    if (!(schema.def.catchall instanceof z.ZodNever))
      reject("use z.strictObject() to preserve all fields");
    // Reading schema.shape resolves field getters, including recursive ones.
    const shape = z.util.rawShape(schema.def);
    if (!shape) return reject("dynamic object shape");
    for (const [key, descriptor] of Object.entries(
      Object.getOwnPropertyDescriptors(shape),
    )) {
      if (descriptor.get) reject("dynamic object fields");
      child(descriptor.value, key, true);
    }
  } else if (schema instanceof z.ZodArray) child(schema.element, "items");
  else if (schema instanceof z.ZodTuple) {
    for (const [i, item] of schema.def.items.entries()) child(item, String(i));
    if (schema.def.rest) child(schema.def.rest, "rest");
  } else if (schema instanceof z.ZodRecord) {
    if (
      !(schema.keyType instanceof z.ZodString) ||
      schema.keyType.def.checks?.length ||
      "format" in schema.keyType.def ||
      schema.keyType.def.coerce
    )
      reject("use z.string() record keys");
    child(schema.valueType, "value");
  } else if (schema instanceof z.ZodUnion) {
    for (const [i, option] of schema.options.entries())
      child(option, String(i));
  } else if (
    schema instanceof z.ZodOptional ||
    schema instanceof z.ZodExactOptional
  ) {
    if (!field) reject("optional values are only allowed on object fields");
    child(schema.unwrap(), "optional");
  } else if (
    schema instanceof z.ZodReadonly ||
    schema instanceof z.ZodNullable
  ) {
    child(schema.unwrap(), schema.type, field);
  } else if (schema instanceof z.ZodString) {
    if ("format" in def) reject(`string format '${String(def.format)}'`);
  } else if (schema instanceof z.ZodLiteral) {
    for (const value of schema.values)
      if (
        value === undefined ||
        typeof value === "bigint" ||
        (typeof value === "number" && !Number.isFinite(value))
      )
        reject("non-JSON literal");
  } else if (
    !(
      schema instanceof z.ZodNumber ||
      schema instanceof z.ZodBoolean ||
      schema instanceof z.ZodNull ||
      schema instanceof z.ZodEnum
    )
  )
    reject(schema.type);
  active.delete(schema);
}

export function workflowSchemaShape(schema: z.ZodType) {
  check(schema, false, [], new Set());
  return z
    .record(z.string(), z.json())
    .parse(z.toJSONSchema(schema, { target: "draft-2020-12", io: "input" }));
}

export const workflowContractSchema = z
  .instanceof(z.ZodType)
  .superRefine((schema, ctx) => {
    try {
      workflowSchemaShape(schema);
    } catch (error) {
      ctx.addIssue({
        code: "custom",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  });
