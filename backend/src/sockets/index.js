const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const Room = require("../models/Room");
const User = require("../models/User");
const RoomFile = require("../models/RoomFile");
const Message = require("../models/Message");
const Conversation = require("../models/Conversation");
const Notification = require("../models/Notification");
const jwt = require("jsonwebtoken");
const { RoomServiceClient } = require("livekit-server-sdk");
const {
  getRoomDrawings,
  getRoomImages,
  deleteRoom: deleteWhiteboardRoom,
  registerWhiteboardHandlers,
} = require("./whiteboard.socket");
const {
  cleanupRoomFiles,
  extractSafeCloudinaryPublicId,
  isOwnedCloudinaryAsset,
  getCloudinaryAssetOwner,
} = require("../utils/roomCleanup");
const cloudinary = require("../config/cloudinary");
const { createAndSendNotification, sendNotificationToMultiple } = require("../services/notification.service");
const { calculateStreakUpdate, getVietnamDateString } = require("../utils/streakHelper");
const { transcribeAudioWithGemini } = require("../services/aiTutor.service");
const { fixUtf8FileName } = require("../utils/fileEncoding");
const {
  getJwtSecret,
  getUserCachedStatus,
  resolveActiveLockStatus,
} = require("../middlewares/authMiddleware");

const PUBLIC_ROOM_USER_SELECT = "name avatar isPro title equippedTitle";
const MAX_TRANSCRIPT_SEGMENT_LEN = 2000;
const MAX_TRANSCRIPT_SEGMENTS_PER_USER = 2000;
const MAX_TRANSCRIPT_BYTES_PER_USER = 500 * 1024; // 500KB
const MAX_TRANSCRIPT_SEGMENTS_PER_MIN = 60;
const ALLOWED_AUDIO_MIME_TYPES = new Set([
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/flac",
  "audio/aac",
]);

const isUserProActive = (user) =>
  Boolean(
    user &&
      (user.role === "ADMIN" ||
        (user.isPro && (!user.proExpiresAt || new Date() <= new Date(user.proExpiresAt))))
  );

const isUserActiveAccount = (user) =>
  Boolean(
    user &&
      user.status !== "DELETED" &&
      user.status !== "BLOCKED" &&
      !user.isBanned &&
      !user.deletedAt
  );

const normalizeAllowedAudioMime = (rawMime) => {
  if (typeof rawMime !== "string") return null;
  const trimmed = rawMime.trim().toLowerCase();
  if (!trimmed) return "audio/webm";
  const baseMime = trimmed.split(";")[0].trim();
  return ALLOWED_AUDIO_MIME_TYPES.has(baseMime) ? baseMime : null;
};

const shouldBroadcastRoomGlobally = (roomDoc) => Boolean(roomDoc && !roomDoc.isPrivate);

const shouldBroadcastRoomMembersGlobally = (roomDoc) =>
  Boolean(roomDoc && !roomDoc.isPrivate && roomDoc.accessType !== "APPROVAL_REQUIRED");

const emitDashboardRoomMembersSync = (io, roomDoc, roomCodeOverride = null) => {
  if (!io || !roomDoc) return;
  const normalizedCode = String(roomCodeOverride || roomDoc.roomCode || "").trim().toUpperCase();
  if (!normalizedCode) return;
  const participants = Array.isArray(roomDoc.participants) ? roomDoc.participants : [];
  const membersCount = participants.length;
  const hostIdStr = String(roomDoc.hostId?._id || roomDoc.hostId || "");

  if (shouldBroadcastRoomMembersGlobally(roomDoc)) {
    io.except(normalizedCode).emit("room:members-sync", {
      roomCode: normalizedCode,
      participants,
      membersCount,
    });
  } else if (shouldBroadcastRoomGlobally(roomDoc)) {
    // Phòng công khai yêu cầu xét duyệt: chỉ đồng bộ sĩ số ra Dashboard, không lộ danh sách thành viên
    io.except(normalizedCode).emit("room:members-sync", {
      roomCode: normalizedCode,
      membersCount,
    });
  }

  // Luôn đồng bộ đầy đủ cho chính chủ phòng khi đang ở ngoài phòng (Dashboard), kể cả phòng riêng tư / xét duyệt
  if (hostIdStr && !shouldBroadcastRoomMembersGlobally(roomDoc)) {
    io.to(`user:${hostIdStr}`).except(normalizedCode).emit("room:members-sync", {
      roomCode: normalizedCode,
      participants,
      membersCount,
    });
  }
};

const sanitizePendingList = (pendingMap) =>
  Array.from((pendingMap && pendingMap.values()) || []).map((p) => ({
    userId: String(p.userId || ""),
    name: p.name || "Người dùng",
    avatar: p.avatar || "",
    socketId: p.socketId || "",
    requestedAt: p.requestedAt,
  }));

const emitPendingUpdatedToHost = async (io, roomCode, pendingList, knownHostId = null) => {
  if (!io || !roomCode) return;
  let hostIdStr = knownHostId ? String(knownHostId) : "";
  if (!hostIdStr) {
    const state = roomStates.get(String(roomCode).trim().toUpperCase());
    if (state?.hostId) {
      hostIdStr = String(state.hostId);
    } else {
      try {
        const rDoc = await Room.findOne({ roomCode: String(roomCode).trim().toUpperCase() })
          .select("hostId")
          .lean();
        if (rDoc?.hostId) hostIdStr = String(rDoc.hostId);
      } catch (_) {}
    }
  }
  if (hostIdStr) {
    io.to(`user:${hostIdStr}`).emit("room:pending-updated", {
      roomCode: String(roomCode).trim().toUpperCase(),
      pendingList,
    });
  }
};

// Theo dõi mốc ghi nhận thời gian học gần nhất theo từng userId để chống nhân bản giờ học đa thiết bị & race condition
const lastStudyCreditAtByUser = new Map();
const studyRecordInFlight = new Set();
// Rate limit AI transcription theo userId trên Socket.io (tối đa 25 chunk/phút)
const socketAiRateMap = new Map();
// Rate limit transcript segment theo userId trên Socket.io (tối đa 60 segment/phút)
const socketTranscriptRateMap = new Map();

const checkSocketAiRateLimit = (userId) => {
  const key = String(userId || "");
  if (!key) return false;
  const now = Date.now();
  const windowMs = 60 * 1000;
  const record = socketAiRateMap.get(key) || { count: 0, resetTime: now + windowMs };
  if (now > record.resetTime) {
    record.count = 1;
    record.resetTime = now + windowMs;
  } else {
    record.count += 1;
  }
  socketAiRateMap.set(key, record);
  return record.count <= 25;
};

const checkSocketTranscriptRateLimit = (userId) => {
  const key = String(userId || "");
  if (!key) return false;
  const now = Date.now();
  const windowMs = 60 * 1000;
  const record = socketTranscriptRateMap.get(key) || { count: 0, resetTime: now + windowMs };
  if (now > record.resetTime) {
    record.count = 1;
    record.resetTime = now + windowMs;
  } else {
    record.count += 1;
  }
  socketTranscriptRateMap.set(key, record);
  return record.count <= MAX_TRANSCRIPT_SEGMENTS_PER_MIN;
};

const appendUserTranscriptSegment = (state, userId, segment) => {
  if (!state || !userId || !segment) return false;
  if (!state.userTranscripts) state.userTranscripts = new Map();
  if (!state.userTranscriptBytes) state.userTranscriptBytes = new Map();

  const key = String(userId);
  if (!state.userTranscripts.has(key)) {
    state.userTranscripts.set(key, []);
    state.userTranscriptBytes.set(key, 0);
  }
  const list = state.userTranscripts.get(key);
  const currentBytes = state.userTranscriptBytes.get(key) || 0;
  const segBytes = Buffer.byteLength(String(segment.text || ""), "utf8") + 64;

  if (list.length >= MAX_TRANSCRIPT_SEGMENTS_PER_USER) return false;
  if (currentBytes + segBytes > MAX_TRANSCRIPT_BYTES_PER_USER) return false;

  list.push(segment);
  state.userTranscriptBytes.set(key, currentBytes + segBytes);
  return true;
};

/**
 * Đối chiếu mảng Room.participants trong MongoDB với các socket thực sự đang sống trong phòng.
 * Chỉ xóa participant "ma" khi:
 *  - Không có socket đang kết nối trong room
 *  - Không nằm trong extraKeepUserIds (người đang vào/đọc phòng)
 *  - Không nằm trong disconnectGraceTimers (đang F5 / reconnect)
 *  - joinedAt đã quá 30 giây (không đụng người vừa gọi REST join trên 4G chậm)
 *  - Server đã chạy >= 20 giây (tránh quét nhầm trong tích tắc restart)
 */
async function pruneStaleParticipants(io, roomDoc, extraKeepUserIds = []) {
  if (!roomDoc || !Array.isArray(roomDoc.participants) || roomDoc.participants.length === 0) {
    return roomDoc?.participants || [];
  }
  const normalizedCode = String(roomDoc.roomCode || "").trim().toUpperCase();
  if (!io || !normalizedCode || process.uptime() < 20) {
    return roomDoc.participants;
  }

  let liveUserIds = new Set();
  try {
    const socketsInRoom = await io.in(normalizedCode).fetchSockets();
    for (const s of socketsInRoom) {
      const sid = String(s.userData?.id || s.userData?._id || s.userId || s.authUserId || "");
      if (sid) liveUserIds.add(sid);
    }
  } catch (_) {
    return roomDoc.participants;
  }

  const keepSet = new Set((extraKeepUserIds || []).map((id) => String(id || "")).filter(Boolean));
  const now = Date.now();
  const kept = [];
  const staleUserIds = [];
  const seen = new Set();

  for (const p of roomDoc.participants) {
    const pUid = String(p?.userId?._id || p?.userId || "");
    if (!pUid || seen.has(pUid)) continue;
    seen.add(pUid);

    const joinedMs = p?.joinedAt ? new Date(p.joinedAt).getTime() : 0;
    const isRecentlyJoined = joinedMs > 0 && now - joinedMs < 30000;
    const inGrace = disconnectGraceTimers.has(`${normalizedCode}_${pUid}`);

    if (liveUserIds.has(pUid) || keepSet.has(pUid) || inGrace || isRecentlyJoined) {
      kept.push(p);
    } else {
      staleUserIds.push(pUid);
    }
  }

  if (staleUserIds.length > 0) {
    try {
      await Room.updateOne(
        { _id: roomDoc._id },
        { $pull: { participants: { userId: { $in: staleUserIds } } } }
      );
      staleUserIds.forEach((uid) => {
        removeParticipantFromLiveKit(normalizedCode, uid).catch(() => {});
      });
      console.log(
        `[RoomReconcile] Đã dọn ${staleUserIds.length} user ma khỏi phòng ${normalizedCode}:`,
        staleUserIds
      );
    } catch (err) {
      console.warn(`[RoomReconcile] Lỗi dọn user ma phòng ${normalizedCode}:`, err.message);
    }
    roomDoc.participants = kept;
  }

  return kept;
}

let cachedLiveKitRoomService = null;
let cachedLiveKitKey = "";

