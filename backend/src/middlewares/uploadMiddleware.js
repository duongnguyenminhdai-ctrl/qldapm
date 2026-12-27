const multer = require("multer");
const path = require("path");
const cloudinary = require("../config/cloudinary");

// Multer lưu trữ trong memory để upload trực tiếp lên Cloudinary dạng stream
const storage = multer.memoryStorage();

// Giới hạn 15MB
const MAX_FILE_SIZE = 15 * 1024 * 1024;

// Danh sách định dạng cho phép: ảnh (không cho phép SVG), pdf, docx, txt, zip, code,...
const ALLOWED_EXTENSIONS = [
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".pdf",
  ".doc",
  ".docx",
  ".txt",
  ".xls",
  ".xlsx",
  ".ppt",
  ".pptx",
  ".zip",
  ".rar",
  ".json",
  ".md",
  ".js",
  ".jsx",
  ".ts",
  ".tsx",
  ".py",
  ".cpp",
  ".java",
  ".webm",
  ".mp3",
  ".wav",
  ".ogg",
  ".oga",
  ".opus",
  ".m4a",
  ".mp4",
  ".aac",
  ".flac",
];

const AUDIO_EXTENSIONS = [
  ".webm",
  ".mp3",
  ".wav",
  ".ogg",
  ".oga",
  ".opus",
  ".m4a",
  ".aac",
  ".flac",
];

const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname || "").toLowerCase();
  const mime = String(file.mimetype || "").toLowerCase();
  if (ext === ".svg" || mime === "image/svg+xml" || mime.includes("svg")) {
    const err = new Error("Định dạng SVG không được phép tải lên vì lý do bảo mật.");
    err.statusCode = 400;
    return cb(err, false);
  }
  // Cho phép mọi file âm thanh chuẩn (kể cả audio/mp4 từ Safari/iOS hoặc audio/webm;codecs=opus)
  if (mime.startsWith("audio/")) {
    return cb(null, true);
  }
  if (ALLOWED_EXTENSIONS.includes(ext)) {
    cb(null, true);
  } else {
    const err = new Error(
      `Định dạng file không được hỗ trợ (${ext || "không rõ"}). Cho phép: ảnh, âm thanh, pdf, docx, txt, zip, code.`
    );
    err.statusCode = 400;
    cb(err, false);
  }
};

const upload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter,
});

const { fixUtf8FileName } = require("../utils/fileEncoding");

const sanitizeOwnerId = (ownerUserId) => {
  const clean = String(ownerUserId || "").trim().replace(/[^a-zA-Z0-9_-]/g, "");
  return clean || null;
};

/**
 * Kiểm tra magic bytes cơ bản của ảnh raster (JPEG, PNG, GIF, WebP)
 */
const hasValidImageMagicBytes = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return true;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return true;
  }
  // GIF: GIF87a / GIF89a
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38
  ) {
    return true;
  }
  // WebP: RIFF....WEBP
  if (
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return true;
  }
  return false;
};

/**
 * Upload buffer lên Cloudinary qua upload_stream (phân vùng theo từng user)
 * @param {Buffer} buffer - File buffer từ req.file.buffer
 * @param {String} originalname - Tên file gốc
 * @param {String} mimetype - MIME type của file
 * @param {String} [ownerUserId] - ID người tải lên để cô lập thư mục virtual_study_room/u_<userId>
 * @returns {Promise<Object>} { fileUrl, fileName, fileType, fileSize, publicId, resourceType }
 */
const uploadBufferToCloudinary = (buffer, originalname, mimetype, ownerUserId = null) => {
  return new Promise((resolve, reject) => {
    const safeOriginalName = fixUtf8FileName(originalname);
    const ext = path.extname(safeOriginalName).toLowerCase();
    const mime = String(mimetype || "").toLowerCase();
    if (ext === ".svg" || mime === "image/svg+xml" || mime.includes("svg")) {
      return reject(new Error("Định dạng SVG không được phép tải lên vì lý do bảo mật."));
    }

    const isImage = mime.startsWith("image/") && hasValidImageMagicBytes(buffer);
    const isAudio =
      mime.startsWith("audio/") ||
      AUDIO_EXTENSIONS.includes(ext) ||
      (ext === ".mp4" && (mime.startsWith("audio/") || safeOriginalName.toLowerCase().startsWith("voice_")));

    // Làm sạch tên file không dấu/ký tự đặc biệt cho public_id
    const baseName = path
      .basename(safeOriginalName, ext)
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 40);

    const publicId = `${Date.now()}_${baseName}`;

    // Cloudinary options: Audio trong Cloudinary được lưu dưới resource_type: "video"
    const resourceType = isImage ? "image" : isAudio ? "video" : "raw";
    const cleanOwner = sanitizeOwnerId(ownerUserId);
    const folder = cleanOwner ? `virtual_study_room/u_${cleanOwner}` : "virtual_study_room";

    const options = {
      folder,
      public_id: publicId,
      resource_type: resourceType,
      use_filename: true,
      unique_filename: true,
    };

    // Với raw file (PDF, docx,...), thêm extension vào public_id để khi tải về giữ đúng đuôi file
    if (!isImage && !isAudio) {
      options.public_id = `${publicId}${ext}`;
    }

    const uploadStream = cloudinary.uploader.upload_stream(
      options,
      (error, result) => {
        if (error) {
          return reject(error);
        }

        resolve({
          fileUrl: result.secure_url,
          fileName: safeOriginalName,
          fileType: isImage ? "image" : isAudio ? "audio" : ext.replace(".", "") || "document",
          fileSize: result.bytes || buffer.length,
          format: result.format || ext.replace(".", ""),
          publicId: result.public_id,
          resourceType: result.resource_type || resourceType,
        });
      }
    );

    uploadStream.end(buffer);
  });
};

module.exports = {
  upload,
  uploadBufferToCloudinary,
  MAX_FILE_SIZE,
};
