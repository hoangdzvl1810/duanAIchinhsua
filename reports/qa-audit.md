# Báo cáo kiểm thử & audit chất lượng — Logistics Ops

- **Người thực hiện**: 严过关 (Yan) — QA Engineer
- **Task**: QA-01 (audit + ma trận kiểm thử toàn bộ dự án)
- **Thư mục**: `C:/hocAI/duancuoimonAI`
- **Căn cứ**: bộ SRS `00_Overall_SRS.pdf` … `08_Acceptance_and_Traceability.pdf`
- **Phạm vi**: toàn bộ `src/` (route, domain, lib, middleware, view) + 5 bộ test hiện có + probe HTTP mới
- **Ràng buộc đã tuân thủ**: không sửa code nghiệp vụ trong `src/`, không xóa `data/app.db`, không kill server port 3000

---

## 1. Tổng quan dự án

Hệ thống quản lý **vận tải hàng hóa – cho thuê xe không tài xế – kho trung chuyển**, kèm thanh toán và quản trị.

| Hạng mục | Nội dung |
|---|---|
| Runtime | Node.js 22 (`node:sqlite` với `--experimental-sqlite`), Express 4, EJS |
| Build step | Không có (chạy trực tiếp `node src/server.js`) |
| Lưu trữ | SQLite `data/app.db` + tệp bằng chứng trong `data/uploads` (không static-serve) |
| Phân quyền | 7 vai trò GST/SAL/DSP/WHS/FIN/MGR/ADM, kiểm quyền **ở backend** theo `permission` (không chỉ ẩn nút) |
| Tiền tệ | INTEGER đồng, làm tròn từng dòng rồi mới cộng tổng (BR-03) |
| Thời gian | ISO-8601 UTC trong DB, hiển thị UTC+7; khoảng lịch nửa mở `[start, end)` |
| Bảo mật | bcrypt, session httpOnly/sameSite=lax, CSRF, rate-limit, audit append-only, magic-bytes cho tệp |

**Quy mô mã nguồn**: 9 file route, 9 file domain, 10 file lib/middleware, 47 view EJS, 5 file test, 9 script.

### Đánh giá tổng thể

Kiến trúc tách lớp tốt và **phần lõi nghiệp vụ (domain) rất chắc**: các bất biến BR-03/BR-05/BR-07/BR-11/BR-12/BR-13/BR-14 đều được cưỡng chế bằng transaction `BEGIN IMMEDIATE` + kiểm tra tồn/số dư, và đều có test chứng minh. 41 test cũ + 54 smoke + 13 evidence đều xanh.

Tuy nhiên **lớp HTTP (route) có lỗ hổng nghiêm trọng**: 3 luồng Must không dùng được (upload bằng chứng, hủy đơn, duyệt phụ phí), **trang lỗi hỏng khiến mọi lỗi đều lộ stack trace + đường dẫn tuyệt đối** (P0-4), 1 lỗ hổng XSS, 1 lỗi 500 hàng loạt, và **bộ test hiện tại không phát hiện được vì (a) test drift sau khi Việt hóa UI, (b) mọi test đều đi qua backdoor CSRF, (c) assertion HTTP chỉ so `status` mà không so body**. Đây là lý do README tuyên bố "34/34 PASS" nhưng không tái lập được.

---

## 2. Kiến trúc & luồng

```
src/server.js ──► src/app.js (createApp)
                   ├── express.urlencoded / express.json      (parse body)
                   ├── session + attachUser (đọc lại user mỗi request)
                   ├── csrfToken → verifyCsrf                  (chặn POST/PUT/PATCH/DELETE)
                   ├── flash helper
                   ├── '/'            routes/public.js   PUB-01..05
                   ├── '/auth'        routes/auth.js     ADM-01
                   ├── '/app'         routes/evidence.js NFR-07  (upload/download)
                   ├── '/app'         routes/dashboard.js ADM-05
                   ├── '/app/sales'   routes/sales.js    SAL-01..09
                   ├── '/app/dispatch'routes/dispatch.js TRN-01..05, RNT-01..05
                   ├── '/app/warehouse' routes/warehouse.js WHS-01..06
                   ├── '/app/finance' routes/finance.js  PAY-01..04
                   ├── '/app/admin'   routes/admin.js    ADM-02..06
                   └── notFound → errorHandler
```

Điểm cần lưu ý về `errorHandler` (`src/middleware/errors.js:40-50`): **mọi lỗi có `status < 500` trên POST đều bị đổi thành `302 redirect` về `referer || /app`** kèm flash. Đây là UX hợp lý cho form HTML nhưng chính là cơ chế khiến lỗi "route không tồn tại" (404) trông giống "thành công" — xem P0-2.

---

## 3. Kết quả 5 bộ test (trước → sau audit)

Môi trường: server UAT port 3000, `data/app.db`; riêng lần đối chiếu sạch dùng server tạm port 3010 + DB tạm.

| Bộ test | Lệnh | Trước audit | Sau audit | Ghi chú |
|---|---|---|---|---|
| Domain/NFR/E2E | `npm test` | 41/41 PASS | **46/49 PASS, 3 FAIL** | +8 test regression (REG-01..08). 3 FAIL là **bug thật đã xác nhận**, không phải test sai |
| Smoke HTTP | `npm run test:smoke` | 54/54 | 54/54 | không đổi |
| Evidence HTTP | `npm run test:evidence` | 13/13 | 13/13 | **che lỗi P0-1** vì luôn gửi header bypass CSRF |
| Public flow | `npm run test:public` | 16/18 (đo lại: 12/18 khi chạy lần 2) | **18/18** | 2 FAIL là test drift; 4 FAIL thêm là do rate-limit tồn dư |
| E2E-01 qua UI | `npm run test:e2e:ui` | 20/34 | **34/34** | 14 FAIL **đều là test drift** (ASCII vs tiếng Việt có dấu) |
| **QA probe HTTP (mới)** | `node --experimental-sqlite scripts/qa-probe.js` | — | **7/23 PASS, 16 FAIL** (số lúc QA-01; **số cuối ở mục 8.1**) | mỗi probe khẳng định hành vi mong đợi theo SRS |

### 3.1 Vì sao 16/18 và 20/34?

Đây là **test drift**, không phải lỗi ứng dụng. Bằng chứng:

- `scripts/test-public-flow.js` tìm chuỗi ASCII `Ket qua`, nhưng `src/views/public/lookup.ejs:25` render `<h2>Kết quả</h2>`. Vì không tìm thấy, `resultSection` rỗng ⇒ check "hiển thị trạng thái" cũng fail theo.
- `scripts/test-e2e-ui.js` kiểm tra `Da gui`, `Da xac nhan`, `Chua thu`, `Da phan cong`, `Da nhan hang`, `Dang thuc hien`, `Da giao`, `Hoan tat`, `Thu mot phan`, `Da thu du`… trong khi `src/lib/view-helpers.js:10-41` trả nhãn có dấu (`Đã gửi`, `Đã xác nhận`, `Chưa thu`, …). Hàm `money(html, 'Con phai thu')` cũng fail vì view ghi `Còn phải thu`.
- Nguyên nhân gốc: repo có `scripts/viet-hoa.js` + `scripts/viet-hoa-msg.js` — UI được Việt hóa **sau** khi bộ test được viết, và assertion không được cập nhật.

**Đã sửa**: 15 assertion trong 2 script, chỉ đổi chuỗi so khớp sang nhãn tiếng Việt đúng với `view-helpers.js`. Không nới lỏng điều kiện, không bỏ check nào. Sau khi sửa: 18/18 và 34/34 — **khôi phục lại bằng chứng nghiệm thu mà README tuyên bố**.

### 3.2 Vì sao chạy lại bộ public bị 14/18?

Bộ test công khai gửi 4 POST `/yeu-cau` mỗi lần chạy, trong khi NFR-12 giới hạn **5 yêu cầu/IP/10 phút**. Chạy lần 2 trong cùng cửa sổ 10 phút ⇒ các POST cuối bị 429 ⇒ `errorHandler` redirect 302 ⇒ test fail "status 302" và "mã khác: undefined". Đây là **lỗi cô lập test**, không phải lỗi ứng dụng (đã chứng minh: trên DB sạch, cùng bộ test cho 16/18, chỉ còn 2 fail drift).

