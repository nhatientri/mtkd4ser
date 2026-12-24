# CHƯƠNG 2. KHẢO SÁT VÀ PHÂN TÍCH YÊU CẦU *(Bản mẫu hoàn chỉnh — Nội dung gốc 100%)*

> **Ghi chú sử dụng:** Đây là bản viết hoàn chỉnh ở mức độ chi tiết tương đương đồ án tốt nghiệp SoICT thực tế (minh họa cho đề tài giả lập: *RoomFlow – Hệ thống quản lý đặt phòng họp và thiết bị nội bộ cho doanh nghiệp*). Bạn và các agent sau có thể đối chiếu trực tiếp **độ dài từng đoạn, cách dùng từ, nhịp câu trong bảng Use Case và mật độ thông tin** để không bị lệch hướng hay viết lan man.

---

Trong chương này, em tiến hành khảo sát một số công cụ hỗ trợ đặt lịch và quản lý phòng họp đang được sử dụng phổ biến hiện nay nhằm đánh giá ưu điểm, hạn chế của từng giải pháp. Trên cơ sở đó, em xác định định hướng phát triển cho hệ thống, mô hình hóa các chức năng chính và đặc tả chi tiết các yêu cầu chức năng cũng như phi chức năng làm nền tảng cho quá trình thiết kế ở chương sau.

---

## 2.1. Khảo sát hiện trạng

### 2.1.1. Khảo sát một số ứng dụng

#### a) Google Calendar (tích hợp Google Workspace)
Google Calendar là công cụ quản lý lịch trình trực tuyến phổ biến trong môi trường doanh nghiệp, cho phép người dùng tạo sự kiện, mời thành viên và gắn tài nguyên phòng họp thông qua hệ sinh thái Google Workspace (minh họa giao diện tại `Hình 2.1`).

*[Vị trí chèn Hình 2.1: Giao diện tạo lịch và chọn phòng họp trên Google Calendar]*

- **Ưu điểm:** Giao diện quen thuộc, tốc độ phản hồi nhanh và đồng bộ tức thời với Gmail cũng như Google Meet. Người dùng có thể dễ dàng kiểm tra khung giờ rảnh của đồng nghiệp và gửi lời mời họp tự động chỉ trong vài thao tác.
- **Nhược điểm:** Tính năng quản lý tài nguyên phòng họp chỉ khả dụng trên các gói doanh nghiệp trả phí cao và yêu cầu quản trị viên cấu hình phức tạp. Công cụ chưa hỗ trợ quy trình phê duyệt theo phòng ban, quản lý thiết bị đi kèm (máy chiếu, bảng tương tác) hay thống kê chi tiết tỷ lệ lấp đầy phòng họp theo thời gian.

#### b) Robin (Robin Powered)
Robin là nền tảng chuyên biệt về quản lý không gian làm việc và đặt phòng họp cho doanh nghiệp quy mô vừa và lớn, tập trung vào việc trực quan hóa sơ đồ văn phòng (minh họa tại `Hình 2.2`).

*[Vị trí chèn Hình 2.2: Giao diện tìm kiếm phòng họp theo sức chứa trên Robin]*

- **Ưu điểm:** Cung cấp bộ lọc phòng họp rất chi tiết theo sức chứa, tầng, trang thiết bị sẵn có và trạng thái trống theo thời gian thực. Hệ thống còn có bảng thống kê mức độ sử dụng không gian giúp bộ phận hành chính tối ưu hóa tài nguyên văn phòng.
- **Nhược điểm:** Chi phí bản quyền tính theo từng phòng và từng người dùng khá cao, không phù hợp với các doanh nghiệp nhỏ hoặc đơn vị có ngân sách hạn chế. Giao diện hoàn toàn bằng tiếng Anh với nhiều tính năng dư thừa như quản lý chỗ ngồi cá nhân (desk booking), gây phức tạp cho nhân viên mới làm quen.

#### c) Skedda
Skedda là ứng dụng web tập trung vào bài toán đặt lịch không gian dùng chung như phòng họp, phòng đào tạo và studio với khả năng tùy biến luật đặt phòng linh hoạt (minh họa tại `Hình 2.3`).

*[Vị trí chèn Hình 2.3: Giao diện lịch đặt phòng theo khung giờ trên Skedda]*

