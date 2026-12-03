'use strict';
/**
 * Kiem thu khoi phuc sau tham hoa hoan toan co lap trong %TEMP% (NFR-09).
 * KHONG bao gio sua data/app.db hay data/uploads/ that.
 * Kiem tra:
 *  - Backup (VACUUM INTO + uploads + manifest SHA-256)
 *  - Restore vao thu muc tam
 *  - SHA-256 + PRAGMA integrity_check + PRAGMA foreign_key_check
 *  - RPO <= 24h va RTO <= 8h
 *  - Doi chieu >= 1 don cho moi loai dich vu (TRANSPORT, RENTAL, WAREHOUSE),
 *    chung tu kho, thanh toan va tep minh chung tren dia.
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const dbmod = require('../src/db');
const auth = require('../src/lib/auth');
const { nowIso, addDays } = require('../src/lib/time');
const { nextCode } = require('../src/lib/ids');
const sales = require('../src/domain/sales');
const quoteDomain = require('../src/domain/quote');
const orderDomain = require('../src/domain/order');
const warehouse = require('../src/domain/warehouse');
const payment = require('../src/domain/payment');
const { runBackup } = require('./backup');
const { runRestore } = require('./restore');

function seedIsolatedSource(srcDbPath, srcUploadsDir) {
  const db = dbmod.open(srcDbPath);
  try {
    dbmod.initSchema(db);
    const now = nowIso();
    const passHash = auth.hashPassword('RecoveryTest@123');
    const insUser = db.prepare(`
      INSERT INTO users (username, display_name, password_hash, status, must_change_password, created_at)
      VALUES (?, ?, ?, 'ACTIVE', 0, ?)
    `);
    const insRole = db.prepare('INSERT INTO user_roles (user_id, role_code) VALUES (?, ?)');
    const mkUser = (username, name, role) => {
      const id = Number(insUser.run(username, name, passHash, now).lastInsertRowid);
      insRole.run(id, role);
      return { id, username, display_name: name, roles: [role] };
    };

    const sal = mkUser('rec_sal', 'Recovery SAL', 'SAL');
    const whs = mkUser('rec_whs', 'Recovery WHS', 'WHS');
    const fin = mkUser('rec_fin', 'Recovery FIN', 'FIN');

    const custId = Number(db.prepare(`
      INSERT INTO customers (code, type, name, name_norm, contact_name, phone, phone_norm, status, created_at, updated_at)
      VALUES (?, 'BUSINESS', 'Cong ty Khoi Phuc', 'cong ty khoi phuc', 'Anh Minh', '0909888777', '0909888777', 'ACTIVE', ?, ?)
    `).run(nextCode(db, 'CUSTOMER', now), now, now).lastInsertRowid);

    const mkFlow = (serviceType, payload, price) => {
      return dbmod.tx(db, () => {
        const reqId = sales.createRequest(db, {
          service_type: serviceType,
          source: 'INTERNAL',
          customer_name: 'Cong ty Khoi Phuc',
          contact_name: 'Anh Minh',
          phone: '0909888777',
          payload,
        }, sal);
        sales.linkCustomer(db, reqId, custId, sal);
        const quoteId = quoteDomain.createDraft(db, {
          requestId: reqId,
          validUntilDate: addDays(now, 7).slice(0, 10),
          terms: 'Recovery test terms',
          lines: [{ description: `Dich vu ${serviceType}`, qty_milli: 1000, unit_price: price }],
        }, sal);
        quoteDomain.sendQuote(db, quoteId, sal);
        return orderDomain.acceptQuoteAndCreateOrder(db, {
          quoteId,
          evidence: 'Email xac nhan',
          dueDate: addDays(now, 10).slice(0, 10),
        }, sal);
      });
    };

    const trn = mkFlow('TRANSPORT', {
      pickup_address: 'Kho 1',
      delivery_address: 'Kho 2',
      cargo_desc: 'Hang mau',
      weight_kg: 1000,
      pickup_at: addDays(now, 1),
    }, 2000000);

    const rnt = mkFlow('RENTAL', {
      vehicle_type: 'Xe tai 2 tan',
      capacity_kg: 2000,
      start_at: addDays(now, 2),
      end_at: addDays(now, 4),
      purpose: 'Van chuyen noi bo',
    }, 3000000);

    const whsFlow = mkFlow('WAREHOUSE', {
      cargo_desc: 'Hang luu kho',
      items: [{ item_name: 'Kien mau', unit: 'kien', qty: 50 }],
      expected_in_at: addDays(now, 1),
    }, 1500000);

    // Tao phieu nhap kho da POST + thanh toan + minh chung tren dia
    const lot = warehouse.loadLotByOrder(db, whsFlow.order.id);
    const docId = dbmod.tx(db, () => warehouse.createInboundDraft(db, {
      lotId: lot.id,
      lines: [{ lot_line_id: lot.lines[0].id, qty: 20 }],
      occurredAt: now,
    }, whs));
    dbmod.tx(db, () => warehouse.postInbound(db, { docId, occurredAt: now }, whs));

    dbmod.tx(db, () => payment.recordPayment(db, {
      orderId: trn.order.id,
      amount: 1000000,
      occurredAt: now,
      method: 'CASH',
      reference: null,
      note: 'Recovery test payment',
    }, fin));

    const tripRow = db.prepare('SELECT id FROM transport_trips WHERE order_id = ?').get(trn.order.id);
    fs.mkdirSync(srcUploadsDir, { recursive: true });
    const samplePdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf8');
    const storedName = 'recovery-proof.pdf';
    fs.writeFileSync(path.join(srcUploadsDir, storedName), samplePdf);
    db.prepare(`
      INSERT INTO evidence_files (entity_type, entity_id, phase, stored_name, original_name, mime, size_bytes, uploaded_by, uploaded_at)
      VALUES ('transport_trip', ?, 'PICKUP', ?, 'proof.pdf', 'application/pdf', ?, ?, ?)
    `).run(tripRow.id, storedName, samplePdf.length, sal.id, now);

    return {
      orderCodes: [trn.order.code, rnt.order.code, whsFlow.order.code],
      storedName,
      expectedCounts: {
        orders: db.prepare('SELECT COUNT(*) AS c FROM service_orders').get().c,
        trips: db.prepare('SELECT COUNT(*) AS c FROM transport_trips').get().c,
        rentals: db.prepare('SELECT COUNT(*) AS c FROM rental_records').get().c,
        lots: db.prepare('SELECT COUNT(*) AS c FROM warehouse_lots').get().c,
        docs: db.prepare('SELECT COUNT(*) AS c FROM warehouse_documents').get().c,
        payments: db.prepare('SELECT COUNT(*) AS c FROM payments').get().c,
        evidences: db.prepare('SELECT COUNT(*) AS c FROM evidence_files').get().c,
      },
    };
  } finally {
    db.close();
  }
}

function runRecoveryTest() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'logistics-recovery-'));
  const startedAt = Date.now();
  try {
    const srcDb = path.join(workDir, 'source', 'app.db');
    const srcUploads = path.join(workDir, 'source', 'uploads');
    const backupDir = path.join(workDir, 'backup');
    const dstDb = path.join(workDir, 'restored', 'app.db');
    const dstUploads = path.join(workDir, 'restored', 'uploads');

    const seeded = seedIsolatedSource(srcDb, srcUploads);
    const backupRes = runBackup({ dbFile: srcDb, uploadsDir: srcUploads, outDir: backupDir });
    const restoreRes = runRestore({ backupDir, targetDb: dstDb, targetUploads: dstUploads, force: true });
    const rtoMs = Date.now() - startedAt;
    const rpoMs = Math.max(0, Date.now() - Date.parse(backupRes.manifest.created_at));

    assert(rpoMs <= 24 * 3600 * 1000, `RPO vuot qua 24h (${rpoMs}ms)`);
    assert(rtoMs <= 8 * 3600 * 1000, `RTO vuot qua 8h (${rtoMs}ms)`);

    const db = new DatabaseSync(dstDb);
    try {
      const integrity = db.prepare('PRAGMA integrity_check').get();
      assert.equal(integrity.integrity_check, 'ok', 'integrity_check sau restore phai ok');
      const fk = db.prepare('PRAGMA foreign_key_check').all();
      assert.equal(fk.length, 0, 'foreign_key_check sau restore phai rong');

      const byType = db.prepare(
        'SELECT service_type, COUNT(*) AS c FROM service_orders GROUP BY service_type'
      ).all();
      const map = new Map(byType.map((r) => [r.service_type, r.c]));
      assert((map.get('TRANSPORT') || 0) >= 1, 'Phai doi chieu duoc >= 1 don TRANSPORT');
      assert((map.get('RENTAL') || 0) >= 1, 'Phai doi chieu duoc >= 1 don RENTAL');
      assert((map.get('WAREHOUSE') || 0) >= 1, 'Phai doi chieu duoc >= 1 don WAREHOUSE');

      assert.equal(db.prepare('SELECT COUNT(*) AS c FROM service_orders').get().c, seeded.expectedCounts.orders);
      assert.equal(db.prepare('SELECT COUNT(*) AS c FROM transport_trips').get().c, seeded.expectedCounts.trips);
      assert.equal(db.prepare('SELECT COUNT(*) AS c FROM rental_records').get().c, seeded.expectedCounts.rentals);
      assert.equal(db.prepare('SELECT COUNT(*) AS c FROM warehouse_lots').get().c, seeded.expectedCounts.lots);
      assert.equal(db.prepare('SELECT COUNT(*) AS c FROM warehouse_documents').get().c, seeded.expectedCounts.docs);
      assert.equal(db.prepare('SELECT COUNT(*) AS c FROM payments').get().c, seeded.expectedCounts.payments);
      assert.equal(db.prepare('SELECT COUNT(*) AS c FROM evidence_files').get().c, seeded.expectedCounts.evidences);

      const evRows = db.prepare('SELECT stored_name FROM evidence_files').all();
      for (const ev of evRows) {
        assert(
          fs.existsSync(path.join(dstUploads, ev.stored_name)),
          `File minh chung phai ton tai sau restore: ${ev.stored_name}`
        );
      }
    } finally {
      db.close();
    }

    return {
      ok: true,
      rpoMs,
      rtoMs,
      dbSha256: restoreRes.manifest.db_sha256,
      uploadsCount: restoreRes.manifest.uploads_count,
      reconciledOrders: seeded.orderCodes,
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

if (require.main === module) {
  try {
    const res = runRecoveryTest();
    console.log('[test-recovery] PASS');
    console.log(`  RPO=${res.rpoMs}ms (<= 86400000ms), RTO=${res.rtoMs}ms (<= 28800000ms)`);
    console.log(`  DB SHA-256=${res.dbSha256}, uploads=${res.uploadsCount}`);
    console.log(`  Reconciled orders (TRANSPORT/RENTAL/WAREHOUSE): ${res.reconciledOrders.join(', ')}`);
  } catch (err) {
    console.error('[test-recovery] FAIL:', err);
    process.exit(1);
  }
}

module.exports = { runRecoveryTest };
