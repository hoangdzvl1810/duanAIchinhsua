'use strict';
/**
 * E2E A-Z Test Suite for Stage 2 Agents (WAA-01 .. WAA-05) via a configured OpenAI-compatible gateway.
 * Tests:
 * - Real AI gateway (AI_GATEWAY_URL, AI_GATEWAY_KEY, AI_MODEL)
 * - Real Python ai_service (http://127.0.0.1:8000)
 * - Real Node.js Express server (http://127.0.0.1:3000)
 * - Common Agent Contract, pending_action (approve/reject/expire/RBAC/idempotency),
 *   audit trace (no CoT), kill switch + manual fallback.
 */

const { spawn } = require('node:child_process');
const path = require('node:path');
const assert = require('node:assert');
const { existsSync } = require('node:fs');

const envPath = path.join(__dirname, '..', '.env');
if (existsSync(envPath)) process.loadEnvFile(envPath);

const nodePort = process.env.AI_E2E_NODE_PORT || '3000';
const pythonPort = process.env.AI_PYTHON_PORT || '8000';
const BASE_NODE = `http://127.0.0.1:${nodePort}`;
const BASE_PY = `http://127.0.0.1:${pythonPort}`;

class Jar {
  constructor() { this.cookies = new Map(); }
  absorb(res) {
    const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of raw) {
      const [pair] = c.split(';');
      const idx = pair.indexOf('=');
      if (idx > 0) this.cookies.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    }
  }
  header() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

async function loginAs(username, password) {
  const jar = new Jar();
  const lp = await fetch(`${BASE_NODE}/auth/login`);
  jar.absorb(lp);
  const html = await lp.text();
  const m = html.match(/name="_csrf" value="([^"]+)"/);
  const csrf = m ? m[1] : '';

  const res = await fetch(`${BASE_NODE}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: jar.header() },
    body: new URLSearchParams({ _csrf: csrf, username, password }).toString(),
    redirect: 'manual',
  });
  jar.absorb(res);
  assert.strictEqual(res.status, 302, `Login failed for ${username}`);

  const appPage = await fetch(`${BASE_NODE}/app`, { headers: { cookie: jar.header() } });
  const appHtml = await appPage.text();
  const m2 = appHtml.match(/name="_csrf" value="([^"]+)"/) || appHtml.match(/data-csrf="([^"]+)"/);
  return { jar, csrf: m2 ? m2[1] : csrf };
}

async function postJson(session, urlPath, body) {
  const res = await fetch(`${BASE_NODE}${urlPath}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'accept': 'application/json',
      cookie: session.jar.header(),
      'x-csrf-token': session.csrf,
    },
    body: JSON.stringify({ ...body, _csrf: session.csrf }),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: res.status, json, text };
}

