import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import timers from "node:timers/promises";
import { waitForReleases } from "../../.github/scripts/github-releases.mjs";
import { inspectPackage, packageSources } from "../../scripts/npm-packages.mjs";
import {
  latestVersions,
  needsRelease,
} from "../../scripts/prepare-release-candidate.mjs";
import { checkBatch } from "../../.github/scripts/release.mjs";
import { selectPackages } from "../../.github/scripts/npm-candidate.mjs";
import {
  checkDependencies,
  checkProvenance,
  publishPackage,
} from "../../.github/scripts/publish-npm.mjs";

const sources = packageSources();

test("the planner finds earlier deliveries even when another package has since shipped", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "intloom-release-plan-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const options = {
    cwd,
    encoding: "utf8",
    stdio: "pipe",
    env: { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1" },
  };
  const git = (...args) => execFileSync("git", args, options);
  const plan = (...args) =>
    execFileSync(
      process.execPath,
      ["scripts/prepare-release-candidate.mjs", "--plan-only", ...args],
      options,
    );
  const manifest = (name, version) => {
    const directory = join(cwd, "packages", name);
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      join(directory, "package.json"),
      JSON.stringify({
        name: `@intloom/${name}`,
        version,
        publishConfig: { access: "public" },
      }),
    );
  };
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.invalid");
  manifest("kernel", "1.0.0");
  manifest("compiler", "1.0.0");
  git("add", "packages");
  git("commit", "-qm", "Initial releases");
  git("tag", "@intloom/kernel@1.0.0");
  git("tag", "@intloom/compiler@1.0.0");
  writeFileSync(join(cwd, "packages/kernel/README.md"), "New behavior");
  git("add", "packages");
  git("commit", "-qm", "Change Kernel without a version bump");
  manifest("compiler", "1.0.1");
  git("commit", "-qam", "Release Compiler");
  git("tag", "@intloom/compiler@1.0.1");

  mkdirSync(join(cwd, "scripts"));
  for (const file of [
    "prepare-release-candidate.mjs",
    "npm-packages.mjs",
    "npm-archives.mjs",
  ]) {
    const source = new URL(`../../scripts/${file}`, import.meta.url);
    copyFileSync(source, join(cwd, "scripts", file));
  }
  symlinkSync(
    new URL("../../node_modules", import.meta.url),
    join(cwd, "node_modules"),
  );
  const pending = plan("--allow-pending");
  assert.match(pending, /Pending: packages\/kernel\/README.md/);
  assert.match(pending, /Planned npm releases: none/);
  assert.match(plan("--base", "HEAD"), /Planned npm releases: none/);
  assert.throws(() => plan(), /Increase its version/);
  manifest("kernel", "1.0.1");
  assert.throws(() => plan(), /Add release notes/);
  const notes = join(cwd, "releases/npm/@intloom/kernel");
  mkdirSync(notes, { recursive: true });
  writeFileSync(join(notes, "1.0.1.md"), "New behavior");
  assert.equal(plan().trim(), "Planned npm releases: @intloom/kernel@1.0.1");
});

test("unversioned deliveries can accumulate during development; the batch requires a version", () => {
  const cli = sources.get("@intloom/cli");
  const files = ["apps/cli/src/bin.ts", "docs/README.md"];
  const pending = [];
  assert.equal(needsRelease(cli, cli.source, files, pending), false);
  assert.equal(pending.length, 1);
  assert.match(pending[0], /apps\/cli\/src\/bin.ts changes @intloom\/cli/);
  assert.throws(
    () => needsRelease(cli, cli.source, files),
    /Increase its version/,
  );
  assert.throws(
    () => needsRelease(cli, { ...cli.source, version: "999.0.0" }, files, []),
    /must increase/,
  );
  assert.equal(
    needsRelease(cli, { ...cli.source, version: "0.0.1" }, files),
    true,
  );
});

