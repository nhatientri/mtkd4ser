# TEMPLATE & MOCKUP ĐỒ ÁN TỐT NGHIỆP (SOICT – HUST)

> **Mục đích:** Khung mẫu tối giản làm **thước đo tham chiếu (reference benchmark)** cho các agent/người viết khi soạn thảo đồ án tốt nghiệp bằng tiếng Việt mảng **Website / Ứng dụng doanh nghiệp** theo chuẩn Trường CNTT&TT (SoICT), ĐHBK Hà Nội.
> **Đề tài giả lập minh họa trong mockup:** *Xây dựng website quản lý đặt phòng họp nội bộ cho doanh nghiệp*.

---

## QUY ƯỚC BẮT BUỘC CHO AGENT KHI VIẾT

1. **Cấu trúc:** Bám đúng 6 chương chuẩn bên dưới. Không thêm/bớt chương tùy tiện.
2. **Văn phong:** Tiếng Việt học thuật, rõ ràng, ngắn gọn; xưng hô nhất quán (*"em"* hoặc văn phong trung tính).
3. **Trình bày kỹ thuật:**
   - **Không dán mã nguồn (code) dài vào báo cáo.** Chứng minh sản phẩm bằng sơ đồ (Use Case, Activity, Architecture, Class, Sequence, ERD), bảng dữ liệu, ảnh chụp UI và link repo/deploy.
   - Đánh số hình và bảng theo chương (`Hình 2.1`, `Bảng 4.2`). Mọi hình/bảng đều phải được nhắc đến trong văn bản.
   - Trích dẫn tài liệu tham khảo theo chuẩn IEEE (`[1]`, `[2]`).
4. **Phân bổ dung lượng tham chiếu (tổng ~60–75 trang):**
   - Chương 1: ~3–5% | Chương 2: ~20–25% | Chương 3: ~5–8% | Chương 4: ~45–50% | Chương 5: ~10–15% | Chương 6: ~2–3%.

---

# [TRANG BÌA]

**ĐẠI HỌC BÁCH KHOA HÀ NỘI**
**TRƯỜNG CÔNG NGHỆ THÔNG TIN VÀ TRUYỀN THÔNG**

**ĐỒ ÁN TỐT NGHIỆP**

## XÂY DỰNG WEBSITE QUẢN LÝ ĐẶT PHÒNG HỌP NỘI BỘ CHO DOANH NGHIỆP

- **Sinh viên thực hiện:** Nguyễn Văn A (`a.nv21xxxx@sis.hust.edu.vn`)
- **Ngành / Chương trình đào tạo:** Khoa học máy tính (`IT1`)
- **Giảng viên hướng dẫn:** TS. Trần Văn B *(Chữ ký GVHD)*
- **Khoa:** Khoa học máy tính
- **Trường:** Công nghệ thông tin và Truyền thông

**HÀ NỘI, MM/YYYY**

---

# [PHẦN ĐẦU — FRONT MATTER]

### Lời cảm ơn
> *(1 trang — ngắn gọn, chân thành gửi tới thầy/cô hướng dẫn, các giảng viên Trường CNTT&TT, gia đình và bạn bè.)*

### Tóm tắt nội dung đồ án
> *(1 trang tiếng Việt — nêu: (1) bài toán thực tế, (2) mục tiêu hệ thống, (3) công nghệ/kiến trúc chính, (4) kết quả đạt được.)*

*Ví dụ mẫu:* Đồ án tập trung giải quyết bài toán chồng chéo lịch và khó quản lý tài nguyên phòng họp tại các doanh nghiệp vừa và nhỏ. Hệ thống được xây dựng dưới dạng ứng dụng web theo kiến trúc 3 tầng sử dụng ReactJS, Node.js/NestJS và PostgreSQL, hỗ trợ đặt phòng theo thời gian thực, phân quyền phê duyệt và thống kê tần suất sử dụng.

### Mục lục
*(Tự động sinh từ heading, đánh số trang La Mã `i, ii, iii...`)*

