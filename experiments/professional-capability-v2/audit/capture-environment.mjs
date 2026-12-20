import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { arch, cpus, platform, release, totalmem } from "node:os";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../../../", import.meta.url));
const command = (file, args) => execFileSync(file, args, { cwd: root, encoding: "utf8" }).trim();
const packages = {};
for (const path of ["packages/loom-sdk", "packages/compiler", "packages/kernel", "apps/cli"]) {
  const p = JSON.parse(await readFile(`${root}/${path}/package.json`, "utf8"));
  packages[p.name] = { version: p.version, engines: p.engines };
}
const tests = {};
for (const name of ["sdk", "compiler", "kernel", "cli"]) {
  const text = await readFile(new URL(`./${name}-tests.log`, import.meta.url), "utf8");
  tests[name] = Object.fromEntries(["tests", "pass", "fail", "cancelled", "skipped", "duration_ms"].map(key => [key, Number(text.match(new RegExp(`ℹ ${key} ([0-9.]+)`))[1])]));
}
await writeFile(new URL("./environment-and-tests.json", import.meta.url), JSON.stringify({
  recordedAt: new Date().toISOString(), timezone: "Asia/Shanghai", gitCommit: command("git", ["rev-parse", "HEAD"]),
  repositoryStatus: command("git", ["status", "--short"]), stagedDiffStat: command("git", ["diff", "--cached", "--stat"]), unstagedTrackedDiffStat: command("git", ["diff", "--stat"]),
  declarationFormat: "0.6", packages, environment: { node: process.version, bun: command("bun", ["--version"]), codexCli: command("codex", ["--version"]), platform: platform(), arch: arch(), release: release(), cpu: cpus()[0].model, logicalCPUs: cpus().length, memoryGiB: totalmem()/1024**3 },
  tests, testTotal: Object.values(tests).reduce((n, t) => n + t.tests, 0), liveModelCallsInAudit: 0,
  scope: "Fresh package builds and four existing package test scripts; no root verify, remote CI, published release, or alternate Node/platform verification."
}, null, 2));