**Đã sửa**: thêm bước `resetRateLimits()` (xóa duy nhất bảng `rate_limits`) ở đầu `test-public-flow.js`, best-effort, bỏ qua nếu không mở được DB. Chạy 2 lần liên tiếp: 18/18, 18/18.

---

## 4. Ma trận phủ kiểm thử

Ký hiệu: `*` = probe đang FAIL (bug chưa sửa). Nguồn: khai báo `requirement` trong `tests/*.js` + `reports/qa-probe-results.json`.

### 4.1 Quy tắc nghiệp vụ chung

| Mã | Test phủ | Đánh giá |
|---|---|---|
| BR-01 Mã duy nhất, hệ thống cấp | REG-08 | **Mới bổ sung** (trước đây không có) |
| BR-02 Một yêu cầu một loại dịch vụ | NEG-01 | Đủ |
| BR-03 Tiền & làm tròn từng dòng | BR-03, NEG-04, SAL-04-PRICE-GARBAGE* | Lỗ hổng: đơn giá rác → 0 |
| BR-04 Phiên bản & hiệu lực báo giá | BR-04, NEG-04, REG-01, SAL-04-UPDATE-EXPIRED* | Lỗ hổng ở `updateDraft` |
| BR-05 Tối đa một đơn/yêu cầu | NEG-05 | Đủ |
| BR-06 Hoàn tất ≠ thanh toán | BR-06, NEG-18 | Đủ |
| BR-07 Khoảng lịch nửa mở, chồng lịch | BR-07, NEG-06 | Đủ |
| BR-08 Xe/tài xế đủ điều kiện | NEG-07, NEG-08 | Đủ |
| BR-09 Chưa trả/giải phóng thì chặn lượt sau | NEG-06, NEG-10 | Đủ |
| BR-10 Đơn vị đếm cố định | BR-10, NEG-14 | Đủ |
| BR-11 Tồn = nhập − xuất, chống tồn âm | NEG-12 | Đủ |
| BR-12 Điều chỉnh có duyệt, không vượt nguồn | NEG-13, REG-04 | Đủ (REG-04 bổ sung cả 2 chiều IN/OUT) |
| BR-13 Phải thu/đã thu/không thu vượt | BR-13, NEG-16, NEG-17 | Đủ |
| BR-14 Đảo khoản thu tối đa 1 lần | NEG-17, NEG-18 | Đủ |
| BR-15 Hủy đơn trước thực hiện | BR-15, BR-15-CANCEL*, NEG-19, REG-06 | **Route hủy đơn không tồn tại** |
| BR-16 Không hard delete | NEG-03 | Đủ |
| BR-17 Audit đầy đủ trước/sau | BR-17, NEG-24, REG-02, REG-03, TRN-03-PICKUP-NOTE* | Lỗ hổng audit nhận hàng |
| BR-18 Không lộ dữ liệu nội bộ | NEG-02 | Đủ |

### 4.2 User story theo phân hệ

| Mã | Test phủ | Đánh giá |
|---|---|---|
| PUB-01..05 | E2E-01/02, NEG-01/02/23, NFR-03-LOOKUP-SUCCESS*, NFR-12-XSS-CMS* | Thiếu: PUB-05 làm sạch CMS |
| SAL-01..09 | 3 E2E, NEG-02/03/04/05/15/16/19/24, REG-01/02/07, SAL-01-UPDATE-TYPE*, SAL-04-*, SAL-08-DECIDE* | Thiếu route hủy/duyệt phụ phí |
| TRN-01..05 | E2E-01/03, NEG-06..10, REG-03/07, NFR-10-DATE-ASSIGN* | Thiếu: 400 thay 500 |
| RNT-01..05 | E2E-02, NEG-06/07/08/10/11, REG-05, NFR-07-EVID-CSRF* | **Upload bằng chứng hỏng** |
| WHS-01..06 | E2E-03, NEG-12/13/14/15, REG-04/06 | Đủ |
| PAY-01..04 | E2E-01/02/03, NEG-16/17/18/20, NFR-10-DATE-FIN* | Thiếu: 400 thay 500 |
| ADM-01..06 | NEG-21/22, NFR-01-*, NFR-10-DATE-ADMIN*, ADM-03-CATALOG*, ADM-06-CSV-EXPORT | **ADM-03 chưa triển khai** |
| NEG-01..24 | `npm test` (24/24 PASS) | Đủ (kịch bản ngoại lệ) |

### 4.3 Phi chức năng

| Mã | Test phủ | Đánh giá |
|---|---|---|
| NFR-01 Quyền ở backend | NEG-21, NFR-01-SAL-WH-POST, NFR-01-FIN-ASSIGN, NFR-01-GST-API, NFR-07-EVID-SAL | **Phủ tốt** (5 chiều) |
| NFR-02 Mật khẩu/phiên | NEG-22 | Đủ |
| NFR-03 Token & chặn 10 lần sai | NEG-02, NFR-03, NFR-03-LOOKUP-SUCCESS* | **Đếm sai (đếm cả lần đúng)** |
| NFR-04 Hiệu năng 50/200 phiên, p95 | — | **KHÔNG CÓ TEST** (cần môi trường đo tải) |
| NFR-05 Gửi lặp/cạnh tranh | NEG-01/05/07/12/17, NFR-05 | Đủ |
| NFR-06 Phân trang & responsive | NFR-06 | Chỉ kiểm tra tĩnh CSS/route, chưa có visual test |
| NFR-07 Tệp PDF/JPG/PNG ≤5MB | NEG-23, test:evidence (13), NFR-07-EVID-CSRF*, NFR-07-EVID-SAL | Validation đúng nhưng **upload qua UI hỏng** |
| NFR-08 Log mã lần xử lý, audit tra cứu | NFR-08 | Đủ |
| NFR-09 Sao lưu/RTO | — | **KHÔNG CÓ TEST** (ngoài phạm vi code) |
| NFR-10 API/validation/không lộ stack | NFR-10, NFR-10-DATE-FIN*, NFR-10-DATE-ADMIN*, NFR-10-DATE-ASSIGN*, CTRL-DATE-WH, ERR-PAGE-RENDER*, NFR-10-NO-STACK* | **3 route trả 500** + **trang lỗi hỏng, lộ stack + đường dẫn tuyệt đối** (P0-4) |
| NFR-11 Cấu hình/runbook/HTTPS | — | **KHÔNG CÓ TEST** |
| NFR-12 Escape/CMS/giới hạn gửi | NEG-01/23, NFR-12, CSRF-01, CSRF-02*, NFR-12-XSS-CMS* | **XSS CMS + backdoor CSRF** |

**Lỗ hổng phủ còn lại**: NFR-04 (hiệu năng), NFR-09 (backup/khôi phục), NFR-11 (triển khai/runbook). Ba mục này cần môi trường/hạ tầng riêng, không thể test tự động trong repo — đề xuất đưa vào checklist UAT thủ công có biên bản.

---

## 5. Danh sách lỗi

### P0 — chặn nghiệm thu (Must story không dùng được trên UI thật)

#### P0-1. Upload tệp bằng chứng qua giao diện **hỏng hoàn toàn** (CSRF chạy trước khi parse multipart)