- **Ưu điểm:** Hiển thị lịch phòng dạng lưới trực quan theo từng khung giờ trong ngày, giúp người dùng nhận diện nhanh các khoảng thời gian còn trống. Hỗ trợ thiết lập hạn mức đặt phòng theo nhóm người dùng và ngăn chặn đặt chồng chéo hiệu quả.
- **Nhược điểm:** Thiếu quy trình phê duyệt nhiều cấp đối với các phòng hội thảo lớn hoặc thiết bị giá trị cao. Khả năng tùy biến giao diện tiếng Việt và tích hợp sâu với cơ cấu phòng ban nội bộ của doanh nghiệp Việt Nam còn hạn chế.

---

### 2.1.2. Đánh giá và định hướng phát triển

Từ quá trình khảo sát ba hệ thống tiêu biểu ở mục `2.1.1`, `Bảng 2.1` tổng hợp kết quả so sánh theo các tiêu chí trọng tâm của bài toán quản lý phòng họp nội bộ.

**Bảng 2.1. So sánh các hệ thống quản lý đặt phòng họp hiện có**

| Tiêu chí | Google Calendar | Robin | Skedda |
| :--- | :---: | :---: | :---: |
| Giao diện tiếng Việt trực quan | ✓ | x | x |
| Lọc phòng theo sức chứa & thiết bị | - | ✓ | - |
| Ngăn chặn đặt trùng khung giờ | ✓ | ✓ | ✓ |
| Quy trình phê duyệt phòng đặc biệt | x | - | x |
| Quản lý mượn thiết bị đi kèm | x | - | x |
| Thống kê tần suất sử dụng phòng | x | ✓ | - |
| Chi phí triển khai thấp cho DN nhỏ | - | x | - |

*Chú thích: `✓` Có hỗ trợ đầy đủ; `-` Hỗ trợ một phần; `x` Không hỗ trợ.*

Qua bảng so sánh có thể nhận thấy các công cụ lịch phổ thông tuy dễ tiếp cận nhưng thiếu các tính năng quản trị tài nguyên và báo cáo chuyên sâu; ngược lại, các nền tảng chuyên dụng lại có chi phí cao, chưa thân thiện về ngôn ngữ và chứa nhiều chức năng ngoài nhu cầu thực tế của doanh nghiệp vừa và nhỏ. Do đó, hệ thống **RoomFlow** được định hướng xây dựng theo các mục tiêu sau:

- **Tìm kiếm và đặt phòng nhanh theo thời gian thực:** Cho phép nhân viên lọc phòng trống theo ngày, khung giờ, sức chứa và thiết bị sẵn có chỉ trên một màn hình duy nhất.
- **Chống xung đột lịch tuyệt đối:** Đảm bảo không xảy ra tình trạng đặt trùng khung giờ ngay cả khi nhiều nhân viên gửi yêu cầu đồng thời.
- **Quy trình phê duyệt linh hoạt:** Tự động xác nhận đối với phòng họp thường và chuyển sang trạng thái chờ duyệt đối với phòng hội thảo lớn.
- **Quản lý thiết bị đi kèm:** Cho phép đặt kèm thiết bị di động (máy chiếu dự phòng, micro không dây) gắn trực tiếp với lịch họp.
- **Thông báo và nhắc lịch tự động:** Gửi thông báo kịp thời khi lịch họp được duyệt, bị từ chối hoặc có thay đổi từ người tổ chức.
- **Thống kê trực quan cho quản trị viên:** Cung cấp biểu đồ tần suất sử dụng phòng, tỷ lệ hủy lịch và khung giờ cao điểm theo tuần/tháng.

---

## 2.2. Tổng quan chức năng

### 2.2.1. Biểu đồ use case tổng quát

Hệ thống phục vụ hai nhóm tác nhân chính là **Nhân viên** (người trực tiếp tra cứu và đặt phòng) và **Quản trị viên** (bộ phận hành chính chịu trách nhiệm quản lý phòng, phê duyệt lịch và theo dõi báo cáo). Biểu đồ use case tổng quát của hệ thống được thể hiện trong `Hình 2.4`, trong đó chức năng cốt lõi *Quản lý lịch đặt phòng \** được phân rã chi tiết ở mục tiếp theo.

