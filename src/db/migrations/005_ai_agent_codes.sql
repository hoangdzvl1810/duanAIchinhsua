-- =====================================================================
-- 005_ai_agent_codes.sql — Preserve runs and allow all implemented WAA codes
-- =====================================================================

BEGIN IMMEDIATE;

CREATE TEMP TABLE _tmp_ai_runs_backup AS SELECT * FROM ai_runs;
CREATE TEMP TABLE _tmp_ai_feedback_backup AS SELECT * FROM ai_feedback;

DROP TABLE ai_feedback;
DROP TABLE ai_runs;

CREATE TABLE ai_runs (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  use_case       TEXT NOT NULL CHECK (use_case IN ('SRI-01_04','OKA-01','WAA-01','WAA-02','WAA-03','WAA-04','WAA-05')),
  model_version  TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  index_version  TEXT,
  provider_mode  TEXT NOT NULL CHECK (provider_mode IN ('LLM','OFFLINE_FALLBACK','DISABLED','PYTHON_OFFLINE','PYTHON_LLM')),
  actor_id       INTEGER REFERENCES users(id),
  actor_roles    TEXT,
  input_ref      TEXT,
  output_json    TEXT,
  latency_ms     INTEGER NOT NULL DEFAULT 0,
  status         TEXT NOT NULL CHECK (status IN ('OK','FALLBACK','ERROR','DISABLED')),
  error_code     TEXT,
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_runs_usecase ON ai_runs(use_case, created_at);
CREATE INDEX IF NOT EXISTS idx_ai_runs_actor ON ai_runs(actor_id, created_at);

CREATE TABLE ai_feedback (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id         INTEGER NOT NULL REFERENCES ai_runs(id),
  use_case       TEXT NOT NULL CHECK (use_case IN ('SRI-01_04','OKA-01','WAA-01','WAA-02','WAA-03','WAA-04','WAA-05')),
  decision       TEXT NOT NULL CHECK (decision IN ('ACCEPTED','EDITED','REJECTED','HELPFUL','INACCURATE','MISSING')),
  corrected_json TEXT,
  note           TEXT,
  actor_id       INTEGER REFERENCES users(id),
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_feedback_run ON ai_feedback(run_id);

INSERT INTO ai_runs (
  id, use_case, model_version, prompt_version, index_version, provider_mode,
  actor_id, actor_roles, input_ref, output_json, latency_ms, status, error_code, created_at
)
SELECT
  id, use_case, model_version, prompt_version, index_version, provider_mode,
  actor_id, actor_roles, input_ref, output_json, latency_ms, status, error_code, created_at
FROM _tmp_ai_runs_backup;

INSERT INTO ai_feedback (
  id, run_id, use_case, decision, corrected_json, note, actor_id, created_at
)
SELECT
  id, run_id, use_case, decision, corrected_json, note, actor_id, created_at
FROM _tmp_ai_feedback_backup;

DROP TABLE _tmp_ai_feedback_backup;
DROP TABLE _tmp_ai_runs_backup;

COMMIT;
