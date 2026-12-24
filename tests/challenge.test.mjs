// The daily challenge has no server to keep it honest, so its rules live here.
import test from "node:test";
import assert from "node:assert/strict";
import { LEVELS } from "../src/levels.js";
import {
  CHALLENGE_MISSED, CHALLENGE_TRIES, challengeGrid, challengeHash, challengeScore, closeTry, createDaily, createDuel,
  dailyLevels, dayNumber, liveDays, openTry, parseChallenge, readDaily, recordDaily, triesText,
} from "../src/challenge.js";
import { readSettings, saveSettings } from "../src/settings.js";
import { createStreakRun, drawStreakMission, landStreakShot, spendStreakShot, STREAK_REFUND } from "../src/streak.js";

test("a date gives everybody the same three missions, and they change", () => {
  const seen = new Set();
  for (let day = 1; day <= 400; day += 1) {
    const [opener, middle, fort] = dailyLevels(day, LEVELS);
    assert.ok(opener.number <= 8 && middle.number > 8 && !middle.towers && fort.towers, `day ${day}`);
    assert.deepEqual(dailyLevels(day, LEVELS), [opener, middle, fort]);
    seen.add([opener, middle, fort].map((level) => level.number).join());
  }
  assert.ok(seen.size > 380, `only ${seen.size} different days in 400`);
});

test("the day number follows the local calendar across clock changes and years", () => {
  const start = dayNumber(new Date(2026, 11, 24, 0, 1));
  assert.equal(dayNumber(new Date(2026, 11, 24, 23, 59)), start);
  for (let i = 1; i < 800; i += 1) assert.equal(dayNumber(new Date(2026, 11, 24 + i, 0, 30)), start + i);
});

test("six misses close a mission, a hit closes it at once", () => {
  const run = createDaily(1, LEVELS);
  for (let i = 1; i < CHALLENGE_TRIES; i += 1) { openTry(run); assert.equal(closeTry(run, false), "retry"); }
  assert.equal(closeTry(run, false), "next");
  assert.equal(closeTry(run, true), "next");
  closeTry(run, false);
  assert.equal(closeTry(run, true), "end");
  assert.deepEqual(run.results, [CHALLENGE_MISSED, 1, 2]);
  assert.equal(challengeScore(run), 10);
  assert.equal(challengeGrid(run.results), "🟪🟪🟪🟪🟪🟪💥\n🎯\n🟪🎯");
});

test("a challenge link survives the round trip and rejects everything else", () => {
  const today = 24;
  assert.deepEqual(parseChallenge(challengeHash({ kind: "daily", day: 24, score: 9 }), LEVELS, today), { kind: "daily", day: 24, target: 9 });
  for (const level of LEVELS) assert.equal(parseChallenge(challengeHash({ kind: "duel", level, score: 3 }), LEVELS, today).level, level);
  assert.equal(parseChallenge("#misja=5", LEVELS, today).target, null);
  for (const bad of ["", undefined, "#", "#misja=0-1", "#misja=121-1", "#misja=3-0", "#misja=3-8", "#dzien=26-5", "#dzien=0-5", "#dzien=24-2", "#dzien=24-22", "#misja=3-1<img>", "#misja=-1", "#misja=1e2", "#dzien=24-5&x=1"]) {
    assert.equal(parseChallenge(bad, LEVELS, today), null, String(bad));
  }
  assert.equal(createDuel(LEVELS[4], 2).levels.length, 1);
});

test("the run of days counts each day once and breaks on a gap", () => {
  const state = readDaily({ getItem: () => null });
  assert.equal(recordDaily(state, 10, [1, 2, 3]), true);
  assert.equal(recordDaily(state, 10, [1, 1, 1]), false, "a replay is practice");
  assert.deepEqual(state.results, [1, 2, 3]);
  recordDaily(state, 11, [1, 1, 1]);
  assert.equal(liveDays(state, 12), 2);
  assert.equal(liveDays(state, 13), 0);
  recordDaily(state, 14, [1, 1, 1]);
  assert.equal(state.days, 1);
  for (const junk of ["{", "[]", "7", "\"x\"", "{\"lastDay\":\"9\",\"days\":-4,\"results\":[99,null]}"]) {
    const read = readDaily({ getItem: () => junk });
    assert.ok(Number.isInteger(read.lastDay) && read.days >= 0 && read.results.every((n) => n >= 1 && n <= CHALLENGE_MISSED), junk);
  }
});

test("Polish counts tries correctly", () => {
  assert.deepEqual([1, 2, 4, 5, 12, 14, 21, 22].map(triesText), ["1 próba", "2 próby", "4 próby", "5 prób", "12 prób", "14 prób", "21 prób", "22 próby"]);
});

test("settings are remembered, and blocked storage is not an error", () => {
  const saved = new Map(), open = () => ({ getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) });
  saveSettings(open, { sound: "effects", personality: "drama" });
  assert.deepEqual(readSettings(open), { sound: "effects", personality: "drama" });
  const blocked = () => { throw new Error("SecurityError"); };
  assert.equal(readSettings(blocked).sound, "all");
  assert.doesNotThrow(() => saveSettings(blocked, {}));
});

test("the last shot of a streak still counts when it lands", () => {
  const progress = { medals: Object.fromEntries(LEVELS.slice(0, 8).map((level) => [level.id, 1])) };
  const run = createStreakRun(progress, LEVELS, () => 0.4);
  drawStreakMission(run);
  while (!run.over) spendStreakShot(run);
  landStreakShot(run);
  assert.deepEqual([run.over, run.cleared, run.shots], [false, 1, STREAK_REFUND]);
});
