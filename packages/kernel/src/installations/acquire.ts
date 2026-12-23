import { execFile } from "node:child_process";
import { lstat, realpath, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import {
  packageIdentitySchema,
  type PackageIdentity,
} from "@intloom/loom-sdk/framework";
import { gt } from "semver";
import { LoomError } from "../errors.ts";
import { packageDirectory, packagesDirectory, resolvePath } from "../paths.ts";
import { readCompiledLoom, type BoundLoom } from "./compiled.ts";
import { capture, unchanged, type Stamp } from "./snapshot.ts";
import type { openNpmLooms } from "./npm.ts";
import type { openBuilds } from "./artifacts.ts";
import type { openDataResources } from "../data.ts";
import {
  acquireLoomSchema,
  installLoomSchema,
  upgradeLoomSchema,
  type AcquireLoomInput,
  type InstallLoomInput,
  type ResolvedLoom,
  type LoomUpgrade,
  type ManagedLoomBinding,
  type UpgradeLoomInput,
} from "./contracts.ts";

const exec = promisify(execFile);

function npmFailure(
  cause: NodeJS.ErrnoException & { stderr?: string },
  message: string,
  name: string,
  packagesDir: string,
) {
  const code =
    cause.stderr?.match(/^npm (?:error|ERR!) code ([A-Z0-9_]+)$/m)?.[1] ??
    cause.code;
  const permission = code === "EACCES" || code === "EPERM" || code === "EROFS";
  return new LoomError("load", `${message}${code ? ` (${code})` : ""}`, {
    details: {
      name,
      packagesDir,
      ...(code && { code }),
      ...(permission && { reason: "npm-permission" }),
    },
    ...(permission && {
      info: "Check write access to the Kernel data directory and npm cache.",
    }),
  });
}

export async function npmGlobalDirectory() {
  const { stdout } = await exec("npm", [
    "root",
    "--global",
    "--no-update-notifier",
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

export async function installGlobalProjectLoom(
  root: string,
  name: string,
  range: string,
  signal: AbortSignal,
) {
  if (root !== (await resolvePath(await npmGlobalDirectory(), "/")))
    throw new LoomError(
      "load",
      `The selected global directory differs from npm root -g. Install ${name} manually or use the default npm directory.`,
    );
  const spec = `${name}@${range}`;
  await exec(
    "npm",
    [
      "install",
      "--global",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--no-update-notifier",
      "--",
      spec,
    ],
    { signal },
  ).catch((cause) => {
    const failure = npmFailure(
      cause,
      `npm could not install ${spec} globally`,
      name,
      root,
    );
    throw new LoomError("load", failure.message, {
      details: failure.details,
      info: "Check the npm global prefix and registry, or install the project dependency manually.",
    });
  });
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
    await installationExists(dirname(path));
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

export function npmAcquisition({
  dataDir,
  catalog,
  generations,
  npmLooms,
  builds,
  nodePath,
  signal,
  load,
}: Pick<
  Awaited<ReturnType<typeof openDataResources>>,
  "catalog" | "generations"
> & {
  dataDir: string;
  npmLooms: Awaited<ReturnType<typeof openNpmLooms>>;
  builds: ReturnType<typeof openBuilds>;
  nodePath: string;
  signal: AbortSignal;
  load: (input: AcquireLoomInput) => Promise<ResolvedLoom>;
}) {
  const base = packagesDirectory(dataDir);
  const { globalRoot } = npmLooms;
  let previous = Promise.resolve();
  function schedule<T>(operation: () => Promise<T>) {
    const pending = previous.then(() => {
      signal.throwIfAborted();
      return operation();
    });
    previous = pending.then(
      () => {},
      () => {},
    );
    return pending;
  }
  async function latest(name: string) {
    const { stdout } = await exec(
      "npm",
      [
        "view",
        "--json",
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
        base,
      );
    });
    try {
      return packageIdentitySchema.shape.version.parse(JSON.parse(stdout));
    } catch {
      throw new LoomError("load", `Invalid npm version for ${name}@latest`);
    }
  }
  async function hasGlobal(name: string) {
    return (
      globalRoot !== undefined &&
      (await installationExists(join(globalRoot, name)))
    );
  }
  function registered(identity: PackageIdentity) {
    const item = catalog
      .list(identity.name)
      .find((row) => row.version === identity.version);
    if (!item)
      throw new LoomError(
        "load",
        `No managed installation of ${identity.name}@${identity.version}`,
      );
    return item;
  }
  async function activate(
    loom: ManagedLoomBinding,
    bound: BoundLoom,
    makeDefault: boolean,
  ) {
    const pinned = await builds.pin(loom, bound);
    const commit = () => {
      pinned.check();
      catalog.register(pinned.loom, pinned.bound, makeDefault);
    };
    if (makeDefault)
      await generations.activate(
        pinned.loom,
        pinned.bound,
        nodePath,
        signal,
        commit,
      );
    else catalog.add(commit);
    return registered(loom);
  }
  async function use(identity: PackageIdentity) {
    const { name, version } = identity;
    registered(identity);
    const { loom, bound } = await npmLooms.bind(
      name,
      undefined,
      dataDir,
      version,
    );
    if (loom.source !== "managed")
      throw new LoomError("load", "Expected a managed installation");
    return activate(loom, bound, true);
  }
  async function install(
    name: string,
    version: string | undefined,
    makeDefault: boolean,
    fromGlobal = false,
  ) {
    const origin = catalog.origin(name);
    const global = fromGlobal ? await npmLooms.global(name) : undefined;
    if (global && origin && origin.importedFrom !== globalRoot)
      throw new LoomError(
        "validation",
        "This Loom already belongs to a different shared Store",
      );
    const importedFrom = origin
      ? origin.importedFrom
      : (await hasGlobal(name))
        ? globalRoot
        : undefined;
    const targetVersion = version ?? global?.loom.version;
    if (global && targetVersion !== global.loom.version)
      throw new LoomError(
        "load",
        `Expected ${name}@${targetVersion}, but the global installation is ${global.loom.version}`,
      );
    if (targetVersion && catalog.find(name, targetVersion)) {
      if (makeDefault) return use({ name, version: targetVersion });
      return registered({ name, version: targetVersion });
    }
    const spec = targetVersion ? `${name}@${targetVersion}` : name;
    let stage: string;
    try {
      await mkdir(base, { recursive: true });
      stage = await mkdtemp(join(base, ".prepare-"));
    } catch (cause) {
      throw npmFailure(
        cause as NodeJS.ErrnoException,
        `Could not prepare the installation directory for ${spec}`,
        name,
        base,
      );
    }
    let created: string | undefined;
    try {
      if (!global) {
        await exec(
          "npm",
          [
            "install",
            "--global=false",
            "--prefix",
            stage,
            "--ignore-scripts",
            "--no-save",
            "--no-package-lock",
            "--no-audit",
            "--no-fund",
            "--no-update-notifier",
            "--",
            spec,
          ],
          { cwd: stage, signal },
        ).catch((cause) => {
          throw npmFailure(cause, `npm could not install ${spec}`, name, base);
        });
      }
      const source =
        global?.loom.directory ?? join(stage, "node_modules", name);
      const bound = global?.bound ?? (await readCompiledLoom(source));
      const identity = bound.manifest.package;
      if (identity.name !== name || bound.manifest.usage !== "standalone")
        throw new LoomError(
          "load",
          `Expected a standalone npm Loom named ${name}`,
        );
      if (targetVersion !== undefined && identity.version !== targetVersion)
        throw new LoomError(
          "load",
          `Expected ${spec}, but npm installed ${identity.version}`,
        );
      if (catalog.find(name, identity.version))
        return makeDefault ? use(identity) : registered(identity);
      const prepared = join(stage, "package");
      const stamps: Stamp = new Map();
      const installationId = await capture(
        source,
        bound,
        stamps,
        prepared,
        signal,
      );
      if (!unchanged(stamps))
        throw new LoomError(
          "load",
          "The selected Loom installation has changed",
        );
      const location = catalog.location(identity, importedFrom);
      const target = dirname(location.directory);
      await mkdir(dirname(target), { recursive: true });
      signal.throwIfAborted();
      if (!(await installationExists(target))) {
        await rename(prepared, target);
        created = target;
      }
      const managed = await readCompiledLoom(location.directory);
      const result = await activate(
        {
          ...identity,
          ...location,
          installationId,
          loomProtocol: bound.manifest.loomProtocol,
        },
        managed,
        makeDefault,
      );
      created = undefined;
      return result;
    } catch (cause) {
      if (cause instanceof LoomError) throw cause;
      throw new LoomError("load", `Could not prepare npm Loom ${spec}`, {
        cause,
        details: { name, packagesDir: base },
      });
    } finally {
      if (created) await rm(created, { recursive: true, force: true });
      await rm(stage, { recursive: true, force: true });
    }
  }
  async function acquire(input: AcquireLoomInput) {
    const { name, version } = input;
    const selected = catalog.find(name, version);
    if (selected) return load(input);
    let fromGlobal = false;
    if (!catalog.origin(name)?.version && (await hasGlobal(name))) {
      const { loom } = await npmLooms.global(name);
      fromGlobal = !version || version === loom.version;
    }
    const installed = await install(
      name,
      version,
      version === undefined,
      fromGlobal,
    );
    return load({ ...input, version: installed.version });
  }
  async function upgrade(name: string): Promise<LoomUpgrade> {
    const managed = catalog.find(name);
    if (!managed && !(await hasGlobal(name)))
      throw new LoomError("load", `No installation of ${name}`);
    let previousVersion: string;
    let incompatible = false;
    try {
      previousVersion = (await load({ name })).loom.version;
    } catch (cause) {
      if (
        managed ||
        !(cause instanceof LoomError) ||
        cause.details?.reason !== "incompatible-loom" ||
        typeof cause.details.version !== "string"
      )
        throw cause;
      previousVersion = cause.details.version;
      incompatible = true;
    }
    const version = await latest(name);
    if (!incompatible && !gt(version, previousVersion)) {
      if (!managed) await install(name, previousVersion, true, true);
      return {
        name,
        previousVersion,
        version: previousVersion,
        status: "current",
      };
    }
    await install(name, version, true);
    return { name, previousVersion, version, status: "upgraded" };
  }
  return {
    acquire(input: AcquireLoomInput) {
      const request = acquireLoomSchema.parse(input);
      return schedule(() => acquire(request));
    },
    upgrade(input: UpgradeLoomInput) {
      const { name } = upgradeLoomSchema.parse(input);
      return schedule(() => upgrade(name));
    },
    install(input: InstallLoomInput) {
      const { name, version, fromGlobal } = installLoomSchema.parse(input);
      return schedule(() =>
        install(name, version, !catalog.origin(name)?.version, fromGlobal),
      );
    },
    use(input: PackageIdentity) {
      const identity = packageIdentitySchema.parse(input);
      return schedule(() => use(identity));
    },
    remove(input: PackageIdentity) {
      const identity = packageIdentitySchema.parse(input);
      return schedule(async () => {
        catalog.remove(identity);
        await rm(packageDirectory(dataDir, identity.name, identity.version), {
          recursive: true,
          force: true,
        });
        return identity;
      });
    },
    schedule,
  };
}
