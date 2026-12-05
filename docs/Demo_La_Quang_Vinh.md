# Hướng dẫn thao tác demo · La Quang Vinh (Trưởng nhóm)

- **Địa chỉ hệ thống:** `http://127.0.0.1:3000`
- **Mật khẩu chung các tài khoản demo:** `SieuThi@123` (hoặc bấm **Tài khoản demo** → bấm mũi tên mở rộng để chọn nhanh vai trò).
- **Tổng thời lượng dự kiến:** ~3 phút (Mở đầu 1:00 · QT 11: 1:00 · QT 14: 1:00) + 0:30 Kết luận cuối buổi.

---

## Chuẩn bị trước khi trình bày
1. Mở sẵn terminal tại thư mục dự án và chạy `node server.js`.
2. Mở sẵn trình duyệt tại `http://127.0.0.1:3000` (đang ở màn hình Đăng nhập).
3. Nếu vừa dợt thử trước đó và muốn đưa dữ liệu về trạng thái sạch ban đầu, tắt server, xóa tệp `.data/store.json` rồi chạy lại `node server.js`.

---

## Phần 1 · Mở đầu (~1 phút)
- Đứng ở **màn hình Đăng nhập** (chưa cần đăng nhập).
- Nói ngắn gọn:
  - Giới thiệu Nhóm 9, đề tài **Hệ thống Quản lý Siêu thị Thông minh (GreenMart)**, 5 thành viên.
  - Nêu 3 điểm nghẽn của hệ thống cũ: tồn kho chỉ ghi tổng số (không sơ đồ vị trí), kiểm kê thấy trước số sổ sách nên dễ gian lận, hàng cận hạn không xếp theo FEFO.
  - Giới thiệu tổng quan: **14 quy trình** chia 3 nhóm (*Kho & Mua hàng*, *Bán hàng & CSKH*, *Quản trị & Tài chính*) và **8 vai trò RBAC**.

---

## Phần 2 · Quy trình 11: Sản phẩm, ĐVT & Cân điện tử PLU (~1 phút)

### Bước 1: Đăng nhập `quanly01`
1. Ở khung **Tài khoản demo**, bấm vào **Nguyễn Trọng Tuyển** (`quanly01` · Quản lý siêu thị) → bấm **Đăng nhập**.

### Bước 2: Xem cây danh mục & quy đổi ĐVT (`Sản phẩm & danh mục`)
1. Ở menu trái, chọn **Sản phẩm & danh mục** (`#catalog`).
2. Kéo nhẹ xuống bảng **Cây danh mục** (dưới bảng sản phẩm) để chỉ cho cô thấy cấu trúc **3 cấp** (ví dụ: *Thực phẩm khô & Đồ uống → Nước giải khát → Nước ngọt có gas*).
3. Ở bảng **Danh sách sản phẩm**, tìm dòng **Coca-Cola lon 330ml** (`SP005`):
   - Bấm nút **Đơn vị** để mở bảng quy đổi: `Lon` (hệ số 1 · 10.000 ₫), `Lốc` (hệ số 6 · 57.000 ₫), `Thùng` (hệ số 24 · 216.000 ₫) → bấm **Đóng**.
   - *(Thao tác điểm cộng nếu kịp giờ)*: Bấm **Sửa** ở dòng **Coca-Cola lon 330ml**, thử đổi hệ số của `Thùng` từ `24` sang `20` → chỉ cho cô thấy hệ thống lập tức hiện khung cảnh báo *"Sản phẩm đã có dữ liệu giao dịch..."* và bắt buộc nhập **Lý do điều chỉnh hệ số quy đổi**. Sau đó bấm **Hủy** để giữ nguyên dữ liệu mẫu cho bạn Khánh Hòa demo POS.

### Bước 3: Đồng bộ bảng giá cân điện tử (`Bảng giá & cân PLU`)
1. Ở menu trái, chọn **Bảng giá & cân PLU** (`#scales`).
2. Chỉ các mặt hàng tươi sống có mã PLU (`PLU1001` Thịt ba rọi, `PLU1002` Xà lách, `PLU2001` Bánh mì Sandwich).
3. Bấm **Đồng bộ PLU** → bấm **Đồng bộ** để thấy phiên bản bảng giá tăng lên và trạng thái chuyển sang **Hoàn tất** *(nói thêm: có thể bấm **Tải bảng giá CSV** để xuất file bảng giá).*

