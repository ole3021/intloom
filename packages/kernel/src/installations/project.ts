import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { decodeUtf8, loomIdSchema } from "@intloom/loom-sdk/framework";
import { validRange } from "semver";
import { z } from "zod";
import { LoomError } from "../errors.ts";
import { projectConfigFile, resolveWorkDirectory } from "../paths.ts";

import { modelSettingsSchema } from "../protocol/settings.ts";
export const projectConfigSchema = z.strictObject({
  models: modelSettingsSchema.optional(),
  schemaVersion: z.literal("0.6"),
  looms: z.record(
    loomIdSchema,
    z.string().refine((value) => validRange(value) !== null, {
      message: "Expected an npm semantic version or version range",
    }),
  ),
});

const requirements = z.record(z.string(), z.string()).optional();
const packageDependencies = z.object({
  dependencies: requirements,
  optionalDependencies: requirements,
  devDependencies: requirements,
  peerDependencies: requirements,
});

export async function readLoomProject(directory: string, dataDir: string) {
  let projectDir: string;
  try {
    projectDir = await resolveWorkDirectory(directory, dataDir);
  } catch (cause) {
    throw new LoomError("load", "Invalid Loom project directory", {
      cause,
      info: "Choose an existing project root outside Kernel data.",
      details: { directory },
    });
  }
  const configFile = projectConfigFile(projectDir);
  let config: z.output<typeof projectConfigSchema>;
  try {
    config = projectConfigSchema.parse(
      JSON.parse(decodeUtf8(await readFile(configFile))),
    );
  } catch (cause) {
    throw new LoomError("load", "Could not read the project's intloom.json", {
      cause,
      info: "Use a valid intloom.json with a looms version map at the selected root.",
      details: { file: configFile },
    });
  }

  const packageFile = join(projectDir, "package.json");
  let npm: z.output<typeof packageDependencies> | undefined;
  if (Object.keys(config.looms).length > 0) {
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

export type LoomProject = Awaited<ReturnType<typeof readLoomProject>>;

export function projectDependency(project: LoomProject, name: string) {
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
        info: "Declare a project Loom under package.json dependencies.",
        details: { file: project.packageFile, name },
      },
    );
  if (has("dependencies")) return npm.dependencies?.[name];
}
