const RoomFile = require("../models/RoomFile");
const Room = require("../models/Room");
const User = require("../models/User");
const cloudinary = require("../config/cloudinary");

const CLOUDINARY_ROOT_PREFIX = "virtual_study_room/";
const OWNER_FOLDER_REGEX = /^virtual_study_room\/u_([a-zA-Z0-9_-]+)\/.+$/;

function normalizeOwnerId(ownerUserId) {
  const clean = String(ownerUserId || "").trim().replace(/[^a-zA-Z0-9_-]/g, "");
  return clean || null;
}

/**
 * Trích xuất ID chủ sở hữu từ publicId hoặc URL Cloudinary theo quy ước `virtual_study_room/u_<userId>/...`.
 * Trả về null nếu tài sản không thuộc thư mục phân vùng theo user.
 */
function getCloudinaryAssetOwner(urlOrPublicId) {
  if (!urlOrPublicId || typeof urlOrPublicId !== "string") return null;
  const raw = urlOrPublicId.trim();
  let publicId = raw;
  if (/^https?:\/\//i.test(raw)) {
    const info = extractCloudinaryInfo(raw);
    if (!info) return null;
    publicId = info.publicId;
  }
  if (!publicId || publicId.includes("..") || publicId.includes("\0")) return null;
  const match = publicId.match(OWNER_FOLDER_REGEX);
  return match ? match[1] : null;
}

/**
 * Kiểm tra publicId hoặc URL Cloudinary có thuộc thư mục sở hữu riêng của ownerUserId hay không.
 * Chặn tuyệt đối xóa nhầm tài sản của người dùng khác hoặc tài sản thư mục phẳng cũ.
 */
function isOwnedCloudinaryAsset(urlOrPublicId, ownerUserId) {
  const cleanOwner = normalizeOwnerId(ownerUserId);
  if (!cleanOwner) return false;
  const actualOwner = getCloudinaryAssetOwner(urlOrPublicId);
  return Boolean(actualOwner && actualOwner === cleanOwner);
}

/**
 * Trích xuất publicId và resourceType từ URL Cloudinary.
 * Nếu truyền expectedOwnerUserId, chỉ trả về kết quả khi tài sản thuộc quyền sở hữu của user đó.
 */
function extractCloudinaryInfo(url, expectedOwnerUserId = null) {
  if (!url || typeof url !== "string") return null;
  try {
    const parsed = new URL(url.trim());
    if (parsed.hostname !== "res.cloudinary.com") return null;

    const configuredCloud = process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_CLOUD_NAME.trim();
    if (configuredCloud && !parsed.pathname.toLowerCase().startsWith(`/${configuredCloud.toLowerCase()}/`)) {
      return null;
    }

    const match = parsed.pathname.match(/\/(image|raw|video)\/upload\/(?:v\d+\/)?(.+)$/i);
    if (!match) return null;

    const resourceType = match[1].toLowerCase();
    let publicId = decodeURIComponent(match[2]);
    if (resourceType === "image" || resourceType === "video") {
      publicId = publicId.replace(/\.[^/.]+$/, "");
    }
    if (!publicId.startsWith(CLOUDINARY_ROOT_PREFIX) || publicId.includes("..") || publicId.includes("\0")) {
      return null;
    }

    if (expectedOwnerUserId !== null && expectedOwnerUserId !== undefined) {
      const cleanExpected = normalizeOwnerId(expectedOwnerUserId);
      const ownerMatch = publicId.match(OWNER_FOLDER_REGEX);
      const ownerUserId = ownerMatch ? ownerMatch[1] : null;
      if (!cleanExpected || ownerUserId !== cleanExpected) {
        return null;
      }
    }

    return { resourceType, publicId };
  } catch (_) {
    return null;
  }
}

/**
 * Trích xuất thông tin publicId/resourceType an toàn CHỈ KHI URL thuộc sở hữu của expectedOwnerUserId.
 * Trả về { publicId, resourceType, ownerUserId } hoặc null.
 */
function extractSafeCloudinaryPublicId(url, expectedOwnerUserId) {
  const cleanExpected = normalizeOwnerId(expectedOwnerUserId);
  if (!cleanExpected) return null;
  const info = extractCloudinaryInfo(url, cleanExpected);
  if (!info) return null;
  return { ...info, ownerUserId: cleanExpected };
}

/**
 * Dọn dẹp toàn bộ tài liệu đã chia sẻ của một phòng học khi phòng đóng
 * Xóa cả trên Cloudinary và trong MongoDB RoomFile collection
 * @param {string} roomCode - Mã phòng học
 */
