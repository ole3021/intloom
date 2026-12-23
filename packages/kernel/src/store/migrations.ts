import { randomUUID } from "node:crypto";
import { rm, stat } from "node:fs/promises";
import { dirname } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { compare } from "semver";
import { z } from "zod";
import type {
  CompiledExport,
  KeyValueStorage,
} from "@intloom/loom-sdk/framework";
import { LoomError, fromErrorData } from "../errors.ts";
import { executionResultSchema } from "../executions/contracts.ts";
import { handleStoreRequest } from "../executions/process/host.ts";
import { launchExecution } from "../executions/process/launch.ts";
import type { BoundLoom } from "../installations/compiled.ts";
import type { LoomBinding, StoreStatus } from "../installations/contracts.ts";
import { loomDataKey, sharedStorePath } from "../paths.ts";
import { transaction } from "../persistence/database.ts";
import type { RunRecords } from "../runs/records.ts";
import { openBoundStore } from "./sqlite.ts";

async function migrate(
  reference: CompiledExport,
  store: KeyValueStorage,
  nodePath: string,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  let validating = false;
  let validated = false;
  let failure: Error | undefined;
  const worker = await launchExecution({
    nodePath,
    workDir: dirname(reference.module),
    env: {},
    async handle(operation, data) {
      if (operation === "ready") return { mode: "migration", reference };
      if (operation === "done") {
        if (
          validating &&
          z.strictObject({ validated: z.literal(true) }).safeParse(data).success
        )
          validated = true;
        else {
          const { result } = executionResultSchema.parse(data);
          if (result.status !== "succeeded")
            failure = fromErrorData(result.error);
        }
        return;
      }
      if (operation === "store.validate") {
        validating = true;
        return;
      }
      if (validating && operation !== "store.get" && operation !== "store.list")
        throw new LoomError(
          "validation",
          "Migration validation can only read the staged Store",
        );
      return handleStoreRequest(operation, data, store);
    },
  });
  const abort = () => worker.cancel("Migration cancelled", 0);
  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once: true });
  const exit = await worker.done.finally(() =>
    signal.removeEventListener("abort", abort),
  );
  if (failure) throw failure;
  if (!validated || exit.error)
    throw new Error("Migration did not finish", { cause: exit.error });
}

