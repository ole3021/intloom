// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: Direct Node test configuration, outside Turbo.
import assert from "node:assert/strict";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  archiveDigest,
  describeLoomArchive,
  packFrameworkArchives,
} from "../../../../scripts/npm-archives.mjs";
import { packageSources } from "../../../../scripts/npm-packages.mjs";

export { root } from "../../../../scripts/npm-packages.mjs";

export function archiveDependencies(scratch, { retain = false } = {}) {
  const reuse = process.env.INTLOOM_REQUIRE_ARCHIVES === "1";
  const shared = process.env.INTLOOM_FRAMEWORK_ARCHIVES;
  const target = (reuse || retain) && process.env.INTLOOM_ARCHIVES_DIR;
  const archives =
    shared ?? (target ? resolve(target) : join(scratch, "archives"));
  // A focused node --test run can still build its own archives.
  if (!shared && !reuse) packFrameworkArchives(archives, scratch);
  const inventory = JSON.parse(
    readFileSync(join(archives, "packages.json"), "utf8"),
  );
  assert.equal(inventory.scope, "authoring");
  assert.deepEqual(inventory.packages.map(({ name }) => name).sort(), [
    "@intloom/cli",
    "@intloom/compiler",
    "@intloom/kernel",
    "@intloom/loom-sdk",
    "intloom",
  ]);
  const dependencies = {};
  for (const { name, file, sha256, integrity } of inventory.packages) {
    const archive = join(archives, file);
    assert.deepEqual(archiveDigest(archive), { sha256, integrity }, name);
    dependencies[name] = `file:${archive}`;
  }
  return { inventory, dependencies, archives, reuse };
}

// Consumer jobs still build the sources, then install the exact retained tarballs.
export function officialArchives({ archives, reuse }, looms) {
  const list = join(archives, "looms.json");
  const packages = looms.map(({ manifest, packed, path }) => {
    const archive = join(archives, packed.filename);
    if (!reuse) copyFileSync(path, archive);
    const item = describeLoomArchive(archive, manifest);
    if (!reuse) assert.equal(item.integrity, packed.integrity);
    return item;
  });
  assert.deepEqual(
    packages.map((item) => item.name).sort(),
    [...packageSources().values()]
      .filter((pkg) => pkg.group === "looms")
      .map((pkg) => pkg.name)
      .sort(),
  );
  if (reuse) assert.deepEqual(JSON.parse(readFileSync(list, "utf8")), packages);
  else writeFileSync(list, `${JSON.stringify(packages, null, 2)}\n`);
  return Object.fromEntries(
    packages.map(({ name, file }) => [name, `file:${join(archives, file)}`]),
  );
}
