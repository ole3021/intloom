// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: Direct Node test configuration, outside Turbo.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { packageSources } from "../../../../scripts/npm-packages.mjs";

export const root = fileURLToPath(new URL("../../../../", import.meta.url));

function digest(archive) {
  const data = readFileSync(archive);
  return {
    sha256: createHash("sha256").update(data).digest("hex"),
    integrity: `sha512-${createHash("sha512").update(data).digest("base64")}`,
  };
}

function verifyArchive(directory, archive, scratch, name) {
  const sources = globSync("src/**/*.{ts,tsx}", {
    cwd: directory,
    exclude: ["**/*.spec.ts", "**/*.intg.ts", "**/*.d.ts"],
  }).map((source) => source.replaceAll("\\", "/"));
  const expected = ["package.json", "LICENSE", "README.md"];
  if (name === "intloom") expected.push("dist/bin.js");
  if (name === "@intloom/kernel")
    expected.push(
      "src/providers/provider-catalog.json",
      "dist/providers/provider-catalog.json",
    );
  const unpacked = mkdtempSync(join(scratch, "archive-"));
  execFileSync("tar", ["-xzf", archive, "-C", unpacked]);
  const pkg = join(unpacked, "package");
  for (const source of sources) {
    const stem = `dist/${source.slice("src/".length).replace(/\.tsx?$/, "")}`;
    const mapFile = join(pkg, `${stem}.js.map`);
    const map = JSON.parse(readFileSync(mapFile, "utf8"));
    assert.deepEqual(
      map.sources.map((path) =>
        resolve(dirname(mapFile), map.sourceRoot ?? "", path),
      ),
      [join(pkg, source)],
      source,
    );
    expected.push(source, `${stem}.js`, `${stem}.js.map`, `${stem}.d.ts`);
  }
  const files = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" })
    .trim()
    .split(/\r?\n/);
  assert.deepEqual(
    files.sort(),
    expected.map((file) => `package/${file}`).sort(),
  );
  for (const file of expected) {
    if (file === "package.json") continue;
    assert.ok(
      readFileSync(join(pkg, file)).equals(readFileSync(join(directory, file))),
      file,
    );
  }
}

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
      verifyArchive(directory, archive, scratch, name);
      return {
        name,
        version,
        file,
        ...digest(archive),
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
  for (const { name, file, sha256, integrity } of inventory.packages) {
    const archive = join(archives, file);
    assert.deepEqual(digest(archive), { sha256, integrity }, name);
    dependencies[name] = `file:${archive}`;
  }
  return { inventory, dependencies, archives, reuse };
}

// Consumer jobs still build the sources, then install the exact retained tarballs.
export function officialArchives({ archives, reuse }, looms) {
  const list = join(archives, "looms.json");
  const packages = looms.map(({ manifest, packed, path }) => {
    const { name, version } = manifest.package;
    const file = packed.filename;
    const archive = join(archives, file);
    if (!reuse) copyFileSync(path, archive);
    const identity = digest(archive);
    if (!reuse) assert.equal(identity.integrity, packed.integrity);
    const included = JSON.parse(
      execFileSync("tar", ["-xOzf", archive, "package/loom.json"], {
        encoding: "utf8",
      }),
    );
    assert.deepEqual(included, manifest);
    return {
      name,
      version,
      file,
      ...identity,
      buildId: manifest.artifact.buildId,
    };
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
