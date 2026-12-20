import { execFile } from "node:child_process";
import { lstat, realpath, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { packageIdentitySchema } from "@intloom/loom-sdk/framework";
import { gt } from "semver";
import { readCompiledLoom } from "./compiled.ts";
import { promisify } from "node:util";
import { LoomError } from "../errors.ts";
import { resolvePath } from "../paths.ts";
import {
  acquireLoomSchema,
  upgradeLoomSchema,
  type AcquireLoomInput,
  type LoadedLoom,
  type LoomUpgrade,
  type UpgradeLoomInput,
} from "./contracts.ts";

const exec = promisify(execFile);

function npmFailure(
  cause: NodeJS.ErrnoException & { stderr?: string },
  message: string,
  name: string,
  globalModulesDir: string,
) {
  const code =
    cause.stderr?.match(/^npm (?:error|ERR!) code ([A-Z0-9_]+)$/m)?.[1] ??
    cause.code;
  const permission = code === "EACCES" || code === "EPERM" || code === "EROFS";
  return new LoomError("load", `${message}${code ? ` (${code})` : ""}`, {
    details: {
      name,
      globalModulesDir,
      ...(code && { code }),
      ...(permission && { reason: "npm-permission" }),
    },
    ...(permission && {
      info: "Check write access to the Kernel's npm global directory and npm cache. To change the prefix, let active Runs finish, stop the Kernel and restart with a writable npm prefix.",
    }),
  });
}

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
  function schedule<T>(operation: (root: string) => Promise<T>) {
    if (!globalRoot)
      throw new LoomError(
        "load",
        "This Kernel has no npm global modules directory",
      );
    const root = globalRoot;
    const pending = previous.then(() => {
      signal.throwIfAborted();
      return operation(root);
    });
    previous = pending.then(
      () => {},
      () => {},
    );
    return pending;
  }

  async function acquire(root: string, request: AcquireLoomInput) {
    const { name, version, reasoningEffort } = request;
    const directory = join(root, name);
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

    await verifiedNpmPrefix(root, requestedDirectory ?? root);
    return install(root, request, replacing);
  }

  async function upgrade(root: string, name: string): Promise<LoomUpgrade> {
    const directory = join(root, name);
    if (!(await installationExists(directory)))
      throw new LoomError("load", `No global installation of ${name}`, {
        details: { name, globalModulesDir: root },
      });
    if ((await realpath(directory)) !== directory)
      throw new LoomError("load", "Cannot replace a linked npm package");
    let previousVersion: string;
    let legacy = false;
    try {
      previousVersion = (await load(name)).loom.version;
    } catch (cause) {
      if (
        !(cause instanceof LoomError) ||
        cause.details?.reason !== "incompatible-loom" ||
        cause.details.directory !== directory ||
        typeof cause.details.version !== "string"
      )
        throw cause;
      previousVersion = cause.details.version;
      legacy = true;
    }
    await verifiedNpmPrefix(root, requestedDirectory ?? root);
    const { stdout } = await exec(
      "npm",
      [
        "view",
        "--json",
        // npm gives prefer-offline precedence over prefer-online.
        "--no-prefer-offline",
        "--prefer-online",
        "--no-update-notifier",
        "--",
        `${name}@latest`,
        "version",
      ],
      { signal },
    ).catch((cause) => {
      throw npmFailure(
        cause,
        `npm could not look up ${name}@latest`,
        name,
        root,
      );
    });
    let version: string;
    try {
      version = packageIdentitySchema.shape.version.parse(JSON.parse(stdout));
    } catch {
      throw new LoomError("load", `Invalid npm version for ${name}@latest`);
    }
    if (!gt(version, previousVersion)) {
      if (legacy)
        throw new LoomError("load", `No newer release of ${name} is available`);
      return {
        status: "current",
        name,
        previousVersion,
        version: previousVersion,
      };
    }
    await install(root, { name, version }, true);
    return { status: "upgraded", name, previousVersion, version };
  }

  async function install(
    root: string,
    { name, version, reasoningEffort }: AcquireLoomInput,
    replacing: boolean,
  ) {
    const spec = version === undefined ? name : `${name}@${version}`;
    const directory = join(root, name);
    let stage: string | undefined;
    let saved = false;
    try {
      await mkdir(root, { recursive: true });
      stage = await mkdtemp(join(root, ".intloom-"));
      const backup = join(stage, "previous");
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
      ).catch((cause) => {
        throw npmFailure(cause, `npm could not install ${spec}`, name, root);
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
      if (cause instanceof Error && "code" in cause)
        throw npmFailure(
          cause as NodeJS.ErrnoException,
          `Could not prepare npm Loom ${spec}`,
          name,
          root,
        );
      throw new LoomError("load", `Could not prepare npm Loom ${spec}`, {
        cause,
      });
    } finally {
      installing = undefined;
      // If rollback itself failed, leave the previous installation intact.
      if (stage && !saved) await rm(stage, { recursive: true, force: true });
    }
  }
  return {
    acquire(input: AcquireLoomInput) {
      const request = acquireLoomSchema.parse(input);
      return schedule((root) => acquire(root, request));
    },
    upgrade(input: UpgradeLoomInput) {
      const { name } = upgradeLoomSchema.parse(input);
      return schedule((root) => upgrade(root, name));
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
