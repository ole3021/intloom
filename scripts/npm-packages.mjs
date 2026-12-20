import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { globSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("../", import.meta.url));

export function packageSources() {
  const sources = new Map();
  for (const [group, patterns] of Object.entries({
    libraries: ["packages/*/package.json"],
    cli: ["apps/cli/package.json", "apps/cli/launcher/package.json"],
    looms: ["examples/*/package.json"],
  })) {
    for (const file of globSync(patterns, { cwd: root }).sort()) {
      const source = JSON.parse(readFileSync(join(root, file), "utf8"));
      if (source.private || source.publishConfig?.access !== "public") continue;
      const { name, version } = source;
      assert.match(name, /^(?:@intloom\/[a-z0-9][a-z0-9-]*|intloom)$/);
      assert.ok(!sources.has(name), `Duplicate public package: ${name}`);
      const directory = dirname(file);
      if (group === "looms") {
        assert.equal(source.private, false, file);
        assert.equal(directory, `examples/${name.slice("@intloom/".length)}`);
      }
      sources.set(name, { name, version, group, directory, source });
    }
  }
  return sources;
}

export function inspectPackage(directory, item, sources) {
  const { name, version, file, sha256, integrity, buildId } = item;
  const pkg = sources.get(name);
  assert.ok(pkg, `Unexpected package ${name}`);
  assert.equal(version, pkg.version, name);
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(
    file,
    `${name.replace(/^@/, "").replace("/", "-")}-${version}.tgz`,
  );
  const archive = join(directory, file);
  const bytes = readFileSync(archive);
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    sha256,
    `SHA-256 mismatch: ${file}`,
  );
  assert.equal(
    `sha512-${createHash("sha512").update(bytes).digest("base64")}`,
    integrity,
    `npm integrity mismatch: ${file}`,
  );
  const entry = (path) =>
    JSON.parse(
      execFileSync("tar", ["-xOzf", archive, `package/${path}`], {
        encoding: "utf8",
      }),
    );
  const metadata = entry("package.json");
  assert.equal(metadata.name, name);
  assert.equal(metadata.version, version);
  assert.ok(!metadata.private, name);
  assert.equal(
    metadata.repository.url,
    "git+https://github.com/ole3021/intloom.git",
  );
  assert.deepEqual(metadata.publishConfig ?? { access: "public" }, {
    access: "public",
  });
  if (pkg.group === "looms") {
    const loom = entry("loom.json");
    assert.deepEqual(loom.package, { name, version });
    assert.match(buildId, /^[0-9a-f]{64}$/);
    assert.equal(loom.artifact.buildId, buildId);
  }
  const dependencies = {};
  const expected = { ...pkg.source.dependencies };
  for (const [dependency, spec] of Object.entries(expected)) {
    if (spec === "workspace:*")
      expected[dependency] = sources.get(dependency)?.version;
    if (!dependency.startsWith("@intloom/") && dependency !== "intloom")
      continue;
    assert.match(
      expected[dependency],
      /^\d+\.\d+\.\d+$/,
      `${name} requires an exact ${dependency} version`,
    );
    dependencies[dependency] = expected[dependency];
  }
  assert.deepEqual(metadata.dependencies ?? {}, expected, name);
  return {
    name,
    version,
    file,
    sha256,
    integrity,
    ...(buildId && { buildId }),
    group: pkg.group,
    dependencies,
  };
}
