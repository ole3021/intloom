import { z } from "zod";
import { absolutePathSchema } from "@intloom/loom-sdk/framework";
import { LoomError } from "../errors.ts";
import { settingsScopeSchema } from "../settings.ts";
import {
  KernelEndpointUnavailableError,
  type KernelOperations,
} from "../protocol/service.ts";
import type { openRuntime } from "../runtime.ts";
import { locateRunFile } from "../runs/outputs.ts";

export function serviceOperations(
  kernel: Awaited<ReturnType<typeof openRuntime>>,
  closeListener: () => void,
) {
  const admissions = new Set<Promise<unknown>>();
  let stopping = false;

  function admit<T>(task: Promise<T>) {
    admissions.add(task);
    return task.finally(() => admissions.delete(task));
  }

  async function questionRejection(questionId: string) {
    const found = kernel.findQuestion(questionId);
    if (!found)
      return new LoomError("validation", `Unknown question '${questionId}'`);
    const { status } = found.question;
    if (status !== "pending" && status !== "deferred")
      return new LoomError(
        "validation",
        `Question '${questionId}' is already ${status}`,
        {
          details: { questionId, status, runId: found.runId },
        },
      );
    const run = await kernel.getRun(found.runId);
    if (run?.interruption)
      return new LoomError(
        "execution",
        `Run ${found.runId} was interrupted and cannot receive an answer`,
        {
          details: { questionId, status, runId: found.runId },
        },
      );
  }

  type Handlers = {
    [K in keyof KernelOperations]: (
      input: KernelOperations[K]["input"],
    ) => Promise<KernelOperations[K]["result"]>;
  };
  const handlers: Handlers = {
    loadLoom: (selection) => kernel.loadLoom(selection),
    acquireLoom: (input) => kernel.acquireLoom(input),
    async listLooms(options) {
      if (!options.projectDir) await kernel.loadLoom();
      return kernel.listLooms(options);
    },
    startRun: (input) => admit(kernel.startRun(input)),
    async state({ runId }) {
      if (!(await kernel.getRun(runId))) return { status: "not-found" };
      return { status: "found", snapshot: await kernel.getRunState(runId) };
    },
    result: ({ runId }) => kernel.getRunOutcome(runId),
    async locateRunFile(input) {
      const { runId, path } = z
        .strictObject({ runId: z.uuid(), path: absolutePathSchema })
        .parse(input);
      const run = await kernel.getRun(runId);
      return run ? locateRunFile(run, path) : { status: "not-found" };
    },
    async history({ runId }) {
      if (!(await kernel.getRun(runId))) return { status: "not-found" };
      return { status: "found", entries: await kernel.listHistory(runId) };
    },
    async runs({ active, ...query }) {
      if (active !== undefined) z.boolean().parse(active);
      return active ? kernel.listActiveRuns(query) : kernel.listRuns(query);
    },
    async question({ questionId }) {
      const found = kernel.findQuestion(questionId);
      return found ? { status: "found", ...found } : { status: "not-found" };
    },
    async answer({ questionId, answer }) {
      try {
        return await kernel.submitAnswer(questionId, answer);
      } catch (error) {
        throw (await questionRejection(questionId)) ?? error;
      }
    },
    async cancel({ runId }) {
      if (!(await kernel.getRun(runId))) return { status: "not-found" };
      return { status: kernel.requestCancellation(runId) };
    },
    async resume(input) {
      const { runId } = z.strictObject({ runId: z.uuid() }).parse(input);
      await admit(kernel.resumeRun(runId));
      return { runId };
    },
    effectiveSettings: (scope) =>
      kernel.effectiveSettings(settingsScopeSchema.parse(scope)),
    async getSettings(raw) {
      const input = settingsScopeSchema.parse(raw);
      switch (input.scope) {
        case "global":
          return kernel.getGlobalSettings();
        case "project":
          return kernel.getProjectSettings(input.projectDir);
        case "loom":
          return kernel.getLoomSettings(input.loom);
      }
    },
    async setSettings({ settings, ...scope }) {
      const input = settingsScopeSchema.parse(scope);
      switch (input.scope) {
        case "global":
          await kernel.setGlobalSettings(settings);
          break;
        case "project":
          await kernel.setProjectSettings(input.projectDir, settings);
          break;
        case "loom":
          await kernel.setLoomSettings(input.loom, settings);
          break;
      }
      return { status: "saved" };
    },
    async stop(input) {
      const { force } = z.strictObject({ force: z.boolean() }).parse(input);
      stopping = true;
      if (!force) {
        await Promise.allSettled(admissions);
        if (kernel.listActiveRuns({ limit: 1 }).entries.length) {
          stopping = false;
          return { status: "confirmation-required" };
        }
      }
      try {
        await kernel.stop();
      } finally {
        closeListener();
      }
      return { status: "stopped" };
    },
  };
  function ensureReady() {
    if (stopping)
      throw new KernelEndpointUnavailableError(
        "execution",
        "Kernel is stopping",
      );
  }
  async function dispatch(operation: string, input: unknown) {
    ensureReady();
    if (!Object.hasOwn(handlers, operation))
      throw new LoomError(
        "validation",
        `Unknown Kernel operation: ${operation}`,
      );
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw new LoomError("validation", "Expected a JSON request object");
    // Each operation delegates field validation to the capability that owns it.
    const handle = handlers[operation as keyof KernelOperations] as (
      input: unknown,
    ) => Promise<unknown>;
    return handle(input);
  }
  return { dispatch, ensureReady };
}
