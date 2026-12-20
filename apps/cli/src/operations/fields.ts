import type { LoomInputDescription } from "@intloom/kernel";
import type { Loaded } from "./workspace.ts";

type Schema = Readonly<Record<string, unknown>>;
export type Field = {
  key: string;
  label?: string;
  placeholder?: string;
  enumLabels?: Record<string, string>;
  multiline?: boolean;
  paths?: { array: boolean; min: number; max: number };
  required: boolean;
  kind:
    | "string"
    | "number"
    | "integer"
    | "boolean"
    | "file"
    | "folder"
    | "json";
  description: string;
  choices: string[];
};

function object(value: unknown): value is Schema {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function stringChoices(schema: Schema): string[] {
  const branches = schema.anyOf ?? schema.oneOf ?? [schema];
  if (!Array.isArray(branches)) return [];
  const values = new Set<string>();
  for (const branch of branches) {
    if (!object(branch)) return [];
    if (typeof branch.const === "string") values.add(branch.const);
    else if (Array.isArray(branch.enum)) {
      for (const item of branch.enum) {
        if (typeof item !== "string") return [];
        values.add(item);
      }
    } else return [];
  }
  return [...values];
}

// The Kernel supplies an optional JSON Schema hint. Only project simple object
// branches into controls. The original Loom still validates the submitted value.
export function fieldGroups({
  schema,
  display,
}: LoomInputDescription): Field[][] {
  if (!schema) return [];
  const alternatives = schema.anyOf ?? schema.oneOf ?? [schema];
  if (!Array.isArray(alternatives)) return [];
  const result: Field[][] = [];
  for (const branch of alternatives) {
    if (
      !object(branch) ||
      branch.type !== "object" ||
      !object(branch.properties)
    )
      return [];
    const fields: Field[] = [];
    for (const [key, raw] of Object.entries(branch.properties)) {
      if (!object(raw)) return [];
      const { type, items, prefixItems } = raw;
      const hint = display?.fields?.[key];
      const control = hint?.control;
      const choices = stringChoices(raw);
      let kind: Field["kind"] = choices.length ? "string" : "json";
      if (
        type === "string" ||
        type === "number" ||
        type === "integer" ||
        type === "boolean"
      )
        kind = type;
      const strings =
        type === "array" &&
        ((object(items) && items.type === "string") ||
          (Array.isArray(prefixItems) &&
            prefixItems.length === 1 &&
            object(prefixItems[0]) &&
            prefixItems[0].type === "string"));
      if (
        (strings || type === "string") &&
        (control === "file" || control === "folder")
      )
        kind = control;
      else if (strings && (key === "files" || key === "folders"))
        kind = key === "files" ? "file" : "folder";
      fields.push({
        key,
        kind,
        ...(hint?.label && { label: hint.label }),
        ...(hint?.placeholder && { placeholder: hint.placeholder }),
        ...(hint?.enumLabels && { enumLabels: hint.enumLabels }),
        ...(kind === "string" && {
          multiline: control ? control === "multiline" : key === "prompt",
        }),
        ...((kind === "file" || kind === "folder") && {
          paths: {
            array: strings,
            min: strings
              ? typeof raw.minItems === "number"
                ? raw.minItems
                : 0
              : 1,
            max: strings
              ? typeof raw.maxItems === "number"
                ? raw.maxItems
                : raw.items === false
                  ? 1
                  : Infinity
              : 1,
          },
        }),
        required:
          Array.isArray(branch.required) && branch.required.includes(key),
        description:
          hint?.description ??
          (typeof raw.description === "string" ? raw.description : ""),
        choices,
      });
    }
    result.push(fields);
  }
  return result;
}

export function visibleFields({
  input,
  entryKind,
}: Pick<Loaded, "input" | "entryKind">) {
  const groups = fieldGroups(input);
  if (entryKind !== "agent" || input.kind !== "default") return groups;
  return groups.map((fields) => fields.filter((f) => f.key === "prompt"));
}

export function pathInput(field: Field, paths: string[]) {
  const limits = field.paths;
  if (
    !limits ||
    !paths.length ||
    paths.length < limits.min ||
    paths.length > limits.max
  )
    return;
  return limits.array ? paths : paths[0];
}

export function parseScalar(field: Field, raw: string) {
  if (field.kind === "string") return raw;
  if (field.kind === "boolean") {
    if (raw === "true" || raw === "false") return raw === "true";
  } else if (field.kind === "integer" || field.kind === "number") {
    const n = Number(raw);
    if (
      /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(raw) &&
      Number.isFinite(n) &&
      (field.kind !== "integer" || Number.isSafeInteger(n))
    )
      return n;
  }
}
