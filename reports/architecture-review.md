# Đánh giá kiến trúc & tính đúng đắn logic — Logistics Ops

**Người thực hiện:** 高见远 (Gao) — Architect
**Ngày:** 2026-11-25
**Đối tượng:** `C:/hocAI/duancuoimonAI` @ code freeze (sau vòng sửa 4 P0 + 9 P1)
**Căn cứ:** `reports/srs-text/00..08` (bản text trích từ 9 PDF SRS)

## 0. Phương pháp và phạm vi

Đây là **review thiết kế đọc-mã**, không chạy test (phần chạy test thuộc `yan-qa`). Tôi đọc toàn bộ 9 tài liệu SRS dạng text, toàn bộ `src/db/schema.sql`, `src/db/index.js`, 9 file `src/domain/`, 10 file `src/routes/`, 12 file `src/lib/`, 3 middleware, `src/app.js`, `src/server.js`, và các view liên quan để xác định một phát hiện có thực sự **đi tới được từ UI** hay chỉ là lý thuyết.

Tôi **không sửa** bất kỳ file nào trong `src/`, `tests/`, `scripts/`, `data/`. Báo cáo cũ `reports/qa-audit.md` và `reports/eng-fixes.md` được đọc để biết bối cảnh, nhưng mọi kết luận dưới đây do tôi tự đối chiếu lại với SRS. Những điểm trùng với báo cáo cũ được ghi rõ "(đã biết, xác nhận còn mở)"; những điểm không có trong báo cáo cũ là phát hiện mới của tôi.

**Quy ước mức độ:** Nghiêm trọng (chặn go-live theo mục 7 SRS 08 — Sev-1/Sev-2 về quyền, tồn kho, công nợ, lịch nguồn lực) · Trung bình (sai/thiếu so với Must, có thể workaround) · Nhẹ (nợ kỹ thuật, rủi ro vận hành) · Ghi nhận (quan sát, không cần hành động ngay).

---

## 1. Máy trạng thái (SRS 00 mục 4)

### 1.1 Bảng đối chiếu

| Đối tượng | SRS 00 mục 4 | Code thực thi | Kết luận |
|---|---|---|---|
| Yêu cầu | NEW→CLARIFYING→QUOTING→CONFIRMED; NEW/CLARIFYING→CLOSED_LOST; QUOTING→CLARIFYING/CLOSED_LOST; CONFIRMED chỉ khi đơn tạo xong; không hạ CONFIRMED | `sales.js:178-202` `REQUEST_TRANSITIONS`; `order.js:79-80` set CONFIRMED khi tạo đơn | **Có lỗ** — xem AR-08 |
| Báo giá | DRAFT→SENT→ACCEPTED/REJECTED/SUPERSEDED; SENT quá hạn = EXPIRED (tính khi đọc); chỉ DRAFT sửa được | `quote.js:14-17` (EXPIRED on read), `133-174` (send + supersede), `98-102` (chỉ DRAFT), `180-199` (`assertAcceptable`) | Đạt |
| Đơn | CONFIRMED→IN_PROGRESS→COMPLETED; CONFIRMED→CANCELLED | `order.js:258-355`; `transport.js:301,390`; `rental.js:194,269`; `warehouse.js:200,489` | Đạt, trừ nhánh kho (AR-05) |
| Vận tải | UNASSIGNED→ASSIGNED→PICKED_UP→IN_TRANSIT→DELIVERED→COMPLETED; ASSIGNED→UNASSIGNED | `transport.js:146,184,231,255,314,334,371` đều chặn trạng thái nguồn | Đạt; không nhảy cóc, không mở lại |
| Thuê xe | UNASSIGNED→RESERVED→HANDED_OVER→RETURNED→COMPLETED; RESERVED→UNASSIGNED | `rental.js:55,92,131,152,207,254` | Đạt |
| Kho (lô) | WAITING_RECEIPT→IN_STORAGE→COMPLETED | `warehouse.js:197-206,455-458` | Thiếu CANCELLED trong CHECK (AR-05) |
| Phiếu kho | DRAFT→POSTED/CANCELLED; điều chỉnh POSTED giữ liên kết nguồn | `warehouse.js:154-166,173-213,274-310,383-450`; `schema.sql:319` | Đạt |
| Khoản thu | POSTED→REVERSED, không đảo khoản đảo | `payment.js:81-115` + `uq_payment_reversal` (`schema.sql:361-362`) | Đạt |

### 1.2 Nhận xét

Đây là phần **làm tốt nhất** của hệ thống. Mỗi hàm chuyển trạng thái đều kiểm tra trạng thái nguồn bằng đẳng thức (`if (t.status !== 'ASSIGNED') throw`), không dùng `IN (...)` rộng, nên không thể nhảy cóc. Không có route nào cho phép set trạng thái tùy ý trên đơn/chuyến/hồ sơ thuê. Không có đường mở lại COMPLETED/CANCELLED (các câu `UPDATE ... SET status='COMPLETED'` chỉ chạy từ trạng thái trước đó đã được kiểm).

Hai lỗ hổng thật:

**(a) Yêu cầu có thể bị đẩy sang CONFIRMED mà không có đơn.** `REQUEST_TRANSITIONS.QUOTING` chứa `'CONFIRMED'` (`sales.js:181`) và route `POST /app/sales/requests/:id/status` chuyển thẳng `req.body.status` vào hàm (`routes/sales.js:229-235`). View có giấu option này (`request-detail.ejs:105`), nhưng SRS 00 mục 2 và NFR-01 yêu cầu kiểm tra cả khi gọi API trực tiếp. Hệ quả: yêu cầu hiển thị CONFIRMED, không có đơn, không có khoản phải thu, và vì `CONFIRMED: []` nên không thể sửa lại — hồ sơ chết. SRS 4.1 ghi rõ "CONFIRMED chỉ đạt khi đơn được tạo thành công".

**(b) Hủy đơn kho làm lô thành COMPLETED.** `order.js:346-349` đặt `warehouse_lots.status='COMPLETED'` khi hủy đơn kho, không qua WHS-06, `completed_at` NULL. Nguyên nhân gốc là CHECK constraint thiếu `'CANCELLED'` (`schema.sql:295-296`). SAL-09 yêu cầu "cập nhật đơn và bản ghi vận hành CANCELLED". Hệ quả: báo cáo tồn/đóng lô coi lô của đơn đã hủy là "đã kết thúc", và trạng thái COMPLETED trở thành hai nghĩa (đóng thật vs bị hủy) — đúng thứ SRS 4.2 cấm ("không dùng chung một trường để chứa hai ý nghĩa").

---

## 2. Mô hình dữ liệu vs SRS 00 mục 5

### 2.1 Đối chiếu trường