test("each package uses its highest stable release and a batch checks exact dependencies", () => {
  const releases = new Map([
    ["intloom@0.7.10", "launcher-base"],
    ["intloom@0.7.9", "older"],
    ["@intloom/cli@0.8.0", "cli-base"],
    ["@intloom/cli@0.9.0-rc.1", "preview"],
    ["app-v0.4.0", "unrelated"],
  ]);
  assert.deepEqual(
    [...latestVersions(releases.keys())],
    [
      ["intloom", "0.7.10"],
      ["@intloom/cli", "0.8.0"],
    ],
  );
  const cli = {
    name: "@intloom/cli",
    version: "0.8.1",
    publish: true,
    dependencies: {},
  };
  const launcher = {
    name: "intloom",
    version: "0.8.2",
    publish: true,
    dependencies: { "@intloom/cli": "0.8.1" },
  };
  const candidate = {
    commit: "current",
    base: {
      intloom: { tag: "intloom@0.7.10", commit: "launcher-base" },
      "@intloom/cli": { tag: "@intloom/cli@0.8.0", commit: "cli-base" },
    },
    packages: [cli, launcher],
  };
  const check = () => checkBatch(candidate, "current", releases);
  assert.deepEqual(check(), [
    { name: "@intloom/cli", version: "0.8.1" },
    { name: "intloom", version: "0.8.2" },
  ]);
  assert.throws(() => checkBatch(candidate, "other", releases));
  cli.publish = false;
  assert.throws(check, /Missing dependency @intloom\/cli@0.8.1/);
  launcher.dependencies[cli.name] = "0.8.0";
  assert.deepEqual(check(), [{ name: "intloom", version: "0.8.2" }]);
  launcher.publish = false;
  assert.throws(check, /No npm packages/);
  launcher.publish = true;
  releases.set("intloom@0.7.10", "unexpected");
  assert.throws(check, /baseline changed/);
  releases.set("intloom@0.8.1", "newer");
  assert.throws(check, /baseline changed/);
});

test("empty plans and unrelated changes never schedule an npm release", () => {
  assert.deepEqual(selectPackages([...sources.values()]), []);
  for (const pkg of sources.values()) {
    const file = `${pkg.directory}/package.json`;
    const scripts = { ...pkg.source.scripts, test: "node --test" };
    assert.equal(needsRelease(pkg, { ...pkg.source, scripts }, [file]), false);
    assert.throws(
      () =>
        needsRelease(pkg, { ...pkg.source, dependencies: { other: "1.0.0" } }, [
          file,
        ]),
      /Increase its version/,
    );
  }
});

test("each publishable package owns its release version; tests and private examples stay out", () => {
  for (const name of [
    "@intloom/loom-sdk",
    "@intloom/compiler",
    "@intloom/kernel",
    "@intloom/cli",
    "intloom",
    "@intloom/hello-loom",
    "@intloom/meeting-notes",
  ]) {
    assert.ok(sources.has(name), name);
  }
  assert.ok(
    ![...sources.values()].some((pkg) => pkg.name.includes("trip-planner")),
  );
  for (const pkg of sources.values()) {
    const { source, directory, name } = pkg;
    const previous = { ...source, version: "0.0.0" };
    assert.equal(needsRelease(pkg, previous, []), true);
    assert.equal(
      needsRelease(pkg, source, [`${directory}/test/example.test.mjs`]),
      false,
    );
    assert.equal(needsRelease(pkg, source, ["docs/README.md"]), false);
    assert.throws(
      () => needsRelease(pkg, source, [`${directory}/README.md`]),
      /Increase its version/,
    );
    assert.throws(
      () => needsRelease(pkg, { ...source, version: "999.0.0" }, []),
      /must increase/,
    );
    const packages = [...sources.values()].map((p) => ({
      ...p,
      publish: p.name === name,
    }));
    assert.deepEqual(selectPackages(packages), [
      { name, version: pkg.version },
    ]);
  }
});

test("an unpublished private Loom may start a fresh public version; a published package cannot go backwards", () => {
  const hello = sources.get("@intloom/hello-loom");
  assert.equal(
    needsRelease(
      hello,
      { ...hello.source, private: true, version: "999.0.0" },
      [],
    ),
    true,
  );
  const cli = sources.get("@intloom/cli");
  const launcher = sources.get("intloom");
  const changes = ["apps/cli/launcher/bin.js"];
  assert.equal(needsRelease(cli, cli.source, changes), false);
  assert.throws(
    () => needsRelease(launcher, launcher.source, changes),
    /intloom delivery/,
  );
  assert.equal(
    needsRelease(launcher, launcher.source, ["apps/cli/src/bin.ts"]),
    false,
  );
  assert.throws(
    () => needsRelease(cli, cli.source, ["apps/cli/src/bin.ts"]),
    /@intloom\/cli delivery/,
  );
});

