import { resolve } from "node:path";
import { acquireKernel, observeRun, probeKernel } from "@intloom/kernel/client";
import { readLoomOutcome } from "@intloom/loom-sdk";
import { busyMessage, common, ServiceError } from "../i18n/common.ts";
import { location } from "../operations/location.ts";
import { commandLine } from "../operations/quote.ts";
import { messages } from "./messages.ts";

export async function follow(runId: string, dataDir?: string) {
  const controller = new AbortController();
  const { signal } = controller;
  let code = 0;
  function interrupt() {
    code = 130;
    controller.abort();
  }
  function terminate() {
    code = 143;
    controller.abort();
  }
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", terminate);
  try {
    let client = await acquireKernel(
      { ...location({ dataDir }), readOnly: true },
      signal,
    );
    let previous = "";
    for await (const { state } of observeRun(client, runId, {
      signal,
      onDisconnect: () => console.error(common.disconnected),
      async reconnect() {
        const next = await probeKernel(
          { dataDir: client.info.dataDir },
          signal,
        );
        if (!next) throw new ServiceError("stopped");
        client = next;
        return next;
      },
    })) {
      const status =
        state.status.kind === "ended" ? state.status.reason : state.status.kind;
      if (previous !== status) console.error(`${common.status} ${status}`);
      previous = status;
      if (state.status.kind === "ended") break;
      if (state.phase === "paused") {
        console.error(`${common.paused} · ${runId}`);
        console.error(commandLine(dataDir, "resume", runId));
        return 0;
      }
      if (state.interruption) {
        console.error(`${common.interrupted} · ${state.interruption.reason}`);
        return 0;
      }
      if (state.questions.length) {
        for (const q of state.questions)
          console.error(
            `${common.pending} · ${q.questionId} · ${q.question.question}`,
          );
        return 0;
      }
      if (state.phase === "running" && state.workflow?.waitingFor) {
        console.error(messages.resumeRequired);
        console.error(commandLine(dataDir, "resume", runId));
        return 0;
      }
    }
    signal.throwIfAborted();
    const read = await client.call("result", { runId }, signal);
    if (read.status !== "ready") return read.status === "not-ready" ? 3 : 1;
    const result = read.outcome;
    const business = readLoomOutcome(result.value);
    if (business) {
      if (result.status.reason === "completed" && !result.files.length)
        console.error(common.noDelivery);
      console.log(business.summary);
      for (const item of business.items ?? []) {
        console.log(`${item.label} · ${item.text}`);
        if (item.path) console.log(resolve(result.workDir, item.path));
      }
    } else if (result.value !== undefined) {
      console.log(
        typeof result.value === "string"
          ? result.value
          : JSON.stringify(result.value, null, 2),
      );
    }
    if (result.error) {
      const { message, info, cause, details } = result.error;
      console.error(busyMessage(details) ?? message);
      if (info) console.error(info);
      if (cause?.message && cause.message !== message)
        console.error(`${common.cause} ${cause.message}`);
      if (Array.isArray(details?.issues))
        for (const issue of details.issues) {
          if (
            issue &&
            typeof issue === "object" &&
            "message" in issue &&
            "path" in issue &&
            Array.isArray(issue.path)
          )
            console.error(`${issue.path.join(".")}: ${issue.message}`);
        }
    }
    for (const file of result.files)
      console.error(`${common.delivered} · ${file.path}`);
    for (const [name, artifact] of Object.entries(result.outputs.result)) {
      for (const path of artifact.type === "files"
        ? artifact.paths
        : [artifact.path])
        console.error(`${name} · ${path}`);
    }
    for (const issue of result.outputs.issues)
      console.error(`${issue.name} · ${issue.path} · ${issue.reason}`);
    return result.status.reason === "completed" ? 0 : 1;
  } catch (error) {
    if (signal.aborted) return code;
    throw error;
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", terminate);
  }
}
