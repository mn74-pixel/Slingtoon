// Wyzwanie dnia i wyzwanie od znajomego — the parts of the game made to be sent.
//
// There is no server, and there must not be one: the date picks the missions,
// so everybody who opens the game today meets the same three, and a link
// carries the whole challenge in its own text. Nothing about the player leaves
// the device unless they press "Wyślij" themselves.
export const CHALLENGE_TRIES = 6;
export const CHALLENGE_MISSED = CHALLENGE_TRIES + 1; // What an unbeaten mission costs.
export const DAILY_KEY = "slingtoon-daily-v1";
const DAY_MS = 86_400_000;
const FIRST_DAY = Date.UTC(2026, 11, 1);
const MAX_DAY = 99_999;

// The calendar day on the player's own clock, as one number that grows by one.
export function dayNumber(date = new Date()) {
  return Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - FIRST_DAY) / DAY_MS) + 1;
}

function dayRandom(day) {
  let state = (Math.imul(day, 0x9e3779b1) ^ 0x51f15e) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

// An opener anyone can beat, a puzzle in the middle, a fort to finish on.
export function dailyLevels(day, levels) {
  const random = dayRandom(day);
  const pick = (pool) => pool[Math.floor(random() * pool.length)];
  return [
    pick(levels.filter((level) => level.number <= 8)),
    pick(levels.filter((level) => level.number > 8 && !level.towers)),
    pick(levels.filter((level) => level.towers)),
  ];
}

export function createDaily(day, levels, target = null) {
  return { kind: "daily", day, levels: dailyLevels(day, levels), target, index: 0, tries: 0, open: false, results: [] };
}

export function createDuel(level, target = null) {
  return { kind: "duel", day: null, levels: [level], target, index: 0, tries: 0, open: false, results: [] };
}

export const challengeLevel = (run) => run.levels[run.index];

// `open` is a shot already in the air. Restarting mid-flight closes it as a
// miss: otherwise the R key would be a way to never miss at all.
export function openTry(run) { run.open = true; }

// Returns what happens next: "retry", "next" or "end".
export function closeTry(run, won) {
  run.open = false;
  run.tries += 1;
  if (!won && run.tries < CHALLENGE_TRIES) return "retry";
  run.results.push(won ? run.tries : CHALLENGE_MISSED);
  run.tries = 0;
  run.index += 1;
  return run.index >= run.levels.length ? "end" : "next";
}

export const challengeScore = (run) => run.results.reduce((sum, tries) => sum + tries, 0);

// One row per mission, the way people already read daily puzzles in a chat.
export function challengeGrid(results) {
  return results.map((tries) => "🟪".repeat(Math.min(tries, CHALLENGE_MISSED) - 1) + (tries < CHALLENGE_MISSED ? "🎯" : "💥")).join("\n");
}

export function triesText(count) {
  const tens = count % 100, ones = count % 10;
  if (count === 1) return "1 próba";
  return `${count} ${ones >= 2 && ones <= 4 && (tens < 12 || tens > 14) ? "próby" : "prób"}`;
}

export function challengeHash({ kind, day, level, score }) {
  return kind === "daily" ? `#dzien=${day}-${score}` : `#misja=${level.number}-${score}`;
}

// A link is text from a stranger: only plain numbers inside known limits pass.
export function parseChallenge(hash, levels, today = dayNumber()) {
  const match = /^#(dzien|misja)=(\d{1,5})(?:-(\d{1,2}))?$/.exec(hash ?? "");
  if (!match) return null;
  const id = Number(match[2]), score = match[3] === undefined ? null : Number(match[3]);
  if (match[1] === "dzien") {
    // One day of slack: the sender may live east of the player.
    if (id < 1 || id > Math.min(MAX_DAY, today + 1)) return null;
    if (score !== null && (score < 3 || score > 3 * CHALLENGE_MISSED)) return null;
    return { kind: "daily", day: id, target: score };
  }
  const level = levels[id - 1];
  if (!level || (score !== null && (score < 1 || score > CHALLENGE_MISSED))) return null;
  return { kind: "duel", level, target: score };
}

const whole = (value, maximum) => Number.isInteger(value) ? Math.max(0, Math.min(maximum, value)) : 0;

export function readDaily(storage) {
  const state = { lastDay: 0, days: 0, results: [] };
  try {
    const saved = JSON.parse(storage.getItem(DAILY_KEY) ?? "null");
    if (saved && typeof saved === "object") {
      state.lastDay = whole(saved.lastDay, MAX_DAY);
      state.days = whole(saved.days, state.lastDay);
      if (Array.isArray(saved.results)) state.results = saved.results.slice(0, 3).map((tries) => Math.max(1, whole(tries, CHALLENGE_MISSED)));
    }
  } catch { /* The daily challenge works without memory; it only forgets the run of days. */ }
  return state;
}

// The first finish of the day counts. Playing it again is practice.
export function recordDaily(state, day, results) {
  if (day <= state.lastDay) return false;
  state.days = day === state.lastDay + 1 ? state.days + 1 : 1;
  state.lastDay = day;
  state.results = [...results];
  return true;
}

// A run of days is alive until a whole day has been missed.
export const liveDays = (state, today) => state.lastDay >= today - 1 ? state.days : 0;
