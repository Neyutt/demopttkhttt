# Hướng dẫn demo · QT-11 Theo dõi công nợ và thanh toán cho nhà cung cấp (Ủy nhiệm chi)

- **Địa chỉ:** `http://127.0.0.1:3000` · **Mật khẩu chung:** `SieuThi@123`
- **Tác nhân (đúng use case):** Kế toán `ketoan01`, Quản lý siêu thị `quanly01`. Phụ: `nvkho01` (hàng trả NCC).
- **Bám theo file Word:**
  - Use case *Theo dõi công nợ & Ủy nhiệm chi*: dòng sự kiện chính bước 1–10 và 3 dòng sự kiện phụ.
  - Sơ đồ hoạt động **Hình 2.22**: các nút "Chứng từ hợp lệ?", "Chuyển khoản thành công?", "NCC đã nhận tiền và xác nhận?".
  - Sơ đồ tuần tự **Hình 3.33**, giao diện **Hình 3.30 / 4.19**, **Bảng 3.24** UyNhiemChi, ràng buộc **R9**, mục **4.3.14** (xuất trả NCC cấn trừ công nợ).
- **Thời lượng:** luồng chính khoảng 3 phút; mỗi nhánh khoảng 30 giây.

> Mã lệnh chi `UNC-…` sinh ngẫu nhiên. Số liệu lấy từ dữ liệu mẫu mới:
> - PN-001 Vinamilk: 18.500.000 ₫, quá hạn 3 ngày.
> - PN-002 Coca-Cola: 12.000.000 ₫, còn 5 ngày mới đến hạn.
> - PN-003 DalatGAP: 5.400.000 ₫, quá hạn 32 ngày.
> - PN-004 Unilever: còn 10 ngày mới đến hạn.

## Chuẩn bị
Tắt server, xóa `.data/store.json`, chạy `node server.js`. Mở thêm một cửa sổ ẩn danh để đăng nhập song song `quanly01`.

## Nói mở đầu (theo QT-11 hiện tại trong Word)
"Hiện nay kế toán nhập công nợ vào file Excel riêng, định kỳ lọc khoản sắp đến hạn, viết tay ủy nhiệm chi giấy mang sang Quản lý ký bút mực, rồi ra ngân hàng chuyển khoản. Excel rời rạc nên dễ trễ hạn hoặc thanh toán nhầm số liệu giữa các đợt. Hệ thống mới lấy công nợ thẳng từ phiếu nhập kho, lập ủy nhiệm chi điện tử và trình duyệt trực tuyến."

## Lời nói: quy tắc quản lý công nợ & Ủy nhiệm chi (Hình 3.30; nói khi mở form Lập UNC, form không hiện sẵn)
- "Khi lập ủy nhiệm chi, số tiền chi không được vượt công nợ hiện tại của nhà cung cấp (R9)."
- "Sau khi phê duyệt chi, hệ thống giảm công nợ hiện tại của nhà cung cấp và ghi Audit Log."
- "Chỉ chọn được hóa đơn nhập kho đã đến hạn và còn dư nợ (bước 4). Hóa đơn đang nằm trong lệnh chi khác chờ duyệt thì bị cảnh báo 'Hóa đơn đã tồn tại trong lệnh chi khác, không thể chọn trùng'."
- "Số tiền thực chi mỗi phiếu từ 1 đồng đến dư nợ còn lại. Chi ít hơn là thanh toán một phần, phần dư tiếp tục được theo dõi (bước 5)."
- "Tên đơn vị thụ hưởng và số tài khoản lấy từ hồ sơ nhà cung cấp (bước 5)."
- "Lệnh chi lưu ở trạng thái Chờ duyệt, chưa giảm công nợ; người lập không được tự phê duyệt (bước 7)."

## Dòng sự kiện chính (use case, bước 1–10)

