# Hướng dẫn demo · QT-06 Nhập kho hàng hóa theo lô từ nhà cung cấp

- **Địa chỉ:** `http://127.0.0.1:3000` · **Mật khẩu chung:** `SieuThi@123` · **Tài khoản:** `nvkho01` (Nhân viên kho), `nvmuahang01` (xem thông báo)
- **Đối chiếu file Word:** QT-06 (mục 1), use case *Nhập kho hàng hóa theo lô*, sơ đồ hoạt động 2.12, sơ đồ tuần tự 3.12, giao diện 3.9 / 4.9, mẫu Phiếu nhập kho 1.1 (Mẫu 01-VT), ràng buộc R2 (EXP > NSX), R3 (sức chứa vị trí), Bảng 3.18 (hạn mức công nợ NCC).
- **Thời lượng:** luồng chính khoảng 2 phút 30 giây; mỗi nhánh phụ khoảng 30 giây.

> Số "trống x/y" của vị trí và số ngày HSD đọc trên màn hình; con số dưới đây lấy từ dữ liệu mẫu mới.

## Chuẩn bị
Tắt server, xóa `.data/store.json`, chạy `node server.js`, đăng nhập `nvkho01` và mở **Nhập kho theo lô**.

## Nói mở đầu (15 giây)
"Hệ thống cũ chỉ cộng một con số Tổng tồn kho, không quản lý được số lô và hạn sử dụng, nên hàng hết hạn bị bỏ quên trong kho. Hệ thống mới ghi nhận từng lô (Batch No, NSX, HSD, vị trí) và kiểm tra ràng buộc ngay khi nhập."

## Lời nói: quy tắc kiểm soát lô (nói khi mở form, form không hiện sẵn)
- "Mỗi lô bắt buộc có mã lô, ngày sản xuất và hạn sử dụng. Hạn sử dụng phải sau ngày sản xuất và sau hôm nay (R2). Hàng quá hạn hoặc hư hỏng thì không nhập mà lập biên bản Hàng không đạt."
- "Vị trí phải là kho lưu trữ đang hoạt động, và tổng tồn tại vị trí không vượt sức chứa tối đa (R3)."
- "Sản phẩm phải thuộc nhóm hàng của nhà cung cấp. Nhập theo PO thì không vượt lượng còn lại của đơn."
- "Thực nhận khác chứng từ, hoặc đơn giá khác giá PO, thì bắt buộc ghi lý do đã thống nhất với NCC."
- "Ghi nhận xong thì tồn kho tăng theo lô, PO cập nhật trạng thái và công nợ NCC tăng, không được vượt hạn mức."
- Khi mở **Hàng không đạt**: "Biên bản không tăng tồn, không ghi công nợ; nhân viên mua hàng nhận thông báo để làm việc với NCC. Phần hàng đạt của cùng chuyến vẫn nhập bằng Lập phiếu nhập với cùng số chứng từ."

## Luồng chính · Nhập theo đơn PO (sơ đồ 3.12)
1. Bấm **Lập phiếu nhập** và nói phần quy tắc kiểm soát lô (xem mục **Lời nói: quy tắc kiểm soát lô** bên dưới).
2. Ở **Đơn đặt hàng PO liên kết**, chọn **PO-002 · Unilever Việt Nam · Đã gửi**:
   - Nhà cung cấp tự chuyển sang Unilever.
   - Bảng **Đối chiếu đơn PO-002** hiện Đặt 60, Đã nhận 0, Còn lại 60, Đơn giá PO 24.000 ₫.
   - Dòng lô được điền sẵn SP008, số lượng 60, đơn giá 24.000.
3. Nhập **Số chứng từ giao hàng NCC** `GH-UL-0125`, **Mã lô** `LOT-PS-0125`, **Vị trí kho** `KHO-B02-T1`. Danh sách vị trí ghi sẵn sức chứa còn trống. Nhập **HSD** khoảng 1 năm sau.
4. **Thử ràng buộc**, các nhãn dưới dòng đổi màu ngay khi gõ:
   - Đổi **Thực nhận** thành 70: nhãn đỏ **Vượt PO: còn lại 60**, nhãn vàng **Lệch chứng từ +10 → cần lý do**. Khung tổng hợp hiện **Còn n điểm cần xử lý**.
   - Đổi **Đơn giá** thành 25.000: nhãn vàng **Đơn giá khác giá PO 24.000 → cần lý do**.
