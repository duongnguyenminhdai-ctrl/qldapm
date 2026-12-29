const User = require("../models/User");
const Room = require("../models/Room");
const Transaction = require("../models/Transaction");
const ServicePackage = require("../models/ServicePackage");
const bcrypt = require("bcryptjs");
const { RoomServiceClient } = require("livekit-server-sdk");
const { getIo } = require("../config/socketInstance");
const { invalidateUserStatusCache } = require("../middlewares/authMiddleware");
const { emitSessionRevoked } = require("../utils/sessionRevocation");
const { normalizeVietnamPhone } = require("../utils/firebaseAdmin");
const { cleanupRoomFiles } = require("../utils/roomCleanup");

/**
 * Thu hồi phiên media LiveKit của người dùng khỏi một phòng cụ thể (an toàn khi chưa cấu hình LiveKit)
 */
async function evictParticipantFromLiveKit(roomCode, targetUserId) {
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  const rawUrl = process.env.LIVEKIT_URL;
  if (!apiKey || !apiSecret || !rawUrl || !roomCode || !targetUserId) return;

  try {
    const hostUrl = rawUrl.replace(/^wss:\/\//i, "https://").replace(/^ws:\/\//i, "http://");
    const roomService = new RoomServiceClient(hostUrl, apiKey, apiSecret);
    const normalizedCode = String(roomCode).trim().toUpperCase();
    const uid = String(targetUserId);

    let identities = [uid];
    try {
      const participants = await roomService.listParticipants(normalizedCode);
      const matched = (participants || [])
        .map((p) => p?.identity)
        .filter((id) => id && (id === uid || id.startsWith(`${uid}_dev_`)));
      if (matched.length > 0) identities = matched;
    } catch (_) {}

    for (const identity of identities) {
      await roomService.removeParticipant(normalizedCode, identity).catch(() => {});
    }
  } catch (lkErr) {
    console.warn("[Admin][LiveKit] Không thể thu hồi phiên LiveKit:", lkErr.message);
  }
}

/**
 * Tự động chuyển trạng thái các đơn 'PENDING' quá 30 phút sang 'EXPIRED'
 * nhằm giữ nguyên lịch sử đối soát thanh toán và không làm hỏng callback VNPay trễ.
 */
async function cleanupExpiredPendingTransactions() {
  try {
    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000);
    // Quét cả hai cách ghi PENDING và pending. Sau khi chuyển sang EXPIRED,
    // đơn vẫn có thể được vnpayReturn hoặc vnpayIpn xác nhận thành công.
    const result = await Transaction.updateMany(
      {
        status: { $in: ["PENDING", "pending"] },
        createdAt: { $lt: thirtyMinutesAgo },
      },
      { $set: { status: "EXPIRED" } }
    );
    if (result.modifiedCount > 0) {
      console.log(
        `[Admin] Đã chuyển ${result.modifiedCount} đơn VNPay PENDING quá hạn sang trạng thái EXPIRED.`
      );
    }
  } catch (err) {
    console.warn("[Admin] Lỗi cập nhật đơn hàng hết hạn:", err.message);
  }
}

/**
 * Tính toán mốc thời gian bắt đầu tuần, tháng, năm theo múi giờ Việt Nam (GMT+7)
 */
function getVietnamDateBounds() {
  const now = new Date();
  const vnOffset = 7 * 60; // phút (+7)
  const vnNow = new Date(now.getTime() + (vnOffset + now.getTimezoneOffset()) * 60000);

  const year = vnNow.getFullYear();
  const month = vnNow.getMonth(); // 0-11
  const date = vnNow.getDate();
  const day = vnNow.getDay(); // 0 (Sun) - 6 (Sat)

  // 1. Year start (01/01 00:00:00 VN)
  const yearStart = new Date(Date.UTC(year, 0, 1) - 7 * 3600 * 1000);

  // 2. Month start (Ngày 1 của tháng 00:00:00 VN)
  const monthStart = new Date(Date.UTC(year, month, 1) - 7 * 3600 * 1000);

  // 3. Week start (Thứ Hai 00:00:00 VN của tuần hiện tại)
  const daysToMonday = (day + 6) % 7;
  const mondayDate = date - daysToMonday;
  const weekStart = new Date(Date.UTC(year, month, mondayDate) - 7 * 3600 * 1000);

  // 4. Today start (00:00:00 VN của ngày hiện tại)
  const todayStart = new Date(Date.UTC(year, month, date) - 7 * 3600 * 1000);

  return { todayStart, weekStart, monthStart, yearStart, vnNow };
}

