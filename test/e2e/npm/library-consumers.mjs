// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: Direct Node test configuration, outside Turbo.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { archiveDependencies } from "./fixtures/framework-archives.mjs";
import { npm } from "./fixtures/npm.mjs";
import { toolbox, writeToolbox } from "./fixtures/toolbox.mjs";

assert.equal(process.env.INTLOOM_REQUIRE_ARCHIVES, "1");
assert.ok(
  process.env.INTLOOM_ARCHIVES_DIR,
  "Provide the verified authoring archives",
);
const scratch = mkdtempSync(join(tmpdir(), "intloom-libraries-"));
try {
  const { dependencies, inventory } = archiveDependencies(scratch);
  const libraries = join(scratch, "libraries");
  const cli = join(scratch, "cli");
  const names = ["@intloom/loom-sdk", "@intloom/compiler", "@intloom/kernel"];
  const libraryArchives = Object.fromEntries(
    names.map((name) => [name, dependencies[name]]),
  );
  const install = ["install", "--engine-strict", "--no-audit", "--no-fund"];
  mkdirSync(libraries);
  writeFileSync(
    join(libraries, "package.json"),
    JSON.stringify({
      private: true,
      type: "module",
      dependencies: libraryArchives,
    }),
  );
  npm(libraries, process.env, install);
  for (const name of names) {
    const metadata = JSON.parse(
      readFileSync(
        join(libraries, "node_modules", name, "package.json"),
        "utf8",
      ),
    );
    assert.equal(
      metadata.version,
      inventory.packages.find((p) => p.name === name).version,
    );
  }
  assert.ok(!existsSync(join(libraries, "node_modules/@intloom/cli")));
  for (const [name, metadata] of [
    ["duplicate", '{"private":true,"private":false}'],
    ["builtin", '{"name":"events","version":"1.0.0","type":"module"}'],
    [
      "stripped",
      JSON.stringify({
        name: "stripped-entry",
        version: "1.0.0",
        type: "module",
      }),
    ],
    [
      "local",
      JSON.stringify({
        name: "local-archive",
        version: "1.0.0",
        type: "module",
        dependencies: { demo: "demo-1.0.0.tgz" },
        optionalDependencies: { broken: "^oops" },
      }),
    ],
  ]) {
    const directory = join(libraries, name);
    mkdirSync(directory);
    writeFileSync(join(directory, "package.json"), metadata);
    writeFileSync(
      join(directory, "loom.yaml"),
      'loomProtocol: "0.8"\nname: Fixture\nentry: ./main.ts\n',
    );
  }
  writeFileSync(
    join(libraries, "stripped/tsconfig.json"),
    JSON.stringify({ compilerOptions: { stripInternal: true } }),
  );
  writeFileSync(
    join(libraries, "stripped/main.ts"),
    '/** @internal */\nexport default {kind:"code" as const, fn:()=>"ready"};',
  );
  const project = join(libraries, "example");
  const notes = join(libraries, "notes");
  const batch = join(libraries, "batch");
  const sdk = inventory.packages.find((p) => p.name === "@intloom/loom-sdk");
  for (const [directory, name] of [
    [project, "@intloom-fixture/archive-consumer"],
    [notes, toolbox],
    [batch, "@intloom-fixture/batch"],
  ]) {
    mkdirSync(directory);
    writeFileSync(
      join(directory, "package.json"),
      JSON.stringify({
        name,
        version: "1.0.0",
        private: true,
        type: "module",
        dependencies: { [sdk.name]: sdk.version },
      }),
    );
  }
  writeToolbox(notes);
  writeFileSync(
    join(batch, "loom.yaml"),
    'loomProtocol: "0.8"\nname: Batch\nentries:\n  batch: ./main.ts\n',
  );
  writeFileSync(
    join(batch, "main.ts"),
    `
    import { code, workflow } from "@intloom/loom-sdk";
    import { z } from "@intloom/loom-sdk/zod";
    const count = workflow({ inputSchema: z.string().min(1), outputSchema: z.int() })
      .map("words", text => text.trim().split(/\\s+/))
      .step("count", code({ fn: (words: string[]) => words.length }))
      .build();
    export default workflow({ inputSchema: z.array(z.string()), outputSchema: z.array(z.int()) })
      .forEach("rows", row => row.step("measure", count))
      .build();
    `,
  );
  mkdirSync(join(libraries, "playground"));
  writeFileSync(
    join(project, "loom.yaml"),
    'loomProtocol: "0.8"\nname: Archive greeting\nentry: ./main.ts\n',
  );
  writeFileSync(
    join(project, "main.ts"),
    `
    import { code } from "@intloom/loom-sdk";
    export default code({fn({prompt}) { return "Hello " + prompt; }});
  `,
  );
  writeFileSync(
    join(libraries, "consume.mjs"),
    `
    import assert from "node:assert/strict";
    import { check, inspect, build } from "@intloom/compiler";
    import { openKernel } from "@intloom/kernel";
    import { startServer } from "@intloom/kernel/diagnostics";
    import { formatStepPath } from "@intloom/loom-sdk";
    import { modelSettingsSchema } from "@intloom/kernel/protocol";
    import { modelPurposeSchema, readDefinition } from "@intloom/loom-sdk/framework";
    assert.deepEqual(modelSettingsSchema.keyof().options, modelPurposeSchema.options);
    assert.equal(modelSettingsSchema.safeParse({reasoning_high:{id:"old"}}).success,false);
    for (const run of [check, inspect, build]) {
      assert.equal((await run("")).issues[0].code, "INVALID_PROJECT_DIR");
      assert.equal((await run("./example", {})).issues[0].code, "UNSUPPORTED_OPTIONS");
      const { issues } = await run("./duplicate");
      assert.equal(issues.length, 1);
      assert.equal(issues[0].code, "DUPLICATE_JSON_KEY");
      assert.deepEqual(issues[0].path, ["private"]);
      const builtin = await run("./builtin");
      assert.equal(builtin.issues[0].code, "INVALID_DECLARATION");
      assert.deepEqual(builtin.issues[0].path, ["name"]);
      assert.match(builtin.issues[0].message, /built-in/);
      const local = await run("./local");
      assert.deepEqual(local.issues.map(({code, file, path}) => [code, file, path]), [
        ["UNSUPPORTED_DEPENDENCY_FIELD", "package.json", ["optionalDependencies"]],
        ["LOCAL_DEPENDENCY", "package.json", ["dependencies", "demo"]],
      ]);
      const stripped = await run("./stripped");
      assert.ok(stripped.passed || stripped.built, JSON.stringify(stripped));
    }
    assert.deepEqual(await check("./example"),{passed:true});
    const result = await build("./example");
    assert.ok(result.built, JSON.stringify(result));
    assert.equal(result.manifest.entries.main.entry.kind,"code");
    assert.equal(result.manifest.artifact.formatVersion,5);
    assert.equal(result.manifest.entries.main.definition.input.kind,"default");
    const definition = await import("./example/dist/main.js");
    assert.equal(readDefinition(definition,"default").kind,"code");
    const named = await build("./notes");
    assert.ok(named.built, JSON.stringify(named));
    assert.equal(named.manifest.artifact.formatVersion,5);
    const preview = await inspect("./batch");
    assert.ok(preview.passed, JSON.stringify(preview));
    const batch = await build("./batch");
    assert.ok(batch.built, JSON.stringify(batch));
    assert.deepEqual(preview.manifest.entries, batch.manifest.entries);
    assert.equal(preview.manifest.entries.batch.definition.result.schema.items.type, "integer");
    const kernel = await startServer({
      dataDir:"./data", modelOverrides: {reasoning:{id:"fixture/model"}}
    });
    try {
      const {loom} = await kernel.resolveLoom({directory:result.outputDir});
      assert.equal(loom.buildId,result.manifest.artifact.buildId);
      assert.match(loom.installationId,/^[a-f0-9]{64}$/);
      const {runId} = await kernel.startRun({loom,input:{prompt:"Ada"}});
      assert.equal((await kernel.waitRun(runId)).execution.status,"succeeded");
      const read = await kernel.getRunOutcome(runId);
      assert.equal(read.outcome.value,"Hello Ada");
      assert.equal((await kernel.listExecutions({runId})).entries.length,1);
      const loaded = await kernel.resolveLoom({directory:batch.outputDir});
      const rows = await kernel.startRun({loom:loaded.loom, entryId:"batch", input:["red", "blue sky"]});
      const counted = await kernel.waitRun(rows.runId);
      assert.deepEqual(counted.value, [1,2], JSON.stringify(counted));
      const {entries} = await kernel.listExecutions({runId:rows.runId});
      assert.deepEqual(entries.map(e=>formatStepPath(e.stepPath)), ["rows[0].measure.count","rows[1].measure.count"]);
      const projectDir = "./playground";
      await kernel.project({action:"init", projectDir});
      const added = await kernel.project({action:"add", projectDir, directory:named.outputDir});
      assert.equal(added.loom.source, "project-file");
      const info = await kernel.resolveLoom({projectDir, name:added.loom.name});
      assert.deepEqual(info.entries.map(e=>e.entryId), ["read","save","query","approve"]);
      assert.equal(info.entryId, undefined);
      const save = await kernel.startRun({loom:info.loom, entryId:"save", input:{note:"Tea"}});
      const saved = await kernel.waitRun(save.runId);
      assert.deepEqual(saved.value, ["save","Tea"], JSON.stringify(saved));
      assert.equal(saved.outputs.status, "ready");
    } finally {
      await kernel.stop();
    }
    const application=await openKernel({dataDir:"./data"});
    try {
      const {entries}=await application.call("runs",{entryId:"main"});
      assert.equal(entries.length,1);
      const result=await application.call("result",{runId:entries[0].runId});
      assert.equal(result.outcome.value,"Hello Ada");
      const notes=await application.call("runs",{entryId:"save"});
      assert.equal(notes.entries.length,1);
      const saved=await application.call("result",{runId:notes.entries[0].runId});
      assert.equal(saved.outcome.entryId,"save");
      assert.equal(saved.outcome.buildId,named.manifest.artifact.buildId);
    } finally {
      await application.close();
    }
  `,
  );
  execFileSync(process.execPath, ["consume.mjs"], {
    cwd: libraries,
    stdio: "inherit",
    timeout: 30000,
  });
  console.log(
    process.version,
    "verified SDK, Compiler and Kernel with Code Runs and a nested Workflow",
  );
  mkdirSync(cli);
  writeFileSync(
    join(cli, "package.json"),
    JSON.stringify({
      private: true,
      dependencies: { intloom: dependencies.intloom },
      overrides: {
        "@intloom/cli": dependencies["@intloom/cli"],
        ...libraryArchives,
      },
    }),
  );
  assert.throws(
    () => npm(cli, process.env, install),
    (error) => {
      assert.match(error.stderr, /\bEBADENGINE\b/);
      assert.match(error.stderr, /intloom(?:\/cli)?@\d/);
      return true;
    },
    "The CLI requires Node 26.4.0 or later",
  );
  console.log(
    process.version,
    "verified npm --engine-strict rejects the CLI (EBADENGINE)",
  );
  execFileSync("tar", [
    "-xzf",
    dependencies["@intloom/cli"].slice("file:".length),
    "-C",
    cli,
  ]);
  const help = spawnSync(process.execPath, ["package/dist/bin.js", "--help"], {
    cwd: cli,
    env: { ...process.env, INTLOOM_CLI_LANG: "en" },
    encoding: "utf8",
  });
  assert.ifError(help.error);
  assert.equal(help.status, 2, help.stderr);
  assert.equal(help.stdout, "");
  assert.match(help.stderr, /Intloom CLI requires Node\.js 26\.4\.0 or later/);
  console.log(
    process.version,
    "verified the unpacked CLI reports its Node.js requirement",
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
