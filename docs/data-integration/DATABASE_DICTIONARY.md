# Từ điển dữ liệu MongoDB · 9e27edb

Phạm vi gồm các schema Mongoose trong backend/src/models. Tên collection ghi theo quy ước số nhiều của Mongoose, chưa truy vấn cơ sở dữ liệu. Dấu — biểu thị không khai báo tường minh. Cột bắt buộc mô tả required của schema, độc lập với kiểm tra ở API. Tham chiếu ref hỗ trợ populate và không cưỡng chế khóa ngoại. Không có giả định về dữ liệu sản xuất.

Mỗi document gốc có _id và mặc định có khóa phiên bản __v. Dòng ghi “tự sinh” là hành vi mặc định, cần phân biệt với trường do tác giả khai báo. Mảng Mongoose mặc định rỗng khi không cấu hình khác. Mọi số dòng ở mỗi mục đều thuộc tệp ghi ở đầu mục.

## Conversation · `conversations`

`backend/src/models/Conversation.js:3`

participants nối nhiều tài khoản với nhiều hội thoại. lastMessage là bản tóm lược. Khi thu hồi tin cuối cần kiểm tra cả bản tóm lược và danh sách tin. clearedBy là mốc riêng của từng người. Xem message.controller.js, getMessages và deleteConversation.

| Đường dẫn | Kiểu | Bắt buộc | Mặc định | Ràng buộc / chỉ mục | ref | Vai trò | Dòng |
|---|---|---|---|---|---|---|---:|
| `_id` | `ObjectId` | Tự sinh | `ObjectId` | `unique` | — | Định danh document | 3 |
| `isGroup` | `Boolean` | — | `false` | — | — | Phân biệt nhóm và hội thoại riêng | 5 |
| `name` | `String` | — | `""` | `trim=true` | — | Tên nhóm | 9 |
| `participants` | `Array<ObjectId>` | Mỗi phần tử | `[]` | — | `User` | Các bên trong hội thoại | 14 |
| `lastMessage` | `Object` | — | — | — | — | Bản tóm lược dùng ở danh sách hội thoại | 21 |
| `lastMessage.text` | `String` | — | `""` | — | — | Văn bản tóm tắt | 22 |
| `lastMessage.sender` | `ObjectId` | — | — | — | `User` | Người gửi cuối | 26 |
| `lastMessage.createdAt` | `Date` | — | `Date.now` | — | — | Mốc gửi cuối | 30 |
| `unreadCounts` | `Map<String, Number>` | — | `{}` | — | — | Bộ đếm chưa đọc theo từng người | 35 |
| `clearedBy` | `Array<Document>` | — | `[]` | — | — | Mốc dọn lịch sử của từng thành viên | 40 |
| `clearedBy[]._id` | `ObjectId` | Tự sinh | `ObjectId` | — | — | Định danh phần tử nhúng | 40 |
| `clearedBy[].userId` | `ObjectId` | Có | — | — | `User` | Tài khoản liên quan | 42 |
| `clearedBy[].clearedAt` | `Date` | — | `Date.now` | — | — | Chỉ hiển thị lịch sử mới hơn mốc này | 47 |
| `createdAt` | `Date` | Tự sinh | `timestamps` | — | — | Mốc tạo document | 55 |
| `updatedAt` | `Date` | Tự sinh | `timestamps` | — | — | Mốc cập nhật do Mongoose quản lý | 55 |
| `__v` | `Number` | Tự sinh | `0` | — | — | Phiên bản theo cơ chế của Mongoose | 3 |

**Chỉ mục khai báo qua schema.index**

- `conversationSchema.index({ participants: 1, updatedAt: -1 })` (dòng 60).

## Message · `messages`

`backend/src/models/Message.js:3`

Mỗi tin thuộc một hội thoại. deletedFor điều khiển hiển thị theo người xem. Đối chiếu đồng thời hai cặp trường thu hồi trong revokeMessage. Các chỉ mục sắp thời gian ngược chiều cần đo bằng explain trước khi quyết định bỏ một chỉ mục.

