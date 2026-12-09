import { randomUUID } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { openDataResources, type KernelData } from "./data.ts";
import {
  loomDataKey,
  resolveDirectory,
  resolveWorkDirectory,
  runDirectory,
  type DataOptions,
} from "./paths.ts";
import { readCompiledLoom, type BoundLoom } from "./installations/compiled.ts";
import {
  missingModelsError,
  modelSettingsSchema,
  resolveSettings,
  scopeForLoom,
  type SettingsScope,
  type WorkDirectoryChoice,
  type ModelPurpose,
  type ModelSettings,
  type ServerSettings,
} from "./settings.ts";
import { openNpmLooms } from "./installations/npm.ts";
import { npmAcquisition } from "./installations/acquire.ts";
import {
  listLoomsSchema,
  loadLoomSchema,
  localSelectionSchema,
  type AcquireLoomInput,
  type LocalLoomSelection,
  type ListLoomsOptions,
  type LoadedLocalLoom,
  type LoadedLoom,
  type LoadLoomInput,
  type LoomListEntry,
  type LocalLoomBinding,
} from "./installations/contracts.ts";
import { fromErrorData, LoomError } from "./errors.ts";
import { assertJsonValue } from "./persistence/json.ts";
import {
  launchExecution,
  type ExecutionProcess,
} from "./executions/process/launch.ts";
import { loomInspectionSchema } from "./executions/process/protocol.ts";
import { getRuntimeInfo } from "./executions/runtime-info.ts";
import {
  completeExeSchema,
  type AgentAdapter,
} from "./executions/contracts.ts";
import type { RunResult } from "./runs/result.ts";
import {
  environmentSchema,
  RunInterruptedError,
  startRunSchema,
  type RunRecord,
  type StartRunInput,
} from "./runs/contracts.ts";
import { finalizeInterrupted } from "./runs/finalize.ts";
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
  loadLoom(input: LoadLoomInput): Promise<LoadedLoom>;
  loadLoom(): Promise<readonly LoomListEntry[]>;
  loadLoom(input: LocalLoomSelection): Promise<LoadedLocalLoom>;
  loadLoom(
    input: LoadLoomInput | LocalLoomSelection,
  ): Promise<LoadedLoom | LoadedLocalLoom>;
  startRun(input: StartRunInput): Promise<{ readonly runId: string }>;
  resumeRun(
    runId: string,
    options?: {
      readonly processesStopped?: true;
      readonly env?: Readonly<Record<string, string>>;
    },
  ): Promise<void>;
  submitAnswer(questionId: string, answer: unknown): Promise<SubmissionResult>;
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
  const { data, runs, settings, getStore, closeRunStore } =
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
  const inspections = new Set<ExecutionProcess>();
  const starting = new Set<Promise<unknown>>();
  const finalizing = new Map<string, Promise<RunResult>>();
  const resuming = new Set<string>();
  const awaitingRecovery = new Set(port === undefined ? [] : interrupted);
  let recoveryTimer: NodeJS.Timeout | undefined;
  function settleInterruptedRun(run: RunRecord): Promise<RunResult> {
    const { runId } = run;
    const pending = finalizing.get(runId);
    if (pending) return pending;
    const promise = finalizeInterrupted(data, runs, run).finally(() =>
      finalizing.delete(runId),
    );
    finalizing.set(runId, promise);
    return promise;
  }
  function recoverInterruptedRuns() {
    const settling = [];
    for (const runId of awaitingRecovery) {
      if (resuming.has(runId)) continue;
      const status = runs.processStatus(runId);
      if (status === "present") continue;
      awaitingRecovery.delete(runId);
      if (status === "stopped")
        settling.push(settleInterruptedRun(runs.require(runId)));
    }
    if (awaitingRecovery.size)
      recoveryTimer = setTimeout(recoverInterruptedRuns, 1000).unref();
    // A Run missing finalization material must not prevent other Runs from settling.
    return Promise.allSettled(settling);
  }
  let closing: Promise<void> | undefined;
  const ensureOpen = () => {
    if (closing) throw new Error("Kernel runtime is closed");
  };
  async function settingsFor(
    loom: RunRecord["loom"],
    requiredModels: readonly ModelPurpose[],
  ) {
    const resolved = await resolveSettings(
      settings,
      scopeForLoom(loom),
      config.modelOverrides,
    );
    return {
      ...resolved,
      missingModels: requiredModels.filter(
        (purpose) => resolved.models[purpose] === undefined,
      ),
    };
  }

  async function workDirectoryFor(
    loom: StartRunInput["loom"],
    required: boolean,
    saved: string | undefined,
    requested?: string,
  ): Promise<WorkDirectoryChoice> {
    const path =
      requested === undefined
        ? undefined
        : await resolveWorkDirectory(requested, data.dataDir);
    if ("projectDir" in loom && loom.projectDir) {
      if (path !== undefined && path !== loom.projectDir)
        throw new LoomError(
          "validation",
          "A project Loom uses its project root as workDir",
          {
            details: { projectDir: loom.projectDir, workDir: path },
          },
        );
      return { source: "project", path: loom.projectDir };
    }
    if (path !== undefined) return { source: "request", path };
    if (saved !== undefined) return { source: "loom", path: saved };
    return { source: required ? "required" : "run" };
  }
  function launch(
    run: RunRecord,
    bound: BoundLoom,
    models: ModelSettings,
    env?: Readonly<Record<string, string>>,
  ) {
    const { runId, loom } = run;
    const lifecycle = new RunLifecycle(data, runs, run, bound, {
      nodePath: config.nodePath,
      cancellationGraceMs: config.cancellationGraceMs,
      kernelVersion,
      kernelRuntime: getRuntimeInfo(),
      models,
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

  async function resolveLocal(directory: string) {
    const root = await realpath(resolve(directory));
    const bound = await readCompiledLoom(root);
    const loom: LocalLoomBinding = {
      ...bound.manifest.package,
      schemaVersion: bound.manifest.schemaVersion,
      source: "local-build",
      directory: root,
    };
    return { loom, bound };
  }

  async function inspectDefinition(
    directory: string,
    references: BoundLoom["references"],
  ) {
    let inspection: z.infer<typeof loomInspectionSchema> | undefined;
    let failure: LoomError | undefined;
    const worker = await launchExecution({
      nodePath: config.nodePath,
      workDir: directory,
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", ...config.env },
      async handle(operation, raw) {
        if (operation === "ready") return { mode: "inspect", ...references };
        if (operation === "inspected") {
          inspection = loomInspectionSchema.parse(raw);
        } else if (operation === "done") {
          const { result } = completeExeSchema.parse(raw);
          if (result.status !== "succeeded")
            failure = fromErrorData(result.error);
        } else throw new Error(`Unexpected inspection request: ${operation}`);
      },
    });
    inspections.add(worker);
    if (closing)
      worker.cancel("Kernel runtime closed", config.cancellationGraceMs);
    const exit = await worker.done;
    inspections.delete(worker);
    if (failure) throw failure;
    if (exit.error || !inspection)
      throw new LoomError("load", "Loom inspection did not complete", {
        cause: exit.error,
      });
    return inspection;
  }

  async function inspectLoom<T extends StartRunInput["loom"]>(
    loom: T,
    bound: BoundLoom,
    requestedWorkDir?: string,
  ) {
    const { input, requiredModels } = await inspectDefinition(
      loom.directory,
      bound.references,
    );
    const { missingModels, effectiveModels, workDir } = await settingsFor(
      loom,
      requiredModels,
    );
    const { name, description, requireWorkDir, permissions } = bound.manifest;
    return {
      loom,
      name,
      ...(description === undefined ? {} : { description }),
      requireWorkDir,
      permissions,
      input: {
        kind: input.kind,
        ...(input.schema && { schema: input.schema }),
      },
      requiredModels,
      missingModels,
      effectiveModels,
      workDir: await workDirectoryFor(
        loom,
        requireWorkDir,
        workDir,
        requestedWorkDir,
      ),
    };
  }

  async function settingsForExecution(
    loom: RunRecord["loom"],
    bound: BoundLoom,
    nextStep?: string,
  ) {
    const { entry } = bound.references;
    const inspection =
      entry.kind === "code"
        ? undefined
        : await inspectDefinition(loom.directory, { entry });
    if (nextStep !== undefined && !inspection?.steps?.includes(nextStep))
      throw new LoomError(
        "load",
        `Workflow Step '${nextStep}' is not in this build`,
        {
          details: { step: nextStep },
        },
      );
    const settings = await settingsFor(loom, inspection?.requiredModels ?? []);
    if (settings.missingModels.length)
      throw missingModelsError(settings.missingModels);
    return settings;
  }

  async function start(raw: StartRunInput): Promise<{ runId: string }> {
    const request = startRunSchema.safeParse(raw);
    if (!request.success)
      throw new LoomError("validation", "Invalid Run request", {
        cause: request.error,
      });
    const {
      loom: selected,
      input,
      inputResources,
      workDir: requestedWorkDir,
      env,
    } = request.data;
    const assertUnchanged = npmPackages.watchBinding(selected.directory);
    try {
      assertJsonValue(input);
    } catch (cause) {
      throw new LoomError("validation", "Run input must be JSON data", {
        cause,
      });
    }
    let binding: {
      loom: StartRunInput["loom"];
      bound: BoundLoom;
    };
    try {
      if (selected.source === "local-build") {
        binding = await resolveLocal(selected.directory);
        if (
          binding.loom.name !== selected.name ||
          binding.loom.version !== selected.version ||
          binding.loom.schemaVersion !== selected.schemaVersion ||
          binding.loom.directory !== selected.directory
        )
          throw new Error("The selected local Loom has changed");
      } else {
        const current = await npmLooms.bind(
          selected.name,
          selected.projectDir,
          data.dataDir,
        );
        if (
          current.loom.source !== selected.source ||
          current.loom.version !== selected.version ||
          current.loom.schemaVersion !== selected.schemaVersion ||
          current.loom.directory !== selected.directory ||
          current.loom.projectDir !== selected.projectDir ||
          (current.loom.source === "npm-global" &&
            selected.source === "npm-global" &&
            current.loom.globalModulesDir !== selected.globalModulesDir)
        )
          throw new LoomError("load", "The selected npm Loom has changed", {
            info: "Select it again and review its input and permissions.",
            details: { name: selected.name },
          });
        binding = current;
      }
    } catch (cause) {
      if (cause instanceof LoomError) throw cause;
      throw new LoomError("load", "Could not bind the selected Loom", {
        cause,
        info: "Check the selected build or installation.",
      });
    }
    const { loom, bound } = binding;
    const projectDir = "projectDir" in loom ? loom.projectDir : undefined;
    if (bound.manifest.usage === "project" && projectDir === undefined)
      throw new LoomError(
        "load",
        "A project Loom requires a project selection",
        {
          info: "Use loadLoom with an enabled Loom and its project directory.",
        },
      );
    const entryKind = bound.manifest.entry.kind;
    const settings = await settingsForExecution(loom, bound);
    const choice = await workDirectoryFor(
      loom,
      bound.manifest.requireWorkDir,
      settings.workDir,
      requestedWorkDir,
    );
    if (choice.source === "required")
      throw new LoomError("validation", "This Loom requires a workDir", {
        info: "Choose a working directory.",
      });
    const runId = randomUUID();
    const loomId = loomDataKey(loom);
    const directory = runDirectory(data.dataDir, loomId, runId);
    const workDir =
      choice.source === "loom"
        ? await resolveWorkDirectory(choice.path, data.dataDir)
        : "path" in choice
          ? choice.path
          : directory;
    const at = new Date().toISOString();
    const run: RunRecord = {
      runId,
      loom,
      input,
      ...(inputResources === undefined ? {} : { inputResources }),
      entryKind,
      owner,
      workDir,
      tempDir: join(directory, "temp"),
      phase: "preparing",
      createdAt: at,
      updatedAt: at,
      processes: [],
      questions: [],
      ...(entryKind === "code" && {
        declaredOutputs: bound.manifest.output ?? {},
      }),
      files: [],
      cleanupFailures: [],
    };
    assertUnchanged();
    runs.create(run);
    if ("path" in choice) {
      const looms = runs.sharedWorkDir(workDir, loom);
      if (looms.length)
        runs.update(runId, {
          type: "shared-work-dir",
          data: { path: workDir, looms },
        });
    }
    launch(run, bound, settings.models, env);
    return { runId };
  }
  function loadLoom(): Promise<readonly LoomListEntry[]>;
  function loadLoom(input: LoadLoomInput): Promise<LoadedLoom>;
  function loadLoom(input: LocalLoomSelection): Promise<LoadedLocalLoom>;
  function loadLoom(
    input: LoadLoomInput | LocalLoomSelection,
  ): Promise<LoadedLoom | LoadedLocalLoom>;
  function loadLoom(
    input?: LoadLoomInput | LocalLoomSelection,
  ): Promise<readonly LoomListEntry[] | LoadedLoom | LoadedLocalLoom> {
    ensureOpen();
    return trackStarting(
      (async () => {
        if (input === undefined) return npmLooms.refresh();
        if (input && typeof input === "object" && "directory" in input) {
          try {
            const { directory, workDir } = localSelectionSchema.parse(input);
            const { loom, bound } = await resolveLocal(directory);
            if (bound.manifest.usage === "project")
              throw new LoomError(
                "load",
                "A project Loom requires a project selection",
                {
                  info: "Install and enable the Loom in a project, then use loadLoom.",
                },
              );
            return await inspectLoom(loom, bound, workDir);
          } catch (cause) {
            if (cause instanceof LoomError) throw cause;
            throw new LoomError("load", "Could not load the local Loom", {
              cause,
              info: "Select a successfully built Loom directory with its dependencies in place.",
            });
          }
        }
        const request = loadLoomSchema.safeParse(input);
        if (!request.success)
          throw new LoomError("validation", "Invalid Loom selection", {
            cause: request.error,
          });
        const { name, projectDir, workDir } = request.data;
        const { loom, bound } = await npmLooms.bind(
          name,
          projectDir,
          data.dataDir,
        );
        try {
          const preview = await inspectLoom(loom, bound, workDir);
          if (loom.source === "npm-global") npmLooms.remember(name, bound);
          return {
            ...preview,
            usage: bound.manifest.usage,
          };
        } catch (cause) {
          if (cause instanceof LoomError) throw cause;
          throw new LoomError(
            "load",
            "Could not inspect the selected npm Loom",
            {
              cause,
              details: { name, directory: loom.directory },
              info: "Check the installed Loom's modules and dependencies.",
            },
          );
        }
      })(),
    );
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
    const lifecycle = active.get(runId);
    if (!lifecycle) throw new Error("Run has no active scheduling operation");
    lifecycle.cancel(reason);
    return "requested";
  }
  const { close: closeData, ...queries } = data;
  const npmPackages = npmAcquisition(
    npmLooms.globalRoot,
    config.globalModulesDir,
    (name) => loadLoom({ name }),
    (directory) =>
      [...active.keys(), ...resuming].some(
        (id) => runs.get(id)?.loom.directory === directory,
      ),
  );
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
    loadLoom,
    startRun(input) {
      ensureOpen();
      return trackStarting(start(input));
    },
    resumeRun(runId, options = {}) {
      ensureOpen();
      if (resuming.has(runId))
        return Promise.reject(
          new LoomError(
            "validation",
            "Workflow Run is already being continued",
          ),
        );
      resuming.add(runId);
      return trackStarting(
        (async () => {
          const { processesStopped, env } = z
            .strictObject({
              processesStopped: z.literal(true).optional(),
              env: environmentSchema.optional(),
            })
            .parse(options);
          if (port !== undefined && finalizing.has(runId))
            await finalizing.get(runId);
          const run = runs.require(runId);
          if (
            run.entryKind !== "workflow" ||
            !run.workflow ||
            active.has(runId) ||
            finalizing.has(runId) ||
            (run.interruption && runs.cancellationReason(run) !== undefined) ||
            (run.phase === "finished"
              ? run.result?.execution.status !== "failed" ||
                run.workflow.next === null
              : !run.interruption)
          )
            throw new LoomError(
              "validation",
              "This Run has no failed Workflow Step to continue",
            );
          if (!processesStopped) {
            const stopped = runs.processStatus(runId);
            if (
              run.phase === "finished"
                ? stopped !== "untracked" && stopped !== "stopped"
                : port === undefined || stopped !== "stopped"
            )
              throw new RunInterruptedError(run);
          }
          if (run.workflow.next === null) {
            awaitingRecovery.delete(runId);
            await settleInterruptedRun(run);
            return;
          }
          const assertUnchanged = npmPackages.watchBinding(run.loom.directory);
          const bound = await readCompiledLoom(run.loom.directory).catch(
            (cause) => {
              // Embedded callers receive the original loader error, including filesystem codes.
              if (port === undefined) throw cause;
              throw new LoomError(
                "load",
                "The original Workflow source is no longer available",
                {
                  cause,
                  info: "Restore the selected build or start a new Run.",
                },
              );
            },
          );
          const projectBound =
            "projectDir" in run.loom && run.loom.projectDir !== undefined;
          if (
            bound.manifest.entry.kind !== "workflow" ||
            bound.manifest.package.name !== run.loom.name ||
            bound.manifest.package.version !== run.loom.version ||
            bound.manifest.schemaVersion !== run.loom.schemaVersion ||
            (bound.manifest.usage === "project") !== projectBound
          )
            throw new LoomError(
              "load",
              "The original Workflow source is no longer available",
              { info: "Restore the selected build or start a new Run." },
            );
          const { models } = await settingsForExecution(
            run.loom,
            bound,
            run.workflow.next,
          );
          try {
            if ((await resolveDirectory(run.workDir)) !== run.workDir)
              throw new Error(
                "The recorded path resolves to a different directory",
              );
          } catch (cause) {
            throw new LoomError(
              "validation",
              "The original Workflow working directory is unavailable",
              {
                cause,
                details: { workDir: run.workDir },
              },
            );
          }
          assertUnchanged();
          awaitingRecovery.delete(runId);
          if (run.phase !== "finished") {
            if (
              finalizing.has(runId) ||
              runs.require(runId).phase !== run.phase
            )
              throw new LoomError(
                "validation",
                "Workflow Run is already being continued",
              );
            await settleInterruptedRun(run);
          }
          launch(runs.restart(runId, owner), bound, models, env);
        })().finally(() => resuming.delete(runId)),
      );
    },
    async submitAnswer(questionId, answer) {
      ensureOpen();
      z.uuid().parse(questionId);
      for (const [runId, lifecycle] of active) {
        if (
          runs
            .require(runId)
            .questions.some((item) => item.questionId === questionId)
        )
          return lifecycle.submitAnswer(questionId, answer);
      }
      throw new Error(`No active question '${questionId}'`);
    },
    async cancelRun(runId, reason) {
      requestCancellation(runId, reason);
    },
    async waitRun(runId) {
      ensureOpen();
      const run = runs.require(runId);
      if (run.result) return run.result;
      if (run.interruption) throw new RunInterruptedError(run);
      const lifecycle = active.get(runId);
      if (!lifecycle) throw new Error("Run has no active scheduling operation");
      return lifecycle.done;
    },
    async finalizeInterruptedRun(runId, confirmation) {
      ensureOpen();
      z.strictObject({ processesStopped: z.literal(true) }).parse(confirmation);
      const run = runs.require(runId);
      const interruption = run.interruption;
      if (!interruption) throw new Error("Run is not interrupted");
      if (run.result) return run.result;
      return settleInterruptedRun(run);
    },
    stop() {
      closing ??= (async () => {
        clearTimeout(recoveryTimer);
        for (const worker of inspections)
          worker.cancel("Kernel runtime closed", config.cancellationGraceMs);
        await Promise.allSettled(starting);
        for (const lifecycle of active.values())
          lifecycle.cancel("Kernel runtime closed");
        const results = await Promise.allSettled(
          [...active.values()]
            .map((lifecycle) => lifecycle.done)
            .concat([...finalizing.values()]),
        );
        try {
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
  return Object.assign(server, {
    instanceId: owner.id,
    kernelVersion,
    globalModulesDir: npmLooms.globalRoot,
    acquireLoom(input: AcquireLoomInput) {
      ensureOpen();
      return trackStarting(npmPackages.acquire(input));
    },
    async effectiveSettings(scope: SettingsScope) {
      ensureOpen();
      const { effectiveModels } = await resolveSettings(
        settings,
        scope,
        config.modelOverrides,
      );
      return effectiveModels;
    },
    findQuestion: runs.findQuestion,
    requestCancellation,
    listActiveRuns(options?: Parameters<KernelServer["listRuns"]>[0]) {
      return runs.list(options, {
        instanceId: owner.id,
        ids: [...active.keys()],
      });
    },
  });
}
