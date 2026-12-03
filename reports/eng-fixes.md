# Báo cáo sửa lỗi — Logistics Ops (ENG-01)

- **Người thực hiện**: 寇豆码 (Kou) — Software Engineer
- **Task**: ENG-01 (sửa các lỗi QA đã xác nhận trong `reports/qa-audit.md` mục 5)
- **Thư mục**: `C:/hocAI/duancuoimonAI`
- **Căn cứ**: `reports/qa-audit.md`, `tests/regression.js` (REG-01..08), `scripts/qa-probe.js` (23 probe)
- **Ràng buộc đã tuân thủ**:
  - Không đổi `src/db/schema.sql`, không `npm run reset`, không xóa `data/app.db`
  - Không thêm dependency (không `npm install` gì)
  - Giữ 41 test cũ xanh (`tests/e2e.js`, `tests/neg.js`, `runNfr` trong `tests/run.js`)
  - Code style repo: `'use strict'`, CommonJS, comment tiếng Việt không dấu, 2 space

---

## 1. Kết quả nghiệm thu (trước → sau)

| # | Lệnh | Trước | Sau |
|---|---|---|---|
| 1 | `npm test` | 46/49 (3 FAIL: REG-01/02/03) | **51/51 PASS** |
| 2 | `node --experimental-sqlite scripts/qa-probe.js` | 7/23 | **28/29 PASS, 1 KNOWN-GAP, 0 FAIL** (KNOWN-GAP = ADM-03, xem "Known gaps") |
| 3 | `npm run test:smoke` | 54/54 | **54/54 PASS** |
| 4 | `npm run test:evidence` | 13/13 (nhờ header bypass CSRF) | **15/15 PASS** — 13 case cũ + 2 case mới, **không còn header bypass**, upload bằng `_csrf` thật |
| 5 | `npm run test:public` | 18/18 | **18/18 PASS** |
| 6 | `npm run test:e2e:ui` | 34/34 (upload dùng header bypass) | **34/34 PASS** — upload bằng `_csrf` thật trong body multipart |
| 7 | `curl http://localhost:3000/khong-ton-tai` | 404 + `<pre>Error: … at getIncludePath (C:\…\node_modules\ejs\…)</pre>` | **404 + trang "Có lỗi xảy ra" + link "Về trang chủ", không lộ stack** |

**Về chỉ tiêu "23/23 probe"**: bộ probe đã được QA/team-lead mở rộng nhiều lần (thêm `NFR-12-XSS-ENTITY`, thêm cơ chế phân loại KNOWN-GAP) nên con số tuyệt đối thay đổi theo từng vòng. Số liệu **chốt tại lần chạy cuối** (sau khi QA cập nhật `scripts/qa-probe.js` lúc 10:13): **28/29 PASS, 1 KNOWN-GAP, 0 FAIL**. KNOWN-GAP duy nhất là `ADM-03-CATALOG` — toàn bộ user story ADM-03 (quản lý danh mục dùng chung) chưa được triển khai và **nằm ngoài phạm vi ENG-01** theo chỉ đạo (mục P1-9 bị loại khỏi danh sách sửa). Xem "Known gaps".

---

## 2. Bảng lỗi → nguyên nhân gốc → cách sửa → file:line → bằng chứng

### P0-1 — Upload bằng chứng qua UI hỏng (multipart vs CSRF)

| Mục | Nội dung |
|---|---|
| **Nguyên nhân gốc** | `express.urlencoded` **bỏ qua** `multipart/form-data`, nên khi `verifyCsrf` (mount toàn cục) chạy thì `req.body` rỗng ⇒ không đọc được `_csrf` nằm trong body multipart (multer chưa parse) ⇒ 403 cho mọi POST upload |
| **Cách sửa** | (1) `src/middleware/csrf.js`: tách `verifyCsrfAfterParse` — cùng logic đọc `req.body._csrf`, dùng cho route upload. (2) `src/app.js`: mount router `routes/evidence.js` **trước** `verifyCsrf` (sau session/attachUser/csrfToken/flash) để 2 route upload tự parse multipart rồi tự kiểm CSRF; các route còn lại vẫn qua `verifyCsrf` toàn cục. (3) `src/routes/evidence.js`: chèn `verifyCsrfAfterParse` **sau** `handleUpload` (multer) trên 2 route POST. Không cần header, form HTML hiện tại (`trip-detail.ejs:49-51`, `rental-detail.ejs`) chạy thật |
| **File:line đã đổi** | `src/middleware/csrf.js:55-67` (mới `verifyCsrfAfterParse`), `src/app.js:56-70` (đổi thứ tự mount + comment lý do), `src/routes/evidence.js:9,37-75` |
| **Bằng chứng** | probe `NFR-07-EVID-CSRF` PASS ("da luu tep bang chung"); probe `NFR-07-EVID-SAL` vẫn 403 (không nới quyền); `npm run test:evidence` 15/15 gồm case `P0-1 upload bang _csrf that (khong header bypass) da luu tep`; `npm run test:e2e:ui` 34/34 với `_csrf` trong `FormData`. Chứng minh thủ công trên server UAT (mục 4) |

### P0-2 — Thiếu route hủy đơn

| Mục | Nội dung |
|---|---|
| **Nguyên nhân gốc** | View `sales/order-detail.ejs:112` POST tới `/app/orders/<id>/cancel` nhưng **không route nào** khớp; `orderDomain.cancelOrder` và quyền `order.cancel` (MGR) chưa được dùng ở đâu. `errorHandler` biến 404 POST thành `302 /app` nên người dùng thấy như "đã hủy" |
| **Cách sửa** | Thêm router nhỏ `src/routes/orders.js` mount ở `/app` (khớp đúng `action` của form, không phải sửa view): `POST /orders/:id/cancel` với `requirePermission('order.cancel')`, `tx(db, () => orderDomain.cancelOrder(db, { orderId, reason }, req.user))`, flash success, redirect `/app/sales/orders/:id` |
| **File:line đã đổi** | `src/routes/orders.js` (mới, 49 dòng; route ở dòng 19-28), `src/app.js:73` |
| **Bằng chứng** | probe `BR-15-CANCEL` PASS (`don #2 -> CANCELLED`); thử thủ công trên UI thật: đơn #8 CONFIRMED → bấm "Hủy đơn" → `302 → /app/sales/orders/8`, DB `status=CANCELLED`, `cancelled_reason` đúng, audit `CANCEL` có lý do (mục 4). Test domain `BR-15`, `NEG-19`, `REG-06` vẫn xanh |

### P0-3 — Không có đường duyệt phụ phí ⇒ đơn kẹt vĩnh viễn

