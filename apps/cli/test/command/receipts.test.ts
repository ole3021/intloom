import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgentFacts, HistorySummary } from "@intloom/kernel";
import type { RunState, RunOutcome } from "@intloom/kernel/protocol";
import { outcome, readLoomOutcome } from "@intloom/loom-sdk";
import { formatStepPath } from "@intloom/loom-sdk/framework";
import { common } from "../../src/i18n/common.ts";
import { messages as m } from "../../src/command/messages.ts";
import {
  historyText,
  stateText,
  outcomeText,
} from "../../src/command/run-text.ts";

const runId = "10000000-0000-4000-8000-000000000001";
const executionId = "20000000-0000-4000-8000-000000000002";
const at = "2026-04-11T01:01:01Z";
const flags = { json: false, failures: false };
const pkg = { name: "notes", version: "1.0.0" };
const t = m.effort;

test("file receipts remain distinct from the business summary and plain text", () => {
  const result: RunOutcome = {
    status: { kind: "ended", reason: "completed" },
    runId,
    workDir: "/notes",
    outputs: { status: "none", issues: [], result: {}, current: {} },
    files: [],
    value: outcome({
      summary: "Review failed",
      data: { delivered: false, reason: "review_failed" },
    }),
  };
  const human = outcomeText(result, flags, readLoomOutcome);
  assert.ok(human.includes(common.noDelivery));
  assert.ok(human.includes("Review failed"));
  assert.ok(
    !outcomeText(
      { ...result, value: "Hello" },
      flags,
      readLoomOutcome,
    ).includes(common.noDelivery),
  );
  assert.ok(
    !outcomeText(result, flags, readLoomOutcome, "value").includes(
      common.noDelivery,
    ),
  );
  const recorded = outcomeText(
    {
      ...result,
      value: outcome({ summary: "Reviewed" }),
      files: [{ change: "created", path: "/notes/minutes.md" }],
    },
    flags,
    readLoomOutcome,
  );
  assert.ok(recorded.includes(m.fileCount({ count: 1 })));
  assert.ok(!recorded.includes(common.noDelivery));
});

test("foreground results preserve falsy values, distinguish hints and link to untruncated results", () => {
  const result: RunOutcome = {
    status: { kind: "ended", reason: "completed" },
    runId,
    workDir: "/notes",
    outputs: { status: "none", issues: [], result: {}, current: {} },
    files: [],
  };
  const render = (changes: Partial<RunOutcome>) =>
    outcomeText(
      { ...result, ...changes },
      { ...flags, dataDir: "/my dir" },
      readLoomOutcome,
      "run",
    );
  assert.deepEqual(render({}), [m.emptyResult]);
  for (const value of [null, false, 0, ""])
    assert.deepEqual(render({ value }), [JSON.stringify(value)]);
  const summary = outcome({
    summary: "Draft only",
    items: [{ label: "Notes", text: "Suggested location", path: "draft.md" }],
  });
  const hints = render({ value: summary });
  assert.match(String(hints[0]), /Draft only[\s\S]+draft.md/);
  assert.ok(hints.includes(common.noDelivery));
  const report = "note ".repeat(200);
  assert.deepEqual(render({ value: report }), [report]);
  assert.deepEqual(render({ value: outcome({ summary: report }) }), [
    report,
    common.noDelivery,
  ]);
  const long = render({
    value: { report },
    files: Array.from({ length: 6 }, (_, i) => ({
      path: `/notes/${i}.md`,
      change: "created",
    })),
  });
  const commands = long.flatMap((line) =>
    typeof line === "object" && "command" in line ? [line.command] : [],
  );
  assert.equal(commands.length, 2);
  assert.ok(
    commands[0]?.includes(`result ${runId} --value --data-dir '/my dir'`),
  );
  assert.ok(
    commands[1]?.includes(`result ${runId} --files --data-dir '/my dir'`),
  );
  const incomplete = render({
    outputs: {
      status: "incomplete",
      issues: [{ path: "/notes/missing", name: "notes", reason: "missing" }],
      result: {},
      current: {},
    },
  });
  assert.ok(incomplete.join("\n").includes("/notes/missing"));
  assert.ok(incomplete.join("\n").includes(m.incomplete));
});

function receiptViews(facts: AgentFacts) {
  const stepPath = [
    { kind: "loop", name: "documents", index: 16 },
    { kind: "workflow", name: "review" },
    { kind: "step", name: "check" },
  ] as const;
  const entry = {
    type: "agent-receipt",
    historyId: 1,
    runId,
    at,
    stepPath,
  } as const;
  const events = Array.from(
    { length: 13 },
    (_, i): HistorySummary => ({
      type: "step",
      historyId: 2 + i,
      runId,
      at,
      name: "save",
      action: "started",
    }),
  );
  const summary = historyText(
    {
      status: "found",
      entries: [{ ...entry, executionId, ...facts }, ...events],
    },
    runId,
    flags,
    formatStepPath,
  );
  assert.ok(Array.isArray(summary));
  const detail = historyText(
    {
      status: "found",
      entry: { ...entry, data: { executionId, facts } },
    },
    runId,
    flags,
    formatStepPath,
  );
  const execution = historyText(
    {
      status: "found",
      execution: {
        mode: "run",
        stepPath,
        runId,
        executionId,
        package: pkg,
        kind: "agent",
        createdAt: at,
        input: "long input ".repeat(100),
        completion: {
          result: { status: "succeeded" },
          completedAt: at,
          agent: facts,
        },
      },
    },
    runId,
    flags,
    formatStepPath,
  );
  return [summary.join("\n"), String(detail), String(execution)];
}

