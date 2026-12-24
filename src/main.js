import { GameModel, GameMode, GamePhase, LEVELS, modifierName } from "./game.js?v=0.54.0";
import { GameRenderer } from "./render.js?v=0.54.0";
import { GameAudio } from "./audio.js?v=0.54.0";
import { FaceStudio } from "./face-studio.js?v=0.54.0";
import { CHARACTER_UNLOCKS, PROGRESS_KEY, TOKEN_SCORE_STEP, characterLock, countMastered, countStars, isMastered, readProgress, hintOffer, purchaseHint, recordStreak, rewardSuccess, medalText } from "./progress.js?v=0.54.0";
import { STREAK_MAX_SHOTS, STREAK_MIN_POOL, canStartStreak, createStreakRun, drawStreakMission, landStreakShot, spendStreakShot, streakSummary } from "./streak.js?v=0.54.0";
import { CHALLENGE_TRIES, DAILY_KEY, challengeGrid, challengeHash, challengeLevel, challengeScore, closeTry, createDaily, createDuel, dayNumber, liveDays, openTry, parseChallenge, readDaily, recordDaily, triesText } from "./challenge.js?v=0.54.0";
import { readSettings, saveSettings } from "./settings.js?v=0.54.0";
import { shareResult } from "./share-card.js?v=0.54.0";
import { CHAPTERS } from "./levels.js?v=0.54.0";
import { settledAim, trimAimTrail } from "./aim-settle.js?v=0.54.0";
import { RENDER_MAX_PIXELS, nextPixelBudget, overlayInset } from "./viewport.js?v=0.54.0";
import { approachTimeFeel, armTimeFeel, createTimeFeel, punchTimeFeel, timeScale } from "./time-feel.js?v=0.54.0";

const $ = (selector) => document.querySelector(selector);

const elements = {
  canvas: $("#gameCanvas"),
  stage: $("#stage"),
  loading: $("#loadingPanel"),
  chapterEyebrow: $("#chapterEyebrow"),
  missionKicker: $("#missionKicker"),
  missionTitle: $("#missionTitle"),
  previousLevel: $("#previousLevel"),
  nextLevel: $("#nextLevel"),
  levelIndicator: $("#levelIndicator"),
  quickMode: $("#quickMode"),
  oneMoveMode: $("#oneMoveMode"),
  personality: $("#personality"),
  faceButton: $("#faceButton"),
  faceButtonThumb: $("#faceButtonThumb"),
  faceInput: $("#faceInput"),
  soundButton: $("#soundButton"),
  fullscreenButton: $("#fullscreenButton"),
  modeBadge: $("#modeBadge"),
  shotBadge: $("#shotBadge"),
  scoreBadge: $("#scoreBadge"),
  resultPanel: $("#resultPanel"),
  resultTag: $("#resultTag"),
  resultTitle: $("#resultTitle"),
  resultSpeech: $("#resultSpeech"),
  resultReward: $("#resultReward"),
  whatIfButton: $("#whatIfButton"),
  againButton: $("#againButton"),
  streakHud: $("#streakHud"),
  streakLabel: $("#streakLabel"),
  dailyButton: $("#dailyButton"),
  startDaily: $("#startDaily"),
  shareButton: $("#shareButton"),
  streakCount: $("#streakCount"),
  streakShots: $("#streakShots"),
  streakQuit: $("#streakQuit"),
  startStreak: $("#startStreak"),
  streakNote: $("#streakNote"),
  restartButton: $("#restartButton"),
  hintButton: $("#hintButton"),
  instructionIcon: $("#instructionIcon"),
  instructionTitle: $("#instructionTitle"),
  statusText: $("#statusText"),
  faceStudio: $("#faceStudio"),
  faceBackdrop: $("#faceBackdrop"),
  faceCanvas: $("#faceCanvas"),
  faceCancel: $("#faceCancel"),
  faceConfirm: $("#faceConfirm"),
  faceRemove: $("#faceRemove"),
  faceReplace: $("#faceReplace"),
  faceRotate: $("#faceRotate"),
  faceStylePreview: $("#faceStylePreview"),
  faceStyleStrength: $("#faceStyleStrength"),
  faceStyleValue: $("#faceStyleValue"),
  faceMimic: $("#faceMimic"),
  faceMimicStrip: $("#faceMimicStrip"),
  faceMimicStrength: $("#faceMimicStrength"),
  faceMimicValue: $("#faceMimicValue"),
  faceStyleHeading: $("#faceStyleHeading"),
  faceStyleNote: $("#faceStyleNote"),
  facePipelineStep: $("#facePipelineStep"),
  faceStudioTitle: $("#faceStudioTitle"),
  faceModeCutout: $("#faceModeCutout"),
  faceModeToon: $("#faceModeToon"),
  faceStatus: $("#faceStatus"),
  fullscreenGuide: $("#fullscreenGuide"),
  fullscreenBackdrop: $("#fullscreenBackdrop"),
  fullscreenStart: $("#fullscreenStart"),
  fullscreenClose: $("#fullscreenClose"),
  toast: $("#toast"),
  airMove: $("#airMoveButton"),
  diveMove: $("#diveMoveButton"),
  power: $("#powerButton"),
  objective: $("#objectiveStatus"),
  missions: $("#missionMap"),
  missionList: $("#missionList"),
  closeMissions: $("#closeMissions"),
  chapterSelect: $("#chapterSelect"),
  chapterSummary: $("#chapterSummary"),
  campaignSummary: $("#campaignSummary"),
  resumeMission: $("#resumeMission"),
  resetProgress: $("#resetProgress"),
  resetConfirm: $("#resetConfirm"),
  resetCancel: $("#resetCancel"),
  resetConfirmYes: $("#resetConfirmYes"),
};

const audio = new GameAudio();
const model = new GameModel();
const renderer = new GameRenderer(elements.canvas, model);
const timeFeel = createTimeFeel();

let activePointer = null;
let interaction = null;
let lastFrame = performance.now();
let resultTimer = null;
let toastTimer = null;
let installPrompt = null;
let currentLevelIndex = 0;
let progress = loadProgress();
let highestUnlockedLevel = progress.highestUnlockedLevel;
let mapChapterIndex = 0;
let lastReward = null;
const FULLSCREEN_TIP_KEY = "slingtoon-fullscreen-tip-0.54.0";

function loadProgress() {
  try {
    return readProgress(window.localStorage, LEVELS);
  } catch { return readProgress({ getItem: () => null }, LEVELS); }
}

function saveProgress() {
  progress.highestUnlockedLevel = highestUnlockedLevel;
  try {
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Progress persistence is optional in private browsing modes.
  }
}

// Seria and the challenges run beside the campaign, never through it: a run
// never awards medals, points or unlocks, so a record chased here cannot
// inflate campaign progress.
let streakRun = null;
let streakResult = null;
let challenge = null;
let challengeResult = null;
// What the run does when its short pause ends: "retry", "next" or "end".
let runStep = null;
// Missions beaten with the first shot, one after another.
let hotStreak = 0;

const settings = readSettings(() => window.localStorage);
let daily = readDaily({ getItem: (key) => window.localStorage.getItem(key) });

function saveDaily() {
  try {
    window.localStorage.setItem(DAILY_KEY, JSON.stringify(daily));
  } catch {
    // Without storage the challenge still plays; only the run of days is lost.
  }
}

function inRun() {
  return Boolean(streakRun || challenge);
}

function updateStreakHud() {
  elements.streakHud.hidden = !inRun();
  if (streakRun) {
    elements.streakLabel.textContent = "SERIA";
    elements.streakCount.textContent = String(streakRun.cleared);
    // Dots, not a number: the budget has to be readable in the corner of an eye
    // mid-shot, and the count is small enough to read as a shape.
    elements.streakShots.textContent = "●".repeat(streakRun.shots) + "○".repeat(Math.max(0, STREAK_MAX_SHOTS - streakRun.shots));
    elements.streakShots.title = `Zostało strzałów: ${streakRun.shots}`;
  } else if (challenge) {
    const left = CHALLENGE_TRIES - challenge.tries - (challenge.open ? 1 : 0);
    elements.streakLabel.textContent = challenge.kind === "daily" ? `DZIEŃ ${challenge.day}` : "POJEDYNEK";
    elements.streakCount.textContent = `${Math.min(challenge.index + 1, challenge.levels.length)}/${challenge.levels.length}`;
    elements.streakShots.textContent = "●".repeat(left) + "○".repeat(CHALLENGE_TRIES - left);
    elements.streakShots.title = `Zostało prób na tę misję: ${left}`;
  }
}

