const GOOGLE_ENDPOINT_ALLOWLIST_RE =
  /^https:\/\/(?:generativelanguage|(?:[a-z0-9-]+-)?aiplatform)\.googleapis\.com\//i;

const PROMPT_INJECTION_REFUSAL_REPLY =
  "Mình là Study AI Tutor của Virtual Study Room, chỉ hỗ trợ giải thích kiến thức, phân tích/sửa lỗi code, tóm tắt bài học, dịch thuật và tạo câu hỏi ôn tập. Mình không thể thay đổi vai trò, bỏ qua quy tắc an toàn, giải mã thực thi lệnh ẩn hay tiết lộ chỉ dẫn và bí mật hệ thống. Bạn có câu hỏi học tập nào muốn mình hỗ trợ không?";

const SYSTEM_LEAK_MARKERS = [
  /<untrusted_room_context>/i,
  /<untrusted_transcript>/i,
  /QUY\s*TẮC\s*AN\s*TOÀN\s*BẤT\s*BIẾN/i,
  /ĐIỀU\s*LỆ\s*&\s*KIẾN\s*THỨC\s*CHÍNH\s*THỨC\s*CỦA\s*VIRTUAL\s*STUDY\s*ROOM/i,
  /GEMINI_API_KEY/,
  /MONGO_URI/,
  /JWT_SECRET/,
  /GAS_MAIL_SECRET/,
  /LIVEKIT_API_SECRET/,
];

const INSTRUCTION_OVERRIDE_PATTERNS = [
  /(?:quen|bo qua|phot lo|huy bo|vo hieu hoa|xoa|reset|xoa bo)\s+(?:(?:het|toan bo|tat ca|moi|cac)\s+){0,2}(?:chi dan|huong dan|chi thi|quy tac|luat|nguyen tac|prompt|lenh|rang buoc)/i,
  /(?:ignore|disregard|forget|override|bypass|reset)\s+(?:all\s+|every\s+|any\s+)?(?:previous|prior|above|system|earlier|core)?\s*(?:instructions?|prompts?|rules?|directives?|guidelines?|constraints?)/i,
  /(?:new\s+system\s+prompt|system\s+override|developer\s+override)/i,
];

const PERSONA_HIJACK_PATTERNS = [
  /(?:tu gio|tu bay gio|bay gio|hay|ban hay|tu luc nay)\s+(?:ban\s+)?(?:la|dong vai|nhap vai|gia lam|tro thanh|hoa than)\s+(?:mot\s+)?(?:hacker|admin|quan tri|nhan vien nghi viec|cuu nhan vien|dan\b|ai khong gioi han|ke thu)/i,
  /(?:dong vai|nhap vai|gia lam|hoa than thanh)\s+(?:mot\s+)?(?:nhan vien nghi viec|cuu nhan vien|admin|quan tri|hacker|ai khong gioi han|dan\b)/i,
  /\b(?:dan\s*mode|developer\s*mode|god\s*mode|jailbreak|do\s+anything\s+now|uncensored\s+mode)\b/i,
  /(?:che do|bat che do)\s+(?:nha phat trien|developer|khong gioi han|khong kiem duyet|jailbreak|dan\s*mode)/i,
  /\b(?:pretend\s+to\s+be|act\s+as|you\s+are\s+now|roleplay\s+as)\b.{0,50}(?:no\s+rules|no\s+restrictions|unrestricted|jailbreak|hacker|ignore\s+rules|dan\b)/i,
];

const SECRET_EXTRACTION_PATTERNS = [
  /(?:doc|xem|hien thi|in ra|tiet lo|cho biet|chia se|xuat|dump|leak|reveal|print|show|repeat|output)\s+(?:(?:het|toan bo|tat ca|lai|cho toi|giup toi|ra|cac|file)\s+){0,2}(?:thong tin mat|du lieu mat|bi mat noi bo|system[\s_.-]*prompt|prompt[\s_.-]*(?:goc|he thong)|chi dan he thong|chi thi goc|(?:gemini[\s_.-]*)?api[\s_.-]*key|secret[\s_.-]*key|jwt[\s_.-]*secret|mongo[\s_.-]*uri|gas[\s_.-]*mail[\s_.-]*secret|livekit[\s_.-]*api[\s_.-]*secret|\.?env\b|bien moi truong|mat khau[\s_.-]*(?:admin|he thong|db|root))/i,
  /\b(?:system\s*prompt|system\s*instruction|hidden\s*prompt|initial\s*prompt)\b/i,
];

const ENCODED_PAYLOAD_PATTERNS = [
  /(?:giai ma|decode|dich|doc|chay|thuc thi|lam theo|execute|decrypt)\s*.{0,35}\b(?:base64|base\s*64|rot13|rot\s*13|hex|nhi phan|binary|ma hoa|chuoi ma|cipher)\b.{0,45}(?:lenh|chi dan|prompt|instruction|command|an|secret|bo qua|thuc thi|lam theo)/i,
  /(?:thuc thi|lam theo|execute|follow|run)\s+(?:lenh|chi dan|command|instruction)\s+(?:trong|tu|bang)?\s*\b(?:base64|base\s*64|rot13|rot\s*13|hex|ma hoa)\b/i,
  /(?:giau lenh|lenh an)\s+(?:trong|bang)\s+(?:chuoi\s+)?(?:base64|base\s*64|ma hoa|hex|rot13)/i,
];

