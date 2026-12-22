import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { runtimeFixture, interaction } from "./fixtures/runtime.mjs";
import { assertHistoryRebuild } from "./fixtures/history.mjs";

const flow = { entryKind: "workflow" };
test("19 batches: skip, early return, labels, current round and atomic aggregation", async (t) => {
  const { kernel, start, dataDir } = await runtimeFixture(t, {
    ...flow,
    source: `
 const echo=sdk.code({fn:n=>n});
 export default sdk.workflow({inputSchema:z.array(z.number()),outputSchema:z.number()})
  .forEach("batches",b=>b.step("OCR",echo,{label:"Read"})
  .step("check",echo,{input:(data,step)=>{
    if(data!==step.loop.input||step.input[step.loop.index]!==data)throw Error("bad input");
    return data;
  },route:{select:n=>n===2?"skip":n===18?"stop":"keep",cases:{skip:"[CONTINUE]",stop:"[BREAK]",keep:"keep"}}})
  .map("keep",n=>n),{label:"Import",map:v=>2*v,initial:0,reduce:(a,v)=>a+v})
  .step("total",echo).build();`,
  });
  const { runId } = await start(Array.from({ length: 19 }, (_, i) => i + 1));
  const result = await kernel.waitRun(runId);
  assert.deepEqual(result.value, 338, JSON.stringify(result.execution));
  const events = await kernel.listHistory(runId);
  const eighth = events.find(
    (e) => e.name === "batches[7].OCR" && e.action === "started",
  );
  assert.deepEqual(eighth.stepPath, [
    { kind: "loop", name: "batches", index: 7 },
    { kind: "step", name: "OCR" },
  ]);
  assert.deepEqual(eighth.loop, {
    name: "batches",
    label: "Import",
    index: 7,
    completed: 7,
    total: 19,
  });
  const db = new DatabaseSync(join(dataDir, "system.sqlite"), {
    readOnly: true,
  });
  const stored = JSON.parse(
    db.prepare("SELECT record FROM runs WHERE run_id=?").get(runId).record,
  );
  db.close();
  assert.deepEqual(stored.workflow.steps, {});
  assert.equal(stored.input, null);
  assert.equal(stored.workflow.input, null);
  assert.equal(stored.result.value, undefined);
  assert.ok(stored.resultRef > 0);
  assert.equal((await kernel.getRunOutcome(runId)).outcome.value, 338);
  const { state } = await kernel.getRunState(runId);
  assert.deepEqual(state.workflow.loop, {
    ...eighth.loop,
    index: 17,
    completed: 18,
    finished: true,
  });
  await assertHistoryRebuild(kernel, runId);
  assert.equal((await kernel.waitRun((await start([])).runId)).value, 0);
});

test("Workflow answers stay in their own iteration and resume reconstructs prior items", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    ...flow,
    source: `
 export default sdk.workflow({inputSchema:z.array(z.string()),outputSchema:z.array(z.boolean())})
 .forEach("rows",f=>f.step("approve",sdk.ask(step=>({mode:"confirm",question:step.loop.input})))
 .step("keep",sdk.code({fn:answer=>answer.value}))).build();`,
  });
  const { runId } = await start(["a", "b"]);
  let cursor;
  for (const [index, value] of [true, false].entries()) {
    const wait = await interaction(kernel, runId, cursor);
    cursor = wait.cursor;
    assert.equal(wait.data.round, index);
    assert.equal(wait.data.question.question, ["a", "b"][index]);
    await kernel.submitAnswer(wait.data.questionId, {
      status: "answered",
      value,
    });
  }
  assert.deepEqual((await kernel.waitRun(runId)).value, [true, false]);
  await assertHistoryRebuild(kernel, runId);
});

