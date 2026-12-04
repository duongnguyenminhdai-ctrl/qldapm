---
name: security-audit
description: "Security guidance and vulnerability review (Cloudflare security-audit-skill) for Virtual Study Room (qldapm), using D:\\aKTS\\github\\security-audit-skill-main\\skills\\security-audit."
---

# Security Audit (Project Wrapper Skill)

Dự án sử dụng bộ **Cloudflare `security-audit`** đặt tập trung tại `D:\aKTS\github\security-audit-skill-main\skills\security-audit` để tránh nhân bản ~300 KB tài liệu + validator vào repo.

## Chế độ hoạt động (Bắt buộc)
- **Mặc định (`Guidance mode`):** Khi người dùng hỏi về bảo mật, review một luồng/PR hoặc kiểm tra lỗi cụ thể, chỉ đọc phần liên quan trong skill gốc — **không** tự chạy full 6 pha hay tạo thư mục báo cáo.
- **Toàn diện (`Full audit mode`):** Chỉ chạy đủ 6 pha (`Reconnaissance -> Hunting -> Validation -> Structured output -> Independent verification -> Reporting`) khi người dùng yêu cầu rõ *"security audit codebase / pen-test / full review / xuất báo cáo bảo mật"*. Mặc định dùng profile `quick` (hoặc `scoped run`) cho repo vừa để tối ưu chi phí subagent trừ khi người dùng yêu cầu `standard` / `deep`.

## Companion files phù hợp cho `qldapm`
Đọc `D:\aKTS\github\security-audit-skill-main\skills\security-audit\SKILL.md` trước, kết hợp các tài liệu đúng stack:
- `WEB-PROTOCOL-AND-AUTH.md`: JWT (`HS256`), Google OAuth2, luồng OTP thực qua Google Apps Script (`backend/src/utils/mailer.js`, `authController.js`), rate limit & CORS.
- `CLIENT-SIDE.md`: Next.js 15 / React 19, `IntroGate`, lưu JWT/session phía client, tránh XSS/prototype pollution.
- `PROTOCOLS-RPC-AND-MESSAGING.md`: Socket.io (`backend/src/sockets/index.js`), LiveKit token/room auth, VNPay Sandbox IPN/callback.
- `AI-AND-LLM.md`: AI Tutor (`@google/genai`, `aiTutor.controller.js`) — prompt injection, context leak, quota abuse.
- `DATA-ISOLATION-AND-LIFECYCLE.md`: Phân quyền `USER` / `PRO` / `ADMIN`, IDOR phòng học/ghi chú/bạn bè/danh hiệu.
- `CLOUD-AND-DEPLOYMENT.md` & `SUPPLY-CHAIN-AND-RELEASE.md`: Vercel/Render env, secret hygiene (`.env`, Cloudinary, LiveKit, VNPay keys).

## Ánh xạ Antigravity & Lưu ý Windows
- **Subagent mapping:** `research` agent -> subagent `research`; `general` agent -> subagent `self` (hoặc `define_subagent` tách riêng `hunter` và `verifier`, tuyệt đối không để `hunter` tự verify phát hiện của chính mình).
- **Sandbox trên Windows:** Nếu không có OS container sandbox cô lập (chặn mạng ngoài, env rỗng, target read-only, promote bằng `fstat`/no-follow), **không thực thi code đích** — giữ audit tĩnh (`source-first`) và ghi mọi điểm cần runtime thực tế là `needs_validation`.
- **Schema Validation trên Windows:** Do Node trên Windows không có cờ POSIX `O_NOFOLLOW` / `O_NONBLOCK`, CLI `node validate-*.cjs <file>` sẽ từ chối đọc trực tiếp trên Windows gốc. Hãy validate bằng API xuất sẵn `validateDocument(...)` trong `validate-coverage-ledger.cjs` & `validate-findings.cjs` (hoặc chạy CLI qua WSL).
- **Vị trí output:** Mặc định lưu ngoài repo tại `~/security-audit-skill/qldapm/run-<N>`. Chỉ ghi trong repo tại `.security-audit/` (đã ignore trong `.gitignore` và `.graphifyignore`) nếu người dùng yêu cầu rõ.

