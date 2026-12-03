# FLOW-01 — Chạy thử logic 3 luồng E2E qua HTTP thật

**Người thực hiện:** 严过关 (Yan) — QA Engineer
**Dự án:** `C:/hocAI/duancuoimonAI`
**Ngày chạy:** 2026-11-25 (giờ máy, Asia/Ho_Chi_Minh)
**Kết quả tổng:** **49/49 bước đạt** — cả 3 kịch bản E2E của SRS 08 §3 tái hiện được đầy đủ qua HTTP, không gọi thẳng hàm domain.
**Phát hiện lệch SRS:** 8 điểm (xem §6), trong đó 3 điểm ảnh hưởng trực tiếp tới cách kiểm thử tự động và 1 điểm ảnh hưởng tới kiểm soát truy cập.

> Lưu ý về cách đọc: "ĐẠT" ở tài liệu này nghĩa là **luồng chạy đúng như SRS mô tả**, không có nghĩa toàn bộ hệ thống đúng. Các sai lệch về kiểm soát truy cập / idempotency / ràng buộc dữ liệu được ghi riêng ở §6 và trong `reports/traceability-matrix.md` §1(c). Bốn lỗi nghiêm trọng do kiến trúc sư báo được tái hiện riêng trong `reports/repro-critical.md`.

---

## 0. Môi trường tái lập

| Thành phần | Giá trị |
|---|---|
| Node.js | v22.22.2 (yêu cầu `>= 22.5.0` theo `package.json`) |
| Cờ bắt buộc | `--experimental-sqlite` (dùng `node:sqlite` / `DatabaseSync`) |
| Server E2E chính | `PORT=3020`, `DATA_DIR="c:/Users/Admin/WorkBuddy AI/2026-11-23-09-09-31/flowtmp/data"` |
| Server phụ (chạy lại bộ test có sẵn) | `PORT=3021`, `DATA_DIR="c:/Users/Admin/WorkBuddy AI/2026-11-23-09-09-31/flowtmp/ops"` |
| CSDL | `c:/Users/Admin/WorkBuddy AI/2026-11-23-09-09-31/flowtmp/data/app.db` (tạo mới bằng `npm run seed`, **không** dùng `data/app.db`) |
| Tệp tải lên | `c:/Users/Admin/WorkBuddy AI/2026-11-23-09-09-31/flowtmp/data/uploads/` |
| **Không** dùng | Port **3000** và `data/app.db` — không bị chiếm, không bị sửa trong suốt quá trình |
| Biến môi trường khác | `SESSION_SECRET` đặt giá trị riêng cho phiên chạy; `ALLOW_CSRF_TEST_BYPASS` **không** bật (mọi POST đều mang CSRF token thật lấy từ HTML) |

### 0.1. Dấu vân tay mã nguồn (bắt buộc để tái lập đúng kết quả)

Danh sách băm đầy đủ 87 tệp trong `src/` nằm tại `c:/Users/Admin/WorkBuddy AI/2026-11-23-09-09-31/src-sha256.txt` (định dạng `sha256sum`, đường dẫn tương đối từ gốc dự án).

```
sha256sum src-sha256.txt
9da26ab9462702a3486bae6b9516acbba7b93739cc617ad9b8bd46bd90a4dae2 *src-sha256.txt
```

Một số tệp quyết định hành vi luồng:

```
d91465db8d7236ea49e65bb49458af63046f875d6efb80683bdb0449bd3e21a9 *src/app.js
5f3af6669d94ee6a2a9d5b6cc7c515ea27f68692d7e8cb6c2c62bc2b214e6ca8 *src/db/index.js
34f5b37192702c0a2c12c5b538349de536ec7b74fdfccd719dc6dd5c1a098dc7 *src/db/schema.sql
a40984977a37c052b3f29e83167f322d9c9e1c1289aa568dc2f62833841389a0 *src/domain/booking.js
```

Xác minh lại: `sha256sum -c src-sha256.txt` phải cho 87 dòng `OK`.

### 0.2. Quy trình dựng môi trường (đã dùng đúng thứ tự này)

