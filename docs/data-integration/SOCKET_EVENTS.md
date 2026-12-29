# Giao tiếp Socket.IO · 9e27edb

## Cách đọc

Máy chủ đăng ký 78 tên lắng nghe, gồm connection và disconnect của Socket.IO. Có 122 tên phát trực tiếp ở 340 vị trí trong mã máy chủ. Hai tập tên có thể giao nhau. Số liệu tính từ lệnh on và emit có tên chuỗi cố định trong backend/src, loại listener giám sát MongoDB. Chưa đo lưu lượng hay xác nhận các event đã đến thiết bị.

## Kênh và danh tính

Trong backend/src/sockets/index.js:1277–1314, handshake có thể nhận JWT. Nếu cung cấp token, middleware đối chiếu chữ ký, trạng thái và phiên bản. Nếu chưa cung cấp, kết nối có thể tồn tại dưới dạng ẩn danh. Đọc verifySocketAuth và handler cụ thể trước khi kết luận về quyền thao tác.

| Kênh | Cách gia nhập | Phạm vi |
|---|---|---|
| user:{id} | Dòng 1365, 1412, 1487 | Các kết nối đã gắn cùng tài khoản |
| conversation:{id} | Dòng 1642–1648 | Người tham gia hội thoại đã đăng ký kênh |
| Mã phòng chuẩn hóa | Dòng 2273 | Socket đã tham gia phòng học |
| waiting:{code} | Dòng 2646 | Người chờ xét duyệt |

## Máy khách → máy chủ

Gộp các tên trỏ tới cùng hàm. Các trường liệt kê là tên được đọc, có thể tùy chọn, thay thế nhau hoặc lấy từ socket. ACK đánh dấu tham số callback xuất hiện trong chữ ký, không bảo đảm mọi nhánh gọi lại. Cột điều kiện trích tên phép kiểm tra và trạng thái trong handler, không phải danh sách quyền bắt buộc đồng thời. Dòng thuộc sockets/index.js trừ khi ghi WB (sockets/whiteboard.socket.js).

| Sự kiện và dòng đăng ký | Trường đọc | ACK | Xử lý | Điều kiện, trạng thái liên quan | Dòng hàm |
|---|---|---|---|---|---|
| `connection` L1341 | `socket` | — | Socket.IO kích hoạt sau handshake. Socket chưa gắn danh tính vẫn có thể kết nối. | `handshake`, `verifyChessRoomAccess` | 1341 |
| `user:authenticate` L1473 | `userId`, `token` | — | verifySocketAuth xác định người dùng. Không dùng riêng userId do máy khách khai báo. | `verifySocketAuth`, `socket.authUserId` | 1473 |
| `accept_friend_request` L1528 | `senderId`, `fromUserId` | Có | Kiểm tra yêu cầu kết bạn trước khi cập nhật quan hệ. | `verifySocketAuth` | 1528 |
| `conversation:join` L1642 | `conversationId` | — | Chỉ vào kênh khi Conversation.exists khớp tài khoản và ID hội thoại. | `verifySocketAuth` | 1642 |
| `conversation:leave` L1655 | `conversationId` | — | Rời kênh của hội thoại. Thao tác này không xóa lịch sử tin nhắn. | — | 1655 |
| `react_message` L1665 | `messageId`, `conversationId`, `emoji` | Có | Đối chiếu thành viên và tin nhắn trước khi ghi biểu cảm. | `verifySocketAuth`, `isParticipant` | 1665 |
| `message:react` L1747 | `messageId`, `conversationId`, `emoji` | Có | Chuyển dữ liệu và callback cho listener react_message. | — | 1747 |
| `send_message` L1755 | `conversationId`, `type`, `audioUrl`, `duration`, `text`, `content`, `receiverId` | Có | Xử lý tin nhắn hội thoại qua socket. Tách biệt với chat trong phòng học. | `verifySocketAuth`, `isBanned` | 1755 |
| `join-room` L1908 | `roomCode`, `token`, `tabId`, `allowMultiDevice`, `user` | Có | Kiểm tra phiên, khóa, cấm, phê duyệt và sức chứa. Có dạng cũ truyền mã phòng riêng. | `verifySocketAuth`, `socket.authUserId`, `isHost`, `isBanned`, `bannedUsers`, `isLocked`, `approvedUsers`, `maxMembers` | 1908 |
| `room:request-members-sync` L2531 | `roomCode` | — | Yêu cầu đồng bộ lại danh sách, có giới hạn tần suất trên socket. | `verifySocketAuth`, `isAuthorizedForRoom`, `isLocked` | 2531 |
| `room:request-join` L2571 | `roomCode`, `roomId`, `token`, `user` | Có | Phòng mở, chủ phòng hoặc người đã duyệt có thể nhận kết quả ngay. Trường hợp chờ vào kênh waiting. | `verifySocketAuth`, `isHost`, `isBanned`, `bannedUsers`, `isLocked`, `approvedUsers` | 2571 |
| `room:handle-join-request` L2705 | `roomCode`, `targetUserId`, `action` | Có | Đối chiếu hostId. APPROVE và REJECT dùng targetUserId. APPROVE_ALL xử lý cả danh sách. | `verifySocketAuth`, `approvedUsers`, `hostId` | 2705 |
| `room:cancel-join-request` L2812 | `roomCode` | — | Rút yêu cầu của danh tính đã xác thực, rời kênh chờ. | `verifySocketAuth` | 2812 |
| `room:toggle-title-visibility` L2842 | `roomCode`, `isVisible` | — | Thay đổi hiển thị danh hiệu trong phòng. | `verifySocketAuth`, `isAuthorizedForRoom` | 2842 |
| `room:toggle-hand` L2862 | `roomId`, `roomCode`, `isHandRaised` | — | Đồng bộ trạng thái giơ tay. | `verifySocketAuth`, `isAuthorizedForRoom` | 2862 |
| `room:send-reaction` L2910 | `roomId`, `roomCode`, `emoji` | — | Gửi biểu cảm tức thời, kiểm tra khoảng cách giữa hai lần gửi. | `verifySocketAuth`, `isAuthorizedForRoom` | 2910 |
| `chat:send-message` L2938 | `roomCode`, `text`, `audioUrl`, `duration`, `file`, `fileUrl`, `fileName`, `fileType`, `fileSize`, `type`, `replyTo` | — | Gửi tin nhắn trong phòng. Kiểm tra nội dung tùy dạng văn bản, thoại hoặc tệp. | `verifySocketAuth`, `isAuthorizedForRoom` | 2938 |
| `chat:recall-message` L3099 | `roomCode`, `conversationId`, `messageId` | Có | Thu hồi nội dung và cập nhật các tham chiếu liên quan, gồm mục ghim nếu có. | `verifySocketAuth`, `isAuthorizedForRoom`, `isHost` | 3099 |
| `room:transcript-segment` L3524 | `roomCode`, `text`, `id` | — | Nhận đoạn chép lời. Phân biệt với đoạn tạm thời. | `verifySocketAuth`, `isAuthorizedForRoom` | 3524 |
| `room:transcript-interim` L3572 | `roomCode`, `text` | — | Chuyển tiếp phần nhận dạng tạm thời. | `verifySocketAuth`, `isAuthorizedForRoom` | 3572 |
| `room:speech-audio-chunk` L3600 | `roomCode`, `audioBase64`, `mimeType`, `id` | — | Chuyển đoạn âm thanh phục vụ nhận dạng lời nói. | `verifySocketAuth`, `isAuthorizedForRoom` | 3600 |
| `room:transcription-toggle` L3662 | `roomCode`, `isEnabled` | — | Cập nhật trạng thái chép lời. | `verifySocketAuth`, `isAuthorizedForRoom` | 3662 |
| `room:transcript-sync` L3692 | `roomCode`, `fullHistory` | — | Đồng bộ lịch sử chép lời theo phòng. | `verifySocketAuth`, `isAuthorizedForRoom` | 3692 |
| `pomodoro:start` L3728 | `roomCode` | — | Bắt đầu hoặc tiếp tục bộ đếm của phòng. Đổi thời lượng qua set-duration. | `verifySocketAuth`, `isAuthorizedForRoom` | 3728 |
| `pomodoro:pause` L3738 | `roomCode` | — | Tạm dừng bộ đếm chung. | `verifySocketAuth`, `isAuthorizedForRoom` | 3738 |
| `pomodoro:reset` L3748 | `roomCode` | — | Đặt lại bộ đếm chung. | `verifySocketAuth`, `isAuthorizedForRoom` | 3748 |
| `pomodoro:set-duration` L3759 | `roomCode`, `minutes` | — | Nhận thời lượng theo phút. | `verifySocketAuth`, `isAuthorizedForRoom` | 3759 |
| `room:kick-member` L3775 | `roomCode`, `targetUserId`, `reason`, `token` | Có | Yêu cầu đưa một thành viên ra khỏi phòng. | `verifySocketAuth` | 3775 |
| `room:ban-member` L3892 | `roomCode`, `targetUserId`, `reason`, `token` | Có | Cấm người được chọn, có cập nhật bannedUsers. | `verifySocketAuth`, `bannedUsers` | 3892 |
| `room:toggle-lock` L4012 | `roomCode`, `isLocked`, `token` | Có | Đổi trạng thái khóa tham gia. | `verifySocketAuth`, `isLocked` | 4012 |
| `room:force-mute-user` L4069 | `roomCode`, `targetUserId`, `token` | Có | Yêu cầu tắt mic của thành viên được chỉ định. | `verifySocketAuth` | 4069 |
| `room:force-mute-all` L4103 | `roomCode`, `token` | Có | Yêu cầu tắt mic trong phòng. | `verifySocketAuth` | 4103 |
| `room:transfer-host` L4146 | `roomCode`, `newHostId`, `token` | Có | Chuyển quyền chủ phòng cho thành viên đích. | `verifySocketAuth`, `isLocked` | 4146 |
| `room:update-focus-status` L4240 | `roomCode`, `status` | — | Thay đổi trạng thái tập trung. | `verifySocketAuth`, `isAuthorizedForRoom` | 4240 |
| `chat:pin-item` L4273 | `roomCode`, `item` | Có | Ghim mục có item.id trong phòng. | `verifySocketAuth`, `isAuthorizedForRoom` | 4273 |
| `chat:unpin-item` L4328 | `roomCode` | Có | Bỏ ghim mục hiện tại. | `verifySocketAuth`, `isAuthorizedForRoom` | 4328 |
| `chat:create-poll` L4452<br>`create_poll` L4453 | `roomCode`, `question`, `options`, `allowMultiple`, `allowAddOptions` | Có | Khởi tạo câu hỏi và tùy chọn trong trạng thái phòng. | `verifySocketAuth`, `isAuthorizedForRoom` | 4353 |
| `poll:vote` L4544<br>`submit_vote` L4545 | `roomCode`, `pollId`, `optionIndex` | Có | Ghi lựa chọn theo chỉ số phương án của cuộc bình chọn. | `verifySocketAuth`, `isAuthorizedForRoom` | 4460 |
| `poll:lock` L4612<br>`lock_poll` L4613 | `roomCode`, `pollId` | Có | Đối chiếu người tạo hoặc chủ phòng trước khi khóa. | `verifySocketAuth`, `isAuthorizedForRoom` | 4552 |
| `poll:add-option` L4685<br>`add_poll_option` L4686 | `roomCode`, `pollId`, `optionText` | Có | Kiểm tra trạng thái và quyền thêm phương án. | `verifySocketAuth`, `isAuthorizedForRoom` | 4620 |
| `chat:recall-poll` L4864<br>`recall_poll` L4865<br>`poll:recall` L4866 | `roomCode`, `pollId`, `id`, `messageId` | Có | Thu hồi bình chọn cùng tin liên quan. | `verifySocketAuth`, `isAuthorizedForRoom`, `isHost` | 4693 |
| `room:study-heartbeat` L4869 | — | — | Dùng phòng của socket để ghi nhận hoạt động. | `verifySocketAuth`, `isAuthorizedForRoom` | 4869 |
| `leave-room` L5502<br>`leave_room` L5503<br>`room:leave` L5504 | `roomCode`, `roomId`, `token`, `terminate`, `action` | Có | Rời phòng, xử lý riêng chủ phòng và thiết bị khác. | `verifySocketAuth`, `isAuthorizedForRoom`, `isHost` | 4885 |
| `room:confirm-switch-device` L5505 | `token`, `roomId`, `roomCode` | Có | Xác nhận chuyển phiên sang thiết bị hiện tại. | `verifySocketAuth` | 5309 |
| `room:confirm-join-multi-device` L5506 | `token`, `roomId`, `roomCode` | Có | Xác nhận tham gia bằng nhiều thiết bị. | `verifySocketAuth` | 5392 |
| `room:client-refreshing` L5507 | `roomCode`, `tabId` | — | Đánh dấu tab đang tải lại để xử lý mất kết nối. | `socket.authUserId` | 5507 |
| `terminate_room` L5520<br>`room:terminate` L5521 | `token`, `roomCode`, `roomId` | Có | Kết thúc phòng theo quyền chủ phòng. | `verifySocketAuth`, `isHost` | 5440 |
| `room:stay-alone` L5522<br>`room:reset-alone-timer` L5523 | `roomCode` | — | Xử lý xác nhận tiếp tục ở lại một mình. | `verifySocketAuth`, `isAuthorizedForRoom` | 5491 |
| `chess_player_ready` L5976<br>`chess:player_ready` L5977<br>`chess:start_game` L5978<br>`chess_start` L5979 | `roomCode` | — | Ghi nhận người sẵn sàng. Tên start cũng đi qua bước này. | `verifyChessRoomAccess` | 5720 |
| `chess:get_state` L5980<br>`chess_state` L5981 | `roomCode` | Có | Trả trạng thái qua callback nếu có, nếu không thì phát sự kiện đồng bộ. | `verifyChessRoomAccess` | 5961 |
| `chess_move` L5982<br>`chess:move` L5983 | `roomCode`, `move`, `fen`, `isGameOver`, `result`, `winner`, `reason`, `message` | — | Tiếp nhận nước đi trong ngữ cảnh ván đang chơi. | `gameStatus`, `verifyChessRoomAccess` | 5756 |
| `chess_game_over` L5984<br>`chess:game_over` L5985 | `roomCode`, `result`, `winner`, `reason`, `message` | — | Xử lý kết quả ván cờ. | `gameStatus`, `verifyChessRoomAccess` | 5865 |
| `chess:resign` L5986<br>`chess_resign` L5987 | `roomCode` | — | Xử lý đầu hàng. | `gameStatus`, `verifyChessRoomAccess` | 5919 |
| `disconnect` L5993 | `reason` | — | Socket.IO cung cấp lý do ngắt. Xử lý người rời và trạng thái của chủ phòng. | `socket.authUserId`, `isHost` | 5993 |
| `draw-line` L170 | `roomCode`, `prevPoint`, `currentPoint`, `color`, `width`, `isEraser`, `strokeId` | — | Lọc dữ liệu nét vẽ trước khi lưu trong bộ nhớ và chuyển cho người khác. | `isAuthorizedForRoom` | WB 170 |
| `whiteboard:undo` L193 | `roomCode`, `strokeId` | Có | Hoàn tác nét và phát lại trạng thái bảng. | `isAuthorizedForRoom` | WB 193 |
| `board:add-image` L240 | `roomCode`, `id`, `dataUrl`, `x`, `y`, `width`, `height` | — | Kiểm tra kích thước và dữ liệu ảnh raster trước khi phát. | `isAuthorizedForRoom` | WB 240 |
| `board:update-image` L277 | `roomCode`, `id`, `x`, `y`, `width`, `height` | — | Cập nhật vị trí hoặc kích thước theo ID ảnh. | `isAuthorizedForRoom` | WB 277 |
| `board:delete-image` L312 | `roomCode`, `id` | — | Gỡ ảnh theo ID. | `isAuthorizedForRoom` | WB 312 |
| `clear-board` L330 | `roomCode` | — | Xóa trạng thái bảng của phòng. | `isAuthorizedForRoom` | WB 330 |
| `whiteboard:get-state` L344 | `roomCode` | Có | Yêu cầu dữ liệu bảng hiện tại. | `isAuthorizedForRoom` | WB 344 |

