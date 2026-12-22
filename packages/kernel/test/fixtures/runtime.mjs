import { seal } from "./seal.mjs";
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
import { startServer } from "../../dist/diagnostics.js";
import { openRuntime } from "../../dist/runtime.js";
import { prepared } from "./data.mjs";

export async function runtimeFixture(t, options = {}) {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "intloom-runtime-")),
  );
  let kernel;
  t.after(async () => {
    try {
      await kernel?.stop();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  const dataDir = join(root, "data");
  const directory = await prepared(root);
  const manifest = JSON.parse(
    await readFile(join(directory, "loom.json"), "utf8"),
  );
  if (options.requireWorkDir) manifest.requireWorkDir = true;
  const main = manifest.entries.main;
  if (options.entryKind) main.entry.kind = options.entryKind;
  if (options.loomProtocol) manifest.loomProtocol = options.loomProtocol;
  if (options.permissions) manifest.permissions = options.permissions;
  if (options.tools) manifest.tools = options.tools;
  main.output = options.output ?? {};
  if (options.inputSchema)
    main.inputSchema = { module: "main.js", export: "inputSchema" };
  if (options.fromEntryInput)
    main.fromEntryInput = { module: "main.js", export: "adapt" };
  await writeFile(join(directory, "loom.json"), JSON.stringify(manifest));
  await writeFile(
    join(directory, "main.js"),
    `
    import { z } from ${JSON.stringify(import.meta.resolve("zod"))};
    ${options.entryKind === "workflow" ? `import * as sdk from ${JSON.stringify(import.meta.resolve("@intloom/loom-sdk"))};` : ""}
    ${options.source ?? 'export default { kind: "code", fn() {} };'}
  `,
  );
  await seal(directory, undefined, options.omitTools);
  kernel = await openRuntime(
    {
      dataDir,
      ...(options.agent && {
        modelOverrides: { default: { id: "fixture/default" } },
      }),
      ...options.runtime,
    },
    options.agent,
  );
  const workspace = join(root, "workspace");
  await mkdir(workspace);
  const { loom } = await kernel.loadLoom({ directory });
  return {
    root,
    dataDir,
    kernel,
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
  const snapshot = await kernel.getRunState(runId);
  if (!cursor) {
    const current = snapshot.state.questions.find(predicate);
    if (current) return { data: current, cursor: snapshot.cursor };
  }
  for await (const { entry, updateState } of kernel.subscribeRunState(runId, {
    cursor: cursor ?? snapshot.cursor,
    signal: AbortSignal.timeout(10_000),
  })) {
    if (entry.type === "finished" && !cursor) break;
    const question = updateState?.change.question;
    const data =
      question &&
      (question.status === "pending" || question.status === "deferred") &&
      predicate(question)
        ? question
        : updateState?.change.set.questions?.find(predicate);
    if (data) return { data, cursor: updateState.cursor };
  }
  throw new Error("Run ended before the expected interaction");
}

if (
  process.argv[1] === fileURLToPath(import.meta.url) &&
  process.argv[2] === "host"
) {
  const kernel = await startServer({ dataDir: process.argv[3] });
  const { runId } = await kernel.startRun({
    loom: JSON.parse(process.argv[4]),
    input: {},
  });
  let question = await interaction(kernel, runId);
  if (process.argv[5] === "answer-first") {
    await kernel.submitAnswer(question.data.questionId, {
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
