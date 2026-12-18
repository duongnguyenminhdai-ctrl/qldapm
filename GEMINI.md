# Virtual Study Room (`qldapm`) — Hướng dẫn dự án cho Agent

> Tài liệu chuẩn giúp agent nắm nhanh kiến trúc, quy tắc nghiệp vụ, bảo mật và lệnh kiểm thử ngay khi bắt đầu phiên làm việc. Trả lời người dùng bằng **tiếng Việt**.

---

## 1. Kiến trúc & Stack công nghệ
- **Frontend (`frontend/`):** Next.js 15 (App Router) + React 19 + TailwindCSS + LiveKit (`@livekit/components-react`, `livekit-client`) + `socket.io-client` + Three.js (`@react-three/fiber`, `@react-three/drei`), deploy **Vercel**.
- **Backend (`backend/`):** Node.js (`>=18`) + Express + Mongoose (MongoDB Atlas) + Socket.io + JWT (`HS256`) + `livekit-server-sdk` + Cloudinary + Google Generative AI (`@google/genai`), deploy **Render**.
- **OTP Email Production:** Render Free chặn các cổng SMTP (`25`, `465`, `587`), do đó hệ thống gửi OTP qua **Google Apps Script Web App** (HTTPS cổng `443` với `GAS_MAIL_URL` & `GAS_MAIL_SECRET` trong `backend/src/utils/mailer.js`), ưu tiên trước Resend, Brevo và Nodemailer local.

---

## 2. Bản đồ Modules chính
- **Backend (`backend/src/`):**
  - `server.js`: Khởi tạo Express, CORS (`CLIENT_URL` + `*.vercel.app` + `localhost`), security headers, rate limiters, gọi `mountApiRoutes(app)` và Socket.io (`initSocket` + `setIo`).
  - `routes/index.js`: Entrypoint thống nhất `mountApiRoutes(app)` gắn 12 router domain (`/api/auth`, `/api/users`, `/api/rooms`, `/api/livekit`, `/api/friends`, `/api/messages`, `/api/payment`, `/api/titles`, `/api/upload`, `/api/admin`, `/api/notifications`, `/api/cards`, `/api/ai`) cùng alias trang bị danh hiệu.
  - `routes/authRoutes.js` & `controllers/authController.js`: Đăng nhập, Google OAuth2, đăng ký & quên mật khẩu qua **OTP thực**, `syncUserStreak`, `formatUser`.
  - `utils/mailer.js`: Gửi email OTP (ưu tiên 1: Google Apps Script HTTPS `443`).
  - `utils/streakHelper.js`: Tính streak theo giờ Việt Nam (`GMT+7`), `getStreakFromUnlockedTitles`, `resolveEffectiveMaxStreak`, `calculateStreakUpdate`, `applyStreakUpdate`.
  - `controllers/title.controller.js` & `constants/titles.js`: Mở khóa & trang bị danh hiệu/quân hàm theo `maxStreak`, tổng giờ học và gói Pro.
  - `sockets/index.js` & `sockets/whiteboard.socket.js`: Phòng học realtime, Pomodoro, whiteboard, cờ vua, chat, đếm `totalStudySeconds`, thưởng thẻ bài và cập nhật `streak` / `maxStreak`.
- **Frontend (`frontend/`):**
  - `app/layout.js`, `components/landing/IntroGate.jsx`, `lib/introGate.js`: Bắt buộc mọi URL nhập trực tiếp đi qua màn hình Intro tại `/` và chỉ chuyển tiếp khi bấm nút hoặc cuộn xuống trên Intro (giữ ngoại lệ VNPay callback `/payment/result` khi có `vnp_TxnRef` & `vnp_SecureHash`).
  - `app/page.jsx`, `app/intro2/page.jsx` & `components/landing/intro2/Intro2Experience.jsx`: Màn hình Intro chính là kệ sách 3D (`Intro2Experience` — đồng thời giữ nguyên route `/intro2` và `components/landing/CinematicIntro.jsx`; không auto-redirect khi vừa tải trang).
  - `components/auth/`: `AuthSceneLayout.jsx`, `LoginForm.jsx`, `RegisterForm.jsx`, `ForgotPasswordForm.jsx`, `GoogleAuthButton.jsx`, `OtpInput.jsx`.
  - `app/dashboard/page.js` & `components/landing/BookShowcaseHome.jsx`: Sảnh sách chính sau khi đăng nhập.
  - `components/titles/TitlesModal.jsx`, `lib/titlesConfig.js`, `components/profile/ProfileClient.jsx`, `components/home/HomeBentoGrid.jsx`: Hiển thị `streak`, `maxStreak` (Streak cao nhất) và bộ sưu tập danh hiệu.
  - `app/room/[roomCode]/page.js` & `components/room/RoomLayout.jsx`: Phòng học nhóm video/mic/whiteboard/chat/AI Tutor.

