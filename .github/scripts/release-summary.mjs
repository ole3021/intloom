// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: The summary reads only this release's job results.
import { publishedReleases } from "./github-releases.mjs";

export function releaseSummary({ sha, platform, jobs }, releases) {
  const packages = JSON.parse(jobs.prepare.outputs.packages || "[]");
  const url = jobs.deploy.outputs.url;
  const lines = [
    `## Release from main · \`${sha}\``,
    "",
    `- Requirements: ${jobs.check.result}`,
    `- Full regression (${platform}): ${jobs.regression.result}`,
    `- Release artifacts: ${jobs.prepare.result}`,
    `- npm publication and installation: ${jobs.publish.result}`,
    `- Website: ${jobs.deploy.result}${url ? ` · ${url}` : ""}`,
    "",
  ];
  if (
    jobs.check.result === "success" &&
    jobs.check.outputs.has_packages === "false" &&
    [jobs.regression, jobs.prepare, jobs.publish, jobs.deploy].every(
      (job) => job.result === "skipped",
    )
  ) {
    lines.push("**No npm packages to publish.** No publication required.");
    return { complete: true, markdown: lines.join("\n") };
  }
  let complete = Boolean(
    jobs.check.outputs.has_packages === "true" &&
      packages.length &&
      url &&
      Object.values(jobs).every((job) => job.result === "success"),
  );
  for (const { name, version } of packages) {
    const tag = `${name}@${version}`;
    if (releases.get(tag) !== sha) {
      lines.push(`- ${tag} · GitHub Release incomplete at this commit`);
      complete = false;
    } else {
      lines.push(
        `- [${tag}](https://www.npmjs.com/package/${name}/v/${version}) · [GitHub Release](https://github.com/ole3021/intloom/releases/tag/${tag})`,
      );
    }
  }
  lines.push("", complete ? "**Release completed**" : "**Release incomplete**");
  if (!complete) {
    if (
      jobs.publish.result === "success" &&
      (jobs.deploy.result !== "success" || !url)
    ) {
      lines.push(
        "",
        "npm publication succeeded. Do not republish these versions.",
        "For a temporary website failure, re-run failed jobs while main is unchanged. If the workflow needs a fix, deploy the website separately from successful Quick Checks on the current main.",
      );
    } else if (jobs.publish.result === "failure") {
      lines.push(
        "",
        "Check which versions reached npm and which GitHub Releases are complete before retrying failed jobs.",
      );
    }
    lines.push(
      "",
      "[Recover a failed release](https://github.com/ole3021/intloom/blob/main/releases/README.md#recover-a-failed-release)",
    );
  }
  return { complete, markdown: lines.join("\n") };
}

if (import.meta.main) {
  const jobs = JSON.parse(process.env.RESULTS);
  const { complete, markdown } = releaseSummary(
    { sha: process.env.GITHUB_SHA, platform: process.env.PLATFORM, jobs },
    jobs.prepare.outputs.packages ? publishedReleases() : new Map(),
  );
  console.log(markdown);
  if (!complete) process.exitCode = 1;
}