## Máy chủ → máy khách

Mỗi dòng dưới đây là một điểm phát. Đích nhận ghi theo biểu thức của mã, trong đó io là phát toàn bộ, io.to chọn kênh hoặc socket, socket.to loại chính bên gửi. Tên biến ở cột dữ liệu chỉ đối tượng chuyển tiếp khi chưa suy ra được các khóa. Dấu … biểu thị có phần trải từ đối tượng khác. Đường dẫn tính từ backend/src/.

### `account:banned`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `s` | `banPayload { userId, name, reason, bannedAt }` | `controllers/admin.controller.js:723` |
| `io.to(user:${uidStr})` | `banPayload { userId, name, reason, bannedAt }` | `controllers/admin.controller.js:728` |
| `s` | `legacyBanPayload` | `utils/sessionRevocation.js:90` |
| `io.to(user:${uidStr})` | `legacyBanPayload` | `utils/sessionRevocation.js:103` |

### `account_banned`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `s` | `banPayload { userId, name, reason, bannedAt }` | `controllers/admin.controller.js:722` |
| `io.to(user:${uidStr})` | `banPayload { userId, name, reason, bannedAt }` | `controllers/admin.controller.js:727` |
| `s` | `legacyBanPayload` | `utils/sessionRevocation.js:89` |
| `io.to(user:${uidStr})` | `legacyBanPayload` | `utils/sessionRevocation.js:102` |

### `board:add-image`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket.to(roomCode)` | `cleanImage` | `sockets/whiteboard.socket.js:270` |

### `board:delete-image`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket.to(roomCode)` | `{ id }` | `sockets/whiteboard.socket.js:323` |

### `board:sync-images`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket` | `images` | `sockets/index.js:2464` |
| `socket` | `images` | `sockets/whiteboard.socket.js:357` |

### `board:update-image`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket.to(roomCode)` | `updatePayload { id, roomCode }` | `sockets/whiteboard.socket.js:305` |

### `card:reward-available`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${user._id})` | `{ cardDraws, message }` | `controllers/admin.controller.js:1739` |
| `activeIo.to(user:${user._id})` | `{ cardDraws, message }` | `sockets/index.js:573` |

