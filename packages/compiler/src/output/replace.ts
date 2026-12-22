import { lstat, mkdtemp, rename, rm } from "node:fs/promises";
import { join, relative } from "node:path";
import type { CompilerIssue, Issues } from "../contracts.ts";

export async function cleanup(
  root: string,
  directory: string,
  warnings: CompilerIssue[],
) {
  try {
    await rm(directory, { recursive: true, force: true });
  } catch (error) {
    warnings.push({
      code: "CLEANUP_FAILED",
      file: relative(root, directory),
      message: `Could not remove the temporary directory (${(error as NodeJS.ErrnoException).code}).`,
      suggestion:
        "Check permissions and remove this temporary directory manually.",
    });
  }
}

export async function replaceOutput(
  packageDir: string,
  root: string,
  warnings: CompilerIssue[],
): Promise<Issues | undefined> {
  const outputDir = join(root, "dist");
  let backup: string | undefined;
  let saved: string | undefined;
  try {
    const previous = await lstat(outputDir).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      },
    );
    if (previous) {
      if (!previous.isDirectory()) throw new Error("dist must be a directory");
      backup = await mkdtemp(join(root, ".intloom-previous-"));
      const target = join(backup, "dist");
      await rename(outputDir, target);
      saved = target;
    }
    await rename(packageDir, outputDir);
  } catch (error) {
    const failure: CompilerIssue = {
      code: "OUTPUT_WRITE_FAILED",
      file: "dist",
      message: `Cannot replace dist: ${error instanceof Error ? error.message : String(error)}`,
      suggestion:
        "Check that dist is a writable directory and retry the build.",
    };
    if (saved) {
      try {
        await rename(saved, outputDir);
      } catch (restoreError) {
        const file = relative(root, saved);
        return [
          failure,
          {
            code: "OUTPUT_RESTORE_FAILED",
            file,
            message: `Cannot restore the previous build: ${restoreError instanceof Error ? restoreError.message : String(restoreError)}`,
            suggestion: `The previous build is in '${file}'. Check dist and restore this backup before retrying.`,
          },
        ];
      }
    }
    if (backup) await cleanup(root, backup, warnings);
    return [failure];
  }
  if (backup) await cleanup(root, backup, warnings);
}