const getLiveKitRoomService = () => {
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  const rawUrl = process.env.LIVEKIT_URL;
  if (!apiKey || !apiSecret || !rawUrl) return null;

  const key = `${rawUrl}|${apiKey}|${apiSecret}`;
  if (!cachedLiveKitRoomService || cachedLiveKitKey !== key) {
    const hostUrl = rawUrl.replace(/^wss:\/\//i, "https://").replace(/^ws:\/\//i, "http://");
    cachedLiveKitRoomService = new RoomServiceClient(hostUrl, apiKey, apiSecret);
    cachedLiveKitKey = key;
  }
  return cachedLiveKitRoomService;
};

const removeParticipantFromLiveKit = async (roomCode, targetUserId) => {
  const roomService = getLiveKitRoomService();
  if (!roomService || !roomCode || !targetUserId) return;

  try {
    const uid = String(targetUserId);
    const participants = await roomService.listParticipants(roomCode);
    const matchingIdentities = (participants || [])
      .map((p) => p?.identity)
      .filter((id) => id && (id === uid || id.startsWith(`${uid}_dev_`)));

    for (const identity of matchingIdentities.length > 0 ? matchingIdentities : [uid]) {
      await roomService.removeParticipant(roomCode, identity).catch(() => {});
    }
  } catch (lkErr) {
    console.warn("[LiveKit] Không thể thu hồi phiên LiveKit khi kick/ban:", lkErr.message);
  }
};

const deleteLiveKitRoom = async (roomCode) => {
  const roomService = getLiveKitRoomService();
  if (!roomService || !roomCode) return;

  try {
    await roomService.deleteRoom(String(roomCode).trim().toUpperCase());
  } catch (lkErr) {
    console.warn("[LiveKit] Không thể đóng phòng trên LiveKit SFU:", lkErr.message);
  }
};

// Quản lý trạng thái realtime trong bộ nhớ (Pomodoro + Lịch sử tin nhắn gần nhất)
const roomStates = new Map();

// Bộ đệm lưu trữ timer ân hạn khi client ngắt kết nối tạm thời (F5 / rớt mạng ngắn)
const disconnectGraceTimers = new Map(); // key: `${normalizedCode}_${userId}` -> timer

// Ghi nhận các phiên tải lại trang (F5) trong vòng 15 giây để tránh chặn nhầm xung đột thiết bị
const recentRefreshSessions = new Map(); // key: `${normalizedCode}_${userId}` -> { tabId, timestamp, socketId }

/**
 * Helper kiểm tra xem một socket có thực sự đang phản hồi (alive) trong trình duyệt hay không.
 * Nếu là F5, trang web cũ đã unload nên socket cũ sẽ không bao giờ phản hồi ack trong 700ms.
 */
function pingSocketLiveness(targetSocket, timeoutMs = 700) {
  return new Promise((resolve) => {
    if (!targetSocket || !targetSocket.connected) {
      return resolve(false);
    }
    let timer = setTimeout(() => {
      resolve(false);
    }, timeoutMs);

    try {
      targetSocket.emit("room:ping-check-alive", {}, (res) => {
        clearTimeout(timer);
        resolve(Boolean(res && res.alive));
      });
    } catch (_) {
      clearTimeout(timer);
      resolve(false);
    }
  });
}

// Bộ đếm timeout 10 phút khi Host rời phòng mà không chỉ định host mới
const hostAbsenceTimers = new Map(); // key: normalizedCode -> { timer, startedAt }

// Bộ đếm timeout 10 phút khi phòng chỉ còn đúng 1 người duy nhất (Empty Room Timeout)
const aloneRoomTimers = new Map(); // key: normalizedCode -> { timer, expiresAt }

// Bộ đếm thời lượng phòng tối đa 24 giờ kể từ createdAt (Max Duration)
const roomMaxDurationTimers = new Map(); // key: normalizedCode -> timer

// Quản lý độc quyền phiên học (Single Active Room Session per user)
const activeRoomSessions = new Map(); // key: userId -> value: { socketId, roomId, roomCode, userAgent }

function getOrCreateRoomState(roomCode) {
  const code = (roomCode || "").trim().toUpperCase();
  if (!roomStates.has(code)) {
    roomStates.set(code, {
      pomodoro: {
        duration: 1500, // 25 phút mặc định
        remaining: 1500,
        isRunning: false,
        mode: "focus",
        timerId: null,
      },
      messages: [],
      notifications: [], // Lưu trữ các thông báo trong phiên phòng học (Tin nhắn, File, Giơ tay)
      userTranscripts: new Map(), // userId -> Array<{ text, speakerName, time, createdAt }> (chép lời RIÊNG BIỆT cho từng VIP)
      titleVisibility: new Map(), // userId -> boolean (true: hiện, false: ẩn)
      raisedHands: new Map(), // userId -> { isHandRaised: boolean, userName: string, raisedAt: number }
      sessionParticipantIds: new Set(),
      pendingRequests: new Map(), // userId -> { userId, name, email, avatar, socketId, requestedAt }
      focusStatuses: new Map(), // userId -> { icon, label }
      pinnedItem: null, // { id, type, senderName, text, fileUrl, fileName, pinnedBy, pinnedAt }
      polls: new Map(), // pollId -> { id, question, options, createdBy, createdAt, totalVotes }
      chess: {
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        history: [],
        whitePlayerId: null,
        blackPlayerId: null,
        whitePlayerName: "",
        blackPlayerName: "",
        gameStatus: "waiting",
        readyPlayers: [],
        winner: null,
        reason: null,
        remainingSeconds: 600,
        timerId: null,
        closingTimerId: null,
        closingSeconds: 60,
      },
    });
  }
  const state = roomStates.get(code);
  if (!state.notifications) state.notifications = [];
  if (!state.userTranscripts) state.userTranscripts = new Map();
  if (!state.sessionParticipantIds) state.sessionParticipantIds = new Set();
  if (!state.pendingRequests) state.pendingRequests = new Map();
  if (!state.focusStatuses) state.focusStatuses = new Map();
  if (state.pinnedItem === undefined) state.pinnedItem = null;
  if (!state.polls) state.polls = new Map();
  if (!state.chess) {
    state.chess = {
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      history: [],
      whitePlayerId: null,
      blackPlayerId: null,
      whitePlayerName: "",
      blackPlayerName: "",
      gameStatus: "waiting",
      readyPlayers: [],
      winner: null,
      reason: null,
      remainingSeconds: 600,
      closingSeconds: 60,
    };
  }
  if (!state.chessTimers) {
    state.chessTimers = {
      timerId: null,
      closingTimerId: null,
      rollTimerId: null,
    };
  }
  return state;
}

/**
 * Trả về đối tượng trạng thái cờ vua thuần túy (primitive / plain JSON),
 * loại bỏ hoàn toàn timerId, circular references hoặc instance object
 */
function getCleanChessState(chessState) {
  if (!chessState) return null;
  return {
    fen: typeof chessState.fen === "string" ? chessState.fen : "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    history: Array.isArray(chessState.history)
      ? chessState.history.map((h) => {
          if (typeof h === "string") return h;
          return {
            from: String(h?.from || ""),
            to: String(h?.to || ""),
            promotion: String(h?.promotion || "q"),
            san: String(h?.san || ""),
          };
        })
      : [],
    whitePlayerId: chessState.whitePlayerId ? String(chessState.whitePlayerId) : null,
    blackPlayerId: chessState.blackPlayerId ? String(chessState.blackPlayerId) : null,
    whitePlayerName: String(chessState.whitePlayerName || ""),
    blackPlayerName: String(chessState.blackPlayerName || ""),
    gameStatus: String(chessState.gameStatus || "waiting"),
    readyPlayers: Array.isArray(chessState.readyPlayers) ? chessState.readyPlayers.map(String) : [],
    winner: chessState.winner ? String(chessState.winner) : null,
    reason: chessState.reason ? String(chessState.reason) : null,
    remainingSeconds: typeof chessState.remainingSeconds === "number" ? chessState.remainingSeconds : 600,
    closingSeconds: typeof chessState.closingSeconds === "number" ? chessState.closingSeconds : 60,
  };
}

/**
 * Thêm thông báo trong phiên phòng học và broadcast realtime tới phòng
 */
function addRoomNotification(roomCode, notif, io) {
  if (!roomCode || !notif) return;
  const state = getOrCreateRoomState(roomCode);
  state.notifications.push(notif);
  if (state.notifications.length > 50) state.notifications.shift();
  if (io) {
    io.to((roomCode || "").trim().toUpperCase()).emit("room:notification-new", notif);
  }
}

/**
 * Helper: Ghi nhận thời gian học thực tế vào tài khoản người dùng, tích lũy dailyStudyMinutes và thưởng thẻ bài khi đủ 180 phút
 */
async function recordStudyTime(userId, joinTimestamp, ioInstance = null) {
  const uidStr = String(userId || "");
  if (!uidStr || !joinTimestamp) return;
  if (studyRecordInFlight.has(uidStr)) return;

  const nowMs = Date.now();
  const effectiveStart = Math.max(
    Number(joinTimestamp) || 0,
    lastStudyCreditAtByUser.get(uidStr) || 0
  );
  const studySec = Math.round((nowMs - effectiveStart) / 1000);
  if (studySec < 5 || studySec > 24 * 60 * 60) return;

  lastStudyCreditAtByUser.set(uidStr, nowMs);
  studyRecordInFlight.add(uidStr);

  try {
    const user = await User.findById(uidStr);
    if (!user) return;

    const todayStr = getVietnamDateString();
    const isNewDay = user.dailyStudyDate !== todayStr;
    const baseDailyMinutes = isNewDay ? 0 : user.dailyStudyMinutes || 0;
    const addedMinutes = Math.floor(studySec / 60);
    const nextDailyMinutes = baseDailyMinutes + addedMinutes;

    const updateSet = {
      lastSeen: new Date(),
      lastStudyDate: new Date(),
      dailyStudyDate: todayStr,
      dailyStudyMinutes: nextDailyMinutes,
    };

    const streakUpdate = calculateStreakUpdate(user);
    if (streakUpdate.shouldUpdate) {
      updateSet.streak = streakUpdate.streak;
      updateSet.maxStreak = streakUpdate.maxStreak;
      updateSet.lastActiveDate = streakUpdate.lastActiveDate;
    }

    await User.updateOne(
      { _id: user._id },
      {
        $inc: { totalStudySeconds: studySec },
        $set: updateSet,
      }
    );

    // Thưởng nguyên tử tối đa 1 lượt mở thẻ/ngày khi đạt >= 180 phút
    let updatedDraws = user.cardDraws || 0;
    if (nextDailyMinutes >= 180 && user.lastCardRewardDate !== todayStr) {
      const rewardedUser = await User.findOneAndUpdate(
        {
          _id: user._id,
          lastCardRewardDate: { $ne: todayStr },
          dailyStudyMinutes: { $gte: 180 },
        },
        {
          $inc: { cardDraws: 1 },
          $set: { lastCardRewardDate: todayStr },
        },
        { new: true }
      );

      if (rewardedUser) {
        updatedDraws = rewardedUser.cardDraws || updatedDraws + 1;
        await createAndSendNotification({
          recipientId: user._id,
          type: "CARD_REWARD",
          title: "Thẻ Bài Học Giả",
          message: "Bạn có thể nhận card! Đạt mốc 180 phút học tập hôm nay.",
          link: "/dashboard?openCardModal=true",
        });

        const { getIo } = require("../config/socketInstance");
        const activeIo = ioInstance || getIo();
        if (activeIo) {
          activeIo.to(`user:${user._id}`).emit("card:reward-available", {
            cardDraws: updatedDraws,
            message: "Bạn có thể nhận card!",
          });
          activeIo.to(`user:${user._id}`).emit("card:updated", {
            cardDraws: updatedDraws,
            dailyStudyMinutes: nextDailyMinutes,
          });
        }
      }
    }

    console.log(
      `[Socket] Cong ${studySec}s (${addedMinutes}p) thoi gian hoc cho user [${uidStr}] (daily: ${nextDailyMinutes}p, cardDraws: ${updatedDraws})`
    );
  } catch (err) {
    console.warn("[Socket] Loi cap nhat totalStudySeconds, streak & card reward:", err.message);
  } finally {
    studyRecordInFlight.delete(uidStr);
  }
}

/**
 * Quét sạch toàn bộ dữ liệu của phòng học khi phòng đóng:
 * 1. Toàn bộ tài liệu, ảnh đính kèm (Cloudinary + MongoDB RoomFile)
 * 2. Toàn bộ bảng vẽ, nét vẽ, ảnh dán trên bảng (RAM whiteboard)
 * 3. Toàn bộ tin nhắn chat trong phiên học (RAM messages)
 * 4. Toàn bộ trạng thái Pomodoro, bộ hẹn giờ (RAM timers)
 * 5. Bản ghi phòng học trong cơ sở dữ liệu (MongoDB Room)
 * 6. Thông báo giải tán phòng và cập nhật Dashboard
 */
/**
 * Lưu bản chép lời RIÊNG BIỆT của một người dùng thành file .txt và gửi thông báo riêng tư
 * Chỉ gửi duy nhất cho người đã bật chép lời, không gửi cho bất kỳ ai khác
 */
async function saveUserTranscriptAndNotify({ roomCode, roomName, userId, segments, io }) {
  if (!userId || !Array.isArray(segments) || segments.length === 0) return null;
  try {
    // BẢO MẬT: Kiểm tra lại quyền Pro/Admin còn hiệu lực trước khi ghi file đĩa và gửi thông báo TRANSCRIPT
    const liveUser = await getUserCachedStatus(userId);
    if (!isUserProActive(liveUser)) {
      return null;
    }

    const boundedSegments = segments.slice(0, MAX_TRANSCRIPT_SEGMENTS_PER_USER);

    const transcriptsDir = path.join(__dirname, "../../uploads/transcripts");
    if (!fs.existsSync(transcriptsDir)) {
      fs.mkdirSync(transcriptsDir, { recursive: true });
    }

    const now = new Date();
    const dateStr = now.toLocaleDateString("vi-VN").replace(/\//g, "-");
    const timeStr = now.toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const fileName = `ban-chep-loi-${roomCode}-${userId}-${Date.now()}.txt`;
    const filePath = path.join(transcriptsDir, fileName);

    let txtContent = `=================================================================\n`;
    txtContent += `BẢN CHÉP LỜI CÁ NHÂN PHÒNG HỌC: ${roomName || roomCode} (${roomCode})\n`;
    txtContent += `Thời gian lưu: ${timeStr} ngày ${dateStr}\n`;
    txtContent += `Tổng số đoạn phát biểu ghi nhận: ${boundedSegments.length}\n`;
    txtContent += `Lưu ý: Đây là bản chép lời cá nhân dành riêng cho tài khoản của bạn (Tính năng VIP).\n`;
    txtContent += `=================================================================\n\n`;

    for (const t of boundedSegments) {
      const safeLine = `[${t.time || timeStr}] ${t.speakerName || "Bạn"}:\n${String(t.text || "").slice(0, MAX_TRANSCRIPT_SEGMENT_LEN)}\n\n`;
      if (Buffer.byteLength(txtContent, "utf8") + Buffer.byteLength(safeLine, "utf8") > MAX_TRANSCRIPT_BYTES_PER_USER) {
        break;
      }
      txtContent += safeLine;
    }

    await fs.promises.writeFile(filePath, txtContent, "utf8");
    console.log(`[Transcription] Đã lưu bản chép lời riêng cho user [${userId}]: ${filePath}`);

    const notif = await Notification.create({
      recipient: userId,
      sender: null,
      type: "TRANSCRIPT",
      title: `📝 Bản chép lời cá nhân: ${roomName || roomCode}`,
      message: `Phiên học đã kết thúc. Bản chép lời cá nhân (.txt) của bạn đã được bảo mật và lưu trữ riêng tư. Bạn có thể bấm để tải xuống.`,
      link: `/api/notifications/download-transcript/${fileName}`,
      metadata: {
        transcriptFileName: fileName,
        transcriptFilePath: filePath,
        roomCode,
        roomName,
        fileSize: Buffer.byteLength(txtContent, "utf8"),
        createdAt: new Date().toISOString(),
      },
      isRead: false,
    });

    if (io) {
      io.to(`user:${userId}`).emit("notification:new", notif);
    }
    return notif;
  } catch (err) {
    console.error(`[Transcription] Lỗi lưu bản chép lời cho user [${userId}]:`, err.message);
    return null;
  }
}

// Set bảo vệ chống gọi dọn dẹp phòng đồng thời nhiều lần (Race condition mutex)
const activeCleanups = new Set();
// Map lưu vết emit user-left để chống lặp thông báo giữa socket và REST controller
const recentUserLeftEmits = new Map();

function emitUserLeftSafely(io, roomCode, userId, socketId, name) {
  if (!io || !roomCode || !userId) return;
  const normalizedCode = String(roomCode).trim().toUpperCase();
  const uIdStr = String(userId);
  const key = `${normalizedCode}_${uIdStr}`;
  const now = Date.now();
  if (recentUserLeftEmits.has(key) && now - recentUserLeftEmits.get(key) < 5000) {
    return;
  }
  recentUserLeftEmits.set(key, now);
  setTimeout(() => recentUserLeftEmits.delete(key), 8000);

  io.to(normalizedCode).emit("room:user-left", {
    userId: uIdStr,
    socketId,
    name: name || "Thành viên",
  });
}

/**
 * Bắt đầu đếm ngược 10 phút khi phòng chỉ còn đúng 1 người duy nhất (Empty Room Timeout)
 */
function startAloneCountdown(roomCode, io) {
  if (!roomCode || !io) return;
  const code = roomCode.trim().toUpperCase();
  if (aloneRoomTimers.has(code)) return;

  const ALONE_TIMEOUT_MS = 10 * 60 * 1000; // 10 phút
  const expiresAt = Date.now() + ALONE_TIMEOUT_MS;
  console.log(`[Socket] Phòng ${code} chỉ còn 1 người duy nhất. Bắt đầu đếm ngược 10 phút.`);

  const timer = setTimeout(async () => {
    aloneRoomTimers.delete(code);
    console.log(`[Socket] Hết 10 phút một mình trong phòng ${code}. Tự động đóng phòng.`);
    io.to(code).emit("room_terminated", {
      message: "Bạn là người duy nhất trong phòng và phiên học đã tự động đóng sau 10 phút.",
      reason: "alone_timeout",
    });
    await destroyAndCleanupRoom(code, io, "Hệ thống", "Hết thời gian chờ phòng 1 người (10 phút)");
  }, ALONE_TIMEOUT_MS);

  aloneRoomTimers.set(code, { timer, expiresAt });

  io.to(code).emit("room:alone-warning", {
    message: "Bạn là người duy nhất trong phòng. Phiên học sẽ tự đóng sau 10:00",
    remainingSeconds: 600,
    expiresAt,
  });
}

/**
 * Hủy đếm ngược khi có thêm người tham gia phòng (> 1 người)
 */
function cancelAloneCountdown(roomCode, io) {
  if (!roomCode) return;
  const code = roomCode.trim().toUpperCase();
  if (aloneRoomTimers.has(code)) {
    clearTimeout(aloneRoomTimers.get(code).timer);
    aloneRoomTimers.delete(code);
    if (io) {
      io.to(code).emit("room:alone-cancelled");
    }
  }
}

/**
 * Kiểm tra và lên lịch đóng phòng sau thời lượng tối đa 24 giờ kể từ createdAt (Max Duration)
 */
function checkAndScheduleMaxDuration(roomDoc, io) {
  if (!roomDoc || !roomDoc.roomCode || !io) return;
  const code = roomDoc.roomCode.trim().toUpperCase();
  const createdAtTime = new Date(roomDoc.createdAt || Date.now()).getTime();
  const roomAgeMs = Date.now() - createdAtTime;
  const MAX_ROOM_DURATION_MS = 24 * 60 * 60 * 1000; // 24 giờ

  if (roomAgeMs >= MAX_ROOM_DURATION_MS) {
    console.log(`[Socket] Phòng ${code} đã đạt thời lượng tối đa 24 giờ. Đóng phòng ngay.`);
    io.to(code).emit("room_terminated", {
      message: "Phiên học đã đạt thời lượng tối đa 24 giờ và tự động kết thúc.",
      reason: "max_duration",
    });
    destroyAndCleanupRoom(code, io, "Hệ thống", "Đạt thời lượng tối đa 24 giờ");
    return;
  }

  if (!roomMaxDurationTimers.has(code)) {
    const timeLeftMs = MAX_ROOM_DURATION_MS - roomAgeMs;
    const timer = setTimeout(async () => {
      roomMaxDurationTimers.delete(code);
      console.log(`[Socket] Hết thời hạn tối đa 24 giờ cho phòng ${code}. Đóng phòng.`);
      io.to(code).emit("room_terminated", {
        message: "Phiên học đã đạt thời lượng tối đa 24 giờ và tự động kết thúc.",
        reason: "max_duration",
      });
      await destroyAndCleanupRoom(code, io, "Hệ thống", "Đạt thời lượng tối đa 24 giờ");
    }, timeLeftMs);

    roomMaxDurationTimers.set(code, timer);
  }
}

/**
 * Hủy bộ đếm 10 phút vắng mặt của Host khi Host quay lại phòng
 */
function cancelHostAbsenceTimer(roomCode) {
  if (!roomCode) return;
  const normalizedCode = roomCode.trim().toUpperCase();
  if (hostAbsenceTimers.has(normalizedCode)) {
    clearTimeout(hostAbsenceTimers.get(normalizedCode).timer);
    hostAbsenceTimers.delete(normalizedCode);
    console.log(`[Socket] Đã hủy bộ đếm 10 phút vắng mặt của Host phòng ${normalizedCode}`);
  }
}

/**
 * Bắt đầu đếm ngược 10 phút khi Host tạm rời cuộc gọi hoặc mất kết nối
 */
function startHostAbsenceTimer(roomCode, io, userName = "Chủ phòng", hostUserId = null, roomMeta = null) {
  if (!roomCode) return;
  const normalizedCode = roomCode.trim().toUpperCase();
  const prevEntry = hostAbsenceTimers.get(normalizedCode);
  const now = Date.now();
  const recentlyBroadcasted = Boolean(prevEntry && now - (prevEntry.lastBroadcastAt || 0) < 3000);
  if (prevEntry?.timer) {
    clearTimeout(prevEntry.timer);
  }
  const hostAbsenceTimeoutMs = 10 * 60 * 1000; // 10 phút
  const timer = setTimeout(async () => {
    hostAbsenceTimers.delete(normalizedCode);
    console.log(`[Socket] Hết 10 phút host vắng mặt không quay lại phòng ${normalizedCode}. Tự động đóng phòng.`);
    if (io) {
      io.to(normalizedCode).emit("room_terminated", {
        message: "Phiên học tự động đóng do chủ phòng đã rời cuộc gọi quá 10 phút.",
        reason: "host_timeout",
      });
    }
    await destroyAndCleanupRoom(normalizedCode, io, "Hệ thống", "Chủ phòng không quay lại sau 10 phút");
  }, hostAbsenceTimeoutMs);

  hostAbsenceTimers.set(normalizedCode, {
    timer,
    startedAt: prevEntry?.startedAt || now,
    lastBroadcastAt: recentlyBroadcasted ? prevEntry.lastBroadcastAt : now,
  });

  const emitAbsenceEvents = (
    isPrivateFlag,
    resolvedHostId,
    { notifyRoom = true, notifyDashboard = true } = {}
  ) => {
    if (notifyRoom) {
      io.to(normalizedCode).emit("room:host-left-temporary", {
        message: "Chủ phòng đã rời cuộc gọi. Phiên học sẽ tự đóng sau 10 phút nếu chủ phòng không quay lại.",
        timeoutMs: hostAbsenceTimeoutMs,
        hostId: resolvedHostId || null,
      });
    }
    if (notifyDashboard) {
      if (!isPrivateFlag) {
        io.emit("dashboard:room-updated", { roomCode: normalizedCode });
        io.emit("room_list_updated", { roomCode: normalizedCode, action: "updated" });
      } else if (resolvedHostId) {
        io.to(`user:${resolvedHostId}`).emit("dashboard:room-updated", { roomCode: normalizedCode });
        io.to(`user:${resolvedHostId}`).emit("room_list_updated", { roomCode: normalizedCode, action: "updated" });
      }
    }
  };

  // Tránh bắn trùng 2–4 lần khi cả socket leave-room lẫn REST POST /api/rooms/leave chạy cùng lúc
  if (io && !recentlyBroadcasted) {
    if (roomMeta) {
      const resolvedHostId = String(hostUserId || roomMeta.hostId || "");
      emitAbsenceEvents(Boolean(roomMeta.isPrivate), resolvedHostId, {
        notifyRoom: roomMeta.notifyRoom !== false,
        notifyDashboard: roomMeta.notifyDashboard !== false,
      });
    } else {
      Room.findOne({ roomCode: normalizedCode })
        .select("isPrivate hostId")
        .lean()
        .then((rDoc) => {
          const resolvedHostId = String(hostUserId || rDoc?.hostId || "");
          emitAbsenceEvents(!shouldBroadcastRoomGlobally(rDoc), resolvedHostId);
        })
        .catch(() => {});
    }
  }
}

async function destroyAndCleanupRoom(roomCode, io, hostName = "Chủ phòng", reason = "Chủ phòng đã kết thúc phiên học") {
  if (!roomCode) return;
  const normalizedCode = roomCode.trim().toUpperCase();

  if (activeCleanups.has(normalizedCode)) {
    console.log(`[RoomCleanup] Phòng ${normalizedCode} đang được dọn dẹp bởi tiến trình khác, bỏ qua gọi trùng lặp.`);
    return;
  }
  activeCleanups.add(normalizedCode);
  setTimeout(() => activeCleanups.delete(normalizedCode), 10000);

  console.log(`[RoomCleanup] === BẮT ĐẦU QUÉT SẠCH TOÀN BỘ PHÒNG HỌC ${normalizedCode} ===`);

  // 0. Lấy thông tin phòng trước khi dọn dẹp để phục vụ tạo bản chép lời & gửi thông báo
  let roomDoc = null;
  try {
    roomDoc = await Room.findOne({ roomCode: normalizedCode });
  } catch (_) {}

  // Đánh dấu đóng phòng ngay lập tức trong DB để chặn các truy vấn mới
  try {
    await Room.updateOne(
      { roomCode: normalizedCode },
      { $set: { status: "closed", isActive: false, participants: [] } }
    );
  } catch (_) {}

  const roomName = roomDoc?.name || roomDoc?.title || `Phòng học ${normalizedCode}`;

  // 1. Dọn dẹp tài liệu & ảnh trên Cloudinary và MongoDB RoomFile
  try {
    await cleanupRoomFiles(normalizedCode);
  } catch (err) {
    console.error(`[RoomCleanup] Lỗi dọn tài liệu:`, err.message);
  }

  // 1b. Đóng phòng trên LiveKit SFU ngay lập tức (non-blocking) để ngắt kết nối media còn sót
  deleteLiveKitRoom(normalizedCode).catch(() => {});

  // 2. Dọn sạch toàn bộ nét vẽ và ảnh trên bảng vẽ (Whiteboard)
  try {
    deleteWhiteboardRoom(normalizedCode);
    console.log(`[RoomCleanup] Đã xóa toàn bộ nét vẽ và ảnh bảng vẽ của phòng ${normalizedCode}`);
  } catch (err) {
    console.error(`[RoomCleanup] Lỗi dọn bảng vẽ:`, err.message);
  }

  // 3. Bảo toàn bản chép lời: Xuất file .txt và gửi thông báo chuông sảnh RIÊNG BIỆT cho từng người đã bật chép lời
  try {
    const state = roomStates.get(normalizedCode);
    if (state && state.userTranscripts && state.userTranscripts.size > 0) {
      for (const [uId, segments] of state.userTranscripts.entries()) {
        if (segments && segments.length > 0) {
          await saveUserTranscriptAndNotify({
            roomCode: normalizedCode,
            roomName,
            userId: uId,
            segments,
            io,
          });
        }
      }
    }
  } catch (transcriptErr) {
    console.error(`[RoomCleanup] Lỗi xử lý bản chép lời riêng biệt:`, transcriptErr.message);
  }

  // 4. Dọn sạch toàn bộ tin nhắn chat trong phiên học & trạng thái Pomodoro trong RAM
  try {
    const state = roomStates.get(normalizedCode);
    if (state?.pomodoro?.timerId) {
      clearInterval(state.pomodoro.timerId);
    }
    if (state?.chessTimers?.rollTimerId) {
      clearTimeout(state.chessTimers.rollTimerId);
      state.chessTimers.rollTimerId = null;
    }
    if (state?.chessTimers?.timerId) {
      clearInterval(state.chessTimers.timerId);
      state.chessTimers.timerId = null;
    }
    if (state?.chessTimers?.closingTimerId) {
      clearInterval(state.chessTimers.closingTimerId);
      state.chessTimers.closingTimerId = null;
    }
    if (state?.chess?.timerId) {
      clearInterval(state.chess.timerId);
      delete state.chess.timerId;
    }
    if (state?.chess?.closingTimerId) {
      clearInterval(state.chess.closingTimerId);
      delete state.chess.closingTimerId;
    }
    roomStates.delete(normalizedCode);
    console.log(`[RoomCleanup] Đã xóa toàn bộ tin nhắn chat và bộ đếm Pomodoro của phòng ${normalizedCode}`);
  } catch (err) {
    console.error(`[RoomCleanup] Lỗi dọn roomStates:`, err.message);
  }

  // 5. Hủy các timer ân hạn disconnect và các bộ đếm timeout vòng đời phòng
  for (const [key, timer] of disconnectGraceTimers.entries()) {
    if (key.startsWith(`${normalizedCode}_`)) {
      clearTimeout(timer);
      disconnectGraceTimers.delete(key);
    }
  }
  if (hostAbsenceTimers.has(normalizedCode)) {
    clearTimeout(hostAbsenceTimers.get(normalizedCode).timer);
    hostAbsenceTimers.delete(normalizedCode);
  }
  if (aloneRoomTimers.has(normalizedCode)) {
    clearTimeout(aloneRoomTimers.get(normalizedCode).timer);
    aloneRoomTimers.delete(normalizedCode);
  }
  if (roomMaxDurationTimers.has(normalizedCode)) {
    clearTimeout(roomMaxDurationTimers.get(normalizedCode));
    roomMaxDurationTimers.delete(normalizedCode);
  }

  // 6. Xóa vĩnh viễn bản ghi Room trong MongoDB để không bao giờ còn phòng "ma" 0 người
  try {
    await Room.deleteMany({ roomCode: normalizedCode });
    console.log(`[RoomCleanup] Đã xóa vĩnh viễn phòng ${normalizedCode} khỏi MongoDB`);
  } catch (err) {
    console.error(`[RoomCleanup] Lỗi xóa phòng khỏi DB:`, err.message);
  }

  // 6b. Giải phóng hoàn toàn activeRoomSessions của toàn bộ người dùng trong phòng vừa bị đóng
  for (const [uId, session] of activeRoomSessions.entries()) {
    if (session && session.roomCode === normalizedCode) {
      activeRoomSessions.delete(uId);
      console.log(`[RoomCleanup] Đã dọn dẹp activeRoomSession của user ${uId} (phòng ${normalizedCode})`);
    }
  }

  // 7. Phát thông báo giải tán phòng TRƯỚC khi rút socket khỏi room để thành viên nhận được room_terminated tức thì
  if (io) {
    const finalReason = reason || "Chủ phòng đã kết thúc phiên học";
    // Chuẩn hóa sự kiện 'room_terminated' ép redirect và hiển thị thông báo
    io.to(normalizedCode).emit("room_terminated", {
      hostName,
      message: finalReason,
      reason: finalReason,
    });
    io.to(normalizedCode).emit("room:host-closed", {
      hostName,
      message: finalReason,
    });
    io.to(`waiting:${normalizedCode}`).emit("room:join-rejected", {
      roomCode: normalizedCode,
      message: "Chủ phòng đã đóng phòng học.",
    });

    // Đặt lại roomCode = null và rời phòng cho tất cả socket còn vướng lại trong phòng sau khi đã phát thông báo
    try {
      const socketsInRoom = await io.in(normalizedCode).fetchSockets();
      for (const s of socketsInRoom) {
        s.roomCode = null;
        s.leave(normalizedCode);
      }
    } catch (_) {}

    // Broadcast cập nhật tức thì ra sảnh chính (chỉ phát global đối với phòng công khai, KHÔNG phát roomCode phòng riêng tư)
    if (shouldBroadcastRoomGlobally(roomDoc)) {
      io.emit("dashboard:room-deleted", { roomCode: normalizedCode });
      io.emit("room_list_updated", {
        roomCode: normalizedCode,
        action: "deleted",
        status: "closed",
      });
      io.emit("room:deleted", { roomCode: normalizedCode });
      io.emit("room:closed", { roomCode: normalizedCode });
      if (shouldBroadcastRoomMembersGlobally(roomDoc)) {
        io.emit("room:members-sync", {
          roomCode: normalizedCode,
          participants: [],
          membersCount: 0,
        });
      }
    } else if (roomDoc?.hostId) {
      const hostTarget = `user:${String(roomDoc.hostId?._id || roomDoc.hostId)}`;
      io.to(hostTarget).emit("dashboard:room-deleted", { roomCode: normalizedCode });
      io.to(hostTarget).emit("room_list_updated", {
        roomCode: normalizedCode,
        action: "deleted",
        status: "closed",
      });
      io.to(hostTarget).emit("room:deleted", { roomCode: normalizedCode });
      io.to(hostTarget).emit("room:closed", { roomCode: normalizedCode });
    }
  }

  console.log(`[RoomCleanup] === HOÀN TẤT DỌN SẠCH PHÒNG ${normalizedCode} ===`);
}

function startPomodoro(code, io) {
  const state = getOrCreateRoomState(code);
  if (state.pomodoro.isRunning) return;

  state.pomodoro.isRunning = true;
  if (state.pomodoro.timerId) {
    clearInterval(state.pomodoro.timerId);
  }

  // Ticker đếm ngược mỗi 1 giây
  state.pomodoro.timerId = setInterval(() => {
    if (state.pomodoro.remaining > 0) {
      state.pomodoro.remaining -= 1;
      io.to(code).emit("pomodoro:sync", {
        duration: state.pomodoro.duration,
        remaining: state.pomodoro.remaining,
        isRunning: true,
        mode: state.pomodoro.mode,
      });
    } else {
      // Hết giờ
      clearInterval(state.pomodoro.timerId);
      state.pomodoro.timerId = null;
      state.pomodoro.isRunning = false;

      // Thêm tin nhắn hệ thống vào chat
      const sysMsg = {
        id: `sys_${Date.now()}`,
        text: "Phiên Pomodoro đã hoàn thành. Hãy nghỉ ngơi một chút!",
        sender: { id: "system", name: "Hệ thống" },
        time: new Date().toLocaleTimeString("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        system: true,
      };
      state.messages.push(sysMsg);
      if (state.messages.length > 100) state.messages.shift();

      io.to(code).emit("chat:new-message", sysMsg);
      io.to(code).emit("pomodoro:sync", {
        duration: state.pomodoro.duration,
        remaining: 0,
        isRunning: false,
        mode: state.pomodoro.mode,
      });
      io.to(code).emit("pomodoro:completed");
    }
  }, 1000);

  io.to(code).emit("pomodoro:sync", {
    duration: state.pomodoro.duration,
    remaining: state.pomodoro.remaining,
    isRunning: true,
    mode: state.pomodoro.mode,
  });
}

function pausePomodoro(code, io) {
  const state = getOrCreateRoomState(code);
  state.pomodoro.isRunning = false;
  if (state.pomodoro.timerId) {
    clearInterval(state.pomodoro.timerId);
    state.pomodoro.timerId = null;
  }

  io.to(code).emit("pomodoro:sync", {
    duration: state.pomodoro.duration,
    remaining: state.pomodoro.remaining,
    isRunning: false,
    mode: state.pomodoro.mode,
  });
}

function resetPomodoro(code, io) {
  const state = getOrCreateRoomState(code);
  state.pomodoro.isRunning = false;
  if (state.pomodoro.timerId) {
    clearInterval(state.pomodoro.timerId);
    state.pomodoro.timerId = null;
  }

  state.pomodoro.remaining = state.pomodoro.duration;

  io.to(code).emit("pomodoro:sync", {
    duration: state.pomodoro.duration,
    remaining: state.pomodoro.remaining,
    isRunning: false,
    mode: state.pomodoro.mode,
  });
}

function setPomodoroDuration(code, minutes, io) {
  const state = getOrCreateRoomState(code);
  const min = Math.max(5, Math.min(60, Number(minutes) || 25));
  const seconds = min * 60;

  state.pomodoro.duration = seconds;
  state.pomodoro.remaining = seconds;
  state.pomodoro.isRunning = false;

  if (state.pomodoro.timerId) {
    clearInterval(state.pomodoro.timerId);
    state.pomodoro.timerId = null;
  }

  io.to(code).emit("pomodoro:sync", {
    duration: seconds,
    remaining: seconds,
    isRunning: false,
    mode: state.pomodoro.mode,
  });
}

/**
 * Bắt đầu đếm ngược 60s để tự động đóng phòng cờ vua sau khi ván đấu kết thúc
 */
function startChessClosingCountdown(code, ioInstance, state) {
  if (!code || !ioInstance || !state || !state.isChessRoom) return;
  if (!state.chessTimers) state.chessTimers = { timerId: null, closingTimerId: null, rollTimerId: null };
  if (state.chessTimers.closingTimerId) {
    clearInterval(state.chessTimers.closingTimerId);
    state.chessTimers.closingTimerId = null;
  }
  state.chess.closingSeconds = 60;
  ioInstance.to(code).emit("chess:closing_countdown", { closingSeconds: 60 });
  ioInstance.to(code).emit("chess_closing_countdown", { closingSeconds: 60 });

  state.chessTimers.closingTimerId = setInterval(async () => {
    state.chess.closingSeconds -= 1;
    const currentSeconds = Number(state.chess.closingSeconds);
    ioInstance.to(code).emit("chess:closing_countdown", { closingSeconds: currentSeconds });
    ioInstance.to(code).emit("chess_closing_countdown", { closingSeconds: currentSeconds });

    if (state.chess.closingSeconds <= 0) {
      clearInterval(state.chessTimers.closingTimerId);
      state.chessTimers.closingTimerId = null;
      console.log(`[Chess] Hết 60s sau ván đấu cờ vua phòng ${code}. Đóng phòng tự động.`);
      await destroyAndCleanupRoom(code, ioInstance, "Hệ thống", "Ván đấu kết thúc. Phòng tự động đóng sau 60 giây.");
    }
  }, 1000);
}

/**
 * Xử lý khi một người chơi cờ vua rời phòng hoặc ngắt kết nối trong khi trận đấu đang diễn ra.
 * Người chơi còn lại sẽ được xử Thắng ngay lập tức (Xử thua do bỏ cuộc - Forfeit/Abandonment).
 */
function handleChessPlayerAbandonment(roomCode, departingUserId, ioInstance, departingUserName) {
  if (!roomCode || !departingUserId || !ioInstance) return;
  const code = roomCode.trim().toUpperCase();
  const state = roomStates.get(code);
  if (!state || !state.chess || !state.isChessRoom) return;
  if (!state.chess.whitePlayerId || !state.chess.blackPlayerId) return;

  const uIdStr = String(departingUserId);
  const isWhite = uIdStr === String(state.chess.whitePlayerId);
  const isBlack = uIdStr === String(state.chess.blackPlayerId);

  // Chỉ kích hoạt xử thua nếu trận đấu đang chơi (playing) hoặc đang bốc thăm (rolling)
  if ((isWhite || isBlack) && (state.chess.gameStatus === "playing" || state.chess.gameStatus === "rolling")) {
    console.log(`[Chess] Người chơi ${uIdStr} (${isWhite ? "Trắng" : "Đen"}) đã rời phòng trong khi ván đấu đang diễn ra -> Xử thua do bỏ cuộc`);

    if (state.chessTimers) {
      if (state.chessTimers.rollTimerId) {
        clearTimeout(state.chessTimers.rollTimerId);
        state.chessTimers.rollTimerId = null;
      }
      if (state.chessTimers.timerId) {
        clearInterval(state.chessTimers.timerId);
        state.chessTimers.timerId = null;
      }
    }

    state.chess.gameStatus = "finished";
    const winnerColor = isWhite ? "black" : "white";
    const winnerName = isWhite ? (state.chess.blackPlayerName || "Đen") : (state.chess.whitePlayerName || "Trắng");
    const leaverName = departingUserName || (isWhite ? state.chess.whitePlayerName : state.chess.blackPlayerName) || "Đối thủ";

    state.chess.winner = winnerColor;
    state.chess.reason = "abandonment";

    const cleanState = getCleanChessState(state.chess);
    const gameOverData = {
      winner: winnerColor,
      reason: "abandonment",
      message: `${leaverName} đã rời phòng. ${winnerColor === "white" ? "Trắng" : "Đen"} (${winnerName}) giành chiến thắng do đối thủ bỏ cuộc!`,
      result: {
        type: "abandonment",
        winner: winnerColor,
        winnerColor: winnerColor === "white" ? "w" : "b",
        reason: "abandonment",
        message: `${leaverName} đã rời phòng. Bạn đã thắng do đối thủ bỏ cuộc!`,
      },
      chessState: cleanState,
    };

    ioInstance.to(code).emit("chess:game_over", gameOverData);
    ioInstance.to(code).emit("chess_game_over", gameOverData);

    startChessClosingCountdown(code, ioInstance, state);
  }
}

/**
 * Socket.io Quản lý sự kiện phòng học trực tuyến thời gian thực
 */
const initSocket = (io) => {
  // Middleware xác thực JWT token ngay trong handshake kết nối Socket.io
  io.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization?.replace(/^Bearer\s+/i, "") ||
        socket.handshake.query?.token;

      if (token) {
        try {
          const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ["HS256"] });
          if (decoded && decoded.id) {
            const cachedUser = await getUserCachedStatus(decoded.id);
            const lockState = cachedUser
              ? await resolveActiveLockStatus(decoded.id, cachedUser)
              : { isBlocked: true, isDeleted: true };
            if (
              !cachedUser ||
              lockState.isDeleted ||
              lockState.isBlocked ||
              (Number(decoded.tv) || 0) !== (Number(cachedUser.tokenVersion) || 0)
            ) {
              return next(new Error("Phiên đăng nhập không hợp lệ hoặc tài khoản đã bị khóa."));
            }
            socket.authUserId = String(decoded.id);
            socket.userId = String(decoded.id);
            socket.authUser = decoded;
            socket.authTokenVersion = Number(decoded.tv) || 0;
            socket.authRole = cachedUser.role || "USER";
          } else {
            return next(new Error("Token xác thực không hợp lệ."));
          }
        } catch (jwtErr) {
          return next(new Error("Xác thực socket thất bại: Token hết hạn hoặc chữ ký không hợp lệ."));
        }
      }
      return next();
    } catch (err) {
      return next(err);
    }
  });

  // Quét định kỳ kiểm tra và đóng các phòng quá thời hạn tối đa 24 giờ kể từ createdAt
  setInterval(async () => {
    try {
      const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const expiredRooms = await Room.find({
        status: "active",
        createdAt: { $lt: twentyFourHoursAgo },
      }).select("roomCode title createdAt");

      for (const r of expiredRooms) {
        const code = (r.roomCode || "").toUpperCase();
        console.log(`[MaxDurationCron] Phát hiện phòng ${code} hoạt động quá 24h -> Tự động giải phóng tài nguyên.`);
        io.to(code).emit("room_terminated", {
          message: "Phiên học đã đạt thời lượng tối đa 24 giờ và tự động kết thúc.",
          reason: "max_duration",
        });
        await destroyAndCleanupRoom(code, io, "Hệ thống", "Đạt thời lượng tối đa 24 giờ");
      }
    } catch (cronErr) {
      console.warn("[MaxDurationCron] Lỗi quét phòng 24h:", cronErr.message);
    }
  }, 10 * 60 * 1000);

  io.on("connection", (socket) => {
    console.log(`[Socket] Client ket noi: ${socket.id} (authUserId: ${socket.authUserId || "anonymous"})`);

    let floodWindowStart = Date.now();
    let floodCount = 0;
    let lastFloodLogAt = 0;
    socket.onAny((eventName) => {
      const now = Date.now();
      if (now - floodWindowStart > 2000) {
        floodWindowStart = now;
        floodCount = 1;
        return;
      }
      floodCount += 1;
      if (floodCount >= 25 && now - lastFloodLogAt >= 5000) {
        lastFloodLogAt = now;
        console.warn(
          `[SocketFlood] socket=${socket.id} authUserId=${socket.authUserId || "anonymous"} event=${eventName} count=${floodCount}/2s`
        );
      }
    });

    // BẢO MẬT: Tự động join room cá nhân `user:${authUserId}` ngay khi connect để luôn nhận `session:revoked`
    if (socket.authUserId) {
      socket.join(`user:${socket.authUserId}`);
    }

    const disconnectRevokedSocket = (code = "SESSION_REVOKED", reason = "Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại.") => {
      try {
        socket.emit("session:revoked", {
          userId: socket.authUserId || "",
          code,
          reason,
          revokedAt: new Date().toISOString(),
        });
      } catch (_) {}
      setTimeout(() => {
        try {
          socket.disconnect(true);
        } catch (_) {}
      }, 50);
    };

    // Helper dùng chung kiểm tra danh tính socket đã xác thực JWT, tokenVersion còn hiệu lực, không bị khóa/xóa & đồng bộ role/Pro live
    const verifySocketAuth = async (explicitToken = null, options = {}) => {
      if (socket.authRevoked) {
        disconnectRevokedSocket("SESSION_REVOKED", "Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại.");
        return null;
      }
      const { fresh = false, returnUser = false } = options || {};
      let uid = socket.authUserId ? String(socket.authUserId) : "";
      if (!uid && explicitToken) {
        try {
          const decoded = jwt.verify(explicitToken, getJwtSecret(), { algorithms: ["HS256"] });
          if (decoded?.id) {
            const cached = await getUserCachedStatus(decoded.id);
            const lockState = cached
              ? await resolveActiveLockStatus(decoded.id, cached)
              : { isBlocked: true, isDeleted: true };
            if (
              cached &&
              !lockState.isDeleted &&
              !lockState.isBlocked &&
              (Number(decoded.tv) || 0) === (Number(cached.tokenVersion) || 0)
            ) {
              uid = String(decoded.id);
              socket.authUserId = uid;
              socket.userId = uid;
              socket.authUser = decoded;
              socket.authTokenVersion = Number(decoded.tv) || 0;
              socket.authRole = cached.role || "USER";
              socket.join(`user:${uid}`);
            }
          }
        } catch (_) {
          return null;
        }
      }
      if (!uid) return null;

      const liveUser = fresh
        ? await User.findById(uid)
            .select("status role isBanned banReason banExpiresAt deletedAt isPro proExpiresAt tokenVersion name avatar equippedTitle title")
            .lean()
        : await getUserCachedStatus(uid);

      if (!liveUser) {
        disconnectRevokedSocket("USER_NOT_FOUND", "Tài khoản không tồn tại hoặc phiên đăng nhập đã hết hạn.");
        return null;
      }

      const lockState = await resolveActiveLockStatus(uid, liveUser);
      if (lockState.isDeleted) {
        disconnectRevokedSocket("ACCOUNT_DELETED", "Tài khoản của bạn đã bị xóa bởi Quản trị viên.");
        return null;
      }
      if (lockState.isBlocked) {
        disconnectRevokedSocket("ACCOUNT_BANNED", liveUser.banReason || "Tài khoản của bạn đã bị khóa.");
        return null;
      }

      const socketTv = Number(socket.authTokenVersion ?? socket.authUser?.tv) || 0;
      const liveTv = Number(liveUser.tokenVersion) || 0;
      if (socketTv !== liveTv) {
        disconnectRevokedSocket("SESSION_REVOKED", "Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại.");
        return null;
      }

      socket.authRole = liveUser.role || "USER";
      if (socket.userData) {
        socket.userData.role = liveUser.role || "USER";
        socket.userData.status = liveUser.status || "ACTIVE";
        socket.userData.isPro = isUserProActive(liveUser);
      }

      return returnUser ? { userId: uid, user: liveUser } : uid;
    };

    // Gắn helper lên socket để các module tách riêng (whiteboard.socket.js) tái sử dụng kiểm tra live auth
    socket.verifyLiveAuth = verifySocketAuth;

    const isAuthorizedForRoom = (roomCode) => {
      if (socket.authRevoked || !socket.authUserId || !roomCode) return false;
      const normalized = String(roomCode).trim().toUpperCase();
      return Boolean(socket.roomCode === normalized || socket.rooms?.has(normalized));
    };

    /**
     * Sự kiện: user:authenticate
     * Client emit khi có user đăng nhập để tham gia room cá nhân và cập nhật presence
     * Bảo mật: Bắt buộc token JWT hợp lệ, tuyệt đối không nhận userId ẩn danh
     */
    socket.on("user:authenticate", async ({ userId, token } = {}) => {
      const effectiveUserId = await verifySocketAuth(token);
      if (!effectiveUserId) {
        console.warn(`[Socket Security] Từ chối user:authenticate ẩn danh/không hợp lệ! Socket: ${socket.id}`);
        return;
      }

      if (userId && String(effectiveUserId) !== String(userId)) {
        console.warn(`[Socket Security] Phát hiện mạo danh user:authenticate! Socket: ${socket.id}, Auth: ${effectiveUserId}, Payload: ${userId}`);
        return;
      }

      const verifiedUserId = String(effectiveUserId);
      socket.authUserId = verifiedUserId;
      socket.join(`user:${verifiedUserId}`);

      const nowMs = Date.now();
      if (
        socket._lastAuthPresenceUserId === verifiedUserId &&
        nowMs - (socket._lastAuthPresenceAt || 0) < 15000
      ) {
        return;
      }
      socket._lastAuthPresenceUserId = verifiedUserId;
      socket._lastAuthPresenceAt = nowMs;

      try {
        const userDoc = await User.findByIdAndUpdate(
          verifiedUserId,
          { isOnline: true, lastSeen: new Date() },
          { new: true }
        )
          .select("friends lastSeen")
          .populate("friends", "_id")
          .lean();

        if (userDoc && userDoc.friends) {
          // Báo cho tất cả bạn bè biết user này vừa online
          userDoc.friends.forEach((friend) => {
            io.to(`user:${friend._id}`).emit("friend:status-change", {
              userId: verifiedUserId,
              isOnline: true,
              lastSeen: userDoc.lastSeen,
            });
          });
        }
      } catch (err) {
        console.error("[Socket] Loi authenticate user presence:", err.message);
      }
    });

    /**
     * Sự kiện: accept_friend_request
     * Client emit { senderId } hoặc { fromUserId }
     */
    socket.on("accept_friend_request", async (data, callback) => {
      try {
        const currentUserId = await verifySocketAuth();
        if (!currentUserId) {
          if (typeof callback === "function") callback({ success: false, message: "Unauthorized" });
          return;
        }
        const fromUserId = data?.senderId || data?.fromUserId;
        if (!fromUserId || !mongoose.Types.ObjectId.isValid(fromUserId)) {
          if (typeof callback === "function") callback({ success: false, message: "Thiếu hoặc sai ID người dùng" });
          return;
        }

        const currentUser = await User.findById(currentUserId);
        const fromUser = await User.findById(fromUserId);
        if (!currentUser || !isUserActiveAccount(fromUser)) {
          if (typeof callback === "function") callback({ success: false, message: "Không tìm thấy người dùng" });
          return;
        }

        if (currentUser.friends && currentUser.friends.some((f) => String(f) === String(fromUserId))) {
          if (typeof callback === "function") callback({ success: true, alreadyFriends: true });
          return;
        }

        const hasRequest =
          currentUser.friendRequests &&
          currentUser.friendRequests.some((r) => String(r.from?._id || r.from) === String(fromUserId));
        if (!hasRequest) {
          if (typeof callback === "function") callback({ success: false, message: "Lời mời kết bạn không tồn tại hoặc đã hết hiệu lực" });
          return;
        }

        const pullRes = await User.updateOne(
          { _id: currentUserId, "friendRequests.from": fromUserId },
          {
            $pull: { friendRequests: { from: fromUserId } },
            $addToSet: { friends: fromUserId },
          }
        );

        if (!pullRes.modifiedCount) {
          if (typeof callback === "function") callback({ success: true, alreadyHandled: true });
          return;
        }

        await User.updateOne(
          { _id: fromUserId },
          {
            $pull: { friendRequests: { from: currentUserId } },
            $addToSet: { friends: currentUserId },
          }
        );

        let notifDoc = null;
        try {
          notifDoc = await Notification.create({
            recipient: fromUserId,
            sender: currentUserId,
            type: "FRIEND_ACCEPTED",
            title: "Lời mời kết bạn được chấp nhận",
            message: `${currentUser.name || "Một học viên"} đã chấp nhận lời mời kết bạn của bạn!`,
          });
        } catch (_) {}

        const friendDataForA = {
          _id: currentUser._id,
          id: currentUser._id,
          name: currentUser.name,
          avatar: currentUser.avatar,
          isOnline: currentUser.isOnline,
          lastSeen: currentUser.lastSeen,
        };

        const notifId = notifDoc?._id ? String(notifDoc._id) : `facc_${currentUser._id}_${Date.now()}`;
        const acceptNotifForA = {
          _id: notifId,
          id: notifId,
          dedupKey: `FRIEND_ACCEPTED_${currentUser._id}`,
          type: "FRIEND_ACCEPTED",
          senderId: String(currentUser._id),
          senderName: currentUser.name || "Một học viên",
          senderAvatar: currentUser.avatar || "",
          title: "Lời mời kết bạn được chấp nhận",
          message: `${currentUser.name || "Một học viên"} đã chấp nhận lời mời kết bạn của bạn!`,
          createdAt: new Date().toISOString(),
        };

        // 1. Cập nhật danh sách bạn bè cho User A
        io.to(`user:${fromUserId}`).emit("friend:accepted", {
          friend: friendDataForA,
          friendId: currentUser._id,
        });

        // 2. Gửi thông báo cho User A (1 lần duy nhất)
        io.to(`user:${fromUserId}`).emit("notification:new", acceptNotifForA);

        // 3. Cập nhật trạng thái bạn bè cho User B (chỉ status, không gửi notification toast cho người vừa bấm)
        io.to(`user:${currentUserId}`).emit("friend_status_updated", {
          friendId: fromUser._id,
          isFriend: true,
        });

        if (typeof callback === "function") callback({ success: true });
      } catch (err) {
        console.error("[Socket] Lỗi accept_friend_request:", err.message);
        if (typeof callback === "function") callback({ success: false, message: err.message });
      }
    });

    /**
     * Sự kiện: conversation:join
     * Client join room conversation để nhận realtime messages (bắt buộc thuộc participants)
     */
    socket.on("conversation:join", async ({ conversationId } = {}) => {
      try {
        const uId = await verifySocketAuth();
        if (!uId || !conversationId || !mongoose.Types.ObjectId.isValid(conversationId)) return;
        const allowed = await Conversation.exists({ _id: conversationId, participants: uId });
        if (!allowed) return;
        socket.join(`conversation:${conversationId}`);
      } catch (_) {}
    });

    /**
     * Sự kiện: conversation:leave
     */
    socket.on("conversation:leave", ({ conversationId } = {}) => {
      if (conversationId) {
        socket.leave(`conversation:${conversationId}`);
      }
    });

    /**
     * Sự kiện: react_message / message:react
     * Client thả hoặc đổi/hủy cảm xúc trên tin nhắn
     */
    socket.on("react_message", async (data, callback) => {
      try {
        const userId = await verifySocketAuth();
        const { messageId, conversationId, emoji } = data || {};
        if (!userId || !messageId || !emoji || !mongoose.Types.ObjectId.isValid(messageId)) {
          if (typeof callback === "function") callback({ success: false, message: "Thiếu hoặc sai dữ liệu reaction" });
          return;
        }

        const msg = await Message.findById(messageId);
        if (!msg) {
          if (typeof callback === "function") callback({ success: false, message: "Không tìm thấy tin nhắn" });
          return;
        }

        const isParticipant = await Conversation.exists({
          _id: msg.conversationId,
          participants: userId,
        });
        if (!isParticipant) {
          if (typeof callback === "function") callback({ success: false, message: "Không có quyền truy cập hội thoại này" });
          return;
        }

        // BẢO MẬT: Luôn lấy conversationId từ bản ghi Message trong DB, từ chối nếu client cố tình ghi đè
        const targetConvId = String(msg.conversationId);
        if (conversationId && String(conversationId) !== targetConvId) {
          if (typeof callback === "function") {
            callback({ success: false, message: "conversationId không khớp với tin nhắn" });
          }
          return;
        }

        if (!Array.isArray(msg.reactions)) msg.reactions = [];
        const existingIdx = msg.reactions.findIndex((r) => String(r.userId) === userId);

        let userEmoji = null;
        if (existingIdx > -1) {
          if (msg.reactions[existingIdx].emoji === emoji) {
            msg.reactions.splice(existingIdx, 1);
            userEmoji = null;
          } else {
            msg.reactions[existingIdx].emoji = emoji;
            msg.reactions[existingIdx].createdAt = new Date();
            userEmoji = emoji;
          }
        } else {
          msg.reactions.push({ userId, emoji, createdAt: new Date() });
          userEmoji = emoji;
        }

        await msg.save();
        const populated = await Message.findById(msg._id)
          .populate("sender", "_id name avatar")
          .populate("reactions.userId", "_id name avatar");

        const reactionPayload = {
          messageId: String(msg._id),
          conversationId: targetConvId,
          reactions: populated.reactions || [],
          userId,
          emoji: userEmoji,
        };

        io.to(`conversation:${targetConvId}`).emit("message_reaction_updated", reactionPayload);
        io.to(`conversation:${targetConvId}`).emit("chat:message-reaction-updated", reactionPayload);

        const conv = await Conversation.findById(targetConvId).select("participants");
        if (conv?.participants) {
          conv.participants.forEach((pId) => {
            io.to(`user:${pId}`).emit("message_reaction_updated", reactionPayload);
            io.to(`user:${pId}`).emit("chat:message-reaction-updated", reactionPayload);
          });
        }

        if (typeof callback === "function") callback({ success: true, data: reactionPayload });
      } catch (err) {
        console.error("[Socket] Lỗi react_message:", err.message);
        if (typeof callback === "function") callback({ success: false, message: err.message });
      }
    });

    socket.on("message:react", (data, cb) => {
      socket.listeners("react_message")?.[0]?.(data, cb);
    });

    /**
     * Sự kiện: send_message / chat:send-message
     * Cho phép gửi tin nhắn / tin nhắn thoại trực tiếp qua Socket
     */
    socket.on("send_message", async (data, callback) => {
      try {
        const userId = await verifySocketAuth();
        if (!userId) {
          if (typeof callback === "function") callback({ success: false, message: "Unauthorized" });
          return;
        }
        const { conversationId, type, audioUrl, duration, text, content, receiverId } = data || {};
        if (!conversationId && !receiverId) {
          if (typeof callback === "function") callback({ success: false, message: "Thiếu conversationId hoặc receiverId" });
          return;
        }

        let conv = null;
        let convId = conversationId;
        if (convId) {
          if (!mongoose.Types.ObjectId.isValid(convId)) {
            if (typeof callback === "function") callback({ success: false, message: "conversationId không hợp lệ" });
            return;
          }
          conv = await Conversation.findOne({ _id: convId, participants: userId });
          if (!conv) {
            if (typeof callback === "function") callback({ success: false, message: "Bạn không thuộc hội thoại này" });
            return;
          }
          if (!conv.isGroup) {
            const partnerId = (conv.participants || []).find((p) => String(p) !== String(userId));
            if (partnerId) {
              const partnerDoc = await User.findById(partnerId).select("status isBanned deletedAt").lean();
              if (!isUserActiveAccount(partnerDoc)) {
                if (typeof callback === "function") callback({ success: false, message: "Không thể gửi tin nhắn cho tài khoản không còn hoạt động" });
                return;
              }
            }
          }
        } else if (receiverId) {
          if (!mongoose.Types.ObjectId.isValid(receiverId) || String(receiverId) === userId) {
            if (typeof callback === "function") callback({ success: false, message: "receiverId không hợp lệ" });
            return;
          }
          const [senderDoc, receiverDoc] = await Promise.all([
            User.findById(userId).select("friends").lean(),
            User.findById(receiverId).select("friends status isBanned deletedAt").lean(),
          ]);
          if (!isUserActiveAccount(receiverDoc)) {
            if (typeof callback === "function") callback({ success: false, message: "Không tìm thấy người nhận" });
            return;
          }
          conv = await Conversation.findOne({
            isGroup: false,
            participants: { $all: [userId, receiverId], $size: 2 },
          });
          if (!conv) {
            const senderHasReceiver = Array.isArray(senderDoc?.friends) && senderDoc.friends.some((f) => String(f) === String(receiverId));
            const receiverHasSender = Array.isArray(receiverDoc?.friends) && receiverDoc.friends.some((f) => String(f) === String(userId));
            if (!senderHasReceiver || !receiverHasSender) {
              if (typeof callback === "function") callback({ success: false, message: "Bạn chỉ có thể nhắn tin trực tiếp với bạn bè" });
              return;
            }
            conv = await Conversation.create({
              isGroup: false,
              participants: [userId, receiverId],
            });
          }
          convId = String(conv._id);
        }

        const msgType = type === "audio" || audioUrl ? "audio" : "text";
        const messageText = typeof (content || text) === "string" ? (content || text).trim() : "";
        const finalAudioUrl = typeof audioUrl === "string" ? audioUrl.trim() : "";

        if (finalAudioUrl && !/^https?:\/\//i.test(finalAudioUrl)) {
          if (typeof callback === "function") callback({ success: false, message: "Đường dẫn audioUrl không hợp lệ" });
          return;
        }

        const newMsg = await Message.create({
          conversationId: convId,
          sender: userId,
          type: msgType,
          text: messageText,
          audioUrl: finalAudioUrl,
          duration: Number(duration) || 0,
        });

        if (!conv) {
          conv = await Conversation.findById(convId);
        }
        const nextUnreadByUser = new Map();
        if (conv) {
          conv.lastMessage = {
            text: msgType === "audio" ? "🎤 Tin nhắn thoại" : messageText,
            sender: userId,
            createdAt: newMsg.createdAt,
          };
          if (!conv.unreadCounts || typeof conv.unreadCounts.set !== "function") {
            conv.unreadCounts = new Map();
          }
          const senderStr = String(userId);
          (conv.participants || []).forEach((pId) => {
            const uidStr = String(pId?._id || pId);
            if (uidStr === senderStr) {
              conv.unreadCounts.set(uidStr, 0);
              nextUnreadByUser.set(uidStr, 0);
            } else {
              const cur = Number(conv.unreadCounts.get(uidStr) || 0) + 1;
              conv.unreadCounts.set(uidStr, cur);
              nextUnreadByUser.set(uidStr, cur);
            }
          });
          await conv.save();
        }

        const populatedMsg = await Message.findById(newMsg._id)
          .populate("sender", "_id name avatar")
          .populate("reactions.userId", "_id name avatar");

        io.to(`conversation:${convId}`).emit("chat:message", populatedMsg);
        if (msgType === "audio") {
          io.to(`conversation:${convId}`).emit("new_voice_message", populatedMsg);
        }

        if (conv?.participants) {
          conv.participants.forEach((pId) => {
            const uidStr = String(pId?._id || pId);
            io.to(`user:${uidStr}`).emit("chat:conversation-updated", {
              conversationId: convId,
              lastMessage: {
                text: msgType === "audio" ? "🎤 Tin nhắn thoại" : messageText,
                sender: populatedMsg?.sender || userId,
                type: msgType,
                audioUrl: finalAudioUrl || "",
                createdAt: newMsg.createdAt,
              },
              unreadCount: nextUnreadByUser.get(uidStr) ?? 0,
              message: populatedMsg,
            });
            if (msgType === "audio") {
              io.to(`user:${uidStr}`).emit("new_voice_message", populatedMsg);
            }
          });
        }

        if (typeof callback === "function") callback({ success: true, data: populatedMsg });
      } catch (err) {
        console.error("[Socket] Lỗi send_message:", err.message);
        if (typeof callback === "function") callback({ success: false, message: err.message });
      }
    });

    /**
     * Sự kiện: join-room
     */
    socket.on("join-room", async (arg1, arg2, callback) => {
      try {
        let roomCode = "";
        let cb = typeof callback === "function" ? callback : null;

        if (typeof arg1 === "object" && arg1 !== null && arg1.roomCode) {
          roomCode = arg1.roomCode;
          if (typeof arg2 === "function") cb = arg2;
        } else {
          roomCode = arg1;
        }

        if (!roomCode) {
          if (typeof cb === "function") {
            cb({ success: false, message: "Thieu roomCode" });
          }
          return;
        }

        // BẢO MẬT: Xác thực live tokenVersion, trạng thái BLOCKED/DELETED & làm mới role trực tiếp từ DB
        const passedToken =
          (typeof arg1 === "object" && arg1?.token) ||
          socket.handshake.auth?.token ||
          socket.handshake.query?.token;

        const authResult = await verifySocketAuth(passedToken, { fresh: true, returnUser: true });
        if (!authResult || !authResult.userId || !authResult.user) {
          console.warn(`[Socket Security] Từ chối join-room không xác thực hoặc phiên đã thu hồi! Socket ID: ${socket.id}, Room: ${roomCode}`);
          socket.emit("error", "Unauthorized");
          if (typeof cb === "function") {
            cb({ success: false, message: "Unauthorized: Vui lòng đăng nhập lại để tham gia phòng học.", code: "UNAUTHORIZED" });
          }
          return;
        }

        const effectiveUserId = authResult.userId;
        const verifiedUserDoc = authResult.user;
        if (
          verifiedUserDoc.status === "BLOCKED" ||
          verifiedUserDoc.status === "DELETED" ||
          verifiedUserDoc.isBanned ||
          verifiedUserDoc.deletedAt
        ) {
          socket.emit("error", "Unauthorized");
          if (typeof cb === "function") {
            cb({ success: false, message: "Tài khoản không hợp lệ hoặc đã bị khóa.", code: "ACCOUNT_BANNED" });
          }
          return;
        }

        const normalizedCode = roomCode.trim().toUpperCase();

        // Kiểm tra phòng và kiểm tra lệnh cấm (ban)
        const checkRoom = await Room.findOne({ roomCode: normalizedCode });
        if (!checkRoom || !checkRoom.isActive || checkRoom.status === "closed") {
          if (typeof cb === "function") {
            cb({ success: false, message: "Phòng không tồn tại hoặc đã đóng." });
          }
          return;
        }

        const userId = String(verifiedUserDoc._id);
        const uIdStr = String(verifiedUserDoc._id);

        const incomingTabId = arg1?.tabId || arg2?.tabId || socket.handshake?.query?.tabId || "";
        socket.tabId = incomingTabId;

        const isMultiDeviceRequested = Boolean(
          arg1?.allowMultiDevice ||
          arg2?.allowMultiDevice
        );

        // Kiểm tra độc quyền phiên phòng học (Single Active Room Session / Switch Device như Google Meet)
        let existingSession = activeRoomSessions.get(uIdStr);
        let hasActiveDeviceInCall = false;
        let activeOtherSocket = null;
        let activeRoomOfOtherDevice = existingSession?.roomCode ? (existingSession.roomCode || "").trim().toUpperCase() : "";

        // Kiểm tra trạng thái ân hạn 15 giây F5 gần nhất của user này
        const refreshGraceKey = `${normalizedCode}_${uIdStr}`;
        const recentRefresh = recentRefreshSessions.get(refreshGraceKey);
        const isRecent15s = recentRefresh && (Date.now() - recentRefresh.timestamp < 15000);

        // Helper kiểm tra xem socket cũ có phải cùng tab vừa F5 hay không
        const isSameTabF5 = (otherSock) => {
          if (!otherSock) return false;
          if (incomingTabId && otherSock.tabId && incomingTabId === otherSock.tabId) {
            return true;
          }
          if (otherSock.isRefreshing) {
            return true;
          }
          if (isRecent15s && (recentRefresh.socketId === otherSock.id || (incomingTabId && recentRefresh.tabId === incomingTabId))) {
            return true;
          }
          return false;
        };

        // 1. Kiểm tra qua session cache nếu có
        if (existingSession) {
          const sRoomCode = (existingSession.roomCode || "").trim().toUpperCase();
          const deviceIds = existingSession.deviceSocketIds || (existingSession.socketId ? new Set([existingSession.socketId]) : new Set());

          for (const sid of deviceIds) {
            if (sid === socket.id) continue;
            const s = io.sockets.sockets.get(sid);
            if (s && s.connected && (s.roomCode === sRoomCode || (s.rooms && s.rooms.has(sRoomCode)))) {
              if (isSameTabF5(s)) {
                console.log(`[Socket Session] User ${uIdStr} vừa F5 tab ${incomingTabId || s.id}. Thay thế socket cũ không hiện modal.`);
                s.leave(sRoomCode);
                s.disconnect(true);
                existingSession.deviceSocketIds?.delete(sid);
                continue;
              }
              const isAlive = await pingSocketLiveness(s, 700);
              if (!isAlive) {
                console.log(`[Socket Session] Socket cũ ${s.id} không phản hồi ping (zombie/F5), dọn dẹp nhường chỗ cho socket mới.`);
                s.leave(sRoomCode);
                s.disconnect(true);
                existingSession.deviceSocketIds?.delete(sid);
                continue;
              }
              hasActiveDeviceInCall = true;
              activeOtherSocket = s;
              activeRoomOfOtherDevice = sRoomCode;
              break;
            }
          }
        }

        // 2. Bảo vệ 2 lớp: Quét trực tiếp các socket đang kết nối trong phòng đích normalizedCode
        if (!hasActiveDeviceInCall) {
          try {
            const socketsInTarget = await io.in(normalizedCode).fetchSockets();
            for (const s of socketsInTarget) {
              if (s.id !== socket.id) {
                const sUid = String(s.userData?.id || s.userData?._id || s.userId || s.authUserId || "");
                if (sUid && sUid === uIdStr) {
                  if (isSameTabF5(s)) {
                    console.log(`[Socket Target] User ${uIdStr} vừa F5 tab ${incomingTabId || s.id}. Dọn dẹp socket cũ.`);
                    s.leave(normalizedCode);
                    s.disconnect(true);
                    continue;
                  }
                  const isAlive = await pingSocketLiveness(s, 700);
                  if (!isAlive) {
                    console.log(`[Socket Target] Socket cũ ${s.id} không phản hồi ping (zombie/F5), dọn dẹp.`);
                    s.leave(normalizedCode);
                    s.disconnect(true);
                    continue;
                  }
                  hasActiveDeviceInCall = true;
                  activeOtherSocket = s;
                  activeRoomOfOtherDevice = normalizedCode;
                  break;
                }
              }
            }
          } catch (_) {}
        }

        // 3. Quét toàn bộ danh sách socket đang hoạt động xem user có đang ở phòng nào khác không
        if (!hasActiveDeviceInCall) {
          for (const [sid, s] of io.sockets.sockets.entries()) {
            if (sid !== socket.id && s.connected) {
              const sUid = String(s.userData?.id || s.userData?._id || s.userId || s.authUserId || "");
              if (sUid && sUid === uIdStr && (s.roomCode || (s.rooms && s.rooms.size > 1))) {
                if (isSameTabF5(s)) {
                  console.log(`[Socket All] User ${uIdStr} vừa F5 tab ${incomingTabId || s.id}. Dọn dẹp socket cũ.`);
                  s.leave(s.roomCode || normalizedCode);
                  s.disconnect(true);
                  continue;
                }
                const isAlive = await pingSocketLiveness(s, 700);
                if (!isAlive) {
                  s.leave(s.roomCode || normalizedCode);
                  s.disconnect(true);
                  continue;
                }
                hasActiveDeviceInCall = true;
                activeOtherSocket = s;
                activeRoomOfOtherDevice = s.roomCode || "";
                break;
              }
            }
          }
        }

        // Nếu phát hiện thiết bị khác đang trong cuộc gọi nhưng chưa có existingSession, tạo mới để theo dõi
        if (hasActiveDeviceInCall) {
          if (!existingSession) {
            existingSession = {
              socketId: activeOtherSocket.id,
              deviceSocketIds: new Set([activeOtherSocket.id]),
              roomId: checkRoom._id ? String(checkRoom._id) : activeRoomOfOtherDevice,
              roomCode: activeRoomOfOtherDevice || normalizedCode,
              userAgent: activeOtherSocket.handshake?.headers?.["user-agent"] || "",
            };
            activeRoomSessions.set(uIdStr, existingSession);
          } else {
            if (!existingSession.deviceSocketIds) {
              existingSession.deviceSocketIds = new Set([existingSession.socketId]);
            }
            if (activeOtherSocket?.id) {
              existingSession.deviceSocketIds.add(activeOtherSocket.id);
            }
          }
        }

        if (hasActiveDeviceInCall && !isMultiDeviceRequested) {
          // CÓ THIẾT BỊ KHÁC ĐANG TRONG CUỘC GỌI VÀ CHƯA CHỌN MULTI-DEVICE:
          // BẮT BUỘC PHẢI BẬT MÀN HÌNH XÁC NHẬN!
          console.log(
            `[Socket Session] Xung đột phiên thiết bị cho user ${uIdStr}. Socket đang chạy: ${activeOtherSocket?.id} (phòng ${activeRoomOfOtherDevice}), Socket mới: ${socket.id}`
          );

          // Thu thập thông tin phòng và thành viên hiện tại để hiển thị preview chuẩn Google Meet
          const previewParticipants = (checkRoom.participants || [])
            .map((p) => p.userId?.name || p.name || "")
            .filter(Boolean)
            .slice(0, 3);
          const totalCount = checkRoom.participants ? checkRoom.participants.length : 1;

          const conflictPayload = {
            currentRoomId: existingSession?.roomId || checkRoom._id,
            currentRoomCode: activeRoomOfOtherDevice || normalizedCode,
            targetRoomCode: normalizedCode,
            targetRoomTitle: checkRoom.title || `Phòng ${normalizedCode}`,
            membersCount: totalCount,
            previewParticipants,
            user: {
              id: uIdStr,
              name: verifiedUserDoc.name,
              avatar: verifiedUserDoc.avatar,
            },
          };

          socket.emit("room:device-conflict", conflictPayload);
          if (typeof cb === "function") {
            cb({
              success: false,
              deviceConflict: true,
              code: "DEVICE_CONFLICT",
              message:
                "Tài khoản của bạn hiện đang tham gia cuộc gọi trên thiết bị khác.",
              ...conflictPayload,
            });
          }
          return;
        }

        // Nếu người dùng chọn Đồng thời tham gia 2 thiết bị: ghi nhận socket này vào danh sách multiDevice
        if (hasActiveDeviceInCall && isMultiDeviceRequested) {
          if (!existingSession.deviceSocketIds) {
            existingSession.deviceSocketIds = new Set([existingSession.socketId]);
          }
          existingSession.deviceSocketIds.add(socket.id);
          socket.isMultiDevice = true;
          console.log(
            `[Socket Session] User ${uIdStr} ĐỒNG THỜI tham gia phòng ${normalizedCode} từ thiết bị thứ hai (socket ${socket.id})`
          );
        }

        if (
          checkRoom.bannedUsers &&
          checkRoom.bannedUsers.some((id) => String(id) === uIdStr)
        ) {
          if (typeof cb === "function") {
            cb({
              success: false,
              isBanned: true,
              message: "Bạn đã bị cấm tham gia phòng học này.",
            });
          }
          return;
        }

        const isHostUser = String(checkRoom.hostId?._id || checkRoom.hostId) === uIdStr;

        // Logic khóa tham gia phòng khác: Trong 10 phút chờ, Host bị chặn không được tham gia bất kỳ phòng khác
        if (uIdStr && !isHostUser) {
          const pendingHostRoom = await Room.findOne({
            hostId: uIdStr,
            status: "active",
            isActive: true,
            hostLeftAt: { $ne: null },
            roomCode: { $ne: normalizedCode },
          });

          if (pendingHostRoom && pendingHostRoom.hostLeftAt) {
            const elapsed = Date.now() - new Date(pendingHostRoom.hostLeftAt).getTime();
            if (elapsed < 10 * 60 * 1000) {
              if (typeof cb === "function") {
                return cb({
                  success: false,
                  hasPendingHostRoom: true,
                  pendingRoomCode: pendingHostRoom.roomCode,
                  message:
                    "Bạn đang có một phòng học đang chờ. Hãy quay lại phòng của bạn để tiếp tục hoặc bấm kết thúc phiên học.",
                });
              }
              return;
            }
          }
        }

        // Kiểm tra phòng có bị khóa tạm thời bởi chủ phòng không
        if (checkRoom.isLocked && !isHostUser) {
          if (typeof cb === "function") {
            cb({
              success: false,
              isLocked: true,
              message: "Phòng học hiện đang bị khóa bởi chủ phòng.",
            });
          }
          return;
        }

        // Kiểm tra quyền truy cập phòng (Access Permission / Waiting Room)
        if (checkRoom.accessType === "APPROVAL_REQUIRED") {
          const isHost = isHostUser;
          const isApproved =
            checkRoom.approvedUsers &&
            checkRoom.approvedUsers.some((id) => String(id) === uIdStr);

          if (!isHost && !isApproved) {
            if (typeof cb === "function") {
              cb({
                success: false,
                requiresApproval: true,
                message: "Phòng học yêu cầu chủ phòng xét duyệt trước khi tham gia.",
                room: {
                  title: checkRoom.title,
                  roomCode: normalizedCode,
                  hostId: checkRoom.hostId,
                  accessType: checkRoom.accessType,
                },
              });
            }
            return;
          }
        }

        // Kiểm tra giới hạn sĩ số phòng (maxMembers) cho người tham gia mới qua socket
        const alreadyInParticipants = (checkRoom.participants || []).some(
          (p) => String(p.userId?._id || p.userId || "") === uIdStr
        );
        if (!isHostUser && !alreadyInParticipants) {
          const uniqueMemberCount = new Set(
            (checkRoom.participants || [])
              .map((p) => String(p.userId?._id || p.userId || ""))
              .filter(Boolean)
          ).size;
          if (uniqueMemberCount >= (checkRoom.maxMembers || 20)) {
            if (typeof cb === "function") {
              cb({
                success: false,
                isFull: true,
                message: `Phòng học đã đạt giới hạn tối đa (${checkRoom.maxMembers || 20} thành viên).`,
              });
            }
            return;
          }
        }

        socket.join(normalizedCode);

        const isEffectivePro = Boolean(
          verifiedUserDoc.role === "ADMIN" ||
          (verifiedUserDoc.isPro && (!verifiedUserDoc.proExpiresAt || new Date() <= new Date(verifiedUserDoc.proExpiresAt)))
        );

        // Lưu thông tin vào socket instance (Được bảo vệ 100%: Dùng định danh đã verify từ Database, KHÔNG chứa email PII)
        socket.roomCode = normalizedCode;
        socket.userData = {
          id: uIdStr,
          _id: uIdStr,
          name: verifiedUserDoc.name,
          avatar: verifiedUserDoc.avatar,
          role: verifiedUserDoc.role || "USER",
          status: verifiedUserDoc.status || "ACTIVE",
          isPro: isEffectivePro,
          equippedTitle: verifiedUserDoc.equippedTitle || verifiedUserDoc.title || "Học viên",
          title: verifiedUserDoc.title || "Học viên",
          isTitleVisible:
            typeof arg1 === "object" && arg1?.user?.isTitleVisible !== undefined
              ? Boolean(arg1.user.isTitleVisible)
              : true,
        };
        socket.userId = uIdStr;
        socket.joinTimestamp = Date.now();
        socket.lastHeartbeatTime = Date.now();

        // Lấy trạng thái phòng & cập nhật trạng thái hiển thị danh hiệu nếu có
        const roomState = getOrCreateRoomState(normalizedCode);
        if (uIdStr) {
          roomState.sessionParticipantIds.add(uIdStr);
        }

        // Lưu metadata phòng vào roomState phục vụ kiểm tra cờ vua & broadcast phân quyền
        const roomHostStr = String(checkRoom.hostId?._id || checkRoom.hostId || checkRoom.host?._id || checkRoom.host || "");
        roomState.hostId = roomHostStr;
        roomState.isPrivate = Boolean(checkRoom.isPrivate);
        roomState.accessType = checkRoom.accessType || "OPEN";
        roomState.isChessRoom = Boolean(checkRoom.type === "chess" || checkRoom.category === "chess");

        // Nếu là Host, gửi danh sách người đang chờ duyệt (không lộ email)
        const isHost = Boolean(roomHostStr && (roomHostStr === uIdStr || (socket.authUserId && roomHostStr === String(socket.authUserId))));
        if (isHost && roomState.pendingRequests) {
          socket.emit("room:pending-updated", {
            roomCode: normalizedCode,
            pendingList: sanitizePendingList(roomState.pendingRequests),
          });
        }
        if (uIdStr && socket.userData.isTitleVisible !== undefined) {
          roomState.titleVisibility.set(uIdStr, Boolean(socket.userData.isTitleVisible));
        }

        // Nếu user này vừa ngắt kết nối do F5 hoặc rớt mạng ngắn, hủy timer xóa phòng
        if (uIdStr) {
          const graceKey = `${normalizedCode}_${uIdStr}`;
          if (disconnectGraceTimers.has(graceKey)) {
            console.log(`[Socket] User [${socket.userData?.name || uIdStr}] đã kết nối lại phòng ${normalizedCode} -> Hủy timer ân hạn`);
            clearTimeout(disconnectGraceTimers.get(graceKey));
            disconnectGraceTimers.delete(graceKey);
          }
        }

        // Nếu người vừa tham gia là Host và phòng đang chạy timer 10 phút vắng mặt -> Hủy timer
        if (isHost && (hostAbsenceTimers.has(normalizedCode) || checkRoom.hostLeftAt)) {
          console.log(`[Socket] Host [${socket.userData?.name || uIdStr}] đã quay trở lại phòng ${normalizedCode} -> Hủy bộ đếm timeout vắng mặt.`);
          cancelHostAbsenceTimer(normalizedCode);
          await Room.updateOne({ roomCode: normalizedCode }, { $set: { hostLeftAt: null } });
          io.to(normalizedCode).emit("room:host-returned", {
            message: "Chủ phòng đã quay trở lại cuộc gọi.",
          });
          if (shouldBroadcastRoomGlobally(checkRoom)) {
            io.emit("dashboard:room-updated", { roomCode: normalizedCode });
            io.emit("room_list_updated", { roomCode: normalizedCode, action: "updated" });
          } else if (roomHostStr) {
            io.to(`user:${roomHostStr}`).emit("dashboard:room-updated", { roomCode: normalizedCode });
            io.to(`user:${roomHostStr}`).emit("room_list_updated", { roomCode: normalizedCode, action: "updated" });
          }
        }

        // Lên lịch kết thúc phiên học sau 24 giờ tối đa
        checkAndScheduleMaxDuration(checkRoom, io);

        // Cập nhật mảng participants trong database nếu có userId (so sánh ObjectId chuẩn)
        if (userId) {
          try {
            const userObjId = mongoose.Types.ObjectId.isValid(userId)
              ? new mongoose.Types.ObjectId(userId)
              : userId;
            await Room.findOneAndUpdate(
              {
                roomCode: normalizedCode,
                "participants.userId": { $ne: userObjId },
              },
              {
                $push: {
                  participants: {
                    userId: userObjId,
                    joinedAt: new Date(),
                  },
                },
              }
            );
          } catch (dbErr) {
            console.error("[Socket] Loi cap nhat participants DB:", dbErr.message);
          }
        }

        // Phát sự kiện user-joined tới các thành viên khác trong phòng NGAY LẬP TỨC
        // Nếu là thiết bị phụ (Multi-device companion) của cùng một người dùng:
        // Coi như user ảo (2 thiết bị nhưng là 1 user), KHÔNG phát user-joined để không làm tăng số lượng người hoặc hiện 2 người
        if (!socket.isMultiDevice) {
          socket.to(normalizedCode).emit("room:user-joined", socket.userData);
        }

        // Lấy thông tin phòng và danh sách participants mới nhất từ DB (không lấy email)
        const currentRoom = await Room.findOne({ roomCode: normalizedCode })
          .populate("hostId", PUBLIC_ROOM_USER_SELECT)
          .populate("participants.userId", PUBLIC_ROOM_USER_SELECT)
          .lean();

        // Khử trùng triệt để mảng participants (ngăn ngừa tuyệt đối 1 user hiển thị thành 2 người)
        if (currentRoom?.participants && Array.isArray(currentRoom.participants)) {
          const seenPIds = new Set();
          const cleanParticipants = [];
          let hadDuplicateParticipants = false;
          for (const p of currentRoom.participants) {
            const pUid = String(p.userId?._id || p.userId || "");
            if (pUid && !seenPIds.has(pUid)) {
              seenPIds.add(pUid);
              cleanParticipants.push(p);
            } else if (pUid) {
              hadDuplicateParticipants = true;
            }
          }
          if (hadDuplicateParticipants) {
            Room.updateOne({ _id: currentRoom._id }, { $set: { participants: cleanParticipants } }).catch(() => {});
          }
          currentRoom.participants = cleanParticipants;
          // Đối chiếu và tự dọn user "ma" (mất kết nối từ phiên trước / restart server) trước khi broadcast
          currentRoom.participants = await pruneStaleParticipants(io, currentRoom, uIdStr ? [uIdStr] : []);
        }

        // Nếu phòng có nhiều hơn 1 người -> Hủy bỏ timer đếm ngược phòng 1 người
        if (currentRoom && currentRoom.participants && currentRoom.participants.length > 1) {
          cancelAloneCountdown(normalizedCode, io);
        }

        // Đồng bộ danh sách toàn bộ participants tới TẤT CẢ các thành viên trong phòng (Zero-latency <50ms)
        if (currentRoom) {
          const membersSyncPayload = {
            roomCode: normalizedCode,
            participants: currentRoom.participants,
            hostId: currentRoom.hostId,
            titleVisibility: Object.fromEntries(roomState.titleVisibility),
            raisedHands: Object.fromEntries(roomState.raisedHands),
            focusStatuses: Object.fromEntries(roomState.focusStatuses),
            isLocked: Boolean(currentRoom.isLocked),
            pinnedItem: roomState.pinnedItem,
          };
          // Cho chính người vừa vào
          socket.emit("room:members-sync", membersSyncPayload);
          // Phát ngay cho mọi thành viên khác đang trong phòng
          socket.to(normalizedCode).emit("room:members-sync", membersSyncPayload);
          // Đồng bộ số lượng thành viên ra Dashboard realtime (chỉ gửi sĩ số với phòng xét duyệt, gửi đầy đủ cho Host)
          emitDashboardRoomMembersSync(io, currentRoom, normalizedCode);
        }

        // Gửi lịch sử chat và trạng thái Pomodoro hiện tại
        socket.emit("chat:sync-messages", roomState.messages);

        // Đồng bộ danh sách tài liệu phòng học đã chia sẻ
        RoomFile.find({ roomCode: normalizedCode })
          .sort({ createdAt: -1 })
          .then((files) => {
            socket.emit("room:sync-files", files);
          })
          .catch((err) => {
            console.error("[Socket] Loi sync RoomFiles:", err.message);
          });
        socket.emit("pomodoro:sync", {
          duration: roomState.pomodoro.duration,
          remaining: roomState.pomodoro.remaining,
          isRunning: roomState.pomodoro.isRunning,
          mode: roomState.pomodoro.mode,
        });

        // Gửi lịch sử nét vẽ và hình ảnh bảng trắng hiện có trong bộ đệm
        const drawings = getRoomDrawings(normalizedCode);
        const images = getRoomImages(normalizedCode);
        socket.emit("whiteboard:sync", drawings);
        socket.emit("board:sync-images", images);

        // Đồng bộ danh sách thông báo của phiên phòng học
        socket.emit("room:notifications-sync", roomState.notifications || []);

        // Đồng bộ trạng thái có ai trong phòng đang bật chép lời hay không
        const hasActiveTranscription = (roomState.transcriptionListeners?.size || 0) > 0;
        socket.emit("room:transcription-status-changed", {
          hasActiveListener: hasActiveTranscription,
        });

        // Cập nhật phiên độc quyền hoạt động của user trên socket này (bảo toàn danh sách thiết bị)
        const currentSess = activeRoomSessions.get(uIdStr);
        const deviceIds = currentSess?.deviceSocketIds || new Set();
        if (currentSess?.socketId) {
          deviceIds.add(currentSess.socketId);
        }
        deviceIds.add(socket.id);

        activeRoomSessions.set(uIdStr, {
          socketId: currentSess?.socketId || socket.id,
          deviceSocketIds: deviceIds,
          roomId: checkRoom._id ? String(checkRoom._id) : normalizedCode,
          roomCode: normalizedCode,
          userAgent: socket.handshake?.headers?.["user-agent"] || "",
        });

        console.log(
          `[Socket] User [${socket.userData?.name || userId || socket.id}] da gia nhap phong ${normalizedCode}`
        );

        if (typeof cb === "function") {
          cb({
            success: true,
            participants: currentRoom ? currentRoom.participants : [],
            hostId: currentRoom ? currentRoom.hostId : null,
            titleVisibility: Object.fromEntries(roomState.titleVisibility),
            raisedHands: Object.fromEntries(roomState.raisedHands),
            focusStatuses: Object.fromEntries(roomState.focusStatuses),
            isLocked: Boolean(currentRoom ? currentRoom.isLocked : checkRoom.isLocked),
            pinnedItem: roomState.pinnedItem,
            messages: roomState.messages,
            notifications: roomState.notifications || [],
            drawings,
            images,
            accessType: checkRoom ? checkRoom.accessType : "OPEN",
            pendingList: isHost && roomState.pendingRequests ? sanitizePendingList(roomState.pendingRequests) : [],
            pomodoro: {
              duration: roomState.pomodoro.duration,
              remaining: roomState.pomodoro.remaining,
              isRunning: roomState.pomodoro.isRunning,
              mode: roomState.pomodoro.mode,
            },
          });
        }
      } catch (err) {
        console.error("[Socket] Loi khi xu ly join-room:", err.message);
        if (typeof cb === "function") {
          cb({ success: false, error: err.message });
        }
      }
    });

    /**
     * Sự kiện: room:request-members-sync
     * Cho phép client yêu cầu đồng bộ tức thì danh sách thành viên chuẩn từ server (khi window focus hoặc sau reconnect)
     */
    socket.on("room:request-members-sync", async ({ roomCode } = {}) => {
      try {
        const nowMs = Date.now();
        if (nowMs - (socket._lastMembersSyncAt || 0) < 1000) return;
        socket._lastMembersSyncAt = nowMs;

        const code = (roomCode || socket.roomCode || "").trim().toUpperCase();
        const uId = await verifySocketAuth();
        if (!uId || !code || !isAuthorizedForRoom(code)) return;

        const currentRoom = await Room.findOne({ roomCode: code })
          .populate("hostId", PUBLIC_ROOM_USER_SELECT)
          .populate("participants.userId", PUBLIC_ROOM_USER_SELECT)
          .lean();

        if (currentRoom) {
          const roomState = getOrCreateRoomState(code);
          socket.emit("room:members-sync", {
            roomCode: code,
            participants: currentRoom.participants,
            hostId: currentRoom.hostId,
            titleVisibility: Object.fromEntries(roomState.titleVisibility),
            raisedHands: Object.fromEntries(roomState.raisedHands),
            focusStatuses: Object.fromEntries(roomState.focusStatuses),
            isLocked: Boolean(currentRoom.isLocked),
            pinnedItem: roomState.pinnedItem,
          });
          // Đồng bộ lại tin nhắn (bao gồm các tin nhắn/bình chọn vừa thu hồi khi thiết bị tạm ngủ) và thông báo phòng
          socket.emit("chat:sync-messages", roomState.messages || []);
          socket.emit("room:notifications-sync", roomState.notifications || []);
        }
      } catch (err) {
        console.error("[Socket] Lỗi xử lý room:request-members-sync:", err.message);
      }
    });

    /**
     * Sự kiện: room:request-join
     * Client người dùng đang chờ phê duyệt emit yêu cầu vào phòng
     */
    socket.on("room:request-join", async (data, callback) => {
      try {
        const code = (data?.roomCode || data?.roomId || "").trim().toUpperCase();
        const uId = await verifySocketAuth(data?.token);
        const cb = typeof callback === "function" ? callback : null;

        if (!uId) {
          if (cb) cb({ success: false, message: "Unauthorized" });
          return;
        }
        if (!code) {
          if (cb) cb({ success: false, message: "Thiếu thông tin phòng." });
          return;
        }
        const userDoc = await User.findById(uId).select("name avatar");
        const user = userDoc || socket.userData || {};

        const room = await Room.findOne({ roomCode: code, isActive: true });
        if (!room) {
          socket.emit("room:join-rejected", { roomCode: code, message: "Phòng học không tồn tại hoặc đã đóng." });
          if (cb) cb({ success: false, message: "Phòng học không tồn tại hoặc đã đóng." });
          return;
        }

        // Kiểm tra nếu bị cấm
        if (room.bannedUsers && room.bannedUsers.some((bId) => String(bId) === uId)) {
          socket.emit("room:join-rejected", { roomCode: code, message: "Bạn đã bị cấm vào phòng học này." });
          if (cb) cb({ success: false, isBanned: true, message: "Bạn đã bị cấm vào phòng học này." });
          return;
        }

        const isHost = String(room.hostId?._id || room.hostId) === uId;

        // Kiểm tra nếu phòng bị khóa tạm thời
        if (room.isLocked && !isHost) {
          socket.emit("room:join-rejected", {
            roomCode: code,
            isLocked: true,
            message: "Phòng học hiện đang bị khóa bởi chủ phòng.",
          });
          if (cb) cb({ success: false, isLocked: true, message: "Phòng học hiện đang bị khóa bởi chủ phòng." });
          return;
        }

        const isApproved =
          room.accessType === "OPEN" ||
          (room.approvedUsers && room.approvedUsers.some((aId) => String(aId) === uId));

        if (isHost || isApproved) {
          socket.emit("room:join-approved", { roomCode: code });
          if (cb) cb({ success: true, isApproved: true });
          return;
        }

        // Lưu thông tin người chờ
        const state = getOrCreateRoomState(code);
        const existingPending = state.pendingRequests.get(uId);
        const now = Date.now();
        // Tránh spam thông báo / toast nếu client emit lặp lại trong 5 giây
        const shouldNotify = !existingPending || (now - (existingPending._lastNotified || 0) > 5000);

        const pendingUser = {
          userId: uId,
          name: user?.name || "Người dùng",
          avatar: user?.avatar || "",
          socketId: socket.id,
          requestedAt: new Date().toISOString(),
          _lastNotified: now,
        };

        const hostIdStr = String(room.hostId?._id || room.hostId);
        state.hostId = hostIdStr;
        state.pendingRequests.set(uId, pendingUser);
        socket.waitingRoomCode = code;
        socket.waitingUserId = uId;
        socket.join(`waiting:${code}`);

        // Đồng bộ vào MongoDB Room.pendingMembers nếu chưa có
        try {
          await Room.updateOne(
            { roomCode: code, "pendingMembers.user": { $ne: uId } },
            { $push: { pendingMembers: { user: uId, requestedAt: new Date() } } }
          );
        } catch (_) {}

        const pendingList = sanitizePendingList(state.pendingRequests);
        const publicPendingUser = {
          userId: pendingUser.userId,
          name: pendingUser.name,
          avatar: pendingUser.avatar,
          socketId: pendingUser.socketId,
          requestedAt: pendingUser.requestedAt,
        };

        // Báo cho chủ phòng (chỉ gửi 1 thông báo và 1 toast nếu cùng phiên)
        if (shouldNotify) {
          // 1. Gửi sự kiện Toast tới Chủ phòng
          io.to(`user:${hostIdStr}`).emit("room:join-requested", {
            roomCode: code,
            pendingUser: publicPendingUser,
            pendingList,
          });

          // 2. Gửi thông báo tới Chuông phòng học của Chủ phòng
          const joinNotif = {
            id: `join_req_${uId}`,
            type: "JOIN_REQUEST",
            senderId: uId,
            senderName: user?.name || "Người dùng",
            senderAvatar: user?.avatar || "",
            title: "Yêu cầu vào phòng",
            message: `${user?.name || "Người dùng"} đang chờ bạn phê duyệt vào phòng`,
            body: `${user?.name || "Người dùng"} đang chờ bạn phê duyệt vào phòng`,
            createdAt: new Date().toISOString(),
            hostOnly: true,
            targetUserId: uId,
          };
          io.to(`user:${hostIdStr}`).emit("room:notification-new", joinNotif);
        }

        // BẢO MẬT: Chỉ phát danh sách người chờ duyệt cho CHỦ PHÒNG, không phát ra toàn bộ phòng
        await emitPendingUpdatedToHost(io, code, pendingList, hostIdStr);

        console.log(`[Socket] User [${pendingUser.name} (${uId})] đang chờ duyệt vào phòng ${code}`);
        if (cb) cb({ success: true, pending: true, pendingUser: publicPendingUser });
      } catch (err) {
        console.error("[Socket] Lỗi room:request-join:", err.message);
      }
    });

    /**
     * Sự kiện: room:handle-join-request
     * Chủ phòng duyệt (APPROVE) hoặc từ chối (REJECT / APPROVE_ALL) yêu cầu vào phòng
     */
    socket.on("room:handle-join-request", async ({ roomCode, targetUserId, action }, callback) => {
      try {
        const code = (roomCode || socket.roomCode || "").trim().toUpperCase();
        const callerId = await verifySocketAuth();
        const cb = typeof callback === "function" ? callback : null;

        if (!code || !callerId) {
          if (cb) cb({ success: false, message: "Unauthorized" });
          return;
        }
        const room = await Room.findOne({ roomCode: code, isActive: true });
        if (!room) {
          if (cb) cb({ success: false, message: "Phòng học không tồn tại." });
          return;
        }

        // Chỉ chủ phòng mới có quyền duyệt
        const hostIdStr = String(room.hostId?._id || room.hostId);
        if (hostIdStr !== callerId) {
          if (cb) cb({ success: false, message: "Chỉ chủ phòng mới có quyền duyệt thành viên." });
          return;
        }

        const state = getOrCreateRoomState(code);
        state.hostId = hostIdStr;

        if (action === "APPROVE" && targetUserId) {
          const targetUIdStr = String(targetUserId);
          state.pendingRequests.delete(targetUIdStr);

          // Cập nhật MongoDB
          try {
            await Room.updateOne(
              { roomCode: code },
              {
                $addToSet: { approvedUsers: targetUIdStr },
                $pull: { pendingMembers: { user: targetUIdStr } },
              }
            );
          } catch (_) {}

          // Phát sự kiện được duyệt cho user đích
          io.to(`user:${targetUIdStr}`).emit("room:join-approved", { roomCode: code });
          io.to(`waiting:${code}`).emit("room:check-approval", {
            approvedUserId: targetUIdStr,
            roomCode: code,
          });

          const pendingList = sanitizePendingList(state.pendingRequests);
          await emitPendingUpdatedToHost(io, code, pendingList, hostIdStr);
          if (cb) cb({ success: true, pendingList });
        } else if (action === "REJECT" && targetUserId) {
          const targetUIdStr = String(targetUserId);
          state.pendingRequests.delete(targetUIdStr);

          try {
            await Room.updateOne(
              { roomCode: code },
              { $pull: { pendingMembers: { user: targetUIdStr } } }
            );
          } catch (_) {}

          io.to(`user:${targetUIdStr}`).emit("room:join-rejected", {
            roomCode: code,
            message: "Yêu cầu tham gia phòng của bạn đã bị từ chối.",
          });
          io.to(`waiting:${code}`).emit("room:check-rejection", {
            rejectedUserId: targetUIdStr,
            roomCode: code,
            message: "Yêu cầu tham gia phòng của bạn đã bị từ chối.",
          });

          const pendingList = sanitizePendingList(state.pendingRequests);
          await emitPendingUpdatedToHost(io, code, pendingList, hostIdStr);
          if (cb) cb({ success: true, pendingList });
        } else if (action === "APPROVE_ALL") {
          const allPending = Array.from(state.pendingRequests.values());
          state.pendingRequests.clear();

          const ids = allPending.map((p) => p.userId);
          try {
            await Room.updateOne(
              { roomCode: code },
              {
                $addToSet: { approvedUsers: { $each: ids } },
                $set: { pendingMembers: [] },
              }
            );
          } catch (_) {}

          for (const p of allPending) {
            io.to(`user:${p.userId}`).emit("room:join-approved", { roomCode: code });
          }
          io.to(`waiting:${code}`).emit("room:join-approved", { roomCode: code });

          await emitPendingUpdatedToHost(io, code, [], hostIdStr);
          if (cb) cb({ success: true, pendingList: [] });
        }
      } catch (err) {
        console.error("[Socket] Lỗi room:handle-join-request:", err.message);
      }
    });

    /**
     * Sự kiện: room:cancel-join-request
     * Người dùng tự hủy yêu cầu chờ vào phòng
     */
    socket.on("room:cancel-join-request", async ({ roomCode } = {}) => {
      try {
        const uId = await verifySocketAuth();
        const code = (roomCode || socket.waitingRoomCode || "").trim().toUpperCase();
        if (!code || !uId) return;

        const state = roomStates.get(code);
        if (state?.pendingRequests?.has(uId)) {
          state.pendingRequests.delete(uId);
          try {
            await Room.updateOne(
              { roomCode: code },
              { $pull: { pendingMembers: { user: uId } } }
            );
          } catch (_) {}
          const pendingList = sanitizePendingList(state.pendingRequests);
          await emitPendingUpdatedToHost(io, code, pendingList, state.hostId);
        }
        socket.leave(`waiting:${code}`);
        socket.waitingRoomCode = null;
        socket.waitingUserId = null;
      } catch (err) {
        console.error("[Socket] Lỗi room:cancel-join-request:", err.message);
      }
    });

    /**
     * Sự kiện: room:toggle-title-visibility
     * Bật/tắt hiển thị danh hiệu của chính user cho mọi người trong phòng
     */
    socket.on("room:toggle-title-visibility", async ({ roomCode, isVisible }) => {
      const code = (roomCode || socket.roomCode || "").trim().toUpperCase();
      const uId = await verifySocketAuth();
      if (!code || !uId || !isAuthorizedForRoom(code)) return;

      const state = getOrCreateRoomState(code);
      state.titleVisibility.set(uId, Boolean(isVisible));

      // Phát sự kiện tới tất cả client trong phòng
      io.to(code).emit("room:user-title-visibility", {
        userId: uId,
        isVisible: Boolean(isVisible),
      });
    });

    /**
     * Sự kiện: room:toggle-hand
     * Client emit: room:toggle-hand { roomId, isHandRaised: boolean }
     * Server broadcast: room:hand-updated { userId, userName, isHandRaised }
     */
    socket.on("room:toggle-hand", async (data) => {
      const roomCode = (data?.roomId || data?.roomCode || socket.roomCode || "").trim().toUpperCase();
      const isHandRaised = Boolean(data?.isHandRaised);
      const uId = await verifySocketAuth();
      const userName = socket.userData?.name || "Thành viên";
      if (!roomCode || !uId || !isAuthorizedForRoom(roomCode)) return;

      const state = getOrCreateRoomState(roomCode);
      const currentlyRaised = Boolean(state.raisedHands.get(uId)?.isHandRaised);

      // Chống phát lặp sự kiện: nếu trạng thái không thay đổi thì bỏ qua
      if (currentlyRaised === isHandRaised) {
        return;
      }

      if (isHandRaised) {
        state.raisedHands.set(uId, { isHandRaised: true, userName, raisedAt: Date.now() });

        // Tạo thông báo giơ tay trong phiên phòng học
        const handNotif = {
          id: `rn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: "HAND_RAISED",
          senderId: uId,
          senderName: userName,
          senderAvatar: socket.userData?.avatar || "",
          title: "Giơ tay phát biểu",
          message: `${userName} vừa giơ tay phát biểu ✋`,
          createdAt: new Date().toISOString(),
        };
        addRoomNotification(roomCode, handNotif, io);
      } else {
        state.raisedHands.delete(uId);
      }

      // Broadcast cho toàn bộ thành viên trong phòng
      io.to(roomCode).emit("room:hand-updated", {
        userId: uId,
        userName,
        isHandRaised,
      });
      console.log(`[Socket] User [${userName} (${uId})] ${isHandRaised ? "GIO TAY" : "HA TAY"} phong ${roomCode}`);
    });

    /**
     * Sự kiện: room:send-reaction
     * Client emit: room:send-reaction { roomId, emoji, senderName }
     * Server broadcast: room:receive-reaction { emoji, senderName }
     */
    socket.on("room:send-reaction", async (data) => {
      const roomCode = (data?.roomId || data?.roomCode || socket.roomCode || "").trim().toUpperCase();
      const emoji = data?.emoji;
      const uId = await verifySocketAuth();
      const senderName = socket.userData?.name || "Thành viên";
      if (!roomCode || !emoji || !uId || !isAuthorizedForRoom(roomCode)) return;

      // Rate limit chống spam trên server: tối thiểu 400ms giữa các lần bắn reaction cho mỗi socket
      const now = Date.now();
      if (socket.lastReactionAt && now - socket.lastReactionAt < 400) {
        return;
      }
      socket.lastReactionAt = now;

      // Broadcast reaction cho mọi người trong phòng TRỪ người gửi
      // (client người gửi đã tự triggerReaction "Bạn" tức thì ở frontend)
      socket.to(roomCode).emit("room:receive-reaction", {
        emoji,
        senderName,
        reactionId: `rx_${now}_${Math.random().toString(36).slice(2, 7)}`,
        senderSocketId: socket.id,
      });
    });

    /**
     * Sự kiện: chat:send-message
     * payload: { roomCode, text, file, type, audioUrl, duration, replyTo }
     */
    socket.on("chat:send-message", async (data) => {
      try {
        const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const callerId = await verifySocketAuth();
        if (!roomCode || !callerId || !isAuthorizedForRoom(roomCode)) return;
        const text = (data?.text || "").trim();
        const rawAudioUrl = typeof data?.audioUrl === "string" ? data.audioUrl.trim() : "";
        const duration = Math.max(0, Math.min(600, Math.round(Number(data?.duration) || 0)));
        const file = data?.file || (data?.fileUrl ? {
          fileUrl: data.fileUrl,
          fileName: data.fileName || "Tài liệu",
          fileType: data.fileType || "document",
          fileSize: data.fileSize || 0,
        } : null);

        if (file && file.fileUrl && !/^https?:\/\//i.test(String(file.fileUrl).trim())) {
          return;
        }
        if (rawAudioUrl && !/^https?:\/\//i.test(rawAudioUrl)) {
          return;
        }
        if (rawAudioUrl) {
          const audioOwner = getCloudinaryAssetOwner(rawAudioUrl);
          if (audioOwner && String(audioOwner) !== String(callerId)) {
            return;
          }
        }
        if (file && file.fileName) {
          file.fileName = fixUtf8FileName(file.fileName);
        }

        const isVoice = Boolean(rawAudioUrl || data?.type === "audio");
        if (!text && !file && !rawAudioUrl) return;

        const roomState = getOrCreateRoomState(roomCode);
        const user = socket.userData;

        const time = new Date().toLocaleTimeString("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
        });

        const replyTo = data?.replyTo
          ? {
              messageId: data.replyTo.messageId,
              senderName: data.replyTo.senderName,
              contentPreview: (data.replyTo.contentPreview || "").slice(0, 100),
            }
          : null;

        const newMsg = {
          id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: isVoice ? "audio" : "text",
          text,
          audioUrl: rawAudioUrl || "",
          duration: isVoice ? Math.max(1, duration) : 0,
          file: file || null,
          replyTo,
          author: user?.name || "Người dùng",
          sender: {
            id: String(user?.id || user?._id || socket.id),
            name: user?.name || "Người dùng",
            avatar: user?.avatar || "",
          },
          time,
          system: false,
          isRecalled: false,
          recalledAt: null,
          recalledBy: null,
        };

        roomState.messages.push(newMsg);
        if (roomState.messages.length > 100) {
          roomState.messages.shift();
        }

        io.to(roomCode).emit("chat:new-message", newMsg);

        if (isVoice && rawAudioUrl) {
          const voiceNotif = {
            id: `rn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            messageId: newMsg.id,
            type: "CHAT_MESSAGE",
            senderId: String(user?.id || user?._id || socket.id),
            senderName: user?.name || "Người dùng",
            senderAvatar: user?.avatar || "",
            title: `Tin nhắn thoại từ ${user?.name || "Thành viên"}`,
            message: "🎤 Đã gửi một tin nhắn thoại",
            createdAt: new Date().toISOString(),
          };
          addRoomNotification(roomCode, voiceNotif, io);
          return;
        }

        // Lưu metadata vào RoomFile nếu có đính kèm file
        if (file && file.fileUrl) {
          try {
            const senderUserId = user?.id || user?._id || callerId || null;
            if (senderUserId) {
              // BẢO MẬT: Chỉ lưu publicId Cloudinary nếu tệp thuộc quyền sở hữu của chính người gửi (virtual_study_room/u_<senderUserId>/...)
              const ownedCloud = extractSafeCloudinaryPublicId(file.fileUrl, senderUserId);
              const savedFile = await RoomFile.create({
                roomCode,
                messageId: newMsg.id,
                senderId: senderUserId,
                senderName: user?.name || "Thành viên",
                senderAvatar: user?.avatar || "",
                fileUrl: file.fileUrl,
                fileName: file.fileName || "Tài liệu",
                fileType: file.fileType || "document",
                fileSize: file.fileSize || 0,
                publicId: ownedCloud?.publicId || "",
                resourceType: ownedCloud?.resourceType || (file.fileType === "image" ? "image" : "raw"),
              });
              io.to(roomCode).emit("room:file-shared", savedFile);

              // Bắn thông báo realtime tới phòng học (chỉ tồn tại trong phiên phòng học)
              const fileNotif = {
                id: `rn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                messageId: newMsg.id,
                type: file.fileType === "image" ? "IMAGE_SHARED" : "FILE_SHARED",
                senderId: String(senderUserId || socket.id),
                senderName: user?.name || "Thành viên",
                senderAvatar: user?.avatar || "",
                title: file.fileType === "image" ? "Ảnh mới trong phòng" : "Tài liệu mới trong phòng",
                message: `${user?.name || "Thành viên"} vừa chia sẻ "${file.fileName || "Tệp tin"}"`,
                fileUrl: file.fileUrl,
                fileName: file.fileName,
                fileType: file.fileType || "document",
                createdAt: new Date().toISOString(),
              };
              addRoomNotification(roomCode, fileNotif, io);
            }
          } catch (dbErr) {
            console.error("[Socket] Loi luu RoomFile:", dbErr.message);
          }
        } else if (text) {
          // Tin nhắn văn bản thông thường
          const chatNotif = {
            id: `rn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            messageId: newMsg.id,
            type: "CHAT_MESSAGE",
            senderId: String(user?.id || user?._id || socket.id),
            senderName: user?.name || "Người dùng",
            senderAvatar: user?.avatar || "",
            title: `Tin nhắn từ ${user?.name || "Thành viên"}`,
            message: text.length > 70 ? text.slice(0, 70) + "..." : text,
            createdAt: new Date().toISOString(),
          };
          addRoomNotification(roomCode, chatNotif, io);
        }
      } catch (err) {
        console.error("[Socket] Loi chat:send-message:", err.message);
      }
    });

    /**
     * Sự kiện: chat:recall-message
     * Thu hồi tin nhắn đa phương tiện realtime (hỗ trợ cả Chat phòng học và Chat cá nhân/nhóm)
     * payload: { roomCode?, conversationId?, messageId }
     */
    socket.on("chat:recall-message", async (data, callback) => {
      const cb = typeof callback === "function" ? callback : () => {};
      try {
        const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const conversationId = data?.conversationId;
        const messageId = data?.messageId;

        if (!messageId) {
          return cb({ success: false, message: "Thiếu mã tin nhắn cần thu hồi." });
        }

        // TRƯỜNG HỢP 1: Thu hồi tin nhắn trong Hội thoại cá nhân / nhóm (Conversation)
        if (conversationId || (!roomCode && messageId)) {
          const currentUserId = await verifySocketAuth();
          if (!currentUserId || !mongoose.Types.ObjectId.isValid(messageId)) {
            return cb({ success: false, message: "Unauthorized hoặc mã tin nhắn không hợp lệ." });
          }

          const message = await Message.findById(messageId);
          if (!message) {
            return cb({ success: false, message: "Không tìm thấy tin nhắn." });
          }

          if (String(message.sender) !== String(currentUserId)) {
            return cb({
              success: false,
              message: "Bạn chỉ có thể thu hồi tin nhắn do chính bạn gửi.",
            });
          }

          // BẢO MẬT: Luôn lấy conversationId từ bản ghi Message trong DB, tuyệt đối không tin payload client
          const convId = String(message.conversationId);
          if (conversationId && String(conversationId) !== convId) {
            return cb({
              success: false,
              message: "conversationId không khớp với tin nhắn.",
            });
          }

          const isConvParticipant = await Conversation.exists({
            _id: convId,
            participants: currentUserId,
          });
          if (!isConvParticipant) {
            return cb({
              success: false,
              message: "Bạn không thuộc cuộc trò chuyện này.",
            });
          }

          // BẢO MẬT: Chỉ xóa tệp Cloudinary thuộc quyền sở hữu của chính người gửi và không còn tham chiếu nơi khác
          if (!message.isRevoked && !message.isRecalled) {
            const mediaToDelete = [message.fileUrl, message.image, message.audioUrl].filter(Boolean);
            for (const mediaUrl of mediaToDelete) {
              try {
                const fileInfo = extractSafeCloudinaryPublicId(mediaUrl, currentUserId);
                if (fileInfo?.publicId && cloudinary?.uploader) {
                  const [otherMsgRef, avatarRef] = await Promise.all([
                    Message.exists({
                      _id: { $ne: message._id },
                      $or: [{ fileUrl: mediaUrl }, { image: mediaUrl }, { audioUrl: mediaUrl }],
                    }),
                    User.exists({ avatar: mediaUrl }),
                  ]);
                  if (!otherMsgRef && !avatarRef) {
                    await cloudinary.uploader.destroy(fileInfo.publicId, {
                      resource_type: fileInfo.resourceType || "auto",
                      invalidate: true,
                    });
                  }
                }
              } catch (cErr) {
                console.warn("[Socket recall] Lỗi xóa Cloudinary:", cErr.message);
              }
            }

            const revokedAt = new Date();
            message.isRevoked = true;
            message.revokedAt = revokedAt;
            message.isRecalled = true;
            message.recalledAt = revokedAt;
            message.text = "";
            message.image = "";
            message.audioUrl = "";
            message.duration = 0;
            message.fileUrl = "";
            message.fileName = "";
            message.fileType = "";
            message.fileSize = 0;
            message.reactions = [];
            await message.save();
          }

          const populatedMessage = await Message.findById(message._id).populate(
            "sender",
            "_id name avatar"
          );

          const conv = await Conversation.findById(convId);
          let isLatestMessage = false;
          if (conv) {
            const latestMessage = await Message.findOne({
              conversationId: convId,
            }).sort({ createdAt: -1 });

            if (latestMessage) {
              isLatestMessage = String(latestMessage._id) === String(message._id);
              const isLatestRecalled = Boolean(latestMessage.isRevoked || latestMessage.isRecalled);
              let lastText = isLatestRecalled
                ? "Tin nhắn đã bị thu hồi"
                : latestMessage.text;
              if (!lastText && !isLatestRecalled) {
                if (latestMessage.audioUrl) lastText = "🎤 [Tin nhắn thoại]";
                else if (latestMessage.image) lastText = "[Hình ảnh]";
                else if (latestMessage.fileUrl)
                  lastText = `[Tài liệu: ${latestMessage.fileName || "Tập tin"}]`;
              }
              conv.lastMessage = {
                text: lastText || "Tin nhắn đã bị thu hồi",
                sender: latestMessage.sender,
                createdAt: latestMessage.createdAt,
              };
              await conv.save();
            }

            if (isLatestMessage) {
              Notification.updateMany(
                {
                  type: "MESSAGE",
                  sender: currentUserId,
                  link: `/dashboard?chat=${convId}`,
                },
                { $set: { message: "Tin nhắn đã bị thu hồi" } }
              ).catch(() => {});
            }
          }

          const payload = {
            messageId: String(message._id),
            conversationId: convId,
            isRevoked: true,
            isRecalled: true,
            revokedAt: message.revokedAt,
            recalledAt: message.recalledAt,
            recalledBy: String(currentUserId),
            isLatestMessage,
            lastMessage: conv?.lastMessage || null,
            message: populatedMessage,
          };

          const convUpdatePayload = {
            conversationId: convId,
            lastMessage: conv?.lastMessage || null,
            isRecalled: isLatestMessage,
          };

          for (const targetRoom of [`conversation:${convId}`, String(convId)]) {
            io.to(targetRoom).emit("chat:message-revoked", payload);
            io.to(targetRoom).emit("chat:message-recalled", payload);
            io.to(targetRoom).emit("message:recalled", payload);
            io.to(targetRoom).emit("message_recalled", payload);
          }

          if (conv && Array.isArray(conv.participants)) {
            conv.participants.forEach((pId) => {
              const uidStr = String(pId?._id || pId);
              io.to(`user:${uidStr}`).emit("chat:message-revoked", payload);
              io.to(`user:${uidStr}`).emit("chat:message-recalled", payload);
              io.to(`user:${uidStr}`).emit("message:recalled", payload);
              io.to(`user:${uidStr}`).emit("message_recalled", payload);
              io.to(`user:${uidStr}`).emit("chat:conversation-updated", convUpdatePayload);
              io.to(`user:${uidStr}`).emit("conversation:updated", convUpdatePayload);
            });
          }

          return cb({ success: true, message: "Đã thu hồi tin nhắn thành công." });
        }

        // TRƯỜNG HỢP 2: Thu hồi tin nhắn trong phòng học trực tuyến (Room Chat)
        const authInfo = await verifySocketAuth(null, { fresh: true, returnUser: true });
        if (!authInfo || !roomCode || !isAuthorizedForRoom(roomCode)) {
          return cb({ success: false, message: "Không có quyền thao tác trong phòng học này." });
        }

        const roomState = getOrCreateRoomState(roomCode);
        const msg = roomState.messages.find((m) => String(m.id) === String(messageId));
        if (!msg) {
          return cb({ success: false, message: "Không tìm thấy tin nhắn hoặc tin nhắn đã bị xóa." });
        }

        if (msg.isRecalled) {
          return cb({ success: false, message: "Tin nhắn này đã được thu hồi trước đó." });
        }

        const currentUserId = String(authInfo.userId || "");
        const senderUserId = String(
          msg.sender?.id || msg.sender?._id || msg.poll?.createdBy?.id || ""
        );

        // Kiểm tra xem người yêu cầu có phải là Chủ phòng (Host) hoặc ADMIN live từ DB không
        let isHost = false;
        try {
          const roomDoc = await Room.findOne({ roomCode });
          if (roomDoc && currentUserId) {
            isHost = String(roomDoc.hostId) === currentUserId;
          }
        } catch (_) {}

        if (!isHost && authInfo.user?.role === "ADMIN") {
          isHost = true;
        }

        // Chỉ chính chủ người gửi hoặc Chủ phòng mới có quyền thu hồi
        if (!currentUserId || (currentUserId !== senderUserId && !isHost)) {
          return cb({
            success: false,
            message: "Bạn không có quyền thu hồi tin nhắn này.",
          });
        }

        const fileData = msg.file || (msg.fileUrl ? { fileUrl: msg.fileUrl, fileName: msg.fileName } : null);
        const recalledFileUrl = fileData?.fileUrl || null;
        const recalledAudioUrl = msg.audioUrl || null;

        // 1a. Nếu là tin nhắn thoại trong phòng -> Xóa file âm thanh Cloudinary thuộc sở hữu người gửi
        if (recalledAudioUrl && senderUserId && cloudinary?.uploader) {
          try {
            const parsedAudio = extractSafeCloudinaryPublicId(recalledAudioUrl, senderUserId);
            if (parsedAudio?.publicId) {
              const otherMsgRef = await Message.exists({
                $or: [{ audioUrl: recalledAudioUrl }, { fileUrl: recalledAudioUrl }],
              });
              if (!otherMsgRef) {
                await cloudinary.uploader.destroy(parsedAudio.publicId, {
                  resource_type: parsedAudio.resourceType || "video",
                  invalidate: true,
                });
              }
            }
          } catch (audioErr) {
            console.warn("[RecallMessage] Lỗi dọn voice Cloudinary:", audioErr.message);
          }
        }

        // 1b. Nếu có tệp đính kèm / hình ảnh -> Chỉ xóa trên Cloudinary nếu tệp thuộc sở hữu chính người gửi file
        if (recalledFileUrl) {
          try {
            const filesToDelete = await RoomFile.find({
              roomCode,
              $or: [{ messageId: msg.id }, { fileUrl: recalledFileUrl }],
            });

            for (const f of filesToDelete) {
              const fileOwnerId = String(f.senderId || senderUserId || "");
              let publicId = "";
              let resourceType = f.resourceType;
              if (f.publicId && fileOwnerId && isOwnedCloudinaryAsset(f.publicId, fileOwnerId)) {
                publicId = f.publicId;
              } else if (f.fileUrl && fileOwnerId) {
                const parsed = extractSafeCloudinaryPublicId(f.fileUrl, fileOwnerId);
                if (parsed) {
                  publicId = parsed.publicId;
                  resourceType = parsed.resourceType;
                }
              }

              if (publicId && cloudinary?.uploader) {
                const [otherRoomRef, avatarRef] = await Promise.all([
                  RoomFile.exists({ _id: { $ne: f._id }, publicId }),
                  f.fileUrl ? User.exists({ avatar: f.fileUrl }) : Promise.resolve(null),
                ]);
                if (!otherRoomRef && !avatarRef) {
                  const resType =
                    resourceType ||
                    (f.fileType === "image" ? "image" : f.fileType === "audio" ? "video" : "raw");
                  await cloudinary.uploader.destroy(publicId, { resource_type: resType });
                  console.log(`[RecallMessage] Đã xóa Cloudinary: ${publicId} (${resType})`);
                }
              }
            }

            await RoomFile.deleteMany({
              roomCode,
              $or: [{ messageId: msg.id }, { fileUrl: recalledFileUrl }],
            });

            // Broadcast sự kiện xóa tệp cho toàn phòng để tab Tài liệu lập tức cập nhật
            io.to(roomCode).emit("room:file-deleted", {
              fileUrl: recalledFileUrl,
              messageId: msg.id,
            });
          } catch (fileErr) {
            console.warn("[RecallMessage] Lỗi dọn tệp đính kèm:", fileErr.message);
          }
        }

        // 2. Cập nhật trạng thái tin nhắn trong bộ nhớ RAM của phòng học
        const recalledAt = new Date().toISOString();
        const recalledByName = socket.userData?.name || "Người dùng";
        const pollId = msg.poll?.id || (msg.type === "poll" ? msg.id : null);

        msg.isRecalled = true;
        msg.isRevoked = true;
        msg.recalledAt = recalledAt;
        msg.recalledBy = recalledByName;
        msg.text = msg.type === "poll" || msg.poll ? "Bình chọn này đã được thu hồi" : "";
        msg.audioUrl = "";
        msg.duration = 0;
        msg.file = null;
        msg.fileUrl = null;
        msg.fileName = null;
        msg.fileType = null;
        msg.fileSize = 0;

        // Cập nhật trích dẫn trả lời (replyTo) của các tin nhắn sau nếu đang trỏ tới tin nhắn vừa thu hồi
        roomState.messages.forEach((otherMsg) => {
          if (otherMsg?.replyTo && String(otherMsg.replyTo.messageId) === String(msg.id)) {
            otherMsg.replyTo = {
              ...otherMsg.replyTo,
              contentPreview: "Tin nhắn đã bị thu hồi",
              isRecalled: true,
            };
          }
        });

        // Tự động gỡ ghim nếu tin nhắn / tệp bị thu hồi đang được ghim trên đầu khung chat
        let unpinned = false;
        if (
          roomState.pinnedItem &&
          (String(roomState.pinnedItem.id) === String(msg.id) ||
            (recalledFileUrl && roomState.pinnedItem.fileUrl === recalledFileUrl))
        ) {
          roomState.pinnedItem = null;
          unpinned = true;
          io.to(roomCode).emit("chat:item-unpinned", { roomCode, messageId: msg.id });
        }

        if (msg.poll) {
          msg.poll.isRecalled = true;
          msg.poll.recalledAt = recalledAt;
          msg.poll.recalledBy = recalledByName;
          msg.poll.options = [];
          msg.poll.totalVotes = 0;
        }

        if (pollId && roomState.polls?.has(pollId)) {
          const p = roomState.polls.get(pollId);
          if (p) {
            p.isRecalled = true;
            p.recalledAt = recalledAt;
            p.recalledBy = recalledByName;
            p.options = [];
            p.totalVotes = 0;
          }
        }

        // 3. Broadcast sự kiện thu hồi realtime tới tất cả mọi người trong phòng
        const recallPayload = {
          roomCode,
          messageId: String(msg.id),
          pollId: pollId ? String(pollId) : undefined,
          recalledBy: recalledByName,
          recalledAt,
          fileUrl: recalledFileUrl,
          isPoll: Boolean(pollId),
          isRecalled: true,
          isRevoked: true,
          unpinned,
        };

        io.to(roomCode).emit("chat:message-recalled", recallPayload);
        io.to(roomCode).emit("chat:message-revoked", recallPayload);
        io.to(roomCode).emit("message_recalled", recallPayload);
        io.to(roomCode).emit("message:recalled", recallPayload);
        if (pollId) {
          io.to(roomCode).emit("poll_recalled", recallPayload);
          io.to(roomCode).emit("poll:recalled", recallPayload);
          io.to(roomCode).emit("poll:vote-updated", {
            roomCode,
            pollId,
            isRecalled: true,
            options: [],
            totalVotes: 0,
            poll: msg.poll,
          });
          io.to(roomCode).emit("poll_updated", {
            roomCode,
            pollId,
            isRecalled: true,
            options: [],
            totalVotes: 0,
            poll: msg.poll,
          });
        }

        // 4. Loại bỏ thông báo tương ứng trong session notifications & phát realtime tới chuông thông báo phòng
        if (roomState.notifications && roomState.notifications.length > 0) {
          const beforeLen = roomState.notifications.length;
          roomState.notifications = roomState.notifications.filter((n) => {
            if (n.messageId && String(n.messageId) === String(msg.id)) return false;
            if (pollId && n.pollId && String(n.pollId) === String(pollId)) return false;
            if (recalledFileUrl && n.fileUrl === recalledFileUrl) return false;
            return true;
          });
          if (roomState.notifications.length !== beforeLen) {
            io.to(roomCode).emit("room:notification-removed", {
              roomCode,
              messageId: String(msg.id),
              pollId: pollId ? String(pollId) : undefined,
              fileUrl: recalledFileUrl || undefined,
            });
          }
        }

        return cb({ success: true, message: "Đã thu hồi tin nhắn thành công.", payload: recallPayload });
      } catch (err) {
        console.error("[Socket] Lỗi chat:recall-message:", err.message);
        return cb({ success: false, message: "Không thể thu hồi tin nhắn: " + err.message });
      }
    });

    /**
     * Sự kiện: room:transcript-segment
     * Nhận đoạn chép lời từ client và broadcast tới tất cả thành viên trong phòng (yêu cầu Pro live hoặc có listener Pro đang bật)
     */
    socket.on("room:transcript-segment", async ({ roomCode, text, id } = {}) => {
      try {
        if (!roomCode || typeof text !== "string" || !text.trim()) return;
        const normalizedCode = String(roomCode).trim().toUpperCase();
        const authInfo = await verifySocketAuth(null, { returnUser: true });
        if (!authInfo || !isAuthorizedForRoom(normalizedCode)) return;

        const targetUserId = authInfo.userId;
        const state = getOrCreateRoomState(normalizedCode);
        const callerIsPro = isUserProActive(authInfo.user);
        const hasProListener = Boolean(state.transcriptionListeners && state.transcriptionListeners.size > 0);
        if (!callerIsPro && !hasProListener) return;

        if (!checkSocketTranscriptRateLimit(targetUserId)) return;

        const resolvedSpeakerName = socket.userData?.name || "Thành viên";
        const timeStr = new Date().toLocaleTimeString("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
        });

        const segment = {
          id: typeof id === "string" && id.length <= 80 ? id : `ts_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          roomCode: normalizedCode,
          text: text.trim().slice(0, MAX_TRANSCRIPT_SEGMENT_LEN),
          speakerName: resolvedSpeakerName,
          speakerId: targetUserId,
          userId: targetUserId,
          time: timeStr,
          createdAt: new Date(),
        };

        // BẢO MẬT: Chỉ lưu lịch sử xuất file .txt / TRANSCRIPT notification cho tài khoản Pro/Admin hợp lệ và trong giới hạn RAM/đĩa
        if (callerIsPro) {
          appendUserTranscriptSegment(state, targetUserId, segment);
        }

        // Broadcast đoạn chép lời cho toàn bộ phòng để người bật chép lời nhận được (cả bản thân lẫn người khác nói)
        io.to(normalizedCode).emit("room:receive-transcript", segment);
      } catch (err) {
        console.warn("[Socket] Lỗi nhận room:transcript-segment:", err.message);
      }
    });

    /**
     * Sự kiện: room:transcript-interim
     * Broadcast đoạn thoại đang nói dở (interim text) để hiển thị nhấp nháy thời gian thực
     */
    socket.on("room:transcript-interim", async ({ roomCode, text } = {}) => {
      try {
        if (!roomCode) return;
        const normalizedCode = String(roomCode).trim().toUpperCase();
        const authInfo = await verifySocketAuth(null, { returnUser: true });
        if (!authInfo || !isAuthorizedForRoom(normalizedCode)) return;
        const targetUserId = authInfo.userId;
        const state = getOrCreateRoomState(normalizedCode);
        const callerIsPro = isUserProActive(authInfo.user);
        const hasProListener = Boolean(state.transcriptionListeners && state.transcriptionListeners.size > 0);
        if (!callerIsPro && !hasProListener) return;

        const resolvedSpeakerName = socket.userData?.name || "Thành viên";

        socket.to(normalizedCode).emit("room:receive-transcript-interim", {
          roomCode: normalizedCode,
          speakerId: targetUserId,
          userId: targetUserId,
          speakerName: resolvedSpeakerName,
          text: String(text || "").trim().slice(0, 1000),
        });
      } catch (_) {}
    });

    /**
     * Sự kiện: room:speech-audio-chunk
     * Nhận đoạn âm thanh từ client và chép lời bằng Google Gemini Flash Multimodal AI
     */
    socket.on("room:speech-audio-chunk", async ({ roomCode, audioBase64, mimeType, id } = {}) => {
      try {
        if (!roomCode || typeof audioBase64 !== "string" || !audioBase64) return;
        if (audioBase64.length > 2500000) return;

        const safeMimeType = normalizeAllowedAudioMime(mimeType || "audio/webm");
        if (!safeMimeType) return;

        const normalizedCode = String(roomCode).trim().toUpperCase();
        const authInfo = await verifySocketAuth(null, { returnUser: true });
        if (!authInfo || !isAuthorizedForRoom(normalizedCode)) return;

        const targetUserId = authInfo.userId;
        const state = getOrCreateRoomState(normalizedCode);
        const hasProListener = Boolean(state.transcriptionListeners && state.transcriptionListeners.size > 0);
        const callerIsPro = isUserProActive(authInfo.user);
        if (!callerIsPro && !hasProListener) return;

        if (!checkSocketAiRateLimit(targetUserId)) return;

        const resolvedSpeakerName = socket.userData?.name || "Thành viên";

        const text = await transcribeAudioWithGemini({
          audioBase64,
          mimeType: safeMimeType,
          roomSubject: normalizedCode,
        });

        if (text && text.trim() && !text.includes("[EMPTY]")) {
          const timeStr = new Date().toLocaleTimeString("vi-VN", {
            hour: "2-digit",
            minute: "2-digit",
          });

          const segment = {
            id: typeof id === "string" && id.length <= 80 ? id : `gm_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            roomCode: normalizedCode,
            text: text.trim().slice(0, MAX_TRANSCRIPT_SEGMENT_LEN),
            speakerName: resolvedSpeakerName,
            speakerId: targetUserId,
            userId: targetUserId,
            time: timeStr,
            aiPowered: true,
            createdAt: new Date(),
          };

          if (callerIsPro) {
            appendUserTranscriptSegment(state, targetUserId, segment);
          }

          // Broadcast đoạn chép lời chuẩn xác từ Gemini cho toàn bộ phòng
          io.to(normalizedCode).emit("room:receive-transcript", segment);
        }
      } catch (err) {
        console.warn("[Socket] Lỗi xử lý room:speech-audio-chunk với Gemini:", err.message);
      }
    });

    /**
     * Sự kiện: room:transcription-toggle
     * Bật/tắt trạng thái có người đang theo dõi chép lời trong phòng
     */
    socket.on("room:transcription-toggle", async ({ roomCode, isEnabled } = {}) => {
      try {
        const normalizedCode = (roomCode || "").trim().toUpperCase();
        const authInfo = await verifySocketAuth(null, { returnUser: true });
        if (!authInfo || !normalizedCode || !isAuthorizedForRoom(normalizedCode)) return;
        const state = getOrCreateRoomState(normalizedCode);
        if (!state.transcriptionListeners) {
          state.transcriptionListeners = new Set();
        }
        if (isEnabled) {
          if (!isUserProActive(authInfo.user)) {
            return;
          }
          state.transcriptionListeners.add(socket.id);
        } else {
          state.transcriptionListeners.delete(socket.id);
        }
        const hasActiveListener = state.transcriptionListeners.size > 0;
        io.to(normalizedCode).emit("room:transcription-status-changed", {
          hasActiveListener,
        });
      } catch (err) {
        console.warn("[Socket] Lỗi room:transcription-toggle:", err.message);
      }
    });

    /**
     * Sự kiện: room:transcript-sync
     * Nhận đồng bộ toàn bộ mảng lịch sử chép lời từ client cho riêng user đó
     */
    socket.on("room:transcript-sync", async ({ roomCode, fullHistory } = {}) => {
      try {
        if (!roomCode || !Array.isArray(fullHistory)) return;
        const normalizedCode = String(roomCode).trim().toUpperCase();
        const authInfo = await verifySocketAuth(null, { returnUser: true });
        if (!authInfo || !isAuthorizedForRoom(normalizedCode)) return;
        if (!isUserProActive(authInfo.user)) return;
        const targetUserId = authInfo.userId;

        const state = getOrCreateRoomState(normalizedCode);
        if (!state.userTranscriptBytes) state.userTranscriptBytes = new Map();
        const boundedHistory = [];
        let totalBytes = 0;
        for (const item of fullHistory.slice(0, MAX_TRANSCRIPT_SEGMENTS_PER_USER)) {
          const cleanText = String(item?.text || "").trim().slice(0, MAX_TRANSCRIPT_SEGMENT_LEN);
          if (!cleanText) continue;
          const entryBytes = Buffer.byteLength(cleanText, "utf8") + 64;
          if (totalBytes + entryBytes > MAX_TRANSCRIPT_BYTES_PER_USER) break;
          totalBytes += entryBytes;
          boundedHistory.push({
            text: cleanText,
            speakerName: String(item?.speakerName || "Bạn").slice(0, 100),
            time: item?.time || new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
            createdAt: new Date(),
          });
        }
        state.userTranscripts.set(targetUserId, boundedHistory);
        state.userTranscriptBytes.set(targetUserId, totalBytes);
      } catch (err) {
        console.warn("[Socket] Lỗi nhận room:transcript-sync:", err.message);
      }
    });

    /**
     * Sự kiện: pomodoro:start
     */
    socket.on("pomodoro:start", async (data) => {
      const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
      if (roomCode && isAuthorizedForRoom(roomCode) && (await verifySocketAuth())) {
        startPomodoro(roomCode, io);
      }
    });

    /**
     * Sự kiện: pomodoro:pause
     */
    socket.on("pomodoro:pause", async (data) => {
      const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
      if (roomCode && isAuthorizedForRoom(roomCode) && (await verifySocketAuth())) {
        pausePomodoro(roomCode, io);
      }
    });

    /**
     * Sự kiện: pomodoro:reset
     */
    socket.on("pomodoro:reset", async (data) => {
      const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
      if (roomCode && isAuthorizedForRoom(roomCode) && (await verifySocketAuth())) {
        resetPomodoro(roomCode, io);
      }
    });

    /**
     * Sự kiện: pomodoro:set-duration
     * payload: { roomCode, minutes }
     */
    socket.on("pomodoro:set-duration", async (data) => {
      const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
      const minutes = data?.minutes;
      if (roomCode && minutes && isAuthorizedForRoom(roomCode) && (await verifySocketAuth())) {
        setPomodoroDuration(roomCode, minutes, io);
      }
    });

    // Đăng ký các sự kiện vẽ bảng trắng Whiteboard
    registerWhiteboardHandlers(io, socket);

    /**
     * Sự kiện: room:kick-member
     * Host mời tạm thời một thành viên ra khỏi phòng
     * payload: { roomCode, targetUserId, reason }
     */
    socket.on("room:kick-member", async (data, callback) => {
      const cb = typeof callback === "function" ? callback : () => {};
      try {
        const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const targetUserId = data?.targetUserId;
        const reason = data?.reason || "Chủ phòng đã mời bạn ra khỏi phòng";
        const hostUserId = await verifySocketAuth(data?.token);

        if (!roomCode || !targetUserId) {
          return cb({ success: false, message: "Thiếu thông tin roomCode hoặc targetUserId" });
        }

        const room = await Room.findOne({ roomCode });
        if (!room) {
          return cb({ success: false, message: "Phòng học không tồn tại" });
        }

        const roomHostIdStr = String(room.hostId?._id || room.hostId);
        if (!hostUserId || roomHostIdStr !== String(hostUserId)) {
          return cb({ success: false, message: "Chỉ chủ phòng mới có quyền mời thành viên rời phòng" });
        }

        if (String(targetUserId) === String(hostUserId)) {
          return cb({ success: false, message: "Chủ phòng không thể tự mời chính mình rời phòng" });
        }

        // Tìm thông tin của target user để hiển thị tên
        let targetName = "Thành viên";
        const targetUserDoc = await User.findById(targetUserId);
        if (targetUserDoc) targetName = targetUserDoc.name;

        // Xóa targetUserId khỏi mảng participants
        await Room.findOneAndUpdate(
          { roomCode },
          { $pull: { participants: { userId: targetUserId } } }
        );

        // Hủy timer ân hạn disconnect nếu có
        const graceKey = `${roomCode}_${targetUserId}`;
        if (disconnectGraceTimers.has(graceKey)) {
          clearTimeout(disconnectGraceTimers.get(graceKey));
          disconnectGraceTimers.delete(graceKey);
        }

        // Thêm tin nhắn hệ thống vào khung chat
        const roomState = getOrCreateRoomState(roomCode);
        const sysMsg = {
          id: `sys_${Date.now()}`,
          text: `"${targetName}" đã được chủ phòng mời ra khỏi phòng học.`,
          sender: { id: "system", name: "Hệ thống" },
          time: new Date().toLocaleTimeString("vi-VN", {
            hour: "2-digit",
            minute: "2-digit",
          }),
          system: true,
        };
        roomState.messages.push(sysMsg);
        if (roomState.messages.length > 100) roomState.messages.shift();
        io.to(roomCode).emit("chat:new-message", sysMsg);

        // Xóa trạng thái giơ tay nếu có
        if (roomState?.raisedHands && roomState.raisedHands.has(String(targetUserId))) {
          roomState.raisedHands.delete(String(targetUserId));
          io.to(roomCode).emit("room:hand-updated", {
            userId: String(targetUserId),
            userName: targetName,
            isHandRaised: false,
          });
        }

        // Phát sự kiện kick đến toàn bộ room (bao gồm targetUser)
        io.to(roomCode).emit("room:user-kicked", {
          roomCode,
          targetUserId: String(targetUserId),
          targetName,
          reason,
          hostName: socket.userData?.name || "Chủ phòng",
        });

        // Xóa socket của targetUser khỏi roomCode và thu hồi phiên LiveKit
        const socketsInRoom = await io.in(roomCode).fetchSockets();
        for (const s of socketsInRoom) {
          const sUserId = s.userData?.id || s.userData?._id || s.authUserId;
          if (String(sUserId) === String(targetUserId)) {
            s.leave(roomCode);
            s.roomCode = null;
          }
        }
        await removeParticipantFromLiveKit(roomCode, targetUserId);

        // Đồng bộ lại danh sách thành viên mới nhất (không lộ email)
        const updatedRoom = await Room.findOne({ roomCode })
          .populate("hostId", PUBLIC_ROOM_USER_SELECT)
          .populate("participants.userId", PUBLIC_ROOM_USER_SELECT);

        if (updatedRoom) {
          io.to(roomCode).emit("room:members-sync", {
            roomCode,
            participants: updatedRoom.participants,
            hostId: updatedRoom.hostId,
          });
          emitDashboardRoomMembersSync(io, updatedRoom, roomCode);
        }

        console.log(`[Socket] Host [${socket.userData?.name}] da KICK thanh vien [${targetName}] khoi phong ${roomCode}`);
        cb({ success: true, message: `Đã mời "${targetName}" ra khỏi phòng.` });
      } catch (err) {
        console.error("[Socket] Loi kick-member:", err.message);
        cb({ success: false, message: err.message });
      }
    });

    /**
     * Sự kiện: room:ban-member
     * Host cấm thành viên vào phòng cho đến khi phòng đóng
     * payload: { roomCode, targetUserId, reason }
     */
    socket.on("room:ban-member", async (data, callback) => {
      const cb = typeof callback === "function" ? callback : () => {};
      try {
        const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const targetUserId = data?.targetUserId;
        const reason = data?.reason || "Chủ phòng đã cấm bạn vào phòng này";
        const hostUserId = await verifySocketAuth(data?.token);

        if (!roomCode || !targetUserId) {
          return cb({ success: false, message: "Thiếu thông tin roomCode hoặc targetUserId" });
        }

        const room = await Room.findOne({ roomCode });
        if (!room) {
          return cb({ success: false, message: "Phòng học không tồn tại" });
        }

        const roomHostIdStr = String(room.hostId?._id || room.hostId);
        if (!hostUserId || roomHostIdStr !== String(hostUserId)) {
          return cb({ success: false, message: "Chỉ chủ phòng mới có quyền cấm thành viên" });
        }

        if (String(targetUserId) === String(hostUserId)) {
          return cb({ success: false, message: "Chủ phòng không thể tự cấm chính mình" });
        }

        // Tìm thông tin của target user để hiển thị tên
        let targetName = "Thành viên";
        const targetUserDoc = await User.findById(targetUserId);
        if (targetUserDoc) targetName = targetUserDoc.name;

        // Xóa targetUserId khỏi participants và thêm vào bannedUsers
        await Room.findOneAndUpdate(
          { roomCode },
          {
            $pull: { participants: { userId: targetUserId } },
            $addToSet: { bannedUsers: targetUserId },
          }
        );

        // Hủy timer ân hạn disconnect nếu có
        const graceKey = `${roomCode}_${targetUserId}`;
        if (disconnectGraceTimers.has(graceKey)) {
          clearTimeout(disconnectGraceTimers.get(graceKey));
          disconnectGraceTimers.delete(graceKey);
        }

        // Thêm tin nhắn hệ thống vào khung chat
        const roomState = getOrCreateRoomState(roomCode);
        const sysMsg = {
          id: `sys_${Date.now()}`,
          text: `"${targetName}" đã bị chủ phòng cấm tham gia phòng học này.`,
          sender: { id: "system", name: "Hệ thống" },
          time: new Date().toLocaleTimeString("vi-VN", {
            hour: "2-digit",
            minute: "2-digit",
          }),
          system: true,
        };
        roomState.messages.push(sysMsg);
        if (roomState.messages.length > 100) roomState.messages.shift();
        io.to(roomCode).emit("chat:new-message", sysMsg);

        // Xóa trạng thái giơ tay nếu có
        if (roomState?.raisedHands && roomState.raisedHands.has(String(targetUserId))) {
          roomState.raisedHands.delete(String(targetUserId));
          io.to(roomCode).emit("room:hand-updated", {
            userId: String(targetUserId),
            userName: targetName,
            isHandRaised: false,
          });
        }

        // Phát sự kiện ban đến toàn bộ room (bao gồm targetUser)
        io.to(roomCode).emit("room:user-banned", {
          roomCode,
          targetUserId: String(targetUserId),
          targetName,
          reason,
          hostName: socket.userData?.name || "Chủ phòng",
        });

        // Xóa socket của targetUser khỏi roomCode và thu hồi phiên LiveKit
        const socketsInRoom = await io.in(roomCode).fetchSockets();
        for (const s of socketsInRoom) {
          const sUserId = s.userData?.id || s.userData?._id || s.authUserId;
          if (String(sUserId) === String(targetUserId)) {
            s.leave(roomCode);
            s.roomCode = null;
          }
        }
        await removeParticipantFromLiveKit(roomCode, targetUserId);

        // Đồng bộ lại danh sách thành viên mới nhất (không lộ email)
        const updatedRoom = await Room.findOne({ roomCode })
          .populate("hostId", PUBLIC_ROOM_USER_SELECT)
          .populate("participants.userId", PUBLIC_ROOM_USER_SELECT);

        if (updatedRoom) {
          io.to(roomCode).emit("room:members-sync", {
            roomCode,
            participants: updatedRoom.participants,
            hostId: updatedRoom.hostId,
          });
          emitDashboardRoomMembersSync(io, updatedRoom, roomCode);
        }

        console.log(`[Socket] Host [${socket.userData?.name}] da BAN thanh vien [${targetName}] khoi phong ${roomCode}`);
        cb({ success: true, message: `Đã cấm "${targetName}" tham gia phòng học.` });
      } catch (err) {
        console.error("[Socket] Loi ban-member:", err.message);
        cb({ success: false, message: err.message });
      }
    });

    /**
     * Sự kiện: room:toggle-lock
     * Host bật/tắt khóa phòng học tạm thời
     * payload: { roomCode, isLocked }
     */
    socket.on("room:toggle-lock", async (data, callback) => {
      const cb = typeof callback === "function" ? callback : () => {};
      try {
        const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const isLocked = Boolean(data?.isLocked);
        const uId = await verifySocketAuth(data?.token);

        if (!uId) {
          return cb({ success: false, message: "Unauthorized." });
        }
        if (!roomCode) {
          return cb({ success: false, message: "Thiếu mã phòng." });
        }

        const room = await Room.findOne({ roomCode });
        if (!room) {
          return cb({ success: false, message: "Phòng không tồn tại." });
        }

        if (String(room.hostId) !== uId) {
          return cb({ success: false, message: "Chỉ chủ phòng mới có quyền khóa/mở khóa phòng." });
        }

        await Room.updateOne({ roomCode }, { $set: { isLocked } });

        // Broadcast realtime cập nhật khóa phòng cho mọi người trong phòng (và Dashboard nếu phòng công khai)
        io.to(roomCode).emit("room:lock-updated", { isLocked, roomCode });
        if (shouldBroadcastRoomGlobally(room)) {
          io.emit("dashboard:room-updated", { roomCode, isLocked });
        }

        // Tin nhắn hệ thống thông báo trạng thái
        const roomState = getOrCreateRoomState(roomCode);
        const sysMsg = {
          id: `sys_${Date.now()}`,
          text: `Chủ phòng đã ${isLocked ? "khóa tạm thời" : "mở khóa"} phòng học.`,
          sender: { id: "system", name: "Hệ thống" },
          time: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
          system: true,
        };
        roomState.messages.push(sysMsg);
        if (roomState.messages.length > 100) roomState.messages.shift();
        io.to(roomCode).emit("chat:new-message", sysMsg);

        console.log(`[Socket] Host ${socket.userData?.name} da ${isLocked ? "KHOA" : "MO KHOA"} phong ${roomCode}`);
        cb({ success: true, isLocked });
      } catch (err) {
        console.error("[Socket] Lỗi room:toggle-lock:", err.message);
        cb({ success: false, message: err.message });
      }
    });

    /**
     * Sự kiện: room:force-mute-user
     * Host tắt mic của một thành viên từ xa
     * payload: { roomCode, targetUserId }
     */
    socket.on("room:force-mute-user", async (data, callback) => {
      const cb = typeof callback === "function" ? callback : () => {};
      try {
        const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const targetUserId = String(data?.targetUserId || "");
        const uId = await verifySocketAuth(data?.token);

        if (!uId || !roomCode || !targetUserId) {
          return cb({ success: false, message: "Thiếu dữ liệu hoặc chưa xác thực." });
        }

        const room = await Room.findOne({ roomCode });
        if (!room) return cb({ success: false, message: "Phòng không tồn tại." });

        if (String(room.hostId) !== uId) {
          return cb({ success: false, message: "Chỉ chủ phòng mới có quyền tắt mic thành viên." });
        }

        const hostName = socket.userData?.name || "Chủ phòng";
        io.to(roomCode).emit("room:user-force-muted", { targetUserId, hostName });
        io.to(`user:${targetUserId}`).emit("room:user-force-muted", { targetUserId, hostName });

        cb({ success: true, targetUserId });
      } catch (err) {
        console.error("[Socket] Lỗi room:force-mute-user:", err.message);
        cb({ success: false, message: err.message });
      }
    });

    /**
     * Sự kiện: room:force-mute-all
     * Host tắt mic của tất cả thành viên trong phòng (ngoại trừ Host)
     * payload: { roomCode }
     */
    socket.on("room:force-mute-all", async (data, callback) => {
      const cb = typeof callback === "function" ? callback : () => {};
      try {
        const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const uId = await verifySocketAuth(data?.token);

        if (!uId || !roomCode) return cb({ success: false, message: "Thiếu mã phòng hoặc chưa xác thực." });

        const room = await Room.findOne({ roomCode });
        if (!room) return cb({ success: false, message: "Phòng không tồn tại." });

        if (String(room.hostId) !== uId) {
          return cb({ success: false, message: "Chỉ chủ phòng mới có quyền tắt mic tất cả." });
        }

        const hostName = socket.userData?.name || "Chủ phòng";
        io.to(roomCode).emit("room:all-force-muted", { hostId: uId, hostName });

        // Tin nhắn hệ thống
        const roomState = getOrCreateRoomState(roomCode);
        const sysMsg = {
          id: `sys_${Date.now()}`,
          text: `Chủ phòng đã tắt mic của tất cả thành viên.`,
          sender: { id: "system", name: "Hệ thống" },
          time: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
          system: true,
        };
        roomState.messages.push(sysMsg);
        if (roomState.messages.length > 100) roomState.messages.shift();
        io.to(roomCode).emit("chat:new-message", sysMsg);

        cb({ success: true });
      } catch (err) {
        console.error("[Socket] Lỗi room:force-mute-all:", err.message);
        cb({ success: false, message: err.message });
      }
    });

    /**
     * Sự kiện: room:transfer-host
     * Host chuyển quyền chủ phòng cho một thành viên khác
     * payload: { roomCode, newHostId }
     */
    socket.on("room:transfer-host", async (data, callback) => {
      const cb = typeof callback === "function" ? callback : () => {};
      try {
        const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const newHostId = String(data?.newHostId || "");
        const uId = await verifySocketAuth(data?.token);

        if (!uId || !roomCode || !newHostId) {
          return cb({ success: false, message: "Thiếu thông tin phòng hoặc chủ phòng mới." });
        }

        const room = await Room.findOne({ roomCode });
        if (!room) return cb({ success: false, message: "Phòng không tồn tại." });

        if (String(room.hostId) !== uId) {
          return cb({ success: false, message: "Chỉ chủ phòng hiện tại mới có quyền chuyển quyền chủ phòng." });
        }

        if (uId === newHostId) {
          return cb({ success: false, message: "Bạn hiện đã là chủ phòng." });
        }

        const newHostUser = await User.findById(newHostId);
        if (!newHostUser) {
          return cb({ success: false, message: "Không tìm thấy thông tin thành viên được chỉ định." });
        }

        const oldHostName = socket.userData?.name || "Chủ phòng cũ";
        const newHostName = newHostUser.name || "Thành viên";

        // Cập nhật DB
        await Room.updateOne({ roomCode }, { $set: { hostId: newHostId } });

        // Phát sự kiện chuyển quyền chủ phòng
        io.to(roomCode).emit("room:host-transferred", {
          roomCode,
          previousHostId: uId,
          newHostId,
          newHostName,
          oldHostName,
        });

        // Tin nhắn hệ thống
        const roomState = getOrCreateRoomState(roomCode);
        roomState.hostId = newHostId;
        const sysMsg = {
          id: `sys_${Date.now()}`,
          text: `"${oldHostName}" đã trao quyền Chủ phòng cho "${newHostName}".`,
          sender: { id: "system", name: "Hệ thống" },
          time: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
          system: true,
        };
        roomState.messages.push(sysMsg);
        if (roomState.messages.length > 100) roomState.messages.shift();
        io.to(roomCode).emit("chat:new-message", sysMsg);

        // Chuyển danh sách chờ duyệt cho chủ phòng mới và xóa phía chủ phòng cũ
        io.to(`user:${uId}`).emit("room:pending-updated", { roomCode, pendingList: [] });
        io.to(`user:${newHostId}`).emit("room:pending-updated", {
          roomCode,
          pendingList: sanitizePendingList(roomState.pendingRequests),
        });

        // Đồng bộ lại danh sách members với hostId mới (không lộ email)
        const updatedRoom = await Room.findOne({ roomCode })
          .populate("hostId", PUBLIC_ROOM_USER_SELECT)
          .populate("participants.userId", PUBLIC_ROOM_USER_SELECT);

        if (updatedRoom) {
          io.to(roomCode).emit("room:members-sync", {
            roomCode,
            participants: updatedRoom.participants,
            hostId: updatedRoom.hostId,
            titleVisibility: Object.fromEntries(roomState.titleVisibility),
            raisedHands: Object.fromEntries(roomState.raisedHands),
            focusStatuses: Object.fromEntries(roomState.focusStatuses),
            isLocked: Boolean(updatedRoom.isLocked),
            pinnedItem: roomState.pinnedItem,
          });
        }

        console.log(`[Socket] Phong ${roomCode}: Host chuyen tu [${oldHostName}] sang [${newHostName}]`);
        cb({ success: true, newHostId, newHostName });
      } catch (err) {
        console.error("[Socket] Lỗi room:transfer-host:", err.message);
        cb({ success: false, message: err.message });
      }
    });

    /**
     * Sự kiện: room:update-focus-status
     * Thành viên cập nhật trạng thái tập trung cá nhân (Preset icon + label hoặc null để xóa)
     * payload: { roomCode, userId, status: { icon, label } | null }
     */
    socket.on("room:update-focus-status", async (data) => {
      try {
        const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const uId = await verifySocketAuth();
        const status = data?.status; // { icon, label } hoặc null

        if (!roomCode || !uId || !isAuthorizedForRoom(roomCode)) return;

        const roomState = getOrCreateRoomState(roomCode);
        if (status && status.label) {
          roomState.focusStatuses.set(uId, {
            icon: status.icon || "🎯",
            label: status.label.slice(0, 30),
          });
        } else {
          roomState.focusStatuses.delete(uId);
        }

        // Broadcast realtime tới toàn bộ phòng
        io.to(roomCode).emit("room:focus-status-updated", {
          userId: uId,
          status: status && status.label ? { icon: status.icon || "🎯", label: status.label.slice(0, 30) } : null,
        });
      } catch (err) {
        console.error("[Socket] Lỗi room:update-focus-status:", err.message);
      }
    });

    /**
     * Sự kiện: chat:pin-item
     * Ghim tin nhắn hoặc tài liệu lên đầu khung Chat
     * payload: { roomCode, item }
     */
    socket.on("chat:pin-item", async (data, callback) => {
      const cb = typeof callback === "function" ? callback : () => {};
      try {
        const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const item = data?.item;
        const uId = await verifySocketAuth();

        if (!uId || !roomCode || !item || !item.id || !isAuthorizedForRoom(roomCode)) {
          return cb({ success: false, message: "Thiếu dữ liệu ghim hoặc không có quyền trong phòng." });
        }

        const rawPinnedFileUrl = String(item.fileUrl || item.file?.fileUrl || "").trim();
        const safePinnedFileUrl = /^https?:\/\//i.test(rawPinnedFileUrl) ? rawPinnedFileUrl : "";

        const roomState = getOrCreateRoomState(roomCode);
        const pinnedObj = {
          id: item.id,
          type: item.type || "message", // 'message' | 'file'
          senderName: item.senderName || item.author || "Thành viên",
          text: item.text || "",
          fileUrl: safePinnedFileUrl,
          fileName: item.fileName || item.file?.fileName || "",
          fileType: item.fileType || item.file?.fileType || "",
          pinnedBy: socket.userData?.name || "Thành viên",
          pinnedById: String(uId),
          pinnedAt: new Date().toISOString(),
        };

        roomState.pinnedItem = pinnedObj;
        io.to(roomCode).emit("chat:item-pinned", { pinnedItem: pinnedObj, roomCode });

        // Thông báo hệ thống nhẹ
        const sysMsg = {
          id: `sys_${Date.now()}`,
          text: `"${pinnedObj.pinnedBy}" đã ghim một ${pinnedObj.type === "file" ? "tài liệu" : "tin nhắn"}.`,
          sender: { id: "system", name: "Hệ thống" },
          time: new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }),
          system: true,
        };
        roomState.messages.push(sysMsg);
        if (roomState.messages.length > 100) roomState.messages.shift();
        io.to(roomCode).emit("chat:new-message", sysMsg);

        cb({ success: true, pinnedItem: pinnedObj });
      } catch (err) {
        console.error("[Socket] Lỗi chat:pin-item:", err.message);
        cb({ success: false, message: err.message });
      }
    });

    /**
     * Sự kiện: chat:unpin-item
     * Bỏ ghim tin nhắn/tài liệu
     * payload: { roomCode }
     */
    socket.on("chat:unpin-item", async (data, callback) => {
      const cb = typeof callback === "function" ? callback : () => {};
      try {
        const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const uId = await verifySocketAuth();
        if (!uId || !roomCode || !isAuthorizedForRoom(roomCode)) {
          return cb({ success: false, message: "Không có quyền thao tác trong phòng này." });
        }

        const roomState = getOrCreateRoomState(roomCode);
        roomState.pinnedItem = null;

        io.to(roomCode).emit("chat:item-unpinned", { roomCode });
        cb({ success: true });
      } catch (err) {
        console.error("[Socket] Lỗi chat:unpin-item:", err.message);
        cb({ success: false, message: err.message });
      }
    });

    /**
     * Sự kiện: chat:create-poll / create_poll
     * Tạo bình chọn nhanh trong chat (phong cách Zalo)
     * payload: { roomCode, question, options: [string], allowMultiple, allowAddOptions }
     */
    const handleCreatePoll = async (data, callback) => {
      const cb = typeof callback === "function" ? callback : () => {};
      try {
        const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const question = (data?.question || "").trim();
        const rawOptions = Array.isArray(data?.options) ? data.options : [];
        const allowMultiple = Boolean(data?.allowMultiple);
        const allowAddOptions = Boolean(data?.allowAddOptions);
        const uId = await verifySocketAuth();

        if (!uId || !roomCode || !question || !isAuthorizedForRoom(roomCode)) {
          return cb({ success: false, message: "Vui lòng nhập câu hỏi bình chọn hợp lệ trong phòng." });
        }

        const validOptions = rawOptions
          .map((opt) => String(opt).trim())
          .filter(Boolean);

        if (validOptions.length < 2 || validOptions.length > 10) {
          return cb({ success: false, message: "Bình chọn cần từ 2 đến 10 lựa chọn." });
        }

        const roomState = getOrCreateRoomState(roomCode);
        const user = socket.userData;
        const pollId = `poll_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

        const poll = {
          id: pollId,
          question,
          options: validOptions.map((text, idx) => ({
            id: idx,
            text,
            votes: [], // Danh sách { userId, name, avatar }
          })),
          allowMultiple,
          allowAddOptions,
          isClosed: false,
          createdBy: {
            id: String(user?.id || user?._id || socket.id),
            name: user?.name || "Người dùng",
            avatar: user?.avatar || "",
          },
          createdAt: new Date().toISOString(),
          totalVotes: 0,
        };

        roomState.polls.set(pollId, poll);

        // Tạo tin nhắn dạng poll trong messages stream
        const time = new Date().toLocaleTimeString("vi-VN", {
          hour: "2-digit",
          minute: "2-digit",
        });

        const pollMsg = {
          id: pollId,
          type: "poll",
          poll,
          text: `[Bình chọn] ${question}`,
          author: user?.name || "Người dùng",
          sender: {
            id: String(user?.id || user?._id || socket.id),
            name: user?.name || "Người dùng",
            avatar: user?.avatar || "",
          },
          time,
          system: false,
          createdAt: new Date(),
        };

        roomState.messages.push(pollMsg);
        if (roomState.messages.length > 100) roomState.messages.shift();

        // Broadcast realtime tới phòng
        io.to(roomCode).emit("chat:new-message", pollMsg);
        io.to(roomCode).emit("new_poll_created", { roomCode, poll, message: pollMsg });

        // Bắn room notification
        const pollNotif = {
          id: `rn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          messageId: pollId,
          pollId,
          type: "CHAT_MESSAGE",
          senderId: String(user?.id || user?._id || socket.id),
          senderName: user?.name || "Người dùng",
          senderAvatar: user?.avatar || "",
          title: `Bình chọn: ${question.slice(0, 35)}`,
          message: `${user?.name || "Thành viên"} vừa tạo một cuộc bình chọn nhanh`,
          createdAt: new Date().toISOString(),
        };
        addRoomNotification(roomCode, pollNotif, io);

        cb({ success: true, poll, message: pollMsg });
      } catch (err) {
        console.error("[Socket] Lỗi chat:create-poll:", err.message);
        cb({ success: false, message: err.message });
      }
    };

    socket.on("chat:create-poll", handleCreatePoll);
    socket.on("create_poll", handleCreatePoll);

    /**
     * Sự kiện: poll:vote / submit_vote
     * Thành viên biểu quyết vào một lựa chọn
     * payload: { roomCode, pollId, optionIndex, userId, userName, userAvatar }
     */
    const handlePollVote = async (data, callback) => {
      const cb = typeof callback === "function" ? callback : () => {};
      try {
        const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const pollId = data?.pollId;
        const optionIndex = Number(data?.optionIndex);
        const voterUserId = await verifySocketAuth();
        const voterName = socket.userData?.name || "Thành viên";
        const voterAvatar = socket.userData?.avatar || "";
        const voterProfile = { userId: voterUserId, name: voterName, avatar: voterAvatar };

        if (!roomCode || !pollId || isNaN(optionIndex) || !voterUserId || !isAuthorizedForRoom(roomCode)) {
          return cb({ success: false, message: "Thiếu dữ liệu bình chọn hoặc không có quyền trong phòng." });
        }

        const roomState = getOrCreateRoomState(roomCode);
        const poll = roomState.polls.get(pollId);
        if (!poll) {
          return cb({ success: false, message: "Không tìm thấy cuộc bình chọn." });
        }

        if (poll.isClosed) {
          return cb({ success: false, message: "Bình chọn này đã kết thúc." });
        }

        if (optionIndex < 0 || optionIndex >= poll.options.length) {
          return cb({ success: false, message: "Lựa chọn không hợp lệ." });
        }

        const helperGetId = (v) => (typeof v === "object" && v !== null ? String(v.userId || v.id) : String(v));

        const targetOption = poll.options[optionIndex];
        const alreadyVotedTarget = targetOption.votes.some((v) => helperGetId(v) === voterUserId);

        if (poll.allowMultiple) {
          // Chế độ Chọn nhiều đáp án: toggle vote trên option được chọn
          if (alreadyVotedTarget) {
            targetOption.votes = targetOption.votes.filter((v) => helperGetId(v) !== voterUserId);
          } else {
            targetOption.votes.push(voterProfile);
          }
        } else {
          // Chế độ Chọn 1 đáp án: xóa vote ở các option khác
          poll.options.forEach((opt, idx) => {
            if (idx !== optionIndex) {
              opt.votes = opt.votes.filter((v) => helperGetId(v) !== voterUserId);
            }
          });

          // Toggle lại option này nếu người dùng bấm bỏ chọn
          if (alreadyVotedTarget) {
            targetOption.votes = targetOption.votes.filter((v) => helperGetId(v) !== voterUserId);
          } else {
            targetOption.votes.push(voterProfile);
          }
        }

        // Tính lại tổng số lượt vote
        poll.totalVotes = poll.options.reduce((acc, opt) => acc + opt.votes.length, 0);

        // Đồng bộ vào tin nhắn tương ứng trong roomState.messages nếu có
        const msgIndex = roomState.messages.findIndex((m) => m.id === pollId || m.poll?.id === pollId);
        if (msgIndex !== -1) {
          roomState.messages[msgIndex].poll = { ...poll };
        }

        // Broadcast cập nhật số liệu realtime cho cả phòng
        const updatePayload = {
          pollId,
          options: poll.options,
          totalVotes: poll.totalVotes,
          isClosed: poll.isClosed,
          poll,
        };
        io.to(roomCode).emit("poll:vote-updated", updatePayload);
        io.to(roomCode).emit("poll_updated", updatePayload);

        cb({ success: true, poll });
      } catch (err) {
        console.error("[Socket] Lỗi poll:vote:", err.message);
        cb({ success: false, message: err.message });
      }
    };

    socket.on("poll:vote", handlePollVote);
    socket.on("submit_vote", handlePollVote);

    /**
     * Sự kiện: poll:lock / lock_poll
     * Khóa bình chọn (Dành cho Chủ phòng hoặc Người tạo poll)
     * payload: { roomCode, pollId }
     */
    const handleLockPoll = async (data, callback) => {
      const cb = typeof callback === "function" ? callback : () => {};
      try {
        const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const pollId = data?.pollId;
        const authInfo = await verifySocketAuth(null, { fresh: true, returnUser: true });
        const currentUid = authInfo?.userId || "";

        if (!roomCode || !pollId || !currentUid || !isAuthorizedForRoom(roomCode)) {
          return cb({ success: false, message: "Thiếu dữ liệu yêu cầu hoặc không có quyền trong phòng." });
        }

        const roomState = getOrCreateRoomState(roomCode);
        const poll = roomState.polls.get(pollId);
        if (!poll) {
          return cb({ success: false, message: "Không tìm thấy cuộc bình chọn." });
        }

        let isAuthorized = false;
        if (poll.createdBy?.id === currentUid) {
          isAuthorized = true;
        } else {
          try {
            const roomDoc = await Room.findOne({ roomCode });
            if (roomDoc && String(roomDoc.hostId) === currentUid) {
              isAuthorized = true;
            }
          } catch (e) {}
        }

        if (!isAuthorized && authInfo.user?.role !== "ADMIN") {
          return cb({ success: false, message: "Bạn không có quyền khóa bình chọn này." });
        }

        poll.isClosed = true;

        // Cập nhật messages
        const msgIndex = roomState.messages.findIndex((m) => m.id === pollId || m.poll?.id === pollId);
        if (msgIndex !== -1) {
          roomState.messages[msgIndex].poll = { ...poll };
        }

        const updatePayload = {
          pollId,
          isClosed: true,
          options: poll.options,
          totalVotes: poll.totalVotes,
          poll,
        };
        io.to(roomCode).emit("poll:locked", updatePayload);
        io.to(roomCode).emit("poll:vote-updated", updatePayload);
        io.to(roomCode).emit("poll_updated", updatePayload);

        cb({ success: true, poll });
      } catch (err) {
        console.error("[Socket] Lỗi poll:lock:", err.message);
        cb({ success: false, message: err.message });
      }
    };

    socket.on("poll:lock", handleLockPoll);
    socket.on("lock_poll", handleLockPoll);

    /**
     * Sự kiện: poll:add-option / add_poll_option
     * Thêm phương án mới cho bình chọn
     * payload: { roomCode, pollId, optionText }
     */
    const handleAddPollOption = async (data, callback) => {
      const cb = typeof callback === "function" ? callback : () => {};
      try {
        const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const pollId = data?.pollId;
        const optionText = String(data?.optionText || "").trim();
        const uId = await verifySocketAuth();

        if (!uId || !roomCode || !pollId || !optionText || !isAuthorizedForRoom(roomCode)) {
          return cb({ success: false, message: "Vui lòng nhập phương án mới trong phòng." });
        }

        const roomState = getOrCreateRoomState(roomCode);
        const poll = roomState.polls.get(pollId);
        if (!poll) {
          return cb({ success: false, message: "Không tìm thấy cuộc bình chọn." });
        }

        if (poll.isClosed) {
          return cb({ success: false, message: "Cuộc bình chọn này đã kết thúc." });
        }

        if (!poll.allowAddOptions) {
          return cb({ success: false, message: "Bình chọn này không cho phép thêm phương án mới." });
        }

        if (poll.options.length >= 10) {
          return cb({ success: false, message: "Bình chọn đã đạt giới hạn tối đa 10 phương án." });
        }

        if (poll.options.some((o) => o.text.trim().toLowerCase() === optionText.toLowerCase())) {
          return cb({ success: false, message: "Phương án này đã tồn tại." });
        }

        const newOption = {
          id: poll.options.length,
          text: optionText.slice(0, 100),
          votes: [],
        };

        poll.options.push(newOption);

        // Cập nhật messages
        const msgIndex = roomState.messages.findIndex((m) => m.id === pollId || m.poll?.id === pollId);
        if (msgIndex !== -1) {
          roomState.messages[msgIndex].poll = { ...poll };
        }

        const updatePayload = {
          pollId,
          options: poll.options,
          totalVotes: poll.totalVotes,
          isClosed: poll.isClosed,
          poll,
        };
        io.to(roomCode).emit("poll:vote-updated", updatePayload);
        io.to(roomCode).emit("poll_updated", updatePayload);

        cb({ success: true, poll, newOption });
      } catch (err) {
        console.error("[Socket] Lỗi poll:add-option:", err.message);
        cb({ success: false, message: err.message });
      }
    };

    socket.on("poll:add-option", handleAddPollOption);
    socket.on("add_poll_option", handleAddPollOption);

    /**
     * Sự kiện: poll:recall / chat:recall-poll / recall_poll
     * Thu hồi cuộc bình chọn trong phòng học realtime
     * payload: { roomCode, messageId, pollId }
     */
    const handleRecallPoll = async (data, callback) => {
      const cb = typeof callback === "function" ? callback : () => {};
      try {
        const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const pollId = data?.pollId || data?.id;
        const messageId = data?.messageId;
        const authInfo = await verifySocketAuth(null, { fresh: true, returnUser: true });

        if (!authInfo || !roomCode || (!pollId && !messageId) || !isAuthorizedForRoom(roomCode)) {
          return cb({ success: false, message: "Thiếu thông tin cuộc bình chọn hoặc không có quyền trong phòng." });
        }

        const roomState = getOrCreateRoomState(roomCode);
        const pollIdStr = pollId ? String(pollId) : "";
        const messageIdStr = messageId ? String(messageId) : "";
        let poll = pollIdStr ? roomState.polls.get(pollIdStr) : null;
        let msg = roomState.messages.find(
          (m) =>
            (messageIdStr && String(m.id) === messageIdStr) ||
            (pollIdStr && (String(m.id) === pollIdStr || String(m.poll?.id || "") === pollIdStr))
        );

        if (!poll && msg?.poll) {
          poll = msg.poll;
        }

        if (!poll && !msg) {
          return cb({ success: false, message: "Không tìm thấy cuộc bình chọn để thu hồi." });
        }

        const currentUserId = String(authInfo.userId || "");
        const creatorId = String(
          poll?.createdBy?.id || msg?.sender?.id || msg?.sender?._id || ""
        );

        // Kiểm tra quyền Chủ phòng (Host) hoặc Admin live từ DB hoặc Người tạo poll
        let isHost = false;
        try {
          const roomDoc = await Room.findOne({ roomCode });
          if (roomDoc && currentUserId) {
            isHost = String(roomDoc.hostId) === currentUserId;
          }
        } catch (_) {}

        if (!isHost && authInfo.user?.role === "ADMIN") {
          isHost = true;
        }

        const isCreator = Boolean(currentUserId && creatorId && currentUserId === creatorId);

        if (!isCreator && !isHost) {
          return cb({
            success: false,
            message: "Bạn không có quyền thu hồi cuộc bình chọn này.",
          });
        }

        if ((poll && poll.isRecalled) || (msg && msg.isRecalled)) {
          return cb({
            success: true,
            message: "Cuộc bình chọn đã được thu hồi trước đó.",
          });
        }

        const recalledAt = new Date().toISOString();
        const recalledByName = socket.userData?.name || "Người dùng";
        const effectivePollId = pollId || poll?.id || msg?.poll?.id || msg?.id;
        const effectiveMsgId = msg?.id || messageId || effectivePollId;

        if (poll) {
          poll.isRecalled = true;
          poll.recalledAt = recalledAt;
          poll.recalledBy = recalledByName;
          poll.options = [];
          poll.totalVotes = 0;
        }

        if (msg) {
          msg.isRecalled = true;
          msg.isRevoked = true;
          msg.recalledAt = recalledAt;
          msg.recalledBy = recalledByName;
          msg.text = "Bình chọn này đã được thu hồi";
          if (msg.poll) {
            msg.poll.isRecalled = true;
            msg.poll.recalledAt = recalledAt;
            msg.poll.recalledBy = recalledByName;
            msg.poll.options = [];
            msg.poll.totalVotes = 0;
          }
        }

        if (effectivePollId && roomState.polls.has(effectivePollId)) {
          const p = roomState.polls.get(effectivePollId);
          p.isRecalled = true;
          p.recalledAt = recalledAt;
          p.recalledBy = recalledByName;
          p.options = [];
          p.totalVotes = 0;
        }

        // Gỡ ghim nếu poll vừa thu hồi đang được ghim
        if (
          roomState.pinnedItem &&
          (String(roomState.pinnedItem.id) === String(effectiveMsgId) ||
            String(roomState.pinnedItem.id) === String(effectivePollId))
        ) {
          roomState.pinnedItem = null;
          io.to(roomCode).emit("chat:item-unpinned", { roomCode, messageId: String(effectiveMsgId) });
        }

        // Dọn thông báo tạo poll trong chuông phòng học
        if (roomState.notifications && roomState.notifications.length > 0) {
          const beforeLen = roomState.notifications.length;
          roomState.notifications = roomState.notifications.filter((n) => {
            if (n.messageId && (String(n.messageId) === String(effectiveMsgId) || String(n.messageId) === String(effectivePollId))) {
              return false;
            }
            if (n.pollId && String(n.pollId) === String(effectivePollId)) return false;
            return true;
          });
          if (roomState.notifications.length !== beforeLen) {
            io.to(roomCode).emit("room:notification-removed", {
              roomCode,
              messageId: String(effectiveMsgId),
              pollId: String(effectivePollId),
            });
          }
        }

        const broadcastPayload = {
          roomCode,
          pollId: String(effectivePollId),
          messageId: String(effectiveMsgId),
          recalledBy: recalledByName,
          recalledAt,
          isPoll: true,
          isRecalled: true,
          isRevoked: true,
        };

        io.to(roomCode).emit("chat:message-recalled", broadcastPayload);
        io.to(roomCode).emit("chat:message-revoked", broadcastPayload);
        io.to(roomCode).emit("message_recalled", broadcastPayload);
        io.to(roomCode).emit("message:recalled", broadcastPayload);
        io.to(roomCode).emit("poll_recalled", broadcastPayload);
        io.to(roomCode).emit("poll:recalled", broadcastPayload);
        io.to(roomCode).emit("poll:vote-updated", {
          roomCode,
          pollId: String(effectivePollId),
          isRecalled: true,
          options: [],
          totalVotes: 0,
          poll,
        });
        io.to(roomCode).emit("poll_updated", {
          roomCode,
          pollId: String(effectivePollId),
          isRecalled: true,
          options: [],
          totalVotes: 0,
          poll,
        });

        return cb({ success: true, message: "Đã thu hồi bình chọn thành công.", payload: broadcastPayload });
      } catch (err) {
        console.error("[Socket] Lỗi poll:recall:", err.message);
        return cb({ success: false, message: err.message });
      }
    };

    socket.on("chat:recall-poll", handleRecallPoll);
    socket.on("recall_poll", handleRecallPoll);
    socket.on("poll:recall", handleRecallPoll);

    // Heartbeat định kỳ ghi nhận thời gian học khi đang trong phòng
    socket.on("room:study-heartbeat", async () => {
      const uId = await verifySocketAuth();
      if (!uId || !socket.roomCode || !isAuthorizedForRoom(socket.roomCode)) return;
      const lastCheck = socket.lastHeartbeatTime || socket.joinTimestamp;
      if (!lastCheck) return;
      const elapsedSec = Math.round((Date.now() - lastCheck) / 1000);
      if (elapsedSec >= 45) {
        await recordStudyTime(uId, lastCheck, io);
        socket.lastHeartbeatTime = Date.now();
      }
    });

    /**
     * Sự kiện: leave-room / leave_room
     * BẢO MẬT: Bắt buộc socket đã xác thực JWT còn hiệu lực VÀ là thành viên/chủ phòng thực sự của phòng đích
     */
    const handleLeaveRoom = async (data, callback) => {
      // Chống xử lý đúp khi client cũ gửi đồng thời leave_room và leave-room
      const rawLeaveKey =
        typeof data === "object" && data !== null ? String(data.roomCode || data.roomId || socket.roomCode || "") : String(data || socket.roomCode || "");
      const leaveLockKey = `${socket.id}:${rawLeaveKey.trim().toUpperCase()}`;
      if (!socket._inFlightLeaves) socket._inFlightLeaves = new Set();
      if (socket._inFlightLeaves.has(leaveLockKey)) {
        if (typeof callback === "function") callback({ success: true, duplicate: true });
        return;
      }
      socket._inFlightLeaves.add(leaveLockKey);

      let leaveStartedAt = 0;
      let afterFindAt = 0;
      let leaveIsPrivate = null;
      let leaveIsHost = null;
      let leaveRoomCode = rawLeaveKey.trim().toUpperCase();
      try {
        const passedToken = typeof data === "object" && data !== null ? data.token : null;
        const userId = await verifySocketAuth(passedToken);
        if (!userId) {
          if (typeof callback === "function") {
            callback({ success: false, message: "Unauthorized" });
          }
          return;
        }
        leaveStartedAt = Date.now();

        let roomCode = socket.roomCode;
        const userName = socket.userData?.name || "Thành viên";

        if (typeof data === "object" && data !== null) {
          if (data.roomCode) roomCode = data.roomCode;
          else if (data.roomId) roomCode = data.roomId;
        } else if (typeof data === "string") {
          roomCode = data;
        }

        let normalizedCode = "";

        if (roomCode) {
          normalizedCode = roomCode.trim().toUpperCase();

          // Nếu roomCode truyền vào là MongoDB ObjectId 24 ký tự hex, tìm roomCode thật
          if (normalizedCode.match(/^[0-9A-F]{24}$/i)) {
            try {
              const rDoc = await Room.findById(normalizedCode).select("roomCode");
              if (rDoc?.roomCode) {
                normalizedCode = rDoc.roomCode.toUpperCase();
              }
            } catch (_) {}
          }

          const targetRoomDoc = await Room.findOne({ roomCode: normalizedCode })
            .select("roomCode title hostId participants isPrivate accessType")
            .lean();
          afterFindAt = Date.now();
          leaveRoomCode = normalizedCode;
          leaveIsPrivate = targetRoomDoc ? Boolean(targetRoomDoc.isPrivate) : null;
          const isSocketInTarget = isAuthorizedForRoom(normalizedCode);

          if (!targetRoomDoc) {
            if (isSocketInTarget) {
              socket.leave(normalizedCode);
              if (socket.roomCode === normalizedCode) {
                socket.roomCode = null;
                socket.userData = null;
              }
            }
            if (typeof callback === "function") callback({ success: true });
            return;
          }

          const isHost = String(targetRoomDoc.hostId?._id || targetRoomDoc.hostId) === String(userId);
          leaveIsHost = isHost;
          const isDbParticipant =
            Array.isArray(targetRoomDoc.participants) &&
            targetRoomDoc.participants.some(
              (p) => String(p.userId?._id || p.userId || "") === String(userId)
            );

          // BẢO MẬT: Từ chối thao tác leave-room của người không phải thành viên/chủ phòng đích (không phát members-sync, không kích hoạt alone countdown, không hủy phòng)
          if (!isHost && !isDbParticipant) {
            if (isSocketInTarget) {
              socket.leave(normalizedCode);
              if (socket.roomCode === normalizedCode) {
                socket.roomCode = null;
                socket.userData = null;
              }
              if (typeof callback === "function") callback({ success: true, alreadyLeft: true });
            } else if (typeof callback === "function") {
              callback({ success: false, message: "Bạn không phải thành viên của phòng này." });
            }
            return;
          }

          const studyLastCheck = socket.lastHeartbeatTime || socket.joinTimestamp;
          socket.joinTimestamp = null;
          socket.lastHeartbeatTime = null;
          const flushStudyTimeInBg = () => {
            if (studyLastCheck && userId) {
              recordStudyTime(userId, studyLastCheck, io).catch(() => {});
            }
          };

          if (userId) {
            const graceKey = `${normalizedCode}_${userId}`;
            if (disconnectGraceTimers.has(graceKey)) {
              clearTimeout(disconnectGraceTimers.get(graceKey));
              disconnectGraceTimers.delete(graceKey);
            }
          }

          // Xóa trạng thái giơ tay nếu có
          const state = roomStates.get(normalizedCode);
          const targetUId = String(userId);
          if (state?.raisedHands && targetUId && state.raisedHands.has(targetUId)) {
            state.raisedHands.delete(targetUId);
            io.to(normalizedCode).emit("room:hand-updated", {
              userId: targetUId,
              userName,
              isHandRaised: false,
            });
          }

          // Xóa trạng thái ready cờ vua nếu có (chỉ với phòng cờ vua)
          if (state?.isChessRoom && state?.chess?.readyPlayers && targetUId) {
            state.chess.readyPlayers = state.chess.readyPlayers.filter((id) => String(id) !== targetUId);
            const readyData = {
              readyPlayers: state.chess.readyPlayers,
              readyUserIds: state.chess.readyPlayers,
              chessState: getCleanChessState(state.chess),
            };
            io.to(normalizedCode).emit("chess:ready_update", readyData);
            io.to(normalizedCode).emit("chess_ready_update", readyData);
          }

          // Xử lý bỏ cuộc cờ vua nếu ván đấu đang diễn ra và người rời là 1 trong 2 đấu thủ
          handleChessPlayerAbandonment(normalizedCode, targetUId, io, userName);

          // Kiểm tra xem user này CÒN THIẾT BỊ NÀO KHÁC đang ở trong phòng hay không
          const session = activeRoomSessions.get(String(userId));
          if (session && session.deviceSocketIds) {
            session.deviceSocketIds.delete(socket.id);
          }

          let hasOtherDeviceInRoom = false;
          const candidateSockets = [];
          const candidateIds = new Set();

          if (session && session.deviceSocketIds && session.deviceSocketIds.size > 0) {
            for (const sid of Array.from(session.deviceSocketIds)) {
              const otherSock = io.sockets.sockets.get(sid);
              if (
                otherSock &&
                otherSock.connected &&
                otherSock.id !== socket.id &&
                (otherSock.roomCode === normalizedCode || (otherSock.rooms && otherSock.rooms.has(normalizedCode)))
              ) {
                if (!candidateIds.has(otherSock.id)) {
                  candidateIds.add(otherSock.id);
                  candidateSockets.push({ sock: otherSock, fromSession: true });
                }
              } else {
                session.deviceSocketIds.delete(sid);
              }
            }
          }

          // Bảo vệ 2 lớp: Quét trực tiếp các socket đang kết nối trong phòng normalizedCode
          try {
            const socketsInRoom = await io.in(normalizedCode).fetchSockets();
            for (const s of socketsInRoom) {
              if (s.id !== socket.id && !candidateIds.has(s.id)) {
                const sUid = String(s.userData?.id || s.userData?._id || s.userId || s.authUserId || "");
                if (sUid && sUid === String(userId)) {
                  const liveSock = io.sockets.sockets.get(s.id);
                  if (liveSock && liveSock.connected) {
                    candidateIds.add(s.id);
                    candidateSockets.push({ sock: liveSock, fromSession: false });
                  }
                }
              }
            }
          } catch (_) {}

          // Ping kiểm tra sống song song (timeout ngắn 350ms) để không gây lag 700ms * N socket
          if (candidateSockets.length > 0) {
            const pingResults = await Promise.all(
              candidateSockets.map(async (entry) => ({
                ...entry,
                isAlive: await pingSocketLiveness(entry.sock, 350),
              }))
            );
            for (const res of pingResults) {
              if (res.isAlive) {
                hasOtherDeviceInRoom = true;
                if (!res.fromSession && session && session.deviceSocketIds) {
                  session.deviceSocketIds.add(res.sock.id);
                }
              } else if (res.fromSession && session && session.deviceSocketIds) {
                session.deviceSocketIds.delete(res.sock.id);
              }
            }
          }

          // NẾU VẪN CÒN THIẾT BỊ KHÁC CỦA CÙNG USER NÀY ĐANG TRONG PHÒNG:
          // TUYỆT ĐỐI KHÔNG XÓA USER KHỎI PARTICIPANTS VÀ KHÔNG BÁO USER-LEFT!
          if (hasOtherDeviceInRoom) {
            console.log(
              `[Socket] Thiết bị phụ ${socket.id} của user [${userName}] rời phòng ${normalizedCode}. User vẫn còn thiết bị khác trong cuộc gọi, giữ nguyên sĩ số phòng!`
            );
            socket.leave(normalizedCode);
            socket.roomCode = null;
            socket.userData = null;
            socket.isMultiDevice = false;
            socket.isMultiDeviceRequested = false;
            if (typeof callback === "function") callback({ success: true });
            return;
          }

          // Ngắt participant khỏi LiveKit SFU ngay trong nền (không chặn flow rời phòng) để tránh ô video ma
          if (userId) {
            removeParticipantFromLiveKit(normalizedCode, userId).catch(() => {});
          }

          // Nếu người rời phòng có bản chép lời riêng, lưu file và gửi thông báo riêng tư trong nền
          const userKey = String(userId);
          const flushUserTranscriptInBg = () => {
            if (!isHost && userKey && state?.userTranscripts?.has(userKey)) {
              const userSegments = state.userTranscripts.get(userKey);
              state.userTranscripts.delete(userKey);
              if (state.userTranscriptBytes) state.userTranscriptBytes.delete(userKey);
              if (userSegments && userSegments.length > 0) {
                saveUserTranscriptAndNotify({
                  roomCode: normalizedCode,
                  roomName: targetRoomDoc.title || "Phòng học " + normalizedCode,
                  userId: userKey,
                  segments: userSegments,
                  io,
                }).catch(() => {});
              }
            }
          };

          const isTerminate =
            typeof data === "object" &&
            data !== null &&
            (data.terminate === true || data.action === "terminate");

          if (isHost && isTerminate) {
            // Host chủ động bấm "Kết thúc cuộc gọi cho mọi người"
            console.log(`[Socket] Host [${userName}] kết thúc cuộc gọi cho mọi người tại phòng ${normalizedCode}`);
            io.to(normalizedCode).emit("room_terminated", {
              message: "Chủ phòng đã kết thúc phiên học",
              reason: "host_terminated",
              hostName: userName,
            });
            await destroyAndCleanupRoom(normalizedCode, io, userName, "Chủ phòng đã kết thúc phiên học");
            flushStudyTimeInBg();
          } else if (isHost) {
            // Đã xác minh ở trên là Host không còn socket sống nào khác trong phòng:
            // Rời socket và phát sự kiện tức thì TRƯỚC khi chờ MongoDB để thành viên còn lại thấy Host rời <50ms
            socket.leave(normalizedCode);
            console.log(`[Socket] Host [${userName}] tạm rời cuộc gọi phòng ${normalizedCode}. Kích hoạt giữ phòng 10 phút để chờ Host quay lại.`);
            startHostAbsenceTimer(normalizedCode, io, userName, userId, {
              isPrivate: Boolean(targetRoomDoc.isPrivate),
              hostId: userId,
              notifyRoom: true,
              notifyDashboard: false,
            });
            emitUserLeftSafely(io, normalizedCode, userId, socket.id, userName);

            const updatedDoc = await Room.findOneAndUpdate(
              { roomCode: normalizedCode },
              {
                $set: { hostLeftAt: new Date() },
                $pull: { participants: { userId } },
              },
              { new: true }
            )
              .populate("hostId", PUBLIC_ROOM_USER_SELECT)
              .populate("participants.userId", PUBLIC_ROOM_USER_SELECT)
              .lean();

            const notifyDoc = updatedDoc || targetRoomDoc;
            if (shouldBroadcastRoomGlobally(notifyDoc)) {
              io.emit("dashboard:room-updated", { roomCode: normalizedCode });
              io.emit("room_list_updated", { roomCode: normalizedCode, action: "updated" });
            } else {
              io.to(`user:${String(userId)}`).emit("dashboard:room-updated", { roomCode: normalizedCode });
              io.to(`user:${String(userId)}`).emit("room_list_updated", { roomCode: normalizedCode, action: "updated" });
            }

            const remainingCount = updatedDoc?.participants?.length || 0;
            // Nếu chỉ còn đúng 1 người duy nhất trong phòng -> Kích hoạt đếm ngược 10 phút
            if (remainingCount === 1) {
              startAloneCountdown(normalizedCode, io);
            } else if (remainingCount > 1) {
              cancelAloneCountdown(normalizedCode, io);
            }

            const roomState = getOrCreateRoomState(normalizedCode);
            io.to(normalizedCode).emit("room:members-sync", {
              roomCode: normalizedCode,
              participants: updatedDoc?.participants || [],
              membersCount: remainingCount,
              hostId: updatedDoc?.hostId,
              titleVisibility: Object.fromEntries(roomState.titleVisibility),
              raisedHands: Object.fromEntries(roomState.raisedHands),
            });
            emitDashboardRoomMembersSync(io, updatedDoc, normalizedCode);
            flushStudyTimeInBg();
          } else {
            // Thành viên thường rời phòng: rời socket và thông báo phòng tức thì TRƯỚC khi chờ MongoDB
            socket.leave(normalizedCode);
            emitUserLeftSafely(io, normalizedCode, userId, socket.id, userName);

            let updatedDoc = null;
            try {
              updatedDoc = await Room.findOneAndUpdate(
                { roomCode: normalizedCode },
                { $pull: { participants: { userId } } },
                { new: true }
              )
                .populate("hostId", PUBLIC_ROOM_USER_SELECT)
                .populate("participants.userId", PUBLIC_ROOM_USER_SELECT)
                .lean();
            } catch (dbErr) {
              console.error("[Socket] Loi xoa participant khoi DB:", dbErr.message);
            }

            // Đồng bộ lại số lượng thành viên ra Dashboard và phòng realtime
            try {
              // Nếu sau khi thành viên rời đi mà phòng không còn ai (0 người):
              // Nếu Host đang trong thời gian 10 phút vắng mặt, KHÔNG đóng phòng
              const isHostAbsent = hostAbsenceTimers.has(normalizedCode) || Boolean(updatedDoc?.hostLeftAt);
              if (!isHostAbsent && (!updatedDoc || !updatedDoc.participants || updatedDoc.participants.length === 0)) {
                console.log(`[Socket] Phòng ${normalizedCode} không còn ai (0 thành viên) sau khi thành viên rời -> Tự động đóng và dọn sạch`);
                await destroyAndCleanupRoom(normalizedCode, io, "Hệ thống", "Phòng không còn thành viên");
              } else if (updatedDoc) {
                const remainingCount = updatedDoc.participants ? updatedDoc.participants.length : 0;
                // Nếu phòng chỉ còn đúng 1 người duy nhất -> Kích hoạt cơ chế đếm ngược 10 phút
                if (remainingCount === 1) {
                  startAloneCountdown(normalizedCode, io);
                } else if (remainingCount > 1) {
                  cancelAloneCountdown(normalizedCode, io);
                }

                const roomState = getOrCreateRoomState(normalizedCode);
                io.to(normalizedCode).emit("room:members-sync", {
                  roomCode: normalizedCode,
                  participants: updatedDoc.participants || [],
                  membersCount: remainingCount,
                  hostId: updatedDoc.hostId,
                  titleVisibility: Object.fromEntries(roomState.titleVisibility),
                  raisedHands: Object.fromEntries(roomState.raisedHands),
                });
                emitDashboardRoomMembersSync(io, updatedDoc, normalizedCode);
              }
            } catch (_) {}
            flushUserTranscriptInBg();
            flushStudyTimeInBg();
          }

          socket.leave(normalizedCode);
          console.log(
            `[Socket] User [${userId || socket.id}] da roi phong ${normalizedCode}${
              isHost ? " (HOST)" : ""
            }`
          );
        }

        if (userId) {
          const uIdKey = String(userId);
          const current = activeRoomSessions.get(uIdKey);
          if (current) {
            if (current.deviceSocketIds) {
              current.deviceSocketIds.delete(socket.id);
            }
            if (
              !current.deviceSocketIds ||
              current.deviceSocketIds.size === 0
            ) {
              activeRoomSessions.delete(uIdKey);
              console.log(
                `[Socket Session] Đã xóa activeRoomSession của user ${uIdKey} khi tất cả thiết bị rời phòng ${normalizedCode || current.roomCode || ""}`
              );
            }
          }
        }

        socket.roomCode = null;
        socket.userData = null;

        if (typeof callback === "function") {
          callback({ success: true });
        }
      } catch (err) {
        console.error("[Socket] Loi khi xu ly leave-room:", err.message);
        if (typeof callback === "function") {
          callback({ success: false, error: err.message });
        }
      } finally {
        if (leaveStartedAt > 0) {
          const totalMs = Date.now() - leaveStartedAt;
          if (totalMs >= 1500) {
            const findMs = afterFindAt > 0 ? afterFindAt - leaveStartedAt : -1;
            console.warn(
              `[LeaveTiming] roomCode=${leaveRoomCode} isPrivate=${leaveIsPrivate} isHost=${leaveIsHost} findMs=${findMs} totalMs=${totalMs}`
            );
          }
        }
        if (socket._inFlightLeaves) {
          socket._inFlightLeaves.delete(leaveLockKey);
        }
      }
    };

    socket._handleLeaveRoom = handleLeaveRoom;

    /**
     * Sự kiện xác nhận chiếm quyền phiên học từ thiết bị mới (Single Active Room Session / Switch to this device)
     */
    const handleConfirmSwitchDevice = async (payload = {}, callback) => {
      try {
        const cb = typeof callback === "function" ? callback : null;
        const passedToken =
          payload.token ||
          socket.handshake.auth?.token ||
          socket.handshake.query?.token;
        const effectiveUserId = await verifySocketAuth(passedToken);

        if (!effectiveUserId) {
          if (cb) cb({ success: false, message: "Unauthorized: Không xác định được người dùng." });
          return;
        }

        const uIdStr = String(effectiveUserId);
        const existingSession = activeRoomSessions.get(uIdStr);

        if (existingSession) {
          const deviceIds = existingSession.deviceSocketIds || new Set([existingSession.socketId]);
          for (const oldSid of deviceIds) {
            if (oldSid === socket.id) continue;
            console.log(
              `[Socket Session] Ngắt phiên thiết bị cũ ${oldSid} do người dùng chuyển sang thiết bị mới ${socket.id}`
            );
            io.to(oldSid).emit("room:force-evicted", {
              reason: "SWITCHED_TO_ANOTHER_DEVICE",
              message:
                "Bạn đã rời phòng học do tài khoản vừa được chuyển sang sử dụng trên một thiết bị khác.",
            });
            const oldSocket = io.sockets.sockets.get(oldSid);
            if (oldSocket) {
              oldSocket.leave(existingSession.roomCode);
              oldSocket.roomCode = null;
              oldSocket.userData = null;
            }
          }
        }

        const targetRoomId =
          payload.roomId ||
          payload.roomCode ||
          existingSession?.roomId ||
          socket.roomCode ||
          "";
        const targetRoomCode =
          payload.roomCode ||
          payload.roomId ||
          existingSession?.roomCode ||
          socket.roomCode ||
          "";

        // 3. Gán phiên mới cho socket hiện tại
        activeRoomSessions.set(uIdStr, {
          socketId: socket.id,
          deviceSocketIds: new Set([socket.id]),
          roomId: targetRoomId ? String(targetRoomId) : "",
          roomCode: targetRoomCode ? String(targetRoomCode).trim().toUpperCase() : "",
          userAgent: socket.handshake?.headers?.["user-agent"] || "",
        });

        if (cb) {
          cb({
            success: true,
            message: "Đã chuyển phiên sang thiết bị này thành công.",
            roomId: targetRoomId,
            roomCode: targetRoomCode,
          });
        }
        socket.emit("room:switch-device-success", {
          success: true,
          roomId: targetRoomId,
          roomCode: targetRoomCode,
        });
      } catch (err) {
        console.error("[Socket Session] Lỗi room:confirm-switch-device:", err.message);
        if (typeof callback === "function") callback({ success: false, error: err.message });
      }
    };

    /**
     * Sự kiện xác nhận ĐỒNG THỜI tham gia tại 2 thiết bị (Google Meet Multi-device Co-presence)
     * Cả 2 thiết bị cùng ở trong cuộc gọi và hiển thị thống nhất là 1 người dùng duy nhất
     */
    const handleConfirmJoinMultiDevice = async (payload = {}, callback) => {
      try {
        const cb = typeof callback === "function" ? callback : null;
        const passedToken =
          payload.token ||
          socket.handshake.auth?.token ||
          socket.handshake.query?.token;
        const effectiveUserId = await verifySocketAuth(passedToken);

        if (!effectiveUserId) {
          if (cb) cb({ success: false, message: "Unauthorized" });
          return;
        }

        const uIdStr = String(effectiveUserId);
        const existingSession = activeRoomSessions.get(uIdStr);
        if (existingSession) {
          if (!existingSession.deviceSocketIds) {
            existingSession.deviceSocketIds = new Set([existingSession.socketId]);
          }
          existingSession.deviceSocketIds.add(socket.id);
        } else {
          activeRoomSessions.set(uIdStr, {
            socketId: socket.id,
            deviceSocketIds: new Set([socket.id]),
            roomId: payload.roomId || "",
            roomCode: (payload.roomCode || "").trim().toUpperCase(),
          });
        }

        socket.isMultiDeviceRequested = true;
        socket.isMultiDevice = true;
        console.log(`[Socket Session] Đã xác nhận đồng thời tham gia 2 thiết bị cho user ${uIdStr}`);

        if (cb) {
          cb({ success: true, allowMultiDevice: true });
        }
        socket.emit("room:join-multi-device-success", { success: true });
      } catch (err) {
        console.error("[Socket Session] Lỗi room:confirm-join-multi-device:", err.message);
        if (typeof callback === "function") callback({ success: false, error: err.message });
      }
    };

    /**
     * Sự kiện chủ phòng hoặc ADMIN ép kết thúc cuộc gọi cho mọi người
     * BẢO MẬT: Bắt buộc kiểm tra trực tiếp live role từ MongoDB (fresh: true), tuyệt đối không tin socket.authRole cũ
     */
    const handleTerminateRoom = async (data, callback) => {
      try {
        let roomCode = socket.roomCode;
        const passedToken = typeof data === "object" && data !== null ? data.token : null;
        const authInfo = await verifySocketAuth(passedToken, { fresh: true, returnUser: true });
        if (!authInfo || !authInfo.userId || !authInfo.user) {
          if (typeof callback === "function") callback({ success: false, message: "Unauthorized" });
          return;
        }
        const userId = authInfo.userId;
        const liveRole = String(authInfo.user.role || "USER").toUpperCase();
        const userName = authInfo.user.name || socket.userData?.name || "Chủ phòng";

        if (typeof data === "object" && data !== null) {
          if (data.roomCode) roomCode = data.roomCode;
          else if (data.roomId) roomCode = data.roomId;
        } else if (typeof data === "string") {
          roomCode = data;
        }

        if (!roomCode) return;
        const normalizedCode = roomCode.trim().toUpperCase();

        const roomDoc = await Room.findOne({ roomCode: normalizedCode });
        if (!roomDoc) {
          if (typeof callback === "function") callback({ success: false, message: "Phòng không tồn tại." });
          return;
        }

        const isHost = String(roomDoc.hostId) === String(userId);
        if (!isHost && liveRole !== "ADMIN") {
          if (typeof callback === "function") {
            callback({ success: false, message: "Chỉ chủ phòng hoặc quản trị viên mới có quyền kết thúc phòng cho mọi người." });
          }
          return;
        }

        console.log(`[Socket] Chủ phòng [${userName}] kết thúc phòng ${normalizedCode} cho mọi người.`);
        await destroyAndCleanupRoom(normalizedCode, io, userName, "Chủ phòng đã kết thúc phiên học");
        socket.roomCode = null;
        socket.userData = null;
        if (typeof callback === "function") callback({ success: true });
      } catch (err) {
        console.error("[Socket] Lỗi terminate_room:", err.message);
        if (typeof callback === "function") callback({ success: false, error: err.message });
      }
    };

    /**
     * Sự kiện người dùng bấm "Ở lại tiếp tục học" khi chỉ còn 1 người duy nhất
     */
    const handleStayAlone = async ({ roomCode } = {}) => {
      const code = (roomCode || socket.roomCode || "").trim().toUpperCase();
      if (!code || !isAuthorizedForRoom(code) || !(await verifySocketAuth())) return;
      console.log(`[Socket] Học viên trong phòng ${code} bấm 'Ở lại tiếp tục học' -> Reset bộ đếm 10 phút.`);
      if (aloneRoomTimers.has(code)) {
        clearTimeout(aloneRoomTimers.get(code).timer);
        aloneRoomTimers.delete(code);
      }
      startAloneCountdown(code, io);
    };

    socket.on("leave-room", handleLeaveRoom);
    socket.on("leave_room", handleLeaveRoom);
    socket.on("room:leave", handleLeaveRoom);
    socket.on("room:confirm-switch-device", handleConfirmSwitchDevice);
    socket.on("room:confirm-join-multi-device", handleConfirmJoinMultiDevice);
    socket.on("room:client-refreshing", ({ roomCode: rCode, tabId } = {}) => {
      socket.isRefreshing = true;
      if (tabId) socket.tabId = tabId;
      const targetRoom = (rCode || socket.roomCode || "").trim().toUpperCase();
      const uId = String(socket.userData?.id || socket.userId || socket.authUserId || "");
      if (uId && targetRoom) {
        recentRefreshSessions.set(`${targetRoom}_${uId}`, {
          tabId: tabId || socket.tabId || "",
          timestamp: Date.now(),
          socketId: socket.id,
        });
      }
    });
    socket.on("terminate_room", handleTerminateRoom);
    socket.on("room:terminate", handleTerminateRoom);
    socket.on("room:stay-alone", handleStayAlone);
    socket.on("room:reset-alone-timer", handleStayAlone);

    /**
     * Xử lý các sự kiện Phòng Cờ vua 1v1 (Chess Room)
     * BẢO MẬT: Bắt buộc xác minh phòng đích là phòng cờ vua (type === 'chess' || category === 'chess') và người gọi là thành viên/đấu thủ hợp lệ
     */
    const verifyChessRoomAccess = async (code, { requireAssignedPlayer = false, allowedStatuses = null } = {}) => {
      if (!code || !isAuthorizedForRoom(code)) return null;
      const actorId = await verifySocketAuth();
      if (!actorId) return null;

      const roomDoc = await Room.findOne({ roomCode: code, isActive: true })
        .select("type category hostId participants")
        .populate("hostId", "name")
        .populate("participants.userId", "name")
        .lean();

      if (!roomDoc) return null;
      const isChessRoom = roomDoc.type === "chess" || roomDoc.category === "chess";
      if (!isChessRoom) {
        return null;
      }

      const isHost = String(roomDoc.hostId?._id || roomDoc.hostId || "") === actorId;
      const isParticipant =
        Array.isArray(roomDoc.participants) &&
        roomDoc.participants.some(
          (p) => String(p.userId?._id || p.userId || "") === actorId
        );
      if (!isHost && !isParticipant) {
        return null;
      }

      const state = getOrCreateRoomState(code);
      state.isChessRoom = true;

      if (allowedStatuses && !allowedStatuses.includes(state.chess?.gameStatus)) {
        return null;
      }

      if (requireAssignedPlayer) {
        const whiteId = state.chess?.whitePlayerId ? String(state.chess.whitePlayerId) : "";
        const blackId = state.chess?.blackPlayerId ? String(state.chess.blackPlayerId) : "";
        if (!whiteId || !blackId) {
          return null;
        }
        if (actorId !== whiteId && actorId !== blackId) {
          return null;
        }
      }

      return { actorId, roomDoc, state };
    };

    const handleChessStart = async ({ roomCode } = {}) => {
      try {
        const code = (roomCode || socket.roomCode || "").trim().toUpperCase();
        const verified = await verifyChessRoomAccess(code);
        if (!verified) return;
        const { roomDoc, state } = verified;
        if (!state.chessTimers) state.chessTimers = { timerId: null, closingTimerId: null, rollTimerId: null };

        // Dọn dẹp timer đang chạy nếu có
        if (state.chessTimers.rollTimerId) {
          clearTimeout(state.chessTimers.rollTimerId);
          state.chessTimers.rollTimerId = null;
        }
        if (state.chessTimers.timerId) {
          clearInterval(state.chessTimers.timerId);
          state.chessTimers.timerId = null;
        }
        if (state.chessTimers.closingTimerId) {
          clearInterval(state.chessTimers.closingTimerId);
          state.chessTimers.closingTimerId = null;
        }

        const participants = roomDoc?.participants || [];
        let hostUserId = "";
        let hostName = "Người chơi 1";
        let guestUserId = "";
        let guestName = "Người chơi 2";

        if (participants.length > 0) {
          const hostPart =
            participants.find((p) => {
              const uId = String(p.userId?._id || p.userId || "");
              const hId = String(roomDoc.hostId?._id || roomDoc.hostId || "");
              return uId === hId;
            }) || participants[0];

          const guestPart =
            participants.find((p) => {
              const uId = String(p.userId?._id || p.userId || "");
              const hostUId = String(hostPart.userId?._id || hostPart.userId || "");
              return uId !== hostUId;
            }) || (participants.length > 1 ? participants[1] : null);

          hostUserId = String(hostPart.userId?._id || hostPart.userId || roomDoc.hostId?._id || roomDoc.hostId || "");
          hostName = hostPart.userId?.name || roomDoc.hostId?.name || "Chủ phòng";

          if (guestPart) {
            guestUserId = String(guestPart.userId?._id || guestPart.userId || "");
            guestName = guestPart.userId?.name || "Khách";
          }
        }

        // Nếu thiếu thông tin guest từ participants, đối chiếu với danh sách readyPlayers
        if (!guestUserId && state.chess.readyPlayers && state.chess.readyPlayers.length >= 2) {
          const readyList = state.chess.readyPlayers.map(String);
          const otherId = readyList.find((id) => id !== hostUserId);
          if (otherId) {
            guestUserId = otherId;
          }
        }

        // Bốc thăm ngẫu nhiên 50/50 theo yêu cầu:
        const isHostWhite = Math.random() < 0.5;
        const whiteUserId = isHostWhite ? hostUserId : (guestUserId || hostUserId);
        const blackUserId = isHostWhite ? (guestUserId || hostUserId) : hostUserId;
        const whitePlayerName = isHostWhite ? hostName : (guestName || hostName);
        const blackPlayerName = isHostWhite ? (guestName || hostName) : hostName;

        state.chess.whitePlayerId = whiteUserId;
        state.chess.whitePlayerName = String(whitePlayerName);
        state.chess.blackPlayerId = blackUserId;
        state.chess.blackPlayerName = String(blackPlayerName);
        state.chess.gameStatus = "rolling";
        state.chess.readyPlayers = [];

        // Phát sự kiện bốc thăm ngẫu nhiên quân cờ (chess_roll_start)
        const rollPayload = {
          whiteUserId,
          blackUserId,
          whitePlayerName: state.chess.whitePlayerName,
          blackPlayerName: state.chess.blackPlayerName,
        };
        io.to(code).emit("chess_roll_start", rollPayload);
        io.to(code).emit("chess:roll_start", rollPayload);

        // Đợi 3.5 giây cho hiệu ứng 3D Flip Card ở Client chạy hoàn tất
        state.chessTimers.rollTimerId = setTimeout(() => {
          state.chessTimers.rollTimerId = null;

          state.chess.fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
          state.chess.history = [];
          state.chess.gameStatus = "playing";
          state.chess.winner = null;
          state.chess.reason = null;
          state.chess.readyPlayers = [];
          state.chess.remainingSeconds = 600; // 10 phút
          state.chess.closingSeconds = 60;

          const cleanState = getCleanChessState(state.chess);

          // Broadcast trạng thái trận đấu chính thức dạng pure JSON
          io.to(code).emit("chess:state_update", cleanState);
          io.to(code).emit("chess_state", cleanState);
          io.to(code).emit("game_update", cleanState);
          io.to(code).emit("chess:game_started", cleanState);
          io.to(code).emit("chess_started", cleanState);
          io.to(code).emit("chess_game_started", cleanState);
          io.to(code).emit("chess:ready_update", { readyPlayers: [] });
          io.to(code).emit("chess_ready_update", { readyPlayers: [] });

          state.chessTimers.timerId = setInterval(() => {
            state.chess.remainingSeconds -= 1;
            const currentSeconds = Number(state.chess.remainingSeconds);

            io.to(code).emit("chess:timer_tick", { remainingSeconds: currentSeconds });
            io.to(code).emit("chess_timer_tick", { remainingSeconds: currentSeconds });

            if (state.chess.remainingSeconds <= 0) {
              clearInterval(state.chessTimers.timerId);
              state.chessTimers.timerId = null;
              state.chess.gameStatus = "finished";
              state.chess.winner = "draw";
              state.chess.reason = "timeout";

              const finishedCleanState = getCleanChessState(state.chess);
              const gameOverData = {
                winner: "draw",
                reason: "timeout",
                message: "Hết 10 phút! Ván cờ hòa do hết thời gian.",
                chessState: finishedCleanState,
              };
              io.to(code).emit("chess:game_over", gameOverData);
              io.to(code).emit("chess_game_over", gameOverData);

              startChessClosingCountdown(code, io, state);
            }
          }, 1000);
        }, 3500);
      } catch (err) {
        console.error("[Chess] Lỗi chess:start_game:", err.message);
      }
    };

    const handleChessPlayerReady = async (data = {}) => {
      try {
        const code = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const verified = await verifyChessRoomAccess(code);
        if (!verified) return;
        const { actorId: userId, state } = verified;

        if (!Array.isArray(state.chess.readyPlayers)) {
          state.chess.readyPlayers = [];
        }

        if (!state.chess.readyPlayers.includes(userId)) {
          state.chess.readyPlayers.push(userId);
        }

        const readyData = {
          readyPlayers: state.chess.readyPlayers,
          readyUserIds: state.chess.readyPlayers,
          chessState: getCleanChessState(state.chess),
        };

        io.to(code).emit("chess:ready_update", readyData);
        io.to(code).emit("chess_ready_update", readyData);
        io.to(code).emit("chess:state_update", readyData.chessState);
        io.to(code).emit("chess_state", readyData.chessState);

        const uniqueReady = Array.from(new Set(state.chess.readyPlayers));
        if (uniqueReady.length >= 2) {
          state.chess.readyPlayers = [];
          await handleChessStart({ roomCode: code });
        }
      } catch (err) {
        console.error("[Chess] Lỗi chess_player_ready:", err.message);
      }
    };

    const handleChessMove = async (data) => {
      try {
        const code = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
        const verified = await verifyChessRoomAccess(code, {
          requireAssignedPlayer: true,
          allowedStatuses: ["playing"],
        });
        if (!verified) return;
        const { state } = verified;
        if (!state.chessTimers) state.chessTimers = { timerId: null, closingTimerId: null };

        const cleanMove = data?.move
          ? {
              from: String(data.move.from || ""),
              to: String(data.move.to || ""),
              promotion: String(data.move.promotion || "q"),
              san: String(data.move.san || ""),
            }
          : null;

        const cleanFen = String(data?.fen || "");
        if (cleanFen) {
          state.chess.fen = cleanFen;
        }
        if (cleanMove) {
          state.chess.history.push(cleanMove);
        }

        const movePayload = {
          move: cleanMove,
          fen: cleanFen,
          history: Array.isArray(state.chess.history) ? [...state.chess.history] : [],
        };

        if (state.chess.gameStatus === "waiting") {
          state.chess.gameStatus = "playing";
        }

        if (state.chess.gameStatus === "playing" && !state.chessTimers.timerId) {
          state.chessTimers.timerId = setInterval(() => {
            state.chess.remainingSeconds -= 1;
            const currentSeconds = Number(state.chess.remainingSeconds);

            io.to(code).emit("chess:timer_tick", { remainingSeconds: currentSeconds });
            io.to(code).emit("chess_timer_tick", { remainingSeconds: currentSeconds });

            if (state.chess.remainingSeconds <= 0) {
              clearInterval(state.chessTimers.timerId);
              state.chessTimers.timerId = null;
              state.chess.gameStatus = "finished";
              state.chess.winner = "draw";
              state.chess.reason = "timeout";

              const finishedCleanState = getCleanChessState(state.chess);
              const gameOverData = {
                winner: "draw",
                reason: "timeout",
                message: "Hết 10 phút! Ván cờ hòa do hết thời gian.",
                chessState: finishedCleanState,
              };
              io.to(code).emit("chess:game_over", gameOverData);
              io.to(code).emit("chess_game_over", gameOverData);

              startChessClosingCountdown(code, io, state);
            }
          }, 1000);
        }

        io.to(code).emit("chess_move", movePayload);
        io.to(code).emit("chess:move", movePayload);

        if (data?.isGameOver || data?.result?.type === "checkmate" || data?.result?.type === "draw") {
          if (state.chessTimers.timerId) {
            clearInterval(state.chessTimers.timerId);
            state.chessTimers.timerId = null;
          }
          state.chess.gameStatus = "finished";
          const finalWinner =
            data.winner ||
            data.result?.winner ||
            (data.result?.winnerColor ? (data.result.winnerColor === "w" ? "white" : "black") : "draw");
          const finalReason = data.reason || data.result?.reason || data.result?.type || "checkmate";
          state.chess.winner = finalWinner;
          state.chess.reason = finalReason;

          const defaultMsg =
            finalWinner === "draw"
              ? "Ván đấu kết thúc với kết quả Hòa."
              : `Người chơi ${finalWinner === "w" || finalWinner === "white" ? "Trắng" : "Đen"} đã chiến thắng!`;

          const cleanState = getCleanChessState(state.chess);
          const gameOverData = {
            winner: state.chess.winner,
            reason: state.chess.reason,
            message: String(data.message || data.result?.message || defaultMsg),
            result: data.result || { type: finalReason, winner: finalWinner },
            chessState: cleanState,
          };

          io.to(code).emit("chess:game_over", gameOverData);
          io.to(code).emit("chess_game_over", gameOverData);

          startChessClosingCountdown(code, io, state);
        }
      } catch (err) {
        console.error("[Chess] Lỗi chess_move:", err.message);
      }
    };

    const handleChessGameOver = async ({ roomCode, result, winner, reason, message } = {}) => {
      try {
        const code = (roomCode || socket.roomCode || "").trim().toUpperCase();
        const verified = await verifyChessRoomAccess(code, {
          requireAssignedPlayer: true,
          allowedStatuses: ["playing"],
        });
        if (!verified) return;
        const { state } = verified;
        if (!state.chessTimers) state.chessTimers = { timerId: null, closingTimerId: null, rollTimerId: null };

        if (state.chessTimers.rollTimerId) {
          clearTimeout(state.chessTimers.rollTimerId);
          state.chessTimers.rollTimerId = null;
        }
        if (state.chessTimers.timerId) {
          clearInterval(state.chessTimers.timerId);
          state.chessTimers.timerId = null;
        }

        state.chess.gameStatus = "finished";
        const finalWinner =
          winner ||
          result?.winner ||
          (result?.winnerColor ? (result.winnerColor === "w" ? "white" : "black") : "draw");
        const finalReason = reason || result?.reason || result?.type || "checkmate";
        state.chess.winner = finalWinner;
        state.chess.reason = finalReason;

        const defaultMsg =
          finalWinner === "draw"
            ? "Ván đấu kết thúc với kết quả Hòa."
            : `Người chơi ${finalWinner === "white" || finalWinner === "w" ? "Trắng" : "Đen"} đã chiến thắng bằng ${finalReason === "checkmate" ? "Chiếu Bí" : finalReason}!`;

        const finalMessage = String(message || result?.message || defaultMsg);

        const cleanState = getCleanChessState(state.chess);
        const gameOverData = {
          winner: finalWinner,
          reason: finalReason,
          message: finalMessage,
          result: result || { type: finalReason, winner: finalWinner, message: finalMessage },
          chessState: cleanState,
        };

        io.to(code).emit("chess:game_over", gameOverData);
        io.to(code).emit("chess_game_over", gameOverData);

        startChessClosingCountdown(code, io, state);
      } catch (err) {
        console.error("[Chess] Lỗi chess_game_over:", err.message);
      }
    };

    const handleChessResign = async ({ roomCode } = {}) => {
      try {
        const code = (roomCode || socket.roomCode || "").trim().toUpperCase();
        const verified = await verifyChessRoomAccess(code, {
          requireAssignedPlayer: true,
          allowedStatuses: ["playing", "rolling"],
        });
        if (!verified) return;
        const { actorId: userId, state } = verified;
        if (!state.chessTimers) state.chessTimers = { timerId: null, closingTimerId: null, rollTimerId: null };

        if (state.chessTimers.rollTimerId) {
          clearTimeout(state.chessTimers.rollTimerId);
          state.chessTimers.rollTimerId = null;
        }
        if (state.chessTimers.timerId) {
          clearInterval(state.chessTimers.timerId);
          state.chessTimers.timerId = null;
        }
        state.chess.gameStatus = "finished";
        const isWhite = userId === String(state.chess.whitePlayerId);
        state.chess.winner = isWhite ? "black" : "white";
        state.chess.reason = "resignation";

        const cleanState = getCleanChessState(state.chess);
        const playerName = String(socket.userData?.name || "Người chơi");
        const gameOverData = {
          winner: state.chess.winner,
          reason: "resignation",
          message: `${playerName} đã đầu hàng. ${state.chess.winner === "white" ? "Trắng" : "Đen"} thắng!`,
          chessState: cleanState,
        };

        io.to(code).emit("chess:game_over", gameOverData);
        io.to(code).emit("chess_game_over", gameOverData);

        startChessClosingCountdown(code, io, state);
      } catch (err) {
        console.error("[Chess] Lỗi chess:resign:", err.message);
      }
    };

    const handleChessGetState = async ({ roomCode } = {}, callback) => {
      const code = (roomCode || socket.roomCode || "").trim().toUpperCase();
      const verified = await verifyChessRoomAccess(code);
      if (!verified) return;
      const { state } = verified;
      const cleanState = getCleanChessState(state.chess);
      if (typeof callback === "function") {
        callback({ success: true, chessState: cleanState });
      } else {
        socket.emit("chess:state_update", cleanState);
        socket.emit("chess_state", cleanState);
        socket.emit("game_update", cleanState);
      }
    };

    socket.on("chess_player_ready", handleChessPlayerReady);
    socket.on("chess:player_ready", handleChessPlayerReady);
    socket.on("chess:start_game", handleChessPlayerReady);
    socket.on("chess_start", handleChessPlayerReady);
    socket.on("chess:get_state", handleChessGetState);
    socket.on("chess_state", handleChessGetState);
    socket.on("chess_move", handleChessMove);
    socket.on("chess:move", handleChessMove);
    socket.on("chess_game_over", handleChessGameOver);
    socket.on("chess:game_over", handleChessGameOver);
    socket.on("chess:resign", handleChessResign);
    socket.on("chess_resign", handleChessResign);

    /**
     * Sự kiện ngắt kết nối (disconnect)
     * Áp dụng thời gian ân hạn 15 giây để người dùng F5 hoặc rớt mạng ngắn không bị mất phòng
     */
    socket.on("disconnect", async (reason) => {
      console.log(`[Socket] Client ngat ket noi: ${socket.id} (${reason})`);

      const roomCode = socket.roomCode;
      const user = socket.userData;
      const userId = user?.id || user?._id || socket.userId;
      const userName = user?.name || "Thành viên";

      // Dọn dẹp phiên học độc quyền khi socket ngắt kết nối
      const effectiveDisconnId = String(userId || socket.authUserId || "");
      if (effectiveDisconnId) {
        const current = activeRoomSessions.get(effectiveDisconnId);
        if (current) {
          if (current.deviceSocketIds) {
            current.deviceSocketIds.delete(socket.id);
          }
          if (!current.deviceSocketIds || current.deviceSocketIds.size === 0) {
            activeRoomSessions.delete(effectiveDisconnId);
          } else if (current.socketId === socket.id) {
            const [remainingSid] = current.deviceSocketIds;
            current.socketId = remainingSid;
          }
        }
      }

      const lastCheck = socket.lastHeartbeatTime || socket.joinTimestamp;
      if (lastCheck && userId) {
        recordStudyTime(userId, lastCheck, io);
        socket.joinTimestamp = null;
        socket.lastHeartbeatTime = null;
      }

      // Xóa trạng thái ready cờ vua nếu người ngắt kết nối đang ready (chỉ với phòng cờ vua)
      if (roomCode && userId) {
        const state = roomStates.get(roomCode.trim().toUpperCase());
        if (state?.isChessRoom && state?.chess?.readyPlayers) {
          state.chess.readyPlayers = state.chess.readyPlayers.filter((id) => String(id) !== String(userId));
          const readyData = {
            readyPlayers: state.chess.readyPlayers,
            readyUserIds: state.chess.readyPlayers,
            chessState: getCleanChessState(state.chess),
          };
          io.to(roomCode.trim().toUpperCase()).emit("chess:ready_update", readyData);
          io.to(roomCode.trim().toUpperCase()).emit("chess_ready_update", readyData);
        }
      }

      // Tự động dọn dẹp nếu người ngắt kết nối là người đang chờ trong phòng chờ (chỉ thông báo CHỦ PHÒNG)
      if (socket.waitingRoomCode && socket.waitingUserId) {
        const wCode = socket.waitingRoomCode;
        const wUId = socket.waitingUserId;
        const state = roomStates.get(wCode);
        if (state?.pendingRequests?.has(wUId)) {
          state.pendingRequests.delete(wUId);
          try {
            await Room.updateOne({ roomCode: wCode }, { $pull: { pendingMembers: { user: wUId } } });
          } catch (_) {}
          const pendingList = sanitizePendingList(state.pendingRequests);
          await emitPendingUpdatedToHost(io, wCode, pendingList, state.hostId);
        }
      }

      // Tự động xóa trạng thái giơ tay của người đó trên toàn phòng khi disconnect
      if (roomCode) {
        const normalizedCode = roomCode.trim().toUpperCase();
        const state = roomStates.get(normalizedCode);
        const targetUId = String(userId || socket.id || "");
        if (state?.raisedHands && targetUId && state.raisedHands.has(targetUId)) {
          state.raisedHands.delete(targetUId);
          io.to(normalizedCode).emit("room:hand-updated", {
            userId: targetUId,
            userName,
            isHandRaised: false,
          });
        }
      }

      // Hủy đăng ký listener chép lời nếu socket này đang bật chép lời
      if (roomCode) {
        const normalizedCode = roomCode.trim().toUpperCase();
        const state = roomStates.get(normalizedCode);
        if (state?.transcriptionListeners?.has(socket.id)) {
          state.transcriptionListeners.delete(socket.id);
          const hasActiveListener = state.transcriptionListeners.size > 0;
          io.to(normalizedCode).emit("room:transcription-status-changed", {
            hasActiveListener,
          });
        }
      }

      if (roomCode && userId) {
        const normalizedCode = roomCode.trim().toUpperCase();
        const uIdStr = String(userId);
        const graceKey = `${normalizedCode}_${uIdStr}`;

        // Lưu vết tabId và thời điểm ngắt kết nối để nhận diện F5 trong vòng 15 giây
        recentRefreshSessions.set(graceKey, {
          tabId: socket.tabId || "",
          timestamp: Date.now(),
          socketId: socket.id,
        });

        if (disconnectGraceTimers.has(graceKey)) {
          clearTimeout(disconnectGraceTimers.get(graceKey));
        }

        const graceDurationMs = socket.isRefreshing ? 12000 : 4500;
        console.log(
          `[Socket] User [${userName}] (${uIdStr}) tạm thời ngắt kết nối socket ${socket.id} (refreshing=${Boolean(socket.isRefreshing)}). Ân hạn ${graceDurationMs / 1000}s...`
        );

        // Ân hạn 12s khi client chủ động F5, rút xuống 4.5s khi rớt mạng/thoát bất ngờ trên mobile để đồng đội nhận báo rời phòng nhanh
        const timer = setTimeout(async () => {
          disconnectGraceTimers.delete(graceKey);
          recentRefreshSessions.delete(graceKey);

          try {
            // 1. KIỂM TRA QUAN TRỌNG NHẤT: User này có socket nào khác đang hoạt động trong phòng không?
            const socketsInRoom = await io.in(normalizedCode).fetchSockets();
            const isStillActiveInRoom = socketsInRoom.some((s) => {
              const sid = String(s.userData?.id || s.userData?._id || s.userId || s.authUserId || "");
              return sid && sid === uIdStr;
            });

            if (isStillActiveInRoom) {
              console.log(
                `[Socket] User [${userName}] (${uIdStr}) VẪN ĐANG KẾT NỐI trong phòng ${normalizedCode} (reconnected/active) -> HỦY BỎ việc xóa khỏi phòng!`
              );
              return;
            }

            // 2. Kiểm tra xem có phải host không
            let isHost = false;
            try {
              const roomDoc = await Room.findOne({ roomCode: normalizedCode });
              if (roomDoc && roomDoc.hostId) {
                isHost = String(roomDoc.hostId._id || roomDoc.hostId) === uIdStr;
              }
            } catch (dbErr) {
              console.error("[Socket] Lỗi kiểm tra host (grace):", dbErr.message);
            }

            // 3. Nếu là Host và ngắt kết nối (mất Wi-Fi, tắt trình duyệt, sự cố bất khả kháng):
            // TUYỆT ĐỐI KHÔNG ĐÓNG PHÒNG NGAY! Kích hoạt đếm ngược 10 phút để chủ phòng kịp xoay sở quay lại!
            if (isHost) {
              console.log(`[Socket] Host [${userName}] ngắt kết nối khỏi phòng ${normalizedCode}. Kích hoạt giữ phòng 10 phút để chờ Host quay lại.`);
              const updatedDoc = await Room.findOneAndUpdate(
                { roomCode: normalizedCode },
                {
                  $set: { hostLeftAt: new Date() },
                  $pull: { participants: { userId: uIdStr } },
                },
                { new: true }
              )
                .populate("hostId", PUBLIC_ROOM_USER_SELECT)
                .populate("participants.userId", PUBLIC_ROOM_USER_SELECT)
                .lean();
              startHostAbsenceTimer(normalizedCode, io, userName, uIdStr, {
                isPrivate: Boolean(updatedDoc?.isPrivate),
                hostId: uIdStr,
              });
              emitUserLeftSafely(io, normalizedCode, uIdStr, socket.id, userName);
              if (updatedDoc) {
                const remainingCount = updatedDoc.participants ? updatedDoc.participants.length : 0;
                if (remainingCount === 1) {
                  startAloneCountdown(normalizedCode, io);
                } else if (remainingCount > 1) {
                  cancelAloneCountdown(normalizedCode, io);
                }
                const state = getOrCreateRoomState(normalizedCode);
                io.to(normalizedCode).emit("room:members-sync", {
                  roomCode: normalizedCode,
                  participants: updatedDoc.participants || [],
                  membersCount: remainingCount,
                  hostId: updatedDoc.hostId,
                  titleVisibility: Object.fromEntries(state.titleVisibility),
                  raisedHands: Object.fromEntries(state.raisedHands),
                });
                emitDashboardRoomMembersSync(io, updatedDoc, normalizedCode);
              }
              return;
            }

            // 4. Nếu là thành viên thường thực sự ngắt kết nối
            if (userId) {
              const session = activeRoomSessions.get(uIdStr);
              if (session && session.deviceSocketIds) {
                session.deviceSocketIds.delete(socket.id);
              }
              let hasOtherDevice = false;
              if (session && session.deviceSocketIds && session.deviceSocketIds.size > 0) {
                for (const sid of session.deviceSocketIds) {
                  const s = io.sockets.sockets.get(sid);
                  if (s && s.connected && s.id !== socket.id && (s.roomCode === normalizedCode || (s.rooms && s.rooms.has(normalizedCode)))) {
                    hasOtherDevice = true;
                    break;
                  }
                }
              }

              if (!hasOtherDevice) {
                try {
                  await Room.findOneAndUpdate(
                    { roomCode: normalizedCode },
                    {
                      $pull: {
                        participants: {
                          userId: uIdStr,
                        },
                      },
                    }
                  );
                } catch (dbErr) {
                  console.error("[Socket] Lỗi cập nhật DB khi hết hạn grace:", dbErr.message);
                }
                emitUserLeftSafely(io, normalizedCode, uIdStr, socket.id, userName);
              } else {
                console.log(
                  `[Socket Disconnect] User [${userName}] vẫn còn thiết bị khác trong phòng ${normalizedCode}, giữ nguyên sĩ số phòng!`
                );
              }
            }

            try {
              const updatedDoc = await Room.findOne({ roomCode: normalizedCode })
                .populate("hostId", PUBLIC_ROOM_USER_SELECT)
                .populate("participants.userId", PUBLIC_ROOM_USER_SELECT)
                .lean();
              if (updatedDoc) {
                // Nếu sau khi ngắt kết nối mà phòng không còn ai:
                // Nếu Host đang vắng mặt tạm thời (10 phút), KHÔNG dọn sạch phòng
                const isHostAbsent = hostAbsenceTimers.has(normalizedCode) || Boolean(updatedDoc.hostLeftAt);
                if (!isHostAbsent && (!updatedDoc.participants || updatedDoc.participants.length === 0)) {
                  console.log(`[Socket] Phòng ${normalizedCode} không còn ai và Host không ở trạng thái vắng mặt, tự động dọn sạch`);
                  await destroyAndCleanupRoom(normalizedCode, io, "Hệ thống");
                } else {
                  const state = getOrCreateRoomState(normalizedCode);
                  const membersCount = updatedDoc.participants ? updatedDoc.participants.length : 0;
                  io.to(normalizedCode).emit("room:members-sync", {
                    roomCode: normalizedCode,
                    participants: updatedDoc.participants || [],
                    membersCount,
                    hostId: updatedDoc.hostId,
                    titleVisibility: Object.fromEntries(state.titleVisibility),
                    raisedHands: Object.fromEntries(state.raisedHands),
                  });
                  emitDashboardRoomMembersSync(io, updatedDoc, normalizedCode);
                }
              }
            } catch (_) {}
          } catch (timerErr) {
            console.error("[Socket] Lỗi trong timer ân hạn ngắt kết nối:", timerErr.message);
          }
        }, graceDurationMs);

        disconnectGraceTimers.set(graceKey, timer);
      }

      // Xử lý hiện diện offline của user khi ngắt kết nối
      const authUserId = socket.authUserId;
      if (authUserId) {
        try {
          const now = new Date();
          const userDoc = await User.findByIdAndUpdate(
            authUserId,
            { isOnline: false, lastSeen: now },
            { new: true }
          ).populate("friends", "_id");

          if (userDoc && userDoc.friends) {
            userDoc.friends.forEach((friend) => {
              io.to(`user:${friend._id}`).emit("friend:status-change", {
                userId: authUserId,
                isOnline: false,
                lastSeen: now,
              });
            });
          }
        } catch (err) {
          console.error("[Socket] Loi cap nhat offline presence:", err.message);
        }
      }
    });
  });

  console.log("[Socket] Socket.io server da san sang nhan ket noi.");
};

