'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const H = require('./harness');
const F = require('./fixtures');

test('real React session and orders, ADM catalog, and WAA audit on SQLite', async (t) => {
  const data = H.freshDb();
  const { db } = data;
  const seed = H.seedBase(db);
  const sale = F.makeOrderFlow(db, seed, {
    serviceType: 'TRANSPORT', customerId: seed.customers.a, payload: F.TRANSPORT_PAYLOAD, actor: seed.users.sal,
  });
  let eod;
  const py = express();
  py.use(express.json());
  py.post('/v1/waa/05', (req, res) => {
    eod = req.body.eod_metrics;
    res.json({ ok: true, data: { agent_code: 'WAA-05', provider_mode: 'fallback', trace: [] } });
  });
  const pyServer = py.listen(0, '127.0.0.1');
  await once(pyServer, 'listening');
  const env = { ...process.env };
  process.env.AI_PYTHON_ENABLED = '1';
  process.env.AI_ENABLED = '1';
  process.env.AI_WAA_ENABLED = '1';
  process.env.AI_PYTHON_URL = `http://127.0.0.1:${pyServer.address().port}`;

  const app = require('../src/app').createApp({ db });
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    await Promise.all([server, pyServer].map((s) => new Promise((resolve) => s.close(resolve))));
    app.close();
    db.close();
    fs.rmSync(data.dir, { recursive: true, force: true });
    for (const key of ['AI_PYTHON_URL', 'AI_PYTHON_ENABLED', 'AI_ENABLED', 'AI_WAA_ENABLED']) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  });
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  const cookie = (r) => r.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
  const get = (p, jar = '', accept = 'application/json') => fetch(url + p, { redirect: 'manual', headers: { Accept: accept, cookie: jar } });
  const post = (p, jar, body, accept = 'application/json') => fetch(url + p, {
    method: 'POST', redirect: 'manual',
    headers: { Accept: accept, cookie: jar, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  async function login(username) {
    const s = await get('/api/ops/session');
    const initial = await s.json();
    const r = await post('/auth/login', cookie(s), { username, password: 'Test@12345', _csrf: initial.csrf });
    assert.equal(r.status, 200);
    const jar = cookie(r);
    assert.ok(jar);
    return { jar, ...(await (await get('/api/ops/session', jar)).json()) };
  }

  assert.equal((await get('/health')).status, 200);
  assert.equal((await get('/api/ops/orders')).status, 401);
  const sal = await login('sal');
  assert.equal(sal.user.canReadOrders, true);
  const orders = await (await get('/api/ops/orders', sal.jar)).json();
  assert.deepEqual(orders.orders.map(({ id }) => id), [sale.orderId]);
  const detail = await (await get(`/api/ops/orders/${sale.orderId}`, sal.jar)).json();
  assert.equal(detail.order.code, sale.order.code);
  assert.equal(detail.order.snapshot_json, undefined);
  if (fs.existsSync(path.resolve(__dirname, '../frontend/dist/index.html'))) {
    const html = await get(`/ops-ui/orders/${sale.orderId}`, sal.jar, 'text/html');
    assert.equal(html.status, 200);
    const source = (await html.text()).match(/src="(\/ops-ui\/assets\/[^"]+\.js)"/)?.[1];
    assert.ok(source);
    assert.equal((await get(source, sal.jar, '*/*')).status, 200);
  }

  const adm = await login('adm');
  assert.equal(adm.user.canReadOrders, false);
  assert.equal((await get('/api/ops/orders', adm.jar)).status, 403);
  assert.equal((await get('/app/admin/catalog', adm.jar, 'text/html')).status, 200);
  assert.equal((await get('/app/admin/catalog', sal.jar, 'text/html')).status, 403);
  const unitBase = '/app/admin/catalog/units';
  const saveUnit = (urlPath, payload) => post(urlPath, adm.jar, { ...payload, _csrf: adm.csrf }, 'text/html');
  assert.equal((await saveUnit(unitBase, { code: 'UNIT-TEST', name: 'Kiện thử' })).status, 302);
  const unit = db.prepare("SELECT * FROM cargo_units WHERE code = 'UNIT-TEST'").get();
  assert.ok(unit);
  assert.equal((await saveUnit(unitBase + '/' + unit.id, { name: 'Kiện mới', version: unit.version })).status, 302);
  assert.equal((await saveUnit(unitBase + '/' + unit.id + '/status', { status: 'INACTIVE' })).status, 302);
  const updated = db.prepare('SELECT * FROM cargo_units WHERE id = ?').get(unit.id);
  assert.equal(updated.name, 'Kiện mới');
  assert.equal(updated.status, 'INACTIVE');
  assert.equal(db.prepare("SELECT count(*) AS n FROM audit_log WHERE entity_type = 'catalog_unit' AND entity_id = ?").get(String(unit.id)).n, 3);

  const fin = await login('fin');
  const response = await post('/app/api/ai/waa/05', fin.jar, { _csrf: fin.csrf, overdue_rentals_count: 999 });
  assert.equal(response.status, 200);
  assert.equal(eod.overdue_rentals_count, 0);
  assert.equal(eod.missing_evidence_count, null);
  const run = db.prepare("SELECT use_case, output_json FROM ai_runs WHERE use_case = 'WAA-05'").get();
  assert.equal(JSON.parse(run.output_json).agent_code, 'WAA-05');
});