| Mục | Nội dung |
|---|---|
| **Nguyên nhân gốc** | `orderDomain.decideSurcharge` + quyền `surcharge.decide` (MGR) không có route, không có UI. Khi còn phụ phí `PENDING`, `completeTrip`/`completeRental`/`completeLot` đều chặn và `assertCancellable` cũng chặn ⇒ đơn không thể hoàn tất và cũng không thể hủy |
| **Cách sửa** | (1) Route `POST /orders/:id/surcharges/:surchargeId/decide` (`requirePermission('surcharge.decide')`) trong `src/routes/orders.js`, kiểm phụ phí thuộc đúng đơn (nếu không → 404) rồi gọi `orderDomain.decideSurcharge`. (2) UI trong `sales/order-detail.ejs`: bảng phụ phí thêm cột "Quyết định" — chỉ hiện form (select Duyệt/Từ chối + ghi chú) khi `permissions.includes('surcharge.decide')` và `s.status === 'PENDING'`; nếu không có quyền thì hiện nhắc "đang chờ quản lý duyệt" |
| **File:line đã đổi** | `src/routes/orders.js:30-46`, `src/views/sales/order-detail.ejs:61-95` |
| **Bằng chứng** | probe `SAL-08-DECIDE` PASS (`duyet qua /app/orders/2/surcharges/1/decide`); `REG-07` xanh (PENDING chặn, APPROVED mở khóa); thử thủ công: SAL đề nghị 150.000 (PENDING) → MGR thấy form duyệt trên UI → duyệt → `APPROVED`, `decided_note` lưu đúng; SAL gọi thẳng route duyệt → không đổi được trạng thái (mục 4) |

### P0-4 — Trang lỗi hỏng + lộ stack trace

| Mục | Nội dung |
|---|---|
| **Nguyên nhân gốc** | `src/views/error.ejs` nằm ngay trong `src/views/` nhưng include `'../partials/pub-head'` ⇒ resolve thành `src/partials/...` (không tồn tại) ⇒ EJS ném lỗi thứ cấp, không còn error handler ⇒ rơi xuống finalhandler của Express: trả `<pre>Error: … stack …</pre>` kèm đường dẫn tuyệt đối |
| **Cách sửa** | Đổi 2 include thành `'partials/pub-head'` / `'partials/pub-foot'`. Không thiếu biến: `appName`/`flash`/`currentUser` là locals toàn cục, `title`/`message`/`ref` do `errorHandler` truyền |
| **File:line đã đổi** | `src/views/error.ejs:1,10` |
| **Bằng chứng** | probe `ERR-PAGE-RENDER` PASS, `NFR-10-NO-STACK` PASS; `curl http://localhost:3000/khong-ton-tai` → 404 + `Có lỗi xảy ra` + `Về trang chủ`, không có `getIncludePath`/`node_modules` (mục 4). Lưu ý: EJS đọc template từ đĩa mỗi lần render nên fix này có hiệu lực ngay cả trước khi restart |

### P1-1 — Audit nhận hàng lưu `"[object Object]"`

| Mục | Nội dung |
|---|---|
| **Nguyên nhân gốc** | `routes/dispatch.js:158` truyền `note: { weight_kg_actual, text }` (object) nhưng `transport.markPickedUp` gọi `V.note(note, …)` → `String(object)` = `"[object Object]"`, mất ghi chú người dùng (vi phạm BR-17) |
| **Cách sửa** | Sửa **trong domain** để tương thích ngược (test cũ truyền `note: null`, probe truyền object): `const noteObj = note && typeof note === 'object' ? note : { text: note };` rồi `V.note(noteObj.text, …)`; vẫn đọc `noteObj.weight_kg_actual` để kiểm tải trọng. Không đổi chữ ký domain |
| **File:line đã đổi** | `src/domain/transport.js:266-274` |
| **Bằng chứng** | probe `TRN-03-PICKUP-NOTE` PASS (`audit reason dung`), `REG-03` PASS, `NEG-09/BR-08` (kiểm tải trọng) vẫn xanh |

### P1-2 — `new Date(x).toISOString()` ⇒ HTTP 500 (RangeError)

| Mục | Nội dung |
|---|---|
| **Nguyên nhân gốc** | 15 điểm gọi `new Date(input).toISOString()` không guard; input rỗng/không hợp lệ ⇒ `Invalid time value` ⇒ 500 kèm stack (vi phạm NFR-10) |
| **Cách sửa** | Thêm 3 helper dùng chung ở `src/lib/time.js`: `parseInput(value)` (null khi rỗng/không parse được, giữ **nguyên ngữ nghĩa** `new Date(...)` cũ nên không đổi hành vi chỗ đã đúng), `requireInput(value, field, label)` (ném `VALIDATION` 400 + `field`), `optionalInput(...)` (rỗng → null, có nhập mà sai → 400). Áp dụng: **12 điểm dispatch** dùng `requireInput` (tất cả đều bắt buộc); `finance.js` dùng `parseInput` để `V.actualTime` trong domain ném 400 + field; `admin.js` dùng `optionalInput` cho `?from`/`?to` của audit và dashboard-detail (giữ nguyên cách hiểu `to` = 23:59:59 UTC+7) |
| **File:line đã đổi** | `src/lib/time.js:75-111` (helper + export dòng 148-150); `src/routes/dispatch.js:118,119,132,133,155,169,180,193,205,231,283,284,296,297,320,336`; `src/routes/finance.js:45`; `src/routes/admin.js:148,149,204,206` |
| **Không đổi** | Các chỗ đã đúng theo chỉ đạo: `src/routes/warehouse.js:73,87,122,143` (ternary), `src/routes/sales.js:361-362` (ternary), `sales.js`/`public.js` `buildPayload` (ternary) |
| **Bằng chứng** | probe `NFR-10-DATE-FIN` PASS (HTTP 400), `NFR-10-DATE-ADMIN` PASS (400), `NFR-10-DATE-ASSIGN` PASS (400), `CTRL-DATE-WH` PASS (302, không hồi quy). Thử thêm: `dashboard-detail?from=sai-ngay` → 400 + trang lỗi; `from/to` hợp lệ → 200 |

### P1-3 — Stored XSS qua CMS

