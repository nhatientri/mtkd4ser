# SO SÁNH 2 MOTIF VIẾT ĐỒ ÁN SOICT (2025) — CHỌN TEMPLATE PHÙ HỢP CHO ĐỀ TÀI CỦA BẠN

> **Nguồn đối chiếu (từ [dlib.hust.edu.vn](https://dlib.hust.edu.vn)):**
> - **Motif A (mẫu *Midori*):** *Midori - Hệ thống hỗ trợ ôn tập tiếng Nhật* — Nguyễn Thị Ngọc Thảo (`CNTT Việt–Nhật`, 06/2025, 81 trang, GVHD: TS. Nguyễn Thanh Hùng).
> - **Motif B (mẫu *EventCraft*):** *Xây dựng nền tảng kiểm tra, đánh giá, tổ chức sự kiện, bình chọn và khảo sát trực tuyến* — Chu Văn Việt (`IT1`, 12/2025, 86 trang, GVHD: TS. Trần Nhật Hóa, [HUST/42084](https://dlib.hust.edu.vn/handle/HUST/42084)).

---

## 1. Bảng so sánh nhanh Motif A vs. Motif B (Trọng tâm Chương 2)

| Thành phần | Motif A (Kiểu *Midori* — Gọn, 1–2 tác nhân) | Motif B (Kiểu *EventCraft* — Đa vai trò, nhiều phân hệ) |
| :--- | :--- | :--- |
| **Độ dài Chương 2** | ~14 trang (tr. 5–18) | ~21 trang (tr. 5–25) |
| **2.1 Khảo sát hiện trạng** | Khảo sát 3 app cụ thể, **có ảnh chụp UI** + 2 bullet *Ưu/Nhược* → Bảng ký hiệu đơn (`✓`, `x`, `-`). | Gom theo **3 nhóm giải pháp** (không chụp ảnh đối thủ) → Bảng so sánh chữ ngắn (có cột *Đề xuất*) → Mục `2.1.3` rút ra bài toán & tính năng trụ cột. |
| **2.2 Biểu đồ Use Case** | 1 tổng quát (1 tác nhân, gắn `*` ở UC lõi) → 1 biểu đồ phân rã cho UC lõi. | 1 tổng quát (nhiều tác nhân người + tác nhân `<<system>>` ngoài) → **5–6 biểu đồ phân rã theo từng phân hệ/module**. |
| **2.2.3 Quy trình nghiệp vụ** | 1 Activity Diagram **2 làn (`Tác nhân` \| `Hệ thống`)**. | 1 Activity Diagram **vòng đời tổng thể (end-to-end)** nối qua nhiều vai trò. |
| **2.3 Đặc tả Use Case** | **3–4 UC lõi**, ép **1 bảng = 1 trang**. Bảng **3 cột luân phiên** (`STT \| Thực hành \| Hành động`), `Hậu điều kiện: Không`. | **6–7 UC lõi**, ~0.7–1.2 trang/UC. Bảng **2 cột dọc (7 dòng)**, `Luồng sự kiện chính` đánh số `1, 2...` (6–8 bước), `Luồng thay thế` hỗ trợ nhánh con `5a.1, 5a.2`, có ghi `Hậu điều kiện` cụ thể. |
| **2.4 Phi chức năng** | 5 tiểu mục đánh số (`2.4.1`–`2.4.5`), có mốc định lượng (`<= 3 giây`). | 5 đoạn văn bản theo chủ đề (không mã số, mốc đo đạc đẩy sang Chương 5). |
| **2.5 Kết chương** | Không có. | **Có mục `2.5 Kết chương`** (và `3.7`, `5.4`) tóm tắt chương và nối sang chương sau. |

---

## 2. Mẫu bảng đặc tả Use Case theo Motif B (2 cột dọc — 7 dòng)

> **Khi nào dùng bảng này?** Khi hệ thống của bạn có **nhiều vai trò (3–5 actors)** hoặc **6–8 luồng nghiệp vụ chính** cần đặc tả mà không muốn chiếm quá nhiều trang hay tách bảng quá vụn.

**Bảng 2.x. Đặc tả use case Phê duyệt yêu cầu đặt phòng *(ví dụ minh họa)***

| Thuộc tính | Nội dung |
| :--- | :--- |
| **Mã use case** | UC003 |
| **Tên use case** | Phê duyệt yêu cầu đặt phòng |
| **Tác nhân** | Quản trị viên |
| **Tiền điều kiện** | 1. Quản trị viên đã đăng nhập hệ thống với quyền hợp lệ.<br>2. Tồn tại ít nhất một yêu cầu đặt phòng ở trạng thái *Chờ duyệt*. |
| **Luồng sự kiện chính** | 1. Quản trị viên truy cập mục *Yêu cầu chờ duyệt*.<br>2. Hệ thống hiển thị danh sách yêu cầu đang chờ xử lý.<br>3. Quản trị viên chọn một yêu cầu để xem chi tiết phòng, khung giờ và mục đích.<br>4. Quản trị viên nhấn nút *Phê duyệt*.<br>5. Hệ thống kiểm tra lại tình trạng trống của phòng tại thời điểm duyệt.<br>6. Hệ thống cập nhật trạng thái thành *Đã xác nhận* và gửi email thông báo cho người đặt.<br>7. Hệ thống cập nhật lại danh sách chờ và hiển thị thông báo thành công. |
| **Luồng sự kiện thay thế** | **4a. [Quản trị viên từ chối yêu cầu]**<br>4a.1. Quản trị viên nhấn nút *Từ chối* và nhập lý do.<br>4a.2. Hệ thống cập nhật trạng thái *Từ chối* và gửi email kèm lý do cho người đặt.<br>**5a. [Khung giờ đã bị chiếm trước]**<br>5a.1. Hệ thống hiển thị cảnh báo xung đột lịch và yêu cầu Quản trị viên xử lý thủ công. |
| **Hậu điều kiện** | Trạng thái yêu cầu được cập nhật nhất quán trong cơ sở dữ liệu và người đặt nhận được thông báo kết quả. |

---

## 3. Điểm cộng đáng học thêm từ Motif B cho Chương 3, 4, 5

Ngoài Chương 2, *EventCraft* (`HUST/42084`) còn có 3 kỹ thuật trình bày rất "ăn điểm" bạn có thể kết hợp vào template chung:
1. **Chương 3 (Công nghệ sử dụng) có bảng so sánh lựa chọn công nghệ:** Thay vì chỉ giới thiệu Laravel / React / MySQL như sách giáo khoa, lập **bảng so sánh 3 ứng viên** (ví dụ: *Laravel vs. NestJS vs. Spring Boot*) theo tiêu chí dự án để chứng minh lựa chọn có cơ sở phân tích.
2. **Chương 4 (Kiểm thử) dùng kết quả kiểm thử tự động (Unit/Feature/Integration Test):** Thay vì chép tay 10 bảng test hộp đen dài dòng, trình bày thiết kế kiểm thử cho 3 luồng quan trọng nhất + **ảnh chụp kết quả chạy test tự động + 1 bảng tổng hợp số lượng test pass/fail**.
3. **Chương 5 (Giải pháp nổi bật) viết theo hướng đánh đổi kỹ thuật (Trade-off → Solution → Benchmark):** Nêu rõ bài toán đánh đổi (tốc độ vs. độ tin cậy/nhất quán) và chốt bằng con số đo thực nghiệm cụ thể (ví dụ `<200ms`, giảm `90%` tải).

---

## 4. Gợi ý chọn nhanh Template cho đồ án của bạn

- **Chọn Motif A ([motif_chuong_2_soict.md](file:///Users/hunter/VisualStudio/mtkd4ser/motif_chuong_2_soict.md) + [vi_du_chuong_2_hoan_chinh.md](file:///Users/hunter/VisualStudio/mtkd4ser/vi_du_chuong_2_hoan_chinh.md))** nếu:
  - Đề tài là **website/app phục vụ 1–2 nhóm người dùng chính** (học tập, thương mại điện tử cơ bản, tra cứu, quản lý cá nhân/nhỏ).
  - Muốn bài viết cực gọn, trực quan, nhiều ảnh đối chiếu đối thủ và bảng đặc tả 3 cột tương tác UI rõ ràng từng click.
- **Chọn Motif B (file này)** nếu:
  - Đề tài là **nền tảng doanh nghiệp / hệ thống nhiều vai trò (3–5 actors)** và nhiều phân hệ nghiệp vụ (quản trị, phê duyệt, đánh giá, tích hợp dịch vụ ngoài).
  - Muốn khảo sát nhanh theo nhóm giải pháp (đỡ mất công chụp nhiều ảnh đối thủ), phân rã Use Case theo từng module, và đặc tả 6–7 UC lõi gọn gàng bằng bảng 2 cột dọc.
- **Hoặc phối hợp (Hybrid — rất khuyến nghị):** Dùng **Chương 2 theo Motif A hoặc B** tùy số lượng vai trò, kết hợp **bảng so sánh công nghệ Chương 3** và **bảng tổng hợp automated test Chương 4** của Motif B.
