<!-- page 1 -->

# Kinh doanh và đơn dịch vụ

<!-- figure: 1 shape(s), page 1 -->

Phạm vi: Từ nhu cầu khách hàng tới đơn đã xác nhận. Vai trò: SAL thao tác; MGR xem và chốt hủy đơn; các bộ phận khác đọc dữ liệu theo quyền. Quy tắc: BR-01 đến BR-06, BR-13, BR-15 đến BR-18 trong SRS tổng thể.

## SAL-01 Quản lý hồ sơ khách hàng

Ưu tiên: Must.

User Story: Là nhân viên kinh doanh, tôi muốn lưu hồ sơ khách hàng để các dịch vụ sử dụng nhất quán thông tin liên hệ.

Tiêu chí chấp nhận:

Tạo và cập nhật hồ sơ theo schema Customer; kiểm tra tên, người liên hệ và điện thoại bắt buộc.

Khi điện thoại/email trùng hồ sơ có sẵn, cảnh báo và cho nhân viên chọn hồ sơ hoặc xác nhận tạo riêng với lý do; không tự gộp. Khi xem khách hàng, tra cứu được các yêu cầu/đơn liên quan trong phạm vi quyền.

Ngừng hoạt động hồ sơ không xóa lịch sử; không tạo đơn mới cho hồ sơ ngừng hoạt động. Sửa thông tin khách không âm thầm thay snapshot của đơn đã chốt.

## SAL-02 Tiếp nhận và làm rõ yêu cầu

Ưu tiên: Must.

User Story: Là nhân viên kinh doanh, tôi muốn tiếp nhận nhu cầu từ website hoặc nhập thủ công để có đầu mối xử lý chung.

Tiêu chí chấp nhận:

Danh sách hiển thị mã, nguồn, loại dịch vụ, liên hệ, thời điểm, trạng thái và người phụ trách; lọc/tìm kiếm/phân trang được. Yêu cầu website giữ nguyên thông tin khách gửi ban đầu; thông tin làm rõ được lưu bổ sung với người/thời gian, không ghi đè mất nguồn gốc. Yêu cầu nhập nội bộ có các trường bắt buộc như PUB-02 và nguồn INTERNAL.

Trước khi phát hành báo giá, phải đối chiếu/gắn một khách hàng ACTIVE và hoàn thiện thông tin dịch vụ còn thiếu. Yêu cầu được chuyển trạng thái đúng mục 4.1 SRS; đóng không tiếp tục cần lý do, không làm mất hồ sơ. Khi khách mất token, SAL xác minh thủ công người liên hệ, ghi cách xác minh và lý do rồi thu hồi/cấp lại token theo NFR-03; token cũ mất hiệu lực ngay, chỉ hiển thị token mới một lần, không lưu bản rõ trong nhật ký.

## SAL-03 Phân công và lưu trao đổi

Ưu tiên: Must.

User Story: Là nhân viên kinh doanh, tôi muốn biết ai phụ trách và những gì đã trao đổi để tránh bỏ sót hoặc xử lý lặp.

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

<!-- header
Tiêu chí chấp nhận:
-->

Chỉ gán người phụ trách đang ACTIVE và có vai trò SAL; thay đổi người phụ trách có audit.

Ghi nhận liên hệ bằng điện thoại/email/gặp trực tiếp, nội dung, thời gian thực tế và việc cần tiếp theo.

Nhật ký hiển thị theo thời gian, có người tạo; không cho sửa/xóa mất dấu nội dung đã ghi, được bổ sung bản đính chính. Ghi chú nội bộ không xuất hiện ở PUB-04; danh sách lọc được yêu cầu chưa có người phụ trách.

## SAL-04 Lập và kiểm tra báo giá

Ưu tiên: Must.

User Story: Là nhân viên kinh doanh, tôi muốn lập báo giá từ nhu cầu đã rõ để khách hàng quyết định sử dụng dịch vụ.

Tiêu chí chấp nhận:

