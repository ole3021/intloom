import { runEffortSchema, type RunEffort } from "../protocol/effort.ts";
import { z } from "zod";
import { LoomError } from "../errors.ts";
import { resolveDirectory, resolveInputPaths } from "../paths.ts";
import { isDeepStrictEqual } from "node:util";
import type { KernelData } from "../data.ts";
import type { storeGenerations } from "../store/migrations.ts";
import type { openBuilds } from "../installations/artifacts.ts";
import { selectEntry } from "../installations/compiled.ts";
import { finalizeInterrupted, finishPause } from "./finalize.ts";
import type { RunRecords } from "./records.ts";
import type { RunResult } from "./result.ts";
import type { createAdmissions, Scheduling } from "./admission.ts";
import {
  environmentSchema,
  waitingQuestion,
  RunInterruptedError,
  type RunRecord,
} from "./contracts.ts";

export function createRecovery({
  owner,
  ensureOpen,
  launch,
  data,
  runs,
  active,
  interrupted,
  port,
  generations,
  builds,
  settingsForExecution,
  trackAdmission,
}: Scheduling & {
  data: KernelData;
  runs: RunRecords;
  active: { has(id: string): boolean };
  interrupted: string[];
  port: number | undefined;
  generations: ReturnType<typeof storeGenerations>;
  builds: ReturnType<typeof openBuilds>;
  settingsForExecution: ReturnType<
    typeof createAdmissions
  >["settingsForExecution"];
  trackAdmission<T>(task: Promise<T>): Promise<T>;
}) {
  const finalizing = new Map<string, Promise<RunResult>>();
  const resuming = new Set<string>();
  const awaitingRecovery = new Set(
    interrupted.filter(
      (id) => port !== undefined || runs.require(id).phase === "pausing",
    ),
  );
  let recoveryTimer: NodeJS.Timeout | undefined;
  function settleInterruptedRun(
    run: RunRecord,
    stopping?: Promise<unknown>,
  ): Promise<RunResult> {
    const { runId } = run;
    const pending = finalizing.get(runId);
    if (pending) return pending;
    const promise = (
      stopping
        ? stopping
            .catch(() => {})
            .then(() => finalizeInterrupted(data, runs, runs.require(runId)))
        : finalizeInterrupted(data, runs, run)
    ).finally(() => finalizing.delete(runId));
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
      if (status === "stopped") {
        const run = runs.require(runId);
        if (run.phase === "pausing")
          settling.push(finishPause(data, runs, runId));
        else settling.push(settleInterruptedRun(run));
      }
    }
    if (awaitingRecovery.size)
      recoveryTimer = setTimeout(recoverInterruptedRuns, 1000).unref();
    // A Run missing finalization material must not prevent other Runs from settling.
    return Promise.allSettled(settling);
  }
  return {
    resuming,
    finalizing,
    settleInterruptedRun,
    recoverInterruptedRuns,
    stop() {
      clearTimeout(recoveryTimer);
    },
    resumeRun(
      runId: string,
      options: {
        processesStopped?: true;
        reasoningEffort?: RunEffort | null;
        env?: Readonly<Record<string, string>>;
      } = {},
    ) {
      ensureOpen();
      if (resuming.has(runId))
        return Promise.reject(
          new LoomError(
            "validation",
            "Workflow Run is already being continued",
          ),
        );
      resuming.add(runId);
      return trackAdmission(
        (async () => {
          const { processesStopped, env, reasoningEffort } = z
            .strictObject({
              processesStopped: z.literal(true).optional(),
              reasoningEffort: runEffortSchema.nullable().optional(),
              env: environmentSchema.optional(),
            })
            .parse(options);
          if (port !== undefined && finalizing.has(runId))
            await finalizing.get(runId);
          const run = runs.require(runId);
          const paused = run.phase === "paused";
          const waiting =
            run.phase === "running" && waitingQuestion(run)?.answer;
          if (
            run.entryKind !== "workflow" ||
            run.resumeAbandonedAt ||
            (!paused && !run.workflow) ||
            active.has(runId) ||
            finalizing.has(runId) ||
            (run.interruption && runs.cancellationReason(run) !== undefined) ||
            (run.phase === "finished"
              ? run.result?.execution.status !== "failed" ||
                run.workflow?.next === null
              : !paused && !waiting && !run.interruption)
          )
            throw new LoomError(
              "validation",
              "This Run has no failed Workflow Step to continue",
            );
          if (paused || waiting || !processesStopped) {
            const stopped = runs.processStatus(runId);
            if (
              run.phase === "finished"
                ? stopped !== "untracked" && stopped !== "stopped"
                : (!paused && !waiting && port === undefined) ||
                  stopped !== "stopped"
            )
              throw new RunInterruptedError(run);
          }
          if (run.workflow?.next === null) {
            awaitingRecovery.delete(runId);
            await settleInterruptedRun(run);
            return;
          }
          const bound = await builds.restore(run.loom);
          const recorded =
            paused || waiting ? run.executionSettings : undefined;
          const missing = recorded?.environmentNames.filter(
            (name) => !Object.hasOwn(env ?? {}, name),
          );
          if (missing?.length)
            throw new LoomError(
              "validation",
              "Supply the original Run environment variables to resume",
              {
                details: { runId, missing },
              },
            );
          const effort =
            reasoningEffort === undefined
              ? run.reasoningEffort
              : (reasoningEffort ?? undefined);
          const plan = await settingsForExecution(
            run.loom,
            bound,
            selectEntry(bound, run.entryId),
            effort,
            run.workflow?.next,
            recorded,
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
          if (
            (run.workflow || run.boundInput !== undefined) &&
            run.inputResources
          ) {
            try {
              const paths = await resolveInputPaths(run.inputResources);
              if (!isDeepStrictEqual(paths, run.inputResources))
                throw new Error(
                  "The original inputs resolve to different paths",
                );
            } catch (cause) {
              throw new LoomError(
                "validation",
                "The original Workflow inputs are unavailable",
                { cause, details: { runId } },
              );
            }
          }
          ensureOpen();
          generations.check(run.loom, bound);
          awaitingRecovery.delete(runId);
          if (run.phase !== "finished" && !paused && !waiting) {
            if (
              finalizing.has(runId) ||
              runs.require(runId).phase !== run.phase
            )
              throw new LoomError(
                "validation",
                "Workflow Run is already being continued",
              );
            await settleInterruptedRun(run);
            ensureOpen();
            generations.check(run.loom, bound);
          }
          if ((waiting || paused) && runs.require(runId).phase !== run.phase)
            throw new LoomError(
              "validation",
              "Workflow changed during continuation",
            );
          const restarted = runs.restart(runId, owner, effort, {
            models: plan.effectiveModels,
            environmentNames: Object.keys(env ?? {}),
          });
          launch(restarted, bound, plan, env);
        })().finally(() => resuming.delete(runId)),
      );
    },
    async finalizeInterruptedRun(
      runId: string,
      confirmation: { processesStopped: true },
    ) {
      ensureOpen();
      z.strictObject({ processesStopped: z.literal(true) }).parse(confirmation);
      const run = runs.require(runId);
      const interruption = run.interruption;
      if (!interruption) throw new Error("Run is not interrupted");
      if (run.result) return run.result;
      return settleInterruptedRun(run);
    },

    async retryFinalization(runId: string) {
      ensureOpen();
      const run = runs.require(runId);
      if (run.result) return run.result;
      if (run.phase !== "finalizing" || run.interruption || active.has(runId))
        throw new LoomError(
          "validation",
          "This Run is not awaiting finalization",
        );
      return settleInterruptedRun(run);
    },
  };
}
