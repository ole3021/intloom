// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: GitHub Actions supplies the workflow and repository identity.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { packageSources } from "../../scripts/npm-packages.mjs";
import { publishedReleases } from "./wait-for-releases.mjs";

export function isCurrent({ sha, pr }, repo, api) {
  if (!pr) return api("git/ref/heads/main").object.sha === sha;
  const { state, base, head } = api(`pulls/${pr}`);
  return (
    state === "open" &&
    base.ref === "main" &&
    head.repo?.full_name === repo &&
    head.sha === sha
  );
}

export function siteTarget(
  { runId, repo, manual },
  api,
  releases = publishedReleases,
) {
  assert.match(runId, /^[1-9]\d*$/);
  const path = `actions/runs/${runId}`;
  const run = api(path);
  const batch = run.path === ".github/workflows/release-batch.yml";
  if (batch) assert.equal(run.event, "workflow_dispatch");
  else assert.equal(run.path, ".github/workflows/verify.yml");
  assert.equal(run.head_repository.full_name, repo);
  assert.equal(run.conclusion, "success");
  const sha = run.head_sha;
  assert.match(sha, /^[a-f0-9]{40}$/);
  const preview = run.event === "pull_request" && !manual;
  if (!preview) {
    assert.ok(["push", "workflow_dispatch"].includes(run.event));
    assert.equal(run.head_branch, "main");
  }

  const { artifacts } = api(`${path}/artifacts`);
  function artifact(name) {
    const matches = artifacts.filter((item) => item.name === name);
    if (!matches.length) return;
    assert.equal(matches.length, 1, `Ambiguous artifact: ${name}`);
    assert.equal(matches[0].expired, false, `Expired artifact: ${name}`);
    return matches[0].id;
  }
  const site = artifact("site-dist");
  if (manual) assert.ok(site, "This CI run has no website build");
  if (!site) return;

  if (preview) {
    const pr = run.pull_requests.find(
      (pull) => pull.base.ref === "main" && pull.head.sha === sha,
    )?.number;
    if (!pr || !isCurrent({ sha, pr }, repo, api)) return;
    return { channel: "preview", pr, sha, artifact: site };
  }

  if (!isCurrent({ sha }, repo, api)) {
    assert.ok(!manual, "This CI run no longer matches main");
    return;
  }
  const merged = api(`commits/${sha}/pulls`).some(
    (pull) =>
      pull.merged_at &&
      pull.merge_commit_sha === sha &&
      pull.base.ref === "main" &&
      pull.base.repo.full_name === repo,
  );
  assert.ok(merged, "Production requires a merged PR on main");
  const npm = artifact("npm-candidate");
  if (batch) {
    assert.ok(npm, "Missing batch candidate");
  } else {
    const published = releases();
    const missing = [...packageSources().values()]
      .map(({ name, version }) => `${name}@${version}`)
      .filter((tag) => !published.has(tag));
    if (missing.length) {
      const deferred = `Website held for release: ${missing.join(", ")}`;
      assert.ok(!manual, deferred);
      return { deferred };
    }
  }
  return {
    channel: "production",
    sha,
    artifact: site,
    npm: batch ? npm : undefined,
  };
}

if (import.meta.main) {
  const repo = process.env.GITHUB_REPOSITORY;
  const api = (path) =>
    JSON.parse(execFileSync("gh", ["api", `repos/${repo}/${path}`]));
  if (process.argv[2] === "current") {
    const { SHA: sha, PR: pr } = process.env;
    console.log(`current=${isCurrent({ sha, pr }, repo, api)}`);
  } else {
    const target = siteTarget(
      {
        repo,
        runId: process.env.RUN_ID,
        manual: process.env.GITHUB_EVENT_NAME === "workflow_dispatch",
      },
      api,
    );
    if (target?.deferred) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${target.deferred}\n`);
      process.exit(0);
    }
    for (const [key, value] of Object.entries(target ?? {})) {
      if (value !== undefined) console.log(`${key}=${value}`);
    }
  }
}
