# Kịch bản kiểm thử tích hợp · 9e27edb

**Trạng thái chung** — Đây là kế hoạch kiểm tra thủ công suy từ mã. Chưa thực thi trong lần lập tài liệu này. Dòng dẫn tới integration-test.js xác nhận có assertion liên quan, có thể chỉ bao phủ một phần kịch bản. Chưa có kết luận đạt hay không đạt.

## Đối chiếu với kiểm thử tự động

Bảng này liên kết các ca bên dưới với kiểm thử cô lập bổ sung sau mốc 9e27edb. Cột cuối giúp xác định phần phải chạy trên môi trường tích hợp trước khi kết luận cho cả kịch bản.

| Ca liên quan | Mã kiểm thử | Phần được kiểm tra trong bộ nhớ | Phần cần kiểm tra tích hợp |
|---|---|---|---|
| A-13, M-07 | [session.test.cjs](../../tests/data-integration/session.test.cjs) | Nhận sự kiện một lần trên mỗi socket, xóa cache, giữ phiên vừa kết nối và ngắt phiên cũ | Đăng nhập, đổi mật khẩu hoặc khóa qua HTTP, kiểm tra JWT và sự kiện ở trình duyệt |
| M-02, M-03 | [transactions.test.cjs](../../tests/data-integration/transactions.test.cjs) | Điều kiện cập nhật sau 30 phút, bộ lọc 15 phút, phân trang và sắp xếp do controller tạo | Thực thi trên MongoDB thử, đọc lại các đơn để xác nhận dữ liệu và thời điểm |
| R-03 | [room-files.test.cjs](../../tests/data-integration/room-files.test.cjs) | So sánh quyền chủ phòng, thành viên, người ngoài và quản trị, kiểm tra phòng đã đóng | Phiên thật, trạng thái tham gia từ Socket.IO và tệp đã lưu |
| R-04, R-05 | [room-files.test.cjs](../../tests/data-integration/room-files.test.cjs) | Tên tệp, giao thức URL, đối chiếu chủ tài sản, ID người gửi khi tạo bản ghi | Tải tệp trên dịch vụ thử và xác minh danh sách sau khi nhận room:file-shared |

### Chạy lại bộ kiểm thử cô lập

Từ thư mục gốc với Node.js 20, chạy lệnh sau. Đường dẫn tường minh giúp cùng lệnh dùng được trên PowerShell và shell Unix.

```sh
node --test tests/data-integration/session.test.cjs tests/data-integration/transactions.test.cjs tests/data-integration/room-files.test.cjs
```

[fixture.cjs](../../tests/data-integration/fixture.cjs) nạp mã CommonJS từ thư mục backend/src của bản đang kiểm tra. Mỗi ca khai báo các phụ thuộc giả lập dùng trong bộ nhớ. Ca thiếu phụ thuộc sẽ dừng với lỗi Missing test dependency. Không cần máy chủ, tài khoản, tệp cấu hình bí mật hoặc kết nối MongoDB.

Khi ghi kết quả, giữ riêng số ca của lệnh trên và kết quả 50 kịch bản thủ công. Không cộng hai số này thành tỷ lệ bao phủ. Lệnh trên chạy độc lập với bộ test:unit trong backend.

## Điều kiện và bằng chứng

- Dùng môi trường thử độc lập, tài khoản tạm do đội kiểm thử quản lý, MongoDB riêng và bộ mô phỏng dịch vụ ngoài. Không dùng tài khoản, email hoặc đơn hàng đang vận hành. Không chạy integration-test.js trên dữ liệu cần giữ vì script có dropDatabase.
- Mặc định dùng phiên hợp lệ cho API cần xác thực. Nhóm M sử dụng ADMIN ngoại trừ ca kiểm tra quyền. Thiết lập lại dữ liệu độc lập giữa các ca. Không thực hiện xóa vĩnh viễn.
- Với VNPay chỉ dùng sandbox hoặc phản hồi hợp lệ đã chuẩn bị trong môi trường thử. Thiếu cấu hình hoặc dữ liệu mẫu thì đánh dấu bị chặn. Không giao dịch tiền thật.
- Khi kiểm tra socket, đăng ký listener trước thao tác. Đối chiếu ID phòng, ID người dùng, số lần nhận và trạng thái qua HTTP hoặc dữ liệu thử. Dọn listener sau mỗi ca.
- Ghi mã ca, phiên bản triển khai, môi trường, kết quả thực tế, thời gian, người chạy và tệp bằng chứng đã che dữ liệu cá nhân. Chỉ ghi đạt khi thỏa toàn bộ kỳ vọng. Khôi phục bộ dữ liệu ban đầu sau mỗi ca.