| Thực thể SRS | Bảng | Thiếu / lệch |
|---|---|---|
| Customer | `customers` | Đủ. Có thêm `name_norm/phone_norm` (hợp lý cho tìm kiếm không dấu) |
| Service Request | `service_requests` + `request_events` | Đủ (payload_json, customer_id, assigned_to, token hash/issued/revoked) |
| Quote / Quote Line | `quotes` + `quote_lines` | **Thiếu "thời gian thực hiện dự kiến" của báo giá** (SAL-04 yêu cầu); hiện chỉ có trên đơn (`committed_start/end`) |
| Service Order | `service_orders` | Đủ (snapshot_json, quote_version, due_date, surcharge riêng bảng) |
| Vehicle / Driver | `vehicles` / `drivers` | Đủ; `plate_norm` UNIQUE đúng TRN-01 |
| Resource Booking | `resource_bookings` | Đủ (source_type + source_id không FK — chấp nhận được vì đa hình, nhưng không có ràng buộc toàn vẹn) |
| TransportTrip | `transport_trips` | Đủ nghiệp vụ; **thiếu mốc "thời điểm nhập" tách khỏi "thời điểm thực tế"** (SRS 00 mục 5: "ghi nhận muộn được phép, lưu riêng thời gian nhập"); không có `in_transit_at` |
| RentalRecord | `rental_records` | Đủ |
| Warehouse Lot / LotLine | `warehouse_lots` / `lot_lines` | **`status` thiếu CANCELLED**; `unit_locked` tồn tại nhưng **không bao giờ được ghi = 1** (cột chết) |
| Warehouse Document | `warehouse_documents` + `warehouse_doc_lines` | Đủ (source_doc_id, source_line_id, approved_by/at, transport_order_id) |
| Payment / Charge | `payments` + `order_surcharges` | Đủ |
| Content / User / Audit | `content_pages` / `users`+`user_roles` / `audit_log` | Đủ |
| Bảng hạ tầng | `idempotency_keys`, `rate_limits`, `counters` | Không có trong SRS nhưng cần cho NFR-05/NFR-03 — chấp nhận |

### 2.2 Ràng buộc

Điểm mạnh: tiền là `INTEGER` tuyệt đối (không có cột REAL nào), số lượng báo giá lưu `qty_milli` để tránh float, `CHECK` cho mọi enum trạng thái, `UNIQUE` cho `uq_orders_quote`, `uq_payment_reversal` (partial index — chặn đảo hai lần ở tầng DB, rất tốt), `plate_norm` UNIQUE.

Thiếu ràng buộc đáng kể:

- `quotes.code` **không UNIQUE** (`schema.sql:102`) trong khi BR-01 nói mã do hệ thống cấp và duy nhất. Trùng mã báo giá không bị DB chặn (thực tế `nextCode` sinh tuần tự nên khó xảy ra, nhưng thiếu hàng rào).
- `warehouse_doc_lines` không có UNIQUE `(doc_id, lot_line_id)` — chính là gốc của AR-01.
- `resource_bookings` không có ràng buộc chống chồng lịch ở tầng DB (phải chấp nhận vì SQLite không có exclusion constraint; nhưng xem AR-02 về kiểm tra ở tầng ứng dụng).
- `service_orders(customer_id)`, `(status)`, `(due_date)` không có index; `order_surcharges(order_id)` không có index; `warehouse_doc_lines(lot_line_id)` không có index; `lot_lines(lot_id)` không có index. Xem AR-04.

### 2.3 BR-10 (đơn vị cố định, không quy đổi)

Lưu trữ đúng: `lot_lines.unit` là thuộc tính dòng, số lượng nguyên, không có bảng quy đổi. Nhưng **báo cáo vi phạm**: `lotStock()` cộng `on_hand` của mọi dòng bất kể đơn vị (`warehouse.js:77-81`) và view danh sách lô hiển thị một cột "tồn" duy nhất (`views/warehouse/lots.ejs:39`). SRS 00 BR-10 và WHS "Màn hình và báo cáo" cấm gộp kiện với pallet thành một tổng. Đây là lỗi hiển thị nghiệp vụ, không phải lỗi lưu trữ.

---

## 3. Tính nhất quán giao dịch (NFR-05)

### 3.1 Transaction boundary

**Kết luận: biên giao dịch đúng.** Mọi route ghi đều bọc `tx()` (BEGIN IMMEDIATE): `sales.js` (68, 103, 111, 157, 207, 215, 223, 231, 245, 279, 332, 344, 352, 361, 426, 440), `dispatch.js` (33, 41, 57, 65, 134, 148, 163, 173, 187, 198, 211, 222, 239, 249, 313, 326, 341, 351, 367, 383), `warehouse.js` (83, 97, 131, 144, 158, 185, 196, 209), `finance.js` (47, 66, 77), `orders.js` (23, 38), `admin.js` (75, 96, 128, 159, 216), `evidence.js` (44, 67). Không tìm thấy chỗ nào ghi nhiều bảng mà thiếu transaction. `acceptQuoteAndCreateOrder` (mark ACCEPTED + insert order + init bản ghi vận hành + đổi trạng thái yêu cầu) nằm trọn trong một transaction — đúng BR-05 "không báo thành công một phần".

`BEGIN IMMEDIATE` + `busy_timeout=5000` + WAL (`db/index.js:20-21,105-115`) là lựa chọn đúng cho SQLite: khoá ghi ngay từ đầu nên mẫu "đọc rồi ghi" (kiểm tồn → ghi phiếu, kiểm lịch → tạo booking, kiểm số dư → ghi thu) không bị chen ngang.

### 3.2 Phủ idempotency (`guards.once`)

| Thao tác SRS yêu cầu | Cơ chế thực tế | Đạt? |
|---|---|---|
| Gửi yêu cầu công khai (PUB-02, NEG-01) | `guards.once` + `submit_key` (`public.js:128-151`) | Đạt |
| Xác nhận báo giá/tạo đơn (SAL-06, BR-05, NEG-05) | Trả đơn đã có + `uq_orders_quote` (`order.js:25-36`) | Đạt |
| Giữ lịch (TRN-02, RNT-01, NEG-07) | Kiểm trạng thái + kiểm chồng lịch trong tx; gửi lặp → lỗi trạng thái, không tạo booking 2 | Đạt (không trả "cùng kết quả" nhưng không sinh bản ghi đôi) |
| Nhập/xuất kho (WHS-02/03, NEG-12) | `status==='POSTED'` → `alreadyPosted` (`warehouse.js:177-180,278`) | Đạt |
| Duyệt điều chỉnh (WHS-05) | `status!=='DRAFT'` chặn (`warehouse.js:387-389`) | Đạt |
| Đảo khoản thu (PAY-03, NEG-18) | `status` + `uq_payment_reversal` | Đạt |
| Duyệt phụ phí (SAL-08, NEG-16) | `status==='PENDING'` chặn (`order.js:237-239`) | Đạt |
| **Ghi nhận thu tiền (PAY-02, NEG-17)** | **Không có khoá thao tác** | **Không đạt** — AR-03 |

