import type { DatabaseSync } from "node:sqlite";

// Only rename Kernel envelope fields. Inputs, Step values, errors, and tool
// payloads may contain identically named keys belonging to the Loom.
type Stored = {
  [key: string]: unknown;
  interactions?: Stored[];
  data?: Stored;
  set?: Stored;
  history?: Stored;
  exe?: Stored;
  createdExe?: Stored;
};

function rename(record: Stored | undefined, from: string, to: string) {
  if (record && Object.hasOwn(record, from)) {
    record[to] = record[from];
    delete record[from];
  }
}

function exeId(record: Stored | undefined) {
  rename(record, "executionId", "exeId");
}

function runFields(record: Stored) {
  rename(record, "entryExecutionId", "entryExeId");
  record.interactions?.forEach(exeId);
}

export function migrateExeNames(db: DatabaseSync) {
  db.function("upgrade_exe_names", (kind, json) => {
    if (json === null) return null;
    if (kind === "baseline-exes") {
      const exes: Stored[] = JSON.parse(String(json));
      exes.forEach(exeId);
      return JSON.stringify(exes);
    }
    const record: Stored = JSON.parse(String(json));
    switch (kind) {
      case "run":
        runFields(record);
        break;
      case "exe":
        exeId(record);
        break;
      case "exe-event":
        exeId(record);
        if (record.type === "recorded") exeId(record.data);
        break;
      case "fact":
        rename(record, "journal", "history");
        exeId(record.history);
        if (record.type === "execution") record.type = "exe";
        if (record.type === "created" && record.data) runFields(record.data);
        else exeId(record.data);
        break;
      case "material":
        rename(record, "entryExecutionId", "entryExeId");
        rename(record, "createdExecution", "createdExe");
        exeId(record.createdExe);
        break;
      case "change":
        rename(record, "execution", "exe");
        exeId(record.exe);
        record.set?.interactions?.forEach(exeId);
        break;
      default:
        throw new Error("Unknown EXE migration record");
    }
    return JSON.stringify(record);
  });
  db.exec(`
    UPDATE runs SET record = upgrade_exe_names('run', record);
    UPDATE executions SET record = upgrade_exe_names('exe', record);
    UPDATE events SET record = upgrade_exe_names('exe-event', record);
    UPDATE run_events SET record = upgrade_exe_names('fact', record),
      material = upgrade_exe_names('material', material);
    UPDATE run_state_updates SET change = upgrade_exe_names('change', change);
    UPDATE run_journal_baselines SET record = upgrade_exe_names('run', record),
      executions = upgrade_exe_names('baseline-exes', executions);
  `);
}
