import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import timers from "node:timers/promises";
import { readCandidate } from "./npm-candidate.mjs";

function publishedReleases() {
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
      progress = Date.now();
    }
    if (!pending.size) return;
    const remaining = Math.min(limit, progress + 20 * 60_000) - Date.now();
    const missing = [...pending].join(", ");
    assert.ok(
      remaining > 0,
      `Timed out waiting for verified releases: ${missing}`,
    );
    console.log(`Waiting for verified releases: ${missing}`);
    await timers.setTimeout(Math.min(30_000, remaining));
  }
}

if (import.meta.main) {
  const [directory, sha] = process.argv.slice(2);
  const packages = readCandidate(directory, sha);
  await waitForReleases(
    packages.filter((pkg) => pkg.publish),
    sha,
  );
}
