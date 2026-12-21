import { randomUUID } from "node:crypto";
import {
  lstat,
  link,
  stat,
  readFile,
  writeFile,
  rename,
  mkdir,
  mkdtemp,
  readdir,
  rm,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  decodeUtf8,
  encodeUtf8,
  fileInputs,
  type FileInfo,
  type FileTools,
} from "@intloom/loom-sdk/framework";
import { isWithin, resolvePath } from "../paths.ts";
import { LoomError } from "../errors.ts";
import type { RunFile } from "../runs/result.ts";
import type { Processes } from "./processes.ts";
import { parseToolInput } from "./input.ts";

export interface CleanupFailure {
  readonly path: string;
  readonly message: string;
}

function fileType(info: {
  isFile(): boolean;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
}): FileInfo["type"] {
  return info.isFile()
    ? "file"
    : info.isDirectory()
      ? "directory"
      : info.isSymbolicLink()
        ? "symlink"
        : "other";
}

export function createFileTools(
  signal: AbortSignal,
  processes: Processes,
  onSave?: (file: RunFile) => void,
) {
  const directories = new Set<string>();
  const operations = new Set<Promise<unknown>>();
  const cleanupFailures: CleanupFailure[] = [];
  const record = (path: string, error: unknown) =>
    cleanupFailures.push({
      path,
      message: error instanceof Error ? error.message : String(error),
    });
  const track = async <T>(operation: () => Promise<T>): Promise<T> => {
    const promise = operation();
    operations.add(promise);
    try {
      return await promise;
    } catch (cause) {
      if (signal.aborted) throw signal.reason;
      if (cause instanceof LoomError) throw cause;
      const code = (cause as NodeJS.ErrnoException | undefined)?.code;
      throw new LoomError("execution", "File operation failed", {
        cause,
        ...(typeof code === "string" && { details: { code } }),
      });
    } finally {
      operations.delete(promise);
    }
  };
  const removeTemporary = async (path: string) => {
    await processes.stop(path);
    try {
      await rm(path, { recursive: true, force: true });
      for (const directory of directories)
        if (isWithin(path, directory)) directories.delete(directory);
    } catch (error) {
      record(path, error);
      throw error;
    }
  };
  const tools: FileTools = {
    save: (input) =>
      track(async () => {
        const {
          path: target,
          content,
          overwrite,
          description,
        } = parseToolInput("fs.save", fileInputs.save, input);
        const temporary = join(
          dirname(target),
          `.intloom-save-${randomUUID()}`,
        );
        let change: RunFile["change"] = "created";
        try {
          const path = await resolvePath(target, dirname(target), false);
          await writeFile(temporary, encodeUtf8(content), {
            flag: "wx",
            signal,
          });
          signal.throwIfAborted();
          try {
            await link(temporary, path);
          } catch (cause) {
            if ((cause as NodeJS.ErrnoException).code !== "EEXIST") throw cause;
            if (!overwrite)
              throw new LoomError(
                "execution",
                "The target file already exists",
                {
                  details: { code: "EEXIST", path },
                },
              );
            await rename(temporary, path);
            change = "overwritten";
          }
          if (![...directories].some((directory) => isWithin(directory, path)))
            onSave?.({
              path,
              change,
              ...(description !== undefined && { description }),
            });
        } catch (cause) {
          if (cause instanceof LoomError) throw cause;
          const code = (cause as NodeJS.ErrnoException).code;
          throw new LoomError(
            "execution",
            "Could not save the requested file",
            { cause, details: { path: target, ...(code && { code }) } },
          );
        } finally {
          await rm(temporary, { force: true }).catch((error) =>
            record(temporary, error),
          );
        }
      }),
    read: (input) =>
      track(async () => {
        const { path } = parseToolInput("fs.read", fileInputs.read, input);
        signal.throwIfAborted();
        return decodeUtf8(await readFile(path, { signal }));
      }),
    write: (input) =>
      track(async () => {
        const { path, content } = parseToolInput(
          "fs.write",
          fileInputs.write,
          input,
        );
        signal.throwIfAborted();
        const bytes = encodeUtf8(content);
        const temporary = join(dirname(path), `.intloom-write-${randomUUID()}`);
        try {
          await writeFile(temporary, bytes, { flag: "wx", signal });
          signal.throwIfAborted();
          await rename(temporary, path);
        } finally {
          await rm(temporary, { force: true }).catch((error) =>
            record(temporary, error),
          );
        }
      }),
    mkdir: (input) =>
      track(async () => {
        const { path } = parseToolInput("fs.mkdir", fileInputs.mkdir, input);
        signal.throwIfAborted();
        await mkdir(path, { recursive: true });
      }),
    stat: (input) =>
      track(async () => {
        const { path, followSymlinks } = parseToolInput(
          "fs.stat",
          fileInputs.stat,
          input,
        );
        signal.throwIfAborted();
        try {
          const info = await (followSymlinks ? stat : lstat)(path);
          return { type: fileType(info), size: info.size };
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
          throw error;
        }
      }),
    list: (input) =>
      track(async () => {
        const { path } = parseToolInput("fs.list", fileInputs.list, input);
        signal.throwIfAborted();
        return (await readdir(path, { withFileTypes: true })).map((entry) => ({
          name: entry.name,
          type: fileType(entry),
        }));
      }),
    mkdtemp: (input) =>
      track(async () => {
        const { directory, prefix } = parseToolInput(
          "fs.mkdtemp",
          fileInputs.mkdtemp,
          input,
        );
        signal.throwIfAborted();
        const path = await mkdtemp(
          join(await resolvePath(directory, directory), prefix ?? "loom-"),
        );
        directories.add(path);
        return path;
      }),
    remove: (input) =>
      track(async () => {
        const { path, recursive } = parseToolInput(
          "fs.remove",
          fileInputs.remove,
          input,
        );
        if (directories.has(path) && recursive) return removeTemporary(path);
        signal.throwIfAborted();
        await processes.stop(path);
        await rm(path, { recursive: recursive ?? false, force: true });
      }),
  };
  return {
    tools,
    cleanupFailures,
    async close(retainUnder?: string): Promise<void> {
      await Promise.allSettled(operations);
      for (const path of directories) {
        if (retainUnder && isWithin(retainUnder, path)) continue;
        await removeTemporary(path).catch(() => {});
      }
    },
  };
}
