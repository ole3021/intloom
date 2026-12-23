// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: Runs only in the manual batch workflow.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { latestVersions } from "../../scripts/prepare-release-candidate.mjs";
import { publishedReleases } from "./wait-for-releases.mjs";

export function regressionArtifacts({ repo, sha, runId, requireMac }, api) {
  assert.match(runId, /^[1-9]\d*$/);
  assert.match(sha, /^[a-f0-9]{40}$/);
  assert.equal(api("git/ref/heads/main").object.sha, sha, "main has advanced");
  const path = `actions/runs/${runId}`;
  const run = api(path);
  assert.equal(run.path, ".github/workflows/full.yml");
  assert.equal(run.head_repository.full_name, repo);
  assert.equal(run.head_branch, "main");
  assert.equal(
    run.head_sha,
    sha,
    "Run full verification for the current main commit",
  );
  assert.ok(["schedule", "workflow_dispatch"].includes(run.event));
  assert.equal(run.conclusion, "success");
  const { workflow_runs: checks } = api(
    `actions/workflows/verify.yml/runs?event=push&status=success&head_sha=${sha}`,
  );
  assert.ok(
    checks.some(
      (check) =>
        check.path === ".github/workflows/verify.yml" &&
        check.head_repository?.full_name === repo &&
        check.head_branch === "main" &&
        check.head_sha === sha &&
        check.event === "push" &&
        check.conclusion === "success",
    ),
    "Missing successful CI on main",
  );
  const { artifacts } = api(`${path}/artifacts`);
  function artifact(names) {
    const matches = artifacts.filter((item) => names.includes(item.name));
    assert.equal(matches.length, 1, `Expected one of: ${names.join(", ")}`);
    const [item] = matches;
    assert.equal(item.expired, false, `Expired artifact: ${item.name}`);
    assert.ok(Number.isSafeInteger(item.id) && item.id > 0);
    return item.id;
  }
  const accepted = [`full-both-${sha}`];
  if (!requireMac) accepted.push(`full-linux-${sha}`);
  return { archives: artifact(accepted), site: artifact(["site-dist"]) };
}

export function checkBatch({ commit, base, packages }, sha, releases) {
  assert.equal(commit, sha);
  const versions = latestVersions(releases.keys());
  const planned = new Set();
  for (const pkg of packages) {
    const version = versions.get(pkg.name);
    const tag = version && `${pkg.name}@${version}`;
    assert.deepEqual(
      base[pkg.name],
      tag ? { tag, commit: releases.get(tag) } : null,
      `Release baseline changed for ${pkg.name}; refresh tags and rerun verification`,
    );
    if (pkg.publish) planned.add(`${pkg.name}@${pkg.version}`);
  }
  assert.ok(planned.size, "No npm packages to publish");
  for (const pkg of packages.filter((item) => item.publish)) {
    for (const [name, version] of Object.entries(pkg.dependencies)) {
      const tag = `${name}@${version}`;
      assert.ok(
        planned.has(tag) || releases.has(tag),
        `Missing dependency ${tag}`,
      );
    }
  }
  return [...planned];
}

if (import.meta.main) {
  const {
    GITHUB_REPOSITORY: repo,
    GITHUB_SHA: sha,
    FULL_RUN_ID: runId,
  } = process.env;
  if (process.argv[2] === "find") {
    const evidence = regressionArtifacts(
      { repo, sha, runId, requireMac: process.env.REQUIRE_MAC === "true" },
      (path) =>
        JSON.parse(execFileSync("gh", ["api", `repos/${repo}/${path}`])),
    );
    for (const [key, id] of Object.entries(evidence))
      console.log(`${key}=${id}`);
  } else {
    const candidate = JSON.parse(readFileSync(process.argv[2], "utf8"));
    const planned = checkBatch(candidate, sha, publishedReleases());
    console.log(`### Batch at ${sha} · full regression ${runId}\n`);
    for (const tag of planned) console.log(`- ${tag}`);
  }
}