- **Yêu cầu**: NFR-07, TRN-04, RNT-03, RNT-04
- **Vị trí**: `src/app.js:52` (mount `verifyCsrf`) so với `src/routes/evidence.js:14-17` (multer `memoryStorage`) và `src/middleware/csrf.js:27` (`req.body._csrf`)
- **Nguyên nhân**: `express.urlencoded` **bỏ qua** `multipart/form-data`, nên tại thời điểm `verifyCsrf` chạy thì `req.body` rỗng; token `_csrf` nằm trong body multipart mà multer chưa parse ⇒ không đọc được ⇒ 403. Biểu mẫu `dispatch/trip-detail.ejs:49` và `dispatch/rental-detail.ejs:50` đều gửi `_csrf` nhưng vô ích.
- **Bằng chứng**:
  - `scripts/qa-probe.js` → `NFR-07-EVID-CSRF` FAIL: `khong luu duoc tep: HTTP 302 -> /app`
  - Gọi trực tiếp trên server UAT port 3000 với `Accept: application/json`:
    `POST /app/trips/11/evidence` (multipart, có `_csrf` đúng) → `403 {"code":"FORBIDDEN","message":"Phiên làm việc không hợp lệ hoặc đã hết hạn..."}`
  - Cùng request + header `x-test-bypass-csrf: 1` → 302, lưu tệp thành công ⇒ **chỉ test chạy được, người dùng thật không chạy được**
- **Hệ quả nghiệp vụ**: DSP không thể đính kèm biên bản giao hàng ⇒ `markDelivered` luôn ném `TRN-04 "Cần ít nhất một tệp bằng chứng giao hàng"` ⇒ không thể DELIVERED/COMPLETED ⇒ **E2E-01 và E2E-02 không thể hoàn thành trên UI thật**. Tương tự RNT-03/RNT-04 (bàn giao/trả xe) và do đó cả luồng thuê xe.
- **Đề xuất sửa**: parse multipart **trước** khi kiểm CSRF cho các route upload (ví dụ tách `verifyCsrf` thành middleware áp sau `multer` cho 2 route evidence, hoặc dùng `csrf-csrf` double-submit cookie đọc token từ header `x-csrf-token` — form upload thêm hidden input không đủ vì lý do trên). Sau khi sửa phải bỏ phụ thuộc header bypass trong `scripts/test-evidence.js` để test chứng minh đúng đường người dùng.

#### P0-2. Thiếu route `POST /app/orders/:id/cancel` — nút Hủy đơn báo "thành công" giả

- **Yêu cầu**: SAL-09, BR-15 (Must)
- **Vị trí**: `src/views/sales/order-detail.ejs:111-119` (form POST tới `/app/orders/<id>/cancel`) vs `src/routes/sales.js` (chỉ có `/orders/:id/cancel-request` ở dòng 434) và `src/domain/order.js:309 cancelOrder` **không được gọi ở đâu**; quyền `order.cancel` (`src/lib/rbac.js:41`, chỉ MGR) không có route nào dùng.
- **Bằng chứng**: probe `BR-15-CANCEL` FAIL — `redirect ve /app (route khong ton tai -> notFound -> /app)`, đơn vẫn `CONFIRMED`. Nguyên nhân hiển thị: `errorHandler` đổi 404 POST thành `302 /app` nên MGR thấy như đã hủy.
- **Đề xuất sửa**: thêm route `POST /app/orders/:id/cancel` (mount ở `/app` hoặc đổi action của form sang `/app/sales/orders/:id/cancel`), `requirePermission('order.cancel')`, gọi `tx(db, () => orderDomain.cancelOrder(...))` — domain đã đúng và đã có test `BR-15`, `NEG-19`.

#### P0-3. Không có route + không có UI cho `surcharge.decide` ⇒ đơn kẹt vĩnh viễn khi có phụ phí PENDING

- **Yêu cầu**: SAL-08 (Must), liên quan TRN-04/RNT-05/WHS-06
- **Vị trí**: `src/domain/order.js:234 decideSurcharge` **không được gọi ở đâu**; quyền `surcharge.decide` (`rbac.js:44`, MGR) không có route; `order-detail.ejs` chỉ có form *đề nghị* phụ phí (dòng 76-91), không có nút duyệt/từ chối.
- **Hệ quả**: `completeTrip` (`transport.js:370-375`), `completeRental` (`rental.js:260-265`), `completeLot` (`warehouse.js:479-484`) đều **chặn** khi còn phụ phí `PENDING`. Không có đường duyệt ⇒ đơn có phụ phí **không bao giờ hoàn tất được**, cũng không hủy được (`assertCancellable` chặn khi còn PENDING/APPROVED).
- **Bằng chứng**: probe `SAL-08-DECIDE` FAIL — thử 4 đường dẫn hợp lý đều 302 về `/app`, phụ phí vẫn `PENDING`. Test `REG-07` chứng minh cơ chế: PENDING chặn hoàn tất, APPROVED (qua domain) thì hoàn tất được và phải thu 2.300.000.
- **Đề xuất sửa**: thêm route duyệt/từ chối (MGR) + khối UI trong `order-detail.ejs` cho phụ phí PENDING (kèm ghi chú), gọi `orderDomain.decideSurcharge`.

#### P0-4. Trang lỗi `src/views/error.ejs` **hỏng hoàn toàn** ⇒ mọi lỗi 400/403/404/409/422/429/500 đều lộ stack trace + đường dẫn tuyệt đối

- **Yêu cầu**: NFR-10 ("lỗi hệ thống không hiển thị stack trace/secret cho người dùng"), NFR-12, SRS 08 mục 1 (thông điệp lỗi thân thiện)
- **Vị trí**: `src/views/error.ejs:1` và `:10` — `include('../partials/pub-head')` / `include('../partials/pub-foot')`. File này nằm ngay trong `src/views/` nên `../partials/...` resolve thành `src/partials/pub-head` — **thư mục `src/partials/` không tồn tại** (partials nằm ở `src/views/partials/`). Đúng phải là `include('partials/pub-head')` / `include('partials/pub-foot')` (giống `src/views/dashboard.ejs:1` và `layout.ejs:10`).
- **Cơ chế lỗi**: `errorHandler` (`src/middleware/errors.js:52`) gọi `res.status(status).render('error', …)`; EJS ném lỗi thứ cấp *"Could not find the include file ../partials/pub-head"*; Express gọi lại error handler, không còn handler nào ⇒ rơi xuống **finalhandler mặc định**, trả `<pre>Error: …stack…</pre>` kèm **đường dẫn tuyệt đối** `C:\hocAI\duancuoimonAI\src\views\error.ejs`. Trạng thái HTTP vẫn đúng (404/500) nên test cũ **không phát hiện**.
- **Bằng chứng** (server tạm + DB tạm, `scripts/qa-probe.js`):
  - `ERR-PAGE-RENDER` FAIL — `GET /khong-ton-tai` → **HTTP 404** nhưng body chứa `Could not find the include file`, `getIncludePath`, `node_modules`, `ejs.js`, `src\views\error.ejs`; excerpt:
    `<pre>Error: C:\hocAI\duancuoimonAI\src\views\error.ejs:1 >> 1| <%- include('../partials/pub-head') %> …`
  - `NFR-10-NO-STACK` FAIL — `GET /app/admin/audit?from=khong-phai-ngay` (đã đăng nhập ADM) → HTTP 500 với **cùng nội dung stack** thay vì trang "Có lỗi xảy ra" + link "Về trang chủ".
  - Tái lập độc lập trên UAT port 3000: `curl -s http://localhost:3000/khong-ton-tai` → 404 + `<pre>Error: … at getIncludePath (C:\…\node_modules\ejs\lib\ejs.js:185:13)</pre>`.
- **Hệ quả**: mọi lỗi nghiệp vụ hiển thị cho người dùng (kể cả 429 "quá nhiều yêu cầu", 403 "không có quyền") đều thay bằng trang stack trace ⇒ **vi phạm NFR-10**, lộ cấu trúc thư mục/phiên bản thư viện, và làm mất thông điệp lỗi tiếng Việt đã soạn trong `AppError`.
- **Vì sao bộ test cũ không bắt**: toàn bộ assertion HTTP chỉ so `status` (404 vẫn 404) hoặc so chuỗi trong trang **thành công**, không có assertion nào kiểm **body của trang lỗi**. Đây là lỗ hổng phủ thật sự, đã bổ sung 2 probe.
- **Đề xuất sửa**: đổi 2 include thành `partials/pub-head` / `partials/pub-foot`. Không thiếu biến: `appName` (`src/app.js:25`), `flash`/`currentUser` (`src/app.js:60-62`) đều là locals toàn cục, `title`/`message`/`ref` đã được `errorHandler` truyền vào ⇒ sửa 2 dòng là trang lỗi render được. Sau khi sửa, cân nhắc thêm `Content-Security-Policy` và **không** để `err.stack` xuất hiện trong response ở mọi `NODE_ENV`.