```mermaid
flowchart LR
    NV["Nhân viên"]
    QTV["Quản trị viên"]

    subgraph SYS["HỆ THỐNG QUẢN LÝ ĐẶT PHÒNG HỌP ROOMFLOW"]
        UC1(("Đăng nhập / Đăng xuất"))
        UC2(("Quản lý lịch đặt phòng *"))
        UC3(("Xem lịch cá nhân"))
        UC4(("Phê duyệt yêu cầu đặt phòng"))
        UC5(("Quản lý phòng & thiết bị"))
        UC6(("Xem báo cáo thống kê"))
    end

    NV --- UC1
    NV --- UC2
    NV --- UC3
    QTV --- UC1
    QTV --- UC4
    QTV --- UC5
    QTV --- UC6
```
*Hình 2.4. Biểu đồ use case tổng quát của hệ thống RoomFlow*

### 2.2.2. Biểu đồ use case phân rã chức năng Quản lý lịch đặt phòng

Chức năng *Quản lý lịch đặt phòng* được phân rã thành các tác vụ cụ thể cho phép nhân viên tìm kiếm phòng trống, tạo mới lịch họp, đính kèm thiết bị và điều chỉnh lịch đã đặt khi cần thiết (`Hình 2.5`).

```mermaid
flowchart LR
    NV["Nhân viên"]

    subgraph SUB["QUẢN LÝ LỊCH ĐẶT PHÒNG"]
        A(("Tìm kiếm phòng trống"))
        B(("Đặt phòng họp"))
        C(("Mượn thiết bị đi kèm"))
        D(("Chỉnh sửa / Hủy lịch họp"))
        E(("Xem chi tiết lịch họp"))
    end

    NV --- A
    NV --- B
    NV --- D
    NV --- E
    C -. "<<extend>>" .-> B
```
*Hình 2.5. Biểu đồ use case phân rã chức năng Quản lý lịch đặt phòng*

Các chức năng chính trong phân hệ này bao gồm:
- **Tìm kiếm phòng trống:** Lọc danh sách phòng khả dụng theo ngày, khung giờ, sức chứa và thiết bị cố định.
- **Đặt phòng họp:** Tạo lịch họp mới cho một phòng trống với tiêu đề, danh sách người tham dự và ghi chú.
- **Mượn thiết bị đi kèm:** Chức năng mở rộng cho phép chọn thêm thiết bị dùng chung trong cùng thao tác đặt phòng.
- **Chỉnh sửa / Hủy lịch họp:** Thay đổi khung giờ hoặc hủy lịch họp trước thời điểm diễn ra để giải phóng phòng cho người khác.

### 2.2.3. Quy trình nghiệp vụ

`Hình 2.6` mô tả quy trình nghiệp vụ khép kín từ lúc nhân viên đăng nhập, tìm kiếm và gửi yêu cầu đặt phòng cho tới khi lịch họp được xác nhận hoặc chuyển sang bước phê duyệt và lưu trữ vào hệ thống.

```mermaid
flowchart TB
    subgraph ACTOR["Tác nhân (Nhân viên)"]
        A1(["Bắt đầu"]) --> A2["Đăng nhập hệ thống"]
        A2 --> A3["Nhập tiêu chí tìm phòng"]
        A3 --> A4["Chọn phòng và gửi yêu cầu đặt"]
        A4 --> A5["Nhận kết quả xác nhận"]
        A5 --> A6(["Kết thúc"])
    end

    subgraph SYSTEM["Hệ thống"]
        S1["Xác thực tài khoản"]
        S2["Lọc danh sách phòng trống"]
        S3{"Kiểm tra xung đột lịch"}
        S4{"Phòng cần phê duyệt?"}
        S5["Lưu trạng thái Đã xác nhận"]
        S6["Lưu trạng thái Chờ duyệt & gửi QTV"]
        S7["Thông báo lỗi trùng lịch"]
    end

    A2 --> S1 --> A3
    A3 --> S2 --> A4
    A4 --> S3
    S3 -- "Bị trùng" --> S7 --> A3
    S3 -- "Hợp lệ" --> S4
    S4 -- "Không" --> S5 --> A5
    S4 -- "Có" --> S6 --> A5
```
*Hình 2.6. Biểu đồ hoạt động quy trình đặt phòng họp*

