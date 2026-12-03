-- =====================================================================
-- 003_ai_stage2.sql — AI Gateway logs, Feedback, Knowledge Base (SRI & OKA)
-- =====================================================================

CREATE TABLE IF NOT EXISTS ai_runs (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  use_case       TEXT NOT NULL CHECK (use_case IN ('SRI-01_04','OKA-01','WAA-01')),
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

CREATE TABLE IF NOT EXISTS ai_feedback (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id         INTEGER NOT NULL REFERENCES ai_runs(id),
  use_case       TEXT NOT NULL CHECK (use_case IN ('SRI-01_04','OKA-01','WAA-01')),
  decision       TEXT NOT NULL CHECK (decision IN ('ACCEPTED','EDITED','REJECTED','HELPFUL','INACCURATE','MISSING')),
  corrected_json TEXT,
  note           TEXT,
  actor_id       INTEGER REFERENCES users(id),
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_feedback_run ON ai_feedback(run_id);

CREATE TABLE IF NOT EXISTS knowledge_documents (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_code           TEXT NOT NULL,
  title              TEXT NOT NULL,
  doc_type           TEXT NOT NULL CHECK (doc_type IN ('POLICY','SOP','TEMPLATE','FAQ','OTHER')),
  version            TEXT NOT NULL,
  status             TEXT NOT NULL CHECK (status IN ('ACTIVE','SUPERSEDED','DRAFT')),
  effective_date     TEXT NOT NULL,
  classification     TEXT NOT NULL DEFAULT 'INTERNAL',
  allowed_roles_json TEXT NOT NULL,
  srs_refs           TEXT,
  source_path        TEXT NOT NULL,
  content_hash       TEXT NOT NULL,
  indexed_at         TEXT NOT NULL,
  UNIQUE (doc_code, version)
);
CREATE INDEX IF NOT EXISTS idx_kdoc_status ON knowledge_documents(status, doc_code);

CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id       INTEGER NOT NULL REFERENCES knowledge_documents(id) ON DELETE CASCADE,
  doc_code     TEXT NOT NULL,
  doc_version  TEXT NOT NULL,
  doc_status   TEXT NOT NULL,
  section_ref  TEXT NOT NULL,
  heading      TEXT NOT NULL,
  content      TEXT NOT NULL,
  content_norm TEXT NOT NULL,
  chunk_order  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kchunk_doc ON knowledge_chunks(doc_id, chunk_order);
CREATE INDEX IF NOT EXISTS idx_kchunk_code ON knowledge_chunks(doc_code, doc_status);
