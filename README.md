# Virtual Study Room — Nền tảng phòng học nhóm trực tuyến

Đồ án môn học: phòng học nhóm trực tuyến (Virtual Study Room).

## Cấu trúc repository

```
qldapm/
├── backend/                     # Node.js + Express + Socket.io + MongoDB Atlas
│   ├── server.js                # Entry: Express + CORS + rate limit + Socket.io
│   ├── .env.example
│   ├── package.json
│   └── src/
│       ├── config/              # MongoDB, Cloudinary
│       ├── constants/           # Danh hiệu, thẻ bài
│       ├── controllers/         # Auth/OTP, Room, LiveKit, Payment, AI Tutor, Admin...
│       ├── middlewares/         # JWT protect, requireAdmin, requirePro, rateLimit, upload
│       ├── models/              # User, Room, RoomFile, Message, Notification, Transaction, OTP...
│       ├── routes/              # index.js (mountApiRoutes) + 12 domain routers
│       ├── services/            # AI Tutor (@google/genai), notification service
│       ├── sockets/             # Phòng học realtime, Pomodoro, Whiteboard, Chess, Streak
│       └── utils/               # mailer.js (GAS :443), streakHelper.js (GMT+7), roomCleanup
└── frontend/                    # Next.js 15 (App Router) + React 19 + TailwindCSS
    ├── app/                     # /, /login, /register, /dashboard, /profile, /admin, /room/[roomCode]
    ├── components/              # intro, auth, dashboard, home, profile, titles, cards, room, social
    ├── lib/                     # api.js, socket.js, introGate.js, titlesConfig.js, authErrors.js
    ├── .env.local.example
    └── package.json
```

## Tech stack

| Phần     | Công nghệ                                                                          | Deploy |
|----------|------------------------------------------------------------------------------------|--------|
| Backend  | Express, Mongoose, Socket.io, JWT (`HS256`), LiveKit SDK, VNPay, Gemini AI, GAS OTP | Render |
| Frontend | Next.js 15 (App Router), React 19, TailwindCSS, LiveKit, Three.js, socket.io-client | Vercel |

## Cài đặt ban đầu

Yêu cầu: **Node.js ≥ 18**, tài khoản **MongoDB Atlas**.

### 1. Backend

```bash
cd backend
cp .env.example .env
```

Mở `.env`, điền:

- `MONGO_URI` — connection string Atlas
- `JWT_SECRET` — chuỗi bí mật dài (≥ 32 ký tự)
- `CLIENT_URL=http://localhost:3000`
- `PORT=5000`

```bash
npm install
npm run dev
```

API chạy tại http://localhost:5000 — kiểm tra `GET /api/health`.

### 2. Frontend

```bash
cd frontend
cp .env.local.example .env.local
npm install
npm run dev
```

App chạy tại http://localhost:3000.

`NEXT_PUBLIC_API_URL` và `NEXT_PUBLIC_SOCKET_URL` trong `.env.local` trỏ về backend local (đã có sẵn trong file example).

## Các nhóm API chính (`backend/src/routes/index.js`)

| Base Path | Chức năng chính |
|---|---|
| `/api/auth`, `/api/users` | Đăng nhập, Google OAuth2 (kiểm tra `aud`/`email_verified`), OTP Email 2 bước (`register-request-otp`, `register-verify-otp`, `forgot-password-request-otp`, `forgot-password-verify-otp`, `reset-password`, `resend-otp`), xác minh & khôi phục mật khẩu qua Firebase Phone SMS (`phone/check-available`, `phone/verify`, `forgot-password-phone/check`, `forgot-password-phone/verify`), `me`, `profile`, `change-password` (thu hồi phiên cũ qua `tokenVersion`; `/register` cũ trả `410`) |
| `/api/rooms` | Danh sách phòng công khai, tạo phòng (`/create`), tham gia (`/join`), rời phòng (`/leave`, `/:roomCode/leave`), chi tiết `/:roomCode` (yêu cầu đăng nhập & ACL phòng riêng tư), cài đặt `/:roomCode/settings` |
| `/api/livekit` | Cấp LiveKit WebRTC token theo ACL & tư cách thành viên phòng (`OPEN` / `APPROVAL_REQUIRED` / khóa / ban) |
| `/api/ai` | Study AI Tutor, chép lời & tóm tắt biên bản (`@google/genai`, yêu cầu `protect` + `requirePro` + `aiRateLimiter`) |
| `/api/payment` | Gói Pro, tạo URL thanh toán VNPay Sandbox, `vnpay-return`, `vnpay-ipn`, `pro-status` |
| `/api/titles`, `/api/cards` | Bộ sưu tập danh hiệu/quân hàm theo `maxStreak`, giờ học & hạn Pro (`proExpiresAt`), thẻ bài thưởng & đổi VIP nguyên tử |
| `/api/friends`, `/api/messages`, `/api/notifications`, `/api/upload`, `/api/admin` | Kết bạn, chat 1-1/nhóm, thông báo realtime, tải transcript qua `Authorization` header, upload Cloudinary theo ACL phòng và quản trị |

Realtime phòng học (Pomodoro, Whiteboard, Cờ vua, Chat, `totalStudySeconds` & cập nhật `streak`/`maxStreak`) chạy qua Socket.io tại `backend/src/sockets/index.js`.

## Ngữ cảnh dự án, Đồ thị & Công cụ cho Agent

* Ngữ cảnh hệ thống & quy tắc nghiệp vụ cốt lõi: [`GEMINI.md`](./GEMINI.md)
* Đồ thị tri thức mã nguồn: `graphify-out/` ([`GRAPH_REPORT.md`](./graphify-out/GRAPH_REPORT.md)) — cập nhật bằng `graphify update .`
* Quy tắc, kỹ năng & sơ đồ kiến trúc: `.agents/rules/`, `.agents/skills/`, `.agents/workflows/` và `.archify/` (xem [`repo.analysis.html`](./.archify/analysis/analysis/repo.analysis.html))

## Tài liệu thiết kế tích hợp AI (Bước 12 - PTTK HTTT)

* Xem chi tiết thiết kế tính năng AI có trách nhiệm (Study AI Tutor & Tóm tắt biên bản buổi học) tại: [BUOC_12_THIET_KE_AI.md](./BUOC_12_THIET_KE_AI.md)

## Kế hoạch kiểm thử và đảm bảo chất lượng (Bước 13 - PTTK HTTT)

* Xem chi tiết chiến lược kim tự tháp kiểm thử, 30 Test Cases (giá trị biên, bảng quyết định, chuyển trạng thái, RBAC), Ma trận truy vết RTM, DoD và kịch bản UAT tại: [BUOC_13_KE_HOACH_KIEM_THU.md](./BUOC_13_KE_HOACH_KIEM_THU.md)
* Chạy nhanh bộ Unit Test cho các tiện ích lõi của Backend (Node.js built-in test runner, không cần MongoDB):

```bash
cd backend
npm run test:unit
```