PAY-02 ghi nguyên văn: "Gửi lại cùng khóa thao tác trả cùng giao dịch". Route `POST /app/finance/orders/:id/payments` không nhận `submit_key`, form cũng không có. Hai lần bấm (hoặc F5 rồi submit lại) với số tiền ≤ số còn phải thu sẽ tạo **hai khoản thu POSTED hợp lệ**. Với CASH không có bất kỳ hàng rào nào (chỉ BANK_TRANSFER có kiểm trùng `reference`). Đây là lỗi công nợ, không phải lỗi hiển thị.

### 3.3 Race condition còn hở

Trong **một tiến trình** Node, `DatabaseSync` là đồng bộ nên các request thực chất nối tiếp — race gần như không xảy ra. Khi chạy nhiều tiến trình (cluster/PM2), WAL + BEGIN IMMEDIATE vẫn bảo vệ tính đúng, nhưng:

- Không có retry khi gặp `SQLITE_BUSY`; `busy_timeout` 5s hết hạn sẽ ném lỗi 500 thay vì trả 409/503 có thể thử lại.
- `findConflicts` đọc **toàn bộ** booking của xe/tài xế rồi lọc trong JS (`booking.js:21-38`) — nằm trong transaction ghi, nên thời gian giữ khoá tăng theo số booking. Ở 30 xe và vài chục nghìn booking, mỗi lần phân công sẽ giữ khoá ghi lâu hơn đáng kể. Đây vừa là vấn đề hiệu năng (AR-22) vừa là vấn đề thời gian giữ khoá.

---

## 4. Các quy tắc khó

### BR-07 — chồng lịch [start, end)

Thực thi: `time.overlaps` đúng công thức `a.start < b.end && b.start < a.end` (`time.js:126-132`); `validRange` chặn end ≤ start; dùng chung cho vận tải và thuê qua `resource_bookings`. Hai người giữ cùng xe: kiểm tra nằm trong `tx` nên chỉ một thắng. **Đạt** ở luồng tạo/đổi booking.

Lỗ: `rental.handover` chỉ kiểm `at < b.start_at` (`rental.js:182`), **không kiểm `at > b.end_at` có chồng booking kế tiếp hay không**. Ví dụ booking thuê [08:00,10:00), booking vận tải [11:00,13:00) đã tồn tại; khách trả xe muộn, DSP bàn giao lúc 12:00 → hệ thống chấp nhận, booking thuê không được nới, và xe đang bận theo lịch của chuyến khác. RNT-03 cấm đúng việc này ("bàn giao không được âm thầm tạo chồng lịch"). → AR-11.

### BR-08 — điều kiện nguồn lực

`assertVehicleEligible` kiểm ACTIVE + tải trọng; `assertDriverEligible` kiểm ACTIVE (`booking.js:42-59`); gọi ở assign/reassign/reserve/change và ở `markPickedUp` khi có khối lượng thực tế (`transport.js:273-281`). `updateVehicleStatus`/`updateDriverStatus` chặn chuyển khỏi ACTIVE khi còn lịch tương lai hoặc đang IN_USE (`transport.js:48-76,95-117`). **Đạt**, đúng TRN-01.

### BR-09 — xe chưa trả thì chặn lượt sau

Đây là quy tắc được thiết kế công phu nhất: booking IN_USE được coi là chiếm `[start, +∞)` (`booking.js:32-38`), nên mọi booking mới sau nó đều bị chặn. `markPickedUp` kiểm IN_USE trước khi bắt đầu (`transport.js:284-292`). `rental.handover` kiểm "còn hồ sơ HANDED_OVER cùng xe" (`rental.js:171-178`). `updateVehicleStatus` chặn đổi trạng thái khi IN_USE.

Nhưng **kiểm tra lúc bắt đầu việc bị giới hạn trong từng dịch vụ**:

- `markPickedUp` lọc `source_type='TRANSPORT'` (`transport.js:287`), nên **không thấy** booking IN_USE của một đơn thuê.
- `rental.handover` chỉ truy vấn `rental_records`, nên **không thấy** chuyến vận tải đang IN_USE.

Kịch bản NEG-06 trong SRS 08 (lịch 08:00–10:00 và 10:00–12:00 liền nhau, xe chưa trả thực tế vẫn phải chặn bắt đầu việc sau) **thất bại ở đúng trường hợp chéo dịch vụ** — mà SRS 03 phần "Dữ liệu nghiệm thu" lại yêu cầu có "trường hợp trùng lịch với một đơn thuê xe". → AR-02.

**Điều kiện tái hiện (quan trọng cho người sửa và người viết test):** lỗ hổng chỉ lộ khi **cả hai booking được tạo trước** ở hai khung giờ không chồng nhau, rồi mới bàn giao/bắt đầu. Nếu phân công chuyến *sau khi* xe đã IN_USE cho thuê thì `createBooking → findConflicts` **chặn đúng** (IN_USE chiếm `[start,+∞)` và `findConflicts` không lọc `source_type`). Vì vậy test kiểu "giữ xe rồi phân công ngay" sẽ pass và dễ kết luận sai là không có lỗi; còn điều phối thực tế thường lên lịch trước cho cả hai nên lỗ hổng có thật. Đã được `yan-qa` tái hiện bằng HTTP: DB sau khi chạy có **2 booking IN_USE cùng một `vehicle_id`** (RENTAL + TRANSPORT), rental HANDED_OVER và trip PICKED_UP đồng thời.

### BR-11 — chống tồn âm

`stockOfLine` tính `inbound - outbound - adjDown + adjUp` từ các phiếu POSTED (`warehouse.js:37-74`) — công thức đúng, nháp không ảnh hưởng tồn. `postOutbound` kiểm tồn **từng dòng** trước khi POSTED (`warehouse.js:286-299`), và toàn bộ nằm trong `BEGIN IMMEDIATE` nên hai phiếu cạnh tranh chỉ một thắng — đúng NEG-12.

Lỗ: kiểm theo từng dòng mà **không cộng dồn theo `lot_line_id` trong cùng một phiếu**. Form xuất kho cho phép "+ Thêm dòng" với danh sách dòng hàng đầy đủ (`lot-detail.ejs:102-118`), nên WHS chọn **cùng một dòng hàng hai lần**, mỗi dòng 7 trong khi tồn 10 → cả hai đều `7 ≤ 10` → POSTED → tồn **−4**. Đây là đường đi bình thường trên UI, không cần request giả. → AR-01.

### BR-12 — điều chỉnh có liên kết nguồn

Thực thi khá chặt: chỉ điều chỉnh phiếu POSTED loại IN/OUT (`warehouse.js:321-326`), chỉ khi đơn IN_PROGRESS (`328-331`), cộng dồn cả DRAFT khi đề nghị (`345-354`) và chỉ POSTED khi duyệt (`420-427`), chặn vượt lượng nguồn, chặn giảm nhập dưới lượng đã xuất qua kiểm `on_hand` (`430-438`), bản nguồn giữ nguyên, điều chỉnh có mã riêng + `source_doc_id` + `source_line_id`. Duyệt lại không sinh tác động hai lần. **Đạt**, kể cả NEG-13.