### `card:updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${user._id})` | `{ cardDraws, cardInventory }` | `controllers/admin.controller.js:1735` |
| `io.to(user:${userId})` | `{ cardDraws, cardInventory, lastDrawnCardId }` | `controllers/card.controller.js:122` |
| `io.to(user:${updatedUser._id})` | `vipUpdatePayload { cardDraws, cardInventory, isPro, isVip, proExpiresAt, vipExpiresAt }` | `controllers/card.controller.js:273` |
| `activeIo.to(user:${user._id})` | `{ cardDraws, dailyStudyMinutes }` | `sockets/index.js:577` |

### `chat:conversation-created`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${pId})` | `populated` | `controllers/message.controller.js:259` |
| `io.to(user:${pId})` | `conversation` | `controllers/message.controller.js:369` |

### `chat:conversation-deleted`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${currentUserId})` | `{ conversationId }` | `controllers/message.controller.js:1109` |

### `chat:conversation-read`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${uIdStr})` | `{ conversationId, userId }` | `controllers/message.controller.js:448` |
| `io.to(user:${currentUserId})` | `{ conversationId, userId }` | `controllers/message.controller.js:507` |

### `chat:conversation-updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${uidStr})` | `convUpdatePayload { conversationId, lastMessage, unreadCount, message }` | `controllers/message.controller.js:688` |
| `io.to(user:${uidStr})` | `convUpdatePayload` | `controllers/message.controller.js:902` |
| `io.to(user:${uidStr})` | `{ conversationId, lastMessage, unreadCount, message }` | `sockets/index.js:1880` |
| `io.to(user:${uidStr})` | `convUpdatePayload { conversationId, lastMessage, isRecalled }` | `sockets/index.js:3269` |

### `chat:item-pinned`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `{ pinnedItem, roomCode }` | `sockets/index.js:4302` |

### `chat:item-unpinned`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `{ roomCode, messageId }` | `sockets/index.js:3433` |
| `io.to(roomCode)` | `{ roomCode }` | `sockets/index.js:4340` |
| `io.to(roomCode)` | `{ roomCode, messageId }` | `sockets/index.js:4801` |

### `chat:message`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(conversation:${convIdStr})` | `populatedMessage` | `controllers/message.controller.js:669` |
| `io.to(user:${uidStr})` | `populatedMessage` | `controllers/message.controller.js:680` |
| `io.to(conversation:${convId})` | `populatedMsg` | `sockets/index.js:1872` |

### `chat:message-reaction-updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(conversation:${message.conversationId})` | `payload` | `controllers/message.controller.js:1011` |
| `io.to(user:${pId})` | `payload` | `controllers/message.controller.js:1024` |
| `io.to(conversation:${targetConvId})` | `reactionPayload { messageId, conversationId, reactions, userId, emoji }` | `sockets/index.js:1730` |
| `io.to(user:${pId})` | `reactionPayload { messageId, conversationId, reactions, userId, emoji }` | `sockets/index.js:1736` |

### `chat:message-recalled`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(targetRoom)` | `payload { messageId, conversationId, isRevoked, isRecalled, revokedAt, recalledAt, recalledBy, isLatestMessage, lastMessage, message }` | `controllers/message.controller.js:890` |
| `io.to(user:${uidStr})` | `payload { messageId, conversationId, isRevoked, isRecalled, revokedAt, recalledAt, recalledBy, isLatestMessage, lastMessage, message }` | `controllers/message.controller.js:899` |
| `io.to(targetRoom)` | `payload { messageId, conversationId, isRevoked, isRecalled, revokedAt, recalledAt, recalledBy, isLatestMessage, lastMessage, message }` | `sockets/index.js:3257` |
| `io.to(user:${uidStr})` | `payload { messageId, conversationId, isRevoked, isRecalled, revokedAt, recalledAt, recalledBy, isLatestMessage, lastMessage, message }` | `sockets/index.js:3266` |
| `io.to(roomCode)` | `recallPayload { roomCode, messageId, pollId, recalledBy, recalledAt, fileUrl, isPoll, isRecalled, isRevoked, unpinned }` | `sockets/index.js:3469` |
| `io.to(roomCode)` | `broadcastPayload { roomCode, pollId, messageId, recalledBy, recalledAt, isPoll, isRecalled, isRevoked }` | `sockets/index.js:4834` |
| `io.to(normalizedCode)` | `{ roomCode, messageId, recalledAt, recalledBy }` | `sockets/index.js:6317` |

### `chat:message-revoked`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(targetRoom)` | `payload { messageId, conversationId, isRevoked, isRecalled, revokedAt, recalledAt, recalledBy, isLatestMessage, lastMessage, message }` | `controllers/message.controller.js:889` |
| `io.to(user:${uidStr})` | `payload { messageId, conversationId, isRevoked, isRecalled, revokedAt, recalledAt, recalledBy, isLatestMessage, lastMessage, message }` | `controllers/message.controller.js:898` |
| `io.to(targetRoom)` | `payload { messageId, conversationId, isRevoked, isRecalled, revokedAt, recalledAt, recalledBy, isLatestMessage, lastMessage, message }` | `sockets/index.js:3256` |
| `io.to(user:${uidStr})` | `payload { messageId, conversationId, isRevoked, isRecalled, revokedAt, recalledAt, recalledBy, isLatestMessage, lastMessage, message }` | `sockets/index.js:3265` |
| `io.to(roomCode)` | `recallPayload { roomCode, messageId, pollId, recalledBy, recalledAt, fileUrl, isPoll, isRecalled, isRevoked, unpinned }` | `sockets/index.js:3470` |
| `io.to(roomCode)` | `broadcastPayload { roomCode, pollId, messageId, recalledBy, recalledAt, isPoll, isRecalled, isRevoked }` | `sockets/index.js:4835` |

### `chat:new-message`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `sysMsg { id, text, sender, time, system }` | `sockets/index.js:1108` |
| `io.to(roomCode)` | `newMsg` | `sockets/index.js:3014` |
| `io.to(roomCode)` | `sysMsg` | `sockets/index.js:3833` |
| `io.to(roomCode)` | `sysMsg` | `sockets/index.js:3953` |
| `io.to(roomCode)` | `sysMsg` | `sockets/index.js:4054` |
| `io.to(roomCode)` | `sysMsg` | `sockets/index.js:4132` |
| `io.to(roomCode)` | `sysMsg` | `sockets/index.js:4200` |
| `io.to(roomCode)` | `sysMsg` | `sockets/index.js:4314` |
| `io.to(roomCode)` | `pollMsg { id, type, poll, text, author, sender, time, system, createdAt }` | `sockets/index.js:4427` |

### `chat:sync-messages`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket` | `roomState.messages` | `sockets/index.js:2442` |
| `socket` | `roomState.messages &#124;&#124; []` | `sockets/index.js:2559` |

### `chess:closing_countdown`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `ioInstance.to(code)` | `{ closingSeconds }` | `sockets/index.js:1194` |
| `ioInstance.to(code)` | `{ closingSeconds }` | `sockets/index.js:1200` |

### `chess:game_over`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `ioInstance.to(code)` | `gameOverData { winner, reason, message, result, chessState }` | `sockets/index.js:1265` |
| `io.to(code)` | `gameOverData` | `sockets/index.js:5708` |
| `io.to(code)` | `gameOverData` | `sockets/index.js:5816` |
| `io.to(code)` | `gameOverData` | `sockets/index.js:5855` |
| `io.to(code)` | `gameOverData` | `sockets/index.js:5910` |
| `io.to(code)` | `gameOverData` | `sockets/index.js:5952` |

### `chess:game_started`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `cleanState` | `sockets/index.js:5681` |

### `chess:move`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `movePayload { move, fen, history }` | `sockets/index.js:5825` |

### `chess:ready_update`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(normalizedCode)` | `readyData { readyPlayers, readyUserIds, chessState }` | `sockets/index.js:5018` |
| `io.to(code)` | `{ readyPlayers }` | `sockets/index.js:5684` |
| `io.to(code)` | `readyData` | `sockets/index.js:5741` |
| `io.to(roomCode.trim().toUpperCase())` | `readyData` | `sockets/index.js:6035` |

### `chess:roll_start`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `rollPayload { whiteUserId, blackUserId, whitePlayerName, blackPlayerName }` | `sockets/index.js:5660` |

### `chess:state_update`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `cleanState` | `sockets/index.js:5678` |
| `io.to(code)` | `readyData.chessState` | `sockets/index.js:5743` |
| `socket` | `cleanState` | `sockets/index.js:5970` |

### `chess:timer_tick`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `{ remainingSeconds }` | `sockets/index.js:5691` |
| `io.to(code)` | `{ remainingSeconds }` | `sockets/index.js:5799` |

### `chess_closing_countdown`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `ioInstance.to(code)` | `{ closingSeconds }` | `sockets/index.js:1195` |
| `ioInstance.to(code)` | `{ closingSeconds }` | `sockets/index.js:1201` |

### `chess_game_over`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `ioInstance.to(code)` | `gameOverData { winner, reason, message, result, chessState }` | `sockets/index.js:1266` |
| `io.to(code)` | `gameOverData` | `sockets/index.js:5709` |
| `io.to(code)` | `gameOverData` | `sockets/index.js:5817` |
| `io.to(code)` | `gameOverData` | `sockets/index.js:5856` |
| `io.to(code)` | `gameOverData` | `sockets/index.js:5911` |
| `io.to(code)` | `gameOverData` | `sockets/index.js:5953` |