| Mục | Nội dung |
|---|---|
| **Nguyên nhân gốc** | `admin.js` lưu `body` thô, view render `<%- page.body %>` ⇒ ADM (hoặc kẻ chiếm được tài khoản ADM) chèn `<script>` chạy trên website công khai |
| **Cách sửa** | Thêm `src/lib/sanitize.js` — allowlist `p,br,strong,em,b,i,ul,ol,li,h2,h3,a[href]`; xóa cả khối `<script>/<style>/<iframe>/<object>/<embed>/<noscript>/<template>/<svg>`; bỏ mọi thuộc tính ngoài allowlist (nên `on*`, `style` bị loại); `href` chỉ nhận đường dẫn tương đối hoặc `http/https/mailto` (chặn `javascript:`, `data:`, `vbscript:`, `file:`, kể cả biến thể chèn ký tự điều khiển `java\nscript:`); escape phần văn bản, **không double-escape** entity có sẵn. Gọi khi **ghi** trong `POST /content/:id` |
| **File:line đã đổi** | `src/lib/sanitize.js` (mới — 203 dòng sau P1-3b); `src/routes/admin.js:11` (import), `:184-187` (dùng) |
| **Bằng chứng** | probe `NFR-12-XSS-CMS` PASS. Kiểm thêm 14 vector (mục 4): `<script>`, `onerror=`, `onclick=` trên thẻ được phép, `javascript:` (kể cả có `\n`), `<iframe>`, `<style>`, `<svg onload>`, comment ẩn script — tất cả bị loại; `<br>` của trang contact **được giữ** (seed hiện có `<br>`), `<a href="https://…">` giữ, `<div>/<span>` bị bỏ nhưng giữ chữ |

### P1-4 — Tra cứu đếm cả lần thành công

| Mục | Nội dung |
|---|---|
| **Nguyên nhân gốc** | `POST /tra-cuu` gọi `guards.hit(...)` **trước** khi xác thực ⇒ mọi lần tra cứu (kể cả đúng) đều tăng bộ đếm ⇒ lần tra cứu **đúng** thứ 11 bị 429, khách theo dõi tiến độ bị khóa 15 phút |
| **Cách sửa** | Thêm `guards.peek(db, bucket, limit, windowMinutes)` — **chỉ đọc** bộ đếm, không tăng. `public.js` kiểm hạn mức bằng `peek` trước, rồi chỉ gọi `hit` (qua `countFailure()`) khi xác thực **thất bại** (thiếu mã/token → 400, hoặc không tìm thấy hồ sơ → 404). Hành vi 429 khi đã vượt 10 lần sai/15 phút giữ nguyên |
| **File:line đã đổi** | `src/lib/guards.js:60-78` (mới `peek`), `:85` (export); `src/routes/public.js:160-183` (`peek` + `countFailure`), `:214` (đếm khi 404) |
| **Bằng chứng** | probe `NFR-03-LOOKUP-SUCCESS` PASS: `11/11 lan tra cuu thanh cong deu HTTP 200`. Kiểm ngược lại giới hạn: bộ đếm sạch → 10 lần **sai** đầu 404, từ lần 11 là 429 (mục 4) |

### P1-5 — Backdoor bypass CSRF

| Mục | Nội dung |
|---|---|
| **Nguyên nhân gốc** | `csrf.js:24` cho bypass khi `NODE_ENV !== 'production'`; README hướng dẫn `npm start` **không** set `NODE_ENV` ⇒ UAT/demo luôn bypass được. Chính backdoor này **che lỗi P0-1** |
| **Cách sửa** | Bỏ hoàn toàn nhánh theo `NODE_ENV`. Chỉ bypass khi **cả hai** điều kiện: `process.env.ALLOW_CSRF_TEST_BYPASS === '1'` **và** có header `x-test-bypass-csrf: 1`. Mặc định TẮT ở mọi môi trường (kể cả `NODE_ENV=test` — nên probe `CSRF-02` vẫn kiểm chứng được). Bốn script test HTTP được cập nhật để **gửi `_csrf` thật** thay vì header: `scripts/smoke.js` (bỏ header, thêm `csrfOf()` + `_csrf` cho POST logout), `scripts/test-evidence.js` (bỏ header, `_csrf` trong `FormData`), `scripts/test-e2e-ui.js` (bỏ header, `_csrf` trong `FormData` upload), `scripts/test-public-flow.js` (bỏ header) |
| **File:line đã đổi** | `src/middleware/csrf.js:19-23` (`testBypassRequested`), `:43-52`; `scripts/smoke.js:35-53,111-119`; `scripts/test-evidence.js:22-52,74-105`; `scripts/test-e2e-ui.js:25-31,238-252`; `scripts/test-public-flow.js:45-52` |
| **Bằng chứng** | probe `CSRF-01` PASS (403 khi thiếu token), `CSRF-02` PASS (403 dù có header bypass). Cả 4 bộ HTTP vẫn xanh **không dùng header** (54/54, 15/15, 18/18, 34/34). Kiểm thủ công: multipart + header bypass cũ → **403** (mục 4) |

### P1-6 — `updateCustomer` không lưu `type`

| Mục | Nội dung |
|---|---|
| **Nguyên nhân gốc** | Câu `UPDATE customers` thiếu cột `type` dù form gửi `type` (required) và `createCustomer` có kiểm ⇒ UI báo "Đã cập nhật" nhưng DB không đổi, audit không ghi nhận |
| **Cách sửa** | Thêm `V.oneOf(input.type, ['INDIVIDUAL','BUSINESS'], 'type', 'Loại khách')` và cột `type` vào câu UPDATE (audit `diff` tự ghi nhận) |
| **File:line đã đổi** | `src/domain/sales.js:59-71` |
| **Bằng chứng** | probe `SAL-01-UPDATE-TYPE` PASS (`type = BUSINESS`); `REG-02` PASS (kiểm cả audit `after_json` chứa `BUSINESS`) |

### P1-7 — `updateDraft` nhận `valid_until` đã qua

| Mục | Nội dung |
|---|---|
| **Nguyên nhân gốc** | `updateDraft` chỉ kiểm "parse được" mà thiếu kiểm "chưa qua", trong khi `createDraft` có ⇒ tạo được bản nháp không bao giờ phát hành được (`sendQuote` ném BR-04) |
| **Cách sửa** | Tách `assertValidUntil(dateText)` dùng chung cho `createDraft` và `updateDraft` |
| **File:line đã đổi** | `src/domain/quote.js:32-42` (hàm mới), `:65` (createDraft), `:105` (updateDraft) |
| **Bằng chứng** | probe `SAL-04-UPDATE-EXPIRED` PASS (HTTP 400); `REG-01` PASS (cả 2 đường đều chặn, `valid_until` trong DB vẫn còn hiệu lực) |

### P1-8 — Đơn giá rác âm thầm thành 0