function syncDeletedRoomFileState(roomCode, { fileId, fileUrl, messageId, deletedByName } = {}, io) {
  if (!roomCode || !io) return;
  const normalizedCode = String(roomCode).trim().toUpperCase();
  if (!normalizedCode) return;

  const state = roomStates.get(normalizedCode);
  if (state) {
    // Nếu tệp đang được ghim trên thanh chat -> gỡ ghim realtime
    if (
      state.pinnedItem &&
      ((fileUrl && state.pinnedItem.fileUrl === fileUrl) ||
        (messageId && String(state.pinnedItem.messageId || "") === String(messageId)))
    ) {
      state.pinnedItem = null;
      io.to(normalizedCode).emit("room:pinned-updated", { pinnedItem: null });
    }

    // Nếu tệp từng được gửi kèm tin nhắn Chat -> đánh dấu tin nhắn đã thu hồi để tránh ảnh vỡ
    if (Array.isArray(state.messages)) {
      const recalledAt = new Date().toISOString();
      const recalledBy = deletedByName || "Người dùng";
      for (const msg of state.messages) {
        const matchesMessageId = messageId && String(msg.id || "") === String(messageId);
        const matchesFileUrl =
          fileUrl && (msg.fileUrl === fileUrl || msg.file?.fileUrl === fileUrl);
        if ((matchesMessageId || matchesFileUrl) && !msg.isRecalled) {
          msg.isRecalled = true;
          msg.isRevoked = true;
          msg.recalledAt = recalledAt;
          msg.recalledBy = recalledBy;
          msg.text = "";
          msg.file = null;
          msg.fileUrl = null;
          msg.fileName = null;
          msg.fileType = null;
          msg.fileSize = null;
          io.to(normalizedCode).emit("chat:message-recalled", {
            roomCode: normalizedCode,
            messageId: msg.id,
            recalledAt,
            recalledBy,
          });
        }
      }
    }
  }

  io.to(normalizedCode).emit("room:file-deleted", {
    fileId: fileId ? String(fileId) : null,
    fileUrl: fileUrl || null,
    messageId: messageId || null,
  });
}

