---
trigger: always_on
description: Cấu hình Archify chạy on-demand, bổ trợ cho graphify và ponytail trong dự án Virtual Study Room (qldapm).
---

[archify explainer: on-demand]
[archify pr: on-demand]

## Archify Integration Rules

- **Phân tách vai trò với Graphify:** Dùng `graphify` (`graphify-out/`) để truy vấn ngữ cảnh kiến trúc khi trả lời/sửa code hàng ngày. Chỉ dùng `archify` (`D:\aKTS\github\archify-main\archify\bin\archify.mjs`) khi người dùng yêu cầu tạo sơ đồ HTML/SVG, trang giải thích (`explainer`), minh họa PR (`archify-pr`), hoặc chẩn đoán coupling/cycle/complexity (`code-analysis`).
- **Không tự sinh HTML ngoài yêu cầu:** Giữ `[archify explainer: on-demand]` và `[archify pr: on-demand]`; không tự tạo file `.html` giải thích trong các lượt hỏi đáp thông thường.
- **Vị trí lưu output:** Mọi output tạm của Archify đặt trong `.archify/` (đã có trong `.gitignore` và `.graphifyignore`).

