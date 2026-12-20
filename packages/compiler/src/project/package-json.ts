import {
  getNodePath,
  getNodeValue,
  type Node,
  type ParseError,
  parseTree,
} from "jsonc-parser";
import type { CompilerIssue } from "../contracts.ts";

export function parsePackageJson(
  text: string,
  diagnostics: CompilerIssue[],
): unknown {
  const errors: ParseError[] = [];
  const root = parseTree(text, errors, {
    disallowComments: true,
    allowTrailingComma: false,
  });

  function location(offset: number) {
    const lines = text.slice(0, offset).split(/\r\n?|\n/);
    return {
      file: "package.json",
      line: lines.length,
      column: (lines.at(-1)?.length ?? 0) + 1,
    };
  }

  if (!root || errors.length) {
    diagnostics.push({
      code: "INVALID_JSON",
      ...location(errors[0]?.offset ?? 0),
      message: "Invalid JSON in package.json.",
    });
    return;
  }

  // Materializing the object first would discard earlier values of repeated keys.
  const before = diagnostics.length;
  function checkKeys(node: Node) {
    if (node.type === "array") {
      node.children?.forEach(checkKeys);
      return;
    }
    if (node.type !== "object") return;
    const keys = new Set<string>();
    for (const property of node.children ?? []) {
      const [key, value] = property.children as [Node, Node];
      if (keys.has(key.value)) {
        diagnostics.push({
          code: "DUPLICATE_JSON_KEY",
          ...location(key.offset),
          path: getNodePath(key),
          message: "Duplicate property in package.json.",
          suggestion:
            "Keep only one declaration of this property in the same object.",
        });
      }
      keys.add(key.value);
      checkKeys(value);
    }
  }
  checkKeys(root);
  if (diagnostics.length === before) return getNodeValue(root);
}
