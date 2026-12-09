import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { CompilerIssue } from "@intloom/compiler";
import type { RunOptions } from "../src/run.ts";
import { runCommand } from "../src/command.ts";

function host() {
  const out: string[] = [];
  const err: string[] = [];
  const calls: string[] = [];
  return {
    out,
    err,
    calls,
    name: "intloom",
    version: "0.6.0",
    cwd: resolve("/author projects"),
    stdout: (text: string) => {
      out.push(text);
    },
    stderr: (text: string) => {
      err.push(text);
    },
    loadCompiler: async () => ({
      check: async (directory: string) => {
        calls.push(directory);
        return { passed: true } as const;
      },
      build: async () => {
        throw new Error("Unexpected build");
      },
    }),
    loadRuntime: async () => {
      throw new Error("Runtime must not load");
    },
  };
}

test("help, version and invalid arguments never load Compiler or operate on a project", async () => {
  for (const args of [
    [],
    ["--help"],
    ["-h"],
    ["help"],
    ["help", "check"],
    ["help", "run"],
    ["run", "--help"],
    ["build", "--help"],
    ["check", "my loom", "-h"],
    ["--version"],
    ["-V"],
  ]) {
    const io = host();
    io.loadCompiler = async () => {
      throw new Error("Compiler must not load");
    };
    assert.equal(await runCommand(args, io), 0, args.join(" "));
    assert.equal(io.out.length, 1);
    if (args.includes("run")) {
      assert.match(io.out[0] ?? "", /accepted Run ID/);
      assert.match(io.out[0] ?? "", /config set/);
    }
    assert.deepEqual(io.err, []);
    assert.deepEqual(io.calls, []);
  }
  for (const args of [
    ["run"],
    ["check", "--details"],
    ["build", "one", "two"],
    ["help", "missing"],
    ["--version", "extra"],
    ["--help", "extra"],
    ["run", "one", "two"],
    ["run", "one", "--package", "example"],
    ["run", "one", "--input", "{}", "--input-file", "input.json"],
    ["run", ""],
    ["run", "one", "--data-dir="],
    ["runs", "--cursor="],
    ["kernel", "status", "--data-dir="],
    ["config", "show", "--project="],
    ["run", "one", "--project", "project"],
    [
      "run",
      "--package",
      "example",
      "--project",
      "project",
      "--work-dir",
      "work",
    ],
    ["run", "one", "--model"],
    ["run", "one", "--thinking-low-model"],
    ["run", "one", "--thinking-medium-model"],
    ["run", "one", "--thinking-high-model"],
  ]) {
    const io = host();
    io.loadCompiler = async () => {
      throw new Error("Compiler must not load");
    };
    assert.equal(await runCommand(args, io), 2, args.join(" "));
    assert.deepEqual(io.out, []);
    assert.match(io.err.join("\n"), /--help/);
    assert.deepEqual(io.calls, []);
  }
});

