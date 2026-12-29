# Đăng ký bằng mã email

Gửi JSON tới tiền tố `/api/auth`. Route `/api/auth/register` cũ có thể trả 410 sau khi qua kiểm tra đầu vào. Dưới đây là hai bước thay thế.

Ví dụ mô phỏng theo [OpenAPI](../openapi.yaml). Các giá trị định danh, thời điểm và dữ liệu người dùng chỉ minh họa. Không có yêu cầu nào được gửi.

## Yêu cầu mã

`POST /api/auth/register-request-otp`

```json
{
  "name": "Học viên mẫu",
  "email": "reader@example.invalid",
  "password": "<mật khẩu thử>",
  "confirmPassword": "<mật khẩu thử>"
}
```

Phản hồi dự kiến, HTTP 200

```json
{
  "success": true,
  "message": "Mã xác thực OTP 6 số đã được gửi tới email của bạn. Vui lòng kiểm tra hòm thư (kể cả mục Spam).",
  "data": {
    "email": "reader@example.invalid"
  }
}
```

Thay các chuỗi giữa dấu ngoặc bằng dữ liệu của môi trường thử. Địa chỉ .invalid không nhận email. Ở bước này chỉ có phiên đăng ký.

## Thiếu mã

`POST /api/auth/register-verify-otp`

```json
{
  "email": "reader@example.invalid"
}
```

Phản hồi dự kiến, HTTP 400

```json
{
  "success": false,
  "message": "Email và mã OTP là bắt buộc."
}
```

Kiểm tra đầu vào diễn ra trước khi giữ lượt xác minh. Giao diện cần yêu cầu nhập mã.

## Hoàn tất đăng ký

`POST /api/auth/register-verify-otp`

```json
{
  "email": "reader@example.invalid",
  "otp": "<6 chữ số từ hộp thư thử>"
}
```

Phản hồi dự kiến, HTTP 201

```json
{
  "success": true,
  "message": "Đăng ký tài khoản thành công.",
  "data": {
    "user": {
      "id": "000000000000000000000001",
      "email": "reader@example.invalid",
      "name": "Học viên mẫu"
    },
    "token": "<đã ẩn>"
  }
}
```

Hồ sơ trong phản hồi được rút gọn. Không đưa mã xác minh hay JWT vào ảnh minh chứng. Sau khi thành công, kiểm tra không thể tạo thêm User bằng lại cùng mã.

## Đối chiếu mã

`backend/src/controllers/authController.js`, registerRequestOtp và registerVerifyOtp. Xem A-01 đến A-07 trong [kế hoạch kiểm thử](../TEST_CASES.md).
