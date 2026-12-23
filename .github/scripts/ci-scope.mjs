// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: This script consumes GitHub Actions job outputs outside Turbo.
import { execFileSync } from "node:child_process";
import { publisherPaths } from "./npm-candidate.mjs";

const automationOnly = new Set([
  ".gitignore",
  "AGENTS.md",
  "LICENSE",
  "README.md",
  "apps/studio/README.md",
  "examples/README.md",
  "releases/README.md",
  ".github/actions/select-npm-packages/action.yml",
  ".github/actions/test-libraries/action.yml",
  ...Object.values(publisherPaths),
  ".github/workflows/full.yml",
  ".github/workflows/publish-package.yml",
  ".github/workflows/release-batch.yml",
  ".github/scripts/npm-registry.mjs",
  ".github/scripts/release-batch.mjs",
  ".github/scripts/publish-github-release.mjs",
  ".github/scripts/publish-npm.mjs",
  ".github/scripts/verify-npm-install.mjs",
  ".github/scripts/verify-release-assets.mjs",
  "test/engineering/authoring-docs.test.mjs",
  "test/engineering/workflows.test.mjs",
  "test/engineering/release-assets.test.mjs",
  "test/engineering/npm-registry.test.mjs",
  "test/engineering/npm-release.test.mjs",
]);

const deployment = new Set([
  ".github/actions/download-npm-candidate/action.yml",
  ".github/actions/verify-site/action.yml",
  ".github/scripts/site-target.mjs",
  ".github/scripts/verify-site.sh",
  ".github/scripts/wait-for-releases.mjs",
  ".github/workflows/site-release.yml",
]);

export function checksFor(files) {
  let workspace = false;
  let automation = false;
  let site = false;
  for (const file of files) {
    if (/^(docs|apps\/site|skills\/loom-develop)\//.test(file)) {
      site = true;
    } else if (deployment.has(file)) {
      automation = true;
      site = true;
    } else if (
      automationOnly.has(file) ||
      /^\.github\/(?:dependabot\.ya?ml$|ISSUE_TEMPLATE\/|PULL_REQUEST_TEMPLATE[./])/i.test(
        file,
      )
    ) {
      automation = true;
    } else {
      workspace = true;
      if (
        /^(?:apps\/cli|packages\/[^/]+|examples\/[^/]+)\/(?:README\.md|package\.json)$/.test(
          file,
        ) ||
        /^(?:bun\.lock|package\.json|\.node-version|tsconfig\.base\.json|biome\.json)$/.test(
          file,
        ) ||
        file.startsWith(".github/")
      ) {
        site = true;
      }
    }
  }
  const jobs = workspace ? ["verify"] : automation ? ["automation"] : [];
  if (site) jobs.push("site");
  return jobs;
}

export function failedChecks(jobs) {
  if (jobs.scope?.result !== "success") return ["scope"];
  const required = JSON.parse(jobs.scope.outputs.jobs);
  return required.filter((job) => jobs[job]?.result !== "success");
}

if (import.meta.main && process.argv[2] === "--check") {
  const failed = failedChecks(JSON.parse(process.env.RESULTS));
  if (failed.length)
    throw new Error(`Required checks did not pass: ${failed.join(", ")}`);
} else if (import.meta.main) {
  const base = process.argv[2];
  const files = /^0+$/.test(base)
    ? ["package.json"]
    : execFileSync(
        "git",
        ["diff", "--name-only", "--no-renames", "-z", base, "HEAD"],
        { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
      )
        .split("\0")
        .filter(Boolean);
  console.log(JSON.stringify(checksFor(files)));
}
