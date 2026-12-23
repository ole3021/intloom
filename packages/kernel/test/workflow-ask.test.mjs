import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { test } from "node:test";
import { startServer } from "../dist/diagnostics.js";
import { decodeResult, decodeEvent } from "../dist/protocol/decode.js";
import { assertHistoryRebuild } from "./fixtures/history.mjs";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";

const workflow = { entryKind: "workflow", loomProtocol: "0.8" };

test("resuming a waiting Workflow retains supplied environment values in memory only", async (t) => {
  const { kernel, start, dataDir } = await runtimeFixture(t, {
    ...workflow,
    source: `export default sdk.workflow({inputSchema:sdk.loomInputSchema,outputSchema:z.number()})
    .step("approval",sdk.ask({mode:"confirm",question:"Proceed?"}))
    .step("record",sdk.code({fn:()=>process.env.EXTRA?.length})).build()`,
  });
  const { runId } = await start({}, { env: { EXTRA: "first" } });
  const {
    data: { questionId },
  } = await interaction(kernel, runId);
  await kernel.pauseRun(runId);
  await kernel.stop();
  const next = await startServer({ dataDir });
  try {
    await next.resumeRun(runId, { env: { EXTRA: "restored" } });
    assert.ok(!JSON.stringify(await next.getRun(runId)).includes("restored"));
    assert.deepEqual(
      await next.submitAnswer(questionId, { status: "answered", value: true }),
      { status: "accepted" },
    );
    assert.equal((await next.waitRun(runId)).value, 8);
  } finally {
    await next.stop();
  }
});

