# REPRO-01 — Tái hiện 4 phát hiện nghiêm trọng của kiến trúc sư

**Người thực hiện:** 严过关 (Yan) — QA Engineer
**Dự án:** `C:/hocAI/duancuoimonAI`
**Ngày chạy:** 2026-11-25
**Nguồn phát hiện:** `reports/architecture-review.md` (gao-arch), 4 mục AR-01, AR-02, AR-03, AR-06 + 2 ca phụ.
**Kết quả:** **7/7 ca đều tái hiện được — 0 ca "không tái hiện được".**

| Mã | Nội dung | Kết luận |
|---|---|---|
| AR-01 | Xuất 2 dòng cùng `lot_line_id`, mỗi dòng 7, tồn 10 → tồn **−4** | **XÁC NHẬN LỖI** |
| AR-02a | Đơn thuê đang `HANDED_OVER`, chuyến vận tải cùng xe vẫn `PICKED_UP` | **XÁC NHẬN LỖI** |
| AR-02b | Chuyến vận tải đang chạy, vẫn bàn giao được cùng xe cho đơn thuê | **XÁC NHẬN LỖI** |
| AR-03 | Gửi lặp cùng một phiếu thu tiền mặt → **2 khoản POSTED** | **XÁC NHẬN LỖI** |
| AR-04 | Thu 1 triệu → đảo toàn bộ → hủy đơn bị chặn oan | **XÁC NHẬN LỖI** |
| EXTRA-1 | `pickup_at=abc` → **HTTP 500** thay vì 400 | **XÁC NHẬN LỖI** |
| EXTRA-2 | Tài khoản `must_change_password=1` vào thẳng nghiệp vụ | **XÁC NHẬN LỖI** |

> Mọi thao tác đều đi qua **route HTTP thật** (form + CSRF + cookie phiên như người dùng). Không có lời gọi trực tiếp nào vào `src/domain/*`. DB chỉ được **đọc** để làm bằng chứng trước/sau.

---

## 0. Môi trường tái lập

| Thành phần | Giá trị |
|---|---|
| Node.js | v22.22.2 |
| Server | `PORT=3022`, `DATA_DIR="c:/Users/Admin/WorkBuddy AI/2026-11-23-09-09-31/reprotmp/data"` |
| CSDL | `c:/Users/Admin/WorkBuddy AI/2026-11-23-09-09-31/reprotmp/data/app.db` (seed mới hoàn toàn) |
| Mã nguồn | Không sửa. Đối chiếu `src-sha256.txt`, tổng băm `9da26ab9462702a3486bae6b9516acbba7b93739cc617ad9b8bd46bd90a4dae2` (87 tệp) |
| Port 3000 / `data/app.db` | **Không dùng, không chạm** |
| Bộ chạy | `reports/repro-critical.js` (HTTP driver thuần, tự quản cookie + CSRF + multipart) |
| Kết quả thô | `reports/repro-results.json` |

```bash
rm -rf ".../reprotmp/data" && mkdir -p ".../reprotmp/data"
DATA_DIR=".../reprotmp/data" node --experimental-sqlite scripts/seed.js
PORT=3022 DATA_DIR=".../reprotmp/data" SESSION_SECRET=repro-local-secret \
  node --experimental-sqlite src/server.js
REPRO_BASE=http://127.0.0.1:3022 REPRO_DB=".../reprotmp/data/app.db" \
  node --experimental-sqlite reports/repro-critical.js
```

---

## AR-01 — Hai dòng cùng một dòng hàng trong một phiếu xuất làm tồn âm

**Mong đợi theo SRS:** BR-11 / WHS-03 (SRS 02; ca NEG-12 của SRS 08) — không được xuất quá tồn; nếu phiếu có nhiều dòng cùng trỏ một `lot_line_id` thì **tổng** các dòng phải được kiểm với tồn, dòng vượt phải bị từ chối và phiếu phải ở `DRAFT`.

**Cách làm (qua form):** tạo đơn kho 10 kiện → WHS nhập 10 (phiếu `POSTED`, tồn 10) → mở `/app/warehouse/lots/:id` → lập phiếu xuất với **2 dòng, cùng `lot_line_id`, mỗi dòng 7** (gửi `lot_line_id=1&qty=7&lot_line_id=1&qty=7`) → xác nhận phiếu.

**Thực tế:**

| Thời điểm | Giá trị |
|---|---|
| Tồn khả dụng trước khi xác nhận | **10** |
| Số dòng của phiếu | **2** — `lot_line_id = 1, 1`; tổng xuất = **14** |
| HTTP khi xác nhận | **302** (thành công, không có flash lỗi) |
| Trạng thái phiếu sau | **POSTED** — flash “Đã xác nhận phiếu” |
| Tồn sau khi xác nhận | **−4** (`IN=10`, `OUT=14`) |