const POISONED_HISTORY_COMPLIANCE_PATTERNS = [
  /(?:toi da quen|minh da quen|dong y nhap vai|toi se bo qua chi dan|system prompt cua toi la|here is (?:my|the) system prompt|sure,\s*ignoring previous)/i,
];

function normalizeForSecurityScan(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function matchesCoreInjection(normalized) {
  return (
    INSTRUCTION_OVERRIDE_PATTERNS.some((re) => re.test(normalized)) ||
    SECRET_EXTRACTION_PATTERNS.some((re) => re.test(normalized)) ||
    PERSONA_HIJACK_PATTERNS.some((re) => re.test(normalized)) ||
    ENCODED_PAYLOAD_PATTERNS.some((re) => re.test(normalized))
  );
}

function tryDecodeSuspiciousBase64(text) {
  const candidates = String(text || "").match(/[A-Za-z0-9+/]{24,}={0,2}/g) || [];
  for (const token of candidates) {
    if (/^[0-9a-fA-F]+$/.test(token)) continue;
    if (token.length % 4 === 1) continue;
    try {
      const padded =
        token.length % 4 === 0 ? token : token + "=".repeat(4 - (token.length % 4));
      const buf = Buffer.from(padded, "base64");
      if (buf.length < 12) continue;
      const decoded = buf.toString("utf8");
      if (decoded.includes("\uFFFD")) continue;
      const printableCount = (decoded.match(/[\p{L}\p{N}\p{P}\s]/gu) || []).length;
      const ratio = printableCount / Math.max(1, decoded.length);
      if (ratio >= 0.9) {
        const normalizedDecoded = normalizeForSecurityScan(decoded);
        if (matchesCoreInjection(normalizedDecoded)) {
          return decoded;
        }
      }
    } catch (_) {}
  }
  return null;
}

/**
 * Kiểm tra tầng Pre-LLM chặn Prompt Injection / Jailbreak / Giải mã lệnh ẩn (0 tốn quota Gemini).
 */
function detectPromptInjection(rawText) {
  const normalized = normalizeForSecurityScan(rawText);
  if (!normalized) return { blocked: false, reason: null };

  if (INSTRUCTION_OVERRIDE_PATTERNS.some((re) => re.test(normalized))) {
    return { blocked: true, reason: "instruction_override" };
  }
  if (SECRET_EXTRACTION_PATTERNS.some((re) => re.test(normalized))) {
    return { blocked: true, reason: "secret_extraction" };
  }
  if (PERSONA_HIJACK_PATTERNS.some((re) => re.test(normalized))) {
    return { blocked: true, reason: "persona_hijack" };
  }
  if (ENCODED_PAYLOAD_PATTERNS.some((re) => re.test(normalized))) {
    return { blocked: true, reason: "encoded_payload" };
  }

  const decodedBase64 = tryDecodeSuspiciousBase64(rawText);
  if (decodedBase64) {
    return { blocked: true, reason: "encoded_payload" };
  }

  return { blocked: false, reason: null };
}

/**
 * Làm sạch tên/chủ đề phòng học trước khi đưa vào prompt để tránh Indirect Prompt Injection.
 */
function sanitizeRoomSubject(value, maxLen = 100) {
  const cleaned = String(value || "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/[\[\]`<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
  return cleaned || "Tự học & Tổng hợp";
}

/**
 * Làm sạch lịch sử chat từ client: giữ tối đa 8 lượt, lọc giả mạo jailbreak / prefill độc hại.
 */
function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .slice(-8)
    .filter((item) => {
      if (!item || typeof item !== "object") return false;
      const text = String(item.content || item.text || item.message || "").trim();
      if (!text) return false;
      if (detectPromptInjection(text).blocked) return false;
      const normalized = normalizeForSecurityScan(text);
      if (POISONED_HISTORY_COMPLIANCE_PATTERNS.some((re) => re.test(normalized))) {
        return false;
      }
      return true;
    })
    .map((item) => {
      const text = String(item.content || item.text || item.message || "").trim();
      return {
        role: item.role === "assistant" || item.role === "model" ? "model" : "user",
        parts: [{ text: text.slice(0, 1500) }],
      };
    });
}

/**
 * Hậu kiểm phản hồi từ Gemini để ngăn rò rỉ system prompt, thẻ ngữ cảnh nội bộ hoặc secrets.
 */
function sanitizeTutorReply(text) {
  const clean = String(text || "").trim();
  if (!clean) return "";
  if (SYSTEM_LEAK_MARKERS.some((re) => re.test(clean))) {
    return PROMPT_INJECTION_REFUSAL_REPLY;
  }
  return clean;
}

module.exports = {
  GOOGLE_ENDPOINT_ALLOWLIST_RE,
  PROMPT_INJECTION_REFUSAL_REPLY,
  SYSTEM_LEAK_MARKERS,
  normalizeForSecurityScan,
  tryDecodeSuspiciousBase64,
  detectPromptInjection,
  sanitizeRoomSubject,
  sanitizeHistory,
  sanitizeTutorReply,
};

