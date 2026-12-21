// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: Runs independently against packaged CLI archives.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  built,
  consumer,
  jsonFile,
  readJson,
} from "./fixtures/command/consumer.mjs";
import { npm } from "./fixtures/npm.mjs";
import { verifyAttachments } from "./fixtures/command/attachments.mjs";
import { verifyHistory } from "./fixtures/command/history.mjs";
import { verifyProvider } from "./fixtures/command/provider.mjs";
import { verifySelection } from "./fixtures/command/selection.mjs";

test("installed command CLI lifecycle", async (t) => {
  const installation = consumer(t);
  const { cli, author, runtime, scratch, env, raw, json, instance } =
    installation;
  const unknown = randomUUID();
  const projectName = "@fixture/command-project";
  const starterName = "@fixture/command-greeting";
  const starter = join(author, "-greeting");
  const stop = {
    command: "kernel",
    result: { status: "confirmation-required" },
  };
  const terminal = { TERM: "xterm-256color", COLORTERM: "truecolor" };
  function tty(args, terminalEnv = {}) {
    return JSON.parse(
      execFileSync(
        "python3",
        [
          "-I",
          fileURLToPath(
            new URL("./fixtures/command/terminal_probe.py", import.meta.url),
          ),
          cli,
          ...args,
        ],
        {
          cwd: runtime,
          env: { ...env, ...terminalEnv },
          encoding: "utf8",
          timeout: 15_000,
        },
      ),
    );
  }

  await t.test(
    "npx offers a local CLI before the next command and preserves machine receipts",
    (t) => {
      const loom = built(
        author,
        "welcome",
        "code",
        `export default {kind:"code",fn(){return "Welcome\\n".repeat(9)}};`,
      );
      const { dataDir, outcome } = instance(t, "npx 中文");
      const agent = built(
        author,
        "needs-model",
        "agent",
        `export default {kind:"agent",instructions:"Reply briefly."};`,
      );
      const missing = raw(["run", agent, "--data-dir", dataDir], {
        env: { npm_command: "exec", npm_lifecycle_event: "npx" },
      });
      assert.equal(missing.status, 1);
      assert.match(missing.stderr, /bun add -g intloom\n.*intloom config show/);
      const invoke = (args, lang) =>
        execFileSync(
          "npx",
          ["--offline", "intloom", ...args, "--data-dir", dataDir],
          {
            cwd: installation.tools,
            env: { ...env, INTLOOM_CLI_LANG: lang },
            encoding: "utf8",
            timeout: 30000,
          },
        );
      for (const lang of ["en", "zh-CN"]) {
        const text = invoke(["run", loom], lang);
        assert.match(text, /npm install -g intloom\n.*bun add -g intloom\n/);
        const id = text.match(/intloom state ([\da-f-]{36})/)[1];
        assert.ok(text.trimEnd().endsWith(`--data-dir '${dataDir}'`));
        assert.equal(outcome(id).value, "Welcome\n".repeat(9));
        const preview = invoke(["result", id], lang);
        assert.match(preview, /bun add -g intloom\n.*intloom result /);
        assert.ok(preview.includes(`${id} --value --data-dir '${dataDir}'`));
        assert.equal(
          JSON.parse(invoke(["state", id, "--json"], lang)).result.snapshot
            .state.runId,
          id,
        );
        const direct = raw(["state", id, "--data-dir", dataDir]);
        assert.ok(direct.stdout.includes(`intloom result ${id}`));
        assert.doesNotMatch(direct.stdout, /install -g|add -g/);
        assert.doesNotMatch(
          raw(["result", id, "--data-dir", dataDir]).stdout,
          /未记录交付文件/,
        );
      }
    },
  );

  await t.test(
    "installation permission errors identify the managed package directory and cache",
    {
      skip: process.getuid() === 0,
    },
    (t) => {
      const extra = { npm_config_offline: "true" };
      const { dataDir, call } = instance(t, "npm 权限", extra);
      const packages = join(dataDir, "packages");
      mkdirSync(packages, { recursive: true });
      chmodSync(packages, 0o555);
      try {
        const args = ["run", "@fixture/absent"];
        const { error } = call(args, 1);
        assert.equal(error.type, "load");
        assert.equal(error.details.reason, "npm-permission");
        assert.equal(error.details.code, "EACCES");
        assert.equal(error.details.packagesDir, packages);
        const terminal = raw([...args, "--data-dir", dataDir], { env: extra });
        assert.equal(terminal.status, 1);
        assert.ok(terminal.stderr.includes(packages));
        assert.match(terminal.stderr, /npm config get cache/);
        assert.doesNotMatch(terminal.stderr, /npm_config_prefix|kernel stop/);
        assert.deepEqual(call(["runs"]).result.entries, []);
      } finally {
        chmodSync(packages, 0o755);
      }
    },
  );

  await t.test(
    "TTY style is independent of JSON, errors and redirected text",
    () => {
      const dataDir = join(scratch, "终端 样式");
      const args = ["kernel", "status", "--data-dir", dataDir];
      const plain = raw(args);
      assert.equal(plain.stdout, `Kernel 未启动  ${dataDir}\n`);
      const machine = json([...args, "--json"]);
      const colored = tty(args, terminal);
      assert.equal(colored.code, 0);
      assert.ok(colored.stdout.startsWith("\x1b[38;2;30;214;59m▱"));
      assert.ok(
        tty(args, { TERM: "xterm-256color" }).stdout.startsWith("\x1b[32m▱"),
      );
      const uncolored = tty(args, { ...terminal, NO_COLOR: "1" });
      assert.equal(
        tty(args, { TERM: "xterm-256color", FORCE_COLOR: "0" }).stdout,
        uncolored.stdout,
      );
      assert.equal(uncolored.stdout.trimEnd(), `▱  ${plain.stdout.trimEnd()}`);
      assert.equal(
        tty(args, { TERM: "dumb" }).stdout.trimEnd(),
        plain.stdout.trimEnd(),
      );
      assert.equal(raw(args, { env: terminal }).stdout, plain.stdout);
      const receipt = tty([...args, "--json"], terminal);
      assert.deepEqual(JSON.parse(receipt.stdout), machine);
      assert.equal(receipt.stderr, "");
      const invalid = tty(["runs", "--limit", "0"], terminal);
      assert.equal(invalid.code, 2);
      assert.equal(invalid.stdout, "");
      assert.ok(invalid.stderr.includes("\x1b[38;2;249;128;120m▰"));
      assert.match(invalid.stderr, /参数错误/);
      assert.match(invalid.stderr, /intloom runs --help/);
      assert.ok(!existsSync(dataDir));
    },
  );

  await t.test(
    "static help, one safe JSON usage receipt and zero side effects",
    () => {
      const noData = join(scratch, "never-created");
      const commands = [
        "init",
        "dev init",
        "dev check",
        "dev build",
        "project init",
        "project add",
        "project remove",
        "project list",
        "project status",
        "check",
        "build",
        "loom list",
        "loom info",
        "loom install",
        "loom versions",
        "loom use",
        "loom migrate",
        "loom remove",
        "loom upgrade",
        "run",
        "receipt",
        "runs",
        "state",
        "answer",
        "wait",
        "history",
        "result",
        "cancel",
        "pause",
        "abandon",
        "resume",
        "config show",
        "config set",
        "config model",
        "config inherit",
        "provider catalog",
        "provider list",
        "provider show",
        "provider add",
        "provider update",
        "provider remove",
        "provider login",
        "provider logout",
        "provider models",
        "kernel status",
        "kernel start",
        "kernel stop",
        "kernel restart",
        "kernel upgrade",
      ];
      const help = raw(["--help"]);
      assert.equal(help.status, 0);
      assert.equal(help.stdout, raw(["help"]).stdout);
      assert.equal(help.stdout, raw([]).stdout);
      assert.doesNotMatch(help.stdout, /intloom dev/);
      assert.match(help.stdout, /dev init +dev check +dev build/);
      assert.ok(help.stdout.trim().split("\n").length < 24);
      assert.equal(
        raw(["--version"]).stdout.trim(),
        readJson(
          join(installation.tools, "node_modules/@intloom/cli/package.json"),
        ).version,
      );
      for (const command of commands) {
        const route = command.split(" ");
        const docs = raw(["help", ...route]);
        assert.equal(docs.status, 0);
        assert.equal(docs.stdout, raw([...route, "--help"]).stdout);
        assert.match(docs.stdout, /--json/);
        assert.ok(!docs.stdout.includes("\x1b"));
        assert.doesNotMatch(docs.stdout, /\(--json\)/);
      }
      const escaped = tty(["state", "--data-dir", noData, "--", "--json"]);
      assert.equal(escaped.code, 2);
      assert.equal(escaped.stdout, "");
      assert.match(escaped.stderr, /UUID/);
      const missing = tty(["answer", unknown, "--data-dir", noData, "--json"]);
      assert.equal(missing.code, 2);
      assert.equal(JSON.parse(missing.stdout).error.code, "USAGE_ERROR");
      for (const tail of [[], ["--json"]]) {
        for (const words of [
          ["answer", unknown, "first", "second", "PRIVATE-ANSWER"],
          ["run", "./dist", "--prompt", "PRIVATE-ANSWER", "--prompt", "again"],
          ["state", "PRIVATE-ANSWER"],
          [
            "provider",
            "login",
            "openai_api_key",
            "test",
            "--api-key",
            "PRIVATE-ANSWER",
          ],
          ["answer", unknown, "--text", "PRIVATE-ANSWER", "--unrecognized"],
        ]) {
          const result = raw([...words, ...tail], { env: { HOME: noData } });
          assert.equal(result.status, 2, result.stdout + result.stderr);
          assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE-ANSWER/);
          if (tail.length) {
            assert.equal(result.stderr, "");
            assert.equal(JSON.parse(result.stdout).error.code, "USAGE_ERROR");
          } else {
            assert.equal(result.stdout, "");
            assert.match(result.stderr, /--help/);
          }
        }
      }
      for (const args of [
        ["unknown"],
        ["unknown", "--json"],
        ["dev", "unknown", "--json"],
        ["history", "bad", "--entry", "bad", "--json"],
        ["run", "--json", "--prompt", "text"],
        ["runs", "--status", "waiting", "--json"],
        ["result", unknown, "--value", "--files", "--json"],
        ["dev", "unknown"],
        ["dev", "init", ".", "extra"],
        ["help", "run", "--", "oops"],
        ["run", "./missing", "--input", "{}", "--input-file", "-", "--json"],
        ["run", "--project", ".", "./missing", "--json"],
        [
          "run",
          "--package",
          "a",
          "--project",
          ".",
          "--work-dir",
          ".",
          "--json",
        ],
        ["run", "./missing", "--global-modules-dir", ".", "--json"],
        ["run", "./missing", "--effort", "low", "--effort", "high", "--json"],
        ["loom", "info", "./missing", "--step-effort", "review=", "--json"],
        ["loom", "upgrade", "./missing", "--json"],
        ["loom", "upgrade", "example@latest", "--json"],
        ["loom", "upgrade", "example", "--project", ".", "--json"],
        ["loom", "use", "example", "--json"],
        ["loom", "remove", "example", "--json"],
        ["kernel", "upgrade", "--confirm", "--wait", "--json"],
        ["abandon", unknown, "--json"],
        ["resume", unknown, "--clear-effort", "--effort", "low", "--json"],
        ["history", unknown, "--entry", "1", "--exe", unknown, "--json"],
        ["kernel", "status", "--force", "--json"],
        ["runs", "--limit", "1001", "--json"],
        ["runs", "--limit", "0", "--json"],
        ["runs", "--bogus", "--json"],
        ["config", "set", "--json"],
        ["config", "show", "--work-dir", ".", "--json"],
        ["config", "inherit", "invalid", "--json"],
        ["config", "inherit", "reasoning_low", "--json"],
        [
          "config",
          "model",
          "reasoning_high",
          "openai_api_key",
          "work",
          "gpt-5.4",
          "--json",
        ],
        ["provider", "login", "openai_api_key", "--json"],
      ]) {
        const result = raw(args, { env: { HOME: noData } });
        assert.equal(
          result.status,
          2,
          `${args}: ${result.stdout}${result.stderr}`,
        );
        if (args.includes("--json")) {
          const { command, error } = JSON.parse(result.stdout);
          if (["config", "provider", "kernel"].includes(args[0]))
            assert.equal(command, args[0]);
          assert.equal(error.code, "USAGE_ERROR", args.join(" "));
          assert.ok(error.message);
          assert.equal(result.stderr, "");
        } else {
          assert.equal(result.stdout, "", args.join(" "));
          assert.ok(result.stderr);
        }
      }
      assert.equal(
        json(
          ["loom", "install", "example@latest", "--data-dir", noData, "--json"],
          2,
        ).error.code,
        "INPUT_ERROR",
      );
      for (const [extra, input] of [
        [["--input-file", "-"], Buffer.from([0xff])],
        [["--input", "{"], undefined],
        [["--env", "UNSET_COMMAND_VARIABLE"], undefined],
        [["--env", "NAME=PRIVATE-VALUE"], undefined],
      ]) {
        const bad = json(
          ["run", "./missing", ...extra, "--data-dir", noData, "--json"],
          2,
          { input },
        );
        assert.equal(bad.error.code, "INPUT_ERROR");
        assert.doesNotMatch(JSON.stringify(bad), /PRIVATE-VALUE/);
      }
      assert.equal(
        json(["kernel", "status", "--data-dir", noData, "--json"]).result
          .status,
        "stopped",
      );
      assert.equal(existsSync(noData), false);
    },
  );

  await t.test(
    "author: scaffold, preserve existing directory, compiler diagnostics, fresh build, pack and standalone consumer",
    () => {
      const dir = join(author, "invalid");
      mkdirSync(dir);
      jsonFile(join(dir, "package.json"), {
        name: "invalid",
        version: "1.0.0",
        type: "module",
      });
      writeFileSync(
        join(dir, "loom.yaml"),
        'schemaVersion: "0.6"\nname: Invalid\nentry: ./missing.ts\nfromEntryInput: ./missing-input.ts\n',
      );
      for (const command of ["check", "build"]) {
        const issues = json([command, dir, "--json"], 1).result.issues;
        const text = raw([command, dir]);
        assert.equal(text.status, 1);
        assert.equal(text.stdout, "");
        assert.match(text.stderr.split("\n")[0], /失败 +2 个问题/);
        assert.deepEqual(
          issues.map((issue) => issue.path),
          [["entry"], ["fromEntryInput"]],
        );
        let last = 0;
        for (const [i, issue] of issues.entries()) {
          const index = text.stderr.indexOf(`${i + 1}. ${issue.file}`);
          assert.ok(index > last, text.stderr);
          const diagnostic = text.stderr.slice(index);
          for (const fact of [
            issue.path.join("."),
            issue.code,
            issue.message,
            issue.suggestion,
          ])
            assert.ok(diagnostic.includes(fact), diagnostic);
          last = index;
        }
      }
      assert.deepEqual(
        json(
          ["dev", "init", "--json", "--name", starterName, "--", "-greeting"],
          0,
          {
            cwd: author,
          },
        ),
        {
          command: "dev init",
          projectDir: starter,
          result: { name: starterName },
        },
      );
      assert.equal(existsSync(join(starter, "node_modules")), false);
      const before = readFileSync(join(starter, "package.json"), "utf8");
      const sdkVersion = readJson(
        join(author, "node_modules/@intloom/loom-sdk/package.json"),
      ).version;
      assert.equal(
        JSON.parse(before).dependencies["@intloom/loom-sdk"],
        sdkVersion,
      );
      json(["dev", "init", "--json", "--name", starterName, starter], 1);
      assert.equal(readFileSync(join(starter, "package.json"), "utf8"), before);
      assert.equal(
        json(["dev", "init", join(author, "other"), "--json"]).command,
        "dev init",
      );
      const created = raw(["dev", "init", join(author, "plain")]);
      assert.equal(created.status, 0);
      assert.match(created.stdout, /已创建 +plain/);
      assert.ok(created.stdout.includes(join(author, "plain")));
      assert.match(created.stdout, /依赖未安装.*@intloom\/loom-sdk@/);
      assert.ok(created.stdout.includes(`@intloom/loom-sdk@${sdkVersion}`));
      npm(starter, env, ["install", "--no-save", installation.sdkArchive]);
      assert.ok(existsSync(join(starter, "node_modules/@intloom/loom-sdk")));
      assert.equal(readFileSync(join(starter, "package.json"), "utf8"), before);
      assert.deepEqual(
        json(["check", "--json", "--", "-greeting"], 0, { cwd: author }).result,
        { passed: true },
      );
      assert.equal(existsSync(join(starter, "dist")), false);
      const { outputDir } = json(["build", "--json"], 0, {
        cwd: starter,
      }).result;
      assert.equal(outputDir, join(starter, "dist"));
      const checked = raw(["check"], { cwd: starter });
      assert.match(checked.stdout, /检查通过.*未写入 dist/);
      assert.match(checked.stdout, /intloom dev build/);
      const pack = (dir) => {
        const [file] = JSON.parse(
          npm(dir, env, ["pack", "--json", "--pack-destination", scratch]),
        );
        return { ...file, archive: join(scratch, file.filename) };
      };
      const greeting = pack(outputDir);
      assert.ok(greeting.files.some((f) => f.path === "main.d.ts"));
      const project = built(
        author,
        projectName,
        "code",
        `export default {kind:"code", fn:(_input,ctx)=>ctx.workDir};`,
        { usage: "project" },
      );
      const packaged = pack(project);
      renameSync(starter, `${starter}-moved`);
      renameSync(project, `${project}-moved`);
      jsonFile(join(runtime, "package.json"), {
        type: "module",
        private: true,
      });
      npm(runtime, env, [
        "install",
        installation.sdkArchive,
        greeting.archive,
        packaged.archive,
      ]);
      writeFileSync(
        join(runtime, "check.mts"),
        `import greeting from "${starterName}"; const kind: "code" = greeting.kind;\n`,
      );
      execFileSync(
        join(installation.tools, "node_modules/.bin/tsc"),
        [
          "--noEmit",
          "--strict",
          "--target",
          "es2022",
          "--module",
          "nodenext",
          "check.mts",
        ],
        { cwd: runtime, env },
      );
    },
  );

  await t.test(
    "discovery, scopes, installed-only and enabled project selection",
    (t) => {
      const { call, outcome, submit } = instance(t, "installed");
      const modules = join(runtime, "node_modules");
      const first = call([
        "kernel",
        "start",
        "--global-modules-dir",
        modules,
      ]).result;
      assert.equal(first.protocolVersion, "0.16");
      assert.equal(
        call(["kernel", "start"]).result.instanceId,
        first.instanceId,
      );
      const local = join(runtime, "node_modules", starterName);
      const global = call(["loom", "list"]).result;
      assert.ok(
        global.some(
          (x) => x.packageName === starterName && x.version === "0.1.0",
        ),
      );
      assert.equal(
        call(["loom", "info", starterName]).result.loom.source,
        "npm-global",
      );
      const info = call(["loom", "info", local]).result;
      assert.equal(info.loom.source, "local-build");
      assert.equal(info.input.kind, "default");
      assert.ok(info.permissions);
      const missing = "@fixture/not-enabled-locally";
      assert.match(call(["project", "list"], 1).error.message, /intloom init/);
      assert.equal(call(["init"]).result.status, "created");
      assert.equal(call(["project", "init", "."]).result.status, "ready");
      assert.deepEqual(call(["project", "list"]).result.looms, []);
      assert.equal(
        call(["project", "add", `${projectName}@latest`], 1).error.type,
        "validation",
      );
      assert.deepEqual(
        call(["project", "add", `${projectName}@^1`]).result.config.looms,
        { [projectName]: "^1" },
      );
      assert.equal(call(["project", "status"]).result.looms[0].ready, true);
      assert.deepEqual(
        call(["project", "remove", projectName]).result.config.looms,
        {},
      );
      jsonFile(join(runtime, "intloom.json"), {
        schemaVersion: "0.6",
        looms: { [projectName]: "1.0.0", [missing]: "*" },
      });
      const enabled = call(["loom", "list", "--project", "."]).result;
      const status = call(["project", "status"], 1).result.looms;
      assert.equal(
        status.find((item) => item.packageName === projectName).ready,
        true,
      );
      assert.equal(
        status.find((item) => item.packageName === missing).ready,
        false,
      );
      assert.ok(
        enabled.some(
          (x) =>
            x.packageName === missing &&
            x.status === "unavailable" &&
            x.error.message,
        ),
      );
      assert.equal(
        enabled.find((x) => x.packageName === projectName).status,
        "available",
      );
      assert.equal(
        call(["loom", "info", projectName, "--project", "."]).result.loom
          .source,
        "npm-project",
      );
      const set = (settings, ...scope) =>
        call(["config", "set", "--input-file", "-", ...scope], 0, {
          input: JSON.stringify(settings),
        });
      set({ default: { id: "installation/global" } });
      set({ default: { id: "installation/project" } }, "--project", ".");
      set({ workDir: "." }, "--loom", starterName);
      assert.equal(
        call(["config", "show", "--loom", starterName]).result.workDir,
        runtime,
      );
      const effective = call([
        "config",
        "show",
        "--effective",
        "--project",
        ".",
        "--loom",
        projectName,
      ]).result;
      assert.equal(effective.models.default.source, "project");
      assert.deepEqual(effective.workDir, { source: "project", path: runtime });
      assert.deepEqual(
        call([
          "config",
          "show",
          "--effective",
          "--loom",
          starterName,
          "--work-dir",
          ".",
        ]).result.workDir,
        { source: "request", path: runtime },
      );
      set({}, "--project", ".");
      const type = "openai_compatible";
      assert.equal(
        call(["provider", "catalog", type]).result.providers[type].catalog
          .source,
        "manual",
      );
      const { instance: providerId } = call([
        "provider",
        "add",
        type,
        "--base-url",
        "http://127.0.0.1:8080/v1",
        "--auth-method",
        "none",
        "--model",
        "team/chat",
      ]).result;
      call([
        "config",
        "model",
        "default",
        type,
        providerId,
        "team/chat",
        "--project",
        ".",
      ]);
      assert.deepEqual(
        call([
          "config",
          "show",
          "--effective",
          "--project",
          ".",
          "--loom",
          projectName,
        ]).result.models.default,
        {
          source: "project",
          model: { type, instance: providerId, model: "team/chat" },
        },
      );
      call(["config", "inherit", "default", "--project", "."]);
      call(["provider", "remove", type, providerId]);
      assert.equal(
        call(["config", "show", "--effective", "--project", "."]).result.models
          .default.source,
        "global",
      );
      assert.deepEqual(call(["runs"]).result.entries, []);
      const localId = submit(local, "--input", '{"prompt":"author"}');
      assert.equal(outcome(localId).value, "Hello, author!");
      const requestId = randomUUID();
      const selected = call([
        "run",
        "--request-id",
        requestId,
        "--package",
        starterName,
        "--global-modules-dir",
        modules,
      ]);
      assert.equal(selected.requestId, requestId);
      assert.deepEqual(call(["receipt", requestId]).result, {
        status: "found",
        requestId,
        runId: selected.runId,
      });
      assert.equal(outcome(selected.runId).value, "Hello, world!");
      const project = call(["run", "--package", projectName, "--project", "."]);
      assert.equal(outcome(project.runId).value, runtime);
      assert.equal(
        call(["state", project.runId]).result.snapshot.state.loom.source,
        "npm-project",
      );
      const page = call(["runs", "--limit", "1"]).result;
      assert.equal(page.entries[0].runId, project.runId);
      assert.equal(
        call(["runs", "--cursor", page.nextCursor, "--limit", "1"]).result
          .entries[0].runId,
        selected.runId,
      );
      for (const args of [
        ["result", unknown],
        ["receipt", unknown],
        ["state", unknown],
        ["history", unknown],
        ["cancel", unknown],
        ["answer", unknown, "/true"],
      ])
        assert.deepEqual(call(args, 1).result, { status: "not-found" });
      assert.equal(call(["resume", localId], 1).error.type, "validation");
    },
  );

  await t.test(
    "cross-process questions, answer syntax, cancellation, force-stop and restart on real TTYs and pipes",
    (t) => {
      const { args, call, submit, question, outcome, dataDir } = instance(
        t,
        "questions",
      );
      const asking = built(
        author,
        "questions",
        "code",
        `
      export default {kind:"code",fn(input,c) {
        const mode=input.prompt || "confirm";
        const options=[{label:"Rail",value:"rail"},{label:"Walk",value:"walk"}];
        return c.user.ask({mode,question:"Choose?",allowDefer:true,allowSkip:true,
          ...(["single","multiple"].includes(mode) && {options,allowCustom:true})});
      }};`,
      );
      const first = submit(asking);
      const q = question(first);
      assert.deepEqual(call(["result", first], 3).result, {
        status: "not-ready",
      });
      const wrong = call(["answer", q, "true"], 2);
      assert.equal(wrong.error.code, "INPUT_ERROR");
      assert.equal(wrong.questionId, q);
      assert.equal(wrong.runId, first);
      const textError = raw([
        "answer",
        q,
        "--text",
        "yes",
        "--data-dir",
        dataDir,
      ]);
      assert.equal(textError.status, 2);
      assert.ok(textError.stderr.includes(`answer ${q} --data-dir ${dataDir}`));
      assert.equal(
        call(["answer", q, "/defer"]).result.question.status,
        "deferred",
      );
      assert.equal(question(first), q);
      assert.equal(call(["answer", q, "/false"]).result.status, "accepted");
      assert.deepEqual(outcome(first).value, {
        status: "answered",
        value: false,
      });
      assert.equal(call(["answer", q, "/true"], 1).result.status, "answered");
      for (const [mode, words, expected] of [
        ["text", ["//skip"], { status: "answered", value: "/skip" }],
        ["text", ["/skip"], { status: "skipped" }],
        [
          "single",
          ["rail"],
          { status: "answered", value: { kind: "option", value: "rail" } },
        ],
        [
          "single",
          ["/custom", "by water"],
          { status: "answered", value: { kind: "custom", text: "by water" } },
        ],
        [
          "multiple",
          ['["rail","walk"]'],
          {
            status: "answered",
            value: [
              { kind: "option", value: "rail" },
              { kind: "option", value: "walk" },
            ],
          },
        ],
      ]) {
        const id = submit(asking, "--input", JSON.stringify({ prompt: mode }));
        call(["answer", question(id), ...words]);
        assert.deepEqual(outcome(id).value, expected);
      }
      const active = [submit(asking), submit(asking)];
      for (const id of active) question(id);
      const readTTY = (command) =>
        tty([command, active[0], "--data-dir", dataDir], terminal);
      const waiting = readTTY("state");
      assert.equal(waiting.code, 0);
      assert.ok(waiting.stdout.includes("\x1b[38;2;228;197;101m▱"));
      assert.match(waiting.stdout, /待回答/);
      assert.doesNotMatch(waiting.stdout + waiting.stderr, /┌/);
      const pending = readTTY("result");
      assert.equal(pending.code, 3);
      assert.ok(pending.stderr.includes("\x1b[38;2;228;197;101m▱"));
      assert.deepEqual(
        call(["runs", "--active"]).result.entries.map((e) => e.runId),
        active.toReversed(),
      );
      const instanceId = call(["kernel", "status"]).result.instanceId;
      for (const op of ["stop", "restart"]) {
        assert.deepEqual(call(["kernel", op], 1), stop);
        const pty = tty(args(["kernel", op]));
        assert.equal(pty.code, 1);
        assert.doesNotMatch(pty.stderr, /y\/N|confirm/i);
        assert.deepEqual(JSON.parse(pty.stdout), stop);
        const text = tty(["kernel", op, "--data-dir", dataDir]);
        assert.equal(text.code, 1);
        assert.equal(text.stdout, "");
        assert.match(text.stderr, /runs --active/);
        assert.match(text.stderr, /--force/);
        assert.equal(call(["kernel", "status"]).result.instanceId, instanceId);
        for (const id of active) call(["result", id], 3);
      }
      const forced = tty(
        ["kernel", "stop", "--force", "--data-dir", dataDir],
        terminal,
      );
      assert.equal(forced.code, 0);
      assert.ok(forced.stdout.includes("\x1b[38;2;30;214;59m▰"));
      assert.match(forced.stdout, /停止/);
      // Older supported Nodes warn when Kernel discovery opens node:sqlite.
      assert.match(
        forced.stderr,
        /^(?:\(node:\d+\) ExperimentalWarning: SQLite is an experimental feature and might change at any time\r?\n\(Use `node --trace-warnings \.\.\.` to show where the warning was created\)\r?\n)?$/,
      );
      assert.equal(call(["kernel", "status"]).result.status, "stopped");
      assert.equal(call(["kernel", "stop"]).result.status, "stopped");
      const fresh = call(["kernel", "restart"]).result.instanceId;
      assert.notEqual(fresh, instanceId);
      for (const id of active)
        assert.equal(outcome(id, 1).status.reason, "cancelled");
      const ended = readTTY("state");
      assert.equal(ended.code, 0);
      assert.ok(ended.stdout.startsWith("▰  "));
      assert.match(ended.stdout, /已取消/);
      const cancelled = readTTY("result");
      assert.equal(cancelled.code, 1);
      assert.match(cancelled.stderr, /^▰ {2}/m);
      assert.match(cancelled.stderr, /已取消/);
      const recent = tty(
        ["runs", "--limit", "2", "--data-dir", dataDir],
        terminal,
      );
      assert.equal(recent.stdout.match(/^▰ {2}.*已取消/gm)?.length, 2);
      const cancel = submit(asking);
      const cancelledQuestion = question(cancel);
      assert.equal(call(["cancel", cancel]).result.status, "requested");
      assert.equal(outcome(cancel, 1).status.reason, "cancelled");
      const closed = tty(["answer", cancelledQuestion, "--data-dir", dataDir], {
        TERM: "xterm-256color",
      });
      assert.equal(closed.code, 1);
      assert.equal(closed.stdout, "");
      assert.match(closed.stderr, /^▰ {2}/m);
      assert.match(closed.stderr, /已取消/);
      assert.doesNotMatch(closed.stderr, /┌/);
      assert.equal(call(["cancel", cancel]).result.status, "ended");
      const restart = submit(asking);
      question(restart);
      const restarted = tty(args(["kernel", "restart", "--force"]));
      assert.equal(restarted.code, 0);
      assert.notEqual(JSON.parse(restarted.stdout).result.instanceId, fresh);
      assert.equal(outcome(restart, 1).status.reason, "cancelled");
      assert.equal(call(["kernel", "stop"]).result.status, "stopped");
    },
  );

  await t.test(
    "piped input interruption preserves SIGINT/SIGTERM exit and JSON contract",
    async () => {
      const probe = join(scratch, "stdin.mjs");
      writeFileSync(
        probe,
        `process.stdin.once("resume", () => process.stderr.write("reading\\n"));`,
      );
      for (const [signal, code] of [
        ["SIGINT", 130],
        ["SIGTERM", 143],
      ]) {
        const dir = join(scratch, `no-service-${signal}`);
        const child = spawn(
          cli,
          [
            "run",
            "./missing",
            "--input-file",
            "-",
            "--json",
            "--data-dir",
            dir,
          ],
          {
            cwd: runtime,
            env: {
              ...env,
              NODE_OPTIONS: `--import=${pathToFileURL(probe).href}`,
            },
            stdio: "pipe",
          },
        );
        const closed = once(child, "close");
        let reading = false;
        let stderr = "";
        const timeout = setTimeout(() => child.kill("SIGKILL"), 15_000);
        let output = "";
        child.stdout.setEncoding("utf8").on("data", (s) => {
          output += s;
        });
        child.stderr.setEncoding("utf8").on("data", (text) => {
          stderr += text;
          if (!reading && stderr.includes("reading\n")) {
            reading = true;
            child.kill(signal);
          }
        });
        try {
          const exit = await closed;
          assert.ok(reading, `stdin never resumed before ${signal}: ${stderr}`);
          assert.deepEqual(exit, [code, null], `after ${signal}: ${stderr}`);
          assert.equal(
            JSON.parse(output).error.message,
            `Interrupted (${signal})`,
          );
          assert.equal(existsSync(dir), false);
        } finally {
          clearTimeout(timeout);
        }
      }
    },
  );

  await t.test(
    "Run-scoped history, EXE detail and fresh per-resume environment",
    (t) => verifyHistory(t, installation),
  );
  await t.test("typed input, attachments and file delivery", (t) =>
    verifyAttachments(t, installation),
  );
  await t.test(
    "configured Agent uses the packaged Provider and records the selected reference",
    (t) => verifyProvider(t, installation),
  );
  await t.test(
    "registry acquisition, installed-only reads and exact-version switching",
    (t) => verifySelection(t, installation),
  );
  if (process.env.INTLOOM_LEGACY_CLI)
    await t.test(
      "protocol isolation and readback of a stopped 0.6 instance",
      async (t) => {
        const { args, call, dataDir } = instance(t, "legacy");
        const old = (...words) =>
          JSON.parse(
            execFileSync(
              process.execPath,
              [process.env.INTLOOM_LEGACY_CLI, ...args(words)],
              { cwd: runtime, env, encoding: "utf8", timeout: 25_000 },
            ),
          );
        const dir = built(
          author,
          "legacy-workflow",
          "workflow",
          `
      export default {kind:"workflow",steps:[{name:"once",exec:{kind:"code",async fn(input,c){
        if (!await c.storage.get("attempted")) {
          await c.storage.set("attempted",true); throw new Error("Old attempt failed");
        }
        return input.prompt;
      }}}]};`,
        );
        const legacyManifest = join(dir, "loom.json");
        const bare = JSON.parse(readFileSync(legacyManifest, "utf8"));
        delete bare.artifact;
        jsonFile(legacyManifest, bare);
        const input = { prompt: "from 0.6" };
        const before = old("kernel", "start").result;
        let runId;
        try {
          assert.equal(before.protocolVersion, "0.6");
          ({ runId } = old("run", dir, "--input", JSON.stringify(input)));
          await t.waitFor(
            () =>
              assert.equal(
                old("state", runId).result.snapshot.state.status.reason,
                "failed",
              ),
            { timeout: 15_000 },
          );
          const mismatch = call(["kernel", "stop", "--force"], 1);
          assert.match(mismatch.error.message, /protocol 0\.6/);
          assert.equal(
            old("kernel", "status").result.instanceId,
            before.instanceId,
          );
        } finally {
          old("kernel", "stop", "--force");
        }
        const backup = join(scratch, "stopped-backup");
        cpSync(dataDir, backup, { recursive: true });
        const entries = call(["history", runId]).result.entries;
        const creation = entries.find((e) => e.type === "created");
        assert.deepEqual(
          call(["history", runId, "--entry", String(creation.historyId)]).result
            .entry.data.input,
          input,
        );
        const [exe] = call(["state", runId]).result.snapshot.state.exes;
        const failure = call(["history", runId, "--exe", exe.exeId]).result
          .execution;
        assert.equal(
          failure.completion.result.error.cause.message,
          "Old attempt failed",
        );
        assert.equal(call(["resume", runId], 1).error.type, "load");
        assert.deepEqual(call(["history", runId]).result.entries, entries);
        const replacement = call(["kernel", "status"]).result;
        assert.equal(replacement.protocolVersion, "0.16");
        const oldStop = spawnSync(
          process.execPath,
          [
            process.env.INTLOOM_LEGACY_CLI,
            ...args(["kernel", "stop", "--force"]),
          ],
          { cwd: runtime, env, encoding: "utf8" },
        );
        assert.equal(oldStop.status, 1);
        assert.match(oldStop.stdout, /protocol 0\.15/);
        assert.equal(
          call(["kernel", "status"]).result.instanceId,
          replacement.instanceId,
        );
        call(["kernel", "stop"]);
        const restored = join(scratch, "isolated-restore");
        cpSync(backup, restored, { recursive: true });
        const previous = (...words) =>
          JSON.parse(
            execFileSync(
              process.execPath,
              [
                process.env.INTLOOM_LEGACY_CLI,
                ...words,
                "--data-dir",
                restored,
                "--json",
              ],
              { cwd: runtime, env, encoding: "utf8", timeout: 25000 },
            ),
          );
        try {
          assert.equal(
            previous("state", runId).result.snapshot.state.status.reason,
            "failed",
          );
          assert.equal(
            previous("kernel", "status").result.protocolVersion,
            "0.6",
          );
        } finally {
          previous("kernel", "stop", "--force");
        }
        assert.equal(
          call(["state", runId]).result.snapshot.state.status.reason,
          "failed",
        );
        t.diagnostic(
          `Restored old failed Run ${runId} separately, retained historical records`,
        );
      },
    );
});
