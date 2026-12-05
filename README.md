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

| Luồng | Trình tự |
| --- | --- |
| Bán tại quầy | Đăng nhập thu ngân, mở ca nếu cần, quét `8934673100011` để thử Dynamic Markdown hoặc quét `8935049500330` để thử bán chéo. Tra hội viên `0912345678`, tính tiền và in hóa đơn. |
| Bàn giao ca | Thu ngân nhập số tiền thực đếm và giải trình nếu lệch. Kế toán mở Z-Report và xác nhận nhận bàn giao. |
| Mua và nhập hàng | Đăng nhập `nvmuahang01`, mở **Đề xuất Smart ROP**. Với dữ liệu đang lưu trong `.data/store.json`, có sẵn ba phiếu nháp (`DX-4BAC9219` cho Thịt ba rọi, `DX-F138CCE2` cho Xà lách, `DX-5FB68A31` cho Bánh mì Sandwich). Nhấn **Rà soát & trình** trên một phiếu, nhập VAT và phí vận chuyển rồi trình duyệt. Probi (SP002) không được đề xuất mới vì đã có PO-001 chờ duyệt 80 chai. Bấm **Tính & tạo đề xuất** trên dữ liệu này sẽ không tạo phiếu mới, vì các SKU đủ điều kiện đều đã có phiếu nháp hoặc PO chờ duyệt. Khi khởi tạo dữ liệu mới, chưa có phiếu nháp nào, nên bấm **Tính & tạo đề xuất** sẽ tạo phiếu. Quản lý duyệt PO, mua hàng ghi nhận gửi và kho lập phiếu nhập theo lô từ PO. |
| Châm kệ và kiểm kê | Kho tạo lệnh FEFO rồi xác nhận lượng lấy. Quầy kệ xác nhận lượng thực xếp. Kế toán mở đợt kiểm kê, kho gửi số đếm và kế toán đối soát. |
| Xuất hủy và xuất trả | Kho gửi đề nghị. Quản lý xét duyệt. Kho xác nhận xuất và ghi thông tin chứng từ để cập nhật tồn. |
| Chi thanh toán | Kế toán chọn phiếu nhập còn dư nợ và trình ủy nhiệm chi. Quản lý duyệt để cập nhật sổ công nợ. |
| Khiếu nại | CSKH lập phiếu, xử lý trực tiếp hoặc chuyển quản lý đưa phương án. CSKH cập nhật thông báo khách hàng và đóng phiếu. |
| Kiểm tra phân quyền | Thu ngân mở trực tiếp `/#finance` để xem thông báo từ chối. Mở **Tài khoản & phân quyền** bằng tài khoản quản trị để thử cấp hoặc thu hồi quyền. |

## Phạm vi tích hợp

- Thanh toán số, gửi PO và đồng bộ cân điện tử dùng dữ liệu trình diễn. Quét mã có thể dùng máy quét ở chế độ bàn phím. Giao diện kết xuất bảng giá CSV và dùng hộp thoại in của trình duyệt cho chứng từ.
- POS dùng bản chụp dữ liệu quầy để lập hóa đơn tiền mặt tạm khi mất kết nối. Khi kết nối lại, máy chủ đối soát giá, tồn và ca trước khi lưu. Giao dịch có xung đột được giữ trong danh sách chờ rà soát.
- Dữ liệu nghiệp vụ lưu ở tệp JSON cục bộ. Audit Log được thêm qua API và giao diện hỗ trợ tra cứu, xem trước/sau và xuất CSV. SQL Server, ngân hàng và thiết bị chuyên dụng cần tích hợp riêng khi triển khai thực tế.
