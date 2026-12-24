// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: GitHub Actions pins the release checkout.
import assert from "node:assert/strict";
import { appendFileSync, readFileSync } from "node:fs";
import timers from "node:timers/promises";
import {
  latestVersions,
  planReleases,
} from "../../scripts/prepare-release-candidate.mjs";
import {
  githubApi,
  publishedReleases,
  requireMergedPR,
} from "./github-releases.mjs";
import { requireReleaseWorkflow, selectPackages } from "./npm-candidate.mjs";

export async function waitForQuickChecks(repo, sha, api) {
  requireMergedPR(repo, sha, api);
  const deadline = Date.now() + 20 * 60_000;
  for (;;) {
    assert.equal(
      api("git/ref/heads/main").object.sha,
      sha,
      "main has advanced",
    );
    const { workflow_runs: checks } = api(
      `actions/workflows/verify.yml/runs?event=push&branch=main&head_sha=${sha}`,
    );
    const run = checks.find(
      (check) =>
        check.path === ".github/workflows/verify.yml" &&
        check.head_repository?.full_name === repo &&
        check.head_branch === "main" &&
        check.head_sha === sha &&
        check.event === "push",
    );
    if (run?.status === "completed") {
      assert.equal(run.conclusion, "success", `Quick checks: ${run.html_url}`);
      return;
    }
    assert.ok(
      Date.now() < deadline,
      `Timed out waiting for quick checks at ${sha}`,
    );
    console.log(`Waiting for quick checks: ${run?.html_url ?? sha}`);
    await timers.setTimeout(15_000);
  }
}

export function checkBatch({ commit, base, packages }, sha, releases) {
  assert.equal(commit, sha);
  const versions = latestVersions(releases.keys());
  const selected = selectPackages(packages);
  assert.ok(selected.length, "No npm packages to publish");
  const planned = new Set(selected.map((pkg) => `${pkg.name}@${pkg.version}`));
  for (const pkg of packages) {
    const version = versions.get(pkg.name);
    const tag = version && `${pkg.name}@${version}`;
    assert.deepEqual(
      base[pkg.name],
      tag ? { tag, commit: releases.get(tag) } : null,
      `Release baseline changed for ${pkg.name}; refresh tags and rerun verification`,
    );
  }
  for (const pkg of packages.filter((item) => item.publish)) {
    for (const [name, version] of Object.entries(pkg.dependencies)) {
      const tag = `${name}@${version}`;
      assert.ok(
        planned.has(tag) || releases.has(tag),
        `Missing dependency ${tag}`,
      );
    }
  }
  return selected;
}

if (import.meta.main) {
  requireReleaseWorkflow(process.env);
  const { GITHUB_REPOSITORY: repo, GITHUB_SHA: sha } = process.env;
  if (process.argv[2] === "check") {
    const { selected } = planReleases();
    console.log(`Planned packages at ${sha}: ${selected.join(", ") || "none"}`);
    await waitForQuickChecks(repo, sha, githubApi);
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `has_packages=${selected.length > 0}\n`,
    );
  } else {
    assert.equal(process.argv[2], "prepare");
    assert.equal(
      githubApi("git/ref/heads/main").object.sha,
      sha,
      "main has advanced",
    );
    const candidate = JSON.parse(
      readFileSync(
        `${process.env.INTLOOM_ARCHIVES_DIR}/candidate.json`,
        "utf8",
      ),
    );
    const packages = checkBatch(candidate, sha, publishedReleases());
    console.log(`packages=${JSON.stringify(packages)}`);
  }
}