Các đường dẫn handler tính từ backend/src/controllers/. Kiểm tra thêm middleware tại backend/src/middlewares/authMiddleware.js, validateAuth.js và securityMiddleware.js. Mã ca ở đây dùng riêng cho tài liệu này.

## A · Xác thực và thu hồi phiên

### A-01 · Đăng ký cũ

- **Điểm vào** POST /api/users/register
- **Chuẩn bị** Email mới, tên và mật khẩu hợp lệ.
- **Thao tác** Gửi body qua đường dẫn register.
- **Kỳ vọng** 410 và OTP_REGISTRATION_REQUIRED. Không phát sinh User.
- **Căn cứ** authController.js:256 (register), backend/scripts/integration-test.js:147.

### A-02 · Xác nhận mật khẩu lệch

- **Điểm vào** POST /api/users/register-request-otp
- **Chuẩn bị** Email chưa dùng.
- **Thao tác** Gửi confirmPassword khác password.
- **Kỳ vọng** 400. Không phát sinh phiên REGISTER mới.
- **Căn cứ** authController.js:268 (registerRequestOtp).

### A-03 · Bắt đầu đăng ký

- **Điểm vào** POST /api/users/register-request-otp
- **Chuẩn bị** Hộp thư thử nghiệm nhận được thư.
- **Thao tác** Gửi dữ liệu hợp lệ, tra phiên theo email.
- **Kỳ vọng** 200. Có bản ghi REGISTER còn hạn, chưa có User. Xác minh bản ghi chỉ giữ giá trị băm, không đưa chúng vào biên bản.
- **Căn cứ** authController.js:268 (registerRequestOtp).

### A-04 · Gửi lặp trong thời gian chờ

- **Điểm vào** POST /api/users/register-request-otp
- **Chuẩn bị** Vừa đăng ký thành công bước gửi mã.
- **Thao tác** Gửi lại ngay cùng email.
- **Kỳ vọng** 429. Đối chiếu số email thực sự gửi, không tạo tài khoản.
- **Căn cứ** authController.js:268 (registerRequestOtp).

### A-05 · Mã hợp lệ

- **Điểm vào** POST /api/users/register-verify-otp
- **Chuẩn bị** Có phiên REGISTER và mã từ hộp thư thử.
- **Thao tác** Gửi mã một lần, sau đó thử lại cùng mã.
- **Kỳ vọng** Lần đầu 201, trả user và token. Lần lặp không tạo thêm tài khoản. Kiểm tra User theo email.
- **Căn cứ** authController.js:365 (registerVerifyOtp).

### A-06 · Hết hạn nhưng chưa được TTL dọn

- **Điểm vào** POST /api/users/register-verify-otp
- **Chuẩn bị** Bản ghi thử đã quá expiresAt.
- **Thao tác** Gửi đúng mã của bản ghi cũ.
- **Kỳ vọng** 400. Không có tài khoản mới dù bản ghi vẫn có thể còn trong DB.
- **Căn cứ** authController.js:365 (registerVerifyOtp).

### A-07 · Giới hạn lượt xác minh

- **Điểm vào** POST /api/users/register-verify-otp
- **Chuẩn bị** Phiên còn hạn, không chạm giới hạn IP.
- **Thao tác** Nhập sai 5 lần rồi dùng mã ban đầu.
- **Kỳ vọng** Các lần xác minh bị từ chối. Không dùng lại được phiên đã hết lượt. Ghi riêng phản hồi nếu middleware giới hạn trước.
- **Căn cứ** authController.js:365 (registerVerifyOtp).

### A-08 · Thông tin đăng nhập hợp lệ

- **Điểm vào** POST /api/users/login
- **Chuẩn bị** Tài khoản nội bộ ACTIVE.
- **Thao tác** Đăng nhập, dùng data.token gọi GET /api/auth/me.
- **Kỳ vọng** Hai phản hồi 200. Hồ sơ cùng ID và không trả mật khẩu.
- **Căn cứ** authController.js:1065 (login).

