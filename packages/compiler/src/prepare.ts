import { mkdtemp } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import type { CompiledLoom } from "@intloom/loom-sdk/framework";
import type { CompilerIssue, Issues } from "./contracts.ts";
import { resolveProjectRoot } from "./project/resolve.ts";
import { resolveSource } from "./project/source.ts";
import { analyzeSource } from "./analyze-source.ts";
import { assemble } from "./output/assemble.ts";
import { verify } from "./output/verify.ts";
import { cleanup, publish } from "./output/publish.ts";

export function argumentIssues(
  projectDir: unknown,
  options: unknown,
): Issues | undefined {
  if (typeof options === "object" && options !== null)
    return [
      {
        code: "UNSUPPORTED_OPTIONS",
        message: "Compiler does not accept an options object.",
        suggestion:
          "Pass only the project directory. The build command writes to dist.",
      },
    ];
  if (
    typeof projectDir !== "string" ||
    projectDir.length === 0 ||
    projectDir.includes("\0")
  )
    return [
      {
        code: "INVALID_PROJECT_DIR",
        message:
          "Expected a non-empty project directory path without NUL characters.",
        suggestion:
          "Pass a directory path or use '.' for the current directory.",
      },
    ];
}

export async function prepare(
  projectDir: string,
  command: "check" | "build",
): Promise<{ loomJson: CompiledLoom; warnings?: Issues } | { issues: Issues }> {
  const root = await resolveProjectRoot(projectDir);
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
    const source = await resolveSource(root);
    if ("issues" in source) return source;
    const workDir = await mkdtemp(join(root, ".intloom-prepare-"));
    try {
      const analyzed = await analyzeSource(source.project, workDir);
      if ("issues" in analyzed) return analyzed;
      const assembled = await assemble(
        source.project,
        analyzed.analysis,
        workDir,
      );
      if (assembled.issues) return assembled;
      const verified = await verify(
        assembled.packageDir,
        assembled.loomJson,
        analyzed.analysis,
      );
      if (!verified.passed) return verified;
      if (command === "build") {
        const issues = await publish(assembled.packageDir, root, warnings);
        if (issues) return { issues };
      }
      return { loomJson: assembled.loomJson };
    } finally {
      await cleanup(root, workDir, warnings);
    }
  }
  try {
    const result = await run(root);
    if (result.issues) return failure(result.issues);
    const [first, ...rest] = warnings;
    return {
      loomJson: result.loomJson,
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
