import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { formatStepPath } from "@intloom/loom-sdk/framework";
import { startServer } from "../dist/diagnostics.js";
import { decodeResult } from "../dist/protocol/decode.js";
import { assertHistoryRebuild } from "./fixtures/history.mjs";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";

test("nested questions restore only the collections belonging to each loop instance", async (t) => {
  const { kernel, start, dataDir, directory } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `
      const row=z.array(z.string());
      const table=z.array(row);
      const review=sdk.workflow({inputSchema:row,outputSchema:row})
        .map("copy",(items,view)=>{
          if(view.loop || Object.keys(view.steps).length || view.previous) throw Error("caller scope leaked");
          return items;
        })
        .forEach("items",item=>item
          .map("read",(v,view)=>{
            if (v!==view.loop.input || v!==view.steps.copy[view.loop.index]) throw Error("wrong item");
            return v;
          })
          .step("approve",sdk.ask(({steps})=>({mode:"confirm",question:steps.read})),{
            output:(answer,view)=>answer.value?view.steps.read:"skipped"
          }))
        .build();
      export default sdk.workflow({inputSchema:table,outputSchema:table})
        .forEach("copy",group=>group.map("read",row=>row))
        .forEach("groups",group=>group.step("review",review))
        .build();`,
  });
  const { runId } = await start([["A", "B"], [], ["C", "D"]]);
  let host = kernel;
  let cursor;
  try {
    for (const [group, index, value] of [
      [0, 0, "A"],
      [0, 1, "B"],
      [2, 0, "C"],
      [2, 1, "D"],
    ]) {
      const { data, cursor: next } = await interaction(host, runId, cursor);
      cursor = next;
      assert.equal(data.question.question, value);
      assert.equal(
        data.step,
        `groups[${group}].review.items[${index}].approve`,
      );
      assert.equal(formatStepPath(data.stepPath), data.step);
      assert.equal(
        formatStepPath(data.stepPath, "static"),
        "groups.review.items.approve",
      );
      assert.deepEqual(
        (await host.getRunState(runId)).state.workflow.stepPath,
        data.stepPath,
      );
      if (value === "D") {
        await host.stop();
        await rm(directory, { recursive: true });
        host = await startServer({ dataDir });
        await assertHistoryRebuild(host, runId);
      }
      await host.submitAnswer(data.questionId, {
        status: "answered",
        value: value !== "B",
      });
    }
    const result = await host.waitRun(runId);
    assert.deepEqual(
      result.value,
      [["A", "skipped"], [], ["C", "D"]],
      JSON.stringify(result.execution),
    );
    assert.deepEqual((await host.listExecutions({ runId })).entries, []);
    assert.equal(
      (await host.listHistory(runId)).filter(
        (item) => item.boundary === "step.map" && item.status === "started",
      ).length,
      10,
    );
    await assertHistoryRebuild(host, runId);
  } finally {
    await host.stop();
  }
});

test("a child exits nested loops locally; its null return survives a failed caller mapping and host restart", async (t) => {
  const { kernel, start, directory, dataDir, workspace } = await runtimeFixture(
    t,
    {
      entryKind: "workflow",
      useWorkDir: true,
      source: `
      const child=sdk.workflow({inputSchema:z.array(z.array(z.number())),outputSchema:z.null()})
      .forEach("rows",row=>row.forEach("columns",column=>column
        .step("write",sdk.code({async fn(n,c){
          if (await c.storage.get("seen") || c.stepName!=="write") throw Error("repeated invocation");
          await c.storage.set("seen",c.runId);
          await c.fs.write({path:"output.txt",content:String(n),deliver:true});
          return null;
        }}),{route:"[END_WORKFLOW]"})))
      .map("never",()=>{throw Error("missed exit")}).build();
      const outputSchema=z.strictObject({data:z.null(),error:z.string(),next:z.string()});
      export default sdk.workflow({inputSchema:z.number(),outputSchema})
        .map("wrap",n=>[[n]])
        .step("nested",child,{output:(value,step)=>{
          if (!process.env.READY) throw Error("retry mapping");
          if (value!==null || step.steps.wrap[0][0]!==step.input) throw Error("lost value");
          return value;
        }})
        .step("finish",sdk.code({async fn(data,c){
          if(await c.storage.get("seen")!==c.runId) throw Error("wrong Run");
          return {data,error:"domain rejection",next:"business field"};
        }})).build();`,
    },
  );
  const { runId } = await start(7);
  const failure = await kernel.waitRun(runId);
  assert.equal(failure.execution.error.cause.message, "retry mapping");
  const { workflow } = await kernel.getRun(runId);
  assert.equal(workflow.next, "nested");
  assert.equal(workflow.returned, null);
  assert.deepEqual(workflow.stack, []);
  assert.deepEqual(failure.files, [
    { path: join(workspace, "output.txt"), change: "created" },
  ]);
  await assertHistoryRebuild(kernel, runId);
  await kernel.stop();
  await rm(directory, { recursive: true });
  const next = await startServer({ dataDir });
  try {
    await next.resumeRun(runId, { env: { READY: "yes" } });
    const result = await next.waitRun(runId);
    const value = {
      data: null,
      error: "domain rejection",
      next: "business field",
    };
    assert.deepEqual(result.value, value, JSON.stringify(result.execution));
    assert.deepEqual((await next.getRunOutcome(runId)).outcome.value, value);
    assert.deepEqual(result.files, failure.files);
    const { entries } = await next.listExecutions({ runId });
    assert.deepEqual(
      entries.map((e) => formatStepPath(e.stepPath)),
      ["nested.rows[0].columns[0].write", "finish"],
    );
    await assertHistoryRebuild(next, runId);
  } finally {
    await next.stop();
  }
});

