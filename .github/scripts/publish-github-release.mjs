import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { verifyReleaseAssets } from "./verify-release-assets.mjs";
import { readCandidate } from "./npm-candidate.mjs";

const [unit, tag, version, sha, dir] = process.argv.slice(2);
assert.equal(unit, "npm");
const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" }).trim();
// biome-ignore lint/suspicious/noUndeclaredEnvVars: GitHub Actions runs this release script directly, outside Turbo.
const repo = process.env.GITHUB_REPOSITORY;
const pkg = readCandidate(dir, sha).find(
  (item) =>
    item.publish &&
    item.version === version &&
    `${item.name}@${item.version}` === tag,
);
assert.ok(pkg, `No planned release for ${tag}`);
const notes = `releases/npm/${pkg.name}/${version}.md`;
const manifest = join(dir, pkg.file.replace(/\.tgz$/, "-manifest.json"));
writeFileSync(
  manifest,
  `${JSON.stringify({ commit: sha, package: pkg }, null, 2)}\n`,
);
const assets = [join(dir, pkg.file), manifest];

const refs = execFileSync(
  "git",
  ["ls-remote", "--tags", "origin", `refs/tags/${tag}`, `refs/tags/${tag}^{}`],
  { encoding: "utf8" },
).trim();
if (refs)
  assert.equal(
    refs.split("\n").at(-1).split(/\s+/)[0],
    sha,
    "Existing tag points to another commit",
  );
const releases = gh(
  "api",
  "--paginate",
  `repos/${repo}/releases?per_page=100`,
  "--jq",
  ".[] | {tag_name, draft, target_commitish} | @json",
)
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line));
const existing = releases.find((release) => release.tag_name === tag);
if (existing && !existing.draft) {
  assert.ok(refs);
} else if (existing) {
  assert.equal(
    existing.target_commitish,
    sha,
    "Draft belongs to another commit",
  );
} else {
  gh(
    "release",
    "create",
    tag,
    "--draft",
    "--target",
    sha,
    "--title",
    tag,
    "--notes-file",
    notes,
  );
}
if (!existing || existing.draft)
  gh("release", "upload", tag, ...assets, "--clobber");
const uploaded = JSON.parse(
  gh("release", "view", tag, "--json", "assets"),
).assets;
verifyReleaseAssets(tag, assets, uploaded);
if (!existing || existing.draft)
  gh("release", "edit", tag, "--draft=false", "--latest=false");
