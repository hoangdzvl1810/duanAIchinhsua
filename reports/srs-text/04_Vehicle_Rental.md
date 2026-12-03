<!-- page 1 -->

# Cho thuê xe vận tải

<!-- figure: 1 shape(s), page 1 -->

Phạm vi: Thuê xe không kèm tài xế, một xe cho một đơn, quản lý theo thời gian đặt và sử dụng thực tế. Vai trò: DSP thao tác; SAL/MGR xem; MGR duyệt phát sinh theo SAL-08. Quy tắc: BR-06 đến BR-09, BR-13, BR-15 đến BR-17 trong SRS tổng thể.

## RNT-01 Tra cứu và giữ xe

Ưu tiên: Must.

User Story: Là nhân viên điều phối, tôi muốn tìm và giữ một xe phù hợp để bảo đảm khả năng cung cấp cho đơn thuê đã xác nhận.

Tiêu chí chấp nhận:

Từ đơn thuê CONFIRMED, lọc xe theo loại, tải trọng mong muốn và khoảng bắt đầu/kết thúc.

Kết quả chỉ cho chọn xe đủ điều kiện BR-08 và không chồng cả lịch thuê lẫn lịch vận tải.

Giữ thành công tạo booking dùng chung và chuyển UNASSIGNED → RESERVED; mỗi đơn thuê chỉ gắn với một xe. Bấm lại hoặc gửi đồng thời không tạo hai booking; nếu xe vừa được giữ bởi đơn khác thì báo không còn phù hợp và cho chọn lại. Không tạo giữ xe trực tiếp từ yêu cầu website hoặc báo giá chưa chấp thuận.

## RNT-02 Đổi hoặc bỏ giữ xe

Ưu tiên: Must.

User Story: Là điều phối viên, tôi muốn đổi xe hoặc lịch trước bàn giao để đáp ứng thay đổi được thống nhất với khách.

Tiêu chí chấp nhận:

Chỉ RESERVED được đổi xe/khung giờ hoặc bỏ giữ; cần lý do và ghi chú trao đổi với khách.

Kiểm tra lại toàn bộ điều kiện lịch/xe khi đổi; cập nhật nhất quán, không mất booking cũ nếu giữ mới thất bại. Bỏ giữ đưa hồ sơ về UNASSIGNED, chưa hủy đơn; muốn hủy đơn phải theo SAL-09.

Không sửa phạm vi/giá đã chốt qua màn hình lịch; ghi phụ phí hoặc tạo đơn thay thế theo quy tắc kinh doanh khi cần. Lịch thay đổi có audit và hiển thị thống nhất ở phân hệ vận tải.

## RNT-03 Lập biên bản bàn giao xe

Ưu tiên: Must.

User Story: Là nhân viên bàn giao, tôi muốn ghi tình trạng xe và người nhận để có căn cứ khi trả xe. Đầu vào: Thời gian thực tế, tên/người đại diện nhận, số kilomet, tình trạng thân xe, nhiên liệu mô tả, danh sách phụ kiện và ít nhất một ảnh/biên bản. Không lưu bản sao giấy tờ định danh nếu hợp đồng và quy trình xác minh không yêu cầu; khi cần lưu phải áp dụng quyền và thời hạn lưu trữ đã phê duyệt.

Tiêu chí chấp nhận:

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- figure: 1 shape(s), page 1 -->

<!-- page 2 -->

Chỉ RESERVED mới bàn giao; xe phải sẵn sàng thực tế theo BR-09, tài khoản có DSP.

Nếu giao ngoài khung thời gian đã giữ, phải điều chỉnh booking hợp lệ trước; bàn giao không được âm thầm tạo chồng lịch. Dữ liệu/đính kèm hợp lệ thì chuyển HANDED_OVER và đơn IN_PROGRESS, ghi người thực hiện và người nhận. Không bàn giao cùng xe lần hai trong khi xe chưa được nhận lại; gửi lại thao tác trả kết quả đã ghi nhận.

