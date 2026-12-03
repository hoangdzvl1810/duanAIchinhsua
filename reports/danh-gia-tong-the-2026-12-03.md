# Đánh giá toàn diện dự án Logistics Ops

**Ngày đo:** 03/12/2026 · **Phạm vi:** toàn bộ mã nguồn + 11 bộ test + kiểm thử luồng thủ công
**Môi trường:** Node v22.22.2 · npm 10.9.7 · Python 3.13.14 · Windows 11 · SQLite (`node:sqlite`)

---

## 0. TL;DR

Dự án **không phải một sản phẩm mà là hai sản phẩm rời nhau**:

1. **Backend Express + EJS + SQLite** — lõi nghiệp vụ hoàn chỉnh, chất lượng cao: 127 route, 38 bảng, tách lớp sạch, transaction/audit/invariant đúng ở phần lớn chỗ. **Toàn bộ test chạy xanh trên khối này.**
2. **Frontend React SPA** — giao diện đẹp, đầy đủ màn hình, nhưng **chạy 100% bằng dữ liệu giả trong RAM**, không có một lời gọi API nào.

Người dùng chạy `npm start` (hoặc `start.bat`) sẽ chỉ thấy khối (2). Bấm nhập liệu xong **F5 là mất sạch**. Khối (1) — nơi có nghiệp vụ thật — **bị chính SPA che khuất** khi đã build `frontend/dist`.

Ngoài ra còn **1 lỗi nghiệp vụ P0 đã tái hiện được**: cho phép **tồn kho âm** (vi phạm BR-11), và **3 chỗ rò rỉ dữ liệu tài chính** do quy tắc phân quyền đã viết nhưng không được gọi.

Điểm sáng: **10/10 luồng nghiệp vụ kiểm thủ công đều đạt**, 11 bộ test xanh, 201 assertion — lõi nghiệp vụ thật sự chắc tay.

Điểm tổng: **5,7/10** — backend 8/10 là tài sản thật, kiến trúc 3/10 là rủi ro lớn nhất.

---

## 1. Dự án thực chất gồm những gì

| Khối | Công nghệ | Quy mô | Vai trò thực tế | Trạng thái |
|---|---|---|---|---|
| Backend nghiệp vụ | Express 4 + EJS + SQLite | 8.246 dòng JS · 127 route · 52 view · 38 bảng | Sản phẩm thật: RBAC, kho, vận tải, thuê xe, thanh toán, audit, CMS | ✅ Hoàn chỉnh, test xanh |
| Giao diện nội bộ | EJS server-rendered | 4.597 dòng EJS + 1.445 dòng CSS | UI thật của sản phẩm | ✅ Đủ màn hình, **bị che** |
| Giao diện React | React 18 + Vite + TS + Tailwind 4 | 20.728 dòng · 40 file | Prototype trình diễn, **mock 100%** | ⚠️ Không nối backend |
| Dịch vụ AI | Python 3 (SRI/OKA/WAA) | 2.606 dòng · 6 module | Phân loại yêu cầu, trợ lý tri thức, agent điền đơn | ✅ Có test, **không có UI trên React** |
| Bộ test | Node harness + Python unittest | 4.946 + 3.434 dòng | Kiểm chứng backend | ✅ 11 bộ, 201 assertion |

**Bằng chứng khối React không nối backend:**
- `frontend/vite.config.ts` — không có `proxy`.
- `grep -rn "fetch(\|axios" frontend/src` → **0 kết quả**.
- `frontend/src/hooks/useAppStore.tsx:55` — `useState(() => createInitialMockDb())`: dữ liệu khởi tạo trong RAM, mất khi refresh.
- `frontend/src/hooks/useAppStore.tsx:186` — đăng nhập so sánh **mật khẩu dạng rõ** trong bộ nhớ.

---

## 2. Kết quả chạy toàn bộ bộ test

Chạy tuần tự từ DB sạch (`npm run reset` → `npm run seed:ops`), không sửa mã nguồn.

