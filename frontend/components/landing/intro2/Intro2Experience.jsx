"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { BookShelf3D } from "./BookShelf3D";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { getAuthToken, getStoredUser } from "@/lib/api";
import { markIntroGatePassed, resetIntroGate } from "@/lib/introGate";
import { showPageCurtain } from "@/components/ui/PageTransitionCurtain";

const STUDY_SHELF_BOOKS = [
  {
    id: "study-rooms",
    title: "Phòng Học Trực Tuyến",
    subtitle: "VIDEO LIVEKIT / POMODORO ĐỒNG BỘ",
    yearOrBadge: "CHƯƠNG 01",
    category: "Phòng học",
    meta: "LIVEKIT WEBRTC · PHÒNG CÔNG KHAI & RIÊNG TƯ",
    synopsis:
      "Không gian tự học nhóm theo thời gian thực với camera/micro LiveKit sắc nét, chế độ phê duyệt thành viên và bộ đếm Pomodoro chuẩn xác.",
    credit: "Virtual Study Room · Hệ sinh thái học tập tập trung",
    spine: {
      type: "themed",
      background: "#1B1512",
      textColor: "#f5ede3",
      accentColor: "#d6b88f",
      kicker: "01",
      badge: "PHÒNG HỌC",
    },
    cover: {
      type: "themed",
      background: "#1E1713",
      textColor: "#f5ede3",
      accentColor: "#d6b88f",
      kicker: "LIVEKIT · POMODORO",
      badge: "TRỰC TUYẾN",
      imageUrl: "/image/intro2/study-rooms.webp",
    },
  },
  {
    id: "ai-tutor",
    title: "Trợ Lý Study AI",
    subtitle: "V AI & GIA SƯ TRONG PHÒNG HỌC",
    yearOrBadge: "CHƯƠNG 02",
    category: "Trợ lý AI",
    meta: "GEMINI AI · HỎI ĐÁP NGỮ CẢNH BÀI HỌC 24/7",
    synopsis:
      "Trợ lý AI am hiểu môn học của phòng đang mở, hỗ trợ giải thích khái niệm, rà lỗi code và đồng hành ôn tập mọi lúc qua V AI & Study Tutor.",
    credit: "Virtual Study Room · Bảo vệ ngữ cảnh & hướng dẫn học thuật",
    spine: {
      type: "themed",
      background: "#192638",
      textColor: "#f5ede3",
      accentColor: "#e8cca4",
      kicker: "02",
      badge: "AI TUTOR",
    },
    cover: {
      type: "themed",
      background: "#162233",
      textColor: "#f5ede3",
      accentColor: "#e8cca4",
      kicker: "V AI · STUDY TUTOR",
      badge: "HỎI ĐÁP 24/7",
      imageUrl: "/image/intro2/ai-tutor.webp",
    },
  },
  {
    id: "live-transcription",
    title: "Chép Lời & Biên Bản",
    subtitle: "PHỤ ĐỀ THỜI GIAN THỰC & TỔNG HỢP",
    yearOrBadge: "CHƯƠNG 03",
    category: "Trợ lý AI",
    meta: "REALTIME SPEECH · XUẤT BIÊN BẢN BUỔI HỌC",
    synopsis:
      "Tự động ghi nhận nội dung thảo luận bằng giọng nói thành phụ đề và tóm tắt biên bản có cấu trúc để tải về ôn lại sau mỗi buổi học nhóm.",
    credit: "Virtual Study Room · Đặc quyền hội viên VIP",
    spine: {
      type: "themed",
      background: "#192E26",
      textColor: "#f5ede3",
      accentColor: "#d6b88f",
      kicker: "03",
      badge: "BIÊN BẢN",
    },
    cover: {
      type: "themed",
      background: "#172A23",
      textColor: "#f5ede3",
      accentColor: "#d6b88f",
      kicker: "CHÉP LỜI AI",
      badge: "TÓM TẮT",
      imageUrl: "/image/intro2/live-transcription.webp",
    },
  },
  {
    id: "streak-titles",
    title: "Kỷ Luật & Chuỗi Ngày",
    subtitle: "STREAK GMT+7 & HỆ THỐNG QUÂN HÀM",
    yearOrBadge: "CHƯƠNG 04",
    category: "Học thuật",
    meta: "CHUỖI NGÀY BỀN BỈ · BẢO TOÀN KỶ LỤC MAXSTREAK",
    synopsis:
      "Theo dõi tổng giờ học và chuỗi ngày rèn luyện liên tục theo giờ Việt Nam, tự động mở khóa danh hiệu học giả và huy hiệu vĩnh viễn.",
    credit: "Virtual Study Room · Kỷ luật kiến tạo thói quen",
    spine: {
      type: "themed",
      background: "#351D22",
      textColor: "#f5ede3",
      accentColor: "#e8cca4",
      kicker: "04",
      badge: "STREAK",
    },
    cover: {
      type: "themed",
      background: "#301A1F",
      textColor: "#f5ede3",
      accentColor: "#e8cca4",
      kicker: "DANH HIỆU & GIỜ HỌC",
      badge: "GMT+7",
      imageUrl: "/image/intro2/streak-titles.webp",
    },
  },
  {
    id: "whiteboard-chess",
    title: "Bảng Trắng & Cờ Vua",
    subtitle: "VẼ SƠ ĐỒ CHUNG & GIẢI LAO CHIẾN THUẬT",
    yearOrBadge: "CHƯƠNG 05",
    category: "Phòng học",
    meta: "WHITEBOARD ĐỒNG BỘ · BÀN CỜ REALTIME",
    synopsis:
      "Cùng phác thảo công thức, sơ đồ tư duy trực tiếp trên bảng trắng hoặc thư giãn giữa giờ bằng một ván cờ vua ngay trong phòng học.",
    credit: "Virtual Study Room · Tương tác đồng bộ qua Socket.io",
    spine: {
      type: "themed",
      background: "#3A2818",
      textColor: "#f5ede3",
      accentColor: "#e8cca4",
      kicker: "05",
      badge: "TƯƠNG TÁC",
    },
    cover: {
      type: "themed",
      background: "#332315",
      textColor: "#f5ede3",
      accentColor: "#e8cca4",
      kicker: "WHITEBOARD · CHESS",
      badge: "CỘNG TÁC",
      imageUrl: "/image/intro2/whiteboard-chess.webp",
    },
  },
  {
    id: "ambient-sounds",
    title: "Âm Thanh Tập Trung",
    subtitle: "MƯA RƠI, QUÁN CÀ PHÊ, LÒ SƯỞI & LOFI",
    yearOrBadge: "CHƯƠNG 06",
    category: "Không gian",
    meta: "6 KÊNH ÂM THANH NỀN · TRỘN ÂM LƯỢNG TỰ DO",
    synopsis:
      "Kết hợp tiếng mưa, sóng biển, rừng thông, lửa trại và nhạc Lofi êm dịu để tách biệt tiếng ồn và đưa bạn vào trạng thái Deep Work.",
    credit: "Virtual Study Room · Âm thanh học tập tĩnh lặng",
    spine: {
      type: "themed",
      background: "#202A33",
      textColor: "#f5ede3",
      accentColor: "#d6b88f",
      kicker: "06",
      badge: "DEEP WORK",
    },
    cover: {
      type: "themed",
      background: "#1C252D",
      textColor: "#f5ede3",
      accentColor: "#d6b88f",
      kicker: "AMBIENT MIXER",
      badge: "LOFI & THIÊN NHIÊN",
      imageUrl: "/image/intro2/ambient-sounds.webp",
    },
  },
  {
    id: "scholar-cards",
    title: "Thẻ Bài Học Giả",
    subtitle: "7 LÁ BÀI TAROT TRI THỨC & ĐỔI VIP",
    yearOrBadge: "CHƯƠNG 07",
    category: "Học thuật",
    meta: "BỘ SƯU TẬP 7 THẺ BÀI · PHẦN THƯỞNG PHIÊN HỌC",
    synopsis:
      "Hoàn thành các phiên học nghiêm túc để nhận lượt rút thẻ băng chuyền 3D; sưu tầm đủ bộ 7 lá bài học giả để quy đổi gói VIP miễn phí.",
    credit: "Virtual Study Room · Kho báu học giả",
    spine: {
      type: "themed",
      background: "#2A1F33",
      textColor: "#f5ede3",
      accentColor: "#e8cca4",
      kicker: "07",
      badge: "TAROT",
    },
    cover: {
      type: "themed",
      background: "#251B2D",
      textColor: "#f5ede3",
      accentColor: "#e8cca4",
      kicker: "BỘ SƯU TẬP 7 THẺ",
      badge: "ĐỔI VIP",
      imageUrl: "/image/card/7.webp",
    },
  },
  {
    id: "study-community",
    title: "Cộng Đồng Tri Thức",
    subtitle: "KẾT BẠN, CHAT 1-1 & CHIA SẺ QR PHÒNG",
    yearOrBadge: "CHƯƠNG 08",
    category: "Không gian",
    meta: "BẠN BÈ · TIN NHẮN REALTIME · MỜI BẰNG QR 3D",
    synopsis:
      "Kết nối bạn học cùng mục tiêu, trò chuyện trực tiếp, gửi ghi chú thoại và chia sẻ mã QR Sakura để mời đồng đội vào phòng trong một chạm.",
    credit: "Virtual Study Room · Học cùng nhau tiến xa hơn",
    spine: {
      type: "themed",
      background: "#25211D",
      textColor: "#f5ede3",
      accentColor: "#d6b88f",
      kicker: "08",
      badge: "CỘNG ĐỒNG",
    },
    cover: {
      type: "themed",
      background: "#211D19",
      textColor: "#f5ede3",
      accentColor: "#d6b88f",
      kicker: "BẠN HỌC · QR PHÒNG",
      badge: "KẾT NỐI",
      imageUrl: "/image/intro2/study-community.webp",
    },
  },
];

