// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: This script consumes GitHub Actions job outputs outside Turbo.
import { execFileSync } from "node:child_process";

const product = [
  "verify",
  "verify-macos",
  "library-consumers",
  "npm-consumers",
  "rehearse",
];

export function checksFor(files, branch) {
  if (!files.length) return [];
  if (branch) return ["branch"];
  const jobs = [];
  if (files.some((file) => !/^(docs\/|apps\/site\/)/.test(file))) {
    jobs.push(...product);
  }
  if (
    files.some((file) =>
      /^(docs\/|apps\/site\/|(?:apps\/cli|packages\/[^/]+|examples\/[^/]+)\/(?:README\.md|package\.json)$|bun\.lock$|package\.json$|\.github\/|\.node-version$|tsconfig\.base\.json$)/.test(
        file,
      ),
    )
  ) {
    jobs.push("site");
  }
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
  const [base, mode] = process.argv.slice(2);
  const files = /^0+$/.test(base)
    ? ["package.json"]
    : execFileSync(
        "git",
        ["diff", "--name-only", "--no-renames", "-z", base, "HEAD"],
        { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
      )
        .split("\0")
        .filter(Boolean);
  console.log(JSON.stringify(checksFor(files, mode === "branch")));
}
