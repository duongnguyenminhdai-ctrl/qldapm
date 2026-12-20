const mongoose = require("mongoose");
const Conversation = require("../models/Conversation");
const Message = require("../models/Message");
const User = require("../models/User");
const Notification = require("../models/Notification");
const { getIo } = require("../config/socketInstance");
const { createAndSendNotification } = require("../services/notification.service");
const { fixUtf8FileName } = require("../utils/fileEncoding");
const { extractSafeCloudinaryPublicId } = require("../utils/roomCleanup");

const PARTICIPANT_PUBLIC_SELECT = "_id name avatar isOnline lastSeen";
const SENDER_PUBLIC_SELECT = "_id name avatar";

const isUserActiveAccount = (user) =>
  Boolean(
    user &&
      user.status !== "DELETED" &&
      user.status !== "BLOCKED" &&
      !user.isBanned &&
      !user.deletedAt
  );

/**
 * GET /api/messages/conversations
 * Lấy danh sách hội thoại của user
 */
exports.getConversations = async (req, res, next) => {
  try {
    const currentUserId = String(req.user.id || req.user._id);

    const conversations = await Conversation.find({
      participants: currentUserId,
    })
      .populate("participants", PARTICIPANT_PUBLIC_SELECT)
      .populate("lastMessage.sender", SENDER_PUBLIC_SELECT)
      .sort({ updatedAt: -1 });

    // Khử trùng lặp (Deduplicate) các đoạn chat 1-1 và ẩn đoạn chat đã bị user xóa (Messenger logic)
    const seenPartners = new Set();
    const uniqueConversations = [];

    for (const conv of conversations) {
      // Messenger logic: Nếu currentUserId đã xóa đoạn chat này, chỉ hiển thị lại khi có tin nhắn mới sau thời điểm xóa
      const userClearEntry = conv.clearedBy?.find(
        (c) => String(c.userId) === currentUserId
      );
      if (userClearEntry?.clearedAt) {
        const clearedTime = new Date(userClearEntry.clearedAt).getTime();
        const lastMsgTime = conv.lastMessage?.createdAt
          ? new Date(conv.lastMessage.createdAt).getTime()
          : 0;
        // Nếu không có tin nhắn mới nào sau thời điểm xóa -> Ẩn đoạn chat này khỏi danh sách của currentUserId
        if (lastMsgTime <= clearedTime) {
          continue;
        }
      }

      if (conv.isGroup) {
        uniqueConversations.push(conv);
      } else {
        const partner = conv.participants?.find(
          (p) => String(p._id || p.id) !== currentUserId
        );
        const partnerId = partner ? String(partner._id || partner.id) : null;
        if (!partnerId) {
          uniqueConversations.push(conv);
        } else if (!seenPartners.has(partnerId)) {
          seenPartners.add(partnerId);
          uniqueConversations.push(conv);
        }
      }
    }

    return res.status(200).json({
      success: true,
      data: {
        conversations: uniqueConversations,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/messages/create-group
 * Tạo nhóm chat mới với danh sách friend IDs được chọn
 */
exports.createGroup = async (req, res, next) => {
  try {
    const currentUserId = String(req.user.id || req.user._id);
    const { name, participantIds } = req.body;

    if (!participantIds || !Array.isArray(participantIds) || participantIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Vui lòng chọn ít nhất 1 bạn bè vào nhóm.",
      });
    }

    const requestedIds = Array.from(
      new Set(
        participantIds
          .map((id) => String(id || "").trim())
          .filter((id) => id && id !== currentUserId)
      )
    );

    if (requestedIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Vui lòng chọn ít nhất 1 bạn bè khác để tạo nhóm.",
      });
    }

    if (requestedIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
      return res.status(400).json({
        success: false,
        message: "Danh sách thành viên chứa ID không hợp lệ.",
      });
    }

    // BẢO MẬT: Bắt buộc mọi thành viên được thêm vào nhóm đều đang hoạt động và là bạn bè hai chiều
    const [currentUserDoc, targetUsers] = await Promise.all([
      User.findById(currentUserId).select("friends").lean(),
      User.find({ _id: { $in: requestedIds } })
        .select("_id friends status isBanned deletedAt")
        .lean(),
    ]);

    const currentFriendSet = new Set((currentUserDoc?.friends || []).map((f) => String(f)));
    if (targetUsers.length !== requestedIds.length) {
      return res.status(403).json({
        success: false,
        message: "Bạn chỉ có thể thêm bạn bè đang hoạt động vào nhóm chat.",
      });
    }

    for (const target of targetUsers) {
      const targetIdStr = String(target._id);
      const isMutualFriend =
        currentFriendSet.has(targetIdStr) &&
        Array.isArray(target.friends) &&
        target.friends.some((f) => String(f) === currentUserId);
      if (!isUserActiveAccount(target) || !isMutualFriend) {
        return res.status(403).json({
          success: false,
          message: "Bạn chỉ có thể thêm bạn bè đang hoạt động vào nhóm chat.",
        });
      }
    }

    const allParticipants = [currentUserId, ...requestedIds];

    const groupName = name && name.trim() ? name.trim() : "Nhóm học tập";

    const conversation = await Conversation.create({
      isGroup: true,
      name: groupName,
      participants: allParticipants,
      lastMessage: {
        text: `Đã tạo nhóm "${groupName}"`,
        sender: currentUserId,
        createdAt: new Date(),
      },
    });

    const populated = await Conversation.findById(conversation._id)
      .populate("participants", PARTICIPANT_PUBLIC_SELECT)
      .populate("lastMessage.sender", SENDER_PUBLIC_SELECT);

    const io = getIo();
    if (io) {
      allParticipants.forEach((pId) => {
        io.to(`user:${pId}`).emit("chat:conversation-created", populated);
        io.to(`user:${pId}`).emit("conversation:new", populated);
      });
    }

    return res.status(201).json({
      success: true,
      data: {
        conversation: populated,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/messages/direct
 * Lấy hoặc tạo cuộc hội thoại 1-1 với bạn bè
 */
exports.getOrCreateDirectConversation = async (req, res, next) => {
  try {
    const currentUserId = String(req.user.id || req.user._id);
    const { friendId } = req.body;

    if (!friendId || !mongoose.Types.ObjectId.isValid(friendId) || String(friendId) === currentUserId) {
      return res.status(400).json({
        success: false,
        message: "ID bạn bè không hợp lệ.",
      });
    }

    const targetIdStr = String(friendId);
    const [currentUserDoc, targetUserDoc] = await Promise.all([
      User.findById(currentUserId).select("friends").lean(),
      User.findById(targetIdStr).select("_id friends status isBanned deletedAt").lean(),
    ]);

    if (!isUserActiveAccount(targetUserDoc)) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    const u1 = mongoose.Types.ObjectId.isValid(currentUserId)
      ? new mongoose.Types.ObjectId(currentUserId)
      : currentUserId;
    const u2 = new mongoose.Types.ObjectId(targetIdStr);

    // Tìm kiếm cuộc trò chuyện 1-1 chính xác chứa cả 2 thành viên
    let conversation = await Conversation.findOne({
      isGroup: false,
      participants: { $all: [u1, u2], $size: 2 },
    })
      .populate("participants", PARTICIPANT_PUBLIC_SELECT)
      .populate("lastMessage.sender", SENDER_PUBLIC_SELECT);

    if (!conversation) {
      // Tìm dạng string fallback phòng trường hợp lưu dạng string
      conversation = await Conversation.findOne({
        isGroup: false,
        $and: [
          { participants: currentUserId },
          { participants: targetIdStr },
          { participants: { $size: 2 } },
        ],
      })
        .populate("participants", PARTICIPANT_PUBLIC_SELECT)
        .populate("lastMessage.sender", SENDER_PUBLIC_SELECT);
    }

    if (!conversation) {
      // BẢO MẬT: Bắt buộc là bạn bè hai chiều trước khi tạo hội thoại 1-1 mới
      const isMutualFriend =
        Array.isArray(currentUserDoc?.friends) &&
        currentUserDoc.friends.some((f) => String(f) === targetIdStr) &&
        Array.isArray(targetUserDoc.friends) &&
        targetUserDoc.friends.some((f) => String(f) === currentUserId);

      if (!isMutualFriend) {
        return res.status(403).json({
          success: false,
          message: "Bạn chỉ có thể nhắn tin trực tiếp với người trong danh sách bạn bè.",
        });
      }

      const newConv = await Conversation.create({
        isGroup: false,
        participants: [u1, u2],
      });
      conversation = await Conversation.findById(newConv._id)
        .populate("participants", PARTICIPANT_PUBLIC_SELECT)
        .populate("lastMessage.sender", SENDER_PUBLIC_SELECT);

      const io = getIo();
      if (io && conversation) {
        [currentUserId, targetIdStr].forEach((pId) => {
          io.to(`user:${pId}`).emit("chat:conversation-created", conversation);
          io.to(`user:${pId}`).emit("conversation:new", conversation);
        });
      }
    }

    return res.status(200).json({
      success: true,
      data: {
        conversation,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/messages/:conversationId
 * Lấy tin nhắn chi tiết của hội thoại
 */
exports.getMessages = async (req, res, next) => {
  try {
    const currentUserId = req.user.id;
    const { conversationId } = req.params;

    // Kiểm tra user có thuộc conversation không
    const conversation = await Conversation.findOne({
      _id: conversationId,
      participants: currentUserId,
    });

    if (!conversation) {
      return res.status(403).json({
        success: false,
        message: "Bạn không có quyền truy cập cuộc trò chuyện này.",
      });
    }

    const uIdStr = String(currentUserId);
    const userObjId = mongoose.Types.ObjectId.isValid(uIdStr)
      ? new mongoose.Types.ObjectId(uIdStr)
      : uIdStr;

    // Kiểm tra xem currentUserId có từng bấm xóa đoạn chat này không (Messenger style)
    const userClearEntry = conversation.clearedBy?.find(
      (c) => String(c.userId) === uIdStr
    );
    const clearedAt = userClearEntry?.clearedAt ? new Date(userClearEntry.clearedAt) : null;

    const query = {
      conversationId,
      deletedFor: { $nin: [userObjId, uIdStr] },
    };

    if (clearedAt) {
      query.createdAt = { $gt: clearedAt };
    }

    const messages = await Message.find(query)
      .populate("sender", SENDER_PUBLIC_SELECT)
      .populate("reactions.userId", SENDER_PUBLIC_SELECT)
      .sort({ createdAt: 1 })
      .limit(100);

    return res.status(200).json({
      success: true,
      data: {
        messages: messages || [],
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/messages/send
 * Gửi tin nhắn mới (hỗ trợ text, voice message audio, hình ảnh và tệp)
 */
exports.sendMessage = async (req, res, next) => {
  try {
    const currentUserId = req.user.id;
    const {
      conversationId,
      text,
      content,
      image,
      fileUrl,
      fileName,
      fileType,
      fileSize,
      type,
      audioUrl,
      duration,
    } = req.body;

    const trimmedText = typeof (content || text) === "string" ? (content || text).trim() : "";
    const trimmedImage = typeof image === "string" ? image.trim() : "";
    const trimmedFileUrl = typeof fileUrl === "string" ? fileUrl.trim() : "";
    const trimmedAudioUrl = typeof audioUrl === "string" ? audioUrl.trim() : "";

    const hasUnsafeMediaUrl = [trimmedImage, trimmedFileUrl, trimmedAudioUrl].some(
      (u) => u && !/^https?:\/\//i.test(u)
    );
    if (hasUnsafeMediaUrl) {
      return res.status(400).json({
        success: false,
        message: "Đường dẫn tệp/hình ảnh đính kèm không hợp lệ.",
      });
    }

    const messageType =
      type === "audio" || trimmedAudioUrl
        ? "audio"
        : type === "image" || trimmedImage
        ? "image"
        : "text";

    if (
      !conversationId ||
      (!trimmedText && !trimmedImage && !trimmedFileUrl && !trimmedAudioUrl)
    ) {
      return res.status(400).json({
        success: false,
        message: "Vui lòng nhập nội dung tin nhắn, ghi âm giọng nói hoặc đính kèm tệp tin.",
      });
    }

    const conversation = await Conversation.findOne({
      _id: conversationId,
      participants: currentUserId,
    });

    if (!conversation) {
      return res.status(403).json({
        success: false,
        message: "Bạn không có quyền gửi tin nhắn vào cuộc trò chuyện này.",
      });
    }

    if (!conversation.isGroup) {
      const partnerId = (conversation.participants || []).find(
        (p) => String(p) !== String(currentUserId)
      );
      if (partnerId) {
        const partnerDoc = await User.findById(partnerId)
          .select("status isBanned deletedAt")
          .lean();
        if (!isUserActiveAccount(partnerDoc)) {
          return res.status(403).json({
            success: false,
            message: "Không thể gửi tin nhắn tới tài khoản không còn hoạt động.",
          });
        }
      }
    }

    const safeFileName = fixUtf8FileName(fileName);

    const message = await Message.create({
      conversationId,
      sender: currentUserId,
      type: messageType,
      text: trimmedText,
      audioUrl: trimmedAudioUrl,
      duration: Number(duration) || 0,
      image: trimmedImage,
      fileUrl: trimmedFileUrl,
      fileName: safeFileName || "",
      fileType: fileType || (messageType === "audio" ? "audio/webm" : ""),
      fileSize: fileSize || 0,
    });

    // Cập nhật lastMessage trong conversation
    let lastText = trimmedText;
    if (!lastText) {
      if (messageType === "audio") lastText = "🎤 [Tin nhắn thoại]";
      else if (trimmedImage) lastText = "[Hình ảnh]";
      else if (trimmedFileUrl) lastText = `[Tài liệu: ${fileName || "Tập tin"}]`;
    }

    conversation.lastMessage = {
      text: lastText,
      sender: currentUserId,
      createdAt: message.createdAt,
    };
    await conversation.save();

    const populatedMessage = await Message.findById(message._id)
      .populate("sender", SENDER_PUBLIC_SELECT)
      .populate("reactions.userId", SENDER_PUBLIC_SELECT);

    // Phát socket realtime tới room conversationId và tới từng participant (nếu chưa join room)
    const io = getIo();
    if (io) {
      const convIdStr = String(conversationId);
      io.to(`conversation:${convIdStr}`).emit("chat:message", populatedMessage);
      io.to(`conversation:${convIdStr}`).emit("message:new", populatedMessage);

      // Nếu là voice message, phát sự kiện new_voice_message chuẩn xác theo yêu cầu
      if (messageType === "audio") {
        io.to(`conversation:${convIdStr}`).emit("new_voice_message", populatedMessage);
      }

      // Thông báo cập nhật danh sách hội thoại & đẩy tin nhắn trực tiếp tới tất cả participants
      conversation.participants.forEach((pId) => {
        const uidStr = String(pId?._id || pId);
        io.to(`user:${uidStr}`).emit("chat:message", populatedMessage);
        io.to(`user:${uidStr}`).emit("message:new", populatedMessage);
        const convUpdatePayload = {
          conversationId: convIdStr,
          lastMessage: conversation.lastMessage,
          message: populatedMessage,
        };
        io.to(`user:${uidStr}`).emit("chat:conversation-updated", convUpdatePayload);
        io.to(`user:${uidStr}`).emit("conversation:updated", convUpdatePayload);
        if (messageType === "audio") {
          io.to(`user:${uidStr}`).emit("new_voice_message", populatedMessage);
        }
      });
    }

    // Bắn thông báo in-app tới chuông thông báo ở Dashboard của người nhận
    const senderName = populatedMessage?.sender?.name || "Bạn bè";
    let messageSnippet = trimmedText;
    if (!messageSnippet) {
      if (messageType === "audio" || trimmedAudioUrl) {
        messageSnippet = "🎤 Đã gửi một tin nhắn thoại";
      } else if (
        trimmedImage ||
        fileType === "image" ||
        fileName?.match(/\.(jpg|jpeg|png|gif|webp)$/i)
      ) {
        messageSnippet = "📷 Đã gửi một hình ảnh";
      } else if (trimmedFileUrl || fileName) {
        messageSnippet = `📎 Đã gửi tệp đính kèm: ${fileName || "Tài liệu"}`;
      } else {
        messageSnippet = "Đã gửi cho bạn một tin nhắn";
      }
    } else if (trimmedFileUrl || trimmedImage) {
      messageSnippet = `${messageSnippet} [Đính kèm: ${fileName || "Tệp tin"}]`;
    }

    conversation.participants.forEach((pId) => {
      if (String(pId) !== String(currentUserId)) {
        createAndSendNotification({
          recipientId: pId,
          senderId: currentUserId,
          type: "MESSAGE",
          title: `Tin nhắn từ ${senderName}`,
          message: messageSnippet,
          link: `/dashboard?chat=${conversationId}`,
        }).catch((err) =>
          console.warn("[MessageController] Send in-app notif error:", err.message)
        );
      }
    });

    return res.status(201).json({
      success: true,
      data: {
        message: populatedMessage,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/messages/:id/revoke
 * Thu hồi tin nhắn tương tự Messenger của Meta
 */
exports.revokeMessage = async (req, res, next) => {
  try {
    const currentUserId = req.user.id;
    const messageId = req.params.id;

    const message = await Message.findById(messageId);
    if (!message) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy tin nhắn.",
      });
    }

    // Chỉ người gửi tin nhắn mới có quyền thu hồi
    if (String(message.sender) !== String(currentUserId)) {
      return res.status(403).json({
        success: false,
        message: "Bạn chỉ có thể thu hồi tin nhắn do chính bạn gửi.",
      });
    }

    if (message.isRevoked) {
      return res.status(400).json({
        success: false,
        message: "Tin nhắn này đã được thu hồi trước đó.",
      });
    }

    // Dọn dẹp tài nguyên Cloudinary CHỈ KHI tệp thuộc quyền sở hữu của chính người gửi và không còn tham chiếu nơi khác
    const mediaUrlsToDelete = [message.fileUrl, message.image, message.audioUrl].filter(Boolean);
    if (mediaUrlsToDelete.length > 0) {
      try {
        const cloudinary = require("../config/cloudinary");
        for (const mediaUrl of mediaUrlsToDelete) {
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
        }
      } catch (cloudErr) {
        console.warn("[revokeMessage] Lỗi xóa file Cloudinary:", cloudErr.message);
      }
    }

    // Đánh dấu đã thu hồi và xóa sạch nội dung/tệp đính kèm/cảm xúc (kể cả audioUrl)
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

    const populatedMessage = await Message.findById(message._id).populate(
      "sender",
      SENDER_PUBLIC_SELECT
    );

    // Cập nhật conversation lastMessage nếu tin nhắn này là tin mới nhất
    const conversation = await Conversation.findById(message.conversationId);
    let isLatestMessage = false;
    if (conversation) {
      const latestMessage = await Message.findOne({
        conversationId: message.conversationId,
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
        conversation.lastMessage = {
          text: lastText || "Tin nhắn đã bị thu hồi",
          sender: latestMessage.sender,
          createdAt: latestMessage.createdAt,
        };
        await conversation.save();
      }

      if (isLatestMessage) {
        Notification.updateMany(
          {
            type: "MESSAGE",
            sender: currentUserId,
            link: `/dashboard?chat=${String(message.conversationId)}`,
          },
          { $set: { message: "Tin nhắn đã bị thu hồi" } }
        ).catch(() => {});
      }

      // Phát realtime qua socket tới phòng conversation và tất cả thành viên (kể cả thiết bị/tab khác)
      const io = getIo();
      if (io) {
        const convIdStr = String(message.conversationId);
        const payload = {
          messageId: String(message._id),
          conversationId: convIdStr,
          isRevoked: true,
          isRecalled: true,
          revokedAt: message.revokedAt,
          recalledAt: message.recalledAt,
          recalledBy: String(currentUserId),
          isLatestMessage,
          lastMessage: conversation.lastMessage,
          message: populatedMessage,
        };

        const convUpdatePayload = {
          conversationId: convIdStr,
          lastMessage: conversation.lastMessage,
          isRecalled: isLatestMessage,
        };

        // Phát realtime tới các room của conversation (tương thích mọi listener trên Book III, MiniChatBox, Popover)
        for (const targetRoom of [`conversation:${convIdStr}`, convIdStr]) {
          io.to(targetRoom).emit("chat:message-revoked", payload);
          io.to(targetRoom).emit("chat:message-recalled", payload);
          io.to(targetRoom).emit("message:recalled", payload);
          io.to(targetRoom).emit("message_recalled", payload);
        }

        if (Array.isArray(conversation.participants)) {
          conversation.participants.forEach((pId) => {
            const uidStr = String(pId?._id || pId);
            io.to(`user:${uidStr}`).emit("chat:message-revoked", payload);
            io.to(`user:${uidStr}`).emit("chat:message-recalled", payload);
            io.to(`user:${uidStr}`).emit("message:recalled", payload);
            io.to(`user:${uidStr}`).emit("message_recalled", payload);
            io.to(`user:${uidStr}`).emit("chat:conversation-updated", convUpdatePayload);
            io.to(`user:${uidStr}`).emit("conversation:updated", convUpdatePayload);
          });
        }
      }
    }

    return res.status(200).json({
      success: true,
      message: "Đã thu hồi tin nhắn thành công.",
      data: {
        message: populatedMessage,
        isLatestMessage,
        lastMessage: conversation?.lastMessage || null,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST or PATCH /api/messages/:id/react
 * Thả hoặc hủy cảm xúc (Emoji reaction) phong cách Messenger
 * Body: { emoji }
 */
exports.reactToMessage = async (req, res, next) => {
  try {
    const currentUserId = req.user.id;
    const messageId = req.params.id;
    const { emoji } = req.body;

    if (!emoji || typeof emoji !== "string") {
      return res.status(400).json({
        success: false,
        message: "Vui lòng chọn biểu tượng cảm xúc.",
      });
    }

    const message = await Message.findById(messageId);
    if (!message) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy tin nhắn.",
      });
    }

    // BẢO MẬT: Kiểm tra xem user có phải là thành viên trong cuộc trò chuyện chứa tin nhắn này không (chống IDOR)
    const isMember = await Conversation.exists({
      _id: message.conversationId,
      participants: currentUserId,
    });
    if (!isMember) {
      return res.status(403).json({
        success: false,
        message: "Bạn không có quyền tương tác với tin nhắn trong cuộc trò chuyện này.",
      });
    }

    if (!Array.isArray(message.reactions)) {
      message.reactions = [];
    }

    const existingIndex = message.reactions.findIndex(
      (r) => String(r.userId) === String(currentUserId)
    );

    let userReaction = null;
    if (existingIndex > -1) {
      // Nếu cùng 1 emoji -> Hủy cảm xúc (toggle off)
      if (message.reactions[existingIndex].emoji === emoji) {
        message.reactions.splice(existingIndex, 1);
        userReaction = null;
      } else {
        // Khác emoji -> Cập nhật sang emoji mới
        message.reactions[existingIndex].emoji = emoji;
        message.reactions[existingIndex].createdAt = new Date();
        userReaction = emoji;
      }
    } else {
      // Chưa thả cảm xúc -> Thêm mới
      message.reactions.push({
        userId: currentUserId,
        emoji,
        createdAt: new Date(),
      });
      userReaction = emoji;
    }

    await message.save();

    const populated = await Message.findById(message._id)
      .populate("sender", SENDER_PUBLIC_SELECT)
      .populate("reactions.userId", SENDER_PUBLIC_SELECT);

    const payload = {
      messageId: String(message._id),
      conversationId: String(message.conversationId),
      reactions: populated.reactions || [],
      userId: String(currentUserId),
      emoji: userReaction,
    };

    const io = getIo();
    if (io) {
      io.to(`conversation:${message.conversationId}`).emit(
        "message_reaction_updated",
        payload
      );
      io.to(`conversation:${message.conversationId}`).emit(
        "chat:message-reaction-updated",
        payload
      );
      io.to(`conversation:${message.conversationId}`).emit(
        "message:reaction",
        payload
      );

      const conversation = await Conversation.findById(message.conversationId).select("participants");
      if (conversation?.participants) {
        conversation.participants.forEach((pId) => {
          io.to(`user:${pId}`).emit("message_reaction_updated", payload);
          io.to(`user:${pId}`).emit("chat:message-reaction-updated", payload);
          io.to(`user:${pId}`).emit("message:reaction", payload);
        });
      }
    }

    return res.status(200).json({
      success: true,
      data: {
        messageId: message._id,
        reactions: populated.reactions,
        userReaction,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/messages/conversations/:conversationId
 * Xóa toàn bộ đoạn chat theo phong cách Messenger (Xóa hội thoại và các tin nhắn bên trong)
 */
exports.deleteConversation = async (req, res, next) => {
  try {
    const currentUserId = String(req.user.id || req.user._id);
    const { conversationId } = req.params;

    if (!conversationId) {
      return res.status(400).json({
        success: false,
        message: "Thiếu ID cuộc trò chuyện cần xóa.",
      });
    }

    const conversation = await Conversation.findOne({
      _id: conversationId,
      participants: currentUserId,
    });

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy cuộc trò chuyện hoặc bạn không có quyền xóa.",
      });
    }

    const now = new Date();
    const userObjId = mongoose.Types.ObjectId.isValid(currentUserId)
      ? new mongoose.Types.ObjectId(currentUserId)
      : currentUserId;

    // 1. Cập nhật thời điểm xóa clearedAt cho CHÍNH người xóa trong Conversation (Messenger style)
    await Conversation.updateOne(
      { _id: conversationId },
      {
        $pull: { clearedBy: { userId: userObjId } },
      }
    );
    await Conversation.updateOne(
      { _id: conversationId },
      {
        $push: {
          clearedBy: {
            userId: userObjId,
            clearedAt: now,
          },
        },
      }
    );

    // 2. Ẩn tất cả tin nhắn hiện có đối với CHÍNH người này (deletedFor)
    // TUYỆT ĐỐI KHÔNG xóa tin nhắn khỏi database vì đối phương chưa bấm xóa thì tin nhắn cũ vẫn phải còn hiển thị với họ!
    await Message.updateMany(
      { conversationId },
      { $addToSet: { deletedFor: userObjId } }
    );

    // 3. Chỉ phát socket realtime tới CHÍNH người bấm xóa để đóng / ẩn cuộc hội thoại phía họ
    // Đối phương hoàn toàn không bị ảnh hưởng, cuộc trò chuyện của đối phương vẫn nguyên vẹn
    const io = getIo();
    if (io) {
      io.to(`user:${currentUserId}`).emit("chat:conversation-deleted", { conversationId });
      io.to(`user:${currentUserId}`).emit("conversation:deleted", { conversationId });
    }

    return res.status(200).json({
      success: true,
      message: "Đã xóa đoạn chat phía bạn thành công.",
      data: { conversationId },
    });
  } catch (error) {
    next(error);
  }
};
