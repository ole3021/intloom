import { stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import {
  observeRun,
  probeKernel,
  type KernelClient,
} from "@intloom/kernel/client";
import type { Question } from "@intloom/kernel";
import type { LoomSelection, RunStateSnapshot } from "@intloom/kernel/protocol";
import type { JsonValue } from "@intloom/loom-sdk/framework";
import { answerFor, InputError } from "./input.ts";
import { showOutcome, showState } from "./output.ts";
import { terminalPrompts, type RunHost } from "./io.ts";
import { loomTarget } from "./selection.ts";
import { offerDeliveredFiles } from "./deliveries.ts";

async function statIfPresent(path: string) {
  return stat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
}

async function promptInput(
  schema: Readonly<Record<string, JsonValue>> | undefined,
  ask: (text: string) => Promise<string | undefined>,
  host: RunHost,
): Promise<JsonValue | undefined> {
  const fields = schema?.properties;
  if (
    schema?.type === "object" &&
    fields &&
    typeof fields === "object" &&
    !Array.isArray(fields) &&
    !["anyOf", "oneOf", "allOf", "$ref"].some((key) => key in schema)
  ) {
    const entries = Object.entries(fields);
    if (
      entries.length &&
      entries.every(
        ([, field]) =>
          field &&
          typeof field === "object" &&
          "type" in field &&
          field.type === "string",
      )
    ) {
      const input: Record<string, string> = Object.create(null);
      for (const [key, field] of entries) {
        const description =
          typeof field === "object" &&
          field &&
          "description" in field &&
          typeof field.description === "string"
            ? field.description
            : key;
        const value = await ask(`${description}: `);
        if (value === undefined) return;
        if (
          value ||
          (Array.isArray(schema.required) && schema.required.includes(key))
        )
          input[key] = value;
      }
      return input;
    }
  }
  if (schema) host.stderr(JSON.stringify(schema, null, 2));
  const text = await ask("Run input (JSON, Enter for {}): ");
  if (text === undefined) return;
  try {
    return JSON.parse(text || "{}");
  } catch {
    throw new InputError("Input must contain valid JSON.");
  }
}

export async function selectRun(
  client: KernelClient,
  target: string,
  host: RunHost & { cwd?: string },
  signal: AbortSignal,
) {
  const cwd = host.cwd ?? process.cwd();
  const { ask, close } = terminalPrompts(host, signal);
  try {
    let selected: LoomSelection | Awaited<ReturnType<typeof loomTarget>>;
    const directory =
      target && (await statIfPresent(resolve(cwd, target)))?.isDirectory()
        ? resolve(cwd, target)
        : undefined;
    const project =
      directory &&
      (await statIfPresent(join(directory, "intloom.json")))?.isFile()
        ? directory
        : undefined;
    if (project || !target) {
      const looms = await client.call(
        "listLooms",
        project ? { projectDir: project } : {},
        signal,
      );
      for (const loom of looms)
        host.stderr(
          `${loom.packageName}: ${loom.status === "available" ? loom.name : loom.error.message}`,
        );
      const name = await ask(
        project
          ? "Enabled package name: "
          : "Package name or built directory: ",
      );
      if (!name) return;
      selected = project
        ? { name, projectDir: project }
        : await loomTarget(name, cwd);
    } else selected = directory ? { directory } : await loomTarget(target, cwd);
    if ("version" in selected && selected.version !== undefined)
      throw new InputError(
        "To install or switch versions, use intloom run name@exact-version.",
      );
    const loaded = await client.call("loadLoom", selected, signal);
    host.stderr(
      `${loaded.name}${loaded.description ? ` — ${loaded.description}` : ""}`,
    );
    for (const purpose of loaded.requiredModels) {
      const chosen = loaded.effectiveModels?.[purpose];
      if (chosen)
        host.stderr(`${purpose}: ${chosen.model.id} (${chosen.source})`);
    }
    if (loaded.workDir && "path" in loaded.workDir)
      host.stderr(
        `Working directory (${loaded.workDir.source}): ${loaded.workDir.path}`,
      );
    else if (loaded.workDir?.source === "run")
      host.stderr("Working directory: Kernel will allocate one for this Run.");
    else if (loaded.workDir?.source === "required")
      host.stderr("Working directory: this Loom requires you to select one.");
    if (loaded.missingModels.length)
      throw new Error(
        `Missing model configuration: ${loaded.missingModels.join(", ")}`,
      );
    const input = await promptInput(loaded.input.schema, ask, host);
    if (input === undefined) return;
    let workDir: string | undefined;
    if (
      loaded.workDir
        ? loaded.workDir.source === "required"
        : loaded.requireWorkDir && !project
    ) {
      workDir = await ask("Working directory: ");
      if (workDir === undefined) return;
    }
    const { runId } = await client.call(
      "startRun",
      {
        loom: loaded.loom,
        input,
        ...(workDir && { workDir: resolve(cwd, workDir) }),
      },
      signal,
    );
    return runId;
  } finally {
    close();
  }
}

export async function openRun(
  client: KernelClient,
  runId: string,
  host: RunHost,
  signal: AbortSignal,
) {
  const page = new AbortController();
  const watching = AbortSignal.any([signal, page.signal]);
  const terminal =
    host.terminal ?? Boolean(process.stdin.isTTY && process.stderr.isTTY);
  const handled = new Set<string>();
  let reader: ReturnType<typeof createInterface> | undefined;
  let lines: AsyncIterator<string> | undefined;
  let asking: string | undefined;
  let task: Promise<void> | undefined;
  let latest: RunStateSnapshot | undefined;
  let submitting = false;
  let issue: unknown;
  function closeInput() {
    reader?.close();
    reader = undefined;
    lines = undefined;
  }
  function pending() {
    return latest?.state.questions.find((q) => !handled.has(q.questionId));
  }
  async function prompt(q: Question) {
    if (!reader) {
      reader = createInterface({
        input: host.stdin ?? process.stdin,
        terminal: false,
        crlfDelay: Infinity,
      });
      lines = reader[Symbol.asyncIterator]();
    }
    const id = q.questionId;
    asking = id;
    while (!watching.aborted && pending()?.questionId === id) {
      host.stderr(`${id}: ${q.question.question}`);
      if (q.question.context) host.stderr(q.question.context);
      if ("options" in q.question)
        for (const option of q.question.options)
          host.stderr(`${option.value}: ${option.label}`);
      if (q.question.mode === "confirm") host.stderr("Enter /true or /false.");
      if (q.question.mode === "multiple")
        host.stderr('Enter a JSON array of choices, e.g. ["rail","walk"].');
      if (
        "allowCustom" in q.question &&
        q.question.allowCustom &&
        q.question.mode === "single"
      )
        host.stderr("Use /custom text for a custom answer.");
      if (q.question.allowSkip) host.stderr("Use /skip to skip.");
      if (q.question.allowDefer) host.stderr("Use /defer to answer later.");
      (host.prompt ?? host.stderr)("> ");
      const line = await lines?.next();
      if (watching.aborted || pending()?.questionId !== id) return;
      if (!line || line.done) {
        page.abort();
        return;
      }
      try {
        const args = line.value.startsWith("/custom ")
          ? ["/custom", line.value.slice(8)]
          : [line.value];
        const answer = answerFor(q, args);
        submitting = true;
        const result = await client.call(
          "answer",
          { questionId: id, answer },
          watching,
        );
        if (
          result.status === "accepted" ||
          result.question.status === "deferred"
        ) {
          handled.add(id);
          return;
        }
        for (const item of result.question.issues)
          host.stderr(`Invalid answer: ${item.message}`);
      } catch (error) {
        if (watching.aborted) return;
        if (!(error instanceof InputError)) {
          // A different client may have answered while the user was typing.
          const actual = await client.call(
            "question",
            { questionId: id },
            watching,
          );
          if (
            actual.status !== "found" ||
            !["pending", "deferred"].includes(actual.question.status)
          ) {
            if (actual.status === "found")
              host.stderr(
                `Question ${id} is already ${actual.question.status}.`,
              );
            handled.add(id);
            return;
          }
          throw error;
        }
        host.stderr(error.message);
      } finally {
        submitting = false;
      }
    }
  }
  function offer() {
    const q = pending();
    if (
      task ||
      watching.aborted ||
      !q ||
      latest?.state.interruption ||
      latest?.state.status.kind === "ended"
    )
      return;
    if (!terminal) {
      host.stderr(`Answer later with intloom answer ${q.questionId} <answer>.`);
      page.abort();
      return;
    }
    task = prompt(q)
      .catch((error: unknown) => {
        issue = error;
        page.abort();
      })
      .finally(() => {
        asking = undefined;
        task = undefined;
        offer();
      });
  }
  watching.addEventListener("abort", closeInput, { once: true });
  host.stderr(`Run ${runId}`);
  let label: string | undefined;
  const displayed = new Map<string, Question["status"]>();
  try {
    for await (const snap of observeRun(client, runId, {
      signal: watching,
      onDisconnect: () => host.stderr("Kernel disconnected; reconnecting."),
      async reconnect() {
        const current = await probeKernel({ dataDir: client.info.dataDir });
        if (!current)
          throw new Error("Kernel is stopped. Reopen this Run to reconnect.");
        client = current;
        return current;
      },
    })) {
      latest = snap;
      const { state } = snap;
      if (state.interruption) {
        showState(snap, host.stderr);
        break;
      }
      const next =
        state.status.kind === "ended"
          ? `ended (${state.status.reason})`
          : "open";
      if (label !== next) {
        host.stderr(`Status: ${next}`);
        label = next;
      }
      for (const q of state.recordedQuestions ?? state.questions) {
        if (displayed.get(q.questionId) !== q.status && q.status !== "pending")
          host.stderr(`${q.questionId}: ${q.status}`);
        displayed.set(q.questionId, q.status);
      }
      if (state.status.kind === "ended") break;
      if (asking && !submitting && pending()?.questionId !== asking)
        closeInput();
      offer();
    }
  } catch (error) {
    if (!watching.aborted) throw error;
  } finally {
    page.abort();
    closeInput();
    await task;
    watching.removeEventListener("abort", closeInput);
  }
  signal.throwIfAborted();
  if (issue) throw issue;
  if (latest?.state.status.kind !== "ended") return 0;
  const read = await client.call("result", { runId }, signal);
  if (read.status !== "ready") throw new Error(`Outcome ${read.status}`);
  showOutcome(read.outcome, host);
  if (terminal && read.outcome.files.length) {
    try {
      await offerDeliveredFiles(client, read.outcome, host, signal);
    } catch (error) {
      signal.throwIfAborted();
      host.stderr(
        `File opening unavailable: ${error instanceof Error ? error.message : error}`,
      );
    }
  }
  return read.outcome.status.reason === "completed" ? 0 : 1;
}
