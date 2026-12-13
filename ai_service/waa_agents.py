"""WAA-02 .. WAA-05 Agents & Full Common Agent Contract Registry (Python).

Implements:
- WAA-02: Transport Incident Support Agent (DSP / MGR)
- WAA-03: Complaint Intake & Triage Agent (SAL / MGR)
- WAA-04: Change Request Impact Analysis Agent (SAL / DSP / WHS / MGR)
- WAA-05: End-of-Day Reconciliation Agent (FIN / MGR)

Enforces Common Agent Contract:
- Explicit fixed tool contracts (name, purpose, schema, permissions, impact,
  idempotency_key, expected_errors, timeout_ms).
- Bounded MAX_STEPS = 8, MAX_RETRIES = 2, no dynamic tool expansion.
- Zero chain-of-thought leakage in audit trace.
- All money/stock/schedule numbers come from deterministic backend snapshots.
"""

from __future__ import annotations

import json
import time
from typing import Any

from . import gateway, knowledge, oka, text_utils

MAX_STEPS = 8
MAX_RETRIES = 2
PROMPT_VERSION = "waa-agents-py-v1.0"

COMMON_TOOL_CONTRACTS: list[dict[str, Any]] = [
    {
        "name": "fetch_entity_context",
        "purpose": "Đọc ngữ cảnh đơn/chuyến/lô/khoản thu từ backend snapshot trong phạm vi quyền",
        "schema": {"type": "object", "required": ["entity_type", "entity_id"]},
        "permissions": ["SAL", "DSP", "WHS", "FIN", "MGR"],
        "impact": "READ_ONLY",
        "idempotency_key": "ctx:{entity_type}:{entity_id}",
        "expected_errors": ["NOT_FOUND", "FORBIDDEN"],
        "timeout_ms": 2000,
    },
    {
        "name": "lookup_sop_policy",
        "purpose": "Tra cứu SOP/Policy/Template ACTIVE theo vai trò người dùng (OKA-01)",
        "schema": {"type": "object", "required": ["query", "user_roles"]},
        "permissions": ["SAL", "DSP", "WHS", "FIN", "MGR", "ADM"],
        "impact": "READ_ONLY",
        "idempotency_key": "oka:{query_hash}",
        "expected_errors": ["NO_ACTIVE_SOURCE", "FORBIDDEN"],
        "timeout_ms": 3000,
    },
    {
        "name": "evaluate_deterministic_rules",
        "purpose": "Kiểm tra rule cứng Stage 1 (BR-07, BR-09, BR-13, BR-15) bằng code/API",
        "schema": {"type": "object", "required": ["rule_group", "snapshot"]},
        "permissions": ["SAL", "DSP", "WHS", "FIN", "MGR"],
        "impact": "READ_ONLY",
        "idempotency_key": "rule:{rule_group}:{snapshot_hash}",
        "expected_errors": ["RULE_VIOLATION", "INVALID_STATE"],
        "timeout_ms": 1500,
    },
    {
        "name": "draft_agent_proposal",
        "purpose": "Soạn bản nháp/checklist và tạo đề xuất pending_action mức A1",
        "schema": {"type": "object", "required": ["agent_code", "summary"]},
        "permissions": ["SAL", "DSP", "WHS", "FIN", "MGR"],
        "impact": "DRAFT_ONLY",
        "idempotency_key": "draft:{agent_code}:{entity_id}:{req_hash}",
        "expected_errors": ["LLM_TIMEOUT", "VALIDATION_ERROR"],
        "timeout_ms": 6500,
    },
]

ALLOWED_TOOL_NAMES = frozenset(t["name"] for t in COMMON_TOOL_CONTRACTS)