Ghi nhận nhỏ: `decideAdjustment` nhánh REJECTED đặt `status='CANCELLED'` và ghi đè `reason` bằng ghi chú duyệt (`warehouse.js:394-395`), làm mất lý do gốc của WHS nếu MGR không nhập ghi chú — ngược tinh thần "giữ lịch sử" (BR-17).

### BR-13 — công thức phải thu / đã thu / còn phải thu

`order.receivable` (`order.js:161-207`) đúng công thức: `total_due = snapshot.total_amount + Σ surcharge APPROVED`; `total_collected = Σ payments POSTED AND reversal_of_id IS NULL`; `outstanding = max(0, due − collected)`; CANCELLED → due 0, NOT_APPLICABLE; quá hạn chỉ khi outstanding > 0 và `today > due_date` (đúng ngày chưa quá hạn — PAY-04). `recordPayment` chặn thu vượt số còn phải thu và chặn thu cho đơn CANCELLED (`payment.js:20-44`). **Đạt** phần tính toán.

Hai lỗ liên quan:

- **Kiểm "đã có khoản thu hiệu lực" khi hủy đơn sai**: `assertCancellable` cộng `payments.amount WHERE status='POSTED'` (`order.js:264-266`), **bao gồm cả bản ghi đảo** (bản đảo có `status='POSTED'`, amount dương). Sau khi đảo toàn bộ, khoản gốc là REVERSED, bản đảo là POSTED → tổng > 0 → **chặn hủy** dù thực tế đã thu ròng 0. BR-15 nói "chưa có khoản thu hiệu lực". → AR-06.
- **Không có khoá thao tác khi ghi thu** → AR-03 (mục 3.2).

### BR-15 — điều kiện hủy

`assertCancellable` kiểm: không CANCELLED/COMPLETED, không có khoản thu hiệu lực, không còn phụ phí PENDING/APPROVED, chưa bắt đầu thực hiện (`startedWork`: trip PICKED_UP+ / rental HANDED_OVER+ / có phiếu kho POSTED). Đúng BR-15 và SAL-09. `cancelOrder` giải phóng booking đang HELD/IN_USE cùng thao tác (`order.js:319-345`) — đúng "giải phóng lịch cùng thao tác hủy".

Sai: nhánh kho đặt lô COMPLETED thay vì CANCELLED (AR-05); và lỗi đảo tiền ở trên (AR-06).

---

## 5. Kiến trúc & chất lượng

### 5.1 Tách tầng

Tổ chức `routes → domain → lib` là **rõ ràng và nhất quán**: route lo HTTP/parse form/flash/redirect, domain lo quy tắc + SQL, lib lo tiện ích thuần. Không có chỗ nào domain gọi `res`, không có chỗ nào route tự viết công thức nghiệp vụ phức tạp. Đây là điểm mạnh thật, hiếm thấy ở dự án cùng quy mô.

Hai chỗ rò rỉ tầng đáng sửa:

- `routes/sales.js:438-450` (đề nghị hủy) gọi `orderDomain.assertCancellable` rồi tự `audit.record` trong route — logic "đề nghị hủy" nên là một hàm domain (`requestCancel`) để không lặp và để test được.
- `routes/warehouse.js:152-160` tự rẽ nhánh IN/OUT trước khi gọi domain; nếu sau này thêm loại phiếu mới, nhánh này sẽ âm thầm đi sai. Nên có `warehouse.postDocument()` duy nhất.

Ngoài ra `routes/sales.js` chứa 3 hàm parse form (455-527) — chấp nhận được, nhưng `buildInternalPayload` và `public.buildPayload` là **bản sao gần như nguyên văn** (so `sales.js:455-492` với `public.js:250-286`). Trùng lặp này đã gây lỗi thật: bản P1-2 sửa `new Date(...).toISOString()` ở một nơi nhưng cả hai nơi vẫn còn (AR-14).

### 5.2 RBAC

Kiểm quyền ở backend: **có**, và làm đúng cách — `requirePermission` gắn từng route, không dựa vào ẩn nút. Không tìm thấy route ghi nào thiếu `requirePermission`. `ADM` không mặc nhiên có quyền kinh doanh; `MGR` không thay thế SAL/DSP/WHS/FIN — đúng SRS 00 mục 2. Đổi vai trò/khoá tài khoản có hiệu lực ngay vì mỗi request đọc lại user từ DB (`auth.js:88-95`).

Vấn đề là **ma trận quyền rộng hơn SRS**:

- `customer.read` cấp cho WHS và DSP (`rbac.js:30`); `quote.read` cấp cho WHS và DSP (`rbac.js:36`); `request.read`, `order.read` cũng cấp cho WHS/DSP (`32,40`). SRS 00 mục 2 nói WHS "chỉ xem thông tin vận tải liên kết cần cho giao hàng", và WHS-04 nói thẳng: "không mở quyền xem toàn bộ khách hàng cho WHS". Hiện WHS đọc được **toàn bộ** khách hàng, toàn bộ báo giá (kèm giá), toàn bộ đơn. DSP cũng đọc được giá báo giá dù SRS chỉ cho "xem đơn vận tải/thuê".
- `report.export` cấp cho SAL/DSP/WHS/FIN (`rbac.js:87`), và route export công nợ trả `total_due/total_collected/outstanding` của **mọi** đơn (`admin.js:332-338`). ADM-06 nói "trong đúng quyền"; WHS/DSP xuất được báo cáo công nợ toàn công ty là vượt quyền.

Đây là lỗi Sev-2 về quyền theo tiêu chí go-live, dù không phải lỗi "quên requirePermission".

### 5.3 Nợ kỹ thuật

**N+1 và truy vấn quét toàn bảng** (xem AR-04 để biết chi tiết và số liệu):

- `dashboard.js:66-77` gọi `receivable()` cho **mọi** đơn không hủy, mỗi lần 4 query ⇒ ~4N query mỗi lần mở trang chủ nội bộ.
- `payment.listReceivables` (`payment.js:130-157`) gọi `receivable()` cho mọi đơn khớp lọc, **rồi mới phân trang bằng JS** ở route (`finance.js:23-28`). Với 100k đơn: 400k query cho một lần xem trang 1.
- `admin.js:317-358` (export) dùng cùng hàm ⇒ export công nợ cũng 400k query.
- `warehouse.stockOfLine` chạy **4 aggregate** cho mỗi dòng, và `loadLot` gọi nó cho từng dòng (`warehouse.js:21-22`); `lotStock` lại gọi cho từng dòng lần nữa. Danh sách lô 8 dòng × 4 query × 4 aggregate.
- `stockOfLine` lọc `warehouse_doc_lines.lot_line_id` nhưng **không có index** (`schema.sql:341` chỉ có `doc_id`). Với 1.000.000 giao dịch kho (đúng con số NFR-04 nêu), mỗi aggregate là full scan 1M dòng ⇒ một lần mở chi tiết lô có thể mất hàng giây đến hàng chục giây.

