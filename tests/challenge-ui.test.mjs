// The real main module, opened from a friend's link. The campaign must come
// out of every run exactly as it went in.
import test from "node:test";
import assert from "node:assert/strict";
import { LEVELS } from "../src/levels.js";
import { dailyLevels, dayNumber } from "../src/challenge.js";
import { STREAK_START_SHOTS } from "../src/streak.js";
import { bootMainModule } from "./dom-harness.mjs";

test("link, daily, sharing, streak and settings work through the real interface", async () => {
  const saved = new Map([["slingtoon-progress-v3", JSON.stringify({ version: 3, medals: Object.fromEntries(LEVELS.slice(0, 8).map((level) => [level.id, 1])) })]]);
  const { elements, window, advance, shoot, restoreTimers } = await bootMainModule({ saved, hash: "#misja=12-2" });
  const shared = [];
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { writeText: async (text) => { shared.push(text); } } } });
  const title = () => elements.missionTitle.textContent;
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const miss = { x: 190, y: 455 };
  const medals = () => JSON.stringify(JSON.parse(saved.get("slingtoon-progress-v3")).medals);
  const campaign = medals();

  // A duel on a mission the player has not unlocked.
  assert.equal(title(), LEVELS[11].mission.title);
  assert.equal(window.location.hash, "", "a reload goes back to the player's own game");
  assert.equal(elements.streakHud.hidden, false);
  assert.equal(elements.startDaily.disabled, true);
  shoot(miss); advance(30);
  elements.restartButton.click(); // The R key must not erase the miss.
  assert.match(elements.streakShots.title, /: 5$/);
  shoot(LEVELS[11].assistPull); advance(480);
  assert.equal(elements.resultPanel.hidden, false);
  assert.equal(elements.resultReward.textContent, "🟪🎯");
  assert.equal(medals(), campaign, "a duel gives no campaign medal");
  elements.shareButton.click(); await settle();
  assert.match(shared.at(-1), /https:\/\/example\.test\/#misja=12-2$/);

  // The daily: three missions and one record.
  elements.levelIndicator.click();
  assert.ok(elements.missionMap.open);
  elements.startDaily.click();
  assert.ok(!elements.missionMap.open);
  for (const level of dailyLevels(dayNumber(), LEVELS)) {
    assert.equal(title(), level.mission.title);
    shoot(level.assistPull); advance(520);
  }
  assert.equal(elements.streakHud.hidden, true);
  assert.equal(elements.resultReward.textContent, "🎯\n🎯\n🎯");
  assert.equal(JSON.parse(saved.get("slingtoon-daily-v1")).days, 1);
  assert.match(elements.dailyNote.textContent, /Dziś zaliczone/);
  elements.shareButton.click(); await settle();
  assert.ok(shared.at(-1).endsWith(`#dzien=${dayNumber()}-3`));
  assert.equal(medals(), campaign);

  // Seria: every shot misses, so the budget closes the run and nothing hangs.
  elements.levelIndicator.click();
  elements.startStreak.click();
  assert.equal(elements.streakLabel.textContent, "SERIA");
  for (let i = 0; i < STREAK_START_SHOTS; i += 1) { assert.equal(elements.streakHud.hidden, false); shoot(miss); advance(480); }
  assert.equal(elements.streakHud.hidden, true);
  assert.equal(elements.resultPanel.hidden, false);

  elements.soundButton.click();
  assert.equal(JSON.parse(saved.get("slingtoon-settings-v1")).sound, "effects");
  restoreTimers();
});