### Danh mục hình vẽ / Danh mục bảng biểu
*(Tự động sinh: `Hình 2.1 – Biểu đồ Use Case tổng quát`, `Bảng 4.1 – Đặc tả bảng rooms`...)*

### Danh mục thuật ngữ và từ viết tắt

| Từ viết tắt | Tên tiếng Anh | Nghĩa tiếng Việt |
| :--- | :--- | :--- |
| API | Application Programming Interface | Giao diện lập trình ứng dụng |
| ERD | Entity Relationship Diagram | Biểu đồ thực thể – liên kết |
| JWT | JSON Web Token | Chuỗi mã hóa phục vụ xác thực |

---

# CHƯƠNG 1. GIỚI THIỆU ĐỀ TÀI *(2–4 trang)*

## 1.1. Đặt vấn đề
Nêu bối cảnh thực tế và hạn chế của cách làm hiện tại (ví dụ: đặt phòng qua chat/Excel dễ trùng lịch, thiếu minh bạch, khó thống kê).

## 1.2. Mục tiêu và phạm vi đề tài
- **Mục tiêu:** Xây dựng hệ thống web cho phép nhân viên tra cứu/đặt phòng trực tuyến và quản trị viên kiểm soát phòng, lịch họp, báo cáo.
- **Phạm vi thực hiện:** Đăng nhập/phân quyền, đặt/hủy phòng, thông báo email, quản lý phòng & thống kê cơ bản.
- **Ngoài phạm vi:** Không tích hợp điều khiển thiết bị IoT phòng họp hoặc ứng dụng di động native.

## 1.3. Định hướng giải pháp
Tóm tắt ngắn gọn hướng giải quyết (ứng dụng web SPA + RESTful API + CSDL quan hệ + cơ chế khóa chống đặt trùng lịch).

## 1.4. Bố cục đồ án
Tóm tắt 1–2 câu nội dung chính của từng chương từ Chương 1 đến Chương 6.

---

# CHƯƠNG 2. KHẢO SÁT VÀ PHÂN TÍCH YÊU CẦU *(~14–20 trang — theo chuẩn gọn, không lòng vòng)*

> **Nguyên tắc viết Chương 2 cho Agent (rút ra từ đồ án mẫu SoICT 2025):**
> - Không viết văn kể lể dài dòng; dùng **bảng ký hiệu**, **biểu đồ 2 tầng** và **bảng đặc tả tương tác từng bước**.
> - Chỉ đặc tả **3–5 Use Case cốt lõi nhất** (bỏ qua Đăng ký/Đăng nhập/Sửa hồ sơ cơ bản); mỗi bảng đặc tả gói gọn **vừa khít 1 trang**.
> - Không nhét wireframe, bảng trường dữ liệu CSDL hay luật nghiệp vụ rườm rà vào bảng đặc tả Use Case (đẩy sang Chương 4).

## 2.1. Khảo sát hiện trạng *(~4–5 trang)*
### 2.1.1. Khảo sát một số ứng dụng tương tự
Khảo sát 2–3 sản phẩm thực tế theo **cấu trúc đối xứng cho từng ứng dụng**:
- 1 câu giới thiệu tổng quan + ảnh chụp màn hình (`Hình 2.1`–`2.3`).
- Đúng 2 gạch đầu dòng ngắn (2–4 câu mỗi ý): **Ưu điểm** và **Nhược điểm**.

### 2.1.2. Đánh giá và định hướng phát triển
- **Bảng so sánh đối thủ bằng ký hiệu đơn** (`✓`: Có, `x`: Không, `-`: Một phần):

**Bảng 2.1. So sánh các hệ thống hiện có theo tiêu chí chức năng**

| Tiêu chí | Hệ thống A | Hệ thống B | Hệ thống đề xuất |
| :--- | :---: | :---: | :---: |
| Đặt phòng theo thời gian thực | ✓ | ✓ | ✓ |
| Chống trùng lịch & phê duyệt theo phòng ban | x | - | ✓ |
| Thống kê tần suất sử dụng nội bộ | - | x | ✓ |

- Kết thúc bằng 1 đoạn ngắn chỉ ra khoảng trống thị trường + 4–6 gạch đầu dòng **định hướng phát triển** (cụm từ in đậm + giải thích 1 câu, map thẳng sang tính năng hệ thống).

