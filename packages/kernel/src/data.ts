import { join } from "node:path";
import type { KeyValueStorage } from "@intloom/loom-sdk/framework";
import type { ExeQuery, ExeRecord } from "./executions/contracts.ts";
import type { Page } from "./persistence/pagination.ts";
import type { StoreHandle } from "./store/contracts.ts";
import { openDatabase } from "./persistence/database.ts";
import { migrateExeNames } from "./persistence/migrate-exe-names.ts";
import {
  stateUpdatesSchema,
  serverSchema,
  systemSchema,
  historyMaterialsSchema,
  captureHistoryBaselines,
  processTrackingSchema,
} from "./persistence/schema.ts";
import { dataRoot, loomDataKey, type DataOptions } from "./paths.ts";
import type { LoomBinding } from "./installations/contracts.ts";
import { records } from "./executions/records.ts";
import { openBoundStore } from "./store/sqlite.ts";
import { runRecords } from "./runs/records.ts";
import type { RunRecord, RunSummary, RunQuery } from "./runs/contracts.ts";
import { runStateStream } from "./runs/state/stream.ts";
import { getHistoryEntry, listHistory } from "./runs/history/query.ts";
import type { HistoryEntry, HistorySummary } from "./runs/history/view.ts";
import type { RunResultRead } from "./runs/result.ts";
import type { RunOutcomeRead } from "./protocol/response.ts";
import { runOutcome } from "./runs/outcome.ts";
import type {
  SubscribeRunStateOptions,
  RunStateSnapshot,
  RunStateEvent,
} from "./protocol/event.ts";

import { migrateQuestions } from "./persistence/migrate-questions.ts";
import { serverSettings } from "./settings.ts";

export interface KernelData {
  readonly dataDir: string;
  getExe(exeId: string): Promise<ExeRecord | undefined>;
  listExes(options?: ExeQuery): Promise<Page<ExeRecord>>;
  getRun(runId: string): Promise<RunRecord | undefined>;
  getRunResult(runId: string): Promise<RunResultRead>;
  getRunOutcome(runId: string): Promise<RunOutcomeRead>;
  listHistory(runId: string): Promise<readonly HistorySummary[]>;
  getHistoryEntry(historyId: number): Promise<HistoryEntry | undefined>;
  getRunState(runId: string): Promise<RunStateSnapshot>;
  subscribeRunState(
    runId: string,
    options: SubscribeRunStateOptions,
  ): AsyncIterableIterator<RunStateEvent>;
  listRuns(options?: RunQuery): Promise<Page<RunSummary>>;
  close(): Promise<void>;
}

export async function openKernelData(
  options: DataOptions = {},
): Promise<KernelData> {
  return (await openDataResources(options)).data;
}

export async function openDataResources(options: DataOptions = {}) {
  const dataDir = await dataRoot(options);
  const database = await openDatabase(
    join(dataDir, "system.sqlite"),
    systemSchema,
    13,
    (db, version) => {
      if (version < 6)
        throw new Error(`Unsupported database schema version: ${version}`);
      if (version === 6) db.exec(stateUpdatesSchema);
      if (version < 8) {
        db.exec(historyMaterialsSchema);
        db.exec(captureHistoryBaselines);
      }
      if (version < 9) migrateExeNames(db);
      if (version < 11) {
        db.exec(serverSchema);
        migrateQuestions(db);
      }
      if (version < 12) db.exec(processTrackingSchema);
    },
  );
  const executions = records(database, dataDir);
  const runs = runRecords(database, dataDir, executions);
  const closed = new AbortController();
  const stream = runStateStream(database, dataDir, runs, closed.signal);
  const stores = new Map<string, Promise<StoreHandle>>();
  const storedSettings = database.prepare(
    "SELECT settings FROM settings WHERE owner = ?",
  );
  const replaceSettings = database.prepare(
    "INSERT OR REPLACE INTO settings (owner, settings) VALUES (?, ?)",
  );
  let closing: Promise<void> | undefined;

  function ensureOpen() {
    if (closing) throw new Error("Kernel data is closed");
  }

  async function getStore(
    loom: LoomBinding,
    runId?: string,
  ): Promise<KeyValueStorage> {
    ensureOpen();
    const owner = loomDataKey(loom);
    const key = runId ?? owner;
    let opening = stores.get(key);
    if (!opening) {
      opening = openBoundStore(dataDir, owner, runId).catch(
        (error: unknown) => {
          stores.delete(key);
          throw error;
        },
      );
      stores.set(key, opening);
    }
    const { get, set, delete: remove, list } = await opening;
    return { get, set, delete: remove, list };
  }

  const data: KernelData = {
    dataDir,
    async getExe(exeId) {
      ensureOpen();
      return executions.get(exeId);
    },
    async listExes(options) {
      ensureOpen();
      return executions.list(options);
    },
    async getRun(runId) {
      ensureOpen();
      return runs.get(runId);
    },
    async getRunState(runId) {
      ensureOpen();
      return stream.snapshot(runId);
    },
    async getRunResult(runId) {
      ensureOpen();
      const run = runs.get(runId);
      if (!run) return { status: "not-found" };
      return run.result
        ? { status: "ready", result: run.result }
        : { status: "not-ready" };
    },
    async getRunOutcome(runId) {
      ensureOpen();
      const run = runs.get(runId);
      if (!run) return { status: "not-found" };
      const outcome = runOutcome(run);
      return outcome ? { status: "ready", outcome } : { status: "not-ready" };
    },
    async listHistory(runId) {
      ensureOpen();
      return listHistory(database, runId);
    },
    async getHistoryEntry(historyId) {
      ensureOpen();
      return getHistoryEntry(database, historyId);
    },
    subscribeRunState(runId, options) {
      ensureOpen();
      return stream.observe(runId, options);
    },
    async listRuns(options) {
      ensureOpen();
      return runs.list(options);
    },
    close() {
      closing ??= (async () => {
        closed.abort();
        try {
          const opened = await Promise.allSettled(stores.values());
          await Promise.all(
            opened.map((store) =>
              store.status === "fulfilled" ? store.value.close() : undefined,
            ),
          );
        } finally {
          database.close();
        }
      })();
      return closing;
    },
  };
  return {
    data,
    runs,
    settings: serverSettings(
      dataDir,
      (owner) => {
        ensureOpen();
        const row = storedSettings.get(owner);
        return row ? JSON.parse(String(row.settings)) : {};
      },
      (owner, value) => {
        ensureOpen();
        replaceSettings.run(owner, JSON.stringify(value));
      },
    ),
    getStore,
    async closeRunStore(runId: string) {
      const store = stores.get(runId);
      stores.delete(runId);
      if (store) await (await store).close();
    },
  };
}