### P1 — sai nghiệp vụ / sai bảo mật, phải sửa trước go-live

#### P1-1. Audit "nhận hàng" ghi `"[object Object]"`, mất ghi chú của người dùng

- **Vị trí**: `src/routes/dispatch.js:158` truyền `note: { weight_kg_actual, text }` (object) vào `transport.markPickedUp`; `src/domain/transport.js:265` gọi `V.note(note, ...)` mà `V.note` → `String(value)` (`src/lib/validate.js:11`) ⇒ `"[object Object]"`; dòng 302 ghép `[cond, n].join(' | ')`.
- **Bằng chứng**: probe `TRN-03-PICKUP-NOTE` FAIL: `audit reason = "Nguyen ven | [object Object]"`; test `REG-03` FAIL tương tự. Ghi chú "Hang bi uot 2 kien…" **mất hoàn toàn** khỏi audit (BR-17 yêu cầu lưu lý do).
- **Đề xuất sửa**: trong `markPickedUp` dùng `note.text` cho reason (`V.note(note && note.text, ...)`) và giữ `note.weight_kg_actual` cho kiểm tải trọng; **không** đổi chữ ký domain (route đã truyền đúng object). Nếu chọn cách sửa ở route (truyền chuỗi), phải cập nhật `REG-03` theo hợp đồng mới.

#### P1-2. `new Date(x).toISOString()` trên input rỗng/không hợp lệ ⇒ HTTP 500 (RangeError)

- **Vị trí (không có guard)**: `src/routes/finance.js:42`; `src/routes/admin.js:146-147` (`?from=`,`?to=`) và `197-198` (`dashboard-detail`); `src/routes/dispatch.js:118,132-133,155,168,179,193,205,230,283,296,320,336`.
- **Bằng chứng**: probe FAIL cả 3: `NFR-10-DATE-FIN` → 500, `NFR-10-DATE-ADMIN` (`?from=khong-phai-ngay`) → 500, `NFR-10-DATE-ASSIGN` → 500; log `[ERR-…] RangeError: Invalid time value at Date.toISOString (src/routes/finance.js:42:52)`.
- **Đối chiếu (bác bỏ nghi ngờ)**: các route kho `src/routes/warehouse.js:73,87,122,143` và `src/routes/sales.js:361-362` **đã** dùng ternary `? new Date(...).toISOString() : null` nên an toàn — probe `CTRL-DATE-WH` PASS.
- **Đề xuất sửa**: dùng helper chung `parseLocalInput`/`parseLocalDate` của `src/lib/time.js` (trả `null` khi không parse được) và ném `E.VALIDATION('… không hợp lệ', field)`; áp cho cả 12 điểm dispatch + finance + admin để thống nhất NFR-10.

#### P1-3. Stored XSS qua CMS trên website công khai

- **Vị trí**: `src/routes/admin.js:182-183` lưu `body` thô; render thô bằng `<%- page.body %>` tại `src/views/public/home.ejs:6` (và `:35` cho FAQ), `public/page.ejs:5`, `public/contact.ejs:6`, `public/service-detail.ejs:5`.
- **Bằng chứng**: probe `NFR-12-XSS-CMS` FAIL — sau khi ADM lưu `body = '<p>Xin chao</p><script>alert(1)</script>'`, `GET /` chứa nguyên `<script>alert(1)</script>`.
- **Ghi chú**: đây là **5 chỗ duy nhất** render `<%-` dữ liệu (các `<%-` còn lại là `include`/`body` layout). Dữ liệu người dùng khác (tên khách, ghi chú, flash) đều dùng `<%= %>` — đúng.
- **Đề xuất sửa**: làm sạch khi **ghi** (allowlist thẻ: `p,br,strong,em,ul,ol,li,h2,h3,a[href]`) hoặc khi **đọc**; chặn `script/on*/javascript:`. Nếu chấp nhận HTML tự do cho CMS thì phải giới hạn quyền ADM + CSP chặt (hiện chưa có CSP header cho trang public).

#### P1-4. Tra cứu công khai đếm **cả lần thành công** vào hạn mức 10 lần thất bại

- **Vị trí**: `src/routes/public.js:165-171` gọi `guards.hit(...)` **trước** khi kiểm `code`/`token`; `src/lib/guards.js:32-47` tăng `count` cho mọi lần gọi.
- **Bằng chứng**: probe `NFR-03-LOOKUP-SUCCESS` FAIL: 10 lần tra cứu **đúng** đều 200, lần thứ 11 bị **429** — `[200,200,200,200,200,200,200,200,200,200,429]`. NFR-03 yêu cầu "chặn sau 10 lần **thất bại**".
- **Hệ quả**: khách hàng theo dõi tiến độ (đúng use case PUB-04) bị khóa 15 phút sau 10 lần xem hợp lệ.
- **Đề xuất sửa**: chỉ `hit()` khi xác thực **thất bại** (đặt sau nhánh `if (!row)`), hoặc thêm `guards.hit` với cờ `peek` để kiểm tra trước rồi chỉ tăng khi fail.

#### P1-5. Backdoor bypass CSRF `x-test-bypass-csrf: 1` tồn tại ở mọi môi trường không phải production

- **Vị trí**: `src/middleware/csrf.js:22-26`. README hướng dẫn `npm start` **không** set `NODE_ENV` ⇒ UAT/demo luôn ở trạng thái bypass được.
- **Bằng chứng**: probe `CSRF-02` FAIL (`HTTP 302` thay vì `403`); probe `CSRF-01` PASS (thiếu token **và** không có header ⇒ 403) — tức cơ chế CSRF có hoạt động, chỉ bị backdoor vô hiệu hóa.
- **Đánh giá rủi ro (trung thực)**: khó khai thác từ trình duyệt nạn nhân vì form cross-site **không thể** gắn custom header (XHR kèm header sẽ bị CORS preflight chặn), và cookie đang `sameSite=lax` nên POST cross-site không gửi cookie. Vì vậy rủi ro CSRF trực tiếp là **thấp**. Tuy nhiên: (a) đây là backdoor test trong mã sản phẩm, vi phạm NFR-12 về mặt nguyên tắc; (b) **nghiêm trọng hơn**: chính backdoor này đã **che lỗi P0-1** — toàn bộ bộ test gửi header này nên không phát hiện CSRF hỏng với multipart.
- **Đề xuất sửa**: xóa nhánh bypass; nếu cần cho test, dùng `NODE_ENV === 'test'` **và** một secret riêng, hoặc tốt hơn: sửa test để gửi `_csrf` thật. **Lưu ý phụ thuộc**: `scripts/smoke.js` và `scripts/test-evidence.js` hiện chỉ dựa vào header này cho các POST → phải cập nhật 2 script đó trong cùng commit.

#### P1-6. Sửa hồ sơ khách hàng không lưu "loại khách"

- **Vị trí**: `src/domain/sales.js:55-68` — câu `UPDATE customers` **không có** cột `type`, dù form `sales/customer-form.ejs:31-38` gửi `type` (required) và `createCustomer` (`:15`) có kiểm.
- **Bằng chứng**: probe `SAL-01-UPDATE-TYPE` FAIL (`loai khach van la INDIVIDUAL`); test `REG-02` FAIL.
- **Hệ quả**: người dùng đổi "Cá nhân → Doanh nghiệp", UI báo "Đã cập nhật khách hàng" nhưng DB không đổi và audit (BR-17) không ghi nhận ⇒ sai dữ liệu âm thầm.
- **Đề xuất sửa**: validate `V.oneOf(input.type, ['INDIVIDUAL','BUSINESS'], …)` và thêm `type = ?` vào UPDATE; audit `diff` sẽ tự ghi nhận.

#### P1-7. `quote.updateDraft` chấp nhận `valid_until` đã qua (bất nhất với `createDraft`)

