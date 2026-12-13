'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const makeAiRoutes = require('../src/routes/ai');

test('WAA-02/03/04 reject missing and unknown records before any AI request', async (t) => {
  const ids = [];
  const db = {
    prepare: () => ({
      get(id) {
        ids.push(id);
        return undefined;
      },
    }),
  };
  const realFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', () => {
    throw new Error('The AI service must not be called without a valid record.');
  });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 1, roles: [req.path.endsWith('/02') ? 'DSP' : 'SAL'] };
    next();
  });
  app.use(makeAiRoutes(db));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  for (const [code, key] of [['02', 'trip_id'], ['03', 'order_id'], ['04', 'order_id']]) {
    for (const [body, status] of [[{}, 400], [{ [key]: true }, 400], [{ [key]: '1.5' }, 400], [{ [key]: '1234' }, 404]]) {
      const response = await realFetch(`http://127.0.0.1:${server.address().port}/api/ai/waa/${code}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      assert.equal(response.status, status, `WAA-${code}`);
      assert.equal((await response.json()).ok, false);
    }
  }
  assert.deepEqual(ids, [1234, 1234, 1234]);
  assert.equal(globalThis.fetch.mock.callCount(), 0);
});
