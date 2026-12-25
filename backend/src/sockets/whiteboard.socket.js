/**
 * Quản lý trạng thái bảng vẽ chung theo từng phòng học
 * Bộ nhớ đệm in-memory cache lưu danh sách nét vẽ và danh sách ảnh dán
 */
const roomDrawings = new Map();
const roomImages = new Map();

// Giới hạn số lượng nét vẽ và ảnh tối đa lưu trong RAM cho mỗi phòng (tránh phình bộ nhớ)
const MAX_DRAWINGS_PER_ROOM = 3000;
const MAX_IMAGES_PER_ROOM = 15;
const MAX_IMAGE_DATA_URL_LENGTH = 1500000; // ~1.1MB binary sau nén WebP/JPEG/PNG
const MAX_TOTAL_IMAGE_CHARS_PER_ROOM = 12000000; // ~9MB tổng ảnh mỗi phòng

const SAFE_COLOR_REGEX = /^(#[0-9a-fA-F]{3,8}|(rgb|rgba|hsl|hsla)\([0-9.,%\s]{1,40}\)|[a-zA-Z]{3,20})$/;
const SAFE_RASTER_DATA_URL_REGEX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

function hasValidRasterMagicBytes(dataUrl) {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return false;
  const header = dataUrl.slice(0, commaIdx).toLowerCase();
  const base64Head = dataUrl.slice(commaIdx + 1, commaIdx + 33); // Đủ 24 byte đầu để kiểm tra chữ ký file
  if (base64Head.length < 16) return false;
  const buf = Buffer.from(base64Head, "base64");
  if (buf.length < 12) return false;

  const isPng =
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isGif =
    buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) && buf[5] === 0x61;
  const isWebp =
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50;

  if (header.includes("image/png")) return isPng;
  if (header.includes("image/jpeg") || header.includes("image/jpg")) return isJpeg;
  if (header.includes("image/gif")) return isGif;
  if (header.includes("image/webp")) return isWebp;
  return false;
}

function isFiniteCoord(val) {
  return typeof val === "number" && Number.isFinite(val) && val >= -2 && val <= 3;
}

function sanitizeDrawLinePayload(data, roomCode, userId = "") {
  if (!data || typeof data !== "object") return null;
  const prev = data.prevPoint;
  const curr = data.currentPoint;
  if (!prev || !curr || !isFiniteCoord(prev.x) || !isFiniteCoord(prev.y) || !isFiniteCoord(curr.x) || !isFiniteCoord(curr.y)) {
    return null;
  }
  const rawColor = typeof data.color === "string" ? data.color.trim() : "";
  const safeColor = rawColor.length <= 32 && SAFE_COLOR_REGEX.test(rawColor) ? rawColor : "#FFFFFF";
  const rawWidth = Number(data.width);
  const safeWidth = Number.isFinite(rawWidth) ? Math.max(0.5, Math.min(100, rawWidth)) : 3;
  const rawStrokeId = typeof data.strokeId === "string" ? data.strokeId.trim() : "";
  const safeStrokeId = rawStrokeId && rawStrokeId.length <= 64 && /^[a-zA-Z0-9_-]+$/.test(rawStrokeId) ? rawStrokeId : "";

  return {
    prevPoint: { x: prev.x, y: prev.y },
    currentPoint: { x: curr.x, y: curr.y },
    color: safeColor,
    width: safeWidth,
    isEraser: Boolean(data.isEraser),
    ...(safeStrokeId ? { strokeId: safeStrokeId } : {}),
    ...(userId ? { userId: String(userId) } : {}),
    roomCode,
  };
}