### `chess_game_started`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `cleanState` | `sockets/index.js:5683` |

### `chess_move`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `movePayload { move, fen, history }` | `sockets/index.js:5824` |

### `chess_ready_update`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(normalizedCode)` | `readyData { readyPlayers, readyUserIds, chessState }` | `sockets/index.js:5019` |
| `io.to(code)` | `{ readyPlayers }` | `sockets/index.js:5685` |
| `io.to(code)` | `readyData` | `sockets/index.js:5742` |
| `io.to(roomCode.trim().toUpperCase())` | `readyData` | `sockets/index.js:6036` |

### `chess_roll_start`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `rollPayload { whiteUserId, blackUserId, whitePlayerName, blackPlayerName }` | `sockets/index.js:5659` |

### `chess_started`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `cleanState` | `sockets/index.js:5682` |

### `chess_state`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `cleanState` | `sockets/index.js:5679` |
| `io.to(code)` | `readyData.chessState` | `sockets/index.js:5744` |
| `socket` | `cleanState` | `sockets/index.js:5971` |

### `chess_timer_tick`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `{ remainingSeconds }` | `sockets/index.js:5692` |
| `io.to(code)` | `{ remainingSeconds }` | `sockets/index.js:5800` |

### `clear-board`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket.to(roomCode)` | `Không đối số` | `sockets/whiteboard.socket.js:338` |

### `conversation:deleted`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${currentUserId})` | `{ conversationId }` | `controllers/message.controller.js:1110` |

### `conversation:new`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${pId})` | `populated` | `controllers/message.controller.js:260` |
| `io.to(user:${pId})` | `conversation` | `controllers/message.controller.js:370` |

### `conversation:updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${uidStr})` | `convUpdatePayload { conversationId, lastMessage, unreadCount, message }` | `controllers/message.controller.js:689` |
| `io.to(user:${uidStr})` | `convUpdatePayload` | `controllers/message.controller.js:903` |
| `io.to(user:${uidStr})` | `convUpdatePayload { conversationId, lastMessage, isRecalled }` | `sockets/index.js:3270` |

### `dashboard:room-created`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io` | `{ room }` | `controllers/room.controller.js:225` |

### `dashboard:room-deleted`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io` | `{ roomCode }` | `controllers/admin.controller.js:1486` |
| `io` | `{ roomCode }` | `controllers/room.controller.js:884` |
| `io` | `{ roomCode }` | `controllers/room.controller.js:976` |
| `io` | `{ roomCode }` | `sockets/index.js:1038` |
| `io.to(hostTarget)` | `{ roomCode }` | `sockets/index.js:1055` |

### `dashboard:room-updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io` | `{ roomCode }` | `controllers/room.controller.js:1110` |
| `io` | `{ roomCode }` | `sockets/index.js:844` |
| `io.to(user:${resolvedHostId})` | `{ roomCode }` | `sockets/index.js:847` |
| `io` | `{ roomCode }` | `sockets/index.js:2345` |
| `io.to(user:${roomHostStr})` | `{ roomCode }` | `sockets/index.js:2348` |
| `io` | `{ roomCode, isLocked }` | `sockets/index.js:4040` |
| `io` | `{ roomCode }` | `sockets/index.js:5172` |
| `io.to(user:${String(userId)})` | `{ roomCode }` | `sockets/index.js:5175` |

### `draw-line`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket.to(roomCode)` | `cleanStroke` | `sockets/whiteboard.socket.js:186` |

### `error`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket` | `string` | `sockets/index.js:1936` |
| `socket` | `string` | `sockets/index.js:1951` |

### `friend:accepted`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${recipient._id})` | `{ friend, friendId }` | `controllers/friend.controller.js:144` |
| `io.to(user:${fromUserId})` | `payloadForA { friend, friendId, isFriend }` | `controllers/friend.controller.js:395` |
| `io.to(user:${currentUserId})` | `payloadForB { friend, friendId, isFriend, silent }` | `controllers/friend.controller.js:413` |
| `io.to(user:${fromUserId})` | `{ friend, friendId }` | `sockets/index.js:1617` |

### `friend:removed`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${friendId})` | `payloadToFriend { friendId, userId, isFriend }` | `controllers/friend.controller.js:578` |
| `io.to(user:${currentUserId})` | `payloadToCurrent { friendId, userId, isFriend }` | `controllers/friend.controller.js:584` |

### `friend:request-received`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${recipient._id})` | `payload { _id, id, dedupKey, type, senderId, senderName, senderAvatar, title, message, status, createdAt, from }` | `controllers/friend.controller.js:221` |

### `friend:status-change`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io` | `{ userId, isOnline, lastSeen }` | `controllers/admin.controller.js:731` |
| `io.to(user:${friend._id})` | `{ userId, isOnline, lastSeen }` | `sockets/index.js:1512` |
| `io.to(user:${friend._id})` | `{ userId, isOnline, lastSeen }` | `sockets/index.js:6264` |

### `friend:status-updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${fromUserId})` | `payloadForA { friend, friendId, isFriend }` | `controllers/friend.controller.js:398` |
| `io.to(user:${currentUserId})` | `payloadForB { friend, friendId, isFriend, silent }` | `controllers/friend.controller.js:412` |
| `io.to(user:${friendId})` | `payloadToFriend { friendId, userId, isFriend }` | `controllers/friend.controller.js:580` |
| `io.to(user:${currentUserId})` | `payloadToCurrent { friendId, userId, isFriend }` | `controllers/friend.controller.js:586` |

### `friend_accepted`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${fromUserId})` | `payloadForA { friend, friendId, isFriend }` | `controllers/friend.controller.js:396` |

### `friend_removed`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${friendId})` | `payloadToFriend { friendId, userId, isFriend }` | `controllers/friend.controller.js:577` |
| `io.to(user:${currentUserId})` | `payloadToCurrent { friendId, userId, isFriend }` | `controllers/friend.controller.js:583` |

### `friend_status_updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${currentUserId})` | `{ friendId, isFriend }` | `controllers/friend.controller.js:151` |
| `io.to(user:${fromUserId})` | `payloadForA { friend, friendId, isFriend }` | `controllers/friend.controller.js:397` |
| `io.to(user:${currentUserId})` | `payloadForB { friend, friendId, isFriend, silent }` | `controllers/friend.controller.js:411` |
| `io.to(user:${friendId})` | `payloadToFriend { friendId, userId, isFriend }` | `controllers/friend.controller.js:579` |
| `io.to(user:${currentUserId})` | `payloadToCurrent { friendId, userId, isFriend }` | `controllers/friend.controller.js:585` |
| `io.to(user:${currentUserId})` | `{ friendId, isFriend }` | `sockets/index.js:1626` |

### `game_update`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `cleanState` | `sockets/index.js:5680` |
| `socket` | `cleanState` | `sockets/index.js:5972` |

### `message:new`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(conversation:${convIdStr})` | `populatedMessage` | `controllers/message.controller.js:670` |
| `io.to(user:${uidStr})` | `populatedMessage` | `controllers/message.controller.js:681` |

### `message:reaction`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(conversation:${message.conversationId})` | `payload` | `controllers/message.controller.js:1015` |
| `io.to(user:${pId})` | `payload` | `controllers/message.controller.js:1025` |

### `message:recalled`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(targetRoom)` | `payload { messageId, conversationId, isRevoked, isRecalled, revokedAt, recalledAt, recalledBy, isLatestMessage, lastMessage, message }` | `controllers/message.controller.js:891` |
| `io.to(user:${uidStr})` | `payload { messageId, conversationId, isRevoked, isRecalled, revokedAt, recalledAt, recalledBy, isLatestMessage, lastMessage, message }` | `controllers/message.controller.js:900` |
| `io.to(targetRoom)` | `payload { messageId, conversationId, isRevoked, isRecalled, revokedAt, recalledAt, recalledBy, isLatestMessage, lastMessage, message }` | `sockets/index.js:3258` |
| `io.to(user:${uidStr})` | `payload { messageId, conversationId, isRevoked, isRecalled, revokedAt, recalledAt, recalledBy, isLatestMessage, lastMessage, message }` | `sockets/index.js:3267` |
| `io.to(roomCode)` | `recallPayload { roomCode, messageId, pollId, recalledBy, recalledAt, fileUrl, isPoll, isRecalled, isRevoked, unpinned }` | `sockets/index.js:3472` |
| `io.to(roomCode)` | `broadcastPayload { roomCode, pollId, messageId, recalledBy, recalledAt, isPoll, isRecalled, isRevoked }` | `sockets/index.js:4837` |

### `message_reaction_updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(conversation:${message.conversationId})` | `payload` | `controllers/message.controller.js:1007` |
| `io.to(user:${pId})` | `payload` | `controllers/message.controller.js:1023` |
| `io.to(conversation:${targetConvId})` | `reactionPayload { messageId, conversationId, reactions, userId, emoji }` | `sockets/index.js:1729` |
| `io.to(user:${pId})` | `reactionPayload { messageId, conversationId, reactions, userId, emoji }` | `sockets/index.js:1735` |

