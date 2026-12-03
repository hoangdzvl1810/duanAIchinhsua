<!-- page 1 -->

# Quản trị và báo cáo

<!-- figure: 1 shape(s), page 1 -->

Phạm vi: Tài khoản, quyền, danh mục, audit và dashboard chung. Vai trò: ADM quản trị; MGR xem toàn công ty; các vai trò khác xem chỉ số/dữ liệu tương ứng. Tham chiếu: Mục 2, BR-16/17 và NFR trong SRS tổng thể.

## ADM-01 Đăng nhập và quản lý phiên

Ưu tiên: Must.

User Story: Là nhân viên, tôi muốn đăng nhập để truy cập các chức năng phù hợp với nhiệm vụ được giao.

Tiêu chí chấp nhận:

Tài khoản ACTIVE và mật khẩu đúng được vào cổng nội bộ; sai thông tin trả thông báo chung, không chỉ ra tài khoản có tồn tại hay không. Sau 5 lần đăng nhập sai trên cùng tài khoản trong 15 phút, tạm chặn đăng nhập tài khoản đó trong 15 phút và hiển thị hướng dẫn thử lại/liên hệ quản trị. Hết 30 phút không hoạt động thì yêu cầu đăng nhập lại; đăng xuất vô hiệu phiên theo NFR-02.

Khóa tài khoản hoặc thu hồi vai trò có hiệu lực trên yêu cầu backend tiếp theo, không chờ người dùng đăng xuất. Không đăng ký tài khoản nội bộ từ website; không dùng tài khoản mặc định có mật khẩu công khai trên bản triển khai.

## ADM-02 Quản lý tài khoản và phân quyền

Ưu tiên: Must. User Story: Là quản trị hệ thống, tôi muốn cấp và thu hồi quyền để người dùng chỉ thực hiện nghiệp vụ được giao.

Tiêu chí chấp nhận:

ADM tạo tài khoản với tên đăng nhập duy nhất, tên hiển thị, vai trò và ACTIVE/LOCKED; đặt mật khẩu ban đầu và yêu cầu đổi khi đăng nhập đầu. ADM khóa/mở, đặt lại mật khẩu và gán/thu hồi vai trò; đặt lại mật khẩu vô hiệu các phiên đang tồn tại. Không cho khóa hoặc bỏ quyền của tài khoản ADM hoạt động cuối cùng; không hard delete tài khoản đã có lịch sử. Người chỉ có ADM không tự có quyền thu tiền, xác nhận xuất hoặc sửa đơn; muốn kiêm nhiệm phải gán vai trò rõ ràng và có audit. Kiểm tra bằng API trực tiếp: SAL không POSTED phiếu kho, WHS không ghi thu, FIN không phân xe, GST không đọc API nội bộ.

## ADM-03 Quản lý danh mục dùng chung

Ưu tiên: Must. User Story: Là quản trị hệ thống, tôi muốn duy trì danh mục để các phân hệ dùng cùng cách định nghĩa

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

dịch vụ và nguồn lực.

Phạm vi: Ba loại dịch vụ cố định; loại xe, đơn vị đếm hàng và thông tin kho/liên hệ. Hồ sơ từng xe/tài xế do DSP quản lý tại TRN-01. Không bắt buộc giao diện cấu hình mọi quy tắc hoặc workflow.

Tiêu chí chấp nhận:

Thêm/sửa/ngừng dùng loại xe và đơn vị; mã duy nhất, tên không rỗng.

Danh mục ngừng dùng không được chọn mới nhưng hồ sơ lịch sử vẫn hiển thị tên/snapshot đúng.

Không đổi ý nghĩa đơn vị của dòng hàng đã giao dịch bằng cách sửa tên/mã danh mục; cần mã mới cho ý nghĩa mới. Không vô hiệu loại dịch vụ để né yêu cầu Must; cả ba dịch vụ phải được cấu hình và sẵn sàng trong môi trường UAT. Mọi thay đổi có quyền và audit; nội dung website được quản lý tại PUB-05.

## ADM-04 Tra cứu lịch sử thao tác

Ưu tiên: Must. User Story: Là quản lý, tôi muốn biết ai thay đổi hồ sơ và vì sao để kiểm tra sự cố hoặc đối chiếu nghiệp vụ.

Tiêu chí chấp nhận:

