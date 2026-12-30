// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: This test runs directly under Node, outside Turbo tasks and caching.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { packLoomArchive } from "../../../scripts/npm-archives.mjs";
import { packageSources } from "../../../scripts/npm-packages.mjs";
import {
  archiveDependencies,
  officialArchives,
  root,
} from "./fixtures/framework-archives.mjs";
import { verifyCliRuns } from "./fixtures/cli-runs.mjs";
import { verifyCliRecovery } from "./fixtures/cli-recovery.mjs";
import { verifyCliPackages } from "./fixtures/cli-packages.mjs";
import { npm } from "./fixtures/npm.mjs";
import { toolbox, writeToolbox } from "./fixtures/toolbox.mjs";

test("the framework archives run format 5 standalone and installed project-only Looms", async (t) => {
  const scratch = mkdtempSync(join(tmpdir(), "intloom-develop-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const framework = archiveDependencies(scratch, {
    retain: true,
  });
  const { inventory, dependencies } = framework;
  const sources = packageSources();
  const version = sources.get("@intloom/loom-sdk").version;
  const cliVersion = sources.get("@intloom/cli").version;
  const env = {
    ...process.env,
    HOME: scratch,
    INTLOOM_CLI_LANG: "en",
    npm_config_cache:
      process.env.npm_config_cache ?? join(scratch, "npm-cache"),
  };

  function install(cwd, packages, overrides) {
    mkdirSync(cwd);
    writeFileSync(
      join(cwd, "package.json"),
      JSON.stringify({
        private: true,
        type: "module",
        dependencies: packages,
        overrides,
      }),
    );
    npm(cwd, env, ["install", "--no-audit", "--no-fund", "--engine-strict"]);
  }

  const tools = join(scratch, "tools");
  // Resolve unpublished transitive versions from the same archives as CI.
  install(
    tools,
    { intloom: dependencies.intloom },
    {
      "@intloom/cli": dependencies["@intloom/cli"],
      "@intloom/compiler": dependencies["@intloom/compiler"],
      "@intloom/kernel": dependencies["@intloom/kernel"],
      "@intloom/loom-sdk": dependencies["@intloom/loom-sdk"],
    },
  );
  const require = createRequire(
    join(tools, "node_modules/@intloom/compiler/dist/index.js"),
  );
  const tsc = join(
    dirname(require.resolve("typescript/package.json")),
    "bin/tsc",
  );
  // TypeScript ships the native compiler as an optional platform package.
  execFileSync(process.execPath, [tsc, "--version"], { cwd: tools, env });
  const lock = JSON.parse(
    readFileSync(join(tools, "package-lock.json"), "utf8"),
  );
  assert.ok(
    Object.keys(lock.packages).some((path) =>
      path.endsWith("node_modules/@intloom/kernel"),
    ),
  );
  const author = join(scratch, "author");
  const tripAuthorMetadata = JSON.parse(
    readFileSync(join(root, "examples/trip-planner/package.json"), "utf8"),
  );
  install(author, {
    "@intloom/loom-sdk": dependencies["@intloom/loom-sdk"],
    "@types/node": tripAuthorMetadata.devDependencies["@types/node"],
  });
  const authorOptions = { cwd: author, env, encoding: "utf8" };
  for (const item of inventory.packages) {
    const directory = join(tools, "node_modules", item.name);
    const installed = JSON.parse(
      readFileSync(join(directory, "package.json"), "utf8"),
    );
    assert.equal(item.version, sources.get(item.name).version);
    assert.equal(installed.version, item.version);
    if (item.name === "@intloom/cli" || item.name === "intloom")
      assert.equal(installed.engines.node, ">=26.4.0");
    if (item.name === "@intloom/cli") {
      const { dependencies: source } = JSON.parse(
        readFileSync(join(root, "apps/cli/package.json"), "utf8"),
      );
      assert.deepEqual(installed.dependencies, {
        ...source,
        "@intloom/compiler": sources.get("@intloom/compiler").version,
        "@intloom/kernel": sources.get("@intloom/kernel").version,
        "@intloom/loom-sdk": version,
      });
      assert.doesNotMatch(
        JSON.stringify(installed.dependencies),
        /workspace:|link:|file:/,
      );
      for (const locale of ["en", "zh-CN"])
        for (const group of ["command", "interactive", "common"])
          assert.ok(
            existsSync(join(directory, "dist", "i18n", locale, `${group}.js`)),
          );
    }
    if (["@intloom/loom-sdk", "@intloom/compiler"].includes(item.name)) {
      assert.ok(
        readFileSync(join(directory, installed.exports["."].types)).length,
      );
      execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "--eval",
          `await import(${JSON.stringify(item.name)});`,
        ],
        { ...authorOptions, cwd: tools },
      );
    }
    if (item.name === "intloom" || item.name === "@intloom/cli") {
      assert.deepEqual(
        Object.keys(installed.bin).sort(),
        item.name === "intloom" ? ["int", "intloom"] : ["intloom"],
      );
      if (item.name === "intloom")
        assert.equal(installed.bin.int, installed.bin.intloom);
      const bin = join(directory, installed.bin.intloom);
      assert.equal(
        execFileSync(
          process.execPath,
          [bin, "--version"],
          authorOptions,
        ).trim(),
        cliVersion,
      );
      assert.match(
        execFileSync(process.execPath, [bin, "--help"], authorOptions),
        /check.*|build.*/,
      );
      assert.equal(
        spawnSync(process.execPath, [bin, "unknown"], authorOptions).status,
        2,
      );
    }
  }
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `import assert from "node:assert/strict";
       import * as sdk from "@intloom/loom-sdk";
       import {readDefinition} from "@intloom/loom-sdk/framework";
       assert.deepEqual(Object.keys(sdk).sort(), [
         "agent","ask","code","entry","formatStepPath","loomInputSchema",
         "migration","outcome","outcomeSchema","readLoomOutcome","workflow"
       ]);
       assert.equal(readDefinition({main:sdk.code({fn(){}})},"main").kind,"code");`,
    ],
    authorOptions,
  );
  const cli = join(tools, "node_modules/.bin/intloom");
  const shortcut = join(tools, "node_modules/.bin/int");
  // With hoisting, npm can link the shared intloom name to @intloom/cli.
  assert.equal(
    realpathSync(shortcut),
    realpathSync(join(tools, "node_modules/intloom/dist/bin.js")),
  );
  for (const flag of ["--version", "--help"]) {
    assert.equal(
      execFileSync(shortcut, [flag], authorOptions),
      execFileSync(cli, [flag], authorOptions),
    );
  }
  execFileSync(
    process.execPath,
    [
      "--no-experimental-sqlite",
      "--input-type=module",
      "--eval",
      `import {runStatusSchema} from "@intloom/kernel/protocol";
    runStatusSchema.parse({kind:"ended",reason:"completed"});`,
    ],
    { ...authorOptions, cwd: tools },
  );
  assert.match(
    execFileSync(cli, ["--help"], authorOptions),
    /intloom.*(?:command|--help)/i,
  );
  const invalidProject = join(author, "invalid");
  mkdirSync(invalidProject);
  writeFileSync(
    join(invalidProject, "package.json"),
    JSON.stringify({ name: "invalid-loom", version: "1.0.0", type: "module" }),
  );
  writeFileSync(
    join(invalidProject, "loom.yaml"),
    'loomProtocol: "0.8"\nname: Invalid\nentry: ./missing.ts\nmapInput: ./missing-input.ts\n',
  );
  {
    const invalid = spawnSync(
      cli,
      ["loom", "build", "--details"],
      authorOptions,
    );
    assert.equal(invalid.status, 2);
    assert.equal(invalid.stdout, "");
    const failed = spawnSync(
      cli,
      ["loom", "build", invalidProject, "--json"],
      authorOptions,
    );
    assert.equal(failed.status, 1, failed.stderr);
    const receipt = JSON.parse(failed.stdout);
    assert.equal(receipt.sourceDir, invalidProject);
    const { issues } = receipt.result;
    assert.deepEqual(
      issues.map((issue) => issue.path),
      [["entry"], ["mapInput"]],
    );
    for (const issue of issues) {
      assert.equal(issue.code, "MISSING_MODULE");
      assert.equal(issue.file, "loom.yaml");
      assert.ok(issue.suggestion);
    }
  }

  const builtPackages = {};
  const official = [];
  for (const name of ["events", "path", "node_modules", "favicon.ico"]) {
    const destination = join(author, `invalid-${name}`);
    const attempt = spawnSync(
      cli,
      ["loom", "init", destination, "--name", name, "--json"],
      authorOptions,
    );
    assert.equal(attempt.status, 2, attempt.stderr);
    const failed = JSON.parse(attempt.stdout);
    assert.equal(failed.error.code, "INPUT_ERROR");
    assert.match(failed.error.message, /valid Loom package name/);
    assert.equal(existsSync(destination), false);
  }
  const starterName = "@intloom-fixture/greeting";
  const starter = join(author, "new greeting");
  const initialized = JSON.parse(
    execFileSync(
      shortcut,
      ["loom", "init", "new greeting", "--name", starterName, "--json"],
      authorOptions,
    ),
  );
  assert.deepEqual(initialized, {
    command: "loom init",
    sourceDir: realpathSync(starter),
    result: { name: starterName },
  });
  const starterMetadata = JSON.parse(
    readFileSync(join(starter, "package.json"), "utf8"),
  );
  assert.deepEqual(starterMetadata.dependencies, {
    "@intloom/loom-sdk": "^0.9.1",
  });
  assert.equal(starterMetadata.private, true);
  assert.match(
    readFileSync(join(starter, "main.ts"), "utf8"),
    /not implemented/,
  );
  writeFileSync(
    join(starter, "main.ts"),
    `import {code} from "@intloom/loom-sdk";export default code({fn({prompt}){return "Hello, "+(prompt || "world")+"!";}});`,
  );
  execFileSync(cli, ["loom", "build", starter], authorOptions);
  const starterManifest = JSON.parse(
    readFileSync(join(starter, "dist/loom.json"), "utf8"),
  );
  assert.equal(starterManifest.loomProtocol, "0.8");
  assert.equal(starterManifest.artifact.formatVersion, 5);
  const starterArchive = packLoomArchive(join(starter, "dist"), scratch, env);
  assert.ok(starterArchive.files.some((file) => file.path === "main.d.ts"));
  builtPackages[starterName] = `file:${join(scratch, starterArchive.filename)}`;
  renameSync(starter, join(author, "moved-starter"));
  const notes = join(author, "notes");
  execFileSync(
    cli,
    ["loom", "init", notes, "--usage", "project", "--name", toolbox],
    authorOptions,
  );
  writeToolbox(notes);
  execFileSync(cli, ["loom", "build", notes], authorOptions);
  const toolboxArchive = packLoomArchive(join(notes, "dist"), scratch, env);
  builtPackages[toolbox] = `file:${join(scratch, toolboxArchive.filename)}`;
  rmSync(notes, { recursive: true });
  const examples = ["trip-planner-simple", "trip-planner"];
  for (const pkg of sources.values()) {
    if (pkg.group === "looms")
      examples.push(pkg.directory.slice("examples/".length));
  }
  for (const name of examples) {
    const project = join(author, name);
    const sourceDir = join(root, "examples", name);
    cpSync(sourceDir, project, {
      recursive: true,
      filter: (path) =>
        !/(?:^|\/)(?:node_modules|dist|\.turbo|\.env(?:\..*)?)$/.test(path),
    });
    const source = JSON.parse(
      readFileSync(join(project, "package.json"), "utf8"),
    );
    if (source.dependencies["@intloom/loom-sdk"] !== version) {
      // Resolve the published Loom's runtime dependencies independently of the candidate CLI.
      const runtime = join(scratch, `dependencies-${name}`);
      install(runtime, source.dependencies);
      renameSync(join(runtime, "node_modules"), join(project, "node_modules"));
    }
    const dist = join(project, "dist");
    const built = JSON.parse(
      execFileSync(cli, ["loom", "build", project, "--json"], authorOptions),
    );
    assert.equal(built.result.built, true);
    assert.equal(built.result.outputDir, dist);
    const metadata = JSON.parse(
      readFileSync(join(dist, "package.json"), "utf8"),
    );
    const manifest = JSON.parse(readFileSync(join(dist, "loom.json"), "utf8"));
    const exampleOnly =
      name === "trip-planner" || name === "trip-planner-simple";
    assert.equal(
      metadata.name,
      `@${exampleOnly ? "intloom-example" : "intloom"}/${name}`,
    );
    assert.equal(metadata.version, source.version);
    assert.equal(metadata.loom, "./loom.json");
    assert.equal(metadata.exports["./loom.json"], "./loom.json");
    if (exampleOnly || name === "hello-loom" || name === "meeting-notes")
      assert.deepEqual(metadata.exports["."], {
        types: "./main.d.ts",
        import: "./main.js",
      });
    assert.equal(metadata.private, exampleOnly);
    assert.equal(metadata.publishConfig, undefined);
    if (!exampleOnly) {
      assert.equal(source.publishConfig.access, "public");
      assert.equal(metadata.license, "Apache-2.0");
      if (name === "meeting-notes")
        assert.equal(
          manifest.entries.main.definition.input.display.fields.files.control,
          "file",
        );
      if (name === "hello-loom")
        assert.equal(
          manifest.entries.main.definition.input.display.fields.nickname
            .placeholder,
          "Ada",
        );
    }
    assert.equal(metadata.scripts, undefined);
    assert.equal(metadata.devDependencies, undefined);
    assert.deepEqual(metadata.dependencies, source.dependencies);
    assert.doesNotMatch(
      JSON.stringify(metadata.dependencies),
      /workspace:|file:|link:/,
    );
    assert.deepEqual(manifest.package, {
      name: metadata.name,
      version: source.version,
    });
    assert.equal(manifest.loomProtocol, "0.8");
    assert.equal(manifest.usage, "standalone");
    if (name === "hello-loom")
      assert.equal(manifest.entries.main.entry.kind, "code");
    const packed = packLoomArchive(dist, scratch, env);
    const files = packed.files.map(({ path }) => path);
    assert.equal(manifest.artifact.formatVersion, 5);
    assert.match(manifest.artifact.buildId, /^[a-f0-9]{64}$/);
    assert.deepEqual(
      [...files].sort(),
      ["loom.json", ...manifest.artifact.files.map(({ path }) => path)].sort(),
    );
    for (const file of [
      "package.json",
      "loom.json",
      "README.md",
      manifest.entries.main.entry.module.slice(2),
      metadata.exports["."].types.slice(2),
      `${manifest.entries.main.entry.module.slice(2)}.map`,
    ])
      assert.ok(files.includes(file), `${name}: ${file}`);
    assert.ok(
      files.every(
        (path) =>
          !path.startsWith("test/") &&
          !path.includes(".intloom-prepare-") &&
          (!path.endsWith(".ts") || path.endsWith(".d.ts")),
      ),
    );
    if (name === "meeting-notes") {
      assert.equal(manifest.entries.main.entry.kind, "workflow");
      assert.deepEqual(manifest.permissions, ["input.read", "storage.create"]);
      assert.ok(files.includes("skills/meeting-minutes/SKILL.md"));
      const { requiredPurposes, steps } = manifest.entries.main.definition;
      assert.equal(
        manifest.entries.main.definition.result.schema.type,
        "object",
      );
      assert.equal(steps.at(-1).kind, "map");
      assert.deepEqual(requiredPurposes, ["reasoning", "default"]);
      assert.deepEqual(
        steps
          .filter((step) => step.kind === "agent")
          .map(({ name, agent }) => [
            name,
            agent.modelPurpose,
            agent.suggestion?.source,
            agent.suggestion?.value,
          ]),
        [
          ["analyze", "reasoning", "agent", "low"],
          ["draft", "default", undefined, undefined],
          ["review", "reasoning", "agent", "medium"],
          ["revise", "default", "step", "medium"],
          ["recheck", "reasoning", "step", "high"],
        ],
      );
    }
    if (exampleOnly) {
      assert.equal(manifest.entries.main.entry.kind, "agent");
      assert.equal(manifest.agent, undefined);
      assert.deepEqual(manifest.permissions, []);
    }
    if (name === "trip-planner") {
      assert.equal(
        manifest.entries.main.tools.entry[0].name,
        "get_pace_guidance",
      );
      assert.equal(
        manifest.entries.main.tools.entry[0].parameters.type,
        "object",
      );
      assert.ok(files.includes("skills/trip-planning/SKILL.md"));
      for (const pace of ["relaxed", "balanced"])
        assert.ok(
          files.includes(`skills/trip-planning/references/${pace}-pace.md`),
        );
      assert.equal(metadata.dependencies["@types/node"], undefined);
    }
    const path = join(scratch, packed.filename);
    if (exampleOnly) builtPackages[metadata.name] = `file:${path}`;
    else official.push({ manifest, packed, path });
  }
  Object.assign(builtPackages, officialArchives(framework, official));

  const hiddenSchema = join(author, "hidden-schema");
  mkdirSync(hiddenSchema);
  writeFileSync(
    join(hiddenSchema, "package.json"),
    JSON.stringify({
      name: "@intloom-fixture/hidden-schema",
      version: "1.0.0",
      type: "module",
      dependencies: { "@intloom/loom-sdk": version },
    }),
  );
  writeFileSync(
    join(hiddenSchema, "loom.yaml"),
    'loomProtocol: "0.8"\nname: Hidden schema\nentry: ./main.ts\n',
  );
  writeFileSync(
    join(hiddenSchema, "tsconfig.json"),
    '{"compilerOptions":{"stripInternal":true}}',
  );
  writeFileSync(
    join(hiddenSchema, "main.ts"),
    `import { z } from "@intloom/loom-sdk/zod";
    import {agent} from "@intloom/loom-sdk";
    export const data = {kind:"code", text:"ordinary data"};
    export const unused = agent({instructions:"Unused",skills:["./absent"]});
    /** @internal */
    export const inputSchema = z.string();
    export default {kind: "code" as const, fn: (text: string) => text};`,
  );
  {
    const checked = spawnSync(
      cli,
      ["loom", "build", hiddenSchema, "--json"],
      authorOptions,
    );
    assert.equal(checked.status, 0, checked.stdout);
  }
  assert.match(
    readFileSync(join(hiddenSchema, "dist/main.d.ts"), "utf8"),
    /export declare const inputSchema/,
  );

  const projectLoom = "@intloom-fixture/project-loom";
  const projectAuthor = join(author, "project-loom");
  mkdirSync(join(projectAuthor, "src"), { recursive: true });
  writeFileSync(
    join(projectAuthor, "package.json"),
    JSON.stringify({
      name: projectLoom,
      version: "1.2.3",
      type: "module",
      private: true,
      dependencies: { "@intloom/loom-sdk": version },
    }),
  );
  writeFileSync(
    join(projectAuthor, "loom.yaml"),
    'loomProtocol: "0.8"\nname: Project fixture\nentry: ./src/main.ts\nmapInput: ./src/adapt.ts\nusage: project\n',
  );
  writeFileSync(
    join(projectAuthor, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { declarationDir: "./dist", stripInternal: true },
    }),
  );
  const adapterFile = join(projectAuthor, "src/adapt.ts");
  const adapterSource = `import type { LoomInput } from "@intloom/loom-sdk";
    export type ProjectInput = LoomInput;
    export default function adapt(this: void, input: ProjectInput) {
      if (this !== undefined) throw new Error("Unexpected entry adapter receiver");
      return input.prompt ?? "project";
    }`;
  writeFileSync(
    join(projectAuthor, "src/main.ts"),
    `
    import { code, workflow, loomInputSchema, type CodeContext } from "@intloom/loom-sdk";
    import {z} from "@intloom/loom-sdk/zod";
    export const setFor = (context: CodeContext) => context.storage.set;
    export const askFor = (context: CodeContext) => context.user.ask;
    export const webFor = (context: CodeContext) => context.web;
    export const reusable = workflow({inputSchema:loomInputSchema,outputSchema:z.number()})
      .step("list",code({fn: (_, context) => context.fs.list({path:context.workDir})}));
    export type { ProjectInput } from "./adapt.js";
    export default code({ async fn(text: string, context) {
      if (context.mode !== "run") throw new Error("Expected a Run");
      if (text === "research") {
        const search = await context.web.search({query:"museum",domains:["example.org"]});
        if (search.status !== "ok") return search.status;
        const first = search.results[0];
        if (!first) return "no sources";
        const page = await context.web.read({url:first.url});
        return page.status === "ok" ? page.text : page.status;
      }
      if (text === "remember") {
        await context.storage.set("draft", "this Run");
        await context.storage.set("format", "纪要", {scope:"loom"});
        return "remembered";
      }
      if (text === "recall") return JSON.stringify([
        await context.storage.get("draft"), await context.storage.get("format", {scope:"loom"})
      ]);
      await context.fs.write({ path: "project-result.txt", content: text, overwrite: true });
      return context.workDir;
    } });
  `,
  );
  writeFileSync(
    adapterFile,
    adapterSource.replaceAll("ProjectInput", "OtherInput"),
  );
  const brokenTypes = spawnSync(
    cli,
    ["loom", "build", projectAuthor, "--json"],
    authorOptions,
  );
  assert.equal(brokenTypes.status, 1, brokenTypes.stderr);
  const broken = JSON.parse(brokenTypes.stdout);
  assert.equal(broken.sourceDir, projectAuthor);
  const problem = broken.result.issues.find((issue) => issue.code === "TS2614");
  assert.equal(problem.file, "src/main.ts");
  assert.match(problem.message, /has no exported member 'ProjectInput'/);
  assert.ok(!existsSync(join(projectAuthor, "dist")));
  writeFileSync(adapterFile, adapterSource);
  assert.equal(
    JSON.parse(
      execFileSync(
        cli,
        ["loom", "build", projectAuthor, "--json"],
        authorOptions,
      ),
    ).result.built,
    true,
  );
  const projectDist = join(projectAuthor, "dist");
  assert.equal(
    JSON.parse(readFileSync(join(projectDist, "loom.json"), "utf8")).usage,
    "project",
  );
  builtPackages[projectLoom] =
    `file:${join(scratch, packLoomArchive(projectDist, scratch, env).filename)}`;

  const runtime = join(scratch, "runtime");
  install(runtime, {
    ...builtPackages,
    "@intloom/kernel": dependencies["@intloom/kernel"],
    "@intloom/loom-sdk": dependencies["@intloom/loom-sdk"],
  });
  const typeFixtures = [
    "hello-consumer.mts",
    "meeting-consumer.mts",
    "project-consumer.mts",
    "trip-planner-simple-consumer.mts",
    "trip-planner-consumer.mts",
  ];
  for (const file of [
    ...typeFixtures,
    "data-consumer.mjs",
    "entry-records.mjs",
    "example-data.mjs",
    "offline-fetch.mjs",
    "offline-model.mjs",
    "run-consumer.mjs",
    "trip-planner-run.mjs",
  ])
    cpSync(new URL(`./fixtures/${file}`, import.meta.url), join(runtime, file));
  writeFileSync(
    join(runtime, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        noEmit: true,
        module: "NodeNext",
        target: "ES2022",
        lib: ["ES2022", "DOM"],
        strict: true,
        skipLibCheck: false,
        exactOptionalPropertyTypes: true,
        types: [],
      },
      files: typeFixtures,
    }),
  );
  const runtimeOptions = { cwd: runtime, env, encoding: "utf8" };
  execFileSync(process.execPath, [tsc, "-p", "tsconfig.json"], runtimeOptions);
  await t.test(
    "both installed commands share the Kernel, history and results",
    (t) => {
      const starterData = join(scratch, "starter-data");
      const json = (bin, ...args) =>
        JSON.parse(
          execFileSync(
            bin,
            [...args, "--json", "--data-dir", starterData],
            runtimeOptions,
          ),
        );
      t.after(() => {
        execFileSync(
          cli,
          ["kernel", "stop", "--force", "--data-dir", starterData],
          { ...runtimeOptions, timeout: 20_000 },
        );
      });
      for (const [submit, observe, prompt] of [
        [shortcut, cli, "Ada"],
        [cli, shortcut, "Lin"],
      ]) {
        const { command, runId } = json(
          submit,
          "run",
          "--package",
          starterName,
          "--global-modules-dir",
          join(runtime, "node_modules"),
          "--prompt",
          prompt,
        );
        assert.equal(command, "run");
        assert.ok(runId);
        const watched = execFileSync(
          observe,
          [runId, "--data-dir", starterData],
          {
            ...runtimeOptions,
            stdio: ["ignore", "pipe", "pipe"],
          },
        );
        assert.equal(watched.trim(), `Hello, ${prompt}!`);
        assert.equal(
          json(observe, "state", runId).result.snapshot.state.runId,
          runId,
        );
        const receipt = json(observe, "result", runId);
        assert.equal(receipt.command, "result");
        assert.equal(receipt.result.outcome.value, `Hello, ${prompt}!`);
        assert.deepEqual(
          json(submit, "history", runId),
          json(observe, "history", runId),
        );
      }
      const { instanceId } = json(cli, "kernel", "status").result;
      assert.ok(instanceId);
      assert.equal(
        json(shortcut, "kernel", "status").result.instanceId,
        instanceId,
      );
      t.diagnostic(
        "Installed loom init: fresh Code source checked, built, packed and consumed with strict declarations and a Run from the independent installation.",
      );
    },
  );
  for (const args of [
    ["data-consumer.mjs"],
    ["run-consumer.mjs", join(author, "trip-planner-simple", "dist")],
    ["trip-planner-run.mjs", join(author, "trip-planner", "dist")],
  ])
    t.diagnostic(
      execFileSync(process.execPath, args, {
        ...runtimeOptions,
        timeout: 30_000,
      }).trim(),
    );
  await t.test("installed CLI runs, host recovery and packages", async (t) => {
    const dataDir = join(scratch, "cli-data");
    // A failed stop must not replace the original recovery assertion.
    t.after(() => {
      execFileSync(cli, ["kernel", "stop", "--force", "--data-dir", dataDir], {
        ...authorOptions,
        timeout: 20_000,
      });
    });
    t.diagnostic(
      await verifyCliRuns({
        cli,
        author,
        runtime,
        tools,
        scratch,
        dataDir,
        env,
      }),
    );
    t.diagnostic(await verifyCliRecovery(t, { cli, scratch, dataDir, env }));
    t.diagnostic(await verifyCliPackages(t, { cli, scratch, env }));
  });
});
