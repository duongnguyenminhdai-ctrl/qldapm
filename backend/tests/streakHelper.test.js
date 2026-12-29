const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const {
  getVietnamDateString,
  getDaysDiff,
  getStreakFromUnlockedTitles,
  resolveEffectiveMaxStreak,
  calculateStreakUpdate,
} = require("../src/utils/streakHelper");

describe("streakHelper", () => {
  it("formats UTC timestamps into Vietnam date string (GMT+7)", () => {
    // 2026-10-17T18:30:00Z là 01:30 ngày 2026-10-18 tại GMT+7
    const dateStr = getVietnamDateString(new Date("2026-10-17T18:30:00.000Z"));
    assert.equal(dateStr, "2026-10-18");

    // 2026-10-17T16:59:59Z là 23:59:59 cùng ngày 2026-10-17 tại GMT+7
    const sameDayStr = getVietnamDateString(new Date("2026-10-17T16:59:59.000Z"));
    assert.equal(sameDayStr, "2026-10-17");
  });

  it("computes calendar day differences accurately", () => {
    assert.equal(getDaysDiff("2026-10-18", "2026-10-17"), 1);
    assert.equal(getDaysDiff("2026-10-18", "2026-10-18"), 0);
    assert.equal(getDaysDiff("2026-10-20", "2026-10-17"), 3);
    assert.equal(getDaysDiff("2026-10-15", "2026-10-17"), -2);
    assert.equal(getDaysDiff("", "2026-10-17"), null);
    assert.equal(getDaysDiff("invalid", "2026-10-17"), null);
  });

  it("derives historical max streak from unlocked or equipped streak titles", () => {
    assert.equal(getStreakFromUnlockedTitles([], ""), 1);
    assert.equal(getStreakFromUnlockedTitles(["hoc-gia-kien-dinh"], ""), 7);
    assert.equal(getStreakFromUnlockedTitles(["nhap-mon-hoc-gia", "vu-hoa-dang-tien"], ""), 30);
    assert.equal(getStreakFromUnlockedTitles([], "Tịnh tâm thành thánh"), 60);
  });

  it("resolves effective maxStreak from current streak, stored maxStreak, and titles", () => {
    assert.equal(
      resolveEffectiveMaxStreak({
        streak: 5,
        maxStreak: 12,
        unlockedTitleIds: ["cam-tinh-cu-dem"],
      }),
      14
    );
    assert.equal(resolveEffectiveMaxStreak({ streak: 20, maxStreak: 10 }), 20);
    assert.equal(resolveEffectiveMaxStreak({}), 1);
  });

  it("initializes streak for users without lastActiveDate", () => {
    const today = getVietnamDateString();
    const res = calculateStreakUpdate({});
    assert.equal(res.shouldUpdate, true);
    assert.equal(res.streak, 1);
    assert.equal(res.maxStreak, 1);
    assert.equal(res.lastActiveDate, today);
  });

  it("increments streak on consecutive active day and preserves maxStreak on gap", () => {
    const today = getVietnamDateString();
    const yesterday = getVietnamDateString(Date.now() - 24 * 60 * 60 * 1000);
    const threeDaysAgo = getVietnamDateString(Date.now() - 3 * 24 * 60 * 60 * 1000);

    const consecutive = calculateStreakUpdate({
      streak: 6,
      maxStreak: 6,
      lastActiveDate: yesterday,
    });
    assert.equal(consecutive.shouldUpdate, true);
    assert.equal(consecutive.streak, 7);
    assert.equal(consecutive.maxStreak, 7);
    assert.equal(consecutive.lastActiveDate, today);

    const sameDay = calculateStreakUpdate({
      streak: 7,
      maxStreak: 7,
      lastActiveDate: today,
    });
    assert.equal(sameDay.shouldUpdate, false);
    assert.equal(sameDay.streak, 7);

    const broken = calculateStreakUpdate({
      streak: 10,
      maxStreak: 15,
      lastActiveDate: threeDaysAgo,
    });
    assert.equal(broken.shouldUpdate, true);
    assert.equal(broken.streak, 1);
    assert.equal(broken.maxStreak, 15);
    assert.equal(broken.lastActiveDate, today);
  });
});