def _call_9router_summary(system_prompt: str, user_prompt: str) -> tuple[str | None, dict[str, Any]]:
    """Call 9router/OpenAI-compatible gateway with bounded retry. Returns (text, meta)."""
    cfg = gateway.get_config()
    if not cfg["configured"]:
        return None, {"provider_mode": "fallback", "model_version": "deterministic-rules", "error": "LLM not configured"}

    # The gateway already performs bounded retries; do not multiply them here.
    res = gateway.call_chat_completion(
        [{"role": "system", "content": system_prompt}, {"role": "user", "content": user_prompt}],
        temperature=0.1,
        max_tokens=450,
    )
    if res.get("ok") and res.get("content"):
        return str(res["content"]).strip(), {
            "provider_mode": "llm",
            "model_version": res.get("model") or cfg["model"],
        }
    return None, {"provider_mode": "fallback", "model_version": "deterministic-rules",
                  "error": res.get("error_code") or "LLM_ERROR"}


def _trace_step(step: int, tool: str, status: str, latency_ms: int, summary: str, source: str = "system", error: str | None = None) -> dict[str, Any]:
    if tool not in ALLOWED_TOOL_NAMES:
        raise ValueError(f"Tool '{tool}' is not in fixed ALLOWED_TOOL_NAMES")
    return {
        "step": step,
        "tool": tool,
        "status": status,
        "latency_ms": latency_ms,
        "output_summary": summary,
        "source": source,
        "error": error,
    }


# ---------------------------------------------------------------------------
# WAA-02: Agent ho tro xu ly su co van tai
# ---------------------------------------------------------------------------
def run_waa02_incident(
    store: knowledge.KnowledgeStore,
    incident_text: str,
    trip_context: dict[str, Any],
    user_roles: list[str],
) -> dict[str, Any]:
    t0 = time.perf_counter()
    trace: list[dict[str, Any]] = []

    # Step 1: Fetch entity context
    s1 = time.perf_counter()
    trip_code = str(trip_context.get("trip_code") or trip_context.get("order_code") or "TRIP-N/A")
    trace.append(_trace_step(1, "fetch_entity_context", "OK", int((time.perf_counter() - s1) * 1000),
                             f"Đọc ngữ cảnh chuyến {trip_code} (status={trip_context.get('status', 'IN_TRANSIT')})"))

    # Step 2: Evaluate safety / cargo loss escalation rules
    s2 = time.perf_counter()
    lower = text_utils.deaccent(incident_text).lower()
    is_critical = any(k in lower for k in ["tai nan", "mat hang", "chay", "hu hong nang", "canh sat", "nguy hiem", "rach seal"])
    escalate_to = "MGR" if is_critical else "DSP"
    missing_evidence = []
    if not trip_context.get("has_incident_photo"):
        missing_evidence.append("Ảnh hiện trường sự cố / biên bản xác nhận tại chỗ")
    if not trip_context.get("eta_fix"):
        missing_evidence.append("Thời gian dự kiến khắc phục (ETA)")
    trace.append(_trace_step(2, "evaluate_deterministic_rules", "OK", int((time.perf_counter() - s2) * 1000),
                             f"Mức độ={'NGHIÊM TRỌNG (Escalate MGR)' if is_critical else 'THƯỜNG (DSP)'}; thiếu {len(missing_evidence)} chứng từ"))

    # Step 3: Lookup SOP/Policy TPL-TRN-001
    s3 = time.perf_counter()
    oka_res = oka.ask_knowledge_assistant(store, "quy trình xử lý sự cố vận tải TPL-TRN-001", user_roles)
    citations = oka_res.get("citations") or []
    trace.append(_trace_step(3, "lookup_sop_policy", "OK", int((time.perf_counter() - s3) * 1000),
                             f"Tìm thấy {len(citations)} trích dẫn SOP/Policy", source="knowledge_base"))

    # Step 4: Draft incident report & customer notice via 9router (or fallback)
    s4 = time.perf_counter()
    sys_p = (
        "Bạn là trợ lý điều phối vận tải (WAA-02). Hãy tóm tắt sự cố, liệt kê checklist xử lý "
        "và soạn thông báo nháp cho khách hàng bằng tiếng Việt. "
        "TUYỆT ĐỐI KHÔNG kết luận lỗi pháp lý, KHÔNG hứa bồi thường, KHÔNG tự đổi trạng thái chuyến."
    )
    usr_p = f"Chuyến: {trip_code}\nMô tả sự cố: {incident_text}\nChứng từ thiếu: {', '.join(missing_evidence) or 'Không'}"
    llm_text, llm_meta = _call_9router_summary(sys_p, usr_p)
    draft_report = llm_text or (
        f"[Biên bản nháp TPL-TRN-001 - {trip_code}] Sự cố: {incident_text.strip()}. "
        f"Người xử lý đề xuất: {escalate_to}. Chứng từ cần bổ sung: {', '.join(missing_evidence) or 'Đủ'}."
    )
    trace.append(_trace_step(4, "draft_agent_proposal", "OK" if llm_text else "FALLBACK",
                             int((time.perf_counter() - s4) * 1000),
                             f"Đã soạn biên bản nháp ({llm_meta['provider_mode']})",
                             source=llm_meta["model_version"], error=llm_meta.get("error")))

    checklist = [
        "1. Xác minh vị trí và tình trạng an toàn của tài xế/hàng hóa.",
        "2. Bổ sung chứng từ còn thiếu: " + (", ".join(missing_evidence) if missing_evidence else "Đã đủ"),
        f"3. Trình {escalate_to} phê duyệt phương án xử lý và thông báo khách hàng.",
    ]

    return {
        "agent_code": "WAA-02",
        "status": "AWAITING_APPROVAL",
        "escalate_to": escalate_to,
        "is_critical": is_critical,
        "missing_evidence": missing_evidence,
        "checklist": checklist,
        "draft_report": draft_report,
        "citations": citations[:3],
        "trace": trace,
        "max_steps": MAX_STEPS,
        "max_retries": MAX_RETRIES,
        "provider_mode": llm_meta["provider_mode"],
        "model_version": llm_meta["model_version"],
        "prompt_version": PROMPT_VERSION,
        "latency_ms": int((time.perf_counter() - t0) * 1000),
        "pending_action_proposal": {
            "action_type": "TRIP_INCIDENT_DRAFT",
            "approver_role": escalate_to,
            "before": {"trip_code": trip_code, "incident_logged": False},
            "after": {"trip_code": trip_code, "incident_logged": True, "escalate_to": escalate_to, "draft_report": draft_report},
        },
    }