```bash
# 1) Dọn sạch DB tạm (không đụng data/app.db)
rm -rf "c:/Users/Admin/WorkBuddy AI/2026-11-23-09-09-31/flowtmp/data"
mkdir -p "c:/Users/Admin/WorkBuddy AI/2026-11-23-09-09-31/flowtmp/data"

# 2) Seed dữ liệu nền vào DB tạm
DATA_DIR="c:/Users/Admin/WorkBuddy AI/2026-11-23-09-09-31/flowtmp/data" npm run seed

# 3) Chạy server ở cổng riêng
PORT=3020 DATA_DIR="c:/Users/Admin/WorkBuddy AI/2026-11-23-09-09-31/flowtmp/data" \
  SESSION_SECRET=flow-local-secret \
  node --experimental-sqlite src/server.js

# 4) Chạy bộ điều khiển HTTP
node reports/flow-http.js            # -> reports/flow-http-results.json
node reports/flow-probe.js           # -> reports/flow-probe-results.json
```

`reports/flow-http.js` là bộ điều khiển HTTP thuần (không `require` bất kỳ module nào trong `src/`): tự quản lý cookie jar từ `Set-Cookie`, tự bóc `_csrf` từ HTML, dùng `redirect: 'manual'` để đọc đúng 302, tự dựng `multipart/form-data` cho phần tải bằng chứng. Mọi thao tác đi qua route thật (`/yeu-cau`, `/dang-nhap`, `/app/sales/...`, `/app/dispatch/...`, `/app/warehouse/...`, `/app/finance/...`).

---

## 1. E2E-01 — Vận tải: từ nhu cầu khách đến thu đủ tiền

**Kịch bản SRS 08 §3.1.** Khách gửi nhu cầu 1.200 kg → SAL đối chiếu khách + gán phụ trách → báo giá 2.000.000 → ghi khách chấp thuận sinh đơn → DSP gán xe 2.000 kg + tài xế rảnh → nhận hàng/đang chạy/giao hàng kèm bằng chứng → hoàn tất → FIN thu 1.000.000 rồi 1.000.000 → kiểm tra PAID, còn phải thu 0.

