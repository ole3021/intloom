import assert from "node:assert/strict";
import { readFile, stat, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { executionContext } from "../dist/executions/context.js";
import { runtimeFixture } from "./fixtures/runtime.mjs";

test("trusted local Code can read external files and run commands with the supplied environment", async (t) => {
  const http = createServer((_request, response) =>
    response.end("from local server"),
  );
  await new Promise((resolve) => http.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => http.close(resolve)));
  const { kernel, start, root, workspace } = await runtimeFixture(t, {
    useWorkDir: true,
    runtime: {
      env: {
        URL: `http://127.0.0.1:${http.address().port}`,
        PROVIDED: "from server",
      },
    },
    source: `import { readFile } from "node:fs/promises";
      export default {kind:"code", async fn(input,ctx) {
        const link = await ctx.fs.stat({path:"link", followSymlinks:undefined});
        const content = await ctx.fs.read({path:"link"});
        await ctx.fs.remove({path:"link", recursive:undefined});
        await ctx.fs.write({path:input.files[0],content:"updated",overwrite:true});
        const direct = await readFile(input.files[0],"utf8");
        const network = await (await fetch(process.env.URL)).text();
        const temp = await ctx.fs.mkdtemp({directory:input.folders[0], prefix:undefined});
        const cmd = await ctx.process.run({command:process.execPath,args:["-p","process.env.PROVIDED + ':' + process.env.EXPLICIT"],cwd:temp,env:{EXPLICIT:"from command"}});
        return {type:link.type,content,direct,network,temp,stdout:cmd.stdout.trim()};
      }}`,
  });
  const file = join(root, "external.txt");
  await writeFile(file, "original");
  await symlink(file, join(workspace, "link"));
  const { runId } = await start({ files: [file], folders: [root] });
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
  const { temp, ...value } = result.value;
  assert.deepEqual(value, {
    type: "symlink",
    content: "original",
    direct: "updated",
    network: "from local server",
    stdout: "from server:from command",
  });
  assert.equal(await readFile(file, "utf8"), "updated");
  await assert.rejects(stat(temp), { code: "ENOENT" });
  assert.deepEqual((await kernel.getRun(runId)).questions, []);
  assert.ok(
    !(await kernel.listHistory(runId)).some(
      (item) => item.type === "authorization",
    ),
  );
});

test("omitted and explicitly undefined options produce the same file and command results", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    source: `export default { kind: "code", async fn({prompt}, ctx) {
      const file = { path: "draft.md", content: "Draft", overwrite: false };
      const command = { command: process.execPath, args: ["-p", "42"], cwd: "." };
      if (prompt === "explicit") {
        file.description = undefined;
        command.timeoutMs = undefined;
        command.env = undefined;
      }
      await ctx.fs.save(file);
      const { exitCode, stdout } = await ctx.process.run(command);
      return { exitCode, stdout: stdout.trim() };
    } };`,
  });
  for (const prompt of ["omitted", "explicit"]) {
    const { runId } = await start({ prompt });
    const result = await kernel.waitRun(runId);
    const path = join((await kernel.getRun(runId)).workDir, "draft.md");
    assert.deepEqual(result.execution, { status: "succeeded" });
    assert.deepEqual(result.value, { exitCode: 0, stdout: "42" });
    assert.deepEqual(result.files, [{ path, change: "created" }]);
    assert.equal(await readFile(path, "utf8"), "Draft");
    assert.equal(
      (await kernel.listHistory(runId)).filter(
        (entry) => entry.type === "storage",
      ).length,
      1,
    );
  }
});

test("invalid file and process options fail validation before any request reaches the host", async () => {
  const requests = [];
  const { context } = executionContext(
    {
      request: (...args) => {
        requests.push(args);
        return Promise.resolve();
      },
    },
    { workDir: process.cwd() },
    "exe",
    new AbortController().signal,
  );
  const file = { path: "draft.md", content: "" };
  const command = { command: "node", args: [], cwd: "." };
  for (const [tool, input, path, code] of [
    ["fs.write", { ...file, description: "draft" }, [], "unrecognized_keys"],
    ["fs.write", { ...file, deliver: 1 }, ["deliver"], "invalid_type"],
    ["fs.write", { ...file, overwrite: "yes" }, ["overwrite"], "invalid_type"],
    ["fs.save", { ...file, descrption: undefined }, [], "unrecognized_keys"],
    ["fs.save", { ...file, content: undefined }, ["content"], "invalid_type"],
    ["process.run", { ...command, cwd: undefined }, ["cwd"], "invalid_type"],
    [
      "process.run",
      { ...command, timeoutMs: null },
      ["timeoutMs"],
      "invalid_type",
    ],
    ["process.run", { ...command, timeoutMs: 0 }, ["timeoutMs"], "too_small"],
    [
      "process.run",
      { ...command, args: [undefined] },
      ["args", 0],
      "invalid_type",
    ],
    [
      "process.run",
      { ...command, env: { NAME: undefined } },
      ["env", "NAME"],
      "invalid_type",
    ],
  ]) {
    const [group, method] = tool.split(".");
    const call = context[group][method];
    await assert.rejects(call(input), (error) => {
      assert.equal(error.type, "validation");
      assert.equal(error.details.tool, tool);
      assert.deepEqual(error.details.issues[0].path, path);
      assert.equal(error.details.issues[0].code, code);
      return true;
    });
  }
  assert.deepEqual(requests, []);
});