function playRunLevel(level) {
  currentLevelIndex = LEVELS.indexOf(level);
  hideResult();
  model.setLevel(level);
  updateStreakHud();
  updateMissionUi();
}

function nextStreakMission() {
  playRunLevel(drawStreakMission(streakRun));
}

// Back to where the campaign was left, so a run costs nothing.
function returnToCampaign() {
  currentLevelIndex = Math.max(0, LEVELS.findIndex((level) => level.id === progress.resumeLevelId));
  model.setLevel(LEVELS[currentLevelIndex]);
}

// The one place a run moves on. It is reached from the pause timer and from
// every control that can cut the pause short, so no path can leave a run stuck.
function advanceRun() {
  const step = runStep;
  runStep = null;
  clearTimeout(resultTimer);
  if (step === "retry") model.resetLevel(false);
  else if (step === "end") { if (streakRun) endStreak(); else endChallenge(); }
  else if (step === "next") { if (streakRun) nextStreakMission(); else playRunLevel(challengeLevel(challenge)); }
  updateUi();
}

function scheduleRunStep(step, delay) {
  runStep = step;
  updateStreakHud();
  clearTimeout(resultTimer);
  resultTimer = window.setTimeout(advanceRun, delay);
}

function startChallenge(run) {
  streakRun = null;
  streakResult = null;
  challengeResult = null;
  runStep = null;
  lastReward = null;
  challenge = run;
  if (elements.missions.open) elements.missions.close();
  playRunLevel(challengeLevel(run));
  const goal = run.target ? ` Do pobicia: ${triesText(run.target)}.` : "";
  showToast(run.kind === "daily"
    ? `Wyzwanie dnia ${run.day}: trzy misje, te same dla wszystkich.${goal}`
    : `Pojedynek: misja ${challengeLevel(run).number}.${goal || " Im mniej prób, tym lepiej."}`);
  elements.canvas.focus({ preventScroll: true });
  updateUi();
}

function startDaily() {
  if (inRun() || [GamePhase.AIMING, GamePhase.FLYING].includes(model.phase)) return;
  startChallenge(createDaily(dayNumber(), LEVELS));
}

function endChallenge(quit = false) {
  const run = challenge;
  if (!run) return;
  challenge = null;
  runStep = null;
  const counted = !quit && run.kind === "daily" && [0, 1].includes(dayNumber() - run.day) && recordDaily(daily, run.day, run.results);
  if (counted) saveDaily();
  updateStreakHud();
  returnToCampaign();
  if (!quit) {
    challengeResult = { ...run, score: challengeScore(run), counted, days: liveDays(daily, dayNumber()) };
    showChallengeResult();
  } else showToast("Wyzwanie przerwane. Możesz zacząć je od nowa.");
  updateUi();
}

function startStreak() {
  streakResult = null;
  challengeResult = null;
  const gate = canStartStreak(progress, LEVELS);
  if (!gate.ok) {
    showToast(`Ukończ jeszcze ${gate.missing} ${gate.missing === 1 ? "misję" : "misje"}, żeby odblokować Serię.`, true);
    return;
  }
  streakRun = createStreakRun(progress, LEVELS, Math.random);
  runStep = null;
  lastReward = null;
  elements.missions.close();
  nextStreakMission();
  showToast("Seria! Budżet strzałów na cały bieg. Trafienie zwraca dwa.");
  elements.canvas.focus({ preventScroll: true });
  updateUi();
}

function endStreak(quit = false) {
  if (!streakRun) return;
  const cleared = streakRun.cleared;
  const { best, record } = recordStreak(progress, cleared);
  saveProgress();
  streakResult = { cleared, best, record, quit };
  streakRun = null;
  runStep = null;
  updateStreakHud();
  returnToCampaign();
  showStreakResult();
  updateUi();
}

function scoreSuccess() {
  const starsBefore = countStars(progress, LEVELS);
  lastReward = rewardSuccess(progress, { id: model.level.id, attempts: model.attempts, star: model.collectedStar, mode: model.mode, hintStage: model.hintStage, modifier: model.modifier, ...(model.level.towers ? { shotsUsed: model.shotsPerRound - model.sparedShots, sparedShots: model.sparedShots, fortScore: model.towerScore, fortStars: model.towerStars } : {}) });
  if (announceUnlocks(starsBefore)) refreshCharacters();
  hotStreak = lastReward.precision ? hotStreak + 1 : 0;
  if (hotStreak > 1) renderer.cheer(`×${hotStreak} ZA PIERWSZYM RAZEM!`);
}

function requestHint() {
  if (model.phase !== GamePhase.READY) return;
  const unlocked = progress.hints[model.level.id] ?? 0;
  if (!hintOffer(progress, model.level, model.attempts) && unlocked > 0) {
    if (model.hintStage < unlocked) model.revealHint(unlocked);
    else model.hintStage = 0;
    updateUi();
    return;
  }
  const { ok, offer } = purchaseHint(progress, model.level, model.attempts);
  if (!ok) {
    showToast(offer ? `Żetony: ${progress.hintTokens}. Co ${TOKEN_SCORE_STEP} punktów dostajesz kolejny. Po ${model.level.hints.policy.autoAfterAttempts + 2} próbach pomoc jest darmowa.` : model.activeHint?.text ?? "Wszystkie sekrety są odkryte.", Boolean(offer));
    return;
  }
  model.revealHint(offer.stage);
  saveProgress();
  const layoutNote = offer.stage === 3 && model.mode === GameMode.ONE_MOVE ? ` ${model.movableName[0].toUpperCase()}${model.movableName.slice(1)} wraca na pozycję startową.` : "";
  showToast(`${offer.hint.text}${layoutNote} ${offer.cost ? `(−${offer.cost} żet.)` : "(gratis)"}`);
}

function isStandaloneMode() {
  return window.navigator.standalone === true
    || window.matchMedia("(display-mode: fullscreen)").matches
    || window.matchMedia("(display-mode: standalone)").matches;
}