### A-09 · Nhập sai liên tiếp

- **Điểm vào** POST /api/users/login
- **Chuẩn bị** Tài khoản thử có bộ đếm bằng 0, tần suất nằm dưới giới hạn IP.
- **Thao tác** Gửi sai mật khẩu 5 lần rồi đăng nhập đúng trước khi hết khóa.
- **Kỳ vọng** Lần sai thứ năm 401 và đặt lockUntil. Lần tiếp theo 423 ACCOUNT_LOCKED. Dùng đồng hồ môi trường thử để kiểm tra mở khóa.
- **Căn cứ** authController.js:1065 (login).

### A-10 · Tài khoản bị khóa quản trị

- **Điểm vào** POST /api/users/login
- **Chuẩn bị** Tài khoản BLOCKED còn hiệu lực.
- **Thao tác** Đăng nhập với mật khẩu đúng.
- **Kỳ vọng** 403 ACCOUNT_BANNED, không cấp JWT mới.
- **Căn cứ** authController.js:1065 (login).

### A-11 · Đổi OTP lấy mã đặt lại

- **Điểm vào** POST /api/users/forgot-password-verify-otp
- **Chuẩn bị** Đã gọi forgot-password-request-otp và nhận mã.
- **Thao tác** Xác minh mã hợp lệ. Thử lại OTP vừa dùng.
- **Kỳ vọng** 200 trả resetToken và email ở lần đầu. Lần sau không cấp thêm resetToken từ cùng OTP.
- **Căn cứ** authController.js:561 (forgotPasswordVerifyOtp).

### A-12 · Mã đặt lại một lần

- **Điểm vào** POST /api/users/reset-password
- **Chuẩn bị** Có resetToken hợp lệ và phiên đăng nhập cũ.
- **Thao tác** Đặt mật khẩu mới, dùng lại cùng resetToken rồi gọi me với JWT cũ.
- **Kỳ vọng** 200 ở lần đầu, 400 khi dùng lại và 401 cho JWT cũ. Kiểm tra mật khẩu mới đăng nhập được.
- **Căn cứ** authController.js:666 (resetPassword).

### A-13 · Đổi mật khẩu từ phiên hiện hành

- **Điểm vào** POST /api/users/change-password
- **Chuẩn bị** Tài khoản nội bộ có JWT còn hạn.
- **Thao tác** Gửi currentPassword đúng và cặp mật khẩu mới trùng nhau. Gọi me với hai phiên bản JWT.
- **Kỳ vọng** 200 có token mới. Token cũ bị 401, token mới nhận 200.
- **Căn cứ** authController.js:1343 (changePassword), backend/scripts/integration-test.js:191–199.

### A-14 · Chưa đăng nhập

- **Điểm vào** GET /api/users/profile
- **Chuẩn bị** Không gửi Authorization.
- **Thao tác** Gọi lấy hồ sơ.
- **Kỳ vọng** 401 ở protect. Không trả thông tin người dùng.
- **Căn cứ** authController.js:1225 (getMe).

### A-15 · Sai mục đích gửi lại

- **Điểm vào** POST /api/users/resend-otp
- **Chuẩn bị** Phiên email còn hiệu lực.
- **Thao tác** Gửi type RESET_TOKEN thay cho RESET_PASSWORD.
- **Kỳ vọng** 400. Không thay đổi lượt thử và hạn của OTP gốc.
- **Căn cứ** authController.js:795 (resendOtp).

## P · Thanh toán và quyền Pro

### P-01 · Lọc gói mở bán

- **Điểm vào** GET /api/payment/packages
- **Chuẩn bị** Có hai gói thử có cờ isActive trái nhau.
- **Thao tác** Lấy danh sách không gửi JWT.
- **Kỳ vọng** 200. Chỉ gói đang mở bán xuất hiện trong data.packages.
- **Căn cứ** payment.controller.js:522 (getActivePackages).

### P-02 · Mua theo mã gói

