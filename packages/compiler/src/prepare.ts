import { mkdtemp } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import type { CompiledLoom } from "@intloom/loom-sdk/framework";
import type { CompilerIssue, Issues } from "./contracts.ts";
import { resolveSourceRoot } from "./source/resolve.ts";
import { resolveSource } from "./source/package.ts";
import { analyzeSource } from "./analyze-source.ts";
import { assemble } from "./output/assemble.ts";
import { verify } from "./output/verify.ts";
import { cleanup, replaceOutput } from "./output/replace.ts";

export function argumentIssues(
  sourceDir: unknown,
  options: unknown,
): Issues | undefined {
  if (typeof options === "object" && options !== null)
    return [
      {
        code: "UNSUPPORTED_OPTIONS",
        message: "Compiler does not accept an options object.",
        suggestion:
          "Pass only the source directory. The build command writes to dist.",
      },
    ];
  if (
    typeof sourceDir !== "string" ||
    sourceDir.length === 0 ||
    sourceDir.includes("\0")
  )
    return [
      {
        code: "INVALID_PROJECT_DIR",
        message:
          "Expected a non-empty source directory path without NUL characters.",
        suggestion:
          "Pass a directory path or use '.' for the current directory.",
      },
    ];
}

export async function prepare(
  sourceDir: string,
  command: "check" | "build",
): Promise<{ manifest: CompiledLoom; warnings?: Issues } | { issues: Issues }> {
  const root = await resolveSourceRoot(sourceDir);
  if (typeof root !== "string") return { issues: [root] };
  const warnings: CompilerIssue[] = [];
  const failure = (items: readonly CompilerIssue[]): { issues: Issues } => {
    const [first, ...rest] = [...items, ...warnings].map((issue) =>
      issue.file && isAbsolute(issue.file)
        ? { ...issue, file: relative(root, issue.file) }
        : issue,
    );
    if (!first) throw new Error("Preparation failed without an issue");
    return { issues: [first, ...rest] };
  };
  async function run(root: string) {
    const resolved = await resolveSource(root);
    if ("issues" in resolved) return resolved;
    const { source } = resolved;
    const workDir = await mkdtemp(join(root, ".intloom-prepare-"));
    try {
      const analyzed = await analyzeSource(source, workDir);
      if ("issues" in analyzed) return analyzed;
      const assembled = await assemble(source, analyzed.analysis, workDir);
      if (assembled.issues) return assembled;
      const verified = await verify(
        assembled.packageDir,
        assembled.manifest,
        analyzed.analysis,
      );
      if (!verified.passed) return verified;
      if (command === "build") {
        const issues = await replaceOutput(
          assembled.packageDir,
          root,
          warnings,
        );
        if (issues) return { issues };
      }
      return { manifest: assembled.manifest };
    } finally {
      await cleanup(root, workDir, warnings);
    }
  }
  try {
    const result = await run(root);
    if (result.issues) return failure(result.issues);
    const [first, ...rest] = warnings;
    return {
      manifest: result.manifest,
      ...(first && { warnings: [first, ...rest] as const }),
    };
  } catch (error) {
    return failure([
      {
        code: "PROJECT_ERROR",
        message: error instanceof Error ? error.message : String(error),
      },
    ]);
  }
}
