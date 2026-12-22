import { lstat, readdir, realpath } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  loomIdSchema,
  packageIdentitySchema,
} from "@intloom/loom-sdk/framework";
import { Range, satisfies, validRange } from "semver";
import { z } from "zod";
import { LoomError, toErrorData } from "../errors.ts";
import { resolvePath } from "../paths.ts";
import {
  installationExists,
  installGlobalProjectLoom,
  npmGlobalDirectory,
} from "./acquire.ts";
import type { InstallationCatalog } from "./catalog.ts";
import {
  readCompiledLoom,
  readPackageMetadata,
  type BoundLoom,
} from "./compiled.ts";
import type { LoomListEntry, NamedLoomBinding } from "./contracts.ts";
import { installedPackageManifest } from "./dependencies.ts";
import {
  projectDependency,
  readIntloomProject,
  type IntloomProject,
} from "./project.ts";

function verifyPackage(bound: BoundLoom, name: string) {
  if (bound.manifest.package.name !== name)
    throw new LoomError("load", `Installed package does not match ${name}`, {
      details: { name, actualName: bound.manifest.package.name },
    });
}

function legacyInstallation(
  root: string,
  name: string,
  directory: string,
  metadata: unknown,
) {
  if (
    directory !== join(root, name) ||
    !metadata ||
    typeof metadata !== "object" ||
    Object.hasOwn(metadata, "loom") ||
    !("name" in metadata) ||
    metadata.name !== name ||
    !("version" in metadata)
  )
    return;
  const { version } = metadata;
  if (
    typeof version === "string" &&
    packageIdentitySchema.shape.version.safeParse(version).success
  )
    return new LoomError(
      "load",
      `${name}@${version} is incompatible: package.json has no loom field`,
      {
        details: {
          reason: "incompatible-loom",
          name,
          version,
          directory,
          globalModulesDir: root,
        },
        info: "Upgrade the installed standalone Loom before using it.",
      },
    );
}

function listed(
  packageName: string,
  { manifest }: BoundLoom,
  source: NamedLoomBinding["source"],
): LoomListEntry {
  const { name, description, usage } = manifest;
  return {
    status: "available",
    packageName,
    name,
    ...(description === undefined ? {} : { description }),
    version: manifest.package.version,
    source,
    usage,
  };
}

async function discoverGlobal(root: string) {
  const names: string[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (entry.name.startsWith("@") && entry.isDirectory()) {
      for (const item of await readdir(join(root, entry.name), {
        withFileTypes: true,
      }))
        if (item.isDirectory() || item.isSymbolicLink())
          names.push(`${entry.name}/${item.name}`);
    } else if (entry.isDirectory() || entry.isSymbolicLink()) {
      names.push(entry.name);
    }
  }
  const found: LoomListEntry[] = [];
  for (const name of names.sort()) {
    if (!loomIdSchema.safeParse(name).success) continue;
    let directory: string;
    let metadata: unknown;
    try {
      directory = await realpath(join(root, name));
      metadata = await readPackageMetadata(directory);
      if (!metadata || typeof metadata !== "object") continue;
      if (!Object.hasOwn(metadata, "loom")) {
        // Old packages shipped a root declaration. SDK consumers can be ordinary apps.
        if (!(await lstat(join(directory, "loom.yaml"))).isFile()) continue;
        const legacy = legacyInstallation(root, name, directory, metadata);
        if (legacy)
          found.push({
            status: "unavailable",
            packageName: name,
            error: toErrorData(legacy),
          });
        continue;
      }
    } catch {
      // A package without a readable marker is not discoverable by enumeration.
      continue;
    }
    try {
      const bound = await readCompiledLoom(directory, metadata);
      verifyPackage(bound, name);
      found.push(listed(name, bound, "npm-global"));
    } catch (cause) {
      found.push({
        status: "unavailable",
        packageName: name,
        error: toErrorData(
          new LoomError("load", `Invalid global Loom: ${name}`, {
            cause,
            details: { directory },
          }),
        ),
      });
    }
  }
  return found;
}

async function projectPackageDirectory(
  project: IntloomProject,
  name: string,
  declared: boolean,
) {
  const direct = join(project.projectDir, "node_modules", name);
  const slot = await lstat(direct).catch((error) => {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  });
  if (slot)
    return realpath(direct).catch((cause) => {
      throw new LoomError("load", `Broken project installation of ${name}`, {
        cause,
        details: { directory: direct },
      });
    });
  if (!declared) return;
  const metadata = installedPackageManifest(name, project.packageFile);
  if (metadata !== undefined) return realpath(dirname(metadata));

  // Node also reports "not found" for a dangling installation link.
  for (let root = project.projectDir; ; root = dirname(root)) {
    const slot = join(root, "node_modules", name);
    const entry = await lstat(slot).catch((cause) => {
      if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause;
    });
    if (entry)
      throw new LoomError("load", `Broken project installation of ${name}`, {
        details: { directory: slot },
        info: "Repair the project's npm installation before running this Loom.",
      });
    if (root === dirname(root)) return;
  }
}

