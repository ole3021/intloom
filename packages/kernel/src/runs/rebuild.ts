import type { DatabaseSync } from "node:sqlite";
import type { AgentFacts, ExecutionRecord } from "../executions/contracts.ts";
import { withCompletion, withToolCall } from "../executions/records.ts";
import { transaction } from "../persistence/database.ts";
import type { RunFact, RunRecord } from "./contracts.ts";
import { projectRun, type JournalMaterial } from "./projection.ts";
import { projectRunState } from "./state.ts";

// Reads only the Journal and immutable migration material. Never invokes Loom code.
export function rebuildRun(database: DatabaseSync, runId: string) {
  return transaction(
    database,
    () => {
      const baseline = database
        .prepare("SELECT * FROM run_journal_baselines WHERE run_id=?")
        .get(runId);
      let run: RunRecord | undefined;
      const calls = new Map<string, ExecutionRecord>();
      const receipts = new Map<string, AgentFacts>();
      if (baseline) {
        run = JSON.parse(baseline.record as string) as RunRecord;
        for (const exe of JSON.parse(
          baseline.executions as string,
        ) as ExecutionRecord[])
          calls.set(exe.executionId, exe);
      }
      const rows = database
        .prepare(`SELECT sequence,record,material FROM run_events WHERE run_id=? AND
      (sequence>? OR json_extract(record,'$.type')='agent-receipt') ORDER BY sequence`)
        .iterate(runId, baseline?.through_sequence ?? 0);
      for (const row of rows) {
        const fact = JSON.parse(row.record as string) as RunFact & {
          at: string;
        };
        if (fact.type === "agent-receipt")
          receipts.set(fact.data.executionId, fact.data.facts);
        if (
          baseline &&
          Number(row.sequence) <= Number(baseline.through_sequence)
        )
          continue;
        const material: JournalMaterial =
          row.material === null ? {} : JSON.parse(row.material as string);
        if (fact.type === "created") run = fact.data;
        if (!run)
          throw new Error("Journal is missing its Run creation or baseline");
        run = projectRun(run, fact, fact.at, material);
        if (fact.type === "execution" || fact.type === "tool-call") {
          const id = fact.data.executionId;
          const existing = calls.get(id);
          if (fact.type === "tool-call" && existing)
            calls.set(id, withToolCall(existing, fact.data.call));
          else if (material.createdExecution)
            calls.set(id, material.createdExecution);
          else if (material.completion && existing)
            calls.set(id, withCompletion(existing, material.completion));
          else throw new Error("Journal is missing execution material");
        }
      }
      if (!run) throw new Error(`Run does not exist: ${runId}`);
      const executions = [...calls.values()];
      const state = projectRunState(
        run,
        executions.map((exe) => {
          const usage = (receipts.get(exe.executionId) ?? exe.completion?.agent)
            ?.usage;
          return {
            executionId: exe.executionId,
            kind: exe.kind,
            createdAt: exe.createdAt,
            ...(exe.completion && {
              completedAt: exe.completion.completedAt,
              result: exe.completion.result,
            }),
            ...(usage && { usage }),
          };
        }),
      );
      return { run, executions, state };
    },
    "read",
  );
}
