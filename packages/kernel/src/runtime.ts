import type { RunEffort } from "./protocol/effort.ts";
import type { ExecutionPlan } from "./runs/effort.ts";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { openDataResources, type KernelData } from "./data.ts";
import { publishEndpoint } from "./persistence/endpoint.ts";
import type { DataOptions } from "./paths.ts";
import type { BoundLoom } from "./installations/compiled.ts";
import { openBuilds } from "./installations/artifacts.ts";
import { createAdmissions } from "./runs/admission.ts";
import { createRecovery } from "./runs/recovery.ts";
import {
  modelSettingsSchema,
  resolveSettings,
  type SettingsScope,
  type ModelSettings,
  type ServerSettings,
} from "./settings.ts";
import { openNpmLooms } from "./installations/npm.ts";
import { npmAcquisition } from "./installations/acquire.ts";
import {
  listLoomsSchema,
  type AcquireLoomInput,
  type UpgradeLoomInput,
  type LocalLoomSelection,
  type ListLoomsOptions,
  type LoadedLocalLoom,
  type LoadedLoom,
  type LoadLoomInput,
  type LoomListEntry,
} from "./installations/contracts.ts";
import { LoomError } from "./errors.ts";
import { snapshotJsonValue } from "./persistence/json.ts";
import { environmentSchema } from "./runs/contracts.ts";
import { getRuntimeInfo } from "./executions/runtime-info.ts";
import type { AgentAdapter } from "./executions/contracts.ts";
import type { RunResult } from "./runs/result.ts";
import {
  RunInterruptedError,
  type PauseReason,
  type RunRecord,
  type StartRunInput,
} from "./runs/contracts.ts";

import { RunLifecycle } from "./runs/lifecycle.ts";
import type { SubmissionResult } from "./tools/interactions.ts";

export interface ServerOptions extends DataOptions {
  readonly globalModulesDir?: string;
  readonly nodePath?: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly cancellationGraceMs?: number;
  readonly modelOverrides?: ModelSettings;
}
export interface KernelServer
  extends Omit<KernelData, "close">,
    ServerSettings {
  stop(): Promise<void>;
  listLooms(options?: ListLoomsOptions): Promise<readonly LoomListEntry[]>;
  refreshLooms(): Promise<readonly LoomListEntry[]>;
  loadLoom(input: LoadLoomInput): Promise<LoadedLoom>;
  loadLoom(input: LocalLoomSelection): Promise<LoadedLocalLoom>;
  loadLoom(
    input: LoadLoomInput | LocalLoomSelection,
  ): Promise<LoadedLoom | LoadedLocalLoom>;
  startRun(
    input: StartRunInput,
  ): Promise<{ readonly runId: string; readonly requestId: string }>;
  receipt(requestId: string): Promise<string | undefined>;
  retryFinalization(runId: string): Promise<RunResult>;
  resumeRun(
    runId: string,
    options?: {
      readonly processesStopped?: true;
      readonly reasoningEffort?: RunEffort | null;
      readonly env?: Readonly<Record<string, string>>;
    },
  ): Promise<void>;
  submitAnswer(questionId: string, answer: unknown): Promise<SubmissionResult>;
  pauseRun(runId: string): Promise<void>;
  cancelRun(runId: string, reason?: string): Promise<void>;
  /**
   * Test helper for awaiting the finalized Run result.
   * Clients follow Run status and read `getRunOutcome(runId)` after it ends.
   */
  waitRun(runId: string): Promise<RunResult>;
  finalizeInterruptedRun(
    runId: string,
    confirmation: { readonly processesStopped: true },
  ): Promise<RunResult>;
}

export async function startServer(
  options: ServerOptions = {},
): Promise<KernelServer> {
  return openRuntime(options);
}

