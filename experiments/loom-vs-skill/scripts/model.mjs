import { spawn } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
  appendFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const experimentRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const budgetFile = join(experimentRoot, "logs/live-budget.json");
const model = "gpt-6-astra";
const limits = {
  calls: 45,
  inputTokens: 1_000_000,
  outputTokens: 64_000,
  sensitivityUsd: 20,
};
const sensitivityRates = { inputUsdPerMillion: 20, outputUsdPerMillion: 120 };
const sensitivityCost = (input, output) =>
  (input * 20 + output * 120) / 1_000_000;

function sanitize(text) {
  return text
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/\b(?:sk|sess)-[A-Za-z0-9_-]{12,}\b/g, "[REDACTED]")
    .replace(
      /((?:api[_-]?key|auth[_-]?token|password|secret)\s*[:=]\s*)[^\s,;}]+/gi,
      "$1[REDACTED]",
    );
}

async function readBudget() {
  try {
    return JSON.parse(await readFile(budgetFile, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const probe = JSON.parse(
    await readFile(
      join(experimentRoot, "logs/audit-codex-model-probe.json"),
      "utf8",
    ),
  );
  const usage = probe.usage.at(-1) ?? {};
  const inputTokens = usage.input_tokens ?? 0;
  const outputTokens = usage.output_tokens ?? 0;
  return {
    schemaVersion: 1,
    calls: 1,
    inputTokens,
    outputTokens,
    cachedInputTokens: usage.cached_input_tokens ?? 0,
    reasoningOutputTokens: usage.reasoning_output_tokens ?? 0,
    sensitivityCostUsd: sensitivityCost(inputTokens, outputTokens),
    actualCostUsd: null,
    costMethod:
      "Sensitivity estimate only, not official pricing: all input including cached at USD20/M; output at USD120/M.",
    limits,
    sensitivityRates,
    includesAvailabilityProbe: true,
    stopReason: null,
    runs: [
      {
        caseId: "availability-probe",
        logFile: "logs/audit-codex-model-probe.json",
        inputTokens,
        outputTokens,
      },
    ],
  };
}

async function saveBudget(budget) {
  await mkdir(dirname(budgetFile), { recursive: true });
  await writeFile(budgetFile, `${JSON.stringify(budget, null, 2)}\n`);
}

function callCli(prompt, directory) {
  return new Promise((done) => {
    const started = performance.now();
    const child = spawn(
      "codex",
      [
        "exec",
        "--ephemeral",
        "--ignore-user-config",
        "-m",
        model,
        "-c",
        'model_reasoning_effort="low"',
        "--skip-git-repo-check",
        "-C",
        directory,
        "--json",
        "-s",
        "read-only",
        "-",
      ],
      { detached: true, stdio: ["pipe", "pipe", "pipe"] },
    );
    let stdout = "";
    let stderrBytes = 0;
    let timedOut = false;
    let spawnFailed = false;
    let forceTimer;
    const terminate = (signal) => {
      try {
        process.kill(-child.pid, signal);
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid) terminate("SIGTERM");
      forceTimer = setTimeout(() => {
        if (child.pid) terminate("SIGKILL");
      }, 1000);
    }, 59_000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderrBytes += chunk.length;
    });
    child.on("error", () => {
      spawnFailed = true;
    });
    child.stdin.on("error", () => {});
    child.stdin.end(prompt);
    child.on("close", (exitCode, signal) => {
      clearTimeout(timer);
      clearTimeout(forceTimer);
      const events = stdout.split("\n").flatMap((line) => {
        if (!line.trim()) return [];
        try {
          return [JSON.parse(line)];
        } catch {
          return [];
        }
      });
      const items = events
        .filter((event) => event.type === "item.completed")
        .map((event) => event.item);
      const text = items
        .filter((item) => item?.type === "agent_message")
        .at(-1)?.text;
      const usage = events.findLast(
        (event) => event.type === "turn.completed",
      )?.usage;
      const toolCalls = items.filter((item) =>
        ["command_execution", "mcp_tool_call", "web_search"].includes(
          item?.type,
        ),
      ).length;
      done({
        text,
        usage,
        toolCalls,
        exitCode,
        signal,
        timedOut,
        spawnFailed,
        stderrBytes,
        elapsedMs: Math.round(performance.now() - started),
      });
    });
  });
}

// The experiment runner serializes calls across all groups; this file is not a concurrent budget service.
export function createModel({
  mode,
  caseId,
  workDir,
  logFile,
  fault = "none",
  maxCalls = 6,
}) {
  if (mode !== "live")
    throw new Error("This model adapter implements live mode only.");
  if (!caseId || !workDir || !logFile)
    throw new Error("caseId, workDir and logFile are required.");
  const records = [];
  const counts = {
    modelCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    toolCalls: 0,
    retryCount: 0,
    estimatedCostUsd: 0,
    actualCostUsd: null,
    usageComplete: true,
  };
  return {
    records,
    counts,
    async invoke(request) {
      if (
        typeof request.instructions !== "string" ||
        typeof request.prompt !== "string"
      )
        throw new Error(
          "Model request must contain instructions and prompt strings.",
        );
      if (counts.modelCalls >= maxCalls)
        throw new Error("Per-run model call budget reached.");
      const prompt = [
        "Complete this isolated experiment task using only the supplied material.",
        "Do not call tools, inspect files, browse, delegate, or read other experiments.",
        "Return only the final requested result. Keep the response within 4096 tokens.",
        "<instructions>",
        request.instructions,
        "</instructions>",
        "<task>",
        request.prompt,
        "</task>",
      ].join("\n");
      const budget = await readBudget();
      budget.limits = limits;
      const reservedInput = 50_000 + Math.ceil(Buffer.byteLength(prompt) / 2);
      const reservedOutput = 8192;
      const stopReason =
        budget.stopReason ??
        (budget.calls >= limits.calls ? "model-call-limit" : null) ??
        (budget.inputTokens + reservedInput > limits.inputTokens
          ? "input-token-reservation-limit"
          : null) ??
        (budget.outputTokens + reservedOutput > limits.outputTokens
          ? "output-token-reservation-limit"
          : null) ??
        (sensitivityCost(
          budget.inputTokens + reservedInput,
          budget.outputTokens + reservedOutput,
        ) >= limits.sensitivityUsd
          ? "sensitivity-cost-reservation-limit"
          : null);
      if (stopReason) {
        budget.stopReason = stopReason;
        await saveBudget(budget);
        throw new Error(`Live experiment budget stopped: ${stopReason}`);
      }
      counts.modelCalls += 1;
      budget.calls += 1;
      budget.stopReason = "in-flight-call-unsettled";
      await saveBudget(budget);
      const directory = await mkdtemp(join(tmpdir(), "loom-model-call-"));
      let result;
      try {
        result = await callCli(prompt, directory);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
      const usageKnown =
        Number.isInteger(result.usage?.input_tokens) &&
        Number.isInteger(result.usage?.output_tokens);
      const inputTokens = usageKnown ? result.usage.input_tokens : null;
      const outputTokens = usageKnown ? result.usage.output_tokens : null;
      const totalTokens = usageKnown ? inputTokens + outputTokens : null;
      const failureClass = result.timedOut
        ? "timeout"
        : result.spawnFailed
          ? "cli-spawn-failure"
          : result.exitCode !== 0
            ? "cli-or-provider-failure"
            : !result.text
              ? "missing-final-response"
              : result.toolCalls
                ? "unexpected-tool-use"
                : !usageKnown
                  ? "usage-unavailable"
                  : null;
      if (usageKnown) {
        counts.inputTokens += inputTokens;
        counts.outputTokens += outputTokens;
        counts.totalTokens += totalTokens;
        counts.estimatedCostUsd = sensitivityCost(
          counts.inputTokens,
          counts.outputTokens,
        );
        budget.inputTokens += inputTokens;
        budget.outputTokens += outputTokens;
        budget.cachedInputTokens += result.usage.cached_input_tokens ?? 0;
        budget.reasoningOutputTokens +=
          result.usage.reasoning_output_tokens ?? 0;
        budget.sensitivityCostUsd = sensitivityCost(
          budget.inputTokens,
          budget.outputTokens,
        );
      }
      if (!usageKnown) counts.usageComplete = false;
      counts.toolCalls += result.toolCalls;
      budget.stopReason = !usageKnown
        ? "usage-unavailable"
        : budget.calls >= limits.calls
          ? "model-call-limit"
          : budget.inputTokens >= limits.inputTokens
            ? "input-token-limit"
            : budget.outputTokens >= limits.outputTokens
              ? "output-token-limit"
              : budget.sensitivityCostUsd >= limits.sensitivityUsd
                ? "sensitivity-cost-limit"
                : null;
      const record = {
        caseId,
        callIndex: counts.modelCalls,
        fault,
        mode: "live",
        modelRequested: model,
        actualModel: null,
        reasoningConfiguration: "low",
        instructions: sanitize(request.instructions),
        prompt: sanitize(request.prompt),
        response:
          typeof result.text === "string" ? sanitize(result.text) : null,
        usage: {
          inputTokens,
          outputTokens,
          totalTokens,
          cachedInputTokens: result.usage?.cached_input_tokens ?? null,
          reasoningOutputTokens: result.usage?.reasoning_output_tokens ?? null,
        },
        elapsedMs: result.elapsedMs,
        toolCalls: result.toolCalls,
        exitCode: result.exitCode,
        failureClass,
        stderr: {
          present: result.stderrBytes > 0,
          class: failureClass,
          rawRetained: false,
        },
        estimatedCostUsd: usageKnown
          ? sensitivityCost(inputTokens, outputTokens)
          : null,
        actualCostUsd: null,
        costMethod: budget.costMethod,
        isolation: {
          ephemeral: true,
          ignoreUserConfig: true,
          emptyTemporaryDirectory: true,
          context:
            "Only supplied prompt; independent Codex host background instructions remain a confound.",
        },
        budgetGuard: {
          reservedInput,
          reservedOutput,
          providerHardTokenLimit: false,
        },
      };
      records.push(record);
      budget.runs.push({
        caseId,
        callIndex: counts.modelCalls,
        logFile,
        inputTokens,
        outputTokens,
        failureClass,
      });
      await saveBudget(budget);
      await mkdir(dirname(resolve(logFile)), { recursive: true });
      await appendFile(logFile, `${JSON.stringify(record)}\n`);
      if (failureClass)
        throw new Error(`Live model call failed: ${failureClass}`);
      return {
        text: result.text,
        facts: { model, usage: { inputTokens, outputTokens, totalTokens } },
      };
    },
  };
}
