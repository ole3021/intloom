import { EventEmitter } from "node:events";
import { rm } from "node:fs/promises";
import { addReceipt } from "../executions/usage.ts";
import type { DatabaseSync } from "node:sqlite";
import { LoomError } from "../errors.ts";
import { loomDataKey } from "../paths.ts";
import { runtimeOwnership } from "../persistence/ownership.ts";
import { runQueries } from "./queries.ts";
import type { records } from "../executions/records.ts";
import type {
  ExecutionResult,
  ExecutionConclusion,
  AgentToolCall,
  ExecutionRecord,
} from "../executions/contracts.ts";
import { recordStateChange } from "./state/projection.ts";
import { runProcessTracking } from "./processes.ts";
import { projectRun, type HistoryMaterial } from "./projection.ts";
import { transaction } from "../persistence/database.ts";
import {
  runIdSchema,
  resumeReason,
  activeLoop,
  waitingQuestion,
  type InputResources,
  type HistoryLinks,
  type BoundaryEntry,
  type AgentReceiptEntry,
  type RunEventInput,
  type Question,
  type RunRecord,
  type RunProcess,
  type RuntimeOwner,
  type RunFact,
} from "./contracts.ts";

export function runRecords(
  database: DatabaseSync,
  dataDir: string,
  executions: ReturnType<typeof records>,
) {
  const changes = new EventEmitter();
  changes.setMaxListeners(0);
  const tracking = runProcessTracking(database);
  const queries = runQueries(database, dataDir);

  // Question rows are projected independently. Mutations only load the base record.
  function forUpdate(runId: string): RunRecord {
    const row = database
      .prepare("SELECT record FROM runs WHERE run_id=?")
      .get(runIdSchema.parse(runId));
    if (!row)
      throw new LoomError("validation", `Run does not exist: ${runId}`, {
        details: { runId },
      });
    return JSON.parse(String(row.record)) as RunRecord;
  }
  function saveQuestion(runId: string, question: Question) {
    const stored = database
      .prepare(`INSERT INTO run_questions(question_id,run_id,record) VALUES(?,?,?)
        ON CONFLICT(question_id) DO UPDATE SET record=excluded.record,position=excluded.position
        WHERE run_id=excluded.run_id`)
      .run(question.questionId, runId, JSON.stringify(question));
    if (!stored.changes) throw new Error("Question belongs to another Run");
  }
  function append(
    { runId, workflow }: RunRecord,
    event: RunFact,
    at: string,
    history?: HistoryLinks<number | "self">,
    material?: HistoryMaterial,
  ) {
    const loop = workflow && activeLoop(workflow);
    if (loop) history = { ...history, loop };
    if (
      workflow?.stepPath &&
      (workflow.current || event.type === "step" || history?.continuation)
    )
      history = { ...history, stepPath: workflow.stepPath };
    const inserted = database
      .prepare(
        "INSERT INTO run_events (run_id, record, material) VALUES (?, ?, ?)",
      )
      .run(
        runId,
        JSON.stringify({ ...event, at, runId, history }),
        material ? JSON.stringify(material) : null,
      );
    return Number(inserted.lastInsertRowid);
  }
  function stepAttempt(runId: string, name: string): number | undefined {
    const start = database
      .prepare(
        `SELECT sequence, json_extract(record, '$.history.attempt') AS attempt FROM run_events
       WHERE run_id = ? AND json_extract(record, '$.type') = 'step'
       AND json_extract(record, '$.data.action') = 'started'
       AND json_extract(record, '$.data.name') = ? ORDER BY sequence DESC LIMIT 1`,
      )
      .get(runId, name);
    return start?.attempt === "self" ? Number(start.sequence) : undefined;
  }
  function saveProjection(
    existing: RunRecord,
    event: RunFact,
    at: string,
    historyId: number,
    material: HistoryMaterial = {},
  ) {
    const record = projectRun(existing, event, at, material, historyId);
    const { runId } = record;
    if (event.type === "question") saveQuestion(runId, event.data);
    if (record !== existing)
      database
        .prepare("UPDATE runs SET phase = ?, record = ? WHERE run_id = ?")
        .run(
          record.phase,
          JSON.stringify({
            ...record,
            input: null,
            questions: [],
            ...(record.resultRef && {
              result: { ...record.result, value: undefined },
            }),
            ...(record.workflow && {
              workflow: {
                ...record.workflow,
                steps: {},
                ...(record.workflow.preparedRef && { input: null }),
                ...(record.workflow.stepInputRef && { stepInput: undefined }),
                ...(record.workflow.returnedRef && { returned: undefined }),
                stack: record.workflow.stack.map((frame) => ({
                  ...frame,
                  steps: {},
                  ...(frame.kind === "workflow"
                    ? { input: null }
                    : { aggregate: undefined }),
                })),
              },
            }),
          }),
          runId,
        );
    recordStateChange(database, existing, record, historyId, event);
    return record;
  }
  function executionLink(runId: string, executionId: string): HistoryLinks {
    const created = database
      .prepare(`SELECT json_extract(record,'$.history.attempt') AS attempt FROM run_events
      WHERE run_id=? AND json_extract(record,'$.type')='execution' AND json_extract(record,'$.data.action')='created'
      AND json_extract(record,'$.data.executionId')=? ORDER BY sequence DESC LIMIT 1`)
      .get(runId, executionId);
    return {
      executionId,
      ...(typeof created?.attempt === "number" && { attempt: created.attempt }),
    };
  }
  function questionLink(runId: string, question: Question) {
    if (question.executionId) return executionLink(runId, question.executionId);
    if (!question.step || question.origin !== "workflow")
      throw new Error("Missing question origin");
    const attempt = stepAttempt(runId, question.step);
    return attempt === undefined ? undefined : { attempt };
  }
  function writeUpdate(
    existing: RunRecord,
    event: RunEventInput,
    material?: HistoryMaterial,
    history?: HistoryLinks<number | "self">,
  ) {
    const { runId } = existing;
    if (existing.phase === "finished")
      throw new Error("Run is already finished");
    if (event.type === "step") {
      const attempt =
        event.data.action === "started"
          ? "self"
          : stepAttempt(runId, event.data.name);
      if (attempt !== undefined) history = { attempt };
    }
    const at = new Date().toISOString();
    const historyId = append(existing, event, at, history, material);
    if (event.type === "finished" && existing.interruption) {
      // This settlement already required stop proof; a later PID reuse cannot undo it.
      database
        .prepare(
          "UPDATE runs SET process_tracking='{}' WHERE run_id=? AND process_tracking IS NOT NULL",
        )
        .run(runId);
    }
    return saveProjection(existing, event, at, historyId, material);
  }
  function update(
    runId: string,
    event: RunEventInput,
    material?: HistoryMaterial,
    history?: HistoryLinks,
  ) {
    transaction(database, () =>
      writeUpdate(forUpdate(runId), event, material, history),
    );
    changes.emit(runId);
  }
  function unfinishedRun(runId: string) {
    const run = forUpdate(runId);
    if (run.phase === "finished") throw new Error("Run is already finished");
    return run;
  }
  function checkRequest(requestId: string): void {
    const runId = queries.receipt(requestId);
    if (runId !== undefined)
      throw new LoomError("validation", "Request already accepted", {
        details: { requestId, runId },
      });
  }
  return {
    ...queries,
    progress: forUpdate,
    collected(runId: string, loop: string) {
      return database
        .prepare(
          `SELECT material FROM run_events WHERE run_id=? AND json_type(material,'$.commit.item') IS NOT NULL
          AND json_extract(record,'$.data.name')=? ORDER BY sequence`,
        )
        .all(runId, loop)
        .map(
          ({ material }) =>
            JSON.parse(String(material)).commit
              .item as import("@intloom/loom-sdk/framework").JsonValue,
        );
    },
    checkRequest,
    update,
    async abandonResume(runId: string) {
      const directory = transaction(database, () => {
        const run = forUpdate(runId);
        if (run.resumeAbandonedAt) return run.tempDir;
        if (resumeReason(run) !== "failure" || !run.workflow?.next)
          throw new LoomError(
            "validation",
            "Only a failed Workflow with a remaining Step can give up continuation",
          );
        const event = {
          type: "resume-abandoned",
          data: { step: run.workflow.next },
        } as const;
        const at = new Date().toISOString();
        saveProjection(run, event, at, append(run, event, at));
        return run.tempDir;
      });
      changes.emit(runId);
      await rm(directory, { force: true, recursive: true });
    },
    migrationBlockers(name: string, scope: string) {
      const open: string[] = [];
      const resumable: string[] = [];
      for (const row of database
        .prepare(`SELECT record FROM runs
        WHERE loom_id=? AND (phase <> 'finished' OR json_extract(record,'$.result.execution.status')='failed')
        ORDER BY position`)
        .iterate(name)) {
        const run = JSON.parse(String(row.record)) as RunRecord;
        if (loomDataKey(run.loom) !== scope) continue;
        if (run.phase !== "finished") open.push(run.runId);
        else if (resumeReason(run) === "failure" && run.loom.installationId)
          resumable.push(run.runId);
      }
      return { open, resumable };
    },
    processStatus: tracking.status,
    registerProcess(runId: string, kind: RunProcess["kind"]) {
      const launch = tracking.reserve(runId, kind);
      return (pid: number | undefined, active: boolean) => {
        transaction(database, () => {
          if (active && pid !== undefined) launch.started(pid);
          else launch.closed(pid);
          if (pid !== undefined)
            writeUpdate(forUpdate(runId), {
              type: "process",
              data: { process: { kind, pid }, active },
            });
        });
        if (pid !== undefined) changes.emit(runId);
      };
    },
    stopCurrentStep(runId: string, result: ExecutionConclusion) {
      const stopped = transaction(database, () => {
        const run = forUpdate(runId);
        const name = run.workflow?.current;
        if (!name) return false;
        const last = database
          .prepare(
            `SELECT json_extract(record, '$.data.action') AS action FROM run_events
            WHERE run_id = ? AND json_extract(record, '$.type') = 'step'
              AND json_extract(record, '$.data.name') = ? ORDER BY sequence DESC LIMIT 1`,
          )
          .get(runId, name);
        if (last?.action === "stopped") return false;
        writeUpdate(run, {
          type: "step",
          data: { name, action: "stopped", result },
        });
        return true;
      });
      if (stopped) changes.emit(runId);
    },
    cancellationReason(run: RunRecord): string | undefined {
      const decision = database
        .prepare(
          `SELECT json_extract(record, '$.data.phase') AS phase,
                json_extract(record, '$.history.cancellationReason') AS reason
           FROM run_events WHERE run_id = ? AND json_extract(record, '$.type') = 'phase'
            AND json_extract(record, '$.data.phase') IN ('cancelling', 'preparing')
          ORDER BY sequence DESC LIMIT 1`,
        )
        .get(run.runId);
      if (decision?.phase === "cancelling")
        return typeof decision.reason === "string"
          ? decision.reason
          : "Run cancelled";
      if (
        run.phase === "cancelling" ||
        run.interruption?.phase === "cancelling"
      )
        return "Run cancelled";
    },
    recordFact(runId: string, event: BoundaryEntry | AgentReceiptEntry) {
      transaction(database, () => {
        const run = unfinishedRun(runId);
        const step = run.workflow?.current;
        const attempt =
          step === undefined ? undefined : stepAttempt(runId, step);
        const history = attempt === undefined ? undefined : { attempt };
        const at = new Date().toISOString();
        const historyId = append(run, event, at, history);
        if (event.type === "agent-receipt") {
          const { executionId, facts } = event.data;
          const saved = database
            .prepare("SELECT agent FROM executions WHERE execution_id=?")
            .get(executionId)?.agent;
          const total = addReceipt(
            saved ? JSON.parse(String(saved)) : undefined,
            facts,
          );
          database
            .prepare("UPDATE executions SET agent=? WHERE execution_id=?")
            .run(JSON.stringify(total), executionId);
          saveProjection(run, event, at, historyId);
        }
      });
      changes.emit(runId);
    },
    createExecution(
      runId: string,
      invocation: Pick<ExecutionRecord, "kind" | "input" | "metadata">,
      paths?: InputResources,
    ) {
      const executionRecord = transaction(database, () => {
        const run = unfinishedRun(runId);
        const execution = executions.prepareCreation(run, invocation);
        const name = run.workflow?.current;
        const attempt =
          name === undefined ? undefined : stepAttempt(runId, name);
        const material: HistoryMaterial = {
          createdExecution: execution,
          ...(name && { retainStepInput: true }),
          ...(run.entryKind !== "workflow" && {
            entryExecutionId: execution.executionId,
          }),
          ...(paths && { inputResources: paths }),
        };
        const event = {
          type: "execution",
          data: { executionId: execution.executionId, action: "created" },
        } as const;
        const historyId = append(
          run,
          event,
          execution.createdAt,
          attempt === undefined ? undefined : { attempt },
          material,
        );
        executions.insert(execution);
        saveProjection(run, event, execution.createdAt, historyId, material);
        return execution;
      });
      changes.emit(runId);
      return executionRecord;
    },
    completeExecution(
      runId: string,
      executionId: string,
      completion: ExecutionResult,
    ) {
      const completed = transaction(database, () => {
        const run = unfinishedRun(runId);
        const saved = database
          .prepare("SELECT agent FROM executions WHERE execution_id=?")
          .get(executionId)?.agent;
        if (saved)
          completion = { ...completion, agent: JSON.parse(String(saved)) };
        const { existing, record: execution } = executions.prepareCompletion(
          executionId,
          completion,
        );
        if (execution.runId !== runId)
          throw new Error("Execution belongs to another Run");
        const detail = executionLink(run.runId, executionId);
        for (const [index, call] of (execution.toolCalls ?? []).entries()) {
          if (
            call.status === "interrupted" &&
            existing.toolCalls?.[index]?.status === "running"
          )
            append(
              run,
              { type: "tool-call", data: { executionId, call } },
              call.endedAt,
              detail,
            );
        }
        const event = {
          type: "execution",
          data: { executionId, action: "completed" },
        } as const;
        const at = execution.completion.completedAt;
        const historyId = append(run, event, at, detail, {
          completion: execution.completion,
        });
        executions.finish(execution);
        saveProjection(run, event, at, historyId, {
          completion: execution.completion,
        });
        return execution;
      });
      changes.emit(runId);
      return completed;
    },
    recordToolCall(executionId: string, call: AgentToolCall) {
      const runId = transaction(database, () => {
        const execution = executions.get(executionId);
        if (!execution) throw new Error("Tool call requires a Run execution");
        const run = unfinishedRun(execution.runId);
        const event = {
          type: "tool-call",
          data: { executionId, call },
        } as const;
        const id = append(
          run,
          event,
          call.status === "running" ? call.startedAt : call.endedAt,
          executionLink(execution.runId, executionId),
        );
        executions.recordToolCall(execution, call);
        if (call.status === "running")
          recordStateChange(database, run, run, id, event);
        return execution.runId;
      });
      changes.emit(runId);
    },
    restart(
      runId: string,
      owner: RuntimeOwner,
      reasoningEffort?: RunRecord["reasoningEffort"],
      executionSettings?: RunRecord["executionSettings"],
    ) {
      const record = transaction(database, () => {
        const run = queries.require(runId);
        const { workflow } = run;
        const paused = run.phase === "paused";
        const waiting = waitingQuestion(run);
        const answered = waiting?.answer && run.phase === "running";
        const reason = resumeReason(run);
        if (!reason || reason === "interruption")
          throw new Error("This Run has no failed Workflow Step to continue");
        const from = paused
          ? (workflow?.next ?? undefined)
          : (workflow?.current ?? workflow?.lastStep);
        const attempt =
          from === undefined ? undefined : stepAttempt(runId, from);
        const at = new Date().toISOString();
        const material = {
          owner,
          ...(waiting?.answer && { continuedQuestion: true }),
          ...(reasoningEffort && { reasoningEffort }),
          ...(executionSettings && { executionSettings }),
        };
        const event = {
          type: "phase",
          data: { phase: waiting ? "running" : "preparing" },
        } as const;
        const historyId = append(
          run,
          event,
          at,
          workflow?.next && !answered
            ? {
                continuation: {
                  reason: paused
                    ? "pause"
                    : run.interruption
                      ? "interruption"
                      : "failure",
                  ...(from !== undefined && {
                    from: {
                      name: from,
                      ...(attempt !== undefined && { attempt }),
                    },
                  }),
                  target: workflow.next,
                },
              }
            : undefined,
          material,
        );
        database
          .prepare("UPDATE runs SET process_tracking='{}' WHERE run_id=?")
          .run(runId);
        return saveProjection(run, event, at, historyId, material);
      });
      changes.emit(runId);
      return record;
    },
    create(record: RunRecord, requestId?: string, checkSharedWorkDir = false) {
      const created = transaction(database, () => {
        if (requestId !== undefined) checkRequest(requestId);
        const { runId, loom, workDir } = record;
        database
          .prepare(
            "INSERT INTO runs (run_id, loom_id, phase, record, process_tracking) VALUES (?, ?, ?, ?, '{}')",
          )
          .run(
            runId,
            loom.name,
            record.phase,
            JSON.stringify({ ...record, input: null, questions: [] }),
          );
        if (requestId !== undefined)
          database
            .prepare("INSERT INTO run_receipts(request_id,run_id) VALUES (?,?)")
            .run(requestId, runId);
        append(record, { type: "created", data: record }, record.createdAt);
        for (const question of record.questions) saveQuestion(runId, question);
        const scope = loomDataKey(loom);
        database
          .prepare(
            "INSERT OR IGNORE INTO run_directories (work_dir, scope, loom_id) VALUES (?, ?, ?)",
          )
          .run(workDir, scope, loom.name);
        if (checkSharedWorkDir) {
          const looms = database
            .prepare(
              "SELECT DISTINCT loom_id FROM run_directories WHERE work_dir=? AND scope<>? ORDER BY loom_id",
            )
            .all(workDir, scope)
            .map((row) => String(row.loom_id));
          if (looms.length)
            return writeUpdate(record, {
              type: "shared-work-dir",
              data: { path: workDir, looms },
            });
        }
        return record;
      });
      changes.emit(record.runId);
      return created;
    },
    question(runId: string, question: Question) {
      return update(
        runId,
        { type: "question", data: question },
        undefined,
        questionLink(runId, question),
      );
    },
    storage(
      runId: string,
      executionId: string,
      file: RunRecord["files"][number],
    ) {
      return update(
        runId,
        { type: "storage", data: file },
        undefined,
        executionLink(runId, executionId),
      );
    },
    answer(
      runId: string,
      data: Extract<RunEventInput, { type: "answer" }>["data"],
    ) {
      transaction(database, () => {
        const run = forUpdate(runId);
        const { questionId, result, answer } = data;
        const found = queries.findQuestion(questionId);
        const current = found?.runId === runId ? found.question : undefined;
        if (
          run.phase !== "running" ||
          !current ||
          (current.status !== "pending" && current.status !== "deferred")
        )
          throw new Error(`No pending question '${questionId}'`);
        if (
          result.status === "pending" &&
          result.question.questionId !== questionId
        )
          throw new Error(
            "Submission result does not match the pending question",
          );
        if (
          (result.status === "accepted") !== (data.accepted !== undefined) ||
          (data.accepted && data.accepted.status !== answer.status)
        )
          throw new Error(
            "Submission result does not match the accepted answer",
          );
        const at = new Date().toISOString();
        const { draft: _draft, ...accepted } = current;
        const question: Question =
          result.status === "pending"
            ? { ...current, ...result.question, updatedAt: at }
            : {
                ...accepted,
                issues: [],
                updatedAt: at,
                ...(data.accepted && { answer: data.accepted }),
                status:
                  typeof answer === "object" && answer.status === "skipped"
                    ? "skipped"
                    : "answered",
              };
        const link = questionLink(runId, current);
        const event = { type: "question", data: question } as const;
        const historyId = append(run, event, at, link);
        saveProjection(run, event, at, historyId);
        append(run, { type: "answer", data }, at, link);
      });
      changes.emit(runId);
    },
    acceptedSubmission(runId: string, questionId: string) {
      const row = database
        .prepare(`SELECT json_extract(record, '$.data.answer') AS answer
        FROM run_events WHERE run_id=? AND json_extract(record,'$.type')='answer'
          AND json_extract(record,'$.data.questionId')=? AND json_extract(record,'$.data.result.status')='accepted'
        ORDER BY sequence DESC LIMIT 1`)
        .get(runId, questionId);
      if (row)
        return JSON.parse(String(row.answer)) as Extract<
          RunEventInput,
          { type: "answer" }
        >["data"]["answer"];
    },
    upgradePauses(upgradeId: string) {
      return database
        .prepare(`SELECT run_id FROM runs WHERE phase IN ('pausing','paused')
        AND json_extract(record,'$.pause.type')='upgrade'
        AND json_extract(record,'$.pause.upgradeId')=? ORDER BY position`)
        .all(upgradeId)
        .map((row) => String(row.run_id));
    },
    answeredWaits() {
      return database
        .prepare(`SELECT r.run_id FROM runs r JOIN run_questions q
        ON q.question_id=json_extract(r.record,'$.workflow.waitingFor')
        WHERE r.phase='running' AND json_type(q.record,'$.answer')='object'`)
        .all()
        .map((row) => String(row.run_id));
    },
    subscribe(runId: string, listener: () => void) {
      changes.on(runId, listener);
      return () => {
        changes.off(runId, listener);
      };
    },
    ...runtimeOwnership(database, () => {
      const rows = database
        .prepare(
          `SELECT record FROM runs WHERE phase NOT IN ('finished','paused')
           AND (phase <> 'running' OR json_extract(record,'$.workflow.waitingFor') IS NULL)`,
        )
        .all();
      return rows.map((row) => {
        const run = JSON.parse(row.record as string) as RunRecord;
        if (run.interruption || run.phase === "pausing") return run.runId;
        const interruption = {
          detectedAt: new Date().toISOString(),
          phase: run.phase,
          reason: "Scheduling host exited before finalization",
        };
        const event = { type: "interrupted", data: interruption } as const;
        const historyId = append(run, event, interruption.detectedAt);
        saveProjection(run, event, interruption.detectedAt, historyId);
        return run.runId;
      });
    }),
  };
}

export type RunRecords = ReturnType<typeof runRecords>;
