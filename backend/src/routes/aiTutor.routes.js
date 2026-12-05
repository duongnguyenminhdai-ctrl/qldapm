const express = require("express");
const {
  askAITutor,
  transcribeAudio,
  summarizeTranscript,
} = require("../controllers/aiTutor.controller");
const { protect, requirePro } = require("../middlewares/authMiddleware");
const { aiRateLimiter } = require("../middlewares/securityMiddleware");

const router = express.Router();

// Yêu cầu xác thực token, kiểm tra quyền VIP và giới hạn tần suất gọi Gemini AI (20 req/phút)
router.use(protect);
router.use(requirePro);
router.use(aiRateLimiter);

// POST /api/ai/tutor
router.post("/tutor", askAITutor);

// POST /api/ai/transcribe-audio (chép lời đoạn âm thanh bằng Gemini)
router.post("/transcribe-audio", transcribeAudio);

// POST /api/ai/summarize-transcript (tóm tắt biên bản buổi học)
router.post("/summarize-transcript", summarizeTranscript);

module.exports = router;