| Bước (Word) | Thao tác trên hệ thống | Chỉ cho người xem |
|---|---|---|
| **1.** Kế toán chọn "Theo dõi công nợ nhà cung cấp" | `ketoan01` → menu **Công nợ & ủy nhiệm chi** | Màn hình giống Hình 4.19: 3 chỉ số Tổng công nợ phải trả, Công nợ quá hạn, Lệnh chi chờ duyệt |
| **2.** Bảng tổng hợp công nợ theo tuổi nợ (đến hạn, quá hạn 30/60/90 ngày) và hạn mức | Bảng **Sổ công nợ nhà cung cấp** | Các cột Phải trả, Hạn mức, Chưa đến hạn, Đến hạn, Quá hạn 1–30 / 31–60 / 61–90 / > 90. Vinamilk có 18.500.000 ở cột Quá hạn 1–30 |
| **3.** Chọn một NCC; hệ thống kết xuất sổ công nợ (phiếu nhập, đã trả, còn nợ) | Dòng Vinamilk → **Xem sổ nợ** | PN-001: hạn thanh toán, tuổi nợ "Quá hạn 3 ngày", giá trị, đã trả 0, còn nợ 18.500.000 |
| **4.** Tích chọn hóa đơn đã đến hạn, nhấn "Lập ủy nhiệm chi" | Dòng Vinamilk → **Lập UNC** → tích **PN-001** | Nói phần **quy tắc quản lý công nợ & Ủy nhiệm chi** (mục Lời nói bên dưới). Chỉ phiếu đến hạn mới chọn được |
| **5.** Hệ thống tạo biểu mẫu UNC: tên đơn vị thụ hưởng, số tài khoản (từ hồ sơ NCC), tổng tiền, nội dung chuyển khoản | Form tự điền | Đơn vị thụ hưởng, số tài khoản, ngày lập lệnh, trạng thái UNC. Ô **Số tiền thực chi** điền sẵn 18.500.000. **Nội dung chuyển khoản** tự điền "Thanh toán công nợ theo phiếu nhập PN-001 - Vinamilk". Khung **Đối chiếu công nợ & phê duyệt chi** hiện Hạn mức công nợ, Công nợ hiện tại, Số tiền lập lệnh UNC, **Công nợ dự kiến sau chi** (Hình 3.30) |
| **6.** Kiểm tra số tiền, số tài khoản, bấm "Trình phê duyệt lệnh chi" | Bấm **Trình phê duyệt lệnh chi** | Nhãn xanh "Sẵn sàng trình phê duyệt lệnh chi" trước khi bấm |
| **7.** Lưu lệnh chi "Chờ duyệt", gửi thông báo cho Quản lý | Danh sách UNC (cột Mã UNC, Nhà cung cấp, Ngày lập lệnh, Số tiền chi, Trạng thái, như Hình 3.30) | Trạng thái **Chờ duyệt**; công nợ Vinamilk **chưa giảm**; Kế toán không có nút Xét duyệt |
| **8.** Quản lý kiểm tra thông tin đối soát, nhấn "Phê duyệt" | `quanly01` (chuông: "Lệnh chi UNC-… chờ duyệt") → **Xét duyệt** | Thụ hưởng, số tài khoản, bảng từng phiếu (dư nợ hiện tại, số tiền chi), khung **Đối chiếu công nợ & phê duyệt chi**. Chọn **Phê duyệt** → **Xác nhận** |
| **9.** Trạng thái "Đã duyệt", tự động ghi giảm công nợ NCC, xuất file lệnh chi / phiếu in | Danh sách và sổ công nợ | Lệnh **Đã duyệt**; công nợ Vinamilk và dư nợ PN-001 giảm đúng một lần; Nhật ký kiểm toán ghi "Xét duyệt ủy nhiệm chi"; Kế toán được thông báo |
| **10.** Kế toán tải file chứng từ để giao dịch ngân hàng hoặc lưu vết vào sổ quỹ | `ketoan01` → **Xem chứng từ** → **In / Lưu PDF**; sau đó **Chuyển khoản** → "Có", nhập mã giao dịch | Mẫu Ủy nhiệm chi có số tiền bằng số và **bằng chữ**, đơn vị trả tiền / thụ hưởng, người lập, người duyệt. Lệnh hiện **Đã chuyển khoản · chờ NCC xác nhận · Mã GD …** |