test("publishing resumes after upload, refuses conflicting content, and preserves newer latest tags", async () => {
  const pkg = {
    name: "@intloom/kernel",
    version: "0.6.10",
    integrity: "sha512-verified",
  };
  const accepted = {
    name: pkg.name,
    version: pkg.version,
    dist: { integrity: pkg.integrity },
  };
  let uploads = 0;
  let stored;
  let latest = { version: "0.6.9" };
  const lookup = (_, ref, waitForVersion) => {
    assert.equal(
      waitForVersion,
      undefined,
      "The upload job must not wait for npm visibility",
    );
    return ref === "latest" ? latest : stored;
  };
  const upload = () => {
    uploads++;
    stored = accepted;
  };
  await publishPackage(pkg, lookup, upload);
  await publishPackage(pkg, lookup, upload);
  latest = accepted;
  await publishPackage(pkg, lookup, upload);
  assert.equal(uploads, 1);
  stored = { ...accepted, dist: { integrity: "sha512-unexpected" } };
  await assert.rejects(
    publishPackage(pkg, lookup, upload),
    /Registry content differs/,
  );
  stored = undefined;
  latest = { version: "0.7.0" };
  await assert.rejects(
    publishPackage(pkg, lookup, upload),
    /Refusing to downgrade/,
  );
  assert.equal(uploads, 1);
});

test("a dependency must finish the same commit and match npm; unrelated packages can proceed", async () => {
  const sha = "a".repeat(40);
  const sdk = {
    name: "@intloom/loom-sdk",
    version: "0.7.1",
    publish: true,
    integrity: "sha512-verified",
  };
  const dependent = { dependencies: { [sdk.name]: sdk.version } };
  const unrelated = { dependencies: {} };
  const lookup = () => ({ ...sdk, dist: { integrity: sdk.integrity } });
  const releases = (commit = sha) =>
    new Map([[`${sdk.name}@${sdk.version}`, commit]]);
  const failed = () => {
    throw new Error("dependency failed");
  };
  await assert.rejects(
    checkDependencies(dependent, [sdk], sha, failed, lookup),
    /dependency failed/,
  );
  await checkDependencies(unrelated, [sdk], sha, failed, failed);
  await assert.rejects(
    checkDependencies(
      dependent,
      [sdk],
      sha,
      () => releases("b".repeat(40)),
      lookup,
    ),
    /Unexpected release commit/,
  );
  await assert.rejects(
    checkDependencies(dependent, [sdk], sha, releases, () => sdk),
    /Registry content differs/,
  );
  await checkDependencies(dependent, [sdk], sha, releases, lookup);
  await checkDependencies(
    dependent,
    [{ ...sdk, version: "0.8.0" }],
    sha,
    failed,
    lookup,
  );
  await assert.rejects(
    checkDependencies(dependent, [], sha, failed, () => undefined),
    /Missing dependency/,
  );
});

test("release waits advance only on required releases, including transitive dependencies", async (t) => {
  const sha = "a".repeat(40);
  let elapsed = 0;
  t.mock.method(Date, "now", () => elapsed);
  t.mock.method(timers, "setTimeout", async (ms) => {
    elapsed += ms;
  });
  t.mock.method(console, "log", () => {});
  const packages = ["sdk", "kernel", "cli", "launcher"].map(
    (name, i, names) => ({
      name,
      version: "1.0.0",
      publish: true,
      integrity: "verified",
      dependencies: i ? { [names[i - 1]]: "1.0.0" } : {},
    }),
  );
  const minute = 60_000;
  const releases = () =>
    new Map(
      packages
        .filter((_, i) => elapsed >= (i + 1) * 9 * minute)
        .map((pkg) => [`${pkg.name}@1.0.0`, sha]),
    );
  const lookup = (name, version) => ({
    name,
    version,
    dist: { integrity: "verified" },
  });
  await checkDependencies(packages[3], packages, sha, releases, lookup);
  assert.equal(elapsed, 27 * minute);
  elapsed = 0;
  await waitForReleases(packages, sha, releases);
  assert.equal(elapsed, 36 * minute);
  elapsed = 0;
  await assert.rejects(
    waitForReleases([packages[3]], sha, releases),
    /Timed out.*launcher@1\.0\.0/,
  );
  assert.equal(elapsed, 20 * minute);
  elapsed = 0;
  await assert.rejects(
    waitForReleases(
      packages,
      sha,
      () =>
        new Map(
          packages
            .filter((_, i) => elapsed >= (i + 1) * 16 * minute)
            .map((pkg) => [`${pkg.name}@1.0.0`, sha]),
        ),
    ),
    /Timed out.*launcher@1\.0\.0/,
  );
  assert.equal(elapsed, 60 * minute);
});