| Đường dẫn | Kiểu | Bắt buộc | Mặc định | Ràng buộc / chỉ mục | ref | Vai trò | Dòng |
|---|---|---|---|---|---|---|---:|
| `_id` | `ObjectId` | Tự sinh | `ObjectId` | `unique` | — | Định danh document | 3 |
| `conversationId` | `ObjectId` | Có | — | `index=true` | `Conversation` | Hội thoại chứa tin | 5 |
| `sender` | `ObjectId` | Có | — | — | `User` | Tác giả | 11 |
| `type` | `String` | — | `"text"` | `enum=["text", "audio", "image"], index=true` | — | Kiểu nội dung | 16 |
| `text` | `String` | — | `""` | `trim=true` | — | Nội dung văn bản | 22 |
| `audioUrl` | `String` | — | `""` | — | — | Đường dẫn âm thanh | 27 |
| `duration` | `Number` | — | `0` | — | — | Thời lượng do client gửi | 31 |
| `reactions` | `Array<Document>` | — | `[]` | — | — | Danh sách biểu cảm gắn người dùng | 35 |
| `reactions[]._id` | `ObjectId` | Tự sinh | `ObjectId` | — | — | Định danh phần tử nhúng | 35 |
| `reactions[].userId` | `ObjectId` | Có | — | — | `User` | Tài khoản liên quan | 37 |
| `reactions[].emoji` | `String` | Có | — | — | — | Biểu cảm của người dùng | 42 |
| `reactions[].createdAt` | `Date` | — | `Date.now` | — | — | Thời điểm tạo phần tử | 46 |
| `image` | `String` | — | `""` | — | — | Đường dẫn ảnh | 52 |
| `fileUrl` | `String` | — | `""` | — | — | URL đính kèm | 56 |
| `fileName` | `String` | — | `""` | — | — | Tên tệp | 60 |
| `fileType` | `String` | — | `""` | — | — | Loại tệp | 64 |
| `fileSize` | `Number` | — | `0` | — | — | Kích thước tệp | 68 |
| `isRevoked` | `Boolean` | — | `false` | `index=true` | — | Cờ thu hồi | 72 |
| `revokedAt` | `Date` | — | `null` | — | — | Thời điểm thu hồi | 77 |
| `isRecalled` | `Boolean` | — | `false` | `index=true` | — | Cờ thu hồi tương thích | 81 |
| `recalledAt` | `Date` | — | `null` | — | — | Mốc thu hồi tương thích | 86 |
| `deletedFor` | `Array<ObjectId>` | — | `[]` | — | `User` | Người dùng đã ẩn tin này | 90 |
| `createdAt` | `Date` | — | `Date.now` | — | — | Thời điểm gửi | 96 |
| `updatedAt` | `Date` | Tự sinh | `timestamps` | — | — | Mốc cập nhật do Mongoose quản lý | 102 |
| `__v` | `Number` | Tự sinh | `0` | — | — | Phiên bản theo cơ chế của Mongoose | 3 |

**Chỉ mục khai báo qua schema.index**

- `messageSchema.index({ conversationId: 1, createdAt: 1 })` (dòng 107).
- `messageSchema.index({ conversationId: 1, createdAt: -1 })` (dòng 108).

## Notification · `notifications`

`backend/src/models/Notification.js:3`

metadata có kiểu Mixed. Một thông báo có thể chứa đường dẫn bản chép lời. deleteNotification kiểm tra tham chiếu khác trước khi dọn tệp. Không coi mọi metadata đều có cùng cấu trúc.

