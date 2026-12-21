import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { packageIdentitySchema } from "@intloom/loom-sdk/framework";

export const kernelRoot = fileURLToPath(new URL("../../", import.meta.url));

// A build can change without a SemVer bump during development.
export function kernelBuild(root = kernelRoot) {
  const pkg = readFileSync(join(root, "package.json"));
  const { version: kernelVersion } = packageIdentitySchema
    .strip()
    .parse(JSON.parse(pkg.toString("utf8")));
  const hash = createHash("sha256").update(pkg);
  const dist = join(root, "dist");
  for (const file of readdirSync(dist, {
    recursive: true,
    encoding: "utf8",
  }).sort()) {
    if (file.endsWith(".js") || file.endsWith(".json"))
      hash
        .update(file)
        .update("\0")
        .update(readFileSync(join(dist, file)))
        .update("\0");
  }
  return { kernelVersion, buildId: hash.digest("hex") };
}
