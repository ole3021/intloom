import { randomUUID } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { openDataResources, type KernelData } from "./data.ts";
import {
  isWithin,
  loomDirectory,
  loomDataKey,
  resolveWorkDirectory,
  runDirectory,
  type DataOptions,
} from "./paths.ts";
import { readCompiledLoom, type BoundLoom } from "./installations/compiled.ts";
import { dependencyReadRoots } from "./installations/dependencies.ts";
import { openNpmLooms } from "./installations/npm.ts";
import {
  listLoomsSchema,
  loadLoomSchema,
  type ListLoomsOptions,
  type LoadedLocalLoom,
  type LoadedLoom,
  type LoadLoomInput,
  type LoomBinding,
  type LoomInputDescription,
  type LoomListEntry,
  type LocalLoomBinding,
} from "./installations/contracts.ts";
import { fromErrorData, LoomError, toErrorData } from "./errors.ts";
import { assertJsonValue } from "./persistence/json.ts";
import { launchExecution } from "./executions/process.ts";
import { inputDescriptionSchema } from "./executions/protocol.ts";
import { createAgentAdapter } from "./executions/agent.ts";
import { getRuntimeInfo } from "./executions/runtime-info.ts";
import {
  completeExecutionSchema,
  type AgentAdapter,
} from "./executions/contracts.ts";
import type { RunResult } from "./runs/result.ts";
import {
  environmentSchema,
  RunInterruptedError,
  startRunSchema,
  type RunEvent,
  type RunRecord,
  type StartRunInput,
} from "./runs/contracts.ts";
import { finalizeRun, RunLifecycle } from "./runs/lifecycle.ts";
import type { SubmissionResult } from "./tools/interactions.ts";

export interface RuntimeOptions extends DataOptions {
  readonly globalModulesDir?: string;
  readonly nodePath?: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly cancellationGraceMs?: number;
  readonly agentModel?: string;
}
export interface ObserveRunOptions {
  readonly cursor?: string;
  readonly signal?: AbortSignal;
}
export interface KernelRuntime extends KernelData {
  listLooms(options?: ListLoomsOptions): Promise<readonly LoomListEntry[]>;
  loadLoom(input: LoadLoomInput): Promise<LoadedLoom>;
  loadLocalLoom(input: {
    readonly directory: string;
  }): Promise<LoadedLocalLoom>;
  startRun(input: StartRunInput): Promise<{ readonly runId: string }>;
  resumeRun(
    runId: string,
    options?: {
      readonly processesStopped?: true;
      readonly env?: Readonly<Record<string, string>>;
    },
  ): Promise<void>;
  observeRun(
    runId: string,
    options?: ObserveRunOptions,
  ): AsyncIterableIterator<RunEvent>;
  submitAnswer(
    interactionId: string,
    answer: unknown,
  ): Promise<SubmissionResult>;
  cancelRun(runId: string, reason?: string): Promise<void>;
  waitRun(runId: string): Promise<RunResult>;
  finalizeInterruptedRun(
    runId: string,
    confirmation: { readonly processesStopped: true },
  ): Promise<RunResult>;
}

export async function openKernel(
  options: RuntimeOptions = {},
): Promise<KernelRuntime> {
  return openRuntime(options);
}