| Đường dẫn | Kiểu | Bắt buộc | Mặc định | Ràng buộc / chỉ mục | ref | Vai trò | Dòng |
|---|---|---|---|---|---|---|---:|
| `_id` | `ObjectId` | Tự sinh | `ObjectId` | `unique` | — | Định danh document | 3 |
| `recipient` | `ObjectId` | Có | — | `index=true` | `User` | Người nhận | 5 |
| `sender` | `ObjectId` | — | `null` | — | `User` | Người phát sinh thông báo nếu có | 11 |
| `type` | `String` | — | `"SYSTEM"` | `enum=[ "FILE_SHARED", "ROOM_INVITE", "STREAK_ALERT", "MESSAGE", "SYSTEM", "TRANSCRIPT", "CARD_REWARD", "FRIEND_REQUEST", "FRIEND_ACCEPTED", "PAYMENT_SUCCESS", ]` | — | Loại nghiệp vụ | 16 |
| `metadata` | `Mixed` | — | `{}` | — | — | Thông tin bổ sung tùy loại thông báo | 32 |
| `title` | `String` | Có | — | `trim=true` | — | Tiêu đề | 36 |
| `message` | `String` | Có | — | `trim=true` | — | Nội dung hiển thị | 41 |
| `link` | `String` | — | `""` | `trim=true` | — | Liên kết điều hướng | 46 |
| `unreadMessageCount` | `Number` | — | `1` | — | — | Số tin chưa đọc được gộp | 51 |
| `isRead` | `Boolean` | — | `false` | `index=true` | — | Cờ đã đọc | 55 |
| `createdAt` | `Date` | — | `Date.now` | `immutable=false` | — | Thời điểm tạo | 61 |
| `updatedAt` | `Date` | Tự sinh | `timestamps` | — | — | Mốc cập nhật do Mongoose quản lý | 68 |
| `__v` | `Number` | Tự sinh | `0` | — | — | Phiên bản theo cơ chế của Mongoose | 3 |

**Chỉ mục khai báo qua schema.index**

- `notificationSchema.index({ recipient: 1, createdAt: -1 })` (dòng 73).

## OtpVerification · `otpverifications`

`backend/src/models/OtpVerification.js:3`

REGISTER lưu name và passwordHash trong data. RESET_TOKEN dùng otpHash để đối chiếu jti. FIREBASE_PHONE_USED lưu khóa phiên đã băm, data có thể chứa uid, authTime, iat, purpose và tokenHash. Xem authController.js, consumeFirebasePhoneTokenOnce và resetPassword. TTL dọn sau hạn, handler vẫn phải kiểm tra thời điểm dùng.

| Đường dẫn | Kiểu | Bắt buộc | Mặc định | Ràng buộc / chỉ mục | ref | Vai trò | Dòng |
|---|---|---|---|---|---|---|---:|
| `_id` | `ObjectId` | Tự sinh | `ObjectId` | `unique` | — | Định danh document | 3 |
| `email` | `String` | Có | — | `lowercase=true, trim=true, index=true` | — | Email hoặc khóa nội bộ của phiên điện thoại | 7 |
| `otpHash` | `String` | Có | — | — | — | Giá trị đối chiếu thay đổi theo loại xác minh | 16 |
| `type` | `String` | Có | — | `enum=["REGISTER", "RESET_PASSWORD", "RESET_TOKEN", "FIREBASE_PHONE_USED"], index=true` | — | Mục đích xác minh | 20 |
| `data` | `Mixed` | — | `{}` | — | — | Ngữ cảnh tùy mục đích, xem ghi chú | 28 |
| `attempts` | `Number` | — | `0` | — | — | Số lượt thử mã | 34 |
| `expiresAt` | `Date` | Có | — | `index={ expires: 0 }` | — | Hạn dùng và mốc TTL | 38 |
| `createdAt` | `Date` | Tự sinh | `timestamps` | — | — | Mốc tạo document | 45 |
| `updatedAt` | `Date` | Tự sinh | `timestamps` | — | — | Mốc cập nhật do Mongoose quản lý | 45 |
| `__v` | `Number` | Tự sinh | `0` | — | — | Phiên bản theo cơ chế của Mongoose | 3 |

**Chỉ mục khai báo qua schema.index**

- `otpVerificationSchema.index({ email: 1, type: 1, createdAt: -1 })` (dòng 51).
- `otpVerificationSchema.index( { type: 1, otpHash: 1 }, { unique: true, partialFilterExpression: { type: "FIREBASE_PHONE_USED" }, } )` (dòng 53).

