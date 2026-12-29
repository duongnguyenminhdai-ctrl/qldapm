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

Trong mỗi hàng, dòng đầu của cột thứ hai ghi điều kiện chuẩn bị. Mũi tên chỉ thao tác cần thực hiện. Mã HTTP và thay đổi dữ liệu ở cột kỳ vọng là tiêu chí kiểm tra.

## A · Xác thực và thu hồi phiên

| Mã và tình huống | Chuẩn bị và thao tác | Kỳ vọng | Căn cứ |
|---|---|---|---|
| **A-01 · Đăng ký cũ**<br>`POST /api/users/register` | Email mới, tên và mật khẩu hợp lệ.<br>→ Gửi body qua đường dẫn register. | 410 và OTP_REGISTRATION_REQUIRED. Không phát sinh User. | authController.js:256 (register), backend/scripts/integration-test.js:147. |
| **A-02 · Xác nhận mật khẩu lệch**<br>`POST /api/users/register-request-otp` | Email chưa dùng.<br>→ Gửi confirmPassword khác password. | 400. Không phát sinh phiên REGISTER mới. | authController.js:268 (registerRequestOtp). |
| **A-03 · Bắt đầu đăng ký**<br>`POST /api/users/register-request-otp` | Hộp thư thử nghiệm nhận được thư.<br>→ Gửi dữ liệu hợp lệ, tra phiên theo email. | 200. Có bản ghi REGISTER còn hạn, chưa có User. Xác minh bản ghi chỉ giữ giá trị băm, không đưa chúng vào biên bản. | authController.js:268 (registerRequestOtp). |
| **A-04 · Gửi lặp trong thời gian chờ**<br>`POST /api/users/register-request-otp` | Vừa đăng ký thành công bước gửi mã.<br>→ Gửi lại ngay cùng email. | 429. Đối chiếu số email thực sự gửi, không tạo tài khoản. | authController.js:268 (registerRequestOtp). |
| **A-05 · Mã hợp lệ**<br>`POST /api/users/register-verify-otp` | Có phiên REGISTER và mã từ hộp thư thử.<br>→ Gửi mã một lần, sau đó thử lại cùng mã. | Lần đầu 201, trả user và token. Lần lặp không tạo thêm tài khoản. Kiểm tra User theo email. | authController.js:365 (registerVerifyOtp). |
| **A-06 · Hết hạn nhưng chưa được TTL dọn**<br>`POST /api/users/register-verify-otp` | Bản ghi thử đã quá expiresAt.<br>→ Gửi đúng mã của bản ghi cũ. | 400. Không có tài khoản mới dù bản ghi vẫn có thể còn trong DB. | authController.js:365 (registerVerifyOtp). |
| **A-07 · Giới hạn lượt xác minh**<br>`POST /api/users/register-verify-otp` | Phiên còn hạn, không chạm giới hạn IP.<br>→ Nhập sai 5 lần rồi dùng mã ban đầu. | Các lần xác minh bị từ chối. Không dùng lại được phiên đã hết lượt. Ghi riêng phản hồi nếu middleware giới hạn trước. | authController.js:365 (registerVerifyOtp). |
| **A-08 · Thông tin đăng nhập hợp lệ**<br>`POST /api/users/login` | Tài khoản nội bộ ACTIVE.<br>→ Đăng nhập, dùng data.token gọi GET /api/auth/me. | Hai phản hồi 200. Hồ sơ cùng ID và không trả mật khẩu. | authController.js:1065 (login). |
| **A-09 · Nhập sai liên tiếp**<br>`POST /api/users/login` | Tài khoản thử có bộ đếm bằng 0, tần suất nằm dưới giới hạn IP.<br>→ Gửi sai mật khẩu 5 lần rồi đăng nhập đúng trước khi hết khóa. | Lần sai thứ năm 401 và đặt lockUntil. Lần tiếp theo 423 ACCOUNT_LOCKED. Dùng đồng hồ môi trường thử để kiểm tra mở khóa. | authController.js:1065 (login). |
| **A-10 · Tài khoản bị khóa quản trị**<br>`POST /api/users/login` | Tài khoản BLOCKED còn hiệu lực.<br>→ Đăng nhập với mật khẩu đúng. | 403 ACCOUNT_BANNED, không cấp JWT mới. | authController.js:1065 (login). |
| **A-11 · Đổi OTP lấy mã đặt lại**<br>`POST /api/users/forgot-password-verify-otp` | Đã gọi forgot-password-request-otp và nhận mã.<br>→ Xác minh mã hợp lệ. Thử lại OTP vừa dùng. | 200 trả resetToken và email ở lần đầu. Lần sau không cấp thêm resetToken từ cùng OTP. | authController.js:561 (forgotPasswordVerifyOtp). |
| **A-12 · Mã đặt lại một lần**<br>`POST /api/users/reset-password` | Có resetToken hợp lệ và phiên đăng nhập cũ.<br>→ Đặt mật khẩu mới, dùng lại cùng resetToken rồi gọi me với JWT cũ. | 200 ở lần đầu, 400 khi dùng lại và 401 cho JWT cũ. Kiểm tra mật khẩu mới đăng nhập được. | authController.js:666 (resetPassword). |
| **A-13 · Đổi mật khẩu từ phiên hiện hành**<br>`POST /api/users/change-password` | Tài khoản nội bộ có JWT còn hạn.<br>→ Gửi currentPassword đúng và cặp mật khẩu mới trùng nhau. Gọi me với hai phiên bản JWT. | 200 có token mới. Token cũ bị 401, token mới nhận 200. | authController.js:1343 (changePassword), backend/scripts/integration-test.js:191–199. |
| **A-14 · Chưa đăng nhập**<br>`GET /api/users/profile` | Không gửi Authorization.<br>→ Gọi lấy hồ sơ. | 401 ở protect. Không trả thông tin người dùng. | authController.js:1225 (getMe). |
| **A-15 · Sai mục đích gửi lại**<br>`POST /api/users/resend-otp` | Phiên email còn hiệu lực.<br>→ Gửi type RESET_TOKEN thay cho RESET_PASSWORD. | 400. Không thay đổi lượt thử và hạn của OTP gốc. | authController.js:795 (resendOtp). |