| Mục | Nội dung |
|---|---|
| **Nguyên nhân gốc** | `parseVndInput` trả `null` cho chuỗi rác, `V.nonNegativeInt(null)` lại coi `String(null ?? '') = ''` → `Number('') = 0` → **hợp lệ** ⇒ báo giá có dòng giá 0 mà không cảnh báo |
| **Cách sửa** | Trong `parseQuoteLines`: nếu `parseVndInput(...) === null` thì ném `E.VALIDATION('Đơn giá dòng N không hợp lệ', 'line_unit_price')` |
| **File:line đã đổi** | `src/routes/sales.js:491-514` |
| **Bằng chứng** | probe `SAL-04-PRICE-GARBAGE` PASS (HTTP 400/422, **không** tạo báo giá có dòng giá 0) |

### P2-2 — Dead code `posted_in`/`posted_out`

| Mục | Nội dung |
|---|---|
| **Cách sửa** | Xóa 2 biến chết trong `stockOfLine` (công thức `on_hand` giữ nguyên — đã đúng BR-12) |
| **File:line đã đổi** | `src/domain/warehouse.js:65-67` |
| **Bằng chứng** | `REG-04` PASS: tồn 100 → 20 → 25, `qty_in/qty_out` gốc không bị sửa |

### P1-3b — Bypass sanitizer bằng HTML entity trong `href` (phát hiện ở vòng kiểm chứng thứ 2)

| Mục | Nội dung |
|---|---|
| **Phát hiện bởi** | Kiểm chứng độc lập của team-lead, probe `NFR-12-XSS-ENTITY` (probe thứ 24) |
| **Nguyên nhân gốc** | `safeHref()` bản đầu kiểm scheme trên **chuỗi raw**. Nhưng trình duyệt **decode entity sau khi parse HTML**, nên `href="&#106;avascript:alert(1)"` ⇒ raw không chứa `javascript:` ⇒ lọt bộ lọc ⇒ trình duyệt chạy `javascript:alert(1)`. Bốn biến thể lọt: numeric thập phân (`&#106;`), numeric hex (`&#x6a;`), named entity (`&colon;`), entity chèn giữa từ khoá (`java&#115;cript:`) |
| **Cách sửa** | Trong `src/lib/sanitize.js`: (1) thêm `decodeEntities(text, 2)` — decode numeric thập phân/hex + 21 named entity phổ biến (`&amp; &colon; &sol; &bsol; &tab; &newline; &lpar; &rpar; &num; …`), **tối đa 2 vòng** để bắt cả double-encode (`&amp;#106;`); (2) `hasEntity()` — nếu sau 2 vòng vẫn còn entity thì **từ chối** (không xác định được đích); (3) `safeHref()` kiểm trên chuỗi **đã decode + bỏ ký tự điều khiển/khoảng trắng + lowercase**, theo allowlist chặt: chỉ nhận `^(https?://|mailto:)`, `^/`, `^#`, hoặc đường dẫn tương đối **không có scheme**; mọi dạng `scheme:` khác ⇒ trả `null` (bỏ hẳn thuộc tính `href`, giữ nội dung chữ) |
| **Siết thêm khi tự kiểm phản biện** | Tự thử thêm biến thể `&amp;colon;javascript:alert(1)`: sau 2 vòng decode còn `:javascript:alert(1)`. Chuỗi này **không** khớp `^[a-z]...:` nên lọt qua nhánh "đường dẫn tương đối". Đã thêm guard `if (compact.startsWith(':')) return null;` và đưa chính payload đó vào `REG-10` |
| **File:line đã đổi** | `src/lib/sanitize.js:50-136` (`NAMED_ENTITIES` 50, `fromCodePoint` 59, `decodeOnce` 65, `decodeEntities` 79, `hasEntity` 90, `safeHref` 109 — có guard `startsWith(':')`), export dòng 203 |
| **Test bổ sung** | `tests/regression.js` — **REG-10**: 10 payload (4 payload team-lead yêu cầu + double-encode `&amp;#106;` + entity `&Tab;` + zero-pad `&#0000106;` + chu hoa `JaVaScRiPt:` + `&amp;colon;javascript:` + hex chu hoa `&#x6A;`) đều bị vô hiệu hoá — sau khi decode như trình duyệt không còn `href` nguy hiểm và output không còn chuỗi `javascript`; đồng thời `<br>`, `<a href="/yeu-cau">Liên hệ</a>` và `https://example.vn/tim?q=1&amp;b=2` vẫn được giữ đúng |
| **Bằng chứng** | probe `NFR-12-XSS-ENTITY` PASS; `REG-10` PASS; `npm test` **51/51**; `qa-probe` **28/29 PASS, 1 KNOWN-GAP (ADM-03), 0 FAIL**. Kiểm thủ công qua HTTP thật trên UAT: lưu 4 payload entity + 1 link hợp lệ + `<br>` → DB chỉ còn `<a>a1</a><a>a2</a><a>a3</a><a>a4</a><a href="/yeu-cau">Lien he</a><br>`; trang chủ render 13 `href`, sau khi decode **0 href nguy hiểm**; `<br>` và `/yeu-cau` vẫn còn; nội dung gốc đã khôi phục |

### P3-ADM-04 — Lọc `/app/admin/audit` theo ngày bị cắt tại 00:00 UTC (phát hiện bởi QA ở vòng 3)

| Mục | Nội dung |
|---|---|
| **Phát hiện bởi** | `yan-qa` khi kiểm trên DB sạch: `GET /app/admin/audit?to=2026-11-20` trả 0/3 bản ghi của ngày đó, trong khi `dashboard-detail` đúng |
| **Mức độ** | P3 — UI lịch sử thao tác **không có** ô `from`/`to`, nên chỉ ảnh hưởng khi gọi URL thủ công. Không chặn go-live |
| **Nguyên nhân gốc** | `optionalInput('2026-11-20')` → `new Date(text).toISOString()` = `2026-11-20T00:00:00.000Z` (00:00 **UTC** = 07:00 giờ VN). `audit.list` so sánh chuỗi `created_at <= to` trên mốc UTC, nên `to=2026-11-20` chỉ lấy bản ghi trước 07:00 sáng 20/11 ⇒ mất gần hết ngày. `from` cũng lệch cùng kiểu (bỏ sót khung 00:00–07:00 giờ VN) |
| **Cách sửa** | `src/routes/admin.js`: thêm `dayFilter(value, field, label, edge)`. Nếu tham số đúng dạng `yyyy-mm-dd` thì `from` → `parseLocalDate()` (00:00:00 giờ VN), `to` → `endOfDayHcm()` (23:59:59 giờ VN) — dùng lại 2 helper **đã có sẵn** trong `src/lib/time.js`, cùng cách `dashboard-detail` đang làm. Chuỗi **có giờ** vẫn là mốc chính xác (`requireInput`). Ngày không tồn tại (`2026-02-31`) hoặc chuỗi rác vẫn **400** chứ không âm thầm bỏ qua điều kiện lọc |
| **Sửa cả `from`** | Vì `from=2026-11-20` cũng đang cắt tại 00:00 UTC ⇒ bỏ sót bản ghi 00:00–07:00 giờ VN. Sửa lệch một nửa sẽ thành hành vi nửa vời |
| **File:line đã đổi** | `src/routes/admin.js:5` (import `requireInput, parseLocalDate, endOfDayHcm`), `:19-45` (`dayFilter` khai báo tại dòng 33), `:175-176` (dùng trong `/audit`) |
| **Bằng chứng** | Xem mục 4.9 — 11/11 case OK trên DB tạm + server tạm; `npm test` 51/51, `qa-probe` 28/29 PASS + 1 KNOWN-GAP + 0 FAIL, smoke 54/54, evidence 15/15, public 18/18, e2e:ui 34/34 **không đổi** |
| **Không đổi** | `src/lib/time.js` (dùng nguyên helper có sẵn), `src/lib/audit.js`, view `admin/audit.ejs` |

