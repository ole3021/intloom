// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: The website deployment supplies the CI run and publishing settings.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import timers from "node:timers/promises";
import { publisherPaths, readCandidate } from "./npm-candidate.mjs";

function githubRows(path, query) {
  const rows = execFileSync(
    "gh",
    ["api", "--paginate", `repos/{owner}/{repo}/${path}`, "--jq", query],
    { encoding: "utf8" },
  );
  return rows
    .split("\n")
    .filter(Boolean)
    .map((row) => JSON.parse(row));
}

export function publishedReleases() {
  return new Map(
    githubRows(
      "releases?per_page=100",
      ".[] | select(.draft == false) | [.tag_name, .target_commitish] | @json",
    ),
  );
}

function publisherFailure(pending, sha, site) {
  if (!site.enabled) return "NPM_PUBLISH_ENABLED is off";
  // A retry can supersede a failed group run for one package. Only verified
  // releases can unblock deployment; workflow results can only stop the wait.
  const runs = site
    .runs()
    .filter(
      (run) =>
        run.head_sha === sha &&
        run.display_title.endsWith(` · batch ${site.runId}`),
    )
    .sort((a, b) => b.run_started_at.localeCompare(a.run_started_at));
  for (const { group, name } of pending.values()) {
    const run = runs.find(
      (item) =>
        item.path === publisherPaths[group] &&
        (item.event === "workflow_run" ||
          (item.event === "workflow_dispatch" &&
            item.display_title === `Publish ${name} · batch ${site.runId}`)),
    );
    if (
      run?.status === "completed" &&
      ["failure", "cancelled", "timed_out", "startup_failure"].includes(
        run.conclusion,
      )
    )
      return `${run.path} ended with ${run.conclusion}: ${run.html_url}`;
  }
}

export async function waitForReleases(
  packages,
  sha,
  releases = publishedReleases,
  site,
) {
  const pending = new Map(packages.map((p) => [`${p.name}@${p.version}`, p]));
  const verified = [];
  const limit = Date.now() + 60 * 60_000;
  let progress = Date.now();
  try {
    while (pending.size) {
      const published = await releases();
      for (const tag of pending.keys()) {
        if (!published.has(tag)) continue;
        assert.equal(
          published.get(tag),
          sha,
          `Unexpected release commit for ${tag}`,
        );
        pending.delete(tag);
        verified.push(tag);
        console.log(`Verified release: ${tag}`);
        progress = Date.now();
      }
      if (!pending.size) return;
      const missing = [...pending.keys()].join(", ");
      if (site) {
        const failure = publisherFailure(pending, sha, site);
        if (failure) {
          site.summary(`Deployment blocked: ${failure}\n\n`);
          throw new Error(`${failure}. Missing releases: ${missing}`);
        }
      }
      const remaining = Math.min(limit, progress + 20 * 60_000) - Date.now();
      assert.ok(
        remaining > 0,
        `Timed out waiting for verified releases: ${missing}`,
      );
      console.log(`Waiting for verified releases: ${missing}`);
      await timers.setTimeout(Math.min(30_000, remaining));
    }
  } finally {
    site?.summary(
      `### npm releases for batch ${site.runId}\n\n` +
        `- Verified: ${verified.join(", ") || "none"}\n` +
        `- Pending: ${[...pending.keys()].join(", ") || "none"}\n`,
    );
  }
}

if (import.meta.main) {
  const [directory, sha] = process.argv.slice(2);
  const packages = readCandidate(directory, sha);
  await waitForReleases(
    packages.filter((pkg) => pkg.publish),
    sha,
    publishedReleases,
    {
      enabled: process.env.NPM_PUBLISH_ENABLED === "true",
      runId: process.env.RUN_ID,
      runs: () =>
        githubRows(
          `actions/runs?head_sha=${sha}&branch=main&per_page=100`,
          ".workflow_runs[] | {path, head_sha, event, display_title, run_started_at: (.run_started_at // .created_at), status, conclusion, html_url} | @json",
        ),
      summary: (text) => appendFileSync(process.env.GITHUB_STEP_SUMMARY, text),
    },
  );
}
