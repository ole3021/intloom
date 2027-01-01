import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { built } from "./consumer.mjs";

export async function verifyProvider(t, { author, instance }) {
  const { call, submit, outcome } = instance(t, "provider");
  const { providers } = call(["provider", "catalog"]).result;
  assert.equal(
    providers.openai_subscription.fields.authMethod.fixed,
    "chatgpt_oauth",
  );
  assert.equal(providers.openai_api_key.fields.authMethod.fixed, "api_key");
  for (const [type, source] of [
    ["minimax_china_api_key", "shared"],
    ["opencode_zen_api_key", "account"],
  ]) {
    const created = call(["provider", "add", type]).result;
    assert.equal(created.catalogSource, source);
    assert.equal(created.authMethod, "api_key");
    assert.deepEqual(created.config, {});
    const info = call(["provider", "models", type, created.instance]).result;
    if (source === "shared") {
      const m4 = info.models.find((m) => m.id === "MiniMax-M4");
      assert.equal(m4.capabilities.json, true);
      assert.equal(m4.capabilities.tools, true);
    } else {
      assert.equal(info.catalogStatus, "not_loaded");
      assert.deepEqual(info.models, []);
    }
    call(["provider", "remove", type, created.instance]);
  }
  const loom = built(
    author,
    "provider-review",
    "agent",
    'export default {kind:"agent",instructions:"Review",modelPurpose:"reasoning"}',
  );
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const type = "openai_compatible";
  const model = "team/review";
  const purpose = "reasoning";
  call([
    "provider",
    "add",
    type,
    "--id",
    "team",
    "--base-url",
    `http://127.0.0.1:${server.address().port}/v1`,
    "--protocol",
    "responses",
    "--auth-method",
    "none",
    "--model",
    model,
  ]);
  async function respond(effort, fail = false) {
    const [req, res] = await once(server, "request", {
      signal: AbortSignal.timeout(15000),
    });
    let body = "";
    for await (const chunk of req) body += chunk;
    res.setHeader("content-type", "application/json");
    if (fail) res.statusCode = 503;
    res.end(
      JSON.stringify({
        model: "deployment-42",
        status: "completed",
        reasoning: { effort: "medium" },
        usage: {
          total_tokens: 15,
          output_tokens_details: { reasoning_tokens: 0 },
        },
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: "Reviewed" }],
          },
        ],
      }),
    );
    assert.equal(req.url, "/v1/responses");
    assert.equal(req.headers.authorization, undefined);
    const payload = JSON.parse(body);
    assert.equal(payload.model, model);
    assert.deepEqual(payload.reasoning, effort ? { effort } : undefined);
  }
  for (const [target, requestedPurpose, effort] of [
    [loom, purpose, "high"],
    [loom, purpose, undefined],
  ]) {
    call([
      "config",
      "model",
      purpose,
      type,
      "team",
      model,
      ...(effort ? ["--effort", effort] : []),
    ]);
    const runId = submit(target, "--prompt", "Please review");
    await respond(effort);
    assert.equal(outcome(runId).value, "Reviewed");
    const receipt = call(["history", runId]).result.entries.find(
      (e) => e.type === "agent-receipt",
    );
    assert.equal(receipt.model, "deployment-42");
    assert.equal(receipt.effort.requested, effort);
    assert.equal(receipt.effort.reported, "medium");
    assert.equal(receipt.usage.reasoningTokens, 0);
    assert.equal(receipt.modelPurpose, requestedPurpose);
    assert.deepEqual(receipt.modelRef, {
      type,
      instance: "team",
      model,
      ...(effort && { options: { reasoningEffort: effort } }),
    });
  }
  const workflow = built(
    author,
    "provider-workflow",
    "workflow",
    `import {agent,workflow,loomInputSchema} from "@intloom/loom-sdk";
      import {z} from "@intloom/loom-sdk/zod";
      const review = agent({instructions:"Review",modelPurpose:"reasoning",modelOptions:{reasoningEffort:"low"}});
      const check = workflow({inputSchema:z.string(),outputSchema:z.string()})
        .step("again",review,{modelOptions:{reasoningEffort:"high"}, input:()=>"Review again"}).build();
      export default workflow({inputSchema:loomInputSchema,outputSchema:z.string()})
        .step("review",review,{input:({prompt})=>prompt})
        .step("check",check).build();`,
  );
  call(["provider", "update", type, "team", "--input-file", "-"], 0, {
    input: JSON.stringify({
      baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
      protocol: "responses",
      authMethod: "none",
      models: {
        [model]: {
          parameters: { reasoningEffort: { choices: ["low", "high", "none"] } },
        },
      },
    }),
  });
  call(["config", "model", purpose, type, "team", model, "--effort", "none"]);
  const saved = call(["config", "show"]).result;
  const override = ["--effort", "low", "--step-effort", "check.again=@author"];
  const plan = call(["loom", "info", workflow, ...override]).result.effortPlan;
  assert.deepEqual(
    plan.map((row) => row.step),
    ["review", "check.again"],
  );
  assert.deepEqual(
    plan.map((x) => x.effective),
    [
      { source: "run", value: "low" },
      { source: "step", value: "high" },
    ],
  );
  assert.equal(
    call(["run", workflow, "--effort", "medium", "--prompt", "Review"], 1).error
      .type,
    "validation",
  );
  const run = submit(workflow, "--prompt", "Review", ...override);
  await respond("low");
  await respond("high", true);
  assert.equal(outcome(run, 1).status.reason, "failed");
  for (const [args, effort, fail] of [
    [[], "high", true],
    [["--effort", "@service"], undefined, true],
    [["--clear-effort"], "none", false],
  ]) {
    assert.equal(call(["resume", run, ...args]).result.runId, run);
    await respond(effort, fail);
    assert.equal(
      outcome(run, fail ? 1 : 0).status.reason,
      fail ? "failed" : "completed",
    );
  }
  const receipts = call(["history", run]).result.entries.filter(
    (e) => e.type === "agent-receipt",
  );
  assert.deepEqual(receipts.at(-1).stepPath, [
    { kind: "workflow", name: "check" },
    { kind: "step", name: "again" },
  ]);
  assert.deepEqual(
    receipts.map((r) => r.effort.effective),
    [
      { source: "run", value: "low" },
      { source: "step", value: "high" },
      { source: "step", value: "high" },
      { source: "service_default" },
      { source: "settings", value: "none" },
    ],
  );
  assert.deepEqual(
    receipts.map((r) => r.usage?.totalTokens),
    [15, undefined, undefined, undefined, 15],
  );
  const { state } = call(["state", run]).result.snapshot;
  assert.equal(state.metrics.requests, 5);
  assert.equal(state.metrics.incomplete, true);
  assert.deepEqual(state.usage.totalTokens, { known: 30, reportedBy: 2 });
  assert.deepEqual(call(["config", "show"]).result, saved);
  call(["provider", "update", type, "team", "--no-models"]);
  const preview = call([
    "config",
    "show",
    "--effective",
    "--loom",
    loom,
  ]).result;
  assert.deepEqual(preview.missingPurposes, [purpose]);
  assert.equal(preview.models[purpose].source, "global");
  assert.ok(preview.models[purpose].issue);
  call(["provider", "remove", type, "team"]);
  assert.deepEqual(call(["config", "show"]).result, saved);
  const { models } = call(["config", "show", "--effective"]).result;
  assert.equal(models[purpose].model.instance, "team");
  assert.equal(models[purpose].issue, `Connection not found: ${type}/team`);
}