test("run selects one explicit target and passes typed input options without loading Compiler", async () => {
  const io = host();
  const invocations: RunOptions[] = [];
  const context = {
    ...io,
    loadCompiler: async () => {
      throw new Error("Compiler must not load");
    },
    loadRuntime: async () => ({
      runLoom: async (options: RunOptions) => {
        invocations.push(options);
        return 0;
      },
    }),
  };
  assert.equal(
    await runCommand(
      [
        "run",
        "--input=-1",
        "--data-dir",
        "data",
        "--work-dir",
        "work",
        "--json",
        "--",
        "-中文 loom",
      ],
      context,
    ),
    0,
  );
  assert.deepEqual(invocations.shift(), {
    directory: resolve(io.cwd, "-中文 loom"),
    input: "-1",
    dataDir: resolve(io.cwd, "data"),
    workDir: resolve(io.cwd, "work"),
    json: true,
  });
  assert.equal(
    await runCommand(
      [
        "run",
        "--package",
        "@example/loom",
        "--project",
        "project",
        "--global-modules-dir",
        "global",
        "--input-file",
        "-",
      ],
      context,
    ),
    0,
  );
  assert.deepEqual(invocations.shift(), {
    packageName: "@example/loom",
    projectDir: resolve(io.cwd, "project"),
    globalModulesDir: resolve(io.cwd, "global"),
    inputFile: "-",
    json: false,
  });
  assert.equal(
    await runCommand(["run", "./dist", "--input-file", "input.json"], context),
    0,
  );
  assert.deepEqual(invocations.shift(), {
    directory: resolve(io.cwd, "dist"),
    inputFile: resolve(io.cwd, "input.json"),
    json: false,
  });
  for (const [target, acquire] of [
    ["standalone-loom", { name: "standalone-loom" }],
    [
      "@example/loom@2.0.0-rc.1",
      { name: "@example/loom", version: "2.0.0-rc.1" },
    ],
  ] as const) {
    assert.equal(await runCommand(["run", target], context), 0);
    assert.deepEqual(invocations.shift(), { acquire, json: false });
  }
  for (const target of ["@example/loom@latest", "name@^2", "name@"])
    assert.equal(await runCommand(["run", target], context), 2);
  assert.equal(
    await runCommand(
      [
        "run",
        "./dist",
        "--thinking-low-model",
        "openai/low",
        "--thinking-medium-model",
        "openai/medium",
        "--thinking-high-model",
        "openai/high",
      ],
      context,
    ),
    2,
  );
  assert.deepEqual(invocations, []);
  assert.match(io.err.join("\n"), /config set/);
});

test("check resolves the caller directory and supports option termination and JSON", async () => {
  for (const [args, directory, json] of [
    [["check"], ".", false],
    [["check", "中文 space", "--json"], "中文 space", true],
    [["check", "--json", "--", "-draft"], "-draft", true],
    [["check", "--", "--json"], "--json", false],
  ] as const) {
    const io = host();
    assert.equal(await runCommand(args, io), 0);
    const projectDir = resolve(io.cwd, directory);
    assert.deepEqual(io.calls, [projectDir]);
    assert.deepEqual(io.err, []);
    assert.equal(io.out.length, 1);
    if (json)
      assert.deepEqual(JSON.parse(io.out[0] ?? ""), {
        command: "check",
        projectDir,
        result: { passed: true },
      });
    else assert.equal(io.out[0], `Checked ${projectDir}`);
  }
});

test("dev init creates a new private Code package without replacing author files", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "intloom-dev-init-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const io = { ...host(), cwd };
  assert.equal(
    await runCommand(["dev", "init", "bad name", "--name", "not@valid"], io),
    2,
  );
  assert.deepEqual(await readdir(cwd), []);
  const args = ["dev", "init", "greeting", "--json"];
  const statuses = await Promise.all([
    runCommand(args, io),
    runCommand(args, io),
  ]);
  assert.deepEqual(statuses.sort(), [0, 1]);
  const directory = join(cwd, "greeting");
  const metadata = JSON.parse(
    await readFile(join(directory, "package.json"), "utf8"),
  );
  assert.equal(metadata.name, "greeting");
  assert.equal(metadata.private, true);
  assert.deepEqual(metadata.dependencies, { "@intloom/loom-sdk": io.version });
  await writeFile(join(directory, "src/main.ts"), "written by the author");
  assert.equal(await runCommand(args, io), 1);
  assert.equal(
    await readFile(join(directory, "src/main.ts"), "utf8"),
    "written by the author",
  );
  assert.deepEqual(await readdir(cwd), ["greeting"]);
  assert.deepEqual(io.calls, []);
});

