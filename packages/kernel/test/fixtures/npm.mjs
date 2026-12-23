import { seal } from "./seal.mjs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../../dist/diagnostics.js";

export const projectLoom = "@fixture/project-loom";

export function writeJson(path, data) {
  return writeFile(path, JSON.stringify(data));
}

export async function npmFixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "intloom-npm-")));
  const dataDir = join(root, "data");
  const globalModulesDir = join(root, "global", "node_modules");
  await mkdir(globalModulesDir, { recursive: true });
  let kernel;
  t.after(async () => {
    try {
      await kernel?.stop();
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });
  return {
    root,
    dataDir,
    globalModulesDir,
    async open(options = {}) {
      kernel = await startServer({ dataDir, globalModulesDir, ...options });
      return kernel;
    },
  };
}

export async function writeProject(directory, range = "*", dependency) {
  await mkdir(directory, { recursive: true });
  await writeJson(join(directory, "intloom.json"), {
    schemaVersion: "0.6",
    looms: { [projectLoom]: range },
  });
  if (dependency !== undefined)
    await writeJson(join(directory, "package.json"), {
      dependencies: { [projectLoom]: dependency },
    });
  return directory;
}

export async function npmLoom(modules, options = {}) {
  const {
    name = projectLoom,
    version = "1.2.3",
    usage,
    schema,
    requireWorkDir,
    permissions,
    source,
    entryKind = "code",
  } = options;
  const directory = join(modules, name);
  await mkdir(directory, { recursive: true });
  await writeJson(join(directory, "package.json"), {
    name,
    version,
    type: "module",
    loom: "./loom.json",
    exports: "./main.js",
  });
  await writeJson(join(directory, "loom.json"), {
    loomProtocol: "0.8",
    name: `Fixture ${name}`,
    package: { name, version },
    usage,
    fileOperations: options.fileOperations,
    requireWorkDir,
    permissions,
    entry: { module: "main.js", export: "default", kind: entryKind },
    ...(schema
      ? { inputSchema: { module: "main.js", export: "inputSchema" } }
      : {}),
  });
  await writeFile(
    join(directory, "main.js"),
    `
    ${schema ? `import { z } from ${JSON.stringify(import.meta.resolve("zod"))}; export const inputSchema = z.object(${schema});` : ""}
    ${entryKind === "workflow" && !schema ? `import {z} from ${JSON.stringify(import.meta.resolve("zod"))};` : ""}
    ${
      source ??
      `export default { kind: "code", async fn(input, context) {
      const count = (await context.storage.get("count",{scope:"loom"}) ?? 0) + 1;
      await context.storage.set("count", count,{scope:"loom"});
      return { input, count, workDir: context.workDir, version: context.loom.version };
    } };`
    }
  `,
  );
  return seal(directory, options.description);
}