## Room · `rooms`

`backend/src/models/Room.js:20`

pendingMembers, approvedUsers và participants trả lời ba câu hỏi riêng về chờ duyệt, quyền vào và thành viên. participantSchema tắt _id. name, inviteCode và host là virtual ánh xạ tới title, roomCode và hostId. Chúng không tạo thêm cột lưu trữ.

| Đường dẫn | Kiểu | Bắt buộc | Mặc định | Ràng buộc / chỉ mục | ref | Vai trò | Dòng |
|---|---|---|---|---|---|---|---:|
| `_id` | `ObjectId` | Tự sinh | `ObjectId` | `unique` | — | Định danh document | 20 |
| `title` | `String` | Có | — | `trim=true, maxlength=100` | — | Tên phòng hiển thị | 22 |
| `roomCode` | `String` | Có | — | `unique=true, uppercase=true, trim=true, index=true, minlength=6, maxlength=6` | — | Mã mời tra cứu nhanh | 28 |
| `hostId` | `ObjectId` | Có | — | — | `User` | Tài khoản chủ phòng | 38 |
| `participants` | `Array<Document>` | — | `[]` | `_id=false` | — | Các lượt tham gia còn ghi nhận | 43 |
| `participants[].userId` | `ObjectId` | Có | — | — | `User` | Tài khoản liên quan | 7 |
| `participants[].joinedAt` | `Date` | — | `Date.now` | — | — | Mốc vào phòng | 12 |
| `isActive` | `Boolean` | — | `true` | `index=true` | — | Cờ hoạt động | 44 |
| `status` | `String` | — | `"active"` | `enum=["active", "closed"], index=true` | — | Trạng thái vòng đời phòng | 49 |
| `hostLeftAt` | `Date` | — | `null` | `index=true` | — | Mốc chủ phòng tạm rời | 57 |
| `isLocked` | `Boolean` | — | `false` | — | — | Cờ khóa tham gia | 62 |
| `description` | `String` | — | `""` | `trim=true, maxlength=500` | — | Mô tả | 66 |
| `isPrivate` | `Boolean` | — | `false` | — | — | Ẩn khỏi danh sách công khai | 74 |
| `category` | `String` | — | `"general"` | `trim=true, index=true` | — | Chủ đề | 78 |
| `type` | `String` | — | `"study"` | `index=true` | — | Kiểu phòng | 84 |
| `chessState` | `Object` | — | — | — | — | Trạng thái ván cờ nhúng | 89 |
| `chessState.fen` | `String` | — | `"rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"` | — | — | Vị trí quân và trạng thái theo ký pháp FEN | 90 |
| `chessState.whitePlayerId` | `ObjectId` | — | `null` | — | `User` | Người chơi trắng | 94 |
| `chessState.blackPlayerId` | `ObjectId` | — | `null` | — | `User` | Người chơi đen | 99 |
| `chessState.gameStatus` | `String` | — | `"waiting"` | `enum=["waiting", "in_progress", "ended"]` | — | Giai đoạn ván cờ | 104 |
| `chessState.winner` | `String` | — | `null` | — | — | Kết quả thắng | 109 |
| `chessState.startedAt` | `Date` | — | `null` | — | — | Thời điểm bắt đầu | 113 |
| `chessState.durationSeconds` | `Number` | — | `600` | — | — | Thời lượng ván tính bằng giây | 117 |
| `maxMembers` | `Number` | — | `20` | `min=2, max=60` | — | Sức chứa cấu hình | 122 |
| `accessType` | `String` | — | `"OPEN"` | `enum=["OPEN", "APPROVAL_REQUIRED"]` | — | Quy tắc xét duyệt | 128 |
| `pendingMembers` | `Array<Document>` | — | `[]` | — | — | Danh sách chờ | 135 |
| `pendingMembers[]._id` | `ObjectId` | Tự sinh | `ObjectId` | — | — | Định danh phần tử nhúng | 135 |
| `pendingMembers[].user` | `ObjectId` | — | — | — | `User` | Người xin vào phòng | 137 |
| `pendingMembers[].requestedAt` | `Date` | — | `Date.now` | — | — | Mốc gửi yêu cầu | 141 |
| `approvedUsers` | `Array<ObjectId>` | — | `[]` | — | `User` | Các tài khoản đã có quyền vào | 149 |
| `bannedUsers` | `Array<ObjectId>` | — | `[]` | — | `User` | Tài khoản bị cấm vào | 155 |
| `createdAt` | `Date` | Tự sinh | `timestamps` | — | — | Mốc tạo document | 163 |
| `updatedAt` | `Date` | Tự sinh | `timestamps` | — | — | Mốc cập nhật do Mongoose quản lý | 163 |
| `__v` | `Number` | Tự sinh | `0` | — | — | Phiên bản theo cơ chế của Mongoose | 20 |