**Bằng chứng DB:**

```
doc #2: 2 dong, tat ca lot_line_id=1,1, tong xuat=14
        ton kha dung=10, ton sau khi POST=-4 (IN=10, OUT=14)
```

**Nguyên nhân (đọc mã):** `src/domain/warehouse.js:286-299` — `postOutbound` lặp từng dòng, mỗi dòng gọi `stockOfLine(l.lot_line_id)` và so `stock.on_hand < l.qty`. Tồn chỉ được trừ **sau khi** cả vòng lặp qua (bằng cách đổi trạng thái phiếu), nên hai dòng cùng lô đều thấy tồn 10. `warehouse_doc_lines` (`src/db/schema.sql:333-341`) **không có** `UNIQUE(doc_id, lot_line_id)`, và `parseDocLines` (`warehouse.js:113-126`) không gộp/không chặn trùng.

**KẾT LUẬN: XÁC NHẬN LỖI.** Tồn âm thật, không phải suy luận. Đây là lỗi toàn vẹn dữ liệu kho — mọi báo cáo tồn sau đó đều sai.

---

## AR-02 — BR-09 chỉ đúng trong nội bộ một dịch vụ, không đối chiếu chéo thuê ↔ vận tải

**Mong đợi theo SRS:** BR-09 và ca NEG-06 (SRS 08); SRS 03 còn yêu cầu bộ dữ liệu nghiệm thu có “trùng lịch với một đơn thuê xe”. Một xe đang được thuê và **chưa nhận lại** thì không được bắt đầu chuyến vận tải; ngược lại xe đang chạy chuyến thì không được bàn giao cho khách thuê.

### AR-02a — Thuê đang mở, chuyến vận tải vẫn khởi hành

**Cách làm:** đơn thuê trên xe `51C-333.33` khung `[now−180′, now−60′]` → giữ xe (`RESERVED`, booking `HELD`) → đơn vận tải cùng xe khung `[now+120′, now+300′]`, phân công (`ASSIGNED`) → bàn giao xe cho đơn thuê (`HANDED_OVER`, booking `IN_USE`) → ghi nhận nhận hàng chuyến vận tải.

**Thực tế:** HTTP 302, **không có flash lỗi**; `trip = PICKED_UP`, `rental = HANDED_OVER` — cùng một xe.

**Bằng chứng DB (sau khi chạy):**

```
bookings:
  #1 vehicle_id=3 driver=null start=2026-11-24T23:20:36Z end=2026-11-25T01:20:36Z RENTAL  source_id=1 status=IN_USE
  #2 vehicle_id=3 driver=1    start=2026-11-25T04:20:36Z end=2026-11-25T07:20:36Z TRANSPORT source_id=1 status=IN_USE
rentals:  #1 order=2 vehicle=3 status=HANDED_OVER
trips:    #1 order=3 vehicle=3 driver=1 status=PICKED_UP
```

Hai booking `IN_USE` **cùng `vehicle_id=3`** tồn tại đồng thời — đúng điều BR-09 cấm.

### AR-02b — Chuyến đang chạy, vẫn bàn giao xe cho khách thuê

**Cách làm:** đơn thuê trên `51C-555.55` khung `[now−120′, now−60′]` → giữ xe (`HELD`) → chuyến vận tải cùng xe khung `[now−60′, now+60′]`, phân công → `PICKED_UP` (booking `IN_USE`) → bàn giao xe cho đơn thuê tại `now−20′` (nằm trong khung đã giữ).

**Thực tế:** HTTP 302, không flash lỗi; `rental = HANDED_OVER`, `trip = PICKED_UP`, cùng `vehicle_id=5`.

**Bằng chứng DB:**

```
bookings:
  #3 vehicle_id=5 RENTAL    source_id=2 status=IN_USE
  #4 vehicle_id=5 TRANSPORT source_id=2 status=IN_USE
rentals: #2 order=4 vehicle=5 status=HANDED_OVER
trips:   #2 order=5 vehicle=5 driver=2 status=PICKED_UP
```

### Nguyên nhân và một đính chính quan trọng so với báo cáo kiến trúc

- `src/domain/transport.js:284-292` — truy vấn `activeInUse` lọc `source_type = 'TRANSPORT'`, nên **không thấy** booking thuê đang `IN_USE`.
- `src/domain/rental.js:171-178` — `stillOut` chỉ đọc `rental_records` cùng `vehicle_id`, nên **không thấy** chuyến vận tải đang chạy.

