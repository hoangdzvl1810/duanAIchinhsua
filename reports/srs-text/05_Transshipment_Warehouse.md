<!-- page 1 -->

# Kho bãi trung chuyển

<!-- figure: 1 shape(s), page 1 -->

Phạm vi: Một kho, theo dõi lô và dòng hàng, nhập/xuất từng phần, tồn và thời gian lưu; không quản lý vị trí kệ. Vai trò: WHS thao tác; MGR phê duyệt điều chỉnh; SAL/DSP/FIN xem phần dữ liệu được cấp. Quy tắc: BR-10 đến BR-12, BR-15 đến BR-17 trong SRS tổng thể.

## WHS-01 Tạo lô hàng từ đơn kho

Ưu tiên: Must.

User Story: Là nhân viên kho, tôi muốn chuẩn bị hồ sơ lô để tiếp nhận hàng đúng khách và dịch vụ đã xác nhận.

Tiêu chí chấp nhận:

Mỗi đơn kho CONFIRMED có một lô; tạo lặp không phát sinh lô thứ hai.

Lô gồm khách hàng theo đơn, thời điểm nhập/xuất dự kiến, các dòng mã/tên hàng, đơn vị đếm và số lượng dự kiến; không cho tự gắn khách khác. Trước phiếu nhập đầu tiên có thể bổ sung/sửa dòng hàng. Sau phát sinh giao dịch không đổi mã/đơn vị của dòng đã được dùng; thêm dòng mới nếu là loại hàng khác. Chưa nhập thì tồn bằng 0; số lượng dự kiến không tự làm tăng tồn. Cho xem yêu cầu bảo quản/ghi chú trước khi nhận.

## WHS-02 Lập và xác nhận phiếu nhập

Ưu tiên: Must. User Story: Là nhân viên kho, tôi muốn ghi số hàng thực nhận để theo dõi hàng đang lưu tại kho. Đầu vào: Lô, dòng hàng, số lượng thực nhận, thời điểm nhận, người giao, tình trạng hàng và ghi chú/bằng chứng chênh lệch nếu có.

Tiêu chí chấp nhận:

Lập DRAFT chỉ từ đơn chưa COMPLETED/CANCELLED; ít nhất một dòng, số lượng nguyên dương đúng đơn vị của lô. Khi xác nhận, lưu POSTED và tăng tồn đúng một lần; nhập đầu tiên chuyển đơn IN_PROGRESS và lô IN_STORAGE. Cho nhận nhiều đợt và nhận khác số dự kiến nếu WHS ghi lý do chênh lệch; lưu số dự kiến và thực nhận riêng, không tự sửa phạm vi/giá chốt. Xác nhận lại cùng phiếu không tăng tồn lần nữa; dữ liệu không hợp lệ không gây cập nhật một phần. Chỉ DRAFT được sửa/hủy. Điều chỉnh phiếu POSTED theo WHS-05.

## WHS-03 Lập và xác nhận phiếu xuất từng phần

Ưu tiên: Must. User Story: Là nhân viên kho, tôi muốn giao toàn bộ hoặc một phần hàng và biết số còn lại để phục vụ trung chuyển.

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

Đầu vào: Lô, dòng hàng, số lượng xuất, thời điểm, người nhận, điểm/đơn vị nhận và đơn vận tải liên kết tùy chọn.

Tiêu chí chấp nhận:

DRAFT hiển thị tồn hiện tại, chưa trừ tồn và không giữ trước số lượng; màn hình nêu rõ tồn sẽ được kiểm tra lại khi xác nhận. Khi xác nhận, từng dòng phải còn đủ tồn tại thời điểm ghi nhận; hợp lệ thì POSTED và giảm tồn đúng số lượng. Hai phiếu cùng xuất cạnh tranh không làm tồn âm: chỉ xác nhận những giao dịch còn đủ hàng, phiếu bị từ chối vẫn DRAFT và hiển thị tồn mới. Không xuất hàng của khách/lô khác qua việc đổi mã dòng trên request; backend kiểm tra quan hệ lô–dòng–đơn. Tồn về 0 chưa tự kết thúc đơn; cho nhập đợt tiếp theo cho tới khi WHS chủ động kết thúc tại WHS

06.

## WHS-04 Tra cứu tồn và liên kết vận tải

Ưu tiên: Must.

User Story: Là nhân viên kho hoặc điều phối, tôi muốn đối chiếu hàng và chuyến liên quan để phối hợp giao nhận.

Tiêu chí chấp nhận:

Tra cứu theo mã lô, khách, thời gian nhập, trạng thái; xem tổng nhập/xuất/tồn riêng từng dòng và nhật ký chứng từ. Hiển thị ngày nhập đầu và số ngày lịch đã lưu tính tới hiện tại cho lô đang có tồn; ghi rõ đây là tuổi lô, không phải tuổi từng kiện hoặc cơ sở tự tính phí FIFO. Chỉ liên kết phiếu xuất tới đơn vận tải cùng khách hàng, chưa CANCELLED, có điểm lấy là kho. Không tự tạo đơn vận tải, tự phân xe hoặc thay trạng thái chuyến. Một phiếu xuất liên kết tối đa một đơn vận tải; một đơn vận tải có thể tham chiếu nhiều phiếu của cùng lô. WHS xác nhận xuất kho và DSP xác nhận nhận hàng bằng các bước kiểm tra độc lập. Sau khi phiếu xuất POSTED không sửa liên kết; điều chỉnh phải giữ lịch sử. Chi tiết vận tải liên quan chỉ cung cấp dữ liệu cần giao nhận, không mở quyền xem toàn bộ khách hàng cho WHS.

