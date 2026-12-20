import { execFileSync } from "node:child_process";

export function checksFor(files, branch) {
  const affected = files.filter((file) => !file.startsWith("experiments/"));
  if (!affected.length) return [];
  if (branch) return ["branch"];
  const jobs = [];
  if (affected.some((file) => !/^(docs\/|apps\/site\/)/.test(file))) {
    jobs.push("verify", "library-consumers", "npm-consumers", "rehearse");
  }
  if (
    affected.some((file) =>
      /^(docs\/|apps\/site\/|(?:apps\/cli|packages\/[^/]+|examples\/[^/]+)\/(?:README\.md|package\.json)$|bun\.lock$|package\.json$|\.github\/|\.node-version$|tsconfig\.base\.json$)/.test(
        file,
      ),
    )
  ) {
    jobs.push("site");
  }
  return jobs;
}

if (import.meta.main) {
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
