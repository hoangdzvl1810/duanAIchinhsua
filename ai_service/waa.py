"""WAA-01: Service Request Completion Agent in Python (A1 Human-in-the-Loop).

Controlled multi-step agent loop following Stage 2 Agent Contract:
- Explicit fixed tool registry (no dynamic tool expansion).
- Bounded max_steps (MAX_STEPS = 8).
- Step-by-step audit trace (tool name, purpose, status, latency, output summary).
- NEVER writes to production orders/quotes/requests; halts in AWAITING_SAL_APPROVAL
  with clarification questions (SRI-05) and handover summary.
"""

from __future__ import annotations

import time
from typing import Any

from . import gateway, knowledge, oka, sri

PROMPT_VERSION = "waa-py-v1.0"
MAX_STEPS = 8

TOOL_CONTRACTS: list[dict[str, str]] = [
    {
        "name": "normalize_text",
        "purpose": "Chuẩn hóa văn bản tiếng Việt giữ nguyên bản gốc và đánh dấu từ mơ hồ (SRI-01)",
        "impact": "READ_ONLY",
    },
    {
        "name": "classify_and_extract",
        "purpose": "Phân loại dịch vụ và trích xuất thực thể kèm source_span + confidence (SRI-04)",
        "impact": "READ_ONLY",
    },
    {
        "name": "validate_stage1_rules",
        "purpose": "Đối chiếu schema bắt buộc và rule Stage 1, phát hiện trường thiếu/xung đột",
        "impact": "READ_ONLY",
    },
    {
        "name": "lookup_sop_policy",
        "purpose": "Tra cứu SOP/Policy ACTIVE theo vai trò người dùng cho bước tiếp nhận & báo giá (OKA-01)",
        "impact": "READ_ONLY",
    },
    {
        "name": "generate_clarification_questions",
        "purpose": "Sinh câu hỏi làm rõ phần thiếu/xung đột và bản tóm tắt bàn giao cho SAL (SRI-05)",
        "impact": "DRAFT_ONLY",
    },
]

FIELD_QUESTIONS: dict[str, str] = {
    "customer_name": "Tên công ty / đơn vị khách hàng đặt dịch vụ là gì?",
    "contact_name": "Xin cho biết họ tên người liên hệ trực tiếp cho yêu cầu này.",
    "phone": "Số điện thoại liên hệ chính xác (8-15 chữ số) là số nào?",
    "pickup_address": "Địa chỉ điểm lấy hàng cụ thể (số nhà/KCN, phường/xã, quận/huyện, tỉnh/TP) ở đâu?",
    "delivery_address": "Địa chỉ điểm giao hàng cụ thể ở đâu?",
    "cargo_desc": "Tên hoặc mô tả loại hàng hóa cần vận chuyển/lưu kho là gì?",
    "weight_kg": "Tổng khối lượng hàng hóa dự kiến là bao nhiêu kg (hoặc tấn)?",
    "pickup_at": "Thời gian dự kiến lấy hàng (ngày/giờ cụ thể) là khi nào?",
    "vehicle_type": "Quý khách cần thuê loại xe nào (tải kín, mui bạt, đông lạnh, đầu kéo...)?",
    "capacity_kg": "Tải trọng xe tối thiểu cần thuê là bao nhiêu kg/tấn?",
    "start_at": "Thời gian bắt đầu nhận xe thuê (ngày/giờ) là khi nào?",
    "end_at": "Thời gian dự kiến trả xe thuê (ngày/giờ) là khi nào?",
    "purpose": "Mục đích sử dụng xe thuê (chở hàng gì, tuyến dự kiến) là gì?",
    "items": "Danh sách chi tiết số lượng và đơn vị tính của từng dòng hàng lưu kho (kiện/thùng/pallet) là bao nhiêu?",
    "expected_in_at": "Thời gian dự kiến nhập kho (ngày/giờ) là khi nào?",
}

FIELD_LABELS_VI: dict[str, str] = {
    "customer_name": "Tên khách hàng",
    "contact_name": "Người liên hệ",
    "phone": "Số điện thoại",
    "email": "Email",
    "pickup_address": "Điểm lấy hàng",
    "delivery_address": "Điểm giao hàng",
    "cargo_desc": "Mô tả hàng hóa",
    "weight_kg": "Khối lượng (kg)",
    "pickup_at": "Thời gian lấy hàng",
    "storage_note": "Lưu ý bảo quản",
    "vehicle_type": "Loại xe",
    "capacity_kg": "Tải trọng (kg)",
    "start_at": "Bắt đầu thuê",
    "end_at": "Kết thúc thuê",
    "purpose": "Mục đích thuê",
    "items": "Dòng hàng lưu kho",
    "expected_in_at": "Dự kiến nhập kho",
    "expected_out_at": "Dự kiến xuất kho",
}


