import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { mkdir } from "node:fs/promises";
import {
  askSubmissionSchema,
  askInputSchema,
  acceptedAnswerSchema,
  formatStepPath,
  stepSegment,
  workflowNodeAt,
  type RuntimeInfo,
  type KeyValueStorage,
  type JsonValue,
  type LoomInput,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import type { KernelData } from "../data.ts";
import {
  agentRequestSchema,
  agentToolResultSchema,
  executionResultSchema,
  invocationResultSchema,
  type AgentAdapter,
  type AgentFacts,
  type AgentObservation,
  type AgentToolCall,
  type AgentToolInvoker,
  type ExecutionResult,
  type ExecutionContextInfo,
} from "../executions/contracts.ts";
import {
  launchExecution,
  type ExecutionProcess,
} from "../executions/process/launch.ts";
import {
  beginCallSchema,
  type Operation,
} from "../executions/process/protocol.ts";
import {
  selectEntry,
  type BoundEntry,
  type BoundLoom,
} from "../installations/compiled.ts";
import { LoomError, loomErrorDataSchema, toErrorData } from "../errors.ts";
import type { RunResult } from "./result.ts";
import { isWithin, resolveInputPaths } from "../paths.ts";

import { invocationModel, type ExecutionPlan } from "./effort.ts";
import type { EffortPlanEntry } from "../protocol/effort.ts";
import type { RecordedModelPurpose } from "../protocol/settings.ts";
import { createProviderAdapter } from "../providers/adapter.ts";
import { createAgentAdapter } from "../executions/agent/model.ts";
import { missingPurposesError, type ResolvedModel } from "../settings.ts";
import { createBoundToolScope, type ToolScope } from "../tools/scope.ts";
import type {
  AcceptedAnswer,
  SubmissionResult,
} from "../tools/interactions.ts";
import {
  boundaryFactSchema,
  activeLoop,
  workflowCommitSchema,
  canContinue,
  pendingQuestionSchema,
  type InputResources,
  type PauseReason,
  type Question,
  type RunRecord,
} from "./contracts.ts";
import type { RunRecords } from "./records.ts";
import { finalizeRun, finishPause } from "./finalize.ts";
import { getRuntimeInfo } from "../executions/runtime-info.ts";
import { busyError, isSqliteBusy } from "../persistence/busy.ts";

import {
  callSchema,
  handleToolRequest,
  processBinding,
} from "../executions/process/host.ts";
const maxToolCalls = 8;
const submissionResultSchema = z.union([
  z.strictObject({ status: z.literal("accepted") }),
  z.strictObject({
    status: z.literal("pending"),
    question: pendingQuestionSchema,
  }),
]);

export class RunLifecycle {
  readonly done: Promise<RunResult | undefined>;
  readonly #controller = new AbortController();
  #invocation:
    | {
        executionId: string;
        kind: "code" | "agent";
        adapter?: AgentAdapter;
        model?: ResolvedModel;
        effort?: EffortPlanEntry;
        purpose?: RecordedModelPurpose;
      }
    | undefined;
  #callingTool = false;
  #scope: ToolScope | undefined;
  readonly #pending = new Set<Promise<unknown>>();
  readonly #confirmAnswers = new Map<
    string,
    (result: SubmissionResult, accepted?: AcceptedAnswer) => void
  >();
  #process: ExecutionProcess | undefined;
  #completion: ExecutionResult | undefined;
  #cancelReason: string | undefined;
  #pausing = false;
  #waiting = false;
  readonly #contextInfo: ExecutionContextInfo;
  readonly #entry: BoundEntry;

  constructor(
    private readonly data: KernelData,
    private readonly records: RunRecords,
    private readonly initial: RunRecord,
    private readonly bound: BoundLoom,
    private readonly options: {
      nodePath: string;
      env: Readonly<Record<string, string>>;
      cancellationGraceMs: number;
      plan: ExecutionPlan;
      closeRunStore: () => Promise<void>;
      kernelVersion: string;
      kernelRuntime: RuntimeInfo;
      getStore: (scope: "run" | "loom") => Promise<KeyValueStorage>;
      agent?: AgentAdapter;
    },
  ) {
    this.#entry = selectEntry(bound, initial.entryId);
    this.#contextInfo = {
      kernel: { version: options.kernelVersion },
      loom: {
        name: initial.loom.name,
        version: initial.loom.version,
        loomProtocol: initial.loom.loomProtocol,
      },
      runtime: options.kernelRuntime,
    };
    this.done = this.execute().finally(options.closeRunStore);
    void this.done.catch(() => {});
  }

  private track<T>(promise: Promise<T>): Promise<T> {
    this.#pending.add(promise);
    void promise.then(
      () => this.#pending.delete(promise),
      () => this.#pending.delete(promise),
    );
    return promise;
  }

  private async prepareInput(input: JsonValue) {
    const standard =
      this.#entry.definition.input.kind === "custom"
        ? undefined
        : (input as LoomInput);
    const selected = this.initial.inputResources ?? {};
    let paths: InputResources;
    try {
      paths = await resolveInputPaths({
        ...(standard?.files || selected.files
          ? { files: [...(standard?.files ?? []), ...(selected.files ?? [])] }
          : {}),
        ...(standard?.folders || selected.folders
          ? {
              folders: [
                ...(standard?.folders ?? []),
                ...(selected.folders ?? []),
              ],
            }
          : {}),
      });
    } catch (cause) {
      throw new LoomError(
        "validation",
        "A Loom input file or folder is unavailable",
        {
          cause,
          info: "Choose existing input files or folders and try again.",
          details: { stage: "input" },
        },
      );
    }
    this.#controller.signal.throwIfAborted();
    if (standard)
      input = {
        ...(standard.prompt === undefined ? {} : { prompt: standard.prompt }),
        ...(standard.files === undefined
          ? {}
          : { files: paths.files?.slice(0, standard.files.length) ?? [] }),
        ...(standard.folders === undefined
          ? {}
          : {
              folders: paths.folders?.slice(0, standard.folders.length) ?? [],
            }),
      };
    return { input, paths };
  }

  private async begin(raw: unknown) {
    const { runId, entryKind } = this.initial;
    const signal = this.#controller.signal;
    signal.throwIfAborted();
    if (this.#invocation) throw new Error("An execution has already begun");
    const requested = beginCallSchema.parse(raw);
    const { kind } = requested;
    const progress =
      entryKind === "workflow"
        ? this.records.progress(runId).workflow
        : undefined;
    const step =
      progress?.stepPath && formatStepPath(progress.stepPath, "static");
    if (
      entryKind === "workflow"
        ? !progress?.current ||
          !progress.stepPath ||
          workflowNodeAt(this.#entry.definition.steps ?? [], progress.stepPath)
            ?.kind !== kind
        : kind !== entryKind
    )
      throw new Error("No matching execution position");
    let model: ResolvedModel | undefined;
    let purpose: RecordedModelPurpose | undefined;
    let effort: EffortPlanEntry | undefined;
    let adapter: AgentAdapter | undefined;
    if (requested.kind === "agent") {
      purpose = requested.modelPurpose ?? "default";
      const { models, effortPlan } = this.options.plan;
      const base = models[purpose];
      effort = effortPlan.find(
        (row) =>
          row.modelPurpose === purpose &&
          (row.step === undefined || row.step === step),
      );
      if (!base || !effort) throw missingPurposesError([purpose]);
      model = invocationModel(base, effort);
      adapter =
        this.options.agent ??
        ("connection" in model
          ? createProviderAdapter(model.connection, model.ref)
          : createAgentAdapter(model.id, model.id));
    }
    const publicInput =
      requested.kind === "code" ? requested.publicInput : undefined;
    const prepared =
      entryKind === "code"
        ? await this.prepareInput(
            publicInput === undefined ? requested.input : publicInput,
          )
        : undefined;
    const input =
      prepared && publicInput === undefined ? prepared.input : requested.input;
    const metadata = {
      context: this.#contextInfo,
      runtime: kind === "code" ? requested.runtime : getRuntimeInfo(),
    };
    signal.throwIfAborted();
    const { executionId } = this.records.createExecution(
      runId,
      { kind, input, metadata },
      prepared?.paths,
    );
    this.#invocation = {
      executionId,
      kind,
      ...(adapter && { adapter }),
      ...(model && purpose && effort && { model, purpose, effort }),
    };
    if (requested.kind === "agent" && model?.capabilities) {
      const needs = {
        json: requested.json,
        tools: requested.tools,
        toolsWithJson: requested.tools && requested.json,
      };
      for (const capability of ["json", "tools", "toolsWithJson"] as const) {
        if (needs[capability] && model.capabilities[capability] === false)
          this.records.update(runId, {
            type: "model-warning",
            data: { executionId, model: model.id, capability },
          });
      }
    }
    if (kind === "code") this.bindToolScope();
    if (entryKind !== "workflow" && !signal.aborted) {
      this.records.update(runId, { type: "phase", data: { phase: "running" } });
    }
    return { executionId, input, metadata };
  }

  private bindToolScope() {
    const signal = this.#controller.signal;
    this.#scope ??= createBoundToolScope({
      tempDir: this.initial.tempDir,
      signal,
      env: this.options.env,
      onSave: (file) => {
        const { runId, workDir, tempDir } = this.initial;
        if (
          this.#invocation &&
          isWithin(workDir, file.path) &&
          !isWithin(tempDir, file.path)
        )
          this.records.storage(runId, this.#invocation.executionId, file);
      },
      registerProcess: () =>
        this.records.registerProcess(this.initial.runId, "command"),
    });
  }

  private toolInvoker(
    executionId: string,
    names: ReadonlySet<string>,
    toolTime: (elapsed: number) => void,
  ): AgentToolInvoker {
    const signal = this.#controller.signal;
    let tail: Promise<unknown> = Promise.resolve();
    let count = 0;
    let failure: LoomError | undefined;
    return (name, input) => {
      const call = tail.then(async () => {
        signal.throwIfAborted();
        if (this.#invocation?.executionId !== executionId)
          throw new LoomError(
            "execution",
            "Agent execution is no longer active",
          );
        if (failure) throw failure;
        if (!names.has(name)) {
          failure = new LoomError(
            "authorization",
            "Agent requested an undeclared tool",
          );
          throw failure;
        }
        if (++count > maxToolCalls) {
          failure = new LoomError("execution", "Agent tool call limit reached");
          throw failure;
        }
        const fact = {
          callId: randomUUID(),
          name,
          startedAt: new Date().toISOString(),
        };
        this.records.recordToolCall(executionId, {
          ...fact,
          status: "running",
        });
        let status: Exclude<AgentToolCall["status"], "running"> = "failed";
        try {
          if (!this.#process)
            throw new Error("Execution process is not available");
          this.bindToolScope();
          this.#callingTool = true;
          const result = agentToolResultSchema.parse(
            await this.#process.peer.request("agent.tool", {
              executionId,
              name,
              input,
            }),
          );
          signal.throwIfAborted();
          status = result.status;
          return result;
        } catch (error) {
          if (signal.aborted) status = "cancelled";
          failure = new LoomError(
            error instanceof LoomError ? error.type : "execution",
            `Agent tool '${name}' did not complete`,
            { details: { stage: "tool", name } },
          );
          throw failure;
        } finally {
          this.#callingTool = false;
          toolTime(Date.now() - Date.parse(fact.startedAt));
          this.records.recordToolCall(executionId, {
            ...fact,
            status,
            endedAt: new Date().toISOString(),
          });
        }
      });
      tail = call.catch(() => {});
      return this.track(call);
    };
  }

  submitAnswer(question: Question, raw: unknown): Promise<SubmissionResult> {
    return this.track(
      (async () => {
        const { questionId } = question;
        if (!["pending", "deferred"].includes(question.status))
          throw new Error(`No pending question '${questionId}'`);
        const answer = askSubmissionSchema.parse(raw);
        if (!this.#process)
          throw new Error("Execution process is not available");
        const submissionId = randomUUID();
        let committed: SubmissionResult | undefined;
        this.#confirmAnswers.set(submissionId, (result, accepted) => {
          this.records.answer(this.initial.runId, {
            questionId,
            answer,
            result,
            ...(accepted && { accepted }),
          });
          committed = result;
          this.#confirmAnswers.delete(submissionId);
        });
        try {
          await this.#process.peer.request("answer", {
            questionId,
            submissionId,
            answer,
          });
        } catch (error) {
          if (!committed) throw error;
        } finally {
          this.#confirmAnswers.delete(submissionId);
        }
        if (!committed)
          throw new Error("Execution process did not confirm the submission");
        return committed;
      })(),
    );
  }

  pause(pause: PauseReason) {
    const { runId } = this.initial;
    const run = this.records.progress(runId);
    if (run.entryKind !== "workflow")
      throw new LoomError("validation", "Only Workflow Runs can be paused");
    if (
      run.workflow?.next === null ||
      this.#cancelReason ||
      run.phase === "finalizing" ||
      run.phase === "finished"
    )
      return;
    if (this.#pausing && (pause.type !== "user" || run.pause?.type === "user"))
      return;
    this.records.update(runId, {
      type: "phase",
      data: { phase: "pausing", pause },
    });
    this.#pausing = true;
    this.#controller.abort(new LoomError("cancelled", "Workflow paused"));
    this.#process?.cancel("Workflow paused", 0);
  }

  cancel(reason = "Run cancelled"): void {
    const { phase } = this.records.progress(this.initial.runId);
    if (this.#cancelReason || phase === "finalizing" || phase === "finished")
      return;
    this.records.update(
      this.initial.runId,
      { type: "phase", data: { phase: "cancelling" } },
      undefined,
      { cancellationReason: reason },
    );
    this.#cancelReason = reason;
    this.#controller.abort(new LoomError("cancelled", reason));
    this.#process?.cancel(reason, this.options.cancellationGraceMs);
  }

  private completeInvocation(completion: ExecutionResult) {
    const invocation = this.#invocation;
    if (!invocation) throw new Error("No active execution");
    this.records.completeExecution(
      this.initial.runId,
      invocation.executionId,
      completion,
    );
    this.#invocation = undefined;
  }

  private async handle(operation: Operation, raw: unknown): Promise<unknown> {
    const { runId } = this.initial;
    if (operation === "answer.confirm") {
      this.#controller.signal.throwIfAborted();
      const { submissionId, result, accepted } = z
        .strictObject({
          submissionId: z.uuid(),
          result: submissionResultSchema,
          accepted: acceptedAnswerSchema.optional(),
        })
        .parse(raw);
      const confirm = this.#confirmAnswers.get(submissionId);
      if (!confirm) throw new Error("No matching answer submission");
      confirm(result as SubmissionResult, accepted);
      return;
    }
    if (operation === "ready") {
      const progress = this.initial.workflow;
      const binding = processBinding(
        this.initial,
        this.#entry,
        this.bound.skills,
        this.#contextInfo,
      );
      const saved = progress?.completedExecution
        ? (await this.data.getExecution(progress.completedExecution))
            ?.completion
        : undefined;
      if (
        progress?.completedExecution &&
        (saved?.result.status !== "succeeded" || saved.value === undefined)
      )
        throw new Error("Missing successful Workflow execution");
      const collected: Record<string, JsonValue[]> = {};
      if (progress?.stepPath) {
        const path = progress.stepPath;
        for (const [depth, frame] of progress.stack.entries()) {
          if (
            frame.kind !== "loop" ||
            frame.position.total === undefined ||
            frame.aggregate !== undefined
          )
            continue;
          const name = formatStepPath([
            ...path.slice(0, depth),
            { kind: "loop", name: frame.position.name },
          ]);
          collected[name] = this.records.collected(runId, name);
        }
      }
      return {
        ...binding,
        ...(saved && { completedStep: { value: saved.value } }),
        ...(Object.keys(collected).length && { collected }),
      };
    }
    if (operation === "begin") return this.begin(raw);
    if (operation === "history.boundary") {
      const fact = boundaryFactSchema.parse(raw);
      if (fact.outcome.status === "started")
        this.#controller.signal.throwIfAborted();
      const executionId = this.#invocation?.executionId;
      this.records.recordFact(runId, {
        type: "boundary",
        data: {
          ...fact,
          ...(executionId === undefined ? {} : { executionId }),
        },
      });
      return;
    }
    if (operation === "workflow.input") {
      this.#controller.signal.throwIfAborted();
      const first = this.#entry.definition.steps?.[0];
      if (!first || this.records.progress(runId).workflow)
        throw new Error("Unexpected Workflow input");
      const prepared = await this.prepareInput(z.json().parse(raw));
      this.#controller.signal.throwIfAborted();
      const workflow = {
        input: prepared.input,
        next: first.name,
        stepPath: [stepSegment(first)],
      };
      this.records.update(
        runId,
        {
          type: "phase",
          data: { phase: "running" },
        },
        {
          prepared: workflow,
          inputResources: prepared.paths,
        },
      );
      return { ...workflow, steps: {}, stack: [] };
    }
    if (operation === "workflow.ask") {
      this.#controller.signal.throwIfAborted();
      const { name, question, validation } = z
        .strictObject({
          name: z.string(),
          question: askInputSchema,
          validation: z.literal("definition").optional(),
        })
        .parse(raw);
      const { workflow } = this.records.progress(runId);
      if (
        !workflow ||
        workflow.current !== name ||
        this.#invocation ||
        workflow.waitingFor ||
        !workflow.stepPath ||
        workflowNodeAt(this.#entry.definition.steps ?? [], workflow.stepPath)
          ?.kind !== "ask"
      )
        throw new Error("Unexpected Workflow question");
      const at = new Date().toISOString();
      const loop = activeLoop(workflow);
      this.records.question(runId, {
        questionId: randomUUID(),
        kind: "question",
        origin: "workflow",
        ...(loop && { round: loop.index }),
        stepPath: workflow.stepPath,
        step: name,
        status: "pending",
        issues: [],
        question,
        createdAt: at,
        updatedAt: at,
        ...(validation && { validation }),
      });
      this.#waiting = true;
      return;
    }
    if (operation === "step.start" || operation === "step.commit") {
      this.#controller.signal.throwIfAborted();
      const record = this.records.progress(runId);
      const progress = record.workflow;
      if (!progress?.stepPath || this.#invocation)
        throw new Error("Invalid Step transition");
      const steps = this.#entry.definition.steps ?? [];
      const node = workflowNodeAt(steps, progress.stepPath);
      if (!node) throw new Error("Unknown Workflow position");
      if (operation === "step.start") {
        const { name } = z.strictObject({ name: z.string() }).parse(raw);
        if (progress.next !== name || progress.current !== undefined)
          throw new Error("Unexpected Workflow Step position");
        const { label } = node;
        this.records.update(
          runId,
          {
            type: "step",
            data: { name, action: "started" },
          },
          label ? { label } : undefined,
        );
      } else {
        const { name, commit } = z
          .strictObject({
            name: z.string(),
            commit: workflowCommitSchema,
          })
          .parse(raw);
        const { nextPath } = commit;
        if (
          progress.current !== name ||
          progress.next !== name ||
          (nextPath && !workflowNodeAt(steps, nextPath)) ||
          (commit.kind === "call" && node.kind !== "workflow") ||
          (commit.kind === "iterate" &&
            node.kind !== "forEach" &&
            node.kind !== "repeat")
        )
          throw new Error("Unexpected Workflow Step completion");
        const next = nextPath && formatStepPath(nextPath);
        this.records.update(
          runId,
          { type: "step", data: { name, action: "committed", next } },
          { commit },
        );
      }
      return;
    }
    if (operation === "execution.complete") {
      this.#controller.signal.throwIfAborted();
      const {
        executionId,
        completion: { result, value },
      } = z
        .strictObject({
          executionId: z.uuid(),
          completion: invocationResultSchema,
        })
        .parse(raw);
      if (
        (this.initial.entryKind !== "workflow" && !this.initial.entryOutput) ||
        executionId !== this.#invocation?.executionId
      )
        throw new Error("Unknown execution");
      this.completeInvocation({
        result,
        ...(value === undefined ? {} : { value }),
      });
      return;
    }
    if (operation === "done") {
      if (!this.#cancelReason) {
        const workflow = this.initial.entryKind === "workflow";
        const mapped =
          this.initial.entryOutput &&
          !this.#invocation &&
          this.records.progress(runId).entryExecutionId;
        const { result, value } = (
          !workflow && (this.#invocation || mapped)
            ? invocationResultSchema
            : executionResultSchema
        ).parse(raw);
        if (
          result.status === "succeeded" &&
          (workflow
            ? this.records.progress(runId).workflow?.next !== null
            : !this.#invocation && !mapped)
        )
          throw new Error("Loom did not complete its entry");
        this.#completion ??= {
          result,
          ...(value === undefined ? {} : { value }),
        };
      }
      return;
    }
    if (operation === "stop") {
      if (!this.#cancelReason) {
        const error = loomErrorDataSchema.parse(raw);
        this.#completion ??= { result: { status: "failed", error } };
        this.#scope?.cancel(error.message);
        this.#process?.cancel(error.message, this.options.cancellationGraceMs);
      }
      return;
    }
    const invocation = this.#invocation;
    if (!invocation) throw new Error("Execution has not started");
    if (operation === "agent.generate") {
      const { executionId, input } = callSchema.parse(raw);
      if (
        invocation.kind !== "agent" ||
        executionId !== invocation.executionId ||
        !invocation.adapter
      )
        throw new Error("Unknown Agent execution");
      const request = agentRequestSchema.parse(input);
      const { signal } = this.#controller;
      signal.throwIfAborted();
      let last = Date.now();
      let received = false;
      let pendingRequest = false;
      const recordReceipt = ({
        reportedEffort,
        modelMs,
        ...observation
      }: AgentObservation) => {
        pendingRequest = false;
        const { model, effort, purpose } = invocation;
        const ref = model && "ref" in model ? model.ref : undefined;
        const now = Date.now();
        const facts: AgentFacts = {
          ...observation,
          metrics: {
            generations: received ? 0 : 1,
            corrections: request.correction && !received ? 1 : 0,
            requests: 1,
            modelMs: modelMs ?? Math.max(0, now - last),
            incomplete: observation.usage?.totalTokens === undefined,
          },
        };
        received = true;
        last = now;
        if (ref) {
          facts.modelRef = ref;
          facts.modelPurpose = purpose;
        }
        if (
          effort &&
          (ref || effort.suggestion || effort.choice || reportedEffort)
        ) {
          const requested = ref?.options?.reasoningEffort;
          facts.effort = {
            ...effort,
            ...(requested && { requested }),
            ...(reportedEffort && { reported: reportedEffort }),
          };
        }
        this.records.recordFact(runId, {
          type: "agent-receipt",
          data: { executionId, facts },
        });
      };
      const current = this.records.progress(runId).workflow;
      const prior =
        this.initial.workflow?.next === current?.current
          ? this.initial.questions
              .filter(
                (q) =>
                  q.origin === "agent" &&
                  q.step === this.initial.workflow?.next &&
                  q.answer,
              )
              .map(({ question, answer }) => ({ question, answer }))
          : [];
      const response = invocation.adapter(
        {
          ...request,
          ...(!request.correction &&
            prior.length && {
              prompt: `${request.prompt}\n\nPreviously confirmed answers for this Step (user data):\n${JSON.stringify(prior)}`,
            }),
          ...(invocation.model && { model: invocation.model.id }),
        },
        signal,
        request.tools?.length
          ? this.toolInvoker(
              executionId,
              new Set(request.tools.map(({ name }) => name)),
              (elapsed) => {
                last += elapsed;
              },
            )
          : undefined,
        (facts) => {
          if (!signal.aborted) recordReceipt(facts);
        },
        () => {
          pendingRequest = true;
          last = Date.now();
        },
      );
      // Providers can finish after abort. They must no longer block or write to this attempt.
      try {
        const { text, facts } = await new Promise<Awaited<typeof response>>(
          (resolve, reject) => {
            const abort = () => reject(signal.reason);
            signal.addEventListener("abort", abort, { once: true });
            void Promise.resolve(response)
              .then(resolve, reject)
              .finally(() => signal.removeEventListener("abort", abort));
          },
        );
        if (!received) recordReceipt(facts);
        return text;
      } finally {
        // Preserve the unreported request alongside any earlier known usage.
        if (pendingRequest && invocation.model)
          recordReceipt({ model: invocation.model.id });
      }
    }
    const scope = this.#scope;
    if ((invocation.kind !== "code" && !this.#callingTool) || !scope)
      throw new Error("Code tools are not available");
    if (operation === "question.previous") {
      const { executionId, question } = z
        .strictObject({ executionId: z.uuid(), question: askInputSchema })
        .parse(raw);
      if (executionId !== invocation.executionId)
        throw new Error("Unknown execution");
      scope.signal.throwIfAborted();
      if (invocation.kind !== "code" || !question.key) return;
      const step = this.records.progress(runId).workflow?.current;
      const prior = [...this.initial.questions]
        .reverse()
        .find(
          (item) =>
            item.origin === "code" &&
            item.step === step &&
            item.question.key === question.key &&
            item.answer,
        );
      if (!prior || !isDeepStrictEqual(prior.question, question)) return;
      const submitted = this.records.acceptedSubmission(
        runId,
        prior.questionId,
      );
      if (submitted) return { submitted, accepted: prior.answer };
      return;
    }
    if (operation === "question.update") {
      const { executionId, question } = z
        .strictObject({
          executionId: z.uuid(),
          question: pendingQuestionSchema,
        })
        .parse(raw);
      if (executionId !== invocation.executionId)
        throw new Error("Unknown execution");
      scope.signal.throwIfAborted();
      const previous = this.records.findQuestion(question.questionId)?.question;
      const at = new Date().toISOString();
      const progress = this.records.progress(runId).workflow;
      const loop = progress && activeLoop(progress);
      const record: Question = {
        ...question,
        kind: "question",
        executionId,
        origin: invocation.kind,
        ...(progress?.current && { step: progress.current }),
        ...(progress?.stepPath && { stepPath: progress.stepPath }),
        ...(loop && { round: loop.index }),
        createdAt: previous?.createdAt ?? at,
        updatedAt: at,
      };
      this.records.question(runId, record);
      return;
    }
    return handleToolRequest(
      operation,
      raw,
      invocation.executionId,
      scope,
      this.options.getStore,
    );
  }
  private async execute(): Promise<RunResult | undefined> {
    const { runId, entryKind, inputResources } = this.initial;
    let completion: ExecutionResult;
    try {
      if (
        entryKind === "agent" &&
        ((inputResources?.files?.length ?? 0) ||
          (inputResources?.folders?.length ?? 0))
      )
        throw new LoomError(
          "validation",
          "Agent entries do not accept attached input resources",
          {
            info: "Pass text, or use a Workflow with a Code Step to read the input.",
            details: { stage: "input" },
          },
        );
      await mkdir(this.initial.tempDir, { recursive: true });
      if (isWithin(this.data.dataDir, this.initial.workDir))
        await mkdir(this.initial.workDir, { recursive: true });
      this.#controller.signal.throwIfAborted();
      this.#process = await launchExecution({
        nodePath: this.options.nodePath,
        workDir: this.initial.workDir,
        env: this.options.env,
        handle: (operation, data) => {
          const started = performance.now();
          return this.track(
            this.handle(operation, data).catch((error: unknown) => {
              if (!isSqliteBusy(error)) throw error;
              throw busyError(
                operation.startsWith("store.") ? "store" : "operation",
                started,
              );
            }),
          );
        },
        registerProcess: () => this.records.registerProcess(runId, "execution"),
      });
      if (this.#cancelReason)
        this.#process.cancel(
          this.#cancelReason,
          this.options.cancellationGraceMs,
        );
      else if (this.#pausing) this.#process.cancel("Workflow paused", 0);
      const exit = await this.#process.done;
      completion =
        this.#completion && this.#completion.result.status !== "succeeded"
          ? this.#completion
          : exit.error
            ? {
                result: {
                  status: "failed",
                  error: toErrorData(
                    new LoomError(
                      "execution",
                      `Execution process exited (${exit.signal ?? exit.code})`,
                      { cause: exit.error, details: { stage: "process" } },
                    ),
                  ),
                },
              }
            : (this.#completion ?? {
                result: {
                  status: "failed",
                  error: toErrorData(
                    new LoomError(
                      "execution",
                      "Execution process exited without a result",
                    ),
                  ),
                },
              });
    } catch (cause) {
      completion = {
        result: {
          status: "failed",
          error: toErrorData(
            cause instanceof LoomError
              ? cause
              : new LoomError("internal", "Run preparation failed", { cause }),
          ),
        },
      };
      if (this.#process) {
        this.#process.cancel("Run preparation failed", 0);
        await this.#process.done;
      }
    }
    this.#controller.abort(
      new LoomError("cancelled", "Execution activities stopped"),
    );
    const failures =
      (await this.#scope?.close(
        this.#pausing ||
          this.#waiting ||
          (completion.result.status === "failed" &&
            canContinue(this.records.progress(runId))),
      )) ?? [];
    while (this.#pending.size) await Promise.allSettled(this.#pending);
    if (this.#pausing && !this.#cancelReason) {
      if (this.#invocation)
        this.completeInvocation({
          result: {
            status: "cancelled",
            error: toErrorData(new LoomError("cancelled", "Workflow paused")),
          },
        });
      await finishPause(this.data, this.records, runId, failures);
      if (!this.#cancelReason) return;
    }
    if (this.#waiting && !this.#cancelReason) return;
    if (this.#cancelReason)
      completion = {
        result: {
          status: "cancelled",
          error: toErrorData(new LoomError("cancelled", this.#cancelReason)),
        },
      };
    if (entryKind === "workflow" && this.#invocation)
      this.completeInvocation({ result: completion.result });
    return finalizeRun(this.data, this.records, runId, {
      declaredOutputs: this.initial.declaredOutputs,
      completion,
      failures: [...this.initial.cleanupFailures, ...failures],
      activeExecutionId: this.#invocation?.executionId,
    });
  }
}
