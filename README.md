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
| `quanly01` | Quản lý siêu thị | Dashboard, giá bán, Planogram, ưu đãi, duyệt điều chỉnh tồn sau kiểm kê, PO, xuất hủy, trả hàng, ủy nhiệm chi và xử lý khiếu nại cấp quản lý |
| `admin` | Quản trị viên | Quản lý tài khoản, cấu hình quyền chức năng và tra cứu Audit Log |
| `thungan01` | Thu ngân | POS, hóa đơn, đổi trả, mở và đóng ca |
| `nvkho01` | Nhân viên kho | Nhập theo lô, lấy hàng FEFO, kiểm kê mù, lập và thực hiện xuất hủy hoặc xuất trả |
| `nvquayke01` | Nhân viên quầy kệ | Planogram, xác nhận xếp kệ, theo dõi hạn dùng và đồng bộ PLU |
| `nvmuahang01` | Nhân viên mua hàng | Nhà cung cấp, đề xuất Smart ROP, trình và gửi đơn PO |
| `ketoan01` | Kế toán | Đối soát ca, mở đợt và đối soát kiểm kê, công nợ và trình ủy nhiệm chi |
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
| Dự báo nhu cầu và đặt hàng NCC (QT-10) | Đăng nhập `nvmuahang01`, mở **Đề xuất Smart ROP**. Bảng tính điểm đặt lại hiện tồn khả dụng, hàng đang về, Run-rate (nhãn "Ước lượng" khi chưa có dữ liệu bán), Lead time, tồn an toàn, ROP, tồn mục tiêu (ROP + 7 ngày × Run-rate), quy cách / số lượng tối thiểu và số gợi ý. SKU chưa có NCC hoạt động hoặc thiếu Lead time nằm ở khối **Thiếu dữ liệu**. ROP và Run-rate đổi theo ngày vì tính theo hóa đơn 30 ngày gần nhất, nên đọc số trên màn hình thay vì dùng số cố định. Trên dữ liệu mẫu mới, Probi (SP002) chạm ngưỡng nhưng mang nhãn "Đã có PO-001 chờ duyệt" nên không được đề xuất lại. Cột **Tình trạng** ghi "Dưới ROP" hoặc "Đủ tồn"; SKU đủ tồn có gợi ý 0 và không được đề xuất. Số gợi ý luôn là bội số quy cách và không thấp hơn số lượng tối thiểu (ví dụ quy cách 6, tối thiểu 100 → 102). Bấm **Tính & tạo đề xuất** (có thể lọc theo NCC hoặc nhóm hàng): hệ thống tạo hai phiếu Nháp, Xà lách SP004 (DalatGAP) và Bánh mì SP009 (Vinamilk, gợi ý 54, bội số quy cách 6), rồi gửi thông báo cho nhân viên mua hàng. Mở **Rà soát & trình**, nhập VAT và phí vận chuyển. Số lượng khác gợi ý phải có lý do. Nhập 0 để xóa dòng, cũng phải có lý do. Vượt hạn mức công nợ thì phiếu giữ ở Nháp. Đăng nhập `quanly01`, mở **Đơn đặt hàng PO** và chọn **Xét duyệt**. Nếu không còn đơn chờ duyệt, màn hình báo "Không có đơn đặt hàng chờ duyệt". **Phê duyệt** cấp số PO chính thức (PO-003 trên dữ liệu mẫu mới), chuyển phiếu đề xuất sang Đã duyệt, ghi hàng đang về và thông báo cho mua hàng. **Trả lại** (bắt buộc yêu cầu chỉnh sửa) đưa đơn và phiếu đề xuất về Nháp; mua hàng sửa rồi gửi lại trên cùng đơn. **Từ chối** (bắt buộc lý do) đưa đơn và phiếu sang Bị từ chối, không ghi hàng đang về. Đơn đã đổi bởi người khác bị từ chối thao tác (khóa lạc quan, tải lại danh sách). Sau khi duyệt, mua hàng mở **Xem PO** để in hoặc lưu PDF, gửi NCC rồi bấm **Ghi nhận gửi**. Nhánh phụ: **Hủy phiếu** (phiếu Nháp, bắt buộc lý do) chuyển phiếu sang Đã hủy và SKU được Smart ROP xét lại; **Rút lại** (phiếu Chờ duyệt, bắt buộc lý do) đưa đơn về Nháp và báo Quản lý, nếu Quản lý đang mở hộp thoại duyệt thì bị chặn với thông báo trạng thái hiện tại và danh sách tự tải lại; NCC báo không đủ hàng thì mua hàng bấm **NCC không đủ hàng** trên PO đã duyệt / đã gửi / nhập một phần, nhập phản hồi NCC: phần chưa giao được đóng (PO Đã đóng), không còn tính là hàng đang về, kho không nhập thêm theo PO đó và Quản lý được thông báo. |
| Nhập kho theo lô (QT-06) | Đăng nhập `nvkho01`, mở **Nhập kho theo lô**, bấm **Lập phiếu nhập**. Chọn nhà cung cấp (danh sách sản phẩm chỉ còn nhóm hàng NCC đó cung cấp) hoặc chọn đơn PO đã gửi NCC: hệ thống tự chọn NCC, hiện bảng đối chiếu Đặt / Đã nhận / Còn lại và tạo sẵn một dòng lô cho mỗi mặt hàng còn lại theo PO. Mỗi dòng lô cần mã lô, NSX, HSD, vị trí kho, lượng theo chứng từ, thực nhận và đơn giá; dưới mỗi dòng có nhãn kiểm tra cập nhật ngay khi gõ (đỏ: sẽ bị chặn, vàng: cần lý do, xanh: hợp lệ) cho HSD còn bao nhiêu ngày, sức chứa vị trí sau nhập, lệch chứng từ, lượng còn lại và đơn giá PO; khung tổng hợp cuối form đếm số dòng, tổng thực nhận, tổng tiền và số điểm còn phải xử lý. Máy chủ chặn và báo đúng dòng: lô hết hạn (hướng sang biên bản), EXP ≤ NSX, NSX sau hôm nay, vị trí quầy kệ / ngừng hoạt động / vượt sức chứa (kèm số còn trống), sản phẩm ngoài nhóm hàng NCC, sản phẩm không có trong PO, vượt lượng còn lại của PO, mã lô trùng nhưng khác thông tin, chứng từ đã nhập, hạn thanh toán trước ngày nhập, công nợ vượt hạn mức. Thực nhận khác chứng từ hoặc đơn giá khác giá PO bắt buộc lý do. Ghi nhận xong mở ngay phiếu nhập theo Mẫu 01-VT (STT, tên hàng, mã số, ĐVT, mã lô, NSX → HSD, vị trí, theo chứng từ, thực nhập, đơn giá, thành tiền, dòng Cộng) để in / lưu PDF; tồn kho tăng theo lô, PO chuyển Nhập một phần hoặc Hoàn tất, công nợ NCC tăng. Hàng hư hoặc quá hạn: bấm **Hàng không đạt** để lập biên bản (không tăng tồn, không ghi công nợ, nhân viên mua hàng được thông báo); phần hàng đạt của cùng chuyến vẫn nhập với cùng số chứng từ. |
| Theo dõi công nợ và ủy nhiệm chi (QT-11) | Đăng nhập `ketoan01`, mở **Công nợ & ủy nhiệm chi**. Sổ công nợ chia dư nợ theo tuổi nợ (chưa đến hạn, đến hạn, quá hạn 1–30 / 31–60 / 61–90 / > 90) kèm hạn mức; **Xem sổ nợ** liệt kê từng phiếu nhập, đã trả, còn nợ và lệnh chi liên quan. Bấm **Lập UNC** trên dòng NCC (hoặc **Lập ủy nhiệm chi**): thụ hưởng và số tài khoản lấy từ hồ sơ NCC; mỗi phiếu còn dư nợ có nhãn kiểm tra cập nhật khi gõ (chưa đến hạn, đã nằm trong lệnh chi khác, vượt dư nợ, thanh toán một phần, tất toán); nội dung chuyển khoản tự điền; khung tổng hợp hiện công nợ hiện tại, số tiền lập lệnh và công nợ dự kiến sau duyệt. Máy chủ chặn: phiếu chưa đến hạn, trùng lệnh chờ duyệt (đúng câu đặc tả), số tiền ngoài khoảng 1 ₫ – dư nợ, tổng vượt công nợ (R9), NCC chưa có tài khoản. Lệnh lưu Chờ duyệt, chưa giảm nợ. `quanly01` **Xét duyệt** với bảng đối soát công nợ trước/sau: phê duyệt ghi giảm đúng một lần (duyệt trùng bị chặn 409); từ chối bắt buộc lý do, công nợ giữ nguyên, kế toán **Trình lại** thành lệnh mới liên kết lệnh cũ. Lệnh đã duyệt: **Xem chứng từ** in mẫu Ủy nhiệm chi (số tiền bằng chữ) rồi **Chuyển khoản** (thành công: nhập mã giao dịch; không thành công: ghi lý do, chuyển lại) và **NCC xác nhận** (có: lệnh chuyển Đã thanh toán; chưa: ghi nội dung đối soát với ngân hàng), đúng các nút quyết định của sơ đồ 2.22. Hàng xuất trả NCC (chỉ trả đúng NCC đã giao lô) khi kho xác nhận bàn giao được cấn trừ vào dư nợ phiếu nhập và công nợ NCC, Kế toán nhận thông báo. Kịch bản demo: `docs/Demo_QT11_Cong_no_UNC.md`. |
| Châm kệ và kiểm kê | Kho tạo lệnh FEFO rồi xác nhận lượng lấy. Quầy kệ xác nhận lượng thực xếp. Kế toán mở đợt kiểm kê theo vị trí. Kho gửi số thực đếm. Kế toán yêu cầu đếm lại hoặc ghi giải trình và chọn **Gửi quản lý duyệt**. `quanly01` mở **Kiểm kê kho mù**, chọn phiếu **Chờ quản lý duyệt** và bấm **Duyệt điều chỉnh**. Khi duyệt, hệ thống cập nhật tồn, ghi Audit Log và đánh dấu phiếu **Hoàn tất**. |
| Xuất hủy và xuất trả | Kho gửi đề nghị. Quản lý xét duyệt. Kho xác nhận xuất và ghi thông tin chứng từ để cập nhật tồn. |
| Khiếu nại | CSKH lập phiếu, xử lý trực tiếp hoặc chuyển quản lý đưa phương án. CSKH cập nhật thông báo khách hàng và đóng phiếu. |
| Kiểm tra phân quyền | Thu ngân mở trực tiếp `/#finance` để xem thông báo từ chối. Mở **Tài khoản & phân quyền** bằng tài khoản quản trị để thử cấp hoặc thu hồi quyền. |

## Phạm vi tích hợp

- Thanh toán số, gửi PO và đồng bộ cân điện tử dùng dữ liệu trình diễn. Quét mã có thể dùng máy quét ở chế độ bàn phím. Giao diện kết xuất bảng giá CSV và dùng hộp thoại in của trình duyệt cho chứng từ.
- POS dùng bản chụp dữ liệu quầy để lập hóa đơn tiền mặt tạm khi mất kết nối. Khi kết nối lại, máy chủ đối soát giá, tồn và ca trước khi lưu. Giao dịch có xung đột được giữ trong danh sách chờ rà soát.
- Dữ liệu nghiệp vụ lưu ở tệp JSON cục bộ. Audit Log được thêm qua API và giao diện hỗ trợ tra cứu, xem trước/sau và xuất CSV. SQL Server, ngân hàng và thiết bị chuyên dụng cần tích hợp riêng khi triển khai thực tế.
