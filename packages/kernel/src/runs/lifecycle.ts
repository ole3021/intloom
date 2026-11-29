import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import {
  askSubmissionSchema,
  storageSaveSchema,
  workflowStepResultSchema,
  type AskSubmission,
  type CompiledLoom,
  type ExecutionRuntimeInfo,
  type KeyValueStorage,
  type JsonValue,
  type LoomInput,
} from "@intloom/loom-sdk";
import { z } from "zod";
import type { KernelData } from "../data.ts";
import {
  agentRequestSchema,
  agentToolResultSchema,
  completeExecutionSchema,
  execResultSchema,
  type AgentAdapter,
  type AgentFacts,
  type AgentToolCall,
  type AgentToolInvoker,
  type CompleteExecution,
  type ExecutionResult,
  type ExecutionContextInfo,
} from "../executions/contracts.ts";
import {
  launchExecution,
  type ExecutionProcess,
} from "../executions/process.ts";
import {
  beginCallSchema,
  errorMessage,
  type Operation,
} from "../executions/protocol.ts";
import type { BoundLoom } from "../installations/compiled.ts";
import { LoomError, loomErrorDataSchema, toErrorData } from "../errors.ts";
import type { RunResult } from "./result.ts";
import {
  isWithin,
  projectConfigFile,
  resolveInputPaths,
  resolvePath,
} from "../paths.ts";
import { Authorization } from "../tools/authorization.ts";
import { createBoundToolScope, type ToolScope } from "../tools/scope.ts";
import { createStoredFile } from "../tools/storage.ts";
import type { CleanupFailure } from "../tools/fs.ts";
import type { SubmissionResult } from "../tools/interactions.ts";
import {
  authorizationAnswerSchema,
  interactionSchema,
  type AuthorizationAnswer,
  type AuthorizationRequest,
  type InputResources,
  type RunInteraction,
  type RunProcess,
  type RunRecord,
  type WorkflowProgress,
} from "./contracts.ts";
import type { RunRecords } from "./records.ts";
import { collectOutputs } from "./outputs.ts";
import { getRuntimeInfo } from "../executions/runtime-info.ts";

const callSchema = z.strictObject({
  executionId: z.uuid(),
  input: z.unknown(),
});
const maxToolCalls = 8;
const submissionResultSchema = z.union([
  z.strictObject({ status: z.literal("accepted") }),
  z.strictObject({
    status: z.literal("pending"),
    interaction: interactionSchema,
  }),
]);

