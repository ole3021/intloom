import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import timers from "node:timers/promises";

export function githubApi(path) {
  return JSON.parse(
    execFileSync("gh", ["api", `repos/{owner}/{repo}/${path}`]),
  );
}

export function requireMergedPR(repo, sha, api) {
  const merged = api(`commits/${sha}/pulls`).some(
    (pull) =>
      pull.merged_at &&
      pull.merge_commit_sha === sha &&
      pull.base.ref === "main" &&
      pull.base.repo.full_name === repo,
  );
  assert.ok(merged, "Production requires a merged PR on main");
}

export function publishedReleases() {
  const rows = execFileSync(
    "gh",
    [
      "api",
      "--paginate",
      "repos/{owner}/{repo}/releases?per_page=100",
      "--jq",
      ".[] | select(.draft == false) | [.tag_name, .target_commitish] | @json",
    ],
    { encoding: "utf8" },
  );
  return new Map(
    rows
      .split("\n")
      .filter(Boolean)
      .map((row) => JSON.parse(row)),
  );
}

export async function waitForReleases(
  packages,
  sha,
  releases = publishedReleases,
) {
  const pending = new Set(packages.map((p) => `${p.name}@${p.version}`));
  const limit = Date.now() + 60 * 60_000;
  let progress = Date.now();
  while (pending.size) {
    const published = await releases();
    for (const tag of pending) {
      if (!published.has(tag)) continue;
      assert.equal(
        published.get(tag),
        sha,
        `Unexpected release commit for ${tag}`,
      );
      pending.delete(tag);
      console.log(`Verified release: ${tag}`);
      progress = Date.now();
    }
    if (!pending.size) return;
    const missing = [...pending].join(", ");
    const remaining = Math.min(limit, progress + 20 * 60_000) - Date.now();
    assert.ok(
      remaining > 0,
      `Timed out waiting for verified releases: ${missing}`,
    );
    console.log(`Waiting for verified releases: ${missing}`);
    await timers.setTimeout(Math.min(30_000, remaining));
  }
}