async function waitForUrl(url, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return true;
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

async function main() {
  if (!process.env.AI_GATEWAY_URL?.trim()) {
    throw new Error('Cấu hình AI_GATEWAY_URL (và AI_MODEL, AI_GATEWAY_KEY nếu cần) trong .env hoặc môi trường trước khi chạy kiểm thử AI.');
  }
  const results = [];
  function pass(id, desc, detail = '') {
    results.push({ id, status: 'PASS', desc, detail });
    console.log(`  PASS  ${id.padEnd(22)} ${desc}${detail ? ' -> ' + detail : ''}`);
  }

  console.log('======================================================================');
  console.log('KIEM THU A-Z AGENT STAGE 2 (WAA-01..05) QUA AI GATEWAY');
  console.log('======================================================================');

  // 1. Start Python ai_service with the configured gateway
  const pyProc = spawn('python', ['ai_service/server.py'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      AI_TIMEOUT_MS: process.env.AI_TIMEOUT_MS || '25000',
      AI_PYTHON_HOST: '127.0.0.1',
      AI_PYTHON_PORT: pythonPort,
      AI_PY_QUIET: '1',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });

  // 2. Start Node server
  const nodeProc = spawn(process.execPath, ['--experimental-sqlite', 'src/server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: nodePort,
      LEGACY_EJS_UI: '1',
      AI_PYTHON_URL: BASE_PY,
      AI_PYTHON_TIMEOUT_MS: '60000',
      LOG_REQUESTS: '0',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });

  try {
    await waitForUrl(`${BASE_PY}/health`, 12000);
    await waitForUrl(`${BASE_NODE}/auth/login`, 12000);

    // Check Common Tool Contracts on /health
    const healthRes = await (await fetch(`${BASE_PY}/health`)).json();
    assert.strictEqual(healthRes.llm_configured, true, 'AI gateway must be configured');
    assert(Array.isArray(healthRes.common_tool_contracts) && healthRes.common_tool_contracts.length >= 4);
    for (const tc of healthRes.common_tool_contracts) {
      for (const k of ['name', 'purpose', 'schema', 'permissions', 'impact', 'idempotency_key', 'expected_errors', 'timeout_ms']) {
        assert(tc[k] !== undefined, `Tool ${tc.name} missing ${k}`);
      }
    }
    pass('CONTRACT-01', 'Common Tool Contracts & AI gateway config', `model=${healthRes.llm_model}, tools=${healthRes.common_tool_contracts.length}`);

    const sal = await loginAs('sal', 'Sal@12345');
    const dsp = await loginAs('dsp', 'Dsp@12345');
    const fin = await loginAs('fin', 'Fin@12345');
    const mgr = await loginAs('mgr', 'Mgr@12345');

    // WAA-01 (SAL)
    const w1 = await postJson(sal, '/app/api/ai/waa/run', {
      raw_text: 'Can van chuyen 1500 kg vai cuon tu Tan Binh di Binh Duong ngay mai, LH Anh Hung 0909123456',
      service_type_hint: 'TRANSPORT',
    });
    assert.strictEqual(w1.status, 200, `WAA-01 status ${w1.status}`);
    assert.strictEqual(w1.json.data.status, 'AWAITING_SAL_APPROVAL', `WAA-01 data: ${JSON.stringify(w1.json.data)}`);
    assert(Array.isArray(w1.json.data.trace) && w1.json.data.trace.length > 0);
    pass('WAA-01-AZ', 'SAL chay Agent hoan thien yeu cau (AWAITING_SAL_APPROVAL)', `steps=${w1.json.data.trace.length}`);

    // WAA-02 (DSP -> MGR approve)
    const idemKey = `test-waa02-${Date.now()}`;
    const w2 = await postJson(dsp, '/app/api/ai/waa/02', {
      trip_id: 1,
      incident_text: 'Xe bi tai nan nhe o nga tu Binh Phuoc, rach seal thung hang, can xu ly gap',
      idempotency_key: idemKey,
    });
    assert.strictEqual(w2.status, 200, `WAA-02 status ${w2.status}: ${w2.text}`);
    assert.strictEqual(w2.json.data.agent_code, 'WAA-02');
    assert.strictEqual(w2.json.data.escalate_to, 'MGR');
    assert.strictEqual(w2.json.data.provider_mode, 'llm', 'WAA-02 must use the configured LLM');
    assert(w2.json.pending_action && w2.json.pending_action.status === 'PENDING');
    const pa2Id = w2.json.pending_action.id;
    pass('WAA-02-AZ', 'DSP chay WAA-02 qua AI gateway (escalate MGR + pending_action)', `provider=${w2.json.data.provider_mode}, pa=${pa2Id}`);

    // Idempotency check
    const w2Dup = await postJson(dsp, '/app/api/ai/waa/02', {
      trip_id: 1,
      incident_text: 'Xe bi tai nan nhe o nga tu Binh Phuoc',
      idempotency_key: idemKey,
    });
    assert.strictEqual(w2Dup.json.pending_action.id, pa2Id, 'Idempotency must return same pending_action');
    pass('CONTRACT-IDEM', 'Idempotency key ngan tao trung pending_action', `pa=${pa2Id}`);

    // RBAC check: DSP cannot approve MGR pending_action
    const badApprove = await postJson(dsp, `/app/api/ai/pending-actions/${pa2Id}/decide`, {
      decision: 'APPROVED',
      note: 'DSP tu duyet',
    });
    assert.strictEqual(badApprove.status, 403, 'DSP must be forbidden to approve MGR action');
    pass('PA-RBAC-403', 'Chan DSP tu duyet pending_action cua MGR (403)', 'HTTP 403');

    // MGR approves WAA-02 pending_action
    const mgrApprove = await postJson(mgr, `/app/api/ai/pending-actions/${pa2Id}/decide`, {
      decision: 'APPROVED',
      note: 'MGR da xac nhan bien ban su co',
    });
    assert.strictEqual(mgrApprove.status, 200);
    assert.strictEqual(mgrApprove.json.data.status, 'APPROVED');
    pass('PA-APPROVE', 'MGR phe duyet pending_action thanh cong', `pa=${pa2Id} -> APPROVED`);

    // WAA-03 (SAL -> MGR reject)
    const w3 = await postJson(sal, '/app/api/ai/waa/03', {
      order_id: 1,
      complaint_text: 'Khach khieu nai giao hang tre va doi boi thuong 5 trieu dong',
    });
    assert.strictEqual(w3.status, 200);
    assert.strictEqual(w3.json.data.requires_mgr_review, true);
    assert.strictEqual(w3.json.data.provider_mode, 'llm', 'WAA-03 must use the configured LLM');
    const pa3Id = w3.json.pending_action.id;
    const mgrReject = await postJson(mgr, `/app/api/ai/pending-actions/${pa3Id}/decide`, {
      decision: 'REJECTED',
      note: 'Chuyen bo phan phap che xu ly rieng',
    });
    assert.strictEqual(mgrReject.status, 200);
    assert.strictEqual(mgrReject.json.data.status, 'REJECTED');
    pass('WAA-03-AZ', 'SAL chay WAA-03 qua AI gateway + MGR tu choi pending_action', `provider=${w3.json.data.provider_mode}, pa=${pa3Id} -> REJECTED`);

    // WAA-04 (SAL -> Expired pending_action)
    const w4 = await postJson(sal, '/app/api/ai/waa/04', {
      order_id: 1,
      change_request: 'Khach muon huy don hang nay',
      expires_in_minutes: -5,
    });
    assert.strictEqual(w4.status, 200);
    assert.strictEqual(w4.json.data.decision_class, 'BLOCKED');
    assert.strictEqual(w4.json.data.provider_mode, 'llm', 'WAA-04 must use the configured LLM');
    const pa4Id = w4.json.pending_action.id;
    const expApprove = await postJson(mgr, `/app/api/ai/pending-actions/${pa4Id}/decide`, {
      decision: 'APPROVED',
      note: 'Thu duyet ban het han',
    });
    assert.strictEqual(expApprove.status, 409, 'Expired pending_action must return 409 INVALID_STATE');
    pass('WAA-04-AZ', 'WAA-04 chan huy don theo BR-15 + chan duyet pending_action het han (EXPIRED)', `pa=${pa4Id} -> 409`);

    // WAA-05 (FIN -> MGR approve)
    const w5 = await postJson(fin, '/app/api/ai/waa/05', {
      missing_evidence_count: 1,
      overdue_rentals_count: 1,
    });
    assert.strictEqual(w5.status, 200);
    assert.strictEqual(w5.json.data.agent_code, 'WAA-05');
    assert.strictEqual(w5.json.data.provider_mode, 'llm', 'WAA-05 must use the configured LLM');
    pass('WAA-05-AZ', 'FIN chay WAA-05 doi soat cuoi ngay qua AI gateway', `exceptions=${w5.json.data.total_exceptions}`);

    // Kill Switch & Manual Fallback
    const ksOn = await postJson(mgr, '/app/api/ai/kill-switch', {
      feature: 'waa',
      active: true,
      reason: 'Kiem thu kill switch E2E',
    });
    assert.strictEqual(ksOn.status, 200);
    const blockedW2 = await postJson(dsp, '/app/api/ai/waa/02', {
      trip_id: 1,
      incident_text: 'Test khi kill switch bat',
    });
    assert.strictEqual(blockedW2.status, 503);
    assert.strictEqual(blockedW2.json.fallback_manual, true);

    const manualPage = await fetch(`${BASE_NODE}/app/sales/requests/new`, { headers: { cookie: sal.jar.header() } });
    assert.strictEqual(manualPage.status, 200, 'Manual workflow must still work when kill switch is active');

    await postJson(mgr, '/app/api/ai/kill-switch', { feature: 'waa', active: false, reason: 'Mo lai sau test' });
    pass('KILL-SWITCH', 'Kill switch ngat Agent (503) va quy trinh thu cong van hoat dong 200', 'OK');

    console.log('======================================================================');
    console.log(`KET QUA AGENT A-Z: ${results.length}/${results.length} PASS, 0 FAIL`);
    console.log('======================================================================');
  } finally {
    try { pyProc.kill(); } catch { /* ignore */ }
    try { nodeProc.kill(); } catch { /* ignore */ }
  }
}

main().catch((err) => {
  console.error('AGENT A-Z TEST FAILED:', err);
  process.exit(1);
});