test("write creates parents, preserves conflicts and records only requested deliveries", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    source: `
    export default {kind:"code", async fn(_,ctx) {
      await ctx.fs.write({path:"other/draft.md",content:"private"});
      const path = "deep/notes/minutes.md";
      if (await ctx.fs.write({path,content:"first",deliver:true}) !== undefined) throw new Error("write return");
      for (const options of [{},{overwrite:false}]) {
        try {await ctx.fs.write({path,content:"conflict",...options});throw new Error("no conflict");}
        catch (e) {if(e.name !== "LoomError" || e.type !== "execution" || e.details?.code !== "EEXIST") throw e;}
      }
      if(await ctx.fs.read({path}) !== "first") throw new Error("lost original");
      if(await ctx.fs.write({path,content:"second",overwrite:true,deliver:true}) !== undefined) throw new Error("overwrite return");
      await ctx.fs.write({path:ctx.tempDir+"/scratch",content:"temporary",deliver:true});
      const temporary = await ctx.fs.mkdtemp({directory:ctx.workDir});
      await ctx.fs.save({path:temporary+"/scratch",content:"also temporary"});
    }}`,
  });
  const { runId } = await start();
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
  const run = await kernel.getRun(runId);
  const path = join(run.workDir, "deep/notes/minutes.md");
  assert.equal(
    await readFile(join(run.workDir, "other/draft.md"), "utf8"),
    "private",
  );
  assert.deepEqual(result.files, [{ path, change: "overwritten" }]);
  assert.equal(await readFile(path, "utf8"), "second");
  assert.deepEqual(
    (await kernel.listHistory(runId))
      .filter((item) => item.type === "storage")
      .map((item) => [item.path, item.change]),
    [
      [path, "created"],
      [path, "overwritten"],
    ],
  );
  await assert.rejects(stat(run.tempDir), { code: "ENOENT" });
});

test("temporary directories reached through a symlink never register scratch files as deliveries", async (t) => {
  const { kernel, start, workspace } = await runtimeFixture(t, {
    useWorkDir: true,
    source: `export default { kind: "code", async fn(_, context) {
      const temporary = await context.fs.mkdtemp({ directory: "alias" });
      await context.fs.save({ path: temporary + "/scratch.txt", content: "temporary" });
      return temporary;
    } };`,
  });
  await symlink(workspace, join(workspace, "alias"), "dir");
  const { runId } = await start();
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded");
  assert.deepEqual(result.files, []);
  assert.deepEqual(
    (await kernel.listHistory(runId)).filter(
      (entry) => entry.type === "storage",
    ),
    [],
  );
  await assert.rejects(stat(result.value), { code: "ENOENT" });
});

test("file failures and invalid tool arguments retain their execution or validation category", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    source: `export default { kind: "code", async fn({ prompt }, context) {
      if (prompt === "read") return context.fs.read({ path: "missing.txt" });
      if (prompt === "legacy-save") return context.fs.save({ path: "missing/notes.txt", content: "text" });
      if (prompt === "invalid-file") return context.fs.write({ path: "notes.txt", content: 42 });
      if (prompt === "invalid-process") return context.process.run({ command: "", args: [], cwd: context.workDir });
      if (prompt === "invalid-path") return context.fs.read({ path: 42 });
      if (prompt === "missing-directory") return context.fs.mkdtemp({});
      if (prompt === "invalid-cwd") return context.process.run({ command: "unused", args: [], cwd: null });
      return "working";
    } };`,
  });
  for (const prompt of ["read", "legacy-save"]) {
    const { runId } = await start({ prompt });
    const { execution } = await kernel.waitRun(runId);
    assert.equal(execution.status, "failed");
    assert.equal(execution.error.type, "execution");
    assert.equal(execution.error.details.code, "ENOENT");
    assert.match(execution.error.cause.message, /ENOENT/);
  }
  for (const [prompt, tool, field] of [
    ["invalid-file", "fs.write", "content"],
    ["invalid-process", "process.run", "command"],
    ["invalid-path", "fs.read", "path"],
    ["missing-directory", "fs.mkdtemp", "directory"],
    ["invalid-cwd", "process.run", "cwd"],
  ]) {
    const { runId } = await start({ prompt });
    const { execution } = await kernel.waitRun(runId);
    assert.equal(execution.status, "failed");
    assert.equal(execution.error.type, "validation");
    assert.equal(execution.error.details.tool, tool);
    assert.deepEqual(execution.error.details.issues[0].path, [field]);
    assert.equal("input" in execution.error.details.issues[0], false);
  }
  const { runId } = await start({ prompt: "valid" });
  assert.equal((await kernel.waitRun(runId)).value, "working");
});
