import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { planReleases } from "../../scripts/prepare-release-candidate.mjs";

const commitSha = /^[a-f0-9]{40}$/;
const json = (file) => JSON.parse(readFileSync(file, "utf8"));

export function findPrCandidate({ repo, sha }, api) {
  assert.match(sha, commitSha);
  const pull = api(`commits/${sha}/pulls`).find(
    (pr) =>
      pr.merged_at &&
      pr.merge_commit_sha === sha &&
      pr.base.ref === "main" &&
      pr.base.repo.full_name === repo &&
      pr.head.repo?.full_name === repo,
  );
  if (!pull) return;
  const head = pull.head.sha;
  assert.match(head, commitSha);
  const { workflow_runs: runs } = api(
    `actions/workflows/verify.yml/runs?event=pull_request&status=success&head_sha=${head}`,
  );
  const run = runs.find(
    (item) =>
      item.path === ".github/workflows/verify.yml" &&
      item.event === "pull_request" &&
      item.conclusion === "success" &&
      item.head_sha === head &&
      item.head_repository?.full_name === repo,
  );
  if (!run) return;
  assert.ok(Number.isSafeInteger(run.id) && run.id > 0);
  const { total_count: count, artifacts } = api(
    `actions/runs/${run.id}/artifacts?name=npm-candidate`,
  );
  const artifact = artifacts[0];
  if (
    count !== 1 ||
    artifact?.name !== "npm-candidate" ||
    artifact.expired !== false
  )
    return;
  assert.ok(Number.isSafeInteger(artifact.id) && artifact.id > 0);
  return { run: run.id, artifact: artifact.id, head };
}

export function assertPrPlan(candidate, { base, head, tree, selected }, api) {
  assert.match(candidate.commit, commitSha);
  assert.equal(candidate.base, base, "PR ran against a different main base");
  const tested = api(`git/commits/${candidate.commit}`);
  // Actions lists the PR head, but the candidate was built from its test merge.
  assert.deepEqual(
    tested.parents.map(({ sha }) => sha),
    [base, head],
  );
  assert.equal(tested.tree.sha, tree, "PR tested a different source tree");
  assert.ok(
    candidate.packages.every((pkg) => typeof pkg.publish === "boolean"),
  );
  assert.deepEqual(
    candidate.packages
      .filter((pkg) => pkg.publish)
      .map((pkg) => pkg.name)
      .sort(),
    [...selected].sort(),
    "The npm release plan changed after the PR checks",
  );
}

export function assertMatchingCandidate(candidate, reviewed, sha) {
  assert.equal(candidate.commit, sha, "Candidate was not built from main");
  assert.ok(
    isDeepStrictEqual(candidate, { ...reviewed, commit: sha }),
    "Main candidate archives or release plan differ from the tested PR",
  );
}

if (import.meta.main) {
  const [mode, reviewedFile, mainFile] = process.argv.slice(2);
  const {
    BASE: base,
    PR_HEAD: head,
    GITHUB_REPOSITORY: repo,
    GITHUB_SHA: sha,
  } = process.env;
  const api = (path) =>
    JSON.parse(
      execFileSync("gh", ["api", `repos/${repo}/${path}`], {
        encoding: "utf8",
        timeout: 20_000,
      }),
    );
  switch (mode) {
    case "find": {
      const source = findPrCandidate({ repo, sha }, api);
      if (source)
        console.log(
          `run=${source.run}\nartifact=${source.artifact}\nhead=${source.head}`,
        );
      else
        console.error(
          "No successful PR candidate; run full main verification.",
        );
      break;
    }
    case "plan": {
      assert.match(base, commitSha);
      assert.match(head, commitSha);
      const tree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], {
        encoding: "utf8",
      }).trim();
      const selected = planReleases(base);
      assertPrPlan(json(reviewedFile), { base, head, tree, selected }, api);
      console.log(`publish=${selected.length > 0}`);
      break;
    }
    case "compare":
      assertMatchingCandidate(json(mainFile), json(reviewedFile), sha);
      break;
    default:
      throw new Error(`Unknown PR candidate step: ${mode}`);
  }
}
