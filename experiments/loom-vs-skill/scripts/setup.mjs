import { mkdir, realpath, symlink } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const repo = resolve(root, "../..");
await mkdir(root + "node_modules/@intloom", { recursive: true });
const links = [
  ...["loom-sdk", "compiler", "kernel"].map((name) => [
    "@intloom/" + name,
    repo + "/packages/" + name,
  ]),
  ["zod", await realpath(repo + "/packages/loom-sdk/node_modules/zod")],
];
for (const [name, target] of links) {
  const path = root + "node_modules/" + name;
  try {
    if ((await realpath(path)) !== (await realpath(target)))
      throw Error("Unexpected existing dependency: " + name);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    await symlink(target, path, "dir");
  }
}
console.log(
  "Experiment dependencies linked to this checkout; no network or global install.",
);
