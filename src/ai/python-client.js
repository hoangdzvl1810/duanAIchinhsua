'use strict';
/**
 * HTTP Client & Bridge giao tiep voi Python AI & Agent Service (ai_service/server.py).
 * - Toan bo suy luan AI/Agent (SRI-01/04, OKA-01, WAA-01) chay bang Python qua REST API.
 * - Khi Python service chua bat hoac bi tat (AI-NFR-02 / AI-NFR-07):
 *   ghi nhan ai_runs va tra thong bao ro rang de nguoi dung tiep tuc nhap tay binh thuong.
 */

const gateway = require('./gateway');
const oka = require('./oka');
const knowledge = require('./knowledge');

function getConfig() {
  const enabled = process.env.AI_PYTHON_ENABLED !== '0';
  const rawUrl = process.env.AI_PYTHON_URL !== undefined
    ? String(process.env.AI_PYTHON_URL).trim()
    : 'http://127.0.0.1:8000';
  const url = rawUrl && rawUrl.toLowerCase() !== 'off' ? rawUrl.replace(/\/+$/, '') : '';
  const rawTimeout = Number(process.env.AI_PYTHON_TIMEOUT_MS || 30000);
  const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout >= 400 && rawTimeout <= 60000
    ? rawTimeout
    : 30000;
  return {
    enabled: enabled && Boolean(url),
    url,
    timeoutMs,
  };
}

async function callPython(pathStr, payload = null, { method = 'POST', timeoutMs = null } = {}) {
  const cfg = getConfig();
  if (!cfg.enabled) {
    return { ok: false, data: null, errorCode: 'PYTHON_DISABLED' };
  }

  const ac = new AbortController();
  const limitMs = timeoutMs || cfg.timeoutMs;
  const timer = setTimeout(() => ac.abort(), limitMs);

  try {
    const opts = {
      method,
      headers: { Accept: 'application/json' },
      signal: ac.signal,
    };
    if (method !== 'GET' && payload !== null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(payload);
    }

    const resp = await fetch(`${cfg.url}${pathStr}`, opts);
    clearTimeout(timer);

    if (!resp.ok) {
      return { ok: false, data: null, errorCode: `PYTHON_HTTP_${resp.status}` };
    }
    const json = await resp.json().catch(() => null);
    if (!json || !json.ok) {
      return { ok: false, data: null, errorCode: (json && json.error) || 'PYTHON_INVALID_RESPONSE' };
    }
    return { ok: true, data: json.data !== undefined ? json.data : json, errorCode: null };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      data: null,
      errorCode: err && err.name === 'AbortError' ? 'PYTHON_TIMEOUT' : 'PYTHON_UNREACHABLE',
    };
  }
}

async function checkHealth() {
  const cfg = getConfig();
  if (!cfg.enabled) {
    return { online: false, url: cfg.url, reason: 'PYTHON_DISABLED' };
  }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 1200);
  try {
    const resp = await fetch(`${cfg.url}/health`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: ac.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) {
      return { online: false, url: cfg.url, reason: `HTTP_${resp.status}` };
    }
    const json = await resp.json().catch(() => null);
    if (!json || !json.ok) {
      return { online: false, url: cfg.url, reason: 'BAD_HEALTH' };
    }
    return { online: true, url: cfg.url, info: json };
  } catch {
    clearTimeout(timer);
    return { online: false, url: cfg.url, reason: 'UNREACHABLE' };
  }
}

function reconcileCitationsWithDb(db, rawCitations, user) {
  if (!Array.isArray(rawCitations) || !rawCitations.length) return [];
  knowledge.ensureIndexed(db);
  const findStmt = db.prepare(`
    SELECT c.id, d.allowed_roles_json
    FROM knowledge_chunks c
    JOIN knowledge_documents d ON d.id = c.doc_id
    WHERE c.doc_code = ? AND c.doc_version = ? AND c.section_ref = ? AND c.doc_status = 'ACTIVE'
    LIMIT 1
  `);

  const verified = [];
  for (const c of rawCitations) {
    const local = findStmt.get(c.doc_code, String(c.version || c.doc_version || ''), c.section_ref);
    if (local) {
      if (!oka.userHasDocAccess(user, local.allowed_roles_json)) continue;
      verified.push({
        ...c,
        chunk_id: local.id,
        source_url: `/app/assistant/source/${local.id}`,
      });
    } else {
      verified.push(c);
    }
  }
  return verified;
}

