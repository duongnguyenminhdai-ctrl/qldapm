# Đối chiếu truy vấn và chỉ mục

Các đường dẫn dưới đây tính từ `backend/src/`. Chỉ mục là khai báo ở schema. Cần đối chiếu danh sách chỉ mục thật và kế hoạch truy vấn trên bản sao thử nghiệm trước khi đề xuất thay đổi.

| Truy vấn | Điều kiện và thứ tự | Chỉ mục liên quan | Điểm cần kiểm tra |
|---|---|---|---|
| `room.controller.js#getRooms` | isActive, status, isPrivate khác true, participants.0 tồn tại. Có thể lọc category | `models/Room.js:171–173` có hai biến thể với createdAt giảm dần | isPrivate dùng điều kiện khác bằng. So sánh kế hoạch khi có và không lọc chủ đề. Không mặc định chỉ mục sẽ loại bỏ bước sắp xếp |
| `message.controller.js#getMessages` | conversationId, loại deletedFor của người xem, có thể chặn theo clearedAt, lấy tối đa 100 tin theo thời gian tăng | `models/Message.js:107–108` có cả hai chiều createdAt | Kiểm tra chi phí lọc deletedFor khi có nhiều tin bị ẩn. Với từ 101 tin, đối chiếu ID đầu và cuối trả về thay vì giả định nhận 100 tin mới nhất |
| `notification.controller.js#getNotifications` | Lọc theo người nhận và loại, sắp createdAt, updatedAt, _id giảm dần | `models/Notification.js:73` ghép recipient với createdAt | Hai khóa phụ phân xử khi nhiều bản ghi cùng thời điểm tạo. Kiểm tra tính ổn định khi chuyển trang và có thông báo mới |
| `upload.controller.js#getRoomFiles` | roomCode, tìm theo tên hoặc loại, sắp mặc định theo createdAt | `models/RoomFile.js:64` ghép roomCode với createdAt | So sánh với size_desc và name_asc. Không dùng kết quả của cách sắp mặc định để suy ra chi phí hai chế độ này |
| `authController.js#resendOtp` | email, type, bản ghi tạo gần nhất | `models/OtpVerification.js:51` ghép email, type và createdAt | Xác nhận REGISTER và RESET_PASSWORD của cùng email không lấy nhầm bản ghi. expiresAt là ràng buộc thời gian riêng |
| `admin.controller.js#getTransactions` | Có thể lọc theo trạng thái và khoảng tạo đơn, không bắt buộc userId | `models/Transaction.js` ghép userId với createdAt | Truy vấn quản trị toàn hệ thống không có tiền tố userId. Đo riêng trước khi cân nhắc chỉ mục theo trạng thái |

## Cách ghi kết quả thực nghiệm

1. Trên DB thử đã ẩn danh, ghi lại phiên bản MongoDB, tên collection, danh sách index hiện hữu và truy vấn đã loại giá trị cá nhân.
2. Với cùng bộ dữ liệu và phân trang, chạy lần lượt biến thể mặc định, có lọc và có sắp xếp khác mặc định. Ghi winningPlan, hướng quét, bước SORT nếu có, nReturned, totalKeysExamined và totalDocsExamined từ explain với executionStats.
3. Nếu nReturned bằng 0, ghi số tuyệt đối. Nếu có kết quả, đối chiếu số document đã xem trên mỗi kết quả và kiểm tra tính đúng của thứ tự.
4. Chỉ đề xuất thêm hoặc bỏ chỉ mục khi đã so sánh cả chi phí đọc và ghi. Chưa có số đo cho các truy vấn trên.

Nguồn controller nằm trong `controllers/`. Xem thêm [kiểu trường và chỉ mục ở từng schema](../DATABASE_DICTIONARY.md).
