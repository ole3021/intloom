import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  access,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const secret = "live-receipt-test-key-must-not-be-saved";
const analysis = { valid: true, type: "action", reason: "A rollout review." };
const draft = {
  title: "灰度评审",
  bullets: ["先灰度10%，上线日期未定。"],
  sections: [{ heading: "行动", points: ["陈将在周四提交支付回归结果。"] }],
};
const approved = { passed: true, issues: [] };
const rejected = {
  passed: false,
  issues: [
    {
      problem: "Missing constraint",
      basis: "Original text",
      revision: "Keep the constraint",
    },
  ],
};

test("live receipts retain business evidence only when requested and survive temporary cleanup", async (t) => {
  const scratch = await realpath(
    await mkdtemp(join(tmpdir(), "intloom-live-receipts-")),
  );
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const preload = join(scratch, "provider.mjs");
  await writeFile(
    preload,
    `import assert from "node:assert/strict";
const replies = JSON.parse(process.env.INTLOOM_LIVE_TEST_REPLIES);
let count = 0;
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  assert.equal(request.url, "https://opencode.ai/inference/openai/v1/chat/completions");
  assert.equal(request.headers.get("authorization"), "Bearer " + process.env.ZEN_API_KEY);
  const body = await request.json();
  assert.equal(body.model, "receipt-fixture");
  const reply = replies[count++];
  assert.ok(reply, "Unexpected model request");
  return Response.json({
    id: "chatcmpl_receipt_" + count,
    object: "chat.completion",
    created: 0,
    model: body.model,
    choices: [{index: 0, message: {role: "assistant", content: typeof reply === "string" ? reply : JSON.stringify(reply)}, finish_reason: "stop"}],
    usage: {prompt_tokens: 10, completion_tokens: 5, total_tokens: 15},
  }, {headers: {"x-review-receipt-token": "provider-response-marker"}});
};
process.on("exit", () => assert.equal(count, replies.length));
`,
  );

  const receipts = join(scratch, "receipts");
  function run(name, replies, retain) {
    const env = {
      ...process.env,
      ZEN_API_KEY: secret,
      INTLOOM_LIVE_TEST_REPLIES: JSON.stringify(replies),
      TMPDIR: scratch,
      TMP: scratch,
      TEMP: scratch,
    };
    delete env.INTLOOM_LIVE_RECEIPTS_DIR;
    if (retain) env.INTLOOM_LIVE_RECEIPTS_DIR = receipts;
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        preload,
        "test/live/agent-examples.mjs",
        "zen/receipt-fixture",
        name,
      ],
      { cwd: root, env, encoding: "utf8", timeout: 30_000 },
    );
    assert.equal(result.error, undefined);
    assert.equal(result.signal, null);
    const output = result.stdout.trim();
    assert.ok(output, result.stderr);
    return { ...result, summary: JSON.parse(output) };
  }

  const success = run("minutes", [analysis, draft, approved], true);
  assert.equal(success.status, 0, success.stderr);
  const receipt = JSON.parse(
    await readFile(
      join(receipts, `minutes-${success.summary.runId}.json`),
      "utf8",
    ),
  );
  assert.deepEqual(receipt.summary, success.summary);
  assert.equal(receipt.summary.http.length, 3);
  assert.deepEqual(receipt.run.workflow.steps.draft, draft);
  assert.deepEqual(receipt.run.workflow.steps.review, approved);
  assert.deepEqual(
    receipt.executions.map((execution) => execution.kind),
    ["code", "agent", "agent", "agent", "code"],
  );
  assert.equal(receipt.files.length, 1);
  assert.ok(receipt.files[0].content.includes(receipt.outcome.value.summary));
  assert.match(receipt.files[0].content, /## 行动/);
  assert.equal(receipt.files[0].path, receipt.result.files[0].path);
  await assert.rejects(access(receipt.files[0].path), { code: "ENOENT" });
  await assert.rejects(access(receipt.run.workDir), { code: "ENOENT" });

  const revised = { ...draft, bullets: ["保留已确认的限制。"] };
  const refusal = run(
    "minutes",
    [analysis, draft, rejected, revised, rejected],
    true,
  );
  assert.equal(refusal.status, 1, refusal.stderr);
  const refused = JSON.parse(
    await readFile(
      join(receipts, `minutes-${refusal.summary.runId}.json`),
      "utf8",
    ),
  );
  assert.equal(refused.summary.http.length, 5);
  assert.deepEqual(refused.outcome.status, {
    kind: "ended",
    reason: "completed",
  });
  assert.deepEqual(refused.outcome.value.items, [
    { label: "Missing constraint", text: "Keep the constraint" },
  ]);
  assert.deepEqual(refused.run.workflow.steps.draft, draft);
  assert.deepEqual(refused.run.workflow.steps.revise, revised);
  assert.deepEqual(refused.executions.at(-1).completion.value, rejected);
  assert.deepEqual(refused.files, []);

  const ordinary = run("text", ["上午：园林。下午：画廊。"], false);
  assert.equal(ordinary.status, 0, ordinary.stderr);
  assert.equal(ordinary.summary.http.length, 1);
  const names = await readdir(receipts);
  assert.equal(names.length, 2);
  assert.ok(!names.some((name) => name.includes(ordinary.summary.runId)));
  assert.deepEqual(
    (await readdir(scratch)).filter((name) => name.startsWith("intloom-live-")),
    [],
  );
  for (const name of names) {
    const content = await readFile(join(receipts, name), "utf8");
    assert.ok(!content.includes(secret));
    assert.doesNotMatch(
      content,
      /x-review-receipt-token|provider-response-marker|authorization|apiKey|ZEN_API_KEY|INTLOOM_LIVE_TEST_REPLIES/,
    );
  }
});