function isAppleTouchDevice() {
  return /iPad|iPhone|iPod/i.test(window.navigator.userAgent)
    || (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
}

function shouldSuggestFullscreen() {
  let alreadySeen = false;
  try {
    alreadySeen = window.sessionStorage.getItem(FULLSCREEN_TIP_KEY) === "seen";
  } catch {
    // Some privacy modes disable storage; the guide can still work normally.
  }
  return isAppleTouchDevice()
    && !isStandaloneMode()
    && window.matchMedia("(orientation: landscape)").matches
    && !alreadySeen;
}

function updateFullscreenUi() {
  const active = isStandaloneMode() || Boolean(document.fullscreenElement);
  document.body.classList.toggle("is-standalone", isStandaloneMode());
  document.body.classList.toggle("is-fullscreen-active", active);
  elements.fullscreenButton.classList.toggle("is-active", active);
  elements.fullscreenButton.setAttribute("aria-pressed", String(active));
  elements.fullscreenButton.setAttribute("aria-label", active ? "Pełny ekran jest włączony" : "Włącz pełny ekran");
  elements.fullscreenButton.title = active ? "Pełny ekran jest włączony" : "Włącz pełny ekran";
  requestAnimationFrame(syncGameViewport);
}

function openFullscreenGuide({ automatic = false } = {}) {
  elements.fullscreenGuide.hidden = false;
  elements.fullscreenGuide.dataset.automatic = String(automatic);
  document.body.classList.add("fullscreen-guide-open");
}

function closeFullscreenGuide() {
  try {
    window.sessionStorage.setItem(FULLSCREEN_TIP_KEY, "seen");
  } catch {
    // Closing the guide must never depend on storage being available.
  }
  elements.fullscreenGuide.hidden = true;
  delete elements.fullscreenGuide.dataset.automatic;
  document.body.classList.remove("fullscreen-guide-open");
  elements.fullscreenButton.focus({ preventScroll: true });
}

function scheduleFullscreenSuggestion() {
  if (!shouldSuggestFullscreen()) return;
  window.setTimeout(() => {
    if (shouldSuggestFullscreen() && elements.faceStudio.hidden && elements.resultPanel.hidden) {
      openFullscreenGuide({ automatic: true });
    }
  }, 700);
}

async function requestGameFullscreen() {
  if (isStandaloneMode()) {
    return true;
  }

  if (document.fullscreenElement) return true;

  if (document.documentElement.requestFullscreen && document.fullscreenEnabled) {
    try {
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
      screen.orientation?.lock?.("landscape")?.catch(() => {});
      updateFullscreenUi();
      return true;
    } catch {
      // Safari on iPhone falls through to the Home Screen web-app guide.
    }
  }

  if (installPrompt) {
    installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    installPrompt = null;
    return choice.outcome === "accepted";
  }

  return false;
}

async function enterFullscreen() {
  if (document.fullscreenElement) {
    await document.exitFullscreen?.();
    return;
  }

  if (isStandaloneMode()) {
    showToast("Pełny ekran aplikacji jest już włączony.");
    return;
  }

  if (await requestGameFullscreen()) return;
  openFullscreenGuide();
}

async function startFullscreenFromGuide() {
  const entered = await requestGameFullscreen();
  if (entered) {
    closeFullscreenGuide();
    showToast("Pełny ekran włączony — zaczynamy chaos!");
    return;
  }

  elements.fullscreenGuide.dataset.fallback = "true";
  showToast("Jeśli Safari odmówiło, dodaj grę do ekranu początkowego.", true);
}

function showToast(message, isError = false) {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.toggle("is-error", isError);
  elements.toast.hidden = false;
  toastTimer = window.setTimeout(() => {
    elements.toast.hidden = true;
  }, isError ? 5200 : 2800);
}

// The button shows the player's own head once there is one: no glyph explains
// "your face goes here" as clearly as the face itself.
// The character list is the reward wall: a locked entry states its price so the
// player knows what the next stars buy before spending a shot on them.
function refreshCharacters() {
  const stars = countStars(progress, LEVELS);
  const selected = model.personality;
  elements.personality.replaceChildren();
  for (const unlock of CHARACTER_UNLOCKS) {
    const lock = characterLock(unlock.personality, stars);
    const option = document.createElement("option");
    option.value = unlock.personality;
    option.disabled = lock.locked;
    option.textContent = lock.locked ? `🔒 ${unlock.name} · ★${lock.stars}` : unlock.name;
    elements.personality.append(option);
  }
  elements.personality.value = characterLock(selected, stars).locked ? CHARACTER_UNLOCKS[0].personality : selected;
  if (elements.personality.value !== selected) model.setPersonality(elements.personality.value);
  const next = CHARACTER_UNLOCKS.find((unlock) => characterLock(unlock.personality, stars).locked);
  elements.personality.title = next
    ? `Jeszcze ${characterLock(next.personality, stars).missing} ★ do postaci ${next.name}. Każda ma własny zestaw manewrów w locie.`
    : "Wszystkie postacie odblokowane. Każda ma własny zestaw manewrów w locie.";
}

function announceUnlocks(before) {
  const stars = countStars(progress, LEVELS);
  const fresh = CHARACTER_UNLOCKS.filter((unlock) => unlock.stars > before && unlock.stars <= stars);
  for (const unlock of fresh) showToast(`★ ${unlock.stars} gwiazdek — odblokowano ${unlock.name}!`);
  return fresh.length > 0;
}

function setFaceButton(portrait) {
  const hasFace = Boolean(portrait?.image);
  elements.faceButton.classList.toggle("has-face", hasFace);
  const label = hasFace ? "Zmień swoją twarz" : "Dodaj swoją twarz";
  elements.faceButton.title = label;
  elements.faceButton.setAttribute("aria-label", label);
  elements.faceButtonThumb.hidden = !hasFace;
  if (hasFace) elements.faceButtonThumb.src = portrait.image.toDataURL("image/png");
  else elements.faceButtonThumb.removeAttribute("src");
}

const faceStudio = new FaceStudio(
  {
    root: elements.faceStudio,
    backdrop: elements.faceBackdrop,
    canvas: elements.faceCanvas,
    cancel: elements.faceCancel,
    confirm: elements.faceConfirm,
    input: elements.faceInput,
    remove: elements.faceRemove,
    replace: elements.faceReplace,
    rotate: elements.faceRotate,
    status: elements.faceStatus,
    styleCanvas: elements.faceStylePreview,
    styleStrength: elements.faceStyleStrength,
    styleValue: elements.faceStyleValue,
    mimic: elements.faceMimic,
    mimicStrip: elements.faceMimicStrip,
    mimicStrength: elements.faceMimicStrength,
    mimicValue: elements.faceMimicValue,
    styleHeading: elements.faceStyleHeading,
    styleNote: elements.faceStyleNote,
    pipelineStep: elements.facePipelineStep,
    title: elements.faceStudioTitle,
    cutoutMode: elements.faceModeCutout,
    toonMode: elements.faceModeToon,
  },
  {
    onApply: (portrait) => {
      renderer.setFaceImage(portrait);
      setFaceButton(portrait);
      showToast(portrait.metadata?.mode === "toon"
        ? "Rysunkowa głowa gotowa — bez okrągłej czaszki."
        : "Twoje zdjęcie w grze — wycięte z tła, bez przerysowania.");
    },
    onRemove: () => {
      renderer.setFaceImage(null);
      setFaceButton(null);
      showToast("Twarz usunięta z tej sesji.");
    },
    onError: (message) => showToast(message, true),
  },
);

model.onEvent = (event) => {
  renderer.handleGameEvent(event);
  audio.handleGameEvent(event);

  // A fresh flight gets its one slow-motion back.
  if (["launch", "what-if", "reset", "level", "mode"].includes(event.type)) armTimeFeel(timeFeel);
  if (event.type === "impact") punchTimeFeel(timeFeel, event.speed);
  // The drop and the win have no collision speed of their own; both are heavy.
  if (event.type === "dive-move") punchTimeFeel(timeFeel, 520);
  if (event.type === "success") punchTimeFeel(timeFeel, 460);

  if (["reset", "mode", "launch", "what-if"].includes(event.type)) hideResult();
  if (event.type === "launch") {
    // A new shot is an answer to whatever result was on the screen.
    streakResult = null;
    challengeResult = null;
    if (streakRun) spendStreakShot(streakRun);
    if (challenge) openTry(challenge);
    if (inRun()) updateStreakHud();
  }
  // Restarting cannot dodge the bill of a run: a shot in the air closes as a
  // miss, a mission already won is not won twice, and an empty budget ends it.
  if (inRun() && (event.type === "reset" || event.type === "mode")) {
    if (challenge?.open) runStep = closeTry(challenge, false);
    else if (streakRun?.over && runStep !== "next") runStep = "end";
    if (runStep === "retry") runStep = null;
    if (runStep) { advanceRun(); return; }
    updateStreakHud();
  }
  if ((event.type === "reset" && event.resetAttempts) || event.type === "mode") {
    lastReward = null;
    model.hintStage = Math.min(1, progress.hints[model.level.id] ?? 0);
  }
  if (event.type === "level") {
    lastReward = null;
    model.hintStage = Math.min(1, progress.hints[model.level.id] ?? 0);
    updateMissionUi();
    updateLevelNavigation();
  }
  if (event.type === "hint" && event.automatic) {
    const hint = model.activeHint;
    if (hint) showToast(`Darmowa wskazówka: ${hint.text}`);
  }
  if (event.type === "hint") {
    if (!challenge) progress.hints[model.level.id] = Math.max(progress.hints[model.level.id] ?? 0, model.hintStage);
    saveProgress();
  }
  // The fort still stands and the budget is empty. A leaning tower gets a moment
  // to fall on its own before the run is closed.
  if (event.type === "next-shot" && streakRun?.over) scheduleRunStep("end", 900);
  else if (event.type === "next-shot") showToast(event.left === 1 ? "Wieża jeszcze stoi. Ostatni strzał — bez presji." : `Wieża jeszcze stoi. Strzał ${event.shot} z ${event.of}.`);
  if (event.type === "hint-layout-reset") showToast("Pełna trasa przywraca poduszkę na pozycję startową.");
  if (event.type === "reset" && model.hintStage === 3 && model.mode === GameMode.ONE_MOVE) model.moveUsed = true;
  if ((event.type === "success" || event.type === "failure") && inRun()) {
    // A run neither scores nor unlocks: the campaign record stays something you
    // earned in the campaign. The run only moves its own budget.
    const won = event.type === "success";
    let step;
    if (challenge) step = closeTry(challenge, won);
    else if (won) { landStreakShot(streakRun); step = "next"; }
    else step = streakRun.over ? "end" : "retry";
    scheduleRunStep(step, won ? 900 : step === "retry" ? 520 : 900);
    updateUi();
    return;
  }
  if (event.type === "success" || event.type === "failure") {
    if (event.type === "success") scoreSuccess();
    if (event.type === "success" && currentLevelIndex < LEVELS.length - 1) {
      highestUnlockedLevel = Math.max(highestUnlockedLevel, currentLevelIndex + 1);
      progress.resumeLevelId = LEVELS[currentLevelIndex + 1].id;
      updateLevelNavigation();
    }
    saveProgress();
    clearTimeout(resultTimer);
    resultTimer = window.setTimeout(() => {
      if (model.phase === GamePhase.SUCCEEDED || model.phase === GamePhase.FAILED) showResult();
    }, event.type === "success" ? 720 : 240);
  }
  updateUi();
};

// Where the finger has been, in CSS pixels, so the shot can be fired from the
// aim the player was holding rather than from the slide their finger makes as
// it leaves the glass. Measured: that slide was losing 11% of winning aims.
const aimTrail = [];
const recordAim = (event) => {
  aimTrail.push({ x: event.clientX, y: event.clientY, t: event.timeStamp ?? performance.now() });
  trimAimTrail(aimTrail, aimTrail[aimTrail.length - 1].t);
};

function pointFromPointer(event) {
  return renderer.clientPoint(event.clientX, event.clientY);
}

// Only the bar along the top covers the board; the instruction chips float
// over its corner on purpose and fade while a shot is in play.
const OVERLAYS = [".mission-strip", ".topbar"];

// The sharpness budget (viewport.js nextPixelBudget): full device resolution
// until the frames say the device cannot afford it.
let pixelBudget = RENDER_MAX_PIXELS;
const frameIntervals = new Float32Array(90);
let frameSlot = 0;

// The mission title gets exactly the room the top-right controls leave. A
// fixed reserve was wrong twice: too small when mission 2 adds its two mode
// buttons, too generous on a wide phone. The controls are measured instead.
const topActions = document.querySelector(".top-actions");
function syncActionsWidth() {
  if (topActions) document.documentElement.style.setProperty("--actions-width", `${Math.ceil(topActions.getBoundingClientRect().width)}px`);
}

function syncGameViewport() {
  syncActionsWidth();
  const rect = elements.stage.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    renderer.resizeView(rect.width, rect.height, overlayInset(rect, OVERLAYS.map((selector) => document.querySelector(selector))), window.devicePixelRatio || 1, pixelBudget);
  }
}