test("History keeps earlier Agent receipts and distinguishes a reported effort from the request", () => {
  const views = receiptViews({
    model: "writer",
    effort: {
      modelPurpose: "default",
      step: "draft",
      effective: { source: "run", value: "low" },
      requested: "low",
      reported: "medium",
    },
    usage: { reasoningTokens: 0, outputTokens: 41 },
  });
  for (const view of views) {
    assert.ok(view.includes("documents[16].review.check"), view);
    assert.ok(view.includes(`${t.request} low`), view);
    assert.ok(view.includes(`${t.reported} medium`), view);
    assert.ok(view.includes(`${t.tokens} 0`), view);
  }
});

test("History distinguishes service default, missing facts and old requests", () => {
  const model = "writer";
  for (const view of receiptViews({
    model,
    effort: {
      modelPurpose: "default",
      effective: { source: "service_default" },
      reported: "high",
    },
  })) {
    assert.ok(view.includes(`${t.request} ${t.service_default}`));
    assert.ok(view.includes(`${t.reported} high`));
    assert.ok(view.includes(`${t.tokens} ${t.unreported}`));
  }
  for (const view of receiptViews({
    model,
    effort: {
      modelPurpose: "default",
      effective: { source: "settings", value: "low" },
    },
    usage: { outputTokens: 30 },
  })) {
    assert.ok(view.includes(`${t.request} low`));
    assert.ok(view.includes(`${t.reported} ${t.unreported}`));
    assert.ok(view.includes(`${t.tokens} ${t.unreported}`));
  }
  for (const view of receiptViews({ model, usage: { reasoningTokens: 15 } })) {
    assert.ok(!view.includes(t.service_default));
    assert.ok(view.includes(`${t.tokens} 15`));
  }
  for (const view of receiptViews({
    model,
    modelRef: {
      type: "openai_api_key",
      instance: "test",
      model,
      options: { reasoningEffort: "high" },
    },
  })) {
    assert.ok(view.includes(`${t.request} high`));
    assert.ok(view.includes(`${t.reported} ${t.unreported}`));
  }
});

test("state shows committed rounds, elapsed time and partial usage outside the questions view", () => {
  const state: RunState = {
    runId,
    loom: {
      ...pkg,
      source: "local-build",
      directory: "/tmp/notes",
      loomProtocol: "0.8",
    },
    createdAt: at,
    updatedAt: at,
    entryKind: "workflow",
    status: { kind: "ended", reason: "completed" },
    phase: "finished",
    resultReady: true,
    executions: [],
    questions: [],
    files: [],
    cleanupFailures: [],
    agentExecutionCount: 3,
    workflow: {
      next: null,
      loop: {
        name: "rows",
        label: "Batches",
        completed: 18,
        index: 17,
        total: 19,
        finished: true,
      },
    },
    elapsedMs: 100,
    timing: { executionMs: 70, waitingMs: 20, pausedMs: 10 },
    metrics: {
      generations: 4,
      corrections: 1,
      requests: 6,
      toolCalls: 2,
      modelMs: 42,
      incomplete: true,
    },
    usage: {
      reasoningTokens: { known: 0, reportedBy: 2 },
      totalTokens: { known: 150, reportedBy: 2 },
    },
  };
  const lines = stateText(state, { json: false, questions: false }).join("\n");
  assert.ok(lines.includes(`${t.tokens}  0`));
  assert.ok(lines.includes(t.coverage(2, 3)));
  assert.ok(lines.includes(`Batches  ${m.loopProgress(undefined, 18, 19)}`));
  assert.ok(lines.includes(`${m.modelStats}  3 / 4 / 1 / 6 / 2`));
  assert.ok(lines.includes(m.incompleteUsage));
  assert.ok(
    lines.includes(`${m.knownTokens}  ${t.unreported} / ${t.unreported} / 150`),
  );
  assert.ok(lines.includes(`${m.durations}  100 / 70 / 20 / 10 / 42`));
  const repeat = stateText(
    {
      ...state,
      workflow: {
        next: null,
        loop: {
          name: "passes",
          index: 2,
          completed: 3,
          max: 5,
          finished: true,
        },
      },
    },
    { json: false, questions: false },
  );
  assert.ok(repeat.includes(`passes  ${m.repeatProgress(undefined, 3, 5)}`));
  const questions = stateText(state, { json: false, questions: true }).join(
    "\n",
  );
  assert.ok(!questions.includes(t.tokens));
  assert.ok(!questions.includes(m.knownTokens));
  assert.ok(!questions.includes("Batches"));
});
