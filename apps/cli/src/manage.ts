import { resolve } from "node:path";
import type { KernelClient } from "@intloom/kernel/client";
import { acquireKernel, probeKernel } from "@intloom/kernel/client";
import type { KernelOperations, SettingsScope } from "@intloom/kernel/protocol";
import { InputError, answerFor, readJsonInput } from "./input.ts";
import { showOutcome, showState } from "./output.ts";
import { terminalPrompts, withCommandIO, type RunHost } from "./io.ts";
import { openRun, selectRun } from "./interactive.ts";
import { loomTarget } from "./selection.ts";

import type { ClientCommand } from "./command.ts";
export interface ClientOptions {
  dataDir?: string;
  json: boolean;
  force?: boolean;
  limit?: number;
  cursor?: string;
  active?: boolean;
  inputFile?: string;
  project?: string;
  loom?: string;
  effective?: boolean;
  workDir?: string;
  globalModulesDir?: string;
}

async function stopKernel(
  client: KernelClient,
  force: boolean,
  host: RunHost,
  signal: AbortSignal,
) {
  if (!force) {
    let cursor: string | undefined;
    let active = false;
    do {
      const page = await client.call(
        "runs",
        { active: true, order: "desc", ...(cursor && { cursor }) },
        signal,
      );
      for (const run of page.entries) {
        active = true;
        host.stderr(`Active Run: ${run.runId} (${run.loom.name})`);
      }
      cursor = page.nextCursor;
    } while (cursor);
    if (active) {
      if (!(host.terminal ?? (process.stdin.isTTY && process.stderr.isTTY)))
        throw new Error(
          "Kernel is still running. Use --force to cancel all its active Runs and stop.",
        );
      const prompts = terminalPrompts(host, signal);
      try {
        const answer = await prompts.ask(
          "Cancel all active Runs and stop this Kernel? [y/N] ",
        );
        force = /^y(es)?$/i.test(answer?.trim() ?? "");
      } finally {
        prompts.close();
      }
      if (!force) throw new Error("Kernel is still running.");
    }
  }
  const result = await client
    .call("stop", { force }, signal)
    .catch(async (error: unknown) => {
      if (!(error instanceof TypeError) || signal.aborted) throw error;
      let current: KernelClient | undefined;
      try {
        current = await probeKernel({ dataDir: client.info.dataDir });
      } catch {
        throw new Error(
          "Stop was not confirmed. Kernel status is unavailable.",
        );
      }
      if (!current)
        throw new Error(
          "Stop receipt was lost. Kernel is now stopped; check individual Run outcomes.",
        );
      if (current.info.instanceId !== client.info.instanceId)
        throw new Error(
          `Stop receipt was lost. A different Kernel is now running (${current.info.instanceId}).`,
        );
      throw new Error(
        "Stop was not confirmed. The original Kernel is still running.",
      );
    });
  if (result.status === "confirmation-required")
    throw new Error(
      "A Run became active. Kernel is still running; check the active list before stopping.",
    );
}

