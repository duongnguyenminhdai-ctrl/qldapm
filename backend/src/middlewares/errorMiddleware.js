const errorHandler = (err, req, res, next) => {
  const errStatus = Number(err.statusCode || err.status);
  let statusCode =
    Number.isInteger(errStatus) && errStatus >= 400 && errStatus < 600
      ? errStatus
      : res.statusCode !== 200
        ? res.statusCode
        : 500;
  let message = err.message || "Lỗi máy chủ nội bộ";

  if (err.name === "MulterError") {
    if (err.code === "LIMIT_FILE_SIZE") {
      statusCode = 413;
      message = "Dung lượng tệp vượt quá giới hạn tối đa 15MB.";
    } else {
      statusCode = 400;
    }
  } else if (err.name === "CastError") {
    statusCode = 400;
    message = `Dữ liệu hoặc mã định danh không hợp lệ: ${err.value}`;
  } else if (err.name === "ValidationError") {
    statusCode = 400;
    message = Object.values(err.errors || {}).map((val) => val.message).join(", ");
  }

  console.error(`[Error] ${req.method} ${req.originalUrl} (${statusCode}):`, message);

  res.status(statusCode).json({
    success: false,
    message,
    stack: process.env.NODE_ENV === "production" ? undefined : err.stack,
  });
};

const notFound = (req, res, next) => {
  const error = new Error(`Không tìm thấy: ${req.originalUrl}`);
  res.status(404);
  next(error);
};

module.exports = { errorHandler, notFound };