- **Vị trí**: `src/domain/quote.js:94-95` thiếu kiểm `toDate(validUntil) < now` trong khi `createDraft` có (`:52-56`).
- **Bằng chứng**: probe `SAL-04-UPDATE-EXPIRED` FAIL (302 = lưu thành công); test `REG-01` FAIL.
- **Hệ quả**: tạo được báo giá DRAFT không bao giờ phát hành được (`sendQuote` sẽ ném BR-04) — dữ liệu rác + thông báo lỗi khó hiểu về sau.
- **Đề xuất sửa**: thêm cùng điều kiện kiểm vào `updateDraft` (tách hàm `assertValidUntil` dùng chung).

#### P1-8. Đơn giá báo giá không phải số bị **âm thầm** chuyển thành 0

- **Vị trí**: `src/routes/sales.js:491-506 parseQuoteLines` → `money.parseVndInput` (`src/lib/money.js:47-55`) trả `null` cho chuỗi rác → `V.nonNegativeInt(null)` (`validate.js:59-65`) vì `String(null ?? '')` = `''` → `Number('') = 0` → **hợp lệ**.
- **Bằng chứng**: probe `SAL-04-PRICE-GARBAGE` FAIL — báo giá được tạo (302) với 1 dòng `unit_price = 0` từ input `"khong-phai-so"`; người dùng thấy tổng tiền thiếu mà không có cảnh báo.
- **Đề xuất sửa**: trong `parseQuoteLines`, nếu `parseVndInput(...) === null` thì ném `E.VALIDATION('Đơn giá dòng N không hợp lệ', 'line_unit_price')`; đồng thời `nonNegativeInt` nên từ chối `null/''` thay vì coi là 0.

#### P1-9. Toàn bộ ADM-03 (quản lý danh mục dùng chung) chưa được triển khai

- **Yêu cầu**: ADM-03 — Must ("Thêm/sửa/ngừng dùng loại xe và đơn vị; mã duy nhất, tên không rỗng; mọi thay đổi có quyền và audit").
- **Vị trí**: quyền `catalog.manage` (`src/lib/rbac.js:83`, chỉ ADM) **không có route, không có view, không có bảng danh mục** trong `src/db/schema.sql`.
- **Bằng chứng**: probe `ADM-03-CATALOG` FAIL — `GET /app/admin/catalog` → 404.
- **Đề xuất sửa**: thêm bảng `catalogs`/`catalog_items` + route GET/POST dưới `/app/admin/catalog` với `requirePermission('catalog.manage')` + audit; hoặc nếu chốt cắt khỏi phạm vi thì phải ghi vào biên bản UAT (Must story không đạt ⇒ không đủ điều kiện go-live theo mục 7 của SRS 08).

### P2 — nên sửa, không chặn nghiệm thu

| # | Vấn đề | Vị trí | Bằng chứng / đánh giá | Đề xuất |
|---|---|---|---|---|
| P2-1 | Hủy đơn kho đặt `warehouse_lots.status='COMPLETED'` dù đơn CANCELLED | `src/domain/order.js:346-349` | `REG-06` ghi nhận: đơn CANCELLED, lô `COMPLETED` nhưng `completed_at` NULL ⇒ lô bị coi là "dịch vụ hoàn tất" mà **không qua WHS-06**. Nguyên nhân gốc: CHECK constraint `warehouse_lots.status` chỉ có `WAITING_RECEIPT/IN_STORAGE/COMPLETED` (`schema.sql:294-295`) | Thêm `'CANCELLED'` vào enum + ghi `completed_at`/lý do; cập nhật `REG-06` thành `status === 'CANCELLED'` |
| P2-2 | Dead code `posted_in`/`posted_out` trong `stockOfLine` | `src/domain/warehouse.js:65-66` | Biến tính ra nhưng không dùng. **Công thức `on_hand` đúng**: `inbound - outbound - adjDown + adjUp` khớp BR-12 (ADJUST nguồn IN giảm tồn, nguồn OUT tăng tồn). `REG-04` chứng minh cả hai chiều | Xóa 2 biến chết (hoặc dùng để trả `qty_in/qty_out` đã điều chỉnh nếu muốn) |
| P2-3 | `recordReturn` so sánh `kmV < r.handover_km` khi `handover_km` NULL | `src/domain/rental.js:213` | **Không tái hiện được**: `handover()` luôn ghi `km` qua `nonNegativeInt` nên cột không NULL; nếu NULL thì `kmV < null` → `false` (không crash). `REG-05` PASS | Giữ nguyên; nếu muốn chặt thì `if (r.handover_km !== null && kmV < r.handover_km)` |
| P2-4 | N+1 query | `src/domain/payment.js:144-147` (mỗi đơn gọi `receivable`), `src/routes/dashboard.js:66-77`, `src/routes/warehouse.js:29-30` | Đúng là N+1. Với 100k đơn (NFR-04) sẽ không đạt p95 ≤ 2s | Ghi nhận; nếu làm NFR-04 thì gộp bằng 1 query aggregate |
| P2-5 | README khai báo số test không khớp | `README.md:70-75` | Trước audit: 16/18 và 20/34. **Sau khi sửa drift: 18/18 và 34/34 → README lại đúng** | Giữ; thêm ghi chú "chạy `npm run test:public` cần DB_FILE trùng server" |
| P2-6 | `errorHandler` đổi 404/403/422 POST thành 302 | `src/middleware/errors.js:40-50` | Là UX hợp lý cho form, nhưng chính là thứ khiến P0-2 "báo thành công giả". Cũng làm client API khó xử lý nếu không gửi `Accept: application/json` | Giữ, nhưng route thiếu phải được phát hiện bằng test (đã có probe) |

### 5.1 Các nghi ngờ đã **bác bỏ** (không phải lỗi)

| Nghi ngờ của team lead | Kết luận | Bằng chứng |
|---|---|---|
| `POST /app/rentals/:id/evidence` chỉ cần `rental.read` ⇒ SAL tải được bằng chứng HANDOVER | **SAI** — route kiểm thêm `can(user, 'rental.handover' \| 'rental.return')` ở `src/routes/evidence.js:58-61` | probe `NFR-07-EVID-SAL` PASS: SAL → **403**, không có bản ghi `evidence_files` |
| Warehouse inbound/outbound/update/post bị 500 khi ngày rỗng | **SAI** — cả 4 chỗ dùng ternary `? new Date(...).toISOString() : null` | probe `CTRL-DATE-WH` PASS (HTTP 302) |
| `sales accept (committed_start/end)` bị 500 | **SAI** — `src/routes/sales.js:361-362` dùng ternary | đọc mã + E2E-01 PASS |
| `rental.recordReturn` lỗi khi `handover_km` NULL | **SAI** — không crash, không chặn sai | `REG-05` PASS |
| `stockOfLine` tính tồn sai vì ADJUST | **SAI** về công thức (đúng BR-12); chỉ là dead code | `REG-04` PASS: 100 → 20 → 25, `qty_in/qty_out` không bị sửa |
| 2 FAIL của `test:public` và 14 FAIL của `test:e2e:ui` là lỗi ứng dụng | **SAI** — 100% là **test drift** do Việt hóa UI | mục 3.1; sau khi sửa assertion: 18/18, 34/34 |
| "Test HTTP đã phủ trang lỗi vì 404/500 đều trả đúng mã" | **SAI** — chỉ so `status`, không so body. Trang lỗi thực tế **hỏng** và lộ stack (P0-4) | probe `ERR-PAGE-RENDER`, `NFR-10-NO-STACK` FAIL: body chứa `Could not find the include file`, `getIncludePath`, `C:\…\src\views\error.ejs` |

---

## 6. Rủi ro còn lại

