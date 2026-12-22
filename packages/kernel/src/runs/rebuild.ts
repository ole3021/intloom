import type { DatabaseSync } from "node:sqlite";
import { addReceipt } from "../executions/usage.ts";
import type { AgentFacts, ExeRecord } from "../executions/contracts.ts";
import { withCompletion, withToolCall } from "../executions/records.ts";
import { transaction } from "../persistence/database.ts";
import type { RunFact, RunRecord } from "./contracts.ts";
import { projectRun, type HistoryMaterial } from "./projection.ts";
import { projectRunState } from "./state/projection.ts";

// Rebuild from History without loading the Loom or calling its callbacks.
export function rebuildRun(database: DatabaseSync, runId: string) {
  return transaction(
    database,
    () => {
      let run: RunRecord | undefined;
      const calls = new Map<string, ExeRecord>();
      const receipts = new Map<string, AgentFacts>();
      const rows = database
        .prepare(
          `SELECT sequence,record,material FROM run_events WHERE run_id=? ORDER BY sequence`,
        )
        .iterate(runId);
      for (const row of rows) {
        const fact = JSON.parse(row.record as string) as RunFact & {
          at: string;
        };
        if (fact.type === "agent-receipt")
          receipts.set(
            fact.data.exeId,
            addReceipt(receipts.get(fact.data.exeId), fact.data.facts),
          );
        const material: HistoryMaterial =
          row.material === null ? {} : JSON.parse(row.material as string);
        if (fact.type === "created") run = fact.data;
        if (!run) throw new Error("History is missing its Run creation");
        run = projectRun(run, fact, fact.at, material, Number(row.sequence));
        if (fact.type === "exe" || fact.type === "tool-call") {
          const id = fact.data.exeId;
          const existing = calls.get(id);
          if (fact.type === "tool-call" && existing)
            calls.set(id, withToolCall(existing, fact.data.call));
          else if (material.createdExe) calls.set(id, material.createdExe);
          else if (material.completion && existing)
            calls.set(id, withCompletion(existing, material.completion));
          else throw new Error("History is missing execution material");
        }
      }
      if (!run) throw new Error(`Run does not exist: ${runId}`);
      const executions = [...calls.values()];
      const state = projectRunState(
        run,
        executions.map((exe) => {
          const agent = receipts.get(exe.exeId) ?? exe.completion?.agent;
          return {
            exeId: exe.exeId,
            kind: exe.kind,
            ...(exe.stepPath && { stepPath: exe.stepPath }),
            createdAt: exe.createdAt,
            ...(exe.completion && {
              completedAt: exe.completion.completedAt,
              result: exe.completion.result,
            }),
            ...(agent?.usage && { usage: agent.usage }),
            ...(agent?.metrics && { metrics: agent.metrics }),
            ...(exe.toolCalls?.length && { toolCalls: exe.toolCalls.length }),
          };
        }),
      );
      return { run, exes: executions, state };
    },
    "read",
  );
}