Lọc theo loại/mã đối tượng, người thực hiện, hành động và khoảng thời gian; xem các trường trước/sau cần thiết theo BR-17. Các thao tác xác nhận báo giá/tạo đơn, phân lịch, giao nhận, nhập/xuất/điều chỉnh, thu/đảo, hủy đơn và đổi quyền đều có bản ghi. Không có UI/API cho người dùng sửa/xóa audit; người không có quyền không đọc được toàn bộ audit. Audit không chứa secret, token tra cứu, mật khẩu hoặc toàn bộ tệp cá nhân. Nội dung thay đổi đã được làm sạch không được thực thi như HTML/script. Có thể từ lịch sử mở đối tượng nguồn nếu còn quyền xem; log kỹ thuật và audit nghiệp vụ được phân biệt rõ.

## ADM-05 Xem dashboard vận hành và tài chính cơ bản

Ưu tiên: Must. User Story: Là quản lý, tôi muốn có tổng quan các việc đang diễn ra để ưu tiên xử lý.

Chỉ số: Yêu cầu NEW/chưa phân công; đơn theo dịch vụ/trạng thái; chuyến/đơn thuê đang thực hiện và quá hạn; xe đang sử dụng/bảo dưỡng; lô đang còn hàng; tổng còn phải thu và số đơn quá hạn thanh toán.

Tiêu chí chấp nhận:

MGR xem toàn bộ; dashboard vai trò khác chỉ có chỉ số và chi tiết trong phạm vi quyền, không lộ tổng tài chính qua API không được cấp. Chỉ số tồn công việc/xe/lô/số dư là snapshot tại thời điểm xem, ghi thời gian cập nhật; không bị giới hạn theo ngày tạo đơn một cách ngầm định. Bộ lọc khoảng ngày cho chỉ số phát sinh dùng thời điểm được ghi rõ: yêu cầu mới theo ngày tạo, đơn mới theo ngày xác nhận, đơn hoàn tất theo ngày hoàn tất, thu tiền theo thời điểm thu/đảo.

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

Chọn hết ngày kết thúc theo múi giờ hệ thống. Chọn một chỉ số mở danh sách chi tiết cùng điều kiện; số trên dashboard khớp danh sách, không đếm một đơn hai lần do có nhiều dòng phí/giao dịch. Nếu hiển thị giá trị đơn đã hoàn tất, ghi đúng tên chỉ số; không gọi đó là lợi nhuận hoặc doanh thu kế toán. Không cộng tồn có đơn vị khác nhau.

## ADM-06 Xuất danh sách báo cáo

Ưu tiên: Should. User Story: Là quản lý hoặc nhân viên được cấp quyền, tôi muốn xuất danh sách để đối chiếu ngoài hệ thống.

Tiêu chí chấp nhận:

Xuất CSV danh sách đơn, lịch xe, tồn hoặc công nợ trong đúng quyền và bộ lọc hiện tại; ghi loại báo cáo, điều kiện và thời điểm xuất trong tên/nội dung phù hợp. Cột mã, trạng thái, ngày, đơn vị, số tiền rõ nghĩa; tổng đối chiếu đúng danh sách nguồn, không chỉ xuất trang đang mở nếu lựa chọn là toàn bộ kết quả. Không xuất token, mật khẩu, trường nội bộ ngoài quyền; làm an toàn trường văn bản bắt đầu bằng ký tự có thể bị phần mềm bảng tính coi là công thức. Lỗi xuất không làm thay đổi nghiệp vụ; thao tác xuất có audit.

## Tài liệu nghiệp vụ áp dụng

Tài liệu	User Story /NFR	Cách sử dụng đúng

| POL-ADM-001—Quy<br>ADM-01  ADM-02  NFR | Nguồn quy  tắc tài khoản, phiên, khóa đăng |
| --- | --- |
| ,,<br>định tài khoản và an<br>01  NFR-02  NFR-07 | nhập, tệp và thay  đổi quyền; dùng cho security |
| ,,<br>toàn | tests. |
| POL-ADM-002—Quy<br>ADM-05, ADM-06, PAY<br>đ nh chỉsốvà đối | Nguồn định nghĩa snapshot, phát sinh, hoàn tất, |
| ị<br>04, BR-06, BR-10, BR-13<br>chiếu | thu, còn phải thu, lô còn hàng và xe đang dùng. |
| SOP-ADM-001 v1.1—<br>ADM-04  NFR-08  NFR | Nguồn phân loại sựcố, bằng chứng, sao lưu và |
| Quy  trình sựcốvà<br>,,<br>09  NFR-11 | kiểm thửkhôi phục. Chỉphiên bản 1.1 ACTIVE |
| ,<br>khôi phục | được dùng. |

TPL-ADM-001 —	Xác định dữ liệu sự cố, bước tái hiện, bản sao,

ADM-04, NFR-08, NFR

Phiếu sự cố và kiểm	kết quả đối chiếu và quyết định đóng; không ghi

09, NFR-11

tra khôi phục	secret/token.

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