---

## 3. Danh sách file đã tạo/sửa

**Tạo mới (2 file mã nguồn)**

| File | Nội dung |
|---|---|
| `src/routes/orders.js` | 2 route hành động trên đơn: hủy đơn (P0-2), duyệt/từ chối phụ phí (P0-3) |
| `src/lib/sanitize.js` | Allowlist HTML cho CMS (P1-3) + decode entity trước khi kiểm scheme `href` (P1-3b) |

**Sửa trong `src/` (12 file)**

| File | Thay đổi |
|---|---|
| `src/app.js` | Đổi thứ tự mount: flash → router evidence (multipart) → `verifyCsrf` → các router còn lại; thêm mount `routes/orders` ở `/app` |
| `src/middleware/csrf.js` | Bỏ backdoor theo `NODE_ENV` (P1-5); thêm `verifyCsrfAfterParse` (P0-1) |
| `src/routes/evidence.js` | `verifyCsrfAfterParse` sau `handleUpload` trên 2 route POST (P0-1) |
| `src/views/error.ejs` | Sửa 2 include (P0-4) |
| `src/views/sales/order-detail.ejs` | Cột "Quyết định" cho phụ phí PENDING (P0-3) |
| `src/lib/time.js` | `parseInput` / `requireInput` / `optionalInput` (P1-2) |
| `src/lib/guards.js` | `peek` — đọc bộ đếm không tăng (P1-4) |
| `src/routes/public.js` | `peek` trước, `hit` chỉ khi thất bại (P1-4) |
| `src/routes/dispatch.js` | 12 điểm parse ngày dùng `requireInput` (P1-2) |
| `src/routes/finance.js` | `parseInput` cho `occurred_at` (P1-2) |
| `src/routes/admin.js` | `optionalInput` cho `?from`/`?to` (P1-2); sanitize `body` CMS (P1-3); `dayFilter` cho `?from`/`?to` của `/audit` theo ngày VN (P3-ADM-04) |
| `src/routes/sales.js` | `parseQuoteLines` từ chối đơn giá rác (P1-8) |
| `src/domain/sales.js` | `updateCustomer` lưu `type` (P1-6) |
| `src/domain/quote.js` | `assertValidUntil` dùng chung (P1-7) |
| `src/domain/transport.js` | `markPickedUp` đọc `note.text` (P1-1) |
| `src/domain/warehouse.js` | Xóa dead code (P2-2) |

**Sửa/bổ sung test (6 file)**

| File | Thay đổi |
|---|---|
| `scripts/smoke.js` | Bỏ header bypass, thêm `csrfOf()` + `_csrf` cho POST logout |
| `scripts/test-evidence.js` | Bỏ header bypass, `_csrf` trong `FormData`, +2 case chứng minh P0-1 |
| `scripts/test-e2e-ui.js` | Bỏ header bypass, `_csrf` trong `FormData` upload |
| `scripts/test-public-flow.js` | Bỏ header bypass |
| `scripts/qa-probe.js` | 2 chỉnh sửa nhỏ, **có chủ ý** — xem mục 5. (Probe thứ 24 `NFR-12-XSS-ENTITY` do team-lead/QA thêm, tôi không viết) |
| `tests/regression.js` | **REG-10** (mới, tôi viết): chống hồi quy bypass sanitizer bằng HTML entity. REG-09 (test tĩnh CSRF multipart) do team-lead thêm |

---

## 4. Bằng chứng chạy thật (dán nguyên output)

### 4.1 Upload multipart thật, chỉ `_csrf` trong body, KHÔNG header

```
trip #12 | CSRF token doc tu form: cd0048e05a96...
(A) multipart + _csrf trong body, KHONG header bypass -> HTTP 302 -> /app/dispatch/trips/12
(B) multipart KHONG co _csrf -> HTTP 403 {"ok":false,"error":{"code":"FORBIDDEN","message":"Phiên làm việc không hợp lệ hoặc đã hết
(C) multipart + header x-test-bypass-csrf cu -> HTTP 403 (mong doi 403)
Tep trong danh sach bang chung: CO (luu thanh cong)
```

⇒ (A) form thật chạy được; (B) CSRF vẫn cưỡng chế với multipart; (C) backdoor đã chết.

### 4.2 Hủy đơn qua UI thật (P0-2)

```
Don thu nghiem (khong co phu phi): #8 DH-202611-0008 (CONFIRMED)
1) MGR thay nut Huy don tren UI: CO
2) POST /app/orders/8/cancel -> HTTP 302 -> /app/sales/orders/8
   trang thai don = CANCELLED | ly do = Khach doi y (kiem tra P0-2)
3) Audit CANCEL: CANCEL | Khach doi y (kiem tra P0-2)
```

Kiểm thêm ca âm (BR-15): đơn #10 **có** phụ phí APPROVED → POST cancel bị chặn, đơn vẫn `CONFIRMED` ⇒ đúng luật, không hồi quy.

### 4.3 Duyệt phụ phí qua UI thật (P0-3)

```
Don thu nghiem: #10 DH-202611-0010 (CONFIRMED)
1) SAL de nghi phu phi -> HTTP 302 -> /app/sales/orders/10
   phu phi #2 trang thai PENDING
2) MGR thay form duyet phu phi tren UI: CO
3) MGR duyet qua form -> HTTP 302 -> /app/sales/orders/10 | trang thai = APPROVED | note = Dong y (kiem tra)
4) SAL goi thang route duyet (khong co quyen) -> HTTP 302 | trang thai van = APPROVED
```

### 4.4 Trang lỗi không lộ stack (P0-4)

