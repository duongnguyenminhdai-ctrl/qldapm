"use client";

import { useEffect, useMemo } from "react";
import { Track } from "livekit-client";
import {
  useTracks,
  useParticipants,
  VideoTrack,
} from "@livekit/components-react";
import { ScreenShare, Users, EyeOff, Pin } from "lucide-react";
import { cn } from "@/lib/utils";
import { VideoTile } from "@/components/room/VideoTile";
import { ScreenShareViewer } from "@/components/room/ScreenShareViewer";

/**
 * Tính toán class lưới CSS cân xứng tự động theo số ô (hỗ trợ tối đa tới 49 ô như Google Meet)
 */
function getGridClasses(tileCount) {
  if (tileCount <= 1) return "grid-cols-1 grid-rows-1 max-w-4xl mx-auto";
  if (tileCount === 2) return "grid-cols-1 sm:grid-cols-2 grid-rows-2 sm:grid-rows-1 max-w-5xl mx-auto";
  if (tileCount <= 4) return "grid-cols-2 grid-rows-2";
  if (tileCount <= 6) return "grid-cols-2 sm:grid-cols-3 grid-rows-3 sm:grid-rows-2";
  if (tileCount <= 9) return "grid-cols-3 grid-rows-3";
  if (tileCount <= 12) return "grid-cols-3 sm:grid-cols-4 grid-rows-4 sm:grid-rows-3";
  if (tileCount <= 16) return "grid-cols-4 grid-rows-4";
  if (tileCount <= 20) return "grid-cols-4 sm:grid-cols-5 grid-rows-5 sm:grid-rows-4";
  if (tileCount <= 25) return "grid-cols-5 grid-rows-5";
  if (tileCount <= 30) return "grid-cols-5 sm:grid-cols-6 grid-rows-6 sm:grid-rows-5";
  if (tileCount <= 36) return "grid-cols-6 grid-rows-6";
  if (tileCount <= 42) return "grid-cols-6 sm:grid-cols-7 grid-rows-7 sm:grid-rows-6";
  return "grid-cols-7 grid-rows-7";
}

/**
 * Ô tóm tắt người dùng còn lại (+X người khác) khi vượt quá số ô tối đa (Google Meet Overflow Tile)
 */
function OverflowTile({ count }) {
  return (
    <div className="relative flex flex-col items-center justify-center rounded-2xl border border-[#D4C9B6] bg-[#F2EDE2] dark:border-[#3a3128] dark:bg-[#1c1815] shadow-lg p-4 text-center select-none overflow-hidden h-full w-full animate-in fade-in duration-200">
      <div className="w-12 h-12 rounded-full bg-[#9C7440] text-[#F7F4EC] dark:bg-[#c3a47b] dark:text-[#161311] flex items-center justify-center font-bold text-base shadow-md ring-4 ring-[#CFC3AE]/50 dark:ring-white/10 mb-2">
        <Users className="w-6 h-6" />
      </div>
      <div className="text-sm font-semibold text-[#2E2620] dark:text-[#f5ede3]">
        {count} người khác
      </div>
      <div className="text-xs text-[#6B5E53] dark:text-[#a89b8d] mt-0.5">
        trong cuộc họp
      </div>
    </div>
  );
}

/**
 * LiveKitVideoStage - Bố cục video phòng học chuẩn Google Meet
 * Hỗ trợ 4 chế độ:
 * 1. "auto": Tự động (linh động) ✦
 * 2. "grid": Ô (cũ)
 * 3. "spotlight": Tiêu điểm
 * 4. "sidebar": Thanh bên
 * Kèm thanh trượt "Số ô" (6 - 49) và toggle "Ẩn ô không có video".
 */