export function manage(
  command: ClientCommand,
  args: readonly string[],
  options: ClientOptions,
  host: RunHost & { cwd?: string },
) {
  return withCommandIO(command, options.json, host, async (signal) => {
    const location =
      options.dataDir === undefined ? {} : { dataDir: options.dataDir };
    const write = (result: unknown, text?: string) =>
      host.stdout(
        options.json
          ? JSON.stringify({ command, result })
          : (text ?? JSON.stringify(result, null, 2)),
      );
    const [id = "", ...answer] = args;
    const isId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id);
    if (
      command === "open" &&
      !isId &&
      !(host.terminal ?? (process.stdin.isTTY && process.stderr.isTTY))
    )
      throw new InputError(
        "Selecting a Loom needs a terminal. Use run with --input or --input-file.",
      );
    if (command === "kernel") {
      const previous = await probeKernel(location);
      if (id === "status") {
        write(
          previous
            ? { status: "ready", ...previous.info }
            : { status: "stopped" },
        );
        return 0;
      }
      if ((id === "stop" || id === "restart") && previous)
        await stopKernel(previous, options.force === true, host, signal);
      if (id === "stop") {
        write({ status: "stopped" });
        return 0;
      }
      const current = await acquireKernel({
        ...location,
        ...(options.globalModulesDir && {
          globalModulesDir: options.globalModulesDir,
        }),
      }).catch((error: unknown) => {
        if (previous && id === "restart")
          throw new Error(
            `Previous Kernel stopped; the new instance did not start: ${error instanceof Error ? error.message : error}`,
          );
        throw error;
      });
      write({ status: "ready", ...current.info });
      return 0;
    }
    const client = await acquireKernel(location);
    const runId = id;
    switch (command) {
      case "state": {
        const result = await client.call("state", { runId }, signal);
        if (!options.json && result.status === "found")
          showState(result.snapshot, host.stdout);
        else write(result);
        return result.status === "found" ? 0 : 1;
      }
      case "result": {
        const result = await client.call("result", { runId }, signal);
        if (!options.json && result.status === "ready")
          showOutcome(result.outcome, host);
        else write(result);
        return result.status === "not-ready"
          ? 3
          : result.status === "ready" &&
              result.outcome.status.reason === "completed"
            ? 0
            : 1;
      }
      case "history": {
        const result = await client.call("history", { runId }, signal);
        write(result);
        return result.status === "found" ? 0 : 1;
      }
      case "runs": {
        const { limit, cursor, active } = options;
        const page = await client.call(
          "runs",
          {
            order: "desc",
            ...(limit !== undefined && { limit }),
            ...(cursor && { cursor }),
            ...(active && { active }),
          },
          signal,
        );
        write(page);
        return 0;
      }
      case "answer": {
        const found = await client.call("question", { questionId: id }, signal);
        if (found.status === "not-found") {
          write(found);
          return 1;
        }
        if (
          found.question.status !== "pending" &&
          found.question.status !== "deferred"
        ) {
          write(
            { questionId: id, status: found.question.status },
            `Question ${id} is already ${found.question.status}.`,
          );
          return 1;
        }
        const result = await client.call(
          "answer",
          {
            questionId: id,
            answer: answerFor(found.question, answer),
          },
          signal,
        );
        write(result);
        return result.status === "pending" &&
          result.question.status !== "deferred"
          ? 2
          : 0;
      }
      case "cancel": {
        const result = await client.call("cancel", { runId }, signal);
        write(result);
        return result.status === "not-found" ? 1 : 0;
      }
      case "resume":
        write(await client.call("resume", { runId }, signal), runId);
        return 0;
      case "config": {
        let selected: KernelOperations["loadLoom"]["result"] | undefined;
        if (options.loom !== undefined) {
          const target = options.project
            ? { name: options.loom }
            : await loomTarget(options.loom, host.cwd ?? process.cwd());
          if ("version" in target && target.version !== undefined)
            throw new InputError(
              "Settings select an installed package by name, without a version.",
            );
          selected = await client.call(
            "loadLoom",
            {
              ...target,
              ...(options.project && { projectDir: options.project }),
              ...(options.workDir && { workDir: options.workDir }),
            },
            signal,
          );
        }
        const scope: SettingsScope = options.project
          ? { scope: "project", projectDir: options.project }
          : selected
            ? { scope: "loom", loom: selected.loom }
            : { scope: "global" };
        if (options.effective) {
          if (selected) {
            const {
              loom,
              effectiveModels: models,
              requiredModels,
              missingModels,
              workDir,
            } = selected;
            if (!models)
              throw new Error(
                "Restart with a Kernel that supports effective settings.",
              );
            write({ loom, models, requiredModels, missingModels, workDir });
          } else {
            write({
              models: await client.call("effectiveSettings", scope, signal),
            });
          }
          return 0;
        }
        if (id === "show")
          write(await client.call("getSettings", scope, signal));
        else {
          const settings = await readJsonInput(
            undefined,
            options.inputFile,
            host.stdin ?? process.stdin,
            signal,
          );
          if (
            !settings ||
            Array.isArray(settings) ||
            typeof settings !== "object"
          )
            throw new InputError("Expected a settings object.");
          const replacement =
            settings as KernelOperations["setSettings"]["input"]["settings"];
          if (typeof replacement.workDir === "string" && replacement.workDir)
            replacement.workDir = resolve(
              host.cwd ?? process.cwd(),
              replacement.workDir,
            );
          write(
            await client.call(
              "setSettings",
              {
                ...scope,
                settings: replacement,
              },
              signal,
            ),
          );
        }
        return 0;
      }
      case "open": {
        const selected = isId ? id : await selectRun(client, id, host, signal);
        if (!selected) return 0;
        return openRun(client, selected, host, signal);
      }
    }
  });
}