function formatVnYmd(dateObj) {
  const vn = new Date(dateObj.getTime() + 7 * 3600 * 1000);
  const y = vn.getUTCFullYear();
  const m = String(vn.getUTCMonth() + 1).padStart(2, "0");
  const d = String(vn.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseVnDateRange(rawStart, rawEnd) {
  const todayYmd = formatVnYmd(new Date());
  const dateRe = /^(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  const endYmd = dateRe.test(String(rawEnd || "").trim()) ? String(rawEnd).trim() : todayYmd;

  const [ey, em, ed] = endYmd.split("-").map(Number);
  const defaultStartDate = new Date(Date.UTC(ey, em - 1, ed - 29) - 7 * 3600 * 1000);
  const startYmd = dateRe.test(String(rawStart || "").trim())
    ? String(rawStart).trim()
    : formatVnYmd(defaultStartDate);

  let effectiveStart = startYmd <= endYmd ? startYmd : endYmd;
  const effectiveEnd = startYmd <= endYmd ? endYmd : startYmd;

  const [sy, sm, sd] = effectiveStart.split("-").map(Number);
  const [fy, fm, fd] = effectiveEnd.split("-").map(Number);
  const startUtc = new Date(Date.UTC(sy, sm - 1, sd) - 7 * 3600 * 1000);
  // Bộ lọc bao gồm cả ngày cuối. Dùng $lt với 0 giờ ngày kế tiếp theo giờ Việt Nam.
  const endExclusiveUtc = new Date(Date.UTC(fy, fm - 1, fd + 1) - 7 * 3600 * 1000);

  const daySpan = Math.max(
    1,
    Math.round((endExclusiveUtc.getTime() - startUtc.getTime()) / (24 * 3600 * 1000))
  );
  if (daySpan > 366) {
    const cappedStart = new Date(endExclusiveUtc.getTime() - 366 * 24 * 3600 * 1000);
    effectiveStart = formatVnYmd(cappedStart);
    return {
      startYmd: effectiveStart,
      endYmd: effectiveEnd,
      startUtc: cappedStart,
      endExclusiveUtc,
      daySpan: 366,
    };
  }

  return {
    startYmd: effectiveStart,
    endYmd: effectiveEnd,
    startUtc,
    endExclusiveUtc,
    daySpan,
  };
}

async function autoUnbanExpiredUsers() {
  try {
    await User.updateMany(
      {
        status: "BLOCKED",
        banExpiresAt: { $ne: null, $lte: new Date() },
      },
      {
        $set: {
          status: "ACTIVE",
          isBanned: false,
          banReason: "",
          banExpiresAt: null,
        },
      }
    );
  } catch (err) {
    console.warn("[Admin] Lỗi tự mở khóa tài khoản hết hạn:", err.message);
  }
}

async function purgeExpiredDeletedUsers() {
  try {
    // Khi khôi phục tài khoản, restoreUser xóa mốc scheduledPurgeAt.
    // Kiểm tra cả trạng thái và hạn ngay lúc xóa để bỏ qua tài khoản đã khôi phục.
    await User.deleteMany({
      status: "DELETED",
      scheduledPurgeAt: { $ne: null, $lte: new Date() },
    });
  } catch (err) {
    console.warn("[Admin] Lỗi dọn dẹp tài khoản xóa mềm quá hạn 7 ngày:", err.message);
  }
}

/* ==========================================================================
 * 1. TỔNG QUAN & BÁO CÁO THỐNG KÊ (Overview & Analytics)
 * GET /api/admin/stats
 * ========================================================================== */
const getDashboardStats = async (req, res, next) => {
  try {
    // 1. Quét và dọn các đơn PENDING quá hạn + tài khoản xóa mềm quá 7 ngày
    await Promise.all([cleanupExpiredPendingTransactions(), purgeExpiredDeletedUsers()]);

    const { revenueRange = "all" } = req.query; // 'week' | 'month' | 'year' | 'all'
    const { weekStart, monthStart, yearStart } = getVietnamDateBounds();
    const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [
      totalUsers,
      newUsersThisWeek,
      proUsersCount,
      deletedUsersCount,
      activeRooms,
      revAllRes,
      revYearRes,
      revMonthRes,
      revWeekRes,
      recentTransactions,
    ] = await Promise.all([
      User.countDocuments({ status: { $ne: "DELETED" } }),
      User.countDocuments({ status: { $ne: "DELETED" }, createdAt: { $gte: oneWeekAgo } }),
      User.countDocuments({ status: { $ne: "DELETED" }, isPro: true }),
      User.countDocuments({ status: "DELETED" }),
      Room.countDocuments({ isActive: true }),
      Transaction.aggregate([
        { $match: { status: "SUCCESS" } },
        { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
      ]),
      Transaction.aggregate([
        { $match: { status: "SUCCESS", createdAt: { $gte: yearStart } } },
        { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
      ]),
      Transaction.aggregate([
        { $match: { status: "SUCCESS", createdAt: { $gte: monthStart } } },
        { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
      ]),
      Transaction.aggregate([
        { $match: { status: "SUCCESS", createdAt: { $gte: weekStart } } },
        { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
      ]),
      Transaction.find()
        .sort({ createdAt: -1 })
        .limit(6)
        .populate("userId", "name email avatar"),
    ]);

    const revenueByRange = {
      all: { total: revAllRes[0]?.total || 0, count: revAllRes[0]?.count || 0 },
      year: { total: revYearRes[0]?.total || 0, count: revYearRes[0]?.count || 0 },
      month: { total: revMonthRes[0]?.total || 0, count: revMonthRes[0]?.count || 0 },
      week: { total: revWeekRes[0]?.total || 0, count: revWeekRes[0]?.count || 0 },
    };

    const selectedRangeData = revenueByRange[revenueRange] || revenueByRange.all;

    return res.status(200).json({
      success: true,
      data: {
        totalUsers,
        newUsersThisWeek,
        proUsersCount,
        deletedUsersCount,
        activeRooms,
        totalRevenue: selectedRangeData.total,
        successTransactions: selectedRangeData.count,
        revenueRange,
        revenueByRange,
        recentTransactions,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/revenue-analytics?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
 * Thống kê doanh thu VNPay VIP theo ngày/tháng/năm + khoảng lịch tự chọn
 */
const getRevenueAnalytics = async (req, res, next) => {
  try {
    await cleanupExpiredPendingTransactions();
    const { todayStart, monthStart, yearStart } = getVietnamDateBounds();
    const { startYmd, endYmd, startUtc, endExclusiveUtc, daySpan } = parseVnDateRange(
      req.query.startDate,
      req.query.endDate
    );

    const granularity = daySpan <= 62 ? "day" : "month";
    const dateFormat = granularity === "day" ? "%Y-%m-%d" : "%Y-%m";

    // Doanh thu được tính theo ngày tạo đơn (createdAt), kể cả khi VNPay
    // xác nhận vào ngày hôm sau. Chỉ các đơn SUCCESS mới được cộng vào tổng.
    const [todayRes, monthRes, yearRes, rangeRes, seriesRaw, packageBreakdown] = await Promise.all([
      Transaction.aggregate([
        { $match: { status: "SUCCESS", createdAt: { $gte: todayStart } } },
        { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
      ]),
      Transaction.aggregate([
        { $match: { status: "SUCCESS", createdAt: { $gte: monthStart } } },
        { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
      ]),
      Transaction.aggregate([
        { $match: { status: "SUCCESS", createdAt: { $gte: yearStart } } },
        { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
      ]),
      Transaction.aggregate([
        { $match: { status: "SUCCESS", createdAt: { $gte: startUtc, $lt: endExclusiveUtc } } },
        { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
      ]),
      Transaction.aggregate([
        { $match: { status: "SUCCESS", createdAt: { $gte: startUtc, $lt: endExclusiveUtc } } },
        {
          $group: {
            _id: {
              $dateToString: {
                format: dateFormat,
                date: "$createdAt",
                timezone: "+07:00",
              },
            },
            total: { $sum: "$amount" },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Transaction.aggregate([
        { $match: { status: "SUCCESS", createdAt: { $gte: startUtc, $lt: endExclusiveUtc } } },
        {
          $group: {
            _id: "$packageCode",
            total: { $sum: "$amount" },
            count: { $sum: 1 },
          },
        },
        { $sort: { total: -1 } },
      ]),
    ]);

    // MongoDB chỉ trả về các kỳ có giao dịch khớp bộ lọc. Duyệt đủ từng ngày
    // hoặc tháng để biểu đồ vẫn có điểm 0 ở những kỳ không phát sinh doanh thu.
    const seriesMap = new Map(seriesRaw.map((item) => [item._id, item]));
    const series = [];

    if (granularity === "day") {
      const [sy, sm, sd] = startYmd.split("-").map(Number);
      for (let i = 0; i < daySpan; i++) {
        const dUtc = new Date(Date.UTC(sy, sm - 1, sd + i));
        const key = `${dUtc.getUTCFullYear()}-${String(dUtc.getUTCMonth() + 1).padStart(
          2,
          "0"
        )}-${String(dUtc.getUTCDate()).padStart(2, "0")}`;
        const label = `${String(dUtc.getUTCDate()).padStart(2, "0")}/${String(
          dUtc.getUTCMonth() + 1
        ).padStart(2, "0")}`;
        const found = seriesMap.get(key);
        series.push({
          key,
          label,
          total: found?.total || 0,
          count: found?.count || 0,
        });
      }
    } else {
      const [sy, sm] = startYmd.split("-").map(Number);
      const [ey, em] = endYmd.split("-").map(Number);
      let cy = sy;
      let cm = sm;
      while (cy < ey || (cy === ey && cm <= em)) {
        const key = `${cy}-${String(cm).padStart(2, "0")}`;
        const label = `${String(cm).padStart(2, "0")}/${cy}`;
        const found = seriesMap.get(key);
        series.push({
          key,
          label,
          total: found?.total || 0,
          count: found?.count || 0,
        });
        cm += 1;
        if (cm > 12) {
          cm = 1;
          cy += 1;
        }
      }
    }

    return res.status(200).json({
      success: true,
      data: {
        granularity,
        startDate: startYmd,
        endDate: endYmd,
        summary: {
          today: { total: todayRes[0]?.total || 0, count: todayRes[0]?.count || 0 },
          month: { total: monthRes[0]?.total || 0, count: monthRes[0]?.count || 0 },
          year: { total: yearRes[0]?.total || 0, count: yearRes[0]?.count || 0 },
          range: {
            total: rangeRes[0]?.total || 0,
            count: rangeRes[0]?.count || 0,
            startDate: startYmd,
            endDate: endYmd,
          },
        },
        series,
        packageBreakdown: packageBreakdown.map((item) => ({
          packageCode: item._id || "PRO",
          total: item.total || 0,
          count: item.count || 0,
        })),
      },
    });
  } catch (error) {
    next(error);
  }
};

/* ==========================================================================
 * 1.1 QUẢN LÝ GIAO DỊCH VNPAY (VNPay Transactions Management)
 * GET /api/admin/transactions
 * Hỗ trợ phân trang (?page&limit), tìm kiếm (mã đơn/tên/email), lọc trạng thái, sắp xếp.
 * ========================================================================== */
const getTransactions = async (req, res, next) => {
  try {
    // Bộ lọc bên dưới chỉ hiển thị đơn PENDING trong 15 phút đầu.
    // Khi quét, chỉ đơn đã chờ quá 30 phút mới được chuyển sang EXPIRED.
    await cleanupExpiredPendingTransactions();

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const { search, status, sort } = req.query;
    const filter = {};

    // Tìm kiếm theo Mã đơn hàng, Tên hoặc Email người dùng
    if (search && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const matchedUsers = await User.find({
        $or: [
          { name: { $regex: escaped, $options: "i" } },
          { email: { $regex: escaped, $options: "i" } },
        ],
      }).select("_id");
      const matchedUserIds = matchedUsers.map((u) => u._id);

      filter.$or = [
        { orderId: { $regex: escaped, $options: "i" } },
        { userId: { $in: matchedUserIds } },
      ];
    }

    // Bộ lọc ALL vẫn loại đơn hết hạn. Có thể lọc riêng đơn FAILED hoặc CANCELLED.
    const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
    if (status && status !== "ALL") {
      const upper = status.toUpperCase();
      if (upper === "PENDING") {
        filter.status = "PENDING";
        filter.createdAt = { $gte: fifteenMinutesAgo };
      } else if (["SUCCESS", "FAILED", "CANCELLED"].includes(upper)) {
        filter.status = upper;
      } else if (upper === "EXPIRED") {
        filter.status = "__NONE__";
      }
    } else {
      filter.status = { $nin: ["EXPIRED", "expired"] };
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          { status: { $ne: "PENDING" } },
          { status: "PENDING", createdAt: { $gte: fifteenMinutesAgo } },
        ],
      });
    }

    // Sắp xếp
    let sortObj = { createdAt: -1 };
    if (sort === "oldest") {
      sortObj = { createdAt: 1 };
    } else if (sort === "amount_desc") {
      sortObj = { amount: -1, createdAt: -1 };
    } else if (sort === "amount_asc") {
      sortObj = { amount: 1, createdAt: -1 };
    } else {
      sortObj = { createdAt: -1 };
    }

    const [totalItems, transactions] = await Promise.all([
      Transaction.countDocuments(filter),
      Transaction.find(filter)
        .sort(sortObj)
        .skip(skip)
        .limit(limit)
        .populate("userId", "name email avatar"),
    ]);

    const totalPages = Math.ceil(totalItems / limit) || 1;

    const paginationMeta = {
      currentPage: page,
      totalPages,
      totalItems,
      limit,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    };

    return res.status(200).json({
      success: true,
      data: {
        transactions,
        pagination: paginationMeta,
      },
      pagination: paginationMeta,
    });
  } catch (error) {
    next(error);
  }
};

/* ==========================================================================
 * 2. QUẢN LÝ NGƯỜI DÙNG (User Management)
 * ========================================================================== */

/**
 * GET /api/admin/users
 * Hỗ trợ phân trang (?page&limit), tìm kiếm (tên/email), lọc (role/status/isPro), sắp xếp.
 */
const getUsers = async (req, res, next) => {
  try {
    await Promise.all([autoUnbanExpiredUsers(), purgeExpiredDeletedUsers()]);

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const { search, role, status, isPro, sort } = req.query;
    const filter = {};

    // Tìm kiếm theo tên hoặc email
    if (search && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [
        { name: { $regex: escaped, $options: "i" } },
        { email: { $regex: escaped, $options: "i" } },
      ];
    }

    // Lọc theo Role (hỗ trợ cả các tài khoản cũ chưa gán trường role mặc định)
    if (role && role !== "ALL" && ["USER", "ADMIN"].includes(role.toUpperCase())) {
      const targetRole = role.toUpperCase();
      if (targetRole === "USER") {
        filter.role = { $in: ["USER", null, ""] };
      } else {
        filter.role = targetRole;
      }
    }

    // Lọc theo Status: mặc định "ALL" ẩn user đã xóa mềm (chỉ hiện khi chọn status=DELETED)
    if (status && status !== "ALL" && ["ACTIVE", "BLOCKED", "DELETED"].includes(status.toUpperCase())) {
      const targetStatus = status.toUpperCase();
      if (targetStatus === "ACTIVE") {
        filter.status = { $in: ["ACTIVE", null, ""] };
      } else {
        filter.status = targetStatus;
      }
    } else {
      filter.status = { $ne: "DELETED" };
    }

    // Lọc theo gói Pro
    if (isPro !== undefined && isPro !== "ALL") {
      filter.isPro = isPro === "true" || isPro === true;
    }

    // Sắp xếp
    let sortObj = { createdAt: -1 };
    if (sort === "createdAt_asc") sortObj = { createdAt: 1 };
    else if (sort === "name_asc") sortObj = { name: 1 };
    else if (sort === "streak_desc") sortObj = { streak: -1 };

    const [totalItems, users] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .select("-password")
        .sort(sortObj)
        .skip(skip)
        .limit(limit),
    ]);

    const totalPages = Math.ceil(totalItems / limit) || 1;

    const paginationMeta = {
      currentPage: page,
      totalPages,
      totalItems,
      limit,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    };

    return res.status(200).json({
      success: true,
      data: {
        users,
        pagination: paginationMeta,
      },
      pagination: paginationMeta,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Xử lý nghiệp vụ khi Admin Khóa / Xóa tài khoản người dùng:
 * 1. Xóa cache trạng thái user
 * 2. Gỡ khỏi Room.participants, xử lý bàn giao host / đóng phòng trống, và thu hồi LiveKit SFU
 * 3. Bắn sự kiện socket real-time 'account_banned' & trạng thái offline tới bạn bè
 * 4. Ngắt toàn bộ kết nối socket khớp userId
 */
const handleAccountBannedRealtime = async (user, reason, { isDeleted = false } = {}) => {
  try {
    const uidStr = String(user._id);
    invalidateUserStatusCache(uidStr);

    const io = getIo();
    const defaultReason = isDeleted
      ? "Tài khoản của bạn đã bị xóa bởi Quản trị viên."
      : "Tài khoản của bạn đã bị khóa do vi phạm tiêu chuẩn cộng đồng hoặc theo quyết định của Quản trị viên.";
    const finalReason =
      (reason && String(reason).trim()) || user.banReason || defaultReason;

    // 1. Luôn dọn Room.participants + thu hồi LiveKit (kể cả khi io chưa khởi tạo)
    try {
      const activeRooms = await Room.find({
        $or: [{ "participants.userId": user._id }, { hostId: user._id }],
        isActive: true,
      });
      for (const r of activeRooms) {
        // Thu hồi phiên LiveKit SFU ngay lập tức
        await evictParticipantFromLiveKit(r.roomCode, uidStr);

        if (io) {
          io.to(r.roomCode).emit("room:user-kicked", {
            roomCode: r.roomCode,
            targetUserId: uidStr,
            targetName: user.name,
            reason: finalReason,
            hostName: "Hệ thống",
          });
        }

        await Room.updateOne(
          { _id: r._id },
          { $pull: { participants: { userId: user._id } } }
        );

        // Đọc lại danh sách sau khi loại người bị khóa. Nếu đó là chủ phòng,
        // thành viên đầu tiên còn lại sẽ tiếp quản. Nếu phòng trống, máy chủ dọn tệp và đóng phòng.
        const updatedRoom = await Room.findById(r._id).populate(
          "participants.userId",
          "name avatar"
        );

        if (updatedRoom) {
          const wasHost = String(updatedRoom.hostId) === uidStr;
          if (wasHost) {
            if (updatedRoom.participants.length > 0) {
              const nextHost = updatedRoom.participants[0]?.userId;
              const nextHostId = nextHost?._id || nextHost;
              if (nextHostId) {
                await Room.updateOne(
                  { _id: r._id },
                  { $set: { hostId: nextHostId, hostLeftAt: null } }
                );
                if (io) {
                  io.to(r.roomCode).emit("room:host-transferred", {
                    roomCode: r.roomCode,
                    newHostId: String(nextHostId),
                    newHostName: nextHost?.name || "Thành viên",
                  });
                }
              }
            } else {
              await cleanupRoomFiles(r.roomCode).catch(() => {});
              await Room.deleteOne({ _id: r._id }).catch(() => {});
              if (io) {
                io.to(r.roomCode).emit("room:closed", {
                  roomCode: r.roomCode,
                  reason: finalReason,
                });
                if (!updatedRoom.isPrivate) {
                  io.emit("room_list_updated", {
                    roomCode: r.roomCode,
                    action: "deleted",
                  });
                }
              }
              continue;
            }
          }

          if (io) {
            io.to(r.roomCode).emit("room:participants-updated", {
              roomCode: r.roomCode,
              participants: updatedRoom.participants,
            });
          }
        }
      }
    } catch (roomErr) {
      console.warn("[Admin] Lỗi đuổi người dùng bị khóa/xóa khỏi phòng:", roomErr.message);
    }

    if (!io) return;

    const banPayload = {
      userId: uidStr,
      name: user.name,
      reason: finalReason,
      bannedAt: new Date().toISOString(),
    };

    // 2. Gửi sự kiện account_banned tới mọi socket khớp userId
    for (const s of io.sockets.sockets.values()) {
      const sid = String(s.authUserId || s.userId || s.userData?.id || s.userData?._id || "");
      if (sid === uidStr) {
        s.emit("account_banned", banPayload);
        s.emit("account:banned", banPayload);
        s.authRevoked = true;
      }
    }
    io.to(`user:${uidStr}`).emit("account_banned", banPayload);
    io.to(`user:${uidStr}`).emit("account:banned", banPayload);

    // 3. Báo bạn bè trạng thái offline
    io.emit("friend:status-change", {
      userId: uidStr,
      isOnline: false,
      lastSeen: new Date(),
    });
  } catch (err) {
    console.error("[Admin] Lỗi xử lý socket account_banned:", err.message);
  }
};

/**
 * PUT /api/admin/users/:id
 * Cập nhật thông tin, thay đổi role, đổi trạng thái ACTIVE/BLOCKED.
 */
const updateUser = async (req, res, next) => {
  try {
    const { id } = req.params;
    const user = await User.findById(id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    // Không cho phép tự khóa, tự xóa hoặc tự giáng cấp tài khoản quản trị đang thao tác
    const currentAdminId = req.user.id;
    const isNowDeleted = req.body.status === "DELETED";
    const isNowBlocked =
      !isNowDeleted && (req.body.status === "BLOCKED" || req.body.isBanned === true);

    if (String(currentAdminId) === String(user._id)) {
      if (isNowBlocked || isNowDeleted) {
        return res.status(400).json({
          success: false,
          message: "Bạn không thể tự khóa hoặc xóa tài khoản quản trị của chính mình.",
        });
      }
      if (req.body.role === "USER") {
        return res.status(400).json({
          success: false,
          message: "Bạn không thể tự giáng quyền tài khoản quản trị của chính mình.",
        });
      }
    }

    const prevRole = user.role;

    const updatableFields = [
      "name",
      "role",
      "status",
      "isPro",
      "proExpiresAt",
      "title",
      "equippedTitle",
      "birthYear",
      "phone",
      "school",
      "bio",
      "streak",
      "maxStreak",
    ];

    updatableFields.forEach((field) => {
      if (req.body[field] !== undefined) {
        if (field === "streak") {
          user.streak = Math.max(0, parseInt(req.body.streak, 10) || 0);
          user.maxStreak = Math.max(user.maxStreak || 1, user.streak);
        } else if (field === "maxStreak") {
          user.maxStreak = Math.max(
            user.streak || 1,
            parseInt(req.body.maxStreak, 10) || 1
          );
        } else if (field === "phone") {
          const cleanPhone = typeof req.body.phone === "string" ? req.body.phone.trim() : "";
          const norm = cleanPhone ? normalizeVietnamPhone(cleanPhone) : null;
          const nextPhone = norm?.valid ? norm.local : cleanPhone;
          if (nextPhone !== (user.phone || "")) {
            user.phoneVerified = false;
            user.phoneVerifiedAt = null;
          }
          user.phone = nextPhone;
        } else {
          user[field] = req.body[field];
        }
      }
    });

    if (isNowDeleted) {
      const now = new Date();
      user.status = "DELETED";
      user.isBanned = true;
      user.deletedAt = user.deletedAt || now;
      user.scheduledPurgeAt =
        user.scheduledPurgeAt || new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      user.banExpiresAt = null;
      user.banReason =
        String(req.body.reason || "").trim() ||
        user.banReason ||
        "Tài khoản đã bị xóa bởi Quản trị viên.";
      user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
    } else if (isNowBlocked) {
      user.status = "BLOCKED";
      user.isBanned = true;
      if (req.body.reason) {
        user.banReason = req.body.reason;
      }
      user.banExpiresAt = req.body.banExpiresAt
        ? new Date(req.body.banExpiresAt)
        : user.banExpiresAt || null;
      user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
    } else if (req.body.status === "ACTIVE") {
      user.isBanned = false;
      user.banReason = "";
      user.banExpiresAt = null;
      user.deletedAt = null;
      user.scheduledPurgeAt = null;
    }

    const roleChanged = Boolean(req.body.role && req.body.role !== prevRole);
    if (roleChanged && !isNowDeleted && !isNowBlocked) {
      user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
    }

    await user.save();

    invalidateUserStatusCache(user._id);

    if (isNowDeleted) {
      await handleAccountBannedRealtime(user, user.banReason, { isDeleted: true });
      emitSessionRevoked({
        userId: user._id,
        code: "ACCOUNT_DELETED",
        reason: user.banReason,
        newTokenVersion: user.tokenVersion,
        disconnectSockets: true,
      });
    } else if (isNowBlocked) {
      await handleAccountBannedRealtime(user, req.body.reason);
      emitSessionRevoked({
        userId: user._id,
        code: "ACCOUNT_LOCKED",
        reason: user.banReason,
        banExpiresAt: user.banExpiresAt,
        newTokenVersion: user.tokenVersion,
        disconnectSockets: true,
      });
    } else if (roleChanged) {
      emitSessionRevoked({
        userId: user._id,
        code: "SESSION_REVOKED",
        reason: "Vai trò tài khoản của bạn đã được Quản trị viên thay đổi. Vui lòng đăng nhập lại.",
        newTokenVersion: user.tokenVersion,
        disconnectSockets: true,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Cập nhật thông tin người dùng thành công.",
      data: {
        user,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/admin/users/:id/lock
 * Khóa (có thời hạn hoặc vĩnh viễn) hoặc mở khóa tài khoản người dùng kèm thu hồi phiên realtime
 */
const lockUser = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { action = "lock", durationHours = null, reason = "" } = req.body || {};
    const user = await User.findById(id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    if (String(req.user.id) === String(user._id)) {
      return res.status(400).json({
        success: false,
        message: "Bạn không thể tự khóa tài khoản của chính mình.",
      });
    }

    // Khi mở khóa, giữ nguyên tokenVersion đã tăng để JWT cấp trước lúc khóa vẫn bị từ chối.
    if (action === "unlock") {
      user.status = "ACTIVE";
      user.isBanned = false;
      user.banReason = "";
      user.banExpiresAt = null;
      await user.save();
      invalidateUserStatusCache(user._id);

      return res.status(200).json({
        success: true,
        message: "Đã mở khóa tài khoản thành công.",
        data: {
          status: user.status,
          isBanned: user.isBanned,
          banReason: user.banReason,
          banExpiresAt: user.banExpiresAt,
        },
      });
    }

    const parsedHours =
      durationHours !== null && durationHours !== undefined && durationHours !== ""
        ? Number(durationHours)
        : null;
    const banExpiresAt =
      parsedHours && !Number.isNaN(parsedHours) && parsedHours > 0
        ? new Date(Date.now() + parsedHours * 3600 * 1000)
        : null;

    user.status = "BLOCKED";
    user.isBanned = true;
    user.banExpiresAt = banExpiresAt;
    user.banReason =
      String(reason || "").trim() ||
      "Tài khoản của bạn đã bị khóa do vi phạm tiêu chuẩn cộng đồng hoặc theo quyết định của Quản trị viên.";
    user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
    await user.save();

    await handleAccountBannedRealtime(user, user.banReason);
    emitSessionRevoked({
      userId: user._id,
      code: "ACCOUNT_LOCKED",
      reason: user.banReason,
      banExpiresAt: user.banExpiresAt,
      newTokenVersion: user.tokenVersion,
      disconnectSockets: true,
    });

    return res.status(200).json({
      success: true,
      message: banExpiresAt
        ? `Đã khóa tài khoản đến ${banExpiresAt.toLocaleString("vi-VN")}.`
        : "Đã khóa tài khoản vĩnh viễn thành công.",
      data: {
        status: user.status,
        isBanned: user.isBanned,
        banReason: user.banReason,
        banExpiresAt: user.banExpiresAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/admin/users/:id
 * Hỗ trợ:
 * - mode === "soft-delete": Xóa mềm giữ 7 ngày chờ khôi phục trước khi tự xóa vĩnh viễn
 * - mode === "permanent": Xóa vĩnh viễn khỏi cơ sở dữ liệu
 * - Mặc định: Giữ tương thích toggle khóa / mở khóa cũ
 */
const deleteUser = async (req, res, next) => {
  try {
    const { id } = req.params;
    const mode = req.body?.mode || req.query?.mode || "";
    const user = await User.findById(id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    if (String(req.user.id) === String(user._id)) {
      return res.status(400).json({
        success: false,
        message: "Bạn không thể tự thao tác khóa/xóa tài khoản của chính mình.",
      });
    }

    if (mode === "soft-delete") {
      const now = new Date();
      const purgeAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
      user.status = "DELETED";
      user.isBanned = true;
      user.deletedAt = now;
      user.scheduledPurgeAt = purgeAt;
      user.banExpiresAt = null;
      user.banReason =
        String(req.body?.reason || "").trim() ||
        "Tài khoản đã được đưa vào danh sách xóa (có thể khôi phục trong vòng 7 ngày).";
      user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
      await user.save();

      invalidateUserStatusCache(user._id);
      await handleAccountBannedRealtime(user, user.banReason, { isDeleted: true });
      emitSessionRevoked({
        userId: user._id,
        code: "ACCOUNT_DELETED",
        reason: user.banReason,
        newTokenVersion: user.tokenVersion,
        disconnectSockets: true,
      });

      return res.status(200).json({
        success: true,
        message: "Đã xóa mềm tài khoản (lưu trữ khôi phục 7 ngày).",
        data: {
          status: user.status,
          deletedAt: user.deletedAt,
          scheduledPurgeAt: user.scheduledPurgeAt,
        },
      });
    }

    if (mode === "permanent") {
      if (user.role === "ADMIN") {
        const remainingActiveAdmins = await User.countDocuments({
          role: "ADMIN",
          status: { $ne: "DELETED" },
          _id: { $ne: user._id },
        });
        if (remainingActiveAdmins < 1) {
          return res.status(400).json({
            success: false,
            message: "Không thể xóa vĩnh viễn tài khoản Quản trị viên duy nhất còn lại.",
          });
        }
      }

      const permanentReason = "Tài khoản của bạn đã bị xóa vĩnh viễn bởi Quản trị viên.";
      invalidateUserStatusCache(user._id);
      await handleAccountBannedRealtime(user, permanentReason, { isDeleted: true });
      emitSessionRevoked({
        userId: user._id,
        code: "ACCOUNT_DELETED",
        reason: permanentReason,
        disconnectSockets: true,
      });
      await User.deleteOne({ _id: user._id });

      return res.status(200).json({
        success: true,
        message: "Đã xóa vĩnh viễn tài khoản khỏi hệ thống.",
      });
    }

    // Mặc định: giữ tương thích toggle BLOCKED / ACTIVE
    const isLocking = user.status !== "BLOCKED";
    user.status = isLocking ? "BLOCKED" : "ACTIVE";
    user.isBanned = isLocking;
    if (isLocking) {
      const durationHours = Number(req.body?.durationHours) || 0;
      user.banExpiresAt =
        durationHours > 0 ? new Date(Date.now() + durationHours * 3600 * 1000) : null;
      user.banReason =
        req.body?.reason ||
        req.query?.reason ||
        "Tài khoản của bạn đã bị khóa do vi phạm tiêu chuẩn cộng đồng hoặc theo quyết định của Quản trị viên.";
      user.tokenVersion = (Number(user.tokenVersion) || 0) + 1;
    } else {
      user.banReason = "";
      user.banExpiresAt = null;
    }
    await user.save();

    invalidateUserStatusCache(user._id);

    if (isLocking) {
      await handleAccountBannedRealtime(user, user.banReason);
      emitSessionRevoked({
        userId: user._id,
        code: "ACCOUNT_LOCKED",
        reason: user.banReason,
        banExpiresAt: user.banExpiresAt,
        newTokenVersion: user.tokenVersion,
        disconnectSockets: true,
      });
    }

    return res.status(200).json({
      success: true,
      message:
        user.status === "BLOCKED"
          ? "Đã khóa tài khoản thành công."
          : "Đã mở khóa tài khoản thành công.",
      data: {
        status: user.status,
        isBanned: user.isBanned,
        banReason: user.banReason,
        banExpiresAt: user.banExpiresAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/admin/users/:id/restore
 * Khôi phục tài khoản đang trong trạng thái xóa mềm (DELETED -> ACTIVE)
 */
const restoreUser = async (req, res, next) => {
  try {
    const { id } = req.params;
    const user = await User.findById(id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    user.status = "ACTIVE";
    user.isBanned = false;
    user.deletedAt = null;
    user.scheduledPurgeAt = null;
    user.banReason = "";
    user.banExpiresAt = null;
    await user.save();
    invalidateUserStatusCache(user._id);

    return res.status(200).json({
      success: true,
      message: `Đã khôi phục tài khoản ${user.name} thành công.`,
      data: { user },
    });
  } catch (error) {
    next(error);
  }
};

/* ==========================================================================
 * 3. QUẢN LÝ GÓI DỊCH VỤ VIP/PRO (Service Packages)
 * ========================================================================== */

/**
 * GET /api/admin/services
 */
const getServicePackages = async (req, res, next) => {
  try {
    const { search, isActive } = req.query;
    const filter = {};

    if (search && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [
        { name: { $regex: escaped, $options: "i" } },
        { code: { $regex: escaped, $options: "i" } },
      ];
    }

    if (isActive !== undefined && isActive !== "ALL") {
      filter.isActive = isActive === "true" || isActive === true;
    }

    const packages = await ServicePackage.find(filter).sort({ order: 1, createdAt: -1 });

    return res.status(200).json({
      success: true,
      data: {
        packages,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/admin/services
 */
const createServicePackage = async (req, res, next) => {
  try {
    const { name, code, description, amount, days, features, isActive, isPopular, order } =
      req.body;

    if (!name || !code || amount === undefined || days === undefined) {
      return res.status(400).json({
        success: false,
        message: "Vui lòng nhập đầy đủ tên gói, mã gói, giá tiền và thời hạn ngày.",
      });
    }

    const formattedCode = code.trim().toUpperCase();
    const existing = await ServicePackage.findOne({ code: formattedCode });
    if (existing) {
      return res.status(409).json({
        success: false,
        message: "Mã gói dịch vụ này đã tồn tại.",
      });
    }

    const newPackage = await ServicePackage.create({
      name: name.trim(),
      code: formattedCode,
      description: description ? description.trim() : "",
      amount: Number(amount),
      days: Number(days),
      features: Array.isArray(features) ? features : [],
      isActive: isActive !== undefined ? Boolean(isActive) : true,
      isPopular: Boolean(isPopular),
      order: order !== undefined ? Number(order) : 0,
    });

    return res.status(201).json({
      success: true,
      message: "Thêm mới gói dịch vụ thành công.",
      data: {
        package: newPackage,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/admin/services/:id
 */
const updateServicePackage = async (req, res, next) => {
  try {
    const { id } = req.params;
    const pkg = await ServicePackage.findById(id);

    if (!pkg) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy gói dịch vụ.",
      });
    }

    const { name, code, description, amount, days, features, isActive, isPopular, order } =
      req.body;

    if (code && code.trim().toUpperCase() !== pkg.code) {
      const formattedCode = code.trim().toUpperCase();
      const existing = await ServicePackage.findOne({
        code: formattedCode,
        _id: { $ne: id },
      });
      if (existing) {
        return res.status(409).json({
          success: false,
          message: "Mã gói dịch vụ này đã trùng với gói khác.",
        });
      }
      pkg.code = formattedCode;
    }

    if (name !== undefined) pkg.name = name.trim();
    if (description !== undefined) pkg.description = description.trim();
    if (amount !== undefined) pkg.amount = Number(amount);
    if (days !== undefined) pkg.days = Number(days);
    if (features !== undefined) pkg.features = Array.isArray(features) ? features : [];
    if (isActive !== undefined) pkg.isActive = Boolean(isActive);
    if (isPopular !== undefined) pkg.isPopular = Boolean(isPopular);
    if (order !== undefined) pkg.order = Number(order);

    await pkg.save();

    return res.status(200).json({
      success: true,
      message: "Cập nhật gói dịch vụ thành công.",
      data: {
        package: pkg,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/admin/services/:id
 */
const deleteServicePackage = async (req, res, next) => {
  try {
    const { id } = req.params;
    const pkg = await ServicePackage.findById(id);

    if (!pkg) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy gói dịch vụ.",
      });
    }

    await ServicePackage.findByIdAndDelete(id);

    return res.status(200).json({
      success: true,
      message: "Đã xóa gói dịch vụ thành công.",
    });
  } catch (error) {
    next(error);
  }
};

/* ==========================================================================
 * 2.1 QUẢN LÝ PHÒNG HỌC (Admin Rooms Management)
 * GET /api/admin/rooms
 * ========================================================================== */
const getAdminRooms = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const { search, category } = req.query;

    // Điều kiện query: Trả về đúng các phòng có status 'active' và có người tham gia (participants.length > 0)
    const baseActiveFilter = {
      status: "active",
      isActive: true,
      "participants.0": { $exists: true },
    };

    const filter = { ...baseActiveFilter };

    if (search && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const matchedHosts = await User.find({
        $or: [
          { name: { $regex: escaped, $options: "i" } },
          { email: { $regex: escaped, $options: "i" } },
        ],
      }).select("_id");
      const matchedHostIds = matchedHosts.map((h) => h._id);

      filter.$or = [
        { title: { $regex: escaped, $options: "i" } },
        { roomCode: { $regex: `^${escaped}`, $options: "i" } },
        { description: { $regex: escaped, $options: "i" } },
        { hostId: { $in: matchedHostIds } },
      ];
    }

    if (category && category !== "all") {
      filter.category = category.trim().toLowerCase();
    }

    // Thống kê toàn hệ thống đồng bộ vào 3 card:
    // 1. Phòng đang mở (totalActiveRooms)
    // 2. Học viên trong phòng (totalMembersOnline)
    // 3. Phòng công khai (publicRoomsCount)
    const allActiveRooms = await Room.find(baseActiveFilter).select("participants isPrivate");
    const totalActiveRooms = allActiveRooms.length;
    const totalMembersOnline = allActiveRooms.reduce(
      (sum, r) => sum + (Array.isArray(r.participants) ? r.participants.length : 0),
      0
    );
    const publicRoomsCount = allActiveRooms.filter((r) => !r.isPrivate).length;

    const [totalItems, rawRooms] = await Promise.all([
      Room.countDocuments(filter),
      Room.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate("hostId", "name email avatar isPro title equippedTitle")
        .populate("participants.userId", "name email avatar isPro title equippedTitle"),
    ]);

    const totalPages = Math.ceil(totalItems / limit) || 1;

    const paginationMeta = {
      currentPage: page,
      totalPages,
      totalItems,
      limit,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    };

    // Chuẩn hóa danh sách phòng
    const rooms = rawRooms.map((r) => {
      const rObj = r.toObject ? r.toObject() : { ...r };
      rObj.participantCount = Array.isArray(rObj.participants) ? rObj.participants.length : 0;
      return rObj;
    });

    return res.status(200).json({
      success: true,
      data: {
        rooms,
        stats: {
          totalActiveRooms,
          totalMembersOnline,
          publicRoomsCount,
        },
        pagination: paginationMeta,
      },
      pagination: paginationMeta,
    });
  } catch (error) {
    next(error);
  }
};

/* ==========================================================================
 * DELETE /api/admin/rooms/:roomCode
 * Cưỡng chế đóng / giải tán phòng học đang hoạt động (chỉ ADMIN)
 * ========================================================================== */
const forceCloseRoom = async (req, res, next) => {
  try {
    const rawCode = String(req.params.roomCode || "").trim().toUpperCase();
    if (!rawCode) {
      return res.status(400).json({
        success: false,
        message: "Mã phòng học không hợp lệ.",
      });
    }

    let room = await Room.findOne({ roomCode: rawCode });
    if (!room && /^[0-9A-F]{24}$/i.test(rawCode)) {
      room = await Room.findById(req.params.roomCode.trim());
    }

    if (!room) {
      return res.status(404).json({
        success: false,
        message: "Phòng học không tồn tại hoặc đã được đóng trước đó.",
      });
    }

    const normalizedCode = room.roomCode.toUpperCase();
    const io = getIo();
    const actorName = req.user?.name || "Quản trị viên";
    const { destroyAndCleanupRoom } = require("../sockets");

    if (typeof destroyAndCleanupRoom === "function") {
      await destroyAndCleanupRoom(
        normalizedCode,
        io,
        actorName,
        "Phòng học đã bị Quản trị viên cưỡng chế đóng"
      );
    } else {
      await Room.deleteMany({ _id: room._id });
      if (io) {
        io.to(normalizedCode).emit("room_terminated", {
          message: "Phòng học đã bị Quản trị viên cưỡng chế đóng",
          reason: "admin_force_close",
          hostName: actorName,
        });
        io.emit("dashboard:room-deleted", { roomCode: normalizedCode });
        io.emit("room_list_updated", { roomCode: normalizedCode, action: "deleted" });
        io.emit("room:deleted", { roomCode: normalizedCode });
      }
    }

    return res.status(200).json({
      success: true,
      message: `Đã cưỡng chế đóng phòng ${normalizedCode} thành công.`,
      data: { roomCode: normalizedCode },
    });
  } catch (error) {
    next(error);
  }
};

/* ==========================================================================
 * 4. QUẢN LÝ TÀI KHOẢN ADMIN (Admin Team Management)
 * ========================================================================== */

/**
 * GET /api/admin/admins
 * Hỗ trợ phân trang 10 item/trang đồng bộ
 */
const getAdmins = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const filter = { role: "ADMIN" };
    const [totalItems, admins] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .select("-password")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),
    ]);

    const totalPages = Math.ceil(totalItems / limit) || 1;

    const paginationMeta = {
      currentPage: page,
      totalPages,
      totalItems,
      limit,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    };

    return res.status(200).json({
      success: true,
      data: {
        admins,
        pagination: paginationMeta,
      },
      pagination: paginationMeta,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/admin/admins
 */
const createAdmin = async (req, res, next) => {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Vui lòng nhập đầy đủ họ tên, email và mật khẩu khởi tạo.",
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Mật khẩu phải có ít nhất 6 ký tự.",
      });
    }

    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "Email này đã được sử dụng bởi một tài khoản khác.",
      });
    }

    const newAdmin = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      password,
      role: "ADMIN",
      status: "ACTIVE",
      title: "Đại tướng",
      equippedTitle: "Đại tướng",
      isPro: true,
    });

    return res.status(201).json({
      success: true,
      message: "Tạo tài khoản Quản trị viên mới thành công.",
      data: {
        admin: {
          id: newAdmin._id,
          name: newAdmin.name,
          email: newAdmin.email,
          role: newAdmin.role,
          status: newAdmin.status,
          createdAt: newAdmin.createdAt,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/admin/admins/:id/password
 */
const changeAdminPassword = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { newPassword } = req.body;

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Mật khẩu mới phải có tối thiểu 6 ký tự.",
      });
    }

    const adminUser = await User.findOne({ _id: id, role: "ADMIN" }).select("+password");

    if (!adminUser) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy tài khoản quản trị viên.",
      });
    }

    adminUser.password = newPassword;
    adminUser.hasPassword = true;
    adminUser.tokenVersion = (Number(adminUser.tokenVersion) || 0) + 1;
    await adminUser.save();
    invalidateUserStatusCache(adminUser._id);
    emitSessionRevoked({
      userId: adminUser._id,
      code: "SESSION_REVOKED",
      reason: "Mật khẩu tài khoản quản trị vừa được cập nhật. Vui lòng đăng nhập lại.",
      newTokenVersion: adminUser.tokenVersion,
      disconnectSockets: true,
    });

    return res.status(200).json({
      success: true,
      message: `Đã đổi mật khẩu cho quản trị viên ${adminUser.name} thành công.`,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/admin/gift-cards
 * Quản trị viên tặng lượt mở thẻ hoặc tặng thẻ bài cho người dùng
 */
const giftCards = async (req, res, next) => {
  try {
    const { userId, draws, cardId, count, fullSet } = req.body;

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "Thiếu userId của người nhận.",
      });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    if (!Array.isArray(user.cardInventory)) {
      user.cardInventory = [];
    }

    const summaryMsg = [];

    // 1. Tặng lượt mở thẻ (cardDraws)
    if (draws !== undefined && draws !== null && !isNaN(draws) && Number(draws) > 0) {
      const addedDraws = Number(draws);
      user.cardDraws = (user.cardDraws || 0) + addedDraws;
      summaryMsg.push(`+${addedDraws} lượt mở thẻ`);
    }

    // 2. Tặng trọn bộ 7 lá bài (mỗi lá +count hoặc +1)
    if (fullSet) {
      const addCount = Number(count) > 0 ? Number(count) : 1;
      for (let id = 1; id <= 7; id++) {
        const item = user.cardInventory.find((c) => Number(c.cardId) === id);
        if (item) {
          item.count = (Number(item.count) || 0) + addCount;
        } else {
          user.cardInventory.push({ cardId: id, count: addCount });
        }
      }
      summaryMsg.push(`+${addCount} trọn bộ 7 lá bài (1-7)`);
    } else if (cardId && Number(cardId) >= 1 && Number(cardId) <= 7) {
      // 3. Tặng 1 lá cụ thể
      const targetId = Number(cardId);
      const addCount = Number(count) > 0 ? Number(count) : 1;
      const item = user.cardInventory.find((c) => Number(c.cardId) === targetId);
      if (item) {
        item.count = (Number(item.count) || 0) + addCount;
      } else {
        user.cardInventory.push({ cardId: targetId, count: addCount });
      }
      summaryMsg.push(`+${addCount} lá bài #${targetId}`);
    }

    user.cardInventory.sort((a, b) => Number(a.cardId) - Number(b.cardId));
    user.markModified("cardInventory");
    await user.save();

    const finalMsg = summaryMsg.length > 0 ? summaryMsg.join(", ") : "Cập nhật thành công";

    // Gửi thông báo đến user
    const { createAndSendNotification } = require("../services/notification.service");
    await createAndSendNotification({
      recipientId: user._id,
      type: "CARD_REWARD",
      title: "Quà Tặng Thẻ Bài Từ Quản Trị Viên",
      message: `Bạn đã nhận được quà tặng từ Admin: ${finalMsg}! Mở ngay để trải nghiệm.`,
      link: "/dashboard?openCardModal=true",
    });

    const { getIo } = require("../config/socketInstance");
    const io = getIo();
    if (io) {
      io.to(`user:${user._id}`).emit("card:updated", {
        cardDraws: user.cardDraws,
        cardInventory: user.cardInventory,
      });
      io.to(`user:${user._id}`).emit("card:reward-available", {
        cardDraws: user.cardDraws,
        message: "Bạn có thể nhận card!",
      });
    }

    return res.status(200).json({
      success: true,
      message: `Đã tặng quà cho ${user.name}: ${finalMsg}`,
      data: {
        userId: user._id,
        cardDraws: user.cardDraws,
        cardInventory: user.cardInventory,
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getDashboardStats,
  getRevenueAnalytics,
  getTransactions,
  getUsers,
  updateUser,
  lockUser,
  deleteUser,
  restoreUser,
  getServicePackages,
  createServicePackage,
  updateServicePackage,
  deleteServicePackage,
  getAdmins,
  createAdmin,
  changeAdminPassword,
  getAdminRooms,
  forceCloseRoom,
  giftCards,
};