- **Điểm vào** POST /api/payment/create-payment-url
- **Chuẩn bị** Tài khoản thử và gói đang hoạt động.
- **Thao tác** Gửi packageCode hợp lệ. Đối chiếu orderId, giá, số ngày và URL trong môi trường giả lập.
- **Kỳ vọng** 200. Có đơn PENDING lưu dữ liệu tại lúc mua, vnp_Amount bằng amount nhân 100. Chưa cộng quyền Pro.
- **Căn cứ** payment.controller.js:148 (createPaymentUrl).

### P-03 · Mã gói không khớp

- **Điểm vào** POST /api/payment/create-payment-url
- **Chuẩn bị** Không có gói hoạt động theo mã thử.
- **Thao tác** Gửi mã đó và đọc bản ghi đơn.
- **Kỳ vọng** 200 với gói mặc định theo code. Ghi nhận đây là hành vi cần chủ sản phẩm xác nhận, không tự coi là yêu cầu đã duyệt.
- **Căn cứ** payment.controller.js:148 (createPaymentUrl).

### P-04 · Thiếu cấu hình trên bản thử

- **Điểm vào** GET /api/payment/vnpay-return
- **Chuẩn bị** Máy chủ thử tách biệt chưa cấu hình ký.
- **Thao tác** Gửi yêu cầu trả về trên bản thử này.
- **Kỳ vọng** 503 PAYMENT_CONFIG_MISSING. Không cập nhật quyền Pro.
- **Căn cứ** payment.controller.js:247 (vnpayReturn).

### P-05 · Mã đơn không tồn tại

- **Điểm vào** GET /api/payment/vnpay-return
- **Chuẩn bị** Có phản hồi đã ký hợp lệ từ bộ mô phỏng, không có đơn tương ứng.
- **Thao tác** Chuyển nguyên query tới handler.
- **Kỳ vọng** 404 NOT_FOUND. Không tạo đơn mới.
- **Căn cứ** payment.controller.js:247 (vnpayReturn).

### P-06 · Số tiền khác đơn

- **Điểm vào** GET /api/payment/vnpay-return
- **Chuẩn bị** Bộ mô phỏng có phản hồi hợp lệ sai số tiền so với fixture.
- **Thao tác** Đối chiếu trên đơn PENDING.
- **Kỳ vọng** 400 AMOUNT_MISMATCH. Trạng thái và hạn Pro giữ nguyên.
- **Căn cứ** payment.controller.js:247 (vnpayReturn).

### P-07 · Thanh toán lần đầu

- **Điểm vào** GET /api/payment/vnpay-return
- **Chuẩn bị** Đơn PENDING đúng số tiền, tài khoản chưa có Pro.
- **Thao tác** Gửi kết quả thành công từ sandbox. Đọc lại đơn và quyền tài khoản.
- **Kỳ vọng** 200, success true và code SUCCESS. Số ngày được cộng theo đơn. Kiểm tra quyền ở getProStatus.
- **Căn cứ** payment.controller.js:247 (vnpayReturn).

### P-08 · Gia hạn khi còn ngày sử dụng

- **Điểm vào** GET /api/payment/vnpay-return
- **Chuẩn bị** Tài khoản Pro có hạn tương lai và đơn mới.
- **Thao tác** Hoàn tất đơn qua sandbox, so hạn mới với hạn trước.
- **Kỳ vọng** Cộng số ngày mua vào hạn cũ. data.isRenewal là true nếu không có thay đổi đồng thời.
- **Căn cứ** payment.controller.js:247 (vnpayReturn).

### P-09 · Cổng báo thất bại

- **Điểm vào** GET /api/payment/vnpay-return
- **Chuẩn bị** Đơn PENDING hợp lệ.
- **Thao tác** Gửi kết quả không thành công có chữ ký hợp lệ, đúng số tiền.
- **Kỳ vọng** HTTP 200, success false, code FAILED. Không cộng hạn Pro.
- **Căn cứ** payment.controller.js:247 (vnpayReturn).

### P-10 · Thông báo chưa xác thực

- **Điểm vào** GET /api/payment/vnpay-ipn
- **Chuẩn bị** Dịch vụ thử đã cấu hình, thiếu chữ ký.
- **Thao tác** Gửi thông báo thử thiếu trường chữ ký.
- **Kỳ vọng** 200, RspCode 97. Đơn không thay đổi.
- **Căn cứ** payment.controller.js:396 (vnpayIpn).

