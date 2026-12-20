import type { JsonValue } from "@intloom/loom-sdk/framework";

function visit(
  value: unknown,
  ancestors: Set<object>,
  copy: boolean,
): JsonValue {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  )
    return value;
  if (typeof value !== "object")
    throw new TypeError("Expected a JSON value with finite numbers");
  if (ancestors.has(value))
    throw new TypeError("JSON values cannot contain cycles");
  ancestors.add(value);
  let result: JsonValue;
  if (Array.isArray(value)) {
    const items: JsonValue[] = [];
    for (let i = 0; i < value.length; i++) {
      const child = visit(value[i], ancestors, copy);
      if (copy) items.push(child);
    }
    result = items;
  } else {
    if (
      Object.getPrototypeOf(value) !== Object.prototype &&
      Object.getPrototypeOf(value) !== null
    )
      throw new TypeError("Expected a plain JSON object or array");
    const fields: Record<string, JsonValue> = {};
    for (const [key, item] of Object.entries(value)) {
      const child = visit(item, ancestors, copy);
      if (copy)
        Object.defineProperty(fields, key, {
          value: child,
          enumerable: true,
          configurable: true,
          writable: true,
        });
    }
    result = fields;
  }
  ancestors.delete(value);
  return result;
}

export function snapshotJsonValue(value: unknown): JsonValue {
  return visit(value, new Set(), true);
}

export function assertJsonValue(value: unknown): asserts value is JsonValue {
  visit(value, new Set(), false);
}

export function jsonText(value: unknown): string {
  assertJsonValue(value);
  return JSON.stringify(value);
}
