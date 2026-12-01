import { join } from "node:path";
import {
  loomIdSchema,
  type KeyValueStorage,
  type PackageIdentity,
} from "@intloom/loom-sdk";
import type {
  Installation,
  InstallationInput,
} from "./installations/contracts.ts";
import type {
  CompleteExecution,
  CreateExecution,
  ExecutionEvent,
  ExecutionQuery,
  ExecutionRecord,
} from "./executions/contracts.ts";
import type { Page, PageOptions } from "./persistence/pagination.ts";
import type { StoreHandle } from "./store/contracts.ts";
import { openDatabase } from "./persistence/database.ts";
import {
  stateUpdatesSchema,
  systemSchema,
  journalMaterialsSchema,
  captureJournalBaselines,
} from "./persistence/schema.ts";
import { installations } from "./installations/catalog.ts";
import { dataRoot, loomDataKey, type DataOptions } from "./paths.ts";
import type { LoomBinding } from "./installations/contracts.ts";
import { records } from "./executions/records.ts";
import { openBoundStore } from "./store/sqlite.ts";
import { runRecords } from "./runs/records.ts";
import type {
  RunRecord,
  RunSummary,
  RunQuery,
  RunEvent,
} from "./runs/contracts.ts";
import { runStateStream } from "./runs/state-stream.ts";
import { getRunJournal, listRunJournal } from "./runs/journal.ts";
import type {
  RunJournalDetail,
  RunJournalQuery,
  RunJournalSummary,
} from "./runs/journal-view.ts";
import type { RunResultRead } from "./runs/result.ts";
import type {
  ObserveRunStateOptions,
  RunStateSnapshot,
  RunStateUpdate,
} from "./runs/state-view.ts";

export interface KernelData {
  readonly dataDir: string;
  registerInstallation(input: InstallationInput): Promise<Installation>;
  getInstallation(identity: PackageIdentity): Promise<Installation | undefined>;
  getStore(loomId?: string): Promise<KeyValueStorage>;
  createExecution(input: CreateExecution): Promise<ExecutionRecord>;
  completeExecution(
    executionId: string,
    completion: CompleteExecution,
  ): Promise<ExecutionRecord>;
  getExecution(executionId: string): Promise<ExecutionRecord | undefined>;
  listExecutions(options?: ExecutionQuery): Promise<Page<ExecutionRecord>>;
  listEvents(
    executionId: string,
    options?: PageOptions,
  ): Promise<Page<ExecutionEvent>>;
  getRun(runId: string): Promise<RunRecord | undefined>;
  getRunResult(runId: string): Promise<RunResultRead>;
  listRunJournal(
    runId: string,
    options?: RunJournalQuery,
  ): Promise<Page<RunJournalSummary>>;
  getRunJournal(journalId: number): Promise<RunJournalDetail | undefined>;
  getRunState(runId: string): Promise<RunStateSnapshot>;
  observeRunState(
    runId: string,
    options: ObserveRunStateOptions,
  ): AsyncIterableIterator<RunStateUpdate>;
  listRuns(options?: RunQuery): Promise<Page<RunSummary>>;
  listRunEvents(runId: string, options?: PageOptions): Promise<Page<RunEvent>>;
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
    8,
    (db, version) => {
      if (version !== 6 && version !== 7)
        throw new Error(`Unsupported database schema version: ${version}`);
      if (version === 6) db.exec(stateUpdatesSchema);
      db.exec(journalMaterialsSchema);
      db.exec(captureJournalBaselines);
    },
  );
  const packages = installations(database, dataDir);
  const executions = records(database, dataDir);
  const runs = runRecords(database, dataDir, executions);
  const closed = new AbortController();
  const stream = runStateStream(database, dataDir, runs, closed.signal);
  const stores = new Map<string | undefined, Promise<StoreHandle>>();
  const pending = new Set<Promise<unknown>>();
  let closing: Promise<void> | undefined;

  function ensureOpen() {
    if (closing) throw new Error("Kernel data is closed");
  }

  async function operation<T>(work: () => Promise<T>): Promise<T> {
    ensureOpen();
    const promise = work();
    pending.add(promise);
    try {
      return await promise;
    } finally {
      pending.delete(promise);
    }
  }

  function getStore(owner: string | undefined): Promise<KeyValueStorage> {
    return operation(async () => {
      let opening = stores.get(owner);
      if (!opening) {
        opening = openBoundStore(dataDir, owner).catch((error: unknown) => {
          stores.delete(owner);
          throw error;
        });
        stores.set(owner, opening);
      }
      const { get, set, delete: remove, list } = await opening;
      return { get, set, delete: remove, list };
    });
  }

  const data: KernelData = {
    dataDir,
    registerInstallation(input) {
      return operation(() => packages.register(input));
    },
    async getInstallation(identity) {
      ensureOpen();
      return packages.get(identity);
    },
    getStore(loomId) {
      return getStore(loomIdSchema.optional().parse(loomId));
    },
    async createExecution(input) {
      ensureOpen();
      return runs.createExecution(input, undefined, false);
    },
    async completeExecution(executionId, completion) {
      ensureOpen();
      return runs.completeExecution(undefined, executionId, completion, true);
    },
    async getExecution(executionId) {
      ensureOpen();
      return executions.get(executionId);
    },
    async listExecutions(options) {
      ensureOpen();
      return executions.list(options);
    },
    async listEvents(executionId, options) {
      ensureOpen();
      return executions.events(executionId, options);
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
    async listRunJournal(runId, options) {
      ensureOpen();
      return listRunJournal(database, dataDir, runId, options);
    },
    async getRunJournal(journalId) {
      ensureOpen();
      return getRunJournal(database, journalId);
    },
    observeRunState(runId, options) {
      ensureOpen();
      return stream.observe(runId, options);
    },
    async listRuns(options) {
      ensureOpen();
      return runs.list(options);
    },
    async listRunEvents(runId, options) {
      ensureOpen();
      return runs.events(runId, options);
    },
    close() {
      closing ??= (async () => {
        closed.abort();
        await Promise.allSettled(pending);
        try {
          await Promise.all(
            [...stores.values()].map(async (store) => (await store).close()),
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
    recordToolCall: runs.recordToolCall,
    getLoomStore: (loom: LoomBinding) => getStore(loomDataKey(loom)),
  };
}