function watchFrameCost(realSeconds) {
  frameIntervals[frameSlot] = realSeconds * 1000;
  frameSlot += 1;
  if (frameSlot < frameIntervals.length) return;
  frameSlot = 0;
  // Never below what the game drew before it followed the screen's pixels.
  const floor = renderer.viewport.width * renderer.viewport.height;
  const next = nextPixelBudget(pixelBudget, frameIntervals, floor);
  if (next !== pixelBudget) {
    pixelBudget = next;
    syncGameViewport();
  }
}

function updateMissionUi() {
  const mission = model.level.mission;
  elements.chapterEyebrow.textContent = `${model.level.chapter} · ${model.level.name}`;
  elements.missionKicker.textContent = mission.kicker;
  elements.missionTitle.textContent = mission.title;
  elements.canvas.setAttribute("aria-label", mission.canvasLabel);
  // A switch with one position is not a switch. One Move is offered where a
  // mission has furniture the player may slide; where it has none, clicking
  // "Quick Sling" did nothing at all — measured on the live build, not a single
  // attribute changed — and a player reads a dead control as a broken game.
  const offersChoice = Boolean(model.level.editable);
  elements.oneMoveMode.hidden = !offersChoice;
  elements.quickMode.hidden = !offersChoice;
  elements.levelIndicator.textContent = `${currentLevelIndex + 1} / ${LEVELS.length}`;
}

function updateLevelNavigation() {
  const controlsEnabled = !inRun() && model.phase !== GamePhase.FLYING && model.phase !== GamePhase.AIMING;
  const isLastLevel = currentLevelIndex >= LEVELS.length - 1;
  const nextLevelLocked = currentLevelIndex >= highestUnlockedLevel;
  elements.previousLevel.disabled = !controlsEnabled || currentLevelIndex === 0;
  elements.nextLevel.disabled = !controlsEnabled || nextLevelLocked || isLastLevel;
  elements.nextLevel.title = isLastLevel
    ? "Finał całej przygody"
    : nextLevelLocked
      ? "Ukończ tę misję, aby odblokować następną"
      : "Następny poziom";
  elements.levelIndicator.textContent = `${currentLevelIndex + 1} / ${LEVELS.length}`;
}

function setLevelIndex(index) {
  if (inRun()) return false; // The run picks the missions; the arrows do not.
  streakResult = null;
  challengeResult = null;
  const nextIndex = Math.max(0, Math.min(LEVELS.length - 1, index));
  if (nextIndex > highestUnlockedLevel || nextIndex === currentLevelIndex) return false;
  currentLevelIndex = nextIndex;
  hideResult();
  model.setLevel(LEVELS[currentLevelIndex]);
  progress.resumeLevelId = model.level.id;
  saveProgress();
  return true;
}

// Wiping the campaign is the one irreversible thing the game can do to the
// player, so it asks in the same place it shows what would be lost.
function showResetConfirm(asking) {
  elements.resetConfirm.hidden = !asking;
  elements.resetProgress.hidden = asking;
}

function wipeProgress() {
  for (const key of [PROGRESS_KEY, DAILY_KEY, "slingtoon-progress-v2", "slingtoon-progress-v1"]) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // A blocked storage simply has nothing to clear.
    }
  }
  streakRun = null;
  streakResult = null;
  challenge = null;
  challengeResult = null;
  runStep = null;
  hotStreak = 0;
  daily = readDaily({ getItem: () => null });
  updateStreakHud();
  progress = readProgress({ getItem: () => null }, LEVELS);
  highestUnlockedLevel = 0;
  currentLevelIndex = 0;
  mapChapterIndex = 0;
  lastReward = null;
  hideResult();
  model.setLevel(LEVELS[0]);
  saveProgress();
  refreshCharacters();
  showResetConfirm(false);
  elements.missions.close();
  elements.canvas.focus({ preventScroll: true });
  showToast("Przygoda skasowana. Zaczynamy od misji 1.");
  updateUi();
}

