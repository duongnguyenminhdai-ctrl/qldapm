---
trigger: always_on
description: Cấu hình Cloudflare security-audit chạy ở Guidance mode mặc định, tách vai trò với ponytail, graphify và archify trong qldapm.
---

## Security Audit Integration Rules

- **Chế độ mặc định (`Guidance mode`):** Không tự động kích hoạt quy trình Full Audit 6 pha hoặc sinh thư mục/báo cáo (`architecture.md`, `coverage-ledger.json`, `findings.json`, `REPORT.md`) trừ khi người dùng yêu cầu rõ *"security audit codebase / pen-test / full security review / xuất báo cáo bảo mật"*.
- **Phân tách vai trò công cụ:**
  - `ponytail`: Giữ code tối giản, không over-engineer.
  - `graphify` (`graphify-out/`): Tra cứu kiến trúc & quan hệ code hàng ngày.
  - `archify` (`.archify/`): Chẩn đoán coupling/cycle/complexity & vẽ sơ đồ HTML/SVG theo yêu cầu.
  - `security-audit` (`D:\aKTS\github\security-audit-skill-main\skills\security-audit`): Soi lỗ hổng vượt trust boundary, đối chứng độc lập giữa `hunter` và `verifier` (`self` / `research`), luôn kiểm tra evidence nguồn thật, không thổi phồng checklist thành lỗ hổng.
- **An toàn thực thi & vị trí lưu output:** Không chạy PoC động ngoài sandbox cô lập; không đọc/ghi hay đẩy secret thật ra báo cáo. Nếu lưu output audit trong repo theo yêu cầu người dùng, chỉ lưu vào `.security-audit/`.