Theo quy trình trên, sau khi đăng nhập thành công, nhân viên nhập ngày, khung giờ và số lượng người tham dự để hệ thống trả về danh sách các phòng còn trống. Khi nhân viên chọn phòng và xác nhận đặt, hệ thống kiểm tra tính hợp lệ của khung giờ tại thời điểm xử lý nhằm tránh xung đột; nếu phòng thuộc nhóm phổ thông thì lịch được xác nhận ngay lập tức, ngược lại yêu cầu sẽ được chuyển sang trạng thái chờ quản trị viên phê duyệt.

Quy trình hai nhánh này giúp giảm tải thao tác thủ công cho bộ phận hành chính đối với các cuộc họp thường ngày, đồng thời vẫn giữ được cơ chế kiểm soát chặt chẽ đối với các phòng hội thảo quan trọng.

---

## 2.3. Đặc tả chức năng

Trong mục này, em tập trung đặc tả chi tiết **4 use case cốt lõi** đại diện cho các luồng nghiệp vụ quan trọng nhất của hệ thống (`UC001` đến `UC004`), không lặp lại các chức năng phổ thông như đăng nhập hay đăng xuất.

### 2.3.1. Đặc tả use case Đặt phòng họp

**Bảng 2.2. Đặc tả use case Đặt phòng họp**

| Mã | UC001 | Tên | Đặt phòng họp |
| :--- | :--- | :--- | :--- |
| **Tác nhân** | Nhân viên | | |
| **Tiền điều kiện** | Người dùng đã đăng nhập vào hệ thống bằng tài khoản nội bộ hợp lệ | | |
| **Luồng sự kiện** | **STT** | **Thực hành** | **Hành động** |
| | 1.1 | Tác nhân | Ấn chọn mục "Đặt phòng" trên thanh điều hướng chính |
| | 1.2 | Hệ thống | Hiển thị trang tìm kiếm cùng lịch trạng thái phòng trong ngày hiện tại |
| | 1.3 | Tác nhân | Chọn ngày họp, khung giờ bắt đầu – kết thúc và số lượng người tham dự |
| | 1.4 | Tác nhân | Ấn nút "Tìm phòng trống" |
| | 1.5 | Hệ thống | Lọc dữ liệu và hiển thị danh sách các phòng thỏa mãn điều kiện còn trống |
| | 1.6 | Tác nhân | Ấn chọn một phòng họp trong danh sách kết quả |
| | 1.7 | Hệ thống | Hiển thị biểu mẫu thông tin đặt phòng kèm tùy chọn mượn thiết bị đi kèm |
| | 1.8 | Tác nhân | Nhập tiêu đề cuộc họp, chọn thiết bị (nếu cần) và ấn nút "Xác nhận đặt" |
| | 1.9 | Hệ thống | Kiểm tra trùng lịch, lưu bản ghi đặt phòng và gửi email thông báo |
| | 1.10 | Hệ thống | Hiển thị thông báo đặt phòng thành công và chuyển về trang "Lịch của tôi" |
| **Luồng sự kiện thay thế** | **STT** | **Thực hành** | **Hành động** |
| | 1.5a | Hệ thống | Nếu không có phòng nào trống, hiển thị thông báo và gợi ý các khung giờ lân cận |
| | 1.8a | Tác nhân | Ấn nút "Hủy" để đóng biểu mẫu và quay lại danh sách phòng trống |
| | 1.9a | Hệ thống | Nếu phòng vừa bị người khác đặt trước khi xác nhận, báo lỗi xung đột và tải lại danh sách phòng |
| | 1.9b | Hệ thống | Nếu phòng thuộc loại cần phê duyệt, lưu trạng thái "Chờ duyệt" và gửi thông báo tới Quản trị viên |
| **Hậu điều kiện** | Không | | |

---

### 2.3.2. Đặc tả use case Chỉnh sửa / Hủy lịch họp

**Bảng 2.3. Đặc tả use case Chỉnh sửa / Hủy lịch họp**