function openMissionMap() {
  if ([GamePhase.AIMING, GamePhase.FLYING].includes(model.phase)) return;
  if (inRun()) { showToast("Najpierw dokończ bieg albo wybierz „Zakończ”."); return; }
  showResetConfirm(false);
  mapChapterIndex = Math.floor(currentLevelIndex / 8);
  elements.chapterSelect.replaceChildren();
  for (const chapter of CHAPTERS) {
    const option = document.createElement("option");
    option.value = String(chapter.number - 1);
    const perfect = LEVELS.slice(chapter.first - 1, chapter.last).every((level) => isMastered(progress.medals[level.id]));
    option.textContent = `${String(chapter.number).padStart(2, "0")} · ${chapter.name} · ${chapter.first}–${chapter.last}`
      + (chapter.first - 1 > highestUnlockedLevel ? " · 🔒" : perfect ? " · ✦" : "");
    elements.chapterSelect.append(option);
  }
  elements.chapterSelect.value = String(mapChapterIndex);
  const finished = LEVELS.filter((level) => progress.medals[level.id] & 1).length;
  const stars = countStars(progress, LEVELS);
  const mastered = countMastered(progress, LEVELS);
  const nextCharacter = CHARACTER_UNLOCKS.find((unlock) => characterLock(unlock.personality, stars).locked);
  elements.campaignSummary.textContent = `Przygoda: ${finished} / ${LEVELS.length} misji · ★ ${stars} / ${LEVELS.length} gwiazdek · ✦ ${mastered} opanowanych`
    + (nextCharacter ? ` · jeszcze ${characterLock(nextCharacter.personality, stars).missing} ★ do postaci ${nextCharacter.name}` : " · wszystkie postacie odblokowane");
  const gate = canStartStreak(progress, LEVELS);
  elements.startStreak.disabled = !gate.ok;
  elements.startStreak.textContent = gate.ok ? "⚡ SERIA" : `🔒 SERIA · ${gate.missing}`;
  elements.streakNote.textContent = gate.ok
    ? `Seria: losowe ukończone misje pod rząd, wspólny budżet strzałów na cały bieg — trafienie zwraca dwa. Rekord: ${progress.bestStreak ?? 0}. Bieg nie zmienia postępu kampanii.`
    : `Seria odblokuje się po ukończeniu ${STREAK_MIN_POOL} misji (zostało ${gate.missing}).`;
  updateDailyUi();
  const resume = LEVELS.find((level) => level.id === progress.resumeLevelId) ?? LEVELS[highestUnlockedLevel];
  elements.resumeMission.textContent = `KONTYNUUJ · MISJA ${resume.number} →`;
  renderMissionChapter();
  elements.missions.showModal();
}

function renderMissionChapter() {
  const chapterData = CHAPTERS[mapChapterIndex];
  const chapterLevels = LEVELS.slice(chapterData.first - 1, chapterData.last);
  const finished = chapterLevels.filter((level) => progress.medals[level.id] & 1).length;
  const mastered = chapterLevels.filter((level) => isMastered(progress.medals[level.id])).length;
  elements.chapterSummary.textContent = `${chapterData.subtitle} · ${finished} / 8 ukończonych · ✦ ${mastered} / 8 opanowanych`;
  elements.missionList.replaceChildren();
  for (const level of chapterLevels) {
    const index = level.number - 1;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mission-tile";
    button.disabled = index > highestUnlockedLevel;
    button.setAttribute("aria-current", String(index === currentLevelIndex));
    const chapter = document.createElement("span");
    const title = document.createElement("strong");
    const mechanic = document.createElement("span");
    const medals = document.createElement("small");
    const mastered = isMastered(progress.medals[level.id]);
    button.classList.toggle("mission-tile--mastered", mastered);
    chapter.textContent = `MISJA ${String(index + 1).padStart(2, "0")}${mastered ? " · ✦ OPANOWANA" : level.pacing === "breather" ? " · CHWILA ODDECHU" : ""}`;
    title.textContent = level.name;
    mechanic.textContent = level.mechanic;
    medals.textContent = button.disabled ? "Ukończ poprzednią misję, by odblokować" : medalText(progress.medals[level.id]);
    // A fort also shows its stars and its record, like a scoreboard.
    const fortStars = level.towers ? progress.fortStars?.[level.id] ?? 0 : 0;
    if (!button.disabled && fortStars) medals.textContent = `${"★".repeat(fortStars)}${"☆".repeat(3 - fortStars)} ${formatPoints(progress.fortScores[level.id])} · ${medals.textContent}`;
    button.append(chapter, title, mechanic, medals);
    button.addEventListener("click", () => {
      if (index === currentLevelIndex) model.resetLevel(true);
      else setLevelIndex(index);
      elements.missions.close();
      elements.canvas.focus({ preventScroll: true });
    });
    elements.missionList.append(button);
  }
}

function beginPointer(event) {
  event.preventDefault();
  audio.unlock().catch(() => {});
  if (!elements.faceStudio.hidden || !elements.fullscreenGuide.hidden || elements.missions.open) return;
  // A tap in flight: the hero power on a fort, FIK everywhere else.
  if (model.phase === GamePhase.FLYING) { if (model.level.towers) model.usePower(); else model.useAirMove(); return; }
  if (runStep && runStep !== "retry") return; // The run is about to move on by itself.
  if (model.phase === GamePhase.FAILED) model.resetLevel(false);
  if (activePointer !== null) return;

  const point = pointFromPointer(event);
  if (model.beginObjectMove(point)) interaction = "object";
  else if (model.beginSling(point)) interaction = "sling";
  else return;

  activePointer = event.pointerId;
  aimTrail.length = 0;
  if (interaction === "sling") recordAim(event);
  elements.canvas.setPointerCapture(event.pointerId);
  elements.canvas.classList.add("is-dragging");
  updateUi();
}

function movePointer(event) {
  if (event.pointerId !== activePointer) return;
  event.preventDefault();
  const point = pointFromPointer(event);
  if (interaction === "object") model.dragObject(point);
  // The live aim still follows every pixel: 14 of 88 missions have no spot
  // more forgiving than ±8 world px of pull, so no movement is filtered here.
  if (interaction === "sling") { model.dragSling(point); recordAim(event); }
}

function endPointer(event) {
  if (event.pointerId !== activePointer) return;
  event.preventDefault();
  if (interaction === "object") model.endObjectMove();
  if (interaction === "sling") {
    recordAim(event);
    // Rewind to the aim the finger was holding, unless it was sweeping.
    const held = settledAim(aimTrail);
    if (held) model.dragSling(renderer.clientPoint(held.x, held.y));
    model.releaseSling();
  }
  if (elements.canvas.hasPointerCapture(event.pointerId)) elements.canvas.releasePointerCapture(event.pointerId);
  activePointer = null;
  interaction = null;
  elements.canvas.classList.remove("is-dragging");
  updateUi();
}

function cancelPointer(event) {
  if (event.pointerId !== activePointer) return;
  if (interaction === "object") model.endObjectMove(true);
  if (interaction === "sling" && model.phase === GamePhase.AIMING) {
    model.resetLevel(false);
  }
  activePointer = null;
  interaction = null;
  elements.canvas.classList.remove("is-dragging");
  updateUi();
}

function setMode(mode) {
  if (model.mode === mode) return;
  model.setMode(mode);
}

function showStreakResult() {
  const { cleared, best, record, quit } = streakResult;
  elements.resultPanel.hidden = false;
  elements.resultPanel.classList.toggle("is-success", record || cleared > 0);
  elements.resultPanel.classList.toggle("is-failure", !record && cleared === 0);
  elements.resultTag.textContent = record ? "NOWY REKORD" : quit ? "SERIA ZAKOŃCZONA" : "KONIEC SERII";
  elements.resultTitle.textContent = cleared === 1 ? "1 misja pod rząd" : `${cleared} misji pod rząd`;
  elements.resultSpeech.textContent = streakSummary({ cleared }, record ? Math.max(0, cleared - 1) : best);
  elements.resultReward.hidden = false;
  elements.resultReward.textContent = `⚡ Rekord: ${best} · bieg nie zmienia postępu kampanii`;
  elements.whatIfButton.hidden = true;
  elements.shareButton.hidden = cleared === 0;
  elements.againButton.textContent = "⚡ JESZCZE JEDNA SERIA";
}