async function runSri(db, { rawText, serviceTypeHint = null, actor = null, inputRef = null }) {
  const started = Date.now();
  if (!gateway.isEnabled('sri')) {
    const runId = gateway.recordRun(db, {
      useCase: 'SRI-01_04',
      modelVersion: 'disabled',
      promptVersion: 'sri-py-v1.0',
      providerMode: 'DISABLED',
      actor,
      inputRef: inputRef || rawText,
      output: { disabled: true },
      latencyMs: Date.now() - started,
      status: 'DISABLED',
    });
    return {
      run_id: runId,
      disabled: true,
      message: 'Tính năng AI chuẩn hóa & trích xuất đang tạm tắt theo cấu hình hệ thống (AI-NFR-07). Vui lòng nhập thủ công.',
    };
  }

  const pyRes = await callPython('/v1/sri/analyze', {
    raw_text: rawText,
    service_type_hint: serviceTypeHint,
  });

  if (!pyRes.ok || !pyRes.data) {
    const runId = gateway.recordRun(db, {
      useCase: 'SRI-01_04',
      modelVersion: 'python-unavailable',
      promptVersion: 'sri-py-v1.0',
      providerMode: 'OFFLINE_FALLBACK',
      actor,
      inputRef: inputRef || rawText,
      output: { unavailable: true, error: pyRes.errorCode },
      latencyMs: Date.now() - started,
      status: 'ERROR',
      errorCode: pyRes.errorCode,
    });
    return {
      run_id: runId,
      unavailable: true,
      disabled: true,
      message: 'Python AI Service chưa chạy. Vui lòng khởi động `npm run ai:py` hoặc tiếp tục nhập biểu mẫu thủ công bình thường.',
    };
  }

  const out = pyRes.data;
  if (out.disabled) {
    const runId = gateway.recordRun(db, {
      useCase: 'SRI-01_04',
      modelVersion: 'disabled',
      promptVersion: 'sri-py-v1.0',
      providerMode: 'DISABLED',
      actor,
      inputRef: inputRef || rawText,
      output: { disabled: true },
      latencyMs: out.latency_ms || (Date.now() - started),
      status: 'DISABLED',
    });
    return { ...out, run_id: runId };
  }

  const runId = gateway.recordRun(db, {
    useCase: 'SRI-01_04',
    modelVersion: out.model_version || 'python-offline-nlp-v1',
    promptVersion: out.prompt_version || 'sri-py-v1.0',
    providerMode: out.provider_mode || 'PYTHON_OFFLINE',
    actor,
    inputRef: inputRef || rawText,
    output: {
      engine: 'python',
      service: out.service_classification && out.service_classification.value,
      changes_count: (out.changes || []).length,
      extracted_keys: Object.keys(out.fields || {}),
    },
    latencyMs: out.latency_ms || (Date.now() - started),
    status: 'OK',
    errorCode: out.error_code || null,
  });
  return { ...out, run_id: runId, engine_source: 'PYTHON_API' };
}

async function runOka(db, { question, user }) {
  const started = Date.now();
  const indexVersion = knowledge.computeIndexVersion(db);
  if (!gateway.isEnabled('oka')) {
    const runId = gateway.recordRun(db, {
      useCase: 'OKA-01',
      modelVersion: 'disabled',
      promptVersion: 'oka-py-v1.1',
      indexVersion,
      providerMode: 'DISABLED',
      actor: user,
      inputRef: question,
      output: { disabled: true },
      latencyMs: Date.now() - started,
      status: 'DISABLED',
    });
    return {
      run_id: runId,
      disabled: true,
      answer: 'Trợ lý tri thức AI hiện đang tạm tắt theo cấu hình hệ thống (AI-NFR-07). Vui lòng tra cứu trực tiếp kho tài liệu Business_Documents.',
      citations: [],
      insufficient_evidence: true,
      superseded_warnings: [],
    };
  }

  const roles = user && Array.isArray(user.roles) ? user.roles : [];
  const pyRes = await callPython('/v1/oka/ask', {
    question,
    user_roles: roles,
  });

  if (!pyRes.ok || !pyRes.data) {
    const runId = gateway.recordRun(db, {
      useCase: 'OKA-01',
      modelVersion: 'python-unavailable',
      promptVersion: 'oka-py-v1.1',
      indexVersion,
      providerMode: 'OFFLINE_FALLBACK',
      actor: user,
      inputRef: question,
      output: { unavailable: true, error: pyRes.errorCode },
      latencyMs: Date.now() - started,
      status: 'ERROR',
      errorCode: pyRes.errorCode,
    });
    return {
      run_id: runId,
      unavailable: true,
      answer: 'Python AI Service chưa chạy. Vui lòng khởi động `npm run ai:py` hoặc mở trực tiếp danh sách tài liệu bên phải.',
      citations: [],
      insufficient_evidence: true,
      superseded_warnings: [],
      index_version: indexVersion,
      provider_mode: 'OFFLINE_FALLBACK',
    };
  }

  const out = pyRes.data;
  const citations = reconcileCitationsWithDb(db, out.citations, user);
  const runId = gateway.recordRun(db, {
    useCase: 'OKA-01',
    modelVersion: out.model_version || 'python-bm25-v1',
    promptVersion: out.prompt_version || 'oka-py-v1.1',
    indexVersion: out.index_version || indexVersion,
    providerMode: out.provider_mode || 'PYTHON_OFFLINE',
    actor: user,
    inputRef: question,
    output: {
      engine: 'python',
      insufficient_evidence: Boolean(out.insufficient_evidence),
      citation_ids: citations.map((c) => c.chunk_id),
      injection_suspected: Boolean(out.injection_suspected),
    },
    latencyMs: out.latency_ms || (Date.now() - started),
    status: out.disabled ? 'DISABLED' : 'OK',
    errorCode: out.error_code || null,
  });
  return { ...out, citations, run_id: runId, engine_source: 'PYTHON_API' };
}