async function cleanupRoomFiles(roomCode) {
  if (!roomCode) return;
  const normalizedCode = roomCode.trim().toUpperCase();

  try {
    const files = await RoomFile.find({ roomCode: normalizedCode });
    if (!files || files.length === 0) {
      console.log(`[RoomCleanup] Không có tài liệu nào cần dọn cho phòng ${normalizedCode}`);
      return;
    }

    console.log(`[RoomCleanup] Bắt đầu dọn ${files.length} tài liệu của phòng ${normalizedCode}...`);

    for (const file of files) {
      try {
        const ownerId = file.senderId ? String(file.senderId) : null;
        let publicId = file.publicId;
        let resourceType = file.resourceType;

        if (!publicId && file.fileUrl && ownerId) {
          const parsed = extractSafeCloudinaryPublicId(file.fileUrl, ownerId);
          if (parsed) {
            publicId = parsed.publicId;
            resourceType = parsed.resourceType;
          }
        }

        // Bắt buộc kiểm tra quyền sở hữu trước khi xóa trên Cloudinary
        if (!publicId || !ownerId || !isOwnedCloudinaryAsset(publicId, ownerId)) {
          continue;
        }

        // Tránh xóa asset nếu vẫn còn được tham chiếu ở phòng khác hoặc làm avatar người dùng
        const [otherRoomRef, avatarRef] = await Promise.all([
          RoomFile.exists({ _id: { $ne: file._id }, publicId }),
          file.fileUrl ? User.exists({ avatar: file.fileUrl }) : Promise.resolve(null),
        ]);
        if (otherRoomRef || avatarRef) {
          continue;
        }

        if (cloudinary?.uploader) {
          const resType =
            resourceType ||
            (file.fileType === "image" ? "image" : file.fileType === "audio" ? "video" : "raw");
          await cloudinary.uploader.destroy(publicId, { resource_type: resType });
          console.log(`[RoomCleanup] Đã xóa Cloudinary: ${publicId} (${resType})`);
        }
      } catch (cloudErr) {
        console.warn(`[RoomCleanup] Bỏ qua lỗi xóa Cloudinary cho file ${file.fileName}:`, cloudErr.message);
      }
    }

    // Xóa toàn bộ bản ghi RoomFile trong database của phòng này
    const result = await RoomFile.deleteMany({ roomCode: normalizedCode });
    console.log(`[RoomCleanup] Đã xóa ${result.deletedCount} bản ghi tài liệu cho phòng ${normalizedCode}`);
  } catch (error) {
    console.error(`[RoomCleanup] Lỗi dọn tài liệu phòng ${normalizedCode}:`, error.message);
  }
}

/**
 * Dọn dẹp tài liệu mồ côi (các phòng đã đóng trước đó nhưng tài liệu còn sót)
 */
async function cleanupOrphanedRoomFiles() {
  try {
    const activeRooms = await Room.find({}, "roomCode");
    const activeCodes = new Set(activeRooms.map((r) => (r.roomCode || "").toUpperCase()));

    const allRoomFiles = await RoomFile.find({}, "roomCode");
    const orphanedCodes = [
      ...new Set(
        allRoomFiles
          .map((f) => (f.roomCode || "").toUpperCase())
          .filter((code) => code && !activeCodes.has(code))
      ),
    ];

    if (orphanedCodes.length > 0) {
      console.log(`[RoomCleanup] Phát hiện ${orphanedCodes.length} phòng cũ còn sót tài liệu:`, orphanedCodes);
      for (const code of orphanedCodes) {
        await cleanupRoomFiles(code);
      }
    }
  } catch (err) {
    console.warn("[RoomCleanup] Lỗi dọn tài liệu mồ côi:", err.message);
  }
}

/**
 * Quét và dọn sạch toàn bộ các phòng tồn đọng / mồ côi khi server khởi động (Server Startup Cleanup):
 * - Những phòng có participants rỗng ([] hoặc null hoặc size 0)
 * - Những phòng có status: 'closed' hoặc isActive: false
 * Giúp server không bao giờ bị dính phòng "ma" sau khi crash hoặc restart dev server.
 */
async function cleanupStaleRoomsOnStartup() {
  try {
    const staleFilter = {
      $or: [
        { "participants.0": { $exists: false } },
        { participants: { $size: 0 } },
        { participants: null },
        { status: "closed" },
        { isActive: false },
      ],
    };

    const staleRooms = await Room.find(staleFilter).select("roomCode title");
    const staleCodes = staleRooms.map((r) => (r.roomCode || "").toUpperCase()).filter(Boolean);

    if (staleCodes.length > 0) {
      console.log(
        `[StartupCleanup] 🧹 Phát hiện ${staleCodes.length} phòng mồ côi/0 người tồn đọng từ phiên trước:`,
        staleCodes
      );

      for (const code of staleCodes) {
        await cleanupRoomFiles(code).catch(() => {});
      }

      const deleteResult = await Room.deleteMany(staleFilter);
      console.log(
        `[StartupCleanup] ✅ Đã xóa vĩnh viễn ${deleteResult.deletedCount} phòng tồn đọng khỏi MongoDB.`
      );
    } else {
      console.log(`[StartupCleanup] ✅ Không có phòng mồ côi tồn đọng từ phiên trước.`);
    }

    // Tiếp tục dọn dẹp các tệp tin mồ côi còn sót
    await cleanupOrphanedRoomFiles();
  } catch (err) {
    console.error("[StartupCleanup] ❌ Lỗi dọn phòng khi server khởi động:", err.message);
  }
}

module.exports = {
  cleanupRoomFiles,
  cleanupOrphanedRoomFiles,
  cleanupStaleRoomsOnStartup,
  extractCloudinaryInfo,
  getCloudinaryAssetOwner,
  isOwnedCloudinaryAsset,
  extractSafeCloudinaryPublicId,
};
