import { execFile } from "node:child_process";
import { lstat, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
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
  load: (name: string) => Promise<LoadedLoom>,
  inUse: (directory: string) => boolean,
) {
  let previous = Promise.resolve();
  let installing: string | undefined;
  const revisions = new Map<string, number>();
  async function acquire({ name, version }: AcquireLoomInput) {
    if (!globalRoot)
      throw new LoomError(
        "load",
        "This Kernel has no npm global modules directory",
      );
    let directory = join(globalRoot, name);
    if (await installationExists(directory)) {
      const current = await load(name);
      if (version === undefined || current.loom.version === version)
        return current;
      directory = current.loom.directory;
    }

    const prefix = await verifiedNpmPrefix(
      globalRoot,
      requestedDirectory ?? globalRoot,
    );
    const spec = version === undefined ? name : `${name}@${version}`;
    if (inUse(directory))
      throw new LoomError(
        "load",
        `Cannot replace ${name} while a Run is using it`,
        {
          details: { directory },
          info: "Retry the acquisition after the Run ends.",
        },
      );
    installing = directory;
    revisions.set(directory, (revisions.get(directory) ?? 0) + 1);
    try {
      await exec("npm", [
        "install",
        "--global",
        "--no-update-notifier",
        "--prefix",
        prefix,
        "--",
        spec,
      ]);
    } catch (cause) {
      const error = cause as { code?: string | number; stderr?: string };
      const reason =
        error.stderr?.match(/^npm (?:error|ERR!) code ([A-Z0-9_]+)$/m)?.[1] ??
        error.code;
      throw new LoomError(
        "load",
        `npm could not install ${spec}${reason === undefined ? "" : ` (${reason})`}`,
        {
          details: { globalModulesDir: globalRoot },
        },
      );
    } finally {
      installing = undefined;
    }
    const installed = await load(name);
    if (version !== undefined && installed.loom.version !== version)
      throw new LoomError(
        "load",
        `Expected ${spec}, but npm installed ${installed.loom.version}`,
      );
    return installed;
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
    /** Validate both ends of admission; an intervening install invalidates the inspection. */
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
      return check;
    },
  };
}
