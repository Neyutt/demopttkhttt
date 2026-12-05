# Hướng dẫn demo · QT-10 Dự báo nhu cầu và đặt hàng NCC (Smart ROP, duyệt PO)

- **Địa chỉ:** `http://127.0.0.1:3000` · **Mật khẩu chung:** `SieuThi@123`
- **Tài khoản:** `nvmuahang01` (Nhân viên mua hàng) · `quanly01` (Quản lý siêu thị) · `nvkho01` (Nhân viên kho)
- **Đối chiếu đặc tả:** use case 2.3.2.11 *Lập đề xuất mua hàng*, 2.3.2.12 *Phê duyệt đơn đặt hàng*, sơ đồ 3.22 / 3.23, giao diện 3.19 / 3.20.
- **Thời lượng:** luồng chính ~3 phút; mỗi nhánh phụ ~30 giây (chọn nhánh theo thời gian còn lại).

> Mã phiếu đề xuất (`DX-…`) sinh ngẫu nhiên, Run-rate tính theo hóa đơn 30 ngày gần nhất, nên đọc số trên màn hình thay vì dùng số cố định. Các số bên dưới lấy từ dữ liệu mẫu mới.

## Chuẩn bị
1. Tắt server đang chạy (nếu có), xóa `.data/store.json` để về dữ liệu mẫu sạch, rồi chạy `node server.js`.
2. Mở trình duyệt tại màn hình Đăng nhập. Nên mở thêm một cửa sổ ẩn danh để đăng nhập song song `quanly01` (cần cho nhánh khóa lạc quan).

## Luồng chính

### Bước 1 · Bảng tính điểm đặt lại (`nvmuahang01` → **Đề xuất Smart ROP**)
- Chỉ công thức trên khối **Bảng tính điểm đặt lại**: `ROP = Lead time × Run-rate + Tồn an toàn`, `Tồn mục tiêu = ROP + 7 ngày × Run-rate`.
- Cột **Tình trạng**: SKU **Dưới ROP** (vàng) mới được đề xuất; SKU **Đủ tồn** có gợi ý 0 (đúng Hình 3.19).
- Chỉ nhãn **Ước lượng** ở Run-rate của SKU chưa có dữ liệu bán (dùng Run-rate mặt hàng cùng nhóm, 2.3.2.11 dòng phụ bước 2).
- **Tồn khả dụng** đã gồm kho + kệ, trừ hàng chờ xuất hủy; **Đang về** là phần chưa nhận của PO đã duyệt.
- Probi (SP002) dưới ROP nhưng mang nhãn **Đã có PO-001 chờ duyệt** → không đề xuất trùng.

### Bước 2 · Tính & tạo đề xuất
1. Bấm **Tính & tạo đề xuất** → để trống bộ lọc → **Tính và tạo phiếu**.
2. Hộp thoại kết quả: 2 phiếu Nháp (Xà lách SP004 · DalatGAP, Bánh mì SP009 · Vinamilk gợi ý 54 = bội số quy cách 6) và bảng **Không đủ điều kiện** kèm lý do từng SKU (chưa đến ROP, đã có PO chờ duyệt…).
3. *(Nhánh phụ 2.3.2.11 bước 1)*: chọn NCC **Vinamilk** → danh sách nhóm hàng chỉ còn nhóm Vinamilk cung cấp.

### Bước 3 · Rà soát & trình
1. Dòng phiếu Vinamilk → **Rà soát & trình**. Mỗi dòng hiện căn cứ: nguồn, tồn KD, Run-rate, Lead time, ROP, gợi ý, quy cách, tối thiểu.
2. *(Ràng buộc)* Đổi 54 → 60 mà không ghi lý do → báo lỗi **Lý do điều chỉnh**. Đổi 54 → 50 → báo **phải là bội số của quy cách đóng gói 6**.
3. Trả về 54 (hoặc 60 kèm lý do), VAT 10%, phí vận chuyển 0 → **Trình phê duyệt**. Phiếu chuyển **Chờ duyệt**, Quản lý nhận thông báo.

