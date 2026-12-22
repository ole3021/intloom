import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { createAgentAdapter } from "../../packages/kernel/dist/executions/agent/model.js";
import { openRuntime } from "../../packages/kernel/dist/runtime.js";
import { readLoomOutcome } from "../../packages/loom-sdk/dist/index.js";
import { tripChecks } from "./trip-checks.mjs";

const examples = new URL("../../examples/", import.meta.url);
const [id, ...selected] = process.argv.slice(2);
const routes = new Map([
  ["zen", ["https://opencode.ai/inference/openai/v1", "ZEN_API_KEY"]],
  ["minimax-cn", ["https://api.minimax.cn/anthropic/v1", "MINIMAX_API_KEY"]],
  ["minimax-chat", ["https://api.minimax.cn/v1", "MINIMAX_API_KEY"]],
]);
const [provider, model] = id?.split("/") ?? [];
if (
  !routes.has(provider) ||
  !/^[\w.-]+$/.test(model ?? "") ||
  id !== `${provider}/${model}`
)
  throw Error(
    "Specify zen/MODEL, minimax-cn/MODEL or minimax-chat/MODEL and optional case names",
  );
const [url, keyName] = routes.get(provider);
const envFile = new URL("../../.env", import.meta.url);
const apiKey =
  process.env[keyName] || parseEnv(await readFile(envFile, "utf8"))[keyName];
if (!apiKey) throw Error(`Missing ${keyName}`);

const meetingSource = (name) =>
  readFile(new URL(`meeting-notes/samples/${name}.txt`, examples), "utf8");
const cases = [
  {
    name: "pace",
    loom: "trip-planner",
    limit: 2,
    prompt:
      "去苏州玩两天，第一天上午已经预约了苏州博物馆，第二天想看园林，希望少走路。请用中文安排行程。",
  },
  {
    name: "dated",
    loom: "trip-planner",
    limit: 1,
    prompt:
      "2027-03-14 在南京玩一天。上午已经预约了南京博物院，下午请安排一个活动。请用中文回答。",
  },
  {
    name: "missing",
    loom: "trip-planner",
    limit: 1,
    prompt: "我想玩一天，目的地还没定。请用中文回答。",
  },
  {
    name: "text",
    loom: "trip-planner-simple",
    limit: 1,
    prompt: "请用中文为苏州一日游各推荐一个上午和下午的活动。",
  },
  {
    name: "minutes",
    loom: "meeting-notes",
    limit: 5,
    prompt: await meetingSource("action"),
  },
  {
    name: "unrelated",
    loom: "meeting-notes",
    limit: 1,
    prompt: await meetingSource("unrelated"),
  },
];
if (selected.some((name) => !cases.some((c) => c.name === name)))
  throw Error("Unknown case name");

const guidance = (
  await readFile(
    new URL(
      "trip-planner/dist/skills/trip-planning/references/relaxed-pace.md",
      examples,
    ),
    "utf8",
  )
).trim();
const morning = /早上|早晨|上午|早间/;
const afternoon = /下午|午后/;
async function businessChecks(name, outcome, requests, agents, workflow) {
  const display = readLoomOutcome(outcome.value);
  const calls = agents.flatMap((a) => a.toolCalls ?? []);
  const common = {
    runSucceeded: outcome.status.reason === "completed",
    expectedFiles: outcome.files.length === (name === "minutes" ? 1 : 0),
    expectedAgentCount:
      name === "minutes" ? [3, 5].includes(agents.length) : agents.length === 1,
    tools:
      name === "pace"
        ? calls.length === 1 &&
          calls[0].name === "get_pace_guidance" &&
          calls[0].status === "succeeded" &&
          requests[1]?.guidance === true
        : calls.length === 0,
  };
  if (name === "text")
    return {
      ...common,
      text:
        typeof outcome.value === "string" &&
        morning.test(outcome.value) &&
        afternoon.test(outcome.value) &&
        !/<think>/i.test(outcome.value),
    };
  if (name === "unrelated")
    return {
      ...common,
      businessRejection:
        display !== undefined &&
        display.data?.reason === "not_meeting" &&
        display.summary === workflow?.steps.analyze?.reason,
    };
  if (name === "minutes") {
    const md =
      outcome.files.length === 1
        ? await readFile(outcome.files[0].path, "utf8")
        : "";
    const draft = workflow?.steps.revise ?? workflow?.steps.draft;
    const path = display?.items?.[0]?.path;
    return {
      ...common,
      bullets:
        display !== undefined &&
        display.summary ===
          draft?.bullets.map((text) => `- ${text}`).join("\n"),
      minutesLocation:
        typeof path === "string" &&
        resolve(outcome.workDir, path) === outcome.files[0]?.path,
      sections: /^## /m.test(md),
      rollout: /10\s*[%％]|百分之十/.test(md),
      ownerAndDeadline: md
        .split("\n")
        .some(
          (line) =>
            /陈/.test(line) && /周四|星期四/.test(line) && /支付/.test(line),
        ),
      dateUnconfirmed: /待定|未定|尚未确定|未确定|暂未|未敲定|不定/.test(md),
    };
  }
  return { ...common, ...tripChecks(name, display?.data) };
}