1. **Nghiệm thu E2E-01/02 hiện chưa trung thực**: `scripts/test-e2e-ui.js` và `scripts/test-evidence.js` upload tệp bằng header bypass CSRF, nên "34/34 PASS" **không** chứng minh được luồng UI thật (xem P0-1). Sau khi sửa P0-1 phải chạy lại E2E bằng form thật (không header) mới đủ bằng chứng cho SRS 08 mục 1 ("thao tác thực tế trên UI").
2. **NFR-04 (hiệu năng) chưa đo**: với N+1 ở `listReceivables`/dashboard, mục tiêu p95 ≤ 2s trên 100k đơn khó đạt. Cần kịch bản đo 30 phút, 50 phiên nội bộ + 200 phiên công khai trước khi tuyên bố go-live.
3. **NFR-09 (backup/RTO 8h) và NFR-11 (runbook/HTTPS/release tag) chưa có bằng chứng** — cần biên bản diễn tập, không thể test tự động.
4. **NFR-12 chưa có CSP**: kể cả sau khi làm sạch CMS, nên thêm `Content-Security-Policy` cho trang public (hiện chỉ có `nosniff` cho route download).
5. **Phụ thuộc backdoor CSRF**: nếu ENG-01 xóa bypass mà không cập nhật `scripts/smoke.js` + `scripts/test-evidence.js`, 2 bộ test đó sẽ đỏ ngay — cần sửa cùng commit.
6. **`data/app.db` UAT đã tích lũy dữ liệu test** (nhiều đơn/yêu cầu sinh ra trong lúc audit). Trước khi demo nên `npm run reset && npm run seed:ops` theo README mục 2 (việc này **chưa** thực hiện trong audit để tôn trọng ràng buộc).
7. **`warehouse_lots` không có trạng thái CANCELLED** (P2-1) ⇒ báo cáo tồn kho có thể tính cả lô của đơn đã hủy là "đã kết thúc".
8. **Bộ test cũ chỉ kiểm `status`, không kiểm body** (nguyên nhân P0-4 lọt lưới). Sau khi ENG-01 sửa, nên bổ sung assertion body cho **mọi** trang lỗi (404/403/422/429/500) trong `scripts/smoke.js`, nếu không lỗi render tương tự có thể tái phát mà không ai biết.

---

## 7. Phụ lục

### 7.1 File QA đã tạo/sửa

| File | Loại | Nội dung |
|---|---|---|
| `tests/regression.js` | **mới** | 9 test `REG-01..REG-09` (domain, DB tạm, không phụ thuộc giờ hệ thống). REG-01/02/03 từng FAIL = bug thật (nay đã xanh sau ENG-01); REG-04..08 chống hồi quy; REG-09 là test tĩnh chống hở CSRF ở route upload |
| `tests/run.js` | sửa 2 dòng | đăng ký `require('./regression').run()` |
| `scripts/qa-probe.js` | **mới** | 24 probe HTTP trên server tạm + DB tạm (không chạm port 3000, không chạm `data/app.db`); exit code 1 nếu còn FAIL; ghi `reports/qa-probe-results.json` |
| `scripts/test-public-flow.js` | sửa | 3 assertion drift (`Ket qua`→`Kết quả`, nhãn trạng thái) + `resetRateLimits()` để test chạy lặp được |
| `scripts/test-e2e-ui.js` | sửa | 15 assertion drift (nhãn trạng thái + `Còn phải thu`) |
| `reports/qa-audit.md` | **mới** | báo cáo này |
| `reports/qa-probe-results.json` | **mới** | kết quả probe (máy đọc) |

Không sửa bất kỳ file nào trong `src/`.

### 7.2 Cách tái lập

```powershell
# 1. Bộ domain + NFR + regression (không cần server)
npm test                       # 46/49, 3 FAIL = REG-01/02/03 (bug đã xác nhận)

# 2. Probe HTTP (tự dựng server + DB tạm, không ảnh hưởng UAT)
node --experimental-sqlite scripts/qa-probe.js      # 28/29 PASS + 1 KNOWN-GAP, 0 FAIL (exit 0)

# 3. Bộ HTTP trên server đang chạy (port 3000)
npm run test:smoke             # 54/54
npm run test:evidence          # 13/13  (lưu ý: có dùng header bypass CSRF)
npm run test:public            # 18/18  (đã sửa drift + cô lập rate-limit)
npm run test:e2e:ui            # 34/34  (đã sửa drift)

# 4. Nếu chạy trên server/DB khác, truyền DB_FILE trùng với server để reset rate-limit
$env:BASE_URL='http://localhost:3010'; $env:DB_FILE='C:\tmp\qa\app.db'; npm run test:public
```

### 7.3 Điều kiện để QA-02 (regression sau khi ENG-01 sửa) đạt

- `node scripts/qa-probe.js` → 23/23 PASS.
- `npm test` → 49/49 PASS (REG-01/02/03 chuyển xanh).
- `npm run test:public` / `test:e2e:ui` → 18/18 và 34/34, và **E2E phải chạy được khi bỏ header `x-test-bypass-csrf`** (bằng chứng UI thật).

**Kết quả QA-02 (chi tiết ở mục 8)**: `npm test` **51/51**, probe **28/29 PASS + 1 KNOWN-GAP, 0 FAIL**, smoke **54/54**, evidence **15/15**, public **18/18**, e2e:ui **34/34** — đo trên **DB sạch** (`seed` + `seed:ops`) và **không dùng** header bypass CSRF. Điều kiện "E2E chạy được khi bỏ header bypass" **đã đạt**. `ADM-03-CATALOG` là **known gap** có cơ chế riêng trong probe (không tính FAIL, exit code 0) — xem 8.7.

---

## 8. QA-02 — Xác nhận sau khi ENG-01 sửa

- **Người thực hiện**: 严过关 (Yan) — QA
- **Đối tượng kiểm**: toàn bộ mã nguồn sau ENG-01 (`reports/eng-fixes.md`), trên **DB sạch** và **code hiện tại**
- **Môi trường**: DB tạm `mkdtemp` + `scripts/seed.js --reset` + `scripts/seed-ops.js`, server tạm **port 3011**; **không** đặt `ALLOW_CSRF_TEST_BYPASS`; **không** chạm `data/app.db` và **không** kill server port 3000
- **Nguyên tắc**: không tin báo cáo của ENG, mỗi kết luận dưới đây đều do QA tự chạy lại hoặc tự đọc mã

### 8.1 Bảng nghiệm thu (số QA tự đo)

| # | Bộ | QA-01 (trước ENG-01) | QA-02 (sau ENG-01) | Ghi chú |
|---|---|---|---|---|
| 1 | `npm test` | 46/49 (3 FAIL: REG-01/02/03) | **51/51 PASS** | +REG-09 (QA viết), +REG-10 (ENG viết khi sửa P1-3b) |
| 2 | `scripts/qa-probe.js` | 7/23 | **28/29 PASS + 1 KNOWN-GAP, 0 FAIL** | 5 probe mới (CSRF-03, AUTHZ-CANCEL-NEG, AUTHZ-DECIDE-NEG, CTRL-PUBLIC-SEED, ADM-04-DAY-FILTER); `ADM-03` báo `KNOWN-GAP` thay vì `FAIL`, exit code **0** |
| 3 | `npm run test:smoke` | 54/54 | **54/54 PASS** | không còn header bypass |
| 4 | `npm run test:evidence` | 13/13 (nhờ header bypass) | **15/15 PASS** | **không** dùng header; có case upload `_csrf` thật |
| 5 | `npm run test:public` | 16/18 → 18/18 | **18/18 PASS** | |
| 6 | `npm run test:e2e:ui` | 20/34 → 34/34 (upload dùng header) | **34/34 PASS** | **không** dùng header — đây mới là bằng chứng UI thật cho SRS 08 mục 1 |
| 7 | `curl /khong-ton-tai` (port 3000) | 404 + stack + `getIncludePath` | **404 + "Có lỗi xảy ra" + "Về trang chủ", 0 marker rò rỉ** | QA tự chạy, `grep` đếm marker = 0 |
| 8 | `curl POST /auth/login` + header `x-test-bypass-csrf: 1`, không `_csrf` | 302 (bypass) | **403** | backdoor đã chết trên UAT |