# ---------------------------------------------------------------------------
# WAA-03: Agent tiep nhan va phan luong khieu nai
# ---------------------------------------------------------------------------
def run_waa03_complaint(
    store: knowledge.KnowledgeStore,
    complaint_text: str,
    order_context: dict[str, Any],
    user_roles: list[str],
) -> dict[str, Any]:
    t0 = time.perf_counter()
    trace: list[dict[str, Any]] = []

    # Step 1: Context
    s1 = time.perf_counter()
    order_code = str(order_context.get("order_code") or "DH-N/A")
    trace.append(_trace_step(1, "fetch_entity_context", "OK", int((time.perf_counter() - s1) * 1000),
                             f"Đọc hồ sơ đơn {order_code}"))

    # Step 2: Classify topic, urgency, sentiment & routing
    s2 = time.perf_counter()
    lower = text_utils.deaccent(complaint_text).lower()
    needs_mgr = any(k in lower for k in ["boi thuong", "den bu", "kien", "phap ly", "du lieu ca nhan", "lo thong tin", "luat su"])
    is_urgent = needs_mgr or any(k in lower for k in ["gap", "khan", "ngay lap tuc", "tre", "hong"])
    sentiment = "AGGRESSIVE" if any(k in lower for k in ["te", "lua dao", "vo trach nhiem", "buc minh"]) else "NEUTRAL_NEGATIVE"
    target_dept = "MGR" if needs_mgr else ("DSP" if any(k in lower for k in ["xe", "tai xe", "giao tre"]) else "SAL")
    trace.append(_trace_step(2, "evaluate_deterministic_rules", "OK", int((time.perf_counter() - s2) * 1000),
                             f"Phân luồng={target_dept}, khẩn={is_urgent}, cảm xúc={sentiment}"))

    # Step 3: Policy lookup
    s3 = time.perf_counter()
    oka_res = oka.ask_knowledge_assistant(store, "xử lý khiếu nại khách hàng", user_roles)
    citations = oka_res.get("citations") or []
    trace.append(_trace_step(3, "lookup_sop_policy", "OK", int((time.perf_counter() - s3) * 1000),
                             f"Đối chiếu {len(citations)} tài liệu chính sách", source="knowledge_base"))

    # Step 4: Draft neutral response via 9router
    s4 = time.perf_counter()
    sys_p = (
        "Bạn là trợ lý tiếp nhận khiếu nại (WAA-03). Soạn phản hồi nháp trung tính, lịch sự bằng tiếng Việt. "
        "KHÔNG hứa số tiền bồi thường, KHÔNG tự gửi phản hồi, cảm xúc khách hàng không quyết định đúng/sai."
    )
    usr_p = f"Đơn hàng: {order_code}\nNội dung khiếu nại: {complaint_text}\nBộ phận xử lý: {target_dept}"
    llm_text, llm_meta = _call_9router_summary(sys_p, usr_p)
    draft_reply = llm_text or (
        f"Kính chào Quý khách, chúng tôi đã tiếp nhận phản ánh liên quan đến đơn {order_code} "
        f"và chuyển bộ phận {target_dept} kiểm tra đối chiếu chứng từ để phản hồi chính thức."
    )
    trace.append(_trace_step(4, "draft_agent_proposal", "OK" if llm_text else "FALLBACK",
                             int((time.perf_counter() - s4) * 1000),
                             f"Đã soạn phản hồi nháp ({llm_meta['provider_mode']})",
                             source=llm_meta["model_version"], error=llm_meta.get("error")))

    return {
        "agent_code": "WAA-03",
        "status": "AWAITING_APPROVAL",
        "target_department": target_dept,
        "requires_mgr_review": needs_mgr,
        "urgency": "HIGH" if is_urgent else "NORMAL",
        "sentiment": sentiment,
        "draft_reply": draft_reply,
        "citations": citations[:3],
        "trace": trace,
        "max_steps": MAX_STEPS,
        "max_retries": MAX_RETRIES,
        "provider_mode": llm_meta["provider_mode"],
        "model_version": llm_meta["model_version"],
        "prompt_version": PROMPT_VERSION,
        "latency_ms": int((time.perf_counter() - t0) * 1000),
        "pending_action_proposal": {
            "action_type": "COMPLAINT_TRIAGE_DRAFT",
            "approver_role": "MGR" if needs_mgr else target_dept,
            "before": {"order_code": order_code, "complaint_triaged": False},
            "after": {"order_code": order_code, "target_department": target_dept, "draft_reply": draft_reply},
        },
    }


