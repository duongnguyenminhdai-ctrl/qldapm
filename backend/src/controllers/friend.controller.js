const mongoose = require("mongoose");
const User = require("../models/User");
const Notification = require("../models/Notification");
const { getIo } = require("../config/socketInstance");

const isActiveUser = (u) =>
  Boolean(
    u &&
      u.status !== "BLOCKED" &&
      u.status !== "DELETED" &&
      !u.isBanned &&
      !u.deletedAt
  );

const formatPublicFriend = (u) => ({
  _id: u._id,
  id: u._id,
  name: u.name,
  avatar: u.avatar || "",
  isOnline: Boolean(u.isOnline),
  lastSeen: u.lastSeen || null,
});

/**
 * POST /api/friends/request
 * Gửi lời mời kết bạn theo email hoặc userId/recipientId
 */
exports.sendFriendRequest = async (req, res, next) => {
  try {
    const { email, recipientId, userId, targetUserId } = req.body;
    const currentUserId = req.user.id;

    const targetId = recipientId || userId || targetUserId;
    let recipient = null;

    if (targetId) {
      if (!mongoose.Types.ObjectId.isValid(targetId)) {
        return res.status(400).json({
          success: false,
          message: "Mã người dùng không hợp lệ.",
        });
      }
      recipient = await User.findById(targetId);
      if (!isActiveUser(recipient)) {
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy người dùng này.",
        });
      }
    } else if (email && email.trim()) {
      const normalizedEmail = email.trim().toLowerCase();
      recipient = await User.findOne({ email: normalizedEmail });
      if (!isActiveUser(recipient)) {
        return res.status(404).json({
          success: false,
          message: "Không tìm thấy người dùng với email này.",
        });
      }
    } else {
      return res.status(400).json({
        success: false,
        message: "Vui lòng cung cấp mã người dùng hoặc địa chỉ email.",
      });
    }

    if (String(recipient._id) === String(currentUserId)) {
      return res.status(400).json({
        success: false,
        message: "Không thể tự kết bạn với chính mình.",
      });
    }

    // Kiểm tra đã là bạn bè chưa
    const currentUser = await User.findById(currentUserId);
    if (currentUser.friends && currentUser.friends.some((fId) => String(fId) === String(recipient._id))) {
      return res.status(400).json({
        success: false,
        message: "Hai bạn đã là bạn bè rồi.",
      });
    }

    // Kiểm tra recipient đã nhận lời mời chưa
    const alreadyRequested = recipient.friendRequests && recipient.friendRequests.some(
      (reqItem) => String(reqItem.from) === String(currentUserId)
    );
    if (alreadyRequested) {
      return res.status(400).json({
        success: false,
        message: "Bạn đã gửi lời mời kết bạn trước đó rồi. Đang chờ phản hồi.",
      });
    }

    // Nếu người kia đã gửi lời mời cho mình thì tự động accept
    const incomingRequest = currentUser.friendRequests && currentUser.friendRequests.find(
      (reqItem) => String(reqItem.from) === String(recipient._id)
    );
    if (incomingRequest) {
      await User.updateOne(
        { _id: currentUserId },
        {
          $pull: { friendRequests: { from: recipient._id } },
          $addToSet: { friends: recipient._id },
        }
      );

      await User.updateOne(
        { _id: recipient._id },
        {
          $pull: { friendRequests: { from: currentUserId } },
          $addToSet: { friends: currentUserId },
        }
      );

      // Thông báo qua Socket: chỉ phát 1 lần tới recipient và cập nhật friend_status cho currentUser
      const io = getIo();
      if (io) {
        const friendDataForRecipient = formatPublicFriend(currentUser);

        let notifDoc = null;
        try {
          notifDoc = await Notification.create({
            recipient: recipient._id,
            sender: currentUserId,
            type: "FRIEND_ACCEPTED",
            title: "Lời mời kết bạn được chấp nhận",
            message: `${currentUser.name || "Một học viên"} đã chấp nhận lời mời kết bạn của bạn!`,
          });
        } catch (_) {}

        const notifId = notifDoc?._id ? String(notifDoc._id) : `facc_${currentUser._id}_${Date.now()}`;
        const acceptPayload = {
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

        io.to(`user:${recipient._id}`).emit("friend:accepted", {
          friend: friendDataForRecipient,
          friendId: currentUser._id,
        });
        io.to(`user:${recipient._id}`).emit("notification:new", acceptPayload);

        // Chỉ cập nhật trạng thái bạn bè cho currentUser, không bắn notification spam
        io.to(`user:${currentUserId}`).emit("friend_status_updated", {
          friendId: recipient._id,
          isFriend: true,
        });
      }

      return res.status(200).json({
        success: true,
        message: "Người này đã gửi lời mời cho bạn trước đó. Hai bạn đã trở thành bạn bè!",
        data: { autoAccepted: true },
      });
    }

    // Thêm lời mời nguyên tử vào danh sách recipient để chống duplicate request khi bấm nhanh
    const pushRes = await User.updateOne(
      { _id: recipient._id, "friendRequests.from": { $ne: currentUserId } },
      {
        $push: {
          friendRequests: {
            from: currentUserId,
            createdAt: new Date(),
          },
        },
      }
    );
    if (!pushRes.modifiedCount) {
      return res.status(400).json({
        success: false,
        message: "Bạn đã gửi lời mời kết bạn trước đó rồi. Đang chờ phản hồi.",
      });
    }

    // Tạo notification trong MongoDB
    let notifDoc = null;
    try {
      notifDoc = await Notification.create({
        recipient: recipient._id,
        sender: currentUserId,
        type: "FRIEND_REQUEST",
        title: "Lời mời kết bạn mới",
        message: `${currentUser.name || "Một học viên"} đã gửi lời mời kết bạn cho bạn.`,
      });
    } catch (_) {}

    // Bắn realtime socket event tới recipient
    const io = getIo();
    if (io) {
      const notifId = notifDoc?._id
        ? String(notifDoc._id)
        : `rn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const payload = {
        _id: notifId,
        id: notifId,
        dedupKey: `FRIEND_REQUEST_${currentUser._id}`,
        type: "FRIEND_REQUEST",
        senderId: String(currentUser._id),
        senderName: currentUser.name || "Một học viên",
        senderAvatar: currentUser.avatar || "",
        title: "Lời mời kết bạn mới",
        message: `${currentUser.name || "Một học viên"} đã gửi lời mời kết bạn cho bạn.`,
        status: "pending",
        createdAt: new Date().toISOString(),
        from: {
          _id: currentUser._id,
          name: currentUser.name,
          avatar: currentUser.avatar || "",
        },
      };
      // Chỉ phát 1 sự kiện lời mời kết bạn và 1 sự kiện thông báo tới đúng user nhận
      io.to(`user:${recipient._id}`).emit("receive_friend_request", payload);
      io.to(`user:${recipient._id}`).emit("friend:request-received", payload);
      io.to(`user:${recipient._id}`).emit("notification:new", payload);
    }

    return res.status(200).json({
      success: true,
      message: `Đã gửi lời mời kết bạn tới ${recipient.name || "người dùng"}!`,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/friends/requests
 * Lấy danh sách lời mời kết bạn đang chờ (để hiển thị Notification Bell)
 */
exports.getFriendRequests = async (req, res, next) => {
  try {
    const currentUserId = req.user.id;

    const user = await User.findById(currentUserId).populate({
      path: "friendRequests.from",
      select: "_id name avatar isOnline lastSeen status isBanned deletedAt",
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    // Lọc bỏ request từ tài khoản bị khóa / xóa mềm và lược bỏ PII không cần thiết
    const validRequests = (user.friendRequests || [])
      .filter((reqItem) => isActiveUser(reqItem.from))
      .map((reqItem) => ({
        _id: reqItem._id,
        createdAt: reqItem.createdAt,
        from: formatPublicFriend(reqItem.from),
      }));

    return res.status(200).json({
      success: true,
      data: {
        requests: validRequests,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/friends/accept
 * Chấp nhận kết bạn
 */
exports.acceptFriendRequest = async (req, res, next) => {
  try {
    const fromUserId = req.body?.fromUserId || req.body?.senderId;
    const currentUserId = req.user.id;

    if (!fromUserId || !mongoose.Types.ObjectId.isValid(fromUserId)) {
      return res.status(400).json({
        success: false,
        message: fromUserId ? "ID người gửi lời mời không hợp lệ." : "Thiếu ID người gửi lời mời.",
      });
    }

    const currentUser = await User.findById(currentUserId);
    const fromUser = await User.findById(fromUserId);

    if (!currentUser || !isActiveUser(fromUser)) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng hoặc lời mời kết bạn.",
      });
    }

    // 1. Kiểm tra xem đã là bạn bè chưa để tránh duplicate (chỉ trả về khi thực sự đã là bạn bè)
    const isAlreadyFriend =
      currentUser.friends &&
      currentUser.friends.some((f) => String(f) === String(fromUserId));

    if (isAlreadyFriend) {
      // Dọn sạch lời mời nếu còn sót lại
      await User.updateOne(
        { _id: currentUserId },
        { $pull: { friendRequests: { from: fromUserId } } }
      );
      return res.status(200).json({
        success: true,
        message: `Hai bạn đã là bạn bè với ${fromUser.name}!`,
        data: {
          friend: formatPublicFriend(fromUser),
        },
      });
    }

    // 2. Bắt buộc phải có lời mời PENDING thực sự từ fromUserId -> currentUserId (chặn IDOR lộ PII)
    const hasRequest =
      currentUser.friendRequests &&
      currentUser.friendRequests.some(
        (r) => String(r.from?._id || r.from) === String(fromUserId)
      );

    if (!hasRequest) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy lời mời kết bạn đang chờ từ người dùng này.",
      });
    }

    // 3. Cập nhật nguyên tử bằng MongoDB $pull và $addToSet để loại bỏ VersionError & chống double-click
    const pullRes = await User.updateOne(
      { _id: currentUserId, "friendRequests.from": fromUserId },
      {
        $pull: { friendRequests: { from: fromUserId } },
        $addToSet: { friends: fromUserId },
      }
    );

    if (!pullRes.modifiedCount) {
      return res.status(404).json({
        success: false,
        message: "Lời mời kết bạn không tồn tại hoặc đã được xử lý trước đó.",
      });
    }

    await User.updateOne(
      { _id: fromUserId },
      {
        $pull: { friendRequests: { from: currentUserId } },
        $addToSet: { friends: currentUserId },
      }
    );

    // Lưu notification vào DB cho User A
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

    // Bắn realtime socket event: CHỈ 1 lần duy nhất cho người nhận, không phát lại notification cho chính mình
    const io = getIo();
    if (io) {
      const friendDataForA = formatPublicFriend(currentUser);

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
      const payloadForA = {
        friend: friendDataForA,
        friendId: String(currentUser._id),
        isFriend: true,
      };
      io.to(`user:${fromUserId}`).emit("friend:accepted", payloadForA);
      io.to(`user:${fromUserId}`).emit("friend_accepted", payloadForA);
      io.to(`user:${fromUserId}`).emit("friend_status_updated", payloadForA);
      io.to(`user:${fromUserId}`).emit("friend:status-updated", payloadForA);

      // 2. Gửi thông báo cho User A (1 lần duy nhất)
      io.to(`user:${fromUserId}`).emit("notification:new", acceptNotifForA);

      // 3. Cập nhật trạng thái bạn bè cho các tab/thiết bị của User B (không gửi notification toast cho người vừa bấm)
      const friendDataForB = formatPublicFriend(fromUser);
      const payloadForB = {
        friend: friendDataForB,
        friendId: String(fromUser._id),
        isFriend: true,
        silent: true,
      };
      io.to(`user:${currentUserId}`).emit("friend_status_updated", payloadForB);
      io.to(`user:${currentUserId}`).emit("friend:status-updated", payloadForB);
      io.to(`user:${currentUserId}`).emit("friend:accepted", payloadForB);
    }

    return res.status(200).json({
      success: true,
      message: `Đã trở thành bạn bè với ${fromUser.name}!`,
      data: {
        friend: formatPublicFriend(fromUser),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/friends/reject
 * Từ chối lời mời kết bạn
 */
exports.rejectFriendRequest = async (req, res, next) => {
  try {
    const fromUserId = req.body?.fromUserId || req.body?.senderId;
    const currentUserId = req.user.id;

    if (!fromUserId || !mongoose.Types.ObjectId.isValid(fromUserId)) {
      return res.status(400).json({
        success: false,
        message: fromUserId ? "ID người gửi lời mời không hợp lệ." : "Thiếu ID người gửi lời mời.",
      });
    }

    const currentUser = await User.findById(currentUserId);
    if (!currentUser) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    await User.updateOne(
      { _id: currentUserId },
      { $pull: { friendRequests: { from: fromUserId } } }
    );

    return res.status(200).json({
      success: true,
      message: "Đã từ chối lời mời kết bạn.",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/friends/list
 * Lấy danh sách bạn bè kèm trạng thái isOnline và lastSeen
 */
exports.getFriendsList = async (req, res, next) => {
  try {
    const currentUserId = req.user.id;

    const user = await User.findById(currentUserId).populate({
      path: "friends",
      select: "_id name avatar isOnline lastSeen status isBanned deletedAt",
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    const activeFriends = (user.friends || [])
      .filter((f) => isActiveUser(f))
      .map((f) => formatPublicFriend(f));

    return res.status(200).json({
      success: true,
      data: {
        friends: activeFriends,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/friends/unfriend
 * DELETE /api/friends/:friendId
 * Hủy kết bạn giữa 2 user và đồng bộ realtime qua socket
 */
exports.unfriend = async (req, res, next) => {
  try {
    const friendId = req.body?.friendId || req.body?.targetUserId || req.params?.friendId;
    const currentUserId = req.user.id;

    if (!friendId || !mongoose.Types.ObjectId.isValid(friendId)) {
      return res.status(400).json({
        success: false,
        message: friendId ? "ID người bạn không hợp lệ." : "Thiếu ID người bạn cần hủy kết bạn.",
      });
    }

    if (String(friendId) === String(currentUserId)) {
      return res.status(400).json({
        success: false,
        message: "Không thể thực hiện thao tác với chính mình.",
      });
    }

    const currentUser = await User.findById(currentUserId).select("friends");
    if (!currentUser) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    // Bắt buộc kiểm tra quan hệ bạn bè thực sự trước khi sửa DB, bắn socket hoặc trả về tên người dùng
    const isCurrentlyFriend =
      Array.isArray(currentUser.friends) &&
      currentUser.friends.some((f) => String(f) === String(friendId));
    if (!isCurrentlyFriend) {
      return res.status(404).json({
        success: false,
        message: "Người dùng này không nằm trong danh sách bạn bè của bạn.",
      });
    }

    const pullSelf = await User.updateOne(
      { _id: currentUserId, friends: friendId },
      { $pull: { friends: friendId } }
    );
    if (!pullSelf.modifiedCount) {
      return res.status(404).json({
        success: false,
        message: "Người dùng này không nằm trong danh sách bạn bè của bạn.",
      });
    }

    const friendUser = await User.findById(friendId).select("name status isBanned deletedAt");

    await User.updateOne(
      { _id: friendId },
      { $pull: { friends: currentUserId } }
    );

    // Bắn realtime socket events tới cả 2 phía để cập nhật UI ngay lập tức
    const io = getIo();
    if (io) {
      const payloadToFriend = {
        friendId: currentUserId,
        userId: friendId,
        isFriend: false,
      };
      const payloadToCurrent = {
        friendId: String(friendId),
        userId: currentUserId,
        isFriend: false,
      };

      // Gửi cho friendUser
      io.to(`user:${friendId}`).emit("friend_removed", payloadToFriend);
      io.to(`user:${friendId}`).emit("friend:removed", payloadToFriend);
      io.to(`user:${friendId}`).emit("friend_status_updated", payloadToFriend);
      io.to(`user:${friendId}`).emit("friend:status-updated", payloadToFriend);

      // Gửi cho currentUser
      io.to(`user:${currentUserId}`).emit("friend_removed", payloadToCurrent);
      io.to(`user:${currentUserId}`).emit("friend:removed", payloadToCurrent);
      io.to(`user:${currentUserId}`).emit("friend_status_updated", payloadToCurrent);
      io.to(`user:${currentUserId}`).emit("friend:status-updated", payloadToCurrent);
    }

    const displayName = isActiveUser(friendUser) && friendUser?.name ? friendUser.name : "người dùng";

    return res.status(200).json({
      success: true,
      message: `Đã hủy kết bạn với ${displayName}.`,
      data: {
        friendId,
        isFriend: false,
      },
    });
  } catch (error) {
    next(error);
  }
};

