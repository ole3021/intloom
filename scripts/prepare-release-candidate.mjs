// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: Release preparation runs outside Turbo.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { join, resolve } from "node:path";
import { gt, valid } from "semver";
import {
  describeLoomArchive,
  packFrameworkArchives,
  packLoomArchive,
} from "./npm-archives.mjs";
import { inspectPackage, packageSources, root } from "./npm-packages.mjs";

const git = (...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" }).trimEnd();
const json = (file) => JSON.parse(readFileSync(file, "utf8"));

function publishedFields(manifest, group) {
  const { devDependencies, scripts, version, ...fields } = manifest;
  if (group === "looms") return fields;
  const { test, typecheck, ...deliveryScripts } = scripts ?? {};
  return { ...fields, scripts: deliveryScripts };
}

export function needsRelease(pkg, previous, files, pending) {
  const { name, version, source, group, directory } = pkg;
  assert.ok(
    valid(version) === version && /^\d+\.\d+\.\d+$/.test(version),
    `${name}: expected a stable version`,
  );
  if (
    !previous ||
    previous.private ||
    previous.publishConfig?.access !== "public" ||
    previous.name !== name
  )
    return true;
  if (previous.version !== version) {
    assert.ok(
      gt(version, previous.version),
      `${name}: version must increase from ${previous.version}`,
    );
    return true;
  }
  const delivery = files.find((file) => {
    if (
      name === "intloom" &&
      ["apps/cli/LICENSE", "apps/cli/scripts/build-npm-launcher.mjs"].includes(
        file,
      )
    )
      return true;
    if (!file.startsWith(`${directory}/`)) return false;
    const path = file.slice(directory.length + 1);
    if (path === "package.json")
      return !isDeepStrictEqual(
        publishedFields(source, group),
        publishedFields(previous, group),
      );
    if (/^(test|tests|samples)\//.test(path)) return false;
    if (group === "looms" || name === "intloom") return true;
    return /^(src\/|README\.md$|LICENSE$|tsconfig\.build\.json$)/.test(path);
  });
  if (delivery) {
    const message = `${delivery} changes ${name} delivery. Increase its version and add release notes.`;
    if (!pending) assert.fail(message);
    pending.push(message);
  }
  return false;
}

export function latestVersions(tags) {
  const versions = new Map();
  for (const tag of tags) {
    const at = tag.lastIndexOf("@");
    const name = tag.slice(0, at);
    const version = tag.slice(at + 1);
    if (at < 1 || !/^\d+\.\d+\.\d+$/.test(version) || !valid(version)) continue;
    if (!versions.has(name) || gt(version, versions.get(name)))
      versions.set(name, version);
  }
  return versions;
}

export function planReleases(base, allowPending = false) {
  const versions = latestVersions(git("tag", "--merged", "HEAD").split("\n"));
  const baselines = {};
  const changes = new Map();
  const untracked = git(
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
  ).split("\0");
  const selected = [];
  const pending = [];
  for (const pkg of packageSources().values()) {
    const version = versions.get(pkg.name);
    const tag = version && `${pkg.name}@${version}`;
    const commit =
      base ?? (tag && git("rev-parse", `refs/tags/${tag}^{commit}`));
    if (!base) baselines[pkg.name] = tag ? { tag, commit } : null;
    if (commit && !changes.has(commit)) {
      changes.set(commit, [
        ...git("diff", "--no-renames", "--name-only", "-z", commit, "--").split(
          "\0",
        ),
        ...untracked,
      ]);
    }
    const file = `${pkg.directory}/package.json`;
    const previous =
      commit && git("ls-tree", commit, "--", file)
        ? JSON.parse(git("show", `${commit}:${file}`))
        : undefined;
    if (!base && tag)
      assert.equal(
        `${previous?.name}@${previous?.version}`,
        tag,
        `Invalid package tag: ${tag}`,
      );
    if (!needsRelease(pkg, previous, changes.get(commit), pending)) continue;
    const note = `releases/npm/${pkg.name}/${pkg.version}.md`;
    assert.ok(
      existsSync(join(root, note)) &&
        readFileSync(join(root, note), "utf8").trim(),
      `Add release notes: ${note}`,
    );
    const next = `${pkg.name}@${pkg.version}`;
    assert.ok(!git("tag", "--list", next), `Existing tag conflict: ${next}`);
    selected.push(pkg.name);
  }
  if (!allowPending) assert.equal(pending.length, 0, pending.join("\n"));
  return { base: base ?? baselines, selected, pending };
}

export function prepareCandidate(directory, { commit, base, selected }) {
  const sources = packageSources();
  const packages = [
    ...json(join(directory, "packages.json")).packages,
    ...json(join(directory, "looms.json")),
  ].map((item) => ({
    ...inspectPackage(directory, item, sources),
    publish: selected.includes(item.name),
  }));
  assert.deepEqual(
    packages.map((p) => p.name).sort(),
    [...sources.keys()].sort(),
  );
  assert.deepEqual(
    readdirSync(directory).sort(),
    ["looms.json", "packages.json", ...packages.map((p) => p.file)].sort(),
  );
  const candidate = { commit, base, packages };
  writeFileSync(
    join(directory, "candidate.json"),
    `${JSON.stringify(candidate, null, 2)}\n`,
  );
  const sums = readdirSync(directory)
    .sort()
    .map(
      (file) =>
        `${createHash("sha256")
          .update(readFileSync(join(directory, file)))
          .digest("hex")}  ${file}\n`,
    );
  writeFileSync(join(directory, "SHA256SUMS"), sums.join(""));
  return candidate;
}

function packCandidate(directory, sources, built) {
  if (!built)
    execFileSync(
      "bun",
      ["--no-env-file", "run", "build", "--filter=@intloom/cli"],
      {
        cwd: root,
        stdio: "inherit",
        env: { ...process.env, TURBO_FORCE: "true" },
      },
    );
  const scratch = mkdtempSync(join(tmpdir(), "intloom-release-pack-"));
  try {
    packFrameworkArchives(directory, scratch);
    const looms = [...sources.values()]
      .filter((pkg) => pkg.group === "looms")
      .map((pkg) => {
        const project = join(root, pkg.directory);
        if (!built)
          execFileSync(
            process.execPath,
            [join(root, "apps/cli/dist/bin.js"), "loom", "build", project],
            { cwd: root, stdio: "inherit" },
          );
        const dist = join(project, "dist");
        const manifest = json(join(dist, "loom.json"));
        const packed = packLoomArchive(dist, directory);
        const item = describeLoomArchive(
          join(directory, packed.filename),
          manifest,
        );
        assert.equal(item.integrity, packed.integrity);
        return item;
      });
    writeFileSync(
      join(directory, "looms.json"),
      `${JSON.stringify(looms, null, 2)}\n`,
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      base: { type: "string" },
      "allow-pending": { type: "boolean" },
      "plan-only": { type: "boolean" },
      "pack-only": { type: "boolean" },
      "defer-consumers": { type: "boolean" },
    },
  });
  assert.ok(
    [
      values["plan-only"],
      values["pack-only"],
      values["defer-consumers"],
    ].filter(Boolean).length <= 1,
    "Choose one candidate preparation mode",
  );
  const comparison =
    values.base &&
    git("rev-parse", "--verify", "--end-of-options", `${values.base}^{commit}`);
  const { base, selected, pending } = planReleases(
    comparison,
    values["allow-pending"],
  );
  for (const change of pending) console.log("Pending:", change);
  const sources = packageSources();
  const targets = selected.map(
    (name) => `${name}@${sources.get(name).version}`,
  );
  console.log("Planned npm releases:", targets.join(", ") || "none");
  if (values["plan-only"]) process.exit(0);
  const clean = () => !git("status", "--porcelain");
  const commit = clean() ? git("rev-parse", "HEAD") : null;
  const parent = join(root, ".release");
  mkdirSync(parent, { recursive: true });
  const directory = process.env.INTLOOM_ARCHIVES_DIR
    ? resolve(process.env.INTLOOM_ARCHIVES_DIR)
    : mkdtempSync(join(parent, "npm-"));
  mkdirSync(directory, { recursive: true });
  assert.equal(
    readdirSync(directory).length,
    0,
    "Use an empty candidate directory",
  );
  console.log("Preparing candidate:", directory);
  const defer = values["defer-consumers"] === true;
  if (!values["pack-only"])
    execFileSync(
      "bun",
      ["--no-env-file", "run", defer ? "verify:workspace" : "verify:product"],
      {
        cwd: root,
        stdio: "inherit",
        env: {
          ...process.env,
          TURBO_FORCE: "true",
          INTLOOM_REQUIRE_ARCHIVES: "0",
          INTLOOM_ARCHIVES_DIR: directory,
        },
      },
    );
  if (defer || values["pack-only"]) packCandidate(directory, sources, defer);
  if (commit)
    assert.ok(
      clean() && git("rev-parse", "HEAD") === commit,
      "Checkout changed during candidate preparation",
    );
  if (process.env.GITHUB_ACTIONS)
    assert.equal(commit, process.env.VERIFY_SHA ?? process.env.GITHUB_SHA);
  prepareCandidate(directory, { commit, base, selected });
  console.log("Prepared", directory, commit ?? "(uncommitted local rehearsal)");
}