**Kết thúc theo Hình 2.22:** bấm **NCC xác nhận** → "Có", nhập "Email Vinamilk xác nhận đã thu đủ". Lệnh chuyển **Đã thanh toán**, chứng từ ngân hàng được lưu vào chi tiết lệnh.

## Dòng sự kiện phụ (đúng tên trong use case)

| Dòng sự kiện phụ | Thao tác | Kết quả cần chỉ |
|---|---|---|
| **Quản lý từ chối phê duyệt lệnh chi** (rẽ nhánh từ bước 8) | `quanly01` → **Xét duyệt** → **Từ chối**. Bỏ trống lý do thì bị báo lỗi; nhập "Dời kỳ thanh toán" → **Xác nhận** | Lệnh **Bị từ chối**. Công nợ **giữ nguyên như ban đầu**. Kế toán nhận thông báo "…bị từ chối: Dời kỳ thanh toán. Rà soát chứng từ rồi trình lại." |
| **Cảnh báo quá hạn mức công nợ hoặc trùng lặp hóa đơn thanh toán** (rẽ nhánh từ bước 4) | Khi lệnh PN-001 đang chờ duyệt, mở lại **Lập UNC** Vinamilk | PN-001 hiện đúng câu *"Hóa đơn đã tồn tại trong lệnh chi khác, không thể chọn trùng"*. Cố tích và trình thì máy chủ chặn với cùng câu. Kế toán bỏ chọn rồi tiếp tục từ bước 5. NCC nào có công nợ vượt hạn mức thì sổ công nợ và form có cảnh báo **Vượt hạn mức** |
| **Thanh toán một phần giá trị hóa đơn** (rẽ nhánh từ bước 5) | Sửa ô **Số tiền thực chi** PN-001 thành 10.000.000 | Nhãn **Thanh toán một phần · còn nợ 8.500.000 ₫**. Sau khi duyệt, sổ nợ PN-001 còn 8.500.000 ₫ và được lập UNC đợt 2 cho phần còn lại |

## Các nút quyết định trong sơ đồ hoạt động 2.22

| Nút quyết định | Thao tác | Kết quả cần chỉ |
|---|---|---|
| **"Chứng từ hợp lệ?" → Không** → "Rà soát, bổ sung / điều chỉnh chứng từ" → trình lại | Sau khi bị từ chối: `ketoan01` → **Trình lại** | Form điền sẵn phiếu, số tiền, nội dung và hiện lý do của Quản lý. Sửa rồi trình. Lệnh mới ghi "Trình lại thay UNC-…", lệnh cũ ghi "Đã trình lại thành UNC-…". Mỗi lệnh bị từ chối chỉ trình lại được một lần |
| **"Chuyển khoản thành công?" → Không** → "Kiểm tra lại thông tin thụ hưởng và thực hiện lại lệnh giao dịch" | Lệnh đã duyệt → **Chuyển khoản** → "Không", lý do "Sai số tài khoản" | Lệnh vẫn **Đã duyệt**, danh sách ghi "Chuyển khoản lỗi 1 lần". Bấm **Chuyển khoản** lần nữa thì hộp thoại nhắc lần lỗi trước; chọn "Có" và nhập mã giao dịch |
| **"NCC đã nhận tiền và xác nhận?" → Không** → "Liên hệ ngân hàng lấy UNC / sao kê có mộc để đối soát với NCC" | **NCC xác nhận** → "Không", nhập "Đã lấy sao kê có mộc gửi Vinamilk" | Danh sách ghi "Đang đối soát với NCC", lệnh chưa sang Đã thanh toán. Khi NCC xác nhận: **NCC xác nhận** → "Có" thì lệnh chuyển **Đã thanh toán** |