### Bước 4 · Quản lý xét duyệt (`quanly01` → **Đơn đặt hàng PO**)
1. Dòng đơn mới (mã `DX-…`, chưa có số PO) → **Xét duyệt**. Chỉ khối đối chiếu: Lead time, công nợ hiện tại, hạn mức, tổng tiền và dòng **nằm trong hạn mức**.
2. Quyết định **Phê duyệt** → **Xác nhận**. Đơn được cấp số **PO-003**, phiếu đề xuất chuyển **Đã duyệt**, SP009 có **Đang về = 54** trên bảng ROP.
3. *(Phân quyền)* nói: người lập không tự duyệt được; NV mua hàng không có nút Xét duyệt.

### Bước 5 · Gửi PO (`nvmuahang01` → **Đơn đặt hàng PO**)
- **Xem PO** → **In / Lưu PDF** để gửi NCC → **Ghi nhận gửi**, nhập "Email đặt hàng". Đơn chuyển **Đã gửi**; kho thấy PO-003 khi **Lập phiếu nhập**.

## Nhánh phụ (chọn theo thời gian)

| Nhánh | Thao tác | Kết quả cần chỉ |
|---|---|---|
| **Trả lại** (2.3.2.12 bước 7) | `quanly01` xét duyệt một đơn → **Trả lại để chỉnh sửa**, nhập yêu cầu | Đơn và phiếu về **Bản nháp**, phiếu ghi "Bị trả lại: …"; mua hàng **Rà soát & trình** lại → vẫn cùng một đơn, không tạo đơn thứ hai |
| **Từ chối** (2.3.2.12 bước 7) | Quyết định **Từ chối**, bỏ trống lý do → lỗi; nhập lý do → **Xác nhận** | Đơn và phiếu **Bị từ chối**, không ghi hàng đang về |
| **Khóa lạc quan / Rút lại** (2.3.2.12 bước 8) | Cửa sổ 1 `quanly01` mở **Xét duyệt** đơn chờ duyệt (để nguyên). Cửa sổ 2 `nvmuahang01` → **Đề xuất Smart ROP** → **Rút lại**, nhập lý do. Quay lại cửa sổ 1 bấm **Xác nhận** | Báo lỗi *"Đơn đã được xử lý hoặc thay đổi bởi người khác (trạng thái hiện tại: Nháp). Hãy tải lại danh sách…"*; danh sách phía sau tự tải lại |
| **Vượt hạn mức** (2.3.2.11, 2.3.2.12 bước 5) | `nvmuahang01` → **Nhà cung cấp** → sửa Vinamilk, hạn mức = công nợ hiện tại + 1.000 → trình phiếu Vinamilk | Báo vượt hạn mức, phiếu giữ **Nháp**. Quản lý duyệt PO-001 cũng bị chặn, gợi ý giảm số lượng / trả lại / từ chối. *Nhớ trả hạn mức về 100.000.000 ₫.* |
| **NCC ngừng hoạt động** | Sửa NCC sang Ngừng hoạt động | SKU của NCC vào khối **Thiếu dữ liệu**; Quản lý duyệt bị chặn với lý do riêng, gợi ý **Trả lại** để đổi NCC |
| **Hủy phiếu nháp** | Phiếu Nháp → **Hủy phiếu**, nhập lý do | Phiếu **Đã hủy**; bấm **Tính & tạo đề xuất** lại thì SKU được tạo phiếu mới |
| **Lập đề xuất thủ công** | **Lập đề xuất thủ công**, nhập lý do + số lượng một SKU | Phiếu Nháp, dòng ghi nguồn "Lập thủ công: <lý do>"; cùng NCC với phiếu nháp sẵn có thì gộp và báo rõ |
| **NCC không đủ hàng** (QT-10 dòng thay thế bước 5) | Sau Bước 5: `nvkho01` nhập một phần PO-003 (ví dụ 24/54). `nvmuahang01` → PO-003 → **NCC không đủ hàng**, nhập phản hồi NCC | Bảng hiện phần sẽ đóng (30). PO **Đã đóng**, **Đang về** của SP009 về 0, kho không nhập thêm theo PO-003, Quản lý nhận thông báo; **Xem PO** ghi phần đóng và phản hồi NCC |

## Câu nói chốt
"Hệ thống thay việc đặt hàng theo cảm tính của QT-10 cũ bằng ROP tính từ tốc độ bán thực tế và Lead time; mọi điều chỉnh đều bắt buộc lý do, mọi quyết định được ghi Nhật ký kiểm toán, và hạn mức công nợ được kiểm tra cả lúc trình lẫn lúc duyệt."
