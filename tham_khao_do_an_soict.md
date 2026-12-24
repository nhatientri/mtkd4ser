# Tổng Hợp & Phân Tích 3 Đồ Án Tốt Nghiệp Tiếng Việt — Trường CNTT&TT (SoICT, HUST)

> **Nguồn:** Thư viện số ĐHBK Hà Nội ([dlib.hust.edu.vn](https://dlib.hust.edu.vn)) — Mục `03 - Đồ án/Khóa luận tốt nghiệp` → `01 - Trường Công nghệ thông tin và Truyền thông`.
> **Phạm vi:** 3 đồ án bằng tiếng Việt thuộc nhóm **website / ứng dụng doanh nghiệp – thương mại** (không thiên về nghiên cứu khoa học thuần túy), giai đoạn 2023–2025.
> **Ghi chú:** Tài liệu này tổng hợp cấu trúc, mục lục, phân bổ số trang, phương pháp trình bày và phong cách viết để làm khung tham khảo (không sao chép nguyên văn nội dung đồ án).

---

## 1. Bảng so sánh nhanh 3 đồ án mẫu

| Tiêu chí | Đồ án 1: Website tìm kiếm việc làm | Đồ án 2: Website bán thiết bị điện tử | Đồ án 3: Hệ thống đặt vé xem phim (Microservices) |
| :--- | :--- | :--- | :--- |
| **Sinh viên** | Phan Chính Quốc (`IT2`) | Lê Văn Phước (`IT1`) | Nguyễn Đức Anh (`CNTT Việt – Nhật`) |
| **GVHD** | PGS. TS. Trịnh Văn Loan | ThS. Nguyễn Hồng Phương | TS. Nguyễn Thanh Hùng |
| **Thời gian** | 07/2023 (`ĐA1-2023`) | 01/2026 (`ĐA1-2025`) | 06/2025 (`ĐA1-2025`) |
| **Độ dài** | 72 trang PDF (62 trang nội dung) | 69 trang PDF (58 trang nội dung) | 139 trang PDF (127+ trang nội dung) |
| **Công nghệ chính** | VueJS, ASP.NET Core (C#), MySQL, AWS S3/SES | ReactJS, Laravel (PHP), MySQL, Redis, VNPAY | Angular, Spring Boot/Cloud, MySQL, Redis, WebSocket, Docker/K8s |
| **Quy mô / Mức độ** | Chuẩn mực, gọn gàng (Web 3 tầng) | Thực tế thương mại, chi tiết CSDL & benchmark | Quy mô doanh nghiệp tải cao (Microservices, K8s) |
| **Liên kết** | [HUST/36974](https://dlib.hust.edu.vn/handle/HUST/36974) | [HUST/42081](https://dlib.hust.edu.vn/handle/HUST/42081) | [HUST/42076](https://dlib.hust.edu.vn/handle/HUST/42076) |

---

## 2. Khung chuẩn 6 chương của đồ án ứng dụng web SoICT

Cả 3 đồ án (thuộc 3 chương trình đào tạo khác nhau: IT1, IT2, Việt–Nhật) đều bám rất sát **template LaTeX 6 chương chuẩn của SoICT**:

### Phần đầu (Front Matter)
Thứ tự xuất hiện trong file PDF:
1. **Trang bìa** (Tên trường, ĐỒ ÁN TỐT NGHIỆP, Tên đề tài, Sinh viên + email `@sis.hust.edu.vn`, Ngành/CTĐT, GVHD + chữ ký, Khoa/Trường, Hà Nội + tháng/năm).
2. **Lời cảm ơn** (1 trang).
3. **Tóm tắt / Tóm tắt nội dung đồ án** (1 trang, viết bằng tiếng Việt).
4. **Mục lục** (đánh số trang La Mã `i, ii, iii...`, có hyperlink).
5. **Danh mục hình vẽ** (đánh số theo chương: `Hình 2.1`, `Hình 4.3`...).
6. **Danh mục bảng biểu** (đánh số theo chương: `Bảng 2.1`, `Bảng 4.2`...).
7. **Danh mục thuật ngữ và từ viết tắt** (dạng bảng: Viết tắt | Tên tiếng Anh | Tên tiếng Việt / Ý nghĩa).

*(Lưu ý: Cả 3 bản nộp thư viện số đều **không** chèn trang "Nhiệm vụ đồ án" hay "Lời cam đoan" vào trong file PDF.)*

### Phần nội dung chính (6 Chương)
1. **Chương 1. Giới thiệu đề tài (2–4 trang):**
   - 1.1 Đặt vấn đề / Lý do chọn đề tài.
   - 1.2 Mục tiêu và phạm vi đề tài (nêu rõ cái làm và cái ngoài phạm vi).
   - 1.3 Định hướng giải pháp (tóm tắt kiến trúc/công nghệ chính).
   - 1.4 Bố cục đồ án.
2. **Chương 2. Khảo sát và phân tích yêu cầu (14–27 trang):**
   - 2.1 Khảo sát hiện trạng / Đối thủ thực tế (có ảnh chụp màn hình so sánh ưu – nhược điểm).
   - 2.2 Mô hình hóa chức năng: Biểu đồ Use Case tổng quát → Phân rã Use Case theo nhóm chức năng/tác nhân → Biểu đồ quy trình nghiệp vụ (Activity/Workflow).
   - 2.3 Đặc tả Use Case (dạng bảng chuẩn: Mã UC, Tên, Tác nhân, Mô tả, Tiền điều kiện, Luồng sự kiện chính/phụ).
   - 2.4 Yêu cầu phi chức năng (Hiệu năng, Bảo mật, Tính sẵn sàng/Tin cậy, Giao diện/Responsive, Khả năng mở rộng).
3. **Chương 3. Công nghệ sử dụng (3–5 trang):**
   - Trình bày ngắn gọn, có lý do lựa chọn cho từng thành phần: Frontend, Backend, Database, Cache/Storage/Payment, DevOps/Cloud. Không sa đà chép lý thuyết dài dòng.
4. **Chương 4. Thiết kế, triển khai và đánh giá hệ thống (27–59 trang — chương trọng tâm):**
   - 4.1 Thiết kế kiến trúc: Mô hình kiến trúc (3-tier / 4-layer / Microservices), biểu đồ gói (Package diagram) và phân bổ thành phần.
   - 4.2 Thiết kế chi tiết: Wireframe/Mockup giao diện, biểu đồ lớp (Class diagram), biểu đồ tuần tự (Sequence diagram), ERD và bảng mô tả chi tiết các bảng CSDL.
   - 4.3 Cài đặt & Triển khai: Bảng danh sách thư viện/công cụ, thống kê/kết quả đạt được, ảnh chụp màn hình giao diện thực tế (không dán code dài vào báo cáo).
   - 4.4 Kiểm thử & Đánh giá: Bảng test case hộp đen (STT, Kịch bản, Quy trình, Kết quả mong muốn, Kết quả thực tế, Trạng thái Đạt/Không đạt), kiểm thử tương thích đa màn hình, mô hình triển khai thực tế (Localhost / Render + Railway / Docker + Kubernetes).
5. **Chương 5. Các giải pháp và đóng góp nổi bật (4–29 trang):**
   - Tách riêng 3–7 bài toán khó hoặc điểm nhấn kỹ thuật/nghiệp vụ của dự án.
   - Mỗi mục viết theo công thức 3 bước rất rõ ràng: **Đặt vấn đề / Giới thiệu bài toán → Giải pháp → Kết quả đạt được** (kèm sơ đồ hoặc số liệu đo đạc trước/sau nếu có).
6. **Chương 6. Kết luận và hướng phát triển (1–2 trang):**
   - Tổng kết kết quả đạt được (đối chiếu mục tiêu Chương 1 hoặc đối thủ thực tế) và đề xuất hướng phát triển tiếp theo.
7. **Tài liệu tham khảo:**
   - Trích dẫn chuẩn IEEE (`[1]`, `[2]`...), gồm sách chuyên ngành và tài liệu kỹ thuật chính thức (kèm ngày truy cập).

---

## 3. Phân tích chi tiết từng đồ án

### Đồ án 1: Website tìm kiếm việc làm
- **Tác giả:** Phan Chính Quốc (`quoc.pc194360@sis.hust.edu.vn`) — **GVHD:** PGS. TS. Trịnh Văn Loan
- **Ngành:** Kỹ thuật máy tính (`IT2`) — **Năm:** 07/2023 — **Độ dài:** 72 trang PDF (62 trang nội dung)
- **URL:** https://dlib.hust.edu.vn/handle/HUST/36974

**Cấu trúc từng chương:**
- **Chương 1. Giới thiệu đề tài (tr. 1–4):** Thực trạng tìm việc truyền thống vs. nền tảng số; mục tiêu & giới hạn phạm vi rõ ràng; định hướng giải pháp; bố cục đồ án.
- **Chương 2. Khảo sát và phân tích yêu cầu (tr. 5–26):** Khảo sát thị trường; 1 Use Case tổng quát + 8 Use Case phân rã (Nhà tuyển dụng & Ứng viên) + sơ đồ quy trình nghiệp vụ; 8 đặc tả Use Case; 6 nhóm yêu cầu phi chức năng (UI, bảo mật, hiệu năng, độ tin cậy, thông báo).
- **Chương 3. Công nghệ sử dụng (tr. 27–29):** C# & ASP.NET Core, MySQL, VueJS, AWS S3 & Amazon SES.
- **Chương 4. Thiết kế, triển khai và đánh giá hệ thống (tr. 30–56):**
  - *Kiến trúc:* Client–Server, VueJS MVVM, kiến trúc 3 tầng phía server (Controller–Service–Repository), biểu đồ gói.
  - *Thiết kế chi tiết:* 9 màn hình wireframe/mockup, Class diagram, ERD và lược đồ CSDL.
  - *Cài đặt:* Bảng công cụ/thư viện, bảng thống kê dòng code (~3.000 LOC server / ~3.300 LOC client), ảnh chụp màn hình sản phẩm hoàn chỉnh.
  - *Kiểm thử & Triển khai:* Bảng kiểm thử tương thích (laptop & tablet), 9 bảng test case hộp đen (Input / Expected Output / Result), hướng dẫn chạy localhost và link GitHub.
- **Chương 5. Các giải pháp và đóng góp nổi bật (tr. 57–60):** 3 cặp *Đặt vấn đề → Giải pháp & kết quả* thiên về nghiệp vụ sản phẩm (giới hạn nhóm lao động mục tiêu, hỗ trợ ứng viên mới cạnh tranh, mô hình không thu phí).
- **Chương 6. Kết luận và hướng phát triển (tr. 61)** & **Tài liệu tham khảo (tr. 62).**

**Điểm đáng học hỏi:**
- Rất phù hợp làm mẫu cho một đồ án web quy mô vừa (khoảng 60–70 trang): mạch lạc, đủ chuẩn kỹ nghệ phần mềm, không lan man.
- Không dán code thô vào báo cáo; dùng biểu đồ kiến trúc, bảng thống kê LOC, ảnh chụp UI và link repo để chứng minh kết quả.

---

### Đồ án 2: Xây dựng website bán thiết bị điện tử
- **Tác giả:** Lê Văn Phước (`phuoc.lv194140@sis.hust.edu.vn`) — **GVHD:** ThS. Nguyễn Hồng Phương
- **Ngành:** Khoa học máy tính (`IT1`) — **Năm:** 01/2026 (`ĐA1-2025`) — **Độ dài:** 69 trang PDF (58 trang nội dung)
- **URL:** https://dlib.hust.edu.vn/handle/HUST/42081

**Cấu trúc từng chương:**
- **Chương 1. Giới thiệu đề tài (tr. 1–2):** Bài toán thương mại điện tử thiết bị điện tử; mục tiêu cho người mua & quản trị viên; giới thiệu ngắn stack (ReactJS + Zustand/Yup, Laravel RESTful API, VNPAY); bố cục.
- **Chương 2. Khảo sát và phân tích yêu cầu (tr. 3–16):**
  - *Khảo sát thực tế:* Chụp và chú thích trực tiếp giao diện đối thủ (`viettelstore.vn`, `cellphones.com.vn`) để so sánh hiển thị sản phẩm, tìm kiếm/lọc, giỏ hàng/thanh toán và chat.
  - *Phân tích:* 1 Use Case tổng quát + 8 Use Case phân rã (Giỏ hàng, Đơn hàng, Thanh toán, Lịch sử đơn, Tài khoản, Quản lý sản phẩm, Quản lý đơn hàng, Thống kê) + sơ đồ quy trình đặt hàng/thanh toán.
  - *Đặc tả & Phi chức năng:* Bảng đặc tả Use Case dạng văn bản có cấu trúc + Hiệu năng, Bảo mật, Tính sẵn sàng, Responsive.
- **Chương 3. Công nghệ sử dụng (tr. 17–20):** ReactJS, Laravel, sơ đồ luồng xác thực JWT, MySQL.
- **Chương 4. Thiết kế, triển khai và đánh giá hệ thống (tr. 21–51):**
  - *Kiến trúc:* Giải thích mô hình 4 tầng, kiến trúc hệ thống cụ thể, biểu đồ gói tổng thể và riêng module Đặt hàng/Thanh toán.
  - *Thiết kế chi tiết:* Bảng quy chuẩn kích thước màn hình mục tiêu, Wireframe, Class & Sequence diagram cho luồng Đặt hàng/Thanh toán, ERD phân cụm, lược đồ vật lý và **15+ bảng từ điển dữ liệu CSDL chi tiết từng cột** (*Cột | Kiểu dữ liệu | Ràng buộc | NULL | Mô tả*).
  - *Cài đặt, Kiểm thử & Triển khai:* Bảng thư viện/công cụ, ảnh UI thực tế, bảng kiểm thử hộp đen 6 cột (*STT | Kịch bản | Quy trình | Mong muốn | Thực tế | Trạng thái*), triển khai thực tế lên cloud (Render + Railway).
- **Chương 5. Các giải pháp và đóng góp nổi bật (tr. 52–55):** 3 bài toán kỹ thuật cụ thể (*Giới thiệu bài toán → Giải pháp → Kết quả*): thiết kế CSDL cho sản phẩm đa biến thể/thuộc tính, dùng Redis Caching (kèm ảnh đo thời gian phản hồi API trước và sau khi cache), và tích hợp Google OAuth.
- **Chương 6. Kết luận và hướng phát triển (tr. 56–57)** & **Tài liệu tham khảo (tr. 58).**

**Điểm đáng học hỏi:**
- Cách khảo sát đối thủ thực tế ở Chương 2 cực kỳ trực quan và thuyết phục.
- Chương 4 trình bày CSDL rất bài bản (có từ điển từng bảng) và triển khai thật lên cloud.
- Chương 5 có số liệu đo kiểm trước/sau (latency với Redis) — rất dễ ăn điểm khi bảo vệ.
- Xưng hô nhất quán bằng *"em"* — phong cách phổ biến, tự nhiên của đồ án SoICT gần đây.

---

### Đồ án 3: Hệ thống đặt vé xem phim trực tuyến sử dụng kiến trúc microservices
- **Tác giả:** Nguyễn Đức Anh (`anh.nd214985@sis.hust.edu.vn`) — **GVHD:** TS. Nguyễn Thanh Hùng
- **Chương trình:** Công nghệ Thông tin Việt – Nhật — **Năm:** 06/2025 (`ĐA1-2025`) — **Độ dài:** 139 trang PDF (127+ trang nội dung)
- **URL:** https://dlib.hust.edu.vn/handle/HUST/42076

**Cấu trúc từng chương:**
- **Chương 1. Giới thiệu đề tài (tr. 1–4):** Bài toán tải cao khi đặt vé giờ cao điểm & hạn chế của kiến trúc Monolith; mục tiêu/phạm vi; hướng tiếp cận Microservices + Redis + WebSocket + VNPAY; bố cục.
- **Chương 2. Khảo sát và phân tích yêu cầu (tr. 5–31):** So sánh nghiệp vụ CGV & Lotte Cinema; 1 Use Case tổng quát + 11 Use Case phân rã + sơ đồ quy trình đặt vé; 7 bảng đặc tả Use Case kèm bảng mô tả dữ liệu đầu vào/hiển thị; yêu cầu phi chức năng (hiệu năng, độ tin cậy, khả năng sử dụng, bảo trì/mở rộng).
- **Chương 3. Công nghệ sử dụng (tr. 32–36):** Spring Boot & Spring Cloud, Angular, MySQL, Redis, Cloudinary, Docker, Kubernetes + mục tổng kết công nghệ.
- **Chương 4. Thiết kế, triển khai và đánh giá hệ thống (tr. 37–95):**
  - *Kiến trúc:* Lý do chọn Microservices, bảng thành phần và Package diagram cho từng microservice backend & Angular frontend, biểu đồ gói theo tính năng.
  - *Thiết kế chi tiết:* UI Mockup, Class & Sequence diagram cho các luồng cốt lõi (xem phim, đặt vé), và thiết kế **Database-per-service** cho từng dịch vụ (`user-service`, ...) kèm bảng mô tả từng trường dữ liệu.
  - *Cài đặt, Kiểm thử & Triển khai:* Danh mục thư viện Backend/Frontend đầy đủ, tổng hợp kết quả, ảnh chụp 8 luồng UI chính, bộ test case chức năng & biên (edge-case) dày dặn, mô hình triển khai trên Kubernetes kèm kết quả chạy thử nghiệm và đánh giá hạ tầng.
- **Chương 5. Các giải pháp và đóng góp nổi bật (tr. 96–124):** 7 bài toán kỹ thuật chuyên sâu: (5.1) Microservices & các mẫu thiết kế (API Gateway, Circuit Breaker), (5.2) giữ ghế thời gian thực bằng WebSocket + khóa 3 lớp, (5.3) phòng chờ ảo (Virtual Waiting Room), (5.4) sàn chuyển nhượng vé, (5.5) gợi ý phim cá nhân hóa, (5.6) Redis caching cho lịch chiếu, (5.7) check-in bằng mã QR.
- **Chương 6. Kết luận và hướng phát triển (tr. 125–126):** Đối chiếu trực tiếp kết quả với CGV/Lotte Cinema và hướng phát triển (chống bot/gian lận, đa thiết bị, khuyến mãi).
- **Tài liệu tham khảo (tr. 127+):** Kết hợp sách kinh điển (Fowler, Evans, Richardson...) và tài liệu chính hãng.

**Điểm đáng học hỏi:**
- Hình mẫu xuất sắc nếu đồ án của bạn có chiều sâu kỹ thuật doanh nghiệp (tải cao, đồng thời, microservices, DevOps/K8s).
- Vẫn giữ nguyên nguyên tắc không dán code thô: giải thích bài toán khó bằng sơ đồ trạng thái, sơ đồ tuần tự, kiến trúc và kết quả thử nghiệm.

---

## 4. Kinh nghiệm thực tế khi viết đồ án web SoICT bằng tiếng Việt

1. **Dùng template LaTeX chuẩn SoICT:** Đảm bảo có sẵn mục lục tự động có hyperlink, đánh số Hình/Bảng theo chương (`Hình 4.1`, `Bảng 2.3`), trang bìa chuẩn và danh mục từ viết tắt.
2. **Chương 3 ngắn gọn, dồn sức cho Chương 2, 4 và 5:** Hội đồng đánh giá cao việc bạn hiểu nghiệp vụ (khảo sát đối thủ thực tế ở Ch.2), thiết kế nhất quán từ Use Case → Class/Sequence → CSDL (Ch.4), và giải quyết được 2–4 bài toán kỹ thuật/nghiệp vụ có chiều sâu (Ch.5).
3. **Không dán mã nguồn dài vào báo cáo:** Thay bằng sơ đồ kiến trúc, biểu đồ gói/lớp/tuần tự, ảnh chụp màn hình UI thực tế, bảng thống kê thư viện/LOC, link GitHub và link deploy thật.
4. **Chương 5 viết theo cặp "Bài toán → Giải pháp → Kết quả":** Kể cả ứng dụng web doanh nghiệp bình thường vẫn luôn có điểm nhấn để viết ở Chương 5 (ví dụ: phân quyền phức tạp, tối ưu truy vấn/caching có đo benchmark, xử lý thanh toán/đồng thời, thiết kế dữ liệu linh hoạt, tìm kiếm/lọc nâng cao...).
5. **Kiểm thử phải có bảng rõ ràng:** Nêu rõ kịch bản, đầu vào, kết quả mong đợi, kết quả thực tế và trạng thái (`Đạt`), kèm kiểm thử tương thích giao diện (desktop/tablet/mobile) nếu là web.
