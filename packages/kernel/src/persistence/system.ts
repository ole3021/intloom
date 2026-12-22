import { systemDatabase } from "../paths.ts";
import { openDatabase } from "./database.ts";
import { systemSchema, systemVersion } from "./schema.ts";
export { systemVersion };
export function openSystemDatabase(dataDir: string) {
  return openDatabase(
    systemDatabase(dataDir),
    systemSchema,
    systemVersion,
    (_, version) => {
      throw new Error(
        `Unsupported database schema version: ${version}. Keep the original data and choose a new --data-dir for IntLoom 0.8.`,
      );
    },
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
