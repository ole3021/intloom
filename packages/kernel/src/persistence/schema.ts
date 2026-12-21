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

export const runIndexSchema = `
  CREATE TABLE run_receipts (
    request_id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL UNIQUE REFERENCES runs(run_id)
  ) STRICT;
  CREATE TABLE run_directories (
    work_dir TEXT NOT NULL,
    scope TEXT NOT NULL,
    loom_id TEXT NOT NULL,
    PRIMARY KEY (work_dir, scope)
  ) STRICT;
  CREATE TABLE run_questions (
    position INTEGER PRIMARY KEY,
    question_id TEXT NOT NULL UNIQUE,
    run_id TEXT NOT NULL REFERENCES runs(run_id),
    record TEXT NOT NULL
  ) STRICT;
  CREATE INDEX questions_run ON run_questions(run_id, position);
  CREATE INDEX run_exe_start
    ON run_events(run_id, json_extract(record, '$.data.exeId'), sequence)
    WHERE json_extract(record, '$.type')='exe' AND json_extract(record, '$.data.action')='created';
  CREATE INDEX run_step_start
    ON run_events(run_id, json_extract(record, '$.data.name'), sequence)
    WHERE json_extract(record, '$.type')='step' AND json_extract(record, '$.data.action')='started';
  CREATE INDEX run_agent_receipt
    ON run_events(run_id, json_extract(record, '$.data.exeId'), sequence)
    WHERE json_extract(record, '$.type')='agent-receipt';
`;

export const systemVersion = 15;
export const minimumSystemVersion = 6;
export const continuationSchema = `
  CREATE TABLE runtime_release (
    singleton INTEGER PRIMARY KEY CHECK (singleton=1),
    release TEXT NOT NULL,
    handoff TEXT
  ) STRICT;
  CREATE TABLE loom_catalog (
    name TEXT PRIMARY KEY,
    default_version TEXT,
    imported_from TEXT,
    FOREIGN KEY (name, default_version) REFERENCES loom_packages(name, version) DEFERRABLE INITIALLY DEFERRED
  ) STRICT;
  CREATE TABLE loom_packages (
    name TEXT NOT NULL REFERENCES loom_catalog(name),
    version TEXT NOT NULL,
    build_id TEXT NOT NULL,
    installation_id TEXT NOT NULL,
    migrations TEXT NOT NULL,
    PRIMARY KEY(name, version)
  ) STRICT;
  CREATE TABLE store_generations (
    position INTEGER PRIMARY KEY,
    scope TEXT NOT NULL,
    generation TEXT NOT NULL UNIQUE,
    applied TEXT NOT NULL,
    build_id TEXT NOT NULL,
    activated_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX store_scope ON store_generations(scope, position);
  CREATE INDEX open_runs ON runs(phase) WHERE phase <> 'finished';
  CREATE INDEX accepted_answers
    ON run_events(run_id, json_extract(record,'$.data.questionId'), sequence)
    WHERE json_extract(record,'$.type')='answer' AND json_extract(record,'$.data.result.status')='accepted';
`;

export const systemSchema = `
  ${executionSchema}
  ${runSchema}
  ${stateUpdatesSchema}
  ${historyMaterialsSchema}
  ${serverSchema}
  ${processTrackingSchema}
  ${runIndexSchema}
  ${continuationSchema}
`;