# ---------------------------------------------------------------------------
# WAA-04: Agent phan tich de nghi thay doi
# ---------------------------------------------------------------------------
def run_waa04_change_analysis(
    store: knowledge.KnowledgeStore,
    change_request: str,
    order_snapshot: dict[str, Any],
    user_roles: list[str],
) -> dict[str, Any]:
    t0 = time.perf_counter()
    trace: list[dict[str, Any]] = []

    # Step 1: Read snapshot
    s1 = time.perf_counter()
    order_code = str(order_snapshot.get("order_code") or "DH-N/A")
    order_status = str(order_snapshot.get("status") or "CONFIRMED")
    total_collected = int(order_snapshot.get("total_collected") or 0)
    trace.append(_trace_step(1, "fetch_entity_context", "OK", int((time.perf_counter() - s1) * 1000),
                             f"Đơn {order_code}: status={order_status}, đã thu={total_collected} VND"))

    # Step 2: Deterministic rule evaluation (BR-15, BR-07, etc.)
    s2 = time.perf_counter()
    lower = text_utils.deaccent(change_request).lower()
    is_cancel = any(k in lower for k in ["huy", "cancel", "ngung"])
    is_blocked = False
    decision_class = "ALLOWED"
    approver_role = "SAL"
    reasons = []

    if is_cancel:
        approver_role = "MGR"
        if order_status in ("IN_PROGRESS", "COMPLETED", "CANCELLED") or total_collected > 0:
            is_blocked = True
            decision_class = "BLOCKED"
            reasons.append(f"Vi phạm BR-15/BR-19: Đơn đang {order_status} hoặc đã thu {total_collected}đ, không thể hủy trực tiếp.")
        else:
            decision_class = "NEEDS_APPROVAL"
            reasons.append("Hủy đơn cần MGR phê duyệt và giải phóng lịch xe/tồn kho nếu có.")
    elif any(k in lower for k in ["doi lich", "doi gio", "doi ngay", "phu phi"]):
        decision_class = "NEEDS_APPROVAL"
        approver_role = "MGR" if "phu phi" in lower else "DSP"
        reasons.append("Thay đổi lịch hoặc phụ phí cần kiểm tra xung đột BR-07/BR-09 và phê duyệt.")

    trace.append(_trace_step(2, "evaluate_deterministic_rules", "OK", int((time.perf_counter() - s2) * 1000),
                             f"Phân loại={decision_class}, người duyệt={approver_role}"))

    # Step 3: Policy
    s3 = time.perf_counter()
    oka_res = oka.ask_knowledge_assistant(store, "hủy đơn hoặc thay đổi lịch phụ phí", user_roles)
    trace.append(_trace_step(3, "lookup_sop_policy", "OK", int((time.perf_counter() - s3) * 1000),
                             f"Tra cứu {len(oka_res.get('citations') or [])} quy định liên quan", source="knowledge_base"))

    # Step 4: Summary via 9router
    s4 = time.perf_counter()
    sys_p = (
        "Bạn là trợ lý phân tích đề nghị thay đổi (WAA-04). Tóm tắt tác động và các bước phê duyệt. "
        "Số tiền và trạng thái đã được tính sẵn từ API; KHÔNG tự tính tiền hoặc lách quy trình phê duyệt."
    )
    usr_p = f"Đơn {order_code} ({order_status}, đã thu {total_collected}đ). Đề nghị: {change_request}. Kết luận rule: {decision_class} ({'; '.join(reasons)})"
    llm_text, llm_meta = _call_9router_summary(sys_p, usr_p)
    analysis_summary = llm_text or f"[{decision_class}] {'; '.join(reasons) or 'Có thể thực hiện theo quy trình chuẩn.'}"
    trace.append(_trace_step(4, "draft_agent_proposal", "OK" if llm_text else "FALLBACK",
                             int((time.perf_counter() - s4) * 1000),
                             f"Hoàn tất phân tích ({llm_meta['provider_mode']})",
                             source=llm_meta["model_version"], error=llm_meta.get("error")))

    return {
        "agent_code": "WAA-04",
        "status": "AWAITING_APPROVAL",
        "decision_class": decision_class,
        "is_blocked": is_blocked,
        "approver_role": approver_role,
        "reasons": reasons,
        "analysis_summary": analysis_summary,
        "trace": trace,
        "max_steps": MAX_STEPS,
        "max_retries": MAX_RETRIES,
        "provider_mode": llm_meta["provider_mode"],
        "model_version": llm_meta["model_version"],
        "prompt_version": PROMPT_VERSION,
        "latency_ms": int((time.perf_counter() - t0) * 1000),
        "pending_action_proposal": {
            "action_type": "ORDER_CHANGE_ANALYSIS",
            "approver_role": approver_role,
            "before": {"order_code": order_code, "status": order_status, "total_collected": total_collected},
            "after": {"order_code": order_code, "decision_class": decision_class, "change_request": change_request},
        },
    }