**Index thiếu**: `service_orders(customer_id/status/due_date)`, `order_surcharges(order_id)`, `warehouse_doc_lines(lot_line_id)`, `lot_lines(lot_id)`, `transport_trips(status)`, `rental_records(status)`, `quotes(status)`.

**Lặp code**: hai hàm `buildPayload` (AR-14); logic "lấy receivable + enrich" lặp ở 4 nơi (`sales.js:395-397`, `finance.js:144-147`, `admin.js:295-300`, `dashboard.js:66-77`).

**Khác**: `connect-flash` khai báo trong `package.json` nhưng không dùng (flash tự viết); `unit_locked` là cột chết; `guards.prune` không được gọi ở đâu nên `rate_limits`/`idempotency_keys` phình vô hạn; audit list lấy 10.000 dòng rồi phân trang JS.

### 5.4 NFR-04 / NFR-09 / NFR-11

**NFR-04 (p95 ≤ 2s đọc / 3s ghi; 100.000 đơn, 1.000.000 giao dịch kho, 50+200 phiên):** kiến trúc hiện tại **không đáp ứng** ở các màn hình đọc chính (dashboard, công nợ, chi tiết lô) vì lý do ở 5.3. Đây không phải "chưa đo" mà là "đo sẽ trượt" — số query tỉ lệ tuyến tính với số đơn và số dòng chứng từ. Ghi thì ổn (một transaction, ít query), trừ `findConflicts` quét toàn bộ booking.

**NFR-09 (backup hằng ngày, RPO ≤ 24h, RTO ≤ 8h, diễn tập khôi phục):** không có script backup, không có cron, không có tài liệu khôi phục trong repo (`scripts/` chỉ có seed/test/diệt dấu). WAL mode giúp copy nóng dễ hơn nhưng phải dùng `sqlite3 .backup` hoặc `VACUUM INTO`, không được copy file `.db` khi đang ghi. Hiện **không có gì** cho NFR-09.

**NFR-11 (cấu hình theo môi trường, secret ngoài mã, migration có phiên bản, health check, runbook, rollback, HTTPS):**

- Health check: **không có** (`server.js` chỉ `app.listen`).
- Migration có phiên bản: **không có bảng `schema_version`**; `migrate()` là chuỗi `if` idempotent ad-hoc trong code (`db/index.js:44-98`). Chạy được nhưng không trả lời được "DB này đang ở phiên bản nào", không rollback được.
- Secret: `SESSION_SECRET` có **giá trị mặc định hard-code** (`app.js:40`). Nếu quên set env ở production, phiên bị ký bằng secret công khai trong repo — vi phạm NFR-02 ("secret tách cấu hình, không có trong repository").
- Session store: `express-session` MemoryStore mặc định ⇒ mất toàn bộ phiên khi restart, và rò rỉ bộ nhớ. Với 50 phiên nội bộ thì chịu được, nhưng restart giữa giờ làm việc là mất phiên hàng loạt.
- HTTPS: không enforce, không `trust proxy`, không HSTS. Chấp nhận được nếu đặt sau reverse proxy, nhưng phải ghi vào runbook.
- CSP: chỉ đặt trên route tải bằng chứng (`evidence.js:93`), không có trên trang HTML.

---

## 6. Danh sách phát hiện

### 6.1 Nghiêm trọng

| Mã | Mô tả | file:line | SRS | Tác động nghiệp vụ | Đề xuất |
|---|---|---|---|---|---|
| **AR-01** | Phiếu xuất có nhiều dòng cùng `lot_line_id`: kiểm tồn từng dòng riêng lẻ nên tổng vượt tồn vẫn POSTED → **tồn âm**. Đường đi bình thường trên UI ("+ Thêm dòng" cho chọn lại cùng dòng hàng) | `domain/warehouse.js:286-299` (vòng lặp kiểm), `113-126` (không gộp dòng), `views/warehouse/lot-detail.ejs:102-118` | BR-11, WHS-03, NEG-12 | Sai tồn kho; giao hàng không có thật; mọi báo cáo tồn sau đó sai dây chuyền | Cộng dồn `qty` theo `lot_line_id` trước khi kiểm; thêm `UNIQUE(doc_id, lot_line_id)`; kiểm trong một câu SQL `SUM(qty) GROUP BY lot_line_id` |
| **AR-02** | Kiểm BR-09 lúc **bắt đầu** việc chỉ trong cùng dịch vụ: `markPickedUp` lọc `source_type='TRANSPORT'`; `rental.handover` chỉ xét `rental_records`. Xe đang cho thuê chưa trả vẫn bắt đầu được chuyến vận tải (và ngược lại). *Điều kiện: cả hai booking được tạo trước ở khung không chồng nhau, rồi mới bàn giao/bắt đầu — xem mục 4 BR-09* | `domain/transport.js:284-292`; `domain/rental.js:171-178` | BR-09, TRN-03, RNT-03, NEG-06 | Trùng nguồn lực thực tế; hai tài xế/khách cùng một xe; SRS 03 yêu cầu đúng ca "trùng lịch với đơn thuê" | Bỏ điều kiện `source_type`; kiểm mọi booking IN_USE của xe **và** tài xế; thêm kiểm chéo ở `handover` (truy vấn `resource_bookings` IN_USE thay vì chỉ `rental_records`) |
| **AR-03** | Ghi nhận thu tiền không có khoá thao tác; gửi lặp tạo hai khoản thu POSTED | `routes/finance.js:45-60`; `domain/payment.js:16-74`; view `finance/order-payments.ejs` (không có `submit_key`) | PAY-02 ("gửi lại cùng khóa thao tác trả cùng giao dịch"), NFR-05, NEG-17 | Thu đôi tiền của khách; số dư sai; phải đảo thủ công | Thêm hidden `submit_key` + `guards.once(db,'payment.create',key,...)` trong cùng transaction; trả lại giao dịch cũ khi replay |
| **AR-04** | Kiến trúc đọc không đạt NFR-04 ở quy mô SRS: N+1 (`receivable` gọi cho từng đơn), phân trang bằng JS sau khi nạp toàn bộ, `stockOfLine` 4 aggregate/dòng và **thiếu index `warehouse_doc_lines(lot_line_id)`** | `routes/dashboard.js:66-77`; `domain/payment.js:130-157`; `routes/finance.js:23-28`; `domain/warehouse.js:21-22,37-74`; `db/schema.sql:333-341`; `routes/admin.js:317-358` | NFR-04, ADM-05, ADM-06 | p95 vượt 2s rõ rệt ở dashboard/công nợ/chi tiết lô; không thể vận hành 100k đơn | Thêm index; tính `receivable` bằng 1 câu SQL gộp (`LEFT JOIN` payments/surcharges + `GROUP BY`); phân trang ở SQL; cache/bảng tồn denormalized cho kho |

