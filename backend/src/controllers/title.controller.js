const User = require("../models/User");
const { TITLE_MILESTONES, ALL_TITLES } = require("../constants/titles");
const { getIo } = require("../config/socketInstance");
const { resolveEffectiveMaxStreak } = require("../utils/streakHelper");

const isUserProActive = (user) =>
  Boolean(
    user?.role === "ADMIN" ||
    (user?.isPro && (!user?.proExpiresAt || new Date() <= new Date(user.proExpiresAt)))
  );

/**
 * Helper: Tự động kiểm tra và mở khóa các danh hiệu theo thành tích của User
 * @param {Object} user - Mongoose User document
 * @returns {Boolean} hasChanges - true nếu có danh hiệu mới được mở khóa
 */
async function autoUnlockTitles(user) {
  if (!user) return false;

  const currentUnlocked = new Set(user.unlockedTitleIds || []);
  // Luôn đảm bảo mốc tân thủ ban đầu được mở
  currentUnlocked.add("nhap-mon-hoc-gia");
  currentUnlocked.add("thieu-uy");

  const effectiveMaxStreak = resolveEffectiveMaxStreak({
    streak: user.streak,
    maxStreak: user.maxStreak,
    unlockedTitleIds: Array.from(currentUnlocked),
    equippedTitle: user.equippedTitle || user.activeTitle || user.title || "",
  });

  let maxStreakChanged = false;
  if (!user.maxStreak || user.maxStreak < effectiveMaxStreak) {
    user.maxStreak = effectiveMaxStreak;
    maxStreakChanged = true;
  }

  const studyHours = (user.totalStudySeconds || 0) / 3600;
  const isPro = isUserProActive(user);
  const proMonths = user.proMonths || (isPro ? 1 : 0);

  let newlyUnlockedCount = 0;

  for (const milestone of TITLE_MILESTONES) {
    let milestoneQualified = false;

    if (milestone.category === "STREAK") {
      if (effectiveMaxStreak >= (milestone.minStreak || 1)) {
        milestoneQualified = true;
      }
    } else if (milestone.category === "HOURS") {
      if (studyHours >= (milestone.minHours || 0)) {
        milestoneQualified = true;
      }
    } else if (milestone.category === "PRO") {
      // Đối với mốc PRO, kiểm tra theo từng title
      for (const title of milestone.titles) {
        const requiredMonths = title.minProMonths || 1;
        if (isPro && proMonths >= requiredMonths) {
          if (!currentUnlocked.has(title.id)) {
            currentUnlocked.add(title.id);
            newlyUnlockedCount++;
          }
        }
      }
      continue;
    }

    if (milestoneQualified) {
      for (const title of milestone.titles) {
        if (!currentUnlocked.has(title.id)) {
          currentUnlocked.add(title.id);
          newlyUnlockedCount++;
        }
      }
    }
  }

  const updatedList = Array.from(currentUnlocked);
  const hasChanges =
    newlyUnlockedCount > 0 ||
    updatedList.length !== (user.unlockedTitleIds || []).length ||
    maxStreakChanged;

  if (hasChanges) {
    user.unlockedTitleIds = updatedList;
    user.maxStreak = effectiveMaxStreak;
    if (!user.equippedTitle) {
      user.equippedTitle = "Nhập môn học giả";
    }
    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          unlockedTitleIds: updatedList,
          maxStreak: effectiveMaxStreak,
          equippedTitle: user.equippedTitle || "Nhập môn học giả",
        },
      }
    );
  }

  return hasChanges;
}

/**
 * GET /api/titles
 * Lấy danh sách toàn bộ milestone, titles con, trạng thái mở khóa, tiến độ và title đang trang bị
 */
