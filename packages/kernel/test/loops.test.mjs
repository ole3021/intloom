import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { runtimeFixture, interaction } from "./fixtures/runtime.mjs";
import { assertHistoryRebuild } from "./fixtures/history.mjs";

const flow = { entryKind: "workflow", inputSchema: true };
test("19 batches: skip, early return, labels, current round and atomic aggregation", async (t) => {
  const { kernel, start, dataDir } = await runtimeFixture(t, {
    ...flow,
    source: `
 export const inputSchema=z.array(z.number());
 export default {kind:"workflow",loop:{kind:"forEach",name:"batches",start:0,size:2,label:"Import",map:v=>2*v,initial:0,reduce:(a,v)=>a+v},steps:[
  {name:"OCR",simple:true,label:"Read",exec:{kind:"code",fn:n=>n},output:undefined},
  {name:"check",exec:{kind:"code",fn:n=>n},input:{transform:({data},step)=>{
   if(data!==step.loop.input||step.input[step.loop.index]!==data)throw Error("bad input");
   return data;
  }},output:{transform:n=>n===2 ? {next:"[CONTINUE]"}:n===18 ? {next:"[BREAK]",data:n}:{data:n}}},
  {name:"total",simple:true,exec:{kind:"code",fn:n=>n}}
 ]};`,
  });
  const { runId } = await start(Array.from({ length: 19 }, (_, i) => i + 1));
  const result = await kernel.waitRun(runId);
  assert.deepEqual(
    result.value,
    { data: 338 },
    JSON.stringify(result.execution),
  );
  const events = await kernel.listHistory(runId);
  const eighth = events.filter(
    (e) => e.name === "OCR" && e.action === "started",
  )[7];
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
  assert.deepEqual((await kernel.waitRun((await start([])).runId)).value, {
    data: 0,
  });
});

test("Workflow answers stay in their own iteration and resume reconstructs prior items", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    ...flow,
    source: `
 export const inputSchema=z.array(z.string());
 export default {kind:"workflow",loop:{kind:"forEach",name:"rows",start:0,size:2},steps:[
 {name:"approve",ask:step=>({mode:"confirm",question:step.loop.input})},
 {name:"keep",exec:{kind:"code",fn:({data})=>data.value}}
 ]};`,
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
  assert.deepEqual((await kernel.waitRun(runId)).value, {
    data: [true, false],
  });
  await assertHistoryRebuild(kernel, runId);
});

test("Agent retries see only the answers from their own round", async (t) => {
  let attempts = 0;
  const { kernel, start } = await runtimeFixture(t, {
    ...flow,
    source: `export const inputSchema=z.array(z.string());
      export default {kind:"workflow",loop:{kind:"forEach",name:"rows",start:0,size:1},steps:[
        {name:"plan",simple:true,exec:{kind:"agent",ask:true,instructions:"Plan."}}
      ]};`,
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
  assert.deepEqual((await kernel.waitRun(runId)).value, {
    data: ["one", "two"],
  });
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
 export const inputSchema=z.number();
 export default {kind:"workflow",loop:{kind:"repeat",name:"attempts",start:0,size:1,max:${max},until:n=>n===3,${onLimit ? 'onLimit:"fallback"' : ""}},steps:[
 {name:"inc",exec:{kind:"code",fn:n=>n+1},output:{transform:n=>({data:n,next:"[CONTINUE]"})}},
 {name:"ok",exec:{kind:"code",fn:({data})=>data},output:{transform:data=>({data,next:"[END_WORKFLOW]"})}},
 {name:"fallback",simple:true,exec:{kind:"code",fn:n=>n*10}}
 ]};`,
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
        { data: expected },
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
 export const inputSchema=z.array(z.number());
 const check=(n,stage)=>{if(n===2&&stage==="${stage}"&&!existsSync("ready"))throw Error("retry");return n};
 export default {kind:"workflow",loop:{kind:"forEach",name:"batches",start:0,size:1,map:n=>check(n,"map"),initial:0,reduce:(a,n)=>a+check(n,"reduce")},steps:[
 {name:"write",exec:{kind:"code",async fn(n,c){await c.fs.write({path:c.tempDir+"/"+n,content:"once"});return n}},output:{transform:n=>({data:check(n,"output")})}}
 ]};`,
    });
    const { runId } = await start([1, 2, 3]);
    assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
    const run = await kernel.getRun(runId);
    assert.equal(await readFile(join(run.tempDir, "2"), "utf8"), "once");
    assert.equal(run.workflow.loop.completed, 1);
    await assertHistoryRebuild(kernel, runId);
    await writeFile(join(run.workDir, "ready"), "yes");
    await kernel.resumeRun(runId);
    const result = await kernel.waitRun(runId);
    assert.deepEqual(
      result.value,
      { data: 6 },
      JSON.stringify(result.execution),
    );
    assert.equal((await kernel.listExes({ runId })).entries.length, 3);
    assert.equal(existsSync(run.tempDir), false);
    await assertHistoryRebuild(kernel, runId);
  }
});

test("collection preserves null, skips void, and delivers explicit business errors", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    ...flow,
    source: `
    export const inputSchema=z.array(z.number());
    export default {kind:"workflow",loop:{kind:"forEach",name:"rows",start:0,size:1},steps:[
      {name:"value",exec:{kind:"code",fn:n=>n===1?null:n===2?undefined:n},output:{transform:n=>n===3?{error:"invalid"}:n===undefined?{}:{data:n}}}
    ]};`,
  });
  for (const [items, expected] of [
    [[], { data: [] }],
    [[1, 2, 4], { data: [null, 4] }],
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
    export const inputSchema=z.number();
    export default {kind:"workflow",loop:{kind:"repeat",name:"count",start:0,size:1,max:2,until:n=>{
      if(n===2&&!existsSync("ready"))throw Error("retry");
      return n===2;
    }},steps:[{name:"increment",simple:true,exec:{kind:"code",fn:n=>n+1}}]};`,
  });
  const { runId } = await start(0);
  assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
  const run = await kernel.getRun(runId);
  assert.equal(run.workflow.loop.index, 1);
  await writeFile(join(run.workDir, "ready"), "yes");
  await kernel.resumeRun(runId);
  assert.deepEqual((await kernel.waitRun(runId)).value, { data: 2 });
  assert.equal((await kernel.listExes({ runId })).entries.length, 2);
  await assertHistoryRebuild(kernel, runId);
});

test("the same Code key prompts separately in each round and only reuses its own confirmed answer", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    ...flow,
    source: `
    export const inputSchema=z.array(z.string());
    export default {kind:"workflow",loop:{kind:"forEach",name:"rows",start:0,size:1},steps:[
      {name:"edit",exec:{kind:"code",async fn(n,c){
        const answer=await c.user.ask({key:"edit",mode:"text",question:"Title?"});
        if(n==="a" && !await c.storage.get("retry")){await c.storage.set("retry",true);throw Error("retry")}
        return answer.value;
      }}}
    ]};`,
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
  assert.deepEqual((await kernel.waitRun(runId)).value, {
    data: ["One", "Two"],
  });
  await assertHistoryRebuild(kernel, runId);
});

test("a failed concurrent write preserves successful receipts, abandon removes temporary data", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `
 export default {kind:"workflow",steps:[{name:"write",exec:{kind:"code",async fn(_,c){
 await c.fs.write({path:"exists",content:"keep"});
 await Promise.all(["exists","a/b/c/new"].map(path=>c.fs.write({path,content:"done",deliver:true})))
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