**Chỉ mục khai báo qua schema.index**

- `roomSchema.index({ isActive: 1, status: 1, isPrivate: 1, createdAt: -1 })` (dòng 171).
- `roomSchema.index({ isActive: 1, status: 1, isPrivate: 1, category: 1, createdAt: -1 })` (dòng 172).
- `roomSchema.index({ hostId: 1, status: 1, isActive: 1 })` (dòng 173).

## RoomFile · `roomfiles`

`backend/src/models/RoomFile.js:3`

Quan hệ phòng–tệp tra bằng roomCode dạng chuỗi, khác với senderId có ref. Khi đóng phòng cần kiểm tra việc dọn cả bản ghi và tài sản từ xa. fileUrl không tự chứng minh quyền sở hữu Cloudinary.

| Đường dẫn | Kiểu | Bắt buộc | Mặc định | Ràng buộc / chỉ mục | ref | Vai trò | Dòng |
|---|---|---|---|---|---|---|---:|
| `_id` | `ObjectId` | Tự sinh | `ObjectId` | `unique` | — | Định danh document | 3 |
| `roomCode` | `String` | Có | — | `uppercase=true, trim=true, index=true` | — | Mã nghiệp vụ nối tới Room.roomCode | 5 |
| `messageId` | `String` | — | `""` | `index=true` | — | Định danh tin liên quan nếu có | 12 |
| `senderId` | `ObjectId` | — | `null` | — | `User` | Tài khoản gửi tệp | 17 |
| `senderName` | `String` | — | `"Thành viên"` | — | — | Tên hiển thị của người gửi lúc lưu | 23 |
| `senderAvatar` | `String` | — | `""` | — | — | Ảnh người gửi lúc lưu | 27 |
| `fileUrl` | `String` | Có | — | `trim=true` | — | Địa chỉ tài liệu | 31 |
| `fileName` | `String` | Có | — | `trim=true` | — | Tên tệp hiển thị | 36 |
| `fileType` | `String` | — | `"document"` | — | — | Loại nội dung | 41 |
| `fileSize` | `Number` | — | `0` | — | — | Kích thước tài liệu | 45 |
| `publicId` | `String` | — | `""` | — | — | Mã tài sản Cloudinary nếu nhận diện được | 49 |
| `resourceType` | `String` | — | `"raw"` | — | — | Nhóm tài nguyên trên dịch vụ tệp | 53 |
| `createdAt` | `Date` | Tự sinh | `timestamps` | — | — | Mốc tạo document | 59 |
| `updatedAt` | `Date` | Tự sinh | `timestamps` | — | — | Mốc cập nhật do Mongoose quản lý | 59 |
| `__v` | `Number` | Tự sinh | `0` | — | — | Phiên bản theo cơ chế của Mongoose | 3 |

**Chỉ mục khai báo qua schema.index**

- `roomFileSchema.index({ roomCode: 1, createdAt: -1 })` (dòng 64).

## ServicePackage · `servicepackages`

`backend/src/models/ServicePackage.js:3`

Một mã gói có thể xuất hiện ở nhiều đơn. Đơn giữ giá và số ngày riêng. Đọc payment.controller.js, createPaymentUrl để phân biệt gói đang mở bán với thông tin giao dịch cũ.