test("enabling Agent ask rejects a conflicting author tool", async (t) => {
  await assert.rejects(
    runtimeFixture(t, {
      ...workflow,
      source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(),steps:[
    {name:"review",component:{kind:"agent",instructions:"Review.",ask:true,tools:[
      {kind:"code",name:"askUser",description:"Conflict",fn:()=>null}
    ]}}
  ]}`,
    }),
    /askUser/,
  );
});

test("an ask Step waits without a live host, keeps one attempt and runs its output transform after durable acceptance", {
  timeout: 15000,
}, async (t) => {
  const { kernel, start, dataDir, directory } = await runtimeFixture(t, {
    ...workflow,
    source: `export default sdk.workflow({inputSchema:sdk.loomInputSchema,outputSchema:z.string()})
      .step("draft",sdk.code({fn:input=>input.prompt}))
      .step("decision",sdk.ask(view=>({mode:"text",question:"Name?",context:view.steps.draft,allowDefer:true,schema:{type:"string",minLength:2}})),
        {output:answer=>answer.value.toUpperCase()})
      .step("complete",sdk.code({fn:prev=>prev+"!"})).build()`,
  });
  const { runId } = await start({ prompt: "Draft" });
  const { data: question, cursor } = await interaction(kernel, runId);
  assert.equal(question.origin, "workflow");
  assert.equal(question.step, "decision");
  assert.equal(question.executionId, undefined);
  assert.equal(question.question.context, "Draft");
  await kernel.stop();
  await rm(directory, { recursive: true });
  const next = await startServer({ dataDir });
  try {
    const { questionId } = question;
    const before = await next.getRun(runId);
    assert.equal(before.workflow.waitingFor, questionId);
    assert.equal(before.interruption, undefined);
    assert.deepEqual(before.processes, []);
    assert.equal(before.phase, "running");
    decodeResult(
      "state",
      { status: "found", snapshot: await next.getRunState(runId) },
      { runId },
    );
    const invalid = await next.submitAnswer(questionId, {
      status: "answered",
      value: "x",
    });
    assert.equal(invalid.status, "pending");
    assert.ok(invalid.question.issues.length);
    decodeResult("answer", invalid, { questionId });
    const deferred = await next.submitAnswer(questionId, {
      status: "deferred",
    });
    assert.equal(deferred.question.status, "deferred");
    assert.equal(deferred.question.draft, "x");
    await next.pauseRun(runId);
    await assert.rejects(
      next.submitAnswer(questionId, { status: "answered", value: "Ada" }),
    );
    await next.resumeRun(runId);
    assert.equal((await next.getRun(runId)).workflow.waitingFor, questionId);
    const replies = await Promise.allSettled(
      ["Ada", "Grace"].map((value) =>
        next.submitAnswer(questionId, { status: "answered", value }),
      ),
    );
    assert.equal(
      replies.filter((r) => r.status === "fulfilled").length,
      1,
      JSON.stringify(replies),
    );
    const result = await next.waitRun(runId);
    assert.equal(result.value, "ADA!", JSON.stringify(result));
    const finished = await next.getRun(runId);
    assert.equal(finished.workflow.waitingFor, undefined);
    assert.equal(finished.questions.length, 1);
    assert.deepEqual(finished.questions[0].answer, {
      status: "answered",
      value: "Ada",
    });
    assert.equal((await next.listExecutions({ runId })).entries.length, 2);
    const entries = await next.listHistory(runId);
    const attempts = entries.filter(
      (e) => e.action === "started" && e.name === "decision",
    );
    assert.equal(attempts.length, 1);
    const acceptance = entries.find(
      (e) => e.type === "answer" && e.status === "accepted",
    );
    assert.equal(acceptance.attempt, attempts[0].historyId);
    assert.ok(
      acceptance.historyId <
        entries.find((e) => e.name === "decision" && e.action === "committed")
          .historyId,
    );
    for await (const event of next.subscribeRunState(runId, {
      cursor,
      signal: AbortSignal.timeout(3000),
    })) {
      decodeEvent(event, runId);
      if (event.entry.type === "finished") break;
    }
    await assertHistoryRebuild(next, runId);
  } finally {
    await next.stop();
  }
});

test("a static Zod validator loads from the pinned definition only for a submitted answer", {
  timeout: 15000,
}, async (t) => {
  const { kernel, start, dataDir } = await runtimeFixture(t, {
    ...workflow,
    source: `export default sdk.workflow({inputSchema:sdk.loomInputSchema,outputSchema:z.strictObject({status:z.literal("answered"),value:z.string()})})
      .step("name",sdk.ask({mode:"text",question:"Name?",schema:z.string().trim().min(2).toUpperCase()})).build()`,
  });
  const { runId } = await start();
  const {
    data: { questionId },
  } = await interaction(kernel, runId);
  await kernel.stop();
  const next = await startServer({ dataDir });
  try {
    const bad = await next.submitAnswer(questionId, {
      status: "answered",
      value: " x ",
    });
    assert.equal(bad.status, "pending");
    assert.deepEqual((await next.getRun(runId)).processes, []);
    const ok = await next.submitAnswer(questionId, {
      status: "answered",
      value: " ada ",
    });
    assert.deepEqual(ok, { status: "accepted" });
    assert.deepEqual((await next.waitRun(runId)).value, {
      status: "answered",
      value: "ADA",
    });
    assert.equal((await next.listExecutions({ runId })).entries.length, 0);
    await assertHistoryRebuild(next, runId);
  } finally {
    await next.stop();
  }
});

test("a durable acceptance survives a failed continuation and never requires another answer", {
  timeout: 15000,
}, async (t) => {
  const { kernel, start, dataDir } = await runtimeFixture(t, {
    ...workflow,
    source: `export default sdk.workflow({inputSchema:sdk.loomInputSchema,outputSchema:z.tuple([z.boolean(),z.string()])})
    .step("approval",sdk.ask({mode:"confirm",question:"Proceed?"}))
    .step("record",sdk.code({fn:answer=>[answer.value,process.env.EXTRA]})).build()`,
  });
  const { runId } = await start({}, { env: { EXTRA: "secret" } });
  const {
    data: { questionId },
  } = await interaction(kernel, runId);
  await kernel.stop();
  const next = await startServer({ dataDir });
  const reply = { status: "answered", value: false };
  try {
    assert.deepEqual(await next.submitAnswer(questionId, reply), {
      status: "accepted",
      resumeRequired: true,
    });
    assert.deepEqual((await next.getRun(runId)).questions[0].answer, reply);
    await assert.rejects(next.submitAnswer(questionId, reply));
    await assertHistoryRebuild(next, runId);
  } finally {
    await next.stop();
  }
  const last = await startServer({ dataDir });
  try {
    await last.resumeRun(runId, { env: { EXTRA: "restored" } });
    assert.deepEqual((await last.waitRun(runId)).value, [false, "restored"]);
    assert.equal(
      (await last.listHistory(runId)).filter((e) => e.type === "answer").length,
      1,
    );
    await assertHistoryRebuild(last, runId);
  } finally {
    await last.stop();
  }
});

test("cancelling an independent question closes it, while skipping one is a committed Step result", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    ...workflow,
    source: `export default sdk.workflow({inputSchema:sdk.loomInputSchema,outputSchema:z.strictObject({status:z.string(),value:z.string().optional()})})
      .step("note",sdk.ask({mode:"text",question:"Note?",allowSkip:true})).build()`,
  });
  const { runId } = await start();
  const { data } = await interaction(kernel, runId);
  await kernel.submitAnswer(data.questionId, { status: "skipped" });
  assert.deepEqual((await kernel.waitRun(runId)).value, {
    status: "skipped",
  });
  const second = await start();
  await interaction(kernel, second.runId);
  await kernel.cancelRun(second.runId);
  assert.equal(
    (await kernel.waitRun(second.runId)).execution.status,
    "cancelled",
  );
  assert.equal(
    (await kernel.getRun(second.runId)).questions[0].status,
    "cancelled",
  );
  await assertHistoryRebuild(kernel, second.runId);
});

test("Agent ask is opt-in, validates choices and supplies confirmed answers only for the retrying Step", {
  timeout: 15000,
}, async (t) => {
  let calls = 0;
  const { kernel, start } = await runtimeFixture(t, {
    ...workflow,
    source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(),steps:[
      {name:"plan",component:{kind:"agent",ask:true,instructions:"Plan."}},
      {name:"write",component:{kind:"agent",instructions:"Write."}}
    ]}`,
    async agent(request, _signal, invoke) {
      if (++calls === 1) {
        assert.deepEqual(
          request.tools.map((t) => t.name),
          ["askUser"],
        );
        assert.deepEqual(
          await invoke("askUser", { mode: "single", question: "Which?" }),
          { status: "rejected" },
        );
        const result = await invoke("askUser", {
          mode: "text",
          question: "City?",
        });
        assert.deepEqual(result, {
          status: "succeeded",
          value: { status: "answered", value: "Paris" },
        });
        throw new Error("retry after acceptance");
      }
      if (calls === 2) {
        assert.match(request.prompt, /Paris/);
        assert.match(request.prompt, /City/);
      } else {
        assert.equal(invoke, undefined);
        assert.equal(request.prompt, "outline");
      }
      return {
        text: calls === 2 ? "outline" : "done",
        facts: { model: "test" },
      };
    },
  });
  const { runId } = await start({ prompt: "Review" });
  const { data } = await interaction(kernel, runId);
  assert.equal(data.origin, "agent");
  await kernel.submitAnswer(data.questionId, {
    status: "answered",
    value: "Paris",
  });
  assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
  await kernel.resumeRun(runId);
  const result = await kernel.waitRun(runId);
  assert.equal(result.value, "done", JSON.stringify(result));
  assert.equal(calls, 3);
  await assertHistoryRebuild(kernel, runId);
});
