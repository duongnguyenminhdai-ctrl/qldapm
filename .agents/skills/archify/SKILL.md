---
name: archify
description: "Generate interactive HTML/SVG diagrams (architecture, workflow, sequence, dataflow, lifecycle, ERD, class, tree, timeline, waterfall), one-page explainers, PR diff diagrams (archify-pr), and static codebase Code Analysis (dependency cycles, coupling hubs, complexity hotspots) using the local Archify installation at D:\\aKTS\\github\\archify-main."
---

# Archify (Project Wrapper Skill)

Dự án sử dụng bộ **Archify v3.3.2** đặt tập trung tại `D:\aKTS\github\archify-main` để tránh nhân bản ~23 MB (600+ file) vào repo.

## Khi nào sử dụng
- Khi người dùng yêu cầu **vẽ sơ đồ kiến trúc, luồng xử lý (sequence/workflow/dataflow/lifecycle), ERD MongoDB, hoặc trang tóm tắt/báo cáo HTML/SVG**.
- Khi người dùng yêu cầu **phân tích coupling, dependency cycles, complexity hotspots (`code-analysis`)** hoặc giải thích diff/PR bằng hình ảnh (`archify-pr`).

## Quy trình bắt buộc
1. Đọc hướng dẫn chuẩn tại `D:\aKTS\github\archify-main\archify\SKILL.md` trước khi tạo sơ đồ/explainer/code-analysis (hoặc `D:\aKTS\github\archify-main\archify-pr\SKILL.md` cho PR walkthrough).
2. Chạy CLI bằng đường dẫn tuyệt đối:
   - Core CLI: `node D:\aKTS\github\archify-main\archify\bin\archify.mjs <command>`
   - Code Analysis: `node D:\aKTS\github\archify-main\archify\bin\archify.mjs code-analysis prepare . --out .archify/analysis --language ts --config .agents/skills/archify/analysis.config.json`
   - PR Companion: set `ARCHIFY_BIN=D:\aKTS\github\archify-main\archify\bin\archify.mjs` rồi chạy `node D:\aKTS\github\archify-main\archify-pr\bin\archify-pr.mjs ...`
3. Lưu toàn bộ artifact/output tạm vào thư mục `.archify/` (đã được ignore trong `.gitignore` và `.graphifyignore`), trừ khi người dùng chỉ định xuất ra `report/` hoặc `docs/`.

