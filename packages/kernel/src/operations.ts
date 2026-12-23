import { runEffortSchema } from "./protocol/effort.ts";
import { providerCatalog } from "./providers/catalog.ts";
import { z } from "zod";
import { absolutePathSchema } from "@intloom/loom-sdk/framework";
import { LoomError } from "./errors.ts";
import { settingsScopeSchema } from "./settings.ts";
import {
  KernelEndpointUnavailableError,
  type KernelOperations,
} from "./protocol/service.ts";
import type { openRuntime } from "./runtime.ts";
import { locateRunFile } from "./runs/outputs.ts";
import { runHistoryEntry } from "./runs/history/view.ts";
import { historyDetail } from "./protocol/history.ts";
import { environmentSchema } from "./runs/contracts.ts";
import { stopRequestSchema, upgradeRequestSchema } from "./protocol/control.ts";
import { preventDowngrade } from "./persistence/release.ts";

const resumeSelection = z.strictObject({
  runId: z.uuid(),
  reasoningEffort: runEffortSchema.nullable().optional(),
});
const historyDetailSchema = z.union([
  z.strictObject({ runId: z.uuid(), historyId: z.int().positive() }),
  z.strictObject({ runId: z.uuid(), executionId: z.uuid() }),
]);

export function applicationOperations(
  kernel: Awaited<ReturnType<typeof openRuntime>>,
  closeListener: () => void,
) {
  let stopping = false;
  let draining = false;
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
    project: kernel.project,
    async providerCatalog(input) {
      z.strictObject({}).parse(input);
      return structuredClone(providerCatalog);
    },
    listProviders: kernel.providers.listProviders,
    saveProvider: kernel.providers.saveProvider,
    async removeProvider(input) {
      return kernel.providers.removeProvider(input);
    },
    async setModel({ purpose, model, ...scope }) {
      await kernel.setModel(scope, purpose, model);
      return { status: "saved" };
    },
    resolveLoom: (selection) => kernel.resolveLoom(selection),
    acquireLoom: (input) => kernel.acquireLoom(input),
    installLoom: kernel.installLoom,
    useLoom: kernel.useLoom,
    removeLoom: kernel.removeLoom,
    migrateLoom: kernel.migrateLoom,
    listInstallations: kernel.listInstallations,
    upgradeLoom: (input) => kernel.upgradeLoom(input),
    async listLooms(options) {
      if (!options.projectDir && Object.keys(options).length === 0)
        return kernel.refreshLooms();
      return kernel.listLooms(options);
    },
    startRun: (input) => kernel.startRun(input),
    async receipt({ requestId }) {
      const runId = await kernel.receipt(requestId);
      return runId
        ? { status: "found", requestId, runId }
        : { status: "not-found" };
    },
    async retryFinalization({ runId }) {
      await kernel.retryFinalization(runId);
      return { runId };
    },
    async state({ runId }) {
      if (!kernel.hasRun(runId)) return { status: "not-found" };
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
    async history({ runId, ...options }) {
      if (!kernel.hasRun(runId)) return { status: "not-found" };
      return { status: "found", ...(await kernel.historyPage(runId, options)) };
    },
    async historyDetail(input) {
      const selector = historyDetailSchema.parse(input);
      if ("historyId" in selector) {
        const entry = await kernel.getHistoryEntry(selector.historyId);
        if (entry?.runId !== selector.runId) return { status: "not-found" };
        const detail = runHistoryEntry(entry);
        if (!historyDetail.safeParse(detail).success)
          throw new LoomError(
            "load",
            "This History entry has an unsupported format",
            {
              details: { ...selector, reason: "unsupported-record" },
            },
          );
        return { status: "found", entry: detail };
      }
      const execution = await kernel.getExecution(selector.executionId);
      return execution?.mode === "run" && execution.runId === selector.runId
        ? { status: "found", execution }
        : { status: "not-found" };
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
      if (!kernel.hasRun(runId)) return { status: "not-found" };
      return { status: kernel.requestCancellation(runId) };
    },
    async pause(input) {
      const { runId } = z.strictObject({ runId: z.uuid() }).parse(input);
      await kernel.pauseRun(runId);
      return { runId };
    },
    async abandonResume(input) {
      const { runId } = z
        .strictObject({ runId: z.uuid(), confirmed: z.literal(true) })
        .parse(input);
      await kernel.abandonResume(runId);
      return { runId };
    },
    previewResume: (input) =>
      kernel.previewResume(resumeSelection.parse(input)),
    async resume(input) {
      const { runId, env, reasoningEffort } = resumeSelection
        .extend({ env: environmentSchema.optional() })
        .parse(input);
      await kernel.resumeRun(runId, {
        ...(env && { env }),
        ...(reasoningEffort !== undefined && { reasoningEffort }),
      });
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
      if (draining) ensureReady();
      const { force } = stopRequestSchema.parse(input);
      if (!stopping && !force && kernel.hasWork())
        return { status: "confirmation-required" };
      stopping = true;
      try {
        await kernel.stop();
      } finally {
        closeListener();
      }
      return { status: "stopped" };
    },
  };
  function ensureReady() {
    if (stopping || draining)
      throw new KernelEndpointUnavailableError(
        "execution",
        "Kernel is stopping",
      );
  }
  async function dispatch(operation: string, input: unknown) {
    if (
      !(draining && (operation === "pause" || operation === "cancel")) &&
      ![
        "state",
        "receipt",
        "result",
        "runs",
        "history",
        "historyDetail",
        "question",
        "stop",
      ].includes(operation)
    )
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
  function call<K extends keyof KernelOperations>(
    operation: K,
    input: KernelOperations[K]["input"],
  ): Promise<KernelOperations[K]["result"]> {
    return dispatch(operation, input) as Promise<KernelOperations[K]["result"]>;
  }
  async function control(operation: string, input: unknown) {
    ensureReady();
    if (operation === "stop") return dispatch(operation, input);
    if (operation === "impact") {
      z.strictObject({}).parse(input);
      return kernel.upgrades.impact();
    }
    if (operation !== "upgrade")
      throw new LoomError("validation", "Unknown Kernel control operation");
    const request = upgradeRequestSchema.parse(input);
    preventDowngrade(kernel.kernelVersion, request.target.kernelVersion);
    draining = true;
    try {
      await kernel.upgrades.drain(request);
      stopping = true;
    } finally {
      draining = false;
    }
    try {
      await kernel.stop();
    } finally {
      closeListener();
    }
    return { status: "stopped", upgradeId: request.upgradeId };
  }
  return { dispatch, control, call, accepting: () => !stopping && !draining };
}