| Mã | UC002 | Tên | Chỉnh sửa / Hủy lịch họp |
| :--- | :--- | :--- | :--- |
| **Tác nhân** | Nhân viên | | |
| **Tiền điều kiện** | Người dùng đã đăng nhập và có ít nhất một lịch họp chưa diễn ra | | |
| **Luồng sự kiện** | **STT** | **Thực hành** | **Hành động** |
| | 1.1 | Tác nhân | Ấn chọn mục "Lịch của tôi" trên thanh điều hướng |
| | 1.2 | Hệ thống | Hiển thị danh sách các lịch họp sắp tới do người dùng tạo |
| | 1.3 | Tác nhân | Ấn chọn một lịch họp cần thay đổi |
| | 1.4 | Hệ thống | Hiển thị cửa sổ thông tin chi tiết của lịch họp |
| | 1.5 | Tác nhân | Ấn nút "Chỉnh sửa" |
| | 1.6 | Hệ thống | Mở biểu mẫu cho phép cập nhật tiêu đề, khung giờ hoặc thiết bị đi kèm |
| | 1.7 | Tác nhân | Thay đổi thông tin mong muốn và ấn nút "Lưu thay đổi" |
| | 1.8 | Hệ thống | Kiểm tra điều kiện trống của khung giờ mới và cập nhật bản ghi trong cơ sở dữ liệu |
| | 1.9 | Hệ thống | Hiển thị thông báo cập nhật thành công và làm mới danh sách lịch cá nhân |
| **Luồng sự kiện thay thế** | **STT** | **Thực hành** | **Hành động** |
| | 1.5a | Tác nhân | Ấn nút "Hủy lịch" và xác nhận trên hộp thoại cảnh báo để hủy cuộc họp |
| | 1.5b | Hệ thống | Cập nhật trạng thái lịch sang "Đã hủy", giải phóng phòng và thông báo thành công |
| | 1.8a | Hệ thống | Nếu khung giờ mới bị trùng lịch khác, hiển thị cảnh báo và giữ nguyên dữ liệu cũ |
| **Hậu điều kiện** | Không | | |

---

### 2.3.3. Đặc tả use case Phê duyệt yêu cầu đặt phòng

**Bảng 2.4. Đặc tả use case Phê duyệt yêu cầu đặt phòng**

| Mã | UC003 | Tên | Phê duyệt yêu cầu đặt phòng |
| :--- | :--- | :--- | :--- |
| **Tác nhân** | Quản trị viên | | |
| **Tiền điều kiện** | Người dùng đã đăng nhập với quyền Quản trị viên | | |
| **Luồng sự kiện** | **STT** | **Thực hành** | **Hành động** |
| | 1.1 | Tác nhân | Ấn chọn mục "Yêu cầu chờ duyệt" trong trang quản trị |
| | 1.2 | Hệ thống | Hiển thị danh sách các yêu cầu đặt phòng đang ở trạng thái "Chờ duyệt" |
| | 1.3 | Tác nhân | Ấn chọn một yêu cầu để xem chi tiết |
| | 1.4 | Hệ thống | Hiển thị thông tin người đặt, phòng họp, khung giờ, mục đích và thiết bị mượn |
| | 1.5 | Tác nhân | Ấn nút "Phê duyệt" |
| | 1.6 | Hệ thống | Kiểm tra lại trạng thái trống của phòng tại thời điểm duyệt |
| | 1.7 | Hệ thống | Cập nhật trạng thái sang "Đã xác nhận" và gửi email thông báo cho người đặt |
| | 1.8 | Hệ thống | Xóa yêu cầu khỏi danh sách chờ và hiển thị thông báo xử lý thành công |
| **Luồng sự kiện thay thế** | **STT** | **Thực hành** | **Hành động** |
| | 1.5a | Tác nhân | Ấn nút "Từ chối", nhập lý do từ chối và xác nhận |
| | 1.5b | Hệ thống | Cập nhật trạng thái sang "Từ chối" và gửi email kèm lý do cho người đặt |
| | 1.6a | Hệ thống | Nếu khung giờ đã bị một lịch khác chiếm trước, hiển thị cảnh báo xung đột cho Quản trị viên |
| **Hậu điều kiện** | Không | | |

---

### 2.3.4. Đặc tả use case Xem báo cáo thống kê sử dụng phòng

**Bảng 2.5. Đặc tả use case Xem báo cáo thống kê sử dụng phòng**

