import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  built,
  consumer,
  jsonFile,
  readJson,
} from "./fixtures/command/consumer.mjs";

const driver = fileURLToPath(
  new URL("./fixtures/command/workspace.py", import.meta.url),
);
const enter = { keys: "\r" };
const down = { keys: "\x1b[B" };
const up = { keys: "\x1b[A" };
const yes = { keys: "y" };
const esc = { keys: "\x1b" };
const exit = { keys: "\x03" };

test("installed workspace exchanges real Runs with commands on a terminal", async (t) => {
  const { cli, tools, author, runtime, env, scratch, instance, raw } =
    consumer(t);
  await t.test("two-way handoff", async (t) => {
    // Supply the disposable keyring dependency before the service pins its runtime.
    const keyring = join(
      tools,
      "node_modules/@intloom/kernel/node_modules/@napi-rs/keyring",
    );
    mkdirSync(keyring, { recursive: true });
    jsonFile(join(keyring, "package.json"), {
      type: "module",
      exports: "./index.js",
    });
    writeFileSync(
      join(keyring, "index.js"),
      "export class Entry {getPassword(){return null}}",
    );
    const { call, dataDir, submit, question, outcome } = instance(
      t,
      "workspace with spaces",
    );
    const bin = join(scratch, "desktop");
    mkdirSync(bin);
    const log = join(bin, "opened");
    writeFileSync(
      join(bin, process.platform === "darwin" ? "open" : "xdg-open"),
      `#!/usr/bin/env node
require("node:fs").appendFileSync(${JSON.stringify(log)},JSON.stringify(process.argv.slice(2))+"\\n");`,
      { mode: 0o755 },
    );
    const tty = terminal.bind(null, dataDir);
    function terminal(root, lang, argv, ...actions) {
      const p = spawnSync(
        "python3",
        [driver, JSON.stringify(actions), cli, ...argv, "--data-dir", root],
        {
          cwd: runtime,
          env: {
            ...env,
            PATH: bin + delimiter + env.PATH,
            TERM: "xterm-256color",
            NO_COLOR: "1",
            INTLOOM_CLI_LANG: lang,
          },
          encoding: "utf8",
          timeout: 60000,
        },
      );
      assert.ifError(p.error);
      assert.equal(p.status, 0, p.stderr);
    }
    await t.test(
      "an empty workspace offers a safe next action and searchable commands",
      (t) => {
        const fresh = instance(t, "new user");
        terminal(
          fresh.dataDir,
          "zh-CN",
          [],
          [60, 16],
          "选择 Loom",
          enter,
          "安装或导入 Loom",
          enter,
          "i 安装",
          esc,
          "安装或导入 Loom",
          esc,
          "选择 Loom",
          { keys: " " },
          "/models",
          { keys: "模型" },
          enter,
          "模型用途",
          esc,
          "选择 Loom",
          { keys: " " },
          "/questions",
          { keys: "/qu" },
          enter,
          "没有待回答问题",
          exit,
        );
        assert.deepEqual(fresh.call(["runs"]).result.entries, []);
        assert.deepEqual(fresh.call(["provider", "list"]).result, []);
      },
    );
    await t.test(
      "business refusal, missing output and failure after a write remain distinct in the installed workspace",
      (t) => {
        const fresh = instance(t, "result views");
        const target = built(
          author,
          "workspace-outcomes",
          "code",
          `
        import {outcome} from "@intloom/loom-sdk";
        export default {kind:"code",async fn(input,ctx){
          if(input.prompt==="fail"){
            await ctx.fs.write({path:"partial.txt",content:"kept",deliver:true});
            throw new Error("Stopped after save");
          }
          return outcome({summary:"Review declined",items:[{label:"Reason",text:"Unverified input",path:"expected.txt"}],data:{approved:false}});
        }};`,
          { output: { report: { type: "file", path: "expected.txt" } } },
        );
        const declined = fresh.submit(target, "--prompt", "review");
        const value = fresh.outcome(declined);
        assert.equal(value.outputs.status, "incomplete");
        assert.deepEqual(value.files, []);
        terminal(
          fresh.dataDir,
          "en",
          [declined],
          [64, 17],
          "Output incomplete",
          enter,
          "Unverified input",
          { resize: [120, 32] },
          "Output check",
          esc,
          "Review declined",
          exit,
        );
        assert.deepEqual(fresh.outcome(declined), value);
        const failed = fresh.submit(target, "--prompt", "fail");
        const partial = fresh.outcome(failed, 1);
        assert.equal(partial.status.reason, "failed");
        assert.equal(readFileSync(partial.files[0].path, "utf8"), "kept");
        terminal(
          fresh.dataDir,
          "en",
          [failed],
          [68, 18],
          "partial.txt",
          { keys: "f" },
          "Enter Locate",
          enter,
          "Available",
          exit,
        );
        assert.equal(fresh.call(["runs"]).result.entries.length, 2);
      },
    );
    await t.test(
      "a narrow Chinese workspace corrects a field before its only submission",
      (t) => {
        const fresh = instance(t, "setup");
        const target = built(
          author,
          "workspace-setup",
          "code",
          `import {z} from "zod";
          export const inputSchema=z.strictObject({note:z.string().optional(),name:z.string(),count:z.number().int(),kind:z.enum(["brief","full"])});
          export default {kind:"code",fn:input=>input};`,
          { inputSchema: { module: "main.js", export: "inputSchema" } },
        );
        const name = "中文 m f x ./[]";
        terminal(
          fresh.dataDir,
          "zh-CN",
          [target],
          [60, 16],
          "workspace-setup",
          enter,
          "必填 1/3",
          { keys: `\x1b[200~${name}\x1b[201~` },
          enter,
          "必填 2/3",
          { keys: "x" },
          { keys: "\t" },
          "count · 输入整数",
          { keys: "\x7f" },
          { keys: "7" },
          enter,
          "必填 3/3",
          down,
          enter,
          { keys: "\t" },
          "› ▶ 启动 Run",
          enter,
          "业务结果",
          exit,
        );
        const rows = fresh.call(["runs"]).result.entries;
        assert.equal(rows.length, 1);
        assert.deepEqual(fresh.outcome(rows[0].runId).value, {
          name,
          count: 7,
          kind: "full",
        });
      },
    );
    await t.test(
      "first setup writes two standalone references without changing global settings or submitting",
      (t) => {
        const fresh = instance(t, "fresh workspace");
        const notes = built(
          author,
          "first-notes",
          "workflow",
          `import {agent,workflow,loomInputSchema} from "@intloom/loom-sdk";
          import {z} from "@intloom/loom-sdk/zod";
          export default workflow({inputSchema:loomInputSchema,outputSchema:z.string()})
            .step("draft",agent({instructions:"Write"}),{input:({prompt})=>prompt})
            .step("review",agent({instructions:"Check",modelPurpose:"reasoning"})).build();`,
        );
        fresh.call(["kernel", "start"]);
        terminal(
          fresh.dataDir,
          "en",
          [notes],
          [108, 28],
          "first-notes",
          enter,
          "Configure models",
          { keys: "m" },
          "OpenAI Compatible",
          { keys: "\x1b[F" },
          enter,
          "Model ID",
          enter,
          { keys: "http://127.0.0.1:8088/v1" },
          enter,
          down,
          enter,
          { keys: "team/review" },
          enter,
          down,
          enter,
          down,
          enter,
          "Save and continue",
          { keys: "y" },
          "Apply to 2 purposes",
          { keys: "s" },
          "Start Run",
          exit,
        );
        const [connection] = fresh.call(["provider", "list"]).result;
        assert.equal(connection.authMethod, "none");
        const ref = {
          type: "openai_compatible",
          instance: connection.instance,
          model: "team/review",
        };
        assert.deepEqual(
          fresh.call(["config", "show", "--loom", notes]).result,
          { default: ref, reasoning: ref },
        );
        assert.deepEqual(fresh.call(["config", "show"]).result, {});
        assert.deepEqual(fresh.call(["runs"]).result.entries, []);
      },
    );
    await t.test(
      "switching connections, editing a shadowed global model and restoring both independent scopes",
      (t) => {
        const { dataDir, call } = instance(t, "model management");
        const catalog = join(scratch, "review modules");
        const project = join(scratch, "review project");
        mkdirSync(project);
        const agent =
          'export default {kind:"agent",instructions:"Review",modelPurpose:"reasoning"}';
        const local = built(author, "local-review", "agent", agent);
        const name = "project-review";
        built(catalog, name, "agent", agent, { usage: "project" });
        const projectFile = join(project, "intloom.json");
        const manifest = { schemaVersion: "0.6", looms: { [name]: "*" } };
        jsonFile(projectFile, manifest);
        call(["kernel", "start", "--global-modules-dir", catalog]);

        const type = "openai_compatible";
        const home = { type, instance: "home", model: "team/shared" };
        const work = { ...home, instance: "work" };
        const plus = { ...home, model: "team/plus" };
        for (const id of ["home", "work"]) {
          call([
            "provider",
            "add",
            type,
            "--id",
            id,
            "--name",
            "Studio",
            "--base-url",
            `http://127.0.0.1:8088/${id}/v1`,
            "--auth-method",
            "none",
            "--model",
            home.model,
            "--model",
            plus.model,
          ]);
        }
        const connections = call(["provider", "list"]).result;
        const standalone = ["--loom", local];
        const projectScope = ["--project", project];
        const show = (...flags) => call(["config", "show", ...flags]).result;
        const effective = (...flags) =>
          show("--effective", ...flags).models.reasoning;
        call(["config", "model", "reasoning", type, home.instance, home.model]);
        // Using the project as a working directory must not change the local Loom's scope.
        call(["config", "set", "--input-file", "-", ...standalone], 0, {
          input: JSON.stringify({ workDir: project, coding: home }),
        });
        const manage = (target, ...keys) =>
          terminal(
            dataDir,
            "en",
            [target],
            [120, 32],
            ...(target === project ? [name, down] : ["local-review"]),
            { keys: "m" },
            home.model,
            ...keys,
            exit,
          );
        const switchConnection = [
          enter,
          "All connections",
          down,
          enter,
          "Connection changed. Check the account and destination.",
          yes,
          "Saved",
        ];
        const restore = [{ keys: "r" }, "Restore inheritance", yes, "Saved"];
        manage(
          local,
          ...switchConnection,
          { keys: "r" },
          "Restore inheritance",
          esc,
        );
        assert.deepEqual(show(...standalone), {
          workDir: project,
          coding: home,
          reasoning: work,
        });
        assert.deepEqual(effective(...projectScope), {
          source: "global",
          model: home,
        });
        assert.deepEqual(readJson(projectFile), manifest);

        manage(
          project,
          ...switchConnection,
          { keys: "v" },
          "Select scope",
          up,
          enter,
          enter,
          "All connections",
          { keys: "/" },
          { keys: "home plus" },
          enter,
          enter,
          "Local override remains in effect",
          yes,
          "Saved",
        );
        assert.deepEqual(show(), { reasoning: plus });
        assert.deepEqual(show(...projectScope), { reasoning: work });
        assert.deepEqual(effective(...projectScope, "--loom", name), {
          source: "project",
          model: work,
        });
        assert.deepEqual(effective(...standalone), {
          source: "loom",
          model: work,
        });

        manage(project, ...restore);
        assert.deepEqual(readJson(projectFile), manifest);
        assert.deepEqual(effective(...projectScope, "--loom", name), {
          source: "global",
          model: plus,
        });
        assert.deepEqual(effective(...standalone), {
          source: "loom",
          model: work,
        });
        manage(local, ...restore);
        assert.deepEqual(show(...standalone), {
          workDir: project,
          coding: home,
        });
        assert.deepEqual(effective(...standalone), {
          source: "global",
          model: plus,
        });
        assert.deepEqual(call(["provider", "list"]).result, connections);
        assert.deepEqual(call(["runs"]).result.entries, []);
      },
    );
    const loom = built(
      author,
      "workspace-bridge",
      "code",
      `export default {kind:"code", async fn(input,c){
    const answer=await c.user.ask({mode:"confirm",question:"Proceed?",allowDefer:true});
    if(answer.value) await c.fs.write({path:"report.txt",content:input.prompt,deliver:true});
    return {agreed:answer.value,topic:input.prompt};
  }};`,
    );
    await t.test(
      "a model saved in the workspace is visible to commands without creating a Run",
      () => {
        tty(
          "en",
          [],
          [60, 18],
          // The empty message may be a partial repaint over "Loading…".
          // Synchronize on the title, then check the empty list through the service.
          "Runs",
          { keys: " " },
          "Settings",
          { resize: [144, 40] },
          { keys: "/models" },
          enter,
          "Reasoning",
          { keys: "\t" },
          "New connection",
          { keys: "n" },
          "OpenAI Compatible",
          { keys: "\x1b[F" },
          enter,
          down,
          enter,
          { keys: "local" },
          enter,
          down,
          enter,
          { keys: "http://127.0.0.1:8088/v1" },
          enter,
          down,
          enter,
          down,
          enter,
          { keys: "s" },
          "Saved",
          { keys: "m" },
          { keys: "n" },
          { keys: "team/review" },
          enter,
          { keys: "s" },
          "Enabled models",
          { keys: "\t" },
          "Reasoning",
          enter,
          enter,
          "Confirm changes",
          yes,
          "Saved",
          esc,
          exit,
        );
        assert.deepEqual(call(["config", "show"]).result.default, {
          type: "openai_compatible",
          instance: "local",
          model: "team/review",
        });
        assert.deepEqual(call(["provider", "list"]).result[0].config, {
          baseUrl: "http://127.0.0.1:8088/v1",
          authMethod: "none",
          models: { "team/review": {} },
        });
        assert.deepEqual(call(["runs"]).result.entries, []);
      },
    );
    await t.test(
      "an effort preview in Run Setup leaves saved settings and Run history unchanged",
      () => {
        const agent = built(
          author,
          "workspace-effort",
          "agent",
          'export default {kind:"agent", instructions:"Review", modelOptions:{reasoningEffort:"high"}}',
        );
        const saved = call(["config", "show"]).result;
        tty(
          "en",
          [agent],
          [100, 27],
          "workspace-effort",
          enter,
          "Effort for this Run",
          { keys: "f" },
          "Follow the author",
          { keys: "\x1b[F" },
          enter,
          "This Run",
          exit,
        );
        assert.deepEqual(call(["config", "show"]).result, saved);
        assert.deepEqual(call(["runs"]).result.entries, []);
      },
    );
    await t.test(
      "command submission, workspace answer, checked delivery and file replacement",
      () => {
        const id = submit(loom, "--prompt", "Hello");
        const q = question(id);
        assert.equal(call(["result", id], 3).result.status, "not-ready");
        tty(
          "en",
          [id],
          [80, 24],
          "Proceed?",
          enter,
          "Completed",
          { keys: "f" },
          "o Open",
          { keys: "o" },
          "Opened",
          exit,
        );
        const result = outcome(id);
        assert.deepEqual(result.value, { agreed: true, topic: "Hello" });
        const [{ path }] = result.files;
        assert.equal(readFileSync(path, "utf8"), "Hello");
        assert.deepEqual(JSON.parse(readFileSync(log, "utf8")), [path]);
        assert.equal(call(["answer", q, "--no"], 1).result.status, "answered");
        assert.deepEqual(outcome(id).value, result.value);
        const moved = join(scratch, "moved.txt");
        renameSync(path, moved);
        symlinkSync(moved, path);
        tty(
          "en",
          [id],
          [144, 40],
          "Completed",
          { keys: "f" },
          "o Open",
          { keys: "o" },
          "Cannot open",
          exit,
        );
        assert.deepEqual(JSON.parse(readFileSync(log, "utf8")), [path]);
        t.diagnostic(
          `Run ${id}, question ${q} answered once, file contents checked`,
        );
      },
    );
    await t.test(
      "workspace draft, Chinese paste, SIGTERM and answer in an English command",
      () => {
        tty(
          "en",
          [loom],
          [144, 40],
          "workspace-bridge",
          enter,
          "prompt",
          enter,
          { keys: "\x1b[200~中文 内容\x1b[201~" },
          "中文 内容",
          esc,
          esc,
          { keys: " " },
          { keys: "draft" },
          enter,
          "中文 内容",
          { keys: "\t" },
          enter,
          "Proceed?",
          { terminate: true },
        );
        const [row] = call(["runs", "--active"]).result.entries;
        const id = row.runId;
        const q = question(id);
        call(["answer", q, "--no"], 0, { env: { INTLOOM_CLI_LANG: "en" } });
        assert.deepEqual(outcome(id).value, {
          agreed: false,
          topic: "中文 内容",
        });
        tty("zh-CN", ["open", id], [80, 24], "已完成", exit);
        assert.equal(call(["runs"]).result.entries.length, 2);
        t.diagnostic(`Run ${id}, question ${q} survived workspace shutdown`);
      },
    );
    await t.test(
      "cancelling the Provider prompt returns raw keyboard control to the workspace",
      () => {
        writeFileSync(
          join(dataDir, "providers.json"),
          JSON.stringify({
            schemaVersion: 1,
            providers: { openai_api_key: { pty: {} } },
          }),
        );
        tty(
          "en",
          [],
          [100, 28],
          "Runs",
          { keys: " " },
          "Settings",
          { keys: "settings" },
          enter,
          "Reasoning",
          { keys: "\t" },
          "New connection",
          { keys: "a" },
          "Continue",
          { keys: "y" },
          "API key (hidden)",
          { keys: "\x03" },
          "cancelled",
          esc,
          "New connection",
          { keys: "\t" },
          "Reasoning",
          exit,
        );
        assert.equal(call(["provider", "list"]).result[0].status, "required");
      },
    );
  });
  await t.test(
    "missing native dependencies leave commands usable and give terminal guidance",
    () => {
      const native = join(
        tools,
        "node_modules",
        "@opentui",
        `core-${process.platform}-${process.arch}`,
      );
      renameSync(native, `${native}-disabled`);
      const dir = join(scratch, "no-service");
      const probe = JSON.parse(
        spawnSync(
          "python3",
          [
            fileURLToPath(
              new URL("./fixtures/command/terminal_probe.py", import.meta.url),
            ),
            cli,
            "--data-dir",
            dir,
          ],
          {
            cwd: runtime,
            env: { ...env, TERM: "xterm-256color", INTLOOM_CLI_LANG: "en" },
            encoding: "utf8",
            timeout: 15000,
          },
        ).stdout,
      );
      assert.equal(probe.code, 1);
      assert.match(probe.stderr, /intloom --help/);
      assert.equal(existsSync(dir), false);
      const result = raw(["kernel", "status", "--data-dir", dir, "--json"]);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(JSON.parse(result.stdout).result.status, "stopped");
    },
  );
});