---

## 3. Quy tắc nghiệp vụ cốt lõi
1. **OTP thực 100% — Không fallback tự điền:**
   - Các luồng `registerRequestOtp`, `forgotPasswordRequestOtp`, `resendOtp` chỉ tạo/cập nhật `OtpVerification` sau khi `sendOtpEmail` gửi thành công. Tuyệt đối **không** trả `fallbackOtp` ra response hay tự điền trên UI; nếu lỗi gửi mail trả HTTP `503`.
   - `OtpVerification.type` hỗ trợ đủ `["REGISTER", "RESET_PASSWORD", "RESET_TOKEN"]`.
2. **Luồng Intro Gate tại `/`:**
   - Mọi truy cập URL trực tiếp (`/login`, `/register`, `/dashboard`, `/profile`, `/admin`, `/room/...`) khi chưa qua Intro đều chuyển về `/`.
   - Không tự động redirect khỏi `/` khi vừa tải trang; chỉ mở khóa `introGate` khi người dùng bấm nút chuyển tiếp trên màn hình Intro (`Intro2Experience` / `CinematicIntro`).
   - Sau khi qua Intro và đăng nhập (kể cả Google Sign-In), điều hướng thẳng tới `/dashboard` (hoặc `callbackUrl` hợp lệ khác `/`).
3. **Streak & Streak cao nhất (`maxStreak`):**
   - `streak` là chuỗi ngày liên tục hiện tại (reset về `1` nếu bỏ lỡ >= 1 ngày); `maxStreak` là kỷ lục cao nhất từng đạt và không bao giờ bị giảm khi reset `streak`.
   - Danh hiệu/mốc streak đã mở khóa vĩnh viễn không bị khóa lại khi `streak` tụt xuống `1`. Mọi tính toán `maxStreak` dùng nguồn chuẩn `resolveEffectiveMaxStreak` (backend) và `resolveMaxStreakFromUser` (frontend).

---

## 4. Quy tắc làm việc, Bảo mật & Kiểm thử
- **Bảo mật & Git:** Tuyệt đối **không** commit `backend/.env`, `frontend/.env.local`, hoặc bất kỳ token/API key bí mật nào. **Không tự ý chạy `git push`** khi người dùng chưa yêu cầu rõ ràng, và không gộp các file tài liệu nháp hoặc thay đổi ngoài phạm vi vào commit.
- **Tối giản & Tái sử dụng:** Tuân thủ rule `ponytail.md` trong `.agents/rules/`.
- **Knowledge Graph & Sơ đồ/Chẩn đoán kiến trúc:** Tra cứu kiến trúc qua `graphify` (`graphify-out/`). Khi người dùng yêu cầu vẽ sơ đồ HTML/SVG hoặc chẩn đoán coupling/cycle/complexity, dùng skill `archify` (`.agents/skills/archify/SKILL.md`, output đặt trong `.archify/`).
- **Kiểm toán bảo mật (`security-audit`):** Dùng skill `security-audit` (`.agents/skills/security-audit/SKILL.md`, rule `.agents/rules/security-audit.md`) trỏ tới `D:\aKTS\github\security-audit-skill-main\skills\security-audit`; mặc định chạy `Guidance mode` và chỉ lưu output trong repo vào `.security-audit/` khi được yêu cầu.
- **Đồng bộ ngữ cảnh dự án:** Sau khi hoàn tất thay đổi lớn về nghiệp vụ, API hoặc kiến trúc, cập nhật lại mục 5 của `GEMINI.md`, đồng bộ `README.md` và chạy `graphify update .` (kèm `archify` nếu đổi ranh giới thành phần).
- **Kiểm tra sau khi sửa code:**
  - Backend: chạy `node -c <file>` trên các file `.js` đã sửa và test unit/logic liên quan.
  - Frontend: chạy `npx next lint` (tại `frontend/`) và `npm run build --prefix frontend` (hoặc `cd frontend; npm run build`) để kiểm tra bundle & lỗi SSR/hydration trước khi bàn giao.

---