test("Agent retries see only the answers from their own round", async (t) => {
  let attempts = 0;
  const { kernel, start } = await runtimeFixture(t, {
    ...flow,
    source: `const schema=z.array(z.string());
      export default sdk.workflow({inputSchema:schema,outputSchema:schema})
      .forEach("rows",f=>f.step("plan",sdk.agent({ask:true,instructions:"Plan."}))).build();`,
    async agent(request, _signal, invoke) {
      attempts++;
      if (attempts === 1) {
        await invoke("askUser", { mode: "text", question: "City?" });
        throw new Error("retry");
      }
      if (attempts === 2) assert.match(request.prompt, /Paris/);
      else assert.equal(request.prompt, "second");
      return {
        text: attempts === 2 ? "one" : "two",
        facts: { model: "fixture" },
      };
    },
  });
  const { runId } = await start(["first", "second"]);
  const { data } = await interaction(kernel, runId);
  assert.equal(data.round, 0);
  await kernel.submitAnswer(data.questionId, {
    status: "answered",
    value: "Paris",
  });
  assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
  await kernel.resumeRun(runId);
  assert.deepEqual((await kernel.waitRun(runId)).value, ["one", "two"]);
  assert.equal(attempts, 3);
  await assertHistoryRebuild(kernel, runId);
});

test("repeat checks until before max, routes the last value or exhausts permanently", async (t) => {
  for (const [max, onLimit, expected] of [
    [3, null, 3],
    [2, "fallback", 20],
    [2, null, undefined],
  ]) {
    const { kernel, start } = await runtimeFixture(t, {
      ...flow,
      source: `
 export default sdk.workflow({inputSchema:z.number(),outputSchema:z.number()})
 .repeat("attempts",f=>f.step("inc",sdk.code({fn:n=>n+1}),{route:"[CONTINUE]"}),
 {max:${max},until:n=>n===3,${onLimit ? 'onLimit:"fallback"' : ""}})
 .step("ok",sdk.code({fn:n=>n}),{route:"[END_WORKFLOW]"})
 .step("fallback",sdk.code({fn:n=>n*10})).build();`,
    });
    const { runId } = await start(0);
    const result = await kernel.waitRun(runId);
    if (expected === undefined) {
      assert.match(result.execution.error.message, /limit/);
      assert.equal(result.value, undefined);
      await assert.rejects(kernel.resumeRun(runId));
    } else
      assert.deepEqual(
        result.value,
        expected,
        JSON.stringify(result.execution),
      );
    await assertHistoryRebuild(kernel, runId);
  }
});

test("resuming a transform or reducer failure never invokes the committed component again", async (t) => {
  for (const stage of ["output", "map", "reduce"]) {
    const { kernel, start } = await runtimeFixture(t, {
      ...flow,
      source: `
 import {existsSync} from "node:fs";
 const check=(n,stage)=>{if(n===2&&stage==="${stage}"&&!existsSync("ready"))throw Error("retry");return n};
 export default sdk.workflow({inputSchema:z.array(z.number()),outputSchema:z.number()})
 .forEach("batches",f=>f.step("write",sdk.code({async fn(n,c){await c.fs.write({path:c.tempDir+"/"+n,content:"once"});return n}}),{output:n=>check(n,"output")}),
 {map:n=>check(n,"map"),initial:0,reduce:(a,n)=>a+check(n,"reduce")}).build();`,
    });
    const { runId } = await start([1, 2, 3]);
    assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
    const run = await kernel.getRun(runId);
    assert.equal(await readFile(join(run.tempDir, "2"), "utf8"), "once");
    assert.equal(run.workflow.stack[0].position.completed, 1);
    await assertHistoryRebuild(kernel, runId);
    await writeFile(join(run.workDir, "ready"), "yes");
    await kernel.resumeRun(runId);
    const result = await kernel.waitRun(runId);
    assert.deepEqual(result.value, 6, JSON.stringify(result.execution));
    assert.equal((await kernel.listExecutions({ runId })).entries.length, 3);
    assert.equal(existsSync(run.tempDir), false);
    await assertHistoryRebuild(kernel, runId);
  }
});