export function storeGenerations(
  database: DatabaseSync,
  root: string,
  runs: RunRecords,
  closeStore: (scope: string) => Promise<void>,
) {
  const latest = database.prepare(
    "SELECT generation, applied FROM store_generations WHERE scope = ? ORDER BY position DESC LIMIT 1",
  );
  function current(scope: string) {
    const row = latest.get(scope);
    return {
      generation: row?.generation as string | undefined,
      applied: row ? (JSON.parse(String(row.applied)) as string[]) : [],
    };
  }
  function status(scope: string, nodes: readonly string[]): StoreStatus {
    const { applied } = current(scope);
    const declared = [...nodes].sort(compare);
    return {
      status: applied.some((version, index) => declared[index] !== version)
        ? "incompatible"
        : applied.length < declared.length
          ? "migration-required"
          : "ready",
      applied,
      declared,
    };
  }
  const insertGeneration = database.prepare(`
    INSERT INTO store_generations(scope,generation,applied,build_id,activated_at)
    VALUES(?,?,?,?,?)`);
  function record(
    scope: string,
    generation: string,
    store: StoreStatus,
    bound: BoundLoom,
  ) {
    insertGeneration.run(
      scope,
      generation,
      JSON.stringify(store.declared),
      bound.manifest.artifact.buildId,
      new Date().toISOString(),
    );
  }
  const migrating = new Set<string>();
  function check(loom: LoomBinding, bound: BoundLoom) {
    const scope = loomDataKey(loom);
    if (migrating.has(scope))
      throw new LoomError("load", "Shared Store migration in progress", {
        details: { reason: "migration-in-progress", name: loom.name },
      });
    const store = status(scope, Object.keys(bound.migrations));
    if (store.status !== "ready")
      throw new LoomError(
        "load",
        store.status === "incompatible"
          ? "This Loom cannot use the current shared Store"
          : "This Loom requires a shared Store migration",
        {
          details: {
            name: loom.name,
            version: loom.version,
            reason: store.status,
            ...store,
          },
          info:
            store.status === "incompatible"
              ? "Select a version that includes all applied migrations."
              : "Migrate the shared Store before starting this version.",
        },
      );
  }

  // Only the transaction makes a new file reachable. Earlier generations remain backups.
  async function activate(
    loom: LoomBinding,
    bound: BoundLoom,
    nodePath: string,
    signal: AbortSignal,
    commit: () => void,
  ) {
    const scope = loomDataKey(loom);
    const store = status(scope, Object.keys(bound.migrations));
    if (store.status !== "migration-required") {
      check(loom, bound);
      signal.throwIfAborted();
      transaction(database, commit);
      return store;
    }
    const { open, resumable } = runs.migrationBlockers(loom.name, scope);
    if (open.length || resumable.length)
      throw new LoomError(
        "load",
        "Shared Store migration is blocked by earlier Runs",
        {
          details: {
            reason: "migration-blocked",
            name: loom.name,
            open,
            resumable,
          },
          info: "Finish or cancel open Runs. Resume failed Workflows or explicitly give up their continuation.",
        },
      );
    const generation = randomUUID();
    const source = sharedStorePath(root, scope, current(scope).generation);
    const target = sharedStorePath(root, scope, generation);
    migrating.add(scope);
    let version: string | undefined;
    try {
      await closeStore(scope);
      const exists = await stat(source).catch((error) => {
        if (
          (error as NodeJS.ErrnoException).code !== "ENOENT" ||
          store.applied.length
        )
          throw error;
      });
      if (exists) {
        const { DatabaseSync, backup } = await import("node:sqlite");
        const previous = new DatabaseSync(source, { readOnly: true });
        try {
          await backup(previous, target);
        } finally {
          previous.close();
        }
      }
      const staged = await openBoundStore(root, scope, undefined, generation);
      try {
        // A fresh installation starts with the current empty Store.
        if (exists)
          for (version of store.declared.slice(store.applied.length)) {
            const reference = bound.migrations[version];
            if (!reference) throw new Error("Missing migration");
            await migrate(reference, staged, nodePath, signal);
          }
      } finally {
        await staged.close();
      }
      signal.throwIfAborted();
      transaction(database, () => {
        record(scope, generation, store, bound);
        commit();
      });
      return { ...store, status: "ready" as const, applied: store.declared };
    } catch (cause) {
      await rm(target, { force: true });
      throw new LoomError(
        "load",
        `Shared Store migration failed${version ? ` at ${version}` : ""}`,
        {
          cause,
          details: {
            reason: "migration-failed",
            name: loom.name,
            ...(version && { version }),
          },
          info: "The previous installation and shared Store are still active.",
        },
      );
    } finally {
      migrating.delete(scope);
    }
  }
  async function inspect(
    loom: LoomBinding,
    bound: BoundLoom,
    mode: "preview" | "initialize",
  ) {
    const scope = loomDataKey(loom);
    const store = status(scope, Object.keys(bound.migrations));
    if (
      !("projectDir" in loom && loom.projectDir) ||
      store.status !== "migration-required" ||
      store.applied.length
    )
      return store;
    try {
      await stat(sharedStorePath(root, scope));
      return store;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    // A clone has no data to migrate. Preview must leave its first choice of build open.
    if (mode === "initialize") {
      const generation = randomUUID();
      const empty = await openBoundStore(root, scope, undefined, generation);
      await empty.close();
      record(scope, generation, store, bound);
    }
    return { ...store, status: "ready" as const };
  }
  return { current, status, check, activate, inspect };
}
