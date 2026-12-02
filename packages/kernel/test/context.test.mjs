import assert from "node:assert/strict";
import { readFile, stat, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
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
        const link = await ctx.fs.stat({path:"link"});
        const content = await ctx.fs.read({path:"link"});
        await ctx.fs.remove({path:"link"});
        await ctx.fs.write({path:input.files[0],content:"updated"});
        const direct = await readFile(input.files[0],"utf8");
        const network = await (await fetch(process.env.URL)).text();
        const temp = await ctx.fs.mkdtemp({directory:input.folders[0]});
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

test("file saves distinguish conflict from overwrite and record only successful deliveries", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    source: `
    export default {kind:"code", async fn(_,ctx) {
      const path = "minutes.md";
      if (await ctx.fs.save({path,content:"first"}) !== undefined) throw new Error("save return");
      for (const options of [{},{overwrite:false}]) {
        try {await ctx.fs.save({path,content:"conflict",...options});throw new Error("no conflict");}
        catch (e) {if(e.name !== "LoomError" || e.type !== "execution" || e.details?.code !== "EEXIST") throw e;}
      }
      if(await ctx.fs.read({path}) !== "first") throw new Error("lost original");
      if(await ctx.fs.save({path,content:"second",overwrite:true}) !== undefined) throw new Error("overwrite return");
      await ctx.fs.save({path:ctx.tempDir+"/scratch",content:"temporary"});
      const temporary = await ctx.fs.mkdtemp({directory:ctx.workDir});
      await ctx.fs.save({path:temporary+"/scratch",content:"also temporary"});
    }}`,
  });
  const { runId } = await start();
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
  const run = await kernel.getRun(runId);
  const path = join(run.workDir, "minutes.md");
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