Từ yêu cầu hợp lệ, tạo DRAFT có phiên bản, khách hàng, dịch vụ, thời gian thực hiện dự kiến, ngày hết hiệu lực, điều kiện và các dòng phí. Tính dòng và tổng theo BR-03; thay đổi số lượng/đơn giá ở DRAFT cập nhật tổng, dữ liệu không hợp lệ bị từ chối ở backend. Chỉ cho phát hành khi có đủ thông tin và hạn hiệu lực chưa qua; phát hành chuyển SENT và yêu cầu sang QUOTING. Cho xem/in bản báo giá gồm mã, phiên bản, phạm vi, phí, tổng và hiệu lực. Tích hợp hệ thống gửi email không thuộc phạm vi phát hành; người dùng phải tải được bản PDF để gửi qua kênh đã được công ty phê duyệt.

## SAL-05 Quản lý phiên bản và phản hồi báo giá

Ưu tiên: Must.

User Story: Là nhân viên kinh doanh, tôi muốn lưu các lần điều chỉnh và phản hồi để xác định chính xác phương án đã chốt.

Tiêu chí chấp nhận:

Không sửa trực tiếp SENT/ACCEPTED/REJECTED/SUPERSEDED/EXPIRED; tạo DRAFT phiên bản mới có liên kết bản trước. Khi phát hành bản mới, bản SENT cũ chuyển SUPERSEDED; các phiên bản trước vẫn đọc được.

Ghi nhận phản hồi khách với kết quả, thời gian, người ghi, kênh liên hệ và nội dung hoặc tệp bằng chứng. Hệ thống từ chối chấp thuận bản cũ, bản nháp hoặc quá hiệu lực theo BR-04, kể cả gọi API trực tiếp. Sau khi đã có bản ACCEPTED và đơn, không phát hành thêm bản để thay giá chốt; phát sinh được xử lý theo SAL-08.

## SAL-06 Xác nhận báo giá và tạo đơn

Ưu tiên: Must. User Story: Là nhân viên kinh doanh, tôi muốn chuyển báo giá được khách chấp thuận thành đơn để bộ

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

<!-- header
Tiêu chí chấp nhận:
-->

phận vận hành thực hiện.

Given bản SENT còn hiệu lực và đủ bằng chứng chấp thuận, When xác nhận, Then lưu ACCEPTED và tạo đúng một đơn CONFIRMED của loại dịch vụ tương ứng, yêu cầu sang CONFIRMED. Đơn lưu mã báo giá/phiên bản và snapshot giá, phạm vi, thông tin giao dịch; có ngày đến hạn thanh toán do SAL nhập. Bản ghi vận hành được khởi tạo đúng loại: chuyến UNASSIGNED, thuê UNASSIGNED hoặc kho WAITING_RECEIPT. Chưa tự phân xe hay xác nhận nhập hàng. Gửi lại cùng thao tác hoặc hai người cùng xác nhận không sinh đơn thứ hai. Nếu không thể tạo đơn thì không để thao tác báo thành công một phần. Thông tin bắt buộc cho đơn: khách hàng ACTIVE, nội dung dịch vụ, thời gian cam kết, địa chỉ/người giao nhận hoặc thông tin thuê/kho tương ứng và tổng tiền hợp lệ.

## SAL-07 Theo dõi và cập nhật đơn

Ưu tiên: Must. User Story: Là nhân viên kinh doanh, tôi muốn xem tình hình đơn để phối hợp với khách và bộ phận thực hiện.

Tiêu chí chấp nhận:

Xem được thông tin chốt, trạng thái chung/chi tiết, phân công, mốc thực tế, tổng phải thu/đã thu/còn lại và lịch sử. SAL được sửa ghi chú liên hệ, không tự sửa trạng thái giao nhận, khoản thu hoặc giá đã chốt.

Trước khi vận hành bắt đầu, đổi lịch/xe do DSP thực hiện ở phân hệ vận hành và kiểm tra lại lịch; thay đổi phạm vi, loại dịch vụ hoặc giá chốt phải tạo yêu cầu/đơn mới sau khi xử lý đơn cũ hợp lệ. Khi hồ sơ bị người khác thay đổi, không ghi đè âm thầm; áp dụng kiểm soát xung đột ở SRS.

## SAL-08 Ghi nhận và duyệt phụ phí