## 2.2. Tổng quan chức năng *(~4 trang)*
- **2.2.1. Biểu đồ Use Case tổng quát (`Hình 2.4`):** 1 khung ranh giới hệ thống + tác nhân chính + 5–7 Use Case mức cao dạng *Động từ + Danh từ*; gắn dấu `*` vào Use Case lõi cần phân rã.
- **2.2.2. Biểu đồ Use Case phân rã (`Hình 2.5`):** Phân rã Use Case lõi thành các Use Case con (dùng `<<include>>` / `<<extend>>` khi cần), kèm 1 danh sách gạch đầu dòng tóm tắt ngắn từng chức năng.
- **2.2.3. Quy trình nghiệp vụ (`Hình 2.6`):** 1 biểu đồ hoạt động (UML Activity Diagram) chia **2 làn (2 swimlanes): `Tác nhân` | `Hệ thống`** mô tả trọn vòng đời nghiệp vụ chính, kèm 1 đoạn giải thích luồng.

## 2.3. Đặc tả chức năng *(~3–5 trang — đúng 1 bảng/trang)*
> **Quy tắc bắt buộc:** Không viết đoạn văn thừa ngoài bảng. Dùng bảng luân phiên `Tác nhân` ↔ `Hệ thống`, mỗi bước đánh số `1.1`, `1.2`... dài tối đa 1 câu ngắn bắt đầu bằng động từ hành động (*"Ấn chọn..."*, *"Nhập..."*, *"Hiển thị..."*). Nhánh thay thế neo đúng số bước (`1.4a`, `1.7a`) và giữ tối đa 1–4 dòng.

**Bảng 2.2. Đặc tả Use Case Đặt phòng họp**

| Mã | UC001 | Tên | Đặt phòng họp |
| :--- | :--- | :--- | :--- |
| **Tác nhân** | Nhân viên | | |
| **Tiền điều kiện** | Người dùng đã đăng nhập vào hệ thống | | |
| **Luồng sự kiện** | **STT** | **Thực hành** | **Hành động** |
| | 1.1 | Tác nhân | Ấn chọn mục "Đặt phòng" trên thanh điều hướng |
| | 1.2 | Hệ thống | Hiển thị trang tìm kiếm và danh sách phòng họp |
| | 1.3 | Tác nhân | Chọn ngày, khung giờ, sức chứa và ấn "Tìm kiếm" |
| | 1.4 | Hệ thống | Lọc và hiển thị danh sách phòng còn trống phù hợp |
| | 1.5 | Tác nhân | Ấn chọn một phòng họp và nhập tiêu đề cuộc họp |
| | 1.6 | Tác nhân | Ấn nút "Xác nhận đặt phòng" |
| | 1.7 | Hệ thống | Kiểm tra trùng lịch, lưu bản ghi mới và gửi email xác nhận |
| | 1.8 | Hệ thống | Hiển thị thông báo đặt phòng thành công và chuyển về lịch cá nhân |
| **Luồng sự kiện thay thế** | **STT** | **Thực hành** | **Hành động** |
| | 1.4a | Hệ thống | Nếu không có phòng trống, hiển thị thông báo và gợi ý khung giờ gần nhất |
| | 1.7a | Hệ thống | Nếu phòng vừa bị người khác đặt trước đó, báo lỗi xung đột và tải lại danh sách phòng trống |
| **Hậu điều kiện** | Không *(hoặc 1 câu ngắn: Lịch họp mới được lưu ở trạng thái `CONFIRMED`)* | | |