## Ràng buộc dữ liệu (Bảng 3.24, R9, mục 4.3.14)

| Ràng buộc | Thao tác | Kết quả |
|---|---|---|
| Chỉ hóa đơn **đã đến hạn** (bước 4) | Dòng Coca-Cola → **Lập UNC**, tích PN-002 | Nhãn "Chưa đến hạn thanh toán (còn 5 ngày)". Bấm trình thì máy chủ báo *"Phiếu nhập PN-002 chưa đến hạn thanh toán (hạn …)"* |
| **soTienChi > 0** và không vượt dư nợ phiếu | Nhập 18.500.001 cho PN-001 | Nhãn đỏ "Vượt dư nợ còn lại 18.500.000 ₫"; máy chủ báo *"Số tiền chi của PN-001 phải từ 1 ₫ đến dư nợ còn lại …"* |
| **R9:** số tiền chi ≤ công nợ hiện tại của NCC | Tổng chi lớn hơn công nợ | Nhãn "Vượt công nợ hiện tại (R9)"; máy chủ chặn |
| **noiDungChuyenKhoan NOT NULL**, **maNguoiLap ≠ maNguoiDuyet** | Xóa nội dung; Kế toán thử duyệt | Bắt buộc nhập; người lập không tự duyệt (API trả 403) |
| Tài khoản thụ hưởng lấy **từ hồ sơ NCC** (bước 5) | `nvmuahang01` xóa thông tin ngân hàng của một NCC, rồi Kế toán lập UNC | Form cảnh báo; máy chủ báo *"… chưa khai báo tài khoản ngân hàng thụ hưởng…"* |
| **Hai người duyệt cùng lúc** (khóa lạc quan, Hình 3.33 bước 57) | Hai cửa sổ `quanly01` cùng mở **Xét duyệt**; cửa sổ 1 duyệt trước, cửa sổ 2 bấm **Xác nhận** | Cửa sổ 2 bị chặn: *"Lệnh chi UNC-… đã được xử lý (trạng thái hiện tại: Đã duyệt). Hãy tải lại danh sách."* Công nợ không bị trừ hai lần |
| **Xuất trả NCC cấn trừ công nợ** (mục 4.3.14; lý do từ chối mẫu "Chờ đối soát lại hàng lỗi trả về") | `nvkho01` → **Xuất trả nhà cung cấp** → lô `LOT-SP005-01`, 10 lon (NCC tự chọn Coca-Cola; đổi NCC thì bị chặn) → `quanly01` duyệt → `nvkho01` **Xác nhận xuất** | Cấn trừ 65.000 ₫ vào PN-002; sổ nợ ghi "gồm cấn trừ trả hàng 65.000 ₫", còn nợ 11.935.000 ₫; Kế toán được báo. Nếu phiếu đang nằm trong UNC chờ duyệt mà dư nợ xuống dưới số tiền chi: Quản lý bị chặn duyệt, Kế toán được báo từ chối rồi lập lại |
| **Phân quyền** | `quanly01` không có nút Lập UNC; `nvkho01`, `nvmuahang01`, `thungan01` không có menu này | Gọi thẳng API thì bị trả 403 |

## Câu nói chốt
"Hệ thống thay file Excel và ủy nhiệm chi giấy của QT-11 cũ: công nợ lấy từ phiếu nhập kho thực tế, chỉ chọn được hóa đơn đến hạn và không trùng, số tiền chi không vượt công nợ (R9). Công nợ chỉ ghi giảm khi Quản lý phê duyệt, đúng một lần. Các tình huống chuyển khoản lỗi và NCC chưa xác nhận được ghi vết đến khi đánh dấu Đã thanh toán, và mọi thao tác đều có trong Nhật ký kiểm toán."
