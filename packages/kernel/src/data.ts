import { createProviderStore } from "./providers/store.ts";
import { setImmediate } from "node:timers/promises";
import type { KeyValueStorage } from "@intloom/loom-sdk/framework";
import type { ExeQuery, ExeRecord } from "./executions/contracts.ts";
import type { Page } from "./persistence/pagination.ts";
import type { StoreHandle } from "./store/contracts.ts";
import { realpath } from "node:fs/promises";
import type { DatabaseSync } from "node:sqlite";
import {
  openSystemDatabase,
  readSystemDatabase,
} from "./persistence/system.ts";
import { runQueries } from "./runs/queries.ts";
import {
  dataRoot,
  loomDataKey,
  dataDirectory,
  type DataOptions,
} from "./paths.ts";
import type { LoomBinding } from "./installations/contracts.ts";
import { records } from "./executions/records.ts";
import { openBoundStore } from "./store/sqlite.ts";
import { storeGenerations } from "./store/migrations.ts";
import { installationCatalog } from "./installations/catalog.ts";
import { runRecords, type RunRecords } from "./runs/records.ts";
import type { RunRecord, RunPage, RunQuery } from "./runs/contracts.ts";
import { runStateStream } from "./runs/state/stream.ts";
import {
  getHistoryEntry,
  historyPage,
  listHistory,
} from "./runs/history/query.ts";
import type {
  HistoryEntry,
  HistorySummary,
  HistoryPageOptions,
} from "./runs/history/view.ts";
import type { RunResultRead } from "./runs/result.ts";
import type { RunOutcomeRead } from "./protocol/response.ts";
import { runOutcome } from "./runs/outcome.ts";
import type {
  SubscribeRunStateOptions,
  RunStateSnapshot,
  RunStateEvent,
} from "./protocol/event.ts";

import { serverSettings } from "./settings.ts";

export interface KernelData {
  readonly dataDir: string;
  getExe(exeId: string): Promise<ExeRecord | undefined>;
  listExes(options?: ExeQuery): Promise<Page<ExeRecord>>;
  getRun(runId: string): Promise<RunRecord | undefined>;
  getRunResult(runId: string): Promise<RunResultRead>;
  getRunOutcome(runId: string): Promise<RunOutcomeRead>;
  historyPage(
    runId: string,
    options?: HistoryPageOptions,
  ): Promise<Page<HistorySummary>>;
  listHistory(runId: string): Promise<readonly HistorySummary[]>;
  getHistoryEntry(historyId: number): Promise<HistoryEntry | undefined>;
  getRunState(runId: string): Promise<RunStateSnapshot>;
  subscribeRunState(
    runId: string,
    options: SubscribeRunStateOptions,
  ): AsyncIterableIterator<RunStateEvent>;
  listRuns(options?: RunQuery): Promise<RunPage>;
  close(): Promise<void>;
}

export async function openKernelData(
  options: DataOptions = {},
): Promise<KernelData> {
  const dataDir = await realpath(dataDirectory(options));
  const database = await readSystemDatabase(dataDir);
  return readData(
    database,
    dataDir,
    records(database, dataDir),
    runQueries(database, dataDir),
  ).data;
}

function readData(
  database: DatabaseSync,
  dataDir: string,
  executions: ReturnType<typeof records>,
  runs: Pick<RunRecords, "require" | "get" | "scan"> &
    Partial<Pick<RunRecords, "subscribe">>,
  closeStores?: () => Promise<void>,
) {
  const closed = new AbortController();
  const stream = runStateStream(database, dataDir, runs, closed.signal);
  let closing: Promise<void> | undefined;

  function ensureOpen() {
    if (closing) throw new Error("Kernel data is closed");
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
    async historyPage(runId, options) {
      ensureOpen();
      return historyPage(database, dataDir, runId, options);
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
      const scan = runs.scan(options);
      while (true) {
        ensureOpen();
        const result = scan.next();
        if (result.done) return result.value;
        await setImmediate();
      }
    },
    close() {
      closing ??= (async () => {
        closed.abort();
        try {
          await closeStores?.();
        } finally {
          database.close();
        }
      })();
      return closing;
    },
  };
  return { data, ensureOpen };
}

export async function openDataResources(options: DataOptions = {}) {
  const dataDir = await dataRoot(options);
  const database = await openSystemDatabase(dataDir);
  const executions = records(database, dataDir);
  const runs = runRecords(database, dataDir, executions);
  const stores = new Map<string, Promise<StoreHandle>>();
  const storedSettings = database.prepare(
    "SELECT settings FROM settings WHERE owner = ?",
  );
  const retireSettings = database.prepare(
    "DELETE FROM settings WHERE owner = ?",
  );
  const { data, ensureOpen } = readData(
    database,
    dataDir,
    executions,
    runs,
    async () => {
      const opened = await Promise.allSettled(stores.values());
      await Promise.all(
        opened.map((store) =>
          store.status === "fulfilled" ? store.value.close() : undefined,
        ),
      );
    },
  );

  async function closeStore(key: string) {
    const store = stores.get(key);
    stores.delete(key);
    if (store) await (await store).close();
  }
  const generations = storeGenerations(database, dataDir, runs, closeStore);
  const catalog = installationCatalog(database, dataDir, generations);
  async function getStore(
    loom: LoomBinding,
    runId?: string,
  ): Promise<KeyValueStorage> {
    ensureOpen();
    const owner = loomDataKey(loom);
    const key = runId ?? owner;
    let opening = stores.get(key);
    if (!opening) {
      opening = openBoundStore(
        dataDir,
        owner,
        runId,
        runId ? undefined : generations.current(owner).generation,
      ).catch((error: unknown) => {
        stores.delete(key);
        throw error;
      });
      stores.set(key, opening);
    }
    const { get, set, delete: remove, list } = await opening;
    return { get, set, delete: remove, list };
  }

  const providers = createProviderStore(dataDir);
  return {
    data,
    runs,
    providers,
    settings: serverSettings(
      dataDir,
      providers,
      ensureOpen,
      (owner) => {
        const row = storedSettings.get(owner);
        return row ? JSON.parse(String(row.settings)) : undefined;
      },
      (owner) => {
        retireSettings.run(owner);
      },
    ),
    getStore,
    catalog,
    generations,
    closeRunStore: closeStore,
  };
}
