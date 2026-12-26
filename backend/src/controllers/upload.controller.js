const mongoose = require("mongoose");
const cloudinary = require("../config/cloudinary");
const { uploadBufferToCloudinary } = require("../middlewares/uploadMiddleware");
const { fixUtf8FileName } = require("../utils/fileEncoding");
const {
  getCloudinaryAssetOwner,
  isOwnedCloudinaryAsset,
  extractSafeCloudinaryPublicId,
} = require("../utils/roomCleanup");
const RoomFile = require("../models/RoomFile");
const Room = require("../models/Room");
const User = require("../models/User");
const { getIo } = require("../config/socketInstance");

/**
 * Kiểm tra user đã tham gia phòng hoặc là chủ phòng/admin trước khi xem hoặc chia sẻ tài liệu phòng.
 */
const ensureRoomMember = async (roomCode, user) => {
  const userId = user?.id || user?._id;
  if (!userId) return { allowed: false, status: 401, message: "Vui lòng đăng nhập." };

  const room = await Room.findOne({ roomCode, isActive: true }).select("hostId participants");
  if (!room) {
    return { allowed: false, status: 404, message: "Phòng học không tồn tại hoặc đã đóng." };
  }

  const isHost = String(room.hostId) === String(userId);
  const isParticipant =
    Array.isArray(room.participants) &&
    room.participants.some((p) => String(p.userId?._id || p.userId || "") === String(userId));

  if (!isHost && !isParticipant && user?.role !== "ADMIN") {
    return { allowed: false, status: 403, message: "Bạn không phải thành viên của phòng học này." };
  }
  return { allowed: true, room };
};

/**
 * POST /api/upload
 * Nhận file từ multipart/form-data và upload lên Cloudinary
 */
const uploadFile = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Vui lòng đính kèm file cần tải lên.",
      });
    }

    const safeOriginalName = fixUtf8FileName(req.file.originalname);
    const ownerUserId = req.user?.id || req.user?._id;
    const result = await uploadBufferToCloudinary(
      req.file.buffer,
      safeOriginalName,
      req.file.mimetype,
      ownerUserId
    );

    return res.status(200).json({
      success: true,
      message: "Tải file lên thành công.",
      data: {
        url: result.fileUrl,
        fileUrl: result.fileUrl,
        fileName: result.fileName,
        fileType: result.fileType,
        fileSize: result.fileSize,
        publicId: result.publicId,
        resourceType: result.resourceType,
      },
    });
  } catch (error) {
    console.error("[Upload] Error uploading to Cloudinary:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Không thể tải file lên Cloudinary.",
    });
  }
};

/**
 * GET /api/rooms/:roomCode/files
 * Lấy danh sách tài liệu đã được chia sẻ trong phòng học kèm search, filter, sort, pagination
 */
const getRoomFiles = async (req, res) => {
  try {
    const roomCode = (req.params.roomCode || "").trim().toUpperCase();
    if (!roomCode) {
      return res.status(400).json({
        success: false,
        message: "Mã phòng không hợp lệ.",
      });
    }

    const membership = await ensureRoomMember(roomCode, req.user);
    if (!membership.allowed) {
      return res.status(membership.status).json({
        success: false,
        message: membership.message,
      });
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(50, parseInt(req.query.limit, 10) || 6));
    const skip = (page - 1) * limit;

    const { search, fileType, sort } = req.query;
    const filter = { roomCode };

    // Tìm kiếm theo tên file hoặc tên người gửi
    if (search && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [
        { fileName: { $regex: escaped, $options: "i" } },
        { senderName: { $regex: escaped, $options: "i" } },
      ];
    }

    // Lọc theo loại tệp
    if (fileType && fileType !== "all") {
      const type = fileType.trim().toLowerCase();
      if (type === "image") {
        filter.$and = filter.$and || [];
        filter.$and.push({
          $or: [
            { fileType: "image" },
            { fileName: { $regex: /\.(jpg|jpeg|png|webp|gif|svg)$/i } },
          ],
        });
      } else if (type === "document") {
        filter.$and = filter.$and || [];
        filter.$and.push({
          $or: [
            { fileType: "document" },
            { fileName: { $regex: /\.(pdf|doc|docx|txt|xls|xlsx|ppt|pptx)$/i } },
          ],
        });
      } else if (type === "code") {
        filter.$and = filter.$and || [];
        filter.$and.push({
          fileName: { $regex: /\.(js|jsx|ts|tsx|py|cpp|c|html|css|json|java|sql|md)$/i },
        });
      } else if (type === "archive") {
        filter.$and = filter.$and || [];
        filter.$and.push({
          fileName: { $regex: /\.(zip|rar|7z|tar|gz)$/i },
        });
      }
    }

    // Xác định kiểu sắp xếp
    let sortObj = { createdAt: -1 };
    if (sort === "oldest") sortObj = { createdAt: 1 };
    else if (sort === "size_desc") sortObj = { fileSize: -1, createdAt: -1 };
    else if (sort === "name_asc") sortObj = { fileName: 1 };

    const totalItems = await RoomFile.countDocuments(filter);
    const totalPages = Math.ceil(totalItems / limit) || 1;

    const files = await RoomFile.find(filter)
      .sort(sortObj)
      .skip(skip)
      .limit(limit)
      .populate("senderId", "name avatar");

    const paginationMeta = {
      currentPage: page,
      totalPages,
      totalItems,
      limit,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    };

    const sanitizedFiles = files.map((f) => {
      const item = f.toObject ? f.toObject() : { ...f };
      if (item.fileName) {
        item.fileName = fixUtf8FileName(item.fileName);
      }
      return item;
    });

    return res.status(200).json({
      success: true,
      count: sanitizedFiles.length,
      data: {
        files: sanitizedFiles,
        pagination: paginationMeta,
      },
      files: sanitizedFiles,
      pagination: paginationMeta,
    });
  } catch (error) {
    console.error("[RoomFile] Error getRoomFiles:", error);
    return res.status(500).json({
      success: false,
      message: "Không thể lấy danh sách tài liệu phòng học.",
    });
  }
};