### 6.2 Trung bình

| Mã | Mô tả | file:line | SRS | Tác động | Đề xuất |
|---|---|---|---|---|---|
| **AR-05** | Hủy đơn kho đặt lô `COMPLETED` (không có `CANCELLED` trong CHECK), `completed_at` NULL | `domain/order.js:346-349`; `db/schema.sql:295-296` | SAL-09 ("bản ghi vận hành CANCELLED"), SRS 4.2 | Lô bị hủy trông như đã đóng; báo cáo tồn/đóng lô sai; trạng thái hai nghĩa | Thêm `CANCELLED` vào CHECK (migration), đổi nhánh hủy, cập nhật `completeLot` để từ chối lô CANCELLED |
| **AR-06** | `assertCancellable` cộng cả bản ghi đảo (POSTED) ⇒ sau khi đảo toàn bộ vẫn bị coi là "có khoản thu hiệu lực" và **chặn hủy** | `domain/order.js:264-269` | BR-15, NEG-19 | Không hủy được đơn đã đảo tiền — kẹt quy trình | Dùng đúng điều kiện như `receivable`: `status='POSTED' AND reversal_of_id IS NULL` |
| **AR-07** | Không có kiểm soát xung đột (optimistic lock) trên bất kỳ form sửa nào; hai người lưu cùng hồ sơ, người sau ghi đè im lặng | `domain/sales.js:56-79` (và mọi `UPDATE ... WHERE id=?`), `routes/sales.js:101-107` | SRS 00 mục 5 ("người lưu sau nhận thông báo tải lại"), SAL-07, NEG-24 | Mất thay đổi của người trước (điện thoại khách, lịch, ghi chú) | Thêm `row_version INTEGER` (hoặc dùng `updated_at`) vào form ẩn + `WHERE id=? AND row_version=?`; 0 dòng ⇒ 409 "dữ liệu đã thay đổi, tải lại" |
| **AR-08** | Backend cho phép `QUOTING → CONFIRMED` trực tiếp, không cần đơn (UI có giấu nhưng API nhận) | `domain/sales.js:178-184`; `routes/sales.js:229-235` | SRS 4.1 ("CONFIRMED chỉ đạt khi đơn được tạo thành công"), NFR-01 | Yêu cầu CONFIRMED "ma" không đơn, không phải thu, không thể sửa (CONFIRMED: []) | Bỏ `'CONFIRMED'` khỏi `REQUEST_TRANSITIONS.QUOTING`; chỉ `acceptQuoteAndCreateOrder` được set |
| **AR-09** | RBAC rộng hơn SRS: WHS và DSP đọc được toàn bộ khách hàng, báo giá (kèm giá), đơn | `lib/rbac.js:30,32,36,40` | SRS 00 mục 2; WHS-04 ("không mở quyền xem toàn bộ khách hàng cho WHS") | Lộ giá/giá vốn/danh sách khách cho kho và điều phối; vi phạm NFR-01 | Tách quyền hẹp: `customer.read.basic`, `quote.read` chỉ SAL/MGR/FIN/ADM; cho WHS một view "thông tin giao nhận" thay vì `customer.read` |
| **AR-10** | `report.export` cấp cho WHS/DSP; export công nợ trả số tiền toàn công ty | `lib/rbac.js:87`; `routes/admin.js:332-338` | ADM-06 ("trong đúng quyền"), SRS 00 mục 2 | Rò rỉ số dư/công nợ ngoài phạm vi vai trò | Giới hạn `report.export` theo loại báo cáo: công nợ chỉ FIN/MGR/ADM |
| **AR-11** | Bàn giao thuê muộn hơn `booking.end_at` không kiểm lại chồng lịch, không nới booking | `domain/rental.js:180-186` | RNT-03 ("bàn giao không được âm thầm tạo chồng lịch"), BR-07 | Chồng lịch thực tế; chuyến kế tiếp không có xe | Kiểm `at` nằm trong `[start, end]` hoặc gọi `futureConflicts` với `[start_at, at)` trước khi cho bàn giao; nếu chồng thì buộc đổi booking |
| **AR-12** | Tổng tồn lô cộng gộp nhiều đơn vị (kiện + pallet) thành một số | `domain/warehouse.js:77-81`; `views/warehouse/lots.ejs:39` | BR-10, NEG-14, WHS "báo cáo" | Con số vô nghĩa về nghiệp vụ, dễ ra quyết định sai | Bỏ cột tổng; hiển thị "N dòng / M đơn vị" hoặc tổng theo từng đơn vị |
| **AR-13** | `must_change_password` được set nhưng **không bao giờ bị cưỡng chế** khi đăng nhập | `routes/auth.js:16-23`; `lib/auth.js:39`; `routes/admin.js:77,162` | ADM-02 ("yêu cầu đổi khi đăng nhập đầu"), NFR-02 | Mật khẩu do ADM đặt (và biết) tồn tại vĩnh viễn; mất kiểm soát danh tính | Middleware sau `attachUser`: nếu `must_change_password` và path ≠ đổi mật khẩu ⇒ redirect form đổi mật khẩu |
| **AR-14** | `new Date(x).toISOString()` trên input người dùng vẫn còn ở form công khai và form nội bộ ⇒ thời gian sai định dạng gây **HTTP 500** | `routes/public.js:257,266-267`; `routes/sales.js:463,472-473` | NFR-10, NFR-12, PUB-02 ("chỉ rõ trường lỗi") | Khách gửi form nhận trang lỗi 500 thay vì thông báo trường; đúng lỗi P1-2 tưởng đã sửa | Dùng `time.parseInput()` (trả null) + `V.futureOrNow`; gộp hai `buildPayload` thành một hàm dùng chung |
| **AR-15** | ADM-03 (danh mục dùng chung: loại xe, đơn vị đếm) **chưa có bảng, route, view**; quyền `catalog.manage` treo | `lib/rbac.js:83`; không có file nào khác | ADM-03 (Must) | Không cấu hình được loại xe/đơn vị; Must không đạt ⇒ chưa đủ điều kiện go-live | Làm feature (2 bảng + route + view + audit) hoặc cắt khỏi phạm vi bằng biên bản UAT có chữ ký khách |
| **AR-16** | Không có đường xuất/in PDF báo giá | `routes/sales.js` (chỉ có `GET /quotes/:id` render HTML) | SAL-04 ("người dùng phải tải được bản PDF để gửi") | SAL không gửi được báo giá theo kênh được duyệt | Thêm route `GET /quotes/:id/print` (HTML print CSS) hoặc render PDF; tối thiểu là print view có mã/phiên bản/tổng/hiệu lực |
| **AR-17** | WHS-01 yêu cầu bổ sung/sửa dòng hàng **trước phiếu nhập đầu tiên** — không có route/UI nào làm việc này; `unit_locked` không được dùng | `db/schema.sql:303-312`; `routes/warehouse.js` (không có route sửa `lot_lines`) | WHS-01 (Must), BR-10 | Lô tạo sai (thiếu dòng/đơn vị) không sửa được; phải hủy đơn | Thêm route thêm/sửa dòng khi `lot.status='WAITING_RECEIPT'` và chưa có phiếu POSTED; set `unit_locked=1` sau giao dịch đầu |
| **AR-18** | `express-session` dùng MemoryStore; `SESSION_SECRET` có default hard-code | `app.js:38-49` | NFR-02, NFR-11 | Mất phiên khi restart; nếu quên env ở prod thì secret nằm trong repo | Bắt buộc env (throw nếu thiếu ở production), dùng session store bền (SQLite/file) hoặc chấp nhận và ghi rõ trong runbook |
| **AR-19** | Không có health check, không có `schema_version`, không có backup/runbook | `server.js:1-26`; `db/index.js:44-98`; `scripts/` | NFR-09, NFR-11 | Không giám sát được, không khôi phục được theo RTO 8h, không biết DB đang ở version nào | Thêm `GET /healthz` (SELECT 1 + version), bảng `schema_version`, script `backup.sh` dùng `VACUUM INTO`, runbook + rollback |
| **AR-20** | Token tra cứu bản rõ được lưu trong `idempotency_keys.result_json` | `routes/public.js:131-151`; `lib/guards.js:23-24` | NFR-03 ("lưu token dạng băm", "token không ở URL/log") | Đọc được DB là lấy được token tra cứu của khách; vô hiệu hoá việc băm | Không trả token trong kết quả idempotent; chỉ lưu `request_id` và render lại từ hash, hoặc mã hoá trường này |
| **AR-21** | `guards.prune` không được gọi ở đâu | `lib/guards.js:79-83` | NFR-08 (vận hành), NFR-04 | `rate_limits`, `idempotency_keys` phình mãi; tra cứu bảng ngày càng chậm | Gọi `prune` định kỳ (setInterval trong `server.js` hoặc cron) và log kết quả |