| # | Bước | Mong đợi theo SRS | Thực tế | Đạt | Bằng chứng |
|---|---|---|---|---|---|
| 1a | Khách mở trang chủ | HTTP 200, có 3 dịch vụ | HTTP 200 | ✅ | `status=200` |
| 1b | Khách gửi nhu cầu vận tải 1.200 kg | Tạo yêu cầu `NEW`, trả mã + token tra cứu | HTTP 200, mã `YC-202611-0001`, token 32 ký tự | ✅ | `status=200, code=YC-202611-0001` |
| 1c | Kiểm tra bản ghi trong DB | `source=WEBSITE`, `status=NEW`, chưa gán khách, token lưu dạng băm | `source=WEBSITE`, `status=NEW`, `customer_id=null`, `token_hash` khác token thô | ✅ | `token_hash != raw: true` (truy vấn `service_requests`) |
| 2a | SAL đăng nhập | 302 về `/app` | 302 → `/app` | ✅ | `location=/app` |
| 2b | SAL đối chiếu / gán khách `ACTIVE` | 302, yêu cầu gắn `customer_id` | 302, khách `KH-202611-0001` | ✅ | `customer=KH-202611-0001` |
| 2c | SAL phân công người phụ trách | 302, `owner` là tài khoản SAL | 302 | ✅ | HTTP 302, không flash lỗi |
| 2d | SAL ghi trao đổi với khách | 302, có dòng `request_events` | 302 | ✅ | HTTP 302, không flash lỗi |
| 3a | SAL lập báo giá 2.000.000 (DRAFT) | 302 tới `/app/sales/quotes/:id` | 302 → `/app/sales/quotes/1` | ✅ | `quote_id=1` |
| 3b | Kiểm tra tổng báo giá | `total_amount=2000000`, `status=DRAFT` | `total=2000000`, `status=DRAFT` | ✅ | Truy vấn `quotes` |
| 3c | SAL phát hành báo giá | `quote=SENT`, yêu cầu `QUOTING` | `quote=SENT`, yêu cầu `QUOTING` | ✅ | HTTP 302 + truy vấn |
| 3d | Ghi khách chấp thuận → sinh đơn | **Đúng 1** đơn `CONFIRMED`, yêu cầu `CONFIRMED` | 302, đơn `DH-202611-0001/CONFIRMED`, `COUNT(*)=1` | ✅ | `order_id=1`; đếm `service_orders` = 1 (ràng buộc `uq_orders_quote` phát huy tác dụng) |
| 3e | Bản ghi vận hành khởi tạo | Chuyến `UNASSIGNED`, chưa gán xe | `trip status=UNASSIGNED`, `vehicle_id=null` | ✅ | `trip_id=1` |
| 4a | DSP gán xe 2.000 kg + tài xế rảnh | Chuyến `ASSIGNED`, có booking `HELD` | 302, `trip=ASSIGNED`, `booking=HELD` | ✅ | xe `51C-333.33` (2.000 kg), tài xế `TX-001` |
| 5a | Ghi nhận nhận hàng | `trip=PICKED_UP`, đơn `IN_PROGRESS` | 302, `trip=PICKED_UP`, đơn `IN_PROGRESS` | ✅ | Truy vấn `transport_trips` + `service_orders` |
| 5b | Chuyển đang vận chuyển | `trip=IN_TRANSIT` | 302, `trip=IN_TRANSIT` | ✅ | Truy vấn |
| 5c | Tải bằng chứng giao hàng (PNG 1×1) | 302, có 1 tệp `DELIVERY` | 302, `COUNT(evidence_files)=1` | ✅ | multipart thật, `mime` được nhận diện theo magic byte |
| 5d | Xác nhận giao hàng | `trip=DELIVERED` | 302, `trip=DELIVERED` | ✅ | Truy vấn |
| 5e | Hoàn tất chuyến | `trip=COMPLETED`, đơn `COMPLETED`, booking `RELEASED` | 302, cả ba đúng | ✅ | Truy vấn 3 bảng |
| 6a | FIN thu 1.000.000 | 302, đã thu = 1.000.000 | 302, đã thu = 1.000.000 | ✅ | Truy vấn `payments` (`POSTED`) |
| 6b | **Đơn đã COMPLETED nhưng chưa PAID** | Đơn `COMPLETED`, công nợ `PARTIALLY_PAID`, còn 1.000.000 | Đúng: `payment=PARTIALLY_PAID`, còn `1000000` | ✅ | Đây là điểm SRS nhấn mạnh: hoàn tất vận hành **không** đồng nghĩa đã thu tiền |
| 6c | FIN thu 1.000.000 còn lại | `payment=PAID`, còn phải thu 0 | 302, `payment=PAID`, còn `0` | ✅ | Truy vấn tổng `payments` theo đơn |
| 7a | Khách tra cứu bằng mã + token | 200, hiện trạng thái, **không** lộ ghi chú nội bộ / số dư | 200, `lộ ghi chú nội bộ=false`, `lộ số dư=false` | ✅ | Không tìm thấy chuỗi `PAID` (mã nội bộ) trong HTML; có mã đơn |
| 7b | Tra cứu với token sai | 404 + thông báo chung, không lộ mã đơn / tên khách | 404, `lộ mã đơn=false`, `lộ tên khách=false` | ✅ | Xem ghi chú lệch SRS §6.2 |

**Kết luận E2E-01: 22/22 bước đạt.** Luồng đúng thứ tự SRS: yêu cầu → đối chiếu khách → báo giá → chấp thuận sinh đơn (đúng 1 đơn) → điều xe → 3 mốc vận chuyển + bằng chứng → hoàn tất → thu tiền 2 lần → PAID.

---

## 2. E2E-02 — Thuê xe: giữ xe, bàn giao, quá hạn, phụ phí, thu đủ

