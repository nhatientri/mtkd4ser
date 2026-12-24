# BẢN MẪU HOÀN CHỈNH THEO MOTIF B — CHƯƠNG 4, CHƯƠNG 5, CHƯƠNG 6 & TÀI LIỆU THAM KHẢO

> **Đề tài minh họa đồng bộ với [vi_du_chuong_1_3_motif_b.md](file:///Users/hunter/VisualStudio/mtkd4ser/vi_du_chuong_1_3_motif_b.md) và [vi_du_chuong_2_motif_b.md](file:///Users/hunter/VisualStudio/mtkd4ser/vi_du_chuong_2_motif_b.md):** *WorkPulse – Nền tảng quản lý đề xuất mua sắm, phê duyệt ngân sách và chào giá nhà cung cấp nội bộ*.
> **Chuẩn văn phong:** Motif B (Kiến trúc + Thiết kế chi tiết + Xây dựng + **Kiểm thử tự động** + Triển khai ở Ch.4; **Trade-off → Solution → Benchmark** ở Ch.5; Kết luận & IEEE References ở Ch.6).

---

# CHƯƠNG 4. THIẾT KẾ, TRIỂN KHAI VÀ ĐÁNH GIÁ HỆ THỐNG

## 4.1. Thiết kế kiến trúc
Hệ thống áp dụng **kiến trúc ba tầng hướng API (Three-Tier API-Driven Architecture)**, loại bỏ tầng View phía server để tách biệt hoàn toàn giao diện người dùng (SPA) và logic nghiệp vụ:
- **Tầng trình diễn (Presentation Tier):** Ứng dụng ReactJS giao tiếp qua HTTPS/JSON, quản lý phiên đăng nhập bằng JWT và kiểm soát hiển thị menu theo vai trò.
- **Tầng nghiệp vụ (Application Tier):** Máy chủ NestJS tổ chức theo mô hình phân lớp *Controller → Guard/Interceptor → Service → Repository*, chia thành các module nghiệp vụ độc lập (`auth`, `requests`, `approvals`, `quotations`, `budgets`, `erp-sync`, `audit`).
- **Tầng dữ liệu (Data Tier):** PostgreSQL lưu trữ dữ liệu quan hệ chuẩn hóa, Redis phục vụ caching/queue và MinIO lưu tệp đính kèm.

Biểu đồ gói tổng thể của tầng Backend được thể hiện trong `Hình 4.1`.

```mermaid
flowchart TB
    subgraph API["WorkPulse Backend (NestJS)"]
        direction LR
        M1["Auth & RBAC Module"]
        M2["PurchaseRequest Module"]
        M3["ApprovalWorkflow Module"]
        M4["Quotation & Vendor Module"]
        M5["Budget & PO Module"]
        M6["ERPSync & Audit Module"]
    end
    M2 --> M3
    M3 --> M4
    M4 --> M5
    M5 --> M6
    M1 -.-> M2
    M1 -.-> M3
    M1 -.-> M4
    M1 -.-> M5
```
*Hình 4.1. Biểu đồ gói các module nghiệp vụ phía Backend*

---

## 4.2. Thiết kế chi tiết

### 4.2.1. Thiết kế giao diện (Wireframe / Mockup)
Giao diện được thiết kế theo nguyên tắc ưu tiên mật độ thông tin rõ ràng cho nghiệp vụ doanh nghiệp, sử dụng thanh điều hướng bên trái theo vai trò và thanh trạng thái tiến độ (stepper) ở đầu mỗi đề xuất:
- **Màn hình Bảng so sánh chào giá (`Hình 4.2`):** Trình bày các nhà cung cấp theo cột song song với các dòng tiêu chí (đơn giá từng hạng mục, tổng tiền, thời hạn giao hàng, bảo hành), tự động tô màu phương án có tổng chi phí thấp nhất.
- **Màn hình Duyệt ngân sách (`Hình 4.3`):** Hiển thị đồng thời chi tiết phương án chốt mua bên trái và thanh tiến độ dự toán còn lại của phòng ban bên phải giúp Kế toán trưởng ra quyết định nhanh.

*(Ghi chú: Trong đồ án thật, chèn 2–3 ảnh wireframe Figma tại đây.)*

### 4.2.2. Thiết kế lớp và biểu đồ tuần tự
Để tránh dàn trải toàn bộ các lớp CRUD cơ bản, mục này tập trung vào biểu đồ tuần tự cho hai luồng nghiệp vụ phức tạp nhất: **Duyệt chi & Giữ chỗ ngân sách (`Hình 4.4`)** và **Đồng bộ chứng từ ERP bất đồng bộ (`Hình 4.5`)**.

```mermaid
sequenceDiagram
    actor KT as Kế toán trưởng
    participant API as BudgetController
    participant SVC as ApprovalService
    participant DB as PostgreSQL
    participant Q as BullMQ / Outbox

    KT->>API: POST /requests/{id}/approve-budget
    API->>SVC: approveAndIssuePO(requestId, actorId)
    SVC->>DB: BEGIN TRANSACTION
    SVC->>DB: SELECT * FROM department_budgets WHERE dept_id = ? FOR UPDATE
    DB-->>SVC: Trả về bản ghi ngân sách (đã khóa dòng)
    alt Đủ ngân sách khả dụng
        SVC->>DB: UPDATE department_budgets SET reserved_amount += total
        SVC->>DB: INSERT INTO purchase_orders (...)
        SVC->>DB: INSERT INTO outbox_events (type='ERP_SYNC', payload)
        SVC->>DB: INSERT INTO audit_logs (...)
        SVC->>DB: COMMIT
        SVC->>Q: Enqueue sync job
        API-->>KT: 200 OK (Mã PO + Đã duyệt chi)
    else Vượt hạn mức ngân sách
        SVC->>DB: ROLLBACK
        API-->>KT: 409 Conflict (Vượt hạn mức dự toán)
    end
```
*Hình 4.4. Biểu đồ tuần tự luồng Đối chiếu ngân sách và Phát hành PO*

```mermaid
sequenceDiagram
    participant WK as ERPSyncWorker
    participant DB as PostgreSQL
    participant ERP as Cổng ERP / Kế toán

    WK->>DB: Đọc sự kiện Outbox (status = PENDING)
    WK->>ERP: POST /erp/v1/purchase-orders (Header: Idempotency-Key)
    alt Thành công (HTTP 200/201)
        ERP-->>WK: Trả về erp_voucher_code
        WK->>DB: UPDATE purchase_orders SET erp_code = ?, sync_status = 'SYNCED'
        WK->>DB: UPDATE outbox_events SET status = 'DONE'
    else Lỗi mạng / Timeout (HTTP 5xx)
        ERP-->>WK: Timeout / 503
        WK->>DB: Tăng retry_count, đặt lịch thử lại (Exponential Backoff)
    end
```
*Hình 4.5. Biểu đồ tuần tự luồng Đồng bộ chứng từ sang Cổng ERP*

### 4.2.3. Thiết kế cơ sở dữ liệu
Cơ sở dữ liệu quan hệ gồm 11 bảng chính, chuẩn hóa đến dạng chuẩn 3 (3NF) nhằm tránh dư thừa dữ liệu tài chính (`Hình 4.6`).

```mermaid
erDiagram
    DEPARTMENTS ||--o{ USERS : "co"
    DEPARTMENTS ||--o{ DEPARTMENT_BUDGETS : "quan_ly"
    USERS ||--o{ PURCHASE_REQUESTS : "tao"
    PURCHASE_REQUESTS ||--o{ REQUEST_ITEMS : "gom"
    PURCHASE_REQUESTS ||--o{ QUOTATIONS : "nhan"
    VENDORS ||--o{ QUOTATIONS : "gui"
    PURCHASE_REQUESTS ||--o| PURCHASE_ORDERS : "sinh"
    PURCHASE_REQUESTS ||--o{ AUDIT_LOGS : "luu_vet"
```
*Hình 4.6. Biểu đồ thực thể – liên kết (ERD) cốt lõi của hệ thống WorkPulse*

`Bảng 4.1` mô tả chi tiết cấu trúc của bảng `department_budgets` (bảng trọng tâm kiểm soát hạn mức chi tiêu) làm đại diện cho từ điển dữ liệu hệ thống.

**Bảng 4.1. Mô tả cấu trúc bảng `department_budgets`**

| Tên cột | Kiểu dữ liệu | Ràng buộc | NULL | Mô tả |
| :--- | :--- | :--- | :---: | :--- |
| `id` | UUID | PK | Không | Mã định danh bản ghi ngân sách |
| `department_id` | UUID | FK (`departments.id`) | Không | Phòng ban sở hữu ngân sách |
| `fiscal_quarter` | VARCHAR(10) | UNIQUE kèm `department_id` | Không | Kỳ ngân sách (ví dụ `2026-Q1`) |
| `allocated_amount` | NUMERIC(15,2) | CHECK (`>= 0`) | Không | Tổng hạn mức được cấp |
| `reserved_amount` | NUMERIC(15,2) | CHECK (`>= 0`) | Không | Số tiền đã giữ chỗ cho PO đang chạy |
| `spent_amount` | NUMERIC(15,2) | CHECK (`>= 0`) | Không | Số tiền đã hoàn tất giải ngân |
| `updated_at` | TIMESTAMPTZ | DEFAULT NOW() | Không | Thời điểm cập nhật gần nhất |

*(Ràng buộc mức bảng: `CHECK (reserved_amount + spent_amount <= allocated_amount)` bảo vệ tuyệt đối ở tầng CSDL.)*

---

## 4.3. Xây dựng ứng dụng

### 4.3.1. Công cụ và thư viện chính
`Bảng 4.2` tổng hợp các thư viện cốt lõi được sử dụng trong quá trình xây dựng ứng dụng.

**Bảng 4.2. Danh mục thư viện và công cụ xây dựng hệ thống**

| Phân hệ | Thư viện / Công cụ | Phiên bản | Mục đích sử dụng |
| :--- | :--- | :---: | :--- |
| Backend | `@nestjs/core`, `@nestjs/jwt` | 10.x | Khung ứng dụng API và xác thực JWT |
| Backend | `prisma` | 5.x | ORM quản lý schema, migration và transaction |
| Backend | `bullmq`, `ioredis` | 5.x | Hàng đợi tác vụ nền và kết nối Redis |
| Frontend | `react`, `typescript`, `vite` | 18.x / 5.x | Xây dựng giao diện SPA và đóng gói build |
| Frontend | `@tanstack/react-query`, `antd` | 5.x | Quản lý trạng thái server và bộ thành phần UI |
| Kiểm thử | `jest`, `supertest` | 29.x / 6.x | Kiểm thử đơn vị và kiểm thử tích hợp API |

### 4.3.2. Kết quả giao diện và thống kê mã nguồn
Hệ thống đã hoàn thiện đầy đủ các màn hình cho cả 4 vai trò (tổng cộng 16 màn hình chức năng). Thay vì trình bày mã nguồn thô, `Bảng 4.3` thống kê quy mô mã nguồn đã triển khai *(kèm ảnh chụp giao diện thực tế trong bản nộp chính thức)*.

**Bảng 4.3. Thống kê quy mô mã nguồn dự án WorkPulse**

| Thành phần | Ngôn ngữ chính | Số tệp nguồn | Số dòng mã (LOC) | Ghi chú |
| :--- | :--- | :---: | :---: | :--- |
| Backend API & Worker | TypeScript | 84 | ~5.400 | Gồm 6 module nghiệp vụ + Prisma schema |
| Frontend SPA | TypeScript / TSX | 72 | ~4.800 | Gồm 16 màn hình và 28 component dùng chung |
| Bộ kiểm thử tự động | TypeScript | 19 | ~1.650 | Unit Test, Feature Test, Concurrency Test |

---

## 4.4. Kiểm thử

### 4.4.1. Thiết kế kịch bản kiểm thử tự động
Thay vì chỉ thực hiện kiểm thử thủ công rời rạc, em xây dựng bộ kiểm thử tự động tập trung vào **ba nhóm luồng có rủi ro tài chính cao nhất**:
1. **Kiểm thử đơn vị (Unit Test — Quy tắc phân quyền & Chống xung đột lợi ích):** Kiểm tra các hàm tính tổng dự toán, quy tắc định tuyến cấp duyệt theo ngưỡng giá trị và đảm bảo hệ thống từ chối khi người duyệt trùng với người khởi tạo đề xuất.
2. **Kiểm thử chức năng API (Feature Test — Toàn vòng đời đề xuất):** Sử dụng Supertest chạy xuyên suốt luồng từ `UC001` → `UC004` trên cơ sở dữ liệu kiểm thử độc lập, xác minh chuyển đổi trạng thái hợp lệ và từ chối các thao tác vượt quyền (HTTP 403).
3. **Kiểm thử tích hợp & Đồng thời (Integration & Concurrency Test):** Giả lập 20 yêu cầu duyệt chi gửi đồng thời vào cùng một quỹ ngân sách chỉ đủ chi cho 1 yêu cầu, kết hợp giả lập (mock) Cổng ERP trả lỗi `503 Service Unavailable` để kiểm chứng cơ chế thử lại và không sinh chứng từ trùng lặp.

### 4.4.2. Tổng hợp kết quả kiểm thử
Toàn bộ bộ kiểm thử được chạy tự động bằng Jest. `Bảng 4.4` tổng hợp kết quả thực thi trên phiên bản hoàn thiện.

**Bảng 4.4. Tổng hợp kết quả chạy bộ kiểm thử tự động**

| Nhóm kiểm thử | Số bộ test (Suites) | Số ca kiểm thử (Cases) | Số ca Đạt | Tỷ lệ đạt | Độ phủ dòng (Coverage) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Unit Test (Nghiệp vụ & RBAC) | 9 | 42 | 42 | 100% | 89% |
| Feature Test (Luồng API E2E) | 6 | 28 | 28 | 100% | 84% |
| Integration & Concurrency Test | 4 | 14 | 14 | 100% | 81% |
| **Tổng cộng** | **19** | **84** | **84** | **100%** | **86%** |

---

## 4.5. Triển khai
Toàn bộ hệ thống được đóng gói bằng **Docker Compose** (gồm 5 container: `workpulse-web`, `workpulse-api`, `workpulse-worker`, `postgres`, `redis`, `minio`) và triển khai thử nghiệm trên máy chủ VPS cấu hình `2 vCPU, 4 GB RAM, Ubuntu 22.04` với Nginx làm Reverse Proxy hỗ trợ HTTPS. `Bảng 4.5` ghi nhận kết quả đo thử nghiệm vận hành với công cụ `k6` ở mức 50 người dùng ảo truy cập đồng thời.

**Bảng 4.5. Kết quả đo kiểm hiệu năng vận hành trên môi trường triển khai**

| Kịch bản đo | Số yêu cầu | Thời gian phản hồi TB | P95 Latency | Tỷ lệ lỗi |
| :--- | :---: | :---: | :---: | :---: |
| Tải danh sách chờ duyệt (có cache/index) | 1.000 | 74 ms | 142 ms | 0% |
| Xem bảng so sánh báo giá (5 NCC) | 500 | 118 ms | 215 ms | 0% |
| Duyệt chi & giữ chỗ ngân sách (ghi DB) | 200 | 165 ms | 310 ms | 0% |

---

# CHƯƠNG 5. CÁC GIẢI PHÁP VÀ ĐÓNG GÓP NỔI BẬT

## 5.1. Cơ chế khóa bi quan và giữ chỗ ngân sách chống vượt hạn mức
- **Bài toán và đánh đổi (Trade-off):** Trong giai đoạn cuối quý, nhiều đề xuất mua sắm thuộc cùng một phòng ban có thể được Kế toán trưởng hoặc người được ủy quyền phê duyệt gần như cùng lúc. Nếu chỉ kiểm tra số dư ngân sách ở tầng ứng dụng trước khi cập nhật, hiện tượng tranh chấp đồng thời (race condition) có thể làm tổng số tiền đã duyệt vượt quá hạn mức cho phép. Ngược lại, nếu khóa toàn bộ bảng ngân sách ở mức `SERIALIZABLE` rộng, thông lượng của các phòng ban khác sẽ bị giảm mạnh.
- **Giải pháp kiến trúc:** Hệ thống áp dụng **khóa bi quan mức dòng (`SELECT ... FOR UPDATE`)** kết hợp **ràng buộc kiểm tra ở tầng cơ sở dữ liệu** (`CHECK (reserved_amount + spent_amount <= allocated_amount)`). Khóa chỉ tác động lên đúng 1 bản ghi ngân sách của phòng ban liên quan trong khoảng thời gian giao dịch ngắn, cho phép các phòng ban khác duyệt chi song song hoàn toàn độc lập.
- **Kết quả thực nghiệm:** Khi chạy kiểm thử bắn đồng thời 20 yêu cầu duyệt chi trị giá 60 triệu đồng vào một quỹ còn lại đúng 100 triệu đồng, hệ thống chỉ cho phép duy nhất **1 yêu cầu thành công**, 19 yêu cầu còn lại trả về `HTTP 409 Conflict` hợp lệ, độ trễ P95 vẫn giữ ở mức **310 ms** và không phát sinh bất kỳ sai lệch số dư nào.

## 5.2. Đồng bộ chứng từ ERP chịu lỗi theo mẫu Transactional Outbox và Idempotency Key
- **Bài toán và đánh đổi:** Việc gọi trực tiếp API của Cổng ERP ngay trong luồng duyệt chi tạo ra sự phụ thuộc chặt chẽ (tight coupling): nếu hệ thống ERP phản hồi chậm hoặc bảo trì tạm thời, người dùng sẽ bị treo giao diện, thậm chí xảy ra tình trạng dữ liệu đã lưu trên WorkPulse nhưng thất lạc phía ERP (hoặc ngược lại, thử lại gây tạo trùng 2 chứng từ kế toán).
- **Giải pháp kiến trúc:** Áp dụng mẫu **Transactional Outbox** kết hợp **Idempotency Key**. Trong cùng một giao dịch PostgreSQL khi tạo PO, hệ thống ghi thêm một bản ghi sự kiện vào bảng `outbox_events` kèm mã khóa duy nhất `po_id`. Tiến trình nền BullMQ đọc sự kiện này và gửi sang ERP với header `Idempotency-Key`, tự động thử lại theo cấp số nhân nếu gặp lỗi mạng.
- **Kết quả thực nghiệm:** Thời gian phản hồi thao tác bấm duyệt chi phía giao diện giảm từ **~1.8 giây** (khi gọi ERP đồng bộ) xuống còn **165 ms** (giảm ~90% độ trễ cảm nhận). Trong kịch bản giả lập Cổng ERP ngắt kết nối 60 giây rồi phục hồi, **100% (50/50) chứng từ** được đồng bộ thành công sau khi phục hồi và **0 chứng từ bị trùng lặp**.

## 5.3. Nhật ký kiểm toán bất biến và kiểm soát chống xung đột lợi ích
- **Bài toán:** Trong quy trình tài chính nội bộ, dữ liệu lịch sử duyệt chi nếu cho phép chỉnh sửa hoặc xóa sẽ mất giá trị pháp lý khi kiểm toán; ngoài ra, nhân sự kiêm nhiệm nhiều vai trò có thể vô tình hoặc cố ý tự phê duyệt đề xuất của chính mình.
- **Giải pháp:** Tách riêng bảng `audit_logs` theo nguyên tắc **chỉ ghi thêm (append-only)** thông qua quyền hạn tài khoản CSDL (thu hồi quyền `UPDATE` và `DELETE` ở mức ứng dụng), lưu chụp ảnh (snapshot) trạng thái trước/sau dạng `JSONB`. Đồng thời, lớp Guard/Policy ở Backend cưỡng chế quy tắc `approver_id != requester_id` ở mọi cấp duyệt.
- **Kết quả đạt được:** Toàn bộ 100% thao tác chuyển trạng thái đề xuất và ngân sách đều có thể truy vết nguyên trạng theo dòng thời gian, đồng thời các ca kiểm thử vượt quyền và tự phê duyệt đều bị chặn tuyệt đối ở tầng API.

## 5.4. Kết luận chương
Chương 5 đã trình bày ba giải pháp kỹ thuật trọng tâm giúp WorkPulse không chỉ dừng ở một ứng dụng CRUD thông thường mà đáp ứng được các yêu cầu khắt khe về tính toàn vẹn tài chính, khả năng chịu lỗi khi tích hợp hệ thống ngoài và độ minh bạch kiểm toán. Các kết quả đo kiểm thực nghiệm đều xác nhận tính hiệu quả của từng phương án thiết kế.

---

# CHƯƠNG 6. KẾT LUẬN VÀ HƯỚNG PHÁT TRIỂN

## 6.1. Kết luận
Đồ án đã hoàn thành mục tiêu xây dựng nền tảng quản lý đề xuất mua sắm, phê duyệt ngân sách và chào giá nhà cung cấp nội bộ **WorkPulse** đáp ứng đầy đủ phạm vi đề ra ở Chương 1. Hệ thống đã triển khai hoàn chỉnh 5 phân hệ nghiệp vụ phục vụ 4 vai trò nội bộ, hoàn thiện 84 ca kiểm thử tự động đạt tỷ lệ 100% với độ phủ mã 86%, đồng thời chứng minh được khả năng xử lý an toàn các bài toán đồng thời ngân sách và đồng bộ chịu lỗi với Cổng ERP.

Bên cạnh những kết quả đạt được, hệ thống vẫn còn một số hạn chế nhất định như chưa tích hợp trực tiếp chữ ký số doanh nghiệp (CA) trên tệp PO xuất ra và mới chỉ kiểm thử đồng bộ trên cổng ERP mô phỏng chuẩn REST thay vì kết nối trực tiếp vào một hệ thống SAP/MISA đang vận hành thực tế.

## 6.2. Hướng phát triển
Trong giai đoạn tiếp theo, hệ thống có thể mở rộng theo các hướng sau:
- **Tích hợp chữ ký số và hóa đơn điện tử:** Cho phép ký số trực tiếp lên đơn đặt hàng (PO) và tự động đọc/đối chiếu hóa đơn điện tử XML từ nhà cung cấp.
- **Cổng thông tin dành riêng cho Nhà cung cấp (Vendor Portal):** Cho phép nhà cung cấp đăng nhập gửi báo giá trực tiếp lên hệ thống thay vì qua Bộ phận Mua sắm nhập hộ.
- **Ứng dụng phân tích chi tiêu thông minh:** Tự động phát hiện bất thường về đơn giá so với lịch sử mua hàng trước đó và gợi ý nhà cung cấp có điểm đánh giá giao hàng cao nhất.

---

# TÀI LIỆU THAM KHẢO

- `[1]` M. Fowler, *Patterns of Enterprise Application Architecture*, Addison-Wesley Professional, 2002.
- `[2]` C. Richardson, *Microservices Patterns: With examples in Java*, Manning Publications, 2018.
- `[3]` NestJS Documentation, *NestJS — A progressive Node.js framework*, https://docs.nestjs.com/ (truy cập ngày 15/12/2025).
- `[4]` PostgreSQL Global Development Group, *PostgreSQL 16 Documentation — Concurrency Control*, https://www.postgresql.org/docs/16/mvcc.html (truy cập ngày 15/12/2025).
- `[5]` Prisma Data, Inc., *Prisma ORM Documentation — Transactions and batch queries*, https://www.prisma.io/docs/ (truy cập ngày 18/12/2025).
- `[6]` BullMQ Documentation, *Message Queue and Batch processing for NodeJS and Python based on Redis*, https://docs.bullmq.io/ (truy cập ngày 18/12/2025).