## 5. Trạng thái dự án & Tài liệu liên quan (Handover Context — `05/12/2026`)
- **IntroGate (`0763ba9`):** Mọi URL trực tiếp (`/login`, `/dashboard`, `/room/...`) đều bị chặn tại `/` qua `IntroGate` và chỉ mở khóa khi bấm nút trên `CinematicIntro` (trừ VNPay return callback có `vnp_TxnRef` & `vnp_SecureHash`).
- **Streak & Danh hiệu (`0ef995b`):** Bổ sung `maxStreak` tách biệt khỏi `streak` hiện tại và dùng `resolveEffectiveMaxStreak` / `resolveMaxStreakFromUser` để danh hiệu đã mở không bị khóa lại khi `streak` tụt về `1`.
- **OTP Email thật (`e957337`, `6ea0ff6`):** Bắt buộc gửi OTP qua Google Apps Script HTTPS `:443`, không fallback OTP; hỗ trợ đầy đủ `REGISTER`, `RESET_PASSWORD`, `RESET_TOKEN`.
- **Kiến trúc & Tài liệu (`d1462f8`, `f6e8e84`, `0cc1057`, `30946f8`):**
  - Đã gom toàn bộ route mounts vào `backend/src/routes/index.js` (`mountApiRoutes(app)`) để xử lý lỗi `coupling/internal-leak` của Archify.
  - Tài liệu thiết kế AI & QA: `BUOC_12_THIET_KE_AI.md`, `BUOC_13_KE_HOACH_KIEM_THU.md`.
  - Bộ sơ đồ Archify V2 (`003000`: kiến trúc, sequence phiên học/OTP, ERD MongoDB) và `code-analysis` đặt trong `.archify/` với `0` lỗi cấu trúc (`error: 0`).
- **Sửa lỗi E2E & Kiểm toán bảo mật (`05/12/2026`):**
  - Sửa lỗi văng phiên Dashboard khi `/me` gặp lỗi tạm thời/`authRateLimiter`, và giữ xác thực `Authorization`/`attachBeaconToken` khi rời phòng (`fetch keepalive` / `sendBeacon`).
  - Hoàn tất kiểm toán `security-audit-skill` (báo cáo ngoài repo) và vá 22 điểm bảo mật + siết `/api/friends/*`: khóa Socket.io handshake/event (`user:authenticate`, DM, `room:*`, `chess_*`, `room:speech-audio-chunk`, thu hồi LiveKit khi kick/ban), bỏ fallback `JWT_SECRET`/`Admin@123`, thêm `tokenVersion`, vô hiệu hóa `/api/auth/register` cũ (`410`), kiểm tra Google `accessToken` `aud`/`email_verified`, khóa ACL `GET /rooms/:roomCode` & upload phòng, kiểm tra sở hữu Cloudinary + xóa `audioUrl` khi thu hồi DM, chuyển `PENDING` VNPay quá hạn sang `EXPIRED` & chống lost-update `exchangeVip`/`proExpiresAt`, kiểm tra `proExpiresAt` cho danh hiệu PRO, gắn `aiRateLimiter` toàn bộ `/api/ai/*`, thêm `frame-ancestors 'self'`/`X-Frame-Options`, và tải transcript qua header `Authorization` + `Blob`.