| # | Bộ test | Lệnh | Kết quả | Ghi chú |
|---|---|---|---|---|
| 1 | Domain / RBAC / NFR / E2E | `npm test` | **55/55 PASS** (77,9s) | E2E 3 · NEG 24 · NFR 6 · BR 8 · REG 10 · AI 4 |
| 2 | Smoke HTTP | `npm run test:smoke` | **54/54 PASS** | Chỉ đúng khi `LEGACY_EJS_UI=1` và port ≠ 3000 |
| 2b | Smoke HTTP (mặc định) | `npm run test:smoke` | **38/54** (16 FAIL) | Port 3000 bị Vite chiếm → **không phải lỗi sản phẩm, là lỗi hướng dẫn** |
| 2c | Smoke HTTP (SPA mode) | `BASE_URL=:3311` | **49/54** (5 FAIL) | SPA che route EJS → **lỗi sản phẩm thật** |
| 3 | Evidence upload | `npm run test:evidence` | **15/15 PASS** | Magic bytes, 5 MB, không static-serve, 403 cho FIN |
| 4 | Public flow | `npm run test:public` | **18/18 PASS** | Idempotency, token, BR-18 không lộ PII |
| 5 | Internal E2E UI | `npm run test:e2e:ui` | **34/34 PASS** | SAL → DSP → FIN → audit |
| 6 | QA probe | `node scripts/qa-probe.js` | **29/29 PASS**, 0 gap, exit 0 | ADM-03 nay **đã có** (README còn ghi thiếu) |
| 7 | Python AI service | `npm run test:py` | **4/4 OK** (0,7s) | SRI, OKA, WAA, HTTP endpoints |
| 8 | Name normalization | `scripts/test-name-norm.js` | **14/14 PASS** | Không có trong README |
| 9 | Backup / recovery | `scripts/test-recovery.js` | **PASS** — RPO 29 ms, RTO 689 ms | Không có trong README |
| 10 | Agent A–Z (LLM) | `scripts/test-agent-az.js` | **FAIL do môi trường** | Cần gateway `localhost:20128` + port 3000 trống |
| 11 | Frontend typecheck | `npm --prefix frontend run typecheck` | **PASS**, 0 lỗi TS | Không có `any` trong toàn bộ mã |
| 12 | Frontend build | `npm --prefix frontend run build` | **PASS** (11,36s) | 712 kB JS (171 kB gzip) — 1 chunk, không code-split |

**Tổng:** 201 assertion chạy qua, **0 lỗi nghiệp vụ** trong phạm vi bộ test. Điểm yếu: bộ test **không phủ** các lỗi ở mục 5–6 bên dưới.

**Chênh lệch với README (tài liệu bàn giao đang sai):**
- `npm test`: README 51/51 → thực tế **55/55**.
- `qa-probe`: README 28/29 + 1 KNOWN-GAP → thực tế **29/29**.
- README kết luận "chưa đủ điều kiện go-live vì ADM-03" → **ADM-03 đã triển khai** (`src/domain/catalog.js`, `src/views/admin/catalog.ejs`), lý do đó không còn đúng.
- README hướng dẫn `npm start` rồi chạy `test:smoke` → **không thể chạy được** (xem P0-1).

---

## 3. Kết quả kiểm thử luồng nghiệp vụ

Kiểm thử thủ công bằng HTTP trên server riêng (port 3997, DB riêng, `LEGACY_EJS_UI=1`) — không dùng lại script có sẵn.