test("the launcher waits for the verified CLI release before checking the registry", async (t) => {
  const sha = "a".repeat(40);
  const cli = {
    name: "@intloom/cli",
    version: "1.0.0",
    publish: true,
    integrity: "verified",
  };
  const launcher = {
    name: "intloom",
    dependencies: { [cli.name]: cli.version },
  };
  const published = new Map();
  const delay = t.mock.method(timers, "setTimeout", async () => {
    published.set("@intloom/cli@1.0.0", sha);
  });
  await checkDependencies(
    launcher,
    [cli],
    sha,
    () => published,
    () => {
      assert.equal(published.size, 1);
      return { ...cli, dist: { integrity: cli.integrity } };
    },
  );
  assert.equal(delay.mock.callCount(), 1);

  published.clear();
  launcher.dependencies[cli.name] = "0.9.0";
  await checkDependencies(
    launcher,
    [cli],
    sha,
    () => published,
    (name, version) => {
      assert.equal(published.get("@intloom/cli@1.0.0"), sha);
      assert.equal(version, "0.9.0");
      return { name, version };
    },
  );
  assert.equal(delay.mock.callCount(), 2);
});

test("candidate inspection checks both digests and the version pinned by the launcher", (t) => {
  const root = mkdtempSync(join(tmpdir(), "intloom-check-archive-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { name, version, source } = sources.get("intloom");
  const file = `intloom-${version}.tgz`;
  mkdirSync(join(root, "package"));
  writeFileSync(join(root, "package/package.json"), JSON.stringify(source));
  execFileSync("tar", ["-czf", file, "package"], { cwd: root });
  const data = readFileSync(join(root, file));
  const sha256 = createHash("sha256").update(data).digest("hex");
  const integrity = `sha512-${createHash("sha512").update(data).digest("base64")}`;
  const item = { name, version, file, sha256, integrity };
  assert.deepEqual(
    inspectPackage(root, item, sources).dependencies,
    source.dependencies,
  );
  assert.throws(
    () => inspectPackage(root, { ...item, integrity: "invalid" }, sources),
    /npm integrity mismatch/,
  );
  writeFileSync(join(root, file), "replaced");
  assert.throws(() => inspectPackage(root, item, sources), /SHA-256 mismatch/);
});

test("npm provenance identifies the release workflow, verified commit and archive", () => {
  const sha = "b".repeat(40);
  const digest = Buffer.from("candidate");
  const pkg = {
    group: "looms",
    name: "@intloom/hello-loom",
    integrity: `sha512-${digest.toString("base64")}`,
  };
  const workflow = {
    repository: "https://github.com/ole3021/intloom",
    ref: "refs/heads/main",
    path: ".github/workflows/release.yml",
  };
  const buildDefinition = {
    externalParameters: { workflow },
    resolvedDependencies: [{ digest: { gitCommit: sha } }],
  };
  const statement = {
    predicate: { buildDefinition },
    subject: [{ digest: { sha512: digest.toString("hex") } }],
  };
  const payload = Buffer.from(JSON.stringify(statement)).toString("base64");
  const entries = [
    {
      predicateType: "https://slsa.dev/provenance/v1",
      bundle: { dsseEnvelope: { payload } },
    },
  ];
  for (const group of ["looms", "cli", "libraries"]) {
    checkProvenance({ ...pkg, group }, sha, entries);
  }
  assert.throws(
    () => checkProvenance(pkg, "wrong", entries),
    /commit mismatch/,
  );
  assert.throws(
    () => checkProvenance({ ...pkg, integrity: "sha512-other" }, sha, entries),
    /digest mismatch/,
  );
  for (const filename of [
    "publish-package.yml",
    "loom-release.yml",
    "cli-release.yml",
  ]) {
    workflow.path = `.github/workflows/${filename}`;
    entries[0].bundle.dsseEnvelope.payload = Buffer.from(
      JSON.stringify(statement),
    ).toString("base64");
    assert.throws(() => checkProvenance(pkg, sha, entries), /release\.yml/);
  }
});