# ---------------------------------------------------------------------------
# WAA-05: Agent doi soat cuoi ngay
# ---------------------------------------------------------------------------
def run_waa05_eod_reconciliation(
    store: knowledge.KnowledgeStore,
    eod_metrics: dict[str, Any],
    user_roles: list[str],
) -> dict[str, Any]:
    t0 = time.perf_counter()
    trace: list[dict[str, Any]] = []

    # Step 1: Read deterministic EOD query snapshot
    s1 = time.perf_counter()
    raw_evidence_count = eod_metrics.get("missing_evidence_count")
    missing_evidence_cnt = raw_evidence_count if isinstance(raw_evidence_count, int) and not isinstance(raw_evidence_count, bool) and raw_evidence_count >= 0 else None
    unknown_metrics = ["missing_evidence_count"] if missing_evidence_cnt is None else []
    overdue_rentals_cnt = int(eod_metrics.get("overdue_rentals_count") or 0)
    pending_surcharges_cnt = int(eod_metrics.get("pending_surcharges_count") or 0)
    pending_adjustments_cnt = int(eod_metrics.get("pending_adjustments_count") or 0)
    total_exceptions = (missing_evidence_cnt or 0) + overdue_rentals_cnt + pending_surcharges_cnt + pending_adjustments_cnt
    trace.append(_trace_step(1, "fetch_entity_context", "OK", int((time.perf_counter() - s1) * 1000),
                             f"Tổng hợp snapshot cuối ngày: {total_exceptions} ngoại lệ đã xác định cần kiểm tra"))

    # Step 2: Group by owner
    s2 = time.perf_counter()
    checklist = [
        {"owner": "DSP", "item": f"Thuê xe quá hạn: {overdue_rentals_cnt}; thiếu bằng chứng: {missing_evidence_cnt if missing_evidence_cnt is not None else 'chưa xác định'}"},
        {"owner": "MGR", "item": f"Phụ phí & điều chỉnh kho chờ duyệt: {pending_surcharges_cnt + pending_adjustments_cnt}"},
    ]
    trace.append(_trace_step(2, "evaluate_deterministic_rules", "OK", int((time.perf_counter() - s2) * 1000),
                             f"Gom nhóm checklist cho {len(checklist)} bộ phận"))

    # Step 3: Summarize via 9router
    s3 = time.perf_counter()
    sys_p = (
        "Bạn là trợ lý đối soát cuối ngày (WAA-05). Hãy tóm tắt ngắn gọn các ngoại lệ cuối ngày "
        "dựa trên số liệu chuẩn từ hệ thống. Giá trị null là chưa xác định, không phải 0. KHÔNG tự sửa tồn kho hoặc khoản thu."
    )
    usr_p = json.dumps(eod_metrics, ensure_ascii=False)
    llm_text, llm_meta = _call_9router_summary(sys_p, usr_p)
    eod_summary = llm_text or (
        f"Đối soát cuối ngày phát hiện {total_exceptions} ngoại lệ đã xác định "
        f"(Thiếu bằng chứng: {missing_evidence_cnt if missing_evidence_cnt is not None else 'chưa xác định'}, Thuê xe quá hạn: {overdue_rentals_cnt}, "
        f"Chờ duyệt: {pending_surcharges_cnt + pending_adjustments_cnt})."
    )
    trace.append(_trace_step(3, "draft_agent_proposal", "OK" if llm_text else "FALLBACK",
                             int((time.perf_counter() - s3) * 1000),
                             f"Đã tạo bản tin đối soát ({llm_meta['provider_mode']})",
                             source=llm_meta["model_version"], error=llm_meta.get("error")))

    return {
        "agent_code": "WAA-05",
        "status": "AWAITING_APPROVAL",
        "total_exceptions": total_exceptions,
        "unknown_metrics": unknown_metrics,
        "checklist": checklist,
        "eod_summary": eod_summary,
        "trace": trace,
        "max_steps": MAX_STEPS,
        "max_retries": MAX_RETRIES,
        "provider_mode": llm_meta["provider_mode"],
        "model_version": llm_meta["model_version"],
        "prompt_version": PROMPT_VERSION,
        "latency_ms": int((time.perf_counter() - t0) * 1000),
        "pending_action_proposal": {
            "action_type": "EOD_RECON_SIGN_OFF",
            "approver_role": "MGR",
            "before": {"eod_closed": False, "total_exceptions": total_exceptions, "unknown_metrics": unknown_metrics},
            "after": {"eod_closed": True, "checklist_count": len(checklist)},
        },
    }
