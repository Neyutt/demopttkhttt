# GreenMart · Quản lý siêu thị thông minh

Giao diện tiếng Việt của đồ án Nhóm 09, viết bằng HTML, CSS và JavaScript thuần. Máy chủ Node.js xử lý phiên đăng nhập, kiểm tra quyền truy cập và lưu dữ liệu trình diễn. Phạm vi nghiệp vụ dựa trên `Nhom09_QLST.docx`. Tệp SQL đính kèm được dùng để đối chiếu mô hình dữ liệu và tài khoản mẫu.

## Chạy trên máy

Yêu cầu Node.js 20 trở lên. Mở terminal tại thư mục dự án và chạy:

```powershell
node server.js
```

Chạy kiểm thử bằng `node --test` tại thư mục dự án. Kiểm thử dùng file dữ liệu tạm và không ghi vào `.data/store.json`.

Truy cập [GreenMart trên localhost](http://127.0.0.1:3000). Máy chủ tạo dữ liệu lần đầu tại `.data/store.json`. Có thể đặt `QLST_PORT` hoặc `QLST_DATA_FILE` trước khi chạy để đổi cổng hoặc tệp dữ liệu. Tác vụ Smart ROP kiểm tra từ 06:00 theo giờ Việt Nam mỗi ngày máy chủ hoạt động. Màn hình Smart ROP cũng có nút tính lại theo yêu cầu.

## Tài khoản trình diễn

Mật khẩu chung là `SieuThi@123`. Mở **Tài khoản trình diễn** ở màn hình đăng nhập để chọn và điền tự động.

| Tài khoản | Vai trò | Phạm vi nghiệp vụ chính |
| --- | --- | --- |
| `quanly01` | Quản lý siêu thị | Dashboard, giá bán, Planogram, ưu đãi, duyệt PO, xuất hủy, trả hàng, ủy nhiệm chi và xử lý khiếu nại cấp quản lý |
| `admin` | Quản trị viên | Quản lý tài khoản, cấu hình quyền chức năng và tra cứu Audit Log |
| `thungan01` | Thu ngân | POS, hóa đơn, đổi trả, mở và đóng ca |
| `nvkho01` | Nhân viên kho | Nhập theo lô, lấy hàng FEFO, kiểm kê mù, lập và thực hiện xuất hủy hoặc xuất trả |
| `nvquayke01` | Nhân viên quầy kệ | Planogram, xác nhận xếp kệ, theo dõi hạn dùng và đồng bộ PLU |
| `nvmuahang01` | Nhân viên mua hàng | Nhà cung cấp, đề xuất Smart ROP, trình và gửi đơn PO |
| `ketoan01` | Kế toán | Đối soát ca, kiểm kê, công nợ và trình ủy nhiệm chi |
| `cskh01` | Nhân viên CSKH | Hồ sơ hội viên, hạng thẻ, E-Voucher và tiếp nhận khiếu nại |

## Luồng trình diễn

Để trình diễn lặp lại được, chạy với một tệp dữ liệu mới. Máy chủ tạo dữ liệu mẫu tại tệp này và không đụng `.data/store.json`:

```powershell
$env:QLST_DATA_FILE = '.data/demo.json'; node server.js
```

Xóa `.data/demo.json` để làm lại từ đầu. Kiểm thử HTTP cho ba nghiệp vụ mua hàng, nhập kho và công nợ nằm ở `test/qt10-smart-rop-po.http.test.js`, `test/nhap-kho-theo-lo.http.test.js` và `test/qt11-cong-no-unc.http.test.js`.

| Luồng | Trình tự |
| --- | --- |
| Bán tại quầy | Đăng nhập thu ngân, mở ca nếu cần, quét `8934673100011` để thử Dynamic Markdown hoặc quét `8935049500330` để thử bán chéo. Tra hội viên `0912345678`, tính tiền và in hóa đơn. |
| Bàn giao ca | Thu ngân nhập số tiền thực đếm và giải trình nếu lệch. Kế toán mở Z-Report và xác nhận nhận bàn giao. |
| Dự báo nhu cầu và đặt hàng NCC (QT-10) | Đăng nhập `nvmuahang01`, mở **Đề xuất Smart ROP**. Bảng tính điểm đặt lại hiện tồn khả dụng, hàng đang về, Run-rate (nhãn "Ước lượng" khi chưa có dữ liệu bán), Lead time, tồn an toàn, ROP, tồn mục tiêu (ROP + 7 ngày × Run-rate), quy cách / số lượng tối thiểu và số gợi ý. SKU chưa có NCC hoạt động hoặc thiếu Lead time nằm ở khối **Thiếu dữ liệu**. ROP và Run-rate đổi theo ngày vì tính theo hóa đơn 30 ngày gần nhất, nên đọc số trên màn hình thay vì dùng số cố định. Trên dữ liệu mẫu mới, Probi (SP002) chạm ngưỡng nhưng mang nhãn "Đã có PO-001 chờ duyệt" nên không được đề xuất lại. Bấm **Tính & tạo đề xuất** (có thể lọc theo NCC hoặc nhóm hàng): hệ thống tạo hai phiếu Nháp, Xà lách SP004 (DalatGAP) và Bánh mì SP009 (Vinamilk, gợi ý 54, bội số quy cách 6), rồi gửi thông báo cho nhân viên mua hàng. Mở **Rà soát & trình**, nhập VAT và phí vận chuyển. Số lượng khác gợi ý phải có lý do. Nhập 0 để xóa dòng, cũng phải có lý do. Vượt hạn mức công nợ thì phiếu giữ ở Nháp. Đăng nhập `quanly01`, mở **Đơn đặt hàng PO** và chọn **Xét duyệt**. Nếu không còn đơn chờ duyệt, màn hình báo "Không có đơn đặt hàng chờ duyệt". **Phê duyệt** cấp số PO chính thức (PO-003 trên dữ liệu mẫu mới), chuyển phiếu đề xuất sang Đã duyệt, ghi hàng đang về và thông báo cho mua hàng. **Trả lại** (bắt buộc yêu cầu chỉnh sửa) đưa đơn và phiếu đề xuất về Nháp; mua hàng sửa rồi gửi lại trên cùng đơn. **Từ chối** (bắt buộc lý do) đưa đơn và phiếu sang Bị từ chối, không ghi hàng đang về. Đơn đã đổi bởi người khác bị từ chối thao tác (khóa lạc quan, tải lại danh sách). Sau khi duyệt, mua hàng mở **Xem PO** để in hoặc lưu PDF, gửi NCC rồi bấm **Ghi nhận gửi**. |
| Nhập kho theo lô | Đăng nhập `nvkho01`, mở **Nhập kho theo lô**, bấm **Lập phiếu nhập**. Chọn đơn PO đã gửi NCC (hiển thị số PO chính thức) hoặc nhập theo chứng từ giao hàng không có PO. Mỗi lô cần mã lô, ngày sản xuất, hạn sử dụng, vị trí kho, lượng theo chứng từ, lượng thực nhận và đơn giá. Hệ thống chặn lô quá hạn, vượt sức chứa vị trí, mã lô trùng nhưng khác thông tin, chứng từ đã ghi nhận, lượng vượt phần còn lại của PO, và phiếu làm công nợ NCC vượt hạn mức. Thực nhận khác chứng từ thì bắt buộc ghi lý do chênh lệch. Ghi nhận xong, tồn kho tăng theo lô, PO chuyển Nhập một phần hoặc Hoàn tất, công nợ NCC tăng theo tiền hàng nhập. Hàng hư hoặc quá hạn: bấm **Hàng không đạt** để lập biên bản (không tăng tồn, không ghi công nợ); nhân viên mua hàng nhận thông báo để phối hợp với NCC. |
| Theo dõi công nợ và ủy nhiệm chi (QT-11) | Đăng nhập `ketoan01`, mở **Công nợ & ủy nhiệm chi**. Sổ công nợ chia dư nợ theo tuổi nợ và hạn mức; **Xem sổ nợ** liệt kê từng phiếu nhập, số đã trả và số còn nợ. Bấm **Lập ủy nhiệm chi**, chọn NCC: chỉ hiện phiếu nhập đã đến hạn, còn dư nợ và chưa nằm trong lệnh chi chờ duyệt (trên dữ liệu mẫu: `PN-001` Vinamilk, `PN-003` DalatGAP). Có thể sửa ô thực chi để thanh toán một phần. Lệnh chi được lưu Chờ duyệt, chưa giảm nợ, và quản lý nhận thông báo. Đăng nhập `quanly01` để **Xét duyệt**. Phê duyệt thì ghi giảm dư nợ phiếu nhập và công nợ NCC đúng một lần; từ chối (bắt buộc lý do) thì công nợ giữ nguyên và kế toán nhận thông báo. Mở **Xem chứng từ** để in hoặc lưu PDF lệnh chi; lệnh chưa duyệt có cảnh báo không dùng để giao dịch ngân hàng. |
| Châm kệ và kiểm kê | Kho tạo lệnh FEFO rồi xác nhận lượng lấy. Quầy kệ xác nhận lượng thực xếp. Kế toán mở đợt kiểm kê, kho gửi số đếm và kế toán đối soát. |
| Xuất hủy và xuất trả | Kho gửi đề nghị. Quản lý xét duyệt. Kho xác nhận xuất và ghi thông tin chứng từ để cập nhật tồn. |
| Khiếu nại | CSKH lập phiếu, xử lý trực tiếp hoặc chuyển quản lý đưa phương án. CSKH cập nhật thông báo khách hàng và đóng phiếu. |
| Kiểm tra phân quyền | Thu ngân mở trực tiếp `/#finance` để xem thông báo từ chối. Mở **Tài khoản & phân quyền** bằng tài khoản quản trị để thử cấp hoặc thu hồi quyền. |

## Phạm vi tích hợp

- Thanh toán số, gửi PO và đồng bộ cân điện tử dùng dữ liệu trình diễn. Quét mã có thể dùng máy quét ở chế độ bàn phím. Giao diện kết xuất bảng giá CSV và dùng hộp thoại in của trình duyệt cho chứng từ.
- POS dùng bản chụp dữ liệu quầy để lập hóa đơn tiền mặt tạm khi mất kết nối. Khi kết nối lại, máy chủ đối soát giá, tồn và ca trước khi lưu. Giao dịch có xung đột được giữ trong danh sách chờ rà soát.
- Dữ liệu nghiệp vụ lưu ở tệp JSON cục bộ. Audit Log được thêm qua API và giao diện hỗ trợ tra cứu, xem trước/sau và xuất CSV. SQL Server, ngân hàng và thiết bị chuyên dụng cần tích hợp riêng khi triển khai thực tế.