def _build_clarification_and_summary(
    service_type: str,
    fields: dict[str, Any],
    missing_required: list[str],
    conflicts: list[dict[str, Any]],
    ambiguous_warnings: list[dict[str, Any]],
) -> dict[str, Any]:
    questions: list[str] = []
    if service_type == "UNKNOWN":
        questions.append("Quý khách vui lòng xác nhận nhu cầu chính là Vận tải hàng hóa, Thuê xe hay Lưu kho trung chuyển?")

    for f_key in missing_required:
        q_text = FIELD_QUESTIONS.get(f_key)
        if q_text and q_text not in questions:
            questions.append(q_text)

    for cf in conflicts:
        label = FIELD_LABELS_VI.get(cf.get("field", ""), cf.get("field", ""))
        questions.append(f"Vui lòng xác nhận lại {label}: {cf.get('message')}")

    for amb in ambiguous_warnings:
        cands = " / ".join(amb.get("candidates") or [])
        questions.append(f'Trong nội dung có viết "{amb.get("span")}" — xin xác nhận đây là {cands}?')

    confirmed_lines = []
    for k, obj in fields.items():
        if not obj or obj.get("below_threshold"):
            continue
        val = obj.get("value")
        if isinstance(val, list):
            val_str = "; ".join(f"{it.get('qty')} {it.get('unit')} {it.get('item_name')}" for it in val)
        else:
            val_str = str(val)
        confirmed_lines.append(f"- {FIELD_LABELS_VI.get(k, k)}: {val_str}")

    missing_labels = [FIELD_LABELS_VI.get(m, m) for m in missing_required]
    summary_parts = [
        f"Loại dịch vụ đề xuất: {service_type}",
        "Thông tin đã trích xuất:\n" + ("\n".join(confirmed_lines) if confirmed_lines else "- Chưa đủ trường hợp lệ"),
        "Phần còn thiếu cần bổ sung: " + (", ".join(missing_labels) if missing_labels else "Đủ trường bắt buộc theo Stage 1"),
    ]
    if conflicts:
        summary_parts.append("Xung đột / Lưu ý: " + "; ".join(c.get("message", "") for c in conflicts))

    draft_reply = ""
    if questions:
        numbered = "\n".join(f"{idx}. {q}" for idx, q in enumerate(questions, start=1))
        draft_reply = (
            "Chào anh/chị, để bộ phận Kinh doanh có đủ thông tin kiểm tra năng lực và lập báo giá chính xác, "
            f"anh/chị vui lòng xác nhận giúp các thông tin sau:\n{numbered}\n"
            "(Lưu ý: Báo giá và lịch xe chính thức sẽ được xác nhận sau khi có đầy đủ thông tin.)"
        )

    return {
        "clarification_questions": questions,
        "draft_customer_message": draft_reply,
        "handover_summary": "\n".join(summary_parts),
        "ready_for_quote": (service_type in ("TRANSPORT", "RENTAL", "WAREHOUSE") and not missing_required and not conflicts),
    }


