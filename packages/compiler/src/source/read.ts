import type { CompilerIssue } from "../contracts.ts";
import { readFile } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { join } from "node:path";
import {
  loomDeclarationSchema,
  loomIdSchema,
  type LoomDeclaration,
  packageIdentitySchema,
} from "@intloom/loom-sdk/framework";
import npa from "npm-package-arg";
import { satisfies } from "semver";
import { LineCounter, parseDocument } from "yaml";
import { z } from "zod";
import { parsePackageJson } from "./package-json.ts";

const dependenciesSchema = z.record(z.string(), z.string());
const packageSchema = packageIdentitySchema.strip().extend({
  type: z.literal("module"),
  dependencies: dependenciesSchema.optional(),
  devDependencies: dependenciesSchema.optional(),
  engines: dependenciesSchema.optional(),
  description: z.string().optional(),
  license: z.string().optional(),
  private: z.boolean().optional(),
  author: z
    .union([
      z.string(),
      z.object({
        name: z.string(),
        email: z.string().optional(),
        url: z.string().optional(),
      }),
    ])
    .optional(),
  repository: z
    .union([
      z.string(),
      z.object({
        type: z.string(),
        url: z.string(),
        directory: z.string().optional(),
      }),
    ])
    .optional(),
  homepage: z.string().optional(),
  keywords: z.array(z.string()).optional(),
  bugs: z
    .union([
      z.string(),
      z.object({ url: z.string().optional(), email: z.string().optional() }),
    ])
    .optional(),
});

export interface SourceMetadata {
  /** Absolute source directory with symlinks resolved at the compiler boundary. */
  readonly root: string;
  readonly declaration: LoomDeclaration;
  readonly package: Omit<z.infer<typeof packageSchema>, "devDependencies">;
  readonly dependencies: ReadonlyMap<
    string,
    { name: string; range: string | null }
  >;
  readonly declaresNodeTypes: boolean;
}

export function schemaDiagnostics(
  error: z.ZodError,
  file: string,
): CompilerIssue[] {
  return error.issues.map((issue) => ({
    code: "INVALID_DECLARATION",
    file,
    path: issue.path.map((part) =>
      typeof part === "symbol" ? String(part) : part,
    ),
    message: issue.message,
    ...(issue.code === "unrecognized_keys" && issue.keys.includes("inputSchema")
      ? {
          suggestion:
            "Declare the public schema in the entry module using entry({ inputSchema, component }).",
        }
      : file === "loom.yaml" &&
          ["entry", "entries", "agent", "mapInput"].includes(
            String(issue.path[0]),
          )
        ? {
            suggestion:
              "Select a local TypeScript implementation such as ./main.ts or ./agents/planner.mts#planner.",
          }
        : {}),
  }));
}

async function readDeclaration<T>(
  root: string,
  file: "loom.yaml" | "package.json",
  schema: z.ZodType<T>,
  diagnostics: CompilerIssue[],
): Promise<T | undefined> {
  let text: string;
  try {
    text = await readFile(join(root, file), "utf8");
  } catch (error) {
    diagnostics.push({
      code: "SOURCE_ERROR",
      file,
      message: `Cannot read ${file} (${(error as NodeJS.ErrnoException).code}).`,
      suggestion: `Check that ${file} is a readable file in the source directory.`,
    });
    return;
  }
  let value: unknown;
  if (file === "loom.yaml") {
    try {
      const lineCounter = new LineCounter();
      const document = parseDocument(text, {
        lineCounter,
        prettyErrors: false,
      });
      for (const error of document.errors) {
        const { line, col } = lineCounter.linePos(error.pos[0]);
        diagnostics.push({
          code: "INVALID_YAML",
          file,
          line,
          column: col,
          message: error.message,
        });
      }
      if (document.errors.length) return;
      value = document.toJS();
    } catch (error) {
      diagnostics.push({
        code: "INVALID_YAML",
        file,
        message: error instanceof Error ? error.message : "Invalid YAML.",
      });
      return;
    }
  } else {
    value = parsePackageJson(text, diagnostics);
    if (value === undefined) return;
    if (value && typeof value === "object") {
      for (const field of [
        "optionalDependencies",
        "peerDependencies",
        "peerDependenciesMeta",
      ]) {
        if (Object.hasOwn(value, field))
          diagnostics.push({
            code: "UNSUPPORTED_DEPENDENCY_FIELD",
            file,
            path: [field],
            message: `Loom packages do not support ${field}.`,
            suggestion:
              "Move required packages to dependencies and author-only tools to devDependencies, then remove this field.",
          });
      }
    }
  }
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  diagnostics.push(...schemaDiagnostics(result.error, file));
}

