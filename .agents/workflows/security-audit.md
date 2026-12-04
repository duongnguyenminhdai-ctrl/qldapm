---
name: security-audit
description: Run security review or Cloudflare 6-phase security audit for Virtual Study Room (qldapm)
---

# Workflow: security-audit

Follow `.agents/skills/security-audit/SKILL.md` and `D:\aKTS\github\security-audit-skill-main\skills\security-audit\SKILL.md`.

- **Focused check (Guidance mode):** Inspect the requested auth, OTP, Socket.io, LiveKit, VNPay, or AI Tutor surface against the matching companion guide (`WEB-PROTOCOL-AND-AUTH.md`, `CLIENT-SIDE.md`, `PROTOCOLS-RPC-AND-MESSAGING.md`, `AI-AND-LLM.md`, `DATA-ISOLATION-AND-LIFECYCLE.md`) without generating audit ledger/report artifacts.
- **Full 6-phase audit:** Use `profile: quick` (or scoped paths) unless `standard`/`deep` is requested, keep `hunter` and `verifier` strictly separate (`research` / `self`), validate outputs via `validateDocument(...)` from `validate-coverage-ledger.cjs` & `validate-findings.cjs`, and write artifacts to `~/security-audit-skill/qldapm/run-<N>` (or `.security-audit/` only when asked).