async function runWaa(db, { rawText, serviceTypeHint = null, user }) {
  const started = Date.now();
  if (!gateway.isEnabled('sri') || !gateway.isEnabled('waa')) {
    const runId = gateway.recordRun(db, {
      useCase: 'WAA-01',
      modelVersion: 'disabled',
      promptVersion: 'waa-py-v1.0',
      providerMode: 'DISABLED',
      actor: user,
      inputRef: rawText,
      output: { disabled: true },
      latencyMs: Date.now() - started,
      status: 'DISABLED',
    });
    return {
      run_id: runId,
      disabled: true,
      status: 'DISABLED',
      message: 'Agent hoàn thiện yêu cầu (WAA-01) đang tạm tắt theo cấu hình hệ thống (AI-NFR-07). Vui lòng nhập thủ công.',
      trace: [],
    };
  }

  const roles = user && Array.isArray(user.roles) ? user.roles : ['SAL'];
  const pyRes = await callPython('/v1/waa/run', {
    raw_text: rawText,
    service_type_hint: serviceTypeHint,
    user_roles: roles,
  });

  if (!pyRes.ok || !pyRes.data) {
    const runId = gateway.recordRun(db, {
      useCase: 'WAA-01',
      modelVersion: 'python-unavailable',
      promptVersion: 'waa-py-v1.0',
      providerMode: 'OFFLINE_FALLBACK',
      actor: user,
      inputRef: rawText,
      output: { unavailable: true, error: pyRes.errorCode },
      latencyMs: Date.now() - started,
      status: 'ERROR',
      errorCode: pyRes.errorCode,
    });
    return {
      run_id: runId,
      unavailable: true,
      disabled: true,
      status: 'UNAVAILABLE',
      message: 'Python AI Service chưa chạy. Vui lòng khởi động `npm run ai:py` hoặc tiếp tục nhập biểu mẫu thủ công bình thường.',
      trace: [],
    };
  }

  const out = pyRes.data;
  const sopCitations = reconcileCitationsWithDb(db, out.sop_citations, user);
  const runId = gateway.recordRun(db, {
    useCase: 'WAA-01',
    modelVersion: out.model_version || 'python-offline-nlp-v1',
    promptVersion: out.prompt_version || 'waa-py-v1.0',
    providerMode: out.provider_mode || 'PYTHON_OFFLINE',
    actor: user,
    inputRef: rawText,
    output: {
      engine: 'python',
      status: out.status,
      steps_executed: out.steps_executed,
      service: out.service_classification && out.service_classification.value,
      missing_required: out.missing_required || [],
    },
    latencyMs: out.latency_ms || (Date.now() - started),
    status: out.disabled ? 'DISABLED' : 'OK',
    errorCode: out.error_code || null,
  });
  return { ...out, sop_citations: sopCitations, run_id: runId, engine_source: 'PYTHON_API' };
}

async function reindexAll(db) {
  const localSummary = knowledge.syncKnowledgeBase(db, { force: true });
  const pyRes = await callPython('/v1/knowledge/reindex', {});
  return {
    local: localSummary,
    pythonSynced: Boolean(pyRes.ok),
  };
}

module.exports = {
  getConfig,
  callPython,
  checkHealth,
  runSri,
  runOka,
  runWaa,
  reindexAll,
};
