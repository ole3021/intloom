import { z } from "zod";
import type { LoomInput } from "./input.ts";
import type { ReadIssue } from "./read.ts";

type Keys<T> = T extends object
  ? string extends keyof T
    ? never
    : keyof T & string
  : never;
type Field<T, K> = T extends unknown
  ? K extends keyof T
    ? T[K]
    : never
  : never;
type PathControl = "file" | "folder";
type Editor<T> = [T] extends [never]
  ? unknown
  : [T] extends [string]
    ? string extends T
      ?
          | { control?: "text" | "multiline"; placeholder?: string }
          | { control: PathControl; placeholder?: never }
      : { enumLabels?: Partial<Record<Extract<T, string>, string>> }
    : [T] extends [number]
      ? { placeholder?: string }
      : [T] extends [readonly (infer Item)[]]
        ? {
            control?: [T] extends [readonly string[]] ? PathControl : never;
            items?: number extends T["length"]
              ? Display<Item>
              : T["length"] extends 1
                ? Display<Item>
                : never;
          }
        : [Extract<T, readonly unknown[]>] extends [never]
          ? [T] extends [object]
            ? [Keys<T>] extends [never]
              ? unknown
              : { fields?: { [K in Keys<T>]?: Display<Field<T, K>> } }
            : unknown
          : unknown;
type Display<T> = { label?: string; description?: string } & (unknown extends T
  ? unknown
  : Editor<NonNullable<T>>);
export type InputDescription<S extends z.ZodType | undefined = undefined> =
  Display<S extends z.ZodType ? z.input<S> : LoomInput>;

export interface InputDisplay {
  label?: string;
  description?: string;
  placeholder?: string;
  control?: "text" | "multiline" | PathControl;
  enumLabels?: Record<string, string>;
  fields?: Record<string, InputDisplay>;
  items?: InputDisplay;
}
const text = z.string().regex(/\S/u);
export const inputDisplaySchema: z.ZodType<InputDisplay> = z.strictObject({
  label: text.exactOptional(),
  description: text.exactOptional(),
  placeholder: text.exactOptional(),
  control: z.enum(["text", "multiline", "file", "folder"]).exactOptional(),
  enumLabels: z.record(z.string(), text).exactOptional(),
  get fields() {
    return z.record(z.string(), inputDisplaySchema).exactOptional();
  },
  get items() {
    return inputDisplaySchema.exactOptional();
  },
});

type Shape = Record<string, unknown>;
function object(value: unknown): value is Shape {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// Follow the author's finite display tree. Opaque schema nodes retain a JSON editor.
export function displayIssues(
  display: InputDisplay,
  root: Shape | undefined,
): ReadIssue[] {
  const issues: ReadIssue[] = [];
  function branches(node: unknown): Shape[] {
    if (!object(node)) return [];
    if (node.$ref === "#" && root && root !== node) return [root];
    const variants = node.anyOf ?? node.oneOf;
    if (Array.isArray(variants)) return variants.flatMap(branches);
    return node.type === "null" ? [] : [node];
  }
  function visit(hint: InputDisplay, nodes: Shape[], path: string[]) {
    const issue = (key: string, message: string) =>
      issues.push({
        code: "INVALID_INPUT_DESCRIPTION",
        path: ["inputDescription", ...path, key],
        message,
      });
    const typed = nodes.filter((node) => typeof node.type === "string");
    const freeString = (node: Shape) =>
      node.type === "string" && !node.enum && node.const === undefined;
    const items = (node: Shape) =>
      Array.isArray(node.prefixItems) ? node.prefixItems : [node.items];
    if (hint.control) {
      const picker = hint.control === "file" || hint.control === "folder";
      if (
        typed.some(
          (node) =>
            !freeString(node) &&
            !(
              picker &&
              node.type === "array" &&
              items(node).flatMap(branches).every(freeString)
            ),
        )
      )
        issue(
          "control",
          "Choose a control compatible with every input branch.",
        );
      if (picker && hint.placeholder)
        issue("placeholder", "Path controls do not use placeholders.");
    }
    if (
      hint.placeholder &&
      typed.some(
        (node) =>
          !freeString(node) &&
          node.type !== "number" &&
          node.type !== "integer",
      )
    )
      issue(
        "placeholder",
        "Use a placeholder for a free text or numeric input.",
      );
    if (hint.enumLabels) {
      const choices = nodes.flatMap((node) =>
        Array.isArray(node.enum) ? node.enum : [node.const],
      );
      if (
        typed.some(
          (node) =>
            node.type !== "string" || (!node.enum && node.const === undefined),
        ) ||
        (nodes.length &&
          Object.keys(hint.enumLabels).some((key) => !choices.includes(key)))
      )
        issue("enumLabels", "Label only existing string choices.");
    }
    if (hint.items) {
      if (
        typed.some((node) => node.type !== "array" || items(node).length !== 1)
      )
        issue("items", "Describe an array or a single-element tuple.");
      visit(hint.items, nodes.flatMap(items).flatMap(branches), [
        ...path,
        "items",
      ]);
    }
    if (hint.fields) {
      if (typed.some((node) => node.type !== "object"))
        issue("fields", "Describe fields of an object.");
      for (const [name, child] of Object.entries(hint.fields)) {
        const fields = nodes.map((node) => node.properties).filter(object);
        const matches = fields.filter((map) => Object.hasOwn(map, name));
        if (fields.length && !matches.length)
          issue(
            "fields",
            `Unknown input field '${name}'. Use the original schema key.`,
          );
        else
          visit(
            child,
            matches.flatMap((map) => branches(map[name])),
            [...path, "fields", name],
          );
      }
    }
  }
  visit(display, branches(root), []);
  return issues;
}