test("inner loop controls leave the outer iteration live, including repeat state and empty collections", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `
      const schema=z.array(z.array(z.number()));
      export default sdk.workflow({inputSchema:schema,outputSchema:schema})
      .forEach("rows",row=>row.forEach("cells",cell=>cell
        .repeat("rounds",r=>r.step("advance",sdk.code({fn:n=>n+1}),{
          route:{select:v=>v===1?"again":"done",cases:{again:"[CONTINUE]",done:"[BREAK]"}}
        }),{until:()=>false,max:2})
        .step("select",sdk.code({fn:n=>({status:n===2?"skip":n>5?"stop":"keep",n})}),{
          route:{by:"status",cases:{skip:"[CONTINUE]",stop:"[BREAK]",keep:"keep"}}
        }).map("keep",v=>v),{map:v=>v.n})).build();`,
  });
  const { runId } = await start([[0, 2, 6, 7], [], [3, 4]]);
  const result = await kernel.waitRun(runId);
  assert.deepEqual(
    result.value,
    [[3, 7], [], [4, 5]],
    JSON.stringify(result.execution),
  );
  await assertHistoryRebuild(kernel, runId);
});

test("nested Agent tools and effort use a static path while executions retain their indices", async (t) => {
  const { kernel, start, directory } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `
      const tool={kind:"code",name:"locate",description:"Read the call site",fn(_,c){
        return [c.stepName,c.stepPath[0].index,c.runId];
      }};
      const child=sdk.workflow({inputSchema:z.string(),outputSchema:z.string()})
        .step("check",sdk.agent({instructions:({stepPath,stepName})=>stepName+" "+stepPath[0].index,
          tools:[tool]})).build();
      const schema=z.array(z.string());
      export default sdk.workflow({inputSchema:schema,outputSchema:schema})
        .forEach("documents",d=>d.step("review",child)).build();`,
    async agent(request, _signal, invoke) {
      const result = await invoke("locate", {});
      const [name, index, id] = result.value;
      assert.equal(name, "check");
      assert.equal(request.instructions, `check ${index}`);
      assert.equal(id, runId);
      return {
        text: `${index}:${request.prompt}`,
        facts: { model: "fixture" },
      };
    },
  });
  const step = "documents.review.check";
  const choice = { mode: "service_default" };
  const preview = await kernel.resolveLoom({
    directory,
    reasoningEffort: { steps: { [step]: choice } },
  });
  assert.deepEqual(
    preview.effortPlan.map((p) => p.step),
    [step],
  );
  await assert.rejects(
    start(["a"], {
      reasoningEffort: { steps: { "documents[0].review.check": choice } },
    }),
    /Unknown Agent Step/,
  );
  const { runId } = await start(["a", "b"], {
    reasoningEffort: { steps: { [step]: choice } },
  });
  const result = await kernel.waitRun(runId);
  assert.deepEqual(
    result.value,
    ["0:a", "1:b"],
    JSON.stringify(result.execution),
  );
  const { state } = decodeResult("state", {
    status: "found",
    snapshot: await kernel.getRunState(runId),
  }).snapshot;
  assert.deepEqual(
    state.executions.map((e) => formatStepPath(e.stepPath)),
    ["documents[0].review.check", "documents[1].review.check"],
  );
  const receipts = (await kernel.listHistory(runId)).filter(
    (e) => e.type === "agent-receipt",
  );
  assert.deepEqual(
    receipts.map((e) => e.effort.step),
    [step, step],
  );
  assert.deepEqual(
    receipts.map((e) => e.stepPath),
    state.executions.map((e) => e.stepPath),
  );
  await assertHistoryRebuild(kernel, runId);
});

test("Workflow contracts and JSON boundaries validate untyped definitions at runtime", async (t) => {
  for (const [body, boundary, executions] of [
    ['.map("empty",()=>undefined)', "step.map", 0],
    ['.step("empty",sdk.code({fn(){}}))', "raw-output.json", 1],
    ['.step("empty",sdk.code({async fn(){}}))', "raw-output.json", 1],
    [
      '.step("empty",sdk.code({fn:()=>null}),{output:()=>undefined})',
      "step.output.validate",
      1,
    ],
    ['.step("call",child,{input:()=>"bad"})', "workflow.input.schema", 0],
    ['.step("call",child)', "workflow.output.schema", 1],
    ['.map("wrong",()=>false)', "workflow.output.schema", 0],
    [
      '.step("route",sdk.code({fn:()=>null}),{route:{select:()=>"missing",cases:{ok:"[END_WORKFLOW]"}}})',
      "step.route",
      1,
    ],
  ]) {
    const { kernel, start } = await runtimeFixture(t, {
      entryKind: "workflow",
      source: `const contract={inputSchema:z.number(),outputSchema:z.null()};
        const child=sdk.workflow(contract).step("invalid",sdk.code({fn:()=>false})).build();
        export default sdk.workflow(contract)${body}.build();`,
    });
    const { runId } = await start(0);
    const result = await kernel.waitRun(runId);
    assert.equal(result.execution.status, "failed", body);
    assert.equal(
      result.execution.error.type,
      "validation",
      JSON.stringify(result.execution),
    );
    assert.equal(
      (await kernel.listExecutions({ runId })).entries.length,
      executions,
    );
    const failed = (await kernel.listHistory(runId)).find(
      (e) => e.type === "boundary" && e.status === "failed",
    );
    assert.equal(failed?.boundary, boundary, body);
    await assertHistoryRebuild(kernel, runId);
  }
});
