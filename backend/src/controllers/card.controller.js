const User = require("../models/User");
const { createAndSendNotification } = require("../services/notification.service");
const { getIo } = require("../config/socketInstance");
const { SCHOLAR_CARDS_MAP } = require("../constants/cardsData");
const { invalidateUserStatusCache } = require("../middlewares/authMiddleware");

/**
 * GET /api/cards/my-cards & GET /api/cards/inventory
 * Lấy thông tin lượt mở thẻ và kho thẻ bài của người dùng hiện tại
 */
exports.getMyCards = async (req, res, next) => {
  try {
    const userId = req.user?._id || req.user?.id || req.user?.userId;
    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Chưa xác thực người dùng. Vui lòng đăng nhập lại.",
      });
    }

    const user = await User.findById(userId).select(
      "cardDraws dailyStudyMinutes lastCardRewardDate cardInventory isPro proExpiresAt"
    );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    const cardData = {
      cardDraws: user.cardDraws || 0,
      dailyStudyMinutes: user.dailyStudyMinutes || 0,
      lastCardRewardDate: user.lastCardRewardDate || null,
      cardInventory: user.cardInventory || [],
      isPro: user.isPro || false,
      isVip: user.isPro || false,
      proExpiresAt: user.proExpiresAt || null,
      vipExpiresAt: user.proExpiresAt || null,
    };

    res.json({
      success: true,
      ...cardData,
      data: cardData,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/cards/draw
 * Mở 1 lá bài ngẫu nhiên từ 1 đến 7
 * Bảo vệ chống Race Condition bằng truy vấn nguyên tử (Atomic findOneAndUpdate)
 */
exports.drawCard = async (req, res, next) => {
  try {
    const userId = req.user?._id || req.user?.id || req.user?.userId;
    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Chưa xác thực người dùng. Vui lòng đăng nhập lại.",
      });
    }

    // Atomic update: Chỉ trừ lượt khi cardDraws > 0 (chống spam request đồng thời)
    const user = await User.findOneAndUpdate(
      { _id: userId, cardDraws: { $gt: 0 } },
      { $inc: { cardDraws: -1 } },
      { new: true }
    );

    if (!user) {
      const existingUser = await User.findById(userId);
      if (!existingUser) {
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy người dùng.",
        });
      }
      return res.status(400).json({
        success: false,
        message: "Bạn đã hết lượt mở thẻ bài. Hãy tích lũy 3 giờ học trong ngày để nhận thêm lượt mở!",
      });
    }

    // Thuật toán Random phân phối đều lá bài từ 1 đến 7
    const drawnCardId = Math.floor(Math.random() * 7) + 1;

    // Cập nhật kho thẻ bài (cardInventory) hoàn toàn nguyên tử trên MongoDB (không gọi user.save() tránh Lost Update race condition)
    let updatedUser = await User.findOneAndUpdate(
      { _id: userId, "cardInventory.cardId": drawnCardId },
      { $inc: { "cardInventory.$.count": 1 } },
      { new: true }
    );

    if (!updatedUser) {
      updatedUser = await User.findOneAndUpdate(
        { _id: userId, "cardInventory.cardId": { $ne: drawnCardId } },
        { $push: { cardInventory: { cardId: drawnCardId, count: 1 } } },
        { new: true }
      );
      if (!updatedUser) {
        updatedUser = await User.findOneAndUpdate(
          { _id: userId, "cardInventory.cardId": drawnCardId },
          { $inc: { "cardInventory.$.count": 1 } },
          { new: true }
        );
      }
    }

    const currentInventory = (updatedUser?.cardInventory || []).sort(
      (a, b) => Number(a.cardId) - Number(b.cardId)
    );
    const finalDraws = typeof updatedUser?.cardDraws === "number" ? updatedUser.cardDraws : user.cardDraws;

    // Phát socket realtime cập nhật kho thẻ và số lượt mở
    const io = getIo();
    if (io) {
      io.to(`user:${userId}`).emit("card:updated", {
        cardDraws: finalDraws,
        cardInventory: currentInventory,
        lastDrawnCardId: drawnCardId,
      });
      io.to(`user:${userId}`).emit("user:updated", {
        cardDraws: finalDraws,
        cardInventory: currentInventory,
      });
    }

    const cardInfo = SCHOLAR_CARDS_MAP[drawnCardId] || null;

    const responsePayload = {
      cardId: drawnCardId,
      card: cardInfo,
      cardDraws: finalDraws,
      cardInventory: currentInventory,
    };

    res.json({
      success: true,
      ...responsePayload,
      data: responsePayload,
      message: cardInfo
        ? `Chúc mừng bạn đã nhận được lá bài ${cardInfo.name}! [${cardInfo.rarity}]`
        : `Chúc mừng bạn đã nhận được Thẻ Bài Học Giả #${drawnCardId}!`,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/cards/exchange-vip
 * Đổi trọn bộ 7 lá bài (từ 1 đến 7) lấy 1 tháng (30 ngày) VIP
 * Bảo vệ chống Race Condition bằng Optimistic Concurrency Control (__v)
 */
exports.exchangeVip = async (req, res, next) => {
  try {
    const userId = req.user?._id || req.user?.id || req.user?.userId;
    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Chưa xác thực người dùng.",
      });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    const inventory = Array.isArray(user.cardInventory) ? user.cardInventory : [];
    const missingCards = [];

    // Kiểm tra tính đủ 7 lá khác nhau từ 1 đến 7 với count >= 1
    for (let id = 1; id <= 7; id++) {
      const item = inventory.find((c) => Number(c.cardId) === id);
      if (!item || (Number(item.count) || 0) < 1) {
        missingCards.push(id);
      }
    }

    if (missingCards.length > 0) {
      return res.status(400).json({
        success: false,
        message: `Bạn chưa sở hữu đủ cả 7 lá bài khác nhau. Đang thiếu lá: ${missingCards.map((c) => `#${c}`).join(", ")}.`,
        missingCards,
      });
    }

    // Trừ nguyên tử đúng 1 đơn vị của từng lá từ 1..7 bằng arrayFilters để không ghi đè card vừa rút từ /draw
    const cardMatchConditions = [1, 2, 3, 4, 5, 6, 7].map((id) => ({
      cardInventory: { $elemMatch: { cardId: id, count: { $gte: 1 } } },
    }));

    const consumedUser = await User.findOneAndUpdate(
      {
        _id: userId,
        $and: cardMatchConditions,
      },
      {
        $inc: {
          "cardInventory.$[c].count": -1,
          proMonths: 1,
        },
      },
      {
        new: true,
        arrayFilters: [{ "c.cardId": { $in: [1, 2, 3, 4, 5, 6, 7] } }],
      }
    );

    if (!consumedUser) {
      return res.status(409).json({
        success: false,
        message: "Yêu cầu đổi VIP đang được xử lý đồng thời hoặc không đủ thẻ bài. Vui lòng thử lại sau.",
      });
    }

    // Gia hạn nguyên tử proExpiresAt bằng pipeline để tránh lost-update khi VNPay IPN chạy song song
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    const updatedUser = await User.findOneAndUpdate(
      { _id: userId },
      [
        {
          $set: {
            isPro: true,
            proExpiresAt: {
              $add: [
                {
                  $cond: [
                    { $gt: ["$proExpiresAt", "$$NOW"] },
                    "$proExpiresAt",
                    "$$NOW",
                  ],
                },
                thirtyDaysMs,
              ],
            },
          },
        },
      ],
      { new: true }
    );
    invalidateUserStatusCache(userId);

    // Tạo thông báo hệ thống và gửi realtime
    await createAndSendNotification({
      recipientId: updatedUser._id,
      type: "CARD_REWARD",
      title: "Đổi VIP Thành Công!",
      message: "Chúc mừng! Bạn đã đổi trọn bộ 7 Thẻ Bài Học Giả lấy 30 ngày VIP thành công.",
      link: "/profile",
    });

    const io = getIo();
    const vipUpdatePayload = {
      cardDraws: updatedUser.cardDraws,
      cardInventory: updatedUser.cardInventory,
      isPro: updatedUser.isPro,
      isVip: updatedUser.isPro,
      proExpiresAt: updatedUser.proExpiresAt,
      vipExpiresAt: updatedUser.proExpiresAt,
    };

    if (io) {
      io.to(`user:${updatedUser._id}`).emit("card:updated", vipUpdatePayload);
      io.to(`user:${updatedUser._id}`).emit("user:pro-updated", {
        isPro: updatedUser.isPro,
        isVip: updatedUser.isPro,
        proExpiresAt: updatedUser.proExpiresAt,
        vipExpiresAt: updatedUser.proExpiresAt,
      });
      io.to(`user:${updatedUser._id}`).emit("user:updated", vipUpdatePayload);
    }

    res.json({
      success: true,
      message: "Chúc mừng! Bạn đã đổi thành công 7 lá bài lấy 1 tháng VIP.",
      ...vipUpdatePayload,
      data: vipUpdatePayload,
    });
  } catch (error) {
    next(error);
  }
};
