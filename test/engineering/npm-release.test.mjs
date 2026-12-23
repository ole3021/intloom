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
import { waitForReleases } from "../../.github/scripts/wait-for-releases.mjs";
import { inspectPackage, packageSources } from "../../scripts/npm-packages.mjs";
import {
  latestVersions,
  needsRelease,
} from "../../scripts/prepare-release-candidate.mjs";
import { checkBatch } from "../../.github/scripts/release-batch.mjs";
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
  assert.deepEqual(check(), ["@intloom/cli@0.8.1", "intloom@0.8.2"]);
  assert.throws(() => checkBatch(candidate, "other", releases));
  cli.publish = false;
  assert.throws(check, /Missing dependency @intloom\/cli@0.8.1/);
  launcher.dependencies[cli.name] = "0.8.0";
  assert.deepEqual(check(), ["intloom@0.8.2"]);
  launcher.publish = false;
  assert.throws(check, /No npm packages/);
  launcher.publish = true;
  releases.set("intloom@0.7.10", "unexpected");
  assert.throws(check, /baseline changed/);
  releases.set("intloom@0.8.1", "newer");
  assert.throws(check, /baseline changed/);
});

test("empty plans and unrelated changes never schedule an npm release", () => {
  for (const group of ["libraries", "cli", "looms"])
    assert.deepEqual(selectPackages([...sources.values()], group), []);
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
    for (const group of ["libraries", "cli", "looms"]) {
      const selected = selectPackages(packages, group);
      assert.equal(selected.length, group === pkg.group ? 1 : 0);
      if (group !== pkg.group)
        assert.throws(
          () => selectPackages(packages, group, name),
          /not scheduled/,
        );
    }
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

test("disabled publishing blocks production only while required releases are missing", async (t) => {
  const sha = "a".repeat(40);
  const packages = [
    { name: "@intloom/cli", version: "1.0.0", group: "cli" },
    { name: "intloom", version: "1.0.0", group: "cli" },
  ];
  const published = new Map([["@intloom/cli@1.0.0", sha]]);
  let summary = "";
  const site = {
    enabled: false,
    runId: "42",
    runs: () => assert.fail("No publisher lookup needed"),
    summary: (text) => {
      summary += text;
    },
  };
  t.mock.method(timers, "setTimeout", () => assert.fail("Unexpected wait"));
  await waitForReleases(
    [],
    sha,
    () => assert.fail("No release lookup needed"),
    site,
  );
  const wait = () => waitForReleases(packages, sha, () => published, site);
  await assert.rejects(
    wait(),
    /NPM_PUBLISH_ENABLED.*Missing releases: intloom@1\.0\.0/,
  );
  assert.match(
    summary,
    /Verified: @intloom\/cli@1\.0\.0\n- Pending: intloom@1\.0\.0/,
  );
  summary = "";
  published.set("intloom@1.0.0", sha);
  await wait();
  assert.match(
    summary,
    /Verified: @intloom\/cli@1\.0\.0, intloom@1\.0\.0\n- Pending: none/,
  );
  published.set("intloom@1.0.0", "b".repeat(40));
  await assert.rejects(wait(), /Unexpected release commit/);
});

test("website waits follow the matching publisher and package recovery for this batch", async (t) => {
  const sha = "a".repeat(40);
  const launcher = { name: "intloom", version: "1.0.0", group: "cli" };
  const failure = {
    path: ".github/workflows/cli-release.yml",
    head_sha: sha,
    event: "workflow_run",
    display_title: "Publish CLI · batch 42",
    run_started_at: "2026-01-01T01:00:00Z",
    status: "completed",
    conclusion: "failure",
    html_url: "https://github.com/owner/repo/actions/runs/123",
  };
  const retry = {
    ...failure,
    event: "workflow_dispatch",
    display_title: "Publish intloom · batch 42",
    run_started_at: "2026-01-01T01:10:00Z",
    status: "in_progress",
    conclusion: null,
  };
  const published = new Map();
  const runs = [];
  let summary = "";
  const site = {
    enabled: true,
    runId: "42",
    runs: () => runs,
    summary: (text) => {
      summary += text;
    },
  };
  const wait = () => waitForReleases([launcher], sha, () => published, site);
  const delay = t.mock.method(timers, "setTimeout", async () => {
    published.set("intloom@1.0.0", sha);
  });
  runs.push(
    { ...failure, head_sha: "b".repeat(40) },
    { ...failure, display_title: "Publish CLI · batch 142" },
    { ...failure, path: ".github/workflows/loom-release.yml" },
    {
      ...failure,
      event: "workflow_dispatch",
      display_title: "Publish @intloom/cli · batch 42",
    },
    { ...failure, conclusion: "success" },
  );
  await wait();
  assert.equal(
    delay.mock.callCount(),
    1,
    "A successful workflow cannot replace the GitHub Release",
  );
  published.clear();
  runs.length = 0;
  runs.push(failure);
  await assert.rejects(wait(), /cli-release\.yml ended with failure/);
  assert.match(summary, /Deployment blocked: .*actions\/runs\/123/);
  assert.equal(delay.mock.callCount(), 1);
  runs.push(retry);
  await wait();
  assert.equal(delay.mock.callCount(), 2);
  published.clear();
  Object.assign(retry, { status: "completed", conclusion: "cancelled" });
  await assert.rejects(wait(), /ended with cancelled/);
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
    path: ".github/workflows/loom-release.yml",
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
  checkProvenance(pkg, sha, entries);
  assert.throws(
    () => checkProvenance(pkg, "wrong", entries),
    /commit mismatch/,
  );
  assert.throws(
    () => checkProvenance({ ...pkg, integrity: "sha512-other" }, sha, entries),
    /digest mismatch/,
  );
  assert.throws(
    () => checkProvenance({ ...pkg, group: "libraries" }, sha, entries),
    /release\.yml/,
  );
});
