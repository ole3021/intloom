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
import { bindSelected } from "./installations/binding.ts";
import { createAdmissions } from "./runs/admission.ts";
import { createRecovery } from "./runs/recovery.ts";
import { workflowHandoff } from "./runs/upgrade.ts";
import type { KernelHandoff, KernelRelease } from "./protocol/control.ts";
import {
  modelSettingsSchema,
  resolveSettings,
  type SettingsScope,
  type ModelSettings,
  type ServerSettings,
} from "./settings.ts";
import { openNpmLooms } from "./installations/npm.ts";
import { manageProject } from "./installations/project.ts";
import type {
  ProjectRequest,
  ProjectResult,
} from "./installations/project-contracts.ts";
import { npmAcquisition } from "./installations/acquire.ts";
import {
  listLoomsSchema,
  listInstallationsSchema,
  localBuildBindingSchema,
  namedLoomBindingSchema,
  type AcquireLoomInput,
  type UpgradeLoomInput,
  type LocalLoomSelection,
  type ListLoomsOptions,
  type ResolvedLocalLoom,
  type ResolvedLoom,
  type ResolveLoomInput,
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

import { webOptionsSchema, type WebOptions } from "./tools/web.ts";
import { tavilyProvider } from "./tools/tavily.ts";
import { RunLifecycle } from "./runs/lifecycle.ts";
import { answerWorkflowQuestion } from "./runs/questions.ts";
import { finishPause } from "./runs/finalize.ts";
import type { SubmissionResult } from "./tools/interactions.ts";

export interface KernelOptions extends DataOptions {
  readonly globalModulesDir?: string;
  readonly nodePath?: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly cancellationGraceMs?: number;
  readonly modelOverrides?: ModelSettings;
  readonly web?: WebOptions | false;
}
export interface KernelServer
  extends Omit<KernelData, "close">,
    ServerSettings {
  stop(): Promise<void>;
  project(input: ProjectRequest): Promise<ProjectResult>;
  listLooms(options?: ListLoomsOptions): Promise<readonly LoomListEntry[]>;
  refreshLooms(): Promise<readonly LoomListEntry[]>;
  resolveLoom(input: ResolveLoomInput): Promise<ResolvedLoom>;
  resolveLoom(input: LocalLoomSelection): Promise<ResolvedLocalLoom>;
  resolveLoom(
    input: ResolveLoomInput | LocalLoomSelection,
  ): Promise<ResolvedLoom | ResolvedLocalLoom>;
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
  options: KernelOptions = {},
): Promise<KernelServer> {
  return openRuntime(options);
}

export async function openRuntime(
  options: KernelOptions,
  adapter?: AgentAdapter,
  port?: number,
  release?: KernelRelease,
) {
  const config = z
    .strictObject({
      dataDir: z.string().optional(),
      globalModulesDir: z.string().min(1).optional(),
      nodePath: z.string().min(1).default(process.execPath),
      env: environmentSchema.default({}),
      cancellationGraceMs: z.number().int().nonnegative().default(2000),
      modelOverrides: modelSettingsSchema.optional(),
      web: z.union([z.literal(false), webOptionsSchema]).optional(),
    })
    .parse(options);
  if (process.platform !== "darwin" && process.platform !== "linux")
    throw new Error("Code runtime supports macOS and Linux");
  if (process.versions.bun && !options.nodePath)
    throw new Error(
      "A Node executable is required when the host runs under Bun",
    );
  const key = process.env.TAVILY_API_KEY?.trim();
  const web: WebOptions =
    config.web === false
      ? {}
      : {
          ...config.web,
          provider:
            config.web?.provider ?? (key ? tavilyProvider(key) : undefined),
        };
  const { version: kernelVersion } = z
    .object({ version: z.string() })
    .parse(
      JSON.parse(
        await readFile(new URL("../package.json", import.meta.url), "utf8"),
      ),
    );
  const {
    data,
    runs,
    settings,
    providers,
    getStore,
    closeRunStore,
    catalog,
    generations,
  } = await openDataResources(
    config.dataDir === undefined ? {} : { dataDir: config.dataDir },
  );
  const owner = { id: randomUUID(), pid: process.pid };
  let npmLooms: Awaited<ReturnType<typeof openNpmLooms>>;
  let interrupted: string[];
  let handoff: KernelHandoff | undefined;
  try {
    npmLooms = await openNpmLooms(
      config.globalModulesDir,
      port !== undefined,
      catalog,
    );
    ({ interrupted, handoff } = runs.claim(owner, port, release));
  } catch (error) {
    await data.close();
    throw error;
  }
  const active = new Map<string, RunLifecycle>();
  const validations = new Map<
    string,
    { controller: AbortController; done: Promise<SubmissionResult> }
  >();
  const waitingEnv = new Map<string, Readonly<Record<string, string>>>();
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
  function executionEnv(
    run: RunRecord,
    env?: Readonly<Record<string, string>>,
  ) {
    return {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      TMPDIR: run.tempDir,
      TMP: run.tempDir,
      TEMP: run.tempDir,
      ...config.env,
      ...env,
    };
  }
  function launch(
    run: RunRecord,
    bound: BoundLoom,
    plan: ExecutionPlan,
    env?: Readonly<Record<string, string>>,
  ) {
    const { runId, loom } = run;
    waitingEnv.delete(runId);
    if (run.workflow?.waitingFor) {
      if (env) waitingEnv.set(runId, env);
      return;
    }
    const lifecycle = new RunLifecycle(data, runs, run, bound, {
      nodePath: config.nodePath,
      cancellationGraceMs: config.cancellationGraceMs,
      kernelVersion,
      kernelRuntime: getRuntimeInfo(),
      plan,
      ...(adapter && { agent: adapter }),
      getStore: (scope) => getStore(loom, scope === "run" ? runId : undefined),
      closeRunStore: () => closeRunStore(runId),
      env: executionEnv(run, env),
      web,
    });
    active.set(runId, lifecycle);
    void lifecycle.done.then(
      () => {
        active.delete(runId);
        if (env && runs.progress(runId).workflow?.waitingFor)
          waitingEnv.set(runId, env);
        else waitingEnv.delete(runId);
      },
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
    const run = runs.progress(runId);
    if (run.phase === "paused") {
      if (pause.type === "user" && run.pause?.type === "upgrade")
        runs.update(runId, { type: "phase", data: { phase: "paused", pause } });
      return;
    }
    const lifecycle = active.get(runId);
    if (!lifecycle && run.phase === "running" && run.workflow?.waitingFor) {
      runs.update(runId, { type: "phase", data: { phase: "pausing", pause } });
      const validation = validations.get(runId);
      validation?.controller.abort();
      await validation?.done.catch(() => {});
      await finishPause(data, runs, runId);
      return;
    }
    if (
      !lifecycle ||
      run.phase === "cancelling" ||
      run.phase === "finalizing" ||
      run.workflow?.next === null
    )
      throw new LoomError("validation", "This Run cannot be paused");
    lifecycle.pause(pause);
    await lifecycle.done;
    if (runs.progress(runId).phase !== "paused")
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
    if (
      run.phase === "paused" ||
      (!active.has(runId) && run.workflow?.waitingFor)
    ) {
      runs.update(
        runId,
        { type: "phase", data: { phase: "cancelling" } },
        undefined,
        { cancellationReason: reason ?? "Run cancelled" },
      );
      waitingEnv.delete(runId);
      const validation = validations.get(runId);
      validation?.controller.abort();
      void recovery
        .settleInterruptedRun(runs.require(runId), validation?.done)
        .catch(() => {});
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
  const npmPackages = npmAcquisition({
    dataDir: data.dataDir,
    npmLooms,
    catalog,
    generations,
    builds,
    nodePath: config.nodePath,
    load: (input): Promise<ResolvedLoom> => admission.resolveLoom(input),
    signal: shutdown.signal,
  });
  const scheduling = {
    owner,
    ensureOpen,
    launch,
    data,
    runs,
    generations,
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
  const upgrades = workflowHandoff(
    runs,
    active,
    () => starting.size > 0,
    recovery.resumeRun,
  );
  const server: KernelServer = {
    ...queries,
    ...settings,
    project(input) {
      ensureOpen();
      return trackStarting(
        npmPackages.schedule(() =>
          manageProject(
            input,
            data.dataDir,
            npmLooms,
            builds,
            generations,
            shutdown.signal,
          ),
        ),
      );
    },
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
    resolveLoom: ((input: ResolveLoomInput | LocalLoomSelection) => {
      ensureOpen();
      return trackStarting(admission.resolveLoom(input));
    }) as KernelServer["resolveLoom"],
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
      if (found?.question.origin === "workflow") {
        const { runId, question } = found;
        if (question.status !== "pending" && question.status !== "deferred")
          throw new LoomError(
            "validation",
            `No pending question '${questionId}'`,
          );
        const raw = snapshotJsonValue(answer);
        await lifecycle?.done;
        ensureOpen();
        if (validations.has(runId))
          throw new LoomError(
            "validation",
            "An answer is already being validated",
          );
        const controller = new AbortController();
        const env = waitingEnv.get(runId);
        const done = answerWorkflowQuestion(runId, question, raw, {
          runs,
          builds,
          nodePath: config.nodePath,
          kernelVersion,
          signal: AbortSignal.any([controller.signal, shutdown.signal]),
          env: executionEnv(runs.progress(runId), env),
        }).finally(() => validations.delete(runId));
        validations.set(runId, { controller, done });
        const result = await trackAdmission(done);
        if (result.status === "accepted") {
          try {
            await recovery.resumeRun(runId, env ? { env } : {});
          } catch {
            // The answer is durable even when the pinned build or a resource is unavailable.
            return { status: "accepted", resumeRequired: true };
          }
        }
        return result;
      }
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
      const run = runs.require(runId, "result");
      if (run.result) return run.result;
      const pending = finalizing.get(runId);
      if (pending) return pending;
      if (run.interruption) throw new RunInterruptedError(runs.require(runId));
      const lifecycle = active.get(runId);
      if (!lifecycle && (run.workflow?.waitingFor || run.phase === "paused"))
        throw new LoomError("validation", "Workflow is suspended");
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
        for (const [id, lifecycle] of active) {
          const run = runs.progress(id);
          if (run.phase !== "pausing" && !run.workflow?.waitingFor)
            lifecycle.cancel("Kernel runtime closed");
        }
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
  await Promise.allSettled(
    runs.answeredWaits().map((id) => recovery.resumeRun(id)),
  );
  const upgrade = handoff && (await upgrades.restore(handoff.upgradeId));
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
    upgrades,
    upgrade,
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
    async listInstallations(input: z.input<typeof listInstallationsSchema>) {
      ensureOpen();
      return catalog.list(listInstallationsSchema.parse(input).name);
    },
    installLoom(input: Parameters<typeof npmPackages.install>[0]) {
      ensureOpen();
      return trackStarting(npmPackages.install(input));
    },
    useLoom(input: Parameters<typeof npmPackages.use>[0]) {
      ensureOpen();
      return trackStarting(npmPackages.use(input));
    },
    removeLoom(input: Parameters<typeof npmPackages.remove>[0]) {
      ensureOpen();
      return trackStarting(npmPackages.remove(input));
    },
    migrateLoom(input: { loom: StartRunInput["loom"] }) {
      ensureOpen();
      const { loom: selected } = z
        .strictObject({
          loom: z.union([localBuildBindingSchema, namedLoomBindingSchema]),
        })
        .parse(input);
      if (selected.source === "managed")
        throw new LoomError(
          "validation",
          "Select this version as the default to migrate its Store",
        );
      return trackStarting(
        npmPackages.schedule(async () => {
          const { loom, bound, check } = await bindSelected(
            selected,
            npmLooms,
            data.dataDir,
            builds,
          );
          return generations.activate(
            loom,
            bound,
            config.nodePath,
            shutdown.signal,
            check,
          );
        }),
      );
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
    abandonResume: runs.abandonResume,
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