| # | Luồng | Kỳ vọng | Thực tế | Kết quả |
|---|---|---|---|---|
| 1 | RBAC 6 khu vực × 7 tài khoản | 200 nếu có quyền, 403 nếu không | Khớp chính xác bảng quyền `src/lib/rbac.js` | **PASS** |
| 2 | Tài khoản `locked` đăng nhập | Bị từ chối | HTTP 400, thông báo chung "Tên đăng nhập hoặc mật khẩu không đúng" (chống dò tài khoản) | **PASS** |
| 3 | Rate limit đăng nhập | 5 lần sai → khoá 15 phút | Lần 1–4 → 400; **lần 5 → 429** "tạm bị chặn 15 phút"; đúng mật khẩu khi đang khoá vẫn 429 | **PASS** |
| 4 | E2E-02 thuê xe | Yêu cầu → báo giá → đơn → bàn giao → trả muộn → hoàn tất; chặn trùng lịch | Chuỗi đủ 4 bước, "Trả muộn 31.6 giờ"; trùng lịch → **409**, không sinh booking | **PASS** (không tự tính phạt — đúng RNT-04) |
| 5 | Kho | Nhập nhiều lần → xuất một phần → xuất vượt tồn bị chặn → điều chỉnh cần MGR | 30 + 20 = 50; xuất 25 → còn 25; xuất 40 → **chặn**, phiếu vẫn DRAFT; WHS tự duyệt điều chỉnh → **403**, MGR duyệt → 30 | **PASS** |
| 6 | Thanh toán | Thu một phần → thu vượt bị chặn → đảo → công nợ đúng | Thu 500k/1,5tr → "Thu một phần"; thu 2tr → **chặn** "vượt số còn phải thu 1000000"; đảo → còn phải thu 1.500.000 | **PASS** |
| 7 | ADM-03 danh mục | Sửa dịch vụ / thêm loại xe, lưu + audit | Sửa tên RENTAL (version 1→2), thêm `QA_TRUCK_7T` 7000 kg; audit ghi before/after | **PASS** |
| 8 | Audit log + lọc | Có bản ghi, lọc theo người dùng | `/app/admin/audit?actor_id=3` chỉ trả bản ghi của người đó; `?from=abc` → 400 | **PASS** |
| 9 | Evidence | PDF hợp lệ OK; `.exe` đổi `.pdf` bị chặn; tải xuống có kiểm quyền | good.pdf lưu (69 B); fake.pdf (header MZ) → **400**; DSP tải được 200, FIN → 403, ẩn danh → 302; `/files/*` → 404 | **PASS** |
| 10 | AI | `/app/assistant` + API OKA/SRI | Trả lời có trích dẫn (POL-GEN-001, SOP-SAL-001); SRI chuẩn hoá "2 tấn"→"2000 kg", "9h30"→"09:30"; tắt Python → `OFFLINE_FALLBACK`, ghi `ai_runs` | **PASS** |

**Kết luận mục 3: 10/10 luồng đạt.** Nghiệp vụ backend thật sự chắc.

**Nhưng có một khoảng trống quan trọng mà bảng trên không bắt được:** kiểm tra quyền mới dừng ở **mức phân hệ** (vào được khu vực hay không), chưa kiểm ở **mức đối tượng** (vào khu vực rồi xem được dữ liệu gì). Đã kiểm bổ sung và **phát hiện 3 chỗ rò rỉ** — xem P0-4.

---

## 4. Đánh giá chi tiết theo hạng mục

| Hạng mục | Điểm | Nhận định |
|---|---:|---|
| Kiến trúc tổng thể | **3/10** | Ba khối rời rạc; SPA và backend không nói chuyện với nhau; entry point che mất sản phẩm thật |
| Phủ nghiệp vụ backend | **8/10** | 7 phân hệ SRS đều có; thiếu một phần WHS-01 (bổ sung dòng lô trước phiếu nhập đầu) |
| Chất lượng mã backend | **8/10** | `routes → domain → lib` nhất quán; `BEGIN IMMEDIATE` đúng chỗ; tiền lưu INTEGER; audit phủ rộng, không có API sửa/xoá |
| Bảo mật | **6/10** | CSRF/session/bcrypt/rate-limit/upload đều tốt; nhưng thiếu header bảo mật, 3 helper phân quyền không dùng, token không hết hạn |
| Frontend | **4/10** | UI/UX tốt, TS sạch, không `any`; nhưng mock 100%, 0 test, nghiệp vụ viết lại lần hai |
| Bộ test | **7/10** | Test thật (assert hành vi), DB tạm cô lập; nhưng 0 test frontend, có test chỉ grep chuỗi trong source |
| Vận hành / deploy | **6/10** | Có health check, migration có version, backup/restore + runbook; thiếu Docker, CI, git |
| Code smells | **5/10** | Không TODO/FIXME, không `console.log` rác; nhưng 8 file > 800 dòng, nhiều dead code |
| **Tổng** | **5,7/10** | |