/**
 * POST /api/rooms/:roomCode/files
 * Lưu metadata tài liệu đã chia sẻ trong phòng học
 */
const saveRoomFile = async (req, res) => {
  try {
    const roomCode = (req.params.roomCode || "").trim().toUpperCase();
    const { fileUrl, fileName, fileType, fileSize } = req.body;

    if (!roomCode || !fileUrl || !fileName) {
      return res.status(400).json({
        success: false,
        message: "Thiếu thông tin file hoặc mã phòng.",
      });
    }

    const cleanFileUrl = String(fileUrl).trim();
    if (!/^https?:\/\//i.test(cleanFileUrl)) {
      return res.status(400).json({
        success: false,
        message: "Đường dẫn tài liệu không hợp lệ.",
      });
    }

    const membership = await ensureRoomMember(roomCode, req.user);
    if (!membership.allowed) {
      return res.status(membership.status).json({
        success: false,
        message: membership.message,
      });
    }

    const currentUserId = req.user.id || req.user._id;
    const userDoc = await User.findById(currentUserId).select("name avatar");
    const validSenderId = req.user._id || req.user.id;
    const sender = req.user;
    const safeFileName = fixUtf8FileName(fileName);

    // Chặn đính kèm tài sản Cloudinary thuộc sở hữu người dùng khác
    const assetOwner = getCloudinaryAssetOwner(cleanFileUrl);
    if (assetOwner && String(assetOwner) !== String(currentUserId)) {
      return res.status(403).json({
        success: false,
        message: "Bạn không có quyền sử dụng tài sản tải lên của người dùng khác.",
      });
    }
    const ownedCloud = extractSafeCloudinaryPublicId(cleanFileUrl, currentUserId);

    const newRoomFile = await RoomFile.create({
      roomCode,
      senderId: currentUserId,
      senderName: userDoc?.name || "Thành viên",
      senderAvatar: userDoc?.avatar || "",
      fileUrl: cleanFileUrl,
      fileName: safeFileName,
      fileType: fileType || "document",
      fileSize: fileSize || 0,
      publicId: ownedCloud?.publicId || "",
      resourceType: ownedCloud?.resourceType || (fileType === "image" ? "image" : "raw"),
    });

    const populated = await RoomFile.findById(newRoomFile._id).populate(
      "senderId",
      "name avatar"
    );

    // Phát socket realtime tới roomCode
    const io = getIo();
    if (io) {
      io.to(roomCode).emit("room:file-shared", populated);

      // Bắn thông báo realtime tới phòng học (chỉ tồn tại trong phiên phòng học)
      const roomNotif = {
        id: `rn_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: fileType === "image" ? "IMAGE_SHARED" : "FILE_SHARED",
        senderId: String(validSenderId),
        senderName: userDoc?.name || sender?.name || req.body.senderName || "Thành viên",
        senderAvatar: userDoc?.avatar || sender?.avatar || req.body.senderAvatar || "",
        title: fileType === "image" ? "Ảnh mới trong phòng" : "Tài liệu mới trong phòng",
        message: `${userDoc?.name || sender?.name || req.body.senderName || "Thành viên"} vừa chia sẻ "${fileName}"`,
        fileUrl,
        fileName,
        fileType: fileType || "document",
        createdAt: new Date().toISOString(),
      };

      try {
        const initSocket = require("../sockets/index");
        if (typeof initSocket.addRoomNotification === "function") {
          initSocket.addRoomNotification(roomCode, roomNotif, io);
        } else {
          io.to(roomCode).emit("room:notification-new", roomNotif);
        }
      } catch (_) {
        io.to(roomCode).emit("room:notification-new", roomNotif);
      }
    }

    return res.status(201).json({
      success: true,
      message: "Chia sẻ tài liệu vào phòng thành công.",
      data: populated,
    });
  } catch (error) {
    console.error("[RoomFile] Error saveRoomFile:", error);
    return res.status(500).json({
      success: false,
      message: "Không thể lưu tài liệu phòng học.",
    });
  }
};

/**
 * DELETE /api/upload/rooms/:roomCode/files/:fileId
 * Xóa trực tiếp ảnh/tài liệu trong phòng học (chỉ người gửi, chủ phòng hoặc ADMIN).
 */
const deleteRoomFile = async (req, res) => {
  try {
    const roomCode = (req.params.roomCode || "").trim().toUpperCase();
    const fileId = (req.params.fileId || "").trim();

    if (!roomCode || !mongoose.Types.ObjectId.isValid(fileId)) {
      return res.status(400).json({
        success: false,
        message: "Mã phòng hoặc mã tài liệu không hợp lệ.",
      });
    }

    const membership = await ensureRoomMember(roomCode, req.user);
    if (!membership.allowed) {
      return res.status(membership.status).json({
        success: false,
        message: membership.message,
      });
    }

    const fileDoc = await RoomFile.findOne({ _id: fileId, roomCode });
    if (!fileDoc) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy tài liệu trong phòng học.",
      });
    }

    const currentUserId = String(req.user?.id || req.user?._id || "");
    const fileOwnerId = String(fileDoc.senderId || "");
    const roomHostId = String(membership.room?.hostId || "");
    const isAllowedToDelete =
      (currentUserId && fileOwnerId && currentUserId === fileOwnerId) ||
      (currentUserId && roomHostId && currentUserId === roomHostId) ||
      req.user?.role === "ADMIN";

    if (!isAllowedToDelete) {
      return res.status(403).json({
        success: false,
        message: "Bạn chỉ có thể xóa tài liệu do chính mình chia sẻ hoặc cần quyền chủ phòng.",
      });
    }

    // Xóa trên Cloudinary an toàn nếu thuộc sở hữu của fileOwnerId và không còn tham chiếu ở nơi khác
    try {
      let publicId = "";
      let resourceType = fileDoc.resourceType;
      if (fileDoc.publicId && fileOwnerId && isOwnedCloudinaryAsset(fileDoc.publicId, fileOwnerId)) {
        publicId = fileDoc.publicId;
      } else if (fileDoc.fileUrl && fileOwnerId) {
        const parsed = extractSafeCloudinaryPublicId(fileDoc.fileUrl, fileOwnerId);
        if (parsed) {
          publicId = parsed.publicId;
          resourceType = parsed.resourceType;
        }
      }

      if (publicId && cloudinary?.uploader) {
        const [otherRoomRef, avatarRef] = await Promise.all([
          RoomFile.exists({ _id: { $ne: fileDoc._id }, publicId }),
          fileDoc.fileUrl ? User.exists({ avatar: fileDoc.fileUrl }) : Promise.resolve(null),
        ]);
        if (!otherRoomRef && !avatarRef) {
          const resType =
            resourceType ||
            (fileDoc.fileType === "image" ? "image" : fileDoc.fileType === "audio" ? "video" : "raw");
          await cloudinary.uploader.destroy(publicId, { resource_type: resType });
        }
      }
    } catch (cloudErr) {
      console.warn("[RoomFile] Lỗi dọn Cloudinary khi xóa tài liệu:", cloudErr.message);
    }

    await RoomFile.deleteOne({ _id: fileDoc._id });

    const io = getIo();
    if (io) {
      try {
        const initSocket = require("../sockets/index");
        if (typeof initSocket.syncDeletedRoomFileState === "function") {
          initSocket.syncDeletedRoomFileState(
            roomCode,
            {
              fileId: String(fileDoc._id),
              fileUrl: fileDoc.fileUrl,
              messageId: fileDoc.messageId || null,
              deletedByName: req.user?.name || "Người dùng",
            },
            io
          );
        } else {
          io.to(roomCode).emit("room:file-deleted", {
            fileId: String(fileDoc._id),
            fileUrl: fileDoc.fileUrl,
            messageId: fileDoc.messageId || null,
          });
        }
      } catch (_) {
        io.to(roomCode).emit("room:file-deleted", {
          fileId: String(fileDoc._id),
          fileUrl: fileDoc.fileUrl,
          messageId: fileDoc.messageId || null,
        });
      }
    }

    return res.status(200).json({
      success: true,
      message: "Đã xóa tài liệu thành công.",
      data: {
        fileId: String(fileDoc._id),
        fileUrl: fileDoc.fileUrl,
      },
    });
  } catch (error) {
    console.error("[RoomFile] Error deleteRoomFile:", error);
    return res.status(500).json({
      success: false,
      message: "Không thể xóa tài liệu phòng học.",
    });
  }
};

module.exports = {
  uploadFile,
  getRoomFiles,
  saveRoomFile,
  deleteRoomFile,
};
