import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inspectPackage, packageSources } from "../../scripts/npm-packages.mjs";

export const releaseWorkflow = ".github/workflows/release.yml";

export function requireReleaseWorkflow(env) {
  assert.equal(env.GITHUB_REPOSITORY, "ole3021/intloom");
  assert.equal(env.GITHUB_REF, "refs/heads/main");
  assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(
    env.GITHUB_WORKFLOW_REF,
    `${env.GITHUB_REPOSITORY}/${releaseWorkflow}@${env.GITHUB_REF}`,
  );
}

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

export function selectPackages(packages) {
  return packages
    .filter((pkg) => pkg.publish)
    .map(({ name, version }) => ({ name, version }));
}