**Điểm mạnh nên ghi nhận (để báo cáo cân bằng):** tách lớp sạch; tiền tuyệt đối không dùng floating point; audit append-only thật; CSRF không có backdoor theo `NODE_ENV`; bcrypt + khoá 5 lần/15 phút + regenerate session; magic-byte cho upload và không static-serve; sanitize CMS chống cả `javascript:` mã hoá entity; CSV chống formula injection; khoá lịch nửa-mở `[start, end)` có kiểm trùng.

---

## 5. Lỗi P0 — phải sửa trước khi bảo vệ / go-live

### P0-1. `npm start` chỉ mở giao diện giả, không mở sản phẩm thật
- **Bằng chứng:** `package.json:8` → `"start": "npm --prefix frontend run dev"`; `start.bat:73` → Vite; React không gọi API nào.
- **Tác động:** người chấm/bảo vệ thao tác trên UI, dữ liệu không được lưu. Vi phạm trực tiếp SRS-08 mục 1 ("thao tác thực tế trên UI, không dùng ảnh chụp thay kết quả lưu/truy xuất thực").
- **Cách sửa (chọn 1):**
  - **A. Dùng EJS làm UI chính thức** (khuyến nghị, S–M): bỏ SPA khỏi đường dẫn khởi động, `npm start` chạy backend; SPA giữ làm "bản thiết kế giao diện".
  - **B. Nối SPA vào backend** (L): xây tầng REST JSON cho ~40 thao tác — công việc lớn, rủi ro cao nếu sát hạn.
  - **C. Giữ nguyên nhưng đổi tên thành "prototype giao diện"** (S) và bỏ mọi tuyên bố go-live.

### P0-2. `src/server.js` che toàn bộ giao diện EJS
- **Bằng chứng:** `src/server.js:47-55` — `spaServer.get('*')` trả `index.html` cho **mọi GET** không bắt đầu bằng `/api/`; `frontend/dist/index.html` đang tồn tại (build 03/12 15:06).
- **Đã tái hiện:** `GET /auth/login` → 200 + `<div id="root">` (React), không phải form EJS; `GET /app` → React shell. POST vẫn rơi xuống Express ⇒ trạng thái **nửa vời**.
- **Tác động:** smoke test 54/54 tụt còn 49/54; RBAC "trông như bị bypass" vì mọi trang trả 200.
- **Cách sửa:** bỏ nhánh SPA khỏi `server.js`, hoặc mount SPA ở `/ui` và để `/` là EJS. (S)

### P0-3. Tồn kho âm — vi phạm BR-11 (đã tái hiện)
- **Bằng chứng:** `src/domain/warehouse.js:286-299` kiểm tồn **từng dòng**, không gộp theo `lot_line_id`; không có `UNIQUE(doc_id, lot_line_id)` (`src/db/migrations/001_initial.sql:326`). UI cho phép thêm nhiều dòng cùng một mặt hàng (`src/views/warehouse/lot-detail.ejs:49,63,92,106`).
- **Kịch bản tái hiện:** tồn 10 → phiếu xuất 2 dòng 6 + 6 → **phiếu POSTED, tồn = −2**.
- **Cách sửa:** `SUM(qty) GROUP BY lot_line_id` trước khi so với tồn + thêm unique index. (S)