### P-11 · Đối soát sai số tiền

- **Điểm vào** GET /api/payment/vnpay-ipn
- **Chuẩn bị** Đơn PENDING, sandbox trả số tiền khác giá đã lưu.
- **Thao tác** Chuyển thông báo đã ký và kiểm tra trạng thái.
- **Kỳ vọng** 200, RspCode 04. Không cộng hạn.
- **Căn cứ** payment.controller.js:396 (vnpayIpn).

### P-12 · Thông báo sau khi Return đã xử lý

- **Điểm vào** GET /api/payment/vnpay-ipn
- **Chuẩn bị** Đơn đã SUCCESS, đã ghi hạn mới.
- **Thao tác** Gửi IPN hợp lệ cho đúng đơn và số tiền.
- **Kỳ vọng** 200 và RspCode 02. Hạn không tăng lần hai.
- **Căn cứ** payment.controller.js:396 (vnpayIpn).

### P-13 · Đơn hết hạn nhận xác nhận muộn

- **Điểm vào** GET /api/payment/vnpay-ipn
- **Chuẩn bị** Đơn EXPIRED chưa cộng Pro.
- **Thao tác** Chuyển IPN thành công đúng số tiền.
- **Kỳ vọng** 200 và RspCode 00. Đơn thành SUCCESS. Quyền tăng một lần.
- **Căn cứ** payment.controller.js:396 (vnpayIpn).

### P-14 · Hai kênh tới cùng lúc

- **Điểm vào** GET /api/payment/vnpay-ipn
- **Chuẩn bị** Một đơn PENDING. Ghi hạn trước thử.
- **Thao tác** Gửi Return và IPN thành công cho một đơn theo hai thứ tự và đồng thời, dùng đơn mới cho mỗi lượt.
- **Kỳ vọng** Đúng một lần cộng hạn cho mỗi đơn. Xác minh trạng thái cuối và quyền, không chỉ so mã HTTP.
- **Căn cứ** payment.controller.js:396 (vnpayIpn).

### P-15 · Cổng báo thanh toán thất bại

- **Điểm vào** GET /api/payment/vnpay-ipn
- **Chuẩn bị** Đơn PENDING đúng số tiền.
- **Thao tác** Gửi IPN hợp lệ báo giao dịch không thành công.
- **Kỳ vọng** RspCode 00 xác nhận đã xử lý thông báo. Đơn FAILED và quyền không đổi.
- **Căn cứ** payment.controller.js:396 (vnpayIpn).

### P-16 · Đổi thẻ đúng một lần

- **Điểm vào** POST /api/cards/exchange-vip
- **Chuẩn bị** Có đúng một bộ đủ bảy loại thẻ.
- **Thao tác** Gọi đổi VIP hai lần liên tiếp.
- **Kỳ vọng** Lần đầu 200 và isPro true. Lần hai 400 vì thiếu bộ thẻ. Kiểm tra số lượng sau đổi.
- **Căn cứ** card.controller.js:160 (exchangeVip), backend/scripts/integration-test.js:234–239.

## M · Quản trị, phân quyền và báo cáo

### M-01 · Kiểm tra phân quyền

- **Điểm vào** GET /api/admin/stats
- **Chuẩn bị** JWT USER còn hạn.
- **Thao tác** Gọi API thống kê.
- **Kỳ vọng** 403 ở requireAdmin. Không có dữ liệu tổng hợp.
- **Căn cứ** admin.controller.js:192 (getDashboardStats).

### M-02 · Dọn đơn cũ

- **Điểm vào** GET /api/admin/stats
- **Chuẩn bị** ADMIN và một đơn PENDING tạo cách đây 35 phút.
- **Thao tác** Gọi stats rồi đọc lại đơn theo orderId trong dữ liệu thử.
- **Kỳ vọng** 200. Đơn chuyển EXPIRED và vẫn tồn tại.
- **Căn cứ** admin.controller.js:192 (getDashboardStats), backend/scripts/integration-test.js:257–265.

### M-03 · Hai mốc lọc và chuyển trạng thái

