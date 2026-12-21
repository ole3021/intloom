import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { root } from "./npm-packages.mjs";

export function archiveDigest(archive) {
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

export function packFrameworkArchives(archives, scratch) {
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
  const inventory = [...packages.map((path) => join(root, path)), launcher].map(
    (directory) => {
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
      return { name, version, file, ...archiveDigest(archive) };
    },
  );
  writeFileSync(
    join(archives, "packages.json"),
    `${JSON.stringify({ scope: "authoring", packages: inventory }, null, 2)}\n`,
  );
}

export function packLoomArchive(dist, destination, env) {
  const [packed] = JSON.parse(
    execFileSync(
      "npm",
      ["pack", "--json", "--ignore-scripts", "--pack-destination", destination],
      { cwd: dist, env, encoding: "utf8" },
    ),
  );
  return packed;
}

export function describeLoomArchive(archive, manifest) {
  const included = JSON.parse(
    execFileSync("tar", ["-xOzf", archive, "package/loom.json"], {
      encoding: "utf8",
    }),
  );
  assert.deepEqual(included, manifest);
  return {
    name: manifest.package.name,
    version: manifest.package.version,
    file: basename(archive),
    ...archiveDigest(archive),
    buildId: manifest.artifact.buildId,
  };
}
