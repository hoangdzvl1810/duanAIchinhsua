# BÁO CÁO KIỂM THỬ A-Z & ĐỐI CHIẾU ĐIỀU KIỆN PHẦN AGENT (STAGE 2)

> **Hệ thống**: `logistics-ops` (`Node.js/Express` + `Python ai_service` + `9router`)  
> **Ngày thực hiện**: 01/12/2026  
> **Cổng LLM thực tế**: `http://localhost:20128/v1` (`9router`, model `cx/gpt-5.6-luna`)  
> **Kết quả tổng hợp**: **10/10 E2E A-Z PASS · 4/4 Python Unit Test PASS · 0 FAIL**

---

## 1. KẾT QUẢ KIỂM THỬ E2E A-Z QUA 9ROUTER (`scripts/test-agent-az.js`)

| Mã Test | Phạm vi kiểm thử | Kết quả | Chi tiết xác minh thực tế |
| :--- | :--- | :---: | :--- |
| `CONTRACT-01` | Hợp đồng Tool & cấu hình `9router` | **PASS** | `llm_configured=true`, `model=cx/gpt-5.6-luna`, đủ 4 Common Tool Contracts |
| `WAA-01-AZ` | `SAL` chạy Agent hoàn thiện yêu cầu | **PASS** | Dừng đúng tại `AWAITING_SAL_APPROVAL` (5 bước trace), không tự ghi DB |
| `WAA-02-AZ` | `DSP` chạy Agent xử lý sự cố vận tải | **PASS** | Gọi `9router` (`provider=llm`), phát hiện từ khóa nghiêm trọng không dấu, escalate `MGR`, tạo `pending_action` |
| `CONTRACT-IDEM` | Khóa chống trùng `idempotency_key` | **PASS** | Gửi lặp cùng key trả về cùng `pending_action.id`, không tạo bản ghi đôi |
| `PA-RBAC-403` | Kiểm soát quyền duyệt `pending_action` | **PASS** | `DSP` cố duyệt đề xuất của `MGR` bị chặn `HTTP 403 FORBIDDEN` |
| `PA-APPROVE` | `MGR` phê duyệt `pending_action` | **PASS** | Chuyển trạng thái `PENDING -> APPROVED`, ghi `audit_log` |
| `WAA-03-AZ` | `SAL` chạy Agent khiếu nại + `MGR` từ chối | **PASS** | Gọi `9router` (`provider=llm`), nhận diện bồi thường -> `requires_mgr_review=true`, `MGR` từ chối -> `REJECTED` |
| `WAA-04-AZ` | `WAA-04` phân tích đổi/hủy + hết hạn | **PASS** | Chặn hủy đơn theo `BR-15` (`BLOCKED`), đề xuất quá hạn bị chặn `409 INVALID_STATE` (`EXPIRED`) |
| `WAA-05-AZ` | `FIN` chạy Agent đối soát cuối ngày | **PASS** | Gọi `9router` (`provider=llm`), lấy số liệu chuẩn từ DB snapshot |
| `KILL-SWITCH` | Ngắt Agent & đường lui thủ công | **PASS** | Bật kill switch -> Agent trả `503 fallback_manual: true`, quy trình thủ công (`GET /app/sales/requests/new`) vẫn `200 OK` |

---

## 2. MA TRẬN ĐỐI CHIẾU ĐIỀU KIỆN STAGE 2

### 2.1. Nhóm Agent theo quy trình (`WAA-01` .. `WAA-05`)

| Mã | Tên Agent | Vai trò chính | Mức tự động | Trạng thái | File triển khai |
| :--- | :--- | :--- | :---: | :---: | :--- |
| `WAA-01` | Hoàn thiện yêu cầu dịch vụ | `SAL` | A1 | **PASS** | `ai_service/waa.py`, `src/routes/ai.js` |
| `WAA-02` | Hỗ trợ xử lý sự cố vận tải | `DSP`, `MGR` | A1 | **PASS** | `ai_service/waa_agents.py`, `src/routes/ai.js` |
| `WAA-03` | Tiếp nhận & phân luồng khiếu nại | `SAL`, `MGR` | A1 | **PASS** | `ai_service/waa_agents.py`, `src/routes/ai.js` |
| `WAA-04` | Phân tích đề nghị thay đổi | `SAL`, `DSP`, `MGR` | A1 | **PASS** | `ai_service/waa_agents.py`, `src/routes/ai.js` |
| `WAA-05` | Đối soát cuối ngày | `FIN`, `MGR` | A1 | **PASS** | `ai_service/waa_agents.py`, `src/routes/ai.js` |

### 2.2. Hợp đồng Agent chung & `AI-NFR-01` .. `AI-NFR-10`

| Tiêu chí | Cơ chế kiểm soát đã xác minh | Kết quả |
| :--- | :--- | :---: |
| **Tool Contract** | Đủ `name`, `purpose`, `schema`, `permissions`, `impact`, `idempotency_key`, `expected_errors`, `timeout_ms`; `ALLOWED_TOOL_NAMES` khóa cứng | **PASS** |
| **Giới hạn bước & Retry** | `MAX_STEPS = 8`, `MAX_RETRIES = 2` | **PASS** |
| **Pending Action (A1)** | Bảng `ai_pending_actions` lưu `before_json`/`after_json`, `approver_role`, `expires_at`, kiểm tra lại quyền & trạng thái tại backend | **PASS** |
| **Audit Trace (`AI-NFR-01`)** | Ghi `ai_runs` + `audit_log` đầy đủ bước, tool, latency, nguồn, lỗi; không lộ chain-of-thought | **PASS** |
| **Timeout / Fallback (`AI-NFR-02`)** | Timeout, circuit breaker (`gateway.py`), lỗi AI không chặn quy trình thủ công | **PASS** |
| **Kill Switch (`AI-NFR-07`)** | `POST /app/api/ai/kill-switch` + `ai_settings` ngắt tức thời và có audit log | **PASS** |

---

## 3. CÁC LỖI ĐÃ PHÁT HIỆN VÀ KHẮC PHỤC TRONG ĐỢT KIỂM THỬ

1. **Thiếu `WAA-02..05`, `ai_pending_actions` và `kill_switch` runtime**: Đã triển khai đầy đủ tại `ai_service/waa_agents.py`, `src/ai/pending-actions.js`, `ai_service/server.py` và `src/routes/ai.js`.
2. **Lỗi `AttributeError: gateway.call_llm`**: Đã sửa thành `gateway.call_chat_completion` trong `ai_service/waa_agents.py`.
3. **Lỗi SQLite `CHECK constraint` trên bảng `ai_runs`**: Chuẩn hóa mapping `useCase: 'WAA-01'`, `providerMode: 'PYTHON_LLM' | 'PYTHON_OFFLINE'`, `status: 'OK' | 'FALLBACK'` trong `src/routes/ai.js`.
4. **Lỗi không nhận diện từ khóa tiếng Việt không dấu (`tai nan`, `boi thuong`, `huy`)**: Bổ sung chuẩn hóa `text_utils.deaccent()` trước khi phân loại mức độ nghiêm trọng và luồng escalate trong `ai_service/waa_agents.py`.
5. **Nâng giới hạn timeout gateway & Python client**: Điều chỉnh giới hạn `timeout_ms` (tối đa `30000ms` ở `gateway.py` và `60000ms` ở `python-client.js`) để đảm bảo các chuỗi gọi LLM qua `9router` không bị ngắt sớm.
