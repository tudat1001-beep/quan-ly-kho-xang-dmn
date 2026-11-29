# HƯỚNG DẪN SỬ DỤNG PHẦN MỀM QUẢN LÝ KHO XĂNG DẦU & DMN
*(Phiên bản 01 người dùng — Dành cho Thủ kho)*

---

## 1. Cách khởi động phần mềm
- **Bản chính thức chạy tại máy tính kho (lưu dữ liệu SQLite & xuất file `.xlsx` chuẩn mẫu)**:
  1. Mở thư mục `d:\kho xăn`.
  2. Nháy đúp vào file **`Chạy Phần Mềm Kho.bat`**.
  3. Trình duyệt sẽ tự động mở tại địa chỉ `http://localhost:3456`. *(Lưu ý: giữ cửa sổ dòng lệnh đen đang mở trong suốt quá trình làm việc).*
- **Bản dùng thử trực tuyến (Demo cho khách xem trên trình duyệt)**:
  - Mở link: `https://tudat1001-beep.github.io/quan-ly-kho-xang-dmn/`
  - Dữ liệu demo lưu tạm trên trình duyệt (`localStorage`), có thể bấm **Đặt lại dữ liệu Demo ban đầu** trong mục **13. Cài đặt & Sao lưu**.

---

## 2. Quy trình nghiệp vụ 6 bước

### Bước 1: Đăng ký xe và người ra vào kho
- Vào mục **8. Xe & Ra vào kho** → bấm **`+ Đăng ký xe / người`**.
- Nhập ngày, họ tên, biển số xe, CCCD, lý do, giờ vào. Khi xe ra khỏi cổng, bấm **`Ghi giờ ra`**.
- *Mẹo*: Khi lập phiếu Nhập/Xuất hoặc Ghi chuyến xe nhập có điền biển số xe, phần mềm **tự động** ghi vào sổ cổng này.

### Bước 2: Tiếp nhận & Nhập kho
Có 2 trường hợp:
- **Trường hợp A — Nhập 1 lần (1 hoặc nhiều mặt hàng trên cùng 1 phiếu)**:
  1. Vào **3. Nhập kho** (hoặc bấm **`+ Nhập kho`** ở Tổng quan).
  2. Điền thông tin chung: Số phiếu, ngày, Nhà cung cấp (NCC), số xe, người giao nhận.
  3. Bấm **`+ Thêm dòng hàng`** nếu trên phiếu có nhiều mặt hàng khác nhau.
     - Với **Xăng dầu**: chọn Bể nhận (không chọn bể đang Sửa chữa), nhập `Lít TT`, `T°`, `Tỷ trọng 15°C`, `VCF` → phần mềm tự tính `Lít 15°C` và kiểm tra **dung tích an toàn** của bể.
     - Với **DMN**: nhập `Số lô`, `Ngày SX`, `Hạn dùng`, `Quy cách`, `Vị trí`, chọn chế độ `Thường xuyên` hoặc `Dự trữ (Khóa)`, nhập số lượng `Kg`.
  4. Bấm **`Xác nhận Nhập kho`** → tự động cộng tồn kho, ghi Sổ Giao/Nhận và Sổ Bể / Thẻ kho DMN.

- **Trường hợp B — Lệnh trên cấp số lượng lớn, nhập nhiều chuyến xe qua nhiều ngày**:
  1. Vào **2. Phiếu / Lệnh trên** → bấm **`+ Tạo Lệnh mới`** (chọn `Lệnh Nhập`), nhập tổng số lượng theo lệnh.
  2. Mỗi lần có xe chở hàng về kho, bấm **`+ Ghi chuyến xe`** trên dòng lệnh đó để nhập biển số xe, ngày về, bể nhận, số lượng từng chuyến.
  3. Khi hoàn thành các chuyến, bấm **`Tổng hợp → 1 Phiếu Nhập`** → kiểm tra bảng tổng hợp các chuyến, điền Số phiếu nhập chung và xác nhận → phần mềm xuất ra **1 Phiếu Nhập chung** duy nhất cho cả lệnh.

### Bước 3: Xuất kho & Cấp phát
1. Vào **4. Xuất kho** → bấm **`+ Lập Phiếu Xuất`**.
2. Chọn Đơn vị / Công ty nhận, xe, người nhận, Lệnh cấp phát (nếu có).
3. Chọn từng mặt hàng (có thể bấm **`+ Thêm dòng hàng`** để xuất nhiều mặt hàng trên 1 phiếu):
   - **Khóa lượng Dự trữ**: Phần mềm **ẩn các bể Dự trữ và các lô DMN Dự trữ**, đồng thời hiển thị rõ **`Được phép xuất = Tồn - Dự trữ bắt buộc`**. Nếu vượt mức được phép xuất, hệ thống sẽ chặn và cảnh báo.
   - **Xuất qua 3 Trụ bơm**: Chọn `Trụ 01 / 02 / 03` → tự điền `Công tơ đầu` → nhập `Công tơ cuối` → tự tính `Lít TT` và `Lít 15°C`.