| Đường dẫn | Kiểu | Bắt buộc | Mặc định | Ràng buộc / chỉ mục | ref | Vai trò | Dòng |
|---|---|---|---|---|---|---|---:|
| `_id` | `ObjectId` | Tự sinh | `ObjectId` | `unique` | — | Định danh document | 3 |
| `name` | `String` | Có | — | `trim=true, maxlength=100` | — | Tên gói hiển thị | 5 |
| `code` | `String` | Có | — | `unique=true, uppercase=true, trim=true` | — | Mã chọn gói | 11 |
| `description` | `String` | — | `""` | `trim=true` | — | Mô tả quyền lợi | 18 |
| `amount` | `Number` | Có | — | `min=0` | — | Giá VND | 23 |
| `days` | `Number` | Có | — | `min=1` | — | Thời hạn theo ngày | 28 |
| `features` | `[String]` | — | `[]` | — | — | Các quyền lợi giới thiệu | 33 |
| `isActive` | `Boolean` | — | `true` | `index=true` | — | Cờ mở bán | 37 |
| `isPopular` | `Boolean` | — | `false` | — | — | Cờ gói nổi bật | 42 |
| `order` | `Number` | — | `0` | — | — | Thứ tự hiển thị | 46 |
| `createdAt` | `Date` | Tự sinh | `timestamps` | — | — | Mốc tạo document | 52 |
| `updatedAt` | `Date` | Tự sinh | `timestamps` | — | — | Mốc cập nhật do Mongoose quản lý | 52 |
| `__v` | `Number` | Tự sinh | `0` | — | — | Phiên bản theo cơ chế của Mongoose | 3 |

## Transaction · `transactions`

`backend/src/models/Transaction.js:3`

createdAt và updatedAt khai báo thủ công. Hook pre(save) chỉ gắn với save. Không suy ra updatedAt luôn phản ánh thời điểm callback dùng findOneAndUpdate. Tổng hợp doanh thu dùng createdAt của đơn SUCCESS.

| Đường dẫn | Kiểu | Bắt buộc | Mặc định | Ràng buộc / chỉ mục | ref | Vai trò | Dòng |
|---|---|---|---|---|---|---|---:|
| `_id` | `ObjectId` | Tự sinh | `ObjectId` | `unique` | — | Định danh document | 3 |
| `userId` | `ObjectId` | Có | — | `index=true` | `User` | Tài khoản đặt mua | 4 |
| `orderId` | `String` | Có | — | `unique=true` | — | Mã đơn nội bộ đối chiếu vnp_TxnRef | 10 |
| `amount` | `Number` | Có | — | — | — | Giá VND khi đặt | 15 |
| `bankCode` | `String` | — | `""` | — | — | Mã ngân hàng | 19 |
| `status` | `String` | — | `"PENDING"` | `enum=["PENDING", "SUCCESS", "FAILED", "EXPIRED", "CANCELLED"]` | — | Trạng thái xử lý nội bộ | 23 |
| `vnpayTransactionNo` | `String` | — | `""` | — | — | Mã giao dịch từ VNPay | 28 |
| `vnpayResponseCode` | `String` | — | `""` | — | — | Mã phản hồi từ cổng | 32 |
| `packageCode` | `String` | — | `"PRO_1M"` | — | — | Mã gói lúc mua | 36 |
| `days` | `Number` | — | `30` | — | — | Số ngày ghi nhận khi mua | 40 |
| `createdAt` | `Date` | — | `Date.now` | — | — | Mốc tạo, dùng phân kỳ doanh thu | 44 |
| `updatedAt` | `Date` | — | `Date.now` | — | — | Mốc cập nhật qua hook save | 48 |
| `__v` | `Number` | Tự sinh | `0` | — | — | Phiên bản theo cơ chế của Mongoose | 3 |

**Chỉ mục khai báo qua schema.index**

- `transactionSchema.index({ userId: 1, createdAt: -1 })` (dòng 54).

## User · `users`

`backend/src/models/User.js:4`

