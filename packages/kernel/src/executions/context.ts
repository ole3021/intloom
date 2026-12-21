import { resolve } from "node:path";
import {
  fileInputs,
  processInputSchema,
  type CodeContext,
  type KeyValueStorage,
} from "@intloom/loom-sdk/framework";
import { parseToolInput } from "../tools/input.ts";
import { createQuestionQueue } from "../tools/interactions.ts";
import type { Operation, Peer, RunProcessBinding } from "./process/protocol.ts";

export function executionContext(
  peer: Peer,
  binding: RunProcessBinding,
  exeId: string,
  signal: AbortSignal,
  stepName?: string,
) {
  const pending = new Set<Promise<unknown>>();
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
    return track(peer.request<T>(operation, { exeId, input }));
  };
  const questions = createQuestionQueue(
    signal,
    (question) => {
      void track(peer.request("question.update", { exeId, question }));
    },
    stepName
      ? (question) => peer.request("question.previous", { exeId, question })
      : undefined,
  );
  const tool = async <T>(
    name: keyof typeof fileInputs | "process.run",
    input: Readonly<Record<string, unknown>>,
    field: "path" | "directory" | "cwd" = "path",
  ): Promise<T> => {
    signal.throwIfAborted();
    const operation = name === "process.run" ? name : (`fs.${name}` as const);
    const path = input?.[field];
    const parsed = parseToolInput(
      operation,
      name === "process.run" ? processInputSchema : fileInputs[name],
      typeof path === "string"
        ? { ...input, [field]: resolve(binding.workDir, path) }
        : input,
    );
    const request = Object.fromEntries(
      Object.entries(parsed).filter(([, value]) => value !== undefined),
    );
    return call(operation, request);
  };
  const context: CodeContext & {
    fs: { save(input: Readonly<Record<string, unknown>>): Promise<void> };
    store: KeyValueStorage;
    storage: CodeContext["storage"] & {
      save(input: unknown): Promise<"saved" | "exists">;
    };
  } = {
    mode: "run",
    entryId: binding.entryId,
    runId: binding.runId,
    exeId,
    ...(stepName !== undefined && { stepName }),
    startedAt: binding.startedAt,
    workDir: binding.workDir,
    tempDir: binding.tempDir,
    kernel: binding.kernel,
    loom: binding.loom,
    runtime: Object.freeze(binding.runtime),
    signal,
    fs: {
      save: (input) => tool("save", input),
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
    store: {
      get: (key) => call("store.get", { key, scope: "loom" }),
      set: (key, value) => call("store.set", { key, value, scope: "loom" }),
      delete: (key) => call("store.delete", { key, scope: "loom" }),
      list: (options) => call("store.list", { ...options, scope: "loom" }),
    },
    storage: {
      get: (key, options) => call("store.get", { key, ...options }),
      set: (key, value, options) =>
        call("store.set", { key, value, ...options }),
      delete: (key, options) => call("store.delete", { key, ...options }),
      list: (options = {}) => call("store.list", options),
      save: (input) => call("storage.save", input),
    },
    user: { ask: (...args) => track(questions.user.ask(...args)) },
  };
  return {
    context,
    questions,
    async drain() {
      do {
        await Promise.allSettled(pending);
        await new Promise<void>((done) => setImmediate(done));
      } while (pending.size);
    },
  };
}