export function LiveKitVideoStage({
  members = [],
  hiddenUserIds = [],
  speakingId = null,
  onScreenShareStateChange,
  layoutMode = "auto",
  maxTiles = 16,
  hideNonVideo = false,
  pinnedMemberId = null,
  onPinMember,
}) {
  const participants = useParticipants();

  // Lắng nghe tất cả các tracks camera và chia sẻ màn hình
  const trackReferences = useTracks(
    [Track.Source.Camera, Track.Source.ScreenShare],
    { onlySubscribed: false }
  );

  // Tìm track chia sẻ màn hình nếu có
  const screenShareTrack = trackReferences.find(
    (trackRef) =>
      trackRef.source === Track.Source.ScreenShare &&
      trackRef.publication &&
      !trackRef.publication.isMuted
  );

  const hasScreenShare = Boolean(screenShareTrack);

  useEffect(() => {
    if (onScreenShareStateChange) {
      onScreenShareStateChange(hasScreenShare);
    }
  }, [hasScreenShare, onScreenShareStateChange]);

  // Lọc riêng các tracks camera
  const cameraTracks = trackReferences.filter(
    (trackRef) => trackRef.source === Track.Source.Camera
  );

  // Hợp nhất dữ liệu giữa Socket.io members và LiveKit participants
  // Quan trọng: Nếu 1 user tham gia đồng thời trên nhiều thiết bị (id & id_dev_*),
  // phải gom TẤT CẢ participants cùng userId, ưu tiên luồng camera đang bật và hợp (OR) trạng thái mic/cam/speaking.
  const getParticipantBaseId = (p) => {
    if (!p) return "";
    if (p.metadata) {
      try {
        const parsed = JSON.parse(p.metadata);
        if (parsed?.userId) return String(parsed.userId).split("_dev_")[0];
      } catch (_) {}
    }
    return String(p.identity || "").split("_dev_")[0];
  };

  const pickActiveCameraTrack = (tracks) =>
    tracks.find((t) => t.participant?.isCameraEnabled && !t.publication?.isMuted && t.publication?.track) ||
    tracks.find((t) => t.participant?.isCameraEnabled && !t.publication?.isMuted) ||
    tracks.find((t) => t.participant?.isCameraEnabled) ||
    tracks[0];

  const getActiveCameraTracksByDevice = (tracks) => {
    const byIdentity = new Map();
    for (const t of tracks) {
      const pub = t?.publication;
      const p = t?.participant;
      const id = String(p?.identity || "");
      if (!id || !p?.isCameraEnabled || !pub || pub.isMuted) continue;
      if (!pub.track && pub.isSubscribed === false) continue;
      if (!byIdentity.has(id) || (pub.track && !byIdentity.get(id)?.publication?.track)) {
        byIdentity.set(id, t);
      }
    }
    return Array.from(byIdentity.values()).sort((a, b) => {
      if (a.participant?.isLocal && !b.participant?.isLocal) return -1;
      if (!a.participant?.isLocal && b.participant?.isLocal) return 1;
      return 0;
    });
  };

  const matchedLkIdentities = new Set();

  const enrichedFromSocket = members.flatMap((member) => {
    const memberIdStr = String(member.id || "");
    const matchedParticipants = participants.filter((p) => {
      const pId = String(p.identity || "");
      const baseId = getParticipantBaseId(p);
      return (
        (baseId && baseId === memberIdStr) ||
        pId === memberIdStr ||
        pId.startsWith(`${memberIdStr}_dev_`) ||
        (p.name && member.name && p.name.trim() === member.name.trim())
      );
    });

    const matchedIdentities = new Set();
    for (const p of matchedParticipants) {
      if (p?.identity) {
        const pidStr = String(p.identity);
        matchedLkIdentities.add(pidStr);
        matchedIdentities.add(pidStr);
      }
    }

    const matchedCameraTracks = cameraTracks.filter((t) => {
      const tid = String(t.participant?.identity || "");
      const tBase = getParticipantBaseId(t.participant);
      return (
        matchedIdentities.has(tid) ||
        (tBase && tBase === memberIdStr) ||
        tid === memberIdStr ||
        tid.startsWith(`${memberIdStr}_dev_`)
      );
    });
    const activeCamTracks = getActiveCameraTracksByDevice(matchedCameraTracks);
    const camTrack = activeCamTracks[0] || pickActiveCameraTrack(matchedCameraTracks);

    const lkParticipant =
      matchedParticipants.find((p) => p.isCameraEnabled) ||
      matchedParticipants.find((p) => p.isMicrophoneEnabled) ||
      matchedParticipants.find((p) => p.metadata) ||
      matchedParticipants[0];

    let lkMetadata = null;
    if (lkParticipant?.metadata) {
      try {
        lkMetadata = JSON.parse(lkParticipant.metadata);
      } catch (_) {}
    }

    const isTitleVisible =
      member.isTitleVisible !== undefined
        ? member.isTitleVisible
        : lkMetadata?.isTitleVisible !== undefined
          ? lkMetadata.isTitleVisible
          : true;

    const equippedTitle =
      member.equippedTitle ||
      lkMetadata?.equippedTitle ||
      "Nhập môn học giả";

    // Google Meet style: nếu >= 2 thiết bị cùng 1 user ĐỒNG THỜI bật camera -> hiển thị thành các ô video riêng
    if (activeCamTracks.length >= 2) {
      return activeCamTracks.map((trackRef, idx) => {
        const p = trackRef.participant;
        const isExtra = idx > 0;
        const pId = String(p?.identity || idx + 1);
        return {
          ...member,
          id: isExtra ? `${member.id}__cam_${pId}` : member.id,
          baseUserId: member.id,
          isExtraCameraTile: isExtra,
          deviceLabel: isExtra ? `Thiết bị ${idx + 1}` : "",
          isLocalCamera: Boolean(p?.isLocal),
          isTitleVisible,
          equippedTitle,
          micOn: Boolean(p?.isMicrophoneEnabled),
          cameraOn: true,
          trackRef,
          isSpeaking: Boolean(
            p?.isSpeaking || (!isExtra && (member.isSpeaking || speakingId === member.id))
          ),
        };
      });
    }

    const isSpeaking = Boolean(
      matchedParticipants.some((p) => Boolean(p.isSpeaking)) ||
        member.isSpeaking ||
        speakingId === member.id
    );

    const micOn =
      matchedParticipants.length > 0
        ? matchedParticipants.some((p) => Boolean(p.isMicrophoneEnabled))
        : member.micOn;

    const cameraOn =
      matchedParticipants.length > 0
        ? matchedParticipants.some((p) => Boolean(p.isCameraEnabled))
        : member.cameraOn;

    return [
      {
        ...member,
        baseUserId: member.id,
        isExtraCameraTile: false,
        deviceLabel: "",
        isLocalCamera: Boolean(camTrack?.participant?.isLocal),
        isTitleVisible,
        equippedTitle,
        micOn,
        cameraOn,
        trackRef: camTrack,
        isSpeaking,
      },
    ];
  });

  // Bổ sung ngay các LiveKit participants chưa có trong Socket.io `members` (khắc phục "có tiếng nhưng chưa hiện khung camera")
  // Gom theo baseId: 0–1 cam thì gộp 1 ô ưu tiên luồng đang bật, >=2 cam thì tách ô như Google Meet.
  const hiddenSet = useMemo(
    () => new Set((hiddenUserIds || []).map((id) => String(id))),
    [hiddenUserIds]
  );
  const lkGroupsByBaseId = new Map();
  for (const p of participants) {
    if (!p?.identity || matchedLkIdentities.has(String(p.identity))) continue;
    const baseId = getParticipantBaseId(p);
    if (!baseId || hiddenSet.has(baseId)) continue;
    if (!lkGroupsByBaseId.has(baseId)) {
      lkGroupsByBaseId.set(baseId, []);
    }
    lkGroupsByBaseId.get(baseId).push(p);
  }

  const liveKitOnlyMembers = Array.from(lkGroupsByBaseId.entries()).flatMap(([baseId, group]) => {
    const groupIdentities = new Set(group.map((p) => String(p.identity || "")));
    const metaSource =
      group.find((p) => p.isCameraEnabled && p.metadata) ||
      group.find((p) => p.metadata) ||
      group[0];
    let lkMetadata = null;
    if (metaSource?.metadata) {
      try {
        lkMetadata = JSON.parse(metaSource.metadata);
      } catch (_) {}
    }
    const groupTracks = cameraTracks.filter((t) => {
      const tid = String(t.participant?.identity || "");
      const tBase = getParticipantBaseId(t.participant);
      return (
        groupIdentities.has(tid) ||
        (tBase && tBase === baseId) ||
        tid === baseId ||
        tid.startsWith(`${baseId}_dev_`)
      );
    });
    const activeCamTracks = getActiveCameraTracksByDevice(groupTracks);
    const baseInfo = {
      name: metaSource?.name || group[0]?.name || "Thành viên",
      avatar: lkMetadata?.avatar || "",
      isHost: false,
      isYou: group.some((p) => Boolean(p.isLocal)),
      isPro: Boolean(lkMetadata?.isPro),
      equippedTitle: lkMetadata?.equippedTitle || "Nhập môn học giả",
      isTitleVisible: lkMetadata?.isTitleVisible !== undefined ? lkMetadata.isTitleVisible : true,
      isHandRaised: false,
      focusStatus: null,
    };

    if (activeCamTracks.length >= 2) {
      return activeCamTracks.map((trackRef, idx) => {
        const p = trackRef.participant;
        const isExtra = idx > 0;
        const pId = String(p?.identity || idx + 1);
        return {
          ...baseInfo,
          id: isExtra ? `${baseId}__cam_${pId}` : baseId,
          baseUserId: baseId,
          isExtraCameraTile: isExtra,
          deviceLabel: isExtra ? `Thiết bị ${idx + 1}` : "",
          isLocalCamera: Boolean(p?.isLocal),
          micOn: Boolean(p?.isMicrophoneEnabled),
          cameraOn: true,
          trackRef,
          isSpeaking: Boolean(p?.isSpeaking),
        };
      });
    }

    const camTrack = activeCamTracks[0] || pickActiveCameraTrack(groupTracks);
    return [
      {
        ...baseInfo,
        id: baseId,
        baseUserId: baseId,
        isExtraCameraTile: false,
        deviceLabel: "",
        isLocalCamera: Boolean(camTrack?.participant?.isLocal),
        micOn: group.some((p) => Boolean(p.isMicrophoneEnabled)),
        cameraOn: group.some((p) => Boolean(p.isCameraEnabled)),
        trackRef: camTrack,
        isSpeaking: group.some((p) => Boolean(p.isSpeaking)),
      },
    ];
  });

  const enrichedMembers = [...enrichedFromSocket, ...liveKitOnlyMembers];

  // Khử trùng triệt để các member trước khi render
  const uniqueEnrichedMembers = useMemo(() => {
    const list = [];
    const seenIds = new Set();
    const seenTracks = new Set();
    const seenNames = new Set();

    const sortedForDedupe = [...enrichedMembers].sort((a, b) => {
      if (a.isYou && !b.isYou) return -1;
      if (!a.isYou && b.isYou) return 1;
      if (a.isHost && !b.isHost) return -1;
      if (!a.isHost && b.isHost) return 1;
      return 0;
    });

    for (const m of sortedForDedupe) {
      const idKey = m.id ? String(m.id) : "";
      const nameKey = m.name ? String(m.name).trim().toLowerCase() : "";
      const trackSid = m.trackRef?.publication?.trackSid || m.trackRef?.track?.sid || null;
      const isExtraCam = Boolean(m.isExtraCameraTile);

      if (idKey && seenIds.has(idKey)) continue;
      if (trackSid && seenTracks.has(trackSid)) continue;
      if (!isExtraCam && nameKey && seenNames.has(nameKey) && !m.isYou) continue;

      if (idKey) seenIds.add(idKey);
      if (trackSid) seenTracks.add(trackSid);
      if (!isExtraCam && nameKey && !m.isYou) seenNames.add(nameKey);
      list.push(m);
    }
    return list;
  }, [enrichedMembers]);

  // Áp dụng tính năng: "Ẩn ô không có video" (Hide Non-Video Tiles)
  const { displayMembers, hiddenCount } = useMemo(() => {
    if (!hideNonVideo) {
      return { displayMembers: uniqueEnrichedMembers, hiddenCount: 0 };
    }
    const filtered = uniqueEnrichedMembers.filter(
      (m) =>
        m.cameraOn ||
        m.isSpeaking ||
        m.isYou ||
        (pinnedMemberId && String(m.id) === String(pinnedMemberId))
    );

    if (filtered.length > 0) {
      return {
        displayMembers: filtered,
        hiddenCount: uniqueEnrichedMembers.length - filtered.length,
      };
    }
    // Nếu tất cả đều tắt camera, giữ lại danh sách gốc để không bị trống màn hình
    return { displayMembers: uniqueEnrichedMembers, hiddenCount: 0 };
  }, [uniqueEnrichedMembers, hideNonVideo, pinnedMemberId]);

  // Tìm thành viên tiêu điểm (Spotlight Target)
  const spotlightMember = useMemo(() => {
    if (pinnedMemberId) {
      const pinned = displayMembers.find((m) => String(m.id) === String(pinnedMemberId));
      if (pinned) return pinned;
    }
    const speaker = displayMembers.find((m) => m.isSpeaking);
    if (speaker) return speaker;
    return displayMembers[0] || null;
  }, [displayMembers, pinnedMemberId]);

  // =========================================================================
  // CHẾ ĐỘ 1: TIÊU ĐIỂM (SPOTLIGHT)
  // Chỉ hiển thị 1 ô lớn duy nhất cho người phát biểu hoặc màn hình chia sẻ
  // =========================================================================
  if (layoutMode === "spotlight") {
    return (
      <div className="relative flex h-full min-h-0 w-full flex-col items-center justify-center overflow-hidden p-1">
        {/* Banner thông báo khi đang ẩn ô không có video */}
        {hiddenCount > 0 && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F2EDE2]/95 border border-[#D4C9B6] text-[#2E2620] dark:bg-[#1c1815]/90 dark:border-[#3a3128] dark:text-[#f5ede3] text-xs backdrop-blur shadow-lg">
            <EyeOff className="w-3.5 h-3.5 text-[#6B5E53] dark:text-[#a89b8d]" />
            <span>Đang ẩn {hiddenCount} ô không có video</span>
          </div>
        )}

        {/* Nội dung tiêu điểm */}
        {hasScreenShare ? (
          <ScreenShareViewer
            screenShareTrack={screenShareTrack}
            sharerName={screenShareTrack.participant?.name || "Người dùng"}
            className="h-full w-full"
          />
        ) : spotlightMember ? (
          <div className="h-full w-full max-w-5xl">
            <VideoTile
              member={spotlightMember}
              isSpeaking={spotlightMember.isSpeaking}
              className="h-full w-full"
            />
          </div>
        ) : (
          <div className="text-sm text-[#6B5E53] dark:text-[#a89b8d]">Không có thành viên nào trong phòng</div>
        )}

        {/* Badge số người khác thu nhỏ góc dưới chuẩn Meet */}
        {displayMembers.length > 1 && (
          <div className="absolute bottom-3 right-3 z-20 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F2EDE2]/95 border border-[#D4C9B6] text-[#2E2620] dark:bg-[#1c1815]/90 dark:border-[#3a3128] dark:text-[#f5ede3] backdrop-blur text-xs shadow-md">
            <Users className="w-3.5 h-3.5 text-[#6B5E53] dark:text-[#a89b8d]" />
            <span>+{displayMembers.length - 1} người khác</span>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // CHẾ ĐỘ 2: THANH BÊN (SIDEBAR)
  // Khung chính lớn bên trái, cột dọc các thành viên khác bên phải
  // =========================================================================
  if (layoutMode === "sidebar") {
    const sidebarOthers = displayMembers.filter(
      (m) => !spotlightMember || String(m.id) !== String(spotlightMember.id)
    );
    const maxSidebar = Math.max(1, maxTiles - 1);
    const visibleSidebar = sidebarOthers.slice(0, maxSidebar);
    const sidebarOverflow = Math.max(0, sidebarOthers.length - maxSidebar);

    return (
      <div className="relative flex h-full min-h-0 w-full flex-col sm:flex-row gap-3 overflow-hidden">
        {/* Banner ẩn ô không có video */}
        {hiddenCount > 0 && (
          <div className="absolute top-2 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F2EDE2]/95 border border-[#D4C9B6] text-[#2E2620] dark:bg-[#1c1815]/90 dark:border-[#3a3128] dark:text-[#f5ede3] text-xs backdrop-blur shadow-lg">
            <EyeOff className="w-3.5 h-3.5 text-[#6B5E53] dark:text-[#a89b8d]" />
            <span>Đang ẩn {hiddenCount} ô không có video</span>
          </div>
        )}

        {/* Khung chính lớn bên trái */}
        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-1">
          {hasScreenShare ? (
            <ScreenShareViewer
              screenShareTrack={screenShareTrack}
              sharerName={screenShareTrack.participant?.name || "Người dùng"}
              className="h-full w-full"
            />
          ) : spotlightMember ? (
            <VideoTile
              member={spotlightMember}
              isSpeaking={spotlightMember.isSpeaking}
              className="h-full w-full"
            />
          ) : null}
        </div>

        {/* Cột dọc thanh bên phải chứa các thành viên khác */}
        {visibleSidebar.length > 0 && (
          <div className="scrollbar-quiet flex sm:flex-col shrink-0 gap-2.5 overflow-x-auto sm:overflow-y-auto w-full sm:w-56 md:w-64 max-h-36 sm:max-h-full pb-1 sm:pb-0 pr-1">
            {visibleSidebar.map((member) => (
              <div key={member.id} className="h-28 sm:h-36 w-44 sm:w-full shrink-0">
                <VideoTile
                  member={member}
                  isSpeaking={member.isSpeaking}
                  className="h-full w-full"
                />
              </div>
            ))}

            {sidebarOverflow > 0 && (
              <div className="h-28 sm:h-36 w-44 sm:w-full shrink-0">
                <OverflowTile count={sidebarOverflow} />
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // CHẾ ĐỘ 3 & 4: TỰ ĐỘNG (AUTO) HOẶC Ô (GRID)
  // =========================================================================

  // Nếu ở chế độ TỰ ĐỘNG (Auto) và có người chia sẻ màn hình -> Kích hoạt Theater Layout
  if (layoutMode === "auto" && hasScreenShare) {
    const sharerName =
      screenShareTrack.participant?.name ||
      screenShareTrack.participant?.identity ||
      "Người dùng";

    const dimensions =
      screenShareTrack.publication?.dimensions ||
      screenShareTrack.publication?.track?.dimensions;
    const aspectStyle =
      dimensions?.width && dimensions?.height
        ? { aspectRatio: `${dimensions.width} / ${dimensions.height}` }
        : undefined;

    return (
      <div className="relative flex h-full min-h-0 w-full flex-col gap-3">
        {hiddenCount > 0 && (
          <div className="absolute top-2 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F2EDE2]/95 border border-[#D4C9B6] text-[#2E2620] dark:bg-[#1c1815]/90 dark:border-[#3a3128] dark:text-[#f5ede3] text-xs backdrop-blur shadow-lg">
            <EyeOff className="w-3.5 h-3.5 text-[#6B5E53] dark:text-[#a89b8d]" />
            <span>Đang ẩn {hiddenCount} ô không có video</span>
          </div>
        )}

        {/* Vùng hiển thị màn hình chia sẻ */}
        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-1">
          <ScreenShareViewer
            screenShareTrack={screenShareTrack}
            sharerName={sharerName}
            aspectStyle={aspectStyle}
            className="w-full h-full"
          />
        </div>

        {/* Dải camera phụ bên dưới */}
        <div className="scrollbar-quiet flex h-28 shrink-0 gap-3 overflow-x-auto pb-1 sm:h-32">
          {displayMembers.map((member) => (
            <div key={member.id} className="h-full w-44 shrink-0 sm:w-52">
              <VideoTile
                member={member}
                isSpeaking={member.isSpeaking}
                className="h-full w-full"
              />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // BỐ CỤC LƯỚI Ô ĐỀU NHAU (GRID TILED LAYOUT)
  const totalCount = displayMembers.length;
  const isOverflow = totalCount > maxTiles;
  const renderLimit = isOverflow ? maxTiles - 1 : maxTiles;
  const visibleMembers = displayMembers.slice(0, renderLimit);
  const overflowCount = isOverflow ? totalCount - renderLimit : 0;
  const totalTilesToRender = visibleMembers.length + (overflowCount > 0 ? 1 : 0);
  const gridClass = getGridClasses(totalTilesToRender);

  return (
    <div className="relative h-full min-h-0 w-full flex flex-col justify-center">
      {/* Banner thông báo ẩn ô không có video */}
      {hiddenCount > 0 && (
        <div className="absolute -top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F2EDE2]/95 border border-[#D4C9B6] text-[#2E2620] dark:bg-[#1c1815]/90 dark:border-[#3a3128] dark:text-[#f5ede3] text-xs backdrop-blur shadow-lg">
          <EyeOff className="w-3.5 h-3.5 text-[#6B5E53] dark:text-[#a89b8d]" />
          <span>Đang ẩn {hiddenCount} ô không có video</span>
        </div>
      )}

      <div className={cn("grid h-full min-h-0 w-full gap-2.5 sm:gap-3", gridClass)}>
        {visibleMembers.map((member) => (
          <VideoTile
            key={member.id}
            member={member}
            isSpeaking={member.isSpeaking}
            className="min-h-0"
          />
        ))}

        {overflowCount > 0 && (
          <div className="min-h-0">
            <OverflowTile count={overflowCount} />
          </div>
        )}
      </div>
    </div>
  );
}
