# Phân trang và quyền quản trị

Các yêu cầu dùng JWT của ADMIN. Hai tình huống khóa dùng các phiên độc lập, với quan hệ giữa người gọi và ID đích khác nhau. Chỉ dùng tài khoản thử có phương án mở khóa.

Ví dụ mô phỏng theo [OpenAPI](../openapi.yaml). Các giá trị định danh, thời điểm và dữ liệu người dùng chỉ minh họa. Không có yêu cầu nào được gửi.

## Không có đơn chờ trong cửa sổ hiển thị

`GET /api/admin/transactions?status=PENDING&page=1&limit=10`

Phản hồi dự kiến, HTTP 200

```json
{
  "success": true,
  "data": {
    "transactions": [],
    "pagination": {
      "currentPage": 1,
      "totalPages": 1,
      "totalItems": 0,
      "limit": 10,
      "hasNextPage": false,
      "hasPrevPage": false
    }
  },
  "pagination": {
    "currentPage": 1,
    "totalPages": 1,
    "totalItems": 0,
    "limit": 10,
    "hasNextPage": false,
    "hasPrevPage": false
  }
}
```

Không có kết quả ở đây vẫn có thể có đơn chờ cũ hơn 15 phút. Xem [vòng đời giao dịch](../database/LIFECYCLE.md).

## Quản trị viên tự khóa mình

`PUT /api/admin/users/000000000000000000000001/lock`

```json
{
  "action": "lock",
  "durationHours": 1
}
```

Phản hồi dự kiến, HTTP 400

```json
{
  "success": false,
  "message": "Bạn không thể tự khóa tài khoản của chính mình."
}
```

ID trên đường dẫn trùng ID phiên gọi. Dừng thao tác và giữ nguyên phiên.

## Mở khóa tài khoản phụ

`PUT /api/admin/users/000000000000000000000001/lock`

```json
{
  "action": "unlock"
}
```

Phản hồi dự kiến, HTTP 200

```json
{
  "success": true,
  "message": "Đã mở khóa tài khoản thành công.",
  "data": {
    "status": "ACTIVE",
    "isBanned": false,
    "banReason": "",
    "banExpiresAt": null
  }
}
```

ID đích khác ID ADMIN. Trạng thái ACTIVE không cấp lại JWT cũ. Kiểm tra tài khoản phụ bằng một lần đăng nhập mới.

## Đối chiếu mã

`backend/src/routes/admin.routes.js` gắn protect và requireAdmin. Đọc getTransactions và lockUser trong `backend/src/controllers/admin.controller.js`.
