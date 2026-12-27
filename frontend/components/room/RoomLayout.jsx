"use client";

import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import {
  Check,
  Copy,
  Link2,
  Users,
  AlertCircle,
  X,
  Award,
  QrCode,
  ShieldCheck,
  Lock,
  Unlock,
  Sun,
  Moon,
  ArrowRightLeft,
  Laptop,
  PictureInPicture2,
  Video,
  VideoOff,
  Mic,
  MicOff,
  Cast,
  ArrowLeft,
  MoreVertical,
  LayoutGrid,
  Volume2,
  VolumeX,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ICON_STROKE } from "@/lib/constants";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  useLocalParticipant,
  useRoomContext,
} from "@livekit/components-react";
import { RoomEvent, VideoPresets } from "livekit-client";
import { LiveKitVideoStage } from "@/components/room/LiveKitVideoStage";

const ChessStage = dynamic(
  () => import("@/components/chess/ChessStage").then((mod) => mod.ChessStage || mod.default || mod),
  {
    ssr: false,
    loading: () => (
      <div className="flex items-center justify-center h-96 text-[#8B622D] dark:text-[#c3a47b] font-medium">
        Đang tải bàn cờ...
      </div>
    ),
  }
);
import { FloatingDock } from "@/components/room/FloatingDock";
import { RoomSidePanel } from "@/components/room/RoomSidePanel";
import { RoomToastContainer, useRoomToast } from "@/components/room/RoomToast";
import { Whiteboard } from "@/components/room/Whiteboard";
import { connectSocket } from "@/lib/socket";
import { getStoredUser, getAuthToken, livekitApi, uploadApi } from "@/lib/api";
import PricingModal from "@/components/payment/PricingModal";
import TitlesModal from "@/components/titles/TitlesModal";
import { TranscriptionOverlay } from "@/components/room/TranscriptionOverlay";
import { LiveKitSpeechBridge } from "@/components/room/LiveKitSpeechBridge";
import { FloatingReactions, useFloatingReactions } from "@/components/room/FloatingReactions";
import { RoomNotificationBell } from "@/components/room/RoomNotificationBell";
import { RoomQRCodeModal } from "@/components/room/RoomQRCodeModal";
import { FocusStatusSelector } from "@/components/room/FocusStatusWidget";
import { RoomMeetPiP } from "@/components/room/RoomMeetPiP";
import { RoomLayoutSettingsModal } from "@/components/room/RoomLayoutSettingsModal";

/**
 * Âm báo nhẹ hai âm sắc khi có người xin vào phòng (Web Audio API synth)
 */
function playJoinRequestChime() {
  try {
    if (typeof window === "undefined") return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, now); // D5
    osc.frequency.setValueAtTime(880.0, now + 0.12); // A5

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.4);
  } catch (_) {}
}

/**
 * Định danh duy nhất cho từng tab trình duyệt (tồn tại nguyên vẹn qua F5 / reload)
 */
function getTabSessionId() {
  if (typeof window === "undefined") return "";
  try {
    let tid = window.sessionStorage.getItem("vsr_tab_id");
    if (!tid) {
      tid = "tab_" + Math.random().toString(36).slice(2, 10) + "_" + Date.now().toString(36);
      window.sessionStorage.setItem("vsr_tab_id", tid);
    }
    return tid;
  } catch (_) {
    return "";
  }
}

/**
 * Chuyển dữ liệu participant từ API sang định dạng member cho UI
 */
function participantToMember(p, hostId, currentUserId, raisedHands, focusStatuses) {
  const u = p.userId || p;
  const id = String(u._id || u.id || p.userId || (typeof p === "string" ? p : ""));
  const hostIdStr = String(hostId?._id || hostId?.id || hostId || "");
  const currentUserIdStr = String(currentUserId || "");

  const isHandRaised = Boolean(
    p.isHandRaised !== undefined
      ? p.isHandRaised
      : raisedHands && (raisedHands[id]?.isHandRaised ?? raisedHands[id])
  );

  const focusStatus =
    p.focusStatus !== undefined
      ? p.focusStatus
      : focusStatuses && focusStatuses[id]
      ? focusStatuses[id]
      : null;

  return {
    id,
    name: u.name || (id === currentUserIdStr ? "Bạn" : "Người dùng"),
    email: u.email || "",
    avatar: u.avatar || "",
    isHost: Boolean(id && hostIdStr && id === hostIdStr),
    isYou: Boolean(id && currentUserIdStr && id === currentUserIdStr),
    isPro: Boolean(u.isPro || false),
    equippedTitle: u.equippedTitle || u.title || "Nhập môn học giả",
    isTitleVisible:
      p.isTitleVisible !== undefined
        ? p.isTitleVisible
        : u.isTitleVisible !== undefined
          ? u.isTitleVisible
          : true,
    isHandRaised,
    focusStatus,
    micOn: false,
    cameraOn: false,
    isSpeaking: false,
  };
}

/**
 * Khử trùng danh sách thành viên theo ID, giữ lại phần tử đầu tiên gặp
 * Merge micOn/cameraOn/isHandRaised/focusStatus từ bản có sẵn nếu xuất hiện bản sao
 */
function dedupeMembers(list) {
  if (!Array.isArray(list)) return [];
  const byId = new Map();

  for (const m of list) {
    if (!m || !m.id) continue;
    const key = String(m.id);
    if (byId.has(key)) {
      const existing = byId.get(key);
      byId.set(key, {
        ...existing,
        ...m,
        isHost: Boolean(existing.isHost || m.isHost),
        isYou: Boolean(existing.isYou || m.isYou),
        isPro: Boolean(existing.isPro || m.isPro),
        isTitleVisible:
          m.isTitleVisible !== undefined
            ? m.isTitleVisible
            : existing.isTitleVisible,
        isHandRaised:
          m.isHandRaised !== undefined
            ? m.isHandRaised
            : existing.isHandRaised,
        focusStatus: m.focusStatus || existing.focusStatus,
        micOn: m.micOn || existing.micOn,
        cameraOn: m.cameraOn || existing.cameraOn,
      });
    } else {
      byId.set(key, { ...m });
    }
  }

  // Khử trùng cấp 2: Theo email và normalized name để triệt tiêu tài khoản bóng ma / 1 người hiển thị 2 lần
  const result = [];
  const seenEmails = new Map(); // email -> index in result
  const seenNames = new Map();  // name -> index in result

  for (const m of byId.values()) {
    const emailKey = m.email ? String(m.email).trim().toLowerCase() : "";
    const nameKey = m.name ? String(m.name).trim().toLowerCase() : "";

    let matchIdx = -1;
    if (emailKey && seenEmails.has(emailKey)) {
      matchIdx = seenEmails.get(emailKey);
    } else if (nameKey && seenNames.has(nameKey)) {
      const prevMember = result[seenNames.get(nameKey)];
      // Nếu 1 trong 2 là Host, hoặc có cùng danh hiệu, hoặc 1 trong 2 là isYou: chắc chắn là cùng 1 người
      if (
        m.isHost ||
        prevMember.isHost ||
        m.isYou ||
        prevMember.isYou ||
        (m.equippedTitle && m.equippedTitle === prevMember.equippedTitle)
      ) {
        matchIdx = seenNames.get(nameKey);
      }
    }

    if (matchIdx >= 0) {
      const existing = result[matchIdx];
      result[matchIdx] = {
        ...existing,
        ...m,
        id: existing.isHost ? existing.id : (m.isHost ? m.id : existing.id),
        isHost: Boolean(existing.isHost || m.isHost),
        isYou: Boolean(existing.isYou || m.isYou),
        isPro: Boolean(existing.isPro || m.isPro),
        micOn: existing.micOn || m.micOn,
        cameraOn: existing.cameraOn || m.cameraOn,
        isHandRaised: existing.isHandRaised || m.isHandRaised,
        focusStatus: existing.focusStatus || m.focusStatus,
        isTitleVisible: existing.isTitleVisible !== undefined ? existing.isTitleVisible : m.isTitleVisible,
      };
    } else {
      const newIdx = result.length;
      result.push(m);
      if (emailKey) seenEmails.set(emailKey, newIdx);
      if (nameKey) seenNames.set(nameKey, newIdx);
    }
  }

  return result;
}

/**
 * LiveKitRemoteMuteController lắng nghe lệnh tắt mic từ Host và tắt microphone track của WebRTC
 */
function LiveKitRemoteMuteController({ onRegisterMuteHandler }) {
  const { localParticipant } = useLocalParticipant();

  useEffect(() => {
    if (onRegisterMuteHandler) {
      onRegisterMuteHandler(async () => {
        if (localParticipant) {
          try {
            await localParticipant.setMicrophoneEnabled(false);
          } catch (err) {
            console.warn("[LiveKit] Lỗi khi tắt mic từ xa:", err);
          }
        }
      });
    }
  }, [localParticipant, onRegisterMuteHandler]);

  return null;
}

/**
 * LiveKitParticipantSyncBridge:
 * Đồng bộ tức thì (<300ms) sự kiện thành viên vào/thoát từ LiveKit SFU (edge gần người dùng)
 * giúp mobile vào phòng hiện khung camera + tên ngay khi có tiếng, và khi thiết bị thoát/rớt mạng
 * các user khác thấy rời phòng & thông báo nhanh thay vì chờ Socket.io timeout 15-30s.
 */
function LiveKitParticipantSyncBridge({
  onRoomReady,
  onRemoteParticipantJoined,
  onRemoteParticipantLeft,
}) {
  const lkRoom = useRoomContext();
  const pendingLeaveTimersRef = useRef(new Map());
  const onJoinedRef = useRef(onRemoteParticipantJoined);
  const onLeftRef = useRef(onRemoteParticipantLeft);
  onJoinedRef.current = onRemoteParticipantJoined;
  onLeftRef.current = onRemoteParticipantLeft;

  useEffect(() => {
    if (onRoomReady) onRoomReady(lkRoom || null);
    return () => {
      if (onRoomReady) onRoomReady(null);
    };
  }, [lkRoom, onRoomReady]);

  useEffect(() => {
    if (!lkRoom) return;

    const parseBaseId = (participant) => {
      if (!participant) return "";
      let meta = null;
      if (participant.metadata) {
        try {
          meta = JSON.parse(participant.metadata);
        } catch (_) {}
      }
      const rawId = meta?.userId || participant.identity || "";
      return String(rawId).split("_dev_")[0];
    };

    const parseMeta = (participant) => {
      if (!participant?.metadata) return {};
      try {
        return JSON.parse(participant.metadata) || {};
      } catch (_) {
        return {};
      }
    };

    const handleConnected = (participant) => {
      const baseId = parseBaseId(participant);
      if (!baseId) return;
      if (pendingLeaveTimersRef.current.has(baseId)) {
        clearTimeout(pendingLeaveTimersRef.current.get(baseId));
        pendingLeaveTimersRef.current.delete(baseId);
      }
      const meta = parseMeta(participant);
      onJoinedRef.current?.({
        id: baseId,
        name: participant.name || "Thành viên",
        avatar: meta.avatar || "",
        isPro: Boolean(meta.isPro),
        equippedTitle: meta.equippedTitle || meta.title || "Nhập môn học giả",
        title: meta.title || "Học viên",
        isTitleVisible: meta.isTitleVisible !== undefined ? meta.isTitleVisible : true,
      });
    };

    const handleDisconnected = (participant) => {
      const baseId = parseBaseId(participant);
      if (!baseId) return;
      const displayName = participant.name || "Thành viên";

      if (pendingLeaveTimersRef.current.has(baseId)) {
        clearTimeout(pendingLeaveTimersRef.current.get(baseId));
      }

      // Chờ 1.2s chống báo giả khi WebRTC chớp nhẹ, sau đó nếu vẫn không còn trên LiveKit -> cập nhật rời phòng ngay
      const timer = setTimeout(() => {
        pendingLeaveTimersRef.current.delete(baseId);
        let stillInLiveKit = false;
        try {
          for (const remote of lkRoom.remoteParticipants.values()) {
            if (parseBaseId(remote) === baseId) {
              stillInLiveKit = true;
              break;
            }
          }
        } catch (_) {}

        if (!stillInLiveKit) {
          onLeftRef.current?.({ userId: baseId, name: displayName });
        }
      }, 1200);

      pendingLeaveTimersRef.current.set(baseId, timer);
    };

    lkRoom.on(RoomEvent.ParticipantConnected, handleConnected);
    lkRoom.on(RoomEvent.ParticipantDisconnected, handleDisconnected);

    // Đồng bộ ngay các remote participant đã có sẵn trên LiveKit lúc vừa kết nối xong
    try {
      for (const remote of lkRoom.remoteParticipants.values()) {
        handleConnected(remote);
      }
    } catch (_) {}

    return () => {
      lkRoom.off(RoomEvent.ParticipantConnected, handleConnected);
      lkRoom.off(RoomEvent.ParticipantDisconnected, handleDisconnected);
      for (const t of pendingLeaveTimersRef.current.values()) {
        clearTimeout(t);
      }
      pendingLeaveTimersRef.current.clear();
    };
  }, [lkRoom]);

  return null;
}

/**
 * LiveKitDockBridge kết nối các nút trên FloatingDock trực tiếp với LiveKit WebRTC tracks
 */
function LiveKitDockBridge({
  panelOpen,
  onTogglePanel,
  onToggleAITutor,
  isAITutorOpen,
  whiteboardOpen,
  onToggleWhiteboard,
  onLeave,
  screenSharing,
  onToggleScreenState,
  onPermissionError,
  transcriptionOn,
  onToggleTranscription,
  isPro,
  onUpgradeClick,
  isHandRaised,
  onToggleHand,
  onSendReaction,
  isHost = false,
  participantsCount = 1,
  isPipActive = false,
  onTogglePip,
  onOpenLayoutSettings,
}) {
  const {
    isMicrophoneEnabled,
    isCameraEnabled,
    isScreenShareEnabled,
    localParticipant,
  } = useLocalParticipant();

  const handleToggleMic = async () => {
    if (!localParticipant) return;
    try {
      await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
    } catch (err) {
      console.warn("[LiveKit] Mic error:", err.name, err.message);
      if (err.name === "NotAllowedError" || err.message?.includes("Permission denied")) {
        if (onPermissionError) {
          onPermissionError(
            "Microphone bị chặn quyền truy cập. Vui lòng bấm vào biểu tượng camera/ổ khóa trên thanh địa chỉ trình duyệt và chọn 'Cho phép'."
          );
        }
      }
    }
  };

  const handleToggleCamera = async () => {
    if (!localParticipant) return;
    try {
      await localParticipant.setCameraEnabled(!isCameraEnabled);
    } catch (err) {
      console.warn("[LiveKit] Camera error:", err.name, err.message);
      if (err.name === "NotAllowedError" || err.message?.includes("Permission denied")) {
        if (onPermissionError) {
          onPermissionError(
            "Camera bị chặn quyền truy cập. Vui lòng bấm vào biểu tượng camera/ổ khóa trên thanh địa chỉ trình duyệt và chọn 'Cho phép'."
          );
        }
      }
    }
  };

  const handleToggleScreen = async () => {
    if (!localParticipant) return;
    try {
      const next = !isScreenShareEnabled;
      await localParticipant.setScreenShareEnabled(next);
      if (onToggleScreenState) onToggleScreenState(next);
    } catch (err) {
      console.warn("[LiveKit] Screen share error:", err.name, err.message);
      // Khi người dùng bấm Cancel trong dialog chia sẻ màn hình thì không coi là lỗi
      if (err.name !== "NotAllowedError") {
        if (onPermissionError) {
          onPermissionError("Không thể kích hoạt chia sẻ màn hình.");
        }
      }
    }
  };

  return (
    <FloatingDock
      micOn={isMicrophoneEnabled}
      cameraOn={isCameraEnabled}
      screenSharing={isScreenShareEnabled || screenSharing}
      panelOpen={panelOpen}
      onToggleMic={handleToggleMic}
      onToggleCamera={handleToggleCamera}
      onToggleScreen={handleToggleScreen}
      onTogglePanel={onTogglePanel}
      onToggleAITutor={onToggleAITutor}
      isAITutorOpen={isAITutorOpen}
      whiteboardOpen={whiteboardOpen}
      onToggleWhiteboard={onToggleWhiteboard}
      onLeave={onLeave}
      transcriptionOn={transcriptionOn}
      onToggleTranscription={onToggleTranscription}
      isPro={isPro}
      onUpgradeClick={onUpgradeClick}
      isHandRaised={isHandRaised}
      onToggleHand={onToggleHand}
      onSendReaction={onSendReaction}
      isHost={isHost}
      participantsCount={participantsCount}
      isPipActive={isPipActive}
      onTogglePip={onTogglePip}
      onOpenLayoutSettings={onOpenLayoutSettings}
    />
  );
}