### P0-4. Ba quy tắc phân quyền đã viết nhưng không bao giờ được gọi
- **Bằng chứng:** `src/lib/rbac.js:148,161,175` định nghĩa `canViewOrderDetail`, `canAccessDashboardMetric`, `canExportReportKind` — **0 usage** ngoài chính file đó.
- **Đã tái hiện bằng HTTP** (server riêng, tài khoản WHS và DSP):
  1. **WHS tải được toàn bộ công nợ công ty:** `GET /app/admin/export?kind=receivables` → **200**, `text/csv`, header `Ma don,Khách hàng,Phải thu,Da thu,Con lai,Qua han`. Nguyên nhân: route chỉ đòi `report.export`, mà quyền này cấp cho **cả 6 vai trò** (`rbac.js:87`).
  2. **WHS mở được chỉ số công nợ:** `GET /app/admin/dashboard-detail?metric=outstanding` → **200** (chỉ đòi `dashboard.read`, cũng cấp cho 6 vai trò).
  3. **DSP xem được đơn kho kèm số tiền:** `GET /app/sales/orders/7` (đơn WAREHOUSE) → **200**, trang hiển thị "Tổng phải thu 150.000 đ / Còn phải thu 150.000 đ". Nguyên nhân: `src/routes/sales.js:478` chỉ đòi `order.read`; view `src/views/sales/order-detail.ejs:39-43` in số tiền **không** kiểm quyền (chỉ nút "Thanh toán" được kiểm).
- **Tác động:** vi phạm nguyên tắc tối thiểu quyền (SRS-00 mục 7, mức Sev-2). Nhân viên kho/điều phối đọc được dữ liệu tài chính của toàn công ty.
- **Cách sửa:** gọi 3 helper trong route tương ứng + bọc khối tài chính trong view bằng `permissions.includes('receivable.read')`. (S)

---

## 6. Lỗi P1 — nên sửa trước khi bảo vệ

| # | Vấn đề | Bằng chứng | Cách sửa | Công |
|---|---|---|---|---|
| P1-1 | **Token tra cứu không bao giờ hết hạn** — `LOOKUP_TOKEN_TTL_DAYS` là biến chết, query chỉ kiểm `token_revoked_at` | `src/routes/public.js:206-219` | Thêm `token_expires_at`, kiểm hạn khi lookup | S |
| P1-2 | **Token bản rõ lưu trong `idempotency_keys`** — trái nguyên tắc "chỉ lưu bản băm" | `src/routes/public.js:143-150` + `src/lib/guards.js:23-24` | Loại `token` khỏi payload idempotency, hoặc mã hoá | S |
| P1-3 | **Reset mật khẩu không huỷ phiên cũ** — `invalidateUserSessions` được export nhưng không gọi ở đâu | `src/routes/admin.js:156-172`; `src/lib/auth.js:51` | Gọi `invalidateUserSessions` sau reset/lock/đổi quyền | S |
| P1-4 | **Huỷ đơn bị chặn vĩnh viễn sau khi đảo hết tiền** — cộng cả bản ghi đảo | `src/domain/order.js:264-269` thiếu `AND reversal_of_id IS NULL` | Thêm điều kiện | S |
| P1-5 | **Thiếu WHS-01**: không có route/UI bổ sung–sửa dòng lô trước phiếu nhập đầu | `src/routes/warehouse.js` không có route tương ứng | Thêm route + view | M |
| P1-6 | **Không có header bảo mật** cho trang HTML (chỉ route evidence có CSP) | chỉ `src/routes/evidence.js:92-93` | Thêm middleware header (CSP/XFO/nosniff/HSTS) | S |
| P1-7 | **AI không xuất hiện trên UI React** — toàn bộ SRI/OKA/WAA chỉ có ở EJS | `src/views/assistant/`; `frontend/src` không có trang nào | Chọn hướng P0-1A thì tự khắc có | – |
| P1-8 | **Không có version control / CI / Docker** | không có `.git`, `.github`, `Dockerfile` | `git init` + commit baseline + GitHub Actions chạy `npm test` | S |
| P1-9 | **Tài liệu lệch thực tế** (số test, ADM-03, cách chạy) | `README.md:89-102` | Cập nhật theo báo cáo này | S |
| P1-10 | **Không có test frontend** (0 file test, 0 framework) | `frontend/package.json` | Thêm Vitest cho 3–5 luồng chính, hoặc chấp nhận và ghi rõ | M |

---

## 7. P2 — cải thiện chất lượng