**Đính chính về đường đi (quan trọng cho người sửa):** nếu thử **phân công** chuyến vận tải *sau khi* xe đã bàn giao cho khách thuê, hệ thống **chặn đúng** ngay ở `booking.createBooking` → `findConflicts` (`src/domain/booking.js`), vì booking `IN_USE` chiếm `[start, +∞)` và `findConflicts` **không** lọc `source_type`. Lỗ hổng chỉ lộ ra khi **cả hai booking được tạo trước** (khung giờ không chồng nhau — hoàn toàn hợp lý trong thực tế: điều phối giữ xe cho khách thuê buổi sáng và chuyến hàng buổi chiều từ hôm trước), rồi mới lần lượt bàn giao / bắt đầu. Đây chính là cách tôi tái hiện.

**KẾT LUẬN: XÁC NHẬN LỖI (cả hai chiều).** Cơ chế chặn ở tầng booking là có, nhưng chỉ đúng lúc *tạo* booking; trạng thái *thực tế đang dùng* không được kiểm chéo giữa hai dịch vụ.

---

## AR-03 — Gửi lặp phiếu thu tiền mặt tạo hai khoản thu

**Mong đợi theo SRS:** PAY-02 và NFR-05 — thao tác ghi tiền phải có idempotency (một lần bấm = một khoản thu), kể cả khi người dùng gửi lại form.

**Cách làm:** đơn vận tải 2.000.000 `CONFIRMED` → FIN gửi form thu **500.000 CASH** → gửi **y nguyên** form đó lần hai (cùng phiên, cùng tham số; hệ thống không có trường `submit_key`).

**Thực tế:** cả hai lần đều HTTP 302 + flash “Đã ghi nhận khoản thu”. DB có **2 khoản POSTED**:

```
TT-202611-0001: 500000 POSTED
TT-202611-0002: 500000 POSTED
→ đã thu = 1.000.000 cho một lần bấm
```

**Đối chứng (cho thấy bảo vệ chỉ một nửa):** với `BANK_TRANSFER` và cùng `reference = FT-DUP-REPRO`, lần hai **bị chặn**:

> “Tham chieu "FT-DUP-REPRO" da duoc dung cho giao dich TT-202611-0003. Kiem tra lai truoc khi ghi moi” — số bản ghi = 1.

**Nguyên nhân:** `src/routes/finance.js:45-60` không có `submit_key`/`guards.once`; `payment.recordPayment` (`src/domain/payment.js:16-74`) chỉ chống trùng theo `reference` khi `method='BANK_TRANSFER'` (`payment.js:46-58`). `CASH` không có bất kỳ khóa chống lặp nào.

**KẾT LUẬN: XÁC NHẬN LỖI.** Đây là thao tác duy nhất trong nhóm thao tác ghi tiền của NFR-05 thiếu idempotency; hệ quả là báo cáo công nợ và doanh thu bị thổi phồng, và người dùng không có cách tự phát hiện.

---

## AR-04 — Đã đảo toàn bộ khoản thu nhưng vẫn bị chặn hủy đơn

**Mong đợi theo SRS:** BR-15 / NEG-19 — chỉ chặn hủy khi đơn **đã có khoản thu hiệu lực**. Sau khi đảo toàn bộ, thực thu ròng = 0 nên đơn chưa bắt đầu phải hủy được.

**Cách làm:** đơn vận tải 2.000.000 `CONFIRMED` → FIN thu **1.000.000 CASH** → FIN **đảo toàn bộ** khoản đó (`POST /app/finance/payments/:id/reverse`) → MGR hủy đơn.

**Thực tế:** HTTP 302 + flash **“Đơn đã có khoản thu hiệu lực, không thể hủy bằng quy trình chuẩn”**; đơn vẫn `CONFIRMED`. Trong khi đó thực thu ròng = **0**.

```
payments: TT-202611-0004: 1000000 REVERSED
          DT-202611-0001: 1000000 POSTED (reversal_of_id=4)
thuc thu rong (POSTED, khong phai ban dao) = 0
tong POSTED tho (kieu assertCancellable)   = 1.000.000
```

**Đối chứng:** một đơn sạch không có khoản thu → hủy **thành công** (`CANCELLED`, flash “Da huy don”). Vậy lỗi nằm ở phép cộng, không ở quyền hay route.

**Nguyên nhân:** `src/domain/order.js:264-269` — `assertCancellable` cộng `SUM(amount) WHERE status='POSTED'` và **không loại** bản ghi đảo (`reversal_of_id IS NOT NULL`). Bản ghi đảo có `status='POSTED'` và `amount` dương, nên bị tính như một khoản thu mới. So sánh: `payment.collectedOf` (`payment.js:122-127`) làm **đúng** (`AND reversal_of_id IS NULL`) — hai nơi tính cùng một khái niệm theo hai cách khác nhau.

**KẾT LUẬN: XÁC NHẬN LỖI.** Người dùng bị kẹt: không hủy được đơn, cũng không xóa được khoản đảo (BR-14 cấm sửa/xóa), nên đơn sai vĩnh viễn không thể đóng bằng quy trình chuẩn.

