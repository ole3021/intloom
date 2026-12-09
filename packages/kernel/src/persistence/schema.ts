export const executionSchema = `
  CREATE TABLE executions (
    position INTEGER PRIMARY KEY,
    execution_id TEXT NOT NULL UNIQUE,
    mode TEXT NOT NULL,
    run_id TEXT,
    parent_id TEXT REFERENCES executions(execution_id),
    loom_id TEXT NOT NULL,
    version TEXT NOT NULL,
    status TEXT NOT NULL,
    record TEXT NOT NULL
  ) STRICT;
  CREATE INDEX executions_loom ON executions(loom_id, position);
  CREATE INDEX executions_run ON executions(run_id, position);
  CREATE INDEX executions_status ON executions(status, position);
  CREATE TABLE events (
    sequence INTEGER PRIMARY KEY,
    execution_id TEXT NOT NULL REFERENCES executions(execution_id),
    record TEXT NOT NULL
  ) STRICT;
  CREATE INDEX events_execution ON events(execution_id, sequence);
`;

export const runSchema = `
  CREATE TABLE runtime_owner (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    record TEXT NOT NULL
  ) STRICT;
  CREATE TABLE runs (
    position INTEGER PRIMARY KEY,
    run_id TEXT NOT NULL UNIQUE,
    loom_id TEXT NOT NULL,
    phase TEXT NOT NULL,
    record TEXT NOT NULL
  ) STRICT;
  CREATE INDEX runs_loom ON runs(loom_id, position);
  CREATE TABLE run_events (
    sequence INTEGER PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES runs(run_id),
    record TEXT NOT NULL
  ) STRICT;
  CREATE INDEX run_events_run ON run_events(run_id, sequence);
`;

export const stateUpdatesSchema = `
  CREATE TABLE run_state_updates (
    run_id TEXT NOT NULL REFERENCES runs(run_id),
    revision INTEGER NOT NULL,
    change TEXT NOT NULL,
    PRIMARY KEY (run_id, revision)
  ) STRICT;
`;

// The baseline is immutable recovery material, not a reconstructed pre-upgrade history.
export const historyMaterialsSchema = `
  ALTER TABLE run_events ADD COLUMN material TEXT;
  CREATE TABLE run_journal_baselines (
    run_id TEXT PRIMARY KEY, through_sequence INTEGER NOT NULL,
    record TEXT NOT NULL, executions TEXT NOT NULL
  ) STRICT;
`;
export const captureHistoryBaselines = `
  INSERT INTO run_journal_baselines
  SELECT r.run_id, COALESCE((SELECT MAX(sequence) FROM run_events WHERE run_id=r.run_id),0),
    r.record, (SELECT json_group_array(json(record) ORDER BY position)
      FROM executions WHERE run_id=r.run_id AND mode='run') FROM runs r;
`;

export const serverSchema = `
  CREATE TABLE settings (owner TEXT PRIMARY KEY, settings TEXT NOT NULL) STRICT;
  ALTER TABLE run_state_updates ADD COLUMN history_id INTEGER;
  CREATE UNIQUE INDEX state_update_fact ON run_state_updates(history_id);
`;

// NULL means this execution predates launch tracking. An empty object is evidence.
export const processTrackingSchema = `
  ALTER TABLE runs ADD COLUMN process_tracking TEXT CHECK (json_type(process_tracking)='object');
`;

export const systemSchema = `
  ${executionSchema}
  ${runSchema}
  ${stateUpdatesSchema}
  ${historyMaterialsSchema}
  ${serverSchema}
  ${processTrackingSchema}
`;
