import type { DatabaseSync } from "node:sqlite";
import type { LoomBinding } from "../installations/contracts.ts";
import { loomDataKey, systemDatabase } from "../paths.ts";
import { openDatabase } from "./database.ts";
import { migrateExeNames } from "./migrate-exe-names.ts";
import { requireUnowned } from "./ownership.ts";
import { migrateQuestions } from "./migrate-questions.ts";
import {
  captureHistoryBaselines,
  continuationSchema,
  historyMaterialsSchema,
  processTrackingSchema,
  runIndexSchema,
  serverSchema,
  stateUpdatesSchema,
  systemSchema,
  systemVersion,
  minimumSystemVersion,
} from "./schema.ts";

export { systemVersion };

function upgrade(db: DatabaseSync, version: number) {
  if (version < minimumSystemVersion)
    throw new Error(`Unsupported database schema version: ${version}`);
  requireUnowned(db);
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
  if (version < 14) {
    db.exec(runIndexSchema);
    const remember = db.prepare(
      "INSERT OR IGNORE INTO run_directories (work_dir, scope, loom_id) VALUES (?, ?, ?)",
    );
    for (const row of db
      .prepare(
        "SELECT json_extract(record,'$.workDir') AS work_dir, json_extract(record,'$.loom') AS loom FROM runs",
      )
      .iterate()) {
      const loom = JSON.parse(String(row.loom)) as LoomBinding;
      remember.run(String(row.work_dir), loomDataKey(loom), loom.name);
    }
    db.exec(`
      INSERT INTO run_questions (question_id,run_id,record)
      SELECT json_extract(q.value,'$.questionId'),r.run_id,q.value
      FROM runs r, json_each(r.record,'$.questions') q ORDER BY r.position,q.key;
      UPDATE runs SET record=json_set(record,'$.questions',json('[]'))
        WHERE json_array_length(record,'$.questions') > 0;
    `);
  }
  if (version < 15) db.exec(continuationSchema);
}

export function openSystemDatabase(dataDir: string) {
  return openDatabase(
    systemDatabase(dataDir),
    systemSchema,
    systemVersion,
    upgrade,
  );
}

export async function readSystemDatabase(dataDir: string) {
  const { DatabaseSync } = await import("node:sqlite");
  const database = new DatabaseSync(systemDatabase(dataDir), {
    readOnly: true,
  });
  try {
    database.exec("PRAGMA busy_timeout=1000");
    const version = database.prepare("PRAGMA user_version").get()?.user_version;
    if (version !== systemVersion)
      throw new Error(`Unsupported database schema version: ${version}`);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}
