require("dotenv").config();

process.on("unhandledRejection", (reason, promise) => {
  console.error("[Process Guard] Unhandled Rejection phát sinh:", reason);
});

process.on("uncaughtException", (error) => {
  console.error("[Process Guard] Uncaught Exception phát sinh:", error);
});

const http = require("http");
const express = require("express");
const cors = require("cors");
const compression = require("compression");
const mongoose = require("mongoose");
const { Server } = require("socket.io");

const connectDB = require("./src/config/db");
const { mountApiRoutes } = require("./src/routes/index");
const seedSuperAdmin = require("./src/utils/seedAdmin");
const { notFound, errorHandler } = require("./src/middlewares/errorMiddleware");
const { securityHeaders } = require("./src/middlewares/securityMiddleware");
const { correlationMiddleware, getActiveRequestsSnapshot } = require("./src/utils/correlation");
const initSocket = require("./src/sockets/index");
const { setIo } = require("./src/config/socketInstance");

const PORT = process.env.PORT || 5000;
const CLIENT_URL = process.env.CLIENT_URL || "http://localhost:3000";

const startServer = async () => {
  try {
    await connectDB();
    await seedSuperAdmin();

    // Dọn dẹp triệt để các phòng tồn đọng / mồ côi (0 người) từ phiên trước khi khởi động
    const { cleanupStaleRoomsOnStartup } = require("./src/utils/roomCleanup");
    await cleanupStaleRoomsOnStartup();

    const app = express();
    const rawTrustProxy = process.env.TRUST_PROXY;
    const trustProxySetting =
      rawTrustProxy === undefined
        ? 1
        : rawTrustProxy === "false" || rawTrustProxy === "0"
        ? false
        : rawTrustProxy === "true"
        ? 1
        : Number.isNaN(Number(rawTrustProxy))
        ? rawTrustProxy
        : Number(rawTrustProxy);
    app.set("trust proxy", trustProxySetting);

    // Áp dụng HTTP Security Headers & Request Correlation Tracing
    app.use(securityHeaders);
    app.use(correlationMiddleware("vsr-backend"));

    // Hỗ trợ linh hoạt các port client (3000, 3001, 3002...), Vercel domains và CLIENT_URL (danh sách cách nhau bởi dấu phẩy)
    const allowedOrigins = CLIENT_URL.split(",").map((url) => url.trim());
    const isOriginAllowed = (origin) => {
      if (!origin) return true;
      if (allowedOrigins.includes(origin)) return true;
      if (/^http:\/\/localhost(:\d+)?$/.test(origin)) return true;
      if (/^http:\/\/127\.0\.0\.1(:\d+)?$/.test(origin)) return true;
      try {
        const parsed = new URL(origin);
        if (parsed.hostname.endsWith(".vercel.app")) return true;
      } catch (e) {
        // origin không hợp lệ
      }
      return false;
    };

    app.use(
      cors({
        origin: (origin, callback) => {
          if (isOriginAllowed(origin)) {
            callback(null, true);
          } else {
            callback(new Error(`CORS blocked for origin: ${origin}`));
          }
        },
        credentials: true,
        methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization", "X-Correlation-Id"],
        exposedHeaders: ["x-refreshed-token", "X-Correlation-Id"],
      })
    );

    // Kích hoạt nén phản hồi HTTP Gzip/Deflate để giảm kích thước payload đến 70%
    app.use(
      compression({
        threshold: 1024, // Chỉ nén các phản hồi từ 1KB trở lên
      })
    );

    app.use(express.json({ limit: "10mb" }));
    app.use(express.urlencoded({ extended: true, limit: "10mb" }));

    app.get("/", (req, res) => {
      res.status(200).json({
        success: true,
        message: "Virtual Study Room API đang chạy.",
        version: "1.0.0",
      });
    });

    app.get("/api/health", (req, res) => {
      const dbState = mongoose.connection.readyState;
      const mem = process.memoryUsage();
      res.status(200).json({
        success: true,
        message: "OK",
        dbReady: dbState === 1,
        dbState,
        uptimeSeconds: Math.round(process.uptime()),
        commit: (process.env.RENDER_GIT_COMMIT || "").slice(0, 7) || null,
        memoryMB: {
          heapUsed: Math.round((mem.heapUsed / 1048576) * 10) / 10,
          heapTotal: Math.round((mem.heapTotal / 1048576) * 10) / 10,
          rss: Math.round((mem.rss / 1048576) * 10) / 10,
        },
        timestamp: new Date().toISOString(),
      });
    });

    mountApiRoutes(app);

    app.use(notFound);
    app.use(errorHandler);

    const httpServer = http.createServer(app);

    const io = new Server(httpServer, {
      cors: {
        origin: (origin, callback) => {
          if (isOriginAllowed(origin)) {
            callback(null, true);
          } else {
            callback(new Error(`CORS blocked for origin: ${origin}`));
          }
        },
        methods: ["GET", "POST"],
        credentials: true,
      },
      transports: ["websocket", "polling"],
      pingTimeout: 10000,
      pingInterval: 8000,
    });

    initSocket(io);
    setIo(io); // Đăng ký singleton để controller dùng được

    httpServer.listen(PORT, () => {
      console.log(`[Server] Đang lắng nghe tại http://localhost:${PORT}`);
      console.log(`[Server] CORS origin: ${CLIENT_URL}`);

      if (process.env.NODE_ENV !== "test") {
        let expectedTick = Date.now() + 2000;
        let prevHeapUsed = process.memoryUsage().heapUsed;
        const perfWatch = setInterval(() => {
          const now = Date.now();
          const lagMs = Math.max(0, now - expectedTick);
          expectedTick = now + 2000;
          const mem = process.memoryUsage();
          const heapUsedMB = Math.round((mem.heapUsed / 1048576) * 10) / 10;
          const heapDeltaMB = Math.round(((mem.heapUsed - prevHeapUsed) / 1048576) * 10) / 10;
          const rssMB = Math.round((mem.rss / 1048576) * 10) / 10;
          prevHeapUsed = mem.heapUsed;
          if (lagMs >= 500 || heapDeltaMB >= 30) {
            console.warn(
              `[PerfWatch] lagMs=${lagMs} heapUsedMB=${heapUsedMB} heapDeltaMB=${heapDeltaMB} rssMB=${rssMB} activeHttp=${JSON.stringify(getActiveRequestsSnapshot())}`
            );
          }
        }, 2000);
        if (typeof perfWatch.unref === "function") perfWatch.unref();
      }
    });

    const shutdown = () => {
      httpServer.close(() => {
        process.exit(0);
      });
      setTimeout(() => process.exit(0), 1000);
    };

    process.once("SIGTERM", shutdown);
    process.once("SIGINT", shutdown);
  } catch (error) {
    console.error("[Server] Không thể khởi động server:");
    console.error(`         ${error.message}`);
    process.exit(1);
  }
};

startServer();