| Mã | UC004 | Tên | Xem báo cáo thống kê sử dụng phòng |
| :--- | :--- | :--- | :--- |
| **Tác nhân** | Quản trị viên | | |
| **Tiền điều kiện** | Người dùng đã đăng nhập với quyền Quản trị viên | | |
| **Luồng sự kiện** | **STT** | **Thực hành** | **Hành động** |
| | 1.1 | Tác nhân | Ấn chọn mục "Báo cáo thống kê" trong trang quản trị |
| | 1.2 | Hệ thống | Hiển thị bảng điều khiển thống kê mặc định theo tháng hiện tại |
| | 1.3 | Tác nhân | Chọn khoảng thời gian thống kê và nhóm phòng cần xem |
| | 1.4 | Tác nhân | Ấn nút "Áp dụng bộ lọc" |
| | 1.5 | Hệ thống | Tổng hợp dữ liệu đặt phòng và tính toán tỷ lệ sử dụng, số lượt hủy |
| | 1.6 | Hệ thống | Hiển thị biểu đồ tần suất sử dụng theo phòng và bảng tổng hợp theo khung giờ |
| | 1.7 | Tác nhân | Ấn nút "Xuất báo cáo" để tải dữ liệu về máy |
| | 1.8 | Hệ thống | Tạo tệp CSV tương ứng với bộ lọc hiện tại và trả về cho trình duyệt tải xuống |
| **Luồng sự kiện thay thế** | **STT** | **Thực hành** | **Hành động** |
| | 1.5a | Hệ thống | Nếu không có dữ liệu đặt phòng trong khoảng thời gian đã chọn, hiển thị trạng thái trống |
| | 1.7a | Tác nhân | Không xuất tệp mà thay đổi bộ lọc để xem tiếp các giai đoạn khác |
| **Hậu điều kiện** | Không | | |

---

## 2.4. Yêu cầu phi chức năng

Bên cạnh các yêu cầu chức năng đã mô hình hóa ở trên, hệ thống cần đáp ứng các yêu cầu phi chức năng sau để đảm bảo vận hành ổn định trong môi trường doanh nghiệp thực tế:

### 2.4.1. Yêu cầu chung
Dữ liệu lịch họp, trạng thái phòng và danh sách thiết bị phải được đồng bộ nhất quán giữa mọi phiên đăng nhập của người dùng. Khi một lịch họp được tạo mới, phê duyệt hoặc hủy bỏ, thông tin cập nhật cần được phản ánh chính xác trên toàn bộ các màn hình liên quan mà không xảy ra sai lệch trạng thái.

### 2.4.2. Yêu cầu về hiệu năng
Hệ thống cần đảm bảo thời gian phản hồi nhanh trong điều kiện vận hành hằng ngày của doanh nghiệp. Cụ thể, các thao tác tìm kiếm phòng trống, gửi yêu cầu đặt phòng, tải danh sách lịch cá nhân và hiển thị biểu đồ thống kê phải có thời gian phản hồi trung bình không vượt quá `3 giây`.

### 2.4.3. Yêu cầu về bảo mật và độ tin cậy
Thông tin tài khoản và mật khẩu người dùng phải được mã hóa an toàn trước khi lưu trữ, kết hợp cơ chế xác thực phiên đăng nhập bằng token. Hệ thống phải phân quyền rõ ràng giữa Nhân viên và Quản trị viên, đảm bảo người dùng chỉ có thể chỉnh sửa hoặc hủy các lịch họp do chính mình tạo ra.

### 2.4.4. Yêu cầu về giao diện người dùng
Giao diện web cần được thiết kế tối giản, trực quan và sử dụng hoàn toàn tiếng Việt nhất quán để nhân viên không mất thời gian làm quen. Các trạng thái phòng (trống, đã đặt, chờ duyệt) cần được phân biệt rõ bằng màu sắc và bố cục phải hiển thị tốt trên cả màn hình máy tính lẫn máy tính bảng.

### 2.4.5. Yêu cầu về khả năng bảo trì và mở rộng
Mã nguồn hệ thống cần được tổ chức theo cấu trúc phân tầng rõ ràng giữa giao diện, xử lý nghiệp vụ và truy xuất dữ liệu. Kiến trúc này cho phép dễ dàng bổ sung thêm chi nhánh văn phòng mới, mở rộng loại tài nguyên đặt chỗ hoặc tích hợp đồng bộ lịch với các nền tảng bên thứ ba trong tương lai.
