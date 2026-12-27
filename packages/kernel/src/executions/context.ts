import { resolve } from "node:path";
import {
  fileInputs,
  webInputs,
  processInputSchema,
  type CodeContext,
  type StepPath,
} from "@intloom/loom-sdk/framework";
import { parseToolInput } from "../tools/input.ts";
import { createQuestionQueue } from "../tools/interactions.ts";
import type { Operation, Peer, RunProcessBinding } from "./process/protocol.ts";

const toolInputs = {
  ...fileInputs,
  "process.run": processInputSchema,
  "web.search": webInputs.search,
  "web.read": webInputs.read,
};

export function stepContext(stepPath?: StepPath) {
  const stepName = stepPath?.at(-1)?.name;
  return stepName && stepPath ? { stepName, stepPath } : {};
}

export function executionContext(
  peer: Peer,
  binding: RunProcessBinding,
  executionId: string,
  signal: AbortSignal,
  stepPath?: StepPath,
) {
  const pending = new Set<Promise<unknown>>();
  const writes = new Set<Promise<unknown>>();
  function track<T>(promise: Promise<T>): Promise<T> {
    pending.add(promise);
    // Keep an ignored outward Promise's normal unhandled-rejection behavior.
    return new Promise<T>((resolve, reject) => {
      void promise.then(
        (value) => {
          pending.delete(promise);
          resolve(value);
        },
        (error: unknown) => {
          pending.delete(promise);
          reject(error);
        },
      );
    });
  }
  const call = <T>(operation: Operation, input: unknown): Promise<T> => {
    signal.throwIfAborted();
    const request = peer.request<T>(operation, { executionId, input });
    if (operation === "fs.write") {
      writes.add(request);
      const remove = () => writes.delete(request);
      void request.then(remove, remove);
    }
    return track(request);
  };
  const questions = createQuestionQueue(
    signal,
    (question) => {
      void track(peer.request("question.update", { executionId, question }));
    },
    stepPath
      ? (question) =>
          peer.request("question.previous", { executionId, question })
      : undefined,
  );
  const tool = async <T>(
    name: keyof typeof toolInputs,
    input: Readonly<Record<string, unknown>>,
    field: "path" | "directory" | "cwd" = "path",
  ): Promise<T> => {
    signal.throwIfAborted();
    const operation =
      name === "process.run" || name === "web.search" || name === "web.read"
        ? name
        : (`fs.${name}` as const);
    const path = input?.[field];
    const parsed = parseToolInput(
      operation,
      toolInputs[name],
      typeof path === "string"
        ? { ...input, [field]: resolve(binding.workDir, path) }
        : input,
    );
    const request = Object.fromEntries(
      Object.entries(parsed).filter(([, value]) => value !== undefined),
    );
    return call(operation, request);
  };
  const context: CodeContext = {
    mode: "run",
    entryId: binding.entryId,
    runId: binding.runId,
    executionId,
    ...stepContext(stepPath),
    startedAt: binding.startedAt,
    workDir: binding.workDir,
    tempDir: binding.tempDir,
    kernel: binding.kernel,
    loom: binding.loom,
    runtime: Object.freeze(binding.runtime),
    signal,
    fs: {
      read: (input) => tool("read", input),
      write: (input) => tool("write", input),
      mkdir: (input) => tool("mkdir", input),
      stat: (input) => tool("stat", input),
      list: (input) => tool("list", input),
      remove: (input) => tool("remove", input),
      mkdtemp: (input) => tool("mkdtemp", input, "directory"),
    },
    process: {
      run: (input) => tool("process.run", input, "cwd"),
    },
    web: {
      search: (input) => tool("web.search", input),
      read: (input) => tool("web.read", input),
    },
    storage: {
      get: (key, options) => call("store.get", { key, ...options }),
      set: (key, value, options) =>
        call("store.set", { key, value, ...options }),
      delete: (key, options) => call("store.delete", { key, ...options }),
      list: (options = {}) => call("store.list", options),
    },
    user: { ask: (...args) => track(questions.user.ask(...args)) },
  };
  return {
    context,
    questions,
    drainWrites: () => Promise.allSettled(writes),
    async drain() {
      do {
        await Promise.allSettled(pending);
        await new Promise<void>((done) => setImmediate(done));
      } while (pending.size);
    },
  };
}