function sanitizeImagePayload(data, roomCode) {
  if (!data || typeof data !== "object") return null;
  if (typeof data.id !== "string" || !data.id.trim() || data.id.length > 64) return null;
  if (
    typeof data.dataUrl !== "string" ||
    data.dataUrl.length === 0 ||
    data.dataUrl.length > MAX_IMAGE_DATA_URL_LENGTH ||
    !SAFE_RASTER_DATA_URL_REGEX.test(data.dataUrl) ||
    !hasValidRasterMagicBytes(data.dataUrl)
  ) {
    return null;
  }
  const x = Number(data.x);
  const y = Number(data.y);
  const width = Number(data.width);
  const height = Number(data.height);
  if (
    !isFiniteCoord(x) ||
    !isFiniteCoord(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    width > 3 ||
    height <= 0 ||
    height > 3
  ) {
    return null;
  }

  return {
    id: data.id.trim(),
    x,
    y,
    width,
    height,
    dataUrl: data.dataUrl,
    roomCode,
  };
}

function getRoomDrawings(roomCode) {
  const code = (roomCode || "").trim().toUpperCase();
  if (!roomDrawings.has(code)) {
    roomDrawings.set(code, []);
  }
  return roomDrawings.get(code);
}

function clearRoomDrawings(roomCode) {
  const code = (roomCode || "").trim().toUpperCase();
  roomDrawings.set(code, []);
}

function getRoomImages(roomCode) {
  const code = (roomCode || "").trim().toUpperCase();
  if (!roomImages.has(code)) {
    roomImages.set(code, []);
  }
  return roomImages.get(code);
}

function clearRoomImages(roomCode) {
  const code = (roomCode || "").trim().toUpperCase();
  roomImages.set(code, []);
}

function deleteRoom(roomCode) {
  const code = (roomCode || "").trim().toUpperCase();
  roomDrawings.delete(code);
  roomImages.delete(code);
}

/**
 * Đăng ký các sự kiện socket cho tính năng Whiteboard
 * @param {import("socket.io").Server} io
 * @param {import("socket.io").Socket} socket
 */
function registerWhiteboardHandlers(io, socket) {
  // BẢO MẬT: Kiểm tra socket đã xác thực còn hiệu lực (không bị thu hồi/khóa/xóa) và đang thuộc phòng học
  const isAuthorizedForRoom = async (roomCode) => {
    if (!roomCode) return null;
    const normalized = String(roomCode).trim().toUpperCase();
    if (!(socket.rooms?.has(normalized) || socket.roomCode === normalized)) {
      return null;
    }
    if (typeof socket.verifyLiveAuth === "function") {
      const liveUid = await socket.verifyLiveAuth();
      return liveUid ? String(liveUid) : null;
    }
    return socket.authUserId ? String(socket.authUserId) : null;
  };

  /**
   * Sự kiện vẽ nét: draw-line
   * Nhận dữ liệu { prevPoint, currentPoint, color, width, isEraser, strokeId, roomCode }
   */
  socket.on("draw-line", async (data) => {
    const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
    if (!roomCode || !data) return;
    const authUserId = await isAuthorizedForRoom(roomCode);
    if (!authUserId) return;

    const cleanStroke = sanitizeDrawLinePayload(data, roomCode, authUserId);
    if (!cleanStroke) return;

    const drawings = getRoomDrawings(roomCode);
    drawings.push(cleanStroke);
    if (drawings.length > MAX_DRAWINGS_PER_ROOM) {
      drawings.shift();
    }

    // Phát lại payload đã lọc trường cho các thành viên khác trong phòng
    socket.to(roomCode).emit("draw-line", cleanStroke);
  });

  /**
   * Sự kiện hoàn tác 1 nét vẽ của chính người dùng: whiteboard:undo
   * Payload: { roomCode, strokeId? }
   */
  socket.on("whiteboard:undo", async (data, callback) => {
    const cb = typeof callback === "function" ? callback : () => {};
    const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
    if (!roomCode) return cb({ success: false, message: "Thiếu mã phòng." });
    const authUserId = await isAuthorizedForRoom(roomCode);
    if (!authUserId) return cb({ success: false, message: "Không có quyền thao tác trong phòng này." });

    const drawings = getRoomDrawings(roomCode);
    const requestedId =
      typeof data?.strokeId === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(data.strokeId.trim())
        ? data.strokeId.trim()
        : "";

    let targetStrokeId = "";
    if (
      requestedId &&
      drawings.some((d) => d.strokeId === requestedId && String(d.userId || "") === authUserId)
    ) {
      targetStrokeId = requestedId;
    } else {
      for (let i = drawings.length - 1; i >= 0; i--) {
        const d = drawings[i];
        if (d.strokeId && String(d.userId || "") === authUserId) {
          targetStrokeId = d.strokeId;
          break;
        }
      }
    }

    if (!targetStrokeId) {
      return cb({ success: false, message: "Không có nét vẽ nào để hoàn tác." });
    }

    const updatedDrawings = drawings.filter(
      (d) => !(d.strokeId === targetStrokeId && String(d.userId || "") === authUserId)
    );
    roomDrawings.set(roomCode, updatedDrawings);

    const images = getRoomImages(roomCode);
    io.to(roomCode).emit("whiteboard:sync", { drawings: updatedDrawings, images });
    return cb({ success: true, strokeId: targetStrokeId });
  });

  /**
   * Sự kiện thêm ảnh vào bảng vẽ: board:add-image
   * Payload: { id, x, y, width, height, dataUrl, roomCode }
   */
  socket.on("board:add-image", async (data) => {
    const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
    if (!roomCode || !data || !(await isAuthorizedForRoom(roomCode))) return;

    const cleanImage = sanitizeImagePayload(data, roomCode);
    if (!cleanImage) {
      console.warn(`[Whiteboard Security] Từ chối ảnh không hợp lệ hoặc vượt quá giới hạn kích thước (phòng ${roomCode})`);
      return;
    }

    const images = getRoomImages(roomCode);
    // Tránh trùng lặp id
    const existingIndex = images.findIndex((img) => img.id === cleanImage.id);
    if (existingIndex >= 0) {
      images[existingIndex] = cleanImage;
    } else {
      images.push(cleanImage);
      while (images.length > MAX_IMAGES_PER_ROOM) {
        images.shift();
      }
    }

    // Giới hạn tổng dung lượng ảnh trong RAM của phòng
    let totalChars = images.reduce((sum, img) => sum + (img.dataUrl?.length || 0), 0);
    while (totalChars > MAX_TOTAL_IMAGE_CHARS_PER_ROOM && images.length > 1) {
      const removed = images.shift();
      totalChars -= removed?.dataUrl?.length || 0;
    }

    // Phát lại payload đã lọc trường cho các thành viên khác trong phòng
    socket.to(roomCode).emit("board:add-image", cleanImage);
  });

  /**
   * Sự kiện di chuyển hoặc thay đổi kích thước ảnh: board:update-image
   * Payload: { id, x, y, width, height, roomCode }
   */
  socket.on("board:update-image", async (data) => {
    const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
    if (!roomCode || !data || typeof data.id !== "string" || !data.id.trim() || data.id.length > 64) return;
    if (!(await isAuthorizedForRoom(roomCode))) return;

    const cleanId = data.id.trim();
    const updatePayload = { id: cleanId, roomCode };
    const images = getRoomImages(roomCode);
    const target = images.find((img) => img.id === cleanId);

    if (isFiniteCoord(data.x)) {
      updatePayload.x = data.x;
      if (target) target.x = data.x;
    }
    if (isFiniteCoord(data.y)) {
      updatePayload.y = data.y;
      if (target) target.y = data.y;
    }
    if (typeof data.width === "number" && Number.isFinite(data.width) && data.width > 0 && data.width <= 3) {
      updatePayload.width = data.width;
      if (target) target.width = data.width;
    }
    if (typeof data.height === "number" && Number.isFinite(data.height) && data.height > 0 && data.height <= 3) {
      updatePayload.height = data.height;
      if (target) target.height = data.height;
    }

    // Phát lại vị trí mới đã lọc trường cho các thành viên khác
    socket.to(roomCode).emit("board:update-image", updatePayload);
  });

  /**
   * Sự kiện xóa một ảnh: board:delete-image
   * Payload: { id, roomCode }
   */
  socket.on("board:delete-image", async (data) => {
    const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
    if (!roomCode || typeof data?.id !== "string" || !data.id.trim() || data.id.length > 64) return;
    if (!(await isAuthorizedForRoom(roomCode))) return;

    const cleanId = data.id.trim();
    const images = getRoomImages(roomCode);
    const filtered = images.filter((img) => img.id !== cleanId);
    roomImages.set(roomCode, filtered);

    // Phát thông báo xóa ảnh cho các thành viên khác
    socket.to(roomCode).emit("board:delete-image", { id: cleanId });
  });

  /**
   * Sự kiện xóa toàn bộ bảng: clear-board
   * Xóa sạch cả nét vẽ và hình ảnh
   */
  socket.on("clear-board", async (data) => {
    const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
    if (!roomCode || !(await isAuthorizedForRoom(roomCode))) return;

    clearRoomDrawings(roomCode);
    clearRoomImages(roomCode);

    // Phát thông báo xóa bảng đến các thành viên khác
    socket.to(roomCode).emit("clear-board");
  });

  /**
   * Lấy toàn bộ lịch sử nét vẽ và hình ảnh hiện tại của phòng
   */
  socket.on("whiteboard:get-state", async (data, callback) => {
    const roomCode = (data?.roomCode || socket.roomCode || "").trim().toUpperCase();
    if (!roomCode || !(await isAuthorizedForRoom(roomCode))) {
      if (typeof callback === "function") callback({ drawings: [], images: [] });
      return;
    }
    const drawings = getRoomDrawings(roomCode);
    const images = getRoomImages(roomCode);

    if (typeof callback === "function") {
      callback({ drawings, images });
    } else {
      socket.emit("whiteboard:sync", { drawings, images });
      socket.emit("board:sync-images", images);
    }
  });
}

module.exports = {
  getRoomDrawings,
  clearRoomDrawings,
  getRoomImages,
  clearRoomImages,
  deleteRoom,
  hasValidRasterMagicBytes,
  registerWhiteboardHandlers,
};
