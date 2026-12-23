// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: GitHub Actions supplies the workflow and repository identity.
import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { packageSources } from "../../scripts/npm-packages.mjs";
import {
  githubApi,
  publishedReleases,
  requireMergedPR,
} from "./github-releases.mjs";
import { requireReleaseWorkflow } from "./npm-candidate.mjs";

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

export function releaseSiteTarget({ sha, artifact, packages }, api, releases) {
  assert.match(artifact, /^[1-9]\d*$/);
  assert.equal(api("git/ref/heads/main").object.sha, sha, "main has advanced");
  assert.ok(packages.length, "Missing release plan");
  for (const { name, version } of packages) {
    const tag = `${name}@${version}`;
    assert.equal(releases.get(tag), sha, `Missing release at ${sha}: ${tag}`);
  }
  return { channel: "production", sha, artifact };
}

export function siteTarget(
  { runId, repo, manual },
  api,
  releases = publishedReleases,
) {
  assert.match(runId, /^[1-9]\d*$/);
  const path = `actions/runs/${runId}`;
  const run = api(path);
  assert.equal(run.path, ".github/workflows/verify.yml");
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
  const sites = artifacts.filter((item) => item.name === "site-dist");
  if (manual) assert.ok(sites.length, "This CI run has no website build");
  if (!sites.length) return;
  assert.equal(sites.length, 1, "Ambiguous artifact: site-dist");
  assert.equal(sites[0].expired, false, "Expired artifact: site-dist");
  const site = sites[0].id;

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
  requireMergedPR(repo, sha, api);
  const published = releases();
  const missing = [...packageSources().values()]
    .map(({ name, version }) => `${name}@${version}`)
    .filter((tag) => !published.has(tag));
  if (missing.length) {
    const deferred = `Website held for release: ${missing.join(", ")}`;
    assert.ok(!manual, deferred);
    return { deferred };
  }
  return { channel: "production", sha, artifact: site };
}

if (import.meta.main) {
  const { GITHUB_REPOSITORY: repo, RELEASE_ARTIFACT: artifact } = process.env;
  if (artifact) requireReleaseWorkflow(process.env);
  if (process.argv[2] === "current") {
    const { SHA: sha, PR: pr } = process.env;
    const current = isCurrent({ sha, pr }, repo, githubApi);
    if (artifact) assert.ok(current, "main advanced before deployment");
    console.log(`current=${current}`);
  } else {
    const target = artifact
      ? releaseSiteTarget(
          {
            sha: process.env.GITHUB_SHA,
            artifact,
            packages: JSON.parse(process.env.RELEASE_PACKAGES),
          },
          githubApi,
          publishedReleases(),
        )
      : siteTarget(
          {
            repo,
            runId: process.env.RUN_ID,
            manual: process.env.GITHUB_EVENT_NAME === "workflow_dispatch",
          },
          githubApi,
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