const DARK_THEME_TOKENS = {
  paper: "#141210",
  sheet: "#1c1815",
  ink: "#f5ede3",
  muted: "#a89b8d",
  accent: "#c3a47b",
  accentFg: "#141210",
  rule: "rgba(195, 164, 123, 0.36)",
  introBackdrop: "rgba(20, 18, 16, 0.84)",
  grainBlend: "soft-light",
  grainOpacity: "0.2",
  fontSans: "var(--font-geist-sans), system-ui, sans-serif",
  fontSerif: "var(--font-serif), Georgia, serif",
  fontDisplay: '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Baskerville, Georgia, serif',
};

const LIGHT_THEME_TOKENS = {
  paper: "#EAE4D7",
  sheet: "#F2EDE2",
  ink: "#2E2620",
  muted: "#6B5E53",
  accent: "#9C7440",
  accentFg: "#FAF6EE",
  rule: "rgba(156, 116, 64, 0.42)",
  introBackdrop: "rgba(234, 228, 215, 0.84)",
  grainBlend: "multiply",
  grainOpacity: "0.4",
  fontSans: "var(--font-geist-sans), system-ui, sans-serif",
  fontSerif: "var(--font-serif), Georgia, serif",
  fontDisplay: '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Baskerville, Georgia, serif',
};