- **Nâng cấp bảo mật AI, phiên realtime, quản trị & hiệu năng (`16/12/2026`):**
  - **Request Tracing `X-Correlation-Id`:** Thêm `backend/src/utils/correlation.js` (`AsyncLocalStorage`), gắn `correlationMiddleware` + CORS header trên `server.js` và tự động gắn/bắt `X-Correlation-Id` trong `frontend/lib/api.js`.
  - **Khiên bảo vệ AI Tutor, Điều lệ nền tảng & Relay Gemini US (`iad1`):** Thêm `backend/src/config/studyRoomKnowledge.md` (quy tắc Study AI Tutor & kiến thức chuẩn của Virtual Study Room) và `backend/src/utils/aiGuardrail.js` (`detectPromptInjection`, `sanitizeRoomSubject`, `sanitizeHistory`, `sanitizeTutorReply`) tích hợp vào `aiTutor.service.js`, kèm Next.js API Route `frontend/app/api/gemini-proxy/route.js` (`preferredRegion = "iad1"`) làm fallback khi bật `GEMINI_PROXY_URL`.
  - **Thu hồi phiên Realtime đa thiết bị & Gợi ý mật khẩu Google:** Thêm `backend/src/utils/sessionRevocation.js` phát `session:revoked` qua room `user:${userId}` (khi đổi/reset mật khẩu, đổi role, khóa hoặc xóa user), xử lý tại `BannedAccountModal.jsx` + `api.js` + banner thông báo tại `LoginForm.jsx`; thêm `User.hasPassword` + thông báo chuông 1 lần gợi ý tạo mật khẩu cho user Google mới (`/profile?tab=security`).
  - **Admin Khóa có thời hạn, Xóa mềm 7 ngày & Thống kê doanh thu theo lịch:** Bổ sung `banExpiresAt`/`deletedAt`/`scheduledPurgeAt` trên `User.js`, API `GET /api/admin/revenue-analytics`, `PUT /api/admin/users/:id/lock`, `POST /api/admin/users/:id/restore`, `DELETE /api/admin/users/:id` (`soft-delete` / `permanent`), cùng `AdminRevenueAnalytics.jsx` và modal khóa có thời hạn tại `AdminUsersTab.jsx`.
  - **Băng chuyền mở thẻ bài học giả + Tối ưu WebP & GPU:** Thêm `frontend/lib/cardRouletteMechanics.js` nâng cấp `CardDrawModal.jsx` sang hiệu ứng băng chuyền trượt ngang `requestAnimationFrame` + Web Audio `tick` + nút bỏ qua; chuyển 8 ảnh thẻ bài sang `.webp` (giảm từ `69.15 MB` -> `2.10 MB`), đổi `overflow-x: hidden` gốc sang `overflow-x: clip` và lược bỏ `will-change` tĩnh dư thừa.
  - **Docker Compose cục bộ (`docker-compose.yml`):** Chạy trọn bộ `mongodb:7` + `backend` + `frontend` bằng 1 lệnh `docker compose up --build -d` (kèm `backend/Dockerfile`, `frontend/Dockerfile` và `.dockerignore`).
  - **Xác minh SĐT bằng Firebase Phone Auth SMS & Khôi phục mật khẩu qua SMS + Tinh chỉnh UI Light Mode / Modal:** Thêm `backend/src/utils/firebaseAdmin.js`, trường `phoneVerified`/`phoneVerifiedAt` + partial unique index trên `User.js`, 4 API xác minh & quên mật khẩu qua SMS (`/api/auth/phone/check-available`, `/api/auth/phone/verify`, `/api/auth/forgot-password-phone/check`, `/api/auth/forgot-password-phone/verify`), thông báo chuông nhắc xác minh SĐT (`PHONE_VERIFY_REMINDER`), cùng `frontend/lib/firebase.js`, `PhoneVerificationBox.jsx`, tab SĐT trên `ForgotPasswordForm.jsx`, sửa tràn ngang modal (`VipStatusModal`, `CardDetailModal`, `PricingModal`), tương phản Markdown V AI ở Light Mode (`MarkdownContent.jsx`, `VAIChatSection.jsx`) và responsive topbar (`BookShowcaseHome.jsx`).
  - **Thay thế Intro chính tại `/` sang kệ sách 3D (`Intro2Experience`):** Dùng `Intro2Experience` làm màn hình Intro mặc định trên `/` (giữ nguyên không xóa `/intro2` và `CinematicIntro.jsx`), đồng bộ `IntroGate`, `e2e-ci.mjs`, bìa minh họa Dark Academia `.webp`, xóa khung vuông / nút play và sửa click trực tiếp vùng **MỞ XEM**.
- **Kiểm toán bảo mật `run-2`, Đồng bộ Dark/Light UI & Chuẩn hóa Tailwind v3.4.17 (`19/12/2026`):**
  - **Bảo mật (`security-audit` `run-2` — đóng 20/20 lỗ hổng P0–P3 & commerce/infra hardening):** Gỡ bỏ fallback 60s trong `registerVerifyOtp`, khóa replay/cross-flow `Firebase Phone idToken` (`FIREBASE_PHONE_USED` TTL + `sign_in_provider === "phone"`), siết atomic `$inc` chống brute-force OTP/login, cưỡng chế kiểm tra live `tokenVersion`/khóa/xóa + thu hồi LiveKit (`ttl: 15m`, `removeParticipant`/`deleteRoom`) trên Socket.io & Admin, cô lập Cloudinary theo `virtual_study_room/u_<userId>` kèm kiểm tra sở hữu trước mọi `destroy`, khóa phòng cờ vua/rời phòng/private room broadcast & strip `email` PII, siết kết bạn/DM/AI transcribe (`audio/*`, 5.5MB, 3 models)/upload rate limit & chặn SVG, `timingSafeEqual` VNPay + `docker-compose.yml` bind `127.0.0.1:27017` (`60/60` backend smoke PASS).
  - **UI Dark/Light & Tailwind v3.4.17 (`C1`–`C4`, `M1`–`M7`, `m1`–`m2`):** Sửa Auth Day Mode (`AuthSceneContext` đồng bộ `next-themes`, bỏ CSS Module hashing lỗi, tách ID `#login-email`/`#login-password` vs `#register-*` + `inert` và đồng bộ `e2e-ci.mjs`), giới hạn `Escape` blocker của `BannedAccountModal` khi mở, portal toàn bộ Admin modal khỏi stacking context Sidebar, sửa chồng lấn `RoomSidePanel` (dock desktop + 5 tab gọn) & `ChessStage`, sửa tràn pill `PricingModal`/`AmbientSoundWidget`, thêm `<ThemeToggle />` + chống chồng badge Email trên `/profile`, hoàn thiện Light Mode Warm Linen cho toàn bộ trang/modal/chat và xử lý triệt để `0` lớp Tailwind v3/v4 bị rơi (kể cả `./constants/**` trong `tailwind.config.js`; `14/14` Next.js build & Playwright E2E Dark/Light PASS).