/**
 * RoomLayout tích hợp Socket.io realtime và LiveKit Cloud audio/video/screen call
 * Dials: DESIGN_VARIANCE 5 / MOTION_INTENSITY 3 / VISUAL_DENSITY 4
 */
export default function RoomLayout({ roomCode, initialRoom }) {
  const router = useRouter();
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const { theme, setTheme, resolvedTheme } = useTheme();
  const currentTheme = resolvedTheme || theme || "dark";
  const isDark = isMounted ? currentTheme === "dark" : true;

  const [room, setRoom] = useState(initialRoom);

  // Hook quản lý thông báo Toast và Ref socket phòng học (khai báo sớm để tránh TDZ)
  const { toasts, addToast, dismissToast } = useRoomToast();
  const socketRef = useRef(null);

  // Lấy thông tin user hiện tại từ localStorage
  const currentUser = getStoredUser();
  const currentUserId = currentUser?.id || currentUser?._id;
  const hostId = String(
    room?.hostId?._id || room?.hostId || initialRoom?.hostId?._id || initialRoom?.hostId || ""
  );
  const isHost = Boolean(hostId && currentUserId && String(hostId) === String(currentUserId));

  // State kết nối LiveKit Cloud
  const [livekitToken, setLivekitToken] = useState(null);
  const [livekitUrl, setLivekitUrl] = useState(
    process.env.NEXT_PUBLIC_LIVEKIT_URL || "wss://qldapm-pc4nrudr.livekit.cloud"
  );

  const [members, setMembers] = useState(() => {
    let list = [];
    if (initialRoom?.participants && Array.isArray(initialRoom.participants)) {
      list = initialRoom.participants.map((p) =>
        participantToMember(p, hostId, currentUserId)
      );
    }

    // Luôn đảm bảo user hiện tại có mặt trong danh sách hiển thị của chính họ
    if (currentUser && currentUserId) {
      const savedTitleVis =
        typeof window !== "undefined"
          ? (window.localStorage.getItem("vsr_show_title") ??
            window.localStorage.getItem("vsr_show_nickname"))
          : null;
      const isSelfTitleVisible =
        savedTitleVis !== null ? savedTitleVis === "true" : true;

      const selfEntry = {
        id: String(currentUserId),
        name: currentUser.name || "Bạn",
        email: currentUser.email || "",
        avatar: currentUser.avatar || "",
        isHost: String(currentUserId) === String(hostId),
        isYou: true,
        isPro: Boolean(currentUser.isPro || false),
        equippedTitle:
          currentUser.equippedTitle || currentUser.title || "Nhập môn học giả",
        isTitleVisible: isSelfTitleVisible,
        micOn: false,
        cameraOn: false,
        isSpeaking: false,
      };
      list.push(selfEntry);
    }
    // Khử trùng ngay từ đầu (initialRoom.participants có thể đã chứa user hiện tại)
    return dedupeMembers(list);
  });

  const [screenSharing, setScreenSharing] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState("chat");
  const [whiteboardOpen, setWhiteboardOpen] = useState(false);
  const [focusMinutes, setFocusMinutes] = useState([25]);
  const [pomodoro, setPomodoro] = useState({
    duration: 1500,
    remaining: 1500,
    isRunning: false,
    mode: "focus",
  });
  const [messages, setMessages] = useState([]);
  const [roomFiles, setRoomFiles] = useState([]);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [permissionError, setPermissionError] = useState("");
  const [transcriptionOn, setTranscriptionOn] = useState(false);
  const [roomHasActiveTranscription, setRoomHasActiveTranscription] = useState(false);
  const [isSessionEnded, setIsSessionEnded] = useState(false);
  const [aloneCountdown, setAloneCountdown] = useState(null); // { remainingSeconds, expiresAt }
  const transcriptionOnRef = useRef(transcriptionOn);
  useEffect(() => {
    transcriptionOnRef.current = transcriptionOn;
  }, [transcriptionOn]);

  // Bộ đếm ngược khi phòng chỉ còn đúng 1 người duy nhất (Empty Room Timeout)
  useEffect(() => {
    if (!aloneCountdown || aloneCountdown.remainingSeconds <= 0) return;
    const interval = setInterval(() => {
      setAloneCountdown((prev) => {
        if (!prev) return null;
        if (prev.remainingSeconds <= 1) {
          clearInterval(interval);
          return { ...prev, remainingSeconds: 0 };
        }
        return { ...prev, remainingSeconds: prev.remainingSeconds - 1 };
      });
    }, 1000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aloneCountdown?.expiresAt, aloneCountdown === null]);

  const handleStayAlone = useCallback(() => {
    const socket = socketRef.current;
    if (socket && socket.connected && roomCode) {
      socket.emit("room:stay-alone", { roomCode });
    }
    setAloneCountdown({
      remainingSeconds: 600,
      expiresAt: Date.now() + 600 * 1000,
    });
    addToast({
      type: "focus",
      title: "Đã gia hạn phiên học",
      body: "Bộ đếm thời gian phòng 1 người đã được làm mới lại 10:00.",
    });
  }, [roomCode, addToast]);

  const [isPricingOpen, setIsPricingOpen] = useState(false);
  const [isTitlesModalOpen, setIsTitlesModalOpen] = useState(false);
  const [isQRModalOpen, setIsQRModalOpen] = useState(false);
  const [isPipActive, setIsPipActive] = useState(false);
  const [autoPipEnabled, setAutoPipEnabled] = useState(true);

  // Quản lý Điều chỉnh chế độ xem (Google Meet Change Layout)
  const [isLayoutSettingsOpen, setIsLayoutSettingsOpen] = useState(false);
  const [layoutMode, setLayoutMode] = useState(() => {
    if (typeof window === "undefined") return "auto";
    return window.localStorage.getItem("vsr_meet_layout_mode") || "auto";
  });
  const [maxTiles, setMaxTiles] = useState(() => {
    if (typeof window === "undefined") return 16;
    const saved = parseInt(window.localStorage.getItem("vsr_meet_max_tiles"), 10);
    return !isNaN(saved) && saved > 0 ? saved : 16;
  });
  const [hideNonVideo, setHideNonVideo] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem("vsr_meet_hide_non_video") === "true";
  });
  const [pinnedMemberId, setPinnedMemberId] = useState(null);

  const handleLayoutModeChange = useCallback((mode) => {
    setLayoutMode(mode);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("vsr_meet_layout_mode", mode);
    }
    const modeNames = {
      auto: "Tự động (linh động)",
      grid: "Ô (cũ)",
      spotlight: "Tiêu điểm",
      sidebar: "Thanh bên",
    };
    addToast({
      type: "info",
      title: "Đã đổi chế độ xem",
      body: `Đã chuyển sang: ${modeNames[mode] || mode}. Đã lưu cho các cuộc họp về sau.`,
    });
  }, [addToast]);

  const handleMaxTilesChange = useCallback((val) => {
    setMaxTiles(val);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("vsr_meet_max_tiles", String(val));
    }
  }, []);

  const handleHideNonVideoChange = useCallback((val) => {
    setHideNonVideo(val);
    if (typeof window !== "undefined") {
      window.localStorage.setItem("vsr_meet_hide_non_video", String(val));
    }
  }, []);

  useEffect(() => {
    const handleOpenLayoutModal = () => setIsLayoutSettingsOpen(true);
    window.addEventListener("vsr:open-layout-settings", handleOpenLayoutModal);
    return () => window.removeEventListener("vsr:open-layout-settings", handleOpenLayoutModal);
  }, []);
  // Tạm ẩn các user vừa rời phòng khỏi LiveKit fallback trong 15s để tránh dựng lại ô video "ma"
  const [recentlyLeftIds, setRecentlyLeftIds] = useState({});
  const recentlyLeftTimersRef = useRef(new Map());
  const recentlyLeftAtRef = useRef(new Map());
  const livekitRoomRef = useRef(null);
  const lastMembersSyncReqAtRef = useRef(0);
  const handleLiveKitRoomReady = useCallback((lkRoom) => {
    livekitRoomRef.current = lkRoom;
  }, []);

  const markUserRecentlyLeft = useCallback((id) => {
    const key = String(id || "");
    if (!key) return;
    recentlyLeftAtRef.current.set(key, Date.now());
    setRecentlyLeftIds((prev) => (prev[key] ? prev : { ...prev, [key]: Date.now() }));
    const existingTimer = recentlyLeftTimersRef.current.get(key);
    if (existingTimer) clearTimeout(existingTimer);
    const t = setTimeout(() => {
      recentlyLeftTimersRef.current.delete(key);
      recentlyLeftAtRef.current.delete(key);
      setRecentlyLeftIds((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }, 15000);
    recentlyLeftTimersRef.current.set(key, t);
  }, []);

  const clearUserRecentlyLeft = useCallback((id) => {
    const key = String(id || "");
    if (!key) return;
    recentlyLeftAtRef.current.delete(key);
    const existingTimer = recentlyLeftTimersRef.current.get(key);
    if (existingTimer) {
      clearTimeout(existingTimer);
      recentlyLeftTimersRef.current.delete(key);
    }
    setRecentlyLeftIds((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  useEffect(() => {
    const timersMap = recentlyLeftTimersRef.current;
    return () => {
      timersMap.forEach((t) => clearTimeout(t));
      timersMap.clear();
    };
  }, []);

  const hiddenLiveKitIds = useMemo(() => Object.keys(recentlyLeftIds), [recentlyLeftIds]);

  const [pendingMembers, setPendingMembers] = useState([]);
  const [isLocked, setIsLocked] = useState(Boolean(initialRoom?.isLocked));
  const [myFocusStatus, setMyFocusStatus] = useState(null);
  const [pinnedItem, setPinnedItem] = useState(null);
  const forceMuteActionRef = useRef(null);
  const emitJoinRef = useRef(null);
  const isPro = Boolean(currentUser?.isPro);

  // Quản lý độc quyền phiên học (Single Active Room Session / Switch to this device như Google Meet)
  const [deviceConflictData, setDeviceConflictData] = useState(null);
  const [isForceEvicted, setIsForceEvicted] = useState(false);
  const [evictedReason, setEvictedReason] = useState("");
  // Chế độ thiết bị phụ (Companion Mode chuẩn Google Meet): tự tắt loa & mic khi đồng thời tham gia
  const [isCompanionMode, setIsCompanionMode] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  // Chỉ kết nối LiveKit sau khi join-room xác nhận không xung đột (hoặc người dùng đã chọn chế độ)
  const [livekitJoinMode, setLivekitJoinMode] = useState(null); // null | "single" | "multi"
  const isMultiDeviceRef = useRef(false);
  const fetchedLivekitModeRef = useRef(null);

  // Quản lý trạng thái Giơ tay phát biểu & Thả cảm xúc nổi
  const [isHandRaised, setIsHandRaised] = useState(false);
  const { reactions, triggerReaction } = useFloatingReactions();

  // Tải danh sách tài liệu phòng học ban đầu
  useEffect(() => {
    if (!roomCode) return;
    uploadApi
      .getRoomFiles(roomCode)
      .then((res) => {
        if (res?.data?.files) {
          setRoomFiles(res.data.files);
        }
      })
      .catch((err) => {
        console.warn("Failed to fetch initial room files:", err);
      });
  }, [roomCode]);

  // Quản lý trạng thái bật/tắt hiển thị danh hiệu (lưu vào localStorage)
  const [showTitle, setShowTitle] = useState(() => {
    if (typeof window === "undefined") return true;
    const saved =
      window.localStorage.getItem("vsr_show_title") ??
      window.localStorage.getItem("vsr_show_nickname");
    return saved !== null ? saved === "true" : true;
  });

  const handleToggleTitle = useCallback(() => {
    setShowTitle((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        window.localStorage.setItem("vsr_show_title", String(next));
      }
      setMembers((prevMembers) =>
        prevMembers.map((m) =>
          m.isYou || String(m.id) === String(currentUserId)
            ? { ...m, isTitleVisible: next }
            : m
        )
      );
      if (socketRef.current) {
        socketRef.current.emit("room:toggle-title-visibility", {
          roomCode,
          isVisible: next,
          userId: currentUserId,
        });
      }
      return next;
    });
  }, [roomCode, currentUserId]);

  // Bật / tắt giơ tay phát biểu (Raise Hand)
  const handleToggleHand = useCallback(() => {
    const nextState = !isHandRaised;
    setIsHandRaised(nextState);

    setMembers((prevMembers) =>
      prevMembers.map((m) =>
        m.isYou || String(m.id) === String(currentUserId)
          ? { ...m, isHandRaised: nextState }
          : m
      )
    );

    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit("room:toggle-hand", {
        roomId: roomCode,
        roomCode,
        isHandRaised: nextState,
        userId: currentUserId,
        userName: currentUser?.name,
      });
    }
  }, [isHandRaised, roomCode, currentUserId, currentUser?.name]);

  // Thả cảm xúc nổi (Floating Emoji Reactions)
  const handleSendReaction = useCallback(
    (emoji) => {
      const socket = socketRef.current;
      const senderName = currentUser?.name || "Bạn";
      if (socket && socket.connected) {
        socket.emit("room:send-reaction", {
          roomId: roomCode,
          roomCode,
          emoji,
          senderName,
          senderSocketId: socket.id,
        });
      }
      // Kích hoạt ngay trên client mình để tạo cảm giác phản hồi mượt mà zero-latency
      triggerReaction({ emoji, senderName: "Bạn" });
    },
    [roomCode, currentUser?.name, triggerReaction]
  );

  const handlePermissionError = useCallback((msg) => {
    setPermissionError(msg);
  }, []);

  // Bật/tắt chép lời trực tiếp (đồng bộ cho cả phòng biết có người đang bật chép lời)
  const handleToggleTranscription = useCallback(() => {
    setTranscriptionOn((prev) => {
      const next = !prev;
      const socket = socketRef.current;
      if (socket && socket.connected) {
        socket.emit("room:transcription-toggle", {
          roomCode,
          isEnabled: next,
        });
      }
      return next;
    });
  }, [roomCode]);

  const handleCloseTranscription = useCallback(() => {
    setTranscriptionOn(false);
    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit("room:transcription-toggle", {
        roomCode,
        isEnabled: false,
      });
    }
  }, [roomCode]);

  const handleToggleAITutor = useCallback(() => {
    if (panelOpen && panelTab === "ai") {
      setPanelOpen(false);
    } else {
      setPanelTab("ai");
      setPanelOpen(true);
    }
  }, [panelOpen, panelTab]);

  // Tự động ẩn thông báo lỗi quyền sau 7 giây
  useEffect(() => {
    if (!permissionError) return;
    const timer = setTimeout(() => setPermissionError(""), 7000);
    return () => clearTimeout(timer);
  }, [permissionError]);

  const copyLinkTimerRef = useRef(null);
  const copyCodeTimerRef = useRef(null);
  // Ref theo dõi trạng thái panel trong socket closure
  const panelOpenRef = useRef(panelOpen);
  useEffect(() => { panelOpenRef.current = panelOpen; }, [panelOpen]);
  // Ref chống gửi rời phòng nhiều lần (idempotent leave guard)
  const hasLeftRef = useRef(false);
  // Ref xác nhận người dùng thực sự chủ động bấm rời phòng (chống StrictMode / effect remount)
  const isExplicitlyLeavingRef = useRef(false);
  // Ref ghi nhận thời điểm mount để tránh gọi leave sớm khi đang tải phòng
  const mountTimeRef = useRef(Date.now());
  const leaveRoomNowRef = useRef(null);
  // Ref chống trùng lặp toast giơ tay
  const lastHandToastRef = useRef({ userId: null, time: 0 });
  // Ref chống trùng lặp toast rời phòng và đóng phòng
  const lastLeaveToastRef = useRef({ id: null, time: 0 });
  const hasHostClosedToastRef = useRef(false);

  const speakingId = members.find((m) => m.isSpeaking)?.id ?? null;

  // Lấy LiveKit Token từ backend sau khi join-room xác nhận không xung đột (tránh kick thiết bị 1 sớm)
  useEffect(() => {
    if (!roomCode || !livekitJoinMode || deviceConflictData || isForceEvicted) {
      return;
    }
    const modeKey = `${roomCode}:${livekitJoinMode}`;
    if (fetchedLivekitModeRef.current === modeKey) {
      return;
    }

    let isMounted = true;
    const fetchToken = async () => {
      try {
        const res = await livekitApi.getToken(
          roomCode,
          currentUser?.name,
          livekitJoinMode === "multi"
        );
        if (isMounted && res?.token) {
          fetchedLivekitModeRef.current = modeKey;
          setLivekitToken(res.token);
          if (res.livekitUrl) setLivekitUrl(res.livekitUrl);
        }
      } catch (err) {
        console.warn("[LiveKit] Khong the lay token truy cap:", err.message);
      }
    };

    fetchToken();
    return () => {
      isMounted = false;
    };
  }, [roomCode, currentUser?.name, livekitJoinMode, deviceConflictData, isForceEvicted]);

  // Thiết lập kết nối Socket.io và lắng nghe events
  useEffect(() => {
    const socket = connectSocket();
    socketRef.current = socket;

    if (!socket || !currentUser) return;

    // Helper xử lý đồng bộ danh sách members từ server (chống members-sync cũ hồi sinh người vừa rời < 5s)
    const handleSync = (participants, syncHostId, titleVisibility, raisedHands, focusStatuses) => {
      if (!Array.isArray(participants)) return;
      const host = syncHostId || room?.hostId?._id || room?.hostId;
      const now = Date.now();
      const filteredParticipants = participants.filter((p) => {
        const pid = String(p?.userId?._id || p?.userId?.id || p?.userId || "");
        if (!pid) return false;
        const leftAt = recentlyLeftAtRef.current.get(pid);
        if (leftAt && now - leftAt < 15000) {
          return false;
        }
        return true;
      });
      setMembers((prev) => {
        const synced = filteredParticipants.map((p) => {
          const m = participantToMember(p, host, currentUserId, raisedHands, focusStatuses);
          const existing = prev.find((x) => x.id === m.id);
          const currentVis =
            titleVisibility && titleVisibility[m.id] !== undefined
              ? titleVisibility[m.id]
              : existing?.isTitleVisible !== undefined
              ? existing.isTitleVisible
              : m.isTitleVisible;

          const currentHand =
            raisedHands && raisedHands[m.id] !== undefined
              ? Boolean(raisedHands[m.id]?.isHandRaised ?? raisedHands[m.id])
              : existing?.isHandRaised !== undefined
              ? existing.isHandRaised
              : m.isHandRaised;

          const currentFocus =
            focusStatuses && focusStatuses[m.id] !== undefined
              ? focusStatuses[m.id]
              : existing?.focusStatus !== undefined
              ? existing.focusStatus
              : m.focusStatus;

          if (existing) {
            return {
              ...m,
              isTitleVisible: currentVis,
              isHandRaised: currentHand,
              focusStatus: currentFocus,
              micOn: existing.micOn,
              cameraOn: existing.cameraOn,
            };
          }
          return { ...m, isTitleVisible: currentVis, isHandRaised: currentHand, focusStatus: currentFocus };
        });

        // Đảm bảo user hiện tại luôn có trong danh sách
        if (currentUser && currentUserId) {
          const selfVis =
            titleVisibility && titleVisibility[String(currentUserId)] !== undefined
              ? titleVisibility[String(currentUserId)]
              : showTitle;

          const selfHand =
            raisedHands && raisedHands[String(currentUserId)] !== undefined
              ? Boolean(raisedHands[String(currentUserId)]?.isHandRaised ?? raisedHands[String(currentUserId)])
              : isHandRaised;

          const selfFocus =
            focusStatuses && focusStatuses[String(currentUserId)] !== undefined
              ? focusStatuses[String(currentUserId)]
              : myFocusStatus;

          synced.push({
            id: String(currentUserId),
            name: currentUser.name || "Bạn",
            email: currentUser.email || "",
            avatar: currentUser.avatar || "",
            isHost: String(currentUserId) === String(host),
            isYou: true,
            isPro: Boolean(currentUser.isPro || false),
            equippedTitle:
              currentUser.equippedTitle || currentUser.title || "Nhập môn học giả",
            isTitleVisible: selfVis,
            isHandRaised: selfHand,
            focusStatus: selfFocus,
            micOn: false,
            cameraOn: false,
            isSpeaking: false,
          });
        }
        // Khử trùng - lần push trên có thể tạo bản sao nếu server đã trả về user hiện tại
        return dedupeMembers(synced);
      });

      if (raisedHands && currentUserId && raisedHands[String(currentUserId)] !== undefined) {
        setIsHandRaised(Boolean(raisedHands[String(currentUserId)]?.isHandRaised ?? raisedHands[String(currentUserId)]));
      }
      if (focusStatuses && currentUserId && focusStatuses[String(currentUserId)] !== undefined) {
        setMyFocusStatus(focusStatuses[String(currentUserId)]);
      }
      if (titleVisibility && currentUserId && titleVisibility[String(currentUserId)] !== undefined) {
        const nextVis = Boolean(titleVisibility[String(currentUserId)]);
        setShowTitle(nextVis);
        if (typeof window !== "undefined") {
          window.localStorage.setItem("vsr_show_title", String(nextVis));
        }
      }
    };

    // Emit join-room ngay sau khi connect (hỗ trợ cờ allowMultiDevice khi tham gia đồng thời 2 thiết bị)
    const emitJoin = (options = {}) => {
      if (isForceEvicted) return;

      const uId = currentUser?.id || currentUser?._id;
      if (uId) {
        socket.emit("user:authenticate", { userId: uId, token: getAuthToken() });
      }

      const allowMultiDevice = Boolean(options?.allowMultiDevice || isMultiDeviceRef.current);
      const tabId = getTabSessionId();

      socket.emit(
        "join-room",
        {
          roomCode,
          tabId,
          allowMultiDevice,
          user: {
            id: uId,
            name: currentUser?.name,
            email: currentUser?.email,
            avatar: currentUser?.avatar || "",
            isPro: Boolean(currentUser?.isPro),
            equippedTitle:
              currentUser?.equippedTitle || currentUser?.title || "Nhập môn học giả",
            title: currentUser?.title || "Học viên",
            isTitleVisible: showTitle,
          },
        },
        (res) => {
          if (res?.deviceConflict || res?.code === "DEVICE_CONFLICT") {
            setDeviceConflictData(res);
            return;
          }
          if (res?.success) {
            setLivekitJoinMode((prev) => prev || (allowMultiDevice ? "multi" : "single"));
          }
          if (res?.success && res?.participants) {
            handleSync(res.participants, res.hostId, res.titleVisibility, res.raisedHands, res.focusStatuses);
            if (res.pendingList) {
              setPendingMembers(res.pendingList);
            }
            if (res.isLocked !== undefined) {
              setIsLocked(Boolean(res.isLocked));
            }
            if (res.pinnedItem !== undefined) {
              setPinnedItem(res.pinnedItem);
            }
            if (Array.isArray(res.messages)) {
              setMessages(res.messages);
            }
          }
        }
      );
    };

    emitJoinRef.current = emitJoin;

    // Lắng nghe ping từ server để xác nhận socket này đang thực sự sống trong trình duyệt
    const handlePingCheckAlive = (data, callback) => {
      if (typeof callback === "function") {
        callback({ alive: true, tabId: getTabSessionId(), roomCode });
      }
    };
    socket.on("room:ping-check-alive", handlePingCheckAlive);

    // Báo trước cho server biết tab chuẩn bị F5 hoặc đóng trang để kích hoạt ân hạn 15s
    const handleBeforeUnload = () => {
      if (socket && socket.connected) {
        socket.emit("room:client-refreshing", { roomCode, tabId: getTabSessionId() });
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);

    // Lắng nghe xung đột thiết bị (Single Active Room Session / Switch Device phong cách Google Meet)
    const handleDeviceConflict = (data) => {
      console.warn("[Room] Nhận thông báo xung đột thiết bị:", data);
      setDeviceConflictData(data || { currentRoomCode: roomCode, currentRoomId: room?._id });
    };

    // Lắng nghe bị ngắt kết nối do chuyển sang thiết bị khác (Force Evicted)
    const handleForceEvicted = (data) => {
      console.warn("[Room] Bị ngắt kết nối do chuyển sang thiết bị khác:", data);
      setIsForceEvicted(true);
      setEvictedReason(
        data?.message ||
        "Bạn đã rời phòng học do tài khoản vừa được chuyển sang sử dụng trên một thiết bị khác."
      );
      // Ngắt LiveKit / Camera / Mic tức thì
      setLivekitToken(null);
      setLivekitUrl(null);
      hasLeftRef.current = true;

      addToast({
        type: "error",
        title: "Đã chuyển thiết bị",
        body: "Bạn đã rời phòng học do tài khoản vừa được chuyển sang sử dụng trên một thiết bị khác.",
      });

      try {
        sessionStorage.setItem("vsr_evicted_notice", "Bạn đã rời phòng học do tài khoản vừa được chuyển sang sử dụng trên một thiết bị khác.");
      } catch (_) {}

      setTimeout(() => {
        router.push("/dashboard?book=rooms");
      }, 2500);
    };

    socket.on("room:device-conflict", handleDeviceConflict);
    socket.on("room:force-evicted", handleForceEvicted);

    if (socket.connected) {
      emitJoin();
    }
    socket.on("connect", emitJoin);

    // Heartbeat tích lũy thời gian học tập mỗi 60 giây để nhận Thẻ Bài Học Giả
    const studyHeartbeatInterval = setInterval(() => {
      if (socket && socket.connected) {
        socket.emit("room:study-heartbeat");
      }
    }, 60000);

    // Đồng bộ danh sách người đang chờ duyệt (dành cho Chủ phòng)
    const handlePendingUpdated = ({ roomCode: pCode, pendingList } = {}) => {
      if (
        !pCode ||
        String(pCode).trim().toUpperCase() === String(roomCode).trim().toUpperCase()
      ) {
        setPendingMembers(pendingList || []);
      }
    };
    socket.on("room:pending-updated", handlePendingUpdated);

    // Thông báo có người yêu cầu vào phòng học (âm báo nhẹ + nút duyệt nhanh)
    const handleJoinRequested = ({ roomCode: jCode, pendingUser, pendingList } = {}) => {
      if (
        !jCode ||
        String(jCode).trim().toUpperCase() === String(roomCode).trim().toUpperCase()
      ) {
        setPendingMembers(pendingList || []);
        playJoinRequestChime();

        const count = pendingList?.length || 1;
        const isSingle = count <= 1;

        addToast({
          key: "toast_join_request",
          type: "join_request",
          title: "Yêu cầu vào phòng",
          body: isSingle
            ? `${pendingUser?.name || "Người dùng"} đang yêu cầu vào phòng.`
            : `${pendingUser?.name || "Người dùng"} và ${count - 1} người khác đang chờ duyệt.`,
          actionLabel: isSingle ? "Duyệt ngay" : "Xem danh sách",
          onAction: () => {
            const s = socketRef.current;
            if (isSingle && s && s.connected && pendingUser?.userId) {
              s.emit("room:handle-join-request", {
                roomCode,
                targetUserId: pendingUser.userId,
                action: "APPROVE",
              });
            } else {
              setPanelTab("approval");
              setPanelOpen(true);
            }
          },
        });
      }
    };
    socket.on("room:join-requested", handleJoinRequested);

    // Sự kiện đồng bộ toàn bộ danh sách thành viên từ server
    const handleMembersSync = ({ roomCode: syncRoomCode, participants, hostId: syncHostId, titleVisibility, raisedHands, focusStatuses, isLocked: syncLocked, pinnedItem: syncPinned } = {}) => {
      // Chỉ xử lý nếu khớp mã phòng hiện tại (hoặc không truyền syncRoomCode để tương thích)
      if (
        syncRoomCode &&
        roomCode &&
        String(syncRoomCode).trim().toUpperCase() !== String(roomCode).trim().toUpperCase()
      ) {
        return;
      }
      if (syncLocked !== undefined) setIsLocked(Boolean(syncLocked));
      if (syncPinned !== undefined) setPinnedItem(syncPinned);
      if (!Array.isArray(participants)) return;
      handleSync(participants, syncHostId, titleVisibility, raisedHands, focusStatuses);
    };
    socket.on("room:members-sync", handleMembersSync);

    // Đồng bộ lại danh sách thành viên khi tab/cửa sổ được focus lại, điện thoại bật sáng màn hình hoặc có mạng lại
    const handleWindowFocus = () => {
      if (!socket || !roomCode) return;
      if (!socket.connected) {
        socket.connect();
        return;
      }
      socket.emit("room:request-members-sync", { roomCode });
    };
    const handleVisibilityChange = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        handleWindowFocus();
      }
    };
    window.addEventListener("focus", handleWindowFocus);
    window.addEventListener("online", handleWindowFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    // Cập nhật trạng thái giơ tay phát biểu realtime
    const handleHandUpdated = ({ userId, userName, isHandRaised: nextHandState } = {}) => {
      const uIdStr = String(userId || "");
      const selfId = String(currentUserId || "");

      setMembers((prev) =>
        prev.map((m) =>
          String(m.id) === uIdStr
            ? { ...m, isHandRaised: Boolean(nextHandState) }
            : m
        )
      );

      if (selfId && uIdStr === selfId) {
        setIsHandRaised(Boolean(nextHandState));
      } else if (nextHandState) {
        // Chống lặp thông báo toast trong vòng 2 giây cho cùng 1 user
        const now = Date.now();
        if (
          lastHandToastRef.current.userId === uIdStr &&
          now - lastHandToastRef.current.time < 2000
        ) {
          return;
        }
        lastHandToastRef.current = { userId: uIdStr, time: now };

        // Hiển thị thông báo toast nhỏ kín đáo khi có thành viên giơ tay
        addToast({
          type: "hand",
          title: "Giơ tay phát biểu",
          body: `${userName || "Một thành viên"} đã giơ tay phát biểu.`,
        });
      }
    };
    socket.on("room:hand-updated", handleHandUpdated);

    // Nhận cảm xúc nổi realtime từ các thành viên trong phòng
    const handleReceiveReaction = ({ emoji, senderName, senderSocketId } = {}) => {
      // Bỏ qua nếu tin phản ứng đến từ chính mình (đã kích hoạt local "Bạn")
      if (senderSocketId && socket.id && senderSocketId === socket.id) return;
      triggerReaction({ emoji, senderName });
    };
    socket.on("room:receive-reaction", handleReceiveReaction);

    // Lắng nghe trạng thái có người đang theo dõi chép lời trong phòng
    const handleTranscriptionStatusChanged = ({ hasActiveListener } = {}) => {
      setRoomHasActiveTranscription(Boolean(hasActiveListener));
    };
    socket.on("room:transcription-status-changed", handleTranscriptionStatusChanged);

    // Cập nhật trạng thái hiển thị danh hiệu realtime
    const handleTitleVisibilityUpdated = ({ userId, isVisible } = {}) => {
      setMembers((prev) =>
        prev.map((m) =>
          String(m.id) === String(userId)
            ? { ...m, isTitleVisible: isVisible }
            : m
        )
      );
      if (currentUserId && String(userId) === String(currentUserId)) {
        const nextVis = Boolean(isVisible);
        setShowTitle(nextVis);
        if (typeof window !== "undefined") {
          window.localStorage.setItem("vsr_show_title", String(nextVis));
        }
      }
    };
    socket.on("room:user-title-visibility", handleTitleVisibilityUpdated);

    // Cập nhật danh hiệu người dùng realtime
    const handleUserTitleUpdated = ({ userId, equippedTitle, title } = {}) => {
      setMembers((prev) =>
        prev.map((m) =>
          String(m.id) === String(userId)
            ? { ...m, equippedTitle: equippedTitle || title || m.equippedTitle }
            : m
        )
      );
    };
    socket.on("user:title-updated", handleUserTitleUpdated);

    // Thành viên mới tham gia
    const handleUserJoined = (user) => {
      if (!user) return;
      const incomingId = String(user.id || user._id || "");
      if (!incomingId) return;

      if (lastLeaveToastRef.current.id === incomingId) {
        lastLeaveToastRef.current = { id: null, time: 0 };
      }
      clearUserRecentlyLeft(incomingId);
      setMembers((prev) => {
        const hostId = room?.hostId?._id || room?.hostId;
        const newMember = participantToMember(
          {
            userId: {
              _id: incomingId,
              id: incomingId,
              name: user.name,
              email: user.email,
              avatar: user.avatar,
              isPro: Boolean(user.isPro),
              equippedTitle: user.equippedTitle || user.title || "Nhập môn học giả",
              title: user.title,
            },
            isTitleVisible:
              user.isTitleVisible !== undefined ? user.isTitleVisible : true,
          },
          hostId,
          currentUserId
        );
        // Dùng dedupeMembers thay vì kiểm tra thủ công để bắt mọi trường hợp trùng ID
        return dedupeMembers([...prev, newMember]);
      });
    };
    socket.on("room:user-joined", handleUserJoined);

    // Thành viên rời phòng
    const handleUserLeft = ({ userId, socketId, name } = {}) => {
      if (!userId && !socketId) return;
      const selfId = String(currentUserId || "");
      // Tuyệt đối không xóa chính mình khỏi danh sách hiển thị
      if (userId && String(userId) === selfId) return;

      if (userId) {
        markUserRecentlyLeft(userId);
      }

      setMembers((prev) =>
        prev.filter((m) => {
          if (m.isYou) return true;
          if (userId && String(m.id) === String(userId)) return false;
          return true;
        })
      );
      // Toast thông báo (debounce 20s chống lặp giữa LiveKit SFU và Socket.io, reset khi user vào lại)
      if (name) {
        const now = Date.now();
        const uKey = String(userId || socketId || name);
        if (lastLeaveToastRef.current.id === uKey && now - lastLeaveToastRef.current.time < 20000) {
          return;
        }
        lastLeaveToastRef.current = { id: uKey, time: now };
        addToast({
          key: `leave_${uKey}`,
          type: "leave",
          title: "Thành viên rời phòng",
          body: `${name} đã rời cuộc học.`,
        });
      }
    };
    socket.on("room:user-left", handleUserLeft);

    // Cảnh báo người dùng là người duy nhất trong phòng (10 phút)
    const handleAloneWarning = ({ remainingSeconds, expiresAt } = {}) => {
      const sec = typeof remainingSeconds === "number" ? remainingSeconds : 600;
      setAloneCountdown({
        remainingSeconds: sec,
        expiresAt: expiresAt || Date.now() + sec * 1000,
      });
    };
    socket.on("room:alone-warning", handleAloneWarning);

    // Khi có thêm người tham gia phòng -> Hủy đếm ngược 10 phút một mình
    const handleAloneCancelled = () => {
      setAloneCountdown(null);
    };
    socket.on("room:alone-cancelled", handleAloneCancelled);

    // Host rời cuộc gọi tạm thời (ẩn ngay Host khỏi UI phòng và LiveKit fallback để không bao giờ kẹt tile Host)
    const handleHostLeftTemp = ({ message, hostId: leftHostId } = {}) => {
      const targetHostId = String(leftHostId || room?.hostId?._id || room?.hostId || "");
      const selfId = String(currentUserId || "");
      if (targetHostId && targetHostId !== selfId) {
        markUserRecentlyLeft(targetHostId);
        setMembers((prev) => prev.filter((m) => m.isYou || String(m.id) !== targetHostId));
      }
      addToast({
        key: "host_left_temporary",
        type: "warning",
        title: "Chủ phòng đã rời cuộc gọi",
        body: message || "Chủ phòng đã rời cuộc gọi. Phiên học sẽ tự đóng sau 10 phút nếu chủ phòng không quay lại.",
      });
    };
    socket.on("room:host-left-temporary", handleHostLeftTemp);

    // Host quay trở lại cuộc gọi
    const handleHostReturned = ({ message } = {}) => {
      addToast({
        type: "join",
        title: "Chủ phòng đã quay lại",
        body: message || "Chủ phòng đã quay trở lại cuộc gọi.",
      });
    };
    socket.on("room:host-returned", handleHostReturned);


    // Sự kiện phòng kết thúc / bị giải tán (Google Meet style)
    const handleRoomTerminated = ({ message, reason }) => {
      setIsSessionEnded(true);
      setAloneCountdown(null);

      let title = "Chủ phòng đã kết thúc phiên học";
      let bodyText = message || "Chủ phòng đã kết thúc phiên học.";

      if (reason === "alone_timeout") {
        title = "Phiên học đã đóng";
        bodyText = message || "Bạn là người duy nhất trong phòng và phiên học đã tự động đóng sau 10 phút.";
      } else if (reason === "max_duration") {
        title = "Phiên học đạt giới hạn 24 giờ";
        bodyText = message || "Phiên học đã đạt thời lượng tối đa 24 giờ và tự động kết thúc.";
      } else if (reason === "host_timeout") {
        title = "Chủ phòng không quay lại";
        bodyText = message || "Phiên học tự động đóng do chủ phòng đã rời cuộc gọi quá 10 phút.";
      }

      // Nếu chính user này chủ động bấm nút rời phòng, không hiển thị toast
      if (!isExplicitlyLeavingRef.current && !hasHostClosedToastRef.current) {
        hasHostClosedToastRef.current = true;
        addToast({
          key: "room_terminated",
          type: "host_closed",
          title,
          body: bodyText,
        });
      }

      // Nếu không bật chép lời thì redirect về trang chủ sau 2.5 giây
      // Nếu ĐANG BẬT chép lời, không tự động chuyển trang để người dùng thoải mái sao chép hoặc tải .txt
      if (!transcriptionOnRef.current) {
        setTimeout(() => {
          router.push("/dashboard?book=rooms");
        }, 2500);
      }
    };

    socket.on("room_terminated", handleRoomTerminated);
    socket.on("room:host-closed", handleRoomTerminated);

    // Thành viên bị mời rời phòng (kick)
    const handleUserKicked = ({ targetUserId, targetName, hostName, reason } = {}) => {
      const selfId = String(currentUserId || "");
      if (selfId && String(targetUserId) === selfId) {
        addToast({
          type: "warning",
          title: "Bạn đã được mời rời phòng",
          body: reason || `${hostName} đã mời bạn rời khỏi phòng học.`,
        });
        setTimeout(() => {
          router.push("/dashboard?book=rooms");
        }, 2500);
      } else {
        setMembers((prev) => prev.filter((m) => String(m.id) !== String(targetUserId)));
        addToast({
          type: "leave",
          title: "Thành viên rời phòng",
          body: `${targetName} đã được chủ phòng mời rời khỏi phòng.`,
        });
      }
    };
    socket.on("room:user-kicked", handleUserKicked);

    // Thành viên bị cấm vào phòng (ban)
    const handleUserBanned = ({ targetUserId, targetName, hostName, reason } = {}) => {
      const selfId = String(currentUserId || "");
      if (selfId && String(targetUserId) === selfId) {
        addToast({
          type: "error",
          title: "Bạn đã bị cấm vào phòng",
          body: reason || `${hostName} đã cấm bạn vào phòng học này.`,
        });
        setTimeout(() => {
          router.push("/dashboard?book=rooms");
        }, 2500);
      } else {
        setMembers((prev) => prev.filter((m) => String(m.id) !== String(targetUserId)));
        addToast({
          type: "leave",
          title: "Thành viên bị cấm",
          body: `${targetName} đã bị cấm tham gia phòng học này.`,
        });
      }
    };
    socket.on("room:user-banned", handleUserBanned);

    // Lắng nghe tin nhắn chat realtime
    const handleNewChatMessage = (msg) => {
      if (!msg) return;
      setMessages((prev) => {
        if (msg.id && prev.some((m) => String(m.id) === String(msg.id))) return prev;
        return [...prev, msg];
      });
      // Toast chỉ khi panel đang đóng và không phải tin nhắn của mình
      if (!panelOpenRef.current && !msg.system) {
        const senderId = msg.sender?.id || msg.sender?._id;
        const selfId = String(currentUserId || "");
        if (!selfId || String(senderId) !== selfId) {
          const bodyText =
            msg.type === "audio" || msg.audioUrl
              ? "🎤 Đã gửi một tin nhắn thoại"
              : msg.text ||
                (msg.file?.fileName ? `Đã chia sẻ: ${msg.file.fileName}` : "Tin nhắn mới");
          addToast({
            type: "message",
            title: msg.sender?.name || "Tin nhắn mới",
            body: bodyText,
          });
        }
      }
    };
    socket.on("chat:new-message", handleNewChatMessage);

    // Lắng nghe đồng bộ lịch sử tin nhắn khi join / reconnect
    const handleSyncMessages = (synced) => {
      if (Array.isArray(synced)) {
        setMessages(synced);
      }
    };
    socket.on("chat:sync-messages", handleSyncMessages);

    // Lắng nghe đồng bộ danh sách tài liệu phòng học
    const handleSyncFiles = (files) => {
      if (Array.isArray(files)) {
        setRoomFiles(files);
      }
    };
    socket.on("room:sync-files", handleSyncFiles);

    // Lắng nghe tài liệu mới được chia sẻ realtime
    const handleFileShared = (newFile) => {
      if (newFile) {
        setRoomFiles((prev) => {
          const exists = prev.some(
            (f) =>
              (f._id && newFile._id && String(f._id) === String(newFile._id)) ||
              (f.fileUrl && newFile.fileUrl && f.fileUrl === newFile.fileUrl)
          );
          if (exists) return prev;
          return [newFile, ...prev];
        });
        if (!panelOpenRef.current) {
          const senderId = newFile.senderId?._id || newFile.senderId;
          const selfId = String(currentUserId || "");
          if (!selfId || String(senderId) !== selfId) {
            addToast({
              type: "message",
              title: "Tài liệu mới trong phòng",
              body: `${newFile.senderName || "Thành viên"} đã chia sẻ "${newFile.fileName || "tài liệu"}"`,
            });
          }
        }
      }
    };
    socket.on("room:file-shared", handleFileShared);

    // Lắng nghe tài liệu bị xóa realtime (khi thu hồi tin nhắn hoặc xóa trực tiếp tại tab Tài liệu)
    const handleFileDeleted = ({ fileId, fileUrl, messageId } = {}) => {
      if (!fileId && !fileUrl && !messageId) return;
      setRoomFiles((prev) =>
        prev.filter((f) => {
          if (fileId && f._id && String(f._id) === String(fileId)) return false;
          if (fileUrl && f.fileUrl === fileUrl) return false;
          if (messageId && f.messageId && String(f.messageId) === String(messageId)) return false;
          return true;
        })
      );
    };
    socket.on("room:file-deleted", handleFileDeleted);

    // Lắng nghe tin nhắn / bình chọn bị thu hồi realtime
    const handleMessageRecalled = (payload = {}) => {
      // Bỏ qua sự kiện thu hồi của tin nhắn cá nhân (DM) hoặc phòng học khác
      if (payload?.conversationId && !payload?.roomCode) return;
      if (
        payload?.roomCode &&
        roomCode &&
        String(payload.roomCode).trim().toUpperCase() !== String(roomCode).trim().toUpperCase()
      ) {
        return;
      }

      const targetMsgId = payload?.messageId ? String(payload.messageId) : "";
      const targetPollId = payload?.pollId ? String(payload.pollId) : "";
      const { recalledBy, recalledAt, fileUrl, isPoll } = payload;
      if (!targetMsgId && !targetPollId) return;

      setMessages((prev) =>
        prev.map((m) => {
          const mId = String(m.id || m._id || "");
          const mPollId = String(m.poll?.id || "");
          const isTarget =
            (targetMsgId && (mId === targetMsgId || mPollId === targetMsgId)) ||
            (targetPollId && (mId === targetPollId || mPollId === targetPollId));

          if (isTarget) {
            return {
              ...m,
              isRecalled: true,
              isRevoked: true,
              recalledBy,
              recalledAt,
              text: isPoll || m.type === "poll" || m.poll ? "Bình chọn này đã được thu hồi" : "",
              audioUrl: "",
              duration: 0,
              file: null,
              fileUrl: null,
              fileName: null,
              fileType: null,
              fileSize: 0,
              poll: m.poll
                ? { ...m.poll, isRecalled: true, recalledBy, recalledAt, options: [], totalVotes: 0 }
                : null,
            };
          }

          // Nếu tin nhắn này trích dẫn (replyTo) tin nhắn vừa bị thu hồi -> ẩn nội dung trích dẫn ngay lập tức
          const replyTargetId = m.replyTo?.messageId ? String(m.replyTo.messageId) : "";
          if (
            replyTargetId &&
            ((targetMsgId && replyTargetId === targetMsgId) ||
              (targetPollId && replyTargetId === targetPollId))
          ) {
            return {
              ...m,
              replyTo: {
                ...m.replyTo,
                contentPreview: "Tin nhắn đã bị thu hồi",
                isRecalled: true,
              },
            };
          }

          return m;
        })
      );

      // Gỡ ghim nếu tin nhắn / tài liệu vừa thu hồi đang được ghim
      setPinnedItem((prevPinned) => {
        if (!prevPinned) return prevPinned;
        const pId = String(prevPinned.id || "");
        if (
          (targetMsgId && pId === targetMsgId) ||
          (targetPollId && pId === targetPollId) ||
          (fileUrl && prevPinned.fileUrl === fileUrl)
        ) {
          return null;
        }
        return prevPinned;
      });

      if (fileUrl || targetMsgId) {
        setRoomFiles((prev) =>
          prev.filter((f) => {
            if (fileUrl && f.fileUrl === fileUrl) return false;
            if (targetMsgId && f.messageId && String(f.messageId) === targetMsgId) return false;
            return true;
          })
        );
      }
    };

    socket.on("chat:message-recalled", handleMessageRecalled);
    socket.on("chat:message-revoked", handleMessageRecalled);
    socket.on("message_recalled", handleMessageRecalled);
    socket.on("message:recalled", handleMessageRecalled);
    socket.on("poll_recalled", handleMessageRecalled);
    socket.on("poll:recalled", handleMessageRecalled);

    // Lắng nghe đồng bộ Pomodoro authoritative từ server
    const handlePomodoroSync = (data) => {
      if (data) {
        setPomodoro(data);
        if (data.duration) {
          setFocusMinutes([Math.round(data.duration / 60)]);
        }
      }
    };
    socket.on("pomodoro:sync", handlePomodoroSync);

    // Lắng nghe hoàn thành phiên Pomodoro realtime
    const handlePomodoroCompleted = () => {
      playJoinRequestChime();
      addToast({
        type: "success",
        title: "Hoàn thành phiên Pomodoro!",
        body: "Phiên tập trung đã kết thúc. Hãy nghỉ ngơi vài phút trước khi bắt đầu phiên tiếp theo.",
      });
    };
    socket.on("pomodoro:completed", handlePomodoroCompleted);

    // Lắng nghe cập nhật cài đặt phòng học realtime từ Chủ phòng
    const handleRoomSettingsUpdated = ({ roomCode: sCode, maxMembers, accessType, title, description } = {}) => {
      if (sCode && roomCode && String(sCode).trim().toUpperCase() !== String(roomCode).trim().toUpperCase()) {
        return;
      }
      setRoom((prev) =>
        prev
          ? {
              ...prev,
              ...(maxMembers !== undefined ? { maxMembers } : {}),
              ...(accessType ? { accessType } : {}),
              ...(title ? { title } : {}),
              ...(description !== undefined ? { description } : {}),
            }
          : prev
      );
      addToast({
        type: "info",
        title: "Cài đặt phòng đã cập nhật",
        body: title ? `Phòng học vừa được cập nhật thành "${title}".` : "Chủ phòng vừa thay đổi cài đặt phòng học.",
      });
    };
    socket.on("room:settings-updated", handleRoomSettingsUpdated);

    // Lắng nghe trạng thái khóa phòng realtime
    const handleLockUpdated = ({ isLocked: nextLocked } = {}) => {
      setIsLocked(Boolean(nextLocked));
      addToast({
        type: nextLocked ? "warning" : "info",
        title: nextLocked ? "Phòng học đã khóa" : "Phòng học đã mở",
        body: nextLocked
          ? "Chủ phòng đã khóa phòng học. Thành viên bên ngoài tạm thời không thể vào."
          : "Chủ phòng đã mở khóa phòng học.",
      });
    };
    socket.on("room:lock-updated", handleLockUpdated);

    // Lắng nghe lệnh tắt mic từ xa cho chính mình
    const handleUserForceMuted = async ({ targetUserId, hostName } = {}) => {
      const selfId = String(currentUserId || "");
      if (selfId && String(targetUserId) === selfId) {
        if (forceMuteActionRef.current) {
          await forceMuteActionRef.current();
        }
        setMembers((prev) =>
          prev.map((m) => (m.isYou || String(m.id) === selfId ? { ...m, micOn: false } : m))
        );
        addToast({
          type: "warning",
          title: "Microphone đã tắt",
          body: `${hostName || "Chủ phòng"} đã tắt mic của bạn.`,
        });
      }
    };
    socket.on("room:user-force-muted", handleUserForceMuted);

    // Lắng nghe lệnh tắt mic toàn bộ thành viên
    const handleAllForceMuted = async ({ hostName, hostId: hId } = {}) => {
      const selfId = String(currentUserId || "");
      const isCurrentUserHost = Boolean(hId && selfId && String(hId) === selfId);
      if (!isCurrentUserHost) {
        if (forceMuteActionRef.current) {
          await forceMuteActionRef.current();
        }
        setMembers((prev) =>
          prev.map((m) => (m.isYou || String(m.id) === selfId ? { ...m, micOn: false } : m))
        );
        addToast({
          type: "warning",
          title: "Microphone đã tắt",
          body: `${hostName || "Chủ phòng"} đã tắt mic của tất cả thành viên.`,
        });
      }
    };
    socket.on("room:all-force-muted", handleAllForceMuted);

    // Lắng nghe chuyển giao quyền Chủ phòng
    const handleHostTransferred = ({ newHostId, newHostName } = {}) => {
      setRoom((prev) => (prev ? { ...prev, hostId: newHostId } : prev));
      setMembers((prev) =>
        prev.map((m) => ({
          ...m,
          isHost: String(m.id) === String(newHostId),
        }))
      );
      const selfId = String(currentUserId || "");
      const amINewHost = Boolean(selfId && String(newHostId) === selfId);
      addToast({
        type: amINewHost ? "success" : "info",
        title: "Chủ phòng mới",
        body: amINewHost
          ? "Bạn đã được chỉ định làm Chủ phòng học. Toàn bộ quyền điều phối đã được kích hoạt!"
          : `${newHostName || "Thành viên"} đã trở thành Chủ phòng học mới.`,
      });
    };
    socket.on("room:host-transferred", handleHostTransferred);

    // Lắng nghe cập nhật trạng thái tập trung
    const handleFocusStatusUpdated = ({ userId, status } = {}) => {
      setMembers((prev) =>
        prev.map((m) =>
          String(m.id) === String(userId)
            ? { ...m, focusStatus: status }
            : m
        )
      );
      if (String(userId) === String(currentUserId)) {
        setMyFocusStatus(status);
      }
    };
    socket.on("room:focus-status-updated", handleFocusStatusUpdated);

    // Lắng nghe ghim tin nhắn / tài liệu
    const handleItemPinned = ({ pinnedItem: item, pinnedBy } = {}) => {
      setPinnedItem(item);
      addToast({
        type: "info",
        title: "Tin nhắn được ghim",
        body: `${pinnedBy || item?.pinnedBy || "Một thành viên"} đã ghim một tin nhắn trong phòng chat.`,
      });
    };
    socket.on("chat:item-pinned", handleItemPinned);

    // Lắng nghe bỏ ghim
    const handleItemUnpinned = () => {
      setPinnedItem(null);
    };
    socket.on("chat:item-unpinned", handleItemUnpinned);

    // Lắng nghe cập nhật bình chọn nhanh (Quick Poll)
    const handlePollUpdate = ({ pollId, poll, options, totalVotes, isClosed, isRecalled } = {}) => {
      const targetPollId = pollId ? String(pollId) : "";
      if (!targetPollId) return;
      const recalledFlag = Boolean(isRecalled || poll?.isRecalled);
      setMessages((prev) =>
        prev.map((m) => {
          if (
            (m.type === "poll" || m.poll) &&
            (String(m.id) === targetPollId || String(m.poll?.id || "") === targetPollId)
          ) {
            const updatedPoll = poll ? { ...poll } : (m.poll ? { ...m.poll } : {});
            if (options) updatedPoll.options = options;
            if (totalVotes !== undefined) updatedPoll.totalVotes = totalVotes;
            if (isClosed !== undefined) updatedPoll.isClosed = isClosed;
            if (recalledFlag) updatedPoll.isRecalled = true;
            return {
              ...m,
              isRecalled: recalledFlag ? true : m.isRecalled,
              isRevoked: recalledFlag ? true : m.isRevoked,
              text: recalledFlag ? "Bình chọn này đã được thu hồi" : m.text,
              poll: updatedPoll,
            };
          }
          return m;
        })
      );
    };

    socket.on("poll:vote-updated", handlePollUpdate);
    socket.on("poll_updated", handlePollUpdate);
    socket.on("poll:locked", handlePollUpdate);

    return () => {
      socket.off("room:members-sync", handleMembersSync);
      socket.off("room:user-joined", handleUserJoined);
      socket.off("room:user-left", handleUserLeft);
      socket.off("room:host-closed", handleRoomTerminated);
      socket.off("room:host-left-temporary", handleHostLeftTemp);
      socket.off("room:host-returned", handleHostReturned);
      socket.off("room:user-kicked", handleUserKicked);
      socket.off("room:user-banned", handleUserBanned);
      socket.off("room:lock-updated", handleLockUpdated);
      socket.off("room:settings-updated", handleRoomSettingsUpdated);
      socket.off("room:user-force-muted", handleUserForceMuted);
      socket.off("room:all-force-muted", handleAllForceMuted);
      socket.off("room:host-transferred", handleHostTransferred);
      socket.off("room:focus-status-updated", handleFocusStatusUpdated);
      socket.off("chat:item-pinned", handleItemPinned);
      socket.off("chat:item-unpinned", handleItemUnpinned);
      socket.off("poll:vote-updated", handlePollUpdate);
      socket.off("poll_updated", handlePollUpdate);
      socket.off("poll:locked", handlePollUpdate);
      socket.off("chat:new-message", handleNewChatMessage);
      socket.off("chat:sync-messages", handleSyncMessages);
      socket.off("chat:message-recalled", handleMessageRecalled);
      socket.off("chat:message-revoked", handleMessageRecalled);
      socket.off("message_recalled", handleMessageRecalled);
      socket.off("message:recalled", handleMessageRecalled);
      socket.off("poll_recalled", handleMessageRecalled);
      socket.off("poll:recalled", handleMessageRecalled);
      socket.off("room:sync-files", handleSyncFiles);
      socket.off("room:file-shared", handleFileShared);
      socket.off("room:file-deleted", handleFileDeleted);
      socket.off("room:hand-updated", handleHandUpdated);
      socket.off("room:receive-reaction", handleReceiveReaction);
      socket.off("room:transcription-status-changed", handleTranscriptionStatusChanged);
      socket.off("pomodoro:sync", handlePomodoroSync);
      socket.off("pomodoro:completed", handlePomodoroCompleted);
      socket.off("connect", emitJoin);
      socket.off("room:user-title-visibility", handleTitleVisibilityUpdated);
      socket.off("user:title-updated", handleUserTitleUpdated);
      socket.off("room:pending-updated", handlePendingUpdated);
      socket.off("room:join-requested", handleJoinRequested);
      socket.off("room:alone-warning", handleAloneWarning);
      socket.off("room:alone-cancelled", handleAloneCancelled);
      socket.off("room_terminated", handleRoomTerminated);
      socket.off("room:terminated", handleRoomTerminated);
      socket.off("room:device-conflict", handleDeviceConflict);
      socket.off("room:force-evicted", handleForceEvicted);
      socket.off("room:ping-check-alive", handlePingCheckAlive);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      clearInterval(studyHeartbeatInterval);
      window.removeEventListener("focus", handleWindowFocus);
      window.removeEventListener("online", handleWindowFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomCode, currentUserId]);

  // Handlers gửi chat (văn bản, tệp, tin nhắn thoại) và điều khiển Pomodoro qua Socket.io
  const handleSendMessage = useCallback(
    (text, file = null, replyTo = null, voice = null) => {
      const socket = socketRef.current || connectSocket();
      if (socket && socket.connected) {
        socket.emit("chat:send-message", {
          roomCode: String(roomCode || "").trim().toUpperCase(),
          text: text || "",
          file: file || null,
          replyTo: replyTo || null,
          ...(voice?.audioUrl
            ? {
                type: "audio",
                audioUrl: voice.audioUrl,
                duration: Math.max(1, Math.round(voice.duration || 1)),
              }
            : {}),
        });
      } else {
        addToast({
          type: "error",
          title: "Chưa kết nối máy chủ",
          body: "Đang kết nối lại phòng học, vui lòng thử gửi lại sau giây lát.",
        });
      }
    },
    [roomCode, addToast]
  );

  // Thu hồi tin nhắn theo thời gian thực (Messenger unsend)
  const handleRecallMessage = useCallback(
    (messageId) => {
      const socket = socketRef.current || connectSocket();
      if (!socket || !socket.connected) {
        addToast({
          type: "error",
          title: "Chưa kết nối máy chủ",
          body: "Đang kết nối lại phòng học, vui lòng thử thu hồi lại sau giây lát.",
        });
        return;
      }
      socket.emit(
        "chat:recall-message",
        {
          roomCode: String(roomCode || "").trim().toUpperCase(),
          messageId,
        },
        (res) => {
          if (res?.success) {
            const targetIdStr = String(messageId);
            setMessages((prev) =>
              prev.map((m) => {
                if (String(m.id || m._id) === targetIdStr) {
                  return {
                    ...m,
                    isRecalled: true,
                    isRevoked: true,
                    recalledBy: res?.payload?.recalledBy || m.recalledBy,
                    recalledAt: res?.payload?.recalledAt || new Date().toISOString(),
                    text: m.type === "poll" || m.poll ? "Bình chọn này đã được thu hồi" : "",
                    audioUrl: "",
                    duration: 0,
                    file: null,
                    fileUrl: null,
                    fileName: null,
                    fileType: null,
                    fileSize: 0,
                    poll: m.poll ? { ...m.poll, isRecalled: true, options: [], totalVotes: 0 } : null,
                  };
                }
                if (m.replyTo?.messageId && String(m.replyTo.messageId) === targetIdStr) {
                  return {
                    ...m,
                    replyTo: {
                      ...m.replyTo,
                      contentPreview: "Tin nhắn đã bị thu hồi",
                      isRecalled: true,
                    },
                  };
                }
                return m;
              })
            );
            setPinnedItem((prevPinned) =>
              prevPinned && String(prevPinned.id) === targetIdStr ? null : prevPinned
            );
            addToast({
              type: "success",
              title: "Thu hồi tin nhắn",
              body: "Tin nhắn đã được thu hồi với mọi người.",
            });
          } else if (res?.message) {
            addToast({
              type: "error",
              title: "Không thể thu hồi",
              body: res.message,
            });
          }
        }
      );
    },
    [roomCode, addToast]
  );

  // Khóa / Mở khóa phòng học (Lock Room)
  const handleToggleLock = useCallback(() => {
    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit("room:toggle-lock", {
        roomCode,
        isLocked: !isLocked,
      });
    }
  }, [roomCode, isLocked]);

  // Tắt mic từ xa 1 thành viên (Remote Mute)
  const handleForceMuteUser = useCallback((targetUserId) => {
    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit("room:force-mute-user", {
        roomCode,
        targetUserId,
      });
    }
  }, [roomCode]);

  // Tắt mic tất cả thành viên (Mute All)
  const handleForceMuteAll = useCallback(() => {
    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit("room:force-mute-all", {
        roomCode,
      });
    }
  }, [roomCode]);

  // Chuyển giao quyền Chủ phòng (Transfer Host)
  const handleTransferHost = useCallback((newHostId) => {
    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit("room:transfer-host", {
        roomCode,
        newHostId,
      });
    }
  }, [roomCode]);

  // Cập nhật trạng thái tập trung cá nhân (Focus Status)
  const handleUpdateFocusStatus = useCallback((status) => {
    setMyFocusStatus(status);
    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit("room:update-focus-status", {
        roomCode,
        status,
      });
    }
  }, [roomCode]);

  // Ghim tin nhắn / tài liệu (Pin Item)
  const handlePinItem = useCallback((item) => {
    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit("chat:pin-item", {
        roomCode,
        item,
      });
    }
  }, [roomCode]);

  // Bỏ ghim tin nhắn / tài liệu (Unpin Item)
  const handleUnpinItem = useCallback(() => {
    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit("chat:unpin-item", {
        roomCode,
      });
    }
  }, [roomCode]);

  // Tạo bình chọn nhanh (Quick Poll)
  const handleCreatePoll = useCallback((pollData) => {
    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit("chat:create-poll", {
        roomCode,
        ...pollData,
      });
    }
  }, [roomCode]);

  // Bình chọn Poll (Vote Poll)
  const handleVotePoll = useCallback((pollId, optionIndex) => {
    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit("poll:vote", {
        roomCode,
        pollId,
        optionIndex,
      });
    }
  }, [roomCode]);

  // Khóa bình chọn (Lock Poll)
  const handleLockPoll = useCallback((pollId) => {
    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit("poll:lock", {
        roomCode,
        pollId,
      });
    }
  }, [roomCode]);

  // Thêm phương án bình chọn (Add Option Poll)
  const handleAddOptionPoll = useCallback((pollId, optionText) => {
    return new Promise((resolve, reject) => {
      const socket = socketRef.current;
      if (socket && socket.connected) {
        socket.emit(
          "poll:add-option",
          { roomCode, pollId, optionText },
          (res) => {
            if (res?.success) {
              resolve(res);
            } else {
              reject(new Error(res?.message || "Không thể thêm phương án"));
            }
          }
        );
      } else {
        reject(new Error("Mất kết nối máy chủ"));
      }
    });
  }, [roomCode]);

  // Thu hồi bình chọn (Recall Poll)
  const handleRecallPoll = useCallback(
    (messageId, pollId) => {
      const socket = socketRef.current || connectSocket();
      if (!socket || !socket.connected) {
        addToast({
          type: "error",
          title: "Chưa kết nối máy chủ",
          body: "Đang kết nối lại phòng học, vui lòng thử thu hồi lại sau giây lát.",
        });
        return;
      }
      socket.emit(
        "chat:recall-poll",
        {
          roomCode: String(roomCode || "").trim().toUpperCase(),
          messageId,
          pollId,
        },
        (res) => {
          if (res?.success) {
            const msgIdStr = messageId ? String(messageId) : "";
            const pollIdStr = pollId ? String(pollId) : "";
            setMessages((prev) =>
              prev.map((m) => {
                const mId = String(m.id || m._id || "");
                const mPollId = String(m.poll?.id || "");
                if (
                  (msgIdStr && (mId === msgIdStr || mPollId === msgIdStr)) ||
                  (pollIdStr && (mId === pollIdStr || mPollId === pollIdStr))
                ) {
                  return {
                    ...m,
                    isRecalled: true,
                    isRevoked: true,
                    text: "Bình chọn này đã được thu hồi",
                    poll: m.poll ? { ...m.poll, isRecalled: true, options: [], totalVotes: 0 } : null,
                  };
                }
                return m;
              })
            );
            addToast({
              type: "success",
              title: "Thu hồi bình chọn",
              body: "Cuộc bình chọn đã được thu hồi với mọi người trong phòng.",
            });
          } else if (res?.message) {
            addToast({
              type: "error",
              title: "Không thể thu hồi",
              body: res.message,
            });
          }
        }
      );
    },
    [roomCode, addToast]
  );

  const handleTogglePomodoro = useCallback(() => {
    const socket = socketRef.current;
    if (!socket || !socket.connected) return;
    if (pomodoro.isRunning) {
      socket.emit("pomodoro:pause", { roomCode });
    } else {
      socket.emit("pomodoro:start", { roomCode });
    }
  }, [roomCode, pomodoro.isRunning]);

  const handleResetPomodoro = useCallback(() => {
    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit("pomodoro:reset", { roomCode });
    }
  }, [roomCode]);

  const handleFocusMinutesChange = useCallback(
    (vals) => {
      const val = vals?.[0] || 25;
      setFocusMinutes(vals);
      const socket = socketRef.current;
      if (socket && socket.connected) {
        socket.emit("pomodoro:set-duration", {
          roomCode,
          minutes: val,
        });
      }
    },
    [roomCode]
  );

  // Xử lý Host mời thành viên rời phòng (Kick)
  const handleKickMember = useCallback(
    (targetUserId, reason = "") => {
      const socket = socketRef.current;
      if (!socket || !socket.connected) return;
      const token = getAuthToken();
      socket.emit(
        "room:kick-member",
        {
          roomCode,
          targetUserId,
          reason,
          hostUserId: currentUserId,
          userId: currentUserId,
          token,
        },
        (res) => {
          if (res?.success) {
            addToast({
              type: "success",
              title: "Thao tác thành công",
              body: res.message || "Đã mời thành viên rời phòng.",
            });
          } else {
            addToast({
              type: "error",
              title: "Lỗi",
              body: res?.message || "Không thể mời thành viên rời phòng.",
            });
          }
        }
      );
    },
    [roomCode, currentUserId, addToast]
  );

  // Xử lý Host cấm thành viên vào phòng (Ban)
  const handleBanMember = useCallback(
    (targetUserId, reason = "") => {
      const socket = socketRef.current;
      if (!socket || !socket.connected) return;
      const token = getAuthToken();
      socket.emit(
        "room:ban-member",
        {
          roomCode,
          targetUserId,
          reason,
          hostUserId: currentUserId,
          userId: currentUserId,
          token,
        },
        (res) => {
          if (res?.success) {
            addToast({
              type: "success",
              title: "Thao tác thành công",
              body: res.message || "Đã cấm thành viên vào phòng.",
            });
          } else {
            addToast({
              type: "error",
              title: "Lỗi",
              body: res?.message || "Không thể cấm thành viên vào phòng.",
            });
          }
        }
      );
    },
    [roomCode, currentUserId, addToast]
  );

  // Phê duyệt thành viên vào phòng
  const handleApproveJoin = useCallback(
    (targetUserId) => {
      const socket = socketRef.current;
      if (socket && socket.connected && roomCode && targetUserId) {
        socket.emit("room:handle-join-request", {
          roomCode,
          targetUserId,
          action: "APPROVE",
        });
      }
    },
    [roomCode]
  );

  // Từ chối yêu cầu vào phòng
  const handleRejectJoin = useCallback(
    (targetUserId) => {
      const socket = socketRef.current;
      if (socket && socket.connected && roomCode && targetUserId) {
        socket.emit("room:handle-join-request", {
          roomCode,
          targetUserId,
          action: "REJECT",
        });
      }
    },
    [roomCode]
  );

  // Duyệt tất cả yêu cầu đang chờ
  const handleApproveAllJoin = useCallback(() => {
    const socket = socketRef.current;
    if (socket && socket.connected && roomCode) {
      socket.emit("room:handle-join-request", {
        roomCode,
        action: "APPROVE_ALL",
      });
    }
  }, [roomCode]);

  // Hàm thực hiện rời phòng tức thì: ưu tiên chờ ack từ socket (không bắn đúp REST khi socket đang connected)
  const leaveRoomNow = useCallback((isExplicit = false, options = {}) => {
    // Nếu không phải là hành động bấm rời phòng trực tiếp và phòng vừa mount < 4s -> Bỏ qua (chống StrictMode / remount)
    if (!isExplicit && Date.now() - mountTimeRef.current < 4000) {
      console.warn("[Room] Bỏ qua rời phòng tự động trong 4 giây khởi tạo đầu tiên.");
      return Promise.resolve();
    }

    if (hasLeftRef.current) return Promise.resolve();
    hasLeftRef.current = true;

    const code = roomCode || room?.roomCode;
    const rId = room?._id || code;
    const uId = currentUserId;
    const terminate = Boolean(options?.terminate);
    const effectiveTerminate = Boolean(terminate && isHost);
    const action = effectiveTerminate
      ? "terminate"
      : options?.action === "terminate"
        ? "leave_only"
        : options?.action || "leave_only";

    const socket = socketRef.current;
    const token = getAuthToken();
    const socketConnected = Boolean(socket && socket.connected && uId);

    // 1. Khi socket đang connected và là rời phòng chủ động: chỉ gửi 1 socket event và đợi ack (tối đa 900ms)
    let leaveAckPromise = Promise.resolve();
    if (socketConnected) {
      leaveAckPromise = new Promise((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(done, 900);
        try {
          if (effectiveTerminate) {
            socket.emit("terminate_room", { roomCode: code, roomId: rId, userId: uId, token }, done);
          } else {
            socket.emit("leave-room", { roomCode: code, roomId: rId, userId: uId, action, terminate: false, token }, done);
          }
        } catch (_) {
          done();
        }
      });
    }

    // 2. Chỉ gọi REST /rooms/leave khi đóng tab (!isExplicit) HOẶC khi socket mất kết nối (tránh race & tốn quota Render Free)
    if (code && uId && (!isExplicit || !socketConnected)) {
      try {
        const basePayload = {
          roomCode: code,
          roomId: rId,
          userId: uId,
          terminate: effectiveTerminate,
          action,
        };
        const keepalivePayload = JSON.stringify(basePayload);

        const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api";
        const leaveUrl = `${API_BASE}/rooms/leave`;

        let keepaliveSent = false;
        if (typeof fetch !== "undefined") {
          try {
            const fetchPromise = fetch(leaveUrl, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
              },
              body: keepalivePayload,
              ...(!isExplicit ? { keepalive: true } : {}),
            }).catch(() => {});
            if (isExplicit && !socketConnected) {
              leaveAckPromise = fetchPromise;
            }
            keepaliveSent = true;
          } catch (_) {}
        }

        if (!keepaliveSent && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
          try {
            const beaconPayload = JSON.stringify(
              token ? { ...basePayload, token } : basePayload
            );
            const blob = new Blob([beaconPayload], { type: "application/json" });
            navigator.sendBeacon(leaveUrl, blob);
          } catch (_) {}
        }
      } catch (_) {}
    }

    return leaveAckPromise;
  }, [roomCode, room, currentUserId, isHost]);

  useEffect(() => {
    leaveRoomNowRef.current = leaveRoomNow;
  }, [leaveRoomNow]);

  // Xử lý khi người dùng chủ động bấm nút "Rời phòng" trên giao diện
  const handleLeave = useCallback(async (options = {}) => {
    isExplicitlyLeavingRef.current = true;
    // Ngắt kết nối LiveKit chủ động NGAY lập tức (trước khi setState) để SFU phát ParticipantDisconnected tức thì (<150ms)
    try {
      const disconnectPromise = livekitRoomRef.current?.disconnect(true);
      if (disconnectPromise && typeof disconnectPromise.catch === "function") {
        disconnectPromise.catch(() => {});
      }
    } catch (_) {}
    // Đóng ngay cửa sổ Document PiP (và chặn tự mở lại)
    setAutoPipEnabled(false);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("vsr:close-meet-pip"));
    }
    setLivekitToken(null);
    // Đợi server xác nhận ghi hostLeftAt / xóa participant (tối đa 900ms) trước khi tải Dashboard
    await Promise.race([
      leaveRoomNow(true, options),
      new Promise((resolve) => setTimeout(resolve, 900)),
    ]);
    router.push("/dashboard?book=rooms");
  }, [leaveRoomNow, router]);

  // Đồng bộ tức thì khi LiveKit SFU báo có người vào/rời trước cả Socket.io
  const handleLiveKitRemoteJoined = useCallback(
    (incoming) => {
      const incomingId = String(incoming?.id || "");
      if (!incomingId || incomingId === String(currentUserId || "")) return;

      if (lastLeaveToastRef.current.id === incomingId) {
        lastLeaveToastRef.current = { id: null, time: 0 };
      }
      clearUserRecentlyLeft(incomingId);

      setMembers((prev) => {
        if (prev.some((m) => String(m.id) === incomingId)) {
          return prev;
        }
        const hostId = room?.hostId?._id || room?.hostId;
        const memberObj = participantToMember(
          {
            userId: {
              _id: incomingId,
              id: incomingId,
              name: incoming.name,
              avatar: incoming.avatar,
              isPro: Boolean(incoming.isPro),
              equippedTitle: incoming.equippedTitle,
              title: incoming.title,
            },
            isTitleVisible: incoming.isTitleVisible,
          },
          hostId,
          currentUserId
        );
        return dedupeMembers([...prev, memberObj]);
      });

      const socket = socketRef.current;
      const nowMs = Date.now();
      if (socket && socket.connected && roomCode && nowMs - lastMembersSyncReqAtRef.current >= 1500) {
        lastMembersSyncReqAtRef.current = nowMs;
        socket.emit("room:request-members-sync", { roomCode });
      }
    },
    [currentUserId, room?.hostId, roomCode, clearUserRecentlyLeft]
  );

  const handleLiveKitRemoteLeft = useCallback(
    ({ userId, name }) => {
      const targetId = String(userId || "");
      const selfId = String(currentUserId || "");
      if (!targetId || targetId === selfId) return;

      markUserRecentlyLeft(targetId);

      setMembers((prev) => {
        const existed = prev.some((m) => !m.isYou && String(m.id) === targetId);
        if (!existed) return prev;
        return prev.filter((m) => m.isYou || String(m.id) !== targetId);
      });

      if (name) {
        const now = Date.now();
        if (!(lastLeaveToastRef.current.id === targetId && now - lastLeaveToastRef.current.time < 20000)) {
          lastLeaveToastRef.current = { id: targetId, time: now };
          addToast({
            key: `leave_${targetId}`,
            type: "leave",
            title: "Thành viên rời phòng",
            body: `${name} đã rời cuộc học.`,
          });
        }
      }

      const socket = socketRef.current;
      const nowMs = Date.now();
      if (socket && socket.connected && roomCode && nowMs - lastMembersSyncReqAtRef.current >= 1500) {
        lastMembersSyncReqAtRef.current = nowMs;
        socket.emit("room:request-members-sync", { roomCode });
      }
    },
    [currentUserId, addToast, roomCode, markUserRecentlyLeft]
  );

  // Cấu hình LiveKit tối ưu cho cả mobile (4G/Wi-Fi yếu) lẫn desktop:
  // adaptiveStream + dynacast + simulcast (h180/h360) giúp khung video hiện nhanh không nghẽn băng thông
  const livekitRoomOptions = useMemo(
    () => ({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: {
        resolution: VideoPresets.h540.resolution,
      },
      publishDefaults: {
        simulcast: true,
        videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
      },
    }),
    []
  );

  // Xử lý xác nhận chuyển phiên học sang thiết bị này (Google Meet: Chuyển qua thiết bị này)
  const handleConfirmSwitchDevice = useCallback(() => {
    isMultiDeviceRef.current = false;
    fetchedLivekitModeRef.current = null;
    const socket = socketRef.current;
    if (socket && socket.connected) {
      const targetRoomCode = roomCode || deviceConflictData?.targetRoomCode || deviceConflictData?.currentRoomCode;
      const targetRoomId = room?._id || deviceConflictData?.targetRoomId || deviceConflictData?.currentRoomId || targetRoomCode;

      socket.emit(
        "room:confirm-switch-device",
        {
          roomId: targetRoomId,
          roomCode: targetRoomCode,
        },
        () => {
          setDeviceConflictData(null);
          if (emitJoinRef.current) {
            emitJoinRef.current();
          }
        }
      );
    } else {
      setDeviceConflictData(null);
    }
  }, [room, deviceConflictData, roomCode]);

  // Xử lý xác nhận đồng thời tham gia tại 2 thiết bị (Google Meet: Đồng thời tham gia tại đây)
  const handleConfirmJoinBothDevices = useCallback(async () => {
    const targetRoomCode = roomCode || deviceConflictData?.targetRoomCode || deviceConflictData?.currentRoomCode;
    const targetRoomId = room?._id || deviceConflictData?.targetRoomId || deviceConflictData?.currentRoomId || targetRoomCode;

    isMultiDeviceRef.current = true;
    fetchedLivekitModeRef.current = null;

    // Bật chế độ Companion Mode (chống vọng/hú âm giống Google Meet): tự tắt loa & mic trên thiết bị thứ 2
    setIsCompanionMode(true);
    setIsSpeakerMuted(true);
    forceMuteActionRef.current?.();
    addToast({
      key: "companion_mode_audio",
      type: "info",
      title: "Chế độ thiết bị phụ (Companion)",
      body: "Đã tự động tắt mic & loa trên thiết bị này để tránh vọng âm. Bạn có thể bật lại loa trên thanh đầu trang.",
    });

    // Thông báo cho Socket backend biết đây là kết nối thiết bị đồng thời rồi mới kích hoạt LiveKit token đa thiết bị
    const socket = socketRef.current;
    if (socket && socket.connected) {
      socket.emit(
        "room:confirm-join-multi-device",
        {
          roomId: targetRoomId,
          roomCode: targetRoomCode,
        },
        () => {
          setDeviceConflictData(null);
          if (emitJoinRef.current) {
            emitJoinRef.current({ allowMultiDevice: true });
          }
          setLivekitJoinMode("multi");
        }
      );
    } else {
      setDeviceConflictData(null);
      if (emitJoinRef.current) {
        emitJoinRef.current({ allowMultiDevice: true });
      }
      setLivekitJoinMode("multi");
    }
  }, [room, deviceConflictData, roomCode, addToast]);

  const handleCancelSwitchDevice = useCallback(() => {
    setDeviceConflictData(null);
    router.push("/dashboard?book=rooms");
  }, [router]);

  // Sao chép liên kết mời vào phòng (kèm ?invite=1 để mở thẳng không bị đá về Intro)
  const handleCopyLink = useCallback(async () => {
    const code = room?.roomCode || roomCode;
    const inviteUrl =
      typeof window !== "undefined" && code
        ? `${window.location.origin}/room/${code}?invite=1`
        : typeof window !== "undefined"
          ? window.location.href
          : "";
    let ok = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard && inviteUrl) {
        await navigator.clipboard.writeText(inviteUrl);
        ok = true;
      }
    } catch (_) {}
    if (!ok && typeof document !== "undefined" && inviteUrl) {
      try {
        const ta = document.createElement("textarea");
        ta.value = inviteUrl;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch (_) {}
    }
    if (ok) {
      setCopiedLink(true);
      clearTimeout(copyLinkTimerRef.current);
      copyLinkTimerRef.current = setTimeout(() => setCopiedLink(false), 2000);
    }
  }, [room?.roomCode, roomCode]);

  // Sao chép mã phòng
  const handleCopyCode = useCallback(() => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard
        .writeText(room?.roomCode || roomCode)
        .catch(() => {});
    }
    setCopiedCode(true);
    clearTimeout(copyCodeTimerRef.current);
    copyCodeTimerRef.current = setTimeout(() => setCopiedCode(false), 2000);
  }, [room?.roomCode, roomCode]);

  // Bắt sự kiện người dùng rời phòng: đóng tab, F5, bấm nút Back trình duyệt
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (leaveRoomNowRef.current) {
        leaveRoomNowRef.current(false);
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pagehide", handleBeforeUnload);

    return () => {
      clearTimeout(copyLinkTimerRef.current);
      clearTimeout(copyCodeTimerRef.current);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pagehide", handleBeforeUnload);

      // Gọi leaveRoomNow khi người dùng rời phòng chủ động HOẶC bấm nút Back điện thoại / chuyển trang SPA
      // (vẫn bỏ qua StrictMode double-mount < 2 giây lúc vừa vào phòng)
      const livedLongEnough = Date.now() - mountTimeRef.current >= 2000;
      if ((isExplicitlyLeavingRef.current || livedLongEnough) && leaveRoomNowRef.current) {
        leaveRoomNowRef.current(true, { action: "leave_only", terminate: false });
      }
    };
  }, []);

  const displayCode = room?.roomCode || roomCode || "";
  const displayTitle = room?.title || room?.name || `Phòng ${displayCode}`;

  const pomodoroProgress =
    pomodoro.duration > 0
      ? Math.min(
          Math.max(
            ((pomodoro.duration - pomodoro.remaining) / pomodoro.duration) * 100,
            0
          ),
          100
        )
      : 0;

  if (!isMounted) {
    return (
      <div
        className="room-shell bg-[#EAE4D7] dark:bg-[#141210] flex flex-col min-h-[100dvh]"
        suppressHydrationWarning={true}
      >
        <div className="flex flex-1 items-center justify-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#D4C9B6] border-t-[#8B622D] dark:border-[#3a3128] dark:border-t-[#c3a47b]" />
        </div>
      </div>
    );
  }

  return (
    <LiveKitRoom
      token={livekitToken}
      serverUrl={livekitUrl}
      connect={Boolean(livekitToken && livekitUrl && !deviceConflictData && !isForceEvicted)}
      options={livekitRoomOptions}
      onDisconnected={(reason) => {
        console.log("[LiveKit] Ngat ket noi:", reason);
      }}
      onError={(err) => console.warn("[LiveKit] Room error:", err)}
      className="room-shell"
      data-lk-theme="default"
      suppressHydrationWarning={true}
    >
      {!isSpeakerMuted && <RoomAudioRenderer />}
      <LiveKitRemoteMuteController
        onRegisterMuteHandler={(fn) => {
          forceMuteActionRef.current = fn;
        }}
      />
      <LiveKitParticipantSyncBridge
        onRoomReady={handleLiveKitRoomReady}
        onRemoteParticipantJoined={handleLiveKitRemoteJoined}
        onRemoteParticipantLeft={handleLiveKitRemoteLeft}
      />
      {/* LiveKitSpeechBridge — Cầu nối nhận diện giọng nói khi mic bật và phát sóng cho người bật chép lời */}
      <LiveKitSpeechBridge
        roomCode={roomCode}
        currentUser={currentUser}
        currentUserId={currentUserId}
        socket={socketRef.current}
        transcriptionOn={transcriptionOn}
        roomHasActiveTranscription={roomHasActiveTranscription}
      />

      {/* Cửa sổ thu nhỏ thanh dọc Google Meet Picture-in-Picture tự động khi chuyển tab / app */}
      <RoomMeetPiP
        roomTitle={displayTitle}
        roomCode={displayCode}
        members={members}
        speakingId={speakingId}
        screenSharing={screenSharing}
        onLeave={handleLeave}
        autoPipEnabled={autoPipEnabled}
        onPipStateChange={setIsPipActive}
      />

      {/* Header phòng */}
      <header className="relative z-[30] flex shrink-0 items-center justify-between gap-3 border-b border-[#D4C9B6] bg-[#E9E2D4]/95 dark:border-[#3a3128] dark:bg-[#181513]/90 backdrop-blur-sm px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/dashboard?book=rooms"
            title="Về sảnh sách phòng học"
            onClick={() => {
              isExplicitlyLeavingRef.current = true;
              try {
                const disconnectPromise = livekitRoomRef.current?.disconnect(true);
                if (disconnectPromise && typeof disconnectPromise.catch === "function") {
                  disconnectPromise.catch(() => {});
                }
              } catch (_) {}
              setLivekitToken(null);
            }}
            className="shrink-0 hover:opacity-85 transition-opacity"
          >
            <img
              src="/image/logo.png"
              alt="Virtual Study Room Logo"
              className="h-7 w-auto object-contain drop-shadow-sm"
            />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="min-w-0 truncate font-serif text-base font-semibold tracking-tight text-[#2D241E] dark:text-[#f5ede3] sm:text-lg">
                {displayTitle}
              </h1>
              <Badge variant="muted" className="shrink-0 gap-1 font-normal">
                <Users className="h-3 w-3" strokeWidth={ICON_STROKE} />
                {members.length}
              </Badge>

              {/* Trạng thái phòng bị khóa đối với thành viên thông thường */}
              {!isHost && isLocked && (
                <Badge
                  variant="outline"
                  className="shrink-0 border-rose-600/35 bg-rose-500/15 text-rose-800 dark:border-[#8b2626]/40 dark:bg-[#8b2626]/20 dark:text-[#f5ede3] gap-1 text-[11px] font-normal py-0.5 px-2"
                  title="Phòng đang bị khóa bởi chủ phòng"
                >
                  <Lock className="h-3 w-3 text-rose-700 dark:text-[#c3a47b]" />
                  <span className="hidden sm:inline">Phòng bị khóa</span>
                </Badge>
              )}
            </div>

            {displayCode && (
              <button
                type="button"
                onClick={handleCopyCode}
                title="Sao chép mã phòng"
                aria-label="Sao chép mã phòng"
                id="btn-copy-room-code"
                className="mt-0.5 flex items-center gap-1.5 font-mono text-xs text-[#6B5E53] hover:text-[#8B622D] dark:text-[#a89b8d] dark:hover:text-[#c3a47b] transition"
              >
                <span className="tracking-widest">{displayCode}</span>
                {copiedCode ? (
                  <Check className="h-3 w-3 text-[#8B622D] dark:text-[#c3a47b]" strokeWidth={2} />
                ) : (
                  <Copy className="h-3 w-3" strokeWidth={1.75} />
                )}
              </button>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {/* Nút Khóa / Mở khóa phòng học (dành riêng cho Chủ phòng) */}
          {isHost && (
            <Button
              variant={isLocked ? "destructive" : "outline"}
              size="sm"
              type="button"
              onClick={handleToggleLock}
              id="btn-toggle-room-lock"
              className={cn(
                "gap-1.5 text-xs transition-colors",
                isLocked
                  ? "border-rose-600/45 bg-rose-600/15 text-rose-900 hover:bg-rose-600/25 dark:border-[#8b2626]/50 dark:bg-[#8b2626]/25 dark:text-[#f5ede3] dark:hover:bg-[#8b2626]/40"
                  : "border-[#CFC3AE] bg-[#F2EDE2]/75 text-[#2E2620] hover:bg-[#E3DCCD] dark:border-[#3a3128] dark:bg-transparent dark:text-[#d8c8b4] dark:hover:text-[#f5ede3] dark:hover:bg-[#201b18]"
              )}
              title={
                isLocked
                  ? "Phòng đang bị khóa. Người ngoài không thể vào. Bấm để mở khóa"
                  : "Khóa phòng học để ngăn thành viên bên ngoài truy cập"
              }
            >
              {isLocked ? (
                <>
                  <Lock className="h-3.5 w-3.5 text-rose-700 dark:text-[#f5ede3]" />
                  <span className="hidden sm:inline">Phòng đã khóa</span>
                </>
              ) : (
                <>
                  <Unlock className="h-3.5 w-3.5 text-[#8B622D] dark:text-[#c3a47b]" />
                  <span className="hidden sm:inline">Khóa phòng</span>
                </>
              )}
            </Button>
          )}

          {/* Nút bật/tắt loa nhanh khi đang ở chế độ thiết bị phụ (Companion Mode) */}
          {isCompanionMode && (
            <Button
              variant={isSpeakerMuted ? "outline" : "secondary"}
              size="sm"
              type="button"
              onClick={() => setIsSpeakerMuted((prev) => !prev)}
              id="btn-toggle-companion-audio"
              className={cn(
                "gap-1.5 text-xs transition-colors",
                isSpeakerMuted
                  ? "border-amber-600/45 bg-amber-500/15 text-amber-900 hover:bg-amber-500/25 dark:border-amber-500/40 dark:bg-amber-950/35 dark:text-amber-200 dark:hover:bg-amber-900/45"
                  : "border-[#CFC3AE] bg-[#F2EDE2]/75 text-[#2E2620] hover:bg-[#E3DCCD] dark:border-[#3a3128] dark:bg-[#201b18] dark:text-[#d8c8b4] dark:hover:text-[#f5ede3]"
              )}
              title={
                isSpeakerMuted
                  ? "Đang tắt loa trên thiết bị phụ để chống vọng âm. Bấm để bật loa"
                  : "Đang bật loa trên thiết bị phụ. Bấm để tắt loa chống vọng âm"
              }
            >
              {isSpeakerMuted ? (
                <>
                  <VolumeX className="h-3.5 w-3.5 text-amber-700 dark:text-amber-300" />
                  <span className="hidden sm:inline">Loa: Tắt (Phụ)</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5 text-[#8B622D] dark:text-[#c3a47b]" />
                  <span className="hidden sm:inline">Loa: Bật (Phụ)</span>
                </>
              )}
            </Button>
          )}

          {/* Bộ chọn trạng thái tập trung cá nhân (Focus Status Widget) */}
          <FocusStatusSelector
            currentStatus={myFocusStatus}
            onSelectStatus={handleUpdateFocusStatus}
          />
          {/* Nút bật/tắt hiển thị danh hiệu ở Header (góc phải) */}
          <Button
            variant={showTitle ? "secondary" : "outline"}
            size="sm"
            type="button"
            onClick={handleToggleTitle}
            id="btn-toggle-title-header"
            className="gap-1.5 text-xs border-[#CFC3AE] bg-[#F2EDE2]/75 text-[#2E2620] hover:bg-[#E3DCCD] dark:border-[#3a3128] dark:bg-transparent dark:text-[#d8c8b4] dark:hover:text-[#f5ede3] dark:hover:bg-[#201b18] transition-colors"
            title={showTitle ? "Tắt hiển thị danh hiệu của bạn" : "Bật hiển thị danh hiệu của bạn"}
          >
            <Award className={cn("h-3.5 w-3.5", showTitle ? "text-[#8B622D] dark:text-[#c3a47b]" : "text-[#6B5E53] dark:text-[#75695e]")} />
            <span className="hidden sm:inline">
              {showTitle ? "Danh hiệu: Bật" : "Danh hiệu: Tắt"}
            </span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={handleCopyLink}
            id="btn-copy-room-link"
            className="hidden gap-1.5 sm:inline-flex border-[#CFC3AE] bg-[#F2EDE2]/75 text-[#2E2620] hover:bg-[#E3DCCD] dark:border-[#3a3128] dark:bg-[#201b18]/80 dark:text-[#d8c8b4] dark:hover:text-[#f5ede3] dark:hover:bg-[#29231f]"
            aria-label="Sao chép liên kết phòng"
          >
            {copiedLink ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#8B622D] dark:text-[#c3a47b]" strokeWidth={2} />
                Đã sao chép
              </>
            ) : (
              <>
                <Link2 className="h-3.5 w-3.5 text-[#8B622D] dark:text-[#c3a47b]" strokeWidth={ICON_STROKE} />
                Sao chép liên kết
              </>
            )}
          </Button>

          {/* Nút Sakura QR mời vào phòng */}
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={() => setIsQRModalOpen(true)}
            id="btn-room-qr-code"
            className="gap-1.5 text-xs border-[#CFC3AE] bg-[#F2EDE2]/75 text-[#2E2620] hover:bg-[#E3DCCD] dark:border-[#3a3128] dark:bg-transparent dark:text-[#d8c8b4] dark:hover:text-[#f5ede3] dark:hover:bg-[#201b18]"
            title="Sakura QR 3D mời vào phòng"
          >
            <QrCode className="h-3.5 w-3.5 text-[#b95f6c] dark:text-[#f2a7bb]" strokeWidth={1.75} />
            <span className="hidden sm:inline">Sakura QR</span>
          </Button>

          {/* Nút chuyển đổi giao diện Sáng / Tối */}
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={() => setTheme(isDark ? "light" : "dark")}
            id="btn-toggle-room-theme"
            className="gap-1.5 text-xs border-[#CFC3AE] bg-[#F2EDE2]/75 text-[#2E2620] hover:bg-[#E3DCCD] dark:border-[#3a3128] dark:bg-transparent dark:text-[#d8c8b4] dark:hover:text-[#f5ede3] dark:hover:bg-[#201b18] transition-colors"
            title={isDark ? "Chuyển sang chế độ Sáng" : "Chuyển sang chế độ Tối"}
          >
            {isDark ? (
              <>
                <Sun className="h-3.5 w-3.5 text-amber-400" />
                <span className="hidden sm:inline">Sáng</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-indigo-600" />
                <span className="hidden sm:inline">Tối</span>
              </>
            )}
          </Button>

          {/* Nút Thu nhỏ thanh dọc Google Meet PiP */}
          <Button
            variant={isPipActive ? "secondary" : "outline"}
            size="sm"
            type="button"
            onClick={() => {
              if (typeof window !== "undefined") {
                window.dispatchEvent(new CustomEvent("vsr:toggle-meet-pip"));
              }
            }}
            id="btn-room-meet-pip-header"
            className={cn(
              "gap-1.5 text-xs transition-colors",
              isPipActive
                ? "border-[#9C7440]/50 bg-[#9C7440]/15 text-[#8B622D] hover:bg-[#9C7440]/25 dark:border-amber-500/50 dark:bg-amber-500/20 dark:text-amber-300 dark:hover:bg-amber-500/30"
                : "border-[#CFC3AE] bg-[#F2EDE2]/75 text-[#2E2620] hover:bg-[#E3DCCD] dark:border-[#3a3128] dark:bg-transparent dark:text-[#d8c8b4] dark:hover:text-[#f5ede3] dark:hover:bg-[#201b18]"
            )}
            title={isPipActive ? "Đang mở cửa sổ thu nhỏ Meet PiP" : "Thu nhỏ thành thanh dọc (Google Meet PiP) khi chuyển tab"}
          >
            <PictureInPicture2 className="h-3.5 w-3.5 text-[#8B622D] dark:text-[#c3a47b]" />
            <span className="hidden md:inline">Thu nhỏ (PiP)</span>
          </Button>

          {/* Nút Điều chỉnh chế độ xem (Google Meet Change Layout) */}
          <Button
            variant="outline"
            size="sm"
            type="button"
            onClick={() => setIsLayoutSettingsOpen(true)}
            id="btn-room-change-layout-header"
            className="gap-1.5 text-xs border-[#CFC3AE] bg-[#F2EDE2]/75 text-[#2E2620] hover:bg-[#E3DCCD] dark:border-[#3a3128] dark:bg-transparent dark:text-[#d8c8b4] dark:hover:text-[#f5ede3] dark:hover:bg-[#201b18] transition-colors"
            title="Điều chỉnh chế độ xem (Google Meet)"
          >
            <LayoutGrid className="h-3.5 w-3.5 text-[#8B622D] dark:text-[#8ab4f8]" />
            <span className="hidden md:inline">
              Bố cục ({layoutMode === "auto" ? "Tự động" : layoutMode === "grid" ? "Ô" : layoutMode === "spotlight" ? "Tiêu điểm" : "Thanh bên"})
            </span>
          </Button>

          {/* Chuông thông báo hoạt động phòng học (tin nhắn, file, giơ tay, yêu cầu vào phòng) */}
          <RoomNotificationBell
            roomCode={roomCode}
            currentUserId={currentUserId}
            isHost={isHost}
            onAddToast={addToast}
            onOpenChat={() => {
              setPanelTab("chat");
              setPanelOpen(true);
            }}
            onOpenFiles={() => {
              setPanelTab("files");
              setPanelOpen(true);
            }}
            onOpenMembers={() => {
              setPanelTab("members");
              setPanelOpen(true);
            }}
            onOpenApproval={() => {
              setPanelTab("approval");
              setPanelOpen(true);
            }}
          />

          <Button
            variant="secondary"
            size="sm"
            type="button"
            onClick={() => setPanelOpen((v) => !v)}
            aria-pressed={panelOpen}
            id="btn-open-panel"
            className={cn(
              "border transition-colors",
              panelOpen
                ? "border-[#9C7440]/55 bg-[#9C7440]/15 text-[#8B622D] hover:bg-[#9C7440]/25 dark:border-[#c3a47b]/50 dark:bg-[#c3a47b]/20 dark:text-[#f5ede3] dark:hover:bg-[#c3a47b]/30"
                : "border-[#CFC3AE] bg-[#E3DCCD] text-[#2E2620] hover:bg-[#DAD1BE] dark:border-[#3a3128] dark:bg-[#201b18] dark:text-[#d8c8b4] dark:hover:bg-[#26201c] dark:hover:text-[#f5ede3]"
            )}
          >
            Panel
          </Button>
        </div>
      </header>

      {/* Banner thông báo quyền thiết bị */}
      {permissionError && (
        <div className="relative z-30 mx-4 mt-3 flex items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50/95 px-4 py-2.5 text-xs text-rose-900 dark:border-rose-500/30 dark:bg-rose-950/80 dark:text-rose-200 backdrop-blur sm:mx-6">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <span>{permissionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setPermissionError("")}
            className="rounded p-0.5 text-rose-600 hover:text-rose-900 dark:text-rose-400 transition dark:hover:text-rose-200"
            aria-label="Đóng thông báo"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Vùng nội dung chính + Panel bên (docked trên desktop lg+, drawer trên mobile) */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
          <div className="mx-auto flex h-full w-full max-w-6xl flex-col p-3 pb-20 sm:p-4 sm:pb-24">
            {room?.category === "chess" || room?.type === "chess" ? (
              <ChessStage
                room={room}
                members={members}
                currentUser={currentUser}
                socket={socketRef.current}
                speakingId={speakingId}
                isHost={isHost}
                onAddToast={addToast}
              />
            ) : (
              <LiveKitVideoStage
                members={members}
                hiddenUserIds={hiddenLiveKitIds}
                speakingId={speakingId}
                onScreenShareStateChange={setScreenSharing}
                layoutMode={layoutMode}
                maxTiles={maxTiles}
                hideNonVideo={hideNonVideo}
                pinnedMemberId={pinnedMemberId}
                onPinMember={setPinnedMemberId}
              />
            )}
          </div>
        </main>

        {/* Panel bên */}
        <RoomSidePanel
          open={panelOpen}
          onOpenChange={setPanelOpen}
          initialTab={panelTab}
          members={members}
          messages={messages}
          onSendMessage={handleSendMessage}
          onRecallMessage={handleRecallMessage}
          roomFiles={roomFiles}
          roomCode={roomCode}
          onKickMember={handleKickMember}
          onBanMember={handleBanMember}
          currentUserId={currentUserId}
          roomName={displayTitle}
          hostId={String(room?.hostId?._id || room?.hostId || "")}
          focusMinutes={focusMinutes}
          onFocusMinutesChange={handleFocusMinutesChange}
          pomodoroMinutes={Math.floor(pomodoro.remaining / 60)}
          pomodoroSeconds={pomodoro.remaining % 60}
          pomodoroRunning={pomodoro.isRunning}
          onTogglePomodoro={handleTogglePomodoro}
          onResetPomodoro={handleResetPomodoro}
          pomodoroProgress={pomodoroProgress}
          isPro={isPro}
          onUpgradeClick={() => setIsPricingOpen(true)}
          pendingMembers={pendingMembers}
          onApproveJoinRequest={handleApproveJoin}
          onRejectJoinRequest={handleRejectJoin}
          onApproveAllJoinRequests={handleApproveAllJoin}
          onForceMuteUser={handleForceMuteUser}
          onForceMuteAll={handleForceMuteAll}
          onTransferHost={handleTransferHost}
          pinnedItem={pinnedItem}
          onPinItem={handlePinItem}
          onUnpinItem={handleUnpinItem}
          onCreatePoll={handleCreatePoll}
          onVotePoll={handleVotePoll}
          onLockPoll={handleLockPoll}
          onRecallPoll={handleRecallPoll}
          onAddOptionPoll={handleAddOptionPoll}
          onAddToast={addToast}
          hasExternalModalOpen={isPricingOpen || isTitlesModalOpen || isLayoutSettingsOpen}
        />
      </div>

      {/* Thanh công cụ nổi LiveKit */}
      <LiveKitDockBridge
        panelOpen={panelOpen}
        onTogglePanel={() => {
          if (panelOpen && panelTab === "ai") {
            setPanelTab("chat");
          } else {
            setPanelOpen((v) => !v);
          }
        }}
        onToggleAITutor={handleToggleAITutor}
        isAITutorOpen={panelOpen && panelTab === "ai"}
        whiteboardOpen={whiteboardOpen}
        onToggleWhiteboard={() => setWhiteboardOpen((v) => !v)}
        onLeave={handleLeave}
        screenSharing={screenSharing}
        onToggleScreenState={setScreenSharing}
        onPermissionError={handlePermissionError}
        transcriptionOn={transcriptionOn}
        onToggleTranscription={handleToggleTranscription}
        isPro={isPro}
        onUpgradeClick={() => setIsPricingOpen(true)}
        isHandRaised={isHandRaised}
        onToggleHand={handleToggleHand}
        onSendReaction={handleSendReaction}
        isHost={isHost}
        participantsCount={members.length}
        isPipActive={isPipActive}
        onTogglePip={() => {
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("vsr:toggle-meet-pip"));
          }
        }}
        onOpenLayoutSettings={() => setIsLayoutSettingsOpen(true)}
      />

      {/* Bảng vẽ chung (Whiteboard Overlay Modal) */}
      <Whiteboard
        open={whiteboardOpen}
        onClose={() => setWhiteboardOpen(false)}
        roomCode={roomCode}
        socket={socketRef.current}
      />

      {/* Hiệu ứng thả cảm xúc bay lượn trên màn hình (Floating Emoji Reactions) */}
      <FloatingReactions reactions={reactions} />

      {/* Toast thông báo góc dưới trái */}
      <RoomToastContainer toasts={toasts} onDismiss={dismissToast} />

      {/* Live Transcription Overlay — hiển thị khi Pro bật hoặc bảo toàn khi phiên học vừa kết thúc */}
      <TranscriptionOverlay
        isActive={isPro && transcriptionOn}
        roomCode={roomCode}
        userName={currentUser?.name || "Bạn"}
        userId={currentUserId}
        socket={socketRef.current}
        isSessionEnded={isSessionEnded}
        panelOpen={panelOpen}
        onClose={handleCloseTranscription}
      />

      {/* Banner thông báo kết thúc phiên họp khi người dùng đang giữ bảng chép lời */}
      {isSessionEnded && transcriptionOn && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 rounded-full border border-[#9C7440]/45 bg-[#F2EDE2]/95 px-4 py-2 text-[#2E2620] dark:border-amber-500/40 dark:bg-[#1c1815]/95 dark:text-[#f5ede3] shadow-2xl backdrop-blur-sm animate-in fade-in slide-in-from-top-4">
          <span className="flex h-2 w-2 rounded-full bg-[#8B622D] dark:bg-amber-400 animate-pulse" />
          <span className="text-xs text-[#2E2620] dark:text-[#f5ede3]">
            Phiên học đã kết thúc. Bản chép lời của bạn đã được bảo toàn ở góc phải.
          </span>
          <button
            onClick={() => router.push("/dashboard?book=rooms")}
            className="rounded-full bg-[#9C7440] hover:bg-[#8B622D] text-[#F7F4EC] dark:bg-amber-500 dark:hover:bg-amber-400 px-3 py-1 text-xs font-semibold dark:text-zinc-950 transition"
          >
            Về sảnh chính
          </button>
        </div>
      )}

      {/* Pricing Modal cho nâng cấp Pro */}
      <PricingModal
        isOpen={isPricingOpen}
        onClose={() => setIsPricingOpen(false)}
        user={currentUser}
      />

      {/* Bộ sưu tập Danh hiệu & Quân hàm Modal */}
      <TitlesModal
        isOpen={isTitlesModalOpen}
        onClose={() => setIsTitlesModalOpen(false)}
        onEquippedChange={(newTitle) => {
          setMembers((prev) =>
            prev.map((m) =>
              m.isYou ? { ...m, equippedTitle: newTitle } : m
            )
          );
        }}
      />

      {/* Modal hiển thị mã QR mời vào phòng học */}
      <RoomQRCodeModal
        open={isQRModalOpen}
        onOpenChange={setIsQRModalOpen}
        roomCode={displayCode}
        roomTitle={displayTitle}
        accessType={room?.accessType || "OPEN"}
      />

      {/* Modal Điều chỉnh chế độ xem (Google Meet Change Layout) */}
      <RoomLayoutSettingsModal
        isOpen={isLayoutSettingsOpen}
        onClose={() => setIsLayoutSettingsOpen(false)}
        layoutMode={layoutMode}
        onLayoutModeChange={handleLayoutModeChange}
        maxTiles={maxTiles}
        onMaxTilesChange={handleMaxTilesChange}
        hideNonVideo={hideNonVideo}
        onHideNonVideoChange={handleHideNonVideoChange}
      />

      {/* Modal Phát hiện Xung đột Thiết bị Chuẩn Google Meet */}
      {deviceConflictData && (() => {
        const conflictUser = deviceConflictData.user || currentUser;
        const displayName = conflictUser?.name || currentUser?.name || "Người dùng";
        const displayEmail = conflictUser?.email || currentUser?.email || "student@studyspace.edu.vn";
        const userInitial = displayName.charAt(0).toUpperCase() || "D";
        const userAvatar = conflictUser?.avatar || currentUser?.avatar || "";
        const targetCode = roomCode || deviceConflictData.targetRoomCode || deviceConflictData.currentRoomCode;
        const targetTitle = deviceConflictData.targetRoomTitle || room?.title || "Cuộc gọi này dành cho mọi người";
        const previewList = Array.isArray(deviceConflictData.previewParticipants)
          ? deviceConflictData.previewParticipants.filter(Boolean)
          : [];
        const totalMembers = deviceConflictData.membersCount || (previewList.length > 0 ? previewList.length : 1);
        const remainingCount = Math.max(0, totalMembers - previewList.length);

        return (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 dark:bg-black/85 backdrop-blur-md p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200">
            <div className="relative w-full max-w-[420px] rounded-[32px] border border-[#D4C9B6] bg-[#F2EDE2] text-[#2E2620] dark:border-[#3a3128] dark:bg-[#1c1815] dark:text-[#f5ede3] shadow-2xl overflow-hidden flex flex-col">
              {/* Top Navigation Bar: Back arrow, room code, close */}
              <div className="flex items-center justify-between px-5 pt-4 pb-2">
                <button
                  type="button"
                  onClick={handleCancelSwitchDevice}
                  className="p-2 -ml-2 rounded-full hover:bg-[#E3DCCD] text-[#5D5147] dark:hover:bg-[#29231f] dark:text-[#d8c8b4] transition-colors"
                  title="Quay lại"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>

                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#E3DCCD] border border-[#CFC3AE] text-xs font-mono font-medium text-[#2E2620] dark:bg-[#201b18] dark:border-[#3a3128] dark:text-[#d8c8b4] shadow-sm">
                  <Link2 className="w-3.5 h-3.5 text-[#8B622D] dark:text-[#c3a47b]" />
                  <span className="tracking-wide lowercase">{targetCode}</span>
                </div>

                <button
                  type="button"
                  onClick={handleCancelSwitchDevice}
                  className="p-2 -mr-2 rounded-full hover:bg-[#E3DCCD] text-[#6B5E53] hover:text-[#2E2620] dark:hover:bg-[#29231f] dark:text-[#a89b8d] dark:hover:text-[#f5ede3] transition-colors"
                  title="Đóng"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Header Title & Participant Overview */}
              <div className="px-6 pt-2 pb-3 text-center">
                <h3 className="text-base sm:text-lg font-medium text-[#2E2620] dark:text-[#f5ede3] tracking-tight">
                  {targetTitle}
                </h3>
                <p className="text-xs text-[#6B5E53] dark:text-[#a89b8d] mt-1 line-clamp-2 leading-relaxed">
                  {previewList.length > 0 ? (
                    <>
                      Đang tham gia cuộc gọi:{" "}
                      <span className="text-[#2E2620] dark:text-[#f5ede3] font-medium">
                        {previewList.join(", ")}
                      </span>
                      {remainingCount > 0 && (
                        <span> và {remainingCount} người khác</span>
                      )}
                    </>
                  ) : (
                    "Tài khoản này hiện đang tham gia cuộc gọi trên một thiết bị khác"
                  )}
                </p>
              </div>

              {/* Central Video Preview Card */}
              <div className="px-6 py-2">
                <div className="mx-auto w-[240px] sm:w-[260px] h-[300px] sm:h-[320px] rounded-[28px] bg-[#E3DCCD] border border-[#D4C9B6] dark:bg-[#201b18] dark:border-[#3a3128] relative flex flex-col items-center justify-between p-4 shadow-xl overflow-hidden">
                  {/* Subtle top indicator */}
                  <div className="w-full flex justify-end">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-800 border-emerald-600/30 dark:bg-emerald-500/20 dark:text-emerald-300 text-[10px] font-medium border dark:border-emerald-500/30">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 animate-pulse" />
                      Đang online
                    </span>
                  </div>

                  {/* Large Avatar Centerpiece */}
                  <div className="my-auto flex flex-col items-center">
                    {userAvatar ? (
                      <img
                        src={userAvatar}
                        alt={displayName}
                        className="w-28 h-28 rounded-full object-cover shadow-2xl ring-4 ring-[#CFC3AE]/70 dark:ring-black/40"
                      />
                    ) : (
                      <div className="w-28 h-28 rounded-full bg-[#9C7440] text-[#F7F4EC] dark:bg-[#c3a47b] dark:text-[#161311] text-5xl font-light flex items-center justify-center shadow-2xl ring-4 ring-[#CFC3AE]/70 dark:ring-black/40 select-none">
                        {userInitial}
                      </div>
                    )}
                  </div>

                  {/* Floating Cam & Mic preview off indicators + User Name */}
                  <div className="w-full flex flex-col items-center gap-2">
                    <div className="flex items-center gap-3">
                      <div
                        className="w-11 h-11 rounded-full bg-rose-100 text-rose-700 border border-rose-300 dark:bg-[#f2b8b5] dark:text-[#601410] dark:border-transparent flex items-center justify-center shadow-md select-none"
                        title="Camera đang tắt"
                      >
                        <VideoOff className="w-5 h-5" />
                      </div>
                      <div
                        className="w-11 h-11 rounded-full bg-rose-100 text-rose-700 border border-rose-300 dark:bg-[#f2b8b5] dark:text-[#601410] dark:border-transparent flex items-center justify-center shadow-md select-none"
                        title="Microphone đang tắt"
                      >
                        <MicOff className="w-5 h-5" />
                      </div>
                    </div>
                    <div className="text-xs font-medium text-[#2E2620] dark:text-[#d8c8b4] tracking-wide truncate max-w-[220px] text-center pt-1">
                      {displayName}
                    </div>
                  </div>
                </div>

                {/* User Account Capsule Pill */}
                <div className="mt-3 flex justify-center">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E3DCCD] border border-[#CFC3AE] text-xs text-[#2E2620] dark:bg-[#201b18] dark:border-[#3a3128] dark:text-[#d8c8b4] max-w-[90%] shadow-sm">
                    <div className="w-4 h-4 rounded-full bg-[#9C7440] text-[10px] text-[#F7F4EC] dark:bg-[#c3a47b] dark:text-[#161311] flex items-center justify-center font-bold shrink-0">
                      {userInitial}
                    </div>
                    <span className="truncate font-mono text-[11px] text-[#5D5147] dark:text-[#d8c8b4]">
                      {displayEmail}
                    </span>
                  </div>
                </div>
              </div>

              {/* Bottom Sheet Action Drawer */}
              <div className="mt-3 p-5 pt-3 bg-[#E7E0D2] border-t border-[#D4C9B6] dark:bg-[#201b18] dark:border-[#3a3128] space-y-3.5">
                {/* Drawer handle */}
                <div className="w-9 h-1 rounded-full bg-[#CFC3AE] dark:bg-white/20 mx-auto mb-1" />

                {/* Option 1: Hero Button - Đồng thời tham gia tại đây (2 thiết bị cùng vào 1 user) */}
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={handleConfirmJoinBothDevices}
                    className="w-full py-3.5 px-6 rounded-full bg-[#9C7440] hover:bg-[#8B622D] active:scale-[0.98] text-[#F7F4EC] dark:bg-[#c3a47b] dark:hover:bg-[#d6b88f] dark:text-[#161311] font-medium text-sm sm:text-base flex items-center justify-center gap-2.5 transition-all shadow-lg shadow-[#9C7440]/20 dark:shadow-[#c3a47b]/20"
                    id="btn-confirm-join-multi-device"
                    title="Tham gia thêm trên thiết bị này (tự tắt mic & loa tránh vọng âm như Google Meet Companion)"
                  >
                    <Video className="w-5 h-5 fill-current" />
                    <span className="font-semibold tracking-tight">Đồng thời tham gia tại đây</span>
                  </button>
                  <p className="text-[11px] text-center text-[#6B5E53] dark:text-[#a89b8d] leading-tight">
                    Tự tắt mic & loa tránh vọng âm; 2 camera cùng bật sẽ hiện thành 2 ô riêng
                  </p>
                </div>

                {/* Option 2 & Cancel row */}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleConfirmSwitchDevice}
                    className="flex-1 py-2.5 px-3 rounded-full bg-[#F2EDE2] hover:bg-[#DAD1BE] active:scale-[0.98] border border-[#CFC3AE] text-[#2E2620] dark:bg-[#29231f] dark:hover:bg-[#332b26] dark:border-[#3a3128] dark:text-[#f5ede3] text-xs font-medium flex items-center justify-center gap-1.5 transition-colors shadow-sm"
                    id="btn-confirm-switch-device"
                    title="Thiết bị ban đầu tự động rời khỏi phòng họp"
                  >
                    <Cast className="w-4 h-4 text-[#6B5E53] dark:text-[#a89b8d] shrink-0" />
                    <span className="truncate">Chuyển qua thiết bị này</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCancelSwitchDevice}
                    className="py-2.5 px-4 rounded-full hover:bg-[#DAD1BE] border border-[#CFC3AE] text-[#5D5147] hover:text-[#2E2620] dark:hover:bg-[#29231f] dark:border-[#3a3128] dark:text-[#a89b8d] dark:hover:text-[#f5ede3] text-xs font-medium transition-colors"
                    id="btn-cancel-switch-device"
                  >
                    Ở lại ngoài này
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Màn hình thông báo bị ngắt phiên do chuyển sang thiết bị khác */}
      {isForceEvicted && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 dark:bg-black/85 backdrop-blur-lg p-4 animate-in fade-in duration-300">
          <div className="w-full max-w-md rounded-2xl border border-[#CFC3AE] bg-[#F2EDE2] p-6 shadow-2xl dark:border-[#3a3128] dark:bg-[#1c1815] text-center space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#9C7440]/35 bg-[#9C7440]/15 text-[#8B622D] dark:border-[#c3a47b]/30 dark:bg-[#c3a47b]/10 dark:text-[#c3a47b]">
              <Laptop className="h-7 w-7" />
            </div>
            <h3 className="font-serif text-lg font-bold text-[#2E2620] dark:text-[#f5ede3]">
              Đã chuyển phiên học
            </h3>
            <p className="text-sm leading-relaxed text-[#5D5147] dark:text-[#a89b8d]">
              {evictedReason || "Bạn đã rời phòng học do tài khoản vừa được chuyển sang sử dụng trên một thiết bị khác."}
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => router.push("/dashboard?book=rooms")}
                className="w-full py-2.5 rounded-xl text-sm font-semibold bg-[#9C7440] text-[#F7F4EC] hover:bg-[#8B622D] dark:bg-[#c3a47b] dark:text-[#161311] dark:hover:bg-[#d6b88f] transition-colors shadow-md"
              >
                Quay lại danh sách phòng
              </button>
            </div>
          </div>
        </div>
      )}
    </LiveKitRoom>
  );
}