function projectRange(
  project: IntloomProject,
  name: string,
  npmRange: string | null,
) {
  const range = project.looms[name] ?? "*";
  if (!npmRange || npmRange === "*") return range;
  if (range === "*") return npmRange;
  const declared = new Range(npmRange);
  const requested = new Range(range);
  if (!declared.intersects(requested))
    throw new LoomError(
      "load",
      `No common version for ${name} in package.json and intloom.json`,
    );
  return declared.set
    .flatMap((a) =>
      requested.set.map(
        (b) =>
          [...a, ...b]
            .map((item) => item.value)
            .join(" ")
            .trim() || "*",
      ),
    )
    .join(" || ");
}

export async function openNpmLooms(
  globalModulesDir: string | undefined,
  discoverDefault: boolean,
  catalog: InstallationCatalog,
) {
  let globalRoot: string | undefined;
  let globalList: readonly LoomListEntry[] = [];
  const directory =
    globalModulesDir ??
    (discoverDefault
      ? await npmGlobalDirectory().catch(() => undefined)
      : undefined);
  async function scan() {
    if (!globalRoot) return [];
    if (discoverDefault && !(await installationExists(globalRoot))) return [];
    return discoverGlobal(globalRoot);
  }
  if (directory !== undefined) {
    try {
      globalRoot = discoverDefault
        ? await resolvePath(resolve(directory), "/")
        : await realpath(resolve(directory));
      globalList = await scan();
    } catch (cause) {
      throw new LoomError(
        "load",
        `Could not discover npm global Looms in ${directory}`,
        {
          cause,
          info: "Provide a readable npm global node_modules directory.",
          details: { directory },
        },
      );
    }
  }

  async function select(
    name: string,
    project: IntloomProject | undefined,
    exact?: string,
    globalOnly = false,
  ) {
    if (project && exact)
      throw new LoomError(
        "validation",
        "Project-only Loom versions are selected by the project",
      );
    if (project && !Object.hasOwn(project.looms, name))
      throw new LoomError("load", `${name} is not enabled in intloom.json`, {
        details: { name, projectDir: project.projectDir },
      });
    const projectDir = project?.projectDir;
    const source = project?.looms[name];
    const file = source?.startsWith("file:") ? source.slice(5) : undefined;
    let candidateDirectory: string | undefined;
    try {
      const managed =
        !project && !globalOnly ? catalog.find(name, exact) : undefined;
      if (managed) {
        candidateDirectory = managed.directory;
        const bound = await readCompiledLoom(managed.directory);
        verifyPackage(bound, name);
        if (
          bound.manifest.usage !== "standalone" ||
          bound.manifest.package.version !== managed.version ||
          bound.manifest.artifact.buildId !== managed.buildId
        )
          throw new LoomError(
            "load",
            "The managed Loom installation has changed",
            { details: { directory: managed.directory } },
          );
        const loom: NamedLoomBinding = {
          ...bound.manifest.package,
          loomProtocol: bound.manifest.loomProtocol,
          ...catalog.location(managed, managed.importedFrom),
          buildId: managed.buildId,
          installationId: managed.installationId,
        };
        return { loom, bound };
      }
      if (!project && !globalOnly && exact && catalog.origin(name)?.version)
        throw new LoomError(
          "load",
          `No managed installation of ${name}@${exact}`,
        );
      const dependency = project && projectDependency(project, name);
      let local: string | undefined;
      if (project && file) {
        candidateDirectory = resolve(project.projectDir, file);
        local = await realpath(candidateDirectory);
      } else if (project) {
        local = await projectPackageDirectory(
          project,
          name,
          dependency !== undefined,
        );
      }
      const npmRange = dependency === undefined ? null : validRange(dependency);
      if (local === undefined && dependency !== undefined && npmRange === null)
        throw new LoomError(
          "load",
          `${name} requires its declared project installation`,
          {
            info: "Install the project dependency. Its npm source cannot be verified against a global version.",
            details: { name },
          },
        );
      const root = globalRoot;
      const location =
        local !== undefined && projectDir !== undefined
          ? {
              source: file
                ? ("project-file" as const)
                : ("npm-project" as const),
              directory: local,
              projectDir,
            }
          : root === undefined
            ? undefined
            : {
                source: "npm-global" as const,
                globalModulesDir: root,
                directory: await realpath(join(root, name)).catch((cause) => {
                  if ((cause as NodeJS.ErrnoException).code !== "ENOENT")
                    throw cause;
                  throw new LoomError(
                    "load",
                    `No usable global installation of ${name}`,
                    {
                      cause,
                      info: "Check the selected npm global modules directory or install the project dependency.",
                      details: {
                        name,
                        globalModulesDir: root,
                        reason: "missing-installation",
                      },
                    },
                  );
                }),
                ...(projectDir === undefined ? {} : { projectDir }),
              };
      if (!location)
        throw new LoomError(
          "load",
          `No npm installation of ${name} is available`,
          {
            info: "Install the project dependency or provide an npm global modules directory.",
            details: { name, reason: "missing-installation" },
          },
        );

      const { directory } = location;
      candidateDirectory = directory;
      const metadata = await readPackageMetadata(directory);
      if (location.source === "npm-global" && !project) {
        const legacy = legacyInstallation(
          location.globalModulesDir,
          name,
          directory,
          metadata,
        );
        if (legacy) throw legacy;
      }
      const bound = await readCompiledLoom(directory, metadata);
      verifyPackage(bound, name);
      const { usage, loomProtocol, package: identity } = bound.manifest;
      if (projectDir === undefined && usage === "project")
        throw new LoomError("load", `${name} requires an Intloom project`, {
          info: "Select a project root that enables this Loom in intloom.json.",
        });
      if (projectDir !== undefined && usage !== "project")
        throw new LoomError("load", `${name} is not a project-only Loom`, {
          details: { name, usage, directory },
        });

      const { version } = identity;
      if (exact && version !== exact)
        throw new LoomError("load", `No installation of ${name}@${exact}`);
      const projectRange = file ? undefined : source;
      for (const [file, range] of [
        ["intloom.json", projectRange],
        ["package.json", npmRange === null ? undefined : dependency],
      ] as const) {
        if (range !== undefined && !satisfies(version, range))
          throw new LoomError(
            "load",
            `${name}@${version} does not match ${range} in ${file}`,
            {
              details: {
                name,
                version,
                range,
                file,
                directory,
                source: location.source,
              },
              info: "Install a version that satisfies the project requirements.",
            },
          );
      }

      const loom: NamedLoomBinding = { ...identity, loomProtocol, ...location };
      return { loom, bound };
    } catch (cause) {
      if (cause instanceof LoomError) throw cause;
      throw new LoomError(
        "load",
        file
          ? `Could not load project-only Loom ${name} from ${source}`
          : `Could not load npm Loom ${name}`,
        {
          ...(cause instanceof z.ZodError ? {} : { cause }),
          info: file
            ? "Rebuild the Loom or update its file: path with intloom project add."
            : "Check the dependency installation and compiled Loom files.",
          details: {
            name,
            ...(file &&
              source && { source: "project-file", reference: source }),
            ...(cause instanceof z.ZodError && {
              issues: cause.issues.map(({ path, message }) => ({
                path: path.map(String),
                message,
              })),
            }),
            ...(projectDir === undefined ? {} : { projectDir }),
            ...(candidateDirectory === undefined
              ? {}
              : { directory: candidateDirectory }),
          },
        },
      );
    }
  }

  async function listAvailable() {
    const available = new Map(
      globalList.map((item) => [item.packageName, structuredClone(item)]),
    );
    for (const { name, default: isDefault } of catalog.list()) {
      if (!isDefault) continue;
      try {
        const { bound } = await select(name, undefined);
        available.set(name, listed(name, bound, "managed"));
      } catch (cause) {
        if (!(cause instanceof LoomError)) throw cause;
        available.set(name, {
          status: "unavailable",
          packageName: name,
          error: toErrorData(cause),
        });
      }
    }
    return [...available.values()].sort((a, b) =>
      a.packageName.localeCompare(b.packageName),
    );
  }
  return {
    globalRoot,
    async projectCandidate(
      project: IntloomProject,
      name: string,
      signal: AbortSignal,
    ) {
      try {
        return await select(name, project);
      } catch (error) {
        if (
          !(error instanceof LoomError) ||
          error.details?.reason !== "missing-installation" ||
          !globalRoot
        )
          throw error;
        const range = projectRange(
          project,
          name,
          validRange(projectDependency(project, name) ?? "*"),
        );
        if (await installationExists(join(globalRoot, name))) throw error;
        await installGlobalProjectLoom(globalRoot, name, range, signal);
        const selected = await select(name, project);
        globalList = await scan();
        return selected;
      }
    },
    global: (name: string) => select(name, undefined, undefined, true),
    async refresh() {
      globalList = await scan();
      return listAvailable();
    },
    remember(name: string, bound: BoundLoom) {
      globalList = [
        ...globalList.filter((item) => item.packageName !== name),
        listed(name, bound, "npm-global"),
      ].sort((left, right) =>
        left.packageName.localeCompare(right.packageName),
      );
    },
    async list(projectDir: string | undefined, dataDir: string) {
      if (projectDir === undefined) return listAvailable();
      const project = await readIntloomProject(projectDir, dataDir);
      return Promise.all(
        Object.keys(project.looms)
          .sort()
          .map(async (name): Promise<LoomListEntry> => {
            try {
              const { bound, loom } = await select(name, project);
              return listed(name, bound, loom.source);
            } catch (error) {
              if (!(error instanceof LoomError)) throw error;
              return {
                status: "unavailable",
                packageName: name,
                error: toErrorData(error),
              };
            }
          }),
      );
    },
    async bind(
      name: string,
      projectDir: string | undefined,
      dataDir: string,
      version?: string,
    ) {
      return select(
        name,
        projectDir === undefined
          ? undefined
          : await readIntloomProject(projectDir, dataDir),
        version,
      );
    },
  };
}