initSocket.addRoomNotification = addRoomNotification;
initSocket.destroyAndCleanupRoom = destroyAndCleanupRoom;
initSocket.emitUserLeftSafely = emitUserLeftSafely;
initSocket.startHostAbsenceTimer = startHostAbsenceTimer;
initSocket.cancelHostAbsenceTimer = cancelHostAbsenceTimer;
initSocket.removeParticipantFromLiveKit = removeParticipantFromLiveKit;
initSocket.deleteLiveKitRoom = deleteLiveKitRoom;
initSocket.pruneStaleParticipants = pruneStaleParticipants;
initSocket.emitDashboardRoomMembersSync = emitDashboardRoomMembersSync;
initSocket.syncDeletedRoomFileState = syncDeletedRoomFileState;

module.exports = initSocket;
module.exports.destroyAndCleanupRoom = destroyAndCleanupRoom;
module.exports.addRoomNotification = addRoomNotification;
module.exports.emitUserLeftSafely = emitUserLeftSafely;
module.exports.startHostAbsenceTimer = startHostAbsenceTimer;
module.exports.cancelHostAbsenceTimer = cancelHostAbsenceTimer;
module.exports.removeParticipantFromLiveKit = removeParticipantFromLiveKit;
module.exports.deleteLiveKitRoom = deleteLiveKitRoom;
module.exports.pruneStaleParticipants = pruneStaleParticipants;
module.exports.emitDashboardRoomMembersSync = emitDashboardRoomMembersSync;
module.exports.syncDeletedRoomFileState = syncDeletedRoomFileState;