5. Trả lại **Lượng theo chứng từ** 20, **Thực nhận** 20 (NCC giao đợt đầu), **Đơn giá** 24.000. Khung tổng hợp hiện **Sẵn sàng ghi nhận**. Bấm **Xác nhận nhập kho & tăng tồn**.
6. Phiếu nhập mở ngay theo **Mẫu 01-VT** (STT, tên hàng, mã số, ĐVT, **mã lô, NSX → HSD, vị trí**, theo chứng từ, thực nhập, đơn giá, thành tiền, dòng **Cộng**). Bấm **In / Lưu PDF** nếu cần.
7. Chỉ kết quả:
   - Danh sách phiếu hiện "Theo PO-002".
   - **Tồn kho theo lô** có lô `LOT-PS-0125` 20 cái ở `KHO-B02-T1`.
   - Mở lại **Lập phiếu nhập**, chọn PO-002: Đã nhận 20, Còn lại 40, trạng thái **Nhập một phần**.

## Nhánh phụ

| Nhánh (file Word) | Thao tác | Kết quả cần chỉ |
|---|---|---|
| **Số lượng không khớp chứng từ** (use case, dòng phụ tại bước 3) | Không chọn PO, chọn **DalatGAP**, chứng từ `GH-DL-0125`, SP004, lô `LOT-XL-0125`, vị trí `KHO-B01-T1`, chứng từ 10, thực nhận 8, đơn giá 26.000 | Nhãn vàng **Lệch chứng từ -2 → cần lý do**. Ghi lý do "Thiếu 2 kg, tài xế ký xác nhận" thì nhãn chuyển xanh và ghi nhận được. Phiếu lưu cả số theo chứng từ lẫn số thực nhập |
| **Sản phẩm đúng NCC** (Bảng 3.18) | Chọn DalatGAP rồi mở danh sách sản phẩm | Chỉ còn hàng DalatGAP cung cấp (SP003, SP004), không nhập nhầm sữa Vinamilk được và công nợ không ghi sai NCC |
| **Hàng quá hạn** (R2, dòng phụ tại bước 2) | Đặt NSX lùi 1 tháng, HSD hôm qua | Nhãn đỏ **Đã hết hạn → lập biên bản "Hàng không đạt"**. Bấm xác nhận thì máy chủ chặn: *"Dòng 1 · SP004: Lô … đã hết hạn … dùng "Hàng không đạt""* |
| **Vượt sức chứa** (R3) | Thực nhận 500 tại `KHO-B01-T1` | Nhãn đỏ **KHO-B01-T1 vượt sức chứa: còn trống …/100** (dữ liệu mẫu sạch: 84/100) |
| **Hàng không đạt một phần** (sơ đồ 2.12, nhánh "Không đạt") | Bấm **Hàng không đạt**: DalatGAP, SP003, chứng từ `GH-DL-0126`, lô `LOT-THIT-HONG`, 3 kg, đầu mối NCC, tình trạng "Thịt có mùi, trả tài xế" → **Lưu biên bản**. Sau đó **Lập phiếu nhập** phần đạt **cùng chứng từ** `GH-DL-0126` | Biên bản mở ngay, không tăng tồn, không ghi công nợ. Đăng nhập `nvmuahang01` sẽ thấy thông báo. Phần đạt vẫn nhập được, danh sách hiện cả **Biên bản không đạt** và phiếu nhập |
| **Chứng từ trùng** | Lập phiếu mới với chứng từ `GH-DL-0125` đã nhập | Báo *"Chứng từ GH-DL-0125 của DalatGAP đã được nhập ở phiếu PN-…"* |
| **Phân quyền** (sơ đồ 3.12, bước 4–7) | Đăng nhập `quanly01` (xem được danh sách phiếu) và `nvmuahang01` (không có màn hình này) | Quản lý không có nút Lập phiếu nhập / Hàng không đạt; gọi thẳng API thì bị trả 403 |

## Câu nói chốt
"Mỗi lô vào kho đều có Batch No, NSX, HSD và vị trí. Mọi ràng buộc trong file Word (R2, R3, đối chiếu chứng từ và PO, hạn mức công nợ) được kiểm tra hai lớp: hiện trực quan trên form, và máy chủ chặn trong một giao dịch, lỗi thì không ghi gì. Dữ liệu lô này là đầu vào cho châm hàng FEFO và Dynamic Markdown ở các quy trình sau."
