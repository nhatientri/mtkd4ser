# CHƯƠNG 2. KHẢO SÁT VÀ PHÂN TÍCH YÊU CẦU *(Bản mẫu hoàn chỉnh theo Motif B — Nội dung gốc 100%)*

> **Ghi chú sử dụng:** Đây là bản viết hoàn chỉnh áp dụng đúng **Motif B** (phù hợp cho **nền tảng doanh nghiệp đa vai trò, nhiều phân hệ nghiệp vụ**), minh họa bằng đề tài giả lập: *WorkPulse – Nền tảng quản lý đề xuất mua sắm, phê duyệt ngân sách và chào giá nhà cung cấp nội bộ*. Dùng làm ví dụ đối chiếu trực tiếp (few-shot reference) cùng với [so_sanh_motif_soict.md](file:///Users/hunter/VisualStudio/mtkd4ser/so_sanh_motif_soict.md).

---

## 2.1. Khảo sát hiện trạng

### 2.1.1. Phân tích các giải pháp hiện có

Trong thực tế vận hành tại các doanh nghiệp quy mô vừa và lớn, quy trình đề xuất mua sắm, duyệt chi và lựa chọn nhà cung cấp hiện đang được triển khai theo ba nhóm giải pháp chính sau đây:

1. **Nhóm công cụ văn phòng thủ công (Email, Excel, Google Forms):** Nhiều doanh nghiệp vừa và nhỏ vẫn tiếp nhận yêu cầu mua sắm thông qua biểu mẫu trực tuyến hoặc tệp bảng tính gửi qua email nội bộ. Ưu điểm của cách làm này là chi phí triển khai gần như bằng không và nhân viên không mất thời gian đào tạo. Tuy nhiên, dữ liệu bị phân tán trên nhiều luồng thư điện tử khiến việc tra cứu trạng thái phê duyệt rất chậm, dễ thất lạc báo giá, khó kiểm soát định mức ngân sách theo thời gian thực và hoàn toàn thiếu dấu vết kiểm toán (audit trail) khi cần đối soát cuối kỳ.
2. **Nhóm hệ thống ERP mua sắm quy mô lớn (SAP Ariba, Oracle Procurement Cloud):** Đây là các nền tảng doanh nghiệp toàn diện hỗ trợ trọn vòng đời mua hàng từ lập kế hoạch ngân sách, quản lý hợp đồng cho tới thanh toán quốc tế. Mặc dù đáp ứng rất cao về tính chặt chẽ và bảo mật, nhóm giải pháp này có chi phí bản quyền và tư vấn triển khai quá lớn, thời gian tích hợp kéo dài nhiều tháng và giao diện vận hành phức tạp, gây dư thừa đáng kể so với nhu cầu thực tế của các doanh nghiệp vừa tại Việt Nam.
3. **Nhóm nền tảng duyệt đề xuất chung (Base Request, Kissflow):** Các công cụ quản lý quy trình (workflow) cho phép thiết kế luồng phê duyệt nhiều cấp khá linh hoạt và có giao diện trực quan. Tuy vậy, do được thiết kế tổng quát cho mọi loại đơn từ (nghỉ phép, công tác, tạm ứng), chúng thiếu các nghiệp vụ chuyên sâu của bài toán mua sắm như so sánh bảng chào giá từ nhiều nhà cung cấp trên cùng một tiêu chí, tự động khóa hạn mức ngân sách theo phòng ban hoặc đồng bộ dữ liệu chứng từ sang hệ thống kế toán.

---

### 2.1.2. Bảng so sánh và đánh giá

Từ kết quả phân tích ba nhóm giải pháp trên, `Bảng 2.1` tổng hợp so sánh trực tiếp với định hướng của hệ thống đề xuất **WorkPulse**.

**Bảng 2.1. So sánh các nhóm giải pháp quản lý mua sắm nội bộ hiện có**

| Tiêu chí đánh giá | Email / Excel | SAP Ariba | Base Request | WorkPulse (Đề xuất) |
| :--- | :--- | :--- | :--- | :--- |
| Chi phí triển khai & vận hành | Rất thấp | Rất cao | Trung bình | Thấp, phù hợp DN vừa |
| Luồng phê duyệt đa cấp theo hạn mức | Thủ công, dễ sót | Đầy đủ | Tốt | Tự động theo hạn mức chi |
| So sánh chào giá nhiều nhà cung cấp | Tổng hợp tay | Chuyên sâu | Không hỗ trợ | Bảng đối chiếu tập trung |
| Kiểm soát ngân sách theo thời gian thực | Không có | Đầy đủ | Rất hạn chế | Cảnh báo & giữ chỗ ngân sách |
| Lưu vết lịch sử kiểm toán (Audit Trail) | Rời rạc | Chặt chẽ | Mức cơ bản | Lưu vết đầy đủ theo từng bước |
| Tích hợp đồng bộ hệ thống kế toán | Nhập lại tay | Phức tạp | Qua webhook rời | API chuẩn hóa với cổng ERP |

---

### 2.1.3. Xác định bài toán và các tính năng quan trọng

Qua bảng đánh giá có thể thấy khoảng trống rõ rệt nằm ở phân khúc doanh nghiệp quy mô từ 50 đến 500 nhân sự: cần một quy trình mua sắm đủ chặt chẽ để chống thất thoát và vượt ngân sách, nhưng phải đủ gọn nhẹ để triển khai nhanh với chi phí hợp lý. Do đó, hệ thống **WorkPulse** tập trung giải quyết bốn trụ cột nghiệp vụ sau:

- **Chuẩn hóa quy trình lập và phê duyệt đề xuất đa cấp:** Tự động định tuyến đề xuất theo phòng ban và ngưỡng giá trị (Trưởng bộ phận → Bộ phận Mua sắm → Kế toán trưởng).
- **Quản lý chào giá và lựa chọn nhà cung cấp minh bạch:** Hỗ trợ mời nhiều nhà cung cấp gửi báo giá, tổng hợp thành bảng so sánh tiêu chuẩn và ghi nhận lý do lựa chọn.
- **Kiểm soát ngân sách theo thời gian thực:** Tự động đối chiếu dự toán còn lại của phòng ban trước khi cho phép duyệt chi, tránh tình trạng vượt định mức.
- **Lưu vết kiểm toán và đồng bộ kế toán:** Ghi lại toàn bộ thao tác phê duyệt/từ chối kèm thời điểm và đẩy chứng từ đã duyệt sang hệ thống ERP/Kế toán.

---

## 2.2. Tổng quan chức năng

### 2.2.1. Biểu đồ use case tổng quát

Hệ thống được thiết kế xoay quanh **4 tác nhân người dùng nội bộ** và **1 tác nhân hệ thống ngoài**:
- **Nhân viên đề xuất (Requester):** Lập yêu cầu mua sắm, theo dõi tiến độ xử lý và xác nhận khi nhận hàng.
- **Trưởng bộ phận (Department Manager):** Thẩm định nhu cầu chuyên môn và phê duyệt cấp 1 đối với các đề xuất thuộc phòng ban mình quản lý.
- **Bộ phận Mua sắm (Procurement Officer):** Thu thập báo giá từ các nhà cung cấp, lập bảng so sánh và đề xuất phương án chọn nhà cung cấp.
- **Kế toán trưởng (Chief Accountant):** Kiểm tra định mức ngân sách, phê duyệt chi cuối cùng và theo dõi báo cáo kiểm toán.
- **Cổng ERP / Kế toán (`<<system>>`):** Hệ thống bên ngoài tiếp nhận dữ liệu đơn đặt hàng đã duyệt để hạch toán và giải ngân.

Biểu đồ use case tổng quát của hệ thống được trình bày trong `Hình 2.1`.

```mermaid
flowchart LR
    NV["Nhân viên đề xuất"]
    TBP["Trưởng bộ phận"]
    MS["Bộ phận Mua sắm"]
    KT["Kế toán trưởng"]
    ERP["«system» Cổng ERP / Kế toán"]

    subgraph SYS["NỀN TẢNG QUẢN LÝ MUA SẮM NỘI BỘ WORKPULSE"]
        P1(("Quản lý đề xuất mua sắm"))
        P2(("Phê duyệt đa cấp"))
        P3(("Mời chào giá & Chọn NCC"))
        P4(("Đối chiếu ngân sách & Thanh toán"))
        P5(("Báo cáo & Kiểm toán"))
    end

    NV --- P1
    TBP --- P2
    MS --- P3
    KT --- P2
    KT --- P4
    KT --- P5
    P4 --- ERP
```
*Hình 2.1. Biểu đồ use case tổng quát của hệ thống WorkPulse*

---

### 2.2.2. Biểu đồ use case phân rã

Để làm rõ phạm vi nghiệp vụ của từng phân hệ, biểu đồ tổng quát được phân rã thành **5 phân hệ chức năng độc lập** dưới đây.

#### a) Phân hệ Quản lý đề xuất mua sắm
Phân hệ này cho phép Nhân viên đề xuất khởi tạo yêu cầu mua sắm mới (kèm danh mục mặt hàng, số lượng, dự toán sơ bộ và tài liệu giải trình), lưu bản nháp để hoàn thiện sau, gửi duyệt hoặc thu hồi đề xuất khi chưa có cấp trên xử lý (`Hình 2.2`).

```mermaid
flowchart LR
    NV["Nhân viên đề xuất"]
    subgraph M1["QUẢN LÝ ĐỀ XUẤT MUA SẮM"]
        U1(("Tạo đề xuất mua sắm"))
        U2(("Lưu bản nháp"))
        U3(("Thu hồi / Hủy đề xuất"))
        U4(("Theo dõi trạng thái đề xuất"))
        U5(("Xác nhận đã nhận hàng"))
    end
    NV --- U1
    NV --- U3
    NV --- U4
    NV --- U5
    U2 -. "<<extend>>" .-> U1
```
*Hình 2.2. Biểu đồ use case phân rã phân hệ Quản lý đề xuất mua sắm*

#### b) Phân hệ Phê duyệt đa cấp
Phân hệ phục vụ Trưởng bộ phận và Kế toán trưởng trong việc rà soát danh sách đề xuất chờ duyệt, xem lịch sử trao đổi, thực hiện phê duyệt, yêu cầu bổ sung thông tin hoặc từ chối kèm lý do bắt buộc (`Hình 2.3`).

```mermaid
flowchart LR
    TBP["Trưởng bộ phận"]
    KT["Kế toán trưởng"]
    subgraph M2["PHÊ DUYỆT ĐA CẤP"]
        U1(("Xem danh sách chờ duyệt"))
        U2(("Phê duyệt đề xuất"))
        U3(("Từ chối đề xuất"))
        U4(("Yêu cầu chỉnh sửa / bổ sung"))
    end
    TBP --- U1
    TBP --- U2
    TBP --- U3
    TBP --- U4
    KT --- U1
    KT --- U2
    KT --- U3
```
*Hình 2.3. Biểu đồ use case phân rã phân hệ Phê duyệt đa cấp*

#### c) Phân hệ Mời chào giá & Chọn nhà cung cấp
Sau khi đề xuất được duyệt chuyên môn, Bộ phận Mua sắm sử dụng phân hệ này để quản lý danh bạ nhà cung cấp, ghi nhận nhiều báo giá cạnh tranh, đối chiếu giá – điều kiện bảo hành và chốt đơn vị cung cấp tối ưu (`Hình 2.4`).

```mermaid
flowchart LR
    MS["Bộ phận Mua sắm"]
    subgraph M3["MỜI CHÀO GIÁ & CHỌN NCC"]
        U1(("Quản lý danh bạ NCC"))
        U2(("Tạo yêu cầu chào giá"))
        U3(("Nhập & so sánh báo giá"))
        U4(("Đề xuất chọn nhà cung cấp"))
    end
    MS --- U1
    MS --- U2
    MS --- U3
    MS --- U4
```
*Hình 2.4. Biểu đồ use case phân rã phân hệ Mời chào giá & Chọn nhà cung cấp*

#### d) Phân hệ Đối chiếu ngân sách & Thanh toán
Phân hệ đảm bảo mọi khoản chi đều nằm trong dự toán đã phê duyệt của từng phòng ban, tự động giữ chỗ ngân sách khi phát hành đơn đặt hàng và đồng bộ chứng từ sang Cổng ERP / Kế toán (`Hình 2.5`).

```mermaid
flowchart LR
    KT["Kế toán trưởng"]
    ERP["«system» Cổng ERP / Kế toán"]
    subgraph M4["ĐỐI CHIẾU NGÂN SÁCH & THANH TOÁN"]
        U1(("Thiết lập hạn mức ngân sách"))
        U2(("Đối chiếu ngân sách đề xuất"))
        U3(("Phát hành đơn đặt hàng PO"))
        U4(("Đồng bộ chứng từ sang ERP"))
    end
    KT --- U1
    KT --- U2
    KT --- U3
    U3 -. "<<include>>" .-> U4
    U4 --- ERP
```
*Hình 2.5. Biểu đồ use case phân rã phân hệ Đối chiếu ngân sách & Thanh toán*

#### e) Phân hệ Báo cáo & Kiểm toán
Cung cấp góc nhìn tổng hợp về tình hình giải ngân theo phòng ban, thời gian xử lý trung bình từng khâu và nhật ký toàn bộ hành động phê duyệt nhằm phục vụ công tác kiểm toán nội bộ (`Hình 2.6`).

```mermaid
flowchart LR
    KT["Kế toán trưởng"]
    subgraph M5["BÁO CÁO & KIỂM TOÁN"]
        U1(("Xem báo cáo chi tiêu theo phòng ban"))
        U2(("Tra cứu nhật ký kiểm toán"))
        U3(("Xuất báo cáo Excel / PDF"))
    end
    KT --- U1
    KT --- U2
    KT --- U3
```
*Hình 2.6. Biểu đồ use case phân rã phân hệ Báo cáo & Kiểm toán*

---

### 2.2.3. Quy trình nghiệp vụ

`Hình 2.7` thể hiện quy trình nghiệp vụ tổng thể xuyên suốt vòng đời một yêu cầu mua sắm từ lúc khởi tạo cho tới khi hoàn tất đồng bộ thanh toán và lưu vết kiểm toán.

```mermaid
flowchart LR
    S(["Bắt đầu"]) --> B1["1. Nhân viên tạo đề xuất"]
    B1 --> B2{"2. Trưởng bộ phận duyệt?"}
    B2 -- "Từ chối" --> E1(["Kết thúc (Đã từ chối)"])
    B2 -- "Đồng ý" --> B3["3. Mua sắm thu thập & so sánh báo giá"]
    B3 --> B4["4. Chọn NCC tối ưu & trình duyệt chi"]
    B4 --> B5{"5. Kế toán trưởng kiểm tra ngân sách & duyệt?"}
    B5 -- "Vượt hạn mức / Từ chối" --> E1
    B5 -- "Đồng ý" --> B6["6. Phát hành PO & giữ chỗ ngân sách"]
    B6 --> B7["7. Đồng bộ ERP & lưu vết kiểm toán"]
    B7 --> E2(["Kết thúc (Hoàn tất)"])
```
*Hình 2.7. Quy trình nghiệp vụ tổng thể vòng đời đề xuất mua sắm*

Quy trình trên tách bạch rõ ba vai trò kiểm soát độc lập: người đề xuất nhu cầu (Nhân viên), người thẩm định chuyên môn (Trưởng bộ phận), người tìm kiếm giá tốt nhất (Bộ phận Mua sắm) và người gác cổng tài chính (Kế toán trưởng). Sự phân tách trách nhiệm này giúp giảm thiểu tối đa rủi ro xung đột lợi ích và đảm bảo tính minh bạch cho mọi giao dịch chi tiêu của doanh nghiệp.

---

## 2.3. Đặc tả chức năng

Mục này đặc tả **6 use case nghiệp vụ trọng tâm** (`UC001` đến `UC006`) cấu thành luồng hoạt động cốt lõi của nền tảng; các chức năng phổ thông như đăng nhập, đổi mật khẩu hay quản lý hồ sơ cá nhân được lược bỏ khỏi bảng đặc tả chi tiết.

### 2.3.1. Đặc tả use case Tạo đề xuất mua sắm

**Bảng 2.2. Đặc tả use case Tạo đề xuất mua sắm**

| Thuộc tính | Nội dung |
| :--- | :--- |
| **Mã use case** | UC001 |
| **Tên use case** | Tạo đề xuất mua sắm |
| **Tác nhân** | Nhân viên đề xuất |
| **Tiền điều kiện** | 1. Người dùng đã đăng nhập với vai trò Nhân viên đề xuất.<br>2. Phòng ban của người dùng đã được cấu hình người phê duyệt cấp 1. |
| **Luồng sự kiện chính** | 1. Nhân viên truy cập mục *Đề xuất của tôi* và chọn *Tạo đề xuất mới*.<br>2. Hệ thống hiển thị biểu mẫu lập đề xuất mua sắm.<br>3. Nhân viên nhập tiêu đề, lý do mua sắm, danh sách hạng mục (tên, số lượng, đơn giá ước tính) và đính kèm tài liệu giải trình.<br>4. Hệ thống tự động tính tổng giá trị dự toán và hiển thị mức ngân sách tham chiếu của phòng ban.<br>5. Nhân viên nhấn nút *Gửi phê duyệt*.<br>6. Hệ thống kiểm tra tính hợp lệ dữ liệu, lưu đề xuất ở trạng thái *Chờ duyệt cấp 1* và gửi thông báo cho Trưởng bộ phận.<br>7. Hệ thống chuyển hướng về trang danh sách đề xuất và thông báo tạo thành công. |
| **Luồng sự kiện thay thế** | **5a. [Nhân viên chọn Lưu bản nháp]**<br>5a.1. Hệ thống lưu đề xuất ở trạng thái *Bản nháp* và không gửi thông báo cho cấp duyệt.<br>**6a. [Dữ liệu không hợp lệ hoặc thiếu hạng mục bắt buộc]**<br>6a.1. Hệ thống đánh dấu các trường lỗi và yêu cầu Nhân viên bổ sung trước khi gửi lại. |
| **Hậu điều kiện** | Bản ghi đề xuất mới được lưu trong cơ sở dữ liệu với trạng thái *Chờ duyệt cấp 1* và nhật ký khởi tạo được ghi nhận. |

---

### 2.3.2. Đặc tả use case Phê duyệt đề xuất cấp 1

**Bảng 2.3. Đặc tả use case Phê duyệt đề xuất cấp 1**

| Thuộc tính | Nội dung |
| :--- | :--- |
| **Mã use case** | UC002 |
| **Tên use case** | Phê duyệt đề xuất cấp 1 |
| **Tác nhân** | Trưởng bộ phận |
| **Tiền điều kiện** | 1. Người dùng đã đăng nhập với vai trò Trưởng bộ phận.<br>2. Tồn tại ít nhất một đề xuất thuộc phòng ban ở trạng thái *Chờ duyệt cấp 1*. |
| **Luồng sự kiện chính** | 1. Trưởng bộ phận mở mục *Chờ phê duyệt*.<br>2. Hệ thống hiển thị danh sách các đề xuất cần thẩm định của phòng ban.<br>3. Trưởng bộ phận chọn một đề xuất để xem chi tiết hạng mục, dự toán và tài liệu đính kèm.<br>4. Trưởng bộ phận nhập nhận xét (không bắt buộc) và nhấn nút *Phê duyệt*.<br>5. Hệ thống cập nhật trạng thái sang *Chờ chào giá*, ghi nhận dấu vết người duyệt và thời điểm duyệt.<br>6. Hệ thống gửi thông báo chuyển tiếp sang Bộ phận Mua sắm và cập nhật tiến độ cho người đề xuất. |
| **Luồng sự kiện thay thế** | **4a. [Trưởng bộ phận từ chối đề xuất]**<br>4a.1. Trưởng bộ phận nhấn *Từ chối*, nhập lý do bắt buộc và xác nhận.<br>4a.2. Hệ thống chuyển trạng thái sang *Đã từ chối* và gửi thông báo kèm lý do tới Nhân viên đề xuất.<br>**4b. [Trưởng bộ phận yêu cầu bổ sung thông tin]**<br>4b.1. Trưởng bộ phận chọn *Yêu cầu chỉnh sửa* và ghi rõ nội dung cần làm rõ.<br>4b.2. Hệ thống trả đề xuất về trạng thái *Cần chỉnh sửa* để Nhân viên cập nhật và gửi lại. |
| **Hậu điều kiện** | Trạng thái đề xuất được cập nhật và nhật ký phê duyệt cấp 1 được lưu bất biến. |

---

### 2.3.3. Đặc tả use case Nhập và so sánh báo giá nhà cung cấp

**Bảng 2.4. Đặc tả use case Nhập và so sánh báo giá nhà cung cấp**

| Thuộc tính | Nội dung |
| :--- | :--- |
| **Mã use case** | UC003 |
| **Tên use case** | Nhập và so sánh báo giá nhà cung cấp |
| **Tác nhân** | Bộ phận Mua sắm |
| **Tiền điều kiện** | 1. Người dùng đã đăng nhập với vai trò Bộ phận Mua sắm.<br>2. Đề xuất mua sắm đang ở trạng thái *Chờ chào giá*. |
| **Luồng sự kiện chính** | 1. Nhân viên Mua sắm mở danh sách đề xuất *Chờ chào giá* và chọn một đề xuất.<br>2. Hệ thống hiển thị thông tin hạng mục cần mua và khu vực quản lý báo giá.<br>3. Nhân viên Mua sắm thêm báo giá của các nhà cung cấp (chọn NCC, nhập đơn giá từng hạng mục, thời gian giao hàng, bảo hành và tải tệp báo giá PDF).<br>4. Hệ thống tự động tổng hợp bảng so sánh cạnh tranh và làm nổi bật phương án có tổng chi phí thấp nhất.<br>5. Nhân viên Mua sắm chọn nhà cung cấp đề xuất, nhập lý do lựa chọn và nhấn *Trình duyệt chi*.<br>6. Hệ thống cập nhật trạng thái đề xuất sang *Chờ duyệt ngân sách* và thông báo cho Kế toán trưởng. |
| **Luồng sự kiện thay thế** | **3a. [Nhà cung cấp chưa có trong danh bạ]**<br>3a.1. Nhân viên Mua sắm chọn *Thêm nhanh NCC*, nhập mã số thuế và thông tin liên hệ để lưu vào danh bạ.<br>**5a. [Số lượng báo giá ít hơn quy định tối thiểu cho gói mua lớn]**<br>5a.1. Hệ thống hiển thị cảnh báo yêu cầu tối thiểu 3 báo giá hoặc bắt buộc đính kèm văn bản giải trình chỉ định thầu. |
| **Hậu điều kiện** | Bộ báo giá và phương án lựa chọn nhà cung cấp được lưu gắn với đề xuất ở trạng thái *Chờ duyệt ngân sách*. |

---

### 2.3.4. Đặc tả use case Đối chiếu ngân sách và duyệt chi cuối cùng

**Bảng 2.5. Đặc tả use case Đối chiếu ngân sách và duyệt chi cuối cùng**

| Thuộc tính | Nội dung |
| :--- | :--- |
| **Mã use case** | UC004 |
| **Tên use case** | Đối chiếu ngân sách và duyệt chi cuối cùng |
| **Tác nhân** | Kế toán trưởng |
| **Tiền điều kiện** | 1. Người dùng đã đăng nhập với vai trò Kế toán trưởng.<br>2. Đề xuất đang ở trạng thái *Chờ duyệt ngân sách* và đã có phương án chọn nhà cung cấp. |
| **Luồng sự kiện chính** | 1. Kế toán trưởng truy cập mục *Duyệt ngân sách* và chọn đề xuất cần xử lý.<br>2. Hệ thống hiển thị bảng so sánh báo giá, nhà cung cấp được chọn và số dư ngân sách khả dụng của phòng ban.<br>3. Hệ thống tự động kiểm tra tổng giá trị chốt mua so với hạn mức còn lại.<br>4. Kế toán trưởng xác nhận hợp lệ và nhấn nút *Phê duyệt & Phát hành PO*.<br>5. Hệ thống thực hiện giao dịch giữ chỗ (trừ tạm) ngân sách phòng ban và sinh mã Đơn đặt hàng (PO).<br>6. Hệ thống cập nhật trạng thái sang *Đã duyệt chi* và kích hoạt tiến trình đồng bộ chứng từ sang Cổng ERP (`UC005`). |
| **Luồng sự kiện thay thế** | **3a. [Giá trị đề xuất vượt ngân sách còn lại của phòng ban]**<br>3a.1. Hệ thống hiển thị cảnh báo vượt định mức và khóa nút duyệt thông thường.<br>3a.2. Kế toán trưởng từ chối đề xuất hoặc chọn luồng *Yêu cầu điều chỉnh dự toán*.<br>**4a. [Kế toán trưởng từ chối phương án nhà cung cấp]**<br>4a.1. Kế toán trưởng nhập lý do và trả đề xuất về trạng thái *Chờ chào giá* để Bộ phận Mua sắm làm việc lại. |
| **Hậu điều kiện** | Ngân sách phòng ban được giữ chỗ tương ứng, mã PO được tạo và sự kiện đồng bộ ERP được đưa vào hàng đợi xử lý. |

---

### 2.3.5. Đặc tả use case Đồng bộ chứng từ sang Cổng ERP / Kế toán

**Bảng 2.6. Đặc tả use case Đồng bộ chứng từ sang Cổng ERP / Kế toán**

| Thuộc tính | Nội dung |
| :--- | :--- |
| **Mã use case** | UC005 |
| **Tên use case** | Đồng bộ chứng từ sang Cổng ERP / Kế toán |
| **Tác nhân** | Kế toán trưởng, `<<system>>` Cổng ERP / Kế toán |
| **Tiền điều kiện** | 1. Đơn đặt hàng (PO) đã được phê duyệt ở trạng thái *Đã duyệt chi*.<br>2. Kết nối API và khóa xác thực tới Cổng ERP đã được cấu hình hợp lệ. |
| **Luồng sự kiện chính** | 1. Hệ thống đóng gói dữ liệu PO (mã PO, phòng ban, mã nhà cung cấp, danh mục hàng, tổng tiền) theo định dạng chuẩn JSON.<br>2. Hệ thống gửi yêu cầu tạo chứng từ sang API của Cổng ERP kèm mã chống trùng lặp (idempotency key).<br>3. Cổng ERP xác thực yêu cầu, khởi tạo phiếu hạch toán và trả về mã chứng từ kế toán.<br>4. Hệ thống lưu mã chứng từ ERP vào bản ghi PO và cập nhật trạng thái đồng bộ thành *Thành công*.<br>5. Hệ thống ghi nhận log giao dịch đồng bộ phục vụ tra cứu kiểm toán. |
| **Luồng sự kiện thay thế** | **2a. [Cổng ERP tạm thời mất kết nối hoặc hết thời gian chờ]**<br>2a.1. Hệ thống đánh dấu trạng thái *Chờ đồng bộ lại* và tự động thử lại theo cơ chế lùi thời gian (exponential backoff).<br>2a.2. Nếu vượt quá số lần thử tối đa, hệ thống gửi cảnh báo cho Kế toán trưởng để thực hiện đồng bộ thủ công. |
| **Hậu điều kiện** | Chứng từ PO tồn tại đồng nhất trên cả WorkPulse và Cổng ERP với mã đối chiếu hai chiều. |

---

### 2.3.6. Đặc tả use case Tra cứu báo cáo chi tiêu và nhật ký kiểm toán

**Bảng 2.7. Đặc tả use case Tra cứu báo cáo chi tiêu và nhật ký kiểm toán**

| Thuộc tính | Nội dung |
| :--- | :--- |
| **Mã use case** | UC006 |
| **Tên use case** | Tra cứu báo cáo chi tiêu và nhật ký kiểm toán |
| **Tác nhân** | Kế toán trưởng |
| **Tiền điều kiện** | Người dùng đã đăng nhập với vai trò Kế toán trưởng. |
| **Luồng sự kiện chính** | 1. Kế toán trưởng truy cập mục *Báo cáo & Kiểm toán*.<br>2. Hệ thống hiển thị bảng điều khiển tổng quan tỷ lệ sử dụng ngân sách quý hiện tại.<br>3. Kế toán trưởng chọn bộ lọc theo phòng ban, khoảng thời gian, trạng thái đề xuất và nhấn *Lọc dữ liệu*.<br>4. Hệ thống tổng hợp số liệu và hiển thị biểu đồ chi tiêu cùng danh sách nhật ký phê duyệt tương ứng.<br>5. Kế toán trưởng nhấn *Xuất báo cáo* và chọn định dạng Excel hoặc PDF.<br>6. Hệ thống khởi tạo tệp báo cáo có đầy đủ chữ ký thời gian và trả về cho trình duyệt tải xuống. |
| **Luồng sự kiện thay thế** | **4a. [Không có bản ghi nào khớp điều kiện lọc]**<br>4a.1. Hệ thống hiển thị trạng thái rỗng và gợi ý mở rộng khoảng thời gian tra cứu. |
| **Hậu điều kiện** | Dữ liệu báo cáo được hiển thị chính xác theo bộ lọc và tệp xuất (nếu có) được ghi nhận trong lịch sử truy xuất. |

---

## 2.4. Yêu cầu phi chức năng

Để hệ thống vận hành tin cậy trong môi trường tài chính – mua sắm nội bộ, nền tảng cần đáp ứng năm nhóm yêu cầu phi chức năng trọng tâm sau:

**Tính toàn vẹn dữ liệu và lưu vết kiểm toán:** Mọi thay đổi trạng thái của đề xuất, báo giá và hạn mức ngân sách đều phải được thực thi trong giao dịch cơ sở dữ liệu nhất quán nhằm loại trừ rủi ro trừ ngân sách hai lần hoặc sai lệch số dư. Toàn bộ lịch sử phê duyệt, từ chối và chỉnh sửa phải được lưu ở dạng chỉ ghi thêm (append-only) kèm thông tin người thực hiện và dấu thời gian chính xác.

**Kiểm soát phân quyền và chống xung đột lợi ích:** Hệ thống áp dụng mô hình phân quyền theo vai trò (RBAC) kết hợp ràng buộc nghiệp vụ chặt chẽ giữa các phòng ban. Người dùng chỉ được xem dữ liệu thuộc phạm vi quyền hạn của mình và hệ thống phải tự động ngăn chặn trường hợp một cá nhân tự phê duyệt đề xuất do chính mình khởi tạo.

**Bảo mật tài khoản và tài liệu đính kèm:** Thông tin đăng nhập phải được mã hóa an toàn và bảo vệ bằng cơ chế xác thực phiên có thời hạn rõ ràng. Các tệp báo giá và hợp đồng đính kèm cần được kiểm tra định dạng, giới hạn dung lượng và chỉ cấp đường dẫn truy cập tạm thời cho các tài khoản có quyền liên quan.

**Hiệu năng và tính sẵn sàng:** Các thao tác tra cứu danh sách chờ duyệt, so sánh bảng báo giá và tổng hợp báo cáo cần phản hồi mượt mà ngay cả trong giai đoạn chốt ngân sách cuối tháng hoặc cuối quý. Các tác vụ nặng như xuất tệp báo cáo lớn hoặc đồng bộ với Cổng ERP phải được xử lý bất đồng bộ qua hàng đợi để không làm nghẽn trải nghiệm người dùng.

**Khả năng sử dụng và tương thích đa thiết bị:** Giao diện sử dụng hoàn toàn tiếng Việt với các bước thao tác trực quan, hiển thị rõ trạng thái xử lý của từng đề xuất theo dòng thời gian. Hệ thống cần hoạt động ổn định trên các trình duyệt phổ biến và hiển thị tốt trên cả máy tính để bàn lẫn thiết bị di động giúp cấp quản lý có thể phê duyệt nhanh khi đi công tác.

---

## 2.5. Kết chương

Trong chương này, em đã khảo sát ba nhóm giải pháp quản lý mua sắm nội bộ hiện có, đối chiếu ưu – nhược điểm để xác định bốn trụ cột nghiệp vụ cần giải quyết cho nền tảng WorkPulse. Toàn bộ yêu cầu của hệ thống đã được mô hình hóa rõ ràng thông qua biểu đồ use case tổng quát, năm biểu đồ phân rã theo phân hệ, quy trình nghiệp vụ xuyên suốt, sáu bảng đặc tả use case cốt lõi cùng năm nhóm yêu cầu phi chức năng. Những phân tích này là cơ sở trực tiếp để em lựa chọn công nghệ phù hợp ở Chương 3 và triển khai thiết kế kiến trúc, cơ sở dữ liệu chi tiết trong Chương 4.
