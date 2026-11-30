# BƯỚC 13: KẾ HOẠCH KIỂM THỬ VÀ ĐẢM BẢO CHẤT LƯỢNG (QA)

* **Dự án:** Virtual Study Room (VSR) — Nền tảng phòng học nhóm trực tuyến tích hợp thời gian thực
* **Kho mã nguồn:** [https://github.com/duongnguyenminhdai-ctrl/qldapm](https://github.com/duongnguyenminhdai-ctrl/qldapm)
* **Nhóm thực hiện:** Nguyễn Minh Đại Dương (**N23DCCN082**), Nguyễn Thành Nam (**N23DCCN108**), Lê Văn Tịnh (**N23DCCN131**)
* **Các tệp mã nguồn đối chiếu chính:**
  * `backend/src/models/Room.js`, `backend/src/controllers/room.controller.js`
  * `backend/src/models/Transaction.js`, `backend/src/controllers/payment.controller.js`
  * `backend/src/middlewares/uploadMiddleware.js` (`MAX_FILE_SIZE = 15 MB`)
  * `backend/src/routes/aiTutor.routes.js`, `backend/src/middlewares/securityMiddleware.js` (`aiRateLimiter`)
  * `backend/src/middlewares/authMiddleware.js` (`protect`, `requirePro`, `requireAdmin`)

---

## 1. CHIẾN LƯỢC KIỂM THỬ THEO MỨC (KIM TỰ THÁP KIỂM THỬ)

Hệ thống áp dụng mô hình **Kim tự tháp kiểm thử**: tập trung số lượng lớn các bài kiểm thử đơn vị ở tầng đáy (nhanh, ổn định), kiểm thử tích hợp API/CSDL ở tầng giữa, và giữ số lượng vừa đủ các ca kiểm thử đầu cuối (E2E) ở tầng đỉnh để tránh CI chạy chậm và đỏ giả (*flaky*).

| Mức kiểm thử | Mục tiêu | Công cụ | Tiêu chí đạt | Số test dự kiến |
| :--- | :--- | :--- | :--- | :---: |
| **Đơn vị (Unit)** | Kiểm tra các hàm logic thuần, validate biên, tính chuỗi `streak`, hàm ký `HMAC-SHA512` VNPay, chuẩn hóa tên file UTF-8 | `Vitest` / `Jest` | Coverage $\ge 80\%$, tỷ lệ đỏ giả $\le 1\%$, 100% pass | `120+` |
| **Tích hợp (Integration)** | Kiểm tra luồng REST API + MongoDB (`auth`, `rooms`, `payment`, `upload`, `ai`) và sự kiện `Socket.io` | `Supertest` + `mongodb-memory-server` | 100% endpoint trọng yếu pass, đúng mã HTTP (`200/201/400/403/429`) | `35` |
| **Đầu cuối (E2E)** | Kiểm tra các luồng nghiệp vụ sống còn trên trình duyệt (Đăng nhập $\rightarrow$ Tạo phòng $\rightarrow$ LiveKit/Whiteboard $\rightarrow$ VNPay $\rightarrow$ AI Tutor) | `Playwright` | 100% luồng Must pass trên Staging, tổng thời gian CI $\le 15$ phút | `10` |
| **Hiệu năng (Performance)** | Đo độ trễ $p95$, sức chịu tải đồng thời và kiểm tra rò rỉ tài nguyên (soak test) | `k6` / `Artillery` | Ở tải dự kiến 200 CCU: $p95 \le 250\text{ ms}$, tỷ lệ lỗi $< 0,1\%$; `aiRateLimiter` chặn đúng 20 req/phút | `6` |
| **Bảo mật (Security)** | Kiểm thử phân quyền RBAC/IDOR, JWT `HS256`, Path Traversal, NoSQL Injection | `OWASP ZAP`, `npm audit`, bộ test API bảo mật | Không còn lỗ hổng Nghiêm trọng/Cao; mọi truy cập trái phép trả `403`/`401` | `12` |
| **Chấp nhận (UAT)** | Xác nhận hệ thống đáp ứng đúng nhu cầu sử dụng thực tế trước khi Go-live | Người dùng thật trên môi trường **Staging** | 100% kịch bản UAT đạt tiêu chí chấp nhận và có biên bản ký duyệt | `3` |

---

## 2. DANH MỤC 30 TEST CASES CHI TIẾT

### 2.1. Phân hoạch tương đương & Giá trị biên (6 Test Cases)
**Đối tượng kiểm thử:** Giới hạn dung lượng tệp tải lên (`MAX_FILE_SIZE = 15 MB` trong `backend/src/middlewares/uploadMiddleware.js`) — miền hợp lệ số nguyên theo MB: $[1, 15]$ (tương ứng byte: $[1, 15 \times 1024 \times 1024]$).

| Mã TC | Yêu cầu | Kỹ thuật | Điều kiện đầu & Các bước | Dữ liệu đầu vào | Kết quả mong đợi |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-BND-01** | FR-11 | Giá trị biên dưới (`lo - 1`) | User đã đăng nhập vào phòng; gọi `POST /api/upload` đính kèm tệp rỗng | Tệp `.pdf` dung lượng `0 bytes` (`0 MB`) | Từ chối (`400 Bad Request`), không tải lên Cloudinary. |
| **TC-BND-02** | FR-11 | Giá trị biên dưới (`lo`) | User đã đăng nhập vào phòng; gọi `POST /api/upload` | Tệp `.pdf` dung lượng `1 KB` ($\approx 1$ đơn vị hợp lệ tối thiểu) | Chấp nhận (`200/201`), trả về `fileUrl` Cloudinary hợp lệ. |
| **TC-BND-03** | FR-11 | Giá trị biên dưới (`lo + 1`) | User đã đăng nhập vào phòng; gọi `POST /api/upload` | Tệp `.docx` dung lượng `2 MB` | Chấp nhận (`200/201`), lưu bản ghi `RoomFile`. |
| **TC-BND-04** | FR-11 | Giá trị biên trên (`hi - 1`) | User đã đăng nhập vào phòng; gọi `POST /api/upload` | Tệp `.pdf` dung lượng `14 MB` | Chấp nhận (`200/201`), tải lên thành công. |
| **TC-BND-05** | FR-11 | Giá trị biên trên (`hi`) | User đã đăng nhập vào phòng; gọi `POST /api/upload` | Tệp `.zip` dung lượng đúng `15 MB` (`15728640 bytes`) | Chấp nhận (`200/201`), không báo lỗi quá dung lượng. |
| **TC-BND-06** | FR-11 | Giá trị biên trên (`hi + 1`) | User đã đăng nhập vào phòng; gọi `POST /api/upload` | Tệp `.zip` dung lượng `15 MB + 1 byte` (`16 MB`) | Từ chối (`400/413 Limit Exceeded`), Multer ngắt stream, không đẩy lên Cloudinary. |

---

### 2.2. Bảng quyết định (8 Test Cases)
**Đối tượng kiểm thử:** Quy tắc tạo phòng học (`POST /api/rooms/create` trong `backend/src/controllers/room.controller.js`) với 3 điều kiện ($2^3 = 8$ cột):
* **C1:** Người dùng đã có phòng học đang hoạt động chưa (`existingActiveRoom` còn trong hạn 10 phút)? (`Đ` = Có, `S` = Không)
* **C2:** Số thành viên tối đa yêu cầu `maxMembers > 20`? (`Đ` = Có, `S` = Không)
* **C3:** Tài khoản là VIP (`isPro = true`) hoặc Quản trị viên (`role = "ADMIN"`)? (`Đ` = Có, `S` = Không)

| Điều kiện / Cột | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **C1: Đang là Host phòng hoạt động** | Đ | Đ | Đ | Đ | S | S | S | S |
| **C2: Yêu cầu `maxMembers > 20`** | Đ | Đ | S | S | Đ | Đ | S | S |
| **C3: Là tài khoản VIP / Admin** | Đ | S | Đ | S | Đ | S | Đ | S |
| **Hành động mong đợi** | Từ chối `400` | Từ chối `400` | Từ chối `400` | Từ chối `400` | Cho phép `201` ($\le 60$) | Từ chối `403` (`VIP_REQUIRED_MAX_MEMBERS`) | Cho phép `201` ($\le 20$) | Cho phép `201` ($\le 20$) |

*(Bảng rút gọn còn 4 quy tắc: `C1=Đ -> 400`; `C1=S, C2=Đ, C3=Đ -> 201`; `C1=S, C2=Đ, C3=S -> 403`; `C1=S, C2=S -> 201`).*

| Mã TC | Yêu cầu | Kỹ thuật | Điều kiện đầu & Các bước | Dữ liệu đầu vào | Kết quả mong đợi |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-DT-01** | FR-03 | Bảng quyết định (Cột 1) | User VIP đang làm Host phòng A (`active`); gọi `POST /api/rooms/create` | `{ title: "Room 2", maxMembers: 40 }` | HTTP `400`: *"Bạn đang có phòng học đang hoạt động, không thể tạo thêm phòng mới."* |
| **TC-DT-02** | FR-03 | Bảng quyết định (Cột 2) | User Thường đang làm Host phòng A (`active`); gọi `POST /api/rooms/create` | `{ title: "Room 2", maxMembers: 40 }` | HTTP `400`: Từ chối tạo phòng thứ 2. |
| **TC-DT-03** | FR-03 | Bảng quyết định (Cột 3) | User VIP đang làm Host phòng A (`active`); gọi `POST /api/rooms/create` | `{ title: "Room 2", maxMembers: 15 }` | HTTP `400`: Từ chối tạo phòng thứ 2. |
| **TC-DT-04** | FR-03 | Bảng quyết định (Cột 4) | User Thường đang làm Host phòng A (`active`); gọi `POST /api/rooms/create` | `{ title: "Room 2", maxMembers: 15 }` | HTTP `400`: Từ chối tạo phòng thứ 2. |
| **TC-DT-05** | FR-03 | Bảng quyết định (Cột 5) | User VIP chưa sở hữu phòng nào; gọi `POST /api/rooms/create` | `{ title: "Big VIP Room", maxMembers: 50 }` | HTTP `201 Created`: tạo phòng với `maxMembers = 50` (tối đa `60`). |
| **TC-DT-06** | FR-03 | Bảng quyết định (Cột 6) | User Thường (`isPro: false`) chưa sở hữu phòng nào; gọi `POST /api/rooms/create` | `{ title: "Big Free Room", maxMembers: 30 }` | HTTP `403`: `code = "VIP_REQUIRED_MAX_MEMBERS"`. |
| **TC-DT-07** | FR-03 | Bảng quyết định (Cột 7) | User VIP chưa sở hữu phòng nào; gọi `POST /api/rooms/create` | `{ title: "Small VIP Room", maxMembers: 20 }` | HTTP `201 Created`: tạo phòng với `maxMembers = 20`. |
| **TC-DT-08** | FR-03 | Bảng quyết định (Cột 8) | User Thường chưa sở hữu phòng nào; gọi `POST /api/rooms/create` | `{ title: "Normal Room", maxMembers: 20 }` | HTTP `201 Created`: tạo phòng với `maxMembers = 20`. |

---

### 2.3. Kiểm thử chuyển trạng thái (7 Test Cases)
**Đối tượng kiểm thử:** Máy trạng thái **Giao dịch thanh toán VNPay** (`Transaction.js`: `PENDING`, `SUCCESS`, `FAILED`, `EXPIRED`, `CANCELLED`) và **Vòng đời phòng học** (`Room.js`: `active`, `waiting_host`, `closed`).

| Mã TC | Yêu cầu | Kỹ thuật | Điều kiện đầu & Các bước | Dữ liệu đầu vào | Kết quả mong đợi |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-ST-01** | FR-18 | Chuyển hợp lệ | `Transaction` đang ở `PENDING`; gọi `GET /api/payment/vnpay-ipn` hợp lệ | `vnp_ResponseCode = "00"`, chữ ký `HMAC-SHA512` đúng | Chuyển `PENDING -> SUCCESS`; `User.isPro = true`; cộng ngày VIP đúng 1 lần. |
| **TC-ST-02** | FR-18 | Chuyển hợp lệ | `Transaction` đang ở `PENDING`; VNPay báo thất bại | `vnp_ResponseCode = "24"` (khách hủy), chữ ký đúng | Chuyển `PENDING -> CANCELLED`/`FAILED`; giữ nguyên `User.isPro = false`. |
| **TC-ST-03** | FR-18 | Chuyển không hợp lệ (Lặp/Hồi sinh) | `Transaction` đã ở trạng thái kết thúc `SUCCESS`; gửi lại callback IPN lần 2 | `vnp_ResponseCode = "00"` lặp lại cho cùng `orderId` | Từ chối cộng dồn lần 2 (`RspCode: "02" Order already confirmed`), trạng thái giữ `SUCCESS`. |
| **TC-ST-04** | FR-18 | Chuyển không hợp lệ (Hồi sinh) | `Transaction` đã ở `FAILED`; gửi callback IPN báo thành công giả | `vnp_ResponseCode = "00"` cho giao dịch đã `FAILED` | Từ chối chuyển `FAILED -> SUCCESS`, không nâng cấp VIP. |
| **TC-ST-05** | FR-13 | Chuyển hợp lệ | Phòng học đang `active`; Host thoát quá ân hạn 15s (chuyển `waiting_host`) rồi quay lại trong 10 phút | Sự kiện `room:join` của Host trước `10 phút` | Chuyển `active -> waiting_host -> active`, `hostLeftAt = null`, không mất phòng. |
| **TC-ST-06** | FR-13 | Chuyển hợp lệ | Phòng ở `waiting_host` vượt quá 10 phút không có Host quay lại | `Date.now() - hostLeftAt >= 10 phút` | Job dọn dẹp chuyển `waiting_host -> closed`, `isActive = false`, xóa tệp Cloudinary phòng. |
| **TC-ST-07** | FR-13 | Chuyển không hợp lệ (Hồi sinh) | Phòng học đã ở trạng thái `closed` (`isActive = false`); thành viên gọi API vào phòng theo `roomCode` cũ | `POST /api/rooms/join` với `roomCode` của phòng `closed` | Từ chối (`404`/`400`), không được hồi sinh phòng `closed` về `active`. |

---

### 2.4. Kiểm thử phân quyền RBAC & Bảo mật (5 Test Cases)
**Ma trận quyền kiểm thử:** 4 vai trò (`Guest`, `USER` Thường, `VIP/Pro`, `ADMIN`) trên các tài nguyên bảo vệ.

| Mã TC | Yêu cầu | Kỹ thuật | Điều kiện đầu & Các bước | Dữ liệu đầu vào | Kết quả mong đợi |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-SEC-01** | NFR-04 / FR-19 | Phân quyền RBAC | `Guest` (không gửi JWT) gọi `POST /api/ai/tutor` | Header không có `Authorization` | HTTP `401 Unauthorized` (chặn tại `protect`). |
| **TC-SEC-02** | NFR-04 / FR-19 | Phân quyền RBAC | User `USER` Thường (`isPro: false`) gọi `POST /api/ai/tutor` | JWT hợp lệ của User Thường | HTTP `403 Forbidden` (chặn tại `requirePro`). |
| **TC-SEC-03** | NFR-04 / FR-22 | Phân quyền RBAC | User `VIP/Pro` (`role: "USER"`) gọi endpoint quản trị `GET /api/admin/users` | JWT hợp lệ của User VIP | HTTP `403 Forbidden` (chặn tại `requireAdmin`). |
| **TC-SEC-04** | NFR-04 / FR-29 | Chống Path Traversal / IDOR | User A gọi API tải transcript hoặc xóa file không thuộc quyền của mình | `GET /api/notifications/download-transcript/../../../etc/passwd` | HTTP `400/404` (`path.basename` chặn điều hướng thư mục) hoặc `403` nếu sai chủ sở hữu. |
| **TC-SEC-05** | NFR-04 / FR-02 | Chống giả mạo JWT | Kẻ tấn công gửi JWT tự tạo với header `alg: "none"` vào route có `protect` | `Authorization: Bearer <token alg=none>` | HTTP `401 Unauthorized` (`jwt.verify` ép cứng `algorithms: ["HS256"]`). |

---

### 2.5. Kiểm thử Hiệu năng, Rate Limit & Xác thực (4 Test Cases)

| Mã TC | Yêu cầu | Kỹ thuật | Điều kiện đầu & Các bước | Dữ liệu đầu vào | Kết quả mong đợi |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **TC-PERF-01** | NFR-01 | Kiểm thử tải (Load Test) | Môi trường Staging; chạy kịch bản `k6` mô phỏng 200 người dùng đồng thời vào phòng & lấy danh sách | `vus: 200`, `duration: 5m` | Tỷ lệ lỗi $< 0,1\%$, độ trễ $p95 \le 250\text{ ms}$, sĩ số `maxMembers` không bị vượt quá khi join đồng thời. |
| **TC-PERF-02** | NFR-01 / FR-19 | Kiểm thử giới hạn tốc độ | User VIP có JWT hợp lệ gửi liên tiếp 25 request tới `POST /api/ai/tutor` trong 60 giây | 25 request hợp lệ liên tiếp | Request 1–20: `200 OK`; Request 21–25: `429 Too Many Requests` (`aiRateLimiter`). |
| **TC-AUTH-01** | FR-01 | Kiểm thử tích hợp | Email chưa tồn tại; gọi `register-request-otp` $\rightarrow$ lấy OTP $\rightarrow$ `register-verify-otp` | `{ email: "sv@ptit.edu.vn", otp: "123456" }` | HTTP `201`, tạo `User` với `isVerified = true`, bản ghi `OtpVerification` bị xóa khỏi DB. |
| **TC-AUTH-02** | FR-02 | Kiểm thử bảo mật xác thực | Tài khoản tồn tại; gọi `POST /api/auth/login` sai mật khẩu 5 lần liên tiếp | `{ email: "sv@ptit.edu.vn", password: "wrong" }` $\times 5$ | Lần 1–4: `401`; Lần 5: HTTP `423 ACCOUNT_LOCKED` khóa trong 15 phút. |

---

## 3. MA TRẬN TRUY VẾT YÊU CẦU (RTM) CHO MỌI YÊU CẦU MUST

| Mã yêu cầu | Mức | Mô tả yêu cầu cốt lõi | Module kỹ thuật | Test Case ánh xạ | Trạng thái kế hoạch |
| :--- | :---: | :--- | :--- | :--- | :---: |
| **FR-01** | Must | Đăng ký & xác thực 2 bước qua Email OTP | `authController.js`, `OtpVerification.js`, `mailer.js` | `TC-AUTH-01` | Đã có TC |
| **FR-02** | Must | Đăng nhập JWT (`HS256`), khóa tài khoản 5 lần sai | `authController.js`, `authMiddleware.js` | `TC-AUTH-02`, `TC-SEC-05` | Đã có TC |
| **FR-03** | Must | Tạo phòng học, giới hạn 1 phòng Host, giới hạn sĩ số Thường/VIP | `room.controller.js`, `Room.js` | `TC-DT-01` .. `TC-DT-08` | Đã có TC |
| **FR-04 / FR-05** | Must | Tìm kiếm, tham gia phòng & phòng chờ duyệt `APPROVAL_REQUIRED` | `room.controller.js`, `sockets/index.js` | `TC-DT-07`, `TC-ST-07` | Đã có TC |
| **FR-06..FR-10** | Must | Video LiveKit, Whiteboard, Pomodoro, Lo-Fi, Chat thời gian thực | `livekit.controller.js`, `sockets/index.js` | Kiểm thử tích hợp Socket/Playwright + UAT-02 | Đã có kế hoạch |
| **FR-11** | Must | Tải lên & chia sẻ tài liệu phòng (tối đa `15 MB`) | `uploadMiddleware.js`, `upload.controller.js` | `TC-BND-01` .. `TC-BND-06` | Đã có TC |
| **FR-13** | Must | Quản lý vòng đời phòng: ân hạn 15s, đóng sau 10p vắng Host | `room.controller.js`, `roomCleanup.js` | `TC-ST-05`, `TC-ST-06`, `TC-ST-07` | Đã có TC |
| **FR-18** | Must | Thanh toán gói VIP qua VNPay Sandbox & xử lý IPN an toàn | `payment.controller.js`, `Transaction.js` | `TC-ST-01` .. `TC-ST-04` | Đã có TC |
| **FR-19 / FR-29** | Must | Study AI Tutor & Tóm tắt biên bản buổi học (chỉ VIP) | `aiTutor.routes.js`, `aiTutor.service.js` | `TC-SEC-01`, `TC-SEC-02`, `TC-PERF-02` | Đã có TC |
| **FR-22 / FR-32** | Must | Dashboard Quản trị & CRUD gói dịch vụ (`ADMIN`) | `admin.controller.js`, `authMiddleware.js` | `TC-SEC-03` | Đã có TC |
| **NFR-01** | Must | Hiệu năng $p95 \le 250\text{ ms}$ ở 200 CCU, giới hạn tốc độ AI 20 req/phút | `securityMiddleware.js`, `server.js` | `TC-PERF-01`, `TC-PERF-02` | Đã có TC |
| **NFR-04** | Must | Phân quyền RBAC, chống Path Traversal, JWT `alg: "none"` | `authMiddleware.js`, `notification.controller.js` | `TC-SEC-01` .. `TC-SEC-05` | Đã có TC |

---

## 4. DEFINITION OF DONE (DoD) VÀ TIÊU CHÍ KẾT THÚC KIỂM THỬ

### Definition of Done (DoD) của nhóm (7 điều kiện đo được)
1. **Mã nguồn & Review:** 100% Pull Request được ít nhất 01 thành viên khác review và vượt qua kiểm tra cú pháp/lint (`npx next lint`, `npm run build`, `node -c`).
2. **Độ phủ đơn vị:** Độ phủ kiểm thử đơn vị (Unit test coverage) đạt $\ge 80\%$ cho `utils/`, `services/` và các logic nghiệp vụ (`maxMembers`, `uploadMiddleware`, `Transaction`).
3. **Kiểm thử tích hợp:** 100% API endpoints và sự kiện `Socket.io` mới có test case tích hợp pass trên môi trường CI.
4. **Truy vết RTM:** 100% yêu cầu mức **Must** trong Ma trận truy vết (RTM) đều được ánh xạ tới ít nhất 01 Test Case đạt.
5. **Lỗi tồn đọng:** `0` lỗi mức **Nghiêm trọng (Critical)** hoặc **Cao (High)** còn đang mở tại thời điểm phát hành.
6. **Bảo mật & Bí mật:** Quét `npm audit` / `CodeQL` không có lỗ hổng `CRITICAL`, không lộ bí mật (`JWT_SECRET`, `GEMINI_API_KEY`, `VNP_HASH_SECRET`) trong lịch sử Git.
7. **UAT & Tài liệu:** Toàn bộ kịch bản UAT được người dùng đại diện thực hiện trên môi trường Staging, có biên bản xác nhận và cập nhật tài liệu vận hành.

### Tiêu chí kết thúc kiểm thử cho bản phát hành cuối kỳ
* 100% Test Cases cho các yêu cầu **Must** (bao gồm 30 ca kiểm thử mẫu ở Mục 2) đạt trạng thái **Pass**.
* Hiệu năng đo trên Staging ở 200 người dùng đồng thời đạt $p95 \le 250\text{ ms}$ và tỷ lệ lỗi $< 0,1\%$.
* Không còn lỗi Nghiêm trọng/Cao mở; các lỗi Trung bình/Thấp (nếu có) đều có kế hoạch khắc phục và được Trưởng nhóm phê duyệt.
* Đạt đủ 3/3 kịch bản UAT có xác nhận từ người dùng đại diện trên Staging.

---

## 5. KỊCH BẢN KIỂM THỬ CHẤP NHẬN NGƯỜI DÙNG (UAT — 3 KỊCH BẢN)

* **Môi trường thực hiện:** Staging (`https://qldapm-one.vercel.app` & Render Staging + VNPay Sandbox).
* **Người thực hiện:** Người dùng nghiệp vụ thật (đại diện Sinh viên tự học, Trưởng nhóm học tập và Quản trị viên hệ thống — **không phải** lập trình viên trực tiếp viết tính năng tự test trên máy dev).

| Kịch bản | Người dùng nghiệp vụ | Bối cảnh công việc thật | Các bước thực hiện | Tiêu chí chấp nhận |
| :--- | :--- | :--- | :--- | :--- |
| **UAT-01: Tổ chức buổi học nhóm ôn thi cuối kỳ** | 01 Trưởng nhóm (Host) + 04 Sinh viên | Nhóm 5 bạn học ôn môn PTTK HTTT vào buổi tối, cần chia sẻ tài liệu PDF đề cương và học theo nhịp Pomodoro 25 phút. | 1. Host đăng nhập, tạo phòng học chế độ `APPROVAL_REQUIRED`.<br>2. Gửi mã phòng 6 ký tự/QR cho 4 bạn vào phòng chờ.<br>3. Host duyệt từng bạn vào phòng, bật đồng hồ Pomodoro 25 phút và tải lên tệp `DeCuong_PTTK.pdf` (8 MB).<br>4. Cả nhóm cùng vẽ sơ đồ trên Whiteboard và kiểm tra đồng bộ thời gian. | - 4/4 thành viên vào đúng phòng sau khi duyệt.<br>- Đồng hồ Pomodoro và nét vẽ Whiteboard đồng bộ giữa tất cả máy lệch $< 1\text{ s}$.<br>- Tải lên & tải xuống tệp PDF 8 MB thành công. |
| **UAT-02: Nâng cấp gói Pro qua VNPay và sử dụng Study AI Tutor** | 01 Sinh viên có nhu cầu hỏi bài AI khuya | Sinh viên cần giải thích đoạn code bị lỗi và tóm tắt ghi chú buổi học bằng AI. | 1. Sinh viên (tài khoản Thường) thử mở AI Tutor và tạo phòng 30 người để xác nhận bị chặn đúng.<br>2. Chọn gói `PRO_1M`, thanh toán qua VNPay Sandbox (thẻ test NCB).<br>3. Quay lại phòng học, mở Study AI Tutor chế độ `EXPLAIN_CODE` hỏi bài và xem kết quả.<br>4. Thử hỏi liên tục hoặc kiểm tra trạng thái VIP trên hồ sơ. | - Tài khoản Thường bị chặn ở AI Tutor và phòng $> 20$ người.<br>- Sau thanh toán VNPay Sandbox thành công, tài khoản tự động lên Pro (`isPro = true`) ngay lập tức.<br>- Study AI Tutor trả lời Markdown rõ ràng, chính xác trong $< 10\text{ s}$. |
| **UAT-03: Quản trị viên kiểm duyệt hệ thống và xử lý vi phạm** | 01 Quản trị viên (Admin) | Có báo cáo tài khoản spam trong phòng học công khai và cần đối soát doanh thu gói Pro trong ngày. | 1. Đăng nhập tài khoản Admin, truy cập `/admin`.<br>2. Xem danh sách phòng đang hoạt động, giao dịch VNPay thành công trong ngày.<br>3. Thực hiện khóa (`BLOCKED`) tài khoản spam.<br>4. Từ trình duyệt của tài khoản bị khóa, thử gửi API tạo phòng hoặc gọi AI Tutor. | - Dashboard hiển thị đúng số liệu giao dịch và phòng học hiện tại.<br>- Ngay sau khi khóa (tối đa sau cache 15s), tài khoản bị khóa bị chặn với mã `403 ACCOUNT_BANNED` ở mọi thao tác. |

