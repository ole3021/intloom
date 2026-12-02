import { mkdtemp, rm } from "node:fs/promises";
import { isAbsolute, join, relative, resolve as absolute } from "node:path";
import type { CompiledLoom } from "@intloom/loom-sdk/framework";
import type { CompilerIssue, Issues } from "./contracts.ts";
import { resolve } from "./resolve.ts";
import { analyzeSource } from "./analyze-source.ts";
import { assemble } from "./assemble.ts";
import { verify } from "./verify.ts";
export async function prepare<T>(
  projectDir: string,
  consume: (packageDir: string, loomJson: CompiledLoom) => Promise<T>,
): Promise<{ value: T } | { issues: Issues }> {
  const root = absolute(projectDir);
  function failure(items: readonly CompilerIssue[]): { issues: Issues } {
    const [first, ...rest] = items.map((issue) =>
      issue.file && isAbsolute(issue.file)
        ? { ...issue, file: relative(root, issue.file) }
        : issue,
    );
    if (!first) throw new Error("Preparation failed without an issue");
    return { issues: [first, ...rest] };
  }
  try {
    const source = await resolve(root);
    if ("issues" in source) return failure(source.issues);
    const workDir = await mkdtemp(join(root, ".intloom-prepare-"));
    try {
      const analyzed = await analyzeSource(source.project, workDir);
      if ("issues" in analyzed) return failure(analyzed.issues);
      const assembled = await assemble(
        source.project,
        analyzed.analysis,
        workDir,
      );
      if (assembled.issues) return failure(assembled.issues);
      const verified = await verify(assembled.packageDir, analyzed.analysis);
      if (!verified.passed) return failure(verified.issues);
      return { value: await consume(assembled.packageDir, assembled.loomJson) };
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  } catch (error) {
    return failure([
      {
        code: "PROJECT_ERROR",
        message: error instanceof Error ? error.message : String(error),
      },
    ]);
  }
}