function showChallengeResult() {
  const { kind, day, score, target, results, counted, days, levels } = challengeResult;
  const beaten = target !== null && score < target;
  const cleared = results.filter((tries) => tries <= CHALLENGE_TRIES).length;
  elements.resultPanel.hidden = false;
  elements.resultPanel.classList.toggle("is-success", cleared > 0);
  elements.resultPanel.classList.toggle("is-failure", cleared === 0);
  elements.resultTag.textContent = kind === "daily" ? `WYZWANIE DNIA ${day}` : `POJEDYNEK · MISJA ${levels[0].number}`;
  elements.resultTitle.textContent = cleared === 0 ? "Budziki górą. Tym razem." : `${triesText(score)}${kind === "daily" ? " na trzy misje" : ""}`;
  elements.resultSpeech.textContent = target !== null
    ? beaten ? `Wynik znajomego (${target}) pobity. Czas mu o tym powiedzieć.` : score === target ? `Remis: oboje po ${target}. Tak tego zostawić nie można.` : `Znajomy ma ${target}. Rewanż jest za darmo.`
    : kind === "daily" ? counted ? days > 1 ? `To już ${days}. dzień z rzędu. Jutro nowe misje.` : "Pierwszy dzień z rzędu. Jutro nowe misje." : "Trening: liczy się pierwszy wynik dnia."
      : "Wyślij link i sprawdź, kto celuje lepiej.";
  elements.resultReward.hidden = false;
  elements.resultReward.textContent = challengeGrid(results);
  elements.whatIfButton.hidden = false;
  elements.whatIfButton.textContent = "↻ REWANŻ";
  elements.shareButton.hidden = false;
  elements.againButton.textContent = "PRZYGODA →";
}

// The daily challenge states its own news: waiting, or already done.
function updateDailyUi() {
  const today = dayNumber(), done = daily.lastDay === today, days = liveDays(daily, today);
  elements.startDaily.textContent = done ? "☀ DZIEŃ ✓" : "☀ WYZWANIE DNIA";
  elements.dailyButton.classList.toggle("is-waiting", !done);
  elements.dailyButton.disabled = inRun() || [GamePhase.AIMING, GamePhase.FLYING].includes(model.phase);
  elements.dailyButton.title = `Wyzwanie dnia ${today}: trzy misje, te same dla wszystkich${done ? " · dziś zaliczone" : ""}${days > 0 ? ` · dni z rzędu: ${days}` : ""}`;
}

// What the share button sends depends on what is on the panel.
function sharePayload() {
  const base = `${window.location.origin}${window.location.pathname}`;
  if (challengeResult) {
    const { kind, day, levels, score, results } = challengeResult;
    return {
      title: kind === "daily" ? `WYZWANIE DNIA ${day}` : levels[0].name,
      score: triesText(score),
      text: `SlingToon · ${kind === "daily" ? `wyzwanie dnia ${day}` : `misja ${levels[0].number}`}: ${triesText(score)}\n${challengeGrid(results)}\nPrzebijesz?`,
      url: base + challengeHash({ kind, day, level: levels[0], score }),
    };
  }
  if (streakResult) return {
    title: "SERIA", score: `${streakResult.cleared} pod rząd`,
    text: `SlingToon · Seria: ${streakResult.cleared} pod rząd na jednym budżecie strzałów. Przebijesz?`, url: base,
  };
  const score = Math.min(Math.max(1, model.attempts), CHALLENGE_TRIES);
  return {
    title: model.level.name, score: model.attempts === 1 ? "Za pierwszym razem!" : triesText(model.attempts),
    text: `SlingToon · misja ${model.level.number} „${model.level.name}”: ${triesText(model.attempts)}. Przebijesz?`,
    url: base + challengeHash({ kind: "duel", level: model.level, score }),
  };
}

async function shareCurrentResult() {
  elements.shareButton.disabled = true;
  try {
    const outcome = await shareResult(sharePayload(), renderer);
    if (outcome === "copied") showToast("Wynik i link skopiowane. Wklej je znajomemu.");
    else if (outcome === "failed") showToast("Przeglądarka nie pozwoliła udostępnić wyniku.", true);
  } finally {
    elements.shareButton.disabled = false;
  }
}

