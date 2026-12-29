# Danh mục HTTP tại 9e27edb

Đếm theo cặp phương thức và đường dẫn trên Express. Hai tiền tố auth và users sử dụng cùng router. Các bí danh không làm tăng số nghiệp vụ. Tra operationId trong openapi.yaml để xem kiểu dữ liệu, tham số bắt buộc, phản hồi và middleware. Các đường dẫn trong bảng tính từ backend/.

| STT | Phương thức và đường dẫn | Quyền ban đầu | Nghiệp vụ | operationId | Đăng ký → xử lý |
|---:|---|---|---|---|---|
| 1 | `GET /` | Công khai | Đọc thông tin phiên bản API | `getRoot` | `server.js:99` → `server.js:99` |
| 2 | `GET /api/health` | Công khai | Đọc trạng thái tiến trình và kết nối MongoDB | `getApiHealth` | `server.js:107` → `server.js:107` |
| 3 | `POST /api/auth/register` | Công khai | Đăng ký trực tiếp đã ngừng hỗ trợ | `postApiAuthRegister` | `src/routes/authRoutes.js:31` → `src/controllers/authController.js:256` |
| 4 | `POST /api/auth/login` | Công khai | Đăng nhập bằng email và mật khẩu | `postApiAuthLogin` | `src/routes/authRoutes.js:32` → `src/controllers/authController.js:1065` |
| 5 | `POST /api/auth/register-request-otp` | Công khai | Gửi mã xác nhận đăng ký | `postApiAuthRegisterRequestOtp` | `src/routes/authRoutes.js:35` → `src/controllers/authController.js:268` |
| 6 | `POST /api/auth/register-verify-otp` | Công khai | Xác minh mã và tạo tài khoản | `postApiAuthRegisterVerifyOtp` | `src/routes/authRoutes.js:36` → `src/controllers/authController.js:365` |
| 7 | `POST /api/auth/forgot-password-request-otp` | Công khai | Gửi OTP đặt lại mật khẩu | `postApiAuthForgotPasswordRequestOtp` | `src/routes/authRoutes.js:39` → `src/controllers/authController.js:484` |
| 8 | `POST /api/auth/forgot-password-verify-otp` | Công khai | Đổi OTP hợp lệ lấy quyền đặt lại mật khẩu | `postApiAuthForgotPasswordVerifyOtp` | `src/routes/authRoutes.js:40` → `src/controllers/authController.js:561` |
| 9 | `POST /api/auth/forgot-password-phone/check` | Công khai | Kiểm tra điều kiện khôi phục qua điện thoại | `postApiAuthForgotPasswordPhoneCheck` | `src/routes/authRoutes.js:41` → `src/controllers/authController.js:1569` |
| 10 | `POST /api/auth/forgot-password-phone/verify` | Công khai | Xác nhận phiên SMS để cấp mã đặt lại mật khẩu | `postApiAuthForgotPasswordPhoneVerify` | `src/routes/authRoutes.js:42` → `src/controllers/authController.js:1619` |
| 11 | `POST /api/auth/reset-password` | Công khai | Đặt mật khẩu bằng mã khôi phục | `postApiAuthResetPassword` | `src/routes/authRoutes.js:43` → `src/controllers/authController.js:666` |
| 12 | `POST /api/auth/phone/check-available` | JWT | Kiểm tra số điện thoại đã được xác minh | `postApiAuthPhoneCheckAvailable` | `src/routes/authRoutes.js:46` → `src/controllers/authController.js:1439` |
| 13 | `POST /api/auth/phone/verify` | JWT | Liên kết số điện thoại đã xác thực bằng Firebase | `postApiAuthPhoneVerify` | `src/routes/authRoutes.js:47` → `src/controllers/authController.js:1480` |
| 14 | `POST /api/auth/resend-otp` | Công khai | Gửi lại mã của phiên xác minh có sẵn | `postApiAuthResendOtp` | `src/routes/authRoutes.js:50` → `src/controllers/authController.js:795` |
| 15 | `POST /api/auth/google` | Công khai | Đăng nhập hoặc tạo tài khoản qua Google | `postApiAuthGoogle` | `src/routes/authRoutes.js:53` → `src/controllers/authController.js:861` |
| 16 | `GET /api/auth/me` | JWT | Đọc hồ sơ của tài khoản hiện tại | `getApiAuthMe` | `src/routes/authRoutes.js:56` → `src/controllers/authController.js:1225` |
| 17 | `GET /api/auth/profile` | JWT | Đọc hồ sơ của tài khoản hiện tại | `getApiAuthProfile` | `src/routes/authRoutes.js:57` → `src/controllers/authController.js:1225` |
| 18 | `PUT /api/auth/profile` | JWT | Cập nhật hồ sơ cá nhân | `putApiAuthProfile` | `src/routes/authRoutes.js:58` → `src/controllers/authController.js:1255` |
| 19 | `PUT /api/auth/change-password` | JWT | Đổi hoặc thiết lập mật khẩu đăng nhập | `putApiAuthChangePassword` | `src/routes/authRoutes.js:59` → `src/controllers/authController.js:1343` |
| 20 | `POST /api/auth/change-password` | JWT | Đổi hoặc thiết lập mật khẩu đăng nhập | `postApiAuthChangePassword` | `src/routes/authRoutes.js:60` → `src/controllers/authController.js:1343` |
| 21 | `POST /api/users/register` | Công khai | Đăng ký trực tiếp đã ngừng hỗ trợ | `postApiUsersRegister` | `src/routes/authRoutes.js:31` → `src/controllers/authController.js:256` |
| 22 | `POST /api/users/login` | Công khai | Đăng nhập bằng email và mật khẩu | `postApiUsersLogin` | `src/routes/authRoutes.js:32` → `src/controllers/authController.js:1065` |
| 23 | `POST /api/users/register-request-otp` | Công khai | Gửi mã xác nhận đăng ký | `postApiUsersRegisterRequestOtp` | `src/routes/authRoutes.js:35` → `src/controllers/authController.js:268` |
| 24 | `POST /api/users/register-verify-otp` | Công khai | Xác minh mã và tạo tài khoản | `postApiUsersRegisterVerifyOtp` | `src/routes/authRoutes.js:36` → `src/controllers/authController.js:365` |
| 25 | `POST /api/users/forgot-password-request-otp` | Công khai | Gửi OTP đặt lại mật khẩu | `postApiUsersForgotPasswordRequestOtp` | `src/routes/authRoutes.js:39` → `src/controllers/authController.js:484` |
| 26 | `POST /api/users/forgot-password-verify-otp` | Công khai | Đổi OTP hợp lệ lấy quyền đặt lại mật khẩu | `postApiUsersForgotPasswordVerifyOtp` | `src/routes/authRoutes.js:40` → `src/controllers/authController.js:561` |
| 27 | `POST /api/users/forgot-password-phone/check` | Công khai | Kiểm tra điều kiện khôi phục qua điện thoại | `postApiUsersForgotPasswordPhoneCheck` | `src/routes/authRoutes.js:41` → `src/controllers/authController.js:1569` |
| 28 | `POST /api/users/forgot-password-phone/verify` | Công khai | Xác nhận phiên SMS để cấp mã đặt lại mật khẩu | `postApiUsersForgotPasswordPhoneVerify` | `src/routes/authRoutes.js:42` → `src/controllers/authController.js:1619` |
| 29 | `POST /api/users/reset-password` | Công khai | Đặt mật khẩu bằng mã khôi phục | `postApiUsersResetPassword` | `src/routes/authRoutes.js:43` → `src/controllers/authController.js:666` |
| 30 | `POST /api/users/phone/check-available` | JWT | Kiểm tra số điện thoại đã được xác minh | `postApiUsersPhoneCheckAvailable` | `src/routes/authRoutes.js:46` → `src/controllers/authController.js:1439` |
| 31 | `POST /api/users/phone/verify` | JWT | Liên kết số điện thoại đã xác thực bằng Firebase | `postApiUsersPhoneVerify` | `src/routes/authRoutes.js:47` → `src/controllers/authController.js:1480` |
| 32 | `POST /api/users/resend-otp` | Công khai | Gửi lại mã của phiên xác minh có sẵn | `postApiUsersResendOtp` | `src/routes/authRoutes.js:50` → `src/controllers/authController.js:795` |
| 33 | `POST /api/users/google` | Công khai | Đăng nhập hoặc tạo tài khoản qua Google | `postApiUsersGoogle` | `src/routes/authRoutes.js:53` → `src/controllers/authController.js:861` |
| 34 | `GET /api/users/me` | JWT | Đọc hồ sơ của tài khoản hiện tại | `getApiUsersMe` | `src/routes/authRoutes.js:56` → `src/controllers/authController.js:1225` |
| 35 | `GET /api/users/profile` | JWT | Đọc hồ sơ của tài khoản hiện tại | `getApiUsersProfile` | `src/routes/authRoutes.js:57` → `src/controllers/authController.js:1225` |
| 36 | `PUT /api/users/profile` | JWT | Cập nhật hồ sơ cá nhân | `putApiUsersProfile` | `src/routes/authRoutes.js:58` → `src/controllers/authController.js:1255` |
| 37 | `PUT /api/users/change-password` | JWT | Đổi hoặc thiết lập mật khẩu đăng nhập | `putApiUsersChangePassword` | `src/routes/authRoutes.js:59` → `src/controllers/authController.js:1343` |
| 38 | `POST /api/users/change-password` | JWT | Đổi hoặc thiết lập mật khẩu đăng nhập | `postApiUsersChangePassword` | `src/routes/authRoutes.js:60` → `src/controllers/authController.js:1343` |
| 39 | `GET /api/rooms` | Tùy chọn JWT | Tìm phòng công khai đang hoạt động | `getApiRooms` | `src/routes/room.routes.js:15` → `src/controllers/room.controller.js:611` |
| 40 | `POST /api/rooms/create` | JWT | Tạo phòng học hoặc phòng cờ | `postApiRoomsCreate` | `src/routes/room.routes.js:18` → `src/controllers/room.controller.js:89` |
| 41 | `PATCH /api/rooms/{roomCode}/settings` | JWT | Chỉnh cấu hình phòng | `patchApiRoomsRoomCodeSettings` | `src/routes/room.routes.js:21` → `src/controllers/room.controller.js:1037` |
| 42 | `POST /api/rooms/join` | JWT | Tham gia bằng mã phòng | `postApiRoomsJoin` | `src/routes/room.routes.js:24` → `src/controllers/room.controller.js:252` |
| 43 | `POST /api/rooms/leave` | JWT | Rời hoặc kết thúc phòng | `postApiRoomsLeave` | `src/routes/room.routes.js:35` → `src/controllers/room.controller.js:807` |
| 44 | `POST /api/rooms/{roomCode}/leave` | JWT | Rời hoặc kết thúc phòng | `postApiRoomsRoomCodeLeave` | `src/routes/room.routes.js:36` → `src/controllers/room.controller.js:807` |
| 45 | `POST /api/rooms` | JWT | Tạo phòng học hoặc phòng cờ | `postApiRooms` | `src/routes/room.routes.js:39` → `src/controllers/room.controller.js:89` |
| 46 | `GET /api/rooms/{roomCode}` | JWT | Tra cứu thông tin phòng | `getApiRoomsRoomCode` | `src/routes/room.routes.js:42` → `src/controllers/room.controller.js:455` |
| 47 | `GET /api/livekit/token` | JWT | Cấp quyền truy cập âm thanh và video | `getApiLivekitToken` | `src/routes/livekit.routes.js:12` → `src/controllers/livekit.controller.js:9` |
| 48 | `POST /api/friends/request` | JWT | Gửi lời mời kết bạn | `postApiFriendsRequest` | `src/routes/friend.routes.js:16` → `src/controllers/friend.controller.js:28` |
| 49 | `GET /api/friends/requests` | JWT | Liệt kê lời mời kết bạn đang chờ | `getApiFriendsRequests` | `src/routes/friend.routes.js:17` → `src/controllers/friend.controller.js:238` |
| 50 | `POST /api/friends/accept` | JWT | Chấp nhận lời mời đã nhận | `postApiFriendsAccept` | `src/routes/friend.routes.js:18` → `src/controllers/friend.controller.js:278` |
| 51 | `POST /api/friends/reject` | JWT | Từ chối lời mời đã nhận | `postApiFriendsReject` | `src/routes/friend.routes.js:19` → `src/controllers/friend.controller.js:432` |
| 52 | `GET /api/friends/list` | JWT | Đọc danh sách bạn bè | `getApiFriendsList` | `src/routes/friend.routes.js:20` → `src/controllers/friend.controller.js:470` |
| 53 | `POST /api/friends/unfriend` | JWT | Hủy kết bạn | `postApiFriendsUnfriend` | `src/routes/friend.routes.js:21` → `src/controllers/friend.controller.js:506` |
| 54 | `DELETE /api/friends/{friendId}` | JWT | Hủy kết bạn | `deleteApiFriendsFriendId` | `src/routes/friend.routes.js:22` → `src/controllers/friend.controller.js:506` |
| 55 | `GET /api/messages/conversations` | JWT | Đọc danh sách hội thoại của tài khoản | `getApiMessagesConversations` | `src/routes/message.routes.js:19` → `src/controllers/message.controller.js:42` |
| 56 | `DELETE /api/messages/conversations/{conversationId}` | JWT | Xóa hội thoại khỏi danh sách của người gọi | `deleteApiMessagesConversationsConversationId` | `src/routes/message.routes.js:20` → `src/controllers/message.controller.js:1047` |
| 57 | `POST /api/messages/create-group` | JWT | Tạo hội thoại nhóm | `postApiMessagesCreateGroup` | `src/routes/message.routes.js:21` → `src/controllers/message.controller.js:173` |
| 58 | `POST /api/messages/direct` | JWT | Tìm hoặc tạo hội thoại riêng | `postApiMessagesDirect` | `src/routes/message.routes.js:22` → `src/controllers/message.controller.js:279` |
| 59 | `PATCH /api/messages/{conversationId}/read` | JWT | Đặt số tin chưa đọc của người gọi về 0 | `patchApiMessagesConversationIdRead` | `src/routes/message.routes.js:23` → `src/controllers/message.controller.js:470` |
| 60 | `GET /api/messages/{conversationId}` | JWT | Đọc tin nhắn trong hội thoại | `getApiMessagesConversationId` | `src/routes/message.routes.js:24` → `src/controllers/message.controller.js:390` |
| 61 | `POST /api/messages/send` | JWT | Gửi nội dung trong hội thoại | `postApiMessagesSend` | `src/routes/message.routes.js:25` → `src/controllers/message.controller.js:526` |
| 62 | `PATCH /api/messages/{id}/revoke` | JWT | Thu hồi tin nhắn | `patchApiMessagesIdRevoke` | `src/routes/message.routes.js:26` → `src/controllers/message.controller.js:747` |
| 63 | `PATCH /api/messages/{id}/recall` | JWT | Thu hồi tin nhắn | `patchApiMessagesIdRecall` | `src/routes/message.routes.js:27` → `src/controllers/message.controller.js:747` |
| 64 | `DELETE /api/messages/poll/{id}` | JWT | Thu hồi tin nhắn | `deleteApiMessagesPollId` | `src/routes/message.routes.js:28` → `src/controllers/message.controller.js:747` |
| 65 | `DELETE /api/messages/{id}` | JWT | Thu hồi tin nhắn | `deleteApiMessagesId` | `src/routes/message.routes.js:29` → `src/controllers/message.controller.js:747` |
| 66 | `PATCH /api/messages/{id}/react` | JWT | Thay đổi cảm xúc trên tin nhắn | `patchApiMessagesIdReact` | `src/routes/message.routes.js:30` → `src/controllers/message.controller.js:928` |
| 67 | `POST /api/messages/{id}/react` | JWT | Thay đổi cảm xúc trên tin nhắn | `postApiMessagesIdReact` | `src/routes/message.routes.js:31` → `src/controllers/message.controller.js:928` |
| 68 | `GET /api/payment/packages` | Công khai | Xem các gói đang mở bán | `getApiPaymentPackages` | `src/routes/payment.routes.js:14` → `src/controllers/payment.controller.js:522` |
| 69 | `POST /api/payment/create-payment-url` | JWT | Tạo giao dịch chờ thanh toán và URL VNPay | `postApiPaymentCreatePaymentUrl` | `src/routes/payment.routes.js:17` → `src/controllers/payment.controller.js:148` |
| 70 | `GET /api/payment/vnpay-return` | Chữ ký VNPay | Đối soát dữ liệu VNPay trả về trình duyệt | `getApiPaymentVnpayReturn` | `src/routes/payment.routes.js:20` → `src/controllers/payment.controller.js:247` |
| 71 | `GET /api/payment/vnpay-ipn` | Chữ ký VNPay | Ghi nhận thông báo thanh toán từ VNPay | `getApiPaymentVnpayIpn` | `src/routes/payment.routes.js:23` → `src/controllers/payment.controller.js:396` |
| 72 | `GET /api/payment/pro-status` | JWT | Đọc quyền Pro và xử lý gói hết hạn | `getApiPaymentProStatus` | `src/routes/payment.routes.js:26` → `src/controllers/payment.controller.js:480` |
| 73 | `GET /api/titles` | JWT | Tra cứu danh hiệu và mốc mở khóa | `getApiTitles` | `src/routes/title.routes.js:8` → `src/controllers/title.controller.js:110` |
| 74 | `POST /api/titles/equip` | JWT | Trang bị danh hiệu đã mở khóa | `postApiTitlesEquip` | `src/routes/title.routes.js:11` → `src/controllers/title.controller.js:228` |
| 75 | `PUT /api/titles/equip` | JWT | Trang bị danh hiệu đã mở khóa | `putApiTitlesEquip` | `src/routes/title.routes.js:11` → `src/controllers/title.controller.js:228` |
| 76 | `PATCH /api/titles/equip` | JWT | Trang bị danh hiệu đã mở khóa | `patchApiTitlesEquip` | `src/routes/title.routes.js:11` → `src/controllers/title.controller.js:228` |
| 77 | `POST /api/titles/equip/{titleId}` | JWT | Trang bị danh hiệu đã mở khóa | `postApiTitlesEquipTitleId` | `src/routes/title.routes.js:17` → `src/controllers/title.controller.js:228` |
| 78 | `PUT /api/titles/equip/{titleId}` | JWT | Trang bị danh hiệu đã mở khóa | `putApiTitlesEquipTitleId` | `src/routes/title.routes.js:17` → `src/controllers/title.controller.js:228` |
| 79 | `PATCH /api/titles/equip/{titleId}` | JWT | Trang bị danh hiệu đã mở khóa | `patchApiTitlesEquipTitleId` | `src/routes/title.routes.js:17` → `src/controllers/title.controller.js:228` |
| 80 | `POST /api/upload` | JWT | Tải tệp lên dịch vụ lưu trữ | `postApiUpload` | `src/routes/upload.routes.js:65` → `src/controllers/upload.controller.js:42` |
| 81 | `GET /api/upload/rooms/{roomCode}/files` | JWT | Liệt kê tài liệu của phòng | `getApiUploadRoomsRoomCodeFiles` | `src/routes/upload.routes.js:68` → `src/controllers/upload.controller.js:86` |
| 82 | `POST /api/upload/rooms/{roomCode}/files` | JWT | Đăng ký tài liệu đã tải trong phòng | `postApiUploadRoomsRoomCodeFiles` | `src/routes/upload.routes.js:71` → `src/controllers/upload.controller.js:207` |
| 83 | `DELETE /api/upload/rooms/{roomCode}/files/{fileId}` | JWT | Gỡ tài liệu khỏi phòng | `deleteApiUploadRoomsRoomCodeFilesFileId` | `src/routes/upload.routes.js:74` → `src/controllers/upload.controller.js:319` |
| 84 | `GET /api/admin/stats` | ADMIN | Xem tổng quan quản trị | `getApiAdminStats` | `src/routes/admin.routes.js:30` → `src/controllers/admin.controller.js:192` |
| 85 | `GET /api/admin/revenue-analytics` | ADMIN | Phân tích doanh thu theo thời gian và gói | `getApiAdminRevenueAnalytics` | `src/routes/admin.routes.js:31` → `src/controllers/admin.controller.js:273` |
| 86 | `GET /api/admin/transactions` | ADMIN | Tìm giao dịch | `getApiAdminTransactions` | `src/routes/admin.routes.js:32` → `src/controllers/admin.controller.js:416` |
| 87 | `GET /api/admin/rooms` | ADMIN | Theo dõi phòng đang hoạt động | `getApiAdminRooms` | `src/routes/admin.routes.js:35` → `src/controllers/admin.controller.js:1343` |
| 88 | `DELETE /api/admin/rooms/{roomCode}` | ADMIN | Đóng phòng theo quyền quản trị | `deleteApiAdminRoomsRoomCode` | `src/routes/admin.routes.js:36` → `src/controllers/admin.controller.js:1444` |
| 89 | `GET /api/admin/users` | ADMIN | Tìm và lọc tài khoản | `getApiAdminUsers` | `src/routes/admin.routes.js:39` → `src/controllers/admin.controller.js:522` |
| 90 | `PUT /api/admin/users/{id}` | ADMIN | Cập nhật thông tin và quyền người dùng | `putApiAdminUsersId` | `src/routes/admin.routes.js:40` → `src/controllers/admin.controller.js:745` |
| 91 | `PUT /api/admin/users/{id}/lock` | ADMIN | Khóa có thời hạn, khóa vô thời hạn hoặc mở khóa | `putApiAdminUsersIdLock` | `src/routes/admin.routes.js:41` → `src/controllers/admin.controller.js:906` |
| 92 | `POST /api/admin/users/{id}/restore` | ADMIN | Khôi phục tài khoản xóa mềm | `postApiAdminUsersIdRestore` | `src/routes/admin.routes.js:42` → `src/controllers/admin.controller.js:1141` |
| 93 | `DELETE /api/admin/users/{id}` | ADMIN | Thay đổi trạng thái hoặc xóa tài khoản | `deleteApiAdminUsersId` | `src/routes/admin.routes.js:43` → `src/controllers/admin.controller.js:999` |
| 94 | `POST /api/admin/gift-cards` | ADMIN | Tặng lượt rút, thẻ riêng hoặc trọn bộ thẻ | `postApiAdminGiftCards` | `src/routes/admin.routes.js:44` → `src/controllers/admin.controller.js:1659` |
| 95 | `GET /api/admin/services` | ADMIN | Tìm gói dịch vụ trong quản trị | `getApiAdminServices` | `src/routes/admin.routes.js:47` → `src/controllers/admin.controller.js:1179` |
| 96 | `POST /api/admin/services` | ADMIN | Tạo gói dịch vụ | `postApiAdminServices` | `src/routes/admin.routes.js:48` → `src/controllers/admin.controller.js:1212` |
| 97 | `PUT /api/admin/services/{id}` | ADMIN | Cập nhật gói dịch vụ | `putApiAdminServicesId` | `src/routes/admin.routes.js:49` → `src/controllers/admin.controller.js:1260` |
| 98 | `DELETE /api/admin/services/{id}` | ADMIN | Xóa gói dịch vụ | `deleteApiAdminServicesId` | `src/routes/admin.routes.js:50` → `src/controllers/admin.controller.js:1316` |
| 99 | `GET /api/admin/admins` | ADMIN | Xem danh sách quản trị viên | `getApiAdminAdmins` | `src/routes/admin.routes.js:53` → `src/controllers/admin.controller.js:1510` |
| 100 | `POST /api/admin/admins` | ADMIN | Tạo tài khoản quản trị | `postApiAdminAdmins` | `src/routes/admin.routes.js:54` → `src/controllers/admin.controller.js:1553` |
| 101 | `PUT /api/admin/admins/{id}/password` | ADMIN | Đặt mật khẩu mới cho quản trị viên | `putApiAdminAdminsIdPassword` | `src/routes/admin.routes.js:55` → `src/controllers/admin.controller.js:1612` |
| 102 | `GET /api/notifications/download-transcript/{fileName}` | JWT | Tải bản chép lời dưới dạng văn bản | `getApiNotificationsDownloadTranscriptFileName` | `src/routes/notification.routes.js:20` → `src/controllers/notification.controller.js:260` |
| 103 | `GET /api/notifications` | JWT | Đọc danh sách thông báo cá nhân | `getApiNotifications` | `src/routes/notification.routes.js:23` → `src/controllers/notification.controller.js:27` |
| 104 | `PATCH /api/notifications/read-all` | JWT | Đánh dấu tất cả thông báo đã đọc | `patchApiNotificationsReadAll` | `src/routes/notification.routes.js:26` → `src/controllers/notification.controller.js:178` |
| 105 | `PATCH /api/notifications/{id}/read` | JWT | Đánh dấu một thông báo đã đọc | `patchApiNotificationsIdRead` | `src/routes/notification.routes.js:29` → `src/controllers/notification.controller.js:136` |
| 106 | `DELETE /api/notifications/sender/{senderId}` | JWT | Xóa thông báo tin nhắn theo người gửi | `deleteApiNotificationsSenderSenderId` | `src/routes/notification.routes.js:32` → `src/controllers/notification.controller.js:430` |
| 107 | `DELETE /api/notifications/{id}` | JWT | Xóa một thông báo của người gọi | `deleteApiNotificationsId` | `src/routes/notification.routes.js:35` → `src/controllers/notification.controller.js:201` |
| 108 | `POST /api/notifications/streak-check` | JWT | Kiểm tra nhắc nhở duy trì chuỗi học tập | `postApiNotificationsStreakCheck` | `src/routes/notification.routes.js:38` → `src/controllers/notification.controller.js:312` |
| 109 | `POST /api/notifications/room-invite` | JWT | Mời bạn tham gia phòng | `postApiNotificationsRoomInvite` | `src/routes/notification.routes.js:41` → `src/controllers/notification.controller.js:333` |
| 110 | `GET /api/cards/my-cards` | JWT | Xem kho thẻ và lượt rút còn lại | `getApiCardsMyCards` | `src/routes/card.routes.js:13` → `src/controllers/card.controller.js:11` |
| 111 | `GET /api/cards/inventory` | JWT | Xem kho thẻ và lượt rút còn lại | `getApiCardsInventory` | `src/routes/card.routes.js:14` → `src/controllers/card.controller.js:11` |
| 112 | `POST /api/cards/draw` | JWT | Tiêu một lượt để rút một thẻ | `postApiCardsDraw` | `src/routes/card.routes.js:15` → `src/controllers/card.controller.js:58` |
| 113 | `POST /api/cards/exchange-vip` | JWT | Đổi bộ bảy thẻ lấy quyền VIP | `postApiCardsExchangeVip` | `src/routes/card.routes.js:16` → `src/controllers/card.controller.js:160` |
| 114 | `POST /api/ai/tutor` | Pro hoặc ADMIN | Gửi câu hỏi cho trợ lý học tập | `postApiAiTutor` | `src/routes/aiTutor.routes.js:18` → `src/controllers/aiTutor.controller.js:13` |
| 115 | `POST /api/ai/transcribe-audio` | Pro hoặc ADMIN | Chuyển âm thanh sang văn bản | `postApiAiTranscribeAudio` | `src/routes/aiTutor.routes.js:21` → `src/controllers/aiTutor.controller.js:56` |
| 116 | `POST /api/ai/summarize-transcript` | Pro hoặc ADMIN | Tóm tắt bản chép lời | `postApiAiSummarizeTranscript` | `src/routes/aiTutor.routes.js:24` → `src/controllers/aiTutor.controller.js:106` |
| 117 | `POST /api/user/equip-title` | JWT | Trang bị danh hiệu đã mở khóa | `postApiUserEquipTitle` | `src/routes/index.js:30` → `src/controllers/title.controller.js:228` |
| 118 | `PUT /api/user/equip-title` | JWT | Trang bị danh hiệu đã mở khóa | `putApiUserEquipTitle` | `src/routes/index.js:30` → `src/controllers/title.controller.js:228` |
| 119 | `PATCH /api/user/equip-title` | JWT | Trang bị danh hiệu đã mở khóa | `patchApiUserEquipTitle` | `src/routes/index.js:30` → `src/controllers/title.controller.js:228` |
| 120 | `POST /api/badges/equip` | JWT | Trang bị danh hiệu đã mở khóa | `postApiBadgesEquip` | `src/routes/index.js:35` → `src/controllers/title.controller.js:228` |
| 121 | `PUT /api/badges/equip` | JWT | Trang bị danh hiệu đã mở khóa | `putApiBadgesEquip` | `src/routes/index.js:35` → `src/controllers/title.controller.js:228` |
| 122 | `PATCH /api/badges/equip` | JWT | Trang bị danh hiệu đã mở khóa | `patchApiBadgesEquip` | `src/routes/index.js:35` → `src/controllers/title.controller.js:228` |
