import { DEFAULT_LEVEL, WORLD } from "./levels.js?v=0.54.2";
import { FIXED_STEP, clamp, contains, magnitude, POWER, scoreTowerStep, startBody, stepPhysics, SPARED_SHOT_POINTS } from "./physics.js?v=0.54.2";
import { HERO_MASS, blastWorld, cloneWorld, createWorld, stepWorld, worldAsleep } from "./blocks.js?v=0.54.2";
export { DEFAULT_LEVEL, LEVELS, WORLD, getLevel } from "./levels.js?v=0.54.2";

export const GameMode = Object.freeze({ QUICK: "quickSling", ONE_MOVE: "oneMoveChallenge" });
export const GamePhase = Object.freeze({ READY: "ready", AIMING: "aiming", FLYING: "flying", SUCCEEDED: "succeeded", FAILED: "failed" });
export const Modifier = Object.freeze({ NONE: "none", STRONGER_FAN: "strongerFan", LOW_GRAVITY: "lowGravity", SUPER_BOUNCY: "superBouncy", GIANT_HEAD: "giantHead" });
export const Personality = Object.freeze({ DRAMA_QUEEN: "dramaQueen", TOUGH_GUY: "toughGuy", PANIC: "panic", ZEN: "zen" });

// Personality is the player's in-flight toolkit, not a skin. It deliberately
// leaves the launch and the free flight untouched: every mission's measured
// route is verified winnable without spending a single move, so changing
// character can open a new solution but can never take one away.
// lift/push shape the upward FIK, drop/brake shape the downward KAMIEŃ, and
// charges say how many of each you get per flight.
//
// KAMIEŃ steepens the arc; it deliberately does not stop the hero dead. A hard
// brake was measured rescuing three quarters of every bad pull, which made
// aiming pointless. Keeping most of the forward pace leaves it a real tool for
// an arc that sails too flat, and still demands the horizontal aim be close.
// Reaction thresholds, in world pixels of clearance. A hazard reads as a threat
// about a body-length out; the goal reads as within reach a little further,
// because hope should arrive before the shot resolves, not with it.
const DANGER_GAP = 96;
const HOPE_GAP = 130;

export const FLIGHT_STYLES = Object.freeze({
  [Personality.DRAMA_QUEEN]: { lift: 325, push: 40, drop: 285, brake: 0.88, charges: 1, air: "WYSOKI SKOK", dive: "STROME ŚCIĘCIE" },
  [Personality.TOUGH_GUY]: { lift: 205, push: 140, drop: 360, brake: 0.8, charges: 1, air: "NISKI TARAN", dive: "CIĘŻKI MŁOT" },
  [Personality.PANIC]: { lift: 175, push: 50, drop: 200, brake: 0.9, charges: 2, air: "DWA MACHNIĘCIA", dive: "DWA NURKOWANIA" },
  [Personality.ZEN]: { lift: 250, push: 80, drop: 235, brake: 0.72, charges: 1, air: "SPOKOJNY SKOK", dive: "WYHAMOWANIE" },
});

// Hero powers: one per shot, on the fort chapters only, fired by a tap
// anywhere during the flight. Each character breaks a fort differently:
// - split: Drama Queen becomes three, two smaller copies fanning out;
// - ram: Tough Guy surges forward and hits like a much heavier hero;
// - blast: Panic panics — everything close is shoved away and cracked;
// - drop: Zen stops dead in the air and comes down like a stone.
// The flight missions keep FIK and KAMIEŃ: their measured routes and medals
// are built around those, and a power is about blocks, not about reaching a
// goal.
export const HERO_POWERS = Object.freeze({
  [Personality.DRAMA_QUEEN]: Object.freeze({ kind: "split", name: "TRZY DRAMY", icon: "✦", hint: "Rozdziela się na trzy" }),
  [Personality.TOUGH_GUY]: Object.freeze({ kind: "ram", name: "TARAN", icon: "➤", hint: "Zryw do przodu, cios jak ciężarówka" }),
  [Personality.PANIC]: Object.freeze({ kind: "blast", name: "PANIKA!", icon: "✸", hint: "Wybuch paniki rozrzuca klocki" }),
  [Personality.ZEN]: Object.freeze({ kind: "drop", name: "OM", icon: "▼", hint: "Zatrzymuje się i spada jak kamień" }),
});

