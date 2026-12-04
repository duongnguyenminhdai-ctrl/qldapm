---
name: archify
description: Run Archify architecture diagnosis (code-analysis) or generate interactive diagrams for Virtual Study Room
---

# Workflow: archify

Follow `.agents/skills/archify/SKILL.md` and `D:\aKTS\github\archify-main\archify\SKILL.md`.

- For architecture health / coupling / cycles / hotspots: run `node D:\aKTS\github\archify-main\archify\bin\archify.mjs code-analysis prepare . --out .archify/analysis --language ts --config .agents/skills/archify/analysis.config.json`
- For diagrams (architecture, sequence, workflow, ERD, etc.): author candidate JSON under `.archify/` and run `finalize`.