Ưu tiên: Must. User Story: Là người xử lý dịch vụ, tôi muốn ghi nhận phát sinh và xin quản lý chấp nhận để tổng tiền phải thu phản ánh công việc thực tế.

Tiêu chí chấp nhận:

SAL/DSP/WHS được đề nghị phụ phí trên loại đơn mình có quyền xử lý; nhập lý do, số tiền dương và bằng chứng, trạng thái PENDING. MGR chấp nhận hoặc từ chối với ghi chú; chỉ APPROVED được cộng vào phải thu theo BR-13. FIN không sửa trực tiếp giá trị chốt. Phụ phí đã APPROVED không sửa/xóa; từ chối không ảnh hưởng số tiền. Gửi lại thao tác duyệt không cộng tiền lần hai. Không tạo thêm phụ phí sau khi đơn COMPLETED/CANCELLED; trước khi hoàn tất phải xử lý hết đề nghị PENDING. Vì vậy đơn đã thu đủ nhưng chưa hoàn tất có thể chuyển lại PARTIALLY_PAID nếu có phụ phí được chấp nhận.

## SAL-09 Hủy đơn trước thực hiện

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- page 4 -->

Ưu tiên: Must.

User Story: Là quản lý, tôi muốn hủy một đơn chưa thực hiện khi khách không tiếp tục để giải phóng nguồn lực có kiểm soát.

Tiêu chí chấp nhận:

SAL gửi đề nghị hoặc MGR mở thao tác hủy; MGR phải nhập lý do và xác nhận.

Chỉ hủy khi BR-15 thỏa mãn, không còn phụ phí PENDING/APPROVED; nếu sai điều kiện, trả lý do và giữ nguyên dữ liệu. Hủy thành công cập nhật đơn và bản ghi vận hành CANCELLED, giải phóng lịch giữ, giữ nguyên lịch sử báo giá/yêu cầu và bằng chứng. Yêu cầu gốc vẫn CONFIRMED vì đã sinh đơn; tra cứu hiển thị đơn đã hủy, không thể dùng lại yêu cầu đó để sinh đơn mới.

## Màn hình chính

Danh sách/chi tiết khách hàng; hộp yêu cầu; chi tiết và nhật ký; editor báo giá và lịch sử phiên bản; danh sách/chi tiết đơn; phụ phí; xác nhận hủy. Trên từng màn hình thể hiện rõ trạng thái hiện tại và các thao tác hợp lệ.

## Tài liệu nghiệp vụ áp dụng

Tài liệu

User Story Cách sử dụng đúng

| POL-SAL-001—Chính<br>SAL-04  SAL-05 | Nguồn quy  tắc báo giá, phiên bản và điều kiện tạo |
| --- | --- |
| ,,<br>sách báo giá và xác nhận<br>SAL-06 | đơn. Giá cụthểlấy  từbáo giá được phê duyệt, không<br>ấ |
| đơn | l  y  từví dụ. |
| POL-SAL-002—Chính        SAL-07, SAL-08, | Xác định điều kiện thay  đổi, phụphí, hủy  và giải |
| sách thay  đổi và hủy        SAL-09 | phóng nguồn lực. |
| SOP-SAL-001—Quy<br>SAL-01 đến SAL<br>trình từnhu cầu tới v  n | Nguồn workflow, vai trò và điểm bàn giao; không thay |
| ậ<br>07, SAL-09<br>hành | thếđiều kiện trong policy. |
| TPL-SAL-001—Mẫu báo      SAL-04, SAL-05, | Xác định trường tối thiểu và bản xuất; phiên bản đã |
| giá        SAL-06 | phát hành phải bất biến. |

TPL-SAL-002 — Phiếu làm rõ và đề nghị thay đổi

SAL-02, SAL-03, Xác định dữ liệu trao đổi, lý do, ảnh hưởng, bằng SAL-07, SAL-09 chứng và quyết định; không thay quyền phê duyệt.

<!-- figure: 1 shape(s), page 4 -->

<!-- figure: 1 shape(s), page 4 -->

<!-- figure: 1 shape(s), page 4 -->

<!-- figure: 1 shape(s), page 4 -->