## WHS-05 Điều chỉnh chứng từ đã xác nhận

Ưu tiên: Must.

User Story: Là nhân viên kho, tôi muốn sửa sai bằng chứng từ điều chỉnh được duyệt để tồn đúng mà vẫn kiểm tra được lịch sử.

Giới hạn: Chỉ sửa sai số lượng trên phiếu của đơn còn IN_PROGRESS. Không chuyển hàng giữa lô/khách, đổi đơn vị hay mở lại đơn hoàn tất. Nhập thiếu hoặc xuất bổ sung thực tế được ghi bằng phiếu nhập/xuất mới, không ghi nhận dưới dạng điều chỉnh.

Tiêu chí chấp nhận:

WHS đề nghị điều chỉnh giảm một phần/toàn bộ lượng nhập đã ghi thừa hoặc hoàn lại một phần/toàn bộ lượng xuất đã ghi thừa; chọn dòng nguồn, số lượng và lý do/bằng chứng.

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

MGR chấp nhận/từ chối. Khi chấp nhận, kiểm tra lại tồn và phần còn có thể điều chỉnh của nguồn theo BR-12; không đủ điều kiện thì không POSTED. Điều chỉnh nhập làm giảm tồn; điều chỉnh xuất làm tăng tồn. Bản nguồn giữ nguyên, chứng từ điều chỉnh có mã riêng, liên kết nguồn và quyết định MGR. Cộng dồn các lần điều chỉnh không vượt lượng nguồn; duyệt lại cùng đề nghị không sinh tác động tồn thứ hai. Nhật ký tồn hiển thị cả phiếu gốc và điều chỉnh, đủ để tái tính số tồn.

## WHS-06 Kết thúc dịch vụ kho

Ưu tiên: Must.

User Story: Là nhân viên kho, tôi muốn xác nhận đã kết thúc tiếp nhận và giao hết hàng để đóng dịch vụ đúng thời điểm.

Tiêu chí chấp nhận:

Chỉ lô IN_STORAGE có mọi dòng tồn bằng 0 mới có thể kết thúc; cần xác nhận không còn đợt nhận hàng tiếp theo. Không kết thúc khi còn phiếu DRAFT, điều chỉnh chờ duyệt hoặc phụ phí PENDING; hiển thị các việc còn phải xử lý. Kết thúc làm lô/đơn COMPLETED, lưu thời điểm và người chốt; không phụ thuộc thanh toán.

Sau hoàn tất không nhập/xuất/điều chỉnh thêm; nhu cầu mới cần đơn mới. Lịch sử và chứng từ vẫn tra cứu được.

## Màn hình và báo cáo

Đơn kho chờ nhận; lô/chi tiết dòng hàng; phiếu nhập/xuất; điều chỉnh và hàng đợi duyệt; bảng tồn và lịch sử. Báo cáo không gộp số kiện với số pallet thành một tổng số lượng chung.

## Tài liệu nghiệp vụ áp dụng

Tài liệu

User Story         Cách sử dụng đúng

| N  uồn   h  m vi d ch v    lô  đơn v  kiểm đếm |  |  |
| --- | --- | --- |
| POL-WHS-001—Chính<br>á        ể | WHS-01 đến WHS | g       p  ạ        ị       ụ,,        ị,<br>nhận/xuất và đóng; không dùng đểsuy  ra tồn |
| s  ch kho trung chuy   n | 04, WHS-06 | hiện tại. |
| POL-WHS-002—Quy  định | WHS-02, WHS-03, | Nguồn tác động tồn, điều kiện điều chỉnh và<br>trườn   h     cấm  dùn   cho validation và ne  ative |
| tồn và điều chỉnh | WHS-05 | g   ợp;       g        g<br>tests. |
| SOP-WHS-001 v1.1—Quy | WHS-01 đến WHS | Nguồn workflow vận hành, vùng chờ, giao nhận |
| trình nhập, xuất và đóng lô | 06 | và đóng lô. Chỉphiên bản 1.1 ACTIVE được dùng. |
| TPL-WHS-001—Bộmẫu | WHS-02, WHS-03, | Xác định trường nhập, xuất, điều chỉnh và đóng; |
| phiếu kho | WHS-05, WHS-06 | mẫu đã điền là bằng chứng có kiểm soát quyền. |

FAQ-WHS-001 — FAQ kho trung chuyển

WHS-01 đến WHS Nguồn trợ giúp và UAT; không dùng để quy đổi

04, WHS-06	đơn vị, điều chỉnh tồn hoặc quyết định phí.

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

<!-- figure: 1 shape(s), page 3 -->

