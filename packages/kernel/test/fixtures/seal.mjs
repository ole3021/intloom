import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  artifactIdentity,
  unsealedLoomSchema,
  readDefinition,
  describeDefinition,
  readSchema,
} from "@intloom/loom-sdk/framework";

const hash = (body) => createHash("sha256").update(body).digest("hex");

// Fixture compiler for hand-written JS packages. The Kernel itself never imports these modules.
export async function seal(directory, description, omitTools = false) {
  const path = join(directory, "loom.json");
  const raw = JSON.parse(await readFile(path, "utf8"));
  delete raw.artifact;
  if (raw.entries) {
    const { entry, inputSchema, fromEntryInput, output } = raw.entries.main;
    delete raw.entries;
    Object.assign(raw, { entry, inputSchema, fromEntryInput, output });
  }
  const manifest = unsealedLoomSchema.parse(raw);
  if (manifest.entry.kind === "workflow") {
    const { module, export: name } = manifest.entry;
    manifest.inputSchema = { module, export: name, property: "inputSchema" };
  }
  const files = [];
  async function scan(folder) {
    for (const entry of await readdir(join(directory, folder), {
      withFileTypes: true,
    })) {
      const file = join(folder, entry.name);
      if (
        file === "loom.json" ||
        entry.name === "node_modules" ||
        entry.isSymbolicLink()
      )
        continue;
      if (entry.isDirectory()) await scan(file);
      else
        files.push({
          path: file,
          sha256: hash(await readFile(join(directory, file))),
        });
    }
  }
  await scan("");
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  if (!description) {
    const load = (ref) =>
      import(
        pathToFileURL(join(directory, ref.module)).href +
          "?build=" +
          files.find((item) => item.path === join(ref.module)).sha256
      );
    const ref = manifest.entry;
    const entry = readDefinition(await load(ref), ref.export, ref.kind);
    if (!entry.ok) throw new Error(JSON.stringify(entry.issues));
    const schema = manifest.inputSchema;
    const input = schema?.property
      ? entry.value.inputSchema
      : schema
        ? readSchema(await load(schema), schema.export).value
        : undefined;
    description = describeDefinition(entry, input);
  }
  if (description.tools && !omitTools) manifest.tools = description.tools;
  const { entry, output, inputSchema, fromEntryInput, tools, ...shared } =
    manifest;
  const result = {
    ...shared,
    entries: {
      main: {
        entry,
        output,
        inputSchema,
        fromEntryInput,
        tools,
        definition: description.definition,
      },
    },
    artifact: {
      formatVersion: 4,
      files,
    },
  };
  result.artifact.buildId = hash(artifactIdentity(result));
  await writeFile(path, JSON.stringify(result));
  return directory;
}