// 12 500, not 12500: a scoreboard number reads in groups of three.
function formatPoints(points) {
  return String(Math.round(points)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function showResult() {
  const success = model.phase === GamePhase.SUCCEEDED;
  const result = model.level.result;
  elements.resultPanel.hidden = false;
  elements.resultPanel.classList.toggle("is-success", success);
  elements.resultPanel.classList.toggle("is-failure", !success);
  elements.resultTag.textContent = success ? result.successTag : result.failureTag;
  elements.resultTitle.textContent = success ? result.successTitle : result.failureTitle;
  elements.resultSpeech.textContent = success ? model.speechText : model.failureReason;
  const chapterEnd = success && model.level.number % 8 === 0;
  const nextChapter = CHAPTERS[Math.floor(currentLevelIndex / 8) + 1];
  if (chapterEnd) elements.resultSpeech.textContent = nextChapter
    ? `Rozdział ukończony! Dalej: ${nextChapter.name}. ${nextChapter.subtitle}`
    : `Wszystkie ${LEVELS.length} misje za Tobą — łącznie z wieżami! Budzik ocalał, godność w regeneracji. Wróć po gwiazdki, kiedy zechcesz.`;
  elements.resultReward.hidden = !success;
  if (success && lastReward) {
    const tokenText = lastReward.tokenGain > 0 ? ` · +${lastReward.tokenGain} żeton` : "";
    elements.resultReward.textContent = (lastReward.gained > 0
      ? `★ +${lastReward.gained} Punktów Sprytu${tokenText}`
      : `★ ${lastReward.score} · rekord tego poziomu już zapisany`) + `\n${medalText(progress.medals[model.level.id])}`;
    if (hotStreak > 1) elements.resultReward.textContent = `🔥 Za pierwszym razem: ${hotStreak} z rzędu\n${elements.resultReward.textContent}`;
    // A fort also has its own score and one to three stars, like a scoreboard.
    if (lastReward.fortScore !== null && lastReward.fortScore !== undefined) {
      const stars = "★".repeat(lastReward.fortStars) + "☆".repeat(3 - lastReward.fortStars);
      elements.resultReward.textContent = `${stars}  FORT: ${formatPoints(lastReward.fortScore)} pkt${lastReward.fortRecord ? " · REKORD!" : ""}\n` + elements.resultReward.textContent;
    }
  }
  // A round on a tower is several shots against a fort that changes, so a
  // single-shot replay with a twist has nothing honest to replay.
  elements.shareButton.hidden = !success;
  elements.whatIfButton.hidden = Boolean(model.level.towers) || (!success && !model.previousShot);
  elements.whatIfButton.textContent = success ? model.collectedStar ? "↻ POPRAW STYL" : "☆ ZDOBĄDŹ GWIAZDKĘ" : `A GDYBY… ${modifierName(model.suggestedModifier)}`;
  elements.againButton.textContent = success && currentLevelIndex < LEVELS.length - 1
    ? chapterEnd ? "NASTĘPNY ROZDZIAŁ →" : "NASTĘPNA MISJA →"
    : success
      ? "MAPA PRZYGODY →"
      : "↻ JESZCZE RAZ";
}

function hideResult() {
  clearTimeout(resultTimer);
  elements.resultPanel.hidden = true;
}

function instructionForState() {
  if (model.mode === GameMode.ONE_MOVE && model.phase === GamePhase.READY && !model.moveUsed) {
    return { icon: "↔", title: `Przesuń ${model.movableName} raz` };
  }
  if (model.mode === GameMode.QUICK && model.phase === GamePhase.READY && model.attempts === 0 && model.level.tutorial) {
    return { icon: "↙", title: model.level.tutorial.title };
  }
  if (model.mode === GameMode.QUICK && model.phase === GamePhase.READY && model.activeHint) {
    return { icon: "✦", title: model.activeHint.title };
  }
  if (model.phase === GamePhase.AIMING) return { icon: "◎", title: "Wybierz kierunek i puść" };
  if (model.phase === GamePhase.FLYING) {
    if (model.level.towers) return model.powerUsed
      ? { icon: "✓", title: `Moc użyta (${model.heroPower.name}) — patrz, jak leci` }
      : { icon: model.heroPower.icon, title: `Dotknij ekranu: ${model.heroPower.name} · ${model.heroPower.hint}` };
    if (!model.level.airMove && !model.level.diveMove) return { icon: "⚡", title: "Obserwuj tor — następny strzał będzie Twój" };
    const left = [];
    if (model.airMovesLeft > 0) left.push(`↗ FIK ×${model.airMovesLeft}`);
    if (model.canDive) left.push(`↓ KAMIEŃ ×${model.diveMovesLeft}`);
    else if (model.diveMovesLeft > 0) left.push("↓ KAMIEŃ tylko na wznoszeniu");
    return { icon: "⚡", title: left.length ? `W powietrzu: ${left.join(" · ")}` : "Manewry zużyte — trzymamy kciuki" };
  }
  if (model.phase === GamePhase.SUCCEEDED) return { icon: "★", title: "Sukces — ale styl też się liczy" };
  if (model.phase === GamePhase.FAILED) return { icon: "↻", title: "Powtórz albo zmień fizykę" };
  return { icon: "☝", title: "Złap bohatera i pociągnij" };
}

function updateUi() {
  const quick = model.mode === GameMode.QUICK;
  elements.quickMode.classList.toggle("pill--active", quick);
  elements.oneMoveMode.classList.toggle("pill--active", !quick);
  elements.quickMode.setAttribute("aria-pressed", String(quick));
  elements.oneMoveMode.setAttribute("aria-pressed", String(!quick));

  elements.modeBadge.textContent = quick ? "⚡ QUICK SLING" : "◇ ONE MOVE";
  elements.modeBadge.classList.toggle("mission-badge--violet", quick);
  elements.modeBadge.classList.toggle("mission-badge--coral", !quick);
  const preparing = model.phase === GamePhase.READY || model.phase === GamePhase.AIMING;
  elements.shotBadge.textContent = `STRZAŁ ${Math.max(1, model.attempts + (preparing ? 1 : 0))}`;
  elements.scoreBadge.textContent = `★ ${progress.score}`;

  if (!characterLock(model.personality, countStars(progress, LEVELS)).locked) elements.personality.value = model.personality;
  const instruction = instructionForState();
  elements.instructionIcon.textContent = instruction.icon;
  elements.instructionTitle.textContent = instruction.title;
  elements.statusText.textContent = model.statusText;

  const controlsEnabled = model.phase !== GamePhase.FLYING && model.phase !== GamePhase.AIMING;
  // While a shot is lined up or in the air, the instruction chips step back so
  // nothing on the board is hidden behind them.
  document.body.classList.toggle("is-playing", !controlsEnabled);
  const offer = hintOffer(progress, model.level, model.attempts);
  elements.hintButton.disabled = model.phase !== GamePhase.READY;
  elements.hintButton.textContent = offer
    ? offer.cost > 0
      ? `💡 PODPOWIEDŹ ${offer.stage}/3 · ${offer.cost} żeton`
      : `💡 PODPOWIEDŹ ${offer.stage}/3 · ${offer.rescue ? "RATUNKOWA" : "GRATIS"}`
    : model.hintStage < (progress.hints[model.level.id] ?? 0) ? "💡 POKAŻ ODKRYTE" : "💡 UKRYJ PODPOWIEDŹ";
  // The compact top bar has room for the count, not the sentence; the full
  // label stays the button's text for screen readers and wider layouts.
  elements.hintButton.dataset.short = offer ? `💡 ${offer.stage}/3` : "💡";
  elements.hintButton.title = offer
    ? `Masz ${progress.hintTokens} żetonów. Odkryj zasadę, kierunek, a na końcu pełną trasę. Odkrycia zostają zapisane.`
    : model.activeHint?.text ?? "Wszystkie podpowiedzi wykorzystane";
  const flying = model.phase === GamePhase.FLYING;
  elements.airMove.hidden = !model.level.airMove || !flying;
  elements.airMove.disabled = !flying || model.airMovesLeft <= 0 || model.replaying;
  elements.airMove.textContent = model.airMovesLeft > 0 ? `↗ FIK! · ${model.airMovesLeft}` : "✓ FIK ZUŻYTY";
  const power = model.heroPower;
  elements.power.hidden = !model.level.towers || !flying;
  elements.power.disabled = !model.canUsePower;
  elements.power.textContent = model.powerUsed ? `✓ ${power.name}` : `${power.icon} ${power.name}`;
  elements.diveMove.hidden = !model.level.diveMove || !flying;
  elements.diveMove.disabled = !flying || !model.canDive || model.replaying;
  elements.diveMove.textContent = model.diveMovesLeft <= 0
    ? "✓ KAMIEŃ ZUŻYTY"
    : model.canDive ? `↓ KAMIEŃ! · ${model.diveMovesLeft}` : "↓ JUŻ SPADASZ";
  // The plate above the board carries the full requirement, so the board itself
  // does not have to spell it out next to the wrong object.
  elements.objective.textContent = `${!model.level.required.length ? model.level.mechanic : model.objectiveMet ? "✓ Cel odblokowany" : model.level.requirement} · ${model.collectedStar ? "★ Gwiazdka!" : "☆ Gwiazdka opcjonalna"}`;
  elements.levelIndicator.disabled = !controlsEnabled;
  updateDailyUi();
  elements.quickMode.disabled = !controlsEnabled;
  elements.oneMoveMode.disabled = !controlsEnabled || !model.level.editable;
  elements.personality.disabled = !controlsEnabled;
  elements.faceButton.disabled = !controlsEnabled;
  updateLevelNavigation();
}

function frame(now) {
  const rawSeconds = (now - lastFrame) / 1000;
  const realSeconds = Math.min(rawSeconds, .1);
  lastFrame = now;
  if (document.hidden) { requestAnimationFrame(frame); return; }
  // Only the game's own frames count: a face-studio session runs heavy vision
  // work on this thread and would otherwise be blamed on the picture.
  if (elements.faceStudio.hidden) watchFrameCost(rawSeconds);
  if (model.phase === GamePhase.FLYING) {
    const goal = model.goalCentre;
    const here = model.avatarPosition;
    approachTimeFeel(timeFeel, Math.hypot(here.x - goal.x, here.y - goal.y), model.goalRadius);
  }
  // The solver is a fixed 1/120 accumulator, so scaling the seconds handed to
  // it changes the pace of the flight and not one step of its path. Both the
  // model and the renderer get the same scaled clock, or the confetti would
  // outrun the hero it came off.
  const deltaSeconds = realSeconds * timeScale(timeFeel, realSeconds);
  model.update(deltaSeconds);
  renderer.update(deltaSeconds);
  renderer.render();
  audio.updateMusic(model.phase === GamePhase.FLYING);
  requestAnimationFrame(frame);
}

elements.canvas.addEventListener("pointerdown", beginPointer);
elements.canvas.addEventListener("pointermove", movePointer);
elements.canvas.addEventListener("pointerup", endPointer);
elements.canvas.addEventListener("pointercancel", cancelPointer);
elements.canvas.addEventListener("contextmenu", (event) => event.preventDefault());

elements.quickMode.addEventListener("click", () => setMode(GameMode.QUICK));
elements.oneMoveMode.addEventListener("click", () => setMode(GameMode.ONE_MOVE));
elements.previousLevel.addEventListener("click", () => setLevelIndex(currentLevelIndex - 1));
elements.nextLevel.addEventListener("click", () => setLevelIndex(currentLevelIndex + 1));
elements.levelIndicator.addEventListener("click", openMissionMap);
elements.closeMissions.addEventListener("click", () => elements.missions.close());
elements.resetProgress.addEventListener("click", () => showResetConfirm(true));
elements.resetCancel.addEventListener("click", () => showResetConfirm(false));
elements.resetConfirmYes.addEventListener("click", wipeProgress);
elements.chapterSelect.addEventListener("change", () => {
  mapChapterIndex = Math.max(0, Math.min(CHAPTERS.length - 1, Number(elements.chapterSelect.value) || 0));
  renderMissionChapter();
});
elements.resumeMission.addEventListener("click", () => {
  const index = LEVELS.findIndex((level) => level.id === progress.resumeLevelId);
  if (index === currentLevelIndex) model.resetLevel(true);
  else setLevelIndex(index < 0 ? highestUnlockedLevel : index);
  elements.missions.close();
  elements.canvas.focus({ preventScroll: true });
});
elements.airMove.addEventListener("click", () => { audio.unlock().catch(() => {}); model.useAirMove(); });
elements.diveMove.addEventListener("click", () => { audio.unlock().catch(() => {}); model.useDiveMove(); });
elements.power.addEventListener("click", () => { audio.unlock().catch(() => {}); model.usePower(); });
elements.personality.addEventListener("change", (event) => {
  model.setPersonality(event.target.value);
  settings.personality = model.personality;
  saveSettings(() => window.localStorage, settings);
  const style = model.flightStyle;
  // On a fort the character's power is what changes; in flight, FIK and KAMIEŃ.
  showToast(model.level.towers
    ? `Moc: ${model.heroPower.name} — ${model.heroPower.hint}. Dotknij ekranu w locie.`
    : `${style.air} · ${style.dive}${style.charges > 1 ? ` · ${style.charges} ładunki każdego` : ""} · na fortach: ${model.heroPower.name}`);
  updateUi();
});
elements.faceButton.addEventListener("click", () => faceStudio.openEditor());
elements.faceInput.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    await faceStudio.openFile(file);
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Nie udało się otworzyć zdjęcia.", true);
  } finally {
    event.target.value = "";
  }
});
// Three positions, because "music off" is not the same wish as "silence".
const SOUND_STEPS = { all: "effects", effects: "off", off: "all" };
function applySound() {
  const { sound } = settings;
  audio.musicOn = sound === "all";
  audio.setMuted(sound === "off");
  elements.soundButton.textContent = sound === "all" ? "♫" : sound === "effects" ? "♪" : "×";
  const label = sound === "all" ? "Muzyka i dźwięki. Naciśnij, aby zostawić same dźwięki" : sound === "effects" ? "Same dźwięki. Naciśnij, aby wyciszyć" : "Cisza. Naciśnij, aby włączyć muzykę i dźwięki";
  elements.soundButton.title = label;
  elements.soundButton.setAttribute("aria-label", label);
}
elements.soundButton.addEventListener("click", () => {
  settings.sound = SOUND_STEPS[settings.sound];
  applySound();
  saveSettings(() => window.localStorage, settings);
});
elements.shareButton.addEventListener("click", () => { shareCurrentResult(); });
elements.dailyButton.addEventListener("click", startDaily);
elements.startDaily.addEventListener("click", startDaily);
elements.fullscreenButton.addEventListener("click", () => enterFullscreen().catch(() => openFullscreenGuide()));
elements.fullscreenBackdrop.addEventListener("click", closeFullscreenGuide);
elements.fullscreenStart.addEventListener("click", () => startFullscreenFromGuide().catch(() => {
  elements.fullscreenGuide.dataset.fallback = "true";
  showToast("Nie udało się włączyć pełnego ekranu. Użyj instrukcji poniżej.", true);
}));
elements.fullscreenClose.addEventListener("click", closeFullscreenGuide);
document.addEventListener("fullscreenchange", updateFullscreenUi);
window.addEventListener("orientationchange", () => requestAnimationFrame(syncGameViewport));
window.visualViewport?.addEventListener("resize", () => requestAnimationFrame(syncGameViewport));
if ("ResizeObserver" in window) {
  new ResizeObserver(syncGameViewport).observe(elements.stage);
  if (topActions) new ResizeObserver(syncGameViewport).observe(topActions);
} else {
  window.addEventListener("resize", syncGameViewport);
}
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
});
elements.startStreak.addEventListener("click", startStreak);
elements.streakQuit.addEventListener("click", () => { if (streakRun) endStreak(true); else endChallenge(true); });
elements.restartButton.addEventListener("click", () => model.resetLevel(false));
elements.hintButton.addEventListener("click", requestHint);
elements.againButton.addEventListener("click", () => {
  if (challengeResult) { challengeResult = null; hideResult(); return; }
  if (streakResult && !streakRun) { streakResult = null; startStreak(); return; }
  if (model.phase === GamePhase.SUCCEEDED && currentLevelIndex === LEVELS.length - 1) { openMissionMap(); return; }
  if (model.phase === GamePhase.SUCCEEDED && currentLevelIndex < LEVELS.length - 1) {
    setLevelIndex(currentLevelIndex + 1);
    return;
  }
  model.resetLevel(false);
});
elements.whatIfButton.addEventListener("click", () => {
  if (challengeResult) {
    const { kind, day, levels, target } = challengeResult;
    startChallenge(kind === "daily" ? createDaily(day, LEVELS, target) : createDuel(levels[0], target));
    return;
  }
  if (model.phase === GamePhase.SUCCEEDED) { model.resetLevel(true); return; }
  const modifier = model.suggestedModifier;
  hideResult();
  model.replayWith(modifier);
});

