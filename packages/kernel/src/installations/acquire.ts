import { execFile } from "node:child_process";
import { lstat, realpath, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { readCompiledLoom } from "./compiled.ts";
import { promisify } from "node:util";
import { LoomError } from "../errors.ts";
import { resolvePath } from "../paths.ts";
import {
  acquireLoomSchema,
  type AcquireLoomInput,
  type LoadedLoom,
} from "./contracts.ts";

const exec = promisify(execFile);

export async function npmGlobalDirectory(prefix?: string) {
  const { stdout } = await exec("npm", [
    "root",
    "--global",
    "--no-update-notifier",
    ...(prefix ? ["--prefix", prefix] : []),
  ]).catch(() => {
    throw new LoomError(
      "load",
      "npm could not report its global modules directory",
    );
  });
  const directory = stdout.trim();
  if (!isAbsolute(directory))
    throw new Error("npm did not report an absolute global modules directory");
  return directory;
}

// A dangling link at the package slot or one of its parents is not an absent install.
export async function installationExists(path: string): Promise<boolean> {
  const entry = await lstat(path).catch((cause) => {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT")
      throw new LoomError("load", `Cannot inspect npm installation: ${path}`, {
        cause,
      });
  });
  if (!entry) {
    const parent = dirname(path);
    await installationExists(parent);
    return false;
  }
  if (entry.isSymbolicLink()) {
    try {
      await realpath(path);
    } catch (cause) {
      throw new LoomError(
        "load",
        `Cannot resolve npm installation link: ${path}`,
        { cause },
      );
    }
  }
  return true;
}

export async function verifiedNpmPrefix(globalRoot: string, directory: string) {
  // An explicit discovery directory may be another spelling of npm's configured root.
  const configured = await npmGlobalDirectory();
  const candidate =
    (await resolvePath(configured, "/")) === globalRoot
      ? configured
      : directory;
  const prefix = dirname(dirname(candidate));
  if ((await resolvePath(await npmGlobalDirectory(prefix), "/")) !== globalRoot)
    throw new LoomError(
      "load",
      `Cannot match npm's global prefix to this Kernel's modules directory: ${directory}`,
      { details: { globalModulesDir: globalRoot } },
    );
  return prefix;
}

export function npmAcquisition(
  globalRoot: string | undefined,
  requestedDirectory: string | undefined,
  load: (
    name: string,
    effort?: AcquireLoomInput["reasoningEffort"],
  ) => Promise<LoadedLoom>,
  verify: (directory: string) => Promise<void>,
  signal: AbortSignal,
) {
  let previous = Promise.resolve();
  let installing: string | undefined;
  const revisions = new Map<string, number>();
  async function acquire({ name, version, reasoningEffort }: AcquireLoomInput) {
    if (!globalRoot)
      throw new LoomError(
        "load",
        "This Kernel has no npm global modules directory",
      );
    signal.throwIfAborted();
    const directory = join(globalRoot, name);
    const replacing = await installationExists(directory);
    if (replacing) {
      const current = await load(
        name,
        version === undefined ? reasoningEffort : undefined,
      );
      if (version === undefined) return current;
      if (current.loom.version === version)
        return reasoningEffort ? load(name, reasoningEffort) : current;
      if (current.loom.directory !== directory)
        throw new LoomError("load", "Cannot replace a linked npm package");
    }

    await verifiedNpmPrefix(globalRoot, requestedDirectory ?? globalRoot);
    const spec = version === undefined ? name : `${name}@${version}`;
    await mkdir(globalRoot, { recursive: true });
    const stage = await mkdtemp(join(globalRoot, ".intloom-"));
    const backup = join(stage, "previous");
    let saved = false;
    try {
      await exec(
        "npm",
        [
          "install",
          "--global",
          "--no-update-notifier",
          "--prefix",
          stage,
          "--",
          spec,
        ],
        { signal },
      ).catch((cause: NodeJS.ErrnoException & { stderr?: string }) => {
        const reason =
          cause.stderr?.match(/^npm (?:error|ERR!) code ([A-Z0-9_]+)$/m)?.[1] ??
          cause.code;
        throw new LoomError(
          "load",
          `npm could not install ${spec}${reason === undefined ? "" : ` (${reason})`}`,
          { details: { globalModulesDir: globalRoot } },
        );
      });
      const candidate = join(stage, "lib", "node_modules", name);
      const { manifest } = await readCompiledLoom(candidate);
      if (manifest.package.name !== name || manifest.usage !== "standalone")
        throw new LoomError(
          "load",
          `Expected a standalone npm Loom named ${name}`,
        );
      if (version !== undefined && manifest.package.version !== version)
        throw new LoomError(
          "load",
          `Expected ${spec}, but npm installed ${manifest.package.version}`,
        );
      await verify(candidate);
      signal.throwIfAborted();
      installing = directory;
      revisions.set(directory, (revisions.get(directory) ?? 0) + 1);
      await mkdir(dirname(directory), { recursive: true });
      if (replacing) {
        await rename(directory, backup);
        saved = true;
      }
      try {
        await rename(candidate, directory);
      } catch (error) {
        if (saved) {
          await rename(backup, directory);
          saved = false;
        }
        throw error;
      } finally {
        installing = undefined;
      }
      let installed: LoadedLoom;
      try {
        installed = await load(name, reasoningEffort);
      } catch (error) {
        await rename(directory, candidate);
        if (saved) {
          await rename(backup, directory);
          saved = false;
        }
        throw error;
      }
      saved = false;
      return installed;
    } catch (cause) {
      if (cause instanceof LoomError) throw cause;
      throw new LoomError("load", `Could not prepare npm Loom ${spec}`, {
        cause,
      });
    } finally {
      installing = undefined;
      // If rollback itself failed, leave the previous installation intact.
      if (!saved) await rm(stage, { recursive: true, force: true });
    }
  }
  return {
    acquire(input: AcquireLoomInput) {
      const request = acquireLoomSchema.parse(input);
      const operation = previous.then(() => acquire(request));
      previous = operation.then(
        () => {},
        () => {},
      );
      return operation;
    },
    /** Validate both ends of admission; an intervening replacement invalidates the selection. */
    watchBinding(directory: string) {
      const revision = revisions.get(directory);
      const check = () => {
        if (installing === directory || revisions.get(directory) !== revision)
          throw new LoomError(
            "load",
            "The selected Loom installation has changed",
            {
              details: { directory },
              info: "Select it again and review its input and permissions.",
            },
          );
      };
      check();
      return { revision: revision ?? 0, check };
    },
  };
}
