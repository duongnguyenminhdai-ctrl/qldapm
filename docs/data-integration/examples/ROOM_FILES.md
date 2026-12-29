# Quyền truy cập tài liệu phòng

Ví dụ giả định phòng `ABC123` đang mở. Mỗi yêu cầu sử dụng JWT hợp lệ của tài khoản nêu trong tình huống. Chia sẻ liên kết tệp là bước tách biệt với tải tệp multipart lên `/api/upload`.

Ví dụ mô phỏng theo [OpenAPI](../openapi.yaml). Các giá trị định danh, thời điểm và dữ liệu người dùng chỉ minh họa. Không có yêu cầu nào được gửi.

## Người ngoài xin xem danh sách

`GET /api/upload/rooms/ABC123/files`

Phản hồi dự kiến, HTTP 403

```json
{
  "success": false,
  "message": "Bạn không phải thành viên của phòng học này."
}
```

Biết mã phòng hoặc có tên trong hàng chờ chưa đủ để xem danh sách tệp.

## Thành viên mở trang chưa có tệp

`GET /api/upload/rooms/ABC123/files?page=1&limit=6`

Phản hồi dự kiến, HTTP 200

```json
{
  "success": true,
  "count": 0,
  "data": {
    "files": [],
    "pagination": {
      "currentPage": 1,
      "totalPages": 1,
      "totalItems": 0,
      "limit": 6,
      "hasNextPage": false,
      "hasPrevPage": false
    }
  },
  "files": [],
  "pagination": {
    "currentPage": 1,
    "totalPages": 1,
    "totalItems": 0,
    "limit": 6,
    "hasNextPage": false,
    "hasPrevPage": false
  }
}
```

Hai vị trí chứa cùng danh sách và thông tin phân trang. Trang rỗng vẫn có totalPages bằng 1. Không cộng số lượng của hai mảng.

## Thành viên đăng ký liên kết

`POST /api/upload/rooms/ABC123/files`

```json
{
  "fileUrl": "https://files.example.invalid/notes.pdf",
  "fileName": "notes.pdf",
  "fileType": "document",
  "fileSize": 512
}
```

Phản hồi dự kiến, HTTP 201

```json
{
  "success": true,
  "message": "Chia sẻ tài liệu vào phòng thành công.",
  "data": {
    "roomCode": "ABC123",
    "fileName": "notes.pdf",
    "fileUrl": "https://files.example.invalid/notes.pdf",
    "fileSize": 512,
    "fileType": "document"
  }
}
```

Chỉ trích các trường chính của data. Liên kết minh họa không trỏ đến tài liệu thật. Khi thử, dùng tài sản của chính tài khoản trong môi trường thử. Kiểm tra danh sách sau khi tải lại.

## Đối chiếu mã

`backend/src/controllers/upload.controller.js`, ensureRoomMember, getRoomFiles và saveRoomFile. Đối chiếu các ca R-03 đến R-05.