def run_completion_agent(
    store: knowledge.KnowledgeStore,
    raw_text: str,
    user_roles: list[str],
    service_type_hint: str | None = None,
) -> dict[str, Any]:
    started = time.perf_counter()

    if not gateway.is_enabled("waa") or not gateway.is_enabled("sri"):
        return {
            "disabled": True,
            "status": "DISABLED",
            "message": "Agent hoàn thiện yêu cầu (WAA-01) đang tạm tắt theo cấu hình hệ thống (AI-NFR-07).",
            "trace": [],
            "engine": "python",
            "latency_ms": int((time.perf_counter() - started) * 1000),
        }

    raw = str(raw_text or "").strip()[:4000]
    if not raw:
        return {
            "status": "FAILED_VALIDATION",
            "error": "Vui lòng nhập nội dung yêu cầu để Agent xử lý.",
            "trace": [],
            "engine": "python",
            "latency_ms": int((time.perf_counter() - started) * 1000),
        }

    trace: list[dict[str, Any]] = []
    step_no = 0

    def record_step(tool_name: str, summary: str, step_ms: int, status: str = "OK") -> None:
        nonlocal step_no
        step_no += 1
        trace.append({
            "step": step_no,
            "tool": tool_name,
            "status": status,
            "latency_ms": step_ms,
            "summary": summary,
        })

    # Step 1: normalize_text (SRI-01)
    t0 = time.perf_counter()
    norm_res = sri.normalize_vietnamese_request(raw)
    record_step(
        "normalize_text",
        f"Chuẩn hóa {len(norm_res['changes'])} điểm, phát hiện {len(norm_res['ambiguous_warnings'])} từ mơ hồ.",
        int((time.perf_counter() - t0) * 1000),
    )

    # Step 2: classify_and_extract (SRI-04 + optional LLM enhancement)
    t1 = time.perf_counter()
    extracted = sri.extract_deterministic(raw, norm_res["normalized_text"], service_type_hint)
    llm_meta = sri._enhance_with_llm_if_available(raw, norm_res["normalized_text"], extracted)
    svc = extracted["service_classification"]
    record_step(
        "classify_and_extract",
        f"Phân loại {svc['value']} ({int(svc['confidence'] * 100)}%), trích xuất {len(extracted['fields'])} trường.",
        int((time.perf_counter() - t1) * 1000),
    )

    # Step 3: validate_stage1_rules
    t2 = time.perf_counter()
    validation = sri.validate_extracted_against_stage1(svc["value"], extracted["fields"], raw)
    record_step(
        "validate_stage1_rules",
        f"Thiếu {len(validation['missing_required'])} trường bắt buộc, {len(validation['conflicts'])} xung đột Stage 1.",
        int((time.perf_counter() - t2) * 1000),
    )

    # Step 4: lookup_sop_policy (OKA-01 RBAC)
    t3 = time.perf_counter()
    sop_query = f"Quy trình tiếp nhận yêu cầu và lập báo giá dịch vụ {svc['value']} SAL-01 SAL-04"
    oka_res = oka.ask_knowledge_assistant(store, sop_query, user_roles)
    sop_citations = oka_res.get("citations") or []
    record_step(
        "lookup_sop_policy",
        f"Tra cứu {len(sop_citations)} trích dẫn SOP/Policy ACTIVE theo quyền {', '.join(user_roles) or 'GUEST'}.",
        int((time.perf_counter() - t3) * 1000),
    )

    # Step 5: generate_clarification_questions (SRI-05) & STOP at AWAITING_SAL_APPROVAL
    t4 = time.perf_counter()
    sri05 = _build_clarification_and_summary(
        svc["value"],
        extracted["fields"],
        validation["missing_required"],
        validation["conflicts"],
        norm_res["ambiguous_warnings"],
    )
    record_step(
        "generate_clarification_questions",
        f"Sinh {len(sri05['clarification_questions'])} câu hỏi làm rõ; dừng tại bước chờ SAL xác nhận (A1).",
        int((time.perf_counter() - t4) * 1000),
    )

    return {
        "use_case": "WAA-01",
        "status": "AWAITING_SAL_APPROVAL",
        "automation_level": "A1",
        "max_steps": MAX_STEPS,
        "steps_executed": len(trace),
        "trace": trace,
        "raw_text": norm_res["raw_text"],
        "normalized_text": norm_res["normalized_text"],
        "changes": norm_res["changes"],
        "ambiguous_warnings": norm_res["ambiguous_warnings"],
        "service_classification": svc,
        "fields": extracted["fields"],
        "conflicts": validation["conflicts"],
        "missing_required": validation["missing_required"],
        "clarification_questions": sri05["clarification_questions"],
        "draft_customer_message": sri05["draft_customer_message"],
        "handover_summary": sri05["handover_summary"],
        "ready_for_quote": sri05["ready_for_quote"],
        "sop_citations": sop_citations,
        "confidence_threshold": sri.CONFIDENCE_THRESHOLD,
        "provider_mode": llm_meta["provider_mode"],
        "model_version": llm_meta["model_version"],
        "prompt_version": PROMPT_VERSION,
        "error_code": llm_meta["error_code"],
        "engine": "python",
        "latency_ms": int((time.perf_counter() - started) * 1000),
    }
