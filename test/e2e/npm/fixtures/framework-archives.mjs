// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: Direct Node test configuration, outside Turbo.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../../../../", import.meta.url));

export function archiveDependencies(scratch, { retain = false } = {}) {
  const reuse = process.env.INTLOOM_REQUIRE_ARCHIVES === "1";
  const archives =
    (reuse || retain) && process.env.INTLOOM_ARCHIVES_DIR
      ? resolve(process.env.INTLOOM_ARCHIVES_DIR)
      : join(scratch, "archives");
  if (!reuse) {
    mkdirSync(archives, { recursive: true });
    const launcher = join(scratch, "launcher");
    execFileSync(
      process.execPath,
      [join(root, "apps/cli/scripts/build-npm-launcher.mjs"), launcher],
      { cwd: root },
    );
    const packages = [
      "packages/loom-sdk",
      "packages/compiler",
      "packages/kernel",
      "apps/cli",
    ];
    const inventory = [
      ...packages.map((path) => join(root, path)),
      launcher,
    ].map((directory) => {
      const { name, version } = JSON.parse(
        readFileSync(join(directory, "package.json"), "utf8"),
      );
      const file = `${name.replace(/^@/, "").replaceAll("/", "-")}-${version}.tgz`;
      const archive = join(archives, file);
      execFileSync(
        "bun",
        [
          "--no-env-file",
          "pm",
          "pack",
          "--ignore-scripts",
          "--quiet",
          "--filename",
          archive,
        ],
        { cwd: directory },
      );
      return {
        name,
        version,
        file,
        sha256: createHash("sha256")
          .update(readFileSync(archive))
          .digest("hex"),
      };
    });
    writeFileSync(
      join(archives, "packages.json"),
      `${JSON.stringify({ scope: "authoring", packages: inventory }, null, 2)}\n`,
    );
  }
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
  for (const { name, file, sha256 } of inventory.packages) {
    const archive = join(archives, file);
    assert.equal(
      createHash("sha256").update(readFileSync(archive)).digest("hex"),
      sha256,
      name,
    );
    dependencies[name] = `file:${archive}`;
  }
  return { inventory, dependencies };
}