export async function finalizeRun(
  data: KernelData,
  records: RunRecords,
  runId: string,
  manifest: CompiledLoom,
  conclusion: ExecutionResult,
  failures: readonly CleanupFailure[] = [],
  completion?: CompleteExecution,
): Promise<RunResult> {
  records.update(
    runId,
    { phase: "finalizing" },
    { type: "phase", data: { phase: "finalizing" } },
  );
  const cleanupFailures = [...failures];
  const run = records.require(runId);
  if (completion && run.entryExecutionId) {
    await data.completeExecution(run.entryExecutionId, completion);
    records.update(
      runId,
      {},
      {
        type: "execution",
        data: { executionId: run.entryExecutionId, action: "completed" },
      },
    );
  }
  try {
    await rm(run.tempDir, { recursive: true, force: true });
  } catch (error) {
    cleanupFailures.push({ path: run.tempDir, message: errorMessage(error) });
  }
  const execution: ExecutionResult =
    conclusion.status === "succeeded" && cleanupFailures.length
      ? {
          status: "failed",
          error: toErrorData(
            new LoomError("internal", "Run finalization failed", {
              details: { stage: "cleanup" },
            }),
          ),
        }
      : conclusion;
  let cursor: string | undefined;
  do {
    const page = await data.listExecutions({
      runId,
      ...(cursor ? { cursor } : {}),
    });
    for (const record of page.entries) {
      if (!record.completion)
        await data.completeExecution(record.executionId, {
          result:
            execution.status === "succeeded"
              ? {
                  status: "failed",
                  error: toErrorData(
                    new LoomError(
                      "internal",
                      "Execution process exited before recording completion",
                    ),
                  ),
                }
              : execution,
        });
    }
    cursor = page.nextCursor;
  } while (cursor);
  for (const interaction of records.require(runId).interactions) {
    if (interaction.status === "pending" || interaction.status === "deferred")
      records.interaction(runId, {
        ...interaction,
        status: "cancelled",
        updatedAt: new Date().toISOString(),
      });
  }
  const workflow = run.workflow;
  if (workflow?.current && execution.status !== "succeeded")
    records.update(
      runId,
      {},
      {
        type: "step",
        data: { name: workflow.current, action: "stopped", result: execution },
      },
    );
  const terminal =
    workflow?.next === null && workflow.previous !== undefined
      ? workflow.steps[workflow.previous]
      : undefined;
  const rawValue = completion?.value;
  const value =
    run.entryKind === "code"
      ? rawValue
      : run.entryKind === "agent"
        ? execution.status === "succeeded" && rawValue !== undefined
          ? { data: rawValue }
          : undefined
        : terminal?.data !== undefined
          ? { data: terminal.data }
          : terminal?.error !== undefined
            ? { error: terminal.error }
            : undefined;
  const result = {
    ...(await collectOutputs(run, manifest, execution, data.dataDir)),
    ...(value === undefined ? {} : { value }),
  };
  records.update(
    runId,
    { phase: "finished", result, cleanupFailures, processes: [] },
    { type: "finished", data: result },
  );
  return result;
}

export class RunLifecycle {
  readonly done: Promise<RunResult>;
  readonly #controller = new AbortController();
  #invocation:
    | { executionId: string; kind: "code" | "agent"; agent?: AgentFacts }
    | undefined;
  #authorization: Authorization | undefined;
  #callingTool = false;
  #scope: ToolScope | undefined;
  readonly #pending = new Set<Promise<unknown>>();
  readonly #authorizations = new Map<
    string,
    { resolve: (answer: AuthorizationAnswer) => void }
  >();
  #process: ExecutionProcess | undefined;
  #completion: CompleteExecution | undefined;
  #cancelReason: string | undefined;
  readonly #contextInfo: ExecutionContextInfo;

  constructor(
    private readonly data: KernelData,
    private readonly records: RunRecords,
    private readonly initial: RunRecord,
    private readonly bound: BoundLoom,
    private readonly options: {
      nodePath: string;
      env: Readonly<Record<string, string>>;
      cancellationGraceMs: number;
      readRoots: () => Promise<readonly string[]>;
      kernelVersion: string;
      kernelRuntime: ExecutionRuntimeInfo;
      getStore: () => Promise<KeyValueStorage>;
      recordToolCall: (executionId: string, call: AgentToolCall) => void;
      agent?: AgentAdapter;
    },
  ) {
    this.#contextInfo = {
      kernel: { version: options.kernelVersion },
      loom: {
        name: initial.loom.name,
        version: initial.loom.version,
        schemaVersion: initial.loom.schemaVersion,
      },
      runtime: options.kernelRuntime,
    };
    this.done = this.execute();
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

  private processFact(process: RunProcess, active: boolean) {
    const run = this.records.require(this.initial.runId);
    const others = run.processes.filter((item) => item.pid !== process.pid);
    this.records.update(
      run.runId,
      { processes: active ? [...others, process] : others },
      {
        type: "process",
        data: { process, active },
      },
    );
  }

