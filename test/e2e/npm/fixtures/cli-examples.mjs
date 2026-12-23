import assert from "node:assert/strict";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { verifyDeliveredFile } from "./cli-deliveries.mjs";
import {
  itinerary,
  needsInfo,
  source,
  meetingReplies,
} from "./example-data.mjs";

export function verifyCliExamples({
  invocation,
  checked,
  configure,
  local,
  directory,
  runtime,
}) {
  const records = [];
  function record(result, kind, options = {}) {
    records.push({
      result,
      kind,
      source: "local-build",
      executions: [kind],
      ...options,
    });
  }
  const start = checked(["loom", "info", local("hello-loom")]).result;
  assert.equal(start.input.schema.properties.nickname.type, "string");
  assert.equal(start.input.display.fields.nickname.placeholder, "Ada");
  const meetingInfo = checked(["loom", "info", local("meeting-notes")]).result;
  assert.equal(meetingInfo.input.display.fields.prompt.control, "multiline");
  assert.equal(meetingInfo.input.display.fields.files.control, "file");
  const config = checked([
    "config",
    "show",
    "--effective",
    "--loom",
    local("trip-planner"),
  ]).result;
  assert.deepEqual(config.missingPurposes, ["default"]);
  const missing = checked(
    ["run", local("trip-planner-simple"), "--prompt", "A walk"],
    1,
  );
  assert.deepEqual(missing.error.details.missingPurposes, ["default"]);
  assert.equal(missing.runId, undefined);
  assert.deepEqual(checked(["runs"]).result.entries, []);
  const nicknameFile = "nickname.json";
  writeFileSync(
    join(runtime, nicknameFile),
    JSON.stringify({ nickname: " CLI Ada " }),
  );
  const { output: hello, requests: weather } = invocation("hello", [
    local("hello-loom"),
    "--input-file",
    nicknameFile,
  ]);
  assert.deepEqual(hello.result.status, {
    kind: "ended",
    reason: "completed",
  });
  assert.match(hello.result.value, /CLI Ada/);
  assert.match(hello.result.value, /Offline City/);
  assert.deepEqual(weather, [{ kind: "weather" }]);
  record(hello.result, "code", { input: { nickname: " CLI Ada " } });

  const prompt = "Two ideas for Suzhou.";
  const suggestion = "Morning: a garden. Afternoon: a gallery.";
  configure({ default: { id: "openai/gpt-4o" } });
  const { output: simple } = invocation(
    "simple-agent",
    [local("trip-planner-simple"), "--input-file", "-"],
    {
      input: JSON.stringify({ prompt }),
      responses: [{ includes: prompt, value: suggestion }],
    },
  );
  assert.equal(simple.result.value, suggestion);
  const [agent] = checked(["state", simple.runId]).result.snapshot.state
    .executions;
  const { execution } = checked([
    "history",
    simple.runId,
    "--execution",
    agent.executionId,
  ]).result;
  assert.equal(execution.completion.value, suggestion);
  assert.equal(execution.completion.agent.usage.totalTokens, 15);
  record(simple.result, "agent");

  const { output: clarification } = invocation(
    "trip-question",
    [local("trip-planner"), "--prompt", "Destination undecided"],
    { responses: [{ includes: "Destination undecided", value: needsInfo }] },
  );
  assert.deepEqual(clarification.result.value.data, needsInfo);
  assert.deepEqual(
    checked(["state", clarification.runId]).result.snapshot.state.questions,
    [],
  );
  checked(["resume", clarification.runId], 1);
  record(clarification.result, "agent");

  const { output: unsupported, requests } = invocation(
    "unsupported-attachment",
    [
      local("trip-planner-simple"),
      "--prompt",
      "A walk",
      "--attach-file",
      nicknameFile,
    ],
    { outcomeStatus: 1 },
  );
  assert.match(unsupported.result.error.message, /attached input resources/);
  assert.deepEqual(
    checked(["state", unsupported.runId]).result.snapshot.state.executions,
    [],
  );
  assert.deepEqual(requests, []);
  record(unsupported.result, "agent", { executions: [] });

  const tripPrompt = "One day in Suzhou at a balanced pace.";
  const { output: trip } = invocation(
    "trip",
    [local("trip-planner"), "--prompt", tripPrompt],
    {
      responses: [
        {
          includes: tripPrompt,
          tool: { name: "get_pace_guidance", args: { pace: "balanced" } },
        },
        { includes: "Choose a morning and afternoon anchor", value: itinerary },
      ],
    },
  );
  assert.equal(trip.result.status.reason, "completed");
  assert.deepEqual(trip.result.value.data, itinerary);
  assert.equal(trip.result.value.items[0].label, "Day 1");
  assert.deepEqual(checked(["receipt", trip.requestId]).result, {
    status: "found",
    requestId: trip.requestId,
    runId: trip.runId,
  });
  assert.deepEqual(
    checked(["history", trip.runId])
      .result.entries.filter(({ type }) => type === "tool-call")
      .map(({ status }) => status),
    ["running", "succeeded"],
  );
  record(trip.result, "agent", { tokens: 30 });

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
    const missingPurposes =
      scenario === "trip" ? ["default"] : ["reasoning", "default"];
    assert.ok(output.requestId);
    assert.deepEqual(output, {
      requestId: output.requestId,
      command: "run",
      error: {
        code: "CLI_ERROR",
        type: "validation",
        message: `Missing model configuration: ${missingPurposes.join(", ")}`,
        info: "Configure the listed model purposes for this Loom before running it.",
        details: { missingPurposes },
      },
    });
    assert.deepEqual(requests, []);
  }
  configure({
    default: { id: "openai/gpt-4o" },
    reasoning: { id: "openai/gpt-4o" },
  });
  const extra = checked(
    ["run", local("meeting-notes"), "--file", original, "--file", emptyFile],
    2,
  );
  assert.match(extra.error.message, /files: 1/);
  assert.equal(extra.runId, undefined);
  const retried = invocation("empty-meeting-configured", emptyMeeting);
  assert.equal(retried.output.result.status.reason, "completed");
  assert.equal(
    retried.output.result.value.summary,
    "The selected file contains no meeting text.",
  );
  assert.deepEqual(retried.requests, []);
  assert.deepEqual(retried.output.result.value.data, {
    delivered: false,
    reason: "empty_input",
  });
  record(retried.output.result, "workflow", {
    executions: ["code"],
    steps: ["prepare", "explain"],
  });
  const { output: meeting } = invocation(
    "meeting",
    [local("meeting-notes"), "--file", original, "--work-dir", minutes],
    {
      responses: meetingReplies.map((value, index) => ({
        includes: index === 2 ? "Independently compare" : source,
        value,
      })),
    },
  );
  assert.deepEqual(meeting.result.status, {
    kind: "ended",
    reason: "completed",
  });
  assert.equal(
    meeting.result.value.summary,
    "- Confirm the rollout on Friday.",
  );
  assert.equal(meeting.result.workDir, realpathSync(minutes));
  assert.equal(
    join(meeting.result.workDir, meeting.result.value.items[0].path),
    meeting.result.files[0].path,
  );
  assert.equal(meeting.result.files.length, 1);
  assert.deepEqual(meeting.result.value.data, {
    delivered: true,
    reason: "delivered",
  });
  assert.match(
    readFileSync(meeting.result.files[0].path, "utf8"),
    /Ada will confirm the rollout on Friday/,
  );
  verifyDeliveredFile({
    checked,
    directory,
    outcome: meeting.result,
  });
  assert.deepEqual(
    checked(["result", meeting.result.runId]).result.outcome,
    meeting.result,
  );
  record(meeting.result, "workflow", {
    executions: ["code", "agent", "agent", "agent", "code"],
    steps: ["prepare", "analyze", "draft", "review", "save"],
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
  record(invalidInput.output.result, "code", { executions: [] });

  return records;
}