## 2.4. Yêu cầu phi chức năng *(~1–1.5 trang)*
Chia 5 mục nhỏ, mỗi mục **1 đoạn ngắn 3–5 câu** (có ít nhất 1 chỉ số định lượng ở mục hiệu năng):
- **2.4.1. Yêu cầu chung:** Đồng bộ dữ liệu nhất quán giữa các phiên đăng nhập.
- **2.4.2. Yêu cầu về hiệu năng:** Thời gian phản hồi các thao tác tìm kiếm, đặt phòng và hiển thị lịch `<= 3 giây`.
- **2.4.3. Yêu cầu về bảo mật và độ tin cậy:** Mã hóa mật khẩu, xác thực JWT, cô lập dữ liệu theo vai trò/người dùng.
- **2.4.4. Yêu cầu về giao diện người dùng:** Bố cục rõ ràng, trực quan, hỗ trợ responsive trên desktop và tablet.
- **2.4.5. Yêu cầu về khả năng bảo trì và mở rộng:** Thiết kế module hóa để dễ bổ sung phòng, quy trình duyệt hoặc tích hợp lịch ngoài.

---

# CHƯƠNG 3. CÔNG NGHỆ SỬ DỤNG *(3–5 trang)*

Trình bày ngắn gọn từng công nghệ và **lý do lựa chọn** (tránh chép tài liệu giáo khoa dài dòng):

| Thành phần | Công nghệ lựa chọn | Lý do lựa chọn ngắn gọn |
| :--- | :--- | :--- |
| Frontend | ReactJS + TypeScript | Component tái sử dụng tốt, hệ sinh thái mạnh, kiểm soát kiểu dữ liệu. |
| Backend | Node.js (NestJS) | Cấu trúc module rõ ràng, dễ tổ chức theo 3 tầng, hỗ trợ TypeScript đồng bộ. |
| CSDL | PostgreSQL | Đảm bảo ACID, hỗ trợ ràng buộc khoảng thời gian/transaction chống trùng lịch. |
| Triển khai | Docker + Render/Railway | Đóng gói đồng nhất môi trường phát triển và triển khai. |

---

# CHƯƠNG 4. THIẾT KẾ, TRIỂN KHAI VÀ ĐÁNH GIÁ HỆ THỐNG *(27–55 trang)*

## 4.1. Thiết kế kiến trúc
- **Kiến trúc tổng thể (`Hình 4.1`):** Client–Server (SPA ↔ REST API ↔ PostgreSQL), backend chia 3 tầng *Controller → Service → Repository*.
- **Biểu đồ gói (`Hình 4.2`):** Cấu trúc module Frontend và Backend.

## 4.2. Thiết kế chi tiết
- **Thiết kế giao diện (Wireframe/Mockup):** Các màn hình chính (`Hình 4.3` – `Hình 4.5`).
- **Biểu đồ lớp (Class Diagram) & Biểu đồ tuần tự (Sequence Diagram):** Cho 2–3 luồng nghiệp vụ quan trọng nhất (ví dụ: luồng Đặt phòng).
- **Thiết kế cơ sở dữ liệu:** Biểu đồ ERD (`Hình 4.x`) kèm **bảng từ điển dữ liệu** cho từng bảng chính:

**Bảng 4.1. Mô tả bảng `bookings`**

| Tên cột | Kiểu dữ liệu | Ràng buộc | NULL | Mô tả |
| :--- | :--- | :--- | :--- | :--- |
| `id` | UUID | PK | Không | Mã định danh lịch đặt |
| `room_id` | UUID | FK (`rooms.id`) | Không | Phòng được đặt |
| `user_id` | UUID | FK (`users.id`) | Không | Người đặt phòng |
| `start_time` | TIMESTAMP | NOT NULL | Không | Thời điểm bắt đầu |
| `end_time` | TIMESTAMP | NOT NULL | Không | Thời điểm kết thúc |
| `status` | VARCHAR(20) | CHECK | Không | `CONFIRMED`, `CANCELLED` |

## 4.3. Cài đặt hệ thống
- **Bảng danh mục thư viện & công cụ** (tên thư viện, phiên bản, mục đích sử dụng).
- **Kết quả giao diện thực tế:** Chụp màn hình sản phẩm đã chạy kèm chú thích ngắn cho từng luồng nghiệp vụ.
- **Liên kết mã nguồn / triển khai:** Link GitHub và URL demo (nếu có).

## 4.4. Kiểm thử và triển khai
- **Kiểm thử chức năng (Hộp đen):**

**Bảng 4.2. Kết quả kiểm thử chức năng đặt phòng**

