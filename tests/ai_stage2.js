'use strict';
/**
 * Kiem thu Stage 2 AI (Thuan Python AI/Agent Service + Node.js Bridge, RBAC, Observability).
 */

const http = require('node:http');
const net = require('node:net');
const { spawn } = require('node:child_process');
const path = require('node:path');
const H = require('./harness');
const { createApp } = require('../src/app');
const oka = require('../src/ai/oka');
const knowledge = require('../src/ai/knowledge');
const gateway = require('../src/ai/gateway');
const pythonClient = require('../src/ai/python-client');

const { assert, assertEqual } = H;

async function testAsync(id, requirement, description, fn) {
  const rec = { id, requirement, description, status: 'FAIL', error: null, detail: null };
  try {
    const detail = await fn();
    rec.status = 'PASS';
    rec.detail = detail || null;
    console.log(`  PASS  ${id}  ${description}`);
  } catch (err) {
    rec.status = 'FAIL';
    rec.error = err.message;
    console.log(`  FAIL  ${id}  ${description}`);
    console.log(`        -> ${err.message}`);
  }
  H.results.push(rec);
}

function cookieHeader(setCookies) {
  return (setCookies || []).map((c) => c.split(';')[0]).join('; ');
}

async function httpReq(baseUrl, pathStr, { method = 'GET', cookie = '', headers = {}, body = null } = {}) {
  const res = await fetch(`${baseUrl}${pathStr}`, {
    method,
    redirect: 'manual',
    headers: {
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body,
  });
  const text = await res.text();
  const setCookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return { status: res.status, text, headers: res.headers, setCookies };
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function run() {
  H.suite('Stage 2 AI - Pure Python Bridge, RBAC & Observability');

  await testAsync('AI-OKA-RBAC', 'OKA-01 / AI-NFR-05',
    'Node.js RBAC chan SAL mo source chunk ADM (POL-ADM-001)', async () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);
      knowledge.syncKnowledgeBase(db, { force: true });

      const admChunk = db.prepare(`
        SELECT c.id FROM knowledge_chunks c WHERE c.doc_code = 'POL-ADM-001' LIMIT 1
      `).get();
      assert(admChunk, 'Co chunk POL-ADM-001');

      const salAccess = oka.getChunkSource(db, admChunk.id, base.users.sal);
      assertEqual(salAccess.allowed, false, 'SAL bi chan khi mo truc tiep chunk ADM');
      const admAccess = oka.getChunkSource(db, admChunk.id, base.users.adm);
      assertEqual(admAccess.allowed, true, 'ADM mo duoc chunk POL-ADM-001');
    });

  await testAsync('AI-NFR-01_04_07', 'AI-NFR-01 / 04 / 07',
    'Che PII trong ai_runs, luu ai_feedback va hoat dong kill switch AI_ENABLED=0', async () => {
      const { db } = H.freshDb();
      const base = H.seedBase(db);

      const masked = gateway.maskSensitiveForLog('Cty ABC sdt 0909888777 email test@example.vn can van tai 500 kg');
      assert(!masked.includes('0909888777'), 'Log che SDT nhay cam');
      assert(!masked.includes('test@example.vn'), 'Log che email nhay cam');

      const runId = gateway.recordRun(db, {
        useCase: 'SRI-01_04',
        providerMode: 'PYTHON_LLM',
        status: 'OK',
        actor: base.users.sal,
        inputRef: masked,
        outputSummary: { service_type: 'TRANSPORT' },
      });
      const runRow = db.prepare('SELECT * FROM ai_runs WHERE id = ?').get(runId);
      assert(runRow, 'Co ban ghi ai_runs');

      const fbId = gateway.recordFeedback(db, {
        runId,
        decision: 'ACCEPTED',
        note: 'OK',
        actor: base.users.sal,
      });
      assert(fbId > 0, 'Luu feedback thanh cong');

      const prev = process.env.AI_ENABLED;
      process.env.AI_ENABLED = '0';
      try {
        const disabledOut = await pythonClient.runSri(db, {
          rawText: 'test',
          actor: base.users.sal,
        });
        assertEqual(disabledOut.disabled, true, 'Kill switch chan goi AI va khong nem loi');
      } finally {
        if (prev === undefined) delete process.env.AI_ENABLED;
        else process.env.AI_ENABLED = prev;
      }
    });

  await testAsync('AI-OFFLINE-01', 'AI-NFR-02',
    'Khi Python AI Service chua chay, tra ve UNAVAILABLE khong chan luong thu cong', async () => {
      const closedPort = await getFreePort();
      const prevUrl = process.env.AI_PYTHON_URL;
      process.env.AI_PYTHON_URL = `http://127.0.0.1:${closedPort}`;
      try {
        const { db } = H.freshDb();
        const base = H.seedBase(db);

        const sriOut = await pythonClient.runSri(db, {
          rawText: 'Can van tai 1 tan',
          actor: base.users.sal,
        });
        assertEqual(sriOut.unavailable, true, 'SRI tra unavailable=true khi Python offline');
        assertEqual(sriOut.disabled, true, 'SRI disabled=true khi Python offline');
        assert(sriOut.message.includes('Python AI') || sriOut.message.includes('thủ công'), 'Thong bao ro cho phep nhap tay');

        const okaOut = await pythonClient.runOka(db, {
          question: 'Quy trinh SAL-04?',
          user: base.users.sal,
        });
        assertEqual(okaOut.unavailable, true, 'OKA tra unavailable=true khi Python offline');
      } finally {
        if (prevUrl === undefined) delete process.env.AI_PYTHON_URL;
        else process.env.AI_PYTHON_URL = prevUrl;
      }
    });

  await testAsync('AI-PY-01', 'SRI + OKA + WAA-01 HTTP',
    'Node.js Express goi Python AI/Agent HTTP API (SRI, OKA, WAA-01), RBAC 403 va luu ai_runs', async () => {
      const freePort = await getFreePort();

      const pyProc = spawn('python', [path.join(__dirname, '..', 'ai_service', 'server.py')], {
        env: {
          ...process.env,
          AI_PYTHON_HOST: '127.0.0.1',
          AI_PYTHON_PORT: String(freePort),
          AI_PY_QUIET: '1',
        },
        stdio: 'ignore',
      });

      const pyUrl = `http://127.0.0.1:${freePort}`;
      const deadline = Date.now() + 8000;
      let pyReady = false;
      while (Date.now() < deadline) {
        try {
          const r = await fetch(`${pyUrl}/health`);
          if (r.ok) {
            pyReady = true;
            break;
          }
        } catch {
          // retry shortly
        }
        await new Promise((r) => setTimeout(r, 120));
      }
      assert(pyReady, 'Python AI service khoi dong thanh cong');

      const prevPyUrl = process.env.AI_PYTHON_URL;
      const prevPyEn = process.env.AI_PYTHON_ENABLED;
      process.env.AI_PYTHON_URL = pyUrl;
      process.env.AI_PYTHON_ENABLED = '1';

      const { db } = H.freshDb();
      H.seedBase(db);
      const app = createApp({ db });
      const server = http.createServer(app);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address();
      const baseUrl = `http://127.0.0.1:${port}`;

      try {
        // 1. Public SRI qua Python
        const pubPage = await httpReq(baseUrl, '/yeu-cau');
        const pubCsrf = (pubPage.text.match(/name="_csrf" value="([^"]+)"/) || [])[1];
        const pubCookie = cookieHeader(pubPage.setCookies);
        const pubApi = await httpReq(baseUrl, '/api/public/ai/sri/analyze', {
          method: 'POST',
          cookie: pubCookie,
          headers: { 'Content-Type': 'application/json', 'x-csrf-token': pubCsrf, Accept: 'application/json' },
          body: JSON.stringify({ raw_text: 'Cty X 0911222333 can thue xe 2 tan ngay mai' }),
        });
        assertEqual(pubApi.status, 200, 'Public SRI API qua Python tra 200');
        const pubJson = JSON.parse(pubApi.text);
        assertEqual(pubJson.data.service_classification.value, 'RENTAL', 'Python phan loai RENTAL');

        // 2. Chua dang nhap goi /app/api/ai/oka/ask bi chan
        const unauth = await httpReq(baseUrl, '/app/api/ai/oka/ask', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ question: 'test' }),
        });
        assert(unauth.status === 401 || unauth.status === 302 || unauth.status === 403, 'Chua dang nhap bi chan');

        // 3. Dang nhap SAL
        const loginPage = await httpReq(baseUrl, '/auth/login');
        const loginCsrf = (loginPage.text.match(/name="_csrf" value="([^"]+)"/) || [])[1];
        const loginCookie = cookieHeader(loginPage.setCookies);
        const logged = await httpReq(baseUrl, '/auth/login', {
          method: 'POST',
          cookie: loginCookie,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ _csrf: loginCsrf, username: 'sal', password: 'Test@12345' }).toString(),
        });
        assertEqual(logged.status, 302, 'SAL dang nhap thanh cong');
        const salCookie = cookieHeader(logged.setCookies) || loginCookie;

        const astPage = await httpReq(baseUrl, '/app/assistant', { cookie: salCookie });
        assertEqual(astPage.status, 200, 'SAL mo duoc trang /app/assistant');
        const salCsrf = (astPage.text.match(/data-csrf="([^"]+)"/) || [])[1];

        // 4. OKA qua Python
        const okaResp = await httpReq(baseUrl, '/app/api/ai/oka/ask', {
          method: 'POST',
          cookie: salCookie,
          headers: { 'Content-Type': 'application/json', 'x-csrf-token': salCsrf, Accept: 'application/json' },
          body: JSON.stringify({ question: 'Quy trình lập báo giá SAL-04 thế nào?' }),
        });
        assertEqual(okaResp.status, 200, 'SAL hoi OKA qua Python thanh cong');
        const okaJson = JSON.parse(okaResp.text);
        assert(okaJson.data.citations.length >= 1, 'Co citation tra ve');

        // 5. SAL mo source ADM bi 403
        const admChunk = db.prepare("SELECT id FROM knowledge_chunks WHERE doc_code = 'POL-ADM-001' LIMIT 1").get();
        const forbiddenSrc = await httpReq(baseUrl, `/app/assistant/source/${admChunk.id}`, { cookie: salCookie });
        assertEqual(forbiddenSrc.status, 403, 'SAL mo source ADM bi 403');

        // 6. WAA-01 Agent qua Python
        const waaResp = await httpReq(baseUrl, '/app/api/ai/waa/run', {
          method: 'POST',
          cookie: salCookie,
          headers: { 'Content-Type': 'application/json', 'x-csrf-token': salCsrf, Accept: 'application/json' },
          body: JSON.stringify({ raw_text: 'Cty An Khang 0912345678 can van tai 2 tan hang tu KCN Tan Binh tphcm' }),
        });
        assertEqual(waaResp.status, 200, 'WAA-01 HTTP tra 200');
        const waaJson = JSON.parse(waaResp.text);
        assertEqual(waaJson.ok, true, 'WAA-01 ok=true');
        const agent = waaJson.data.agent || waaJson.data;
        assertEqual(agent.status, 'AWAITING_SAL_APPROVAL', 'WAA-01 dung o AWAITING_SAL_APPROVAL');
        const trace = agent.trace || agent.steps || [];
        assert(Array.isArray(trace) && trace.length === 5, 'WAA-01 chay du 5 buoc Agent');

        const waaRow = db.prepare("SELECT * FROM ai_runs WHERE use_case = 'WAA-01'").get();
        assert(waaRow, 'Ghi nhan ai_runs cho WAA-01');
      } finally {
        await new Promise((resolve) => server.close(resolve));
        if (typeof app.close === 'function') app.close();
        try { pyProc.kill(); } catch { /* ignore */ }
        if (prevPyUrl === undefined) delete process.env.AI_PYTHON_URL;
        else process.env.AI_PYTHON_URL = prevPyUrl;
        if (prevPyEn === undefined) delete process.env.AI_PYTHON_ENABLED;
        else process.env.AI_PYTHON_ENABLED = prevPyEn;
      }
    });
}

module.exports = { run };