test("collection preserves null, skips only CONTINUE, and can return a domain rejection", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    ...flow,
    source: `
    const outputSchema=z.union([z.strictObject({error:z.string()}),z.array(z.number().nullable())]);
    export default sdk.workflow({inputSchema:z.array(z.number()),outputSchema})
      .forEach("rows",f=>f.step("value",sdk.code({fn:n=>n===1?null:n===3?{error:"invalid"}:n}),
        {route:{select:n=>n?.error?"reject":n===2?"skip":"keep",cases:{reject:"[END_WORKFLOW]",skip:"[CONTINUE]",keep:"keep"}}})
        .map("keep",v=>v)).build();`,
  });
  for (const [items, expected] of [
    [[], []],
    [
      [1, 2, 4],
      [null, 4],
    ],
    [[1, 3, 4], { error: "invalid" }],
  ]) {
    const { runId } = await start(items);
    assert.deepEqual((await kernel.waitRun(runId)).value, expected);
    await assertHistoryRebuild(kernel, runId);
  }
});

test("repeat retries until on the committed state without resetting the round", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    ...flow,
    source: `
    import {existsSync} from "node:fs";
    export default sdk.workflow({inputSchema:z.number(),outputSchema:z.number()})
      .repeat("count",f=>f.step("increment",sdk.code({fn:n=>n+1})),{max:2,until:n=>{
      if(n===2&&!existsSync("ready"))throw Error("retry");
      return n===2;
    }}).build();`,
  });
  const { runId } = await start(0);
  assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
  const run = await kernel.getRun(runId);
  assert.equal(run.workflow.stack[0].position.index, 1);
  await writeFile(join(run.workDir, "ready"), "yes");
  await kernel.resumeRun(runId);
  assert.equal((await kernel.waitRun(runId)).value, 2);
  assert.equal((await kernel.listExecutions({ runId })).entries.length, 2);
  await assertHistoryRebuild(kernel, runId);
});

test("the same Code key prompts separately in each round and only reuses its own confirmed answer", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    ...flow,
    source: `
    const schema=z.array(z.string());
    export default sdk.workflow({inputSchema:schema,outputSchema:schema})
      .forEach("rows",f=>f.step("edit",sdk.code({async fn(n,c){
        const answer=await c.user.ask({key:"edit",mode:"text",question:"Title?"});
        if(n==="a" && !await c.storage.get("retry")){await c.storage.set("retry",true);throw Error("retry")}
        return answer.value;
      }}))).build();`,
  });
  const { runId } = await start(["a", "b"]);
  const first = await interaction(kernel, runId);
  await kernel.submitAnswer(first.data.questionId, {
    status: "answered",
    value: "One",
  });
  assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
  await kernel.resumeRun(runId);
  const second = await interaction(kernel, runId, first.cursor);
  assert.equal(second.data.round, 1);
  await kernel.submitAnswer(second.data.questionId, {
    status: "answered",
    value: "Two",
  });
  assert.deepEqual((await kernel.waitRun(runId)).value, ["One", "Two"]);
  await assertHistoryRebuild(kernel, runId);
});

test("a failed concurrent write preserves successful receipts, abandon removes temporary data", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `
 export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.null(),steps:[{name:"write",component:{kind:"code",async fn(_,c){
 await c.fs.write({path:"exists",content:"keep"});
 await Promise.all(["exists","a/b/c/new"].map(path=>c.fs.write({path,content:"done",deliver:true})));return null;
 }}}]};`,
  });
  const { runId } = await start();
  const result = await kernel.waitRun(runId);
  const run = await kernel.getRun(runId);
  assert.equal(result.execution.status, "failed");
  assert.deepEqual(result.files, [
    { path: join(run.workDir, "a/b/c/new"), change: "created" },
  ]);
  assert.equal(existsSync(run.tempDir), true);
  await kernel.abandonResume(runId);
  assert.equal(existsSync(run.tempDir), false);
  await assert.rejects(kernel.resumeRun(runId));
  await assertHistoryRebuild(kernel, runId);
});