## P · Thanh toán và quyền Pro

| Mã và tình huống | Chuẩn bị và thao tác | Kỳ vọng | Căn cứ |
|---|---|---|---|
| **P-01 · Lọc gói mở bán**<br>`GET /api/payment/packages` | Có hai gói thử có cờ isActive trái nhau.<br>→ Lấy danh sách không gửi JWT. | 200. Chỉ gói đang mở bán xuất hiện trong data.packages. | payment.controller.js:522 (getActivePackages). |
| **P-02 · Mua theo mã gói**<br>`POST /api/payment/create-payment-url` | Tài khoản thử và gói đang hoạt động.<br>→ Gửi packageCode hợp lệ. Đối chiếu orderId, giá, số ngày và URL trong môi trường giả lập. | 200. Có đơn PENDING lưu dữ liệu tại lúc mua, vnp_Amount bằng amount nhân 100. Chưa cộng quyền Pro. | payment.controller.js:148 (createPaymentUrl). |
| **P-03 · Mã gói không khớp**<br>`POST /api/payment/create-payment-url` | Không có gói hoạt động theo mã thử.<br>→ Gửi mã đó và đọc bản ghi đơn. | 200 với gói mặc định theo code. Ghi nhận đây là hành vi cần chủ sản phẩm xác nhận, không tự coi là yêu cầu đã duyệt. | payment.controller.js:148 (createPaymentUrl). |
| **P-04 · Thiếu cấu hình trên bản thử**<br>`GET /api/payment/vnpay-return` | Máy chủ thử tách biệt chưa cấu hình ký.<br>→ Gửi yêu cầu trả về trên bản thử này. | 503 PAYMENT_CONFIG_MISSING. Không cập nhật quyền Pro. | payment.controller.js:247 (vnpayReturn). |
| **P-05 · Mã đơn không tồn tại**<br>`GET /api/payment/vnpay-return` | Có phản hồi đã ký hợp lệ từ bộ mô phỏng, không có đơn tương ứng.<br>→ Chuyển nguyên query tới handler. | 404 NOT_FOUND. Không tạo đơn mới. | payment.controller.js:247 (vnpayReturn). |
| **P-06 · Số tiền khác đơn**<br>`GET /api/payment/vnpay-return` | Bộ mô phỏng có phản hồi hợp lệ sai số tiền so với fixture.<br>→ Đối chiếu trên đơn PENDING. | 400 AMOUNT_MISMATCH. Trạng thái và hạn Pro giữ nguyên. | payment.controller.js:247 (vnpayReturn). |
| **P-07 · Thanh toán lần đầu**<br>`GET /api/payment/vnpay-return` | Đơn PENDING đúng số tiền, tài khoản chưa có Pro.<br>→ Gửi kết quả thành công từ sandbox. Đọc lại đơn và quyền tài khoản. | 200, success true và code SUCCESS. Số ngày được cộng theo đơn. Kiểm tra quyền ở getProStatus. | payment.controller.js:247 (vnpayReturn). |
| **P-08 · Gia hạn khi còn ngày sử dụng**<br>`GET /api/payment/vnpay-return` | Tài khoản Pro có hạn tương lai và đơn mới.<br>→ Hoàn tất đơn qua sandbox, so hạn mới với hạn trước. | Cộng số ngày mua vào hạn cũ. data.isRenewal là true nếu không có thay đổi đồng thời. | payment.controller.js:247 (vnpayReturn). |
| **P-09 · Cổng báo thất bại**<br>`GET /api/payment/vnpay-return` | Đơn PENDING hợp lệ.<br>→ Gửi kết quả không thành công có chữ ký hợp lệ, đúng số tiền. | HTTP 200, success false, code FAILED. Không cộng hạn Pro. | payment.controller.js:247 (vnpayReturn). |
| **P-10 · Thông báo chưa xác thực**<br>`GET /api/payment/vnpay-ipn` | Dịch vụ thử đã cấu hình, thiếu chữ ký.<br>→ Gửi thông báo thử thiếu trường chữ ký. | 200, RspCode 97. Đơn không thay đổi. | payment.controller.js:396 (vnpayIpn). |
| **P-11 · Đối soát sai số tiền**<br>`GET /api/payment/vnpay-ipn` | Đơn PENDING, sandbox trả số tiền khác giá đã lưu.<br>→ Chuyển thông báo đã ký và kiểm tra trạng thái. | 200, RspCode 04. Không cộng hạn. | payment.controller.js:396 (vnpayIpn). |
| **P-12 · Thông báo sau khi Return đã xử lý**<br>`GET /api/payment/vnpay-ipn` | Đơn đã SUCCESS, đã ghi hạn mới.<br>→ Gửi IPN hợp lệ cho đúng đơn và số tiền. | 200 và RspCode 02. Hạn không tăng lần hai. | payment.controller.js:396 (vnpayIpn). |
| **P-13 · Đơn hết hạn nhận xác nhận muộn**<br>`GET /api/payment/vnpay-ipn` | Đơn EXPIRED chưa cộng Pro.<br>→ Chuyển IPN thành công đúng số tiền. | 200 và RspCode 00. Đơn thành SUCCESS. Quyền tăng một lần. | payment.controller.js:396 (vnpayIpn). |
| **P-14 · Hai kênh tới cùng lúc**<br>`GET /api/payment/vnpay-ipn` | Một đơn PENDING. Ghi hạn trước thử.<br>→ Gửi Return và IPN thành công cho một đơn theo hai thứ tự và đồng thời, dùng đơn mới cho mỗi lượt. | Đúng một lần cộng hạn cho mỗi đơn. Xác minh trạng thái cuối và quyền, không chỉ so mã HTTP. | payment.controller.js:396 (vnpayIpn). |
| **P-15 · Cổng báo thanh toán thất bại**<br>`GET /api/payment/vnpay-ipn` | Đơn PENDING đúng số tiền.<br>→ Gửi IPN hợp lệ báo giao dịch không thành công. | RspCode 00 xác nhận đã xử lý thông báo. Đơn FAILED và quyền không đổi. | payment.controller.js:396 (vnpayIpn). |
| **P-16 · Đổi thẻ đúng một lần**<br>`POST /api/cards/exchange-vip` | Có đúng một bộ đủ bảy loại thẻ.<br>→ Gọi đổi VIP hai lần liên tiếp. | Lần đầu 200 và isPro true. Lần hai 400 vì thiếu bộ thẻ. Kiểm tra số lượng sau đổi. | card.controller.js:160 (exchangeVip), backend/scripts/integration-test.js:234–239. |