### 6.3 Nhẹ

| Mã | Mô tả | file:line | SRS | Đề xuất |
|---|---|---|---|---|
| AR-22 | `findConflicts` nạp toàn bộ booking của xe/tài xế rồi lọc trong JS, không lọc khoảng thời gian ở SQL | `domain/booking.js:21-38` | BR-07, NFR-04 | Thêm điều kiện `start_at < ? AND end_at > ?` (dùng được index sẵn có); tách nhánh IN_USE |
| AR-23 | `initOperationalRecord` bịa dữ liệu khi thiếu: `weight_kg || 1`, `planned_end = pickup + 4h` | `domain/order.js:98-111` | SRS 00 mục 5 (khối lượng dương, lịch do người nhập) | Bắt buộc có `weight_kg`/`planned_end` từ payload hoặc để NULL và chặn phân công tới khi bổ sung |
| AR-24 | Thời điểm dự kiến (`pickup_at`, `start_at`, `end_at`, `expected_in_at`) chỉ kiểm là chuỗi, không kiểm ở hiện tại/tương lai | `domain/sales.js:100-144` | SRS 00 mục 5 ("thời điểm dự kiến phải ở hiện tại/tương lai") | Dùng `V.futureOrNow` cho các trường này |
| AR-25 | Không lưu "thời điểm nhập" tách khỏi "thời điểm thực tế"; `markInTransit` không lưu mốc nào (chỉ audit) | `domain/transport.js:312-323`; schema thiếu cột | SRS 00 mục 5, TRN-03 | Thêm `entered_at`/`in_transit_at`; ghi cả hai mốc |
| AR-26 | `evidence.save` ghi file đĩa trước khi INSERT; rollback transaction để lại file mồ côi | `domain/evidence.js:89-99` | NFR-07 | Ghi DB trước (stored_name đã sinh), hoặc dọn file khi lỗi |
| AR-27 | Audit lấy tối đa 10.000 dòng rồi phân trang trong JS | `routes/admin.js:186-190` | ADM-04, NFR-04 | `LIMIT/OFFSET` + `COUNT(*)` ở SQL |
| AR-28 | Lỗi POST < 500 redirect về `Referer` không kiểm tra | `middleware/errors.js:48` | NFR-10 | Chỉ chấp nhận Referer cùng origin, còn lại về `/app` |
| AR-29 | `parseInput` dùng `new Date(text)` ⇒ chuỗi `datetime-local` hiểu theo múi giờ **của tiến trình** | `lib/time.js:81-88` | SRS 00 mục 1.1 (Asia/Ho_Chi_Minh) | Ép `parseLocalInput` cho input form; hoặc set `TZ=Asia/Ho_Chi_Minh` trong runbook và test |
| AR-30 | Báo giá không có "thời gian thực hiện dự kiến" | `db/schema.sql:100-117` | SAL-04 | Thêm `service_start/service_end` hoặc copy từ payload khi tạo DRAFT |
| AR-31 | `connect-flash` khai báo nhưng không dùng | `package.json` | — | Xoá dependency |

### 6.4 Ghi nhận (không cần hành động ngay)

- `decideAdjustment` nhánh REJECTED ghi đè `reason` bằng ghi chú duyệt, có thể mất lý do gốc (`warehouse.js:394-395`).
- `public /lien-he` không lưu tin nhắn liên hệ (chỉ flash cảm ơn) — SRS 01 không bắt buộc lưu, nhưng nếu muốn đo "kênh liên hệ" thì cần bảng.
- CMS không có preview dù PUB-05 nêu "có preview"; không chặn ẩn trang liên hệ cuối cùng (chỉ chặn ẩn cả ba trang dịch vụ).
- `requestSurcharge` cho phép SAL/DSP/WHS trên mọi đơn, không giới hạn "loại đơn mình có quyền xử lý" (SAL-08) — hiện chưa gây hại vì phải qua MGR.
- `quotes.code` không UNIQUE (BR-01) — rủi ro thấp do `counters` tuần tự.

---

### 6.5 Xác nhận thực nghiệm

Các phát hiện Nghiêm trọng dưới đây đã được `yan-qa` tái hiện **bằng HTTP thật** trên server tạm với DB seed mới (không sửa mã nguồn). Bằng chứng chi tiết: `reports/repro-critical.md`, kết quả thô `reports/repro-results.json`, script `reports/repro-critical.js`.

