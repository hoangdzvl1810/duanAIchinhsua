-- =====================================================================
-- 002_srs_compliance.sql — ADM-03 catalogs, sessions, OCC version,
-- warehouse_lots CANCELLED, token TTL, milestone & protocol fields.
-- Note: PRAGMA foreign_keys = OFF MUST run outside transaction.
-- =====================================================================

PRAGMA foreign_keys = OFF;

BEGIN IMMEDIATE;

-- Step A: Rebuild warehouse_lots to allow 'CANCELLED' status
CREATE TABLE warehouse_lots_new (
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

INSERT INTO warehouse_lots_new (
  id, code, order_id, customer_id, expected_in_at, expected_out_at,
  status, first_in_at, completed_at, completed_by, created_at
)
SELECT
  id, code, order_id, customer_id, expected_in_at, expected_out_at,
  status, first_in_at, completed_at, completed_by, created_at
FROM warehouse_lots;

DROP TABLE warehouse_lots;
ALTER TABLE warehouse_lots_new RENAME TO warehouse_lots;

-- Step B: New tables
CREATE TABLE IF NOT EXISTS sessions (
  sid        TEXT PRIMARY KEY,
  user_id    INTEGER,
  sess       TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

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

-- Step C: Column additions
ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE customers ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE content_pages ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE service_requests ADD COLUMN token_expires_at TEXT;
ALTER TABLE service_requests ADD COLUMN linked_request_id INTEGER REFERENCES service_requests(id);
ALTER TABLE service_requests ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE request_events ADD COLUMN occurred_at TEXT;
ALTER TABLE request_events ADD COLUMN follow_up_action TEXT;

ALTER TABLE quotes ADD COLUMN response_channel TEXT;
ALTER TABLE quotes ADD COLUMN rejected_at TEXT;
ALTER TABLE quotes ADD COLUMN rejected_by INTEGER REFERENCES users(id);
ALTER TABLE quotes ADD COLUMN rejected_reason TEXT;
ALTER TABLE quotes ADD COLUMN response_evidence_id INTEGER REFERENCES evidence_files(id);
ALTER TABLE quotes ADD COLUMN parent_quote_id INTEGER REFERENCES quotes(id);

ALTER TABLE service_orders ADD COLUMN contact_note TEXT;
ALTER TABLE service_orders ADD COLUMN completed_at TEXT;
ALTER TABLE service_orders ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE vehicles ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE drivers ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE rental_records ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE transport_trips ADD COLUMN in_transit_at TEXT;
ALTER TABLE transport_trips ADD COLUMN cargo_condition TEXT;
ALTER TABLE transport_trips ADD COLUMN discrepancy_note TEXT;
ALTER TABLE transport_trips ADD COLUMN actual_weight_kg INTEGER;
ALTER TABLE transport_trips ADD COLUMN picked_up_entered_at TEXT;
ALTER TABLE transport_trips ADD COLUMN in_transit_entered_at TEXT;
ALTER TABLE transport_trips ADD COLUMN delivered_entered_at TEXT;
ALTER TABLE transport_trips ADD COLUMN completed_entered_at TEXT;
ALTER TABLE transport_trips ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

ALTER TABLE lot_lines ADD COLUMN unit_code TEXT;

ALTER TABLE warehouse_documents ADD COLUMN discrepancy_note TEXT;
ALTER TABLE warehouse_documents ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

-- Step D: Backfills & Idempotent ADM-03 Catalog Seeds
UPDATE service_requests
SET token_expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', datetime(token_issued_at, '+90 days'))
WHERE token_issued_at IS NOT NULL AND token_expires_at IS NULL;

INSERT OR IGNORE INTO service_catalog (code, name, description, status, updated_at, version) VALUES
  ('TRANSPORT', 'Vận tải hàng hóa', 'Vận chuyển hàng hóa nội địa từ điểm lấy đến điểm giao theo chuyến.', 'ACTIVE', '2026-11-27T00:00:00.000Z', 1),
  ('RENTAL', 'Cho thuê xe vận tải', 'Cho thuê xe tải không kèm tài xế theo khung thời gian đặt trước.', 'ACTIVE', '2026-11-27T00:00:00.000Z', 1),
  ('WAREHOUSE', 'Kho trung chuyển', 'Lưu kho ngắn hạn theo lô và dòng hàng, nhập xuất từng phần.', 'ACTIVE', '2026-11-27T00:00:00.000Z', 1);

INSERT OR IGNORE INTO vehicle_types (code, name, default_capacity_kg, description, status, created_at, updated_at, version) VALUES
  ('XE_TAI_1T', 'Xe tải 1 tấn', 1000, 'Xe tải nhẹ 1.000 kg giao hàng nội đô', 'ACTIVE', '2026-11-27T00:00:00.000Z', '2026-11-27T00:00:00.000Z', 1),
  ('XE_TAI_2T', 'Xe tải 2 tấn', 2000, 'Xe tải trung 2.000 kg tuyến liên quận/tỉnh', 'ACTIVE', '2026-11-27T00:00:00.000Z', '2026-11-27T00:00:00.000Z', 1),
  ('XE_TAI_5T', 'Xe tải 5 tấn', 5000, 'Xe tải lớn 5.000 kg hàng công nghiệp', 'ACTIVE', '2026-11-27T00:00:00.000Z', '2026-11-27T00:00:00.000Z', 1),
  ('XE_DAU_KEO', 'Xe đầu kéo', 10000, 'Xe đầu kéo tải trọng lớn đường dài', 'ACTIVE', '2026-11-27T00:00:00.000Z', '2026-11-27T00:00:00.000Z', 1);

INSERT OR IGNORE INTO cargo_units (code, name, description, status, created_at, updated_at, version) VALUES
  ('KIEN', 'kiện', 'Đơn vị đóng kiện hàng hóa rời', 'ACTIVE', '2026-11-27T00:00:00.000Z', '2026-11-27T00:00:00.000Z', 1),
  ('THUNG', 'thùng', 'Thùng carton hoặc thùng nhựa tiêu chuẩn', 'ACTIVE', '2026-11-27T00:00:00.000Z', '2026-11-27T00:00:00.000Z', 1),
  ('PALLET', 'pallet', 'Pallet gỗ/nhựa tiêu chuẩn lưu kho', 'ACTIVE', '2026-11-27T00:00:00.000Z', '2026-11-27T00:00:00.000Z', 1),
  ('BAO', 'bao', 'Bao tải hàng hóa nông sản/vật tư', 'ACTIVE', '2026-11-27T00:00:00.000Z', '2026-11-27T00:00:00.000Z', 1),
  ('CUON', 'cuộn', 'Hàng hóa đóng cuộn công nghiệp', 'ACTIVE', '2026-11-27T00:00:00.000Z', '2026-11-27T00:00:00.000Z', 1);

UPDATE lot_lines
SET unit_code = CASE LOWER(TRIM(unit))
  WHEN 'kiện' THEN 'KIEN'
  WHEN 'kien' THEN 'KIEN'
  WHEN 'thùng' THEN 'THUNG'
  WHEN 'thung' THEN 'THUNG'
  WHEN 'pallet' THEN 'PALLET'
  WHEN 'bao' THEN 'BAO'
  WHEN 'cuộn' THEN 'CUON'
  WHEN 'cuon' THEN 'CUON'
  ELSE UPPER(TRIM(unit))
END
WHERE unit_code IS NULL;

INSERT OR IGNORE INTO site_settings (key, value, updated_at, version) VALUES
  ('company_name', 'Logistics Ops', '2026-11-27T00:00:00.000Z', 1),
  ('hotline', '1900 0000', '2026-11-27T00:00:00.000Z', 1),
  ('email', 'lienhe@example.vn', '2026-11-27T00:00:00.000Z', 1),
  ('office_address', 'Khu công nghiệp Cát Lái, TP. Thủ Đức, TP. Hồ Chí Minh', '2026-11-27T00:00:00.000Z', 1),
  ('warehouse_name', 'Kho trung chuyển Cát Lái', '2026-11-27T00:00:00.000Z', 1),
  ('warehouse_address', 'Khu công nghiệp Cát Lái, TP. Thủ Đức, TP. Hồ Chí Minh', '2026-11-27T00:00:00.000Z', 1),
  ('working_hours', 'Thứ 2 - Thứ 7: 07:30 - 17:30', '2026-11-27T00:00:00.000Z', 1),
  ('support_note', 'Hỗ trợ tra cứu vận đơn và báo giá 24/7 qua hotline.', '2026-11-27T00:00:00.000Z', 1);

COMMIT;

PRAGMA foreign_keys = ON;
