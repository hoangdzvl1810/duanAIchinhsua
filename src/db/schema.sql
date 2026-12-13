-- =====================================================================
-- Schema he thong quan ly van tai / cho thue xe / kho trung chuyen
-- Tham chieu: 00_Overall_SRS.pdf muc 5 (Du lieu va kiem tra dau vao)
-- Tien te: VND, luu bang INTEGER dong (BR-03: khong dung so thuc)
-- Thoi gian: ISO-8601 UTC string, hien thi theo Asia/Ho_Chi_Minh
-- Canonical schema synchronized with 001_initial.sql + 002_srs_compliance.sql
-- =====================================================================

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  id         TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  sid        TEXT PRIMARY KEY,
  user_id    INTEGER,
  sess       TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

-- ---------- Tai khoan, vai tro (ADM-01, ADM-02, muc 2 SRS) ----------
CREATE TABLE IF NOT EXISTS users (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  username              TEXT NOT NULL UNIQUE,
  display_name          TEXT NOT NULL,
  password_hash         TEXT NOT NULL,
  status                TEXT NOT NULL DEFAULT 'ACTIVE'
                        CHECK (status IN ('ACTIVE','LOCKED')),
  must_change_password  INTEGER NOT NULL DEFAULT 0,
  session_version       INTEGER NOT NULL DEFAULT 1,
  failed_logins         INTEGER NOT NULL DEFAULT 0,
  failed_window_start   TEXT,
  locked_until          TEXT,
  last_login_at         TEXT,
  created_at            TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id   INTEGER NOT NULL REFERENCES users(id),
  role_code TEXT NOT NULL
            CHECK (role_code IN ('GST','SAL','DSP','WHS','FIN','MGR','ADM')),
  PRIMARY KEY (user_id, role_code)
);

