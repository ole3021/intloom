import { access, constants, mkdir, realpath, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
} from "node:path";
import { z } from "zod";
import type { LoomInput } from "@intloom/loom-sdk/framework";
import type { LoomBinding } from "./installations/contracts.ts";
import { LoomError } from "./errors.ts";

export interface DataOptions {
  readonly dataDir?: string;
}

export function isWithin(directory: string, path: string): boolean {
  const suffix = relative(directory, path);
  return (
    suffix === "" ||
    (!isAbsolute(suffix) &&
      suffix !== ".." &&
      !suffix.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`))
  );
}

export async function resolveDirectory(directory: string) {
  const actual = await realpath(resolve(directory));
  if (!(await stat(actual)).isDirectory())
    throw new Error("Expected a directory");
  await access(actual, constants.X_OK);
  return actual;
}

export async function resolveWorkDirectory(directory: string, dataDir: string) {
  try {
    const actual = await resolveDirectory(directory);
    if (isWithin(dataDir, actual))
      throw new Error("Expected a directory outside Kernel data");
    return actual;
  } catch (cause) {
    throw new LoomError("validation", "Invalid workDir", {
      cause,
      info: "Choose an existing working directory outside Kernel data.",
    });
  }
}

export function projectConfigFile(projectDir: string) {
  return join(projectDir, "intloom.json");
}

export function projectPathsFile(
  dataDir: string,
  name: string,
  projectDir: string,
) {
  return join(
    loomDirectory(dataDir, projectDataKey(name, projectDir)),
    "project-paths.json",
  );
}

export function dataDirectory(options: DataOptions): string {
  const parsed = z
    .strictObject({ dataDir: z.string().min(1).optional() })
    .parse(options);
  return resolve(parsed.dataDir ?? join(homedir(), ".intloom"));
}

export async function dataRoot(options: DataOptions): Promise<string> {
  const directory = dataDirectory(options);
  await mkdir(directory, { recursive: true });
  return realpath(directory);
}

export function systemDatabase(dataDir: string): string {
  return join(dataDir, "system.sqlite");
}

export function runtimeEndpoint(dataDir: string): string {
  return join(dataDir, "runtime.json");
}

export function runtimesDirectory(dataDir: string) {
  return join(dataDir, "runtimes");
}

export function runtimeDirectory(dataDir: string, runtimeId: string) {
  return join(runtimesDirectory(dataDir), runtimeId);
}

export function loomDirectory(dataDir: string, loomId: string): string {
  return join(dataDir, "looms", encodeURIComponent(loomId));
}

export function loomDataKey(loom: LoomBinding): string {
  if (loom.source === "installed") return loom.name;
  if (loom.source === "managed")
    return managedDataKey(loom.name, loom.importedFrom);
  if (loom.source === "local-build")
    return `local:${createHash("sha256")
      .update(JSON.stringify([loom.name, loom.directory]))
      .digest("hex")}`;
  if (loom.source === "npm-global")
    return loom.projectDir === undefined
      ? globalDataKey(loom.name, loom.globalModulesDir)
      : projectDataKey(loom.name, loom.projectDir);
  return projectDataKey(loom.name, loom.projectDir);
}

function projectDataKey(name: string, projectDir: string) {
  return `npm-project:${createHash("sha256")
    .update(JSON.stringify([name, projectDir]))
    .digest("hex")}`;
}

function globalDataKey(name: string, root: string) {
  return `npm-global:${createHash("sha256")
    .update(JSON.stringify([name, root, null]))
    .digest("hex")}`;
}

export function managedDataKey(name: string, importedFrom?: string) {
  return importedFrom ? globalDataKey(name, importedFrom) : `managed:${name}`;
}

export function packagesDirectory(dataDir: string) {
  return join(dataDir, "packages");
}

export function packageDirectory(
  dataDir: string,
  name: string,
  version: string,
) {
  return join(packagesDirectory(dataDir), encodeURIComponent(name), version);
}

export function sharedStorePath(
  dataDir: string,
  owner: string,
  generation?: string,
) {
  return join(
    loomDirectory(dataDir, owner),
    generation ? `store-${generation}.sqlite` : "store.sqlite",
  );
}

export function runDirectory(
  dataDir: string,
  loomId: string,
  runId: string,
): string {
  return join(loomDirectory(dataDir, loomId), "runs", runId);
}

export async function resolveInputPaths(
  input: LoomInput,
): Promise<Pick<LoomInput, "files" | "folders">> {
  const normalized: { files?: string[]; folders?: string[] } = {};
  for (const field of ["files", "folders"] as const) {
    if (input[field] === undefined) continue;
    normalized[field] = await Promise.all(
      input[field].map(async (path) => {
        const actual = await realpath(path);
        const info = await stat(actual);
        if (field === "files" ? !info.isFile() : !info.isDirectory())
          throw new Error(`Expected ${field}: ${path}`);
        return actual;
      }),
    );
  }
  return normalized;
}

export async function resolvePath(
  path: string,
  workDir: string,
  followFinal = true,
): Promise<string> {
  const target = resolve(workDir, path);
  if (!followFinal && dirname(target) !== target)
    return join(await resolvePath(dirname(target), workDir), basename(target));
  try {
    return await realpath(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const parent = dirname(target);
    if (parent === target) throw error;
    return join(await resolvePath(parent, workDir), basename(target));
  }
}

export function buildsDirectory(dataDir: string) {
  return join(dataDir, "builds");
}

export function providersFile(dataDir: string) {
  return join(dataDir, "providers.json");
}

export function settingsFile(dataDir: string, loomKey?: string) {
  return join(
    loomKey === undefined ? dataDir : loomDirectory(dataDir, loomKey),
    "settings.json",
  );
}
