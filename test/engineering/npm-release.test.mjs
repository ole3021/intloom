import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import timers from "node:timers/promises";
import { waitForReleases } from "../../.github/scripts/wait-for-releases.mjs";
import { inspectPackage, packageSources } from "../../scripts/npm-packages.mjs";
import { needsRelease } from "../../scripts/prepare-release-candidate.mjs";
import { selectPackages } from "../../.github/scripts/npm-candidate.mjs";
import {
  checkDependencies,
  checkProvenance,
  publishPackage,
} from "../../.github/scripts/publish-npm.mjs";

const sources = packageSources();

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