const MAX_PULL = 132;
const LAUNCH_MULTIPLIER = 7;
const copy = (p) => ({ x: p.x, y: p.y });

// One to three stars for a fort, from its score: any win is one star, the
// thresholds above it are measured per fort by scripts/balance-towers.mjs.
export function towerRating(level, score) {
  const [two, three] = level.scoreStars ?? [Infinity, Infinity];
  return score >= three ? 3 : score >= two ? 2 : 1;
}

export { POWER };

export class GameModel {
  constructor(onEvent = () => {}, level = DEFAULT_LEVEL) {
    this.onEvent = onEvent;
    this.level = level;
    this.mode = GameMode.QUICK;
    this.personality = Personality.DRAMA_QUEEN;
    this.resetLevel(true);
  }
  emit(type, detail = {}) { this.onEvent({ type, ...detail }); }
  setMode(mode) {
    if (!Object.values(GameMode).includes(mode) || (mode === GameMode.ONE_MOVE && !this.level.editable)) return false;
    this.mode = mode;
    this.resetLevel(false);
    this.emit("mode", { mode });
    return true;
  }
  setPersonality(personality) {
    if (!Object.values(Personality).includes(personality)) return;
    this.personality = personality;
    this.emit("personality", { personality });
  }
  setLevel(level) {
    if (!level?.id || !level.anchor || !level.goal) return false;
    this.level = level;
    if (!level.editable) this.mode = GameMode.QUICK;
    this.resetLevel(true);
    this.emit("level", { levelId: level.id });
    return true;
  }
  resetLevel(resetAttempts = false) {
    this.phase = GamePhase.READY;
    this.modifier = Modifier.NONE;
    this.avatarPosition = copy(this.anchor);
    this.avatarVelocity = { x: 0, y: 0 };
    this.rotation = 0;
    this.facing = 1;
    this.bodyAngle = 0;
    this.spin = 0;
    this.turnedAt = -1;
    this.impactFlash = 0;
    this.flightTime = 0;
    this.accumulator = 0;
    this.layoutOffset = 0;
    this.movingObject = false;
    this.moveUsed = false;
    this.resetFlightObjects();
    this.shotsLeft = this.shotsPerRound;
    this.sparedShots = 0;
    this.trajectoryCache = null;
    this.hintCache = null;
    if (resetAttempts) {
      this.attempts = 0;
      this.previousShot = null;
      this.hintStage = 0;
    }
    this.emit("reset", { resetAttempts });
  }
  resetFlightObjects() {
    // A tower stands up again for every new round. Within a round it keeps
    // every crack and every fallen block from the shots before (see
    // startFlight), the way a slingshot fort has always worked.
    this.world = this.level.towers ? createWorld(this.level.towers, this.level.groundY) : null;
    this.towerPoints = 0;
    this.downTargets = new Set();
    this.resetPower();
    this.objectState = Object.create(null);
    this.visited = new Set();
    this.collectedStar = false;
    this.airMovesLeft = this.level.airMove ? this.flightStyle.charges : 0;
    this.diveMovesLeft = this.level.diveMove ? this.flightStyle.charges : 0;
    this.replayCursor = 0;
    this.replaying = false;
    this.portalCooldown = 0;
    this.waterSkips = 0;
    this.closestGoal = Infinity;
    this.closestGoalPoint = null;
    this.goalGap = Infinity;
    this.hazardGap = Infinity;
    this.impactCount = 0;
    this.settledTime = 0;
    this.failureReason = "";
    this.lastImpactTime = -1;
  }
  canAim() {
    return [GamePhase.READY, GamePhase.AIMING].includes(this.phase) && (this.mode === GameMode.QUICK || this.moveUsed);
  }
  beginSling(point) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    if (!this.canAim() || Math.hypot(point.x - this.avatarPosition.x, point.y - this.avatarPosition.y) > this.avatarGrabRadius) return false;
    this.slingGrabOffset = { x: point.x - this.avatarPosition.x, y: point.y - this.avatarPosition.y };
    this.phase = GamePhase.AIMING;
    this.emit("aim-start");
    return true;
  }
  dragSling(point) {
    // `beginObjectMove` two methods down already refuses a missing point; this
    // one read `point.x` off it and threw. No path from the pointer handlers
    // produces null — they always carry finite coordinates — but the model is
    // driven by the mission generator and the offline tools too, and one entry
    // point defending itself while its sibling does not is how the One Move
    // crash survived unnoticed for eighty-seven missions.
    if (!point || this.phase !== GamePhase.AIMING || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    this.avatarPosition = this.clampedSlingPoint({ x: point.x - this.slingGrabOffset.x, y: point.y - this.slingGrabOffset.y });
    this.rotation = Math.atan2(this.anchor.y - this.avatarPosition.y, this.anchor.x - this.avatarPosition.x);
  }
  cancelAim() {
    if (this.phase !== GamePhase.AIMING) return;
    this.phase = GamePhase.READY;
    this.avatarPosition = copy(this.anchor);
    this.rotation = 0;
    this.emit("cancel-shot");
  }
  releaseSling() {
    if (this.phase !== GamePhase.AIMING) return false;
    const velocity = this.velocityForPull(this.avatarPosition);
    if (magnitude(velocity) < 85) {
      this.cancelAim();
      return false;
    }
    this.previousShot = { launchVelocity: copy(velocity), launchPosition: copy(this.avatarPosition), layoutOffset: this.layoutOffset, levelId: this.level.id, personality: this.personality, moves: [] };
    this.startFlight(velocity, true, this.avatarPosition);
    return true;
  }
  // One Move is offered only in missions with a genuinely editable interaction.
  beginObjectMove(point) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    if (!this.level.editable || this.mode !== GameMode.ONE_MOVE || this.phase !== GamePhase.READY || this.moveUsed) return false;
    const item = this.interactions.find((entry) => entry.id === this.level.editable.id);
    if (!item) return false;
    // Same two shapes as the offset above: a cushion is two points, a crate is
    // a box. The 30 px of slack is the grab margin, not the object.
    const bounds = item.a && item.b
      ? { x: Math.min(item.a.x, item.b.x) - 30, y: Math.min(item.a.y, item.b.y) - 30, width: Math.abs(item.a.x - item.b.x) + 60, height: Math.abs(item.a.y - item.b.y) + 60 }
      : { x: item.x - 30, y: item.y - 30, width: (item.width ?? 60) + 60, height: (item.height ?? 60) + 60 };
    if (!contains(bounds, point)) return false;
    this.movingObject = true;
    this.moveStart = { pointerX: point.x, offset: this.layoutOffset };
    this.emit("move-start");
    return true;
  }
  dragObject(point) {
    if (!this.movingObject || !Number.isFinite(point.x)) return;
    this.layoutOffset = clamp(this.moveStart.offset + point.x - this.moveStart.pointerX, this.level.editable.minOffset, this.level.editable.maxOffset);
  }
  endObjectMove(cancelled = false) {
    if (!this.movingObject) return false;
    this.movingObject = false;
    if (cancelled || Math.abs(this.layoutOffset - this.moveStart.offset) < 8) {
      this.layoutOffset = this.moveStart.offset;
      return false;
    }
    this.moveUsed = true;
    this.emit("move-complete");
    return true;
  }
  // Towers give several shots a round; every other mission is one shot.
  get shotsPerRound() { return this.level.towers ? (this.level.shots ?? 3) : 1; }
  get roundInProgress() { return Boolean(this.level.towers) && this.shotsLeft < this.shotsPerRound; }
  startFlight(velocity, countsAsNewAttempt = true, startPosition = this.avatarPosition) {
    const continuing = this.roundInProgress && this.shotsLeft > 0;
    if (continuing) {
      // The next shot of a round: the fort stays as the last shot left it,
      // and so does a star already collected this round.
      this.airMovesLeft = this.level.airMove ? this.flightStyle.charges : 0;
      this.diveMovesLeft = this.level.diveMove ? this.flightStyle.charges : 0;
      this.replayCursor = 0;
      this.replaying = false;
      this.portalCooldown = 0;
      this.resetPower();
    } else {
      this.resetFlightObjects();
      this.shotsLeft = this.shotsPerRound;
      this.sparedShots = 0;
    }
    if (this.level.towers) this.shotsLeft -= 1;
    // A round is one attempt, however many shots it takes.
    if (continuing) countsAsNewAttempt = false;
    this.phase = GamePhase.FLYING;
    this.modifier = Modifier.NONE;
    this.avatarPosition = copy(startPosition);
    this.avatarVelocity = copy(velocity);
    this.flightTime = 0;
    this.accumulator = 0;
    this.impactFlash = 0;
    this.movingObject = false;
    startBody(this);
    if (countsAsNewAttempt) this.attempts += 1;
    this.emit("launch", { position: copy(this.avatarPosition), velocity: copy(velocity) });
  }
  replayWith(modifier) {
    if (this.level.towers || this.phase !== GamePhase.FAILED || !this.previousShot || this.previousShot.levelId !== this.level.id || !Object.values(Modifier).includes(modifier) || modifier === Modifier.NONE) return false;
    const shot = this.previousShot;
    this.layoutOffset = shot.layoutOffset;
    // What If promises the same shot with one law changed, so it has to replay
    // the character that made it — the moves were recorded at that toolkit.
    if (shot.personality && shot.personality !== this.personality) {
      this.personality = shot.personality;
      this.emit("personality", { personality: this.personality });
    }
    this.startFlight(shot.launchVelocity, true, shot.launchPosition);
    this.modifier = modifier;
    this.replaying = true;
    this.emit("what-if", { modifier, position: copy(this.avatarPosition) });
    return true;
  }
  resetPower() {
    this.powerUsed = false;
    this.powerMass = 1;
    this.clones = [];
    this.stompArmed = false;
  }
  get heroPower() { return HERO_POWERS[this.personality] ?? HERO_POWERS[Personality.DRAMA_QUEEN]; }
  get canUsePower() { return this.phase === GamePhase.FLYING && Boolean(this.level.towers) && !this.powerUsed && !this.replaying; }
  usePower() {
    if (!this.canUsePower) return false;
    const power = this.heroPower;
    const p = this.avatarPosition, v = this.avatarVelocity;
    this.powerUsed = true;
    if (power.kind === "split") {
      const radius = this.avatarRadius * POWER.splitRadius;
      for (const turn of [-POWER.splitAngle, POWER.splitAngle]) {
        const c = Math.cos(turn), s = Math.sin(turn);
        this.clones.push({ x: p.x, y: p.y, vx: v.x * c - v.y * s, vy: v.x * s + v.y * c, radius, mass: HERO_MASS * POWER.splitMass, alive: true, age: 0, still: 0, spin: turn > 0 ? 7 : -7 });
      }
    } else if (power.kind === "ram") {
      const speed = Math.hypot(v.x, v.y) || 1;
      const boosted = Math.max(speed * POWER.ramSpeed, POWER.ramMinSpeed);
      v.x = (v.x / speed) * boosted; v.y = (v.y / speed) * boosted;
      this.powerMass = POWER.ramMass;
    } else if (power.kind === "blast") {
      if (this.world) blastWorld(this.world, p.x, p.y, POWER.blastRadius, POWER.blastImpulse, POWER.blastBlow);
      // The hero is thrown up and back by their own panic.
      v.x *= 0.3; v.y = -260;
    } else if (power.kind === "drop") {
      v.x *= POWER.dropBrake; v.y = Math.max(v.y, 0) + POWER.dropSpeed;
      this.powerMass = POWER.dropMass;
      this.stompArmed = true;
    }
    this.emit("power", { kind: power.kind, name: power.name, x: p.x, y: p.y });
    return true;
  }
  useAirMove(automatic = false) {
    if (this.phase !== GamePhase.FLYING || this.airMovesLeft <= 0 || (this.replaying && !automatic)) return false;
    const style = this.flightStyle;
    this.airMovesLeft -= 1;
    this.avatarVelocity.y -= style.lift;
    this.avatarVelocity.x += style.push;
    this.recordMove("air", automatic);
    this.emit("air-move", { x: this.avatarPosition.x, y: this.avatarPosition.y, left: this.airMovesLeft });
    return true;
  }
  // The opposite correction to FIK: FIK saves a shot that falls short, KAMIEŃ
  // saves one that would sail past. Together they make the flight a decision
  // instead of a wait.
  // Only while the hero is still rising. Allowing it during the fall turned it
  // into a universal rescue — a drop into a circular goal works from almost any
  // arc — so the move is a commitment made early, in competition with FIK for
  // the same moment, instead of a button that fixes every miss.
  get canDive() { return this.diveMovesLeft > 0 && this.avatarVelocity.y < 0; }
  useDiveMove(automatic = false) {
    if (this.phase !== GamePhase.FLYING || !this.canDive || (this.replaying && !automatic)) return false;
    const style = this.flightStyle;
    this.diveMovesLeft -= 1;
    this.avatarVelocity.x *= style.brake;
    this.avatarVelocity.y += style.drop;
    this.recordMove("dive", automatic);
    this.emit("dive-move", { x: this.avatarPosition.x, y: this.avatarPosition.y, left: this.diveMovesLeft });
    return true;
  }
  recordMove(kind, automatic) {
    if (automatic || !this.previousShot) return;
    this.previousShot.moves.push({ kind, at: this.flightTime });
  }
  replayRecordedMoves() {
    const moves = this.previousShot?.moves;
    if (!moves) return;
    while (this.replayCursor < moves.length && this.flightTime + 1e-8 >= moves[this.replayCursor].at) {
      const move = moves[this.replayCursor];
      this.replayCursor += 1;
      if (move.kind === "dive") this.useDiveMove(true);
      else this.useAirMove(true);
    }
  }
  update(deltaSeconds) {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return;
    const dt = Math.min(deltaSeconds, 0.1); // A resumed background tab must not fast-forward a shot.
    this.impactFlash = Math.max(0, this.impactFlash - dt);
    if (this.phase !== GamePhase.FLYING) {
      // The shot is decided, but a tower that is still coming down keeps
      // coming down: the collapse is the payoff, not a frozen frame.
      if (this.world && !worldAsleep(this.world)) {
        this.accumulator += dt;
        while (this.accumulator + 1e-10 >= FIXED_STEP) {
          stepWorld(this.world, FIXED_STEP, 620 * this.gravityScale);
          this.accumulator -= FIXED_STEP;
          if (scoreTowerStep(this) && this.roundInProgress) { this.finishAttempt(true); break; }
        }
        return;
      }
      this.accumulator = 0;
      return;
    }
    this.accumulator += dt;
    while (this.accumulator + 1e-10 >= FIXED_STEP && this.phase === GamePhase.FLYING) {
      if (this.replaying) this.replayRecordedMoves();
      stepPhysics(this, FIXED_STEP);
      this.accumulator -= FIXED_STEP;
    }
  }
  markInteraction(item, kind) {
    if (this.visited.has(item.id)) return;
    this.visited.add(item.id);
    this.emit("interaction", { kind, id: item.id, x: this.avatarPosition.x, y: this.avatarPosition.y });
  }
  triggerImpact(speed, x, y, surface = "ground") {
    if (this.flightTime - this.lastImpactTime < 0.075) return;
    this.lastImpactTime = this.flightTime;
    this.impactFlash = 0.2;
    this.impactCount += 1;
    const normal = this.contactNormal ?? { x: 0, y: -1 };
    this.emit("impact", { speed, x, y, surface, normal: { x: normal.x, y: normal.y } });
  }
  finishAttempt(success) {
    // A tower can still finish falling after the shot that hit it is over.
    const lateFall = success && this.world && (this.phase === GamePhase.READY || this.phase === GamePhase.AIMING);
    if (this.phase !== GamePhase.FLYING && !lateFall) return;
    if (!success && this.world && this.shotsLeft > 0) {
      this.prepareNextShot();
      return;
    }
    if (success && this.world) {
      this.sparedShots = this.shotsLeft;
      this.towerScore = this.towerPoints + this.sparedShots * SPARED_SHOT_POINTS;
      this.towerStars = towerRating(this.level, this.towerScore);
    }
    this.phase = success ? GamePhase.SUCCEEDED : GamePhase.FAILED;
    this.avatarVelocity = { x: 0, y: 0 };
    if (!success && this.attempts >= this.level.hints.policy.autoAfterAttempts && this.hintStage === 0) this.revealHint(1, true);
    this.emit(success ? "success" : "failure", { position: copy(this.avatarPosition), attempt: this.attempts, levelId: this.level.id, goalKind: this.level.goal.kind, star: this.collectedStar });
  }
  // The fort still stands: back to the sling for the next shot of the round.
  prepareNextShot() {
    const landed = copy(this.avatarPosition);
    this.phase = GamePhase.READY;
    this.avatarPosition = copy(this.anchor);
    this.avatarVelocity = { x: 0, y: 0 };
    this.rotation = 0;
    this.facing = 1;
    this.bodyAngle = 0;
    this.spin = 0;
    this.turnedAt = -1;
    this.settledTime = 0;
    this.trajectoryCache = null;
    this.resetPower();
    this.emit("next-shot", { position: landed, left: this.shotsLeft, of: this.shotsPerRound, shot: this.shotsPerRound - this.shotsLeft + 1 });
  }
  simulate(pull, numberOfDots = 32, duration = 6) {
    // Same reason as dragSling: `trajectoryForPull` right below refuses a
    // missing pull, this one dereferenced it.
    if (!pull || !Number.isFinite(pull.x) || !Number.isFinite(pull.y)) return { points: [], reachesGoal: false, star: false };
    const launch = this.clampedSlingPoint(pull);
    const simulation = new GameModel(() => {}, this.level);
    simulation.layoutOffset = this.layoutOffset;
    simulation.startFlight(this.velocityForPull(launch), false, launch);
    // Mid-round, the preview has to fly at the fort as it is now, not as it
    // stood before the first shot.
    if (this.roundInProgress && this.world) simulation.world = cloneWorld(this.world);
    const allPoints = [];
    // A tower can take a few seconds to finish falling after the hero lands.
    const limit = this.level.towers ? Math.max(duration, 9.5) : duration;
    for (let frame = 0; frame < limit * 120 && simulation.phase === GamePhase.FLYING; frame += 1) {
      simulation.update(FIXED_STEP);
      if (frame % 6 === 0) allPoints.push(copy(simulation.avatarPosition));
    }
    const stride = Math.max(1, Math.ceil(allPoints.length / numberOfDots));
    const points = allPoints.filter((_, i) => i % stride === 0);
    if (points.length >= numberOfDots) points.pop();
    points.push(copy(simulation.avatarPosition));
    return { points, reachesGoal: simulation.phase === GamePhase.SUCCEEDED, star: simulation.collectedStar };
  }
  predictShot(numberOfDots = 24) {
    if (this.phase !== GamePhase.AIMING || numberOfDots <= 0) return { points: [], reachesGoal: false };
    const full = this.level.number === 1 || this.hintStage === 3;
    const signature = `${this.avatarPosition.x.toFixed(2)}:${this.avatarPosition.y.toFixed(2)}:${this.layoutOffset}:${numberOfDots}:${full}`;
    if (this.trajectoryCache?.signature === signature) return this.trajectoryCache.result;
    const result = this.simulate(this.avatarPosition, full ? numberOfDots : 9, full ? 6 : 0.65);
    if (!full) result.reachesGoal = false;
    this.trajectoryCache = { signature, result };
    return result;
  }
  predictedTrajectory(numberOfDots = 24) { return this.predictShot(numberOfDots).points; }
  trajectoryForPull(pull, numberOfDots = 32) {
    if (!pull || numberOfDots <= 0) return [];
    const signature = `${pull.x}:${pull.y}:${this.layoutOffset}:${numberOfDots}`;
    if (this.hintCache?.signature === signature) return this.hintCache.points;
    const points = this.simulate(pull, numberOfDots).points;
    this.hintCache = { signature, points };
    return points;
  }
  revealHint(stage = this.hintStage + 1, automatic = false) {
    if (!Number.isFinite(stage)) return false;
    const next = clamp(Math.round(stage), 0, this.level.hints.stages.length);
    if (next <= this.hintStage) return false;
    this.hintStage = next;
    if (next === 3 && this.mode === GameMode.ONE_MOVE) {
      this.layoutOffset = 0;
      this.moveUsed = true;
      this.emit("hint-layout-reset");
    }
    this.emit("hint", { stage: next, automatic });
    return true;
  }
  clampedSlingPoint(point) {
    const offset = { x: point.x - this.anchor.x, y: point.y - this.anchor.y };
    const distance = magnitude(offset);
    if (distance > MAX_PULL) { offset.x *= MAX_PULL / distance; offset.y *= MAX_PULL / distance; }
    offset.x = Math.min(offset.x, 48);
    return { x: this.anchor.x + offset.x, y: this.anchor.y + offset.y };
  }
  velocityForPull(point) { return { x: (this.anchor.x - point.x) * LAUNCH_MULTIPLIER, y: (this.anchor.y - point.y) * LAUNCH_MULTIPLIER }; }
  rectContains(rect, point) { return contains(rect, point); }
  get interactions() {
    if (this.interactionCache?.level === this.level && this.interactionCache.offset === this.layoutOffset) return this.interactionCache.items;
    // One Move existed in a single mission whose movable piece was a cushion,
    // so this only ever knew the two-point shape. A crate or a rock has `x` and
    // a width instead, and reading `item.a.x` on one throws before a frame is
    // drawn. Both shapes slide now.
    const items = this.level.interactions.map((item) => {
      if (item.id !== this.level.editable?.id) return item;
      if (item.a && item.b) {
        return { ...item, a: { x: item.a.x + this.layoutOffset, y: item.a.y }, b: { x: item.b.x + this.layoutOffset, y: item.b.y } };
      }
      return { ...item, x: item.x + this.layoutOffset };
    });
    this.interactionCache = { level: this.level, offset: this.layoutOffset, items };
    return items;
  }
  get flightStyle() { return FLIGHT_STYLES[this.personality] ?? FLIGHT_STYLES[Personality.DRAMA_QUEEN]; }
  // "Used" means the player spent something this flight, so a mission that
  // never offers the move reports false rather than "all charges gone".
  get airMoveUsed() { return Boolean(this.level.airMove) && this.airMovesLeft < this.flightStyle.charges; }
  get diveMoveUsed() { return Boolean(this.level.diveMove) && this.diveMovesLeft < this.flightStyle.charges; }
  get objectiveMet() { return this.level.required.every((id) => this.visited.has(id)); }
  get activeHint() {
    const stage = this.level.hints.stages[this.hintStage - 1] ?? null;
    // A fort that needs several shots has a plan: the full-route hint shows
    // the shot of the plan the round is on, not always the first one.
    const plan = this.level.plan;
    if (!stage?.pull || !plan || plan.length < 2) return stage;
    const shot = this.roundInProgress ? this.shotsPerRound - this.shotsLeft : 0;
    if (this.planHint?.shot === shot && this.planHint.stage === stage) return this.planHint.hint;
    const hint = { ...stage, pull: plan[shot] ?? null, text: plan[shot] ? `Strzał ${shot + 1} z ${plan.length} według planu. Duch pokazuje naciągnięcie i całą trasę.` : "Plan się skończył — dobij fort po swojemu." };
    this.planHint = { shot, stage, hint };
    return hint;
  }
  get anchor() { return this.level.anchor; }
  get groundY() { return this.level.groundY; }
  get avatarRadius() { return 35 * (this.modifier === Modifier.GIANT_HEAD ? 1.42 : 1); }
  get avatarGrabRadius() { return Math.max(this.avatarRadius + 34, 35 * 2.65); }
  get waterBounds() { return this.level.water; }
  // On a tower the goal is a body on top of it, and it goes where it falls.
  // With several alarm clocks, the goal is the first one still standing.
  get towerTargets() { return this.world?.bodies.filter((body) => body.target) ?? []; }
  get towerTarget() {
    const targets = this.towerTargets;
    return targets.find((body) => !this.downTargets?.has(body.id)) ?? targets[0] ?? null;
  }
  get goalCentre() {
    const target = this.towerTarget;
    if (target) return { x: target.x, y: target.y };
    const { x, y, motion } = this.level.goal;
    const centre = { x, y };
    if (motion) centre[motion.axis] += Math.sin(this.flightTime * motion.speed) * motion.amplitude;
    return centre;
  }
  get goalRadius() { return this.level.goal.radius; }
  get gravityScale() { return (this.level.environment?.gravity ?? 1) * (this.modifier === Modifier.LOW_GRAVITY ? 0.65 : 1); }
  get bounceScale() { return this.modifier === Modifier.SUPER_BOUNCY ? 1.3 : 1; }
  get fanScale() { return this.modifier === Modifier.STRONGER_FAN ? 1.65 : 1; }
  get suggestedModifier() {
    const variants = [Modifier.LOW_GRAVITY, Modifier.GIANT_HEAD];
    if (this.interactions.some((item) => item.type === "steam")) variants.unshift(Modifier.STRONGER_FAN);
    if (this.interactions.some((item) => item.type === "cushion")) variants.unshift(Modifier.SUPER_BOUNCY);
    return variants[Math.max(0, this.attempts - 1) % variants.length];
  }
  // What the hero is reacting TO comes first, and only then who the hero is.
  // Personality used to short-circuit this getter, so Zen and Tough Guy showed
  // two expressions across an entire shot while the other two showed four —
  // the characters you now pay stars for were the least alive on screen.
  // Personality is a flavour on the idle states, never a mute on real events.
  get expression() {
    if (this.impactFlash > 0) return "impact";
    if (this.phase === GamePhase.SUCCEEDED) return "victory";
    if (this.phase === GamePhase.FAILED) return "defeat";
    if (this.phase === GamePhase.FLYING) {
      if (this.hazardGap < DANGER_GAP) return "bracing";
      if (this.goalGap < HOPE_GAP) return "hopeful";
      if (this.impactCount >= 2) return "dizzy";
      if (this.personality === Personality.ZEN) return "serene";
      if (this.personality === Personality.TOUGH_GUY) return "suspicious";
      return this.flightTime > 0.7 ? "panic" : "airborne";
    }
    if (this.phase === GamePhase.AIMING) {
      if (this.personality === Personality.ZEN) return "serene";
      if (this.personality === Personality.TOUGH_GUY) return "suspicious";
      return "nervous";
    }
    if (this.personality === Personality.TOUGH_GUY) return "suspicious";
    return "neutral";
  }
  get statusText() {
    if (this.phase === GamePhase.READY && this.mode === GameMode.ONE_MOVE && !this.moveUsed) return `Przesuń ${this.movableName} raz, potem wystrzel. Dotknięcie bez ruchu się nie liczy.`;
    if (this.phase === GamePhase.READY && this.roundInProgress && this.shotsLeft > 0) return `Wieża jeszcze stoi. Strzał ${this.shotsPerRound - this.shotsLeft + 1} z ${this.shotsPerRound} — każde pęknięcie zostaje.`;
    if (this.phase === GamePhase.READY && this.activeHint) return this.activeHint.text;
    if (this.phase === GamePhase.FAILED) return this.failureReason;
    return this.level.status[this.phase] ?? this.level.result.successTitle;
  }
  // One Move used to name "the angled cushion" in every mission, because it
  // existed in exactly one and that one had a sofa. It now spans eleven, whose
  // movable piece is a carton, a rock, a coral, a spring board or a cushion.
  get movableName() {
    const item = this.interactions.find((entry) => entry.id === this.level.editable?.id);
    return { breakable: "karton", solid: "przeszkodę", cushion: "ukośną poduszkę", spring: "sprężynę" }[item?.type] ?? "ruchomy obiekt";
  }

  get speechText() {
    return this.level.speech?.[this.phase]?.[this.personality] ?? ({ aiming: "MAM PLAN. MNIEJ WIĘCEJ.", flying: this.airMoveUsed ? "TO BYŁ MANEWR TAKTYCZNY!" : "TO NIE BYŁO W UMOWIE!", failed: "GODNOŚĆ ODRADZA SIĘ PIERWSZA." }[this.phase] ?? "");
  }
}

export function modifierName(modifier) {
  return { none: "BEZ ZMIAN", strongerFan: "MOCNIEJSZA PARA?", lowGravity: "LŻEJSZY ŚWIAT?", superBouncy: "SPRĘŻYSTA PODUSZKA?", giantHead: "WIĘKSZA GŁOWA?" }[modifier];
}
