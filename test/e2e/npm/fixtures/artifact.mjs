import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const hash = (value) => createHash("sha256").update(value).digest("hex");

// Flat JS fixtures use the consumer's installed SDK, including in archive-only CI.
export function sealFixture(scratch, directory, namespace) {
  const require = createRequire(join(scratch, "author/package.json"));
  const sdk = join(scratch, "author/node_modules/@intloom/loom-sdk");
  const { exports } = JSON.parse(
    readFileSync(join(sdk, "package.json"), "utf8"),
  );
  const {
    artifactIdentity,
    describeDefinition,
    readDefinition,
    readSchema,
    unsealedLoomSchema,
  } = require(join(sdk, exports["./framework"].import));
  const filename = join(directory, "loom.json");
  const { artifact: previous, ...raw } = JSON.parse(
    readFileSync(filename, "utf8"),
  );
  const manifest = unsealedLoomSchema.parse(raw);
  const { entry, inputSchema } = manifest;
  const module = namespace ?? require(join(directory, entry.module));
  const loaded = readDefinition(module, entry.export, entry.kind);
  assert.ok(loaded.ok, JSON.stringify(loaded.issues));
  const schema = inputSchema && readSchema(module, inputSchema.export);
  if (schema) assert.ok(schema.ok, JSON.stringify(schema.issues));
  const { definition, tools } = describeDefinition(loaded, schema?.value);
  if (tools) manifest.tools = tools;
  const files = readdirSync(directory)
    .filter((path) => path !== "loom.json")
    .sort()
    .map((path) => ({
      path,
      sha256: hash(readFileSync(join(directory, path))),
    }));
  manifest.artifact = {
    formatVersion: manifest.schemaVersion === "0.7" ? 2 : 1,
    definition,
    files,
  };
  manifest.artifact.buildId = hash(artifactIdentity(manifest));
  writeFileSync(filename, JSON.stringify(manifest));
}