test("Compiler issues preserve ordering and every diagnostic field in text and JSON", async () => {
  const issues: readonly [CompilerIssue, CompilerIssue] = [
    {
      code: "TS1234",
      file: "src/hello.ts",
      line: 8,
      column: 2,
      path: ["steps", 0, "input"],
      message: "Wrong input",
      suggestion: "Use text",
    },
    { code: "PROJECT_ERROR", message: "The second issue" },
  ];
  for (const command of ["check", "build"] as const) {
    for (const json of [false, true]) {
      const io = host();
      const result =
        command === "check"
          ? { passed: false as const, issues }
          : { built: false as const, issues };
      const compiler = {
        check: async () => ({ passed: false as const, issues }),
        build: async () => ({ built: false as const, issues }),
      };
      assert.equal(
        await runCommand([command, ...(json ? ["--json"] : [])], {
          ...io,
          loadCompiler: async () => compiler,
        }),
        1,
      );
      if (json) {
        assert.deepEqual(io.err, []);
        assert.deepEqual(JSON.parse(io.out[0] ?? ""), {
          command,
          projectDir: io.cwd,
          result,
        });
      } else {
        assert.deepEqual(io.out, []);
        assert.deepEqual(io.err, [
          `${resolve(io.cwd, "src/hello.ts")}:8:2: TS1234 (steps.0.input): Wrong input`,
          "Hint: Use text",
          "PROJECT_ERROR: The second issue",
        ]);
      }
    }
  }
});

test("a CLI dependency failure produces a bounded diagnostic and a failure exit code", async () => {
  for (const json of [false, true]) {
    const io = host();
    io.loadCompiler = async () => {
      throw new Error("Compiler installation is missing");
    };
    assert.equal(
      await runCommand(["check", ...(json ? ["--json"] : [])], io),
      1,
    );
    if (json) {
      assert.deepEqual(JSON.parse(io.out[0] ?? ""), {
        command: "check",
        projectDir: io.cwd,
        error: {
          code: "CLI_ERROR",
          message: "Compiler installation is missing",
        },
      });
      assert.deepEqual(io.err, []);
    } else
      assert.deepEqual(io.err, ["intloom: Compiler installation is missing"]);
  }
});

test("the built CLI helps without dependencies and checks/builds a real isolated author project", async (t) => {
  const scratch = await mkdtemp(join(tmpdir(), "intloom-cli-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const standalone = join(scratch, "standalone");
  await mkdir(standalone);
  await cp(new URL("../dist", import.meta.url), join(standalone, "dist"), {
    recursive: true,
  });
  await cp(
    new URL("../package.json", import.meta.url),
    join(standalone, "package.json"),
  );
  assert.match(
    execFileSync(
      process.execPath,
      [join(standalone, "dist/bin.js"), "help", "build"],
      { encoding: "utf8" },
    ),
    /distributable npm package/,
  );

  const project = join(scratch, "-中文 project");
  await mkdir(project);
  await writeFile(
    join(project, "package.json"),
    JSON.stringify({ name: "cli-fixture", version: "1.0.0", type: "module" }),
  );
  await writeFile(
    join(project, "loom.yaml"),
    'schemaVersion: "0.6"\nname: CLI Fixture\nentry: ./main.ts\n',
  );
  await writeFile(
    join(project, "main.ts"),
    'export default { kind: "code" as const, fn: () => "Ready" };\n',
  );
  const bin = fileURLToPath(new URL("../dist/bin.js", import.meta.url));
  const checked = JSON.parse(
    execFileSync(
      process.execPath,
      [bin, "check", "--json", "--", "-中文 project"],
      { cwd: scratch, encoding: "utf8" },
    ),
  );
  assert.equal(checked.result.passed, true);
  assert.deepEqual(await readdir(project), [
    "loom.yaml",
    "main.ts",
    "package.json",
  ]);
  const built = JSON.parse(
    execFileSync(process.execPath, [bin, "build", project, "--json"], {
      cwd: scratch,
      encoding: "utf8",
    }),
  );
  assert.equal(built.result.built, true);
  assert.deepEqual(
    built.result.loomJson,
    JSON.parse(await readFile(join(project, "dist/loom.json"), "utf8")),
  );
  const previous = await readFile(join(project, "dist/main.js"), "utf8");
  await writeFile(join(project, "main.ts"), "export default 42;\n");
  const failed = spawnSync(
    process.execPath,
    [bin, "build", project, "--json"],
    { cwd: scratch, encoding: "utf8" },
  );
  assert.equal(failed.status, 1);
  assert.equal(failed.stderr, "");
  assert.equal(JSON.parse(failed.stdout).result.built, false);
  assert.equal(await readFile(join(project, "dist/main.js"), "utf8"), previous);
});
