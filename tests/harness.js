'use strict';
/**
 * Harness test: tao DB tam, chay domain truc tiep (khong qua HTTP).
 * Moi test ghi ket qua theo dinh dang 08 muc 1: ma test, requirement,
 * dieu kien dau, input, ket qua mong doi, ket qua thuc te, pass/fail.
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const dbmod = require('../src/db');
const auth = require('../src/lib/auth');
const { nowIso, addDays, addMinutes } = require('../src/lib/time');
const { nextCode } = require('../src/lib/ids');

const results = [];
let current = null;

function suite(name) {
  console.log(`\n=== ${name} ===`);
}

function test(id, requirement, description, fn) {
  current = { id, requirement, description, status: 'FAIL', error: null, detail: null };
  try {
    const detail = fn();
    current.status = 'PASS';
    current.detail = detail || null;
    console.log(`  PASS  ${id}  ${description}`);
  } catch (err) {
    current.status = 'FAIL';
    current.error = err.message;
    console.log(`  FAIL  ${id}  ${description}`);
    console.log(`        -> ${err.message}`);
  }
  results.push(current);
  current = null;
}

/** Khang dinh don gian. */
function assert(cond, message) {
  if (!cond) throw new Error(message);
}

function assertEqual(actual, expected, label) {
  if (actual !== expected) {
    throw new Error(`${label}: mong doi ${JSON.stringify(expected)}, nhan ${JSON.stringify(actual)}`);
  }
}

/** Khang dinh mot ham nem loi, va (tuy chon) khop ma loi. */
function assertThrows(fn, expectedCode, label) {
  try {
    fn();
  } catch (err) {
    if (expectedCode && err.code !== expectedCode) {
      throw new Error(`${label}: mong doi ma loi ${expectedCode}, nhan ${err.code} (${err.message})`);
    }
    return err;
  }
  throw new Error(`${label}: mong doi nem loi nhung khong nem`);
}

// ------------------------------------------------------------ Setup

function freshDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logistics-test-'));
  const file = path.join(dir, 'test.db');
  const db = dbmod.open(file);
  dbmod.initSchema(db);
  return { db, dir, file };
}

/** Tao bo du lieu toi thieu va tra ve id. */
function seedBase(db) {
  const now = nowIso();
  const insUser = db.prepare(`
    INSERT INTO users (username, display_name, password_hash, status, must_change_password, created_at)
    VALUES (?, ?, ?, 'ACTIVE', 0, ?)
  `);
  const insRole = db.prepare('INSERT INTO user_roles (user_id, role_code) VALUES (?, ?)');

  const mk = (username, name, roles) => {
    const info = insUser.run(username, name, auth.hashPassword('Test@12345'), now);
    const id = Number(info.lastInsertRowid);
    for (const r of roles) insRole.run(id, r);
    return { id, display_name: name, username, roles, status: 'ACTIVE' };
  };

  const users = {
    sal: mk('sal', 'Sale User', ['SAL']),
    dsp: mk('dsp', 'Dispatch User', ['DSP']),
    whs: mk('whs', 'Warehouse User', ['WHS']),
    fin: mk('fin', 'Finance User', ['FIN']),
    mgr: mk('mgr', 'Manager User', ['MGR']),
    adm: mk('adm', 'Admin User', ['ADM']),
    dual: mk('dual', 'Dual User', ['SAL', 'WHS']),
  };

  const insCust = db.prepare(`
    INSERT INTO customers (code, type, name, contact_name, phone, phone_norm, email, address, status, created_at, updated_at)
    VALUES (?, 'BUSINESS', ?, ?, ?, ?, NULL, NULL, ?, ?, ?)
  `);
  const mkCust = (name, phone, status = 'ACTIVE') => {
    const code = nextCode(db, 'CUSTOMER', now);
    const info = insCust.run(code, name, name, phone, phone.replace(/\D/g, ''), status, now, now);
    return Number(info.lastInsertRowid);
  };
  const customers = {
    a: mkCust('Khach A', '0901111111'),
    b: mkCust('Khach B', '0902222222'),
    inactive: mkCust('Khach Ngung', '0903333333', 'INACTIVE'),
  };

  const insVeh = db.prepare(`
    INSERT INTO vehicles (plate, plate_norm, type, capacity_kg, description, status, created_at)
    VALUES (?, ?, ?, ?, NULL, ?, ?)
  `);
  const mkVeh = (plate, cap, status = 'ACTIVE') => {
    const norm = plate.toUpperCase().replace(/[\s.\-]/g, '');
    const info = insVeh.run(plate, norm, 'Xe tai', cap, status, now);
    return Number(info.lastInsertRowid);
  };
  const vehicles = {
    small: mkVeh('51C-100.01', 1000),
    big: mkVeh('51C-200.02', 2000),
    huge: mkVeh('51C-500.05', 5000),
    maint: mkVeh('51C-300.03', 2000, 'MAINTENANCE'),
    inactive: mkVeh('51C-400.04', 2000, 'INACTIVE'),
  };

  const insDrv = db.prepare(`
    INSERT INTO drivers (code, name, phone, status, created_at) VALUES (?, ?, ?, ?, ?)
  `);
  const mkDrv = (code, name, status = 'ACTIVE') => {
    const info = insDrv.run(code, name, '0900000000', status, now);
    return Number(info.lastInsertRowid);
  };
  const drivers = {
    d1: mkDrv('TX-01', 'Tai xe 1'),
    d2: mkDrv('TX-02', 'Tai xe 2'),
    inactive: mkDrv('TX-03', 'Tai xe nghi', 'INACTIVE'),
  };

  return { users, customers, vehicles, drivers };
}

module.exports = {
  suite, test, assert, assertEqual, assertThrows,
  freshDb, seedBase, results,
  dbmod, auth, nowIso, addDays, addMinutes, nextCode,
};
