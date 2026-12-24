# MOTIF VIẾT CHƯƠNG 2 — KHẢO SÁT VÀ PHÂN TÍCH YÊU CẦU (CHUẨN SOICT)

> **Mục đích:** Tài liệu đặc tả **motif (mô-típ viết bài)** cho Chương 2 theo phong cách gọn, mạch lạc, không lòng vòng của đồ án tốt nghiệp SoICT. Có thể dùng trực tiếp làm prompt/quy chuẩn cho AI Agent khi viết Chương 2, đồng thời làm **khung chuẩn (meta-motif)** để xây dựng các motif tương tự cho Chương 1, 3, 4, 5, 6.

---

## 1. Thông số tổng quan của Motif
- **Độ dài mục tiêu:** 12–16 trang (chiếm ~20% tổng báo cáo).
- **Phong cách:** Ngắn gọn, trực quan, ưu tiên **bảng ký hiệu + sơ đồ + bảng tương tác từng bước** thay cho đoạn văn kể lể.
- **Văn phong:** Tiếng Việt học thuật, nhất quán ngôi xưng (*"em"* hoặc trung tính), câu chủ động, đi thẳng vào nghiệp vụ.
- **Nguyên tắc phân tách:** Chương 2 chỉ trả lời câu hỏi **“Hệ thống cần làm GÌ và tại sao?”** — tuyệt đối không ôm phần thiết kế giao diện chi tiết, cấu trúc bảng CSDL hay kịch bản kiểm thử (những phần đó thuộc Chương 4).

---

## 2. Bản đồ cấu trúc & Ngân sách trang (Skeleton)

```text
CHƯƠNG 2. KHẢO SÁT VÀ PHÂN TÍCH YÊU CẦU                (12–16 trang)
├── [Đoạn dẫn nhập chương]                              (0.2 trang)
├── 2.1. Khảo sát hiện trạng                            (4–5 trang)
│   ├── 2.1.1. Khảo sát một số ứng dụng/hệ thống        (3–3.5 trang)
│   └── 2.1.2. Đánh giá và định hướng phát triển        (1–1.5 trang)
├── 2.2. Tổng quan chức năng                            (3.5–4 trang)
│   ├── 2.2.1. Biểu đồ use case tổng quát               (1 trang)
│   ├── 2.2.2. Biểu đồ use case phân rã [Chức năng lõi] (1.5 trang)
│   └── 2.2.3. Quy trình nghiệp vụ                      (1–1.5 trang)
├── 2.3. Đặc tả chức năng                               (3–5 trang)
│   ├── 2.3.1. Đặc tả use case [UC001]                  (đúng 1 trang)
│   ├── 2.3.2. Đặc tả use case [UC002]                  (đúng 1 trang)
│   └── ... (tối đa 3–5 UC cốt lõi)
└── 2.4. Yêu cầu phi chức năng                          (1–1.5 trang)
    ├── 2.4.1. Yêu cầu chung
    ├── 2.4.2. Yêu cầu về hiệu năng
    ├── 2.4.3. Yêu cầu về bảo mật và độ tin cậy
    ├── 2.4.4. Yêu cầu về giao diện người dùng
    └── 2.4.5. Yêu cầu về khả năng bảo trì và mở rộng
```

---

## 3. Công thức viết chi tiết từng mục

### [Đoạn dẫn nhập chương]
- **Công thức (1 đoạn, 2–3 câu):** *Mục tiêu của chương* → *Thực hiện khảo sát các giải pháp hiện có để rút kinh nghiệm* → *Từ đó làm cơ sở xác định yêu cầu chức năng và phi chức năng cho hệ thống.*

---

### Motif `2.1` — Khảo sát hiện trạng
#### `2.1.1` Khảo sát một số ứng dụng/hệ thống
Lặp lại **cùng một cấu trúc đối xứng** cho 2–3 sản phẩm thực tế:
1. **Tiêu đề nhỏ:** `a) [Tên hệ thống 1]`, `b) [Tên hệ thống 2]`, `c) [Tên hệ thống 3]`.
2. **Câu dẫn (1 câu):** Giới thiệu ngắn gọn hệ thống đó là gì và dẫn tới ảnh chụp giao diện (`Hình 2.x`).
3. **Đúng 2 gạch đầu dòng đánh giá (mỗi ý 2–4 câu):**
   - **Ưu điểm:** Điểm mạnh nổi bật nhất về tính năng / trải nghiệm / quy trình.
   - **Nhược điểm:** Hạn chế cụ thể liên quan trực tiếp đến bài toán mình định giải.