export async function openRuntime(
  options: RuntimeOptions,
  adapter?: AgentAdapter,
): Promise<KernelRuntime> {
  const config = z
    .strictObject({
      dataDir: z.string().optional(),
      globalModulesDir: z.string().min(1).optional(),
      nodePath: z.string().min(1).default(process.execPath),
      env: environmentSchema.default({}),
      cancellationGraceMs: z.number().int().nonnegative().default(2000),
      agentModel: z.string().trim().min(1).optional(),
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
  const npmLooms = await openNpmLooms(config.globalModulesDir);
  const { data, runs, getLoomStore, recordToolCall } = await openDataResources(
    config.dataDir === undefined ? {} : { dataDir: config.dataDir },
  );
  const owner = { id: randomUUID(), pid: process.pid };
  function interruptedConclusion(run: RunRecord) {
    const reason = runs.cancellationReason(run);
    if (reason !== undefined)
      return {
        status: "cancelled",
        error: toErrorData(new LoomError("cancelled", reason)),
      } as const;
    const workflow = run.workflow;
    if (
      workflow?.next === null &&
      workflow.previous !== undefined &&
      Object.hasOwn(workflow.steps, workflow.previous)
    )
      return { status: "succeeded" } as const;
    return {
      status: "failed",
      error: toErrorData(
        new LoomError(
          "internal",
          run.interruption?.reason ?? "Run interrupted",
        ),
      ),
    } as const;
  }
  try {
    runs.claim(owner);
  } catch (error) {
    await data.close();
    throw error;
  }
  const active = new Map<string, RunLifecycle>();
  const starting = new Set<Promise<unknown>>();
  const finalizing = new Map<string, Promise<RunResult>>();
  function settleInterruptedRun(run: RunRecord): Promise<RunResult> {
    const { runId } = run;
    const pending = finalizing.get(runId);
    if (pending) return pending;
    const promise = (async () => {
      const outputs =
        run.entryKind === "workflow"
          ? undefined
          : (await readCompiledLoom(run.loom.directory)).manifest.output;
      return finalizeRun(
        data,
        runs,
        runId,
        outputs,
        interruptedConclusion(run),
      );
    })().finally(() => finalizing.delete(runId));
    finalizing.set(runId, promise);
    return promise;
  }
  const observing = new AbortController();
  let closing: Promise<void> | undefined;
  const ensureOpen = () => {
    if (closing) throw new Error("Kernel runtime is closed");
  };
  const agent =
    adapter ??
    (config.agentModel === undefined
      ? undefined
      : createAgentAdapter(config.agentModel, config.agentModel));

  function launch(
    run: RunRecord,
    bound: BoundLoom,
    env?: Readonly<Record<string, string>>,
  ) {
    const { runId, loom } = run;
    const lifecycle = new RunLifecycle(data, runs, run, bound, {
      nodePath: config.nodePath,
      cancellationGraceMs: config.cancellationGraceMs,
      kernelVersion,
      kernelRuntime: getRuntimeInfo(),
      ...(agent === undefined ? {} : { agent }),
      getStore: () => getLoomStore(loom),
      recordToolCall,
      readRoots: () => dependencyReadRoots(loom.directory),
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

  async function inspectLoom<T extends LoomBinding>(loom: T, bound: BoundLoom) {
    let input: LoomInputDescription | undefined;
    let failure: LoomError | undefined;
    const worker = await launchExecution({
      nodePath: config.nodePath,
      workDir: loom.directory,
      readRoots: await dependencyReadRoots(loom.directory),
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin", ...config.env },
      onProcess: () => {},
      async handle(operation, raw) {
        if (operation === "ready")
          return { mode: "inspect", ...bound.references };
        if (operation === "inspected") {
          const { kind, schema } = inputDescriptionSchema.parse(raw);
          input = { kind, ...(schema && { schema }) };
        } else if (operation === "done") {
          const { result } = completeExecutionSchema.parse(raw);
          if (result.status !== "succeeded")
            failure = fromErrorData(result.error);
        } else throw new Error(`Unexpected inspection request: ${operation}`);
      },
    });
    const exit = await worker.done;
    if (failure) throw failure;
    if (exit.error || !input)
      throw new Error("Loom inspection did not complete", {
        cause: exit.error,
      });
    const { name, description, requireWorkDir, permissions } = bound.manifest;
    return {
      loom,
      name,
      ...(description === undefined ? {} : { description }),
      requireWorkDir,
      permissions,
      input,
    };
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
    try {
      assertJsonValue(input);
    } catch (cause) {
      throw new LoomError("validation", "Run input must be JSON data", {
        cause,
      });
    }
    let binding: {
      loom: LoomBinding;
      bound: BoundLoom;
    };
    try {
      if ("source" in selected) {
        if (selected.source === "local-build") {
          binding = await resolveLocal(selected.directory);
          if (binding.loom.name !== selected.name)
            throw new Error(
              "The local build no longer has the selected package name",
            );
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
      } else {
        const installation = await data.getInstallation(selected);
        if (!installation)
          throw new Error("Run requires a registered installation");
        const directory = await realpath(
          join(installation.directory, installation.packagePath),
        );
        if (!isWithin(installation.directory, directory))
          throw new Error("Package path leaves the registered installation");
        const bound = await readCompiledLoom(directory);
        if (
          bound.manifest.package.name !== selected.name ||
          bound.manifest.package.version !== selected.version
        )
          throw new Error(
            "Installed Loom no longer matches its registered identity",
          );
        binding = {
          loom: {
            ...bound.manifest.package,
            schemaVersion: bound.manifest.schemaVersion,
            source: "installed",
            directory,
          },
          bound,
        };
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
    if (bound.manifest.requireWorkDir && !requestedWorkDir && !projectDir)
      throw new LoomError("validation", "This Loom requires a workDir", {
        info: "Choose a working directory.",
      });
    const runId = randomUUID();
    const loomId = loomDataKey(loom);
    const directory = runDirectory(data.dataDir, loomId, runId);
    let workDir =
      projectDir ?? join(loomDirectory(data.dataDir, loomId), "work");
    if (requestedWorkDir) {
      try {
        workDir = await resolveWorkDirectory(requestedWorkDir, data.dataDir);
      } catch (cause) {
        throw new LoomError("validation", "Invalid workDir", {
          cause,
          info: "Choose an existing working directory outside Kernel data.",
        });
      }
      if (projectDir !== undefined && workDir !== projectDir)
        throw new LoomError(
          "validation",
          "A project Loom uses its project root as workDir",
          {
            details: { projectDir, workDir },
          },
        );
    }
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
      interactions: [],
      files: [],
      cleanupFailures: [],
    };
    runs.create(run);
    if (requestedWorkDir || projectDir) {
      const looms = runs.sharedWorkDir(workDir, loom);
      if (looms.length)
        runs.update(runId, {
          type: "shared-work-dir",
          data: { path: workDir, looms },
        });
    }
    launch(run, bound, env);
    return { runId };
  }
  return {
    ...data,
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
    loadLoom(input) {
      ensureOpen();
      return trackStarting(
        (async () => {
          const request = loadLoomSchema.safeParse(input);
          if (!request.success)
            throw new LoomError("validation", "Invalid Loom selection", {
              cause: request.error,
            });
          const { name, projectDir } = request.data;
          const { loom, bound } = await npmLooms.bind(
            name,
            projectDir,
            data.dataDir,
          );
          try {
            return {
              ...(await inspectLoom(loom, bound)),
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
    },
    loadLocalLoom(input) {
      ensureOpen();
      return trackStarting(
        (async () => {
          try {
            const { directory } = z
              .strictObject({ directory: z.string().min(1) })
              .parse(input);
            const { loom, bound } = await resolveLocal(directory);
            if (bound.manifest.usage === "project")
              throw new LoomError(
                "load",
                "A project Loom requires a project selection",
                {
                  info: "Install and enable the Loom in a project, then use loadLoom.",
                },
              );
            return await inspectLoom(loom, bound);
          } catch (cause) {
            if (cause instanceof LoomError) throw cause;
            throw new LoomError("load", "Could not load the local Loom", {
              cause,
              info: "Select a successfully built Loom directory with its dependencies in place.",
            });
          }
        })(),
      );
    },
    startRun(input) {
      ensureOpen();
      return trackStarting(start(input));
    },
    resumeRun(runId, options = {}) {
      ensureOpen();
      return trackStarting(
        (async () => {
          const { processesStopped, env } = z
            .strictObject({
              processesStopped: z.literal(true).optional(),
              env: environmentSchema.optional(),
            })
            .parse(options);
          const run = runs.require(runId);
          if (
            run.entryKind !== "workflow" ||
            !run.workflow ||
            active.has(runId) ||
            finalizing.has(runId) ||
            (run.interruption && runs.cancellationReason(run) !== undefined) ||
            (run.phase === "finished"
              ? run.result?.execution.status !== "failed"
              : !run.interruption)
          )
            throw new LoomError(
              "validation",
              "This Run has no failed Workflow Step to continue",
            );
          if (run.phase !== "finished" && !processesStopped)
            throw new RunInterruptedError(run);
          if (run.phase !== "finished" && run.workflow.next === null) {
            await settleInterruptedRun(run);
            return;
          }
          const bound = await readCompiledLoom(run.loom.directory);
          const projectBound =
            "projectDir" in run.loom && run.loom.projectDir !== undefined;
          if (
            bound.manifest.entry.kind !== "workflow" ||
            bound.manifest.package.name !== run.loom.name ||
            bound.manifest.package.version !== run.loom.version ||
            (bound.manifest.usage === "project") !== projectBound
          )
            throw new LoomError(
              "load",
              "The original Workflow source is no longer available",
              { info: "Restore the selected build or start a new Run." },
            );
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
          launch(runs.restart(runId, owner), bound, env);
        })(),
      );
    },
    observeRun(runId, options = {}) {
      ensureOpen();
      runs.require(runId);
      const controller = new AbortController();
      const abort = () => controller.abort();
      async function* events() {
        options.signal?.addEventListener("abort", abort, { once: true });
        observing.signal.addEventListener("abort", abort, { once: true });
        if (options.signal?.aborted || observing.signal.aborted) abort();
        let cursor = options.cursor;
        let wake = () => {};
        const unsubscribe = runs.subscribe(runId, () => wake());
        controller.signal.addEventListener("abort", () => wake(), {
          once: true,
        });
        try {
          while (!controller.signal.aborted) {
            const changed = new Promise<void>((resolve) => {
              wake = resolve;
            });
            const page = runs.events(runId, cursor ? { cursor } : {});
            for (const event of page.entries) {
              if (controller.signal.aborted) return;
              cursor = event.cursor;
              yield event;
            }
            if (page.entries.length) continue;
            const run = runs.require(runId);
            if (run.phase === "finished" || run.interruption) return;
            await changed;
          }
        } finally {
          unsubscribe();
          options.signal?.removeEventListener("abort", abort);
          observing.signal.removeEventListener("abort", abort);
        }
      }
      const iterator = events();
      return {
        [Symbol.asyncIterator]() {
          return this;
        },
        next: () => iterator.next(),
        return: async () => {
          abort();
          return iterator.return();
        },
        throw: async (error) => {
          abort();
          return iterator.throw(error);
        },
      };
    },
    async submitAnswer(id, answer) {
      ensureOpen();
      z.uuid().parse(id);
      for (const [runId, lifecycle] of active) {
        if (runs.require(runId).interactions.some((item) => item.id === id))
          return lifecycle.submitAnswer(id, answer);
      }
      throw new Error(`No active interaction '${id}'`);
    },
    async cancelRun(runId, reason) {
      ensureOpen();
      if (reason !== undefined) z.string().trim().min(1).parse(reason);
      const run = runs.require(runId);
      if (run.phase === "finished") return;
      if (run.interruption) throw new RunInterruptedError(run);
      active.get(runId)?.cancel(reason);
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
    close() {
      closing ??= (async () => {
        await Promise.allSettled(starting);
        for (const lifecycle of active.values())
          lifecycle.cancel("Kernel runtime closed");
        const results = await Promise.allSettled(
          [...active.values()]
            .map((lifecycle) => lifecycle.done)
            .concat([...finalizing.values()]),
        );
        observing.abort();
        try {
          runs.release(owner);
        } finally {
          await data.close();
        }
        const failed = results.find((result) => result.status === "rejected");
        if (failed?.status === "rejected") throw failed.reason;
      })();
      return closing;
    },
  };
}