document.addEventListener("visibilitychange", () => { lastFrame = performance.now(); });
window.addEventListener("keydown", (event) => {
  if ((event.repeat && !event.key.startsWith("Arrow")) || event.ctrlKey || event.metaKey || event.altKey || !elements.faceStudio.hidden || !elements.fullscreenGuide.hidden || elements.missions.open) return;
  if (event.target.closest("input, select, textarea")) return;
  if (event.code === "Space" && runStep && runStep !== "retry") { event.preventDefault(); return; }
  if (event.code === "KeyR") { event.preventDefault(); model.resetLevel(false); return; }
  if (event.target.closest("button")) return;
  if (event.code === "Space") {
    event.preventDefault();
    audio.unlock().catch(() => {});
    if (model.phase === GamePhase.FLYING) { if (model.level.towers) model.usePower(); else model.useAirMove(); }
    else if (model.phase === GamePhase.AIMING) model.releaseSling();
    else if (model.phase === GamePhase.FAILED) model.resetLevel(false);
    else if (model.phase === GamePhase.SUCCEEDED) elements.againButton.click();
    else if (model.beginSling(model.anchor)) model.dragSling({ x: model.anchor.x - 80, y: model.anchor.y + 40 });
  }
  if (event.code === "ArrowDown" && model.phase === GamePhase.FLYING) {
    event.preventDefault();
    audio.unlock().catch(() => {});
    model.useDiveMove();
    return;
  }
  if (event.key.startsWith("Arrow") && model.phase === GamePhase.AIMING) {
    event.preventDefault();
    const step = event.shiftKey ? 10 : 4;
    const offsets = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const [dx, dy] = offsets[event.key];
    model.dragSling({ x: model.avatarPosition.x + dx, y: model.avatarPosition.y + dy });
  }
  if (event.key === "Escape" && model.phase === GamePhase.AIMING) model.resetLevel(false);
});

// A friend's link opens straight onto the challenge, with nothing to unlock
// first. The address is cleaned so a reload goes back to the player's own game.
function openChallengeLink() {
  const invite = parseChallenge(window.location?.hash, LEVELS);
  if (!invite) return;
  window.history?.replaceState?.(null, "", window.location.pathname + window.location.search);
  if (inRun() || [GamePhase.AIMING, GamePhase.FLYING].includes(model.phase)) return;
  startChallenge(invite.kind === "daily" ? createDaily(invite.day, LEVELS, invite.target) : createDuel(invite.level, invite.target));
}

window.addEventListener("load", () => {
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    navigator.serviceWorker.register("./sw.js?v=0.54.0").catch(() => {});
  }
  scheduleFullscreenSuggestion();
  syncGameViewport();
});

currentLevelIndex = Math.max(0, LEVELS.findIndex((level) => level.id === progress.resumeLevelId));
if (currentLevelIndex > 0) model.setLevel(LEVELS[currentLevelIndex]);
model.hintStage = Math.min(1, progress.hints[model.level.id] ?? 0);
if (settings.personality) model.setPersonality(settings.personality);
applySound();
refreshCharacters();
updateMissionUi();
syncGameViewport();
updateFullscreenUi();

renderer
  .load()
  .catch(() => {})
  .finally(() => {
    elements.loading.classList.add("is-hidden");
    updateUi();
    requestAnimationFrame(frame);
    openChallengeLink();
  });
window.addEventListener("hashchange", openChallengeLink);