const getTitles = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("-password");
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    // Tự động quét và mở khóa trước khi trả về dữ liệu (chỉ update nếu có thay đổi)
    await autoUnlockTitles(user);

    const userStreak = user.streak || 1;
    const studyHours = (user.totalStudySeconds || 0) / 3600;
    const isPro = isUserProActive(user);
    const proMonths = user.proMonths || (isPro ? 1 : 0);
    const equippedTitle = user.equippedTitle || "Nhập môn học giả";
    const unlockedSet = new Set(user.unlockedTitleIds || []);

    const effectiveMaxStreak = resolveEffectiveMaxStreak({
      streak: userStreak,
      maxStreak: user.maxStreak,
      unlockedTitleIds: Array.from(unlockedSet),
      equippedTitle,
    });

    const milestonesData = TITLE_MILESTONES.map((m) => {
      let currentVal = 0;
      let targetVal = 0;
      let unit = "";
      let isMilestoneUnlocked = false;

      const titles = m.titles.map((t) => {
        let isTitleUnlocked = unlockedSet.has(t.id);
        if (m.category === "PRO") {
          isTitleUnlocked = isPro && proMonths >= (t.minProMonths || 1);
        }
        return {
          id: t.id,
          name: t.name,
          tag: t.tag,
          color: t.color,
          minProMonths: t.minProMonths,
          isUnlocked: isTitleUnlocked,
          isEquipped: equippedTitle === t.name,
        };
      });

      const anyTitleUnlocked = titles.some((t) => t.isUnlocked);

      if (m.category === "STREAK") {
        targetVal = m.minStreak;
        unit = "ngày";
        isMilestoneUnlocked = effectiveMaxStreak >= targetVal || anyTitleUnlocked;
        currentVal = isMilestoneUnlocked ? Math.max(userStreak, targetVal) : userStreak;
      } else if (m.category === "HOURS") {
        currentVal = parseFloat(studyHours.toFixed(1));
        targetVal = m.minHours;
        unit = "giờ";
        isMilestoneUnlocked = studyHours >= targetVal || anyTitleUnlocked;
      } else if (m.category === "PRO") {
        currentVal = proMonths;
        targetVal = 1;
        unit = "tháng";
        isMilestoneUnlocked = isPro || anyTitleUnlocked;
      }

      const percent = targetVal > 0 ? Math.min(100, Math.round((currentVal / targetVal) * 100)) : 100;

      return {
        milestoneId: m.milestoneId,
        category: m.category,
        minStreak: m.minStreak,
        minHours: m.minHours,
        description: m.description,
        isUnlocked: isMilestoneUnlocked,
        progress: {
          current: currentVal,
          target: targetVal,
          unit,
          percent,
        },
        titles,
      };
    });

    return res.status(200).json({
      success: true,
      data: {
        equippedTitle,
        unlockedTitleIds: Array.from(unlockedSet),
        stats: {
          streak: userStreak,
          maxStreak: effectiveMaxStreak,
          longestStreak: effectiveMaxStreak,
          totalStudySeconds: user.totalStudySeconds || 0,
          studyHours: parseFloat(studyHours.toFixed(1)),
          isPro,
          proMonths,
        },
        milestones: milestonesData,
      },
    });
  } catch (error) {
    console.error("[Title] getTitles error:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi tải danh sách danh hiệu.",
    });
  }
};

/**
 * POST /api/titles/equip, PUT /api/titles/equip, PATCH /api/titles/equip
 * Trang bị một danh hiệu đã mở khóa
 * Body: { titleId, badgeId, title, titleName }
 */