| STT | Kịch bản kiểm thử | Đầu vào / Thao tác | Kết quả mong muốn | Kết quả thực tế | Trạng thái |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | Đặt phòng hợp lệ | Phòng A, 09:00–10:00 (còn trống) | Tạo lịch thành công, gửi email | Như mong muốn | Đạt |
| 2 | Đặt trùng khung giờ | Phòng A, 09:30–10:30 (đã có lịch) | Báo lỗi xung đột, không lưu DB | Như mong muốn | Đạt |

- **Kiểm thử tương thích & Triển khai:** Mô tả môi trường triển khai (Docker/Cloud) và đánh giá mức độ ổn định.

---

# CHƯƠNG 5. CÁC GIẢI PHÁP VÀ ĐÓNG GÓP NỔI BẬT *(4–15 trang)*

*(Chọn 2–4 điểm nhấn kỹ thuật hoặc nghiệp vụ khó nhất. Mỗi mục bắt buộc viết đúng 3 ý dưới đây.)*

## 5.1. Bài toán 1: Chống xung đột đặt phòng khi nhiều người thao tác đồng thời
- **Đặt vấn đề:** Khi 2 nhân viên cùng bấm xác nhận một phòng trong cùng khung giờ, kiểm tra thông thường ở tầng ứng dụng có thể gây race condition dẫn tới đặt trùng.
- **Giải pháp:** Kết hợp PostgreSQL Transaction (mức cô lập phù hợp / `SELECT ... FOR UPDATE` hoặc `EXCLUDE USING gist` trên khoảng thời gian) kèm thông báo lỗi rõ ràng ở Frontend.
- **Kết quả đạt được:** Kiểm thử gửi 50 yêu cầu đồng thời cho cùng 1 khung giờ — duy nhất 1 yêu cầu thành công, 49 yêu cầu còn lại trả về HTTP 409 hợp lệ, không phát sinh dữ liệu rác.

## 5.2. Bài toán 2: *(Ví dụ: Tối ưu hiệu năng truy vấn lịch bằng Redis Caching / Phân quyền động...)*
- **Đặt vấn đề:** ...
- **Giải pháp:** ...
- **Kết quả đạt được:** *(Ưu tiên có số liệu đo đạc trước/sau).*

---

# CHƯƠNG 6. KẾT LUẬN VÀ HƯỚNG PHÁT TRIỂN *(1–2 trang)*

## 6.1. Kết luận
Tóm tắt các mục tiêu đã hoàn thành đối chiếu với Chương 1 và những hạn chế còn tồn tại.

## 6.2. Hướng phát triển
Liệt kê 2–4 hướng mở rộng thực tế (tích hợp đồng bộ Google/Outlook Calendar, ứng dụng mobile, gợi ý phòng thông minh theo lịch sử họp).

---

# TÀI LIỆU THAM KHẢO *(Chuẩn IEEE)*

- `[1]` M. Fowler, *Patterns of Enterprise Application Architecture*, Addison-Wesley, 2002.
- `[2]` PostgreSQL Global Development Group, *PostgreSQL 16 Documentation*, https://www.postgresql.org/docs/16/ (truy cập ngày DD/MM/YYYY).

---

## CHECKLIST TỰ KIỂM TRA CHO AGENT (BENCHMARK RUBRIC)

- [ ] Đủ 6 chương đúng tên và đúng thứ tự chuẩn SoICT, có đầy đủ Front Matter.
- [ ] Chương 2 có khảo sát hệ thống thực tế, Use Case (tổng quát + phân rã) và bảng đặc tả Use Case.
- [ ] Chương 4 có đầy đủ: Kiến trúc, ERD + bảng mô tả cột CSDL, ảnh UI thực tế và bảng test case hộp đen.
- [ ] Chương 5 trình bày tối thiểu 2 bài toán theo cấu trúc *Đặt vấn đề → Giải pháp → Kết quả*.
- [ ] Không dán code dài vào báo cáo; toàn bộ Hình/Bảng đều có số thứ tự theo chương và được dẫn chiếu trong văn bản.
