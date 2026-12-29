# Vòng đời dữ liệu và điều kiện thời gian

Cùng một mốc thời gian có thể ảnh hưởng quyền thao tác, khả năng xuất hiện trên giao diện hoặc việc dọn bản ghi. Khi kiểm tra cần ghi cả trạng thái trong DB và kết quả API.

## OTP và quyền khôi phục

| Đối tượng | Bắt đầu | Điều kiện kết thúc | Dữ liệu quan sát |
|---|---|---|---|
| REGISTER | Sau khi gửi thư thành công, tạo phiên 5 phút | Hết hạn, hết lượt hoặc xác minh và tiêu thụ mã | Có thể còn document sau expiresAt trong khi mã đã không dùng được |
| RESET_PASSWORD | Tạo phiên để xác nhận email | Xác minh OTP tiêu thụ phiên trước khi cấp RESET_TOKEN | Không được dùng mã đăng ký thay cho mã khôi phục |
| RESET_TOKEN qua email | Sau khi xác minh mã, có jti và hạn 15 phút | Kiểm tra JWT và xóa có điều kiện theo định danh còn hạn | Hai yêu cầu đặt lại cùng mã không cùng lấy được bản ghi |
| RESET_TOKEN qua điện thoại | Sau bước Firebase, bản ghi có data.via PHONE_SMS, hạn 10 phút | Dùng cùng cơ chế kiểm tra một lần | Thời hạn bản ghi khác nhánh email |

Đối chiếu `backend/src/controllers/authController.js` tại registerRequestOtp, registerVerifyOtp, forgotPasswordVerifyOtp, forgotPasswordPhoneVerify và resetPassword. Chỉ mục TTL trong `backend/src/models/OtpVerification.js` phục vụ dọn dữ liệu. Việc kiểm tra hạn khi sử dụng vẫn nằm ở controller.

## Khóa, xóa mềm và khôi phục

Trong `backend/src/controllers/admin.controller.js`, lockUser đặt banExpiresAt khi số giờ hợp lệ và dương. Nếu không có hạn, cần thao tác mở khóa. deleteUser với mode soft-delete đặt DELETED, deletedAt và scheduledPurgeAt sau 7 ngày. restoreUser gỡ lịch xóa. purgeExpiredDeletedUsers lọc đồng thời trạng thái và mốc hủy.

Mốc 7 ngày xác định lúc đủ điều kiện dọn. Không có cơ sở để khẳng định bản ghi bị xóa đúng giây đó. Việc khôi phục tài khoản không khôi phục tokenVersion cũ. Không dùng xóa vĩnh viễn để thử quy trình này.

## Đơn thanh toán

| Tuổi đơn PENDING khi truy vấn | Bộ lọc PENDING của bảng | Quét cleanupExpiredPendingTransactions |
|---|---|---|
| Đến 15 phút | Hiển thị nếu thỏa các bộ lọc khác | Chưa chuyển |
| Trên 15 đến 30 phút | Ẩn | Chưa chuyển |
| Trên 30 phút | Ẩn | Đặt EXPIRED, giữ bản ghi |

Hai phép tính lấy thời điểm hiện tại riêng. Khi thử sát biên nên cố định đồng hồ để tránh sai lệch. Thời hạn trong bảng này là quy tắc nội bộ của ứng dụng. Trong `backend/src/controllers/payment.controller.js`, một thông báo thành công đủ điều kiện vẫn có thể chuyển đơn EXPIRED sang SUCCESS.

Xem [trình tự thanh toán](../VNPAY.mmd) và các ca P-13, P-14, M-02, M-03 trong [kế hoạch kiểm thử](../TEST_CASES.md).
