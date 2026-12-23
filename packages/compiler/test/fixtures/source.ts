import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

export async function enableNodeTypes(root: string) {
  const file = join(root, "package.json");
  const metadata = JSON.parse(await readFile(file, "utf8"));
  metadata.devDependencies = { "@types/node": "*" };
  await writeFile(file, JSON.stringify(metadata));
  await rm(join(root, "node_modules"));
  await mkdir(join(root, "node_modules"), { recursive: true });
  for (const [name, path] of [
    ["@types", "../../../../node_modules/@types"],
    ["@intloom", "../../node_modules/@intloom"],
    ["zod", "../../node_modules/zod"],
  ] as const)
    await symlink(
      fileURLToPath(new URL(path, import.meta.url)),
      join(root, "node_modules", name),
      "junction",
    );
}

export async function fixture(
  t: TestContext,
  kind: "code" | "agent" | "workflow" = "code",
) {
  const root = await mkdtemp(join(tmpdir(), "intloom-source-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { version: sdkVersion } = JSON.parse(
    await readFile(
      new URL("../../../loom-sdk/package.json", import.meta.url),
      "utf8",
    ),
  );
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({
      name: `@fixture/${kind}`,
      version: "1.0.0",
      type: "module",
      private: true,
      dependencies: { "@intloom/loom-sdk": sdkVersion },
      scripts: { build: "intloom loom build" },
      publishConfig: { access: "public" },
      keywords: ["fixture"],
    }),
  );
  await mkdir(join(root, "src"));
  await symlink(
    fileURLToPath(new URL("../../node_modules", import.meta.url)),
    join(root, "node_modules"),
    "junction",
  );
  const entry =
    kind === "agent"
      ? "./src/assistant.ts#researcher"
      : kind === "workflow"
        ? "./src/report.ts"
        : "./src/main.ts";
  await writeFile(
    join(root, "loom.yaml"),
    `loomProtocol: "0.8"\nname: Fixture\nentry: ${entry}\n${kind === "agent" ? `agent: ${entry}\nresources: [./assets/report-template.md]\n` : ""}`,
  );
  if (kind === "agent") {
    await mkdir(join(root, "skills/research/references"), { recursive: true });
    await mkdir(join(root, "assets"));
    await writeFile(
      join(root, "src/assistant.ts"),
      `import { agent, code } from "@intloom/loom-sdk"; export const researcher = agent({ instructions: "Research", skills: ["./skills/research"], tools: [code({ name: "read", description: "Read fixture guidance.", fn() { return "evidence"; } })] });`,
    );
    await writeFile(
      join(root, "skills/research/SKILL.md"),
      "---\nname: research\ndescription: Check evidence.\n---\n",
    );
    await writeFile(
      join(root, "skills/research/references/evidence.md"),
      "Attribute claims.",
    );
    await writeFile(join(root, "assets/report-template.md"), "# Sources");
  } else if (kind === "workflow") {
    await writeFile(
      join(root, "src/report.ts"),
      `import { agent, workflow, code, loomInputSchema } from "@intloom/loom-sdk";
      import {z} from "@intloom/loom-sdk/zod";
      const worker = agent({ instructions: "Work." });
      export default workflow({inputSchema:loomInputSchema,outputSchema:z.null()})
         .step("draft", worker, { input: () => "draft" })
         .step("polish", worker, { input: () => "polish", route:{select:()=>"publish" as const, cases:{ publish: "save" }} })
         .step("save", code({ fn: (_input: Record<string, never>) => null }), { input: () => ({}) }).build();`,
    );
  } else {
    await writeFile(
      join(root, "src/main.ts"),
      `import { code } from "@intloom/loom-sdk"; export default code({ fn: () => "ok" });\n`,
    );
  }
  return root;
}
