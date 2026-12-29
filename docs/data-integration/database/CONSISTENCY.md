# Kiểm tra tính nhất quán dữ liệu

Đây là tiêu chí rà soát đề xuất trên dữ liệu thử. Không có kết quả truy vấn production. Mỗi dòng phân biệt nguồn quyết định với dữ liệu sao chép hoặc trạng thái tạm.

| Tình huống | Dữ liệu cần đối chiếu | Dấu hiệu cần điều tra | Căn cứ trong backend/src |
|---|---|---|---|
| Chấp nhận lời mời | A.friends, B.friends và friendRequests của người nhận | Chỉ một bên thấy quan hệ hoặc còn lời mời sau khi đã kết bạn | controllers/friend.controller.js, acceptFriendRequest |
| Người đã duyệt vào phòng | pendingMembers.user, approvedUsers và participants.userId theo cùng tài khoản | Còn trong hàng chờ sau duyệt hoặc có hai lượt tham gia đồng thời của một người. Đã duyệt và chưa vào là trạng thái hợp lệ | sockets/index.js, room:handle-join-request và join-room |
| Đọc hội thoại | Conversation.unreadCounts theo người dùng và Notification loại MESSAGE cùng liên kết | Đã về 0 ở hội thoại nhưng thông báo cùng liên kết vẫn chưa đọc sau khi đồng bộ | controllers/message.controller.js, getMessages |
| Dọn lịch sử cá nhân | Conversation.clearedBy, Message.deletedFor và mốc createdAt | Tin cũ xuất hiện lại với người đã dọn, hoặc biến mất với thành viên khác | controllers/message.controller.js, deleteConversation |
| Đăng ký tệp | RoomFile.roomCode và Room.roomCode, senderId và chủ tài sản nếu URL nhận diện được | Có bản ghi gắn sai phòng hoặc sai chủ thể. senderId trống cần xem nguồn tạo trước khi kết luận vì schema cho phép null | controllers/upload.controller.js, saveRoomFile và models/RoomFile.js |
| Cộng hạn Pro | Transaction.orderId, userId, days và User.proExpiresAt trước và sau khi trả kết quả | Hai kênh báo về cùng một đơn nhưng tăng hai lần, hoặc đơn SUCCESS chưa có quyền tương ứng | controllers/payment.controller.js, grantProFromTransaction, vnpayReturn, vnpayIpn |
| Đổi bộ thẻ | cardInventory từng loại, isPro và proExpiresAt | Cùng một bộ thẻ bị trừ hai lần hoặc đã trừ nhưng chưa tăng hạn | controllers/card.controller.js, exchangeVip |

## Phân tích một sai lệch quyền Pro

Đối chiếu bằng orderId và ID người dùng đã ẩn danh. Ghi mốc nhận thông báo, hạn trước giao dịch và số ngày trên chính đơn. Nếu có nhiều đơn hoặc lượt đổi thẻ cùng thời điểm, cần lập lại thứ tự các lần ghi trước khi quy nguyên nhân.

Đổi trạng thái Transaction và cập nhật User là hai lần ghi. Chỉ nhìn HTTP 200 hoặc nhìn giá hiện tại của ServicePackage đều không đủ để xác nhận. Nếu phát hiện chênh lệch, giữ bằng chứng và chuyển cho người quản trị đối soát. Không tự chạy lại callback hay cộng quyền thủ công.

## Giới hạn khi đối chiếu

- Ưu tiên ID và mã nghiệp vụ. Tên hiển thị hay avatar chụp tại thời điểm gửi có thể khác hồ sơ hiện tại.
- Đọc lại sau khi kết thúc thao tác bất đồng bộ. Sự kiện nhận ở một thiết bị chưa xác nhận trạng thái ở các thiết bị khác.
- Phân biệt trường ref với khóa do chương trình tự nối. Xem [sơ đồ lưu trữ](../MONGODB.mmd) và [từ điển](../DATABASE_DICTIONARY.md).