export async function openRuntime(
  options: ServerOptions,
  adapter?: AgentAdapter,
  port?: number,
) {
  const config = z
    .strictObject({
      dataDir: z.string().optional(),
      globalModulesDir: z.string().min(1).optional(),
      nodePath: z.string().min(1).default(process.execPath),
      env: environmentSchema.default({}),
      cancellationGraceMs: z.number().int().nonnegative().default(2000),
      modelOverrides: modelSettingsSchema.optional(),
    })
    .parse(options);
  if (process.platform !== "darwin" && process.platform !== "linux")
    throw new Error("Code runtime supports macOS and Linux");
  if (process.versions.bun && !options.nodePath)
    throw new Error(
      "A Node executable is required when the host runs under Bun",
    );
  const { version: kernelVersion } = z
    .object({ version: z.string() })
    .parse(
      JSON.parse(
        await readFile(new URL("../package.json", import.meta.url), "utf8"),
      ),
    );
  const npmLooms = await openNpmLooms(
    config.globalModulesDir,
    port !== undefined,
  );
  const { data, runs, settings, providers, getStore, closeRunStore } =
    await openDataResources(
      config.dataDir === undefined ? {} : { dataDir: config.dataDir },
    );
  const owner = { id: randomUUID(), pid: process.pid };
  let interrupted: string[];
  try {
    interrupted = runs.claim(owner, port);
  } catch (error) {
    await data.close();
    throw error;
  }
  const active = new Map<string, RunLifecycle>();
  const starting = new Set<Promise<unknown>>();
  const admissions = new Set<Promise<unknown>>();
  function trackAdmission<T>(promise: Promise<T>) {
    admissions.add(promise);
    return trackStarting(promise.finally(() => admissions.delete(promise)));
  }
  let closing: Promise<void> | undefined;
  const ensureOpen = () => {
    if (closing) throw new Error("Kernel runtime is closed");
  };
  function launch(
    run: RunRecord,
    bound: BoundLoom,
    plan: ExecutionPlan,
    env?: Readonly<Record<string, string>>,
  ) {
    const { runId, loom } = run;
    const lifecycle = new RunLifecycle(data, runs, run, bound, {
      nodePath: config.nodePath,
      cancellationGraceMs: config.cancellationGraceMs,
      kernelVersion,
      kernelRuntime: getRuntimeInfo(),
      plan,
      ...(adapter && { agent: adapter }),
      getStore: (scope) => getStore(loom, scope === "run" ? runId : undefined),
      closeRunStore: () => closeRunStore(runId),
      env: {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        TMPDIR: run.tempDir,
        TMP: run.tempDir,
        TEMP: run.tempDir,
        ...config.env,
        ...env,
      },
    });
    active.set(runId, lifecycle);
    void lifecycle.done.then(
      () => active.delete(runId),
      () => active.delete(runId),
    );
  }

  function trackStarting<T>(promise: Promise<T>): Promise<T> {
    starting.add(promise);
    void promise.then(
      () => starting.delete(promise),
      () => starting.delete(promise),
    );
    return promise;
  }

  async function requestPause(runId: string, pause: PauseReason) {
    ensureOpen();
    const run = runs.require(runId);
    if (run.phase === "paused") {
      if (pause.type === "user" && run.pause?.type === "upgrade")
        runs.update(runId, { type: "phase", data: { phase: "paused", pause } });
      return;
    }
    const lifecycle = active.get(runId);
    if (
      !lifecycle ||
      run.phase === "cancelling" ||
      run.phase === "finalizing" ||
      run.workflow?.next === null
    )
      throw new LoomError("validation", "This Run cannot be paused");
    lifecycle.pause(pause);
    await lifecycle.done;
    if (runs.require(runId).phase !== "paused")
      throw new LoomError("validation", "This Run was not paused");
  }

  function requestCancellation(runId: string, reason?: string) {
    ensureOpen();
    if (reason !== undefined) z.string().trim().min(1).parse(reason);
    const run = runs.require(runId);
    if (run.phase === "finished") return "ended";
    if (finalizing.has(runId)) return "finalizing";
    if (run.interruption) throw new RunInterruptedError(run);
    if (run.phase === "finalizing") return "finalizing";
    if (run.phase === "cancelling") return "already-requested";
    if (run.phase === "paused") {
      runs.update(
        runId,
        { type: "phase", data: { phase: "cancelling" } },
        undefined,
        { cancellationReason: reason ?? "Run cancelled" },
      );
      void recovery.settleInterruptedRun(runs.require(runId)).catch(() => {});
      return "requested";
    }
    const lifecycle = active.get(runId);
    if (!lifecycle) throw new Error("Run has no active scheduling operation");
    lifecycle.cancel(reason);
    return "requested";
  }
  const { close: closeData, ...queries } = data;
  const shutdown = new AbortController();
  const builds = openBuilds(data.dataDir, shutdown.signal);
  const npmPackages = npmAcquisition(
    npmLooms.globalRoot,
    config.globalModulesDir,
    (name, reasoningEffort): Promise<LoadedLoom> =>
      admission.loadLoom({ name, reasoningEffort }),
    builds.verify,
    shutdown.signal,
  );
  const scheduling = {
    owner,
    ensureOpen,
    launch,
    data,
    runs,
    npmPackages,
    builds,
  };
  const admission = createAdmissions({
    ...scheduling,
    settings,
    providers,
    npmLooms,
    modelOverrides: config.modelOverrides,
  });
  const recovery = createRecovery({
    ...scheduling,
    active,
    interrupted,
    port,
    trackAdmission,
    settingsForExecution: admission.settingsForExecution,
  });
  const { finalizing, recoverInterruptedRuns } = recovery;
  const server: KernelServer = {
    ...queries,
    ...settings,
    listLooms(options = {}) {
      ensureOpen();
      return trackStarting(
        (async () => {
          const request = listLoomsSchema.safeParse(options);
          if (!request.success)
            throw new LoomError("validation", "Invalid Loom list request", {
              cause: request.error,
            });
          return npmLooms.list(request.data.projectDir, data.dataDir);
        })(),
      );
    },
    refreshLooms() {
      ensureOpen();
      return trackStarting(npmLooms.refresh());
    },
    loadLoom: ((input: LoadLoomInput | LocalLoomSelection) => {
      ensureOpen();
      return trackStarting(admission.loadLoom(input));
    }) as KernelServer["loadLoom"],
    startRun(input) {
      ensureOpen();
      return trackAdmission(admission.start(input));
    },
    async receipt(requestId) {
      return runs.receipt(z.uuid().parse(requestId));
    },
    resumeRun: recovery.resumeRun,
    pauseRun: (runId) => requestPause(runId, { type: "user" }),
    async submitAnswer(questionId, answer) {
      ensureOpen();
      const found = runs.findQuestion(z.uuid().parse(questionId));
      const lifecycle = found && active.get(found.runId);
      if (lifecycle)
        return lifecycle.submitAnswer(
          found.question,
          snapshotJsonValue(answer),
        );
      throw new Error(`No active question '${questionId}'`);
    },
    async cancelRun(runId, reason) {
      requestCancellation(runId, reason);
    },
    async waitRun(runId) {
      ensureOpen();
      const run = runs.require(runId);
      if (run.result) return run.result;
      const pending = finalizing.get(runId);
      if (pending) return pending;
      if (run.interruption) throw new RunInterruptedError(run);
      const lifecycle = active.get(runId);
      if (!lifecycle) throw new Error("Run has no active scheduling operation");
      const result = await lifecycle.done;
      if (!result) throw new LoomError("validation", "Workflow is suspended");
      return result;
    },
    finalizeInterruptedRun: recovery.finalizeInterruptedRun,
    retryFinalization: recovery.retryFinalization,
    stop() {
      closing ??= (async () => {
        recovery.stop();
        shutdown.abort();
        builds.close();
        for (const [id, lifecycle] of active)
          if (runs.require(id).phase !== "pausing")
            lifecycle.cancel("Kernel runtime closed");
        await Promise.allSettled(starting);
        const results = await Promise.allSettled(
          [...active.values()]
            .map((lifecycle) => lifecycle.done)
            .concat([...finalizing.values()]),
        );
        try {
          await unpublish?.();
          runs.release(owner);
        } finally {
          await closeData();
        }
        const failed = results.find((result) => result.status === "rejected");
        if (failed?.status === "rejected") throw failed.reason;
      })();
      return closing;
    },
  };
  await recoverInterruptedRuns();
  const unpublish =
    port === undefined
      ? undefined
      : await publishEndpoint(data.dataDir, {
          instanceId: owner.id,
          pid: owner.pid,
          port,
        });
  return Object.assign(server, {
    providers,
    previewResume: (input: Parameters<typeof admission.previewResume>[0]) =>
      trackStarting(admission.previewResume(input)),
    instanceId: owner.id,
    kernelVersion,
    globalModulesDir: npmLooms.globalRoot,
    acquireLoom(input: AcquireLoomInput) {
      ensureOpen();
      return trackStarting(npmPackages.acquire(input));
    },
    upgradeLoom(input: UpgradeLoomInput) {
      ensureOpen();
      return trackStarting(npmPackages.upgrade(input));
    },
    async effectiveSettings(scope: SettingsScope) {
      ensureOpen();
      const { effectiveModels } = await resolveSettings(
        settings,
        scope,
        providers,
        config.modelOverrides,
      );
      return effectiveModels;
    },
    hasWork: () =>
      admissions.size > 0 || active.size > 0 || finalizing.size > 0,
    hasRun: runs.exists,
    findQuestion: runs.findQuestion,
    requestCancellation,
    requestPause,
    listActiveRuns(options?: Parameters<KernelServer["listRuns"]>[0]) {
      const scan = runs.scan(options, {
        instanceId: owner.id,
        ids: [...active.keys()],
      });
      let result = scan.next();
      while (!result.done) result = scan.next();
      return result.value;
    },
  });
}