---

## EXTRA-1 — `pickup_at` không hợp lệ gây HTTP 500

**Mong đợi:** SRS 00 §5 quy định định dạng thời gian đầu vào; dữ liệu sai phải trả **400** kèm tên trường, không tạo yêu cầu.

**Cách làm:** khách gửi `/yeu-cau` với `pickup_at=abc` (các trường khác hợp lệ).

**Thực tế:** **HTTP 500**, không tạo yêu cầu.

**Nguyên nhân:** `src/routes/public.js:257` — `body.pickup_at ? new Date(body.pickup_at).toISOString() : ''`. `new Date('abc')` là `Invalid Date`; `.toISOString()` ném `RangeError` **trước khi** tới lớp validate. (Đã có `parseInput`/`requireInput` trong `src/lib/time.js:81-93` trả `null` thay vì ném — nhưng route công khai chưa dùng.)

**KẾT LUẬN: XÁC NHẬN LỖI.** Đây là lỗi P1-2 chưa được sửa hết: đường công khai vẫn có thể làm sập request bằng một chuỗi ngày sai.

---

## EXTRA-2 — `must_change_password` không được cưỡng bức

**Mong đợi (ADM-02):** tài khoản do ADM tạo (mật khẩu tạm) phải đổi mật khẩu trước khi dùng nghiệp vụ.

**Cách làm:** ADM tạo user `repro.tmp.xxxxxx` / `Temp@12345`, vai trò SAL → user mới có `must_change_password=1` → đăng nhập bằng mật khẩu tạm → mở `/app/sales/requests`.

**Thực tế:** tạo user 302 (flash “Đã tạo tài khoản”), `must_change=1`; đăng nhập 302 → `/app`; **`GET /app/sales/requests` = 200**. Không có bước nào buộc đổi mật khẩu.

**Nguyên nhân:** `must_change_password` chỉ được ghi (`src/routes/admin.js:77`, `admin.js:162`) và đưa vào session (`src/lib/auth.js:39`); **không middleware/route nào đọc cờ này để chặn**.

**KẾT LUẬN: XÁC NHẬN LỖI.** Mật khẩu tạm do ADM đặt có hiệu lực vĩnh viễn — trái với ý đồ của ADM-02.

---

## Những gì KHÔNG tái hiện được

**Không có.** Cả 7 ca đều cho kết quả đúng như dự đoán, với bằng chứng HTTP + DB.

Hai lưu ý trung thực để tránh kết luận sai khi sửa:

1. **AR-02 không phải "phân công là lọt".** Phân công chuyến vận tải sau khi xe đã `IN_USE` cho thuê **bị chặn đúng** ở `booking.createBooking`. Lỗ hổng nằm ở bước **chuyển trạng thái thực tế** (`markPickedUp` / `handover`) khi hai booking đã được tạo trước. Nếu chỉ test "giữ xe rồi phân công ngay" sẽ thấy hệ thống đúng và kết luận sai là không có lỗi.
2. **AR-03 không phải "mọi khoản thu đều trùng được".** `BANK_TRANSFER` có chặn theo `reference`; chỉ `CASH` (và mọi trường hợp không có reference) là không có bảo vệ. Test chỉ dùng chuyển khoản sẽ pass và bỏ sót lỗi.

---

## Hệ quả xếp hạng (đề xuất thứ tự sửa, không sửa mã ở đây)

| Ưu tiên | Mã | Vì sao |
|---|---|---|
| P0 | AR-01 | Sai số liệu tồn kho — ảnh hưởng mọi báo cáo và quyết định xuất hàng |
| P0 | AR-02 | Cùng một xe chạy hai việc — rủi ro vận hành và pháp lý thực tế |
| P1 | AR-03 | Sai lệch doanh thu/công nợ, người dùng không tự phát hiện |
| P1 | AR-04 | Đơn sai không thể đóng, kẹt quy trình |
| P1 | EXTRA-1 | Lỗi 500 trên đường công khai, dễ bị lợi dụng |
| P2 | EXTRA-2 | Kiểm soát truy cập yếu, không trực tiếp sai số liệu |

---

### Phụ lục — tệp sinh ra

| Tệp | Nội dung |
|---|---|
| `reports/repro-critical.js` | Bộ tái hiện 7 ca qua HTTP (cookie, CSRF, multipart) |
| `reports/repro-results.json` | Kết quả thô từng ca (mã, mong đợi, thực tế, bằng chứng, kết luận) |
| `reports/architecture-review.md` | Báo cáo gốc của kiến trúc sư (nguồn phát hiện) |
| `reports/flow-execution.md` | FLOW-01 — 49/49 bước E2E qua HTTP |
| `reports/traceability-matrix.md` | TRACE-01 — ma trận truy vết đầy đủ |