const CSS_VAR_THEME_TOKENS = {
  paper: "hsl(var(--background))",
  sheet: "hsl(var(--card))",
  ink: "hsl(var(--foreground))",
  muted: "hsl(var(--muted-foreground))",
  accent: "hsl(var(--primary))",
  accentFg: "hsl(var(--primary-foreground))",
  rule: "hsl(var(--primary) / 0.38)",
  introBackdrop: "hsl(var(--background) / 0.84)",
  grainBlend: "soft-light",
  grainOpacity: "0.2",
  fontSans: "var(--font-geist-sans), system-ui, sans-serif",
  fontSerif: "var(--font-serif), Georgia, serif",
  fontDisplay: '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Baskerville, Georgia, serif',
};

export function Intro2Experience({ onComplete } = {}) {
  const router = useRouter();
  const { theme, resolvedTheme } = useTheme();
  const shelfRef = useRef(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    resetIntroGate();
  }, []);

  const themeTokens = !mounted
    ? CSS_VAR_THEME_TOKENS
    : (resolvedTheme || theme || "dark") === "dark"
      ? DARK_THEME_TOKENS
      : LIGHT_THEME_TOKENS;

  const introConfig = useMemo(
    () => ({
      enabled: true,
      title: "Virtual Study Room",
      holdMs: 700,
      liftDurationMs: 950,
      staggerMs: 52,
      glideDurationMs: 700,
    }),
    []
  );

  const brandConfig = useMemo(
    () => ({
      primary: "Virtual Study Room",
      secondary: "KHÔNG GIAN HỌC TẬP TẬP TRUNG",
    }),
    []
  );

  const handleEnterPlatform = useCallback(() => {
    if (onComplete) {
      onComplete();
      return;
    }
    markIntroGatePassed();
    const user = getStoredUser();
    const token = getAuthToken();
    const hasSession = Boolean(user && token);
    if (hasSession) {
      showPageCurtain("Đang vào không gian học tập...", { hold: true });
    }
    router.push(hasSession ? "/dashboard" : "/login");
  }, [onComplete, router]);

  return (
    <div className="relative h-[100dvh] w-screen overflow-hidden">
      <BookShelf3D
        ref={shelfRef}
        books={STUDY_SHELF_BOOKS}
        initialIndex={0}
        brand={brandConfig}
        topLeftLabel=""
        centerActionLabel="Đăng nhập →"
        topRightLabel=""
        footerLeft="© VIRTUAL STUDY ROOM · THƯ PHÒNG HỌC GIẢ"
        footerRightLabel=""
        watchButtonLabel="Đăng nhập →"
        closeButtonLabel="← Quay lại kệ sách"
        cursorOpenTop="MỞ"
        cursorOpenBottom="XEM"
        intro={introConfig}
        theme={themeTokens}
        onBackClick={handleEnterPlatform}
        onWatchBook={handleEnterPlatform}
      />

      {/* Bộ chuyển Dark / Light Mode nổi góc trên phải, đồng bộ trực tiếp toàn trang Intro 2 */}
      <div
        className="fixed top-[20px] right-3.5 sm:top-[28px] sm:right-8 z-[75] flex items-center gap-2 scale-90 sm:scale-100 origin-top-right"
        data-cur="btn"
      >
        <ThemeToggle size="sm" />
      </div>
    </div>
  );
}

export default Intro2Experience;

