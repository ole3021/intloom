// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: Runs independently against packaged CLI archives.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { built, consumer } from "./fixtures/command/consumer.mjs";

test("installed Run commands: text handoffs and selective JSON reads", async (t) => {
  const installation = consumer(t);
  const { author, instance, raw } = installation;
  await t.test(
    "timeout and SIGINT detach a waiter without changing the Run",
    (t) => {
      const { call, submit } = instance(t, "wait");
      const missing = randomUUID();
      assert.deepEqual(call(["wait", missing], 1).result, {
        status: "not-found",
        reason: "not-found",
        runId: missing,
      });
      const slow = built(
        author,
        "slow",
        "code",
        `export default {kind:"code",async fn(){
      await new Promise(resolve=>setTimeout(resolve,60000));
    }};`,
      );
      const runId = submit(slow);
      assert.deepEqual(call(["wait", runId, "--timeout", "1"], 3).result, {
        status: "not-ready",
        reason: "timeout",
        runId,
      });
      const probe = join(installation.scratch, "interrupt-observer.mjs");
      writeFileSync(
        probe,
        `
      const request = globalThis.fetch;
      globalThis.fetch = async (url,options)=>{
        const response=await request(url,options);
        if(new URL(url).pathname.endsWith("/events")) process.kill(process.pid,"SIGINT");
        return response;
      };`,
      );
      const interrupted = call(["wait", runId, "--timeout", "10"], 130, {
        env: { NODE_OPTIONS: `--import=${pathToFileURL(probe).href}` },
      });
      assert.equal(interrupted.error.message, "Interrupted (SIGINT)");
      assert.equal(
        call(["state", runId]).result.snapshot.state.status.kind,
        "open",
      );
      call(["cancel", runId]);
      assert.equal(call(["wait", runId], 1).result.reason, "cancelled");
    },
  );
  await t.test(
    "usage errors do not contact a Kernel or echo raw arguments",
    () => {
      const dataDir = join(installation.scratch, "untouched");
      const id = randomUUID();
      for (const words of [
        ["runs", "--phase", "PRIVATE"],
        ["runs", "--status", "PRIVATE"],
        ["runs", "--loom", "pkg@1.0.0"],
        ["runs", "--limit", "1.5"],
        ["history", id, "--failures", "--entry", "2"],
        ["history", id, "--failures", "--execution", id],
        ["history", id, "--entry", "2", "--execution", id],
        ["history", id, "--exe", id],
        ["result", id, "--value", "--files"],
        ["result", id, "--locate", "PRIVATE"],
        ["result", id, "--locate", dataDir, "--outputs"],
      ]) {
        const args = [...words, "--data-dir", dataDir];
        const { error } = installation.json([...args, "--json"], 2);
        assert.equal(error.code, "USAGE_ERROR");
        assert.doesNotMatch(JSON.stringify(error), /PRIVATE/);
        const p = raw(args);
        assert.equal(p.status, 2);
        assert.equal(p.stdout, "");
        assert.doesNotMatch(p.stderr, /PRIVATE/);
      }
      assert.equal(existsSync(dataDir), false);
    },
  );

  await t.test(
    "pending questions, deferred status, cancellation and scoped paging",
    (t) => {
      const { dataDir, call, submit, question, outcome } = instance(
        t,
        "with spaces",
      );
      const text = (...args) => raw([...args, "--data-dir", dataDir]);
      const asking = built(
        author,
        "ask-choice",
        "code",
        `
      export default {kind:"code",fn:(_input,ctx)=>ctx.user.ask({
        mode:"single",question:"Choose?",allowDefer:true,
        options:[{value:"rail",label:"Railway"}],
      })};`,
      );
      const a = submit(asking);
      const q = question(a);
      call(["answer", q, "bad-choice"], 2);
      call(["answer", q, "/defer"]);
      const b = submit(asking);
      const q2 = question(b);
      const filters = [
        "--active",
        "--loom",
        "ask-choice",
        "--phase",
        "running",
        "--status",
        "open",
        "--limit",
        "1",
      ];
      const first = call(["runs", ...filters]).result;
      assert.deepEqual(
        first.entries.map((r) => r.runId),
        [b],
      );
      const next = call([
        "runs",
        ...filters,
        "--cursor",
        first.nextCursor,
      ]).result;
      assert.deepEqual(
        next.entries.map((r) => r.runId),
        [a],
      );
      const list = text("runs", ...filters).stdout;
      assert.ok(list.includes(b) && list.includes(first.nextCursor));
      for (const key of filters) assert.ok(list.includes(key));
      assert.ok(list.includes(`--data-dir '${dataDir}'`));
      assert.match(
        text("runs", "--status", "ended").stdout,
        /没有匹配.*--status ended/,
      );
      const current = call(["state", a, "--questions"]).result.snapshot.state;
      assert.equal(current.runId, a);
      assert.equal(current.questions[0].questionId, q);
      assert.equal(current.questions[0].status, "deferred");
      const waiting = call(["wait", a], 3).result;
      assert.equal(waiting.reason, "question");
      assert.deepEqual(waiting.questions, current.questions);
      assert.match(text("wait", a).stderr, /Railway.*rail/);
      const followed = text(a);
      assert.equal(followed.status, 0);
      assert.equal(followed.stdout, "");
      assert.ok(followed.stderr.includes(q));
      assert.ok(
        followed.stderr.includes(
          `state ${a} --questions --data-dir '${dataDir}'`,
        ),
      );
      assert.equal(current.questions[0].draft, undefined);
      assert.equal(current.executions, undefined);
      assert.equal(current.recordedQuestions, undefined);
      assert.equal(
        call(["state", a]).result.snapshot.state.questions[0].draft.value,
        "bad-choice",
      );
      const brief = text("state", a).stdout;
      assert.ok(brief.includes(`answer ${q} --data-dir '${dataDir}'`));
      assert.match(brief, /已推迟.*Choose\?/);
      assert.doesNotMatch(brief, /bad-choice/);
      assert.match(text("state", a, "--questions").stdout, /Railway.*rail/);
      const pending = text("result", a);
      assert.equal(pending.status, 3);
      assert.ok(pending.stderr.includes(`state ${a} --data-dir '${dataDir}'`));
      assert.deepEqual(call(["result", a, "--value"], 3).result, {
        status: "not-ready",
      });
      assert.match(text("cancel", a).stdout, /已请求取消/);
      assert.equal(outcome(a, 1).status.reason, "cancelled");
      assert.match(text("result", a).stderr, /已取消/);
      assert.match(text("cancel", a).stdout, /已结束/);
      call(["answer", q2, "rail"]);
      const complete = call(["wait", b]).result;
      assert.deepEqual(complete, {
        status: "ready",
        reason: "completed",
        outcome: outcome(b),
      });
      assert.equal(
        call(["state", b, "--questions"]).result.snapshot.state.questions
          .length,
        0,
      );
      assert.match(
        text("state", b).stdout,
        /已完成.*操作 main[\s\S]+构建 ID +[\da-f]{64}\n查看结果/,
      );
      assert.deepEqual(
        call([
          "runs",
          "--status",
          "ended",
          "--phase",
          "finished",
        ]).result.entries.map((r) => r.runId),
        [b, a],
      );
      assert.deepEqual(call(["runs", "--loom", "absent"]).result.entries, []);
    },
  );

  await t.test(
    "business value, file receipts and output checks stay distinct",
    (t) => {
      const { dataDir, call, submit, outcome } = instance(t, "outcomes");
      const text = (...args) => raw([...args, "--data-dir", dataDir]);
      const loom = built(
        author,
        "receipt-check",
        "code",
        `export default {
      kind:"code",async fn(input,c){
        await c.fs.write({path:"receipt.txt",content:"delivered",overwrite:true,deliver:true});
        if(input.prompt==="fail") throw new Error("Failed after writing");
        if(input.prompt==="report") return {
          format:"intloom.loom-outcome/v1",summary:"Report ready",items:[{label:"Score",text:"3"}],data:"private-data",
        };
        return JSON.parse(input.prompt);
      }
    };`,
        { output: { delivery: { type: "file", path: "receipt.txt" } } },
      );
      const id = submit(loom, "--prompt", "report");
      const full = outcome(id);
      const file = full.files[0].path;
      assert.equal(readFileSync(file, "utf8"), "delivered");
      const brief = text("result", id).stdout;
      assert.match(brief, /Report ready\nScore {2}3/);
      assert.doesNotMatch(brief, /private-data/);
      assert.ok(brief.includes(file));
      assert.match(
        text("result", id, "--outputs").stdout,
        /delivery.*receipt.txt/,
      );
      for (const key of ["value", "files", "outputs"]) {
        const { result } = call(["result", id, `--${key}`]);
        assert.deepEqual(result, {
          status: "ready",
          outcome: { runId: id, status: full.status, [key]: full[key] },
        });
      }
      assert.equal(
        call(["result", id, "--locate", file]).result.status,
        "available",
      );
      assert.match(text("result", id, "--locate", file).stdout, /当前可读/);
      renameSync(file, `${file}.moved`);
      assert.equal(
        call(["result", id, "--locate", file], 1).result.status,
        "unavailable",
      );
      assert.equal(
        call(["result", id, "--locate", `${file}.moved`], 1).result.status,
        "not-recorded",
      );
      assert.deepEqual(
        call(["result", id, "--files"]).result.outcome.files,
        full.files,
      );
      assert.deepEqual(call(["history", id, "--failures"]).result.entries, []);
      for (const value of [0, false, null, ""]) {
        const run = submit(loom, "--prompt", JSON.stringify(value));
        outcome(run);
        assert.equal(
          call(["result", run, "--value"]).result.outcome.value,
          value,
        );
        assert.ok(
          text("result", run).stdout.includes(`\n${JSON.stringify(value)}\n`),
        );
      }
      const fail = submit(loom, "--prompt", "fail");
      const failed = outcome(fail, 1);
      const result = text("result", fail);
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes(failed.files[0].path));
      assert.match(result.stderr, /Failed after writing/);
      assert.deepEqual(
        call(["result", fail, "--files"], 1).result.outcome.error,
        failed.error,
      );
    },
  );

  await t.test(
    "failure is still discoverable after a same-ID continuation",
    (t) => {
      const { dataDir, call, submit, outcome } = instance(t, "workflow");
      const text = (...args) => raw([...args, "--data-dir", dataDir]);
      const workflow = built(
        author,
        "repeat-step",
        "workflow",
        `
      import {existsSync} from "node:fs";
      import {workflow,loomInputSchema,code} from "@intloom/loom-sdk";
      import {z} from "@intloom/loom-sdk/zod";
      export default workflow({inputSchema:loomInputSchema,outputSchema:z.string()})
        .step("format",code({async fn(_,c){
        const count=(await c.storage.get("count")??0)+1;
        await c.storage.set("count",count);
        return count;
      }}),{output:{transform(value){
        if(!existsSync("ready"))throw new Error("Formatting failed");
        return "formatted";
      }}}).build();`,
      );
      const id = submit(
        workflow,
        "--prompt",
        "sensitive-input",
        "--work-dir",
        installation.runtime,
      );
      assert.equal(outcome(id, 1).error.cause.message, "Formatting failed");
      writeFileSync(join(installation.runtime, "ready"), "yes");
      assert.ok(text("resume", id).stdout.includes(`state ${id}`));
      assert.equal(outcome(id).value, "formatted");
      const all = call(["history", id]).result.entries;
      const failures = call(["history", id, "--failures"]).result.entries;
      assert.deepEqual(
        failures,
        all.filter((e) => e.status === "failed"),
      );
      const failed = failures.find(
        (e) => e.boundary === "step.output.transform",
      );
      assert.ok(failed);
      assert.ok(
        text("history", id, "--failures").stdout.includes(
          `--entry ${failed.historyId}`,
        ),
      );
      assert.match(
        text("history", id, "--entry", String(failed.historyId)).stdout,
        /Formatting failed/,
      );
      const execution = all.find((e) => e.type === "execution").executionId;
      assert.match(
        text("history", id, "--execution", execution).stdout,
        /返回 {2}1/,
      );
      assert.doesNotMatch(text("history", id).stdout, /sensitive-input/);
    },
  );
});