Chỉ mục duy nhất có điều kiện trên phone áp dụng khi phoneVerified là true. Không thể suy ra rằng mọi giá trị phone đều khác nhau. Lúc đổi mật khẩu, controller tăng tokenVersion và làm mất hiệu lực trạng thái đã lưu đệm. Tham chiếu bạn bè là tự tham chiếu nhiều–nhiều. Hai phía cần được kiểm tra sau khi hủy kết bạn.

| Đường dẫn | Kiểu | Bắt buộc | Mặc định | Ràng buộc / chỉ mục | ref | Vai trò | Dòng |
|---|---|---|---|---|---|---|---:|
| `_id` | `ObjectId` | Tự sinh | `ObjectId` | `unique` | — | Định danh document | 4 |
| `name` | `String` | Có | — | `trim=true, maxlength=50` | — | Tên hiển thị | 6 |
| `email` | `String` | Có | — | `unique=true, lowercase=true, trim=true, match=/^\S+@\S+\.\S+$/` | — | Địa chỉ đăng nhập | 12 |
| `password` | `String` | Có | — | `minlength=6, select=false` | — | Mật khẩu băm qua hook save | 20 |
| `role` | `String` | — | `"USER"` | `enum=["USER", "ADMIN"], index=true` | — | Vai trò phân quyền | 26 |
| `status` | `String` | — | `"ACTIVE"` | `enum=["ACTIVE", "BLOCKED", "DELETED"], index=true` | — | Trạng thái tài khoản | 32 |
| `isBanned` | `Boolean` | — | `false` | `index=true` | — | Cờ khóa dùng đồng thời với status | 38 |
| `banReason` | `String` | — | `""` | — | — | Lý do khóa | 43 |
| `banExpiresAt` | `Date` | — | `null` | — | — | Hạn khóa tạm thời | 47 |
| `deletedAt` | `Date` | — | `null` | `index=true` | — | Mốc xóa mềm | 51 |
| `scheduledPurgeAt` | `Date` | — | `null` | `index=true` | — | Mốc đủ điều kiện xóa vĩnh viễn | 56 |
| `hasPassword` | `Boolean` | — | `function () { return this.authProvider !== "GOOGLE"; }` | — | — | Đã thiết lập mật khẩu nội bộ | 61 |
| `failedLoginAttempts` | `Number` | — | `0` | — | — | Lượt thử đăng nhập đã ghi nhận | 67 |
| `lockUntil` | `Date` | — | `null` | — | — | Thời điểm kết thúc khóa đăng nhập do thử sai | 71 |
| `tokenVersion` | `Number` | — | `0` | — | — | Phiên bản đối chiếu trường tv của JWT | 75 |
| `isVerified` | `Boolean` | — | `false` | — | — | Cờ xác minh tài khoản | 79 |
| `authProvider` | `String` | — | `"LOCAL"` | `enum=["LOCAL", "GOOGLE"]` | — | Nguồn xác thực | 83 |
| `googleId` | `String` | — | `undefined` | `index={ unique: true, partialFilterExpression: { googleId: { $type: "string" } }, }` | — | Định danh từ Google | 88 |
| `avatar` | `String` | — | `""` | — | — | Ảnh đại diện | 96 |
| `birthYear` | `Number` | — | `null` | `min=1900, max=new Date().getFullYear()` | — | Năm sinh | 100 |
| `phone` | `String` | — | `""` | `trim=true` | — | Số điện thoại của tài khoản | 106 |
| `phoneVerified` | `Boolean` | — | `false` | — | — | Trạng thái xác minh số điện thoại | 111 |
| `phoneVerifiedAt` | `Date` | — | `null` | — | — | Thời điểm xác minh số | 115 |
| `phoneVerifyReminderSentAt` | `Date` | — | `null` | — | — | Mốc nhắc xác minh để hạn chế gửi trùng | 119 |
| `school` | `String` | — | `""` | `trim=true, maxlength=100` | — | Trường học | 123 |
| `bio` | `String` | — | `""` | `trim=true, maxlength=300` | — | Giới thiệu cá nhân | 129 |
| `friends` | `Array<ObjectId>` | — | `[]` | — | `User` | Các tài khoản đã kết bạn | 135 |
| `friendRequests` | `Array<Document>` | — | `[]` | — | — | Lời mời kết bạn đang chờ | 141 |
| `friendRequests[]._id` | `ObjectId` | Tự sinh | `ObjectId` | — | — | Định danh phần tử nhúng | 141 |
| `friendRequests[].from` | `ObjectId` | — | — | — | `User` | Người gửi lời mời | 143 |
| `friendRequests[].createdAt` | `Date` | — | `Date.now` | — | — | Thời điểm tạo phần tử | 147 |
| `isOnline` | `Boolean` | — | `false` | — | — | Cờ hiện diện | 153 |
| `lastSeen` | `Date` | — | `Date.now` | — | — | Hoạt động gần nhất | 157 |
| `isPro` | `Boolean` | — | `false` | — | — | Cờ quyền Pro, cần đối chiếu hạn | 161 |
| `proExpiresAt` | `Date` | — | `null` | — | — | Hạn sử dụng gói | 165 |
| `title` | `String` | — | `"Học viên"` | — | — | Nhãn danh hiệu | 169 |
| `equippedTitle` | `String` | — | `"Nhập môn học giả"` | — | — | Danh hiệu đang trang bị | 173 |
| `activeTitle` | `String` | — | `"Nhập môn học giả"` | — | — | Danh hiệu đang hoạt động | 177 |
| `unlockedTitleIds` | `[String]` | — | `["nhap-mon-hoc-gia", "thieu-uy"]` | — | — | Các mốc danh hiệu đã mở | 181 |
| `streak` | `Number` | — | `1` | — | — | Chuỗi ngày hoạt động hiện tại | 185 |
| `maxStreak` | `Number` | — | `1` | — | — | Kỷ lục chuỗi ngày | 189 |
| `lastActiveDate` | `String` | — | `null` | — | — | Khóa ngày hoạt động gần nhất | 193 |
| `totalStudySeconds` | `Number` | — | `0` | — | — | Tổng thời lượng học theo giây | 197 |
| `lastStudyDate` | `Date` | — | `null` | — | — | Mốc học gần nhất | 201 |
| `lastStreakAlertSentAt` | `Date` | — | `null` | — | — | Lần gửi nhắc chuỗi gần nhất | 205 |
| `proMonths` | `Number` | — | `0` | — | — | Số tháng Pro quy đổi | 209 |
| `dailyStudyMinutes` | `Number` | — | `0` | — | — | Số phút tích lũy trong ngày | 213 |
| `dailyStudyDate` | `String` | — | `null` | — | — | Khóa ngày của số phút tích lũy | 217 |
| `lastCardRewardDate` | `String` | — | `null` | — | — | Khóa ngày nhận thưởng thẻ gần nhất | 221 |
| `cardDraws` | `Number` | — | `0` | — | — | Số lượt rút còn lại | 225 |
| `cardInventory` | `Array<Document>` | — | `[]` | — | — | Kho thẻ theo loại | 229 |
| `cardInventory[]._id` | `ObjectId` | Tự sinh | `ObjectId` | — | — | Định danh phần tử nhúng | 229 |
| `cardInventory[].cardId` | `Number` | Có | — | — | — | Mã loại thẻ | 231 |
| `cardInventory[].count` | `Number` | — | `0` | — | — | Số thẻ cùng loại | 232 |
| `createdAt` | `Date` | Tự sinh | `timestamps` | — | — | Mốc tạo document | 237 |
| `updatedAt` | `Date` | Tự sinh | `timestamps` | — | — | Mốc cập nhật do Mongoose quản lý | 237 |
| `__v` | `Number` | Tự sinh | `0` | — | — | Phiên bản theo cơ chế của Mongoose | 4 |

**Chỉ mục khai báo qua schema.index**

- `userSchema.index( { phone: 1 }, { unique: true, partialFilterExpression: { phoneVerified: true }, } )` (dòng 241).