### `message_recalled`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(targetRoom)` | `payload { messageId, conversationId, isRevoked, isRecalled, revokedAt, recalledAt, recalledBy, isLatestMessage, lastMessage, message }` | `controllers/message.controller.js:892` |
| `io.to(user:${uidStr})` | `payload { messageId, conversationId, isRevoked, isRecalled, revokedAt, recalledAt, recalledBy, isLatestMessage, lastMessage, message }` | `controllers/message.controller.js:901` |
| `io.to(targetRoom)` | `payload { messageId, conversationId, isRevoked, isRecalled, revokedAt, recalledAt, recalledBy, isLatestMessage, lastMessage, message }` | `sockets/index.js:3259` |
| `io.to(user:${uidStr})` | `payload { messageId, conversationId, isRevoked, isRecalled, revokedAt, recalledAt, recalledBy, isLatestMessage, lastMessage, message }` | `sockets/index.js:3268` |
| `io.to(roomCode)` | `recallPayload { roomCode, messageId, pollId, recalledBy, recalledAt, fileUrl, isPoll, isRecalled, isRevoked, unpinned }` | `sockets/index.js:3471` |
| `io.to(roomCode)` | `broadcastPayload { roomCode, pollId, messageId, recalledBy, recalledAt, isPoll, isRecalled, isRevoked }` | `sockets/index.js:4836` |

### `new_poll_created`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `{ roomCode, poll, message }` | `sockets/index.js:4428` |

### `new_voice_message`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(conversation:${convIdStr})` | `populatedMessage` | `controllers/message.controller.js:674` |
| `io.to(user:${uidStr})` | `populatedMessage` | `controllers/message.controller.js:691` |
| `io.to(conversation:${convId})` | `populatedMsg` | `sockets/index.js:1874` |
| `io.to(user:${uidStr})` | `populatedMsg` | `sockets/index.js:1893` |

### `notification:new`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${recipient._id})` | `acceptPayload { _id, id, dedupKey, type, senderId, senderName, senderAvatar, title, message, createdAt }` | `controllers/friend.controller.js:148` |
| `io.to(user:${recipient._id})` | `payload { _id, id, dedupKey, type, senderId, senderName, senderAvatar, title, message, status, createdAt, from }` | `controllers/friend.controller.js:222` |
| `io.to(user:${fromUserId})` | `acceptNotifForA { _id, id, dedupKey, type, senderId, senderName, senderAvatar, title, message, createdAt }` | `controllers/friend.controller.js:401` |
| `io.to(user:${recipientId})` | `payload` | `services/notification.service.js:124` |
| `io.to(user:${userId})` | `notif` | `sockets/index.js:671` |
| `io.to(user:${fromUserId})` | `acceptNotifForA { _id, id, dedupKey, type, senderId, senderName, senderAvatar, title, message, createdAt }` | `sockets/index.js:1623` |

### `poll:locked`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `updatePayload` | `sockets/index.js:4601` |

### `poll:recalled`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `recallPayload { roomCode, messageId, pollId, recalledBy, recalledAt, fileUrl, isPoll, isRecalled, isRevoked, unpinned }` | `sockets/index.js:3475` |
| `io.to(roomCode)` | `broadcastPayload { roomCode, pollId, messageId, recalledBy, recalledAt, isPoll, isRecalled, isRevoked }` | `sockets/index.js:4839` |

### `poll:vote-updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `{ roomCode, pollId, isRecalled, options, totalVotes, poll }` | `sockets/index.js:3476` |
| `io.to(roomCode)` | `updatePayload { pollId, options, totalVotes, isClosed, poll }` | `sockets/index.js:4534` |
| `io.to(roomCode)` | `updatePayload` | `sockets/index.js:4602` |
| `io.to(roomCode)` | `updatePayload` | `sockets/index.js:4675` |
| `io.to(roomCode)` | `{ roomCode, pollId, isRecalled, options, totalVotes, poll }` | `sockets/index.js:4840` |

### `poll_recalled`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `recallPayload { roomCode, messageId, pollId, recalledBy, recalledAt, fileUrl, isPoll, isRecalled, isRevoked, unpinned }` | `sockets/index.js:3474` |
| `io.to(roomCode)` | `broadcastPayload { roomCode, pollId, messageId, recalledBy, recalledAt, isPoll, isRecalled, isRevoked }` | `sockets/index.js:4838` |

### `poll_updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `{ roomCode, pollId, isRecalled, options, totalVotes, poll }` | `sockets/index.js:3484` |
| `io.to(roomCode)` | `updatePayload { pollId, options, totalVotes, isClosed, poll }` | `sockets/index.js:4535` |
| `io.to(roomCode)` | `updatePayload` | `sockets/index.js:4603` |
| `io.to(roomCode)` | `updatePayload` | `sockets/index.js:4676` |
| `io.to(roomCode)` | `{ roomCode, pollId, isRecalled, options, totalVotes, poll }` | `sockets/index.js:4848` |

### `pomodoro:completed`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `Không đối số` | `sockets/index.js:1115` |

### `pomodoro:sync`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `{ duration, remaining, isRunning, mode }` | `sockets/index.js:1082` |
| `io.to(code)` | `{ duration, remaining, isRunning, mode }` | `sockets/index.js:1109` |
| `io.to(code)` | `{ duration, remaining, isRunning, mode }` | `sockets/index.js:1119` |
| `io.to(code)` | `{ duration, remaining, isRunning, mode }` | `sockets/index.js:1135` |
| `io.to(code)` | `{ duration, remaining, isRunning, mode }` | `sockets/index.js:1153` |
| `io.to(code)` | `{ duration, remaining, isRunning, mode }` | `sockets/index.js:1175` |
| `socket` | `{ duration, remaining, isRunning, mode }` | `sockets/index.js:2453` |

### `receive_friend_request`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${recipient._id})` | `payload { _id, id, dedupKey, type, senderId, senderName, senderAvatar, title, message, status, createdAt, from }` | `controllers/friend.controller.js:220` |

### `room:all-force-muted`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `{ hostId, hostName }` | `sockets/index.js:4119` |

### `room:alone-cancelled`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `Không đối số` | `sockets/index.js:745` |

### `room:alone-warning`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `{ message, remainingSeconds, expiresAt }` | `sockets/index.js:728` |

### `room:check-approval`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(waiting:${code})` | `{ approvedUserId, roomCode }` | `sockets/index.js:2748` |

### `room:check-rejection`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(waiting:${code})` | `{ rejectedUserId, roomCode, message }` | `sockets/index.js:2771` |

### `room:closed`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(r.roomCode)` | `{ roomCode, reason }` | `controllers/admin.controller.js:682` |
| `io` | `{ roomCode }` | `sockets/index.js:1045` |
| `io.to(hostTarget)` | `{ roomCode }` | `sockets/index.js:1062` |

### `room:deleted`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io` | `{ roomCode }` | `controllers/admin.controller.js:1488` |
| `io` | `{ roomCode }` | `controllers/room.controller.js:886` |
| `io` | `{ roomCode }` | `controllers/room.controller.js:978` |
| `io` | `{ roomCode }` | `sockets/index.js:1044` |
| `io.to(hostTarget)` | `{ roomCode }` | `sockets/index.js:1061` |

### `room:device-conflict`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket` | `conflictPayload { currentRoomId, currentRoomCode, targetRoomCode, targetRoomTitle, membersCount, previewParticipants, user }` | `sockets/index.js:2145` |

### `room:file-deleted`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `{ fileId, fileUrl, messageId }` | `controllers/upload.controller.js:410` |
| `io.to(roomCode)` | `{ fileId, fileUrl, messageId }` | `controllers/upload.controller.js:417` |
| `io.to(roomCode)` | `{ fileUrl, messageId }` | `sockets/index.js:3386` |
| `io.to(normalizedCode)` | `{ fileId, fileUrl, messageId }` | `sockets/index.js:6328` |

### `room:file-shared`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `populated` | `controllers/upload.controller.js:272` |
| `io.to(roomCode)` | `savedFile` | `sockets/index.js:3052` |

### `room:focus-status-updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `{ userId, status }` | `sockets/index.js:4259` |

### `room:force-evicted`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(oldSid)` | `{ reason, message }` | `sockets/index.js:5333` |

### `room:hand-updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `{ userId, userName, isHandRaised }` | `sockets/index.js:2897` |
| `io.to(roomCode)` | `{ userId, userName, isHandRaised }` | `sockets/index.js:3838` |
| `io.to(roomCode)` | `{ userId, userName, isHandRaised }` | `sockets/index.js:3958` |
| `io.to(normalizedCode)` | `{ userId, userName, isHandRaised }` | `sockets/index.js:5003` |
| `io.to(normalizedCode)` | `{ userId, userName, isHandRaised }` | `sockets/index.js:6062` |

### `room:host-closed`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(normalizedCode)` | `{ hostName, message }` | `sockets/index.js:1018` |

### `room:host-left-temporary`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(normalizedCode)` | `{ message, timeoutMs, hostId }` | `sockets/index.js:836` |

### `room:host-returned`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(formattedCode)` | `{ message }` | `controllers/room.controller.js:319` |
| `io.to(room.roomCode)` | `{ message }` | `controllers/room.controller.js:562` |
| `io.to(normalizedCode)` | `{ message }` | `sockets/index.js:2341` |