function packageSpec(root: string, name: string, specifier: string) {
  if (!name) return "INVALID_DEPENDENCY";
  // Workspace protocols have no meaning in the installed package.
  if (/^(?:workspace|link|portal|catalog):/i.test(specifier))
    return "LOCAL_DEPENDENCY";
  try {
    const spec = npa.resolve(name, specifier, root);
    if (
      spec.type === "file" ||
      spec.type === "directory" ||
      (spec.type === "git" && spec.fetchSpec?.startsWith("file:"))
    )
      return "LOCAL_DEPENDENCY";
    const target =
      spec.type === "alias" ? (spec as npa.AliasResult).subSpec : spec;
    return {
      name: target.name ?? name,
      range:
        target.type === "version" || target.type === "range"
          ? target.fetchSpec
          : null,
    };
  } catch {
    // npm's parser can include the entire dependency URL in its error.
    return "INVALID_DEPENDENCY";
  }
}

export function packageNameIssue(name: string): CompilerIssue | undefined {
  const builtin = isBuiltin(name);
  if (
    !builtin &&
    loomIdSchema.safeParse(name).success &&
    typeof packageSpec(process.cwd(), name, "0.0.0") !== "string"
  )
    return;
  return {
    code: "INVALID_DECLARATION",
    file: "package.json",
    path: ["name"],
    message: builtin
      ? `Node resolves '${name}' to a built-in module when imported by name.`
      : `npm cannot install a Loom named '${name}'.`,
    suggestion: "Use a scoped npm name or choose a different package name.",
  };
}

async function readPackage(root: string, diagnostics: CompilerIssue[]) {
  const metadata = await readDeclaration(
    root,
    "package.json",
    packageSchema,
    diagnostics,
  );
  if (!metadata) return;
  const nameIssue = packageNameIssue(metadata.name);
  if (nameIssue) diagnostics.push(nameIssue);
  const dependencies = new Map<
    string,
    { name: string; range: string | null }
  >();
  for (const [name, specifier] of Object.entries(metadata.dependencies ?? {})) {
    const spec = packageSpec(root, name, specifier);
    if (typeof spec !== "string") {
      dependencies.set(name, spec);
      continue;
    }
    diagnostics.push({
      code: spec,
      file: "package.json",
      path: ["dependencies", name],
      message:
        spec === "LOCAL_DEPENDENCY"
          ? "A distributed Loom cannot depend on local files or workspace settings."
          : "Invalid npm dependency name or specifier.",
      suggestion:
        "Use a valid package name and an npm version, range, tag, alias or remote URL.",
    });
  }
  const { devDependencies, ...pkg } = metadata;
  const declaresNodeTypes =
    dependencies.has("@types/node") || !!devDependencies?.["@types/node"];
  return { package: pkg, dependencies, declaresNodeTypes };
}

export async function checkPackageForInit(root: string, sdkVersion: string) {
  const issues: CompilerIssue[] = [];
  const source = await readPackage(root, issues);
  if (!source || issues.length) return { issues };
  const sdk = source.dependencies.get("@intloom/loom-sdk");
  if (
    sdk?.name !== "@intloom/loom-sdk" ||
    !sdk.range ||
    !satisfies(sdkVersion, sdk.range)
  ) {
    issues.push({
      code: "INVALID_DEPENDENCY",
      file: "package.json",
      path: ["dependencies", "@intloom/loom-sdk"],
      message: `Declare @intloom/loom-sdk in dependencies with a version range that accepts ${sdkVersion}, such as ^${sdkVersion}.`,
    });
    return { issues };
  }
  return { name: source.package.name, sdk: sdk.range };
}

export async function readSource(
  root: string,
  diagnostics: CompilerIssue[],
): Promise<SourceMetadata | undefined> {
  const declaration = await readDeclaration(
    root,
    "loom.yaml",
    loomDeclarationSchema,
    diagnostics,
  );
  const source = await readPackage(root, diagnostics);
  if (declaration && source) return { root, declaration, ...source };
}