const nativeMessages = provider === "minimax-cn";
if (nativeMessages) process.env[keyName] = apiKey;
const generate = createAgentAdapter(
  nativeMessages ? id : { id, url, api: "chat", apiKey },
  id,
);
// biome-ignore lint/suspicious/noUndeclaredEnvVars: This opt-in runner executes directly under Node, outside Turbo.
const receiptsDir = process.env.INTLOOM_LIVE_RECEIPTS_DIR;
if (receiptsDir) await mkdir(receiptsDir, { recursive: true });
const dataDir = await mkdtemp(join(tmpdir(), "intloom-live-"));
const originalFetch = globalThis.fetch;
let current;
let kernel;
try {
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    if (
      !current ||
      req.url !==
        `${url}/${nativeMessages ? "messages" : "chat/completions"}` ||
      req.method !== "POST" ||
      !(
        req.headers.get("authorization") === `Bearer ${apiKey}` ||
        (nativeMessages && req.headers.get("x-api-key") === apiKey)
      )
    )
      throw Error("Unexpected provider request");
    if (current.http.length >= current.limit) {
      current.limitReached = true;
      throw Error("Scenario request limit reached");
    }
    const body = await req.clone().json();
    if (
      body.model !== model ||
      body.response_format != null ||
      body.output_config?.format != null
    )
      throw Error("Unexpected generation settings");
    const receipt = {
      status: null,
      guidance: body.messages.some((m) => {
        if (nativeMessages)
          return (
            m.role === "user" &&
            Array.isArray(m.content) &&
            m.content.some((part) => {
              if (part.type !== "tool_result") return false;
              const content = Array.isArray(part.content)
                ? part.content.map((p) => p.text ?? "").join("")
                : part.content;
              return includesGuidance(content);
            })
          );
        if (m.role !== "tool" || typeof m.content !== "string") return false;
        return includesGuidance(m.content);
      }),
    };
    current.http.push(receipt);
    const res = await originalFetch(req, { redirect: "error" });
    receipt.status = res.status;
    return res;
  };
  kernel = await openRuntime(
    { dataDir, modelOverrides: { default: { id }, reasoning: { id } } },
    async (...args) => {
      const reply = await generate(...args);
      const candidate = { ...reply.facts };
      if (current.name !== "text") {
        try {
          JSON.parse(reply.text);
          candidate.json = true;
        } catch (error) {
          candidate.json = false;
          candidate.fenced = reply.text.trimStart().startsWith("```");
          candidate.thinkTag = /<think>/i.test(reply.text);
          candidate.jsonErrorPosition =
            Number(error.message.match(/at position (\d+)/)?.[1]) || undefined;
        }
      }
      current.candidates.push(candidate);
      return reply;
    },
  );
  for (const sample of cases.filter(
    (c) => !selected.length || selected.includes(c.name),
  )) {
    current = {
      id,
      name: sample.name,
      limit: sample.limit,
      http: [],
      candidates: [],
    };
    const loaded = await kernel.resolveLoom({
      directory: fileURLToPath(new URL(`${sample.loom}/dist/`, examples)),
    });
    const { runId } = await kernel.startRun({
      loom: loaded.loom,
      input: { prompt: sample.prompt },
    });
    const timeout = setTimeout(() => {
      void kernel.cancelRun(runId, "Live validation timeout").catch(() => {});
    }, 180_000);
    let result;
    try {
      result = await kernel.waitRun(runId);
    } finally {
      clearTimeout(timeout);
    }
    const { outcome } = await kernel.getRunOutcome(runId);
    const run = await kernel.getRun(runId);
    const executions = (await kernel.listExecutions({ runId })).entries;
    const agents = executions.filter((e) => e.kind === "agent");
    const checks = await businessChecks(
      sample.name,
      outcome,
      current.http,
      agents,
      run.workflow,
    );
    checks.agentOutputsAccepted =
      agents.length > 0 &&
      agents.every((e) => e.completion?.result.status === "succeeded");
    checks.candidates =
      current.candidates.length === agents.length &&
      current.candidates.every((c) => c.json !== false);
    checks.http =
      current.http.length > 0 && current.http.every((r) => r.status === 200);
    const passed = Object.values(checks).every(Boolean);
    const summary = {
      ...current,
      runId,
      execution: result.execution,
      checks,
      ...(checks.agentOutputsAccepted &&
      !passed &&
      sample.loom === "trip-planner"
        ? { itinerary: outcome.value?.data }
        : {}),
      passed,
    };
    console.log(JSON.stringify(summary));
    if (receiptsDir) {
      const receipt = {
        summary,
        outcome,
        result,
        run,
        executions,
        files: await Promise.all(
          result.files.map(async (file) => ({
            ...file,
            content: await readFile(file.path, "utf8"),
          })),
        ),
      };
      await writeFile(
        join(receiptsDir, `${sample.name}-${runId}.json`),
        `${JSON.stringify(receipt, null, 2)}\n`,
      );
    }
    if (!passed) process.exitCode = 1;
    if (!checks.http) break;
  }
} finally {
  globalThis.fetch = originalFetch;
  try {
    await kernel?.stop();
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
}

function includesGuidance(content) {
  if (typeof content !== "string") return false;
  try {
    return JSON.parse(content).guidance?.trim() === guidance;
  } catch {
    return content.trim() === guidance;
  }
}
