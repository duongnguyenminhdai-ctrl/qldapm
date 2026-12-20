import { io } from "socket.io-client";
import { getAuthToken } from "./api";

/**
 * Socket.io client — kết nối tới NEXT_PUBLIC_SOCKET_URL.
 * Singleton: tái sử dụng cùng một kết nối trong suốt phiên làm việc trên browser.
 */

const SOCKET_URL =
  process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:5000";

let socketInstance = null;
let lastConnectedToken = null;

/**
 * Lấy (hoặc tạo) instance Socket.io.
 * Chỉ chạy trên client (browser).
 */
export function getSocket() {
  if (typeof window === "undefined") {
    return null;
  }

  if (!socketInstance) {
    socketInstance = io(SOCKET_URL, {
      autoConnect: false,
      withCredentials: true,
      auth: (cb) => {
        cb({ token: getAuthToken() });
      },
      // Dùng polling -> tự động nâng cấp websocket giúp điện thoại 4G/NAT kết nối tức thì, không bị treo timeout
      transports: ["polling", "websocket"],
      upgrade: true,
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 3000,
      timeout: 10000,
    });
  }

  return socketInstance;
}

/**
 * Kết nối socket nếu chưa connected.
 */
export function connectSocket() {
  const socket = getSocket();
  if (socket) {
    const token = getAuthToken();
    // Giữ callback động để mọi lần auto-reconnect luôn mang JWT mới nhất
    socket.auth = (cb) => {
      cb({ token: getAuthToken() });
    };
    // Nếu socket đã kết nối trước khi đăng nhập (ẩn danh) hoặc vừa đổi tài khoản -> kết nối lại với JWT mới
    if (token && socket.connected && lastConnectedToken !== token) {
      lastConnectedToken = token;
      socket.disconnect();
      socket.connect();
      return socket;
    }
    if (!socket.connected) {
      lastConnectedToken = token || null;
      socket.connect();
    }
  }
  return socket;
}

/**
 * Ngắt kết nối và dọn instance (ví dụ khi logout).
 */
export function disconnectSocket() {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
  lastConnectedToken = null;
}

export { SOCKET_URL };
