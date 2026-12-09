import { mkdir, mkdtemp, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { loomIdSchema } from "@intloom/loom-sdk/framework";
import { InputError } from "./input.ts";

export async function initLoom(
  directory: string,
  name: string,
  sdkVersion: string,
) {
  if (!loomIdSchema.safeParse(name).success)
    throw new InputError("Provide a valid Loom package name with --name.");
  const parent = dirname(directory);
  await mkdir(parent, { recursive: true });
  const staged = await mkdtemp(join(parent, ".intloom-init-"));
  try {
    await mkdir(join(staged, "src"));
    await writeFile(
      join(staged, "package.json"),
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
    await writeFile(
      join(staged, "loom.yaml"),
      `schemaVersion: "0.6"
name: Personal greeting
description: Receive a greeting using the name you supply.
entry: ./src/main.ts
`,
    );
    await writeFile(
      join(staged, "src/main.ts"),
      `import { code } from "@intloom/loom-sdk";

export default code({
  fn({ prompt }) {
    return \`Hello, \${prompt?.trim() || "world"}!\`;
  },
});
`,
    );
    await writeFile(
      join(staged, "README.md"),
      `# Personal greeting

Supply a name in the \`prompt\` field, for example \`{"prompt":"Ada"}\`, to receive \`Hello, Ada!\`. An empty input returns \`Hello, world!\`. No model or network service is required.
`,
    );
    // Reserve the destination exclusively; never replace an existing author directory.
    await mkdir(directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "EEXIST")
        throw new Error(`Destination already exists: ${directory}`);
      throw error;
    });
    try {
      await rename(staged, directory);
    } catch (error) {
      await rmdir(directory);
      throw error;
    }
  } finally {
    await rm(staged, { recursive: true, force: true });
  }
}