```
$ curl -s http://localhost:3000/khong-ton-tai | grep -E "Có lỗi xảy ra|Về trang chủ|getIncludePath|node_modules"
  <h1>Có lỗi xảy ra</h1>
  <a class="btn" href="/">Về trang chủ</a>
```
(không còn dòng nào khớp `getIncludePath` / `node_modules` / `src\views\error.ejs`)

### 4.5 Sanitize CMS — 14 vector + giữ `<br>` (P1-3)

```
seed contact (phai giu <br>) => "Hotline: 1900 0000<br>Email: lienhe@example.vn<br>Dia chi: Khu cong nghiep"
script                       => "<p>Xin chao</p>"
onerror                      => ""
onclick tren the cho phep    => "<p>Noi dung</p>"
javascript href              => "<a>Bam</a>"
javascript co newline        => "<a>Bam</a>"
href https hop le            => "<a href=\"https://example.vn\">Web</a>"
href tuong doi               => "<a href=\"/lien-he\">Lien he</a>"
iframe                       => "<p>Sau iframe</p>"
style block                  => "<p>OK</p>"
the la                       => "abc"
entity co san                => "Gia &amp; dich vu &lt;tot&gt;"
comment an script            => "<p>OK</p>"
svg onload                   => ""
```

Và qua HTTP thật trên trang contact của UAT (đã khôi phục nội dung gốc sau khi kiểm):

```
Luu CMS kem <script>/onclick/javascript: -> HTTP 302
Body luu trong DB: "Hotline: 1900 0000<br>Email: lienhe@example.vn<br><p>Dia chi: Khu cong nghiep</p><a>Bam</a>"
Trang /lien-he chua <script>alert(1): false
Trang /lien-he chua onclick=: false
Trang /lien-he chua javascript:: false
Trang /lien-he van giu <br>: true
Khoi phuc noi dung goc -> HTTP 302 | giong ban goc: true
```

### 4.6 Tra cứu: lần đúng không bị đếm, lần sai vẫn bị chặn (P1-4)

```
11/11 lan tra cuu THANH CONG deu HTTP 200            (probe NFR-03-LOOKUP-SUCCESS)
Bo dem da xoa sach -> 12 lan SAI: 404,404,404,404,404,404,404,404,404,404,429,429
=> 10 lan dau 404, tu lan 11 chan 429: true
```

### 4.7 Bộ test HTTP trên server UAT (đã restart bằng code mới)

```
npm run test:smoke    -> SMOKE PASS: 54/54 kiem tra
npm run test:evidence -> 15/15 PASS   (gồm "P0-1 upload bang _csrf that (khong header bypass) da luu tep")
npm run test:public   -> 18/18 PASS
npm run test:e2e:ui   -> 34/34 PASS
npm test              -> KET QUA: 51/51 PASS, 0 FAIL
qa-probe              -> KET QUA PROBE: 28/29 PASS, 1 KNOWN-GAP, 0 FAIL
                         KNOWN-GAP: ADM-03-CATALOG (ngoai pham vi ENG-01)
```

### 4.8 Chặn XSS bằng HTML entity trong `href` (P1-3b) — qua HTTP thật

```
Luu CMS payload entity -> HTTP 302
Body trong DB: "<a>a1</a><a>a2</a><a>a3</a><a>a4</a><a href=\"/yeu-cau\">Lien he</a><br>"
Tong href tren trang chu: 13 | href nguy hiem sau decode: []
Trang chu con <br>: true | con link /yeu-cau: true
Khoi phuc noi dung goc: true
```

Kiểm ở tầng hàm — đúng 10 payload của `REG-10` + 6 ca hợp lệ:

```
<a href="&#106;avascript:alert(1)">a1</a>      => <a>a1</a>     (decimal entity)
<a href="&#x6a;avascript:alert(1)">a2</a>     => <a>a2</a>     (hex entity)
<a href="javascript&colon;alert(1)">a3</a>    => <a>a3</a>     (named entity ':' )
<a href="java&#115;cript:alert(1)">a4</a>    => <a>a4</a>     (entity giua tu khoa)
<a href="&amp;#106;avascript:alert(1)">a5</a> => <a>a5</a>     (double-encode)
<a href="java&Tab;script:alert(1)">a6</a>    => <a>a6</a>     (entity = ky tu trang)
<a href="&#0000106;avascript:alert(1)">a7</a> => <a>a7</a>     (zero-pad)
<a href="JaVaScRiPt:alert(1)">a8</a>        => <a>a8</a>     (chu hoa)
<a href="&amp;colon;javascript:alert(1)">a9</a> => <a>a9</a>  (decode 2 vong -> ":javascript:")
<a href="&#x6A;avascript:alert(1)">a10</a>   => <a>a10</a>    (hex chu hoa)

Hotline: 1900<br>Email: x                    => giu nguyen <br>
<a href="/yeu-cau">Liên hệ</a>               => giu nguyen (link noi bo)
<a href="#top">len</a>                       => giu nguyen (anchor)
<a href="https://example.vn">web</a>         => giu nguyen (https)
<a href="mailto:a@b.vn">mail</a>             => giu nguyen (mailto)
<a href="/tim?q=1&amp;b=2">tim</a>           => giu nguyen, &amp; escape dung
```

Ba lớp chặn trong `safeHref` (thứ tự thực thi):

1. `decodeEntities(raw, 2)` — giải mã entity tối đa 2 vòng (bắt cả double-encode).
2. `hasEntity(decoded)` — nếu **còn** entity sau 2 vòng thì trả `null` (không thể đoán nghĩa).
3. Allowlist scheme trên chuỗi **đã decode và đã bỏ ký tự điều khiển/khoảng trắng**:
   chỉ nhận `^(https?://|mailto:)`, `^/`, `^#`, hoặc đường dẫn tương đối không có scheme;
   mọi `^[a-z][a-z0-9+.-]*:` khác (`javascript:`, `data:`, `vbscript:`) và mọi chuỗi
   `startsWith(':')` (dạng `:javascript:` sau khi decode) đều bị loại.

### 4.9 Lọc `/app/admin/audit` theo ngày VN (P3-ADM-04) — DB tạm + server tạm

Dựng 3 bản ghi audit ở mốc giờ VN đã biết: **20/11 23:30 VN** (`2026-11-20T16:30Z`),
**20/11 07:30 VN** (`2026-11-20T00:30Z`), **19/11 23:30 VN** (`2026-11-19T16:30Z`).

