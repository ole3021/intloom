import type { CompilerIssue } from "../contracts.ts";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

export function isWithin(root: string, path: string): boolean {
  const local = relative(root, path);
  return (
    local === "" ||
    (!isAbsolute(local) && local !== ".." && !local.startsWith(`..${sep}`))
  );
}

export function packagePath(path: string): string {
  return path.split(sep).join("/");
}

export function importPackageName(specifier: string): string {
  return specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");
}

export function selfReferenceIssue(
  file: string,
  specifier: string,
  origin: "Runtime import" | "Declaration reference",
): CompilerIssue {
  return {
    code: "PACKAGE_SELF_REFERENCE",
    file,
    message: `${origin} '${specifier}' refers to this Loom by its own package name.`,
    suggestion: "Use a relative path to the file inside the Loom.",
  };
}

export interface ResolvedReference {
  readonly source: string;
  readonly module: string;
  readonly export: string;
}

export async function resolveReference(
  root: string,
  reference: string,
  field: "entry" | "agent" | "fromEntryInput",
  diagnostics: CompilerIssue[],
): Promise<ResolvedReference | undefined> {
  const [local = "", name = "default"] = reference.split("#");
  const source = resolve(root, local);
  try {
    if (
      !isWithin(await realpath(root), await realpath(source)) ||
      !(await stat(source)).isFile()
    ) {
      diagnostics.push({
        code: "INVALID_REFERENCE",
        file: resolve(root, "loom.yaml"),
        path: [field],
        message: `Module '${local}' must be a file inside this Loom package`,
      });
      return;
    }
  } catch (error) {
    diagnostics.push({
      code: "MISSING_MODULE",
      suggestion: "Check the module path in loom.yaml.",
      file: resolve(root, "loom.yaml"),
      path: [field],
      message: error instanceof Error ? error.message : String(error),
    });
    return;
  }
  return {
    source,
    module: `./${packagePath(relative(root, source))
      .replace(/\.mts$/, ".mjs")
      .replace(/\.ts$/, ".js")}`,
    export: name,
  };
}
