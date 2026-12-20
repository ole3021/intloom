import { build } from "@intloom/compiler";
import { readFile, writeFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const results = [];
for (const name of [
  "long-running-agents",
  "planner-generator-evaluator",
  "planner-generator-evaluator/revision-v2",
]) {
  const base = root + "cases/" + name;
  const source = await readFile(base + "/loom/src/domain.ts", "utf8");
  const js = stripTypeScriptTypes(source, { mode: "strip" });
  await writeFile(base + "/harness/domain.mjs", js);
  await writeFile(base + "/skill/scripts/domain.mjs", js);
  const result = await build(base + "/loom");
  results.push({ caseId: name, ...result });
}
await writeFile(
  root + "logs/build.json",
  JSON.stringify(results, null, 2) + "\n",
);
console.log(JSON.stringify(results));
if (results.some((x) => !x.built)) process.exitCode = 1;