- **Hiệu năng NFR-04 chưa đạt:** dashboard N+1 (`src/routes/dashboard.js:71-81`), công nợ nạp hết rồi phân trang bằng JS (`src/routes/finance.js:23-28`), `stockOfLine` chạy 4 aggregate/dòng. Thiếu index `warehouse_doc_lines(lot_line_id)`, `lot_lines(lot_id)`, `service_orders(status, due_date)`.
- **Bundle 712 kB một chunk**, không lazy-load route (`frontend/src/App.tsx`).
- **Font Google CDN** (`frontend/index.html`) → demo offline sẽ mất font.
- **Hai bản nghiệp vụ song song** (mock TS + domain JS) — nguy cơ lệch hành vi khi sửa một bên.
- **Không có route guard ở React**: `/app` mở được khi chưa đăng nhập.
- **`data/app.db` bị test ghi vào** — `npm test` chạy migration trên DB thật; nên tách DB test tuyệt đối.
- **8 file > 800 dòng** (lớn nhất `frontend/src/pages/warehouse/WarehousePage.tsx` 1.268 dòng).
- **Port 3000 đang bị 2 tiến trình Vite cũ chiếm** trên máy hiện tại → cần tắt trước khi chạy backend.

---

## 8. Lộ trình hoàn thiện

### Mốc 1 — 1 ngày (bắt buộc, để bảo vệ được)
1. Chọn hướng P0-1 (**khuyến nghị A: EJS là UI chính thức**).
2. Sửa P0-2 (`server.js` không che EJS) + P0-3 (chặn tồn âm) + P0-4 (gọi 3 helper phân quyền).
3. Sửa P1-4 (huỷ đơn sau đảo tiền) + P1-3 (huỷ phiên khi reset mật khẩu).
4. Cập nhật README theo số liệu thật; `git init` + commit baseline.

### Mốc 2 — 3 ngày (chỉnh chu)
5. P1-1, P1-2 (token hết hạn + không lưu bản rõ).
6. P1-6 header bảo mật; P1-5 WHS-01.
7. Thêm 4 test hồi quy cho đúng 4 lỗi P0 vừa sửa (để không tái phát).
8. Dọn 2 tiến trình Vite cũ, chốt một lệnh khởi động duy nhất.

### Mốc 3 — 1 tuần (nếu còn thời gian)
9. Code-split frontend, lazy-load route, thay font CDN bằng font local.
10. Index + sửa N+1 cho NFR-04; thêm test frontend.
11. Dockerfile + CI chạy `npm test` + `test:smoke`.

---

## 9. Checklist trước khi bảo vệ

- [ ] `npm run reset && npm run seed:ops && npm start` mở **đúng** giao diện có lưu dữ liệu.
- [ ] Tắt hết tiến trình cũ trên port 3000 (`netstat -ano | findstr :3000`).
- [ ] Demo được: tạo yêu cầu công khai → tra cứu bằng token → SAL báo giá → DSP phân xe → kho → FIN thu tiền.
- [ ] Demo được **AI**: trang trợ lý trả lời có trích dẫn, hoặc nêu rõ "offline fallback".
- [ ] Chạy `npm test` ngay trước buổi bảo vệ và chụp lại màn hình 55/55.
- [ ] Chuẩn bị sẵn câu trả lời cho: "Vì sao có hai giao diện?" và "AI dùng model gì?" (mặc định là NLP offline + BM25, LLM chỉ bật khi có `AI_GATEWAY_URL`).

---

## 10. Cách tái lập kết quả

```powershell
npm run reset
npm run seed:ops
npm test
npm run test:evidence
npm run test:public
npm run test:e2e:ui
npm run test:py
node --experimental-sqlite scripts/qa-probe.js
# Smoke phải chạy trên backend EJS, không phải Vite:
$env:LEGACY_EJS_UI=1; $env:PORT=3311; node --experimental-sqlite src/server.js
$env:BASE_URL="http://localhost:3311"; npm run test:smoke
```

**Tái hiện lỗi tồn kho âm:** tạo lô có 1 dòng tồn 10, tạo phiếu xuất DRAFT 2 dòng cùng `lot_line_id` với số lượng 6 + 6, xác nhận phiếu → phiếu POSTED, tồn −2.
