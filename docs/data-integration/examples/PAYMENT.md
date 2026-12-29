# Phân biệt trả về trình duyệt và thông báo VNPay

Tất cả query được rút gọn theo mục đích minh họa. Với phản hồi hợp lệ, chuyển nguyên query do cổng thử nghiệm cung cấp. Không đưa bí mật ký hoặc URL thanh toán thật vào tài liệu.

Ví dụ mô phỏng theo [OpenAPI](../openapi.yaml). Các giá trị định danh, thời điểm và dữ liệu người dùng chỉ minh họa. Không có yêu cầu nào được gửi.

## Tạo đơn

`POST /api/payment/create-payment-url`

```json
{
  "packageCode": "PRO_1M"
}
```

Phản hồi dự kiến, HTTP 200

```json
{
  "success": true,
  "data": {
    "paymentUrl": "https://pay.example.invalid/checkout",
    "orderId": "000001_1700000000000"
  }
}
```

Yêu cầu JWT. Giá và thời hạn do máy chủ quyết định. Tạo URL chưa đồng nghĩa với thanh toán thành công.

## Return thiếu chữ ký

`GET /api/payment/vnpay-return?vnp_TxnRef=000001_1700000000000`

Phản hồi dự kiến, HTTP 400

```json
{
  "success": false,
  "message": "Chữ ký không hợp lệ.",
  "code": "INVALID_SIGNATURE"
}
```

Giả định máy chủ thử đã có cấu hình. Khi thiếu cấu hình chữ ký, nhánh Return có thể trả 503 trước bước này.

## IPN thiếu chữ ký

`GET /api/payment/vnpay-ipn?vnp_TxnRef=000001_1700000000000`

Phản hồi dự kiến, HTTP 200

```json
{
  "RspCode": "97",
  "Message": "Checksum failed"
}
```

Cùng tình huống thiếu chữ ký trên máy chủ đã cấu hình. HTTP 200 vẫn có thể báo lỗi ở RspCode.

## IPN lặp sau khi đơn đã được xác nhận

`GET /api/payment/vnpay-ipn`

Phản hồi dự kiến, HTTP 200

```json
{
  "RspCode": "02",
  "Message": "Order already confirmed"
}
```

Query có chữ ký hợp lệ, khớp mã đơn và số tiền. Đơn đã SUCCESS trước khi nhận IPN. Kiểm tra proExpiresAt không tăng lần hai.

## Đối chiếu mã

`backend/src/controllers/payment.controller.js`, createPaymentUrl, vnpayReturn và vnpayIpn. Xem [trình tự đối soát](../VNPAY.mmd).
