import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sealFixture, workflowImports } from "./artifact.mjs";
import { promisify } from "node:util";

export async function verifyCliPackages(t, { cli, scratch, env }) {
  const root = join(realpathSync(scratch), "package-selection");
  const prefix = join(root, "prefix");
  const modules = join(prefix, "lib/node_modules");
  const dataDir = join(root, "data");
  const name = "@intloom-fixture/selection";
  const work = join(root, "work");
  mkdirSync(work, { recursive: true });
  const versions = {};
  const legacy = new Map();
  let latest = "2.0.0";
  const archives = new Map();
  const requests = [];
  let current = "1.0.0";
  let imports = 0;
  let pauseImport = false;
  let heldImport;
  const registry = createServer((req, res) => {
    const path = decodeURIComponent(req.url);
    if (path === "/fixture-import") {
      imports++;
      if (pauseImport) {
        pauseImport = false;
        heldImport = res;
      } else res.end();
      return;
    }
    requests.push(path);
    if (path === `/${name}`) {
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          name,
          "dist-tags": { latest, stable: current },
          versions,
        }),
      );
    } else if (legacy.has(path)) {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(legacy.get(path)));
    } else if (archives.has(path)) res.end(archives.get(path));
    else {
      res.writeHead(404);
      res.end("{}");
    }
  });
  registry.listen(0, "127.0.0.1");
  await once(registry, "listening");
  const url = `http://127.0.0.1:${registry.address().port}`;
  const ctx = {
    ...env,
    npm_config_registry: url,
    npm_config_prefix: prefix,
    npm_config_cache: join(root, "cache"),
    npm_config_tag: "stable",
    npm_config_offline: "false",
    npm_config_prefer_offline: "true",
    npm_config_update_notifier: "false",
    npm_config_fetch_retries: "0",
    npm_config_audit: "false",
    npm_config_fund: "false",
  };
  const exec = promisify(execFile);
  async function call(args, status = 0, overrides = {}) {
    const result = await exec(cli, [...args, "--data-dir", dataDir, "--json"], {
      cwd: root,
      env: { ...ctx, ...overrides },
      encoding: "utf8",
      timeout: 30_000,
    }).then(
      (r) => ({ ...r, code: 0 }),
      (e) => e,
    );
    assert.equal(
      result.code,
      status,
      `${args.join(" ")}: ${result.stdout}${result.stderr}`,
    );
    return JSON.parse(result.stdout);
  }
  async function outcome(runId, status = 0) {
    await t.waitFor(
      async () =>
        assert.equal(
          (await call(["state", runId])).result.snapshot.state.status.kind,
          "ended",
        ),
      { timeout: 15000 },
    );
    return (await call(["result", runId], status)).result.outcome;
  }
  const inspect = async (...args) =>
    (await call(["config", "show", "--effective", "--loom", name, ...args]))
      .result;
  const global = {
    default: { id: "fixture/global", capabilities: { tools: true } },
  };
  const local = { reasoning: { id: "fixture/standalone" }, workDir: work };
  async function save(settings, ...args) {
    writeFileSync(join(root, "settings.json"), JSON.stringify(settings));
    await call(["config", "set", "--input-file", "settings.json", ...args]);
  }
  try {
    for (const version of ["1.0.0", "1.1.0", "2.0.0", "3.0.0", "5.0.0"]) {
      const dir = join(root, version);
      mkdirSync(dir);
      const pkg = { name, version, type: "module", loom: "./loom.json" };
      writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
      writeFileSync(
        join(dir, "loom.json"),
        JSON.stringify({
          loomProtocol: "0.8",
          package: { name, version },
          name: "Selection",
          entry: {
            kind: ["1.1.0", "3.0.0"].includes(version) ? "code" : "workflow",
            module: "main.js",
            export: "default",
          },
          requireWorkDir: version === "2.0.0",
        }),
      );
      writeFileSync(
        join(dir, "main.js"),
        version === "3.0.0"
          ? `export default {kind:"code", async fn(){return import("missing-fixture-dependency")}};`
          : version === "1.1.0"
            ? `export default {kind:"code",async fn(_,c){
            await c.user.ask({mode:"confirm",question:"Read the implementation?"});
            return {actual:(await import("./implementation.js")).version, recorded:c.loom.version};
          }};`
            : `${version === "1.0.0" ? `await (await fetch(${JSON.stringify(`${url}/fixture-import`)})).text();` : ""}
          ${workflowImports(scratch)}
          export default workflow({inputSchema:loomInputSchema,outputSchema:z.string().nullable()})
            .step("version",code({fn:input=>input.prompt==="env" ? (process.env.INTLOOM_SELECTION_MARKER ?? null) : ${JSON.stringify(version)}}),
              {route:"[END_WORKFLOW]"})
            .step("draft",agent({instructions:"Draft"}))
            .step("review",agent({modelPurpose:"reasoning",instructions:"Review"})).build();`,
      );
      writeFileSync(
        join(dir, "implementation.js"),
        `export const version = ${JSON.stringify(version)};`,
      );
      sealFixture(
        scratch,
        dir,
        await import(pathToFileURL(join(dir, "main.js"))),
      );
      if (version === "5.0.0")
        writeFileSync(join(dir, ".npmignore"), "implementation.js\n");
      const [packed] = JSON.parse(
        execFileSync("npm", ["pack", "--json", "--ignore-scripts"], {
          cwd: dir,
          env: { ...ctx, npm_config_cache: join(root, "pack-cache") },
          encoding: "utf8",
        }),
      );
      assert.equal(
        packed.files.some((item) => item.path === "implementation.js"),
        version !== "5.0.0",
      );
      const path = `/tar/${version}.tgz`;
      archives.set(path, readFileSync(join(dir, packed.filename)));
      versions[version] = {
        ...pkg,
        dist: { tarball: url + path, integrity: packed.integrity },
      };
    }

    imports = 0;
    // npm metadata for 4.0.0 points to a loadable archive that actually contains 2.0.0.
    versions["4.0.0"] = { ...versions["2.0.0"], version: "4.0.0" };
    assert.equal(
      (await call(["kernel", "start"])).result.globalModulesDir,
      modules,
    );
    await call(["kernel", "stop"]);
    const otherPrefix = join(root, "other-prefix");
    const marker = "INTLOOM_SELECTION_MARKER";
    const startupProbe = join(root, "observe-startup.mjs");
    const startupResult = join(root, "host-inherited-marker");
    writeFileSync(
      startupProbe,
      `import {writeFileSync} from "node:fs";
      if (process.argv[1]?.endsWith("/service/daemon.js"))
        writeFileSync(${JSON.stringify(startupResult)},String(Object.hasOwn(process.env,${JSON.stringify(marker)})));`,
    );
    await call(
      [
        "run",
        "--package",
        name,
        "--global-modules-dir",
        modules,
        "--env",
        marker,
      ],
      1,
      {
        NODE_OPTIONS: `--import=${pathToFileURL(startupProbe)}`,
        npm_config_prefix: otherPrefix,
        [marker]: "only-for-this-run",
      },
    );
    assert.equal(readFileSync(startupResult, "utf8"), "false");
    const service = (await call(["kernel", "status"])).result;
    assert.equal(service.globalModulesDir, modules);
    assert.equal(service.supportsLoomUpgrade, true);
    assert.equal(service.protocolVersion, "0.18");
    function post(operation, input) {
      return fetch(
        `http://127.0.0.1:${service.port}/v${service.protocolVersion}/${operation}`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "if-match": `"${service.instanceId}"`,
          },
          body: JSON.stringify(input),
        },
      );
    }
    async function submit(selection) {
      const response = await post("startRun", {
        loom: selection.loom,
        input: {},
      });
      assert.equal(response.status, 400);
      return (await response.json()).error;
    }
    await call(["config", "show", "--effective", "--loom", name], 1);
    assert.deepEqual(requests, []);
    assert.equal(existsSync(prefix), false);
    const first = await call(["run", name], 1);
    assert.deepEqual(first.error.details.missingPurposes, [
      "default",
      "reasoning",
    ]);
    assert.equal(first.runId, undefined);
    const installations = async () =>
      (await call(["loom", "versions", name])).result;
    const [initial] = await installations();
    assert.equal(initial.default, true);
    const slot = initial.directory;
    assert.ok(slot.startsWith(`${dataDir}/packages/`));
    assert.equal(existsSync(join(modules, name)), false);
    assert.equal(
      JSON.parse(readFileSync(join(slot, "package.json"))).version,
      "1.0.0",
    );
    assert.deepEqual((await call(["runs"])).result.entries, []);
    assert.ok(requests.includes("/tar/1.0.0.tgz"), requests.join(", "));
    current = "2.0.0";
    requests.length = 0;
    await save(global);
    const unconfigured = await inspect();
    assert.deepEqual(unconfigured.missingPurposes, ["reasoning"]);
    assert.deepEqual(unconfigured.workDir, { source: "run" });
    await save(local, "--loom", name);
    const firstSelection = await inspect();
    assert.deepEqual(firstSelection.models, {
      default: { model: global.default, source: "global" },
      reasoning: { model: local.reasoning, source: "loom" },
    });
    assert.deepEqual(firstSelection.workDir, { source: "loom", path: work });
    assert.deepEqual((await inspect("--work-dir", ".")).workDir, {
      source: "request",
      path: root,
    });
    await save({});
    assert.deepEqual((await submit(firstSelection)).details.missingPurposes, [
      "default",
    ]);
    assert.deepEqual((await call(["runs"])).result.entries, []);
    await save(global);
    assert.equal(
      imports,
      0,
      "Acquisition, preview and rejected submissions never import the Loom",
    );
    const firstRun = await call(["run", name]);
    const firstResult = await outcome(firstRun.runId);
    assert.equal(firstResult.value, "1.0.0");
    assert.equal(imports, 1, "Only the execution process imports the Loom");
    assert.equal(firstResult.workDir, work);
    const reused = await call(["run", `${name}@1.0.0`, "--work-dir", "."]);
    assert.equal((await outcome(reused.runId)).workDir, root);
    assert.deepEqual(requests, []);

    const envRuns = [];
    for (const value of ["first", "second", null]) {
      const selected = await call(
        [
          "run",
          name,
          "--input",
          '{"prompt":"env"}',
          ...(value ? ["--env", marker] : []),
        ],
        0,
        { [marker]: value ?? "not-selected" },
      );
      envRuns.push(selected.runId);
    }
    assert.deepEqual(
      (await Promise.all(envRuns.map((id) => outcome(id)))).map(
        (result) => result.value,
      ),
      ["first", "second", null],
    );
    // Hold the first worker import while a second version is installed and selected.
    pauseImport = true;
    const pinned = await post("startRun", {
      loom: firstSelection.loom,
      input: {},
    });
    assert.equal(pinned.status, 200);
    const accepted = await pinned.json();
    assert.ok(accepted.requestId);
    assert.ok(accepted.runId);
    let secondRun;
    try {
      await t.waitFor(() => assert.ok(heldImport), { timeout: 10000 });
      secondRun = await call(["run", `${name}@2.0.0`, "--detach"], 0, {
        npm_config_prefix: otherPrefix,
      });
      assert.equal((await inspect()).loom.version, "1.0.0");
      assert.equal(
        (await call(["loom", "use", `${name}@2.0.0`])).result.default,
        true,
      );
    } finally {
      heldImport?.end();
    }
    assert.equal((await outcome(accepted.runId)).value, "1.0.0");
    assert.equal((await outcome(secondRun.runId)).value, "2.0.0");
    assert.equal(existsSync(otherPrefix), false);
    assert.deepEqual(
      (await installations()).map(({ version, default: isDefault }) => [
        version,
        isDefault,
      ]),
      [
        ["2.0.0", true],
        ["1.0.0", false],
      ],
    );
    assert.equal((await inspect()).loom.version, "2.0.0");
    const original = await post("startRun", {
      loom: firstSelection.loom,
      input: {},
    });
    assert.equal(original.status, 200);
    const originalRun = await original.json();
    assert.equal((await outcome(originalRun.runId)).value, "1.0.0");
    await save({ reasoning: local.reasoning }, "--loom", name);
    assert.deepEqual((await inspect()).workDir, { source: "required" });
    await call(["run", name], 1);
    assert.equal((await call(["run", `${name}@9.0.0`], 1)).runId, undefined);
    const back = await call(["run", `${name}@1.0.0`]);
    assert.equal((await outcome(back.runId)).value, "1.0.0");
    assert.equal((await inspect()).loom.version, "2.0.0");
    await call(["loom", "use", `${name}@1.0.0`]);
    assert.equal(
      JSON.parse(readFileSync(join(slot, "package.json"))).version,
      "1.0.0",
    );
    const upgrade = ["loom", "upgrade", name];
    assert.deepEqual(
      await call(upgrade, 0, { npm_config_prefix: otherPrefix }),
      {
        command: "loom upgrade",
        result: {
          status: "upgraded",
          name,
          previousVersion: "1.0.0",
          version: "2.0.0",
        },
      },
    );
    assert.equal(existsSync(otherPrefix), false);
    assert.equal((await inspect()).loom.version, "2.0.0");
    requests.length = 0;
    assert.equal((await call(upgrade)).result.status, "current");
    assert.ok(requests.includes(`/${name}`));
    assert.ok(!requests.some((path) => path.startsWith("/tar/")));

    const code = await call(["run", `${name}@1.1.0`, "--detach"]);
    const waiting = await t.waitFor(
      async () => {
        const { questions } = (await call(["state", code.runId])).result
          .snapshot.state;
        assert.equal(questions.length, 1);
        return questions[0];
      },
      { timeout: 10000 },
    );
    const replacement = await post("acquireLoom", { name, version: "2.0.0" });
    assert.equal(replacement.status, 200);
    assert.equal((await replacement.json()).loom.version, "2.0.0");
    await call(["loom", "remove", `${name}@1.1.0`]);
    await call(["answer", waiting.questionId, "/true"]);
    assert.deepEqual((await outcome(code.runId)).value, {
      actual: "1.1.0",
      recorded: "1.1.0",
    });
    assert.equal(
      (await (await post("acquireLoom", { name, version: "1.0.0" })).json())
        .loom.version,
      "1.0.0",
    );

    const project = join(root, "project");
    const projectDir = join(project, "node_modules", name);
    mkdirSync(projectDir, { recursive: true });
    writeFileSync(
      join(project, "package.json"),
      JSON.stringify({ dependencies: { [name]: "1.0.0" } }),
    );
    writeFileSync(
      join(project, "intloom.json"),
      JSON.stringify({ schemaVersion: "0.6", looms: { [name]: "1.0.0" } }),
    );
    for (const file of [
      "main.js",
      "implementation.js",
      "package.json",
      "loom.json",
    ]) {
      const contents = readFileSync(join(slot, file));
      writeFileSync(
        join(projectDir, file),
        file === "loom.json"
          ? JSON.stringify({ ...JSON.parse(contents), usage: "project" })
          : contents,
      );
    }
    sealFixture(
      scratch,
      projectDir,
      await import(pathToFileURL(join(projectDir, "main.js"))),
    );
    const projectHigh = { id: "fixture/project" };
    await save({ reasoning: projectHigh }, "--project", project);
    const projectSelection = await inspect("--project", project);
    assert.deepEqual(projectSelection.workDir, {
      source: "project",
      path: project,
    });
    assert.deepEqual(projectSelection.models, {
      default: { model: global.default, source: "global" },
      reasoning: { model: projectHigh, source: "project" },
    });
    assert.equal(projectSelection.loom.source, "npm-project");
    assert.equal(
      (await call(["config", "show", "--project", project])).result.reasoning
        .id,
      projectHigh.id,
    );

    const beforeFailure = (await inspect()).loom;
    assert.equal(beforeFailure.version, "2.0.0");
    for (latest of ["4.0.0", "5.0.0"]) {
      assert.equal((await call(upgrade, 1)).error.type, "load");
      assert.deepEqual((await inspect()).loom, beforeFailure);
    }
    latest = "2.0.0";
    const mismatched = await call(["run", `${name}@4.0.0`], 1);
    assert.match(
      mismatched.error.message,
      /Expected .*@4\.0\.0, but npm installed 2\.0\.0/,
    );
    assert.deepEqual((await inspect()).loom, beforeFailure);
    const partial = await call(["run", `${name}@5.0.0`], 1);
    assert.equal(partial.error.type, "load");
    assert.deepEqual((await inspect()).loom, beforeFailure);
    assert.equal(
      JSON.parse(readFileSync(join(slot, "package.json"))).version,
      "1.0.0",
    );
    const unresolvable = await call(["run", `${name}@3.0.0`], 1);
    assert.equal(
      (await outcome(unresolvable.runId, 1)).status.reason,
      "failed",
    );
    assert.deepEqual((await inspect()).loom, beforeFailure);
    const selected = (await call(["loom", "use", `${name}@3.0.0`])).result;
    assert.equal(selected.version, "3.0.0");
    assert.deepEqual((await call(upgrade)).result, {
      name,
      status: "current",
      previousVersion: "3.0.0",
      version: "3.0.0",
    });
    requests.length = 0;
    renameSync(selected.directory, `${selected.directory}-broken`);
    symlinkSync(`${selected.directory}-absent`, selected.directory);
    await call(["run", name], 1);
    assert.deepEqual(requests, []);
    for (const [oldName, previousVersion] of [
      ["@fixture/legacy-greeting", "3.0.0"],
      ["legacy-agenda", "1.0.1"],
    ]) {
      const old = join(modules, oldName);
      mkdirSync(old, { recursive: true });
      const oldMeta = { name: oldName, version: previousVersion };
      writeFileSync(join(old, "package.json"), JSON.stringify(oldMeta));
      for (const args of [
        ["loom", "info", oldName],
        ["run", "--package", oldName],
        ["run", oldName],
        ["run", `${oldName}@2.0.0`],
      ]) {
        const failure = await call(args, 1);
        assert.equal(failure.error.type, "load");
        assert.equal(failure.error.details.reason, "incompatible-loom");
        assert.ok(failure.error.info.includes(`loom upgrade ${oldName}`));
        assert.ok(failure.error.info.includes("--data-dir"));
      }
      assert.deepEqual(
        JSON.parse(readFileSync(join(old, "package.json"))),
        oldMeta,
      );
      assert.deepEqual(requests, []);
      const dir = join(root, "migrate", oldName);
      mkdirSync(dir, { recursive: true });
      const pkg = {
        name: oldName,
        version: "2.0.0",
        type: "module",
        loom: "./loom.json",
      };
      writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
      writeFileSync(
        join(dir, "main.js"),
        `export default {kind:"code",fn(){return "ok"}};`,
      );
      writeFileSync(
        join(dir, "loom.json"),
        JSON.stringify({
          loomProtocol: "0.8",
          name: "Migrated",
          package: { name: oldName, version: pkg.version },
          entry: { kind: "code", module: "main.js", export: "default" },
        }),
      );
      sealFixture(scratch, dir);
      const [packed] = JSON.parse(
        execFileSync("npm", ["pack", "--json", "--ignore-scripts"], {
          cwd: dir,
          env: ctx,
          encoding: "utf8",
        }),
      );
      const path = `/tar/${packed.filename}`;
      archives.set(path, readFileSync(join(dir, packed.filename)));
      legacy.set(`/${oldName}`, {
        name: oldName,
        "dist-tags": { latest: pkg.version },
        versions: {
          [pkg.version]: {
            ...pkg,
            dist: { integrity: packed.integrity, tarball: url + path },
          },
        },
      });
      assert.deepEqual((await call(["loom", "upgrade", oldName])).result, {
        name: oldName,
        previousVersion,
        version: pkg.version,
        status: "upgraded",
      });
      assert.equal(
        (await call(["loom", "info", oldName])).result.loom.version,
        pkg.version,
      );
      assert.deepEqual(
        JSON.parse(readFileSync(join(old, "package.json"))),
        oldMeta,
      );
      assert.equal(
        (await call(["loom", "versions", oldName])).result[0].importedFrom,
        modules,
      );
      requests.length = 0;
    }
    assert.deepEqual(
      (await call(["runs"])).result.entries.map((r) => r.runId).sort(),
      [
        firstRun.runId,
        originalRun.runId,
        accepted.runId,
        unresolvable.runId,
        reused.runId,
        back.runId,
        secondRun.runId,
        code.runId,
        ...envRuns,
      ].sort(),
    );
    assert.deepEqual(
      (await call(["result", firstRun.runId])).result.outcome,
      firstResult,
    );
  } finally {
    try {
      await call(["kernel", "stop", "--force"]);
    } finally {
      registry.close();
    }
  }
  return "Installed CLI package acquisition: independent versions, default changes, pinned execution after removal, legacy npm imports, broken bindings, effective model and work directory sources passed.";
}
