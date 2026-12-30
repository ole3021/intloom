import {
  type CompiledLoom,
  type CompiledEntry,
  formatStepPath,
  walkWorkflow,
} from "@intloom/loom-sdk/framework";
import { entryLabel } from "../operations/entries.ts";
import { messages as m } from "./messages.ts";

function shape(
  schema: NonNullable<CompiledEntry["definition"]["input"]["schema"]>[string],
): string {
  if (!schema || typeof schema !== "object" || Array.isArray(schema))
    return "JSON";
  const union = schema.anyOf ?? schema.oneOf;
  if (Array.isArray(union)) return union.map(shape).join(" | ");
  if (schema.properties && typeof schema.properties === "object") {
    const required = Array.isArray(schema.required) ? schema.required : [];
    const fields = Object.keys(schema.properties).map((key) =>
      required.includes(key) ? key : `${key}?`,
    );
    return `{ ${fields.join(", ")} }`;
  }
  if (schema.type === "array" && schema.items)
    return `Array<${shape(schema.items)}>`;
  if ("const" in schema) return JSON.stringify(schema.const);
  return typeof schema.type === "string" ? schema.type : "JSON";
}

export function inspectionText({
  name,
  entries,
  defaultEntry,
  package: pkg,
}: Pick<CompiledLoom, "name" | "entries" | "defaultEntry" | "package">) {
  const lines = [`${name}  ${pkg.name}@${pkg.version}`];
  for (const [id, { entry, definition, tools }] of Object.entries(entries)) {
    const { input, result, steps, requiredPurposes } = definition;
    const label = entryLabel({ entryId: id }, defaultEntry);
    lines.push("", `${m.entryId}  ${label}  ${entry.kind}`);
    lines.push(
      `  ${m.input}  ${input.schema ? shape(input.schema) : input.kind}`,
    );
    if (result) lines.push(`  ${m.returned}  ${shape(result.schema)}`);
    if (requiredPurposes.length)
      lines.push(
        `  ${m.requiredPurposes}  ${requiredPurposes.join(m.listSep)}`,
      );
    if (tools?.entry)
      lines.push(
        `  ${m.tool}  ${tools.entry.map((tool) => tool.name).join(m.listSep)}`,
      );
    for (const { node, path } of walkWorkflow(steps ?? [])) {
      const key = formatStepPath(path, "static");
      const parts = [key, node.kind];
      if (node.label) parts.push(node.label);
      if (node.kind === "workflow")
        parts.push(
          `${shape(node.input.schema)} → ${shape(node.result.schema)}`,
        );
      if (node.kind === "agent") {
        parts.push(node.agent.modelPurpose);
        if (node.agent.suggestion)
          parts.push(`reasoningEffort=${node.agent.suggestion.value}`);
        const names = tools?.steps?.[key]?.map((tool) => tool.name);
        if (names?.length) parts.push(`${m.tool}: ${names.join(m.listSep)}`);
      }
      if (node.kind === "forEach") {
        if (node.map) parts.push("map");
        if (node.reduce) parts.push("reduce");
      }
      if (node.kind === "repeat") {
        parts.push(`max=${node.max}`);
        if (node.onLimit) parts.push(`onLimit → ${node.onLimit}`);
      }
      if ("inputTransform" in node && node.inputTransform)
        parts.push("input.transform");
      if ("outputTransform" in node && node.outputTransform)
        parts.push("output.transform");
      if ("route" in node && node.route) {
        const { route } = node;
        if (typeof route === "string") parts.push(`→ ${route}`);
        else {
          parts.push("by" in route ? `by ${route.by}` : "select");
          parts.push(
            Object.entries(route.cases)
              .map(([key, target]) => `${key} → ${target}`)
              .join(m.listSep),
          );
        }
      }
      lines.push("  ".repeat(path.length) + parts.join("  "));
    }
  }
  return lines;
}