### Bước 4: Tiện xem luôn Tổng quan & Báo cáo (khi đang ở `quanly01`)
> Làm bước này ngay tại đây sẽ đỡ phải đăng nhập lại `quanly01` ở cuối phần của Vinh.
1. Chọn **Tổng quan** (`#dashboard`): chỉ **4 thẻ KPI** (*Doanh thu hôm nay*, *Hóa đơn hôm nay*, *Sản phẩm kinh doanh*, *Lô hàng cận hạn*), bấm thử vào một cột trên biểu đồ **Doanh thu bán hàng** hoặc đổi **7 ngày qua / 3 ngày qua**, và chỉ mục **Cần chú ý**.
2. Chọn **Báo cáo quản trị** (`#reports`): chỉ bảng **Sức bán theo SKU** (tự gắn nhãn *Bán chạy* / *Bán chậm*), **Phân khúc hội viên** và nút **Xuất báo cáo CSV**.

---

## Phần 3 · Quy trình 14: Phân quyền RBAC & Audit Log (~1 phút)

### Bước 1: Chứng minh chặn quyền trên máy chủ (`thungan01`)
1. Bấm nút **Đăng xuất** ở góc dưới bên trái.
2. Mở rộng **Tài khoản demo** → chọn **Mai Thúy Vy** (`thungan01` · Thu ngân) → bấm **Đăng nhập**.
3. Chỉ menu trái: Thu ngân không có mục tài chính/quản trị.
4. Trên thanh địa chỉ trình duyệt, sửa `#dashboard` thành `#finance` (`http://127.0.0.1:3000/#finance`) rồi nhấn **Enter** → cho cả lớp thấy màn hình **Bạn không có quyền truy cập** (*"Chức năng này chưa được cấp cho vai trò Thu ngân"*).

### Bước 2: Quản lý tài khoản, ma trận quyền & Audit Log (`admin`)
1. Bấm **Đăng xuất** ở góc dưới bên trái.
2. Mở rộng **Tài khoản demo** → chọn **Quản trị hệ thống** (`admin`) → bấm **Đăng nhập**.
3. Chọn **Tài khoản & phân quyền** (`#users`):
   - Bấm **Tạo tài khoản**: nhập Tên đăng nhập `test01`, Họ tên `Tài khoản thử nghiệm`, Vai trò `Thu ngân`, Mật khẩu `SieuThi@123` → bấm **Lưu thay đổi**.
   - Ngay trên dòng `test01` vừa tạo, bấm **Chỉnh sửa** → đổi Trạng thái sang **Ngừng hoạt động** → bấm **Lưu thay đổi** *(tuyệt đối không khóa các tài khoản demo khác như `nvmuahang01`, `nvkho01`, `nvquayke01`, `ketoan01`, `thungan01`, `cskh01`, `quanly01`)*.
   - Kéo xuống bảng **Ma trận quyền theo vai trò**, bấm **Xem quyền** ở một vai trò bất kỳ để cho thấy hệ thống tách riêng quyền xem và quyền thao tác → bấm **Đóng** (hoặc **Hủy**).
4. Chọn **Nhật ký kiểm toán** (`#audit`):
   - Chỉ 2 dòng mới nhất trên cùng (`Cập nhật tài khoản` của `test01` và `Đồng bộ PLU` của `quanly01`).
   - Bấm **Chi tiết** ở dòng **Cập nhật tài khoản** mới nhất → chỉ phần **Trước thay đổi** và **Sau thay đổi** (JSON), nhấn mạnh nhật ký chỉ được thêm (Append-only), không có nút sửa hay xóa.
5. **Đăng xuất** về màn hình đăng nhập, mời bạn **Nguyễn Trọng Tuyển** tiếp tục phần Mua hàng & Công nợ.

---

## Checklist dợt nhanh trước giờ thuyết trình
- [ ] `SP005` (Coca-Cola) mở được bảng **Đơn vị** (`1 Thùng = 24 Lon`) và hiện cảnh báo khi thử sửa hệ số.
- [ ] `#scales` bấm **Đồng bộ PLU** tăng version thành công.
- [ ] `thungan01` vào `/#finance` bị chặn đúng thông báo.
- [ ] `admin` tạo & khóa `test01` (không chạm vào 8 tài khoản chính).
- [ ] `#audit` mở được **Chi tiết** thấy JSON trước/sau thay đổi.
- [ ] Nhớ **Đăng xuất** khỏi `admin` sau khi xong để bạn Tuyển vào `nvmuahang01` nhanh.