4. Sau khi lưu, bấm **`Xem/In Mẫu`** để in trực tiếp Phiếu Xuất chuẩn mẫu (4 chữ ký), hoặc bấm **`Excel`** để tải file `.xlsx`.

### Bước 4: Theo dõi Bể chứa, Dồn dịch & Bảo quản hằng ngày
- **5. Bể chứa (32 bể)**:
  - Bấm **`+ Ghi đo bể`** để nhập chiều cao toàn phần (mm), chiều cao nước (mm), `T°`, `VCF`, `Vtt` → tự tính `V15°C` và đối chiếu chênh lệch với tồn sổ sách (không tự ghi đè tồn sổ).
  - Bấm **`Dồn dịch / Chuyển bể`** để chuyển nhiên liệu giữa các bể nhằm chứa tối đa, giảm hao hụt hoặc đổi lượng dự trữ.
  - Có thể đổi trực tiếp cột **Chế độ** (`Thường xuyên` / `Dự trữ` / `Sửa chữa`) trên bảng 32 bể.
- **6. Trụ bơm (3 trụ)**: Cập nhật bể nguồn, mặt hàng, chỉ số công tơ, ngày kiểm định.
- **9. Bảo quản**: Bấm **`+ Ghi nhật ký bảo quản`** để lưu lịch sử kiểm tra van, vệ sinh, lấy mẫu, PCCC.

### Bước 5: Theo dõi hàng Dự trữ & Hạn sử dụng
- Vào **7. Kho DMN (Thẻ kho)**: Xem từng lô DMN theo `Số lô`, `Ngày SX`, `Hạn dùng` (lô còn ≤ 90 ngày được gắn nhãn cảnh báo đỏ), chuyển đổi chế độ `Thường xuyên` / `Dự trữ (Khóa)`.
- Vào **12. Sổ sách & Báo cáo → 6. Sổ Dự trữ & HSD**: Nhập/sửa cột **Dự trữ bắt buộc (ĐM)** cho từng mặt hàng (xăng, dầu và DMN theo tỷ lệ quy định) để theo dõi lượng đang giữ dự trữ và lượng được phép xuất.

### Bước 6: Kiểm kê cuối tháng, Tính hao hụt & Khóa sổ
1. Vào **10. Kiểm kê tháng** → bấm **`+ Lập Biên bản Kiểm kê (KK 26)`**.
2. Nhập chiều cao (mm), `T°`, `VCF`, `Vtt` thực tế từng bể → phần mềm tự tính `V15°C thực tế` và cột `Chênh lệch (+/-)` so với tồn sổ sách → bấm **`Lưu Biên bản Kiểm kê`**.
3. Vào **11. Hao hụt tháng** để xem **Bảng phân tích hao hụt Phụ lục 1B (`Số 2-03/XD-14`)** theo từng công đoạn (Bảo quản dài hạn, Bảo quản ngắn hạn theo loại bể, Nhập, Xuất) so sánh `Định mức` với `Thực tế (Quá / Rút)`.
4. Quay lại **10. Kiểm kê tháng** → bấm **`Chốt & Khóa sổ kỳ`** (có thể chọn điều chỉnh tồn sổ sách theo kiểm kê nếu đã có phê duyệt của thủ trưởng). Kỳ đã khóa sẽ không cho ghi thêm chứng từ mới (nếu cần sửa phải mở khóa có lý do tại mục **13. Cài đặt**).

---

## 3. Xem Sổ sách & Báo cáo theo NCC / Công ty
Vào **12. Sổ sách & Báo cáo**, chọn tab tương ứng để **xem trực tiếp trên màn hình** hoặc bấm **Xuất Excel**:
- **Báo cáo NCC / Công ty**: Lọc theo khoảng ngày, chọn 1 Nhà cung cấp (đã nhập hàng gì, bao nhiêu) hoặc 1 Công ty/Đơn vị nhận (đã xuất hàng gì, bao nhiêu).
- **6 loại sổ chuẩn**: `1. Sổ Giao/Nhận`, `2. Sổ Nhập - Xuất - Tồn`, `3. Sổ Theo dõi bể`, `4. Thẻ kho DMN`, `5. Sổ Xe ra/vào`, `6. Sổ Dự trữ & HSD`.

---

## 4. Sao lưu & Phục hồi dữ liệu
- Vào **13. Cài đặt & Sao lưu**:
  - Định kỳ cuối tuần/cuối tháng bấm **`Tải file Sao lưu (.db)`** để cất sang USB hoặc Google Drive.
  - Khi đổi máy hoặc cần khôi phục, chọn file `.db` đã lưu ở mục **Phục hồi** để nạp lại toàn bộ dữ liệu.
