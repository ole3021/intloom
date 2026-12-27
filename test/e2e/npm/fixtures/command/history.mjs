// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: Runs independently against packaged CLI archives.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { built } from "./consumer.mjs";

export function verifyHistory(t, installation) {
  const { call, outcome, dataDir } = installation.instance(t, "history");
  const first = randomUUID(),
    second = randomUUID(),
    shared = randomUUID();
  const hash = (value) => createHash("sha256").update(value).digest("hex");
  const workflow = built(
    installation.author,
    "retry-format",
    "workflow",
    `
    import { createHash } from "node:crypto";
    import {workflow,loomInputSchema,code} from "@intloom/loom-sdk";
    import {z} from "@intloom/loom-sdk/zod";
    const digest = value => createHash("sha256").update(value || "").digest("hex");
    export default workflow({inputSchema:loomInputSchema,outputSchema:z.string()})
      .step("format",code({async fn(input,c){
      const attempt = (await c.storage.get("attempt") ?? 0) + 1;
      if (digest(process.env.INTLOOM_TEST_ONCE) !== (attempt === 1 ? "${hash(first)}" : "${hash(second)}") ||
          digest(process.env.INTLOOM_TEST_SECOND) !== "${hash(shared)}") throw new Error("Fresh variables required");
      await c.storage.set("attempt",attempt);
      return attempt;
    }}),{output(value){
      if(digest(process.env.INTLOOM_TEST_ONCE)==="${hash(first)}") throw new Error("Formatting failed");
      if(value!==1 || digest(process.env.INTLOOM_TEST_ONCE)!=="${hash(second)}" ||
         digest(process.env.INTLOOM_TEST_SECOND)!=="${hash(shared)}") throw new Error("Fresh variables required");
      return "formatted";
    }}).build();`,
  );
  const probe = join(installation.scratch, "host-check.mjs"),
    log = join(installation.scratch, "host-check.txt");
  writeFileSync(
    probe,
    `import {appendFileSync} from "node:fs";
    if (process.argv[1]?.endsWith("/service/daemon.js")) appendFileSync(${JSON.stringify(log)},
      String(Object.hasOwn(process.env,"INTLOOM_TEST_ONCE") || Object.hasOwn(process.env,"INTLOOM_TEST_SECOND"))+"\\n");`,
  );
  const extra = (value) => ({
    env: {
      NODE_OPTIONS: `--import=${pathToFileURL(probe).href}`,
      INTLOOM_TEST_ONCE: value,
      INTLOOM_TEST_SECOND: shared,
    },
  });
  const names = ["--env", "INTLOOM_TEST_ONCE", "--env", "INTLOOM_TEST_SECOND"];
  const input = { prompt: "agent's original input" };
  const start = () =>
    call(
      ["run", workflow, "--detach", "--input", JSON.stringify(input), ...names],
      0,
      extra(first),
    ).runId;
  const runId = start();
  assert.equal(outcome(runId, 1).error.cause.message, "Formatting failed");
  call(["kernel", "stop"]);
  assert.equal(call(["resume", runId, ...names], 2).error.code, "INPUT_ERROR");
  assert.equal(call(["kernel", "status"]).result.status, "stopped");
  const resumed = call(["resume", runId, ...names], 0, extra(second));
  assert.deepEqual(resumed, { command: "resume", result: { runId } });
  assert.deepEqual(outcome(runId).value, "formatted");
  assert.equal(readFileSync(log, "utf8"), "false\nfalse\n");
  // Start the investigation with only the original ID, after the old outcome was superseded.
  const summaries = call(["history", runId]).result.entries;
  const ids = summaries.map((s) => s.historyId);
  assert.deepEqual(
    ids,
    ids.toSorted((a, b) => a - b),
  );
  assert.doesNotMatch(
    JSON.stringify(summaries),
    /Formatting failed|agent's original input/,
  );
  const created = summaries.find((s) => s.type === "created");
  const failure = summaries.find(
    (s) => s.boundary === "step.output.transform" && s.status === "failed",
  );
  const entry = (id, key) =>
    call(["history", id, "--entry", String(key)]).result.entry;
  assert.deepEqual(entry(runId, created.historyId).data.input, input);
  assert.equal(
    entry(runId, failure.historyId).data.outcome.error.cause.message,
    "Formatting failed",
  );
  const executions = call(["state", runId]).result.snapshot.state.executions;
  const details = executions.map(
    (execution) =>
      call(["history", runId, "--execution", execution.executionId]).result
        .execution,
  );
  assert.deepEqual(
    details.map((e) => e.completion.value),
    [1],
  );
  assert.deepEqual(
    details.map((e) => e.completion.result.status),
    ["succeeded"],
  );
  assert.deepEqual(details[0].input, input);

  const other = start();
  outcome(other, 1);
  for (const [flag, key] of [
    ["--entry", created.historyId],
    ["--execution", executions[0].executionId],
    ["--entry", Number.MAX_SAFE_INTEGER],
    ["--execution", randomUUID()],
  ]) {
    assert.deepEqual(call(["history", other, flag, String(key)], 1).result, {
      status: "not-found",
    });
  }
  call(["resume", other]);
  assert.equal(
    outcome(other, 1).error.cause.message,
    "Fresh variables required",
  );
  call(["resume", other, ...names], 0, extra(second));
  assert.equal(outcome(other).value, "formatted");
  call(["kernel", "stop"]);
  const files = readdirSync(dataDir, { recursive: true }).filter((file) =>
    /\.sqlite(?:-wal)?$/.test(file),
  );
  assert.ok(files.includes("system.sqlite"));
  for (const file of files) {
    const bytes = readFileSync(join(dataDir, file));
    for (const value of [first, second, shared])
      assert.ok(
        !bytes.includes(value),
        `Unexpected environment value in ${file}`,
      );
  }
  t.diagnostic(
    `Run ${runId}: resumed formatting uses the single successful Code execution.`,
  );
}
