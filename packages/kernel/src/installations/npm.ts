import { lstat, readdir, realpath } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { loomIdSchema } from "@intloom/loom-sdk/framework";
import { satisfies, validRange } from "semver";
import { z } from "zod";
import { LoomError, toErrorData } from "../errors.ts";
import { resolvePath } from "../paths.ts";
import {
  installationExists,
  npmGlobalDirectory,
  verifiedNpmPrefix,
} from "./acquire.ts";
import {
  readCompiledLoom,
  readPackageMetadata,
  type BoundLoom,
} from "./compiled.ts";
import type { LoomListEntry, NpmLoomBinding } from "./contracts.ts";
import { installedPackageManifest } from "./dependencies.ts";
import {
  projectDependency,
  readLoomProject,
  type LoomProject,
} from "./project.ts";

function verifyPackage(bound: BoundLoom, name: string) {
  if (bound.manifest.package.name !== name)
    throw new LoomError("load", `Installed package does not match ${name}`, {
      details: { name, actualName: bound.manifest.package.name },
    });
}

// These published packages predate the marker. Its absence alone does not
// identify a Loom or authorize replacing a damaged installation.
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
    (name === "@intloom/hello-loom" && version === "0.0.0") ||
    (name === "@intloom/meeting-notes" && version === "1.0.1")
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
  source: NpmLoomBinding["source"],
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
    } catch {
      // A package without a readable marker is not discoverable by enumeration.
      continue;
    }
    const legacy = legacyInstallation(root, name, directory, metadata);
    if (legacy) {
      found.push({
        status: "unavailable",
        packageName: name,
        error: toErrorData(legacy),
      });
      continue;
    }
    if (
      !metadata ||
      typeof metadata !== "object" ||
      !Object.hasOwn(metadata, "loom")
    )
      continue;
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

async function projectPackageDirectory(project: LoomProject, name: string) {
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

export async function openNpmLooms(
  globalModulesDir: string | undefined,
  discoverDefault = false,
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
    if (discoverDefault && !(await installationExists(globalRoot))) {
      if (globalModulesDir)
        await verifiedNpmPrefix(globalRoot, resolve(globalModulesDir));
      return [];
    }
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

  async function select(name: string, project: LoomProject | undefined) {
    if (project && !Object.hasOwn(project.looms, name))
      throw new LoomError("load", `${name} is not enabled in intloom.json`, {
        details: { name, projectDir: project.projectDir },
      });
    const projectDir = project?.projectDir;
    let candidateDirectory: string | undefined;
    try {
      const dependency = project && projectDependency(project, name);
      const local =
        project && dependency !== undefined
          ? await projectPackageDirectory(project, name)
          : undefined;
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
          ? { source: "npm-project" as const, directory: local, projectDir }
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
                      details: { name, globalModulesDir: root },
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
            details: { name },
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
      const { usage, schemaVersion, package: identity } = bound.manifest;
      if (projectDir === undefined && usage === "project")
        throw new LoomError("load", `${name} requires a Loom project`, {
          info: "Select a project root that enables this Loom in intloom.json.",
        });
      if (projectDir !== undefined && usage !== "project")
        throw new LoomError("load", `${name} is not a project Loom`, {
          details: { name, usage, directory },
        });

      const { version } = identity;
      const projectRange = project?.looms[name];
      for (const [file, range] of [
        ["intloom.json", projectRange],
        ["package.json", npmRange === null ? undefined : dependency],
      ] as const) {
        if (range !== undefined && !satisfies(version, range))
          throw new LoomError(
            "load",
            `${name}@${version} does not match ${range} in ${file}`,
            {
              details: { name, version, range, file, directory },
              info: "Install a version that satisfies the project requirements.",
            },
          );
      }

      const loom: NpmLoomBinding = { ...identity, schemaVersion, ...location };
      return { loom, bound };
    } catch (cause) {
      if (cause instanceof LoomError) throw cause;
      throw new LoomError("load", `Could not load npm Loom ${name}`, {
        ...(cause instanceof z.ZodError ? {} : { cause }),
        info: "Check the dependency installation and compiled Loom files.",
        details: {
          name,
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
      });
    }
  }

  return {
    globalRoot,
    async refresh() {
      globalList = await scan();
      return structuredClone(globalList);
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
      if (projectDir === undefined) return structuredClone(globalList);
      const project = await readLoomProject(projectDir, dataDir);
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
    async bind(name: string, projectDir: string | undefined, dataDir: string) {
      return select(
        name,
        projectDir === undefined
          ? undefined
          : await readLoomProject(projectDir, dataDir),
      );
    },
  };
}
