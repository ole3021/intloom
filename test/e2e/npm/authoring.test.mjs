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
import { archiveDependencies, root } from "./fixtures/framework-archives.mjs";
import { verifyCliRuns } from "./fixtures/cli-runs.mjs";
import { verifyCliRecovery } from "./fixtures/cli-recovery.mjs";
import { verifyCliPackages } from "./fixtures/cli-packages.mjs";

test("the 0.6 framework archives independently run the Loom examples and an installed project Loom", async (t) => {
  const scratch = mkdtempSync(join(tmpdir(), "intloom-authoring-"));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const { inventory, dependencies } = archiveDependencies(scratch, {
    retain: true,
  });
  const { version } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  const env = {
    ...process.env,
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
    execFileSync(
      "npm",
      [
        "install",
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        "--engine-strict",
      ],
      { cwd, env },
    );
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
    zod: tripAuthorMetadata.dependencies.zod,
    "@types/node": tripAuthorMetadata.devDependencies["@types/node"],
  });
  const authorOptions = { cwd: author, env, encoding: "utf8" };
  for (const item of inventory.packages) {
    const directory = join(tools, "node_modules", item.name);
    const installed = JSON.parse(
      readFileSync(join(directory, "package.json"), "utf8"),
    );
    assert.equal(item.version, version);
    assert.equal(installed.version, version);
    if (item.name === "@intloom/cli")
      assert.deepEqual(installed.dependencies, {
        "@intloom/compiler": version,
        "@intloom/kernel": version,
        "@intloom/loom-sdk": version,
      });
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
    if (installed.bin) {
      const bin = join(directory, Object.values(installed.bin)[0]);
      assert.equal(
        execFileSync(
          process.execPath,
          [bin, "--version"],
          authorOptions,
        ).trim(),
        version,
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
      `import assert from "node:assert/strict";import * as sdk from "@intloom/loom-sdk";import {readDefinition} from "@intloom/loom-sdk/framework";assert.deepEqual(Object.keys(sdk).sort(),["agent","code","outcome","readLoomOutcome","workflow"]);assert.equal(readDefinition({main:sdk.code({fn(){}})},"main").kind,"code");`,
    ],
    authorOptions,
  );
  const cli = join(tools, "node_modules/.bin/intloom");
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
  assert.match(execFileSync(cli, ["--help"], authorOptions), /Usage:/);
  const invalidProject = join(author, "invalid");
  mkdirSync(invalidProject);
  writeFileSync(
    join(invalidProject, "package.json"),
    JSON.stringify({ name: "invalid-loom", version: "1.0.0", type: "module" }),
  );
  writeFileSync(
    join(invalidProject, "loom.yaml"),
    'schemaVersion: "0.6"\nname: Invalid\nentry: ./missing.ts\nfromEntryInput: ./missing-input.ts\n',
  );
  for (const command of ["check", "build"]) {
    const invalid = spawnSync(cli, [command, "--details"], authorOptions);
    assert.equal(invalid.status, 2);
    assert.equal(invalid.stdout, "");
    const failed = spawnSync(cli, [command, invalidProject], authorOptions);
    assert.equal(failed.status, 1);
    assert.equal(failed.stdout, "");
    const lines = failed.stderr.trim().split("\n");
    assert.equal(lines.length, 4);
    assert.ok(
      lines[0].startsWith(
        `${join(invalidProject, "loom.yaml")}: MISSING_MODULE (entry):`,
      ),
    );
    assert.ok(
      lines[2].startsWith(
        `${join(invalidProject, "loom.yaml")}: MISSING_MODULE (fromEntryInput):`,
      ),
    );
    for (const hint of [lines[1], lines[3]]) assert.match(hint, /^Hint: .+/);
  }

  function packLoom(dist) {
    const [packed] = JSON.parse(
      execFileSync(
        "npm",
        ["pack", "--json", "--ignore-scripts", "--pack-destination", scratch],
        { ...authorOptions, cwd: dist },
      ),
    );
    return packed;
  }

  const builtPackages = {};
  const starterName = "@intloom-fixture/greeting";
  const starter = join(author, "new greeting");
  const initialized = JSON.parse(
    execFileSync(
      cli,
      ["dev", "init", "new greeting", "--name", starterName, "--json"],
      authorOptions,
    ),
  );
  assert.deepEqual(initialized, {
    command: "dev init",
    projectDir: realpathSync(starter),
    result: { name: starterName },
  });
  const starterMetadata = JSON.parse(
    readFileSync(join(starter, "package.json"), "utf8"),
  );
  assert.deepEqual(starterMetadata.dependencies, {
    "@intloom/loom-sdk": version,
  });
  assert.equal(starterMetadata.private, true);
  for (const command of ["check", "build"])
    execFileSync(cli, [command, starter], authorOptions);
  const starterArchive = packLoom(join(starter, "dist"));
  assert.ok(starterArchive.files.some((file) => file.path === "src/main.d.ts"));
  builtPackages[starterName] = `file:${join(scratch, starterArchive.filename)}`;
  renameSync(starter, join(author, "moved-starter"));
  for (const { name, kind, entry, extra } of [
    { name: "hello-loom", kind: "code", entry: "hello", extra: [] },
    { name: "trip-planner-simple", kind: "agent", entry: "agent", extra: [] },
    {
      name: "trip-planner",
      kind: "agent",
      entry: "agent",
      extra: ["tsconfig.json", "skills"],
    },
    {
      name: "meeting-notes",
      kind: "workflow",
      entry: "meeting",
      extra: ["tsconfig.json", "skills"],
    },
  ]) {
    const project = join(author, name);
    mkdirSync(project);
    for (const file of [
      "package.json",
      "loom.yaml",
      "README.md",
      "src",
      ...extra,
    ])
      cpSync(join(root, "examples", name, file), join(project, file), {
        recursive: true,
      });
    assert.equal(
      execFileSync(cli, ["check", project], authorOptions).trim(),
      `Checked ${project}`,
    );
    const dist = join(project, "dist");
    assert.equal(
      execFileSync(cli, ["build", project], authorOptions),
      `Built ${dist}\n`,
    );
    const metadata = JSON.parse(
      readFileSync(join(dist, "package.json"), "utf8"),
    );
    const manifest = JSON.parse(readFileSync(join(dist, "loom.json"), "utf8"));
    assert.equal(metadata.name, `@intloom-example/${name}`);
    assert.equal(metadata.version, version);
    assert.equal(metadata.loom, "./loom.json");
    assert.deepEqual(metadata.exports, {
      ".": { types: `./src/${entry}.d.ts`, import: `./src/${entry}.js` },
      "./loom.json": "./loom.json",
    });
    assert.equal(metadata.private, true);
    assert.equal(metadata.scripts, undefined);
    assert.equal(metadata.devDependencies, undefined);
    assert.equal(metadata.dependencies["@intloom/loom-sdk"], version);
    assert.doesNotMatch(
      JSON.stringify(metadata.dependencies),
      /workspace:|file:|link:/,
    );
    assert.deepEqual(manifest.package, { name: metadata.name, version });
    assert.equal(manifest.schemaVersion, "0.6");
    assert.equal(manifest.usage, "standalone");
    assert.equal(manifest.entry.kind, kind);
    const packed = packLoom(dist);
    const files = packed.files.map(({ path }) => path);
    for (const file of [
      "package.json",
      "loom.json",
      "README.md",
      `src/${entry}.js`,
      `src/${entry}.d.ts`,
      `src/${entry}.js.map`,
    ])
      assert.ok(files.includes(file), `${name}: ${file}`);
    assert.ok(
      files.every(
        (path) =>
          !path.includes(".intloom-prepare-") &&
          (!path.endsWith(".ts") || path.endsWith(".d.ts")),
      ),
    );
    if (kind === "workflow") {
      assert.deepEqual(manifest.permissions, ["input.read", "storage.create"]);
      assert.ok(files.includes("skills/meeting-minutes/SKILL.md"));
    }
    if (kind === "agent") {
      assert.equal(manifest.agent, undefined);
      assert.deepEqual(manifest.permissions, []);
    }
    if (name === "trip-planner") {
      assert.equal(manifest.tools.entry[0].name, "get_pace_guidance");
      assert.equal(manifest.tools.entry[0].parameters.type, "object");
      assert.ok(files.includes("skills/trip-planning/SKILL.md"));
      assert.ok(
        files.includes("skills/trip-planning/references/relaxed-pace.md"),
      );
      assert.equal(metadata.dependencies["@types/node"], undefined);
    }
    builtPackages[metadata.name] = `file:${join(scratch, packed.filename)}`;
  }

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
    'schemaVersion: "0.6"\nname: Project fixture\nentry: ./src/main.ts\nfromEntryInput: ./src/adapt.ts\nusage: project\n',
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
    import { code } from "@intloom/loom-sdk";
    export type { ProjectInput } from "./adapt.js";
    export default code({ async fn(text: string, context) {
      if (context.mode !== "run") throw new Error("Expected a Run");
      if (text === "remember") {
        await context.storage.set("draft", "this Run");
        await context.storage.set("format", "纪要", {scope:"loom"});
        return "remembered";
      }
      if (text === "recall") return JSON.stringify([
        await context.storage.get("draft"), await context.storage.get("format", {scope:"loom"})
      ]);
      await context.fs.write({ path: "project-result.txt", content: text });
      return context.workDir;
    } });
  `,
  );
  writeFileSync(
    adapterFile,
    adapterSource.replace(
      "export type ProjectInput",
      "/** @internal */\nexport type ProjectInput",
    ),
  );
  const brokenTypes = spawnSync(cli, ["check", projectAuthor], authorOptions);
  assert.equal(brokenTypes.status, 1, brokenTypes.stderr);
  assert.ok(
    brokenTypes.stderr.includes(
      `${join(projectAuthor, "src/main.ts")}: TS2614:`,
    ),
  );
  assert.match(brokenTypes.stderr, /has no exported member 'ProjectInput'/);
  assert.match(brokenTypes.stderr, /Hint: .*@internal/);
  assert.ok(!existsSync(join(projectAuthor, "dist")));
  writeFileSync(adapterFile, adapterSource);
  assert.match(
    execFileSync(cli, ["build", projectAuthor], authorOptions),
    /Built/,
  );
  const projectDist = join(projectAuthor, "dist");
  assert.equal(
    JSON.parse(readFileSync(join(projectDist, "loom.json"), "utf8")).usage,
    "project",
  );
  builtPackages[projectLoom] =
    `file:${join(scratch, packLoom(projectDist).filename)}`;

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
  const require = createRequire(
    join(tools, "node_modules/@intloom/compiler/dist/index.js"),
  );
  const tsc = join(
    dirname(require.resolve("typescript/package.json")),
    "bin/tsc",
  );
  const runtimeOptions = { cwd: runtime, env, encoding: "utf8" };
  execFileSync(process.execPath, [tsc, "-p", "tsconfig.json"], runtimeOptions);
  const starterData = join(scratch, "starter-data");
  try {
    const { runId } = JSON.parse(
      execFileSync(
        cli,
        [
          "run",
          "--package",
          starterName,
          "--global-modules-dir",
          join(runtime, "node_modules"),
          "--input",
          '{"prompt":"Ada"}',
          "--data-dir",
          starterData,
          "--json",
        ],
        runtimeOptions,
      ),
    );
    assert.ok(runId);
    const watched = execFileSync(cli, [runId, "--data-dir", starterData], {
      ...runtimeOptions,
      stdio: ["ignore", "pipe", "pipe"],
    });
    assert.equal(watched.trim(), "Hello, Ada!");
    t.diagnostic(
      "Installed dev init: fresh Code source checked, built, packed and consumed with strict declarations and a Run from the independent installation.",
    );
  } finally {
    execFileSync(
      cli,
      ["kernel", "stop", "--force", "--data-dir", starterData],
      runtimeOptions,
    );
  }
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
  const dataDir = join(scratch, "cli-data");
  try {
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
  } finally {
    execFileSync(
      cli,
      ["kernel", "stop", "--force", "--data-dir", dataDir],
      authorOptions,
    );
  }
});
