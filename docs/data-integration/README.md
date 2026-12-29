# Virtual Study Room · Dữ liệu và tích hợp

Tài liệu đối chiếu với [mã nguồn 9e27edb](https://github.com/duongnguyenminhdai-ctrl/qldapm/tree/9e27edbf928a2f15ef4bd440a0fccb1937f6f488) trên nhánh `tinh`. Số dòng trong các bảng trỏ tới commit này. Các sơ đồ mô tả quan hệ và luồng xử lý trong mã. Chưa kết nối cơ sở dữ liệu, chạy thử ứng dụng hay xác nhận phiên bản triển khai trong lần lập tài liệu này.

## Tra cứu

| Câu hỏi | Tài liệu | Phạm vi |
|---|---|---|
| Hệ thống lưu dữ liệu nào? | [Từ điển dữ liệu](./DATABASE_DICTIONARY.md) | 9 model với 196 dòng mô tả, tính cả trường nhúng và trường Mongoose tự tạo |
| Các đối tượng liên kết ra sao? | [Mô hình logic](./ERD.mmd) và [Cấu trúc MongoDB](./MONGODB.mmd) | Phân biệt đối tượng nhúng, ObjectId có ref và mã nghiệp vụ |
| API nào xử lý một chức năng? | [Danh mục HTTP](./API_ENDPOINTS.md) | 122 cặp phương thức và đường dẫn trên 103 đường dẫn. Có 83 hàm xử lý tính cả hai điểm kiểm tra máy chủ |
| Dữ liệu vào và phản hồi ở đâu? | [OpenAPI 3.0.3](./openapi.yaml) | Tìm operationId, đọc x-source và lần theo $ref đến components |
| Giao diện nhận cập nhật thế nào? | [Kiến trúc thời gian thực](./REALTIME_ARCHITECTURE.mmd) và [Sự kiện](./SOCKET_EVENTS.md) | Tra kênh nhận, nơi phát và trường dữ liệu |
| Vì sao đã được duyệt vẫn cần tham gia? | [Trình tự duyệt phòng](./ROOM_APPROVAL.mmd) | Phân biệt bước cấp quyền với bước join-room |
| Điều gì xảy ra khi VNPay gửi hai kết quả? | [Trình tự thanh toán](./VNPAY.mmd) | Theo dõi điều kiện chuyển đơn và lần ghi quyền Pro |
| Cần thử trường hợp nào? | [Kế hoạch kiểm thử](./TEST_CASES.md) | 50 kịch bản đề xuất. Có dẫn chứng cho những phép kiểm tra hiện hữu |

## Trạng thái phòng và kết nối

`Room.hostId` và `Room.participants` mô tả vai trò và thành viên. `approvedUsers` cho biết người đã được duyệt. Khi thiết bị kết nối lại, socket có thể thay đổi dù tài khoản vẫn giữ quyền. `frontend/components/room/WaitingLobby.jsx` gửi lại yêu cầu và lắng nghe kết quả. Khi máy chủ phát tới cả hàng chờ, giao diện đối chiếu đúng người nhận.

`backend/src/sockets/index.js:330–373` giữ trạng thái phòng và bộ đếm trong Map của tiến trình. Handler `room:request-join` thử đồng bộ hàng chờ vào MongoDB. Chưa đủ căn cứ để kết luận toàn bộ trạng thái tạm có thể tự phục hồi sau khi máy chủ khởi động lại. Các sơ đồ thể hiện nhánh nghiệp vụ chính và lược bỏ một số nhánh ngoại lệ.

## Kết quả thanh toán và quyền tài khoản

`frontend/app/payment/result/page.js:37` chuyển query về máy chủ. Trong `backend/src/controllers/payment.controller.js`, cả Return và IPN có thể chuyển đơn PENDING hoặc EXPIRED sang SUCCESS. Điều kiện cập nhật hạn chế việc cộng quyền lặp cho cùng đơn. Cập nhật Transaction và User là hai lần ghi riêng. Nên kiểm tra trường hợp gián đoạn giữa hai lần ghi trước khi kết luận quy trình có khả năng tự phục hồi.

Gói còn bán và đơn đã phát sinh được lưu riêng. Mã gói và mã phòng trên tài liệu liên quan là khóa nghiệp vụ. Trên sơ đồ logic, nét đứt nhấn mạnh các liên kết bằng mã. OtpVerification có thể xuất hiện trước lúc tạo tài khoản nên được vẽ độc lập.

## Phạm vi hợp đồng HTTP

`backend/server.js:99–126` khai báo hai điểm kiểm tra và gọi `mountApiRoutes`. `backend/src/routes/index.js` gắn authRoutes cho cả /api/auth và /api/users. Thống kê bao gồm bí danh và route đăng ký cũ đã trả 410. OpenAPI dùng gốc máy chủ Express. Không ghép thêm /api nếu đường dẫn đã có tiền tố này.

Cấu trúc trả về mô tả các khóa quan sát được trong controller. `{}` giữ kiểu mở khi chưa đủ căn cứ. Các trường có thể vắng mặt theo nhánh. `x-controller-messages` và `x-controller-codes` chỉ liệt kê hằng chuỗi lấy trực tiếp từ controller. Lỗi middleware và lỗi hạ tầng có thể khác. Với sendBeacon, trường `token` ở body của hai thao tác rời phòng là phương án thay thế Bearer được xử lý bởi `attachBeaconToken`. OpenAPI biểu diễn Bearer chuẩn và ghi riêng ngoại lệ này bằng `x-beacon-token-field`.

## Khi cập nhật tài liệu

1. Nếu đổi đường dẫn, so sánh phương thức, tiền tố mount, thứ tự middleware và mã trả về trước khi cập nhật bảng và YAML.
2. Nếu đổi schema, kiểm tra thuộc tính của phần tử mảng, chỉ mục duy nhất có điều kiện, dữ liệu cũ và trường thời gian. Cần đối chiếu môi trường cụ thể để xác nhận chỉ mục nào đang tồn tại.
3. Nếu đổi sự kiện, kiểm tra bên gửi, bên nhận, quyền và thao tác gỡ listener. Đối chiếu cả các sự kiện phát từ REST controller.
4. Trước khi ghi kết quả kiểm thử, lưu phiên bản, môi trường và bằng chứng đã loại thông tin nhạy cảm. Tách kết quả kiểm tra tài liệu khỏi kết quả chạy hệ thống.

## Tra cứu theo luồng nghiệp vụ

Các tài liệu bổ sung đối chiếu với [mốc tích hợp 0d4de82](https://github.com/duongnguyenminhdai-ctrl/qldapm/tree/0d4de823844070c4d34ada93f52242c48ef0778a). Bảng cũ vẫn dẫn đến 9e27edb để giữ đúng số dòng nguồn. Các mẫu JSON dùng dữ liệu minh họa, có thể lược bớt trường trong phản hồi.

| Nghiệp vụ | Giao tiếp HTTP | Trình tự xử lý | Kịch bản liên quan |
|---|---|---|---|
| Đăng ký | [Gửi mã và xác nhận](./examples/REGISTRATION.md) | [Mã OTP dùng một lần](./sequences/REGISTRATION.mmd) | A-01 đến A-07 |
| Đổi mật khẩu và khóa phiên | [Quản trị tài khoản](./examples/ADMIN.md) | [Thu hồi theo phiên bản JWT](./sequences/SESSION_REVOCATION.mmd) | A-13 và M-07 |
| Chia sẻ tài liệu | [Quyền đọc và ghi tệp](./examples/ROOM_FILES.md) | [Lưu tệp và phát sự kiện](./sequences/ROOM_FILES.mmd) | R-03 đến R-05 |
| Thanh toán | [URL thanh toán, Return và IPN](./examples/PAYMENT.md) | [Đồng bộ hai kênh](./VNPAY.mmd) | P-02 đến P-15 |
| Xét duyệt | [Danh mục phòng học](./API_ENDPOINTS.md) | [Đăng ký hàng chờ và vào phòng](./ROOM_APPROVAL.mmd) | R-01 và R-06 |

### Ba góc nhìn dữ liệu

- [Truy vấn và chỉ mục](./database/INDEX_QUERIES.md) giúp chọn phép đo khi trang danh sách chậm. Tài liệu phân biệt chỉ mục khai báo với kế hoạch thực thi.
- [Vòng đời dữ liệu](./database/LIFECYCLE.md) phân biệt lúc mã hết hiệu lực, lúc bản ghi biến mất khỏi giao diện và lúc đủ điều kiện dọn.
- [Tính nhất quán](./database/CONSISTENCY.md) chỉ ra những bản ghi cần đối chiếu khi trạng thái hiển thị khác với kết quả sau khi tải lại.

### Cách kiểm chứng

Tra mã ca trong [kế hoạch kiểm thử](./TEST_CASES.md). Phần đối chiếu kiểm thử tự động liệt kê lệnh chạy riêng, phạm vi giả lập và các bước còn cần môi trường tích hợp. Với các tệp Mermaid, mở ở trình xem hỗ trợ .mmd. Sơ đồ mô tả thứ tự logic, không biểu thị thời gian phản hồi đo được.
