import { lstat, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import {
  packageIdentitySchema,
  decodeUtf8,
  type CompiledLoom,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import { LoomError } from "../errors.ts";
import { readConfig, writeConfig } from "../persistence/config.ts";
import {
  projectConfigFile,
  resolveDirectory,
  resolveWorkDirectory,
} from "../paths.ts";
import type { storeGenerations } from "../store/migrations.ts";
import type { openBuilds } from "./artifacts.ts";
import { readPackageMetadata } from "./compiled.ts";
import type { openNpmLooms } from "./npm.ts";
import {
  projectConfigSchema,
  projectFileSchema,
  projectRequestSchema,
  type ProjectRequest,
  type ProjectResult,
} from "./project-contracts.ts";

export function requireProject(directory: string) {
  const file = projectConfigFile(directory);
  const config = readConfig(file, projectConfigSchema);
  if (!config)
    throw new LoomError(
      "load",
      "No intloom.json in the selected directory. Run intloom project init to initialize this project.",
      {
        details: { file, reason: "project-not-found" },
      },
    );
  return config;
}

const requirements = z.record(z.string(), z.string()).optional();
const packageDependencies = z.object({
  dependencies: requirements,
  optionalDependencies: requirements,
  devDependencies: requirements,
  peerDependencies: requirements,
});

export async function readIntloomProject(
  directory: string,
  dataDir: string,
  candidate?: string,
) {
  let projectDir: string;
  try {
    projectDir = await resolveWorkDirectory(directory, dataDir);
  } catch (cause) {
    throw new LoomError("load", "Invalid Intloom project directory", {
      cause,
      info: "Choose an existing project root outside Kernel data.",
      details: { directory },
    });
  }
  const config = requireProject(projectDir);

  const packageFile = join(projectDir, "package.json");
  let npm: z.output<typeof packageDependencies> | undefined;
  if (candidate || Object.keys(config.looms).length > 0) {
    try {
      npm = packageDependencies.parse(
        JSON.parse(decodeUtf8(await readFile(packageFile))),
      );
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== "ENOENT")
        throw new LoomError(
          "load",
          "Could not read the project's package.json",
          {
            cause,
            details: { file: packageFile },
          },
        );
    }
  }
  return { projectDir, looms: config.looms, packageFile, npm };
}

export type IntloomProject = Awaited<ReturnType<typeof readIntloomProject>>;

export async function checkProjectPaths(
  projectDir: string,
  manifest: CompiledLoom,
) {
  const { name } = manifest.package;
  const previous =
    requireProject(projectDir).approvedFileOperations?.[name] ?? [];
  const operations = manifest.fileOperations ?? [];
  const added = operations.filter(
    (op) =>
      !previous.some(
        (old) =>
          old.action === op.action &&
          old.kind === op.kind &&
          old.path === op.path,
      ),
  );
  const existingPaths: string[] = [];
  for (const path of new Set(added.map((op) => op.path))) {
    try {
      await lstat(join(projectDir, path));
      existingPaths.push(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT")
        throw new LoomError("load", `Cannot inspect project path: ${path}`, {
          cause: error,
        });
    }
  }
  return {
    existingPaths,
    accept(current = requireProject(projectDir)) {
      if (!added.length && previous.length === operations.length) return false;
      current.approvedFileOperations ??= {};
      current.approvedFileOperations[name] = operations;
      return true;
    },
  };
}

export async function manageProject(
  input: ProjectRequest,
  dataDir: string,
  npm: Awaited<ReturnType<typeof openNpmLooms>>,
  builds: ReturnType<typeof openBuilds>,
  generations: ReturnType<typeof storeGenerations>,
  signal: AbortSignal,
): Promise<ProjectResult> {
  const request = projectRequestSchema.parse(input);
  const projectDir = await resolveWorkDirectory(request.projectDir, dataDir);
  const file = projectConfigFile(projectDir);
  if (request.action === "init" && !readConfig(file, projectConfigSchema)) {
    const config = { schemaVersion: "0.6" as const, looms: {} };
    await writeFile(file, `${JSON.stringify(config, null, 2)}\n`, {
      flag: "wx",
    });
    return { projectDir, config, status: "created" };
  }
  const config = requireProject(projectDir);
  if (request.action === "init" || request.action === "status")
    return { projectDir, config, status: "ready" };
  if (request.action === "remove") {
    const { name } = request;
    if (!Object.hasOwn(config.looms, name))
      throw new LoomError(
        "validation",
        `${name} is not enabled in intloom.json`,
      );
    delete config.looms[name];
    if (config.approvedFileOperations) {
      delete config.approvedFileOperations[name];
      if (!Object.keys(config.approvedFileOperations).length)
        delete config.approvedFileOperations;
    }
    writeConfig(file, config);
    return { projectDir, config, status: "removed" };
  }
  let name: string;
  let range: string | undefined;
  if ("directory" in request) {
    try {
      const directory = await resolveDirectory(request.directory);
      const metadata = await readPackageMetadata(directory);
      name = packageIdentitySchema.strip().parse(metadata).name;
      const path = relative(projectDir, directory).split(sep).join("/") || ".";
      range = projectFileSchema.parse(
        `file:${path.startsWith("../") || path === "." ? path : `./${path}`}`,
      );
    } catch (cause) {
      throw new LoomError("load", "Invalid local project-only Loom directory", {
        cause,
        details: { directory: request.directory },
        info: "Select the complete dist directory produced by intloom loom build.",
      });
    }
  } else {
    name = request.name;
    range =
      request.range ??
      (Object.hasOwn(config.looms, name) ? config.looms[name] : undefined);
  }
  const project = await readIntloomProject(projectDir, dataDir, name);
  project.looms[name] = range ?? "*";
  const candidate = await npm.projectCandidate(project, name, signal);
  const { loom, bound, check } = await builds.pin(
    candidate.loom,
    candidate.bound,
  );
  const { existingPaths, accept } = await checkProjectPaths(
    projectDir,
    bound.manifest,
  );
  const result = {
    projectDir,
    loom,
    config,
    existingPaths,
    fileOperations: bound.manifest.fileOperations,
  };
  if (existingPaths.length && !request.confirm)
    return { ...result, status: "confirmation-required" };
  await generations.inspect(loom, bound, "initialize");
  check();
  const selected = range ?? bound.manifest.package.version;
  const current = requireProject(projectDir);
  if (accept(current) || selected !== current.looms[name]) {
    current.looms[name] = selected;
    writeConfig(file, current);
  }
  return { ...result, config: current, status: "added" };
}

export function projectDependency(project: IntloomProject, name: string) {
  const { npm } = project;
  if (!npm) return;
  const has = (field: keyof typeof npm) =>
    Object.hasOwn(npm[field] ?? {}, name);
  if (
    has("optionalDependencies") ||
    (!has("dependencies") &&
      (has("devDependencies") || has("peerDependencies")))
  )
    throw new LoomError(
      "load",
      `Unsupported local dependency declaration for ${name}`,
      {
        info: "Declare a project-only Loom under package.json dependencies.",
        details: { file: project.packageFile, name },
      },
    );
  if (has("dependencies")) return npm.dependencies?.[name];
}
