const dns = require("dns");
const mongoose = require("mongoose");

/**
 * Một số môi trường Windows từ chối querySrv của Node (ECONNREFUSED).
 * Chỉ ép DNS công cộng trên Windows, giữ DNS nội bộ mặc định trên Linux (Render).
 */
if (process.platform === "win32") {
  dns.setServers(["8.8.8.8", "1.1.1.1"]);
}

let listenersBound = false;
let keepaliveTimer = null;

const startKeepalivePing = () => {
  if (keepaliveTimer) return;
  keepaliveTimer = setInterval(() => {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) return;
    try {
      Promise.resolve(mongoose.connection.db.admin().ping()).catch((err) => {
        console.warn("[DB] Keepalive ping failed:", err?.message || err);
      });
    } catch (err) {
      console.warn("[DB] Keepalive ping error:", err?.message || err);
    }
  }, 25000);
  if (typeof keepaliveTimer.unref === "function") {
    keepaliveTimer.unref();
  }
};

/**
 * Kết nối MongoDB qua Mongoose bằng process.env.MONGO_URI.
 * Gọi một lần trước khi server.listen.
 */
const connectDB = async () => {
  const uri = process.env.MONGO_URI;

  if (!uri) {
    console.error(
      "[DB] Thiếu biến môi trường MONGO_URI. Kiểm tra file .env (xem .env.example)."
    );
    throw new Error("MONGO_URI is not defined");
  }

  if (!listenersBound) {
    listenersBound = true;
    mongoose.connection.on("disconnected", () => {
      console.warn("[DB] ⚠️ MongoDB disconnected.");
    });
    mongoose.connection.on("reconnected", () => {
      console.log("[DB] ✅ MongoDB reconnected.");
    });
    mongoose.connection.on("error", (err) => {
      console.error("[DB] ❌ MongoDB connection error:", err.message);
    });
  }

  try {
    const conn = await mongoose.connect(uri, {
      maxPoolSize: 10,
      minPoolSize: 1, // Giữ 1 kết nối nóng kết hợp keepalive ping 25s
      maxIdleTimeMS: 25000, // Chủ động thu hồi socket nhàn rỗi trước ngưỡng NAT drop
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000,
      socketTimeoutMS: 10000, // Tự giải phóng nhanh nếu TCP bị rớt âm thầm
      heartbeatFrequencyMS: 10000,
    });
    startKeepalivePing();
    console.log(
      `✅ MongoDB Connected... Host: ${conn.connection.host} | DB: ${conn.connection.name}`
    );
    return conn;
  } catch (error) {
    console.error("❌ MongoDB connection failed:");
    console.error(`   Message: ${error.message}`);
    if (error.name) {
      console.error(`   Name: ${error.name}`);
    }
    if (error.reason) {
      console.error(`   Reason: ${error.reason}`);
    }
    if (error.code) {
      console.error(`   Code: ${error.code}`);
    }
    throw error;
  }
};

module.exports = connectDB;