### `room:host-transferred`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(r.roomCode)` | `{ roomCode, newHostId, newHostName }` | `controllers/admin.controller.js:671` |
| `io.to(roomCode)` | `{ roomCode, previousHostId, newHostId, newHostName, oldHostName }` | `sockets/index.js:4180` |

### `room:join-approved`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket` | `{ roomCode }` | `sockets/index.js:2620` |
| `io.to(user:${targetUIdStr})` | `{ roomCode }` | `sockets/index.js:2747` |
| `io.to(user:${p.userId})` | `{ roomCode }` | `sockets/index.js:2796` |
| `io.to(waiting:${code})` | `{ roomCode }` | `sockets/index.js:2798` |

### `room:join-multi-device-success`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket` | `{ success }` | `sockets/index.js:5429` |

### `room:join-rejected`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(waiting:${normalizedCode})` | `{ roomCode, message }` | `sockets/index.js:1022` |
| `socket` | `{ roomCode, message }` | `sockets/index.js:2590` |
| `socket` | `{ roomCode, message }` | `sockets/index.js:2597` |
| `socket` | `{ roomCode, isLocked, message }` | `sockets/index.js:2606` |
| `io.to(user:${targetUIdStr})` | `{ roomCode, message }` | `sockets/index.js:2767` |

### `room:join-requested`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${hostIdStr})` | `{ roomCode, pendingUser, pendingList }` | `sockets/index.js:2668` |

### `room:lock-updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `{ isLocked, roomCode }` | `sockets/index.js:4038` |

### `room:members-sync`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(normalizedCode)` | `{ roomCode, participants, membersCount, hostId }` | `controllers/room.controller.js:1003` |
| `io` | `{ roomCode, participants, membersCount }` | `controllers/room.controller.js:1013` |
| `io.except(normalizedCode)` | `{ roomCode, participants, membersCount }` | `sockets/index.js:90` |
| `io.except(normalizedCode)` | `{ roomCode, membersCount }` | `sockets/index.js:97` |
| `io.to(user:${hostIdStr}).except(normalizedCode)` | `{ roomCode, participants, membersCount }` | `sockets/index.js:105` |
| `io` | `{ roomCode, participants, membersCount }` | `sockets/index.js:1047` |
| `socket` | `membersSyncPayload { roomCode, participants, hostId, titleVisibility, raisedHands, focusStatuses, isLocked, pinnedItem }` | `sockets/index.js:2434` |
| `socket.to(normalizedCode)` | `membersSyncPayload { roomCode, participants, hostId, titleVisibility, raisedHands, focusStatuses, isLocked, pinnedItem }` | `sockets/index.js:2436` |
| `socket` | `{ roomCode, participants, hostId, titleVisibility, raisedHands, focusStatuses, isLocked, pinnedItem }` | `sockets/index.js:2548` |
| `io.to(roomCode)` | `{ roomCode, participants, hostId }` | `sockets/index.js:3871` |
| `io.to(roomCode)` | `{ roomCode, participants, hostId }` | `sockets/index.js:3991` |
| `io.to(roomCode)` | `{ roomCode, participants, hostId, titleVisibility, raisedHands, focusStatuses, isLocked, pinnedItem }` | `sockets/index.js:4215` |
| `io.to(normalizedCode)` | `{ roomCode, participants, membersCount, hostId, titleVisibility, raisedHands }` | `sockets/index.js:5188` |
| `io.to(normalizedCode)` | `{ roomCode, participants, membersCount, hostId, titleVisibility, raisedHands }` | `sockets/index.js:5235` |
| `io.to(normalizedCode)` | `{ roomCode, participants, membersCount, hostId, titleVisibility, raisedHands }` | `sockets/index.js:6163` |
| `io.to(normalizedCode)` | `{ roomCode, participants, membersCount, hostId, titleVisibility, raisedHands }` | `sockets/index.js:6231` |

### `room:notification-new`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `roomNotif { id, type, senderId, senderName, senderAvatar, title, message, fileUrl, fileName, fileType, createdAt }` | `controllers/upload.controller.js:294` |
| `io.to(roomCode)` | `roomNotif { id, type, senderId, senderName, senderAvatar, title, message, fileUrl, fileName, fileType, createdAt }` | `controllers/upload.controller.js:297` |
| `io.to((roomCode &#124;&#124; "").trim().toUpperCase())` | `notif` | `sockets/index.js:489` |
| `io.to(user:${hostIdStr})` | `joinNotif { id, type, senderId, senderName, senderAvatar, title, message, body, createdAt, hostOnly, targetUserId }` | `sockets/index.js:2688` |

### `room:notification-removed`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `{ roomCode, messageId, pollId, fileUrl }` | `sockets/index.js:3504` |
| `io.to(roomCode)` | `{ roomCode, messageId, pollId }` | `sockets/index.js:4815` |

### `room:notifications-sync`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket` | `roomState.notifications &#124;&#124; []` | `sockets/index.js:2467` |
| `socket` | `roomState.notifications &#124;&#124; []` | `sockets/index.js:2560` |

### `room:participants-updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(r.roomCode)` | `{ roomCode, participants }` | `controllers/admin.controller.js:698` |

### `room:pending-updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${hostIdStr})` | `{ roomCode, pendingList }` | `sockets/index.js:139` |
| `socket` | `{ roomCode, pendingList }` | `sockets/index.js:2317` |
| `io.to(user:${uId})` | `{ roomCode, pendingList }` | `sockets/index.js:4203` |
| `io.to(user:${newHostId})` | `{ roomCode, pendingList }` | `sockets/index.js:4204` |

### `room:ping-check-alive`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `targetSocket` | `{  }` | `sockets/index.js:352` |

### `room:pinned-updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(normalizedCode)` | `{ pinnedItem }` | `sockets/index.js:6295` |

### `room:receive-reaction`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket.to(roomCode)` | `{ emoji, senderName, reactionId, senderSocketId }` | `sockets/index.js:2926` |

### `room:receive-transcript`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(normalizedCode)` | `segment { id, roomCode, text, speakerName, speakerId, userId, time, createdAt }` | `sockets/index.js:3562` |
| `io.to(normalizedCode)` | `segment` | `sockets/index.js:3651` |

### `room:receive-transcript-interim`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket.to(normalizedCode)` | `{ roomCode, speakerId, userId, speakerName, text }` | `sockets/index.js:3586` |

### `room:settings-updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(normalizedCode)` | `{ roomCode, maxMembers, accessType, title, description }` | `controllers/room.controller.js:1101` |

### `room:switch-device-success`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket` | `{ success, roomId, roomCode }` | `sockets/index.js:5377` |

### `room:sync-files`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket` | `files` | `sockets/index.js:2448` |

### `room:transcription-status-changed`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket` | `{ hasActiveListener }` | `sockets/index.js:2471` |
| `io.to(normalizedCode)` | `{ hasActiveListener }` | `sockets/index.js:3680` |
| `io.to(normalizedCode)` | `{ hasActiveListener }` | `sockets/index.js:6077` |

### `room:user-banned`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `{ roomCode, targetUserId, targetName, reason, hostName }` | `sockets/index.js:3966` |

### `room:user-force-muted`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(roomCode)` | `{ targetUserId, hostName }` | `sockets/index.js:4088` |
| `io.to(user:${targetUserId})` | `{ targetUserId, hostName }` | `sockets/index.js:4089` |

### `room:user-joined`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket.to(normalizedCode)` | `socket.userData` | `sockets/index.js:2385` |

### `room:user-kicked`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(r.roomCode)` | `{ roomCode, targetUserId, targetName, reason, hostName }` | `controllers/admin.controller.js:638` |
| `io.to(roomCode)` | `{ roomCode, targetUserId, targetName, reason, hostName }` | `sockets/index.js:3846` |

### `room:user-left`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(normalizedCode)` | `{ userId, name }` | `controllers/room.controller.js:998` |
| `io.to(normalizedCode)` | `{ userId, socketId, name }` | `sockets/index.js:697` |

### `room:user-title-visibility`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(code)` | `{ userId, isVisible }` | `sockets/index.js:2851` |

### `room_created`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io` | `{ room }` | `controllers/room.controller.js:226` |

### `room_list_updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io` | `{ roomCode, action }` | `controllers/admin.controller.js:687` |
| `io` | `{ roomCode, action }` | `controllers/admin.controller.js:1487` |
| `io` | `{ roomCode, action, room }` | `controllers/room.controller.js:227` |
| `io` | `{ roomCode, action }` | `controllers/room.controller.js:885` |
| `io` | `{ roomCode, action }` | `controllers/room.controller.js:977` |
| `io` | `{ roomCode, action }` | `controllers/room.controller.js:1109` |
| `io` | `{ roomCode, action }` | `sockets/index.js:845` |
| `io.to(user:${resolvedHostId})` | `{ roomCode, action }` | `sockets/index.js:848` |
| `io` | `{ roomCode, action, status }` | `sockets/index.js:1039` |
| `io.to(hostTarget)` | `{ roomCode, action, status }` | `sockets/index.js:1056` |
| `io` | `{ roomCode, action }` | `sockets/index.js:2346` |
| `io.to(user:${roomHostStr})` | `{ roomCode, action }` | `sockets/index.js:2349` |
| `io` | `{ roomCode, action }` | `sockets/index.js:5173` |
| `io.to(user:${String(userId)})` | `{ roomCode, action }` | `sockets/index.js:5176` |

