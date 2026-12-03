# Kết quả foundation — 03/12/2026

## Kết luận
Đã chạy đủ **6 command** sau khi kiểm tra tác động: **3 exit 0, 3 exit 1**, không timeout. Không sửa mã sản phẩm, không dùng DB gốc, không gọi remote/gateway, không browser. Ba suite (npm test, test:py, qa-probe) có HTTP nội bộ tự tạo loopback port ngẫu nhiên và kết thúc; không khởi chạy server lâu dài.

Không có lỗi sản phẩm mới được xác nhận từ các failure này: 6 test AI không đạt do cấu hình kill switch bắt buộc khác tiền điều kiện test; script name-norm dừng vì fixture thiếu. **Không được suy ra sản phẩm hoàn toàn không có lỗi hoặc AI đã được kiểm thử thành công.**

## Số đếm thực tế
| Command | Exit | Kết quả | Log gốc (stdout / stderr) |
|---|---:|---|---|
| `npm test` | 1 | 53/55 PASS, 2 FAIL | `logs/npm-test.stdout.log` / `logs/npm-test.stderr.log` |
| `npm run test:py` | 1 | 4 test: 0 PASS, 2 FAIL, 2 ERROR | `logs/python-test.stdout.log` / `logs/python-test.stderr.log` |
| `npm --prefix frontend run typecheck` | 0 | TypeScript không báo lỗi; không phải số test case | `logs/frontend-typecheck.stdout.log` / `logs/frontend-typecheck.stderr.log` |
| `npm --prefix frontend run build -- --configLoader runner` | 0 | Build thật, 1616 module; có cảnh báo dung lượng | `logs/frontend-build.stdout.log` / `logs/frontend-build.stderr.log` |
| `node --experimental-sqlite scripts/qa-probe.js` | 0 | 29/29 PASS, 0 KNOWN-GAP, 0 FAIL | `logs/qa-probe.stdout.log` / `logs/qa-probe.stderr.log` |
| `node --experimental-sqlite scripts/test-name-norm.js` | 1 | 4 check PASS rồi abort; 10/14 check trong source chưa tới | `logs/name-norm.stdout.log` / `logs/name-norm.stderr.log` |

Ba suite có summary hoàn chỉnh: **88 test/probe, 82 PASS, 4 assertion FAIL, 2 ERROR**. Bốn check name-norm chạy dở được báo riêng, không cộng thành suite PASS. Frontend là hai command kiểm tra/build, không bịa số lượng test.

## Phân tích failure
1. **AI-OFFLINE-01 — test/cấu hình:** `tests/ai_stage2.js:127-150` đòi `unavailable=true`, nhưng `src/ai/python-client.js:130-146` trả `disabled=true` trước khi gọi HTTP khi AI_ENABLED=0. Không đồng nhất AI disabled với Python unreachable.
2. **AI-PY-01 — test/cấu hình:** test bật bridge Python và mở service tạm nhưng không bỏ kill switch global; truy cập `service_classification.value` của response disabled gây TypeError. Chưa chứng minh lỗi phân loại sản phẩm.
3. **Python — test/cấu hình:** `test_http_server_endpoints` nhận DISABLED thay vì AWAITING_SAL_APPROVAL; `test_oka_rbac_active_and_insufficient` nhận insufficient_evidence=True; hai test còn lại KeyError raw_text/use_case. Đã đối chiếu nhánh disabled tại `ai_service/sri.py:721`, `oka.py:312`, `waa.py:158`. Giữ nguyên kết quả failed/error, không tự bật AI để làm xanh test.
4. **Name-norm — fixture/test không độc lập:** `scripts/test-name-norm.js:21` gán actor SAL id=1 nhưng không tạo user. Trên DB mới, `sales.createCustomer` → `audit.record` (`src/lib/audit.js:28`) lỗi FOREIGN KEY (SQLite errcode 787). Bốn check deaccent/key đầu đã chạy thật. Script còn giả định khách hàng ASCII Minh Phat tồn tại. Không dùng seed/data gốc và không sửa script/sản phẩm.

## Kết quả đạt và cảnh báo
- QA probe **29/29**; stderr có 400/401/403/404 là negative case mong đợi, không phải test thất bại. KNOWN-GAP thực tế bằng 0, không lấy số cũ trong comment.
- Frontend typecheck và production build đạt; output `work/frontend/dist/index.html`, CSS/JS trong `dist/assets`. JS **1404.39 kB**, gzip **261.61 kB**; Vite cảnh báo chunk >500 kB. Chưa có phép đo hiệu năng browser.
- SQLite ExperimentalWarning là cảnh báo Node 22, không failure.

## Cô lập và điều chỉnh an toàn
- Mỗi suite có `work/foundation-state/<suite>/data/app.db`, TMP/TEMP và npm cache riêng; harness DB tạm cũng nằm dưới suite/tmp. qa-probe tự đổi DATA_DIR vào tmp của chính suite.
- AI_ENABLED=0, các feature=0, AI_PYTHON_ENABLED=0 mặc định, AI_PYTHON_URL=off, gateway URL/key trống. Test AI-PY tự bật bridge localhost nhưng global kill switch vẫn 0. Không remote; Python đọc Business_Documents bản sao. Không packet capture nên đây là bằng chứng cấu hình/đường code, không tuyên bố có kiểm toán mạng hệ điều hành.
- Build thêm `--configLoader runner`: Vite mặc định ghi `.vite-temp` dưới node_modules, mà node_modules là junction tới dependencies gốc. Loader runner tránh ghi cache đó; không sửa vite.config/package/source, không npm install.
- Preflight: `logs/foundation-preflight.md`. Runner tái lập: `work/foundation-runner.py`; parser báo cáo: `work/foundation-summarize.py`.
- Exit code/duration/cwd/DB/temp từng command: `logs/<suite>.command.json`; tổng hợp `logs/foundation-commands.json`.
- Kiểm tra sau chạy: `logs/foundation-process-check.json`; không thấy node/python có command line chứa run path. Không tác động process agent khác.

## Deliverables và phần chưa làm
- `foundation-results.json`: kết quả máy đọc được, phân loại, số đếm, evidence/log paths.
- `work/reports/test-results.json`, `test-results.csv`, `qa-probe-results.json`: báo cáo nguyên bản runner.
- Không chạy `scripts/test-agent-az.js` theo yêu cầu; không đọc/in credential của nó.
- Không kiểm chứng AI-enabled, không hoàn tất phần name-norm cần fixture, không browser/HTTP thủ công, không tự sửa sản phẩm.