## M · Quản trị, phân quyền và báo cáo

| Mã và tình huống | Chuẩn bị và thao tác | Kỳ vọng | Căn cứ |
|---|---|---|---|
| **M-01 · Kiểm tra phân quyền**<br>`GET /api/admin/stats` | JWT USER còn hạn.<br>→ Gọi API thống kê. | 403 ở requireAdmin. Không có dữ liệu tổng hợp. | admin.controller.js:192 (getDashboardStats). |
| **M-02 · Dọn đơn cũ**<br>`GET /api/admin/stats` | ADMIN và một đơn PENDING tạo cách đây 35 phút.<br>→ Gọi stats rồi đọc lại đơn theo orderId trong dữ liệu thử. | 200. Đơn chuyển EXPIRED và vẫn tồn tại. | admin.controller.js:192 (getDashboardStats), backend/scripts/integration-test.js:257–265. |
| **M-03 · Hai mốc lọc và chuyển trạng thái**<br>`GET /api/admin/transactions` | Ba đơn chờ được tạo cách đây 10, 20 và 35 phút.<br>→ Lọc PENDING, so sánh danh sách và bản ghi DB sau truy vấn. | Chỉ đơn 10 phút hiện ra. Đơn 20 phút còn PENDING. Đơn 35 phút thành EXPIRED. | admin.controller.js:416 (getTransactions). |
| **M-04 · Ranh giới ngày Việt Nam**<br>`GET /api/admin/revenue-analytics` | Hai đơn SUCCESS nằm hai phía 00 giờ địa phương, một đơn FAILED cùng ngày.<br>→ Chọn cùng một ngày đầu và cuối. So tổng và số đơn với createdAt. | Chỉ cộng đơn thành công trong ngày đó. Mốc 00 giờ ngày kế tiếp thuộc kỳ sau. | admin.controller.js:273 (getRevenueAnalytics). |
| **M-05 · Ngày không có doanh thu**<br>`GET /api/admin/revenue-analytics` | Khoảng ngắn gồm một ngày không có đơn SUCCESS.<br>→ Yêu cầu chuỗi theo ngày. | 200, ngày trống vẫn có điểm total và count bằng 0. | admin.controller.js:273 (getRevenueAnalytics). |
| **M-06 · Chặn tự khóa**<br>`PUT /api/admin/users/{id}/lock` | ADMIN đang hoạt động.<br>→ Dùng ID chính tài khoản quản trị để gửi action lock. | 400. Phiên quản trị vẫn hoạt động. | admin.controller.js:906 (lockUser). |
| **M-07 · Khóa và mở khóa tài khoản phụ**<br>`PUT /api/admin/users/{id}/lock` | ADMIN và USER thử đang kết nối socket.<br>→ Khóa có thời hạn, quan sát sự kiện, mở khóa rồi thử JWT cũ và đăng nhập mới. | 200 khi khóa. USER nhận session:revoked. JWT cũ vẫn bị từ chối. Đăng nhập lại sau mở khóa được. | admin.controller.js:906 (lockUser), backend/scripts/integration-test.js:349–353. |
| **M-08 · Xóa mềm và khôi phục**<br>`DELETE /api/admin/users/{id}` | Tài khoản phụ ACTIVE chỉ dùng cho kịch bản này.<br>→ Gửi mode soft-delete, tra bộ lọc DELETED rồi gọi restore trước hạn. | 200, trạng thái DELETED và có scheduledPurgeAt. Sau khôi phục tài khoản ACTIVE, xóa lịch hủy. | admin.controller.js:999 (deleteUser), backend/scripts/integration-test.js:360–368. |
| **M-09 · Phân trang, ẩn xóa mềm**<br>`GET /api/admin/users` | Bộ dữ liệu có cả ACTIVE và DELETED.<br>→ So truy vấn mặc định với status DELETED. Đặt page dưới 1, limit trên 100. | Mặc định ẩn bản ghi đã xóa mềm. Truy vấn chỉ định lọc đúng nhóm. Trang tối thiểu 1, kích thước tối đa 100. | admin.controller.js:522 (getUsers). |
| **M-10 · Trùng mã gói**<br>`POST /api/admin/services` | Đã có mã gói viết hoa.<br>→ Tạo gói với mã đó viết thường và khoảng trắng ngoài. | 409 sau khi chuẩn hóa. Không sinh gói thứ hai. | admin.controller.js:1212 (createServicePackage). |
| **M-11 · Thiếu thông tin khởi tạo**<br>`POST /api/admin/admins` | ADMIN đăng nhập.<br>→ Gửi tên và email thử, bỏ trường mật khẩu. | 400. Không tạo tài khoản quản trị. | admin.controller.js:1553 (createAdmin). |
| **M-12 · Mật khẩu quá ngắn**<br>`PUT /api/admin/admins/{id}/password` | ADMIN và quản trị phụ trên môi trường thử.<br>→ Gửi mật khẩu mới dưới 6 ký tự. | 400. Phiên và mật khẩu cũ của quản trị phụ giữ nguyên. | admin.controller.js:1612 (changeAdminPassword). |
| **M-13 · Mã phòng không tồn tại**<br>`DELETE /api/admin/rooms/{roomCode}` | ADMIN đã xác thực.<br>→ Gửi mã đúng hình thức nhưng không có trong dữ liệu thử. | 404, không đóng phòng khác. | admin.controller.js:1444 (forceCloseRoom). |