### `room_terminated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(normalizedCode)` | `{ message, reason, hostName }` | `controllers/admin.controller.js:1481` |
| `io.to(normalizedCode)` | `{ message, reason }` | `controllers/room.controller.js:882` |
| `io.to(code)` | `{ message, reason }` | `sockets/index.js:719` |
| `io.to(code)` | `{ message, reason }` | `sockets/index.js:762` |
| `io.to(code)` | `{ message, reason }` | `sockets/index.js:775` |
| `io.to(normalizedCode)` | `{ message, reason }` | `sockets/index.js:816` |
| `io.to(normalizedCode)` | `{ hostName, message, reason }` | `sockets/index.js:1013` |
| `io.to(code)` | `{ message, reason }` | `sockets/index.js:1330` |
| `io.to(normalizedCode)` | `{ message, reason, hostName }` | `sockets/index.js:5138` |

### `session:revoked`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket` | `{ userId, code, reason, revokedAt }` | `sockets/index.js:1370` |
| `s` | `payload { userId, code, reason, newTokenVersion, banExpiresAt, revokedAt }` | `utils/sessionRevocation.js:87` |
| `io.to(user:${uidStr})` | `payload { userId, code, reason, newTokenVersion, banExpiresAt, revokedAt }` | `utils/sessionRevocation.js:100` |

### `user:pro-updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${updatedUser._id})` | `{ isPro, isVip, proExpiresAt, vipExpiresAt }` | `controllers/card.controller.js:274` |
| `io.to(user:${updatedTx.userId})` | `vipPayload { isPro, isVip, proExpiresAt, vipExpiresAt, title }` | `controllers/payment.controller.js:66` |

### `user:title-updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io` | `{ userId, equippedTitle, activeTitle, title }` | `controllers/title.controller.js:351` |

### `user:updated`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `io.to(user:${userId})` | `{ cardDraws, cardInventory }` | `controllers/card.controller.js:127` |
| `io.to(user:${updatedUser._id})` | `vipUpdatePayload { cardDraws, cardInventory, isPro, isVip, proExpiresAt, vipExpiresAt }` | `controllers/card.controller.js:280` |
| `io.to(user:${updatedTx.userId})` | `vipPayload { isPro, isVip, proExpiresAt, vipExpiresAt, title }` | `controllers/payment.controller.js:67` |

### `whiteboard:sync`

| Đích nhận | Dữ liệu | Điểm phát |
|---|---|---|
| `socket` | `drawings` | `sockets/index.js:2463` |
| `io.to(roomCode)` | `{ drawings, images }` | `sockets/whiteboard.socket.js:232` |
| `socket` | `{ drawings, images }` | `sockets/whiteboard.socket.js:356` |

## Đối chiếu với giao diện

Một vị trí mẫu gửi hoặc lắng nghe cho mỗi tên tìm thấy ở giao diện. Tìm theo lời gọi trực tiếp emit, emitWithAck, on, once trên cùng dòng trong mã frontend. Sự kiện chuyển tiếp qua hàm bọc hoặc đăng ký động có thể chưa xuất hiện.

