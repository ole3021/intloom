import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { InputError } from "./input.ts";

export class DestinationExists extends Error {}

export async function initLoom(
  directory: string,
  requestedName: string | undefined,
  sdkVersion: string,
  project = false,
) {
  const { checkPackageForInit, packageNameIssue } = await import(
    "@intloom/compiler"
  );
  const existing: string[] = await readdir(directory).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      if (error.code === "ENOTDIR") throw new DestinationExists(directory);
      throw error;
    },
  );
  const conflicts = existing.filter((path) =>
    ["loom.yaml", "loom.json", "main.ts"].includes(path),
  );
  if (conflicts.length) throw new DestinationExists(conflicts.join(", "));
  let name = requestedName ?? basename(directory);
  let sdk = sdkVersion;
  const files = new Map<string, string>();
  if (existing.includes("package.json")) {
    const result = await checkPackageForInit(directory, sdkVersion);
    if (result.issues)
      throw new DestinationExists(
        result.issues
          .map(
            (issue) =>
              `package.json${issue.path?.length ? `:${issue.path.join(".")}` : ""}  ${issue.message}`,
          )
          .join("\n"),
      );
    if (requestedName && requestedName !== result.name)
      throw new DestinationExists(
        `package.json:name (${result.name}) / --name (${requestedName})`,
      );
    name = result.name;
    sdk = result.sdk;
  } else {
    if (packageNameIssue(name)) throw new InputError("invalidPackage");
    files.set(
      "package.json",
      `${JSON.stringify(
        {
          name,
          version: "0.1.0",
          private: true,
          type: "module",
          description: "Receive a greeting using the name you supply.",
          dependencies: { "@intloom/loom-sdk": sdkVersion },
        },
        null,
        2,
      )}\n`,
    );
  }
  files.set(
    "loom.yaml",
    `schemaVersion: "0.7"
name: Personal greeting
description: Receive a greeting using the name you supply.
${project ? "usage: project\n" : ""}entry: ./main.ts
`,
  );
  files.set(
    "main.ts",
    `import { code } from "@intloom/loom-sdk";

export default code({
  fn({ prompt }) {
    return \`Hello, \${prompt?.trim() || "world"}!\`;
  },
});
`,
  );
  if (!existing.some((path) => /^readme(?:\.|$)/i.test(path)))
    files.set(
      "README.md",
      `# Personal greeting

Supply a name in the \`prompt\` field, for example \`{"prompt":"Ada"}\`, to receive \`Hello, Ada!\`. An empty input returns \`Hello, world!\`. No model or network service is required.
`,
    );
  await mkdir(directory, { recursive: true });
  const created: string[] = [];
  try {
    for (const [path, text] of files) {
      const target = join(directory, path);
      await writeFile(target, text, { flag: "wx" });
      created.push(target);
    }
  } catch (error) {
    for (const path of created) await rm(path, { force: true });
    throw error;
  }
  return { name, sdk };
}