## R · Liên kết phòng học, tệp và thời gian thực

| Mã và tình huống | Chuẩn bị và thao tác | Kỳ vọng | Căn cứ |
|---|---|---|---|
| **R-01 · Phòng yêu cầu duyệt**<br>`POST /api/rooms/join` | Tài khoản B ngoài phòng do A làm chủ.<br>→ B gọi join trước khi A chấp thuận. | 403, requiresApproval true. Chưa có B trong participants. | room.controller.js:252 (joinRoom). |
| **R-02 · Chặn người ngoài**<br>`GET /api/livekit/token` | B chưa là thành viên phòng cần duyệt.<br>→ Dùng JWT của B lấy token theo room. | 403 và không trả token LiveKit. | livekit.controller.js:9 (getLiveKitToken), backend/scripts/integration-test.js:230. |
| **R-03 · Quyền tài liệu**<br>`GET /api/upload/rooms/{roomCode}/files` | A là chủ phòng, B chưa được duyệt.<br>→ Đọc danh sách tệp bằng hai tài khoản. | A nhận 200, B nhận 403. Không hiển thị tệp cho B. | upload.controller.js:86 (getRoomFiles), backend/scripts/integration-test.js:223–227. |
| **R-04 · Đăng ký tệp không hợp lệ**<br>`POST /api/upload/rooms/{roomCode}/files` | Tài khoản thuộc phòng.<br>→ Bỏ fileName, sau đó dùng liên kết không phải HTTP hoặc HTTPS. | 400 ở cả hai lần. Không tạo RoomFile. | upload.controller.js:207 (saveRoomFile). |
| **R-05 · Tệp thuộc tài khoản khác**<br>`POST /api/upload/rooms/{roomCode}/files` | Hai tài khoản thử có tệp Cloudinary nhận diện được chủ sở hữu.<br>→ Tài khoản thứ hai đăng ký liên kết tệp của tài khoản thứ nhất trong cùng phòng thử. | 403. Không có bản ghi tài liệu mới. | upload.controller.js:207 (saveRoomFile). |
| **R-06 · Duyệt qua phòng chờ**<br>`POST /api/rooms/join` (đối chiếu quyền HTTP), Socket.IO theo sơ đồ ROOM_APPROVAL.mmd | Hai socket của chủ A và người chờ B.<br>→ B gửi room:request-join. A gửi room:handle-join-request với APPROVE. B chờ room:join-approved rồi gửi join-room. | ACK tham gia thành công, B xuất hiện đúng một lần trong phòng. Đối chiếu trạng thái chờ, đã duyệt và thành viên. | room.controller.js:252 (joinRoom), backend/scripts/integration-test.js:594–610. |