const equipTitle = async (req, res) => {
  try {
    const rawParam =
      req.body?.titleId ||
      req.body?.badgeId ||
      req.body?.title ||
      req.body?.titleName ||
      req.params?.titleId;

    if (!rawParam) {
      return res.status(400).json({
        success: false,
        message: "Vui lòng cung cấp titleId hoặc tên danh hiệu cần trang bị.",
      });
    }

    // Tra cứu metadata danh hiệu theo id hoặc name (chống prototype lookup bằng Object.hasOwn)
    const rawParamStr = String(rawParam);
    let titleMeta = Object.hasOwn(ALL_TITLES, rawParamStr) ? ALL_TITLES[rawParamStr] : null;
    if (!titleMeta) {
      titleMeta = Object.values(ALL_TITLES).find(
        (t) =>
          t.id.toLowerCase() === rawParamStr.toLowerCase() ||
          t.name.toLowerCase() === rawParamStr.toLowerCase()
      );
    }

    if (!titleMeta) {
      return res.status(404).json({
        success: false,
        message: `Danh hiệu "${rawParam}" không tồn tại trong hệ thống.`,
      });
    }

    const user = await User.findById(req.user.id).select("-password");
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy người dùng.",
      });
    }

    // Đảm bảo mở khóa tự động theo thành tích hiện tại
    await autoUnlockTitles(user);

    const unlockedSet = new Set(user.unlockedTitleIds || []);
    const isPro = isUserProActive(user);
    const proMonths = user.proMonths || (isPro ? 1 : 0);
    const effectiveMax = resolveEffectiveMaxStreak({
      streak: user.streak,
      maxStreak: user.maxStreak,
      unlockedTitleIds: Array.from(unlockedSet),
      equippedTitle: user.equippedTitle || user.activeTitle || user.title || "",
    });

    // Danh hiệu PRO luôn đòi hỏi gói Pro còn hiệu lực tại thời điểm trang bị
    let isQualified =
      titleMeta.category === "PRO"
        ? isPro && proMonths >= (titleMeta.minProMonths || 1)
        : unlockedSet.has(titleMeta.id);

    // Kiểm tra trực tiếp các mốc điều kiện để bảo đảm tính chuẩn xác
    if (!isQualified) {
      const studyHours = (user.totalStudySeconds || 0) / 3600;

      if (titleMeta.category === "STREAK") {
        isQualified = effectiveMax >= (titleMeta.minStreak || 1);
      } else if (titleMeta.category === "HOURS") {
        isQualified = studyHours >= (titleMeta.minHours || 0);
      } else if (titleMeta.category === "PRO") {
        isQualified = isPro && proMonths >= (titleMeta.minProMonths || 1);
      }

      // Danh hiệu tân thủ ban đầu (streak >= 1) luôn được trang bị
      if (titleMeta.id === "nhap-mon-hoc-gia" || titleMeta.id === "thieu-uy") {
        isQualified = true;
      }

      if (isQualified) {
        unlockedSet.add(titleMeta.id);
        user.unlockedTitleIds = Array.from(unlockedSet);
      }
    }

    if (!isQualified) {
      let requirementNotice = "";
      if (titleMeta.category === "STREAK") {
        requirementNotice = `Cần chuỗi học liên tục từ ${titleMeta.minStreak} ngày trở lên. Streak cao nhất của bạn: ${effectiveMax} ngày (hiện tại: ${user.streak || 1} ngày).`;
      } else if (titleMeta.category === "HOURS") {
        requirementNotice = `Cần tích lũy tối thiểu ${titleMeta.minHours} giờ học. Hiện tại: ${((user.totalStudySeconds || 0) / 3600).toFixed(1)} giờ.`;
      } else if (titleMeta.category === "PRO") {
        requirementNotice = `Dành riêng cho hội viên gói Pro.`;
      }

      return res.status(403).json({
        success: false,
        message: `Bạn chưa mở khóa danh hiệu "${titleMeta.name}". ${requirementNotice}`,
      });
    }

    // Lưu equippedTitle, activeTitle, title và đồng bộ maxStreak vào MongoDB
    user.equippedTitle = titleMeta.name;
    user.activeTitle = titleMeta.name;
    user.title = titleMeta.name;
    user.maxStreak = effectiveMax;

    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          equippedTitle: titleMeta.name,
          activeTitle: titleMeta.name,
          title: titleMeta.name,
          unlockedTitleIds: Array.from(unlockedSet),
          maxStreak: effectiveMax,
        },
      }
    );

    // Phát socket realtime cập nhật danh hiệu
    try {
      const io = getIo();
      if (io) {
        io.emit("user:title-updated", {
          userId: String(user._id),
          equippedTitle: titleMeta.name,
          activeTitle: titleMeta.name,
          title: titleMeta.name,
        });
      }
    } catch (_) {}

    // Lấy user document hoàn chỉnh để trả về
    const updatedUser = await User.findById(user._id).select("-password");
    const updatedMaxStreak = resolveEffectiveMaxStreak(updatedUser);
    const formattedUser = {
      id: updatedUser._id,
      _id: updatedUser._id,
      name: updatedUser.name,
      email: updatedUser.email,
      avatar: updatedUser.avatar,
      role: updatedUser.role || "USER",
      status: updatedUser.status || "ACTIVE",
      isPro: updatedUser.isPro || false,
      title: updatedUser.title || titleMeta.name,
      equippedTitle: updatedUser.equippedTitle || titleMeta.name,
      activeTitle: updatedUser.activeTitle || titleMeta.name,
      unlockedTitleIds: updatedUser.unlockedTitleIds || Array.from(unlockedSet),
      streak: updatedUser.streak || 1,
      maxStreak: updatedMaxStreak,
      longestStreak: updatedMaxStreak,
      totalStudySeconds: updatedUser.totalStudySeconds || 0,
      proMonths: updatedUser.proMonths || 0,
    };

    return res.status(200).json({
      success: true,
      message: `Đã trang bị danh hiệu "${titleMeta.name}" thành công!`,
      data: {
        equippedTitle: titleMeta.name,
        activeTitle: titleMeta.name,
        title: titleMeta.name,
        titleId: titleMeta.id,
        user: formattedUser,
      },
      user: formattedUser,
    });
  } catch (error) {
    console.error("[Title] equipTitle error:", error);
    return res.status(500).json({
      success: false,
      message: "Lỗi khi trang bị danh hiệu.",
    });
  }
};

module.exports = {
  getTitles,
  equipTitle,
  autoUnlockTitles,
};