- **Điểm vào** GET /api/admin/transactions
- **Chuẩn bị** Ba đơn chờ được tạo cách đây 10, 20 và 35 phút.
- **Thao tác** Lọc PENDING, so sánh danh sách và bản ghi DB sau truy vấn.
- **Kỳ vọng** Chỉ đơn 10 phút hiện ra. Đơn 20 phút còn PENDING. Đơn 35 phút thành EXPIRED.
- **Căn cứ** admin.controller.js:416 (getTransactions).

### M-04 · Ranh giới ngày Việt Nam

- **Điểm vào** GET /api/admin/revenue-analytics
- **Chuẩn bị** Hai đơn SUCCESS nằm hai phía 00 giờ địa phương, một đơn FAILED cùng ngày.
- **Thao tác** Chọn cùng một ngày đầu và cuối. So tổng và số đơn với createdAt.
- **Kỳ vọng** Chỉ cộng đơn thành công trong ngày đó. Mốc 00 giờ ngày kế tiếp thuộc kỳ sau.
- **Căn cứ** admin.controller.js:273 (getRevenueAnalytics).

### M-05 · Ngày không có doanh thu

- **Điểm vào** GET /api/admin/revenue-analytics
- **Chuẩn bị** Khoảng ngắn gồm một ngày không có đơn SUCCESS.
- **Thao tác** Yêu cầu chuỗi theo ngày.
- **Kỳ vọng** 200, ngày trống vẫn có điểm total và count bằng 0.
- **Căn cứ** admin.controller.js:273 (getRevenueAnalytics).

### M-06 · Chặn tự khóa

- **Điểm vào** PUT /api/admin/users/{id}/lock
- **Chuẩn bị** ADMIN đang hoạt động.
- **Thao tác** Dùng ID chính tài khoản quản trị để gửi action lock.
- **Kỳ vọng** 400. Phiên quản trị vẫn hoạt động.
- **Căn cứ** admin.controller.js:906 (lockUser).

### M-07 · Khóa và mở khóa tài khoản phụ

- **Điểm vào** PUT /api/admin/users/{id}/lock
- **Chuẩn bị** ADMIN và USER thử đang kết nối socket.
- **Thao tác** Khóa có thời hạn, quan sát sự kiện, mở khóa rồi thử JWT cũ và đăng nhập mới.
- **Kỳ vọng** 200 khi khóa. USER nhận session:revoked. JWT cũ vẫn bị từ chối. Đăng nhập lại sau mở khóa được.
- **Căn cứ** admin.controller.js:906 (lockUser), backend/scripts/integration-test.js:349–353.

### M-08 · Xóa mềm và khôi phục

- **Điểm vào** DELETE /api/admin/users/{id}
- **Chuẩn bị** Tài khoản phụ ACTIVE chỉ dùng cho kịch bản này.
- **Thao tác** Gửi mode soft-delete, tra bộ lọc DELETED rồi gọi restore trước hạn.
- **Kỳ vọng** 200, trạng thái DELETED và có scheduledPurgeAt. Sau khôi phục tài khoản ACTIVE, xóa lịch hủy.
- **Căn cứ** admin.controller.js:999 (deleteUser), backend/scripts/integration-test.js:360–368.

### M-09 · Phân trang, ẩn xóa mềm

- **Điểm vào** GET /api/admin/users
- **Chuẩn bị** Bộ dữ liệu có cả ACTIVE và DELETED.
- **Thao tác** So truy vấn mặc định với status DELETED. Đặt page dưới 1, limit trên 100.
- **Kỳ vọng** Mặc định ẩn bản ghi đã xóa mềm. Truy vấn chỉ định lọc đúng nhóm. Trang tối thiểu 1, kích thước tối đa 100.
- **Căn cứ** admin.controller.js:522 (getUsers).

### M-10 · Trùng mã gói

- **Điểm vào** POST /api/admin/services
- **Chuẩn bị** Đã có mã gói viết hoa.
- **Thao tác** Tạo gói với mã đó viết thường và khoảng trắng ngoài.
- **Kỳ vọng** 409 sau khi chuẩn hóa. Không sinh gói thứ hai.
- **Căn cứ** admin.controller.js:1212 (createServicePackage).

### M-11 · Thiếu thông tin khởi tạo

