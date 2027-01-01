// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: Runs independently against packaged CLI archives.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { once } from "node:events";
import { createServer } from "node:http";
import { basename, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { built, consumer, readJson } from "./fixtures/command/consumer.mjs";
import { toolbox, writeToolbox } from "./fixtures/toolbox.mjs";

test("installed run and answer inputs", async (t) => {
  const installation = consumer(t);
  await t.test(
    "run --source uses the current build, respects bindings and shares wait receipts",
    (t) => {
      const { author, json, scratch } = installation;
      const { call } = installation.instance(t, "source");
      const source = join(author, "batches");
      const project = join(scratch, "existing project");
      mkdirSync(project);
      json(["loom", "init", source, "--usage", "project", "--json"]);
      const path = join(source, "main.ts");
      writeFileSync(
        path,
        `import {code,workflow,loomInputSchema} from "@intloom/loom-sdk";
      import {z} from "@intloom/loom-sdk/zod";
      const calculate=workflow({inputSchema:z.number(),outputSchema:z.number()})
        .step("double",code({fn:(n:number)=>n*2})).build();
      export default workflow({inputSchema:loomInputSchema,outputSchema:z.array(z.number())})
        .map("load",()=>[1,2,3])
        .forEach("rows",f=>f.step("calculate",calculate),{label:"Batches"})
        .build();`,
      );
      const inspect = ["loom", "inspect", source, "--entry", "main"];
      const preview = json([...inspect, "--json"]);
      assert.equal(preview.result.passed, true);
      assert.equal(
        preview.result.entries.main.definition.steps[1].steps[0].kind,
        "workflow",
      );
      assert.match(installation.raw(inspect).stdout, /rows\.calculate\.double/);
      assert.equal(existsSync(join(source, "dist")), false);
      const args = ["run", "--source", source, "--project", project];
      const config = join(project, "intloom.json");
      call(args, 1);
      assert.equal(existsSync(config), false);
      call(["init", project]);
      call(args, 2);
      assert.deepEqual(readJson(config).looms, {});
      call(["project", "add", join(source, "dist"), "--project", project]);
      const original = readFileSync(config, "utf8");
      const response = call(args);
      assert.equal(response.command, "run");
      assert.equal(response.result.outcome.entryId, "main");
      assert.equal(response.result.outcome.runId, response.runId);
      assert.deepEqual(response.result, call(["wait", response.runId]).result);
      assert.deepEqual(response.result.outcome.value, [2, 4, 6]);
      const last = call([
        "state",
        response.runId,
      ]).result.snapshot.state.executions.at(-1);
      assert.deepEqual(last.stepPath, [
        { kind: "loop", name: "rows", index: 2 },
        { kind: "workflow", name: "calculate" },
        { kind: "step", name: "double" },
      ]);
      writeFileSync(path, "invalid syntax");
      const failed = call(args, 1);
      assert.equal(failed.result.built, false);
      assert.equal(failed.runId, undefined);
      assert.equal(failed.sourceDir, source);
      assert.equal(failed.previousBuild, true);
      assert.deepEqual(failed, {
        ...json(["loom", "build", source, "--json"], 1),
        command: "run",
      });
      const text = installation.raw(args);
      assert.equal(text.status, 1);
      assert.match(text.stderr, /dist.*上次/);
      assert.match(text.stderr, /main.ts:1:\d+ +TS/);
      assert.equal(readFileSync(config, "utf8"), original);
      assert.equal(
        call(["runs", "--project", project]).result.entries.length,
        1,
      );
      assert.deepEqual(call(["runs", "--project", author]).result.entries, []);
      const other = join(author, "plain");
      json(["loom", "init", other, "--json"]);
      assert.match(
        JSON.stringify(call(["run", "--source", other], 1)),
        /not implemented/,
      );
      writeFileSync(
        join(other, "main.ts"),
        `import {ask,workflow,loomInputSchema} from "@intloom/loom-sdk";
      import {z} from "@intloom/loom-sdk/zod";
      export default workflow({inputSchema:loomInputSchema,outputSchema:z.boolean()})
        .step("ok",ask({mode:"confirm",question:"OK?"}),{output:answer=>answer.value}).build();`,
      );
      const pending = call(["run", "--source", other], 3);
      assert.equal(pending.result.entryId, "main");
      assert.equal(pending.result.reason, "question");
      assert.deepEqual(pending.result, call(["wait", pending.runId], 3).result);
      assert.equal(
        call(["runs", "--project", project]).result.entries.length,
        1,
      );
      call(["cancel", pending.runId]);
    },
  );
  const down = "\x1b[B";
  const up = "\x1b[A";
  function probe(args, answers, terminal) {
    return JSON.parse(
      execFileSync(
        "python3",
        [
          "-I",
          fileURLToPath(
            new URL("./fixtures/command/prompt_probe.py", import.meta.url),
          ),
          JSON.stringify(answers),
          installation.cli,
          ...args,
        ],
        {
          cwd: installation.runtime,
          env: { ...installation.env, ...terminal },
          encoding: "utf8",
          timeout: 15_000,
        },
      ),
    );
  }
  function tty(args, answers = [], term = "xterm-256color") {
    const result = probe(args, answers, { TERM: term, NO_COLOR: "1" });
    // Clack uses cursor controls for redrawing even without color.
    assert.doesNotMatch(result.stderr + result.stdout, /\[[\d;]+m/);
    const titles = result.stderr.match(/┌ +Intloom +\/ +\w+/g) ?? [];
    assert.deepEqual(
      titles,
      answers.length ? [`┌  Intloom  /  ${args[0]}`] : [],
    );
    assert.doesNotMatch(result.stdout, /┌ +Intloom/);
    assert.equal(
      result.stderr.includes("\x1b[?25h"),
      answers.length > 0,
      result.stderr,
    );
    assert.ok(!result.stdout.includes("\x1b[?25l"));
    return result;
  }
  function submitted(result) {
    assert.equal(result.code ?? result.status, 0, result.stderr);
    const id = result.stdout.match(/state ([\da-f-]{36})/)?.[1];
    assert.ok(id, result.stdout);
    return id;
  }
  const echo = (name, schema) =>
    built(
      installation.author,
      name,
      "code",
      `
    import { z } from 'zod';
    export const inputSchema=${schema};
    export default {kind:"code", fn:input=>input};
  `,
      { inputSchema: { module: "main.js", export: "inputSchema" } },
    );
  const form = echo(
    "form",
    'z.strictObject({ name:z.string(), count:z.number().int(), paid:z.boolean(), kind:z.enum(["basic","full"]) })',
  );
  const source = echo(
    "source",
    "z.union([z.strictObject({prompt:z.string()}),z.strictObject({files:z.tuple([z.string()])})])",
  );
  const asking = built(
    installation.author,
    "prompt-test",
    "code",
    `
    export default {kind:"code",fn({prompt:mode},c){
      if (mode === "restricted") return c.user.ask({
        question:"Choose?",mode:"single", options:[
          {label:"Rail", value:"rail"}, {label:"Walk", value:"deferred"}
        ]
      });
      return c.user.ask({
        question:"Choose?", context:"A trip", mode, allowSkip:true, allowDefer:true,
        ...(["single","multiple"].includes(mode) && {allowCustom:true,options:[
          {label:"Rail", value:"rail"}, {label:"Walk", value:"walk"}
        ]})
      });
    }};
  `,
  );
  await t.test(
    "one foreground Run handles correction, a second question and delivery",
    (t) => {
      const { call, dataDir, question, outcome } = installation.instance(
        t,
        "foreground with spaces",
      );
      const review = built(
        installation.author,
        "review-brief",
        "workflow",
        `import { ask, code, workflow, loomInputSchema } from "@intloom/loom-sdk";
        import { z } from "zod";
        export default workflow({inputSchema:loomInputSchema, outputSchema:z.string()})
          .step("name",ask({mode:"text",question:"Name?",schema:z.string().min(2),allowDefer:true}),
            {label:"Check name"})
          .step("confirm",ask({mode:"confirm",question:"Save report?"}),{label:"Confirm report"})
          .step("save",code({async fn(name,c) {
            if(!name) return "No report requested";
            await c.fs.write({path:"report.txt",content:name,deliver:true});
            return "Report ready for "+name;
          }}),{label:"Write report",input:(answer,step)=>answer.value ? step.steps.name.value : ""})
          .build();`,
      );
      const work = installation.runtime;
      const run = ["run", review, "--work-dir", work, "--data-dir", dataDir];
      const done = tty(run, ["x", "Ada", []]);
      assert.equal(done.code, 0, done.stderr);
      assert.match(done.stdout, /^▰ +Report ready for Ada/);
      assert.ok(done.stdout.includes(join(work, "report.txt")));
      assert.equal(readFileSync(join(work, "report.txt"), "utf8"), "Ada");
      assert.equal(done.stderr.split("Check name").length, 2);
      assert.match(
        done.stderr,
        /Name\?[\s\S]+Name\?[\s\S]+Confirm report[\s\S]+Save report\?/,
      );
      assert.equal(call(["runs"]).result.entries.length, 1);

      const deferred = tty(run, ["/defer"]);
      assert.equal(deferred.code, 3, deferred.stderr);
      const deferredId = call(["runs"]).result.entries[0].runId;
      const id = question(deferredId);
      assert.ok(
        deferred.stderr.includes(`answer ${id} --data-dir '${dataDir}'`),
      );
      assert.ok(deferred.stderr.includes(`wait ${deferredId}`));
      const waiting = tty(["wait", deferredId, "--data-dir", dataDir]);
      assert.equal(waiting.code, 3);
      call(["answer", id, "--text", "Lin"]);
      call(["answer", question(deferredId), "--no"]);
      assert.equal(outcome(deferredId).value, "No report requested");

      const interrupted = tty(run, [null]);
      assert.equal(interrupted.code, 130);
      const open = call(["runs", "--status", "open"]).result.entries;
      assert.equal(open.length, 1);
      const { runId } = open[0];
      assert.match(interrupted.stderr, /费用/);
      assert.ok(interrupted.stderr.includes(`state ${runId}`));
      assert.ok(
        interrupted.stderr.includes(`cancel ${runId} --data-dir '${dataDir}'`),
      );
      assert.doesNotMatch(interrupted.stderr, /intloom receipt /);
      assert.ok(question(runId));
      call(["cancel", runId]);
      assert.equal(outcome(runId, 1).status.reason, "cancelled");
    },
  );
  await t.test(
    "build and select entries from an existing project repository, then resume the pinned build",
    async (t) => {
      const { author, scratch, raw, json } = installation;
      const { call, dataDir } = installation.instance(t, "named");
      const cwd = join(author, "notes");
      const project = join(scratch, "playground");
      const scoped = ["--project", project];
      mkdirSync(project);
      mkdirSync(cwd);
      mkdirSync(join(cwd, ".git"));
      writeFileSync(join(cwd, "LICENSE"), "existing license");
      writeFileSync(join(cwd, "README.md"), "existing readme");
      const init = json(
        ["loom", "init", "--name", toolbox, "--usage", "project", "--json"],
        0,
        { cwd },
      );
      assert.deepEqual(init.result, { name: toolbox, usage: "project" });
      assert.equal(
        readFileSync(join(cwd, "README.md"), "utf8"),
        "existing readme",
      );
      assert.equal(
        readFileSync(join(cwd, "LICENSE"), "utf8"),
        "existing license",
      );
      assert.equal(existsSync(join(cwd, "node_modules")), false);
      assert.match(
        readFileSync(join(cwd, "loom.yaml"), "utf8"),
        /usage: project/,
      );
      assert.match(
        json(["loom", "init", ".", "--json"], 1, { cwd }).error.message,
        /main.ts/,
      );
      writeToolbox(cwd);
      const build = () =>
        json(["loom", "build", "--json"], 0, { cwd }).result.manifest.artifact
          .buildId;
      const first = build();
      const ids = ["read", "save", "query", "approve"];
      const info = call(["loom", "info", "./dist"], 0, { cwd }).result;
      assert.equal(info.usage, "project");
      assert.equal(info.store, undefined);
      assert.equal(info.loom.buildId, first);
      assert.deepEqual(info.requiredPurposes, ["reasoning"]);
      assert.deepEqual(
        info.entries.map((item) => item.requiredPurposes),
        [[], [], ["reasoning"], []],
      );
      assert.deepEqual(
        info.entries.map((item) => item.entryId),
        ids,
      );
      assert.equal(info.input, undefined);
      assert.equal(info.entries[1].output.note.path, "note.md");
      assert.equal(
        call(["loom", "info", "./dist", "--entry", "save", "--inputs"], 0, {
          cwd,
        }).result.input.display.fields.note.label,
        "New note",
      );
      const english = raw(["loom", "info", "./dist", "--data-dir", dataDir], {
        cwd,
        env: { INTLOOM_CLI_LANG: "en" },
      });
      assert.match(
        english.stdout,
        /Save note \(save\)[\s\S]+reasoning[\s\S]+Static preview/,
      );
      assert.equal(existsSync(join(project, "intloom.json")), false);
      const direct = ["run", "./dist", "--entry", "read"];
      const rejected = call(direct, 1, { cwd });
      assert.equal(rejected.error.details.reason, "project-required");
      assert.match(rejected.error.message, /project selection/);
      const chinese = raw([...direct, "--data-dir", dataDir], { cwd });
      assert.equal(chinese.status, 1);
      assert.match(chinese.stderr, /项目专用 Loom.*project add.*--project DIR/);
      assert.doesNotMatch(chinese.stderr, /project selection/);
      for (const option of [
        ["--effort", "high"],
        ["--step-effort", "noSuchStep=high"],
      ]) {
        const preview = [
          "loom",
          "info",
          "./dist",
          "--entry",
          "read",
          ...option,
        ];
        assert.equal(
          call(preview, 1, { cwd }).error.details.reason,
          "project-effort-required",
        );
        assert.match(
          raw([...preview, "--data-dir", dataDir], { cwd }).stderr,
          /静态预览.*推理强度.*--project DIR/,
        );
      }
      call(["init", project]);
      const added = call(["project", "add", "./dist", ...scoped], 0, {
        cwd,
      }).result;
      const reference = "file:../author/notes/dist";
      assert.equal(added.config.looms[toolbox], reference);
      assert.equal(added.loom.source, "project-file");
      assert.equal(added.loom.directory, join(cwd, "dist"));
      assert.equal(
        call(["project", "add", toolbox, ...scoped]).result.config.looms[
          toolbox
        ],
        reference,
      );
      const status = ["project", "status", ...scoped];
      const [partial] = call(status, 1).result.looms;
      assert.equal(partial.readiness, "partial");
      assert.equal(partial.ready, false);
      assert.deepEqual(partial.info.missingPurposes, ["reasoning"]);
      assert.deepEqual(
        partial.info.entries.map(({ entryId, ready, missingPurposes }) => [
          entryId,
          ready,
          missingPurposes,
        ]),
        [
          ["read", true, []],
          ["save", true, []],
          ["query", false, ["reasoning"]],
          ["approve", true, []],
        ],
      );
      assert.equal(
        partial.info.entries[2].effortPlan[0].issue,
        "missing_model",
      );
      const summary = raw([...status, "--data-dir", dataDir]);
      assert.equal(summary.status, 1);
      assert.match(
        summary.stderr,
        /部分可用[\s\S]+read +可用[\s\S]+query +不可用/,
      );
      const preview = raw([
        "loom",
        "info",
        toolbox,
        ...scoped,
        "--data-dir",
        dataDir,
      ]);
      assert.ok(
        preview.stdout.includes(`loom info ${toolbox} --entry ID --project`),
      );
      const run = ["run", "--package", toolbox, "--detach", ...scoped];
      for (const [args, reason] of [
        [run, "entry-required"],
        [[...run, "--entry", "unknown"], "unknown-entry"],
        [
          ["loom", "info", toolbox, ...scoped, "--entry", "missing"],
          "unknown-entry",
        ],
      ]) {
        const error = call(args, 2).error;
        assert.equal(error.code, "USAGE_ERROR");
        assert.deepEqual(error.details, { reason, entries: ids });
      }
      const pipe = raw([...run, "--data-dir", dataDir, "--input-file", "-"], {
        input: "{}",
      });
      assert.equal(pipe.status, 2);
      assert.match(pipe.stderr, /--entry ID.*read.*save.*query.*approve/);
      assert.match(
        call([...run, "--entry", "query", "--prompt", "Review"], 1).error
          .message,
        /Missing model configuration: reasoning/,
      );
      assert.deepEqual(call(["runs"]).result.entries, []);

      const server = createServer();
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      t.after(() => server.close());
      const type = "openai_compatible";
      call([
        "provider",
        "add",
        type,
        "--id",
        "test",
        "--base-url",
        `http://127.0.0.1:${server.address().port}/v1`,
        "--protocol",
        "responses",
        "--auth-method",
        "none",
        "--model",
        "test-model",
      ]);
      const launches = [...run, "--data-dir", dataDir];
      assert.equal(tty(launches, [null]).code, 130);
      assert.deepEqual(call(["runs"]).result.entries, []);
      const selected = tty(launches, [[down], "coffee"]);
      const savedId = submitted(selected);
      assert.match(selected.stderr, /Save note.*save[\s\S]+New note/);
      const wait = (id) => call(["wait", id, "--timeout", "20"]).result.outcome;
      const saved = wait(savedId);
      assert.deepEqual(saved.value, ["save", "coffee"]);
      assert.equal(saved.outputs.status, "ready");
      assert.equal(saved.files[0].path, join(project, "note.md"));
      const submit = (id, ...args) => {
        const result = call([...run, "--entry", id, ...args]);
        assert.equal(result.entryId, id);
        return result.runId;
      };
      assert.deepEqual(wait(submit("read")).value, [
        "read",
        { note: "coffee" },
        1,
      ]);
      call(["config", "model", "reasoning", type, "test", "test-model"]);
      const [ready] = call(status).result.looms;
      assert.equal(ready.readiness, "ready");
      assert.ok(ready.info.entries.every((entry) => entry.ready));
      const query = submit("query", "--prompt", "Review");
      const [request, response] = await once(server, "request", {
        signal: AbortSignal.timeout(15000),
      });
      let body = "";
      for await (const chunk of request) body += chunk;
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          model: "test-model",
          status: "completed",
          output: [
            {
              type: "message",
              content: [{ type: "output_text", text: "Reviewed" }],
            },
          ],
        }),
      );
      assert.match(body, /Selected query/);
      assert.equal(wait(query).value, "Reviewed");
      const approval = submit("approve");
      const pending = call(["wait", approval], 3).result;
      assert.equal(pending.reason, "question");
      assert.equal(pending.entryId, "approve");
      const question = pending.questions[0].questionId;
      call(["kernel", "stop"]);
      writeToolbox(cwd, 2);
      const second = build();
      assert.notEqual(second, first);
      const next = wait(submit("read"));
      assert.deepEqual(next.value, ["read", { note: "coffee" }, 2]);
      assert.equal(next.buildId, second);
      assert.deepEqual(
        call(["runs", "--loom", toolbox, "--entry", "save"]).result.entries.map(
          (row) => row.runId,
        ),
        [savedId],
      );
      assert.equal(
        call(["state", savedId]).result.snapshot.state.entryName,
        "Save note",
      );
      const created = call(["history", savedId]).result.entries[0];
      assert.equal(created.entryId, "save");
      assert.equal(
        call(["history", savedId, "--entry", String(created.historyId)]).result
          .entry.data.entryId,
        "save",
      );
      appendFileSync(
        join(cwd, "loom.yaml"),
        'migrations:\n  "0.1.0": ./store.ts\n',
      );
      writeFileSync(
        join(cwd, "store.ts"),
        `import {migration} from "@intloom/loom-sdk";
export default migration({up(){throw Error("Preview must not migrate the Store")}});`,
      );
      build();
      const [blocked] = call(status, 1).result.looms;
      assert.equal(blocked.info.store.status, "migration-required");
      assert.equal(blocked.readiness, "unavailable");
      assert.ok(blocked.info.entries.every((entry) => !entry.ready));
      assert.equal(
        call([...run, "--entry", "read"], 1).error.details.reason,
        "migration-required",
      );
      renameSync(join(cwd, "dist"), join(cwd, "moved"));
      const [missing] = call(status, 1).result.looms;
      assert.equal(missing.ready, false);
      assert.equal(missing.readiness, "unavailable");
      assert.equal(
        call([...run, "--entry", "read"], 1).error.details.source,
        "project-file",
      );
      assert.equal(call(["answer", question, "ada"]).result.status, "accepted");
      const previous = wait(approval);
      assert.equal(previous.buildId, first);
      assert.deepEqual(previous.value, ["approve", "ADA", 1]);
      assert.equal(
        readJson(join(project, "intloom.json")).looms[toolbox],
        reference,
      );
      call(["project", "remove", toolbox, ...scoped]);
      assert.deepEqual(readJson(join(project, "intloom.json")).looms, {});
      assert.equal(readFileSync(join(project, "note.md"), "utf8"), "coffee");
      for (const file of ["package.json", "node_modules", "package-lock.json"])
        assert.equal(existsSync(join(project, file)), false);
    },
  );
  await t.test(
    "a declared default selects the right input and operation in scripts and terminals",
    (t) => {
      const { author, scratch, json, raw } = installation;
      const { call, dataDir, outcome } = installation.instance(
        t,
        "default-entry",
      );
      const cwd = join(author, "default-notes");
      const project = join(scratch, "default-project");
      const scoped = ["--project", project];
      mkdirSync(project);
      json([
        "loom",
        "init",
        cwd,
        "--name",
        toolbox,
        "--usage",
        "project",
        "--json",
      ]);
      writeToolbox(cwd);
      appendFileSync(join(cwd, "loom.yaml"), "defaultEntry: save\n");
      const inspect = json(["loom", "inspect", "--json"], 0, { cwd }).result;
      assert.equal(inspect.defaultEntry, "save");
      const ids = ["read", "save", "query", "approve"];
      assert.deepEqual(Object.keys(inspect.entries), ids);
      json(["loom", "build", "--json"], 0, { cwd });
      const inputs = call(["loom", "info", "./dist", "--inputs"], 0, {
        cwd,
      }).result;
      assert.equal(inputs.defaultEntry, "save");
      assert.deepEqual(
        inputs.entries.map((entry) => entry.entryId),
        ids,
      );
      const english = raw(["loom", "info", "./dist", "--data-dir", dataDir], {
        cwd,
        env: { INTLOOM_CLI_LANG: "en" },
      });
      assert.match(english.stdout, /Save note \(save\).*\[Default\]/);
      call(["project", "init", project]);
      call(["project", "add", "./dist", ...scoped], 0, { cwd });
      const [partial] = call(["project", "status", ...scoped], 1).result.looms;
      assert.equal(partial.info.defaultEntry, "save");
      assert.equal(partial.readiness, "partial");
      assert.deepEqual(partial.info.missingPurposes, ["reasoning"]);
      const preview = raw([
        "loom",
        "info",
        toolbox,
        ...scoped,
        "--data-dir",
        dataDir,
      ]);
      assert.ok(
        preview.stdout.includes(`loom info ${toolbox} --entry save --project`),
      );
      const run = ["run", "--package", toolbox, ...scoped];
      const invalid = call([...run, "--entry", "missing"], 2);
      assert.equal(invalid.error.details.reason, "unknown-entry");
      assert.deepEqual(call(["runs"]).result.entries, []);
      const saved = call([...run, "--input-file", "-"], 0, {
        input: JSON.stringify({ note: "coffee" }),
      });
      assert.equal(saved.result.outcome.entryId, "save");
      assert.deepEqual(saved.result.outcome.value, ["save", "coffee"]);
      const receipt = call([...run, "--entry", "read", "--detach"]);
      assert.equal(receipt.entryId, "read");
      assert.deepEqual(outcome(receipt.runId).value, [
        "read",
        { note: "coffee" },
        1,
      ]);
      const note = join(project, "note.md");
      assert.equal(readFileSync(note, "utf8"), "coffee");
      renameSync(note, join(project, "coffee.md"));
      const prompted = tty(
        [...run, "--detach", "--data-dir", dataDir],
        ["tea"],
      );
      assert.match(prompted.stderr, /New note/);
      assert.deepEqual(outcome(submitted(prompted)).value, ["save", "tea"]);
      assert.equal(readFileSync(note, "utf8"), "tea");
    },
  );
  await t.test(
    "project status checks saved reasoning effort for every operation before submission",
    (t) => {
      const { author, scratch, raw, json } = installation;
      const { call, dataDir } = installation.instance(t, "effort");
      const source = join(author, "reviews");
      const project = join(scratch, "reviews");
      const scoped = ["--project", project];
      const status = ["project", "status", ...scoped];
      mkdirSync(project);
      call(["project", "init", project]);
      json(["loom", "init", source, "--usage", "project", "--json"]);
      writeFileSync(
        join(source, "loom.yaml"),
        `loomProtocol: "0.8"
name: Reviews
usage: project
entries:
  review: ./main.ts#review
  repair: ./main.ts#repair
`,
      );
      writeFileSync(
        join(source, "main.ts"),
        `
import {agent} from "@intloom/loom-sdk";
export const review = agent({instructions:"Review",modelPurpose:"reasoning"});
export const repair = agent({instructions:"Repair",modelPurpose:"coding"});
`,
      );
      json(["loom", "build", source, "--json"]);
      call(["project", "add", join(source, "dist"), ...scoped]);
      const path = join(project, "intloom.json");
      const model = (reasoningEffort) => ({
        type: "openai_compatible",
        instance: "team",
        model: "test",
        options: { reasoningEffort },
      });
      const config = {
        ...readJson(path),
        providers: {
          openai_compatible: {
            team: {
              baseUrl: "http://127.0.0.1:1/v1",
              protocol: "responses",
              authMethod: "none",
              models: {
                test: { parameters: { reasoningEffort: { choices: ["low"] } } },
              },
            },
          },
        },
        models: { reasoning: model("high"), coding: model("high") },
      };
      writeFileSync(path, JSON.stringify(config));
      const [blocked] = call(status, 1).result.looms;
      assert.equal(blocked.ready, false);
      assert.equal(blocked.readiness, "unavailable");
      assert.deepEqual(blocked.info.missingPurposes, []);
      assert.equal(blocked.info.entries.length, 2);
      for (const entry of blocked.info.entries) {
        assert.equal(entry.ready, false);
        assert.equal(entry.effortPlan[0].issue, "unsupported_effort");
        const selection = ["reviews", ...scoped, "--entry", entry.entryId];
        const info = ["loom", "info", ...selection];
        assert.deepEqual(call(info).result.effortPlan, entry.effortPlan);
        assert.equal(
          call([...info, "--effort", "low"]).result.effortPlan[0].issue,
          undefined,
        );
        const rejected = call(["run", "--package", ...selection], 1);
        assert.equal(
          rejected.error.details.invalid[0].issue,
          "unsupported_effort",
        );
      }
      assert.deepEqual(call(["runs"]).result.entries, []);
      const text = raw([...status, "--data-dir", dataDir]);
      assert.match(
        text.stderr,
        /review +不可用[\s\S]+reasoning +不支持所选强度 +high/,
      );
      config.models.coding = model("low");
      writeFileSync(path, JSON.stringify(config));
      const [partial] = call(status, 1).result.looms;
      assert.equal(partial.readiness, "partial");
      assert.deepEqual(
        partial.info.entries.map((item) => item.ready),
        [false, true],
      );
      config.models.reasoning = model("low");
      writeFileSync(path, JSON.stringify(config));
      assert.equal(call(status).result.looms[0].readiness, "ready");
    },
  );
  await t.test(
    "project path review defaults to declining and only enables on confirmation",
    (t) => {
      const { call, dataDir } = installation.instance(t, "path-review");
      const name = "review-paths";
      built(
        installation.author,
        name,
        "code",
        'export default {kind:"code",fn:()=>42}',
        {
          usage: "project",
          fileOperations: [{ action: "write", path: "notes.md", kind: "file" }],
        },
      );
      call(["kernel", "start", "--global-modules-dir", installation.author]);
      const project = join(installation.scratch, "notes");
      mkdirSync(project);
      const file = join(project, "notes.md");
      writeFileSync(file, "existing notes");
      call(["init", project]);
      const add = [
        "project",
        "add",
        name,
        "--project",
        project,
        "--data-dir",
        dataDir,
      ];
      const declined = tty(add, [[]]);
      assert.match(declined.stderr, /write +file +notes\.md/);
      assert.equal(declined.code, 130);
      const list = () =>
        call(["project", "list", "--project", project]).result.looms;
      assert.deepEqual(list(), []);
      const confirmed = tty(add, [[down]]);
      assert.equal(confirmed.code, 0, confirmed.stderr);
      assert.equal(list()[0].range, "1.0.0");
      const config = join(project, "intloom.json");
      const unconfirmed = readJson(config);
      delete unconfirmed.approvedFileOperations;
      writeFileSync(config, JSON.stringify(unconfirmed));
      const [blocked] = call(["project", "status", "--project", project], 1)
        .result.looms;
      assert.deepEqual(blocked.info.existingPaths, ["notes.md"]);
      assert.equal(blocked.readiness, "unavailable");
      assert.equal(blocked.info.entries[0].ready, false);
      assert.equal(readFileSync(file, "utf8"), "existing notes");
      assert.deepEqual(call(["runs"]).result.entries, []);
    },
  );
  await t.test("usage errors are handled before service acquisition", (t) => {
    const { call } = installation.instance(t, "invalid");
    for (const args of [
      ["run", form, "--field", "invalid"],
      ["run", form, "--field", "name=1", "--field", "name=2"],
      ["run", form, "--prompt", "test", "--field", "prompt=other"],
      ["run", form, "--field", "name=1", "--input-file", "-"],
      ["run", form, "--prompt", "test", "--input", "{}"],
      ["run", form, "--request-id", "11111111-1111-1111-1111-111111111111"],
      ["answer", randomUUID()],
      ["answer", randomUUID(), "--yes", "--no"],
      ["answer", randomUUID(), "--text", "kept-private", "--skip"],
      ["answer", randomUUID(), "--choice", "kept-private", "old"],
    ]) {
      const error = call(args, 2).error;
      assert.equal(error.code, "USAGE_ERROR");
      assert.doesNotMatch(JSON.stringify(error), /kept-private/);
    }
    assert.equal(call(["kernel", "status"]).result.status, "stopped");
  });
  await t.test(
    "short fields preserve types, paths and whole input semantics",
    (t) => {
      const { submit, outcome, call, dataDir } = installation.instance(
        t,
        "typed",
      );
      const preview = installation.raw([
        "loom",
        "info",
        form,
        "--inputs",
        "--data-dir",
        dataDir,
      ]);
      assert.equal(preview.status, 0);
      assert.match(preview.stdout, /--field kind=basic +取值 basic、full/);
      assert.match(preview.stdout, /--field paid=true +取值 true、false/);
      const scalarFiles = echo(
        "scalar-files",
        "z.strictObject({files:z.string()})",
      );
      assert.equal(
        call(["run", scalarFiles, "--file", "not-an-array"], 2).error.code,
        "INPUT_ERROR",
      );
      const typed = submit(
        form,
        "--field",
        "name=00=0",
        "--field",
        "count=0",
        "--field",
        "paid=false",
        "--field",
        "kind=full",
      );
      const expected = { name: "00=0", count: 0, paid: false, kind: "full" };
      assert.deepEqual(outcome(typed).value, expected);
      assert.deepEqual(
        outcome(submit(form, "--input", JSON.stringify(expected))).value,
        expected,
      );
      for (const arg of ["count=1.5", "paid=no", "kind=bad", "unknown=x"]) {
        assert.equal(
          call(["run", form, "--field", arg], 2).error.code,
          "INPUT_ERROR",
        );
      }
      assert.deepEqual(outcome(submit(source, "--prompt", "hello")).value, {
        prompt: "hello",
      });
      const paths = built(
        installation.author,
        "paths",
        "code",
        'export default {kind:"code", fn:input=>input};',
      );
      for (const filename of ["first.txt", "second.txt"])
        writeFileSync(join(installation.runtime, filename), "source");
      const files = [
        join(installation.runtime, "first.txt"),
        join(installation.runtime, "second.txt"),
      ];
      assert.deepEqual(
        outcome(
          submit(
            paths,
            "--file",
            "first.txt",
            "--file",
            "second.txt",
            "--folder",
            ".",
          ),
        ).value,
        { files, folders: [installation.runtime] },
      );
      assert.deepEqual(outcome(submit(source, "--file", "first.txt")).value, {
        files: files.slice(0, 1),
      });
    },
  );
  await t.test(
    "TTY only fills missing fields and cancellation never submits",
    (t) => {
      const { args, call, outcome, dataDir } = installation.instance(
        t,
        "has spaces",
      );
      call(["kernel", "start"]);
      const run = (target, ...options) => [
        "run",
        target,
        "--detach",
        ...options,
        "--data-dir",
        dataDir,
      ];
      const cancelled = tty(run(form), ["Unsubmitted", null]);
      assert.equal(cancelled.code, 130, cancelled.stderr);
      assert.equal(cancelled.stdout, "");
      assert.match(cancelled.stderr, /已取消输入/);
      const interrupted = probe(run(form), [null], {
        TERM: "xterm-256color",
        COLORTERM: "truecolor",
      });
      assert.equal(interrupted.code, 130);
      assert.equal(interrupted.stdout, "");
      assert.equal(interrupted.stderr.split("▰  ").length - 1, 2);
      assert.match(interrupted.stderr, /已取消输入/);
      const dumb = tty(run(form), [], "dumb");
      assert.equal(dumb.code, 2, dumb.stderr);
      assert.ok(!dumb.stderr.includes("\x1b"));
      assert.deepEqual(call(["runs"]).result.entries, []);
      const filled = tty(run(form, "--field", "name=007"), [
        ["x", "\r", "\x7f", "3"],
        down,
        down,
      ]);
      assert.match(filled.stderr, /count 需要整数/);
      assert.equal(filled.stderr.match(/▰ +count/g)?.length, 1);
      const id = submitted(filled);
      assert.match(
        filled.stderr,
        /Intloom[\s\S]*count[\s\S]*paid[\s\S]*basic[\s\S]*full/,
      );
      assert.match(filled.stdout, /^▱ +已受理/);
      assert.doesNotMatch(filled.stdout, /name=|basic|paid/);
      assert.ok(filled.stdout.includes(`--data-dir '${dataDir}'`));
      assert.deepEqual(outcome(id).value, {
        name: "007",
        count: 3,
        paid: false,
        kind: "full",
      });
      const silent = tty(args(["run", form, "--detach"]));
      assert.equal(silent.code, 0, silent.stderr);
      assert.doesNotMatch(silent.stderr, /count|paid/);
      assert.equal(
        outcome(JSON.parse(silent.stdout).runId, 1).error.type,
        "validation",
      );
      const piped = installation.raw(run(form), {
        input: "name\n3\nfalse\nfull\n",
      });
      assert.doesNotMatch(piped.stderr + piped.stdout, /┌ +Intloom|count|paid/);
      assert.equal(outcome(submitted(piped), 1).error.type, "validation");
      for (const term of ["xterm-256color", "dumb"]) {
        const complete = tty(run(source, "--prompt", "quiet"), [], term);
        assert.doesNotMatch(complete.stderr, /选择输入方式/);
        assert.deepEqual(outcome(submitted(complete)).value, {
          prompt: "quiet",
        });
      }
    },
  );
  await t.test(
    "TTY completes relative and absolute paths, including a directory with spaces",
    (t) => {
      const { call, outcome, dataDir } = installation.instance(t, "paths");
      call(["kernel", "start"]);
      const file = join(installation.runtime, "notes.txt");
      writeFileSync(file, "source");
      const tagged = echo(
        "tagged",
        `z.discriminatedUnion("mode", [
          z.strictObject({mode:z.literal("file"),files:z.array(z.string()),value:z.int()}),
          z.strictObject({mode:z.literal("folder"),folders:z.array(z.string()),value:z.string()})
        ])`,
      );
      for (const [mode, path, value] of [
        ["file", "notes.txt", 17],
        ["folder", ".", "17"],
      ]) {
        const reply = tty(
          [
            "run",
            tagged,
            "--detach",
            "--field",
            `mode=${mode}`,
            `--${mode}`,
            path,
            "--data-dir",
            dataDir,
          ],
          ["17"],
        );
        assert.match(reply.stderr, /value/);
        assert.deepEqual(outcome(submitted(reply)).value, {
          mode,
          [`${mode}s`]: [mode === "file" ? file : installation.runtime],
          value,
        });
      }
      for (const prefix of [
        "./note",
        `../${basename(installation.runtime)}/note`,
        join(installation.runtime, "note"),
      ]) {
        const menu = tty(
          ["run", source, "--detach", "--data-dir", dataDir],
          [down, [prefix, "\t"]],
        );
        assert.match(menu.stderr, /prompt[\s\S]*files/);
        assert.match(menu.stderr, /Tab/);
        assert.deepEqual(outcome(submitted(menu)).value, { files: [file] });
      }
      const folders = echo(
        "folders",
        "z.strictObject({folders:z.array(z.string())})",
      );
      mkdirSync(join(installation.runtime, "trip notes"));
      const folder = tty(
        ["run", folders, "--detach", "--data-dir", dataDir],
        [["tri", "\t"]],
      );
      assert.deepEqual(outcome(submitted(folder)).value, {
        folders: [join(installation.runtime, "trip notes")],
      });
    },
  );
  await t.test(
    "explicit answers select stable values and preserve text",
    (t) => {
      const { submit, question, outcome, call } = installation.instance(
        t,
        "answers",
      );
      const rail = { kind: "option", value: "rail" };
      const boat = { kind: "custom", text: "by boat" };
      const file = join(installation.runtime, "text reply.txt");
      const reply = "你好\n/skip\n";
      writeFileSync(file, reply);
      for (const [mode, flags, value] of [
        ["confirm", ["--yes"], true],
        ["confirm", ["--no"], false],
        ["text", ["--text", "/skip"], "/skip"],
        ["text", ["--text-file", file], reply],
        ["text", ["--text-file", "-"], reply],
        ["single", ["--choice", "rail"], rail],
        ["single", ["--custom", "by boat"], boat],
        ["multiple", ["--choice", "rail", "--custom", "by boat"], [rail, boat]],
        [
          "multiple",
          ["--choice", "rail", "--choice", "walk"],
          [rail, { kind: "option", value: "walk" }],
        ],
      ]) {
        const runId = submit(asking, "--prompt", mode);
        const questionId = question(runId);
        const receipt = call(["answer", questionId, ...flags], 0, {
          input: reply,
        });
        assert.deepEqual(receipt, {
          command: "answer",
          runId,
          questionId,
          result: { status: "accepted" },
        });
        assert.deepEqual(outcome(runId).value, { status: "answered", value });
      }
      const id = submit(asking, "--prompt", "text");
      const q = question(id);
      assert.equal(
        call(["answer", q, "--text-file", "-"], 2, {
          input: Buffer.from([255]),
        }).error.code,
        "INPUT_ERROR",
      );
      assert.equal(
        call(["answer", q, "--defer"]).result.question.status,
        "deferred",
      );
      assert.equal(question(id), q);
      call(["answer", q, "--skip"]);
      assert.deepEqual(outcome(id).value, { status: "skipped" });
    },
  );
  await t.test(
    "TTY answers exactly one question and returns to the original Run",
    (t) => {
      const { submit, question, outcome, call, args, dataDir } =
        installation.instance(t, "input");
      const id = submit(asking, "--prompt", "multiple");
      const q = question(id);
      const words = ["answer", q, "--data-dir", dataDir];
      const piped = installation.raw(words, { input: "rail\n" });
      assert.equal(piped.status, 2);
      assert.doesNotMatch(piped.stderr + piped.stdout, /┌ +Intloom/);
      const missing = tty(args(["answer", q]));
      assert.equal(missing.code, 2);
      assert.equal(JSON.parse(missing.stdout).error.code, "USAGE_ERROR");
      assert.equal(tty(words, [null]).code, 130);
      assert.equal(question(id), q);
      const invalid = installation.raw([...words, "--choice", "wrong"]);
      assert.equal(invalid.status, 2);
      assert.ok(invalid.stderr.includes(q));
      assert.doesNotMatch(invalid.stderr, /wrong/);
      // Try empty, then Rail + Skip, then correct the same prompt to Rail + Walk.
      const reply = tty(words, [
        ["\r", " ", down, down, down, " ", "\r", " ", up, up, " "],
      ]);
      assert.equal(reply.code, 0, reply.stderr);
      assert.match(
        reply.stderr,
        /Intloom[\s\S]*Choose\?[\s\S]*A trip[\s\S]*Rail[\s\S]*Walk/,
      );
      assert.match(reply.stderr, /请按空格勾选至少一项/);
      assert.match(reply.stderr, /跳过或推迟需要单独选择/);
      assert.match(reply.stderr, /› .*Walk/);
      assert.match(reply.stdout, /^▰ +答案已接收/);
      assert.ok(reply.stdout.includes(`state ${id}`));
      assert.deepEqual(outcome(id).value.value, [
        { kind: "option", value: "rail" },
        { kind: "option", value: "walk" },
      ]);
      assert.equal(call(["answer", q, "--skip"], 1).result.status, "answered");
      const explicit = submit(asking, "--prompt", "confirm");
      const accepted = tty([
        "answer",
        question(explicit),
        "--yes",
        "--data-dir",
        dataDir,
      ]);
      assert.equal(accepted.code, 0, accepted.stderr);
      assert.match(accepted.stdout, /^▰ +答案已接收/);
      assert.equal(outcome(explicit).value.value, true);
      for (const [mode, answers, value] of [
        ["confirm", [down], false],
        ["text", ["原文"], "原文"],
        ["text", ["//skip"], "/skip"],
        ["single", [down], { kind: "option", value: "walk" }],
        [
          "single",
          [[down, down], "by boat"],
          { kind: "custom", text: "by boat" },
        ],
        [
          "multiple",
          [[" ", down, down, " "], "by boat"],
          [
            { kind: "option", value: "rail" },
            { kind: "custom", text: "by boat" },
          ],
        ],
      ]) {
        const id = submit(asking, "--prompt", mode);
        const reply = tty(
          ["answer", question(id), "--data-dir", dataDir],
          answers,
        );
        assert.equal(reply.code, 0, reply.stderr);
        assert.deepEqual(outcome(id).value, { status: "answered", value });
      }
    },
  );
  await t.test(
    "TTY exposes permitted skip and defer actions without typing commands",
    (t) => {
      const { submit, question, outcome, dataDir } = installation.instance(
        t,
        "actions",
      );
      const restricted = submit(asking, "--prompt", "restricted");
      const picked = tty(
        ["answer", question(restricted), "--data-dir", dataDir],
        [down],
      );
      assert.equal(picked.code, 0, picked.stderr);
      assert.doesNotMatch(picked.stderr, /跳过|推迟|自定义/);
      assert.deepEqual(outcome(restricted).value, {
        status: "answered",
        value: { kind: "option", value: "deferred" },
      });
      for (const [mode, defer, skip] of [
        ["text", ["", down], ["", ""]],
        [
          "multiple",
          [[down, down, down, down, " "]],
          [[down, down, down, " "]],
        ],
      ]) {
        const id = submit(asking, "--prompt", mode);
        const original = question(id);
        const words = ["answer", original, "--data-dir", dataDir];
        const pending = tty(words, defer);
        assert.equal(pending.code, 0, pending.stderr);
        assert.match(pending.stderr, /跳过/);
        assert.match(pending.stderr, /推迟/);
        assert.match(pending.stdout, /^▱ +已推迟/);
        assert.equal(question(id), original);
        const skipped = tty(words, skip);
        assert.equal(skipped.code, 0, skipped.stderr);
        assert.match(skipped.stdout, /已跳过/);
        assert.deepEqual(outcome(id).value, { status: "skipped" });
      }
    },
  );
});