**Kịch bản SRS 08 §3.2.** Báo giá thuê 3.000.000 → giữ xe không chồng lịch → bàn giao kèm số km + tình trạng + bằng chứng → tạo tình huống quá hạn chưa trả, **thử bàn giao cho việc kế tiếp (phải bị chặn)** → ghi nhận trả muộn, km hợp lệ, đề xuất phụ phí 300.000 → MGR duyệt → DSP hoàn tất → FIN thu đủ 3.300.000.

| # | Bước | Mong đợi theo SRS | Thực tế | Đạt | Bằng chứng |
|---|---|---|---|---|---|
| 1a | Khách gửi nhu cầu thuê xe | Tạo yêu cầu loại `RENTAL` | HTTP 200, mã `YC-202611-0002` | ✅ | `status=200` |
| 1b | Báo giá 3.000.000 → đơn thuê `CONFIRMED` | Hồ sơ thuê `UNASSIGNED` | `order=2`, `rental=UNASSIGNED`, giá `3000000` | ✅ | Truy vấn `rental_records` |
| 2a | DSP giữ xe | `rental=RESERVED`, có booking | 302, `rental=RESERVED` | ✅ | xe `51C-333.33` |
| 2b | Giữ **cùng xe** cho đơn thứ 2 (lịch liền sau) | 302, `RESERVED` — không chồng lịch (nửa mở `[start,end)`) | 302, `rental2=RESERVED` | ✅ | Booking thứ 2 `HELD`, không báo lỗi |
| 2c | Tải ảnh biên bản bàn giao | 302 | 302 | ✅ | multipart |
| 2d | Bàn giao xe (km + tình trạng + bằng chứng) | `rental=HANDED_OVER`, đơn `IN_PROGRESS` | 302, cả hai đúng | ✅ | Truy vấn `rental_records` + `service_orders` |
| 3a | Tạo tình huống quá hạn trả (chưa nhận lại) | `period_end < now`, trạng thái vẫn `HANDED_OVER` | `period_end=2026-11-25T01:12:20.709Z`, `now=2026-11-25T02:12:20.827Z`, `overdue=true` | ✅ | Dịch `period_end` về quá khứ bằng SQL trên DB tạm (mô phỏng thời gian trôi) |
| 3b | **Bàn giao xe cho việc kế tiếp khi chưa nhận lại** | **BỊ CHẶN**, đơn 2 vẫn `RESERVED` | 302 + flash lỗi, `rental2=RESERVED` | ✅ | Flash: “Xe đang ở trạng thái đã bàn giao và chưa được nhận lại (hồ sơ #1). Không thể bàn giao tiếp” — xem ghi chú §6.1 về mã HTTP |
| 4a | Ghi nhận trả xe (km 10.250 ≥ 10.000) | `rental=RETURNED`, booking `RELEASED` | 302, cả hai đúng | ✅ | Truy vấn |
| 4b | DSP đề xuất phụ phí 300.000 | 302, 1 phụ phí `PENDING` | 302, `COUNT=1`, `status=PENDING` | ✅ | Truy vấn `order_surcharges` |
| 5a | MGR chấp nhận phụ phí | Phải thu = 3.300.000 | 302, còn phải thu `3300000` | ✅ | Truy vấn tổng đơn + phụ phí `APPROVED` |
| 5b | DSP hoàn tất hồ sơ thuê | `rental=COMPLETED`, đơn `COMPLETED` | 302, cả hai đúng | ✅ | Truy vấn |
| 5c | FIN thu đủ 3.300.000 | `payment=PAID`, còn 0 | 302, `payment=PAID`, còn `0` | ✅ | Truy vấn `payments` |

**Kết luận E2E-02: 13/13 bước đạt.** Điểm then chốt BR-09 (không bàn giao khi hồ sơ trước chưa nhận lại) **hoạt động đúng trong nội bộ dịch vụ thuê**. Tuy nhiên xem §6.3 và `reports/repro-critical.md` AR-02: cơ chế này **không** đối chiếu chéo sang chuyến vận tải, và ngược lại.

---

## 3. E2E-03 — Kho: nhập 2 đợt, xuất nháp, xuất thật, nối vận tải, đóng kho, thu riêng

**Kịch bản SRS 08 §3.3.** Đơn kho + lô 100 kiện → nhập 60 rồi 40 bằng 2 phiếu `POSTED` → lập phiếu xuất nháp 30, tồn vẫn 100 → xác nhận, tồn 70 → tạo đơn vận tải riêng cùng khách, nối phiếu xuất 70 → xác nhận 70 → tồn 0 → WHS đóng đơn kho → thu tiền riêng từng đơn.

| # | Bước | Mong đợi theo SRS | Thực tế | Đạt | Bằng chứng |
|---|---|---|---|---|---|
| 1a | Khách gửi nhu cầu kho 100 kiện | Tạo yêu cầu `WAREHOUSE` | HTTP 200, mã `YC-202611-0004` | ✅ | `status=200` |
| 1b | Đơn kho `CONFIRMED` + lô 100 kiện | Lô `WAITING_RECEIPT`, 1 dòng `expected_qty=100`, tồn 0 | Đúng cả ba | ✅ | `lot_id=1` |
| 2 | Nhập 60 kiện (phiếu `POSTED`) | Tồn = 60 | 302, tồn = 60 | ✅ | `doc=1`, tồn tính từ `warehouse_doc_lines` `POSTED` |
| 2 | Nhập 40 kiện (phiếu `POSTED`) | Tồn = 100 | 302, tồn = 100 | ✅ | `doc=2` |
| 3a | Lập phiếu xuất nháp 30 (`DRAFT`) | Tồn **vẫn** 100 (nháp không trừ tồn) | 302, tồn = 100 | ✅ | `doc=3` |
| 3b | Xác nhận xuất 30 | Tồn = 70 | 302, tồn = 70 | ✅ | Truy vấn tồn |
| 4a | Tạo đơn vận tải riêng cùng khách | Có đơn + chuyến `UNASSIGNED` | `order=5`, `trip=UNASSIGNED` | ✅ | điểm lấy hàng = kho |
| 4b | Nối phiếu xuất 70 với đơn vận tải | `transport_order_id` đúng, cùng khách | 302, `link=5` | ✅ | `doc=4` |
| 5a | Xác nhận xuất 70 | Tồn = 0 | 302, tồn = 0 | ✅ | Truy vấn tồn |
| 5b | DSP gán xe cho chuyến | Chuyến `ASSIGNED` | 302, `trip=ASSIGNED` | ✅ | xe `51C-555.55` (5.000 kg) — xem ghi chú §5 |
| 5c | DSP xác nhận nhận hàng | `trip=PICKED_UP`, đơn vận tải `IN_PROGRESS` | 302, cả hai đúng | ✅ | Truy vấn |
| 6a | WHS chốt đơn kho | `lot=COMPLETED`, đơn kho `COMPLETED` | 302, cả hai đúng | ✅ | Truy vấn |
| 6b | Thanh toán riêng từng đơn | Đơn kho `PAID` 500.000; đơn vận tải `PAID` 800.000, **không cộng gộp** | `kho=PAID/0`, `vận tải=PAID/0` | ✅ | Hai công nợ độc lập, mỗi đơn còn 0 |

**Kết luận E2E-03: 14/14 bước đạt.** Nguyên tắc “nháp không trừ tồn” (BR-11) và “mỗi đơn một công nợ” (BR-14) đúng. Lưu ý: BR-11 mới đúng ở mức **một dòng một phiếu**; trường hợp 2 dòng cùng `lot_line_id` trong **cùng một phiếu** cho kết quả âm — đã tái hiện riêng, xem `reports/repro-critical.md` AR-01.

---

## 4. Tổng hợp đếm

| Kịch bản | Số bước | Đạt | Không đạt |
|---|---:|---:|---:|
| E2E-01 (vận tải) | 22 | 22 | 0 |
| E2E-02 (thuê xe) | 13 | 13 | 0 |
| E2E-03 (kho) | 14 | 14 | 0 |
| **Tổng** | **49** | **49** | **0** |

Bộ dò sai lệch (`reports/flow-probe.js`) chạy 8 phép kiểm, **0/8 đạt** — tức cả 8 điểm lệch SRS đều được xác nhận (chi tiết §6).

---

## 5. Ghi chú tái lập (không phải lỗi)

1. **E2E-03 dùng xe 5.000 kg thay vì 2.000 kg.** E2E-01 và E2E-02 chạy trước trên **cùng một DB**, nên xe `51C-333.33` (2.000 kg) đang bị booking của E2E-02 giữ. Lần chạy đầu, bước 5b “đạt” giả vì tôi chỉ kiểm mã 302, trong khi `assignTrip` thực ra báo lỗi qua flash. Sau khi siết điều kiện kiểm (`trip.status === 'ASSIGNED'`, rồi `PICKED_UP`) và đổi sang `51C-555.55` + tài xế `TX-002`, bước này đạt thật. Đây là bài học chung: **với route HTML, 302 không đồng nghĩa thành công** (xem §6.1).
2. **Dữ liệu được reset hoàn toàn giữa các lần chạy.** Lần chạy đầu dùng DB còn sót dữ liệu của lần trước nên mã chứng từ lệch; đã dừng server, `rm -rf flowtmp/data`, seed lại, chạy lại từ đầu 2 lần.
3. **Không có thao tác nào chạm `data/app.db`.** Toàn bộ ghi/đọc diễn ra trên `flowtmp/`.
4. **Bằng chứng tải lên là PNG 1×1 hợp lệ** (magic byte `89 50 4E 47`), không phải tệp giả đổi đuôi — nghĩa là bộ lọc magic-byte của `domain/evidence.js` đã thực sự chạy.

---

## 6. Chỗ luồng đi KHÁC SRS (thứ tự, thông báo lỗi, trạng thái trung gian)

Đây là phần quan trọng nhất đối với người viết test: **luồng nghiệp vụ đúng, nhưng cách hệ thống báo lỗi và một số ràng buộc không đúng SRS.**

### 6.1. Mọi lỗi trên POST dạng HTML trả **302 + flash**, không trả mã 4xx

- **Mong đợi theo thông lệ & SRS 08 (các ca NEG mô tả “bị từ chối”):** thao tác sai bị từ chối, client nhận biết qua mã trạng thái.
- **Thực tế:** `src/middleware/errors.js:40-50` — với `AppError.status < 500` và request HTML, hệ thống đặt flash lỗi rồi **302 về trang trước**. Ví dụ bước E2E-02 3b: bàn giao bị chặn nhưng HTTP vẫn là 302.
- **Hệ quả kiểm thử:** không thể khẳng định “bị chặn” chỉ bằng `res.status`. Phải kiểm thêm (a) flash `class="flash flash-error"`, và (b) **trạng thái DB không đổi**. Chính vì thiếu (b) mà lần chạy đầu của E2E-03 5b báo “đạt” sai.
- **Đánh giá:** chấp nhận được về UX, nhưng là cạm bẫy lớn cho test tự động và cho tích hợp API sau này. Nên ghi nhận là rủi ro kiểm thử, không phải lỗi nghiệp vụ.

### 6.2. Trang tra cứu 404 **echo lại mã yêu cầu vừa nhập**

- **Mong đợi:** thông báo chung, không phản chiếu dữ liệu người dùng nhập.
- **Thực tế:** trang 404 render lại form với `value`/`placeholder` chứa mã vừa nhập (`YC-202611-0001`). Không lộ mã đơn hay tên khách (đã kiểm), nhưng vẫn là phản chiếu input.
- **Mức độ:** thấp (self-XSS không có vì EJS escape; rò rỉ thông tin không đáng kể vì người dùng tự nhập). Ghi nhận để tránh test viết sai kỳ vọng “404 page không chứa chuỗi tôi vừa gõ”.

### 6.3. BR-09 chỉ đúng **trong nội bộ một dịch vụ**, không đối chiếu chéo thuê ↔ vận tải

- **Mong đợi (SRS 03 yêu cầu bộ dữ liệu nghiệm thu có “trùng lịch với một đơn thuê xe”; NEG-06):** một xe đang `HANDED_OVER` cho đơn thuê thì không được `PICKED_UP` cho chuyến vận tải, và ngược lại.
- **Thực tế (đọc mã + sẽ tái hiện ở REPRO-01/AR-02):** `transport.js:287` lọc booking `source_type='TRANSPORT'`; `rental.js:171-178` chỉ đọc `rental_records`. Hai phía không nhìn thấy nhau.
- **Trong phạm vi FLOW-01:** kịch bản E2E-02 3b (thuê → thuê) **chặn đúng**; ca chéo dịch vụ không nằm trong 3 kịch bản E2E nên không được chứng minh ở đây — chuyển sang `reports/repro-critical.md`.

### 6.4. Trạng thái trung gian “đã hoàn tất vận hành nhưng chưa thu tiền” **đúng** và **bắt buộc phải có**

- Bước 6b E2E-01 xác nhận: đơn `COMPLETED` + công nợ `PARTIALLY_PAID`. Đây không phải lệch SRS mà là điểm SRS nhấn mạnh (SRS 08 §3.1). Ghi lại để tránh ai đó “sửa” thành tự động PAID khi hoàn tất — sẽ sai BR-14.

### 6.5. `must_change_password=1` không bị cưỡng bức

- **Mong đợi (ADM-02):** tài khoản được cấp mật khẩu tạm phải đổi trước khi dùng nghiệp vụ.
- **Thực tế (probe):** đăng nhập 302 → vào thẳng `/app/sales/requests` = 200 dù cờ = 1.
- **Ảnh hưởng luồng:** không chặn E2E, nhưng là lỗ hổng kiểm soát.

### 6.6. `pickup_at` trong quá khứ vẫn tạo được yêu cầu

- **Mong đợi (SRS 00 §5):** thời điểm lấy hàng phải “hiện tại hoặc tương lai”.
- **Thực tế (probe):** gửi `pickup_at` = 30 ngày trước → HTTP 200, yêu cầu được tạo.
- **Ghi chú:** `src/lib/validate.js` **có** hàm `futureOrNow` nhưng **không nơi nào gọi**. Ngoài ra kiến trúc sư báo `pickup_at=abc` gây **HTTP 500** (không phải 400) tại `src/routes/public.js:257` — ca này được kiểm riêng trong `reports/repro-critical.md`.

### 6.7. Route `/app/admin/*` chặn nhầm người có quyền

- **Mong đợi:** SAL có `report.export` xuất được CSV (ADM-06); SAL có `dashboard.read` mở được danh sách chi tiết (ADM-05).
- **Thực tế (probe):** `/app/admin/export?kind=orders` → **403**; `/app/admin/dashboard-detail` → **403**. Nguyên nhân: `src/app.js:87` gắn `requireAnyPermission(['user.manage','audit.read','content.manage'])` cho **toàn bộ** nhánh `/app/admin`, chặn trước cả khi tới handler kiểm quyền riêng.
- **Ảnh hưởng:** chức năng đã viết nhưng không dùng được với vai trò được SRS chỉ định.

### 6.8. WHS đọc được toàn bộ danh sách khách hàng

- **Mong đợi (WHS-04 / NFR-01):** WHS chỉ thấy khách thuộc đơn mình xử lý.
- **Thực tế (probe):** `GET /app/sales/customers` khi đăng nhập WHS → **200**, thấy toàn bộ. Nguyên nhân: `'customer.read'` trong `src/lib/rbac.js` có cả `WHS`.

### 6.9. Các lệch khác đã xác nhận (không thuộc luồng E2E)

| Mã | Nội dung | Bằng chứng |
|---|---|---|
| ADM-03 | Không có màn hình quản lý danh mục dùng chung | `GET /app/admin/catalog` → 404 |
| ADM-02/NEG-22 | Đặt lại mật khẩu **không** hủy phiên đang đăng nhập | reset 302, phiên cũ vẫn 200 |
| NFR-02 | Có secret mặc định trong mã nguồn | `src/app.js` fallback `dev-only-secret-change-in-production` |
| NFR-05 | Gửi lặp form thu tiền tạo nhiều khoản thu | `routes/finance.js:45-60` không có `submit_key`; tái hiện ở `repro-critical.md` AR-03 |
| BR-15 | Hủy đơn sau khi đã đảo toàn bộ tiền bị chặn oan | `domain/order.js:264-269` cộng cả bản ghi đảo; tái hiện ở AR-06 |
| BR-11 | Xuất 2 dòng cùng `lot_line_id` trong 1 phiếu → tồn âm | `domain/warehouse.js:286-299`; tái hiện ở AR-01 |

---

## 7. Những gì KHÔNG kiểm được bằng luồng HTTP này

| Hạng mục | Vì sao không kiểm được | Cần gì |
|---|---|---|
| Phần lớn NFR-07/08/09 (khả dụng, hiệu năng, sao lưu) | Cần tải thật, thời gian dài, hạ tầng | Đo tải riêng + diễn tập khôi phục |
| NFR-10 (nhật ký kiểm toán đầy đủ mọi hành động) | Chỉ kiểm được các hành động đã đi qua; không chứng minh “mọi” | Rà soát từng route + test bổ sung |
| Giao diện thật trên trình duyệt (E2E-UI) | Bộ này gọi HTTP, không render JS/CSS | Đã chạy riêng `npm run test:e2e:ui` 34/34 — nhưng đó là suite có sẵn, không phải kiểm thủ công |
| Thông báo lỗi hiển thị cho người dùng cuối | Chỉ đọc được chuỗi flash trong HTML, không đánh giá được UX | UAT thủ công |
| Hành vi khi mất kết nối / gửi trùng do người dùng bấm 2 lần trên trình duyệt | Cần trình duyệt thật + mạng chập chờn | Kiểm thủ công có điều khiển |
| Ca chéo dịch vụ BR-09 (thuê ↔ vận tải) | Không có trong 3 kịch bản E2E | Đã chuyển sang `repro-critical.md` AR-02 |

---

## 8. Kết luận

1. **Ba kịch bản E2E cốt lõi của SRS 08 §3 chạy đúng 49/49 bước qua HTTP thật**, trên môi trường tách biệt (cổng 3020, DB tạm), mã nguồn không bị sửa (đối chiếu `src-sha256.txt`, tổng băm `9da26ab9…a4dae2`).
2. **Các điểm SRS nhấn mạnh đều tái hiện được:** đơn hoàn tất trước khi thu đủ tiền; chặn bàn giao khi hồ sơ trước chưa nhận lại; nháp không trừ tồn; mỗi đơn một công nợ; tra cứu công khai không lộ dữ liệu nội bộ.
3. **Nhưng “luồng đúng” không đồng nghĩa “hệ thống đúng”:** 8 điểm lệch SRS đã xác nhận, trong đó 4 lỗi nghiêm trọng (tồn âm do 2 dòng cùng lô, BR-09 chéo dịch vụ, thiếu idempotency thanh toán, chặn oan hủy đơn sau đảo tiền) được tái hiện riêng trong `reports/repro-critical.md`.
4. **Cảnh báo cho người viết test:** với route HTML, **302 là vô nghĩa** — phải kiểm flash + trạng thái DB. Đây là nguyên nhân một bước từng “đạt giả” trong chính lần chạy này.

---

### Phụ lục — tệp sinh ra

| Tệp | Nội dung |
|---|---|
| `reports/flow-http.js` | Bộ điều khiển HTTP 3 kịch bản (cookie jar, CSRF, multipart, redirect thủ công) |
| `reports/flow-http-results.json` | 49 kết quả từng bước (nguồn của §1–§3) |
| `reports/flow-probe.js` | 8 phép dò sai lệch SRS ngoài phạm vi 3 kịch bản |
| `reports/flow-probe-results.json` | 8 kết quả (0/8 đạt = 8 lệch được xác nhận) |
| `src-sha256.txt` (ở thư mục làm việc) | Băm 87 tệp `src/` tại thời điểm chạy |
| `reports/traceability-matrix.md` | Ma trận truy vết đầy đủ (TRACE-01) |
| `reports/repro-critical.md` | Tái hiện 4 lỗi nghiêm trọng (REPRO-01) |
