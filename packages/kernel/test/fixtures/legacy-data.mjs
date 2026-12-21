// Recreate the previous physical layout before simulating older upgrades.
export function downgradeToV14(db) {
  db.exec(`
    DROP TABLE runtime_release;
    DROP TABLE loom_packages;
    DROP TABLE loom_catalog;
    DROP TABLE store_generations;
    DROP INDEX open_runs;
    DROP INDEX accepted_answers;
    PRAGMA user_version=14;
  `);
}

export function downgradeToV13(db) {
  downgradeToV14(db);
  db.exec(`
    UPDATE runs SET record=json_set(record,'$.questions',(
      SELECT json_group_array(json(q.record) ORDER BY q.position)
      FROM run_questions q WHERE q.run_id=runs.run_id
    ));
    DROP TABLE run_questions;
    DROP TABLE run_directories;
    DROP TABLE run_receipts;
    DROP INDEX run_exe_start;
    DROP INDEX run_step_start;
    DROP INDEX run_agent_receipt;
    CREATE TABLE events (
      sequence INTEGER PRIMARY KEY,
      execution_id TEXT NOT NULL REFERENCES executions(execution_id),
      record TEXT NOT NULL
    ) STRICT;
    CREATE INDEX events_execution ON events(execution_id, sequence);
    PRAGMA user_version=13;
  `);
}
