// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: This test runs directly under Node, outside Turbo tasks and caching.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { archiveDependencies, root } from "./fixtures/framework-archives.mjs";

test("the 0.6 framework archives independently run the Loom examples and an installed project Loom", (t) => {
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

  function install(cwd, packages) {
    mkdirSync(cwd);
    writeFileSync(
      join(cwd, "package.json"),
      JSON.stringify({ private: true, type: "module", dependencies: packages }),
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

  const author = join(scratch, "author");
  const tripAuthorMetadata = JSON.parse(
    readFileSync(join(root, "examples/trip-planner/package.json"), "utf8"),
  );
  install(author, {
    ...dependencies,
    "@types/node": tripAuthorMetadata.devDependencies["@types/node"],
  });
  const authorOptions = { cwd: author, env, encoding: "utf8" };
  for (const item of inventory.packages) {
    const directory = join(author, "node_modules", item.name);
    const installed = JSON.parse(
      readFileSync(join(directory, "package.json"), "utf8"),
    );
    assert.equal(item.version, version);
    assert.equal(installed.version, version);
    if (
      ["@intloom/loom-sdk", "@intloom/compiler", "@intloom/kernel"].includes(
        item.name,
      )
    ) {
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
        authorOptions,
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
        spawnSync(process.execPath, [bin, "run"], authorOptions).status,
        2,
      );
    }
  }
  const cli = join(author, "node_modules/.bin/intloom");
  assert.match(execFileSync(cli, ["--help"], authorOptions), /Usage:/);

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
    assert.match(
      execFileSync(cli, ["check", project, "--details"], authorOptions),
      new RegExp(`Entry: ${kind}`),
    );
    assert.match(execFileSync(cli, ["build", project], authorOptions), /Built/);
    const dist = join(project, "dist");
    const metadata = JSON.parse(
      readFileSync(join(dist, "package.json"), "utf8"),
    );
    const manifest = JSON.parse(readFileSync(join(dist, "loom.json"), "utf8"));
    assert.equal(metadata.name, `@intloom-example/${name}`);
    assert.equal(metadata.version, version);
    assert.equal(metadata.loom, "./loom.json");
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
    'schemaVersion: "0.6"\nname: Project fixture\nentry: ./src/main.ts\nusage: project\n',
  );
  writeFileSync(
    join(projectAuthor, "src/main.ts"),
    `
    import type { CodeContext, LoomInput } from "@intloom/loom-sdk";
    export default { async fn(input: LoomInput, context: CodeContext) {
      if (context.mode !== "run") throw new Error("Expected a Run");
      await context.fs.write({ path: "project-result.txt", content: input.prompt ?? "project" });
      return context.workDir;
    } };
  `,
  );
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
        exactOptionalPropertyTypes: true,
        types: [],
      },
      files: typeFixtures,
    }),
  );
  const require = createRequire(
    join(author, "node_modules/@intloom/compiler/dist/index.js"),
  );
  const tsc = join(
    dirname(require.resolve("typescript/package.json")),
    "bin/tsc",
  );
  const runtimeOptions = { cwd: runtime, env, encoding: "utf8" };
  execFileSync(process.execPath, [tsc, "-p", "tsconfig.json"], runtimeOptions);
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
});
