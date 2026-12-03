import { execFile } from "node:child_process";
import { access, readFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { promisify } from "node:util";
import {
  mergeRunStateUpdate,
  startServer,
  LoomError,
  type KernelServer,
  type LoomErrorData,
  type Question,
  type RunResult,
  type RunStateSnapshot,
  type SubmissionResult,
} from "@intloom/kernel";

export interface RunOptions {
  readonly directory?: string;
  readonly packageName?: string;
  readonly projectDir?: string;
  readonly globalModulesDir?: string;
  readonly input?: string;
  readonly inputFile?: string;
  readonly dataDir?: string;
  readonly workDir?: string;
  readonly model?: string;
  readonly thinkingLowModel?: string;
  readonly thinkingMediumModel?: string;
  readonly thinkingHighModel?: string;
  readonly env?: readonly string[];
  readonly json: boolean;
}

export interface RunHost {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly prompt?: (text: string) => void;
  readonly stdin?: Readable;
  readonly terminal?: boolean;
  readonly signal?: AbortSignal;
}

function readStdin(input: Readable, signal: AbortSignal): Promise<Buffer> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    const finish = (error?: unknown) => {
      input.off("data", data);
      input.off("end", end);
      input.off("error", fail);
      signal.removeEventListener("abort", abort);
      input.pause();
      if (error !== undefined) reject(error);
      else resolve(Buffer.concat(chunks));
    };
    const data = (chunk: Buffer | string) => {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    };
    const end = () => finish();
    const fail = (error: Error) => finish(error);
    const abort = () => finish(signal.reason);
    input.on("data", data);
    input.once("end", end);
    input.once("error", fail);
    signal.addEventListener("abort", abort, { once: true });
  });
}

function answerFor(question: Question["question"], line: string): unknown {
  const trimmed = line.trim();
  if (trimmed === "/skip") {
    if (!question.allowSkip)
      throw new Error("This question cannot be skipped.");
    return { status: "skipped" };
  }
  let value: unknown;
  if (question.mode === "text") value = line;
  else if (question.mode === "confirm") {
    if (!/^(y|yes|n|no)$/i.test(trimmed))
      throw new Error("Enter yes or no; an empty answer does not confirm.");
    value = /^(y|yes)$/i.test(trimmed);
  } else {
    const choice = (text: string) => {
      if (text.startsWith("/custom ")) {
        if (!question.allowCustom)
          throw new Error("Choose one of the listed options.");
        return { kind: "custom", text: text.slice(8) };
      }
      const selected =
        (/^\d+$/.test(text) ? question.options[Number(text) - 1] : undefined) ??
        question.options.find((option) => option.value === text);
      if (!selected) throw new Error("Enter one of the listed option numbers.");
      return { kind: "option", value: selected.value };
    };
    value =
      question.mode === "single"
        ? choice(trimmed)
        : trimmed.startsWith("/custom ")
          ? [choice(trimmed)]
          : trimmed.split(",").map((item) => choice(item.trim()));
  }
  return { status: "answered", value };
}

function businessValue(result: RunResult, kind: string) {
  const value = result.value;
  if (
    kind !== "code" &&
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  ) {
    if (kind === "workflow" && "error" in value)
      return { value: value.error, error: true };
    if ("data" in value) return { value: value.data, error: false };
  }
  return { value, error: false };
}

function explainError(
  error: LoomErrorData | LoomError,
  stderr: RunHost["stderr"],
) {
  const cause = error.cause;
  if (
    cause &&
    typeof cause === "object" &&
    "message" in cause &&
    typeof cause.message === "string" &&
    cause.message &&
    cause.message !== error.message
  )
    stderr(`Cause: ${cause.message}`);
  if (error.info) stderr(error.info);
  const issues = error.details?.issues;
  if (!Array.isArray(issues)) return;
  for (const issue of issues) {
    if (
      !issue ||
      typeof issue !== "object" ||
      typeof issue.message !== "string"
    )
      continue;
    const path =
      Array.isArray(issue.path) &&
      issue.path.every(
        (part: unknown) => typeof part === "string" || typeof part === "number",
      )
        ? issue.path.join(".")
        : "";
    stderr(`  ${path || "value"}: ${issue.message}`);
  }
}

