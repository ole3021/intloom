import { readFile } from "node:fs/promises";
import { posix } from "node:path";
import { parse, type AnyNode, type Expression } from "acorn";
import {
  relativePathSchema,
  type CompiledLoom,
} from "@intloom/loom-sdk/framework";

type Operation = NonNullable<CompiledLoom["fileOperations"]>[number];

// Only literal paths and stable directory prefixes are useful before a Run.
// Never evaluate a Loom expression with a fabricated input.
export async function fileOperations(modules: readonly string[]) {
  const found = new Map<string, Operation>();
  for (const file of modules) {
    const source = await readFile(file, "utf8");
    if (!source.includes(".fs")) continue;
    const program = parse(source, {
      ecmaVersion: "latest",
      sourceType: "module",
    });
    const joins = new Set<string>();
    const paths = new Set<string>();
    for (const item of program.body) {
      if (
        item.type !== "ImportDeclaration" ||
        !["node:path", "path"].includes(String(item.source.value))
      )
        continue;
      for (const spec of item.specifiers) {
        if (spec.type !== "ImportSpecifier") paths.add(spec.local.name);
        else if (
          spec.imported.type === "Identifier" &&
          spec.imported.name === "join"
        )
          joins.add(spec.local.name);
      }
    }
    const constants = new Map<string, string>();
    // A NUL cannot occur in a valid path. Keep only the portion before
    // the first unknown part of a template or join.
    const unknown = "\0";
    function value(expr: Expression): string {
      if (expr.type === "Literal" && typeof expr.value === "string")
        return expr.value;
      if (expr.type === "Identifier")
        return constants.get(expr.name) ?? unknown;
      if (expr.type === "TemplateLiteral") {
        return expr.quasis
          .map((part, i) => {
            const next = expr.expressions[i];
            return (part.value.cooked ?? unknown) + (next ? value(next) : "");
          })
          .join("");
      }
      if (expr.type === "CallExpression") {
        const fn = expr.callee;
        if (
          (fn.type === "Identifier" && joins.has(fn.name)) ||
          (fn.type === "MemberExpression" &&
            fn.object.type === "Identifier" &&
            paths.has(fn.object.name) &&
            fn.property.type === "Identifier" &&
            fn.property.name === "join")
        ) {
          return expr.arguments
            .map((arg) => (arg.type === "SpreadElement" ? unknown : value(arg)))
            .join("/");
        }
      }
      return unknown;
    }
    function forget(binding: AnyNode) {
      if (binding.type === "Identifier") constants.delete(binding.name);
      else if (binding.type === "AssignmentPattern") forget(binding.left);
      else if (binding.type === "RestElement") forget(binding.argument);
      else if (binding.type === "ObjectPattern") {
        for (const prop of binding.properties)
          forget(prop.type === "RestElement" ? prop.argument : prop.value);
      } else if (binding.type === "ArrayPattern") {
        for (const el of binding.elements) if (el) forget(el);
      }
    }
    function visit(node: AnyNode) {
      const fn =
        node.type === "FunctionDeclaration" ||
        node.type === "FunctionExpression" ||
        node.type === "ArrowFunctionExpression";
      const scope =
        fn || node.type === "BlockStatement" ? new Map(constants) : undefined;
      if (fn) for (const param of node.params) forget(param);
      if (node.type === "VariableDeclaration") {
        for (const { id, init } of node.declarations) {
          forget(id);
          if (node.kind === "const" && id.type === "Identifier" && init)
            constants.set(id.name, value(init));
        }
      }
      if (
        node.type === "CallExpression" &&
        node.callee.type === "MemberExpression"
      ) {
        const { object, property } = node.callee;
        const options = node.arguments[0];
        if (
          !node.callee.computed &&
          object.type === "MemberExpression" &&
          !object.computed &&
          object.property.type === "Identifier" &&
          object.property.name === "fs" &&
          property.type === "Identifier" &&
          options?.type === "ObjectExpression"
        ) {
          const action = property.name === "save" ? "write" : property.name;
          if (action === "write" || action === "mkdir" || action === "remove")
            for (const option of options.properties.slice().reverse()) {
              if (option.type === "SpreadElement" || option.computed) break;
              if (
                !(
                  option.key.type === "Identifier" && option.key.name === "path"
                ) &&
                !(option.key.type === "Literal" && option.key.value === "path")
              )
                continue;
              const raw = value(option.value as Expression);
              const prefix = raw.split(unknown)[0] ?? "";
              const dynamic = prefix !== raw;
              const relative = dynamic
                ? prefix.slice(0, prefix.lastIndexOf("/") + 1)
                : prefix;
              if (!relativePathSchema.safeParse(relative).success) break;
              const path = posix.normalize(relative).replace(/\/$/, "");
              const kind =
                dynamic || action === "mkdir"
                  ? "directory"
                  : action === "remove"
                    ? "path"
                    : "file";
              found.set(`${path}:${kind}:${action}`, { action, path, kind });
              break;
            }
        }
      }
      for (const child of Object.values(node)) {
        if (Array.isArray(child)) {
          for (const item of child) if (item?.type) visit(item);
        } else if (child?.type) visit(child);
      }
      if (scope) {
        constants.clear();
        for (const [key, val] of scope) constants.set(key, val);
      }
    }
    visit(program);
  }
  return [...found.keys()].sort().map((key) => found.get(key) as Operation);
}