```
server tam: 127.0.0.1:50580 | DB tam: C:\Users\...\Temp\logistics-test-TCjKEy
audit_log co 3 ban ghi: 20/11 23:30 VN, 20/11 07:30 VN, 19/11 23:30 VN

dang nhap adm -> HTTP 302
  OK   /app/admin/audit?from=2026-11-20&to=2026-11-20 -> HTTP 200, 2 dong (mong doi 2)
  OK   /app/admin/audit?to=2026-11-20               -> HTTP 200, 3 dong (mong doi 3)
  OK   /app/admin/audit?from=2026-11-20             -> HTTP 200, 2 dong (mong doi 2)
  OK   /app/admin/audit?from=2026-11-19&to=2026-11-19 -> HTTP 200, 1 dong (mong doi 1)
  OK   /app/admin/audit?to=2026-11-19               -> HTTP 200, 1 dong (mong doi 1)
  OK   /app/admin/audit?from=2026-11-21&to=2026-11-21 -> HTTP 200, 0 dong (mong doi 0)

  Doi chieu cach CU (to=2026-11-20 -> <= 2026-11-20T00:00:00.000Z): 0 dong, tuc la mat ban ghi 23:30 VN cua ngay 20/11
  OK   /app/admin/audit?from=khong-phai-ngay -> HTTP 400 (mong doi 400)
  OK   /app/admin/audit?to=khong-phai-ngay   -> HTTP 400 (mong doi 400)
  OK   /app/admin/audit?from=2026-02-31      -> HTTP 400 (mong doi 400)
  OK   /app/admin/audit?to=2026-02-31        -> HTTP 400 (mong doi 400)
  OK   ?from=2026-11-20T23:00+07:00&to=23:59:59+07:00 -> 1 dong (mong doi 1, chi ban ghi A)

KET QUA: TAT CA OK
```

Đọc kết quả:
- `?from=2026-11-20&to=2026-11-20` → **2** bản ghi của ngày 20/11 (đúng). Cách cũ (`to` cắt tại 00:00 UTC) → **0**.
- `?to=2026-11-20` một mình = "tính đến hết ngày 20/11" → **3** (gồm cả bản ghi 19/11 23:30 VN) — đúng ngữ nghĩa "đến ngày".
- `?from=2026-11-20` → **2**, không còn bỏ sót khung 00:00–07:00 giờ VN.
- Ngày không tồn tại (`2026-02-31`) và chuỗi rác → **400**, không âm thầm bỏ điều kiện lọc, không 500.
- Tham số **có giờ** vẫn là mốc chính xác (`23:00+07:00 → 23:59:59+07:00` chỉ lấy 1 bản ghi).

Ghi chú trung thực: trên DB UAT hiện tại (`data/app.db`) **không có** bản ghi nào rơi vào khung
00:00–07:00 giờ VN, nên nửa `from` của bản vá không thể chứng minh bằng dữ liệu thật — phải dựng
DB tạm như trên. Nửa `to` thì chứng minh được trên UAT: `?to=<hôm nay>` cũ trả 0 dòng, mới trả
đủ số bản ghi trong ngày (giới hạn `limit: 200` của trang).

---

## 5. Hai chỗ tôi đã **sửa vào script của QA** — nêu rõ để QA xem lại

Tôi không sửa test để "cho xanh"; cả hai chỗ dưới đây là **lỗi trong chính probe**, không phải nới lỏng điều kiện nghiệp vụ. Nhờ QA xác nhận lại.

### 5.1 `scripts/qa-probe.js` — probe `NFR-10-NO-STACK`: điều kiện `>= 500` mâu thuẫn với yêu cầu P1-2

- Probe cũ khẳng định trước tiên `expect(res.status >= 500, ...)` trên `GET /app/admin/audit?from=khong-phai-ngay`, tức **đòi** route này trả 500 để có cớ kiểm trang lỗi.
- Nhưng P1-2 yêu cầu chính route đó phải trả **400** (không được 500). Hai yêu cầu loại trừ nhau: không thể vừa "không 500" vừa "phải 500".
- **Đã sửa**: đổi tiền điều kiện thành `res.status >= 400` (chấp nhận mọi trang lỗi), **giữ nguyên** toàn bộ 3 khẳng định bảo mật: không có marker rò rỉ (`Could not find the include file`, `getIncludePath`, `node_modules`, `RangeError`, `src/views/error.ejs`, `at Layer.handle`) và body phải là trang "Có lỗi xảy ra".
- Đổi tên/description probe cho đúng nội dung mới: "Trang loi (4xx/5xx) phai hien giao dien loi chung…".

### 5.2 `scripts/qa-probe.js` — probe `SAL-04-PRICE-GARBAGE`: bug ở chính message lỗi

- Code cũ: ``expect(!zeroLine, `da tao bao gia #${q.id} voi dong gia 0 …`)`` — template string được **tính ngay** dù `zeroLine` là `null`. Khi bản sửa P1-8 hoạt động đúng (không tạo báo giá), `q` là `undefined` ⇒ probe ném `TypeError: Cannot read properties of undefined (reading 'id')` và **FAIL dù hành vi đã đúng**.
- **Đã sửa**: `` `da tao bao gia #${q ? q.id : 'n/a'} …` `` — chỉ đổi cách dựng message, **không** đổi điều kiện `expect`.

Ngoài 2 chỗ trên, tôi **không** sửa assertion nào của QA trong `tests/regression.js` hay `scripts/qa-probe.js`.

---

## 6. Known gaps (chưa làm — cần quyết định của chủ dự án)

| Mã | Nội dung | Vì sao chưa làm | Điều kiện go-live |
|---|---|---|---|
| **P1-9 / ADM-03** | Toàn bộ user story **ADM-03** (quản lý danh mục dùng chung: loại xe, đơn vị) chưa có bảng, route, view. Probe `ADM-03-CATALOG` vẫn FAIL (`GET /app/admin/catalog` → 404) | Đây là **feature mới**, không phải bug fix: cần 2 bảng (`catalogs`, `catalog_items`) + migration + route GET/POST + view + audit + test. Nằm ngoài phạm vi ENG-01 theo chỉ đạo; đồng thời ràng buộc "không đổi `schema.sql`" | ADM-03 là **Must**. Theo mục 7 SRS 08, Must không đạt ⇒ **chưa đủ điều kiện go-live**. Cần hoặc (a) làm feature, hoặc (b) ghi vào biên bản UAT là cắt khỏi phạm vi và được khách chấp thuận |
| **P2-1** | Hủy đơn kho đặt `warehouse_lots.status='COMPLETED'` (không qua WHS-06, `completed_at` NULL) | Nguyên nhân gốc là **CHECK constraint** `warehouse_lots.status` thiếu `'CANCELLED'` (`schema.sql:294-295`) ⇒ phải sửa schema + migration trên DB đang có dữ liệu, đúng ràng buộc "không đổi schema.sql" nên tôi **không** sửa | Hệ quả hiện tại: báo cáo tồn kho có thể tính cả lô của đơn đã hủy là "đã kết thúc". `REG-06` đang **ghi nhận hiện trạng** (assert `completed_at === null`), không phải assert hành vi mong muốn — khi làm P2-1 phải đổi thành `status === 'CANCELLED'` |
| **P2-4** | N+1 query (`payment.listReceivables`, `dashboard.js`, `warehouse.js`) | Không phải bug; sửa sẽ là refactor rộng, trái ràng buộc "thay đổi tối thiểu" | NFR-04 (p95 ≤ 2s trên 100k đơn) **chưa đo được**; nếu đo không đạt thì đây là việc tiếp theo |
| **NFR-12 CSP** | Chưa thêm `Content-Security-Policy` cho trang public | Ngoài danh sách sửa; sanitize khi ghi đã chặn XSS stored. CSP là lớp phòng thủ thứ hai, nên thêm trước go-live | Khuyến nghị: `default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'` |
| **NFR-04 / NFR-09 / NFR-11** | Hiệu năng, backup/RTO, runbook/HTTPS | Không thể test tự động trong repo | Cần biên bản đo tải + diễn tập khôi phục + tài liệu vận hành |