#### `2.1.2` Đánh giá và định hướng phát triển
1. **Bảng ma trận so sánh (`Bảng 2.1`):**
   - Hàng = 5–8 tiêu chí nghiệp vụ quan trọng nhất.
   - Cột = Các hệ thống đã khảo sát (+ tùy chọn cột hệ thống đề xuất).
   - Ô dữ liệu chỉ dùng **ký hiệu đơn**: `✓` (Có), `x` (Không), `-` (Một phần) + 1 dòng chú thích ký hiệu ngay dưới bảng.
2. **Đoạn tổng hợp khoảng trống (1 đoạn, 3–4 câu):** Chỉ ra điểm chung mà các đối thủ chưa làm tốt.
3. **Danh sách định hướng phát triển (5–8 gạch đầu dòng):**
   - Công thức mỗi dòng: `**Cụm tính năng/mục tiêu in đậm:** 1–2 câu giải thích ngắn gọn.`
   - Mọi gạch đầu dòng ở đây phải ánh xạ trực tiếp sang các Use Case ở mục `2.2`.

---

### Motif `2.2` — Tổng quan chức năng
#### `2.2.1` Biểu đồ use case tổng quát
- 1–2 câu dẫn tới `Hình 2.x`.
- Sơ đồ gồm: khung ranh giới mang tên hệ thống, các tác nhân chính đặt ngoài khung, 5–8 Use Case mức cao đặt tên dạng **Động từ + Danh từ**.
- Gắn dấu `*` vào Use Case cốt lõi nhất để báo hiệu sẽ phân rã ở mục `2.2.2`.

#### `2.2.2` Biểu đồ use case phân rã
- 1 câu dẫn tới `Hình 2.x` (phân rã riêng cho Use Case có dấu `*`).
- Dùng quan hệ `<<include>>` / `<<extend>>` một cách tiết chế, chỉ khi thực sự rõ nghĩa.
- Ngay dưới hình: 1 danh sách gạch đầu dòng ngắn (mỗi Use Case con đúng 1 câu mô tả mục đích).

#### `2.2.3` Quy trình nghiệp vụ
- 1 câu dẫn tới `Hình 2.x` — dùng **UML Activity Diagram chia 2 làn (2 swimlanes): `Tác nhân` | `Hệ thống`**.
- Mô tả trọn 1 vòng đời nghiệp vụ chính từ điểm bắt đầu → rẽ nhánh điều kiện (`Đúng`/`Sai`) → thao tác chính → lưu kết quả → kết thúc.
- Dưới hình gồm đúng **2 đoạn ngắn**:
  - *Đoạn 1 (3–5 câu):* Đi qua trình tự các bước trong sơ đồ.
  - *Đoạn 2 (2–3 câu):* Giải thích ngắn vì sao quy trình này giải quyết được bài toán đã nêu ở `2.1`.

---

### Motif `2.3` — Đặc tả chức năng *(Trọng tâm chống lòng vòng)*
- **Quy tắc chọn lọc:** Chỉ chọn **3–5 Use Case lõi** (những chức năng thể hiện giá trị chính của đồ án). **Bỏ qua** các Use Case phổ thông (Đăng ký, Đăng nhập, Đổi mật khẩu, Sửa hồ sơ).
- **Quy tắc bố cục:** **Không viết đoạn văn giải thích thừa ngoài bảng.** Mỗi mục `2.3.x` chỉ gồm tiêu đề mục + đúng **1 bảng vừa khít 1 trang**.
- **Khung bảng bắt buộc:**
  1. **Phần đầu (3 dòng):** `Mã` (`UC001`...) | `Tên` ; `Tác nhân` ; `Tiền điều kiện` (1 cụm ngắn).
  2. **`Luồng sự kiện` (3 cột: `STT` | `Thực hành` | `Hành động`):**
     - Đánh số `1.1`, `1.2`, ..., `1.10`–`1.12`.
     - Cột `Thực hành` **luân phiên** `Tác nhân` ↔ `Hệ thống`.
     - Cột `Hành động`: đúng **1 câu ngắn** bắt đầu bằng động từ hành động chuẩn:
       - *Tác nhân:* `Ấn chọn...`, `Nhập...`, `Chọn...`, `Nhấn nút...`, `Xác nhận...`
       - *Hệ thống:* `Hiển thị...`, `Kiểm tra...`, `Tải và hiển thị...`, `Lưu...`, `Chuyển hướng sang...`, `Thông báo...`
  3. **`Luồng sự kiện thay thế` (cùng 3 cột):**
     - Neo trực tiếp vào số bước xảy ra rẽ nhánh (`1.4a`, `1.4b`, `1.7a`).
     - Chỉ giữ **1–4 nhánh quan trọng nhất** (thoát giữa chừng, hết giờ, trùng dữ liệu, không có kết quả).
  4. **Dòng cuối:** `Hậu điều kiện` (`Không` hoặc 1 câu ngắn nêu trạng thái dữ liệu sau khi kết thúc).

