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
  let complete = Boolean(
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