---

## 7. Rủi ro / hồi quy cần QA kiểm lại

1. **Thay đổi thứ tự middleware trong `src/app.js`** (flash trước `verifyCsrf`, router `evidence` trước `verifyCsrf`). Đây là thay đổi có bán kính ảnh hưởng rộng nhất trong đợt sửa này. Đã chạy lại 54/54 smoke + 34/34 e2e + 18/18 public, nhưng QA nên **crawl lại toàn bộ trang** một lần nữa trên DB sạch (`npm run reset && npm run seed:ops`) để chắc chắn.
   - Đánh đổi đã chấp nhận: 2 route upload **không** đi qua `verifyCsrf` toàn cục mà tự gọi `verifyCsrfAfterParse`. Nếu sau này thêm route multipart mới ở `routes/evidence.js` mà quên gắn `verifyCsrfAfterParse` thì route đó sẽ **không được kiểm CSRF**. Đã ghi comment cảnh báo tại cả `src/app.js:63-66` và `src/middleware/csrf.js:12-16`. **Đề nghị QA thêm 1 test tĩnh** (đọc mã nguồn, đếm `router.post` trong `evidence.js` phải bằng số lần xuất hiện `verifyCsrfAfterParse`).
2. **P1-2 đổi ngữ nghĩa nhỏ ở `admin.js`**: `?from`/`?to` trước đây **bỏ qua im lặng** khi sai định dạng (thực ra là 500), nay trả **400 + trang lỗi**. Nếu có client/script nào đang gửi ngày sai định dạng và dựa vào việc "không lỗi" thì sẽ thấy khác. Tôi coi đây là hành vi đúng theo NFR-10.
3. **`parseInput` giữ nguyên ngữ nghĩa `new Date(text)`** (tức chuỗi `"2026-11-19T08:00"` được hiểu theo **múi giờ của tiến trình server**, không phải cố định UTC+7). Tôi cố ý **không** đổi sang `parseLocalInput` để tránh lệch dữ liệu đã có trong `data/app.db` và tránh làm đỏ test e2e/probe đang truyền cả chuỗi `datetime-local` lẫn ISO đầy đủ. **Nếu server chạy ở múi giờ khác UTC+7 thì giờ phân công/bàn giao sẽ lệch** — đây là vấn đề **có từ trước**, không phải hồi quy, nhưng nên xử lý dứt điểm (ép `parseLocalInput` cho input form) khi có thời gian và có test tương ứng.
4. **`nonNegativeInt` vẫn coi `null`/`''` là 0** (`src/lib/validate.js:59-65`). Tôi chỉ chặn ở `parseQuoteLines` (đúng phạm vi P1-8) nên các chỗ khác dùng `nonNegativeInt` với giá trị có thể `null` vẫn có thể âm thầm thành 0. Nên rà thêm: `V.quoteLines` được gọi từ domain nên nếu có client gọi domain trực tiếp với `unit_price: null` thì vẫn lọt.
5. **`sanitizeHtml` là allowlist tự viết** (không dùng thư viện, theo ràng buộc "không thêm dependency"). Đã kiểm 14 vector thủ công nhưng **không phải fuzzing**. Rủi ro còn lại: bypass bằng cú pháp HTML lạ (ví dụ thẻ dị dạng `<p<p>`). Vì sanitize chạy **khi ghi** và allowlist rất hẹp, đánh giá rủi ro thấp. Nếu go-live thật, nên thay bằng `sanitize-html`/DOMPurify và bổ sung CSP.
6. **Backdoor CSRF nay cần `ALLOW_CSRF_TEST_BYPASS=1`**. Không script nào trong repo dùng nó nữa. Nếu có công cụ test ngoài repo (Postman collection, script của QA) đang dựa vào header bypass thì sẽ **403** — cần cập nhật công cụ đó, đây là thay đổi có chủ ý.
7. **Dữ liệu UAT đã tích lũy thêm trong lúc tôi kiểm chứng**: tôi đã tạo/hủy vài đơn và phụ phí trên `data/app.db` (đơn #8 → CANCELLED, đơn #10 có 1 phụ phí APPROVED "Dong y (kiem tra)", vài tệp bằng chứng, vài yêu cầu công khai). Tôi **đã khôi phục nguyên văn** nội dung trang contact và **đã xóa** bộ đếm `rate_limits` bucket `lookup:*` sau khi kiểm. Trước khi demo vẫn nên `npm run reset && npm run seed:ops` như QA đã khuyến nghị.
8. **`scripts/test-evidence.js` nay có 15 case** (trước 13) và **không còn** header bypass. Tôi đã cập nhật các con số lạc hậu trong `README.md` (`npm test`: 41/41 → **51/51**, `Evidence HTTP`: 13/13 → **15/15**, `qa-probe`: **28/29 PASS + 1 KNOWN-GAP + 0 FAIL**). `README.md` mục 4 nay có **khối thứ tự chạy** tường minh: `npm run reset` → `npm run seed:ops` → các bộ test, vì `test:evidence`/`test:e2e:ui` cần dữ liệu vận hành có sẵn (QA gặp lỗi 3/4 trên DB sạch).
9. **`?from`/`?to` của `/app/admin/audit` nay hiểu `yyyy-mm-dd` là cả ngày giờ VN** (P3-ADM-04). Ai đang gọi URL này với **chuỗi có giờ** thì hành vi **không đổi**. Ai gọi với ngày trần thì kết quả **rộng hơn trước** (đúng hơn) — nếu có script nào đang "ăn" theo hành vi cũ (0 bản ghi) thì phải sửa script đó.
