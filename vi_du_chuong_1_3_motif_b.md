# BẢN MẪU HOÀN CHỈNH THEO MOTIF B — PHẦN ĐẦU, CHƯƠNG 1 VÀ CHƯƠNG 3

> **Đề tài minh họa đồng bộ với [vi_du_chuong_2_motif_b.md](file:///Users/hunter/VisualStudio/mtkd4ser/vi_du_chuong_2_motif_b.md):** *WorkPulse – Nền tảng quản lý đề xuất mua sắm, phê duyệt ngân sách và chào giá nhà cung cấp nội bộ*.
> **Chuẩn văn phong:** Motif B (đa vai trò, nhiều phân hệ, có bảng so sánh lựa chọn công nghệ ở Chương 3 và mục `Kết chương` chuyển tiếp).

---

# [PHẦN ĐẦU — FRONT MATTER]

## Lời cảm ơn
Em xin gửi lời cảm ơn chân thành đến các thầy cô Trường Công nghệ Thông tin và Truyền thông, Đại học Bách khoa Hà Nội đã trang bị cho em nền tảng kiến thức vững chắc trong suốt quá trình học tập. Đặc biệt, em xin bày tỏ lòng biết ơn sâu sắc tới **TS. Trần Văn B**, người đã tận tình định hướng đề tài, góp ý chuyên môn và đồng hành cùng em trong suốt thời gian thực hiện đồ án tốt nghiệp. Cuối cùng, em xin cảm ơn gia đình và bạn bè đã luôn động viên, hỗ trợ để em hoàn thành đồ án này.

## Tóm tắt nội dung đồ án
Trong bối cảnh các doanh nghiệp quy mô vừa ngày càng mở rộng hoạt động, quy trình đề xuất mua sắm, thu thập báo giá và phê duyệt ngân sách theo phương pháp thủ công (qua email và bảng tính rời rạc) bộc lộ nhiều hạn chế về tốc độ xử lý, tính minh bạch cũng như khả năng kiểm soát vượt định mức chi tiêu. Đồ án này tập trung nghiên cứu, thiết kế và xây dựng **WorkPulse** — nền tảng web quản lý trọn vòng đời mua sắm nội bộ theo mô hình phân quyền đa vai trò (Nhân viên đề xuất, Trưởng bộ phận, Bộ phận Mua sắm và Kế toán trưởng).

Hệ thống được triển khai theo kiến trúc ba tầng hướng API sử dụng **NestJS (TypeScript)**, **ReactJS**, **PostgreSQL**, **Redis** và cơ chế hàng đợi bất đồng bộ để đồng bộ chứng từ với hệ thống ERP/Kế toán. Các đóng góp kỹ thuật nổi bật bao gồm cơ chế giữ chỗ ngân sách an toàn trước truy cập đồng thời, cơ chế đồng bộ chứng từ chịu lỗi theo mẫu Outbox kết hợp khóa chống trùng lặp (Idempotency Key) và nhật ký kiểm toán bất biến phục vụ tra soát minh bạch. Kết quả kiểm thử tự động và thử nghiệm triển khai cho thấy hệ thống đáp ứng đầy đủ các yêu cầu nghiệp vụ, duy trì thời gian phản hồi ổn định và sẵn sàng áp dụng vào thực tế doanh nghiệp.

## Danh mục thuật ngữ và từ viết tắt

| Viết tắt | Tên tiếng Anh | Tên tiếng Việt |
| :--- | :--- | :--- |
| API | Application Programming Interface | Giao diện lập trình ứng dụng |
| ACID | Atomicity, Consistency, Isolation, Durability | Tính nguyên tử, nhất quán, cô lập và bền vững |
| ERD | Entity Relationship Diagram | Biểu đồ thực thể – liên kết |
| ERP | Enterprise Resource Planning | Hệ thống hoạch định nguồn lực doanh nghiệp |
| JWT | JSON Web Token | Chuỗi mã hóa phục vụ xác thực người dùng |
| PO | Purchase Order | Đơn đặt hàng chính thức |
| RBAC | Role-Based Access Control | Kiểm soát truy cập theo vai trò |

---

# CHƯƠNG 1. GIỚI THIỆU ĐỀ TÀI

## 1.1. Đặt vấn đề
Hoạt động mua sắm trang thiết bị, văn phòng phẩm, phần mềm và dịch vụ thuê ngoài là một nghiệp vụ diễn ra thường xuyên tại mọi doanh nghiệp. Tuy nhiên, tại phần lớn các doanh nghiệp quy mô vừa (50–500 nhân sự), quy trình này vẫn đang được vận hành rời rạc thông qua biểu mẫu giấy, email nội bộ và tệp Excel tổng hợp thủ công.

Cách làm truyền thống này gây ra ba vấn đề lớn trong quản trị: thứ nhất, thời gian phê duyệt kéo dài do đề xuất dễ bị trôi trong hộp thư và thiếu cơ chế nhắc việc tự động; thứ hai, việc so sánh báo giá từ nhiều nhà cung cấp thiếu một chuẩn chung khiến quá trình chọn nhà cung cấp khó giải trình minh bạch; thứ ba, bộ phận kế toán không thể đối chiếu tức thời ngân sách còn lại của từng phòng ban tại thời điểm duyệt chi, dẫn đến nguy cơ vượt dự toán hoặc thất thoát dữ liệu kiểm toán khi quyết toán cuối quý.

## 1.2. Mục tiêu và phạm vi đề tài
- **Mục tiêu:** Xây dựng nền tảng web **WorkPulse** cho phép số hóa và tự động hóa khép kín quy trình mua sắm nội bộ từ khâu lập đề xuất, duyệt chuyên môn, so sánh báo giá, kiểm tra hạn mức ngân sách cho tới phát hành đơn đặt hàng (PO) và lưu vết kiểm toán.
- **Phạm vi thực hiện:**
  - Xây dựng hệ thống phân quyền 4 vai trò nội bộ (*Nhân viên đề xuất, Trưởng bộ phận, Bộ phận Mua sắm, Kế toán trưởng*).
  - Hoàn thiện 5 phân hệ lõi: Quản lý đề xuất mua sắm, Phê duyệt đa cấp, Mời chào giá & Chọn nhà cung cấp, Đối chiếu ngân sách & Đồng bộ ERP (qua cổng API mô phỏng chuẩn REST), và Báo cáo – Kiểm toán.
  - Triển khai bộ kiểm thử tự động (Unit, Feature, Integration Test) và đóng gói triển khai trên môi trường Docker.
- **Ngoài phạm vi:** Không xây dựng cổng thanh toán ngân hàng trực tiếp, không tích hợp chữ ký số vật lý (USB Token) và không phát triển ứng dụng di động native (hỗ trợ truy cập di động qua giao diện web responsive).

## 1.3. Định hướng giải pháp
Để cân bằng giữa tính chặt chẽ về tài chính và chi phí triển khai hợp lý, hệ thống được định hướng xây dựng theo kiến trúc **Client–Server tách biệt Frontend và Backend qua RESTful API**. Tầng Backend sử dụng **NestJS (TypeScript)** kết hợp **PostgreSQL** nhằm tận dụng khả năng quản lý giao dịch ACID chặt chẽ cho nghiệp vụ giữ chỗ ngân sách, đồng thời dùng **Redis** và hàng đợi **BullMQ** để xử lý các tác vụ gửi thông báo, xuất báo cáo và đồng bộ ERP bất đồng bộ. Tầng Frontend sử dụng **ReactJS** nhằm mang lại trải nghiệm thao tác nhanh, trực quan và tương thích đa thiết bị.

## 1.4. Bố cục đồ án
Báo cáo đồ án được tổ chức thành 6 chương:
- **Chương 1. Giới thiệu đề tài:** Trình bày bối cảnh bài toán, mục tiêu, phạm vi và định hướng giải pháp tổng quát.
- **Chương 2. Khảo sát và phân tích yêu cầu:** Khảo sát các nhóm giải pháp hiện có, xây dựng biểu đồ use case, quy trình nghiệp vụ, đặc tả các use case cốt lõi và yêu cầu phi chức năng *(xem chi tiết tại [vi_du_chuong_2_motif_b.md](file:///Users/hunter/VisualStudio/mtkd4ser/vi_du_chuong_2_motif_b.md))*.
- **Chương 3. Công nghệ sử dụng:** Giới thiệu tổng quan kiến trúc và phân tích so sánh cơ sở lựa chọn từng công nghệ trong hệ thống.
- **Chương 4. Thiết kế, triển khai và đánh giá hệ thống:** Trình bày thiết kế kiến trúc, thiết kế chi tiết (giao diện, lớp, tuần tự, CSDL), kết quả xây dựng, kiểm thử tự động và triển khai thực tế.
- **Chương 5. Các giải pháp và đóng góp nổi bật:** Phân tích sâu ba bài toán kỹ thuật trọng tâm về toàn vẹn ngân sách, đồng bộ chịu lỗi và kiểm toán bất biến.
- **Chương 6. Kết luận và hướng phát triển:** Tổng kết kết quả đạt được và đề xuất lộ trình mở rộng hệ thống trong tương lai.

---

# CHƯƠNG 3. CÔNG NGHỆ SỬ DỤNG

## 3.1. Tổng quan kiến trúc hệ thống
Từ các yêu cầu về phân quyền đa vai trò, toàn vẹn dữ liệu tài chính và khả năng tích hợp hệ thống ngoài đã phân tích ở Chương 2, hệ thống **WorkPulse** được tổ chức theo kiến trúc phân tách rõ ràng giữa ứng dụng giao diện (SPA), máy chủ nghiệp vụ (API Server), bộ xử lý tác vụ nền (Background Worker) và tầng lưu trữ dữ liệu (`Hình 3.1`).

```mermaid
flowchart LR
    FE["Frontend SPA\n(ReactJS + TypeScript)"] -->|HTTPS / REST + JWT| API["Backend API Server\n(NestJS)"]
    API --> PG[("PostgreSQL 16\n(Dữ liệu chính & Outbox)")]
    API --> RD[("Redis 7\n(Cache & Queue)")]
    RD --> WK["Background Worker\n(BullMQ)"]
    WK -->|REST + Idempotency Key| ERP["Cổng ERP / Kế toán"]
    WK --> MAIL["Dịch vụ Email / SMTP"]
    API --> S3["MinIO / S3\n(Tệp báo giá PDF)"]
```
*Hình 3.1. Tổng quan kiến trúc công nghệ của hệ thống WorkPulse*

## 3.2. Nền tảng Backend và Quản trị dữ liệu
Tầng Backend đảm nhiệm toàn bộ nghiệp vụ phê duyệt đa cấp, tính toán đối chiếu ngân sách và kiểm soát phân quyền. Để lựa chọn framework phù hợp nhất với quy mô đồ án và tính chất nghiệp vụ tài chính, `Bảng 3.1` so sánh ba ứng viên phổ biến hiện nay.

**Bảng 3.1. So sánh các nền tảng Backend ứng viên**

| Tiêu chí | NestJS (Node.js/TS) | Laravel (PHP) | Spring Boot (Java) |
| :--- | :--- | :--- | :--- |
| Kiến trúc module & phân tầng | Rất rõ ràng (DI, Module) | Tốt (MVC chuẩn) | Rất chặt chẽ |
| Kiểm soát kiểu dữ liệu (Type safety) | Mạnh (TypeScript đồng bộ FE) | Trung bình (PHP typing) | Rất mạnh (Java) |
| Tốc độ phát triển & tài nguyên chạy | Nhanh, tiêu thụ RAM nhẹ | Rất nhanh, nhẹ | Chậm hơn, tốn RAM hơn |
| Hỗ trợ hàng đợi bất đồng bộ & ORM | BullMQ + Prisma/TypeORM tốt | Laravel Queue + Eloquent rất tốt | RabbitMQ/Kafka + JPA |

Qua so sánh, em lựa chọn **NestJS (TypeScript)** kết hợp **Prisma ORM** vì kiến trúc Dependency Injection và phân chia module rất phù hợp cho hệ thống nhiều phân hệ nghiệp vụ; đồng thời việc dùng chung TypeScript giữa Backend và Frontend giúp đồng bộ hóa kiểu dữ liệu DTO, giảm thiểu lỗi sai lệch định dạng API trong quá trình phát triển.

## 3.3. Nền tảng Frontend và Trải nghiệm người dùng
Giao diện của WorkPulse chứa nhiều bảng dữ liệu so sánh báo giá, biểu mẫu nhiều dòng hạng mục và biểu đồ ngân sách. `Bảng 3.2` trình bày so sánh ba thư viện/framework Frontend tiêu biểu.

**Bảng 3.2. So sánh các nền tảng Frontend ứng viên**

| Tiêu chí | ReactJS (+ TypeScript) | VueJS 3 | Angular |
| :--- | :--- | :--- | :--- |
| Hệ sinh thái UI doanh nghiệp | Rất phong phú (Ant Design, TanStack Table) | Phong phú | Đầy đủ nhưng nặng hơn |
| Đường cong học tập & tốc độ làm | Linh hoạt, cộng đồng lớn | Nhanh, dễ tiếp cận | Cao, nhiều boilerplate |
| Tối ưu quản lý trạng thái server | Rất mạnh với TanStack Query | Tốt (Pinia) | Tốt (RxJS) |

Em lựa chọn **ReactJS (TypeScript)** kết hợp **TanStack Query** (đồng bộ cache dữ liệu phía client và tự động làm mới trạng thái chờ duyệt) và **Ant Design / Tailwind CSS** nhằm rút ngắn thời gian xây dựng các bảng so sánh báo giá phức tạp, biểu mẫu động và giao diện duyệt nhanh trên di động.

## 3.4. Hệ quản trị cơ sở dữ liệu PostgreSQL và Redis
- **PostgreSQL 16:** Được chọn làm cơ sở dữ liệu quan hệ chính nhờ tuân thủ nghiêm ngặt chuẩn ACID, hỗ trợ mạnh cơ chế khóa mức dòng (`SELECT ... FOR UPDATE`) và các ràng buộc kiểm tra (`CHECK CONSTRAINT`) phục vụ trực tiếp bài toán chống trừ vượt hạn mức ngân sách khi nhiều quản lý duyệt chi đồng thời.
- **Redis 7:** Đóng hai vai trò song song: (1) lưu bộ nhớ đệm (cache) cho danh mục phòng ban, hạn mức ngân sách đọc thường xuyên và danh sách thu hồi token đăng xuất; (2) làm kho lưu trữ trung gian (broker) cho hàng đợi tác vụ nền BullMQ.

## 3.5. Hàng đợi bất đồng bộ và Lưu trữ tệp
- **BullMQ:** Quản lý các công việc nền như gửi email nhắc duyệt, kết xuất tệp báo cáo Excel/PDF dung lượng lớn và gọi API đồng bộ sang Cổng ERP với cơ chế tự động thử lại khi gặp lỗi mạng (exponential backoff).
- **MinIO (tương thích S3):** Lưu trữ tách biệt các tệp báo giá PDF và tài liệu giải trình, cấp quyền tải xuống thông qua đường dẫn ký tạm thời (presigned URL) có thời hạn nhằm đảm bảo bảo mật tài liệu tài chính.

## 3.6. Các công cụ và thư viện hỗ trợ chuyên sâu
- **Jest & Supertest:** Thực thi kiểm thử đơn vị (Unit Test) và kiểm thử tích hợp API (Integration Test) tự động.
- **Docker & Docker Compose:** Đóng gói nhất quán toàn bộ môi trường gồm Backend, Frontend, PostgreSQL, Redis và MinIO.
- **Swagger (OpenAPI 3.0):** Tự động sinh tài liệu đặc tả API phục vụ phối hợp kiểm thử giữa Frontend và Backend.

## 3.7. Kết chương
Chương 3 đã trình bày tổng quan kiến trúc công nghệ cùng các phân tích so sánh làm cơ sở lựa chọn bộ công nghệ chủ đạo (NestJS, ReactJS, PostgreSQL, Redis, BullMQ và Docker). Sự kết hợp này đáp ứng đồng thời hai yêu cầu cốt lõi của nền tảng WorkPulse: đảm bảo tính chặt chẽ tuyệt đối cho giao dịch ngân sách và duy trì khả năng mở rộng, xử lý bất đồng bộ ổn định. Đây là tiền đề kỹ thuật để triển khai thiết kế chi tiết và xây dựng hệ thống ở Chương 4.
