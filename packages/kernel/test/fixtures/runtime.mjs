import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openKernel } from "../../dist/index.js";
import { openRuntime } from "../../dist/runtime.js";
import { prepared } from "./data.mjs";

export async function runtimeFixture(t, options = {}) {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "intloom-runtime-")),
  );
  const dataDir = join(root, "data");
  const directory = await prepared(root);
  const manifest = JSON.parse(
    await readFile(join(directory, "loom.json"), "utf8"),
  );
  if (options.requireWorkDir) manifest.requireWorkDir = true;
  if (options.entryKind) manifest.entry.kind = options.entryKind;
  if (options.permissions) manifest.permissions = options.permissions;
  if (options.tools) manifest.tools = options.tools;
  manifest.output = options.output ?? {};
  if (options.inputSchema)
    manifest.inputSchema = { module: "main.js", export: "inputSchema" };
  await writeFile(join(directory, "loom.json"), JSON.stringify(manifest));
  await writeFile(
    join(directory, "main.js"),
    `
    import { z } from ${JSON.stringify(import.meta.resolve("zod"))};
    import { withTempDir } from ${JSON.stringify(import.meta.resolve("@intloom/loom-sdk"))};
    ${options.source ?? "export default { fn() {} };"}
  `,
  );
  const kernel = await openRuntime(
    { dataDir, ...options.runtime },
    options.agent,
  );
  t.after(async () => {
    try {
      await kernel.close();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  const installation = options.local
    ? undefined
    : await kernel.registerInstallation({
        directory,
        packagePath: ".",
      });
  const workspace = join(root, "workspace");
  await mkdir(workspace);
  const loom =
    installation?.package ?? (await kernel.loadLocalLoom({ directory })).loom;
  return {
    root,
    dataDir,
    kernel,
    installation,
    workspace,
    directory,
    loom,
    start: (input = {}, optionsForRun = {}) =>
      kernel.startRun({
        loom,
        input,
        ...(options.useWorkDir ? { workDir: workspace } : {}),
        ...optionsForRun,
      }),
  };
}

export async function interaction(
  kernel,
  runId,
  cursor,
  predicate = () => true,
) {
  for await (const event of kernel.observeRun(runId, {
    ...(cursor ? { cursor } : {}),
    signal: AbortSignal.timeout(10_000),
  })) {
    if (
      event.type === "interaction" &&
      ["pending", "deferred"].includes(event.data.status) &&
      predicate(event.data)
    )
      return event;
  }
  throw new Error("Run ended before the expected interaction");
}

if (
  process.argv[1] === fileURLToPath(import.meta.url) &&
  process.argv[2] === "host"
) {
  const kernel = await openKernel({ dataDir: process.argv[3] });
  const { runId } = await kernel.startRun({
    loom: JSON.parse(process.argv[4]),
    input: {},
  });
  let question = await interaction(kernel, runId);
  if (process.argv[5] === "answer-first") {
    await kernel.submitAnswer(question.data.id, {
      status: "answered",
      value: true,
    });
    question = await interaction(kernel, runId, question.cursor);
  }
  process.send({
    runId,
    cursor: question.cursor,
    record: await kernel.getRun(runId),
  });
  await new Promise(() => {});
}
