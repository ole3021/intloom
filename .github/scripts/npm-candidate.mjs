import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inspectPackage, packageSources } from "../../scripts/npm-packages.mjs";

export const publisherPaths = {
  libraries: ".github/workflows/release.yml",
  looms: ".github/workflows/loom-release.yml",
  cli: ".github/workflows/cli-release.yml",
};

export function readCandidate(directory, commit) {
  const { packages, commit: recorded } = JSON.parse(
    readFileSync(join(directory, "candidate.json"), "utf8"),
  );
  assert.equal(
    recorded,
    commit,
    "Candidate commit does not match the verified checkout",
  );
  const sources = packageSources();
  assert.deepEqual(
    packages.map((pkg) => pkg.name).sort(),
    [...sources.keys()].sort(),
  );
  for (const { publish, ...item } of packages) {
    assert.equal(typeof publish, "boolean");
    assert.deepEqual(inspectPackage(directory, item, sources), item);
  }
  return packages;
}

export function selectPackages(packages, group, requested) {
  const selected = packages.filter(
    (p) =>
      p.publish && p.group === group && (!requested || requested === p.name),
  );
  if (requested)
    assert.equal(
      selected.length,
      1,
      `${requested} is not scheduled for ${group}`,
    );
  return selected.map(({ name, version }) => ({ name, version }));
}

if (import.meta.main) {
  const [directory, commit, group, requested] = process.argv.slice(2);
  const packages = readCandidate(directory, commit);
  console.log(JSON.stringify(selectPackages(packages, group, requested)));
}