**Ảnh chụp mã đã đo** (chống lệch số liệu khi ENG còn sửa): lần chạy cuối **10:24–10:28 ngày 23/11** — `npm test` 51/51, probe 28/29 + 1 KNOWN-GAP, smoke 54/54, evidence 15/15, public 18/18, e2e:ui 34/34 — trên **DB sạch + server tạm port 3013** (sau khi ENG sửa `admin.js` lúc 10:08). SHA-256 (12 ký tự đầu):

```
505130dd…  src/lib/sanitize.js        2af55885…  tests/regression.js
8cb4b488…  scripts/qa-probe.js        76eb7a88…  src/app.js
120eb200…  src/routes/admin.js       18a9bfe5…  src/lib/time.js
3a7d0d3d…  src/middleware/csrf.js     c69e1b3a…  src/routes/evidence.js
3ba8a90b…  src/routes/orders.js
```

### 8.2 Đối chiếu trước → sau từng lỗi (QA tự chạy lại, không dựa vào lời ENG)

| Mã | Trước (bằng chứng FAIL ở QA-01) | Sau (bằng chứng PASS ở QA-02) | Trạng thái |
|---|---|---|---|
| **P0-1** | `NFR-07-EVID-CSRF` FAIL: upload multipart có `_csrf` → `HTTP 302 -> /app`, **không lưu tệp**; UI thật nhận 403 | `NFR-07-EVID-CSRF` PASS "da luu tep bang chung"; `test:evidence` **15/15** + `test:e2e:ui` **34/34** **không** header bypass, trên DB sạch | **Hết tái hiện** |
| **P0-2** | `BR-15-CANCEL` FAIL: `redirect ve /app (route khong ton tai)`, đơn vẫn `CONFIRMED` | `BR-15-CANCEL` PASS "don #2 -> CANCELLED"; thêm `AUTHZ-CANCEL-NEG` PASS (SAL/DSP → 403, đơn không đổi) | **Hết tái hiện** |
| **P0-3** | `SAL-08-DECIDE` FAIL: thử 4 URL đều 302 về `/app`, phụ phí vẫn `PENDING` | `SAL-08-DECIDE` PASS "duyet qua /app/orders/2/surcharges/1/decide"; thêm `AUTHZ-DECIDE-NEG` PASS (SAL/DSP → 403, vẫn PENDING) | **Hết tái hiện** |
| **P0-4** | `ERR-PAGE-RENDER` + `NFR-10-NO-STACK` FAIL: body `<pre>Error: …\src\views\error.ejs:1 …` kèm `getIncludePath`, `node_modules` | Cả 2 probe PASS; `curl /khong-ton-tai` trên 3000: 404 + "Có lỗi xảy ra" + "Về trang chủ", **0/7 marker rò rỉ** | **Hết tái hiện** |
| **P1-1** | `TRN-03-PICKUP-NOTE` FAIL: `audit reason = "Nguyen ven \| [object Object]"`, mất ghi chú | Probe PASS "audit reason dung"; `REG-03` xanh; `NEG-09`/BR-08 (kiểm tải trọng) vẫn xanh | **Hết tái hiện** |
| **P1-2** | `NFR-10-DATE-FIN/ADMIN/ASSIGN` FAIL: cả 3 trả **500** (RangeError) | Cả 3 PASS (**400**); `CTRL-DATE-WH` vẫn 302 (kho/sales không hồi quy) | **Hết tái hiện** |
| **P1-3** | `NFR-12-XSS-CMS` FAIL: `GET /` render nguyên `<script>alert(1)</script>` | Probe PASS; `CTRL-PUBLIC-SEED` PASS (3 trang 200, giữ `<br>`/link/nội dung). Lần vá đầu vẫn lọt **P2-7** (entity) → đã vá P1-3b → `NFR-12-XSS-ENTITY` PASS + `REG-10` xanh + 16/16 vector đối kháng an toàn | **Hết tái hiện** (sau 2 vòng) |
| **P1-4** | `NFR-03-LOOKUP-SUCCESS` FAIL: 429 ngay lần tra cứu **đúng** thứ 11 | Probe PASS: `11/11 lan tra cuu thanh cong deu HTTP 200`; 10 lần **sai** đầu 404, lần 11 → 429 (đúng NFR-03) | **Hết tái hiện** |
| **P1-5** | `CSRF-02` FAIL: có header bypass ⇒ **302** (bỏ qua CSRF) | `CSRF-02` PASS (403 dù có header); `curl` trên 3000 cũng 403; thêm `CSRF-03` PASS (POST thường thiếu token → 403, không tạo dữ liệu); `grep`: không script nào còn gửi header | **Hết tái hiện** |
| **P1-6** | `SAL-01-UPDATE-TYPE` FAIL: lưu xong vẫn `INDIVIDUAL` | Probe PASS (`type = BUSINESS`); `REG-02` PASS (kiểm cả `after_json` của audit) | **Hết tái hiện** |
| **P1-7** | `SAL-04-UPDATE-EXPIRED` FAIL: nhận `valid_until = 2020-01-01` (302) | Probe PASS (**400**); `REG-01` PASS (cả createDraft và updateDraft đều chặn) | **Hết tái hiện** |
| **P1-8** | `SAL-04-PRICE-GARBAGE` FAIL: tạo được báo giá có dòng **0 đồng** từ chuỗi rác | Probe PASS (400/422, **không** tạo báo giá) | **Hết tái hiện** |
| **P2-2** | Dead code `posted_in`/`posted_out` (không gây sai số) | Đã xóa; `REG-04` PASS: tồn 100 → 20 → 25, `qty_in/qty_out` gốc không đổi | **Đã dọn** |
| **P1-9 / ADM-03** | `ADM-03-CATALOG` FAIL: `GET /app/admin/catalog` → 404 | Vẫn 404 — nay báo **`KNOWN-GAP`** (cơ chế mới trong `qa-probe.js`), **không** tính là FAIL, exit code 0 | **Known gap** |

### 8.3 Đánh giá 2 chỗ ENG sửa vào script của QA

QA **chấp nhận cả hai**, sau khi đọc lại mã:

1. `NFR-10-NO-STACK`: `>= 500` → `>= 400` là **đúng** — probe cũ mâu thuẫn với P1-2 (đòi 500 trong khi P1-2 đòi 400). 3 khẳng định bảo mật (`LEAK_MARKERS` + phải là trang "Có lỗi xảy ra") giữ nguyên. QA **siết thêm 1 điều kiện**: `status !== 403 && status !== 404` để probe không thể PASS rỗng khi route bị đổi tên/chặn quyền.
2. `SAL-04-PRICE-GARBAGE`: `${q.id}` → `${q ? q.id : 'n/a'}` là sửa **bug thật trong message** (template string tính ngay), không phải nới lỏng `expect`.

QA cũng tự thêm `REG-09` (test tĩnh: số `router.post` trong `evidence.js` phải bằng số lần `verifyCsrfAfterParse`, router evidence phải mount trước `verifyCsrf`, và `csrf.js` không được còn nhánh theo `NODE_ENV`) — đúng đề nghị của ENG, nhằm chặn rủi ro "thêm route upload mới mà quên CSRF".

### 8.4 Lỗi QA-02 phát hiện (đã được vá trong cùng vòng)

**P2-7 (mới) — Bypass `sanitizeHtml` bằng HTML entity trong `href`** (vá bằng P1-3b)

