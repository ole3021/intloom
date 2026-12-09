import { access, constants, readdir, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import type { CompiledLoom } from "@intloom/loom-sdk/framework";
import { isWithin, resolvePath } from "../paths.ts";
import type { RunRecord } from "./contracts.ts";
import type { ArtifactRef, OutputIssue, RunResult } from "./result.ts";
import type { ExeResult } from "../executions/contracts.ts";
import type { RunFileLocation } from "../protocol/response.ts";

export async function locateRunFile(
  run: RunRecord,
  path: string,
): Promise<RunFileLocation> {
  if (!(run.result?.files ?? run.files).some((file) => file.path === path))
    return { status: "not-recorded" };
  if (!isWithin(run.workDir, path)) return { status: "outside-work-dir" };
  try {
    const actual = await realpath(path);
    if (!isWithin(run.workDir, actual)) return { status: "outside-work-dir" };
    if (isWithin(run.tempDir, actual) || !(await stat(actual)).isFile())
      return { status: "unavailable" };
    await access(actual, constants.R_OK);
    return { status: "available", path: actual };
  } catch {
    return { status: "unavailable" };
  }
}

export async function collectOutputs(
  run: RunRecord,
  declaredOutputs: CompiledLoom["output"] | undefined,
  execution: ExeResult,
  dataDir: string,
): Promise<RunResult> {
  const issues: OutputIssue[] = [];
  const result: Record<string, ArtifactRef> = {};
  const outputs = Object.entries(
    run.entryKind === "code" ? (declaredOutputs ?? {}) : {},
  );
  for (const [name, output] of outputs) {
    const paths = output.type === "files" ? output.paths : [output.path];
    const available: string[] = [];
    for (const relative of paths) {
      const path = join(run.workDir, relative);
      try {
        const actual = await resolvePath(path, run.workDir);
        if (!isWithin(run.workDir, actual))
          throw new Error("Output leaves the work directory");
        if (isWithin(run.tempDir, actual))
          throw new Error("Output is temporary");
        const info = await stat(actual);
        if (output.type === "folder" ? !info.isDirectory() : !info.isFile())
          throw new Error(
            `Expected ${output.type === "folder" ? "a directory" : "a file"}`,
          );
        available.push(path);
        if (output.type === "folder" && (await readdir(actual)).length === 0)
          throw new Error("Output directory is empty");
      } catch (error) {
        issues.push({
          name,
          path,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
    const first = available[0];
    if (first !== undefined) {
      const common = {
        source: { runId: run.runId },
        ...(output.description === undefined
          ? {}
          : { description: output.description }),
      };
      result[name] =
        output.type === "files"
          ? { ...common, type: "files", paths: available }
          : { ...common, type: output.type, path: first };
    }
  }
  const check = issues.length
    ? {
        status: "incomplete" as const,
        issues: issues as [OutputIssue, ...OutputIssue[]],
      }
    : {
        status: outputs.length ? ("ready" as const) : ("none" as const),
        issues: [] as const,
      };
  return {
    runId: run.runId,
    execution,
    files: run.files,
    outputs: {
      ...check,
      result,
      current:
        !isWithin(dataDir, run.workDir) ||
        (execution.status === "succeeded" && check.status === "ready")
          ? result
          : {},
    },
  };
}
