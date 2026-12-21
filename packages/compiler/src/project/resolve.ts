import type { CompilerIssue } from "../contracts.ts";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

export async function resolveProjectRoot(
  projectDir: string,
): Promise<string | CompilerIssue> {
  try {
    const root = await realpath(resolve(projectDir));
    if ((await stat(root)).isDirectory()) return root;
    return {
      code: "PROJECT_ERROR",
      message: `'${projectDir}' is not a directory.`,
      suggestion: "Pass the directory containing loom.yaml and package.json.",
    };
  } catch (error) {
    return {
      code: "PROJECT_ERROR",
      message: `Cannot resolve project directory '${projectDir}' (${(error as NodeJS.ErrnoException).code}).`,
      suggestion: "Check that the directory exists and is accessible.",
    };
  }
}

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

export function isPrivateProjectPath(local: string): boolean {
  return local
    .split("/")
    .some(
      (part) =>
        [".git", ".npmrc", ".design-notes", ".intloom"].includes(part) ||
        /^\.env(?:$|\.)/.test(part),
    );
}

export async function realpathIfPresent(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return path;
  }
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
  field:
    | "entry"
    | "agent"
    | "fromEntryInput"
    | ["migrations", string]
    | ["entries", string]
    | ["entries", string, "fromEntryInput"],
  diagnostics: CompilerIssue[],
): Promise<ResolvedReference | undefined> {
  const [local = "", name = "default"] = reference.split("#");
  const source = resolve(root, local);
  try {
    if (
      (await realpath(source)) !== source ||
      !isWithin(root, source) ||
      !(await stat(source)).isFile()
    ) {
      diagnostics.push({
        code: "INVALID_REFERENCE",
        file: resolve(root, "loom.yaml"),
        path: Array.isArray(field) ? field : [field],
        message: `Module '${local}' must be a file inside this Loom package`,
        suggestion:
          "Use the exact path to a regular TypeScript file without symbolic links.",
      });
      return;
    }
  } catch (error) {
    diagnostics.push({
      code: "MISSING_MODULE",
      suggestion: "Check the module path in loom.yaml.",
      file: resolve(root, "loom.yaml"),
      path: Array.isArray(field) ? field : [field],
      message: `Cannot resolve module '${local}' (${(error as NodeJS.ErrnoException).code}).`,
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