-- ---------- Danh muc dung chung (ADM-03) ----------
CREATE TABLE IF NOT EXISTS service_catalog (
  code        TEXT PRIMARY KEY CHECK (code IN ('TRANSPORT','RENTAL','WAREHOUSE')),
  name        TEXT NOT NULL,
  description TEXT,
  status      TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE')),
  updated_by  INTEGER REFERENCES users(id),
  updated_at  TEXT NOT NULL,
  version     INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS vehicle_types (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  code                TEXT NOT NULL UNIQUE,
  name                TEXT NOT NULL,
  default_capacity_kg INTEGER CHECK (default_capacity_kg IS NULL OR default_capacity_kg > 0),
  description         TEXT,
  status              TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  updated_by          INTEGER REFERENCES users(id),
  version             INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS cargo_units (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  description TEXT,
  status      TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  updated_by  INTEGER REFERENCES users(id),
  version     INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS site_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL,
  version    INTEGER NOT NULL DEFAULT 1
);

-- ---------- Khach hang (SAL-01) ----------
CREATE TABLE IF NOT EXISTS customers (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  code         TEXT NOT NULL UNIQUE,
  type         TEXT NOT NULL CHECK (type IN ('INDIVIDUAL','BUSINESS')),
  name         TEXT NOT NULL,
  name_norm    TEXT NOT NULL DEFAULT '',
  contact_name TEXT NOT NULL,
  phone        TEXT NOT NULL,
  phone_norm   TEXT NOT NULL,
  email        TEXT,
  address      TEXT,
  status       TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  version      INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone_norm);
CREATE INDEX IF NOT EXISTS idx_customers_name_norm ON customers(name_norm);

-- ---------- Noi dung cong khai (PUB-05) ----------
CREATE TABLE IF NOT EXISTS content_pages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  slug       TEXT NOT NULL UNIQUE,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  page_type  TEXT NOT NULL CHECK (page_type IN ('HOME','ABOUT','SERVICE','FAQ','CONTACT')),
  service    TEXT CHECK (service IN ('TRANSPORT','RENTAL','WAREHOUSE') OR service IS NULL),
  status     TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PUBLISHED','HIDDEN')),
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL,
  version    INTEGER NOT NULL DEFAULT 1
);

-- ---------- Yeu cau dich vu (PUB-02, SAL-02) ----------
CREATE TABLE IF NOT EXISTS service_requests (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  code              TEXT NOT NULL UNIQUE,
  service_type      TEXT NOT NULL CHECK (service_type IN ('TRANSPORT','RENTAL','WAREHOUSE')),
  source            TEXT NOT NULL CHECK (source IN ('WEBSITE','INTERNAL')),
  customer_name     TEXT NOT NULL,
  contact_name      TEXT NOT NULL,
  phone             TEXT NOT NULL,
  email             TEXT,
  note              TEXT,
  payload_json      TEXT NOT NULL,
  customer_id       INTEGER REFERENCES customers(id),
  assigned_to       INTEGER REFERENCES users(id),
  status            TEXT NOT NULL DEFAULT 'NEW'
                    CHECK (status IN ('NEW','CLARIFYING','QUOTING','CONFIRMED','CLOSED_LOST')),
  closed_reason     TEXT,
  lookup_token_hash TEXT,
  token_issued_at   TEXT,
  token_revoked_at  TEXT,
  token_expires_at  TEXT,
  linked_request_id INTEGER REFERENCES service_requests(id),
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  version           INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_requests_status ON service_requests(status);

CREATE TABLE IF NOT EXISTS request_events (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id       INTEGER NOT NULL REFERENCES service_requests(id),
  kind             TEXT NOT NULL,
  note             TEXT,
  occurred_at      TEXT,
  follow_up_action TEXT,
  actor_id         INTEGER REFERENCES users(id),
  created_at       TEXT NOT NULL
);

-- ---------- Bao gia (SAL-04, SAL-05, BR-03, BR-04) ----------
CREATE TABLE IF NOT EXISTS quotes (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  code                 TEXT NOT NULL,
  request_id           INTEGER NOT NULL REFERENCES service_requests(id),
  version              INTEGER NOT NULL DEFAULT 1,
  valid_until          TEXT NOT NULL,
  terms                TEXT,
  total_amount         INTEGER NOT NULL DEFAULT 0,
  status               TEXT NOT NULL DEFAULT 'DRAFT'
                       CHECK (status IN ('DRAFT','SENT','ACCEPTED','REJECTED','SUPERSEDED')),
  accepted_evidence    TEXT,
  accepted_at          TEXT,
  accepted_by          INTEGER REFERENCES users(id),
  response_channel     TEXT,
  rejected_at          TEXT,
  rejected_by          INTEGER REFERENCES users(id),
  rejected_reason      TEXT,
  response_evidence_id INTEGER REFERENCES evidence_files(id),
  parent_quote_id      INTEGER REFERENCES quotes(id),
  created_by           INTEGER REFERENCES users(id),
  created_at           TEXT NOT NULL,
  sent_at              TEXT,
  UNIQUE (request_id, version)
);
CREATE INDEX IF NOT EXISTS idx_quotes_request ON quotes(request_id);

CREATE TABLE IF NOT EXISTS quote_lines (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  quote_id    INTEGER NOT NULL REFERENCES quotes(id),
  line_no     INTEGER NOT NULL,
  description TEXT NOT NULL,
  qty_milli   INTEGER NOT NULL,          -- so luong x1000 (nguyen duong)
  unit_price  INTEGER NOT NULL,          -- VND / don vi (>= 0)
  amount      INTEGER NOT NULL           -- lam tron den dong
);

-- ---------- Don dich vu (SAL-06, muc 4.2) ----------
CREATE TABLE IF NOT EXISTS service_orders (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  code             TEXT NOT NULL UNIQUE,
  customer_id      INTEGER NOT NULL REFERENCES customers(id),
  service_type     TEXT NOT NULL CHECK (service_type IN ('TRANSPORT','RENTAL','WAREHOUSE')),
  quote_id         INTEGER NOT NULL REFERENCES quotes(id),
  quote_version    INTEGER NOT NULL,
  snapshot_json    TEXT NOT NULL,
  committed_start  TEXT,
  committed_end    TEXT,
  contact_note     TEXT,
  status           TEXT NOT NULL DEFAULT 'CONFIRMED'
                   CHECK (status IN ('CONFIRMED','IN_PROGRESS','COMPLETED','CANCELLED')),
  due_date         TEXT NOT NULL,
  completed_at     TEXT,
  cancelled_reason TEXT,
  cancelled_by     INTEGER REFERENCES users(id),
  cancelled_at     TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  version          INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_quote ON service_orders(quote_id);

-- ---------- Phu phi (SAL-08, BR-13) ----------
CREATE TABLE IF NOT EXISTS order_surcharges (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id      INTEGER NOT NULL REFERENCES service_orders(id),
  amount        INTEGER NOT NULL CHECK (amount > 0),
  reason        TEXT NOT NULL,
  evidence      TEXT,
  status        TEXT NOT NULL DEFAULT 'PENDING'
                CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  requested_by  INTEGER REFERENCES users(id),
  decided_by    INTEGER REFERENCES users(id),
  decided_note  TEXT,
  decided_at    TEXT,
  created_at    TEXT NOT NULL
);

-- ---------- Nguon luc (TRN-01, BR-08) ----------
CREATE TABLE IF NOT EXISTS vehicles (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  plate       TEXT NOT NULL,
  plate_norm  TEXT NOT NULL UNIQUE,
  type        TEXT NOT NULL,
  capacity_kg INTEGER NOT NULL CHECK (capacity_kg > 0),
  description TEXT,
  status      TEXT NOT NULL DEFAULT 'ACTIVE'
              CHECK (status IN ('ACTIVE','MAINTENANCE','INACTIVE')),
  created_at  TEXT NOT NULL,
  version     INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS drivers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  code       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  phone      TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  created_at TEXT NOT NULL,
  version    INTEGER NOT NULL DEFAULT 1
);

-- Booking dung chung cho van tai + thue xe (BR-07, BR-08, BR-09)
CREATE TABLE IF NOT EXISTS resource_bookings (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id     INTEGER NOT NULL REFERENCES vehicles(id),
  driver_id      INTEGER REFERENCES drivers(id),
  start_at       TEXT NOT NULL,
  end_at         TEXT NOT NULL,
  source_type    TEXT NOT NULL CHECK (source_type IN ('TRANSPORT','RENTAL')),
  source_id      INTEGER NOT NULL,
  status         TEXT NOT NULL DEFAULT 'HELD'
                 CHECK (status IN ('HELD','IN_USE','RELEASED')),
  created_at     TEXT NOT NULL,
  released_at    TEXT,
  release_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_bookings_vehicle ON resource_bookings(vehicle_id, start_at, end_at);
CREATE INDEX IF NOT EXISTS idx_bookings_driver ON resource_bookings(driver_id, start_at, end_at);

-- ---------- Van tai (TRN-02..05) ----------
CREATE TABLE IF NOT EXISTS transport_trips (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id              INTEGER NOT NULL UNIQUE REFERENCES service_orders(id),
  pickup_address        TEXT NOT NULL,
  delivery_address      TEXT NOT NULL,
  sender_name           TEXT,
  receiver_name         TEXT,
  cargo_desc            TEXT NOT NULL,
  weight_kg             INTEGER NOT NULL CHECK (weight_kg > 0),
  planned_start         TEXT NOT NULL,
  planned_end           TEXT NOT NULL,
  vehicle_id            INTEGER REFERENCES vehicles(id),
  driver_id             INTEGER REFERENCES drivers(id),
  status                TEXT NOT NULL DEFAULT 'UNASSIGNED'
                        CHECK (status IN ('UNASSIGNED','ASSIGNED','PICKED_UP','IN_TRANSIT','DELIVERED','COMPLETED','CANCELLED')),
  picked_up_at          TEXT,
  in_transit_at         TEXT,
  delivered_at          TEXT,
  completed_at          TEXT,
  released_at           TEXT,
  cargo_condition       TEXT,
  discrepancy_note      TEXT,
  actual_weight_kg      INTEGER,
  picked_up_entered_at  TEXT,
  in_transit_entered_at TEXT,
  delivered_entered_at  TEXT,
  completed_entered_at  TEXT,
  created_at            TEXT NOT NULL,
  version               INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS trip_incidents (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id     INTEGER NOT NULL REFERENCES transport_trips(id),
  type        TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  description TEXT NOT NULL,
  handler     TEXT,
  eta_fix     TEXT,
  status      TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESOLVED')),
  resolution  TEXT,
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS evidence_files (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type   TEXT NOT NULL,
  entity_id     INTEGER NOT NULL,
  phase         TEXT,
  stored_name   TEXT NOT NULL,
  original_name TEXT NOT NULL,
  mime          TEXT NOT NULL,
  size_bytes    INTEGER NOT NULL,
  uploaded_by   INTEGER REFERENCES users(id),
  uploaded_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_evidence_entity ON evidence_files(entity_type, entity_id);

-- ---------- Thue xe (RNT-01..05) ----------
CREATE TABLE IF NOT EXISTS rental_records (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id             INTEGER NOT NULL UNIQUE REFERENCES service_orders(id),
  vehicle_id           INTEGER REFERENCES vehicles(id),
  period_start         TEXT NOT NULL,
  period_end           TEXT NOT NULL,
  status               TEXT NOT NULL DEFAULT 'UNASSIGNED'
                       CHECK (status IN ('UNASSIGNED','RESERVED','HANDED_OVER','RETURNED','COMPLETED','CANCELLED')),
  handover_at          TEXT,
  handover_by          INTEGER REFERENCES users(id),
  handover_person      TEXT,
  handover_km          INTEGER,
  handover_condition   TEXT,
  handover_fuel        TEXT,
  handover_accessories TEXT,
  return_at            TEXT,
  return_by            INTEGER REFERENCES users(id),
  return_person        TEXT,
  return_km            INTEGER,
  return_condition     TEXT,
  return_fuel          TEXT,
  return_accessories   TEXT,
  returned_at          TEXT,
  completed_at         TEXT,
  created_at           TEXT NOT NULL,
  version              INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS rental_protocol_notes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  rental_id   INTEGER NOT NULL REFERENCES rental_records(id),
  phase       TEXT NOT NULL CHECK (phase IN ('HANDOVER','RETURN')),
  note        TEXT NOT NULL,
  author_id   INTEGER NOT NULL REFERENCES users(id),
  author_name TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rental_notes_rental ON rental_protocol_notes(rental_id);

-- ---------- Kho (WHS-01..06, BR-10/11/12) ----------
CREATE TABLE IF NOT EXISTS warehouse_lots (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  code            TEXT NOT NULL UNIQUE,
  order_id        INTEGER NOT NULL UNIQUE REFERENCES service_orders(id),
  customer_id     INTEGER NOT NULL REFERENCES customers(id),
  expected_in_at  TEXT,
  expected_out_at TEXT,
  status          TEXT NOT NULL DEFAULT 'WAITING_RECEIPT'
                  CHECK (status IN ('WAITING_RECEIPT','IN_STORAGE','COMPLETED','CANCELLED')),
  first_in_at     TEXT,
  completed_at    TEXT,
  completed_by    INTEGER REFERENCES users(id),
  created_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lot_lines (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  lot_id       INTEGER NOT NULL REFERENCES warehouse_lots(id),
  line_no      INTEGER NOT NULL,
  item_code    TEXT NOT NULL,
  item_name    TEXT NOT NULL,
  unit         TEXT NOT NULL,
  unit_code    TEXT,
  expected_qty INTEGER NOT NULL CHECK (expected_qty > 0),
  unit_locked  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS warehouse_documents (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  code               TEXT NOT NULL UNIQUE,
  doc_type           TEXT NOT NULL CHECK (doc_type IN ('IN','OUT','ADJUST')),
  lot_id             INTEGER NOT NULL REFERENCES warehouse_lots(id),
  status             TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','POSTED','CANCELLED')),
  source_doc_id      INTEGER REFERENCES warehouse_documents(id),
  reason             TEXT,
  discrepancy_note   TEXT,
  approved_by        INTEGER REFERENCES users(id),
  approved_at        TEXT,
  counterparty       TEXT,
  occurred_at        TEXT,
  transport_order_id INTEGER REFERENCES service_orders(id),
  created_by         INTEGER REFERENCES users(id),
  created_at         TEXT NOT NULL,
  posted_at          TEXT,
  version            INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_whdoc_lot ON warehouse_documents(lot_id, status);

CREATE TABLE IF NOT EXISTS warehouse_doc_lines (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id         INTEGER NOT NULL REFERENCES warehouse_documents(id),
  lot_line_id    INTEGER NOT NULL REFERENCES lot_lines(id),
  qty            INTEGER NOT NULL CHECK (qty > 0),
  source_line_id INTEGER REFERENCES warehouse_doc_lines(id),
  note           TEXT
);
CREATE INDEX IF NOT EXISTS idx_whdocline_doc ON warehouse_doc_lines(doc_id);

-- ---------- Thanh toan (PAY-01..04, BR-13/14) ----------
CREATE TABLE IF NOT EXISTS payments (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  code           TEXT NOT NULL UNIQUE,
  order_id       INTEGER NOT NULL REFERENCES service_orders(id),
  amount         INTEGER NOT NULL CHECK (amount > 0),
  occurred_at    TEXT NOT NULL,
  method         TEXT NOT NULL CHECK (method IN ('CASH','BANK_TRANSFER')),
  reference      TEXT,
  note           TEXT,
  status         TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED','REVERSED')),
  reversal_of_id INTEGER REFERENCES payments(id),
  reversed_by_id INTEGER REFERENCES payments(id),
  reason         TEXT,
  created_by     INTEGER REFERENCES users(id),
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_reversal ON payments(reversal_of_id)
  WHERE reversal_of_id IS NOT NULL;

-- ---------- Audit (BR-17, ADM-04) ----------
CREATE TABLE IF NOT EXISTS audit_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  action      TEXT NOT NULL,
  actor_id    INTEGER REFERENCES users(id),
  actor_name  TEXT,
  before_json TEXT,
  after_json  TEXT,
  reason      TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);

-- ---------- Ha tang: idempotency, rate limit, counters ----------
CREATE TABLE IF NOT EXISTS idempotency_keys (
  scope       TEXT NOT NULL,
  key         TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (scope, key)
);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket       TEXT NOT NULL,
  window_start TEXT NOT NULL,
  count        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, window_start)
);

CREATE TABLE IF NOT EXISTS counters (
  name  TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0
);

-- ---------- Stage 2 AI: Observability, Feedback, Knowledge Base (SRI & OKA) ----------
CREATE TABLE IF NOT EXISTS ai_runs (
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

CREATE TABLE IF NOT EXISTS ai_feedback (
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