export async function runLoom(
  options: RunOptions,
  host: RunHost,
): Promise<number> {
  const input = host.stdin ?? process.stdin;
  const terminal =
    host.terminal ?? Boolean(process.stdin.isTTY && process.stderr.isTTY);
  const controller = new AbortController();
  let server: KernelServer | undefined;
  let runId: string | undefined;
  let startingRun = false;
  let signalExit: number | undefined;
  let cancellation: Promise<void> | undefined;
  let reader: ReturnType<typeof createInterface> | undefined;
  let lines: AsyncIterator<string> | undefined;
  let questionTask: Promise<void> | undefined;
  const closeReader = () => {
    reader?.close();
    reader = undefined;
    lines = undefined;
  };
  let result: RunResult | undefined;
  let kind = "code";
  let failure: unknown;
  let inputError = false;
  let interactionUnavailable = false;
  const interrupt = (signal: "SIGINT" | "SIGTERM") => {
    if (signalExit !== undefined) return;
    signalExit = signal === "SIGTERM" ? 143 : 130;
    controller.abort(new Error(`Interrupted by ${signal}.`));
    closeReader();
    if (server && runId) {
      cancellation = server
        .cancelRun(runId, `CLI received ${signal}`)
        .catch((error: unknown) => {
          failure ??= error;
        });
    } else if (server && !startingRun) {
      cancellation = server.stop().catch((error: unknown) => {
        failure ??= error;
      });
    }
  };
  const sigint = () => interrupt("SIGINT");
  const sigterm = () => interrupt("SIGTERM");
  const aborted = () =>
    interrupt(host.signal?.reason === "SIGTERM" ? "SIGTERM" : "SIGINT");
  if (host.signal) {
    host.signal.addEventListener("abort", aborted, { once: true });
    if (host.signal.aborted) aborted();
  } else {
    process.on("SIGINT", sigint);
    process.on("SIGTERM", sigterm);
  }

  try {
    controller.signal.throwIfAborted();
    const env: Record<string, string> = {};
    for (const name of options.env ?? []) {
      if (!name || name.includes("=")) {
        inputError = true;
        throw new Error(
          "--env expects an environment variable name, without a value.",
        );
      }
      const value = process.env[name];
      if (value === undefined) {
        inputError = true;
        throw new Error(`Environment variable '${name}' is not set.`);
      }
      env[name] = value;
    }
    const rawInput =
      options.inputFile === "-"
        ? await readStdin(input, controller.signal)
        : options.inputFile !== undefined
          ? await readFile(options.inputFile, { signal: controller.signal })
          : (options.input ?? "{}");
    let parsedInput: Parameters<KernelServer["startRun"]>[0]["input"];
    try {
      const text =
        typeof rawInput === "string"
          ? rawInput
          : new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
              rawInput,
            );
      parsedInput = JSON.parse(text);
    } catch (cause) {
      inputError = true;
      throw new Error(
        cause instanceof SyntaxError
          ? "Input must contain valid JSON."
          : "Input must be valid UTF-8.",
      );
    }
    let globalModulesDir = options.globalModulesDir;
    if (options.packageName && globalModulesDir === undefined) {
      try {
        const discovery = await promisify(execFile)("npm", ["root", "-g"], {
          signal: controller.signal,
        });
        globalModulesDir = discovery.stdout.trim();
      } catch {
        controller.signal.throwIfAborted();
        if (!options.projectDir)
          throw new Error(
            "Could not discover global npm packages. Set --global-modules-dir explicitly or make npm available on PATH.",
          );
      }
      if (options.projectDir && globalModulesDir !== undefined) {
        try {
          await access(globalModulesDir);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
          globalModulesDir = undefined;
        }
      }
    }
    controller.signal.throwIfAborted();
    server = await startServer({
      env,
      ...(options.dataDir !== undefined && { dataDir: options.dataDir }),
      ...(globalModulesDir !== undefined && { globalModulesDir }),
      modelOverrides: {
        ...(options.model !== undefined && {
          default: { id: options.model },
        }),
        ...(options.thinkingLowModel !== undefined && {
          thinkingLow: { id: options.thinkingLowModel },
        }),
        ...(options.thinkingMediumModel !== undefined && {
          thinkingMedium: { id: options.thinkingMediumModel },
        }),
        ...(options.thinkingHighModel !== undefined && {
          thinkingHigh: { id: options.thinkingHighModel },
        }),
      },
    });
    controller.signal.throwIfAborted();
    const loom =
      options.directory !== undefined
        ? await server.loadLoom({ directory: options.directory })
        : await server.loadLoom({
            name: options.packageName as string,
            ...(options.projectDir !== undefined && {
              projectDir: options.projectDir,
            }),
          });
    controller.signal.throwIfAborted();
    startingRun = true;
    try {
      ({ runId } = await server.startRun({
        loom: loom.loom,
        input: parsedInput,
        ...(options.workDir !== undefined && { workDir: options.workDir }),
      }));
    } finally {
      startingRun = false;
    }
    host.stderr(`Run ${runId}`);
    if (signalExit !== undefined)
      await server.cancelRun(runId, "CLI interrupted");
    const answered = new Set<string>();
    let phase: string | undefined;
    let current: RunStateSnapshot;
    let activeQuestion: string | undefined;
    let submittingAnswer = false;
    const isPending = (question: Question) =>
      (question.status === "pending" || question.status === "deferred") &&
      !answered.has(question.questionId);
    const activeIsPending = () =>
      current.state.questions.some(
        (question) =>
          question.questionId === activeQuestion && isPending(question),
      );
    const answerQuestions = async () => {
      while (
        !current.state.resultReady &&
        signalExit === undefined &&
        !interactionUnavailable
      ) {
        const pending = current.state.questions.find(isPending);
        if (!pending) return;
        activeQuestion = pending.questionId;
        if (!terminal || options.inputFile === "-") {
          interactionUnavailable = true;
          host.stderr(
            "This Loom needs an interactive terminal to answer a question. Run again in a terminal with --input or --input-file <file>; stdin cannot supply both JSON and answers.",
          );
          await server?.cancelRun(
            runId as string,
            "CLI interaction is unavailable",
          );
          return;
        }
        if (!reader) {
          reader = createInterface({
            input,
            crlfDelay: Infinity,
            terminal: false,
          });
          lines = reader[Symbol.asyncIterator]();
        }
        let question = pending.question;
        let issues = pending.issues;
        while (signalExit === undefined && activeIsPending()) {
          for (const issue of issues)
            host.stderr(
              `Invalid answer${issue.path.length ? ` (${issue.path.join(".")})` : ""}: ${issue.message}`,
            );
          host.stderr(question.question);
          if (question.context) host.stderr(question.context);
          if (question.mode === "confirm") host.stderr("Enter yes or no.");
          if (question.mode === "single" || question.mode === "multiple") {
            for (const [index, option] of question.options.entries())
              host.stderr(`${index + 1}. ${option.label}`);
            host.stderr(
              question.mode === "multiple"
                ? "Enter option numbers, separated by commas."
                : "Enter an option number.",
            );
            if (question.allowCustom)
              host.stderr("Use /custom text for a custom answer.");
          }
          if (question.allowSkip)
            host.stderr("Use /skip to skip this question.");
          (host.prompt ?? host.stderr)("> ");
          const line = await lines?.next();
          if (signalExit !== undefined || !activeIsPending()) break;
          if (!line || line.done) {
            interactionUnavailable = true;
            host.stderr(
              "Input closed before the question was answered; cancelling the Run.",
            );
            await server?.cancelRun(runId as string, "CLI input closed");
            return;
          }
          let answer: unknown;
          try {
            answer = answerFor(question, line.value);
          } catch (error) {
            host.stderr(error instanceof Error ? error.message : String(error));
            continue;
          }
          submittingAnswer = true;
          let submission: SubmissionResult | undefined;
          try {
            submission = await server?.submitAnswer(pending.questionId, answer);
          } finally {
            submittingAnswer = false;
          }
          if (submission?.status === "pending") {
            question = submission.question.question;
            issues = submission.question.issues;
          } else {
            answered.add(pending.questionId);
            break;
          }
        }
        activeQuestion = undefined;
      }
    };
    const prompt = () => {
      if (
        questionTask ||
        current.state.resultReady ||
        signalExit !== undefined ||
        interactionUnavailable ||
        !current.state.questions.some(isPending)
      )
        return;
      questionTask = answerQuestions()
        .catch(async (error: unknown) => {
          failure ??= error;
          interactionUnavailable = true;
          await server
            ?.cancelRun(runId as string, "CLI question handling failed")
            .catch((cancelError: unknown) => {
              failure ??= cancelError;
            });
        })
        .finally(() => {
          questionTask = undefined;
          prompt();
        });
    };
    const observe = (snapshot: RunStateSnapshot) => {
      current = snapshot;
      kind = snapshot.state.entryKind;
      if (phase !== snapshot.state.phase) {
        phase = snapshot.state.phase;
        host.stderr(`Status: ${phase}`);
      }
      if (
        snapshot.state.resultReady ||
        (activeQuestion !== undefined &&
          !activeIsPending() &&
          !submittingAnswer)
      )
        closeReader();
      prompt();
    };
    let snapshot = await server.getRunState(runId);
    if (!snapshot) throw new Error("The Run state is unavailable.");
    observe(snapshot);
    if (!snapshot.state.resultReady) {
      for await (const event of server.subscribeRunState(runId, {
        cursor: snapshot.cursor,
      })) {
        if (!event.updateState) continue;
        snapshot = mergeRunStateUpdate(snapshot, event.updateState);
        observe(snapshot);
        if (snapshot.state.resultReady) break;
      }
    }
    await questionTask;
    const read = await server.getRunResult(runId);
    if (read.status !== "ready")
      throw new Error("The Run ended without a finalized result.");
    result = read.result;
  } catch (error) {
    failure ??= error;
  } finally {
    closeReader();
    await questionTask;
    await cancellation;
    try {
      await server?.stop();
    } catch (error) {
      failure ??= error;
    }
    host.signal?.removeEventListener("abort", aborted);
    process.off("SIGINT", sigint);
    process.off("SIGTERM", sigterm);
  }
  if (!result) {
    const message =
      failure instanceof Error
        ? failure.message
        : String(failure ?? "Run failed.");
    if (options.json)
      host.stdout(
        JSON.stringify({
          command: "run",
          error: { code: inputError ? "INPUT_ERROR" : "CLI_ERROR", message },
        }),
      );
    else {
      host.stderr(message);
      if (failure instanceof LoomError) explainError(failure, host.stderr);
    }
    return signalExit ?? (inputError ? 2 : 1);
  }
  const business = businessValue(result, kind);
  if (options.json) host.stdout(JSON.stringify({ command: "run", result }));
  else {
    if (business.value !== undefined)
      host.stdout(
        `${business.error ? "Business error: " : ""}${typeof business.value === "string" ? business.value : JSON.stringify(business.value, null, 2)}`,
      );
    if (result.execution.status !== "succeeded") {
      host.stderr(
        `${result.execution.status}: ${result.execution.error.message}`,
      );
      explainError(result.execution.error, host.stderr);
    }
  }
  for (const file of result.files)
    host.stderr(
      `Delivered: ${file.path}${file.description ? ` — ${file.description}` : ""}`,
    );
  for (const [name, artifact] of Object.entries(result.outputs.result)) {
    const paths = artifact.type === "files" ? artifact.paths : [artifact.path];
    for (const path of paths) host.stderr(`Output ${name}: ${path}`);
  }
  for (const issue of result.outputs.issues)
    host.stderr(
      `Output incomplete: ${issue.name} (${issue.path}): ${issue.reason}`,
    );
  if (failure !== undefined && signalExit === undefined)
    host.stderr(failure instanceof Error ? failure.message : String(failure));
  return (
    signalExit ??
    (failure !== undefined ||
    interactionUnavailable ||
    result.execution.status !== "succeeded" ||
    business.error ||
    result.outputs.status === "incomplete"
      ? 1
      : 0)
  );
}