  private async bindAuthorization(paths: InputResources) {
    const { loom, workDir, tempDir } = this.initial;
    const projectDir = "projectDir" in loom ? loom.projectDir : undefined;
    const project =
      projectDir === undefined
        ? undefined
        : {
            directory: projectDir,
            configuration: await resolvePath(
              projectConfigFile(projectDir),
              projectDir,
            ),
          };
    this.#authorization = new Authorization({
      dataDir: this.data.dataDir,
      workDir,
      tempDir,
      installationDir: loom.directory,
      input: paths,
      ...(project === undefined ? {} : { project }),
      ask: (id, request, signal) => this.authorize(id, request, signal),
    });
    return this.#authorization;
  }

  private async prepareInput(input: JsonValue) {
    const standard = this.bound.manifest.inputSchema
      ? undefined
      : (input as LoomInput);
    const selected = this.initial.inputResources ?? {};
    if (
      this.bound.manifest.inputSchema &&
      ((selected.files?.length ?? 0) || (selected.folders?.length ?? 0)) &&
      !this.bound.manifest.permissions.includes("input.read")
    )
      throw new LoomError(
        "authorization",
        "This Loom does not declare input.read",
      );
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
    await this.bindAuthorization(paths);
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
    if (
      entryKind === "workflow"
        ? !this.records.require(runId).workflow?.current
        : kind !== entryKind
    )
      throw new Error("No matching execution position");
    if (kind === "agent" && !this.options.agent)
      throw new LoomError("load", "No Agent model is configured", {
        info: "Set an Agent model in the Kernel configuration.",
      });
    const prepared =
      entryKind === "code"
        ? await this.prepareInput(requested.input)
        : undefined;
    const input = prepared?.input ?? requested.input;
    const authorization = kind === "code" ? this.#authorization : undefined;
    if (kind === "code" && !authorization)
      throw new Error("Run input has not been prepared");
    const metadata = {
      context: this.#contextInfo,
      runtime: kind === "code" ? requested.runtime : getRuntimeInfo(),
    };
    signal.throwIfAborted();
    const { executionId } = await this.data.createExecution({
      package: this.bound.manifest.package,
      kind,
      mode: "run",
      runId,
      input,
      metadata,
    });
    this.#invocation = { executionId, kind };
    if (authorization) this.bindToolScope(authorization, executionId);
    this.records.update(
      runId,
      entryKind !== "workflow"
        ? {
            entryExecutionId: executionId,
            ...(prepared === undefined
              ? {}
              : { inputResources: prepared.paths }),
          }
        : {},
      { type: "execution", data: { executionId, action: "created" } },
    );
    if (entryKind !== "workflow" && !signal.aborted) {
      this.records.update(
        runId,
        { phase: "running" },
        { type: "phase", data: { phase: "running" } },
      );
    }
    return { executionId, input, metadata };
  }

  private bindToolScope(authorization: Authorization, executionId: string) {
    const signal = this.#controller.signal;
    this.#scope ??= createBoundToolScope({
      tempDir: this.initial.tempDir,
      signal,
      env: this.options.env,
      authorizePath: (path, operation, followFinal) =>
        authorization.path(
          this.#invocation?.executionId ?? executionId,
          path,
          operation,
          signal,
          followFinal,
        ),
      authorizeCommand: (input) =>
        authorization.command(
          this.#invocation?.executionId ?? executionId,
          input,
          signal,
        ),
      onProcess: (pid, active) =>
        this.processFact({ pid, kind: "command" }, active),
    });
  }

  private toolInvoker(
    executionId: string,
    names: ReadonlySet<string>,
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
        this.options.recordToolCall(executionId, {
          ...fact,
          status: "running",
        });
        let status: Exclude<AgentToolCall["status"], "running"> = "failed";
        try {
          if (!this.#process)
            throw new Error("Execution process is not available");
          const authorization =
            this.#authorization ?? (await this.bindAuthorization({}));
          signal.throwIfAborted();
          this.bindToolScope(authorization, executionId);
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
          this.options.recordToolCall(executionId, {
            ...fact,
            status,
            endedAt: new Date().toISOString(),
          });
        }
      });
      tail = call.catch(() => {});
      return call;
    };
  }

  private async authorize(
    executionId: string,
    request: AuthorizationRequest,
    signal: AbortSignal,
  ): Promise<AuthorizationAnswer> {
    signal.throwIfAborted();
    const id = randomUUID();
    const at = new Date().toISOString();
    return new Promise((resolve, reject) => {
      const abort = () => {
        this.#authorizations.delete(id);
        reject(signal.reason);
      };
      this.#authorizations.set(id, {
        resolve: (answer) => {
          signal.removeEventListener("abort", abort);
          this.#authorizations.delete(id);
          resolve(answer);
        },
      });
      signal.addEventListener("abort", abort, { once: true });
      try {
        this.records.interaction(this.initial.runId, {
          id,
          executionId,
          createdAt: at,
          updatedAt: at,
          status: "pending",
          kind: "authorization",
          request,
        });
      } catch (error) {
        signal.removeEventListener("abort", abort);
        this.#authorizations.delete(id);
        reject(error);
      }
    });
  }

  submitAnswer(id: string, raw: unknown): Promise<SubmissionResult> {
    return this.track(
      (async () => {
        const run = this.records.require(this.initial.runId);
        const interaction = run.interactions.find((item) => item.id === id);
        if (
          !interaction ||
          !["pending", "deferred"].includes(interaction.status)
        )
          throw new Error(`No pending interaction '${id}'`);
        let answer: AskSubmission | AuthorizationAnswer;
        let result: SubmissionResult;
        if (interaction.kind === "authorization") {
          answer = authorizationAnswerSchema.parse(raw);
          const pending = this.#authorizations.get(id);
          if (!pending) throw new Error("Authorization is no longer pending");
          result = { status: "accepted" };
          this.records.interaction(run.runId, {
            ...interaction,
            status: "answered",
            updatedAt: new Date().toISOString(),
          });
          this.records.update(
            run.runId,
            {},
            { type: "answer", data: { id, answer, result } },
          );
          pending.resolve(answer);
        } else {
          answer = askSubmissionSchema.parse(raw);
          if (!this.#process)
            throw new Error("Execution process is not available");
          result = submissionResultSchema.parse(
            await this.#process.peer.request("answer", { id, answer }),
          ) as SubmissionResult;
          if (result.status === "accepted") {
            this.records.interaction(run.runId, {
              ...interaction,
              status: answer.status === "skipped" ? "skipped" : "answered",
              updatedAt: new Date().toISOString(),
            });
          }
          this.records.update(
            run.runId,
            {},
            { type: "answer", data: { id, answer, result } },
          );
        }
        return result;
      })(),
    );
  }

  cancel(reason = "Run cancelled"): void {
    const { phase } = this.records.require(this.initial.runId);
    if (this.#cancelReason || phase === "finalizing" || phase === "finished")
      return;
    this.records.update(
      this.initial.runId,
      { phase: "cancelling" },
      { type: "phase", data: { phase: "cancelling" } },
    );
    this.#cancelReason = reason;
    this.#controller.abort(new LoomError("cancelled", reason));
    this.#process?.cancel(reason, this.options.cancellationGraceMs);
  }

  private async completeInvocation(completion: CompleteExecution) {
    const invocation = this.#invocation;
    if (!invocation) throw new Error("No active execution");
    await this.data.completeExecution(invocation.executionId, {
      ...completion,
      ...(invocation.agent === undefined ? {} : { agent: invocation.agent }),
    });
    this.records.update(
      this.initial.runId,
      {},
      {
        type: "execution",
        data: { executionId: invocation.executionId, action: "completed" },
      },
    );
    this.#invocation = undefined;
  }

  private async handle(operation: Operation, raw: unknown): Promise<unknown> {
    const { runId } = this.initial;
    if (operation === "ready") {
      const { workDir, tempDir, input } = this.initial;
      return {
        mode: "run",
        runId,
        ...this.bound.references,
        startedAt: this.initial.createdAt,
        skills: this.bound.skills,
        ...(this.bound.manifest.tools === undefined
          ? {}
          : { tools: this.bound.manifest.tools }),
        ...(this.initial.workflow === undefined
          ? {}
          : { workflow: this.initial.workflow }),
        workDir,
        tempDir,
        input,
        ...this.#contextInfo,
      };
    }
    if (operation === "begin") return this.begin(raw);
    if (operation === "workflow.prepare") {
      this.#controller.signal.throwIfAborted();
      if (
        this.initial.entryKind !== "workflow" ||
        this.records.require(runId).workflow
      )
        throw new Error(
          "Workflow has already been prepared or is not the entry",
        );
      const { input, first } = z
        .strictObject({ input: z.json(), first: z.string() })
        .parse(raw);
      const prepared = await this.prepareInput(input);
      const workflow: WorkflowProgress = {
        input: prepared.input,
        next: first,
        steps: {},
      };
      this.records.update(
        runId,
        { workflow, inputResources: prepared.paths, phase: "running" },
        {
          type: "phase",
          data: { phase: "running" },
        },
      );
      return workflow;
    }
    if (operation === "step.start" || operation === "step.commit") {
      this.#controller.signal.throwIfAborted();
      const record = this.records.require(runId);
      const progress = record.workflow;
      if (!progress || this.#invocation)
        throw new Error("Invalid Step transition");
      if (operation === "step.start") {
        const { name } = z.strictObject({ name: z.string() }).parse(raw);
        if (progress.next !== name || progress.current !== undefined)
          throw new Error("Unexpected Workflow Step position");
        this.records.update(
          runId,
          { workflow: { ...progress, current: name }, phase: "running" },
          {
            type: "step",
            data: { name, action: "started" },
          },
        );
      } else {
        const { name, next, result } = z
          .strictObject({
            name: z.string(),
            next: z.string().nullable(),
            result: workflowStepResultSchema,
          })
          .parse(raw);
        if (progress.current !== name || progress.next !== name)
          throw new Error("Unexpected Workflow Step completion");
        this.records.update(
          runId,
          {
            workflow: {
              input: progress.input,
              next,
              previous: name,
              steps: { ...progress.steps, [name]: result },
            },
          },
          { type: "step", data: { name, action: "committed", next } },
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
          completion: execResultSchema,
        })
        .parse(raw);
      if (
        this.initial.entryKind !== "workflow" ||
        executionId !== this.#invocation?.executionId
      )
        throw new Error("Unknown Workflow execution");
      await this.completeInvocation({
        result,
        ...(value === undefined ? {} : { value }),
      });
      return;
    }
    if (operation === "done") {
      if (!this.#cancelReason) {
        const workflow = this.initial.entryKind === "workflow";
        const { result, value } = (
          !workflow && this.#invocation
            ? execResultSchema
            : completeExecutionSchema
        ).parse(raw);
        if (
          result.status === "succeeded" &&
          (workflow
            ? this.records.require(runId).workflow?.next !== null
            : !this.#invocation)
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
        !this.options.agent
      )
        throw new Error("Unknown Agent execution");
      const request = agentRequestSchema.parse(input);
      const { text, facts } = await this.options.agent(
        request,
        this.#controller.signal,
        request.tools?.length
          ? this.toolInvoker(
              executionId,
              new Set(request.tools.map(({ name }) => name)),
            )
          : undefined,
      );
      invocation.agent = facts;
      return text;
    }
    const scope = this.#scope;
    if ((invocation.kind !== "code" && !this.#callingTool) || !scope)
      throw new Error("Code tools are not available");
    if (operation === "interaction.update") {
      const { executionId, interaction } = z
        .strictObject({ executionId: z.uuid(), interaction: interactionSchema })
        .parse(raw);
      if (executionId !== invocation.executionId)
        throw new Error("Unknown execution");
      scope.signal.throwIfAborted();
      const previous = this.records
        .require(runId)
        .interactions.find((item) => item.id === interaction.id);
      const at = new Date().toISOString();
      const record: RunInteraction = {
        ...interaction,
        kind: "question",
        executionId,
        createdAt: previous?.createdAt ?? at,
        updatedAt: at,
      };
      this.records.interaction(runId, record);
      return;
    }
    const { executionId, input } = callSchema.parse(raw);
    if (executionId !== invocation.executionId)
      throw new Error("Unknown execution");
    scope.signal.throwIfAborted();
    if (operation === "storage.save") {
      const authorization = this.#authorization;
      if (
        !authorization ||
        !this.bound.manifest.permissions.includes("storage.create")
      )
        throw new LoomError(
          "authorization",
          "This Loom does not declare storage.create",
        );
      const { filename, content, description } = storageSaveSchema.parse(input);
      const path = await authorization.path(
        executionId,
        filename,
        "create",
        scope.signal,
        false,
      );
      let outcome: Awaited<ReturnType<typeof createStoredFile>>;
      try {
        outcome = await createStoredFile(path, content, scope.signal);
      } catch (cause) {
        if (cause instanceof LoomError) throw cause;
        throw new LoomError("execution", "Could not save the requested file", {
          cause,
          details: { stage: "storage", path },
        });
      }
      if (outcome === "saved") {
        const file = {
          path,
          change: "created" as const,
          ...(description === undefined ? {} : { description }),
        };
        const files = this.records.require(runId).files;
        this.records.update(
          runId,
          { files: [...files.filter((item) => item.path !== path), file] },
          { type: "storage", data: file },
        );
      }
      return outcome;
    }
    if (operation.startsWith("fs.")) {
      const name = operation.slice(3) as keyof ToolScope["fs"];
      return scope.fs[name](input as never);
    }
    if (operation === "process.run") return scope.process.run(input as never);
    if (!operation.startsWith("store."))
      throw new Error(`Unexpected execution request: ${operation}`);
    const store = await this.options.getStore();
    if (operation === "store.list") return store.list(input as never);
    const item = z
      .strictObject({ key: z.string(), value: z.unknown().optional() })
      .parse(input);
    if (operation === "store.get") return store.get(item.key);
    if (operation === "store.delete") return store.delete(item.key);
    if (operation === "store.set")
      return store.set(item.key, item.value as never);
    throw new Error(`Unexpected execution request: ${operation}`);
  }

  private async execute(): Promise<RunResult> {
    const { runId, entryKind, inputResources } = this.initial;
    let completion: CompleteExecution;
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
      if (this.initial.workflow)
        await this.bindAuthorization(inputResources ?? {});
      await mkdir(this.initial.tempDir, { recursive: true });
      if (isWithin(this.data.dataDir, this.initial.workDir))
        await mkdir(this.initial.workDir, { recursive: true });
      this.#controller.signal.throwIfAborted();
      this.#process = await launchExecution({
        nodePath: this.options.nodePath,
        readRoots: await this.options.readRoots(),
        workDir: this.initial.workDir,
        env: this.options.env,
        handle: (operation, data) => this.track(this.handle(operation, data)),
        onProcess: (pid, active) =>
          this.processFact({ pid, kind: "execution" }, active),
      });
      if (this.#cancelReason)
        this.#process.cancel(
          this.#cancelReason,
          this.options.cancellationGraceMs,
        );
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
    const failures = (await this.#scope?.close()) ?? [];
    while (this.#pending.size) await Promise.allSettled(this.#pending);
    if (this.#cancelReason)
      completion = {
        result: {
          status: "cancelled",
          error: toErrorData(new LoomError("cancelled", this.#cancelReason)),
        },
      };
    if (entryKind === "workflow" && this.#invocation)
      await this.completeInvocation({ result: completion.result });
    else if (this.#invocation?.agent !== undefined)
      completion = { ...completion, agent: this.#invocation.agent };
    return finalizeRun(
      this.data,
      this.records,
      runId,
      this.bound.manifest,
      completion.result,
      failures,
      completion,
    );
  }
}
