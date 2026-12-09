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
import { pathToFileURL } from "node:url";
import { verifyDeliveredFile } from "./cli-deliveries.mjs";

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
  const preloader = join(directory, "offline-fetch.mjs");
  writeFileSync(
    preloader,
    `import assert from "node:assert/strict";
    import {appendFileSync,readFileSync} from "node:fs";
    const transport=globalThis.fetch;
    globalThis.fetch=async(input,init)=>{
      const request=new Request(input,init);
      if(new URL(request.url).hostname==="127.0.0.1")return transport(input,init);
      const fixture=JSON.parse(readFileSync(process.env.INTLOOM_CLI_TEST_CASE,"utf8"));
      if(request.url==="https://wttr.in/?format=j1"){
        assert.equal(process.env.OPENAI_API_KEY,undefined,"Provider credentials must stay in the CLI host");
        appendFileSync(fixture.audit,JSON.stringify({kind:"weather"})+"\\n");
        return Response.json({nearest_area:[{areaName:[{value:"Offline City"}]}],current_condition:[{temp_C:"20",weatherCode:"113"}]});
      }
      assert.equal(request.url,"https://api.openai.com/v1/responses","Unexpected network request in offline CLI verification");
      assert.equal(request.headers.get("authorization"),"Bearer offline-cli-fixture");
      const body=await request.json();
      assert.equal(body.model,"gpt-4o");
       const calls=readFileSync(fixture.audit,"utf8").trim().split("\\n").filter(Boolean).length+1;
       const next=fixture.responses[calls-1];
      assert.ok(next,"Unexpected model call");
      if(next.includes) assert.ok(JSON.stringify(body).includes(next.includes));
      appendFileSync(fixture.audit,JSON.stringify({kind:"model",call:calls})+"\\n");
      return Response.json({id:"resp_"+calls,model:body.model,status:"completed",output:[{type:"message",role:"assistant",id:"msg_"+calls,content:[{type:"output_text",text:typeof next.value==="string"?next.value:JSON.stringify(next.value),annotations:[]}]}],usage:{input_tokens:10,output_tokens:5}});
    };`,
  );
  const baseEnv = {
    ...env,
    npm_config_prefix: join(directory, "unused-global-prefix"),
    OPENAI_API_KEY: "offline-cli-fixture",
    INTLOOM_CLI_TEST_CASE: scenario,
    NODE_OPTIONS: `--import=${pathToFileURL(preloader).href}`,
  };
  const records = [];
  function invoke(args, { input } = {}) {
    const completed = spawnSync(
      cli,
      [...args, "--data-dir", dataDir, "--json"],
      {
        cwd: runtime,
        env: baseEnv,
        encoding: "utf8",
        timeout: 30_000,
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
    const deadline = Date.now() + 30_000;
    do {
      const read = invoke(["result", runId]);
      if (read.status === 3) continue;
      assert.equal(read.status, status, JSON.stringify(read.output));
      assert.equal(read.output.result.outcome.runId, runId);
      return read.output.result.outcome;
    } while (Date.now() < deadline);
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
    { input, responses = [], status = 0, outcomeStatus = 0 } = {},
  ) {
    const audit = join(directory, `${name}-requests.jsonl`);
    writeFileSync(audit, "");
    writeFileSync(scenario, JSON.stringify({ responses, audit }));
    const command = [
      "run",
      ...args,
      "--env",
      "NODE_OPTIONS",
      "--env",
      "INTLOOM_CLI_TEST_CASE",
    ];
    const output = checked(command, status, { input });
    assert.equal(output.command, "run");
    if (status === 0)
      assert.deepEqual(Object.keys(output).sort(), ["command", "runId"]);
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
  const nicknameFile = join(directory, "hello-input.json");
  writeFileSync(nicknameFile, JSON.stringify({ nickname: " CLI Ada " }));
  const hello = invocation("hello", [
    local("hello-loom"),
    "--input-file",
    nicknameFile,
  ]);
  assert.deepEqual(hello.output.result.status, {
    kind: "ended",
    reason: "completed",
  });
  assert.match(hello.output.result.value, /CLI Ada/);
  assert.match(hello.output.result.value, /Offline City/);
  assert.deepEqual(hello.requests, [{ kind: "weather" }]);
  records.push({
    result: hello.output.result,
    kind: "code",
    source: "local-build",
    exes: ["code"],
    input: { nickname: " CLI Ada " },
  });

  const prompt = "Two ideas for Suzhou.";
  const suggestion = "Morning: a garden. Afternoon: a gallery.";
  configure({ default: { id: "openai/gpt-4o" } });
  const simple = invocation(
    "simple-agent",
    [local("trip-planner-simple"), "--input-file", "-"],
    {
      input: JSON.stringify({ prompt }),
      responses: [{ includes: prompt, value: suggestion }],
    },
  );
  assert.equal(simple.output.result.value, suggestion);
  records.push({
    result: simple.output.result,
    kind: "agent",
    source: "local-build",
    exes: ["agent"],
  });

  const source = "The team agreed that Ada will confirm the rollout on Friday.";
  const original = join(directory, "original.txt");
  const meetingInput = join(directory, "meeting-input.json");
  const minutes = join(directory, "minutes");
  mkdirSync(minutes);
  writeFileSync(original, source);
  writeFileSync(meetingInput, JSON.stringify({ files: [original] }));
  const emptyFile = join(directory, "empty-meeting.txt");
  writeFileSync(emptyFile, "");
  const emptyMeeting = [
    local("meeting-notes"),
    "--input",
    JSON.stringify({ files: [emptyFile] }),
  ];
  configure({});
  for (const [scenario, args] of [
    ["trip", [local("trip-planner"), "--input", JSON.stringify({ prompt })]],
    ["meeting", [local("meeting-notes"), "--input-file", meetingInput]],
    ["empty-meeting", emptyMeeting],
  ]) {
    const { output, requests } = invocation(`missing-model-${scenario}`, args, {
      status: 1,
    });
    assert.deepEqual(output, {
      command: "run",
      error: {
        code: "CLI_ERROR",
        message: "Missing model configuration: default",
        details: { missingModels: ["default"] },
      },
    });
    assert.deepEqual(requests, []);
  }
  configure({ default: { id: "openai/gpt-4o" } });
  const retried = invocation("empty-meeting-configured", emptyMeeting);
  assert.equal(retried.output.result.status.reason, "completed");
  assert.equal(
    retried.output.result.value.summary,
    "The selected file contains no meeting text.",
  );
  assert.deepEqual(retried.requests, []);
  records.push({
    result: retried.output.result,
    kind: "workflow",
    source: "local-build",
    exes: ["code"],
    steps: ["prepare"],
  });
  const meeting = invocation(
    "meeting",
    [
      local("meeting-notes"),
      "--input-file",
      meetingInput,
      "--work-dir",
      minutes,
    ],
    {
      responses: [
        {
          includes: source,
          value: {
            valid: true,
            type: "action",
            reason: "The team assigned a follow-up.",
          },
        },
        {
          includes: source,
          value: {
            title: "CLI archive review",
            bullets: ["Confirm the rollout on Friday."],
            sections: [
              {
                heading: "Actions",
                points: ["Ada will confirm the rollout on Friday."],
              },
            ],
          },
        },
        {
          includes: "Independently compare",
          value: { passed: true, issues: [] },
        },
      ],
    },
  );
  assert.deepEqual(meeting.output.result.status, {
    kind: "ended",
    reason: "completed",
  });
  assert.equal(
    meeting.output.result.value.summary,
    "- Confirm the rollout on Friday.",
  );
  assert.equal(meeting.output.result.workDir, realpathSync(minutes));
  assert.equal(
    join(
      meeting.output.result.workDir,
      meeting.output.result.value.items[0].path,
    ),
    meeting.output.result.files[0].path,
  );
  assert.equal(meeting.output.result.files.length, 1);
  assert.match(
    readFileSync(meeting.output.result.files[0].path, "utf8"),
    /Ada will confirm the rollout on Friday/,
  );
  await verifyDeliveredFile({
    cli,
    dataDir,
    directory,
    env: baseEnv,
    outcome: meeting.output.result,
  });
  assert.deepEqual(
    checked(["result", meeting.output.result.runId]).result.outcome,
    meeting.output.result,
  );
  records.push({
    result: meeting.output.result,
    kind: "workflow",
    source: "local-build",
    exes: ["code", "agent", "agent", "agent", "code"],
    steps: ["prepare", "analyze", "draft", "review", "save"],
  });

  checked(["kernel", "stop"]);
  checked([
    "kernel",
    "start",
    "--global-modules-dir",
    join(runtime, "node_modules"),
  ]);
  const global = invocation("global", [
    "--package",
    "@intloom-example/hello-loom",
    "--global-modules-dir",
    join(runtime, "node_modules"),
    "--input",
    '{"nickname":"Global CLI"}',
  ]);
  assert.match(global.output.result.value, /Global CLI/);
  assert.deepEqual(global.requests, [{ kind: "weather" }]);
  records.push({
    result: global.output.result,
    kind: "code",
    source: "npm-global",
    exes: ["code"],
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
    exes: ["code"],
  });

  const invalidJson = invocation(
    "invalid-json",
    [local("hello-loom"), "--input", "{"],
    { status: 2 },
  );
  assert.equal(invalidJson.output.result, undefined);
  const invalidInput = invocation(
    "invalid-input",
    [local("hello-loom"), "--input", '{"nickname":" "}'],
    { outcomeStatus: 1 },
  );
  assert.equal(invalidInput.output.result.error.type, "validation");
  records.push({
    result: invalidInput.output.result,
    kind: "code",
    source: "local-build",
    exes: [],
  });

  const controls = join(author, "cli-controls");
  mkdirSync(join(controls, "src"), { recursive: true });
  const sdk = JSON.parse(
    readFileSync(
      join(author, "node_modules/@intloom/loom-sdk/package.json"),
      "utf8",
    ),
  );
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
    'schemaVersion: "0.6"\nname: Thinking model selection\nentry: ./main.ts\n',
  );
  writeFileSync(
    join(thinking, "main.ts"),
    `import {agent} from "@intloom/loom-sdk";
    const rule = "Reply briefly";
    export default agent({ thinking: "high", tools: [], instructions({prompt}) {
      if (this !== undefined) throw new Error("Unexpected instructions receiver");
      return rule + ": " + prompt;
    }});`,
  );
  const thinkingBuild = spawnSync(cli, ["build", thinking], {
    cwd: tools,
    env,
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.ifError(thinkingBuild.error);
  assert.equal(
    thinkingBuild.status,
    0,
    thinkingBuild.stdout + thinkingBuild.stderr,
  );
  configure({ thinkingHigh: { id: "openai/gpt-4o" } });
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
    exes: ["agent"],
  });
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
    'schemaVersion: "0.6"\nname: CLI controls\nentry: ./src/main.ts\n',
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
  const built = spawnSync(cli, ["build", controls], {
    cwd: tools,
    env,
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.ifError(built.error);
  assert.equal(built.status, 0, built.stdout + built.stderr);
  const questionRun = checked(
    [
      "run",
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
  const deadline = Date.now() + 15_000;
  while (!question && Date.now() < deadline)
    [question] = checked(["state", runId]).result.snapshot.state.questions;
  assert.ok(question);
  const { questionId } = question;
  const invalidAnswer = checked(["answer", questionId, "true"], 2);
  assert.ok(invalidAnswer.error.message.includes(questionId));
  const deferred = checked(["answer", questionId, "/defer"]);
  assert.equal(deferred.result.question.questionId, questionId);
  assert.equal(deferred.result.question.status, "deferred");
  assert.match(checked(["kernel", "stop"], 1).error.message, /--force/);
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
    exes: ["code"],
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
        exes: ["code"],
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
    import {startServer} from "@intloom/kernel";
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
      const {entries:exes}=await kernel.listExes({runId:result.runId});
      assert.deepEqual(exes.map(exe=>exe.kind),item.exes);
      for(const exe of exes){assert.ok(exe.completion);if(exe.kind==="agent")assert.equal(exe.completion.agent.usage.totalTokens,15);}
      if(item.steps)assert.deepEqual(Object.keys(run.workflow.steps),item.steps);
      const history=await kernel.listHistory(result.runId);assert.equal(history.at(-1).type,"finished");
      assert.deepEqual((await kernel.getHistoryEntry(history.at(-1).historyId)).data,run.result);
      for(const file of result.files)assert.match(await readFile(file.path,"utf8"),/Ada will confirm the rollout on Friday/);
    }}finally{await kernel.stop();}
    console.log("Archived CLI Run, EXE, source binding, Step and file records passed.");`,
  );
  const persisted = spawnSync(process.execPath, [readback, dataDir, expected], {
    cwd: runtime,
    env: { ...env, NODE_OPTIONS: "" },
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.ifError(persisted.error);
  assert.equal(persisted.status, 0, persisted.stdout + persisted.stderr);
  return `Installed CLI: submit/exit, answer by ID, detach/cancel, restart and readback passed (${records.length} persisted Runs; offline model/weather responses).`;
}
