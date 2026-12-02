import { resolve } from "node:path";
import type { CodeContext, KeyValueStorage } from "@intloom/loom-sdk/framework";
import { createQuestionQueue } from "../tools/interactions.ts";
import type { Operation, Peer, RunProcessBinding } from "./process/protocol.ts";

export function executionContext(
  peer: Peer,
  binding: RunProcessBinding,
  exeId: string,
  signal: AbortSignal,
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
  const questions = createQuestionQueue(signal, (question) => {
    void track(peer.request("question.update", { exeId, question }));
  });
  const pathInput = <T extends { readonly path: string }>(input: T): T => ({
    ...input,
    path: resolve(binding.workDir, input.path),
  });
  const context: CodeContext & {
    store: KeyValueStorage;
    storage: CodeContext["storage"] & {
      save(input: unknown): Promise<"saved" | "exists">;
    };
  } = {
    mode: "run",
    runId: binding.runId,
    startedAt: binding.startedAt,
    workDir: binding.workDir,
    tempDir: binding.tempDir,
    kernel: binding.kernel,
    loom: binding.loom,
    runtime: Object.freeze(binding.runtime),
    signal,
    fs: {
      save: (input) => call("fs.save", pathInput(input)),
      read: (input) => call("fs.read", pathInput(input)),
      write: (input) => call("fs.write", pathInput(input)),
      mkdir: (input) => call("fs.mkdir", pathInput(input)),
      stat: (input) => call("fs.stat", pathInput(input)),
      list: (input) => call("fs.list", pathInput(input)),
      remove: (input) => call("fs.remove", pathInput(input)),
      mkdtemp: (input) =>
        call("fs.mkdtemp", {
          ...input,
          directory: resolve(binding.workDir, input.directory),
        }),
    },
    process: {
      run: (input) =>
        call("process.run", {
          ...input,
          cwd: resolve(binding.workDir, input.cwd),
        }),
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
