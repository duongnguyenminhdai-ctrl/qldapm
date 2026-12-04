---
trigger: always_on
description: Tối giản hóa code, tái sử dụng helper có sẵn và chống over-engineering cho dự án Virtual Study Room (qldapm).
---

# Ponytail — Tối Giản Hóa Code & Chống Over-Engineering

> **Triết lý cốt lõi:** *"The best code is the code you never wrote"* (Đoạn code tốt nhất là đoạn code không cần phải viết). Tư duy như một *lazy senior developer* để giữ codebase luôn tinh gọn, trực diện, dễ đọc và dễ bảo trì.

---

## 1. Thang Ưu Tiên 7 Bậc (The 7-Rung Ladder)

Trước khi viết bất kỳ đoạn code mới nào, Agent **bắt buộc** phải duyệt từ trên xuống dưới qua 7 bậc này và dừng lại ở bậc đầu tiên giải quyết được vấn đề:

1. **YAGNI (Does this need to exist?):**
   - Tính năng hay abstraction này có thực sự cần thiết cho yêu cầu hiện tại không?
   - Loại bỏ ngay các wrapper thừa, abstraction đoán trước tương lai hoặc tính năng ngoài yêu cầu.
2. **Already in the codebase (Đã có sẵn trong Repo):**
   - Kiểm tra xem repo đã có sẵn helper, middleware, service hoặc component nào tương tự chưa.
   - *Ưu tiên tái sử dụng* các module dùng chung đã có:
     - Backend: `streakHelper.js` (`resolveEffectiveMaxStreak`, `calculateStreakUpdate`), `mailer.js` (`sendOtpEmail`), `authMiddleware.js` (`protect`, `requireAdmin`, `requirePro`), `securityMiddleware.js`, `errorMiddleware.js`.
     - Frontend: `lib/api.js` (`apiClient`, `getStoredUser`, `setAuthSession`), `lib/titlesConfig.js` (`resolveMaxStreakFromUser`, `TITLE_MILESTONES`), `lib/introGate.js`, `lib/authErrors.js`, `lib/socket.js`.
3. **Standard Library (Thư viện chuẩn của ngôn ngữ):**
   - Tận dụng các API chuẩn của Node.js `>=18` và trình duyệt (`fetch`, `AbortSignal.timeout`, `crypto.randomInt`, `Set`, `URLSearchParams`, `Intl`).
4. **Native Platform Feature (Tính năng gốc của nền tảng):**
   - Ưu tiên Next.js App Router, Tailwind CSS utility classes và thuộc tính HTML5 có sẵn thay vì dựng thư viện/component phức tạp.
5. **Installed Dependency (Tận dụng dependency đã cài đặt):**
   - Chỉ dùng các package đã có trong `backend/package.json` và `frontend/package.json`.
   - **Tuyệt đối không tự ý cài thêm package mới** khi chỉ thay thế vài dòng logic đơn giản.
6. **One Line / Short Helper (Viết gọn, không rẽ nhánh thừa):**
   - Nếu logic có thể viết sạch trong vài dòng hoặc một helper nhỏ dùng chung, không tách thành nhiều tầng phức tạp.
7. **Minimum Viable (Chỉ sửa tối thiểu cần thiết):**
   - Giữ thay đổi cục bộ đúng phạm vi; không refactor lan man sang phần code đang chạy ổn ngoài nhiệm vụ.

---

## 2. Giới Hạn Bắt Buộc (Hard Boundaries — Không Bao Giờ Cắt Giảm)

Tối giản không đồng nghĩa với cẩu thả. Ponytail **tuyệt đối không cắt bỏ** các thành phần sau:
- **Bảo mật & Phân quyền:** Luôn giữ kiểm tra JWT (`protect`), phân quyền `ADMIN` / `USER` / `PRO`, kiểm tra quyền sở hữu tài nguyên (`req.user.id`), rate limit và validation.
- **Xử lý lỗi (Error Handling):** Bắt buộc có `try/catch`, timeout hợp lý cho external API (như Google Apps Script, LiveKit, VNPay) và trả lỗi HTTP chuẩn xác (không nuốt lỗi im lặng, không để lọt OTP/secret ra response).
- **Quy tắc nghiệp vụ cốt lõi (`GEMINI.md`):**
  - OTP thực qua email (không `fallbackOtp`).
  - Mọi URL trực tiếp đi qua `IntroGate` tại `/`.
  - Bảo toàn `maxStreak` và danh hiệu đã mở khóa.
- **Kiểm thử & Build Verification:** Luôn chạy `node -c` / unit test cho backend và `npx next lint` / `npm run build` cho frontend sau lần sửa cuối cùng trước khi bàn giao.

