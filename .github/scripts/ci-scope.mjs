// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: This script consumes GitHub Actions job outputs outside Turbo.
import { execFileSync } from "node:child_process";
import { publisherPaths } from "./npm-candidate.mjs";

const product = [
  "verify",
  "verify-macos",
  "library-consumers",
  "npm-consumers",
  "rehearse",
];

const automationOnly = new Set([
  ".gitignore",
  "AGENTS.md",
  "LICENSE",
  "README.md",
  "apps/studio/README.md",
  "examples/README.md",
  "releases/README.md",
  ".github/actions/select-npm-packages/action.yml",
  ...Object.values(publisherPaths),
  ".github/workflows/publish-package.yml",
  ".github/scripts/npm-registry.mjs",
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
  // Full workspace verification already runs the engineering tests.
  const jobs = workspace ? [...product] : automation ? ["automation"] : [];
  if (site) jobs.push("site");
  return jobs;
}

export function failedChecks(jobs, main) {
  if (jobs.scope?.result !== "success") return ["scope"];
  let required = JSON.parse(jobs.scope.outputs.jobs);
  if (main && required.includes("verify")) {
    if (jobs["main-candidate"]?.outputs?.verified === "true")
      required = required.filter((job) => !product.includes(job));
    required.push("main-candidate");
  }
  return required.filter((job) => jobs[job]?.result !== "success");
}

if (import.meta.main && process.argv[2] === "--check") {
  const failed = failedChecks(
    JSON.parse(process.env.RESULTS),
    process.env.MAIN === "true",
  );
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