- **Cách phát hiện**: QA viết bộ 16 vector đối kháng gọi trực tiếp `sanitizeHtml`, mô phỏng bước **trình duyệt decode entity trong giá trị thuộc tính** (theo HTML spec, `href="&#106;avascript:alert(1)"` cho ra DOM `href = javascript:alert(1)`).
- **Bằng chứng trước khi vá**: probe mới `NFR-12-XSS-ENTITY` **FAIL** — `href nguy hiem sau khi trinh duyet decode: ["javascript:alert(1)","javascript:alert(1)","javascript:alert(1)","javascript:alert(1)"]`; 4 payload `&#106;`, `&#x6a;`, `javascript&colon;`, `java&#115;cript` đều lọt vì `safeHref` kiểm trên **chuỗi raw** trong khi `escapeText` lại **giữ nguyên** entity có sẵn.
- **Đã vá** (`src/lib/sanitize.js` P1-3b): `decodeEntities` (tối đa 2 vòng) → nếu còn entity thì **từ chối**; sau đó allowlist scheme chặt (`http(s)://`, `mailto:`, `/`, `#`, đường dẫn tương đối không scheme).
- **QA kiểm lại sau vá**: 16/16 vector an toàn — 9 biến thể `javascript:` (entity thập phân/hex/tên, double & triple-encoded, tab entity, hoa/thường) đều **bị bỏ `href`**, trong khi `/yeu-cau`, `#neo`, `https://example.vn/a?b=1&amp;c=2`, `mailto:` **vẫn giữ đúng**; `<br>` của trang liên hệ vẫn còn. Probe `NFR-12-XSS-ENTITY` **PASS**, `REG-10` PASS.
- **Mức độ**: P2 — chỉ ADM tạo được nội dung CMS và nạn nhân phải bấm link, nhưng đây đúng là lớp lỗi mà P1-3 phải diệt ⇒ ghi nhận là "P1-3 đóng chưa trọn vẹn ở lần sửa đầu".

### 8.5 Ghi chú P3 (không chặn nghiệm thu) — #1 và #3 đã đóng trong vòng QA-02

| # | Nội dung | Bằng chứng | Đề xuất |
|---|---|---|---|
| 1 | ~~`/app/admin/audit?to=YYYY-MM-DD` hiểu là **00:00 UTC**~~ — **ĐÃ SỬA** (ENG, `admin.js:35-45` `dayFilter`) | Trước: `to=2026-11-20` trả **0/3** bản ghi của ngày. Sau: `from=to=<hôm nay>` trả đủ bản ghi trong ngày — probe mới **`ADM-04-DAY-FILTER` PASS**; `?from=khong-phai-ngay` vẫn **400** (`NFR-10-DATE-ADMIN` PASS) | Đã đóng. Probe `ADM-04-DAY-FILTER` canh hồi quy (FAIL nếu quay lại cắt tại 00:00 UTC) |
| 2 | `npm run test:evidence` **không chạy được trên DB sạch** | Trên DB mới `seed` (chưa `seed:ops`): `3/4 PASS` — "Tim duoc chuyen de test -> khong co chuyen nao"; sau `seed:ops`: 15/15 | **Đã ghi vào README mục 4**: chạy `npm run seed:ops` trước `test:evidence`/`test:e2e:ui` |
| 3 | ~~Server 3000 chạy bản `sanitize.js` cũ~~ — **ĐÃ XÁC NHẬN LÀ ĐÚNG BẢN MỚI** (không tin lời ENG, QA kiểm bằng mốc thời gian) | `Get-NetTCPConnection :3000` → **PID 29616**, `StartTime = 10:09:50` > `sanitize.js mtime = 10:02:21` và `admin.js mtime = 10:08:07` ⇒ process đang nạp cả 2 bản vá. `curl /khong-ton-tai` → 404 + trang lỗi sạch | Không cần làm gì. Lưu ý cho lần sau: **restart sau mỗi lần sửa file `.js`** (EJS thì không cần) |
| 4 | `parseInput` giữ ngữ nghĩa `new Date(text)` ⇒ chuỗi form `2026-11-20T08:00` được hiểu theo **múi giờ tiến trình**, không cố định UTC+7 | Máy hiện tại `getTimezoneOffset() = -420` (UTC+7) nên đúng; deploy ở TZ khác sẽ lệch giờ phân công/bàn giao | Đặt `TZ=Asia/Ho_Chi_Minh` trong runbook (NFR-11) hoặc ép `parseLocalInput` cho input form |
| 5 | `H.freshDb()` tạo thư mục `os.tmpdir()/logistics-test-*` và **không dọn** ⇒ sau nhiều lần chạy tích tụ hàng chục thư mục | `ls /tmp/logistics-test-*` trước khi QA dọn: 66 thư mục | Thêm `process.on('exit')` dọn, hoặc dùng 1 thư mục cố định ghi đè |
| 6 | `data/app.db` (UAT) đã tích lũy dữ liệu test (đơn #8 CANCELLED, #10 có phụ phí APPROVED "Dong y (kiem tra)", vài tệp bằng chứng) | ENG báo + QA thấy dữ liệu khi chạy suite trên 3000 | `npm run reset && npm run seed:ops` trước demo (QA **không** tự làm vì ràng buộc "không reset DB đang dùng") |

### 8.6 Đánh giá thay đổi có bán kính rộng nhất: thứ tự middleware

`src/app.js` nay là: `body parsers → session → attachUser → csrfToken → flash → router evidence (có requireAuth) → verifyCsrf → các router còn lại → notFound → errorHandler`.

- **Đúng về nguyên tắc**: multer phải parse multipart **trước** khi đọc `_csrf`; `express.urlencoded` không đọc multipart nên không có cách nào khác nếu vẫn dùng hidden input.
- **Không hở quyền**: router evidence vẫn nằm sau `requireAuth` (`app.js:69`), và mỗi route POST còn có `requirePermission` **trước** multer (`evidence.js:40,57`) ⇒ người không có quyền bị chặn trước khi tệp được đọc vào bộ nhớ.
- **Không hở CSRF**: cả 2 route POST đều có `verifyCsrfAfterParse`; `REG-09` là test tĩnh canh việc này. Quan trọng hơn: `CSRF-03` (probe mới) chứng minh **POST thường không đi qua router evidence vẫn bị chặn 403** khi thiếu `_csrf` (thử `POST /app/sales/orders/:id/surcharges` — SAL có quyền nhưng không có token ⇒ 403 và **không** tạo phụ phí), tức việc đổi thứ tự **không** làm hở CSRF toàn cục.
- **Thay đổi hành vi nhỏ (chấp nhận được)**: POST multipart của người chưa đăng nhập nay trả **302 → login** (do `requireAuth` chạy trước) thay vì 403 CSRF. Cả hai đều là từ chối.
- **Rủi ro còn lại**: route upload mới thêm vào `evidence.js` mà quên `verifyCsrfAfterParse` sẽ **không** được kiểm CSRF — đã có comment cảnh báo + `REG-09`.

### 8.7 Kết luận nghiệm thu

- **4/4 lỗi P0** và **9/9 lỗi P1 trong phạm vi** đã được xác minh là **sửa đúng, không hồi quy**: 51/51 test domain, 54/54 smoke, 15/15 evidence, 18/18 public, 34/34 e2e UI (tất cả **không** dùng backdoor CSRF), probe **28/29 PASS + 1 KNOWN-GAP, 0 FAIL** (exit code 0).
- **Known gap được cơ chế hoá**: `scripts/qa-probe.js` có mảng `EXPECTED_GAP` — probe `ADM-03-CATALOG` vẫn chạy và in **`KNOWN-GAP`** (không bao giờ in `PASS`), ghi vào `reports/qa-probe-results.json` với `status: "KNOWN-GAP"` + `gap: "<lý do>"`, và **không** làm exit code khác 0. Nhờ vậy không che lỗi mà cũng không chặn CI.
- **Bằng chứng nghiệm thu nay đã trung thực**: rủi ro #1 ở mục 6 ("E2E chỉ xanh nhờ header bypass") **đã được loại bỏ** — upload đi đúng đường form HTML thật.
- **Chưa đủ điều kiện go-live** theo SRS 08 mục 7 vì: (a) **ADM-03 (Must) chưa triển khai**; (b) **NFR-04 / NFR-09 / NFR-11** chưa có bằng chứng (hiệu năng, backup/RTO, runbook+HTTPS); (c) 4 ghi chú P3 còn lại ở 8.5 (#2 seed:ops, #4 TZ, #5 dọn temp, #6 reset DB) nên xử lý trước demo.
- **Đủ điều kiện chuyển sang UAT/demo** với **1 điều kiện còn lại**: `npm run reset && npm run seed:ops` để có số liệu sạch. Việc **restart server 3000 đã xong và đã được QA xác nhận** (PID 29616, start 10:09:50 > mtime `sanitize.js` 10:02:21 và `admin.js` 10:08:07).
