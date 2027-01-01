// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: Runs independently against packaged CLI archives.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { promisify } from "node:util";
import { built, consumer, jsonFile } from "./fixtures/command/consumer.mjs";
import { verifyIsolation } from "./fixtures/command/upgrade.mjs";
import { verifyStoreUpgrade } from "./fixtures/command/store.mjs";

test("developer, discovery, settings and Kernel text from the installed CLI", async (t) => {
  const installation = consumer(t);
  await t.test(
    "0.8 refuses an active or stopped 0.7 Kernel, preserving the original Workflow and Store",
    (t) => verifyIsolation(t, installation),
  );
  await t.test(
    "a rebuilt Loom migrates shared data after an answered Workflow is resolved",
    (t) => verifyStoreUpgrade(t, installation),
  );
  const { raw, scratch, runtime } = installation;
  const env = {
    ...installation.env,
    PATH: `${dirname(installation.cli)}:${installation.env.PATH}`,

    npm_config_ignore_scripts: "true",
  };
  const shell = (command) =>
    execFileSync("/bin/sh", ["-c", command], {
      cwd: runtime,
      env,
      encoding: "utf8",
      timeout: 30000,
    });
  function text(args, options) {
    const p = raw(args, options);
    assert.equal(p.status, 0, p.stderr);
    assert.ok(!p.stdout.includes("\x1b"));
    assert.ok(p.stdout.trim(), args.join(" "));
    return p.stdout;
  }

  await t.test(
    "developer guidance is executable with quoted paths and a failed rebuild never suggests old output",
    (t) => {
      const dir = "./Ada's project";
      const init = text(["loom", "init", dir, "--name", "demo"], { env });
      assert.match(init, /依赖未安装/);
      assert.doesNotMatch(init, /SDK_ARCHIVE/);
      assert.ok(!init.includes(installation.sdkArchive));
      const missing = raw(["loom", "build", dir]);
      assert.equal(missing.status, 1);
      assert.match(missing.stderr, /main.ts:1:22 +TS2307/);
      execFileSync("npm", ["install", "--no-save", installation.sdkArchive], {
        cwd: join(runtime, dir),
        env,
      });
      const output = shell(init.split("安装后  ")[1].trim());
      assert.match(output, /已构建/);
      assert.match(output, /intloom run/);
      const { outcome, dataDir } = installation.instance(t, "developer");
      const run = output.split("下一步  ")[1].trim();
      const receipt = JSON.parse(
        shell(`${run} --detach --json --data-dir "${dataDir}"`),
      );
      assert.match(
        JSON.stringify(outcome(receipt.runId, 1)),
        /not implemented/,
      );
      appendFileSync(
        join(runtime, dir, "loom.yaml"),
        "\nrequireWorkDir: true\n",
      );
      const required = shell(init.split("安装后  ")[1].trim());
      assert.match(required, /intloom run .* --work-dir DIR/);
      const main = join(runtime, dir, "main.ts");
      writeFileSync(main, "export default 1 + ;\n");
      const failed = raw(["loom", "build", dir]);
      assert.equal(failed.status, 1);
      assert.equal(failed.stdout, "");
      assert.match(failed.stderr, /构建失败/);
      assert.match(failed.stderr, /dist.*上次/);
      assert.equal(
        installation.json(["loom", "build", dir, "--json"], 1).previousBuild,
        true,
      );
      assert.match(failed.stderr, /main.ts:1:\d+/);
      assert.doesNotMatch(failed.stderr, /下一步|intloom run/);
    },
  );

  await t.test(
    "invalid settings fail before connecting, loading a Loom or creating data",
    (t) => {
      const { dataDir, call } = installation.instance(t, "invalid-settings");
      for (const input of [
        "{",
        "[]",
        "null",
        Buffer.from([0xff]),
        '{"default":{"apiKey":"private-field"}}',
      ]) {
        const cmd = [
          "config",
          "set",
          "--loom",
          "./missing",
          "--input-file",
          "-",
        ];
        const result = call(cmd, 2, { input });
        assert.equal(result.error.code, "INPUT_ERROR");
        assert.doesNotMatch(JSON.stringify(result), /private-field/);
        const failure = raw([...cmd, "--data-dir", dataDir], { input });
        assert.equal(failure.status, 2);
        assert.equal(failure.stdout, "");
        assert.ok(failure.stderr);
      }
      call(["config", "set", "--input-file", "./missing.json"], 1);
      assert.equal(call(["kernel", "status"]).result.status, "stopped");
      assert.equal(existsSync(dataDir), false);
    },
  );

  await t.test(
    "a live Kernel stays discoverable during an exclusive lock and a busy fallback never starts another instance",
    async (t) => {
      const { dataDir, call } = installation.instance(t, "discovery");
      const started = call(["kernel", "start"]).result;
      assert.equal(started.status, "ready");
      assert.ok(started.instanceId);
      // Only the fixture acquiring the lock can wait for an active writer.
      const db = new DatabaseSync(join(dataDir, "system.sqlite"), {
        timeout: 5000,
      });
      try {
        db.exec("BEGIN EXCLUSIVE");
        assert.deepEqual(call(["kernel", "status"]).result, started);

        // Simulate a service predating runtime.json. Both commands share the
        // same lock interval, with a separate process for each output format.
        unlinkSync(join(dataDir, "runtime.json"));
        const exec = promisify(execFile);
        const blocked = (operation, ...flags) =>
          exec(
            installation.cli,
            ["kernel", operation, "--data-dir", dataDir, ...flags],
            {
              cwd: runtime,
              env: { ...installation.env, INTLOOM_CLI_LANG: "zh-CN" },
              encoding: "utf8",
              timeout: 30_000,
            },
          ).catch((error) => error);
        const [machine, human] = await Promise.all([
          blocked("start", "--json"),
          blocked("status"),
        ]);
        assert.equal(machine.code, 1, machine.stderr);
        assert.equal(machine.stderr, "");
        const { command, error } = JSON.parse(machine.stdout);
        assert.equal(command, "kernel");
        assert.equal(error.code, "CLI_ERROR");
        assert.equal(error.type, "execution");
        assert.match(error.message, /\bbusy\b/i);
        assert.doesNotMatch(error.message, /\p{Script=Han}/u);
        assert.equal(error.details.stage, "discovery");
        assert.equal(error.details.sqliteCode, "SQLITE_BUSY");
        assert.ok(error.details.waitedMs > 0);
        assert.ok(
          Number.isInteger(error.details.attempts) &&
            error.details.attempts > 1,
        );
        assert.equal(human.code, 1, human.stderr);
        assert.equal(human.stdout, "");
        assert.match(human.stderr, /繁忙/);
      } finally {
        db.close();
      }
      assert.deepEqual(call(["kernel", "status"]).result, started);
      assert.deepEqual(call(["kernel", "start"]).result, started);
      assert.deepEqual(call(["runs"]).result.entries, []);
      assert.equal(call(["kernel", "stop"]).result.status, "stopped");
      assert.equal(call(["kernel", "status"]).result.status, "stopped");
    },
  );

  await t.test(
    "a moved working directory can be overridden and repaired from the installed CLI",
    (t) => {
      const { call, submit, outcome } = installation.instance(t, "moved");
      const catalog = join(scratch, "work-dir-modules");
      const name = "work-dir-loom";
      built(
        catalog,
        name,
        "code",
        'export default {kind:"code",fn:(_,c)=>c.workDir};',
      );
      call(["kernel", "start", "--global-modules-dir", catalog]);
      const saved = join(scratch, "original");
      const moved = join(scratch, "new location");
      mkdirSync(saved);
      const set = ["config", "set", "--loom", name, "--input-file", "-"];
      call(set, 0, { input: JSON.stringify({ workDir: saved }) });
      renameSync(saved, moved);
      assert.equal(
        call(["run", "--package", name], 1).error.type,
        "validation",
      );
      assert.deepEqual(call(["runs"]).result.entries, []);
      assert.equal(outcome(submit(name, "--work-dir", moved)).value, moved);
      assert.equal(
        call(["config", "show", "--loom", name]).result.workDir,
        saved,
      );
      call(set, 0, { input: JSON.stringify({ workDir: moved }) });
      assert.equal(outcome(submit(name)).value, moved);
    },
  );

  await t.test(
    "Loom and config text identify scope and input, preserve data-dir and reflect replacement",
    (t) => {
      const { dataDir, call, outcome } = installation.instance(
        t,
        "settings scope",
      );
      const show = (args, input) =>
        text([...args, "--data-dir", dataDir], { input });
      const project = join(scratch, "project scope");
      const catalog = join(scratch, "modules");
      mkdirSync(project);
      const source = 'export default {kind:"code",fn:(_,c)=>c.workDir};';
      built(catalog, "project-loom", "code", source, { usage: "project" });
      const local = built(catalog, "standalone", "code", source, {
        requireWorkDir: true,
      });
      jsonFile(join(project, "intloom.json"), {
        schemaVersion: "0.6",
        looms: { "project-loom": "*", missing: "*" },
      });
      assert.match(show(["kernel", "status"]), /未启动/);
      const start = show(["kernel", "start", "--global-modules-dir", catalog]);
      const info = call(["kernel", "status"]).result;
      assert.ok(start.includes(info.instanceId));
      assert.ok(start.includes(info.kernelVersion));
      assert.ok(start.includes(dataDir));
      assert.match(show(["loom", "list"]), /run --package standalone /);
      const selection = ["loom", "info", "project-loom", "--project", project];
      const list = show(["loom", "list", "--project", project]);
      assert.match(list, /missing +不可用/);
      assert.match(list, /run --package project-loom --project '/);
      for (const result of [list, show(selection)]) {
        assert.ok(result.includes(`--project '${project}'`), result);
        assert.ok(result.includes(`--data-dir '${dataDir}'`), result);
      }
      const preview = show([...selection, "--inputs"]);
      assert.match(preview, /--prompt TEXT/);
      assert.doesNotMatch(preview, /工作目录|权限/);
      const full = call(selection).result;
      assert.deepEqual(call([...selection, "--inputs"]).result, {
        entryId: "main",
        loom: full.loom,
        input: full.input,
      });
      const required = show(["loom", "info", local, "--entry", "main"]);
      assert.match(required, /缺少工作目录/);
      assert.ok(
        required.includes(
          `intloom run ${local} --entry main --work-dir DIR --data-dir '${dataDir}'`,
        ),
        required,
      );
      assert.doesNotMatch(required, /config show/);

      const set = ["config", "set", "--input-file", "-"];
      assert.match(
        show(set, '{"default":{"id":"installation/global"}}'),
        /整层替换.*全局/,
      );
      assert.match(show(["config", "show"]), /installation\/global/);
      show(
        [...set, "--project", project],
        '{"default":{"id":"installation/project"}}',
      );
      const effective = [
        "config",
        "show",
        "--effective",
        "--project",
        project,
        "--loom",
        "project-loom",
      ];
      assert.match(show(effective), /installation\/project.*项目/);
      assert.match(show([...set, "--project", project], "{}"), /已清空.*项目/);
      assert.match(show(effective), /installation\/global.*全局/);
      show([...set, "--loom", local], '{"workDir":"."}');
      assert.doesNotMatch(show(["loom", "info", local]), /--work-dir/);
      const view = show(["config", "show", "--loom", local]);
      assert.ok(view.includes(runtime));
      assert.deepEqual(call(["runs"]).result.entries, []);

      const next = show(selection).split("下一步  ")[1].trim();
      const submitted = JSON.parse(shell(`${next} --json`));
      assert.equal(outcome(submitted.runId).value, project);
      const restarted = show(["kernel", "restart"]);
      const current = call(["kernel", "status"]).result;
      assert.notEqual(current.instanceId, info.instanceId);
      assert.ok(restarted.includes(current.instanceId));
      assert.equal(current.globalModulesDir, catalog);
      assert.deepEqual(call(selection).result.loom, full.loom);
      const other = join(scratch, "different modules");
      mkdirSync(other);
      const switched = call([
        "kernel",
        "restart",
        "--global-modules-dir",
        other,
      ]);
      assert.equal(switched.result.globalModulesDir, other);
      assert.deepEqual(call(["loom", "list"]).result, []);
      assert.match(show(["kernel", "stop"]), /已停止/);
      assert.match(show(["kernel", "status"]), /未启动/);
    },
  );
});