Biên bản đã xác nhận được xem lại, không sửa/xóa; ghi chú bổ sung có tác giả và thời gian.

## RNT-04 Ghi nhận trả xe

Ưu tiên: Must.

User Story: Là nhân viên nhận xe, tôi muốn đối chiếu xe trả với lúc giao để ghi nhận chênh lệch và giải phóng xe.

Tiêu chí chấp nhận:

Chỉ HANDED_OVER mới ghi nhận trả, cần thời điểm, người trả, số kilomet, tình trạng, nhiên liệu, phụ kiện và bằng chứng theo NFR-07. Kilomet trả không nhỏ hơn kilomet giao; thời điểm trả không trước bàn giao hoặc ở tương lai.

Hợp lệ thì chuyển RETURNED và giải phóng xe tại thời điểm thực tế. Xe cần kiểm tra/sửa được đặt MAINTENANCE sau khi xử lý lịch tương lai theo TRN-01. Trả muộn hiển thị số thời gian vượt so với kết thúc booking; không tự tính tiền phạt. DSP nhập đề nghị phụ phí theo SAL-08 nếu cần. Khi đang HANDED_OVER và đã qua giờ hẹn trả, cờ quá hạn bật, xe vẫn không được giao cho công việc tiếp theo. Người điều phối có thể xử lý xung đột tương lai theo BR-09.

## RNT-05 Hoàn tất hồ sơ thuê

Ưu tiên: Must.

User Story: Là điều phối viên, tôi muốn kết thúc hồ sơ sau khi đã nhận xe và xử lý phát sinh để các bộ phận có kết quả thống nhất.

Tiêu chí chấp nhận:

Chỉ RETURNED mới chốt COMPLETED; cần đủ hai biên bản và không còn phụ phí PENDING.

Phụ phí APPROVED làm tăng khoản phải thu, REJECTED không làm tăng; thông tin quyết định xem được từ hồ sơ thuê. Hoàn tất làm đơn COMPLETED nhưng giữ nguyên số dư thanh toán thực tế; không bắt buộc PAID.

Không mở lại hồ sơ hoàn tất hoặc sửa biên bản đã chốt; phát hiện sai phải lập chứng từ bổ sung và chuyển Quản lý vận hành phê duyệt cách xử lý ngoại lệ.

## Màn hình chính

Danh sách đơn thuê; tra cứu/lịch xe dùng chung; giữ/đổi xe; hồ sơ thuê với biên bản giao/nhận; phụ phí và trạng thái thanh toán chỉ đọc. Đặt cọc, đánh giá tín dụng và hợp đồng dài hạn được quản lý theo hồ sơ thương mại riêng.

## Tài liệu nghiệp vụ áp dụng

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- figure: 1 shape(s), page 2 -->

<!-- page 3 -->

Tài liệu	User Story Cách sử dụng đúng

| POL-RNT-001—Chính<br>sách cho thuê xe | RNT-01 đến<br>RNT-05 | Nguồn điều kiện giữ, bàn giao, nhận lại, phát sinh và<br>hoàn tất; hợp đồng là nguồn giá và điều kiện thương<br>mại. |  |
| --- | --- | --- | --- |
| SOP-RNT-001—Quy<br>trình giữ, giao và nhận l<br>xe | RNT-01 đến<br>ại<br>RNT-05 | Nguồn workflow, kiểm tra trùng lịch, trạng thái và gi<br>phóng xe; dùng cho E2E-02. | ải |
| TPL-RNT-001—Biên bả<br>bàn giao và nhận lại | n      RNT-03, RNT<br>04, RNT-05 | Xác định kilomet, nhiên liệu, phụkiện, tình trạng và<br><br>bằng chứng; phần nhận lại không ghi đè phần bàn<br>giao. |  |

FAQ-RNT-001 — FAQ RNT-01 đến Nguồn trợ giúp và UAT; không thay policy hoặc tự tạo

thuê xe	RNT-05	đặt cọc/phí trả muộn.

