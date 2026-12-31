-- Schema v33: durable workflow definitions, executions, and human tasks.
-- User/group identifiers are retained as historical references after account or group deletion.

CREATE TABLE IF NOT EXISTS workflow_definitions (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  workflow_id       TEXT NOT NULL UNIQUE,
  owner_id          INTEGER NOT NULL,
  name              TEXT NOT NULL,
  description       TEXT NOT NULL,
  category          TEXT NOT NULL,
  graph_json        TEXT NOT NULL,
  revision          INTEGER NOT NULL DEFAULT 1,
  published_version INTEGER NOT NULL DEFAULT 0,
  enabled           INTEGER NOT NULL DEFAULT 0,
  archived          INTEGER NOT NULL DEFAULT 0,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_workflow_definitions_owner ON workflow_definitions(owner_id, archived);

CREATE TABLE IF NOT EXISTS workflow_versions (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  version_id           TEXT NOT NULL UNIQUE,
  workflow_id          TEXT NOT NULL REFERENCES workflow_definitions(workflow_id),
  version              INTEGER NOT NULL,
  graph_json           TEXT NOT NULL,
  note                 TEXT NOT NULL,
  published_by         INTEGER NOT NULL,
  engine_definition_id TEXT NOT NULL,
  engine_deployment_id TEXT NOT NULL,
  created_at           INTEGER NOT NULL,
  UNIQUE (workflow_id, version)
);

CREATE TABLE IF NOT EXISTS workflow_runs (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id               TEXT NOT NULL UNIQUE,
  workflow_id          TEXT NOT NULL REFERENCES workflow_definitions(workflow_id),
  initiator_id         INTEGER NOT NULL,
  request_id           TEXT NOT NULL,
  version              INTEGER NOT NULL,
  name                 TEXT NOT NULL,
  graph_json           TEXT NOT NULL,
  input_json           TEXT NOT NULL,
  context_json         TEXT NOT NULL,
  output_json          TEXT,
  is_test              INTEGER NOT NULL,
  status               TEXT NOT NULL DEFAULT 'queued',
  engine_definition_id TEXT NOT NULL,
  engine_instance_id   TEXT,
  current_node_id      TEXT,
  error                TEXT,
  dispatch_lease_owner TEXT,
  dispatch_lease_token TEXT,
  dispatch_lease_until INTEGER,
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL,
  finished_at          INTEGER,
  UNIQUE (initiator_id, workflow_id, request_id)
);
CREATE INDEX IF NOT EXISTS idx_workflow_runs_workflow ON workflow_runs(workflow_id, id);
CREATE INDEX IF NOT EXISTS idx_workflow_runs_status ON workflow_runs(status, updated_at, id);

CREATE TABLE IF NOT EXISTS workflow_node_runs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  node_run_id  TEXT NOT NULL UNIQUE,
  run_id       TEXT NOT NULL REFERENCES workflow_runs(run_id),
  node_id      TEXT NOT NULL,
  node_name    TEXT NOT NULL,
  job_id       TEXT NOT NULL UNIQUE,
  request_id   TEXT NOT NULL,
  input_json   TEXT NOT NULL,
  output_json  TEXT,
  status       TEXT NOT NULL DEFAULT 'running',
  attempt      INTEGER NOT NULL DEFAULT 1,
  error        TEXT,
  thread_id    TEXT,
  created_at   INTEGER NOT NULL,
  finished_at  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_workflow_node_runs_run ON workflow_node_runs(run_id, id);

CREATE TABLE IF NOT EXISTS workflow_tasks (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id             TEXT NOT NULL UNIQUE,
  run_id              TEXT NOT NULL REFERENCES workflow_runs(run_id),
  workflow_id         TEXT NOT NULL REFERENCES workflow_definitions(workflow_id),
  workflow_name       TEXT NOT NULL,
  node_id             TEXT NOT NULL,
  node_name           TEXT NOT NULL,
  type                TEXT NOT NULL,
  assignee_id         INTEGER,
  candidate_group_id  TEXT,
  claimed_by          INTEGER,
  status              TEXT NOT NULL DEFAULT 'pending',
  input_json          TEXT NOT NULL,
  fields_json         TEXT NOT NULL,
  document_id         TEXT NOT NULL,
  document_version    INTEGER NOT NULL,
  decision_user_id    INTEGER,
  decision_request_id TEXT,
  action              TEXT,
  comment             TEXT,
  data_json           TEXT,
  created_at          INTEGER NOT NULL,
  completed_at        INTEGER
);
CREATE INDEX IF NOT EXISTS idx_workflow_tasks_run ON workflow_tasks(run_id, id);
CREATE INDEX IF NOT EXISTS idx_workflow_tasks_status ON workflow_tasks(status, id);
CREATE INDEX IF NOT EXISTS idx_workflow_tasks_workflow ON workflow_tasks(workflow_id);

-- Definition events remain available after an unused draft is deleted.
CREATE TABLE IF NOT EXISTS workflow_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id    TEXT NOT NULL UNIQUE,
  run_id      TEXT REFERENCES workflow_runs(run_id),
  workflow_id TEXT NOT NULL,
  actor_id    INTEGER,
  event_type  TEXT NOT NULL,
  message     TEXT NOT NULL,
  data_json   TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_workflow_events_run ON workflow_events(run_id, id);

UPDATE _schema_version SET version = 33;