| Mã | Cách tái hiện | Kết quả quan sát |
|---|---|---|
| AR-01 | Một phiếu xuất 2 dòng cùng `lot_line_id=1`, mỗi dòng 7, tồn 10 | Phiếu POSTED, tồn **−4** (IN=10, OUT=14) |
| AR-02 | Đặt booking thuê 08–10 và booking chuyến 10–12 trước, rồi bàn giao thuê và bắt đầu chuyến | **2 booking IN_USE cùng `vehicle_id`**; rental HANDED_OVER + trip PICKED_UP đồng thời |
| AR-03 | Submit y nguyên form ghi thu 500.000 CASH hai lần | 2 khoản POSTED (`TT-…0001`, `TT-…0002`), đã thu 1.000.000. Đối chứng BANK_TRANSFER trùng `reference` bị chặn đúng ⇒ bảo vệ chỉ một nửa |
| AR-06 | Thu 1.000.000 → đảo toàn bộ (thực thu ròng 0) → hủy đơn | Bị chặn "Đơn đã có khoản thu hiệu lực"; đơn sạch hủy được |
| AR-14 | `POST /yeu-cau` với `pickup_at=abc` | **HTTP 500** (không phải 400) |
| AR-13 | Đăng nhập bằng user mới có `must_change_password=1` | Vào thẳng `/app/sales/requests` = 200 |

Ghi chú: tôi chỉ đọc mã; các kết quả trên do QA chạy độc lập, không do tôi tạo ra. Việc cả 4 lỗi Nghiêm trọng đều tái hiện được qua giao diện/HTTP xác nhận chúng không phải giả định lý thuyết.

---

## 7. Đánh giá tổng thể

**Điểm mạnh thật sự.** Đây không phải một dự án "demo chạy được" — phần lõi nghiệp vụ được thiết kế nghiêm túc. Máy trạng thái được viết theo kiểu whitelist từng bước, mỗi hàm kiểm trạng thái nguồn bằng đẳng thức, nên gần như không thể nhảy cóc. `BEGIN IMMEDIATE` được dùng đúng chỗ và mọi thao tác nhiều bảng đều nằm trong một transaction — chi tiết này nhiều hệ thống thương mại làm sai. Tiền là INTEGER tuyệt đối, số lượng báo giá lưu milli, không có một cột REAL nào. Audit phủ rất rộng và không có API sửa/xoá. Bảo mật tầng nền tốt hơn mức thường thấy: bcrypt, khoá tài khoản sau 5 lần sai, token tra cứu 192-bit băm SHA-256, magic-byte check cho tệp, CSRF không có backdoor theo NODE_ENV, sanitize CMS, chặn CSV injection. Việc tách `routes/domain/lib` sạch và nhất quán, kèm comment giải thích "vì sao" theo mã BR/NFR, cho thấy người viết hiểu nghiệp vụ chứ không chỉ chạy theo checklist.

**Điểm yếu thật sự.** Hệ thống được thiết kế như thể dữ liệu sẽ nhỏ mãi. Toàn bộ tầng đọc dùng mẫu "nạp tất cả rồi xử lý trong JS": dashboard gọi `receivable()` cho từng đơn, trang công nợ nạp toàn bộ đơn rồi mới phân trang, chi tiết lô chạy bốn aggregate không index cho mỗi dòng hàng. Ở quy mô SRS nêu (100.000 đơn, 1.000.000 giao dịch kho), những màn hình này sẽ không phải "chậm" mà là "không dùng được". Đây là loại nợ kiến trúc không thể vá bằng vài index — cần viết lại các truy vấn tổng hợp thành SQL gộp và có thể cần bảng tồn denormalized. Điểm yếu thứ hai là **ranh giới kiểm tra quy tắc bị đặt ở chỗ dễ bỏ sót**: BR-09 được kiểm rất kỹ trong từng dịch vụ nhưng không kiểm chéo dịch vụ, dù SRS yêu cầu rõ; BR-11 kiểm từng dòng nhưng không kiểm tổng; BR-15 kiểm "có khoản thu" nhưng quên rằng bản ghi đảo cũng là POSTED. Đó là cùng một kiểu sai: kiểm tra đúng ở mức "một bản ghi" nhưng sai ở mức "tập bản ghi". Điểm yếu thứ ba là **những Must chưa tồn tại**: ADM-03 (danh mục), PDF báo giá (SAL-04), sửa dòng lô trước nhập đầu (WHS-01), cưỡng chế đổi mật khẩu lần đầu (ADM-02). Những thứ này không phải bug — chúng là feature chưa làm, và mục 7 SRS 08 nói Must không đạt thì chưa đủ điều kiện go-live.

**Chỗ đáng lo nhất về mặt thiết kế (không phải bug).** Hệ thống phụ thuộc vào một tiến trình Node duy nhất và một file SQLite. Điều đó hoàn toàn hợp lý cho quy mô một công ty, nhưng nó có nghĩa: mọi thao tác ghi xếp hàng tuần tự; `findConflicts` giữ khoá ghi trong lúc quét toàn bộ booking; không có health check, không có bảng version, không có backup. Nghĩa là **không có cách nào biết hệ thống đang khoẻ hay không, và không có cách nào khôi phục trong 8 giờ nếu ổ đĩa hỏng**. Với một hệ thống giữ lịch xe, tồn kho và công nợ, đây là rủi ro vận hành lớn hơn mọi lỗi logic ở trên. Một điểm nữa: mã nguồn coi "gửi lặp" là vấn đề của từng thao tác, và đã xử lý đúng ở 8/9 thao tác — nhưng lại bỏ sót đúng thao tác động tới tiền (PAY-02). Sự bất đối xứng đó cho thấy kiểm thử idempotency được làm theo danh sách chứ không theo nguyên tắc "mọi thao tác ghi đều phải idempotent".

**Rủi ro lớn nhất nếu đưa vào vận hành thật.** Không phải XSS hay SQL injection — những thứ đó đã được xử lý. Rủi ro lớn nhất là **dữ liệu tồn kho và công nợ sai một cách âm thầm**. Ba lỗi AR-01, AR-02, AR-03 đều có đặc điểm chung: hệ thống báo thành công, không có lỗi nào hiển thị, và cái sai chỉ lộ ra khi đã tích luỹ (kiểm kê thấy âm kho, khách phàn nàn bị thu hai lần, hai tài xế đến cùng một xe). Với một hệ thống mà "số tồn/số tiền/lịch đối chiếu đúng" là điều kiện go-live số một, đó là loại rủi ro tệ nhất: nó không làm hệ thống dừng, nó làm hệ thống **sai một cách tự tin**. Kèm theo việc không có backup và không có optimistic lock, một khi dữ liệu sai thì vừa khó phát hiện, vừa khó khôi phục, vừa dễ bị ghi đè tiếp.

**Khuyến nghị thứ tự xử lý.** (1) AR-01, AR-02, AR-03 — ba lỗi làm sai dữ liệu, sửa nhỏ, bán kính hẹp, nên làm ngay cả trong code freeze. (2) AR-04 — viết lại 4 truy vấn đọc chính + thêm index; đây là việc lớn nhất nhưng không làm thì NFR-04 không thể đạt. (3) AR-05, AR-06, AR-08 — sửa trạng thái và điều kiện hủy, cần migration cho CHECK constraint. (4) AR-07, AR-09, AR-10 — kiểm soát xung đột và thu hẹp quyền. (5) AR-15/16/17/19 — các Must còn thiếu và hạ tầng vận hành, phải có quyết định của chủ dự án trước go-live.
