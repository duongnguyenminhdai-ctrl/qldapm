const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const { TITLE_MILESTONES, ALL_TITLES } = require("../src/constants/titles");
const { SCHOLAR_CARDS, SCHOLAR_CARDS_MAP, getCardById } = require("../src/constants/cardsData");

describe("titles and cards constants integrity", () => {
  it("defines unique title IDs across all milestone categories", () => {
    const categories = new Set(TITLE_MILESTONES.map((m) => m.category));
    assert.ok(categories.has("STREAK"));
    assert.ok(categories.has("HOURS"));
    assert.ok(categories.has("PRO"));

    const seenIds = new Set();
    for (const milestone of TITLE_MILESTONES) {
      assert.ok(Array.isArray(milestone.titles) && milestone.titles.length > 0);
      for (const title of milestone.titles) {
        assert.ok(title.id && title.name, "Title must have id and name");
        assert.equal(seenIds.has(title.id), false, `Duplicate title id: ${title.id}`);
        seenIds.add(title.id);
        assert.equal(ALL_TITLES[title.id].milestoneId, milestone.milestoneId);
      }
    }
    assert.equal(Object.keys(ALL_TITLES).length, seenIds.size);
  });

  it("keeps STREAK and HOURS milestones strictly increasing", () => {
    const streakThresholds = TITLE_MILESTONES
      .filter((m) => m.category === "STREAK")
      .map((m) => m.minStreak);
    for (let i = 1; i < streakThresholds.length; i++) {
      assert.ok(streakThresholds[i] > streakThresholds[i - 1]);
    }

    const hoursThresholds = TITLE_MILESTONES
      .filter((m) => m.category === "HOURS")
      .map((m) => m.minHours);
    for (let i = 1; i < hoursThresholds.length; i++) {
      assert.ok(hoursThresholds[i] > hoursThresholds[i - 1]);
    }
  });

  it("exposes 7 valid scholar cards and safe fallback lookup", () => {
    assert.equal(SCHOLAR_CARDS.length, 7);
    for (const card of SCHOLAR_CARDS) {
      assert.equal(SCHOLAR_CARDS_MAP[card.id], card);
      assert.equal(getCardById(card.id).name, card.name);
      assert.ok(card.image.startsWith("/image/card/"));
    }

    const fallback = getCardById(999);
    assert.equal(fallback.id, 999);
    assert.ok(fallback.name.includes("#999"));
  });
});