---

### Motif `2.4` — Yêu cầu phi chức năng
- 1 câu mở đầu ngắn dẫn vào 5 nhóm yêu cầu.
- Đúng **5 tiểu mục cố định** (`2.4.1` → `2.4.5`), mỗi tiểu mục dài đúng **1 đoạn 3–5 câu**:
  1. `2.4.1 Yêu cầu chung`: Tính đồng nhất dữ liệu giữa các phiên/thiết bị.
  2. `2.4.2 Yêu cầu về hiệu năng`: **Bắt buộc có ít nhất 1 chỉ số định lượng** (ví dụ: thời gian phản hồi thao tác `<= 3 giây`).
  3. `2.4.3 Yêu cầu về bảo mật và độ tin cậy`: Mã hóa mật khẩu, xác thực/phân quyền, cô lập dữ liệu người dùng.
  4. `2.4.4 Yêu cầu về giao diện người dùng`: Trực quan, nhất quán, hỗ trợ đa kích thước màn hình.
  5. `2.4.5 Yêu cầu về khả năng bảo trì và mở rộng`: Cấu trúc module hóa, dễ thêm chức năng/nghiệp vụ mới.

---

## 4. Kho mẫu câu chuyển tiếp chuẩn (Transition Phrases)

- **Dẫn hình:** *"Hình 2.x minh họa giao diện chính của [Tên hệ thống]..."*, *"Biểu đồ Use Case tổng quát của hệ thống được thể hiện trong Hình 2.x."*
- **Dẫn bảng:** *"Bảng 2.1 tổng hợp kết quả so sánh các hệ thống hiện có theo các tiêu chí đã đề ra."*, *"Chi tiết luồng tương tác của chức năng [Tên UC] được đặc tả trong Bảng 2.x."*
- **Chuyển ý từ khảo sát sang thiết kế yêu cầu:** *"Từ những hạn chế nêu trên, hệ thống được định hướng phát triển theo các mục tiêu trọng tâm sau:"*

---

## 5. Ranh giới chống phình trang (Do / Don't)

| Nên làm (DO) | Tránh làm (DON'T) |
| :--- | :--- |
| Dùng ký hiệu `✓ / x / -` trong bảng so sánh đối thủ | Viết nguyên đoạn văn dài trong từng ô bảng so sánh |
| Chỉ đặc tả 3–5 UC cốt lõi, 1 bảng/trang | Đặc tả toàn bộ 15–20 UC kể cả Đăng nhập/Đăng xuất |
| Dùng cặp hành động ngắn `Tác nhân` ↔ `Hệ thống` | Viết luồng sự kiện thành đoạn văn kể chuyện nhiều mệnh đề |
| Đẩy Wireframe, Data Dictionary, Test Case sang Chương 4 | Nhét Business Rules / danh sách trường DB vào bảng đặc tả UC |

---

## 6. Khung chuẩn để lập Motif cho các chương tiếp theo (Meta-Motif)

Khi xây dựng motif cho **Chương 1, Chương 3, Chương 4, Chương 5, Chương 6**, giữ cố định đúng **6 phần** giống file này để mọi agent đọc và thực thi đồng nhất:
1. **Thông số tổng quan** (độ dài mục tiêu, mục đích chương, nguyên tắc ranh giới).
2. **Bản đồ cấu trúc & Ngân sách trang** (cây đề mục kèm số trang từng mục).
3. **Công thức viết chi tiết từng mục** (số đoạn, số câu, cấu trúc bảng/sơ đồ bắt buộc).
4. **Kho mẫu câu chuyển tiếp** (cách dẫn hình, dẫn bảng, chuyển ý).
5. **Bảng ranh giới Do / Don't** (chống phình trang và chống trùng lặp giữa các chương).
6. **Checklist tự kiểm duyệt** (kiểm tra trước khi xuất bản).
