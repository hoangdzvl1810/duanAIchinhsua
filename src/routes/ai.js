'use strict';
/**
 * Stage 2 AI Routes:
 * - OKA-01: /app/assistant, /app/assistant/source/:chunkId, /app/assistant/reindex, /app/api/ai/oka/ask
 * - SRI-01/04: /app/api/ai/sri/analyze
 * - Feedback: /app/api/ai/feedback
 */

const express = require('express');
const { requirePermission } = require('../middleware/auth');
const { E } = require('../lib/errors');
const gateway = require('../ai/gateway');
const oka = require('../ai/oka');
const knowledge = require('../ai/knowledge');
const pythonClient = require('../ai/python-client');
const pendingActions = require('../ai/pending-actions');
const { can } = require('../lib/rbac');

module.exports = function aiRoutes(db) {
  const router = express.Router();

  // Trang Tro ly tri thuc & Giam sat AI
  router.get('/assistant', requirePermission('ai.oka.use'), async (req, res, next) => {
    try {
      knowledge.ensureIndexed(db);
      const docs = oka.listAccessibleDocuments(db, req.user);
      const indexVersion = knowledge.computeIndexVersion(db);
      const canMonitor = can(req.user, 'ai.monitor.read');
      const canManageKnowledge = can(req.user, 'ai.knowledge.manage');
      const pyHealth = await pythonClient.checkHealth();

      let monitor = null;
      if (canMonitor) {
        const runsTotal = db.prepare('SELECT COUNT(*) AS c FROM ai_runs').get().c;
        const runsByUc = db.prepare(`
          SELECT use_case, provider_mode, status, COUNT(*) AS cnt, ROUND(AVG(latency_ms)) AS avg_ms
          FROM ai_runs GROUP BY use_case, provider_mode, status
        `).all();
        const fbSummary = db.prepare(`
          SELECT use_case, decision, COUNT(*) AS cnt
          FROM ai_feedback GROUP BY use_case, decision
        `).all();
        const recentRuns = db.prepare(`
          SELECT r.id, r.use_case, r.model_version, r.provider_mode, r.status, r.latency_ms, r.created_at,
                 u.display_name AS actor_name
          FROM ai_runs r LEFT JOIN users u ON u.id = r.actor_id
          ORDER BY r.id DESC LIMIT 20
        `).all();
        monitor = { runsTotal, runsByUc, fbSummary, recentRuns };
      }

      res.render('assistant/index', {
        title: 'Trợ lý tri thức nghiệp vụ (OKA-01)',
        docs,
        indexVersion,
        canMonitor,
        canManageKnowledge,
        gatewayCfg: gateway.getConfig(),
        pyHealth,
        aiEnabled: gateway.isEnabled('oka'),
        monitor,
      });
    } catch (err) {
      next(err);
    }
  });

  // Xem dung doan nguon cua citation (kiem tra lai RBAC o backend)
  router.get('/assistant/source/:chunkId', requirePermission('ai.oka.use'), (req, res, next) => {
    try {
      const result = oka.getChunkSource(db, Number(req.params.chunkId), req.user);
      if (!result.found) throw E.NOT_FOUND('đoạn tài liệu');
      if (!result.allowed) {
        throw E.FORBIDDEN('Vai trò hiện tại không có quyền xem tài liệu này');
      }
      res.render('assistant/source', {
        title: `Nguồn trích dẫn · ${result.chunk.doc_code}`,
        chunk: result.chunk,
      });
    } catch (err) {
      next(err);
    }
  });

  // Dong bo lai kho tai lieu Business_Documents (Node DB + Python service)
  router.post('/assistant/reindex', requirePermission('ai.knowledge.manage'), async (req, res, next) => {
    try {
      const { local, pythonSynced } = await pythonClient.reindexAll(db);
      req.flash(
        'success',
        `Đã đồng bộ kho tri thức (${local.totalDocs} tài liệu, phiên bản ${local.indexVersion}`
        + `${pythonSynced ? ', đã sync Python AI service' : ''}).`
      );
      res.redirect('/app/assistant?tab=knowledge');
    } catch (err) {
      next(err);
    }
  });

  // API OKA-01 hoi dap tri thuc (uu tien Python service, fallback Node)
  router.post('/api/ai/oka/ask', requirePermission('ai.oka.use'), async (req, res, next) => {
    try {
      const question = String(req.body.question || '').trim();
      const out = await pythonClient.runOka(db, { question, user: req.user });
      res.json({ ok: true, data: out });
    } catch (err) {
      next(err);
    }
  });

  // API SRI-01 & SRI-04 chuan hoa + trich xuat yeu cau (uu tien Python service, fallback Node)
  router.post('/api/ai/sri/analyze', requirePermission('request.write'), async (req, res, next) => {
    try {
      const rawText = String(req.body.raw_text || '');
      if (!rawText.trim()) {
        return res.status(400).json({ ok: false, error: 'Vui lòng nhập nội dung yêu cầu cần phân tích.' });
      }
      const serviceTypeHint = req.body.service_type_hint
        ? String(req.body.service_type_hint).toUpperCase()
        : null;
      const out = await pythonClient.runSri(db, {
        rawText,
        serviceTypeHint,
        actor: req.user,
        inputRef: req.body.input_ref || 'SAL-UI',
      });
      res.json({ ok: true, data: out });
    } catch (err) {
      next(err);
    }
  });

  // API WAA-01 Agent hoan thien yeu cau (Python Agent Loop, dung tai AWAITING_SAL_APPROVAL)
  router.post('/api/ai/waa/run', requirePermission('request.write'), async (req, res, next) => {
    try {
      const rawText = String(req.body.raw_text || '');
      if (!rawText.trim()) {
        return res.status(400).json({ ok: false, error: 'Vui lòng nhập nội dung yêu cầu để Agent xử lý.' });
      }
      const serviceTypeHint = req.body.service_type_hint
        ? String(req.body.service_type_hint).toUpperCase()
        : null;
      const out = await pythonClient.runWaa(db, {
        rawText,
        serviceTypeHint,
        user: req.user,
      });
      res.json({ ok: true, data: out });
    } catch (err) {
      next(err);
    }
  });

  // API luu feedback cho SRI / OKA (AI-NFR-04)
  router.post('/api/ai/feedback', (req, res, next) => {
    try {
      const runId = Number(req.body.run_id);
      const decision = String(req.body.decision || '').toUpperCase();
      const allowed = ['ACCEPTED', 'EDITED', 'REJECTED', 'HELPFUL', 'INACCURATE', 'MISSING'];
      if (!Number.isInteger(runId) || runId <= 0) {
        return res.status(400).json({ ok: false, error: 'run_id không hợp lệ.' });
      }
      if (!allowed.includes(decision)) {
        return res.status(400).json({ ok: false, error: 'Loại phản hồi không hợp lệ.' });
      }
      const fbId = gateway.recordFeedback(db, {
        runId,
        decision,
        corrected: req.body.corrected || null,
        note: req.body.note || null,
        actor: req.user,
      });
      if (!fbId) {
        return res.status(404).json({ ok: false, error: 'Không tìm thấy lượt chạy AI.' });
      }
      res.json({ ok: true, feedback_id: fbId });
    } catch (err) {
      next(err);
    }
  });

  // --- Stage 2 Agent Contract: WAA-02..05, Pending Actions & Kill Switch ---
  async function callPythonWaa(endpoint, body, db, useCase, actor, entityType, entityId) {
    if (pendingActions.isKillSwitchActive(db, 'waa')) {
      return {
        killed: true,
        error: 'Kill switch đang kích hoạt cho Agent (AI_WAA_ENABLED=0). Vui lòng tiếp tục quy trình thủ công.',
      };
    }
    const cfg = pythonClient.getConfig();
    if (!cfg.enabled) {
      return { killed: true, error: 'Python AI service đang tắt. Vui lòng tiếp tục thủ công.' };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
    const t0 = Date.now();
    try {
      const resp = await fetch(`${cfg.url}${endpoint}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const json = await resp.json();
      if (!resp.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${resp.status}`);
      }
      const data = json.data;
      const runId = gateway.recordRun(db, {
        useCase,
        modelVersion: data.model_version || 'waa-py',
        promptVersion: data.prompt_version || 'waa-v1',
        providerMode: data.provider_mode === 'llm' ? 'PYTHON_LLM' : 'PYTHON_OFFLINE',
        status: data.provider_mode === 'llm' ? 'OK' : 'FALLBACK',
        latencyMs: Date.now() - t0,
        inputRef: `${entityType}:${entityId || 'batch'}`,
        actor,
        output: { agent_code: data.agent_code, trace_steps: (data.trace || []).length },
      });
      let pending = null;
      if (data.pending_action_proposal) {
        const p = data.pending_action_proposal;
        pending = pendingActions.createPendingAction(db, {
          agentCode: data.agent_code,
          runId,
          actionType: p.action_type,
          entityType,
          entityId,
          idempotencyKey: body.idempotency_key || `${data.agent_code}:${entityType}:${entityId || 'batch'}:${runId}`,
          before: p.before,
          after: p.after,
          approverRole: p.approver_role,
          expiresInMinutes: Number(body.expires_in_minutes || 60),
          actor,
        });
      }
      return { killed: false, run_id: runId, data, pending_action: pending };
    } finally {
      clearTimeout(timer);
    }
  }

  function requireRecord(res, value, load, label) {
    const id = typeof value === 'number' || /^\d+$/.test(typeof value === 'string' ? value.trim() : '')
      ? Number(value) : NaN;
    if (!Number.isSafeInteger(id) || id < 1) {
      res.status(400).json({ ok: false, error: `Vui lòng chọn ${label} hợp lệ.` });
      return null;
    }
    const record = load(id);
    if (!record) {
      res.status(404).json({ ok: false, error: `Không tìm thấy ${label}.` });
      return null;
    }
    return record;
  }

  router.post('/api/ai/waa/02', requirePermission('trip.read'), async (req, res, next) => {
    try {
      const trip = requireRecord(res, req.body.trip_id, (id) => db.prepare(
        'SELECT t.id, t.status, o.code AS order_code FROM transport_trips t JOIN service_orders o ON o.id = t.order_id WHERE t.id = ?'
      ).get(id), 'chuyến vận tải');
      if (!trip) return;
      const result = await callPythonWaa('/v1/waa/02', {
        incident_text: String(req.body.incident_text || ''),
        trip_context: { trip_code: trip.order_code, status: trip.status },
        user_roles: req.user.roles,
        idempotency_key: req.body.idempotency_key || null,
        expires_in_minutes: req.body.expires_in_minutes,
      }, db, 'WAA-02', req.user, 'transport_trip', trip.id);
      if (result.killed) return res.status(503).json({ ok: false, fallback_manual: true, error: result.error });
      res.json({ ok: true, ...result });
    } catch (err) { next(err); }
  });

  router.post('/api/ai/waa/03', requirePermission('request.read'), async (req, res, next) => {
    try {
      const order = requireRecord(res, req.body.order_id, (id) =>
        db.prepare('SELECT id, code, status FROM service_orders WHERE id = ?').get(id), 'đơn hàng');
      if (!order) return;
      const result = await callPythonWaa('/v1/waa/03', {
        complaint_text: String(req.body.complaint_text || ''),
        order_context: { order_code: order.code },
        user_roles: req.user.roles,
        idempotency_key: req.body.idempotency_key || null,
        expires_in_minutes: req.body.expires_in_minutes,
      }, db, 'WAA-03', req.user, 'service_order', order.id);
      if (result.killed) return res.status(503).json({ ok: false, fallback_manual: true, error: result.error });
      res.json({ ok: true, ...result });
    } catch (err) { next(err); }
  });

  router.post('/api/ai/waa/04', requirePermission('order.read'), async (req, res, next) => {
    try {
      const order = requireRecord(res, req.body.order_id, (id) =>
        db.prepare('SELECT id, code, status FROM service_orders WHERE id = ?').get(id), 'đơn hàng');
      if (!order) return;
      const collected = db.prepare(
        "SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE order_id = ? AND status = 'POSTED'"
      ).get(order.id).s;
      const result = await callPythonWaa('/v1/waa/04', {
        change_request: String(req.body.change_request || ''),
        order_snapshot: {
          order_code: order.code,
          status: order.status,
          total_collected: collected,
        },
        user_roles: req.user.roles,
        idempotency_key: req.body.idempotency_key || null,
        expires_in_minutes: req.body.expires_in_minutes,
      }, db, 'WAA-04', req.user, 'service_order', order.id);
      if (result.killed) return res.status(503).json({ ok: false, fallback_manual: true, error: result.error });
      res.json({ ok: true, ...result });
    } catch (err) { next(err); }
  });

  router.post('/api/ai/waa/05', requirePermission('dashboard.read'), async (req, res, next) => {
    try {
      const pendingSurcharges = db.prepare("SELECT COUNT(*) AS c FROM order_surcharges WHERE status = 'PENDING'").get().c;
      const pendingAdj = db.prepare("SELECT COUNT(*) AS c FROM warehouse_documents WHERE doc_type = 'ADJUST' AND status = 'DRAFT'").get().c;
      const overdue = db.prepare(`
        SELECT COUNT(*) AS c FROM rental_records
        WHERE status = 'HANDED_OVER' AND julianday(period_end) < julianday('now')
      `).get().c;
      const result = await callPythonWaa('/v1/waa/05', {
        eod_metrics: {
          missing_evidence_count: null, // Chưa có định nghĩa đầy đủ cho mọi loại chứng từ.
          overdue_rentals_count: overdue,
          pending_surcharges_count: pendingSurcharges,
          pending_adjustments_count: pendingAdj,
        },
        user_roles: req.user.roles,
        idempotency_key: req.body.idempotency_key || null,
        expires_in_minutes: req.body.expires_in_minutes,
      }, db, 'WAA-05', req.user, 'eod_reconciliation', null);
      if (result.killed) return res.status(503).json({ ok: false, fallback_manual: true, error: result.error });
      res.json({ ok: true, ...result });
    } catch (err) { next(err); }
  });

  router.get('/api/ai/pending-actions', requirePermission('dashboard.read'), (req, res, next) => {
    try {
      const rows = pendingActions.listPendingActions(db, { status: req.query.status || null });
      res.json({ ok: true, data: rows });
    } catch (err) { next(err); }
  });

  router.post('/api/ai/pending-actions/:id/decide', (req, res, next) => {
    try {
      const actionId = Number(req.params.id);
      const decision = String(req.body.decision || '').toUpperCase();
      if (!['APPROVED', 'REJECTED'].includes(decision)) {
        return res.status(400).json({ ok: false, error: 'decision phải là APPROVED hoặc REJECTED' });
      }
      const updated = pendingActions.decidePendingAction(db, {
        actionId,
        decision,
        note: req.body.note || null,
        actor: req.user,
      });
      res.json({ ok: true, data: updated });
    } catch (err) { next(err); }
  });

  router.post('/api/ai/kill-switch', requirePermission('audit.read'), (req, res, next) => {
    try {
      const feature = String(req.body.feature || 'waa');
      const active = Boolean(req.body.active);
      const out = pendingActions.setKillSwitch(db, {
        feature,
        active,
        actor: req.user,
        reason: req.body.reason || null,
      });
      res.json({ ok: true, data: out });
    } catch (err) { next(err); }
  });

  return router;
};
