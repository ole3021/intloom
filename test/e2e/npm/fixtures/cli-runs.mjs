import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { verifyCliExamples } from "./cli-examples.mjs";
import { pollTimeouts } from "./poll.mjs";

export async function verifyCliRuns({
  cli,
  author,
  runtime,
  tools,
  scratch,
  dataDir,
  env,
}) {
  const directory = join(scratch, "cli-runs");
  mkdirSync(directory);
  const scenario = join(directory, "current-scenario.json");
  const baseEnv = {
    ...env,
    npm_config_prefix: join(directory, "unused-global-prefix"),
    OPENAI_API_KEY: "offline-cli-fixture",
    INTLOOM_CLI_TEST_CASE: scenario,
    INTLOOM_CLI_LANG: "en",
    NODE_OPTIONS: `--import=${new URL("./offline-fetch.mjs", import.meta.url).href}`,
  };
  const records = [];
  function invoke(args, { input, timeout = 30_000 } = {}) {
    const completed = spawnSync(
      cli,
      [...args, "--data-dir", dataDir, "--json"],
      {
        cwd: runtime,
        env: baseEnv,
        encoding: "utf8",
        timeout,
        ...(input === undefined ? {} : { input }),
      },
    );
    assert.ifError(completed.error);
    assert.equal(completed.signal, null, completed.stderr);
    assert.ok(completed.stdout, completed.stderr);
    return { status: completed.status, output: JSON.parse(completed.stdout) };
  }
  function checked(args, status = 0, options) {
    const response = invoke(args, options);
    assert.equal(response.status, status, JSON.stringify(response.output));
    return response.output;
  }
  function resultFor(runId, status = 0) {
    for (const timeout of pollTimeouts(30_000)) {
      const read = invoke(["result", runId], { timeout });
      if (read.status === 3) {
        assert.equal(read.output.result?.status, "not-ready");
        continue;
      }
      assert.equal(read.status, status, JSON.stringify(read.output));
      assert.equal(read.output.result.outcome.runId, runId);
      return read.output.result.outcome;
    }
    assert.fail(`No Outcome for ${runId}`);
  }
  function configure(settings) {
    checked(["config", "set", "--input-file", "-"], 0, {
      input: JSON.stringify(settings),
    });
  }
  function invocation(
    name,
    args,
    {
      input,
      responses = [],
      status = 0,
      outcomeStatus = 0,
      weatherFailure = false,
    } = {},
  ) {
    const audit = join(directory, `${name}-requests.jsonl`);
    writeFileSync(audit, "");
    writeFileSync(
      scenario,
      JSON.stringify({ responses, audit, weatherFailure }),
    );
    const command = [
      "run",
      "--detach",
      ...args,
      "--env",
      "NODE_OPTIONS",
      "--env",
      "INTLOOM_CLI_TEST_CASE",
    ];
    const output = checked(command, status, { input });
    assert.equal(output.command, "run");
    if (status === 0)
      assert.deepEqual(Object.keys(output).sort(), [
        "command",
        "entryId",
        "requestId",
        "runId",
      ]);
    const result =
      status === 0 ? resultFor(output.runId, outcomeStatus) : undefined;
    const requests = readFileSync(audit, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    assert.equal(
      requests.filter(({ kind }) => kind === "model").length,
      responses.length,
    );
    return { output: result ? { ...output, result } : output, requests };
  }
  const local = (name) => join(author, name, "dist");
  // Install the offline model transport in the host; --env only configures Code.
  checked(["kernel", "start"]);
  records.push(
    ...verifyCliExamples({
      invocation,
      checked,
      configure,
      local,
      directory,
      runtime,
    }),
  );
  checked(["kernel", "stop"]);
  checked([
    "kernel",
    "start",
    "--global-modules-dir",
    join(runtime, "node_modules"),
  ]);
  const global = invocation(
    "global",
    [
      "--package",
      "@intloom/hello-loom",
      "--global-modules-dir",
      join(runtime, "node_modules"),
      "--input",
      '{"nickname":"Global CLI"}',
    ],
    { weatherFailure: true },
  );
  assert.match(global.output.result.value, /Global CLI/);
  assert.doesNotMatch(global.output.result.value, /Offline City/);
  assert.match(global.output.result.value, /weather.*unavailable/i);
  assert.deepEqual(global.requests, [{ kind: "weather" }]);
  records.push({
    result: global.output.result,
    kind: "code",
    source: "npm-global",
    executions: ["code"],
  });

  const projectName = "@intloom-fixture/project-loom";
  writeFileSync(
    join(runtime, "intloom.json"),
    JSON.stringify({
      schemaVersion: "0.6",
      looms: { [projectName]: "1.2.3" },
    }),
  );
  const discovery = spawnSync("npm", ["root", "-g"], {
    cwd: runtime,
    env: { ...env, npm_config_prefix: baseEnv.npm_config_prefix },
    encoding: "utf8",
  });
  assert.equal(discovery.status, 0, discovery.stderr);
  assert.ok(discovery.stdout.trim());
  assert.equal(existsSync(discovery.stdout.trim()), false);
  const add = ["project", "add", projectName, "--project", runtime];
  const review = checked(add, 1).result;
  assert.equal(review.status, "confirmation-required");
  assert.deepEqual(review.existingPaths, ["project-result.txt"]);
  assert.deepEqual(review.fileOperations, [
    { action: "write", kind: "file", path: "project-result.txt" },
  ]);
  assert.equal(checked([...add, "--confirm"]).result.status, "added");
  assert.equal(
    readFileSync(join(runtime, "project-result.txt"), "utf8"),
    "npm-project",
  );
  const project = invocation("project", [
    "--package",
    projectName,
    "--project",
    runtime,
    "--input",
    '{"prompt":"CLI project"}',
  ]);
  assert.equal(project.output.result.value, realpathSync(runtime));
  const invalidGlobal = invocation(
    "invalid-global",
    [
      "--package",
      projectName,
      "--project",
      runtime,
      "--global-modules-dir",
      join(directory, "missing-modules"),
    ],
    { status: 1 },
  );
  assert.match(invalidGlobal.output.error.message, /missing-modules/);
  assert.equal(
    readFileSync(join(runtime, "project-result.txt"), "utf8"),
    "CLI project",
  );
  records.push({
    result: project.output.result,
    kind: "code",
    source: "npm-project",
    executions: ["code"],
  });

  const sdk = JSON.parse(
    readFileSync(
      join(author, "node_modules/@intloom/loom-sdk/package.json"),
      "utf8",
    ),
  );
  const build = (project) => {
    const result = spawnSync(cli, ["loom", "build", project], {
      cwd: tools,
      env,
      encoding: "utf8",
      timeout: 30_000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  };
  const thinking = join(author, "cli-thinking");
  mkdirSync(thinking);
  writeFileSync(
    join(thinking, "package.json"),
    JSON.stringify({
      name: "@intloom-fixture/cli-thinking",
      version: "1.0.0",
      type: "module",
      private: true,
      dependencies: { "@intloom/loom-sdk": sdk.version },
    }),
  );
  writeFileSync(
    join(thinking, "loom.yaml"),
    'loomProtocol: "0.8"\nname: Thinking model selection\nentry: ./main.ts\n',
  );
  writeFileSync(
    join(thinking, "main.ts"),
    `import {agent} from "@intloom/loom-sdk";
    const rule = "Reply briefly";
    export default agent({ modelPurpose: "reasoning", tools: [], instructions({prompt}) {
      if (this !== undefined) throw new Error("Unexpected instructions receiver");
      return rule + ": " + prompt;
    }});`,
  );
  build(thinking);
  configure({ reasoning: { id: "openai/gpt-4o" } });
  const thinkingRun = invocation(
    "thinking-agent",
    [
      join(thinking, "dist"),
      "--input",
      '{"prompt":"Confirm the selected thinking model."}',
    ],
    {
      responses: [
        {
          includes: "Reply briefly: Confirm the selected thinking model.",
          value: "Thinking model selected.",
        },
      ],
    },
  );
  assert.equal(thinkingRun.output.result.value, "Thinking model selected.");
  records.push({
    result: thinkingRun.output.result,
    kind: "agent",
    source: "local-build",
    executions: ["agent"],
  });
  const controls = join(author, "cli-controls");
  mkdirSync(join(controls, "src"), { recursive: true });
  writeFileSync(
    join(controls, "package.json"),
    JSON.stringify({
      name: "@intloom-fixture/cli-controls",
      version: "1.0.0",
      type: "module",
      private: true,
      dependencies: { "@intloom/loom-sdk": sdk.version },
    }),
  );
  writeFileSync(
    join(controls, "loom.yaml"),
    'loomProtocol: "0.8"\nname: CLI controls\nentry: ./src/main.ts\n',
  );
  const commandScript =
    'require("node:fs").writeFileSync("command.pid.tmp",String(process.pid));require("node:fs").renameSync("command.pid.tmp","command.pid");setInterval(()=>{},1000);';
  writeFileSync(
    join(controls, "src/main.ts"),
    `import {code} from "@intloom/loom-sdk";
    export default code({async fn(input,context){
      if(input.prompt==="ask") {
        while(!await context.fs.stat({path:"permit-question"})) await new Promise(r=>setTimeout(r,20));
        return context.user.ask({mode:"confirm",question:"Continue?",allowDefer:true});
      }
      if(context.mode!=="run") throw new Error("Expected Run");
      await context.process.run({command:${JSON.stringify(process.execPath)},args:["-e",${JSON.stringify(commandScript)}],cwd:context.workDir,timeoutMs:undefined});
      return "Command ended";
    }});`,
  );
  build(controls);
  const questionRun = checked(
    [
      "run",
      "--detach",
      join(controls, "dist"),
      "--work-dir",
      directory,
      "--input-file",
      "-",
    ],
    0,
    { input: '{"prompt":"ask"}' },
  );
  const { runId } = questionRun;
  assert.ok(runId);
  assert.deepEqual(checked(["result", runId], 3).result, {
    status: "not-ready",
  });
  assert.deepEqual(
    checked(["state", runId]).result.snapshot.state.questions,
    [],
  );
  writeFileSync(join(directory, "permit-question"), "");
  let question;
  for (const timeout of pollTimeouts(15_000)) {
    const { state } = checked(["state", runId], 0, { timeout }).result.snapshot;
    [question] = state.questions;
    if (question) break;
    assert.notEqual(
      state.status.kind,
      "ended",
      `Run ${runId} ended before asking`,
    );
  }
  assert.ok(question, `No pending question for ${runId}`);
  const { questionId } = question;
  const invalidAnswer = checked(["answer", questionId, "true"], 2);
  assert.equal(invalidAnswer.error.code, "INPUT_ERROR");
  assert.equal(invalidAnswer.runId, runId);
  assert.equal(invalidAnswer.questionId, questionId);
  const deferred = checked(["answer", questionId, "/defer"]);
  assert.equal(deferred.result.question.questionId, questionId);
  assert.equal(deferred.result.question.status, "deferred");
  assert.deepEqual(checked(["kernel", "stop"], 1).result, {
    status: "confirmation-required",
  });
  checked(["answer", questionId, "/true"]);
  const answerOutcome = resultFor(runId);
  assert.deepEqual(answerOutcome.value, { status: "answered", value: true });
  assert.equal(
    checked(["answer", questionId, "/false"], 1).result.status,
    "answered",
  );
  assert.equal(
    checked(["state", runId]).result.snapshot.state.recordedQuestions[0].status,
    "answered",
  );
  const entries = checked(["history", runId]).result.entries;
  assert.equal(
    entries.filter(
      (entry) => entry.type === "answer" && entry.status === "accepted",
    ).length,
    1,
  );
  assert.deepEqual(checked(["result", runId]).result.outcome, answerOutcome);
  records.push({
    result: answerOutcome,
    kind: "code",
    source: "local-build",
    executions: ["code"],
  });

  if (process.platform !== "win32") {
    const workDir = join(directory, "interrupted-command");
    mkdirSync(workDir);
    const scenario = join(directory, "signal-scenario.json");
    writeFileSync(
      scenario,
      JSON.stringify({
        responses: [],
        audit: join(directory, "signal-requests.jsonl"),
      }),
    );
    const { runId } = checked([
      "run",
      "--detach",
      join(controls, "dist"),
      "--work-dir",
      workDir,
    ]);
    const child = spawn(cli, [runId, "--data-dir", dataDir], {
      cwd: runtime,
      env: { ...baseEnv, INTLOOM_CLI_TEST_CASE: scenario },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let commandPid;
    child.stdout.setEncoding("utf8").on("data", (value) => {
      stdout += value;
    });
    child.stderr.setEncoding("utf8").on("data", (value) => {
      stderr += value;
    });
    const closed = new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => resolve({ code, signal }));
    });
    const timeout = setTimeout(() => child.kill("SIGKILL"), 25_000);
    try {
      const marker = join(workDir, "command.pid");
      const deadline = Date.now() + 15_000;
      while (
        (!existsSync(marker) || !stderr.includes("Status: open")) &&
        child.exitCode === null &&
        child.signalCode === null &&
        Date.now() < deadline
      )
        await delay(20);
      assert.ok(existsSync(marker), stdout + stderr);
      commandPid = Number(readFileSync(marker, "utf8"));
      assert.match(
        stderr,
        /Status: open/,
        `Run ${runId} did not report open: ${stderr}`,
      );
      assert.equal(child.exitCode, null, stderr);
      assert.equal(child.signalCode, null, stderr);
      child.kill("SIGINT");
      const exit = await closed;
      assert.deepEqual(exit, { code: 130, signal: null }, stdout + stderr);
      assert.deepEqual(checked(["result", runId], 3).result, {
        status: "not-ready",
      });
      assert.equal(checked(["cancel", runId]).result.status, "requested");
      const result = resultFor(runId, 1);
      assert.equal(result.status.reason, "cancelled");
      assert.throws(() => process.kill(commandPid, 0), { code: "ESRCH" });
      commandPid = undefined;
      records.push({
        result,
        kind: "code",
        source: "local-build",
        executions: ["code"],
      });
    } finally {
      clearTimeout(timeout);
      if (child.exitCode === null && child.signalCode === null)
        child.kill("SIGKILL");
      await closed;
      if (commandPid !== undefined) {
        try {
          process.kill(commandPid, "SIGKILL");
        } catch (error) {
          assert.equal(error.code, "ESRCH");
        }
      }
    }
  }

  const expected = join(directory, "records.json");
  checked(["kernel", "stop"]);
  assert.deepEqual(checked(["kernel", "status"]).result, {
    status: "stopped",
  });
  assert.deepEqual(checked(["result", runId]).result.outcome, answerOutcome);
  checked(["kernel", "stop"]);
  writeFileSync(expected, JSON.stringify(records));
  const readback = join(runtime, "cli-readback.mjs");
  writeFileSync(
    readback,
    `import assert from "node:assert/strict";
    import {readFile} from "node:fs/promises";
    import {startServer} from "@intloom/kernel/diagnostics";
    import {runOutcomeSchema} from "@intloom/kernel/protocol";
    const [dataDir,expected]=process.argv.slice(2);
    const records=JSON.parse(await readFile(expected,"utf8"));
    const kernel=await startServer({dataDir});
    try{
      assert.equal((await kernel.listRuns({limit:records.length+1})).entries.length, records.length);
      for(const item of records){
      const result=runOutcomeSchema.parse(item.result);
      assert.deepEqual(await kernel.getRunOutcome(result.runId),{status:"ready",outcome:result});
      const run=await kernel.getRun(result.runId);
      assert.equal(run.entryKind,item.kind);assert.equal(run.phase,"finished");assert.equal(run.loom.source,item.source);
      assert.deepEqual((await kernel.getRunState(run.runId)).state.status,result.status);assert.deepEqual(run.processes,[]);assert.deepEqual(run.cleanupFailures,[]);
      if(item.input)assert.deepEqual(run.input,item.input);
      const {entries:executions}=await kernel.listExecutions({runId:result.runId});
      assert.deepEqual(executions.map(execution=>execution.kind),item.executions);
      for(const execution of executions){assert.ok(execution.completion);if(execution.kind==="agent")assert.equal(execution.completion.agent.usage.totalTokens,item.tokens ?? 15);}
      if(item.steps)assert.deepEqual(Object.keys(run.workflow.steps),item.steps);
      const history=await kernel.listHistory(result.runId);assert.equal(history.at(-1).type,"finished");
      assert.deepEqual((await kernel.getHistoryEntry(history.at(-1).historyId)).data,run.result);
      for(const file of result.files)assert.match(await readFile(file.path,"utf8"),/Ada will confirm the rollout on Friday/);
    }}finally{await kernel.stop();}
    console.log("Archived CLI Run, Execution, source binding, Step and file records passed.");`,
  );
  const persisted = spawnSync(process.execPath, [readback, dataDir, expected], {
    cwd: runtime,
    env: { ...env, NODE_OPTIONS: "" },
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.ifError(persisted.error);
  assert.equal(persisted.status, 0, persisted.stdout + persisted.stderr);
  return `Installed CLI: Hello, simple text, structured itinerary with a tool round, reviewed minutes, submit/exit, answer by ID, detach/cancel, restart and readback passed (${records.length} persisted Runs; offline model/weather responses).`;
}