| Tên | Giao diện gửi | Giao diện nghe |
|---|---|---|
| `account:banned` | — | `frontend/components/auth/BannedAccountModal.jsx:175` |
| `account_banned` | — | `frontend/components/auth/BannedAccountModal.jsx:174` |
| `board:add-image` | `frontend/components/room/Whiteboard.jsx:292` | `frontend/components/room/Whiteboard.jsx:452` |
| `board:delete-image` | `frontend/components/room/Whiteboard.jsx:747` | `frontend/components/room/Whiteboard.jsx:454` |
| `board:sync-images` | — | `frontend/components/room/Whiteboard.jsx:457` |
| `board:update-image` | `frontend/components/room/Whiteboard.jsx:671` | `frontend/components/room/Whiteboard.jsx:453` |
| `card:reward-available` | — | `frontend/components/cards/GlobalCardModal.jsx:47` |
| `card:updated` | — | `frontend/components/home/HomeHeader.jsx:214` |
| `chat:conversation-created` | — | `frontend/components/landing/BookShowcaseHome.jsx:1042` |
| `chat:conversation-deleted` | — | `frontend/components/landing/BookShowcaseHome.jsx:1044` |
| `chat:conversation-read` | — | `frontend/components/landing/BookShowcaseHome.jsx:1041` |
| `chat:conversation-updated` | — | `frontend/components/landing/BookShowcaseHome.jsx:1039` |
| `chat:create-poll` | `frontend/components/room/RoomLayout.jsx:2195` | — |
| `chat:item-pinned` | — | `frontend/components/room/RoomLayout.jsx:1913` |
| `chat:item-unpinned` | — | `frontend/components/room/RoomLayout.jsx:1919` |
| `chat:message` | — | `frontend/components/landing/BookShowcaseHome.jsx:1047` |
| `chat:message-reaction-updated` | — | `frontend/components/landing/BookShowcaseHome.jsx:1054` |
| `chat:message-recalled` | — | `frontend/components/landing/BookShowcaseHome.jsx:1050` |
| `chat:message-revoked` | — | `frontend/components/landing/BookShowcaseHome.jsx:1049` |
| `chat:new-message` | — | `frontend/components/room/RoomLayout.jsx:1612` |
| `chat:pin-item` | `frontend/components/room/RoomLayout.jsx:2174` | — |
| `chat:send-message` | `frontend/components/room/RoomLayout.jsx:2016` | — |
| `chat:sync-messages` | — | `frontend/components/room/RoomLayout.jsx:1620` |
| `chat:unpin-item` | `frontend/components/room/RoomLayout.jsx:2185` | — |
| `chess:closing_countdown` | — | `frontend/components/chess/ChessStage.jsx:426` |
| `chess:game_over` | — | `frontend/components/chess/ChessStage.jsx:424` |
| `chess:game_started` | — | `frontend/components/chess/ChessStage.jsx:416` |
| `chess:get_state` | `frontend/components/chess/ChessStage.jsx:250` | — |
| `chess:move` | — | `frontend/components/chess/ChessStage.jsx:422` |
| `chess:player_ready` | `frontend/components/chess/ChessStage.jsx:515` | — |
| `chess:ready_update` | — | `frontend/components/chess/ChessStage.jsx:418` |
| `chess:resign` | `frontend/components/chess/ChessStage.jsx:529` | — |
| `chess:roll_start` | — | `frontend/components/chess/ChessStage.jsx:414` |
| `chess:state_update` | — | `frontend/components/chess/ChessStage.jsx:412` |
| `chess:timer_tick` | — | `frontend/components/chess/ChessStage.jsx:420` |
| `chess_closing_countdown` | — | `frontend/components/chess/ChessStage.jsx:425` |
| `chess_game_over` | `frontend/components/chess/ChessBoard.jsx:145` | `frontend/components/chess/ChessStage.jsx:423` |
| `chess_move` | `frontend/components/chess/ChessBoard.jsx:142` | `frontend/components/chess/ChessStage.jsx:421` |
| `chess_player_ready` | `frontend/components/chess/ChessStage.jsx:514` | — |
| `chess_ready_update` | — | `frontend/components/chess/ChessStage.jsx:417` |
| `chess_resign` | `frontend/components/chess/ChessStage.jsx:530` | — |
| `chess_roll_start` | — | `frontend/components/chess/ChessStage.jsx:413` |
| `chess_started` | — | `frontend/components/chess/ChessStage.jsx:415` |
| `chess_state` | `frontend/components/chess/ChessStage.jsx:255` | `frontend/components/chess/ChessStage.jsx:411` |
| `chess_timer_tick` | — | `frontend/components/chess/ChessStage.jsx:419` |
| `clear-board` | `frontend/components/room/Whiteboard.jsx:768` | `frontend/components/room/Whiteboard.jsx:455` |
| `conversation:deleted` | — | `frontend/components/landing/BookShowcaseHome.jsx:1045` |
| `conversation:join` | `frontend/components/landing/BookShowcaseHome.jsx:782` | — |
| `conversation:leave` | `frontend/components/landing/BookShowcaseHome.jsx:1122` | — |
| `conversation:new` | — | `frontend/components/landing/BookShowcaseHome.jsx:1043` |
| `conversation:updated` | — | `frontend/components/landing/BookShowcaseHome.jsx:1040` |
| `dashboard:room-created` | — | `frontend/components/admin/AdminRoomsTab.jsx:167` |
| `dashboard:room-deleted` | — | `frontend/components/admin/AdminRoomsTab.jsx:169` |
| `dashboard:room-updated` | — | `frontend/components/admin/AdminRoomsTab.jsx:168` |
| `draw-line` | `frontend/components/room/Whiteboard.jsx:554` | `frontend/components/room/Whiteboard.jsx:451` |
| `friend:accepted` | — | `frontend/components/landing/BookShowcaseHome.jsx:1033` |
| `friend:removed` | — | `frontend/components/landing/BookShowcaseHome.jsx:1035` |
| `friend:request-received` | — | `frontend/components/social/NotificationBell.jsx:293` |
| `friend:status-change` | — | `frontend/components/home/HomeBentoGrid.jsx:211` |
| `friend:status-updated` | — | `frontend/components/landing/BookShowcaseHome.jsx:1038` |
| `friend_accepted` | — | `frontend/components/landing/BookShowcaseHome.jsx:1034` |
| `friend_removed` | — | `frontend/components/landing/BookShowcaseHome.jsx:1036` |
| `friend_status_updated` | — | `frontend/components/landing/BookShowcaseHome.jsx:1037` |
| `leave-room` | `frontend/components/room/RoomLayout.jsx:2494` | — |
| `leave_room` | `frontend/components/chess/ChessStage.jsx:553` | — |
| `message:new` | — | `frontend/components/landing/BookShowcaseHome.jsx:1046` |
| `message:reaction` | — | `frontend/components/landing/BookShowcaseHome.jsx:1055` |
| `message:recalled` | — | `frontend/components/landing/BookShowcaseHome.jsx:1051` |
| `message_reaction_updated` | — | `frontend/components/landing/BookShowcaseHome.jsx:1053` |
| `message_recalled` | — | `frontend/components/landing/BookShowcaseHome.jsx:1052` |
| `new_voice_message` | — | `frontend/components/landing/BookShowcaseHome.jsx:1048` |
| `notification:new` | — | `frontend/components/landing/BookShowcaseHome.jsx:1031` |
| `poll:lock` | `frontend/components/room/RoomLayout.jsx:2218` | — |
| `poll:locked` | — | `frontend/components/room/RoomLayout.jsx:1952` |
| `poll:recalled` | — | `frontend/components/room/RoomLayout.jsx:1768` |
| `poll:vote` | `frontend/components/room/RoomLayout.jsx:2206` | — |
| `poll:vote-updated` | — | `frontend/components/room/RoomLayout.jsx:1950` |
| `poll_recalled` | — | `frontend/components/room/RoomLayout.jsx:1767` |
| `poll_updated` | — | `frontend/components/room/RoomLayout.jsx:1951` |
| `pomodoro:completed` | — | `frontend/components/room/RoomLayout.jsx:1790` |
| `pomodoro:pause` | `frontend/components/room/RoomLayout.jsx:2311` | — |
| `pomodoro:reset` | `frontend/components/room/RoomLayout.jsx:2320` | — |
| `pomodoro:set-duration` | `frontend/components/room/RoomLayout.jsx:2330` | — |
| `pomodoro:start` | `frontend/components/room/RoomLayout.jsx:2313` | — |
| `pomodoro:sync` | — | `frontend/components/room/RoomLayout.jsx:1779` |
| `receive_friend_request` | — | `frontend/components/room/RoomNotificationBell.jsx:396` |
| `room:all-force-muted` | — | `frontend/components/room/RoomLayout.jsx:1866` |
| `room:alone-cancelled` | — | `frontend/components/room/RoomLayout.jsx:1469` |
| `room:alone-warning` | — | `frontend/components/room/RoomLayout.jsx:1463` |
| `room:cancel-join-request` | `frontend/components/room/WaitingLobby.jsx:139` | — |
| `room:check-approval` | — | `frontend/components/room/WaitingLobby.jsx:118` |
| `room:check-rejection` | — | `frontend/components/room/WaitingLobby.jsx:120` |
| `room:client-refreshing` | `frontend/components/room/RoomLayout.jsx:1164` | — |
| `room:closed` | — | `frontend/components/admin/AdminRoomsTab.jsx:171` |
| `room:deleted` | — | `frontend/components/admin/AdminRoomsTab.jsx:172` |
| `room:device-conflict` | — | `frontend/components/room/RoomLayout.jsx:1203` |
| `room:file-deleted` | — | `frontend/components/room/RoomLayout.jsx:1669` |
| `room:file-shared` | — | `frontend/components/room/RoomLayout.jsx:1655` |
| `room:focus-status-updated` | — | `frontend/components/room/RoomLayout.jsx:1902` |
| `room:force-evicted` | — | `frontend/components/room/RoomLayout.jsx:1204` |
| `room:force-mute-all` | `frontend/components/room/RoomLayout.jsx:2141` | — |
| `room:force-mute-user` | `frontend/components/room/RoomLayout.jsx:2130` | — |
| `room:hand-updated` | — | `frontend/components/room/RoomLayout.jsx:1336` |
| `room:handle-join-request` | `frontend/components/room/RoomLayout.jsx:1252` | — |
| `room:host-closed` | — | `frontend/components/room/RoomLayout.jsx:1539` |
| `room:host-left-temporary` | — | `frontend/components/room/RoomLayout.jsx:1486` |
| `room:host-returned` | — | `frontend/components/room/RoomLayout.jsx:1496` |
| `room:host-transferred` | — | `frontend/components/room/RoomLayout.jsx:1887` |
| `room:join-approved` | — | `frontend/components/room/WaitingLobby.jsx:117` |
| `room:join-rejected` | — | `frontend/components/room/WaitingLobby.jsx:119` |
| `room:join-requested` | — | `frontend/components/room/RoomLayout.jsx:1265` |
| `room:leave` | `frontend/components/chess/ChessStage.jsx:552` | — |
| `room:lock-updated` | — | `frontend/components/room/RoomLayout.jsx:1827` |
| `room:members-sync` | — | `frontend/components/admin/AdminRoomsTab.jsx:173` |
| `room:notification-new` | — | `frontend/components/room/RoomNotificationBell.jsx:390` |
| `room:notification-removed` | — | `frontend/components/room/RoomNotificationBell.jsx:391` |
| `room:notifications-sync` | — | `frontend/components/room/RoomNotificationBell.jsx:389` |
| `room:participants-updated` | — | `frontend/components/admin/AdminRoomsTab.jsx:174` |
| `room:pending-updated` | — | `frontend/components/room/RoomLayout.jsx:1227` |
| `room:ping-check-alive` | — | `frontend/components/room/RoomLayout.jsx:1159` |
| `room:receive-reaction` | — | `frontend/components/room/RoomLayout.jsx:1344` |
| `room:receive-transcript` | — | `frontend/components/room/TranscriptionOverlay.jsx:191` |
| `room:receive-transcript-interim` | — | `frontend/components/room/TranscriptionOverlay.jsx:194` |
| `room:request-join` | `frontend/components/room/WaitingLobby.jsx:50` | — |
| `room:request-members-sync` | `frontend/components/room/RoomLayout.jsx:1291` | — |
| `room:send-reaction` | `frontend/components/room/RoomLayout.jsx:867` | — |
| `room:settings-updated` | — | `frontend/components/room/RoomLayout.jsx:1814` |
| `room:speech-audio-chunk` | `frontend/components/room/LiveKitSpeechBridge.jsx:302` | — |
| `room:stay-alone` | `frontend/components/room/RoomLayout.jsx:634` | — |
| `room:study-heartbeat` | `frontend/components/room/RoomLayout.jsx:1214` | — |
| `room:sync-files` | — | `frontend/components/room/RoomLayout.jsx:1628` |
| `room:toggle-hand` | `frontend/components/room/RoomLayout.jsx:851` | — |
| `room:toggle-lock` | `frontend/components/room/RoomLayout.jsx:2119` | — |
| `room:toggle-title-visibility` | `frontend/components/room/RoomLayout.jsx:826` | — |
| `room:transcript-interim` | `frontend/components/room/LiveKitSpeechBridge.jsx:146` | — |
| `room:transcript-segment` | `frontend/components/room/LiveKitSpeechBridge.jsx:130` | — |
| `room:transcription-status-changed` | — | `frontend/components/room/RoomLayout.jsx:1350` |
| `room:transcription-toggle` | `frontend/components/room/RoomLayout.jsx:891` | — |
| `room:transfer-host` | `frontend/components/room/RoomLayout.jsx:2151` | — |
| `room:update-focus-status` | `frontend/components/room/RoomLayout.jsx:2163` | — |
| `room:user-banned` | — | `frontend/components/room/RoomLayout.jsx:1585` |
| `room:user-force-muted` | — | `frontend/components/room/RoomLayout.jsx:1846` |
| `room:user-joined` | — | `frontend/components/room/RoomLayout.jsx:1417` |
| `room:user-kicked` | — | `frontend/components/room/RoomLayout.jsx:1562` |
| `room:user-left` | — | `frontend/components/room/RoomLayout.jsx:1453` |
| `room:user-title-visibility` | — | `frontend/components/room/RoomLayout.jsx:1369` |
| `room_list_updated` | — | `frontend/components/admin/AdminRoomsTab.jsx:170` |
| `room_terminated` | — | `frontend/components/admin/AdminRoomsTab.jsx:175` |
| `session:revoked` | — | `frontend/components/auth/BannedAccountModal.jsx:176` |
| `terminate_room` | `frontend/components/room/RoomLayout.jsx:2492` | — |
| `user:authenticate` | `frontend/components/dashboard/DashboardClient.jsx:90` | — |
| `user:pro-updated` | — | `frontend/components/home/HomeHeader.jsx:215` |
| `user:title-updated` | — | `frontend/components/dashboard/DashboardClient.jsx:190` |
| `user:updated` | — | `frontend/components/home/HomeHeader.jsx:216` |
| `whiteboard:get-state` | `frontend/components/room/Whiteboard.jsx:353` | — |
| `whiteboard:sync` | — | `frontend/components/room/Whiteboard.jsx:456` |
| `whiteboard:undo` | `frontend/components/room/Whiteboard.jsx:577` | — |