- **Điểm vào** POST /api/admin/admins
- **Chuẩn bị** ADMIN đăng nhập.
- **Thao tác** Gửi tên và email thử, bỏ trường mật khẩu.
- **Kỳ vọng** 400. Không tạo tài khoản quản trị.
- **Căn cứ** admin.controller.js:1553 (createAdmin).

### M-12 · Mật khẩu quá ngắn

- **Điểm vào** PUT /api/admin/admins/{id}/password
- **Chuẩn bị** ADMIN và quản trị phụ trên môi trường thử.
- **Thao tác** Gửi mật khẩu mới dưới 6 ký tự.
- **Kỳ vọng** 400. Phiên và mật khẩu cũ của quản trị phụ giữ nguyên.
- **Căn cứ** admin.controller.js:1612 (changeAdminPassword).

### M-13 · Mã phòng không tồn tại

- **Điểm vào** DELETE /api/admin/rooms/{roomCode}
- **Chuẩn bị** ADMIN đã xác thực.
- **Thao tác** Gửi mã đúng hình thức nhưng không có trong dữ liệu thử.
- **Kỳ vọng** 404, không đóng phòng khác.
- **Căn cứ** admin.controller.js:1444 (forceCloseRoom).

## R · Liên kết phòng học, tệp và thời gian thực

### R-01 · Phòng yêu cầu duyệt

- **Điểm vào** POST /api/rooms/join
- **Chuẩn bị** Tài khoản B ngoài phòng do A làm chủ.
- **Thao tác** B gọi join trước khi A chấp thuận.
- **Kỳ vọng** 403, requiresApproval true. Chưa có B trong participants.
- **Căn cứ** room.controller.js:252 (joinRoom).

### R-02 · Chặn người ngoài

- **Điểm vào** GET /api/livekit/token
- **Chuẩn bị** B chưa là thành viên phòng cần duyệt.
- **Thao tác** Dùng JWT của B lấy token theo room.
- **Kỳ vọng** 403 và không trả token LiveKit.
- **Căn cứ** livekit.controller.js:9 (getLiveKitToken), backend/scripts/integration-test.js:230.

### R-03 · Quyền tài liệu

- **Điểm vào** GET /api/upload/rooms/{roomCode}/files
- **Chuẩn bị** A là chủ phòng, B chưa được duyệt.
- **Thao tác** Đọc danh sách tệp bằng hai tài khoản.
- **Kỳ vọng** A nhận 200, B nhận 403. Không hiển thị tệp cho B.
- **Căn cứ** upload.controller.js:86 (getRoomFiles), backend/scripts/integration-test.js:223–227.

### R-04 · Đăng ký tệp không hợp lệ

- **Điểm vào** POST /api/upload/rooms/{roomCode}/files
- **Chuẩn bị** Tài khoản thuộc phòng.
- **Thao tác** Bỏ fileName, sau đó dùng liên kết không phải HTTP hoặc HTTPS.
- **Kỳ vọng** 400 ở cả hai lần. Không tạo RoomFile.
- **Căn cứ** upload.controller.js:207 (saveRoomFile).

### R-05 · Tệp thuộc tài khoản khác

- **Điểm vào** POST /api/upload/rooms/{roomCode}/files
- **Chuẩn bị** Hai tài khoản thử có tệp Cloudinary nhận diện được chủ sở hữu.
- **Thao tác** Tài khoản thứ hai đăng ký liên kết tệp của tài khoản thứ nhất trong cùng phòng thử.
- **Kỳ vọng** 403. Không có bản ghi tài liệu mới.
- **Căn cứ** upload.controller.js:207 (saveRoomFile).

### R-06 · Duyệt qua phòng chờ

- **Điểm vào** POST /api/rooms/join (đối chiếu quyền HTTP), Socket.IO theo sơ đồ ROOM_APPROVAL.mmd
- **Chuẩn bị** Hai socket của chủ A và người chờ B.
- **Thao tác** B gửi room:request-join. A gửi room:handle-join-request với APPROVE. B chờ room:join-approved rồi gửi join-room.
- **Kỳ vọng** ACK tham gia thành công, B xuất hiện đúng một lần trong phòng. Đối chiếu trạng thái chờ, đã duyệt và thành viên.
- **Căn cứ** room.controller.js:252 (joinRoom), backend/scripts/integration-test.js:594–610.
