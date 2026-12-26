import { GameMode, GamePhase, Modifier, Personality, WORLD } from "./game.js?v=0.54.2";
import { RENDER_MAX_PIXELS, clientPointToWorld, createCropFreeViewport, edgeMarker, renderScale } from "./viewport.js?v=0.54.2";
import { POUCH_HALF, REST_LEAN, pouchEnds, restPosition, restingGrip, slingFrame, slingGrip } from "./sling-art.js?v=0.54.2";
import { drawInteractions, drawObjective } from "./interactions-renderer.js?v=0.54.2";
import { drawCampaignGoal, drawCampaignScene, drawWorldCompanion, setSceneBleed } from "./world-renderer.js?v=0.54.2";
import { drawSceneLife } from "./scene-life.js?v=0.54.2";
import { createRng, sprayAngle, stepParticle } from "./particles.js?v=0.54.2";
import { speechBubbleLayout } from "./prop-art.js?v=0.54.2";
import { BLOCK_COLOURS, drawTowerBlocks } from "./tower-art.js?v=0.54.2";
import { surfaceBelow } from "./physics.js?v=0.54.2";
import { EDGE, ball, bush, clouds, curtain, finishScene, glow, grass, hills, lamp, linear, picture, planks, plant, room, shape, shelf, sky, slab, softShadow, strip, stroke, sun, tree, volume, water, windowFrame } from "./scenery.js?v=0.54.2";

// How long the hero takes to turn around when a bounce sends them back.
const TURN_SECONDS = 0.12;
// The released pouch: how far a full-power launch carries it past the frame,
// how fast it rings (rad/s) and how quickly that dies (1/s).
const POUCH_OVERSHOOT = 34;
const POUCH_RING = 34;
const POUCH_DECAY = 6.5;
const PALETTE = Object.freeze({
  ink: "#19142d",
  cream: "#fff5d9",
  creamDim: "#eadfca",
  violet: "#7c63e7",
  violetBright: "#a28bff",
  coral: "#ff6078",
  coralDark: "#d83e67",
  gold: "#ffd35f",
  mint: "#5ce1bd",
  teal: "#2cae9d",
  skin: "#f4b783",
  skinShadow: "#d98868",
  white: "#fffdf4",
});

const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));
const lerp = (a, b, amount) => a + (b - a) * amount;
// How far a bounce can be from the goal and still make it flinch. Small enough
// that a hazard on the far side of the level never rattles a target it did not
// touch; big enough that an obstacle guarding the goal still reads as a near miss.
const GOAL_WOBBLE_RADIUS = 260;
// Keep the face readable after the complete 1280×640 room is reduced to a
// phone screen. This is deliberately visual-only: GameModel still uses the
// original avatar radius for aiming and collisions.
const LANDING_SECONDS = 0.34;
const CUSTOM_HEAD_SCALE = 1.92;
const CUSTOM_HEAD_LIFT = -17;

function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, Math.abs(width) * 0.5, Math.abs(height) * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function strokeFill(ctx, fill, stroke = PALETTE.ink, width = 5) {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.stroke();
}

function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = source;
  });
}

// An offscreen surface for the stretched scene backdrop. The browser has two
// ways to make one; the offline QA renderer passes its own.
function defaultSurface(width, height) {
  if (typeof OffscreenCanvas === "function") return new OffscreenCanvas(width, height);
  if (typeof document === "undefined") return null;
  const surface = document.createElement("canvas");
  surface.width = width;
  surface.height = height;
  return surface;
}

export class GameRenderer {
  constructor(canvas, model, createSurface = defaultSurface) {
    this.createSurface = createSurface;
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false, desynchronized: true });
    this.model = model;
    this.viewport = createCropFreeViewport(canvas.width, canvas.height, WORLD.width, WORLD.height);
    // Canvas pixels per world unit; resizeView sets it from the real screen.
    this.pixelScale = 1;
    this.background = null;
    this.backgroundSource = null;
    this.faceImage = null;
    this.faceExpressions = null;
    this.faceMetadata = null;
    this.particles = [];
    this.callouts = [];
    // How far the hero is still leaning back into the pouch. 1 at rest, eased
    // to 0 the moment the player takes hold, so grabbing him does not pop.
    this.restEase = 1;
    this.trail = [];
    this.lastTrailPoint = null;
    // The path of the last finished attempt, kept so a retry corrects a shot
    // the player can still see instead of guessing blind.
    this.flightPath = [];
    this.ghost = null;
    this.shake = 0;
    this.goalWobble = 0;
    this.successPulse = 0;
    this.fanAngle = 0;
    this.time = 0;
    this.sceneSpan = { left: 0, width: WORLD.width };
    this.backdrop = null;
    this.backdropKey = "";
    this.blasts = [];
    // Seeded, and reseeded per flight, so the same shot throws the same sparks
    // in the game, in a replay and in an offline render.
    this.random = createRng(1);
  }

  async load() {
    const source = this.model.level.background;
    if (!source) {
      this.background = null;
      this.backgroundSource = null;
      return;
    }
    if (this.background && this.backgroundSource === source) return;
    const loaded = await loadImage(source);
    if (this.model.level.background === source) {
      this.background = loaded;
      this.backgroundSource = source;
    }
  }

  resizeView(cssWidth, cssHeight, inset = {}, devicePixelRatio = globalThis.devicePixelRatio ?? 1, maxPixels = RENDER_MAX_PIXELS) {
    const viewport = createCropFreeViewport(cssWidth, cssHeight, WORLD.width, WORLD.height, inset);
    this.viewport = viewport;
    this.pixelScale = renderScale(cssWidth, viewport, devicePixelRatio, maxPixels);
    // The backing store is sized from the CSS box itself, so its proportions
    // are the box's to the pixel. Sizing it from the rounded-up logical view
    // let the two drift apart by a row: 1080x601 drawn into 720x400 css, a
    // 0.17% vertical stretch, measured as the worst of 140 screen setups.
    const devicePerCss = (this.pixelScale * viewport.width) / cssWidth;
    const width = Math.max(1, Math.round(cssWidth * devicePerCss));
    const height = Math.max(1, Math.round(cssHeight * devicePerCss));
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  clientPoint(clientX, clientY, rect = this.canvas.getBoundingClientRect()) {
    return clientPointToWorld(clientX, clientY, rect, this.viewport);
  }

  setFaceImage(portrait) {
    if (portrait?.image) {
      this.faceImage = portrait.image;
      this.faceMetadata = portrait.metadata ?? portrait.image.slingtoonPortrait ?? null;
      this.faceExpressions = portrait.expressions ?? null;
      return;
    }
    this.faceImage = portrait ?? null;
    this.faceMetadata = portrait?.slingtoonPortrait ?? null;
    this.faceExpressions = null;
  }

  // The expression sheet was baked when the photo was accepted, so this is a
  // lookup, not a computation. A face the mesh could not reach falls back to the
  // untouched photo rather than to something approximate.
  faceFor(expression) {
    return this.faceExpressions?.[expression] ?? this.faceImage;
  }

  handleGameEvent(event) {
    if (event.type === "reset" || event.type === "mode") {
      this.particles.length = 0;
      if (this.blasts) this.blasts.length = 0;
      this.callouts.length = 0;
      this.trail.length = 0;
      this.lastTrailPoint = null;
      this.successPulse = 0;
      this.landing = null;
      if (event.resetAttempts || event.type === "mode") this.ghost = null;
    }

    if (event.type === "level") {
      this.ghost = null;
      this.landing = null;
      this.background = null;
      this.backgroundSource = null;
      this.load().catch(() => {});
    }

    if (event.type === "launch" || event.type === "what-if") {
      this.random = createRng(this.model.level.number * 7919 + this.model.attempts * 104729);
      this.trail.length = 0;
      this.lastTrailPoint = null;
      this.flightPath = [{ x: this.model.avatarPosition.x, y: this.model.avatarPosition.y }];
      this.landing = null;
      this.spawnDust(event.position?.x ?? this.model.avatarPosition.x, event.position?.y ?? this.model.avatarPosition.y, 10);
    }

    if (event.type === "impact") {
      this.hitAxis = Math.atan2(event.normal?.y ?? -1, event.normal?.x ?? 0);
      this.hitStrength = clamp(event.speed / 620, 0.3, 1);
      const intensity = clamp(event.speed / 620, 0.25, 1);
      this.shake = Math.max(this.shake, 1 + intensity * 5);
      // The goal used to flinch only past x=1010 — a stand-in for "near the
      // goal" that was never actually measured against one. Mission 1's own
      // alarm clock sits at x=890, so the object this was named after could
      // never trigger it; a hit on mission 5's toaster at x=1015 could trigger
      // it from 300 px away in y. Real distance to the real (possibly moving)
      // goal, scaled by how hard the hit was, replaces the guess — and now
      // reaches every mission, not just the first eight hand-drawn ones.
      const goalDistance = Math.hypot(event.x - this.model.goalCentre.x, event.y - this.model.goalCentre.y);
      const proximity = clamp(1 - goalDistance / GOAL_WOBBLE_RADIUS, 0, 1);
      this.goalWobble = Math.max(this.goalWobble, proximity * intensity * 1.6);
      // The solver reports the hero's centre; the hit happened a radius away,
      // on the surface. The floor and the water already report the surface.
      const onSurface = event.surface === "ground" || event.surface === "water";
      const normal = event.normal ?? null;
      const reach = onSurface || !normal ? 0 : this.model.avatarRadius;
      this.spawnImpact(event.x - (normal?.x ?? 0) * reach, event.y - (normal?.y ?? 0) * reach, 12 + Math.round(intensity * 16), normal);
      this.callouts.push({
        x: event.x,
        y: event.y - 24,
        text: event.surface === "water" ? "KACZKA!" : event.surface === "cushion" ? "PLOF!" : "BĘC!",
        age: 0,
        life: 0.72,
        angle: (this.random() - 0.5) * 0.18,
      });
    }

    if (event.type === "success") {
      this.shake = 7;
      this.goalWobble = 1.6;
      this.successPulse = 1;
      // The hero used to freeze wherever the collision happened, stuck to the
      // side of the phone or the ice cream like a sprite that lost its update.
      // Landing settles them onto the goal instead: centred, upright, and sunk
      // to the chest so the head and shoulders stay above the rim.
      const goal = this.model.goalCentre;
      // On a tower the target is brought down, not reached: the hero stays
      // where the collapse left them and the confetti goes up at the target.
      const tower = Boolean(this.model.level.towers);
      this.landing = tower ? null : { from: { ...event.position }, at: this.time, goal: { ...goal }, radius: this.model.goalRadius, puffed: false };
      this.spawnConfetti(tower ? goal.x : event.position.x, tower ? goal.y : event.position.y, 64);
      // Clear the landed head rather than a fixed offset from the goal: the hero
      // now sits on top of the target, and a photo head reaches much higher than
      // the drawn one, so a constant would print the tag across the player's face.
      const headroom = this.faceImage ? 150 : 88;
      const tagY = Math.max(58, goal.y - this.model.goalRadius * 0.15 - 8 - headroom);
      this.callouts.push({ x: goal.x, y: tagY, text: this.model.level.result.successTag, age: 0, life: 1.6, angle: -0.08 });
    }

    // A hero power: its name over the hero, and a burst that reads as that power.
    if (event.type === "power") {
      this.callouts.push({ x: event.x, y: event.y - 70, text: event.name, age: 0, life: 1.1, angle: -0.06 });
      if (event.kind === "blast") {
        (this.blasts ??= []).push({ x: event.x, y: event.y, age: 0 });
        this.shake = Math.max(this.shake, 8);
        this.spawnImpact(event.x, event.y, 26);
      } else if (event.kind === "ram") {
        this.shake = Math.max(this.shake, 4);
        this.spawnDust(event.x, event.y, 12);
      } else if (event.kind === "drop") {
        this.spawnDust(event.x, event.y, 10);
      } else {
        this.spawnDust(event.x, event.y, 16);
      }
    }
    if (event.type === "stomp") {
      (this.blasts ??= []).push({ x: event.x, y: event.y, age: 0, small: true });
      this.shake = Math.max(this.shake, 6);
      this.spawnImpact(event.x, event.y, 18);
    }
    if (event.type === "block-break") {
      this.spawnDebris(event);
      // Points from blocks breaking close together add up in one number
      // instead of stacking a column of them over the collapse.
      if (event.points) {
        const near = this.callouts.find((c) => c.points && c.age < 0.5 && Math.hypot(c.x - event.x, c.y - event.y + 18) < 160);
        if (near) { near.value += event.points; near.text = `+${near.value}`; near.age = Math.min(near.age, 0.1); }
        else this.callouts.push({ x: event.x, y: event.y - 18, text: `+${event.points}`, value: event.points, points: true, age: 0, life: 0.9, angle: 0 });
      }
    }
    if (event.type === "target-down" && event.points) {
      this.shake = Math.max(this.shake, 4);
      this.spawnConfetti(event.x, event.y, 26);
      this.callouts.push({ x: event.x, y: event.y - 46, text: `BUDZIK! +${event.points}`, age: 0, life: 1.3, angle: -0.05 });
    }

    // The fort survived a shot: the shot that missed stays on screen as the
    // dashed line to beat, and the next hero hops into the sling.
    if (event.type === "next-shot") {
      this.ghost = this.flightPath.length > 2 ? { path: this.flightPath.slice(), end: { ...event.position }, won: false } : this.ghost;
      this.trail.length = 0;
      this.lastTrailPoint = null;
      this.landing = null;
      this.spawnDust(event.position.x, event.position.y, 8);
      this.spawnDust(this.model.anchor.x, this.model.anchor.y + 30, 8);
      this.callouts.push({ x: this.model.anchor.x, y: this.model.anchor.y - 92, text: `STRZAŁ ${event.shot}/${event.of}`, age: 0, life: 1.3, angle: -0.06 });
    }

    if (event.type === "success" || event.type === "failure") {
      this.ghost = this.flightPath.length > 2
        ? { path: this.flightPath.slice(), end: { ...this.model.avatarPosition }, won: event.type === "success" }
        : null;
    }
    if (event.type === "failure") {
      this.callouts.push({
        x: event.position.x,
        y: event.position.y - 52,
        text: this.model.level.result.failureTag,
        failure: true,
        age: 0,
        life: 1.05,
        angle: 0.07,
      });
    }
    if (["interaction", "air-move", "dive-move", "collect"].includes(event.type)) {
      const words = { break: "NIE RZUCAĆ… UPS!", portal: "WIROWANIE!", steam: "PODMUCH!", current: "Z PRĄDEM!", bubble: "BUL-BUL!", gravity: "CIĄGNIE!", switch: "SEZAM!", cushion: "PEŁNA KULTURA.", water: "KWAK?" };
      const moveText = { "air-move": "FIK!", "dive-move": "KAMIEŃ!", collect: "STYL +1!" };
      this.spawnImpact(event.x, event.y, event.type === "collect" ? 14 : 9);
      this.callouts.push({ x: event.x, y: event.y - 50, text: moveText[event.type] ?? words[event.kind], age: 0, life: .85, angle: -.05 });
      if (event.kind === "portal") { this.trail.length = 0; this.lastTrailPoint = null; }
    }
    // The drop reads as weight, so it gets a shake the upward FIK does not.
    if (event.type === "dive-move") {
      this.shake = Math.max(this.shake, 9);
      this.trail.length = 0;
      this.lastTrailPoint = null;
    }
    this.trimEffects();
  }

  // A cheer the game itself does not know about: streaks live in the shell.
  cheer(text) {
    this.callouts.push({ x: WORLD.width / 2, y: 132, text, age: 0, life: 1.9, angle: -0.04 });
    this.trimEffects();
  }

  trimEffects() {
    if (this.particles.length > 140) this.particles.splice(0, this.particles.length - 140);
    if (this.callouts.length > 4) this.callouts.splice(0, this.callouts.length - 4);
  }

  update(deltaSeconds) {
    const dt = Math.min(deltaSeconds, .1);
    this.time += dt;
    // A puff at the rim on touchdown. Without it the hero drops in silently and
    // the landing has no point of contact.
    if (this.landing && !this.landing.puffed && this.time - this.landing.at >= LANDING_SECONDS * 0.82) {
      this.landing.puffed = true;
      this.spawnLandingPuff(this.landing.goal.x, this.landing.goal.y - this.landing.radius * 0.15, 10);
    }
    this.fanAngle += dt * (this.model.modifier === Modifier.STRONGER_FAN ? 15 : 7.5);
    this.shake = Math.max(0, this.shake - dt * 42);
    const leaning = this.model.phase === GamePhase.READY ? 1 : 0;
    this.restEase += (leaning - this.restEase) * Math.min(1, dt * 16);
    this.goalWobble = Math.max(0, this.goalWobble - dt * 3.1);
    this.successPulse = Math.max(0, this.successPulse - dt * 0.7);

    if (this.model.phase === GamePhase.FLYING) {
      const point = this.model.avatarPosition;
      if (!this.lastTrailPoint || Math.hypot(point.x - this.lastTrailPoint.x, point.y - this.lastTrailPoint.y) > 14) {
        this.trail.push({ x: point.x, y: point.y, age: 0 });
        this.lastTrailPoint = { x: point.x, y: point.y };
        if (this.flightPath.length < 400) this.flightPath.push({ x: point.x, y: point.y });
      }
    }

    for (const point of this.trail) point.age += dt;
    this.trail = this.trail.filter((point) => point.age < 0.75);

    for (const particle of this.particles) stepParticle(particle, dt, this.model.groundY);
    // Some tests drive a bare renderer prototype; the ring list may not exist.
    if (this.blasts?.length) {
      for (const blast of this.blasts) blast.age += dt;
      if (this.blasts[0].age > 0.6) this.blasts.shift();
    }
    this.particles = this.particles.filter((particle) => particle.age < particle.life);

    for (const callout of this.callouts) callout.age += dt;
    this.callouts = this.callouts.filter((callout) => callout.age < callout.life);
  }

  render() {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.drawViewportBackdrop(ctx);
    // Everything below draws in world units; the scale turns them into the
    // screen's own pixels.
    // One scale per axis, the same two the pointer maps through
    // (clientPointToWorld), so what you touch is exactly what you see.
    ctx.setTransform(this.canvas.width / this.viewport.width, 0, 0, this.canvas.height / this.viewport.height, 0, 0);
    ctx.save();
    ctx.translate(this.viewport.offsetX, this.viewport.offsetY);

    // Under a shaken board the still one shows at the edge, not a bare strip.
    if (this.shake > 0) {
      this.drawBackground(ctx);
      const x = (this.random() - 0.5) * this.shake;
      const y = (this.random() - 0.5) * this.shake * 0.72;
      ctx.translate(x, y);
    }

    this.drawBackground(ctx);
    // The ambient layer sits above the scene wash and below everything the
    // player can touch, so the board breathes without a mote ever reading as
    // a prop. The span is mutated in place: a frame must not allocate.
    this.sceneSpan.left = -this.viewport.offsetX;
    this.sceneSpan.width = WORLD.width + this.viewport.offsetX * 2;
    drawSceneLife(ctx, this.model.level.scene, this.time, this.sceneSpan);
    drawObjective(ctx, this.model, this.time);
    this.drawModifierAtmosphere(ctx);
    this.drawGhostPath(ctx);
    this.drawSpeedTrail(ctx);
    this.drawShotQueue(ctx);
    this.drawSlingBack(ctx);
    this.drawTrajectory(ctx);
    this.drawPhysicalObjects(ctx);
    drawWorldCompanion(ctx, this.model, this.time);
    this.drawAvatarShadow(ctx);
    this.drawClones(ctx);
    this.drawAvatar(ctx);
    this.drawSlingFront(ctx);
    this.drawBlasts(ctx);
    this.drawOffscreenMarker(ctx);
    this.drawParticles(ctx);
    this.drawCallouts(ctx);
    this.drawWorldHints(ctx);
    this.drawVignette(ctx);
    ctx.restore();
  }

  // Nothing is composited into the margin any more: the scenes paint their own
  // sky, sea and ground across everything visible. This only clears the canvas
  // to a plausible colour so a half-painted first frame never flashes white.
  drawViewportBackdrop(ctx) {
    const gradient = ctx.createLinearGradient(0, 0, this.canvas.width, this.canvas.height);
    gradient.addColorStop(0, "#302451");
    gradient.addColorStop(0.5, "#655185");
    gradient.addColorStop(1, "#704565");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }

  // A painted backdrop is an SVG drawn at the world rectangle. The procedural
  // scenes bleed into whatever the screen reveals; this one stopped dead at
  // x=1280, so a wide window put two hard vertical seams on screen with the
  // clear colour beyond them — and a portrait phone got the same seams top and
  // bottom. The edges are stretched outward into the margin instead, which
  // continues a wall, a floor or a sky without inventing anything.
  drawBackdropImage(ctx) {
    const image = this.background;
    ctx.drawImage(image, 0, 0, WORLD.width, WORLD.height);
    const left = Math.ceil(this.viewport.offsetX);
    const top = Math.ceil(this.viewport.bleedY);
    if (left <= 0 && top <= 0) return;
    const width = image.naturalWidth || image.width || WORLD.width;
    const height = image.naturalHeight || image.height || WORLD.height;
    // One pixel of source would shimmer as the image scales, so a thin slice
    // is taken and stretched.
    const sliceX = Math.max(1, Math.round(width * 0.004));
    const sliceY = Math.max(1, Math.round(height * 0.004));
    if (left > 0) {
      ctx.drawImage(image, 0, 0, sliceX, height, -left, 0, left, WORLD.height);
      ctx.drawImage(image, width - sliceX, 0, sliceX, height, WORLD.width, 0, left, WORLD.height);
    }
    if (top > 0) {
      ctx.drawImage(image, 0, 0, width, sliceY, 0, -top, WORLD.width, top);
      ctx.drawImage(image, 0, height - sliceY, width, sliceY, 0, WORLD.height, WORLD.width, top);
    }
    // The four corners belong to neither band, so they are clamped from the
    // image's own corners. Without them a wide portrait screen shows four
    // rectangles of clear colour.
    if (left > 0 && top > 0) {
      for (const [sx, sy, dx, dy] of [
        [0, 0, -left, -top],
        [width - sliceX, 0, WORLD.width, -top],
        [0, height - sliceY, -left, WORLD.height],
        [width - sliceX, height - sliceY, WORLD.width, WORLD.height],
      ]) ctx.drawImage(image, sx, sy, sliceX, sliceY, dx, dy, left, top);
    }
  }

  // Nothing in a backdrop moves, so it is painted once per board and size and
  // then copied. That pays for gradients and shaded shapes a phone could not
  // afford sixty times a second.
  drawBackground(ctx) {
    const { width, height } = this.canvas, view = this.viewport;
    const key = [this.model.level.id, width, height, view.width, view.height, view.offsetX, view.offsetY, this.background ? this.backgroundSource : ""].join("|");
    if (this.backdropKey !== key) {
      this.backdropKey = key;
      if (!this.backdrop || this.backdrop.width !== width || this.backdrop.height !== height) this.backdrop = this.createSurface?.(width, height) ?? null;
      const paint = this.backdrop?.getContext("2d");
      if (paint) {
        paint.setTransform(width / view.width, 0, 0, height / view.height, 0, 0);
        paint.translate(view.offsetX, view.offsetY);
        this.paintBackdrop(paint);
      } else this.backdrop = null;
    }
    if (this.backdrop) ctx.drawImage(this.backdrop, -view.offsetX, -view.offsetY, view.width, view.height);
    else this.paintBackdrop(ctx);
  }

  paintBackdrop(ctx) {
    ctx.save();
    if (this.background) {
      this.drawBackdropImage(ctx);
    } else {
      this.drawProceduralScene(ctx);
    }

    const visual = this.model.level.visual;
    // The washes used to stop at the world edge, which put a tint step exactly
    // where the margin began — the same seam the backdrop copy was making.
    const ox = this.viewport.bleedX, oy = this.viewport.bleedY;
    if (visual?.wash) {
      ctx.fillStyle = visual.wash;
      ctx.fillRect(-ox, -oy, WORLD.width + ox * 2, WORLD.height + oy * 2);
    }
    if (visual?.gag) this.drawSceneGag(ctx, visual.gag, visual.accent, visual.gagX, visual.gagY);
    ctx.restore();
  }

  drawProceduralScene(ctx) {
    // Tell the scene how much screen it actually has. It paints its sky, sea and
    // ground across all of it, so there is no second copy in the margin and no
    // seam where the scale would break.
    setSceneBleed(this.viewport.bleedX, this.viewport.bleedX, this.viewport.bleedY, this.viewport.bleedY);
    if (drawCampaignScene(ctx, this.model.level)) return;
    const scenes = {
      laundry: () => this.drawLaundryScene(ctx),
      "living-room": () => this.drawLivingRoomScene(ctx),
      kitchen: () => this.drawKitchenScene(ctx),
      garden: () => this.drawGardenScene(ctx),
      park: () => this.drawParkScene(ctx),
      lake: () => this.drawLakeScene(ctx),
    };
    ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
    (scenes[this.model.level.scene] ?? scenes.laundry)();
    finishScene(ctx, this.sceneView(), this.model.level.scene);
    ctx.restore();
  }

  // What the painters call `view`: the part of the world on screen.
  sceneView() {
    const { bleedX, bleedY } = this.viewport;
    return { x: -bleedX, w: WORLD.width + bleedX * 2, top: -bleedY, bottom: WORLD.height + bleedY };
  }

  // Same rule as the campaign scenes: a band of scenery spans everything the
  // player can see, not the authored 1280 wide box.
  sceneBand(ctx, y, height, fill) {
    const ox = this.viewport.offsetX;
    ctx.fillStyle = fill;
    ctx.fillRect(-ox, y, WORLD.width + ox * 2, height);
  }

  // Home scenes share one language with the campaign: light from the window,
  // thin tinted edges, and a right side that steps back, because that is where
  // goals sit (x 1000-1200, y 300-465). A fort's board drops solid furniture,
  // which would read as one more of its blocks.
  drawLaundryScene(ctx) {
    const view = this.sceneView(), fort = Boolean(this.model.level.towers);
    room(ctx, view, { wall: ["#c5f1e6", "#93d8cd", "#6fbdb8"], floor: ["#e2c9a4", "#8c6a86"], pattern: "tiles", light: 690 });
    windowFrame(ctx, 64, 176, 176, 158, "#7ccbf0", "#fdf0cf");
    for (const [x, tint] of fort ? [] : [[330, "#f4ecdf"], [502, "#a99be0"]]) {
      softShadow(ctx, x + 76, 516, 98, 12);
      slab(ctx, x, 262, 154, 250, tint, 18); slab(ctx, x + 12, 274, 130, 40, "rgba(255, 255, 255, .5)", 9, 1.5);
      ball(ctx, x + 34, 294, 8, "#e8788c", 1.5); slab(ctx, x + 66, 286, 62, 16, "#4b5d86", 5, 1.5);
      ball(ctx, x + 77, 404, 60, "#d5dbe8"); ball(ctx, x + 77, 404, 46, "#33456f");
      ctx.save(); ctx.beginPath(); ctx.arc(x + 77, 404, 43, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = linear(ctx, 0, 392, 0, 450, [[0, "#8fe3ea"], [1, "#3f93bf"]]); ctx.beginPath(); ctx.moveTo(x + 30, 412); ctx.quadraticCurveTo(x + 56, 394, x + 78, 408); ctx.quadraticCurveTo(x + 102, 422, x + 124, 404); ctx.lineTo(x + 124, 452); ctx.lineTo(x + 30, 452); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "rgba(255, 255, 255, .85)"; for (const [dx, dy, r] of [[56, 403, 8], [70, 399, 6], [92, 411, 8], [106, 407, 5]]) { ctx.beginPath(); ctx.arc(x + dx, dy, r, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
      ctx.strokeStyle = "rgba(255, 255, 255, .6)"; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(x + 77, 404, 36, 3.5, 4.5); ctx.stroke();
    }
    // Sznurek biegnie przez cały pokój, nie do połowy.
    ctx.strokeStyle = "rgba(60, 44, 88, .5)"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(view.x, 96); ctx.lineTo(65, 112); ctx.quadraticCurveTo(420, 176, 780, 118); ctx.quadraticCurveTo(1060, 82, 1235, 120); ctx.lineTo(view.x + view.w, 104); ctx.stroke();
    for (const [x, y, tint, kind] of [[290, 144, "#ef9aa2", "shirt"], [430, 151, "#f5d58a", "towel"], [560, 148, "#a99be0", "shirt"], [700, 134, "#fff3df", "towel"], [850, 116, "#8fd3cf", "shirt"]]) {
      if (kind === "shirt") shape(ctx, [[x - 24, y], [x + 24, y], [x + 46, y + 22], [x + 32, y + 38], [x + 24, y + 30], [x + 24, y + 78], [x - 24, y + 78], [x - 24, y + 30], [x - 32, y + 38], [x - 46, y + 22]], tint, 2);
      else { slab(ctx, x - 28, y, 56, 74, tint, 4, 2); ctx.fillStyle = "rgba(255, 255, 255, .5)"; ctx.fillRect(x - 28, y + 54, 56, 6); }
      for (const dx of [-17, 17]) slab(ctx, x + dx - 3, y - 8, 6, 15, "#d9a868", 2, 1);
    }
    this.drawLaundryCorner(ctx);
  }

  // Prawa strona pralni. Cztery scenerie domowe kończyły się w połowie kadru —
  // na ekranie czyta się to jako „wszystko ściśnięte po lewej", niezależnie
  // od tego, jak rozstawione są przeszkody.
  drawLaundryCorner(ctx) {
    shelf(ctx, 985, 238, 245, [["jar", 42, 52, "#f0cf86"], ["jar", 42, 66, "#8fd0c8"], ["jar", 42, 44, "#eba394"], ["jar", 42, 58, "#b3a5dd"]]);
    if (this.model.level.towers) return;
    softShadow(ctx, 1130, 514, 112, 11);
    for (const [x, y, tint] of [[1082, 414, "#e5a79c"], [1130, 406, "#9acfc8"], [1176, 416, "#ecd196"]]) ball(ctx, x, y, 24, tint, 2);
    shape(ctx, [[1040, 420], [1220, 420], [1204, 512], [1056, 512]], "#d8c0a0");
    ctx.strokeStyle = "rgba(90, 58, 70, .28)"; ctx.lineWidth = 3;
    for (let x = 1064; x < 1204; x += 22) { ctx.beginPath(); ctx.moveTo(x, 428); ctx.lineTo(x + (1130 - x) * 0.1, 506); ctx.stroke(); }
  }

  drawLivingRoomScene(ctx) {
    const view = this.sceneView(), fort = Boolean(this.model.level.towers);
    room(ctx, view, { wall: ["#d9cdf6", "#b7a3de", "#9682c4"], floor: ["#dcae7c", "#7d5670"], pattern: "stripes", light: 800 });
    windowFrame(ctx, 78, 118, 206, 214, "#83c9f2", "#ffe9c4");
    curtain(ctx, 30, 92, 62, 296, "#e58f9c", 1); curtain(ctx, 270, 92, 62, 296, "#e58f9c", -1);
    slab(ctx, 16, 84, 332, 11, "#a87f6a", 5, 1.5);
    picture(ctx, 474, 128, 176, 116, "#d9ae72", (x, y, w, h) => {
      ctx.fillStyle = linear(ctx, 0, y, 0, y + h, [[0, "#f6b48e"], [1, "#fbe6c0"]]); ctx.fillRect(x, y, w, h);
      ball(ctx, x + w * 0.7, y + h * 0.42, 15, "#fff1cc", 0);
      shape(ctx, [[x, y + h], [x + w * 0.32, y + h * 0.34], [x + w * 0.66, y + h]], "#7d6fae", 0); shape(ctx, [[x + w * 0.38, y + h], [x + w * 0.72, y + h * 0.5], [x + w, y + h]], "#5f86a8", 0);
    });
    if (!fort) {
      softShadow(ctx, 570, 520, 250, 17, 0.36);
      slab(ctx, 372, 300, 396, 176, "#7a68bd", 36); slab(ctx, 400, 324, 164, 116, "#8f7dd2", 24, 2); slab(ctx, 576, 324, 164, 116, "#8f7dd2", 24, 2);
      slab(ctx, 392, 420, 356, 60, "#9a89da", 18, 2); slab(ctx, 352, 372, 58, 126, "#6b5aae", 24); slab(ctx, 730, 372, 58, 126, "#6b5aae", 24);
      for (const x of [376, 744]) slab(ctx, x, 494, 20, 22, "#8a5d4e", 4, 1.5);
      ctx.save(); ctx.translate(446, 396); ctx.rotate(-0.2); slab(ctx, -34, -30, 68, 58, "#f0b46e", 13, 2); ctx.restore();
      ctx.save(); ctx.translate(692, 398); ctx.rotate(0.24); slab(ctx, -32, -28, 64, 56, "#e58f9c", 13, 2); ctx.restore();
    }
    // Dywan leży na podłodze, więc jest elipsą, nie prostokątem.
    for (const [rx, tint] of [[330, "rgba(232, 128, 142, .5)"], [270, "rgba(255, 236, 206, .38)"], [214, "rgba(232, 128, 142, .42)"]]) { ctx.fillStyle = tint; ctx.beginPath(); ctx.ellipse(640, 556, rx, rx * 0.085, 0, 0, Math.PI * 2); ctx.fill(); }
    this.drawLivingRoomCorner(ctx);
  }

  // Prawa strona salonu. Pierwsza wersja postawiła tu regał pełny jasnych
  // książek — i cel misji 2 i 4 wylądował dokładnie na nim. Głębia zamiast
  // konkurencji: półka wisi nad pasem celów, lampa i roślina po bokach.
  drawLivingRoomCorner(ctx) {
    shelf(ctx, 950, 212, 226, [["book", 19, 56, "#cf8a94"], ["book", 15, 48, "#d9b67c"], ["book", 21, 61, "#8f9fd0"], ["book", 16, 52, "#8dbcae"], ["jar", 34, 38, "#e0c4a4"], ["book", 20, 58, "#b38bc0"], ["book", 15, 46, "#d99a7c"]]);
    lamp(ctx, 1228, 286, 516, "#ecd0a0");
    if (!this.model.level.towers) plant(ctx, 880, 520, 0.86);
  }

  drawKitchenScene(ctx) {
    const view = this.sceneView(), fort = Boolean(this.model.level.towers);
    room(ctx, view, { wall: ["#ffedcd", "#fbd2aa", "#eeb091"], floor: ["#e6cfae", "#856078"], pattern: "tiles", light: 730 });
    windowFrame(ctx, 66, 146, 196, 180, "#86d0f0", "#fff0cf");
    curtain(ctx, 44, 122, 74, 104, "#ef9f86", 1); curtain(ctx, 210, 122, 74, 104, "#ef9f86", -1);
    // Okap i garnki wiszą nad blatem.
    stroke(ctx, [[330, 134], [482, 134]], "#a87a68", 6);
    for (const [x, r, tint] of [[356, 21, "#d98a72"], [406, 25, "#8d9cc0"], [458, 19, "#d9b070"]]) { stroke(ctx, [[x, 136], [x, 162]], "#8a6a74", 4); ball(ctx, x, 162 + r, r, tint, 2); ctx.fillStyle = "rgba(255, 255, 255, .35)"; ctx.beginPath(); ctx.arc(x - r * 0.35, 162 + r * 0.7, r * 0.24, 0, Math.PI * 2); ctx.fill(); }
    if (!fort) {
      softShadow(ctx, 690, 518, 420, 14);
      for (const [index, x] of [312, 500, 688, 876].entries()) {
        slab(ctx, x, 338, 184, 172, index === 1 ? "#dfe5ee" : "#8f7fc9", 7);
        if (index === 1) {
          slab(ctx, x + 18, 384, 148, 100, "#3d3f66", 10); glow(ctx, x + 92, 446, 70, "255, 170, 96", 0.6); ctx.strokeStyle = "rgba(255, 255, 255, .3)"; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x + 42, 460); ctx.lineTo(x + 84, 402); ctx.stroke();
          for (let i = 0; i < 4; i += 1) ball(ctx, x + 40 + i * 35, 362, 8, "#e8788c", 1.5);
        } else { slab(ctx, x + 15, 354, 154, 140, "#9f90d6", 8, 1.5); slab(ctx, x + 70, 366, 44, 9, "#f0cf86", 4, 1.5); }
      }
      slab(ctx, 298, 320, 776, 22, "#f4e2c8", 6);
      // Garnek na kuchence, deska i cytryny: ktoś tu gotował.
      slab(ctx, 548, 276, 88, 44, "#d96f78", 10); slab(ctx, 540, 268, 104, 11, "#e89a98", 5, 1.5); ball(ctx, 592, 264, 6, "#f0cf86", 1.5);
      slab(ctx, 716, 262, 62, 58, "#c99a72", 8, 2); for (const [x, y] of [[806, 308], [826, 308], [816, 294]]) ball(ctx, x, y, 11, "#f0d070", 1.5);
    }
    this.drawKitchenCorner(ctx);
  }

  // Koniec kuchni: lodówka i półka ze słoikami. Pierwsza wersja postawiła je w
  // pełnym kontraście i cel misji 5 wylądował na drzwiach lodówki. Prawa
  // strona cofa się kolorem, żeby cel zawsze czytał się na wierzchu.
  drawKitchenCorner(ctx) {
    shelf(ctx, 560, 196, 176, [["jar", 32, 44, "#e8a08c"], ["jar", 32, 52, "#93cfc4"], ["jar", 32, 38, "#ecd08c"], ["jar", 32, 48, "#b3a2d8"]]);
    if (this.model.level.towers) return;
    softShadow(ctx, 1202, 516, 84, 11);
    slab(ctx, 1138, 222, 128, 290, "#dfd9e2", 16); slab(ctx, 1146, 230, 112, 92, "#e9e4ea", 11, 1.5); slab(ctx, 1146, 330, 112, 172, "#e9e4ea", 11, 1.5);
    slab(ctx, 1240, 262, 9, 42, "#a99fbc", 4, 1.5); slab(ctx, 1240, 346, 9, 56, "#a99fbc", 4, 1.5);
  }

  drawOutdoorBase(ctx, { skyStops, sunAt, spots, far, near, lawn }) {
    const view = this.sceneView();
    sky(ctx, view, skyStops, 470);
    sun(ctx, sunAt[0], sunAt[1], 40, sunAt[2]);
    clouds(ctx, view, spots, "#ffffff", "#cfe0ee");
    hills(ctx, view, 418, 74, 190, 0.6, far[0], far[1]);
    hills(ctx, view, 462, 62, 128, 2.4, near[0], near[1]);
    ctx.fillStyle = linear(ctx, 0, 462, 0, 640, [[0, lawn[0]], [0.62, lawn[1]], [1, lawn[2]]]);
    ctx.beginPath(); ctx.moveTo(view.x, view.bottom); ctx.lineTo(view.x, 486); ctx.lineTo(0, 486); ctx.quadraticCurveTo(320, 456, 640, 484); ctx.quadraticCurveTo(960, 510, 1280, 478); ctx.lineTo(view.x + view.w, 478); ctx.lineTo(view.x + view.w, view.bottom); ctx.closePath(); ctx.fill();
  }

  drawGardenScene(ctx) {
    const view = this.sceneView(), fort = Boolean(this.model.level.towers);
    this.drawOutdoorBase(ctx, { skyStops: [[0, "#5cc2ea"], [0.6, "#b2e6ec"], [1, "#f6f6d8"]], sunAt: [1130, 104, "255, 240, 176"], spots: [[215, 138, 0.95], [585, 92, 0.72], [905, 164, 0.6]], far: ["#a9dcc6", "#8ccfae"], near: ["#7fcb9c", "#5cb584"], lawn: ["#86cf7c", "#4fa673", "#2f7d67"] });
    tree(ctx, 105, 520, 1.12, "#5fb77c", "#3c8f6c", "#a6df8f"); tree(ctx, 268, 500, 0.82, "#e89aa8", "#bf6f8e", "#ffd0cf");
    if (!fort) {
      // Szklarnia zamiast ceglanego bloku: światło przez nią przechodzi.
      softShadow(ctx, 590, 540, 270, 17);
      ctx.fillStyle = "rgba(226, 250, 246, .55)"; ctx.fillRect(366, 356, 448, 182);
      for (const [x, tint] of [[420, "#4fa673"], [508, "#e8909c"], [596, "#5fb77c"], [684, "#ecc06c"], [764, "#4fa673"]]) bush(ctx, x, 522, 0.95, tint, "#b5e59a");
      slab(ctx, 360, 500, 460, 40, "#c98a72", 5);
      ctx.strokeStyle = "#f4ead6"; ctx.lineWidth = 7; for (let x = 366; x <= 814; x += 89.6) { ctx.beginPath(); ctx.moveTo(x, 356); ctx.lineTo(x, 502); ctx.stroke(); } ctx.beginPath(); ctx.moveTo(366, 428); ctx.lineTo(814, 428); ctx.stroke();
      ctx.fillStyle = "rgba(236, 252, 250, .72)"; ctx.beginPath(); ctx.moveTo(344, 356); ctx.lineTo(436, 286); ctx.lineTo(744, 286); ctx.lineTo(836, 356); ctx.closePath(); ctx.fill(); ctx.stroke();
      stroke(ctx, [[540, 288], [522, 354]], "#f4ead6", 5); stroke(ctx, [[640, 288], [658, 354]], "#f4ead6", 5);
      ctx.fillStyle = "rgba(255, 255, 255, .3)"; for (const x of [392, 572]) { ctx.beginPath(); ctx.moveTo(x, 498); ctx.lineTo(x + 62, 360); ctx.lineTo(x + 92, 360); ctx.lineTo(x + 30, 498); ctx.closePath(); ctx.fill(); }
    }
    this.drawGardenCorner(ctx);
    strip(ctx, view, 566, view.bottom, [[0, "rgba(47, 125, 103, 0)"], [0.3, "rgba(47, 125, 103, .8)"], [1, "rgba(30, 88, 84, .9)"]]);
    grass(ctx, view, 574, "rgba(150, 220, 140, .5)");
    for (const [x, y, tint] of [[60, 562, "#ffd0d6"], [118, 574, "#fff0b4"], [338, 566, "#ffd0d6"], [872, 566, "#fff0b4"], [960, 576, "#d9ccff"], [1236, 564, "#ffd0d6"]]) { for (let i = 0; i < 5; i += 1) { ctx.fillStyle = tint; ctx.beginPath(); ctx.arc(x + Math.cos(i * 1.257) * 5, y + Math.sin(i * 1.257) * 5, 4, 0, Math.PI * 2); ctx.fill(); } ctx.fillStyle = "#e8b04e"; ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill(); }
  }

  // Koniec ogrodu: drzewo i płot. Krasnal-cel stoi nisko przy x=1080, więc płot
  // jest niski i stoi za nim, a korona drzewa wysoko nad pasem rozgrywki.
  drawGardenCorner(ctx) {
    tree(ctx, 1206, 500, 1.18, "#62b684", "#438f72", "#a9dd98");
    if (this.model.level.towers) return;
    for (let x = 960; x < 1290; x += 34) shape(ctx, [[x, 462], [x + 11, 450], [x + 22, 462], [x + 22, 516], [x, 516]], "#eadfca", 1.5);
    slab(ctx, 954, 474, 340, 9, "#eadfca", 3, 1.5); slab(ctx, 954, 496, 340, 9, "#eadfca", 3, 1.5);
  }

  drawParkScene(ctx) {
    const view = this.sceneView(), fort = Boolean(this.model.level.towers);
    this.drawOutdoorBase(ctx, { skyStops: [[0, "#5fb4e6"], [0.55, "#bfe0ea"], [1, "#fde3c4"]], sunAt: [610, 116, "255, 232, 176"], spots: [[250, 108, 0.8], [840, 96, 0.95], [1180, 168, 0.6]], far: ["#b4d6cf", "#98c9b0"], near: ["#8cc99a", "#66b283"], lawn: ["#92cd78", "#57a66c", "#33795f"] });
    // Miasto za drzewami, prawie w kolorze nieba.
    ctx.fillStyle = "rgba(140, 168, 200, .42)"; for (let i = Math.floor(view.x / 58); i * 58 < view.x + view.w; i += 1) { const h = 46 + (i * i * 19 & 63); ctx.fillRect(i * 58, 414 - h, 46, h + 20); }
    hills(ctx, view, 456, 42, 104, 1.1, "#8cc99a", "#66b283");
    tree(ctx, 118, 516, 1.2, "#59b084", "#38886c", "#a2dc92"); tree(ctx, 372, 498, 0.86, "#8cc36a", "#5f9a5c", "#cfe794"); tree(ctx, 842, 500, 0.9, "#59b084", "#38886c", "#a2dc92"); tree(ctx, 1110, 508, 1.14, "#8cbf74", "#649c66", "#cbe49c");
    ctx.fillStyle = linear(ctx, 0, 490, 0, 640, [[0, "#ecd7a8"], [1, "#c69f78"]]); ctx.beginPath(); ctx.moveTo(652, 490); ctx.quadraticCurveTo(560, 520, 330, view.bottom); ctx.lineTo(1010, view.bottom); ctx.quadraticCurveTo(790, 530, 676, 490); ctx.closePath(); ctx.fill();
    // A solid-looking bench behind a fort reads as one of its blocks.
    if (!fort) {
      softShadow(ctx, 962, 534, 118, 9);
      for (const x of [884, 1026]) stroke(ctx, [[x, 532], [x, 446]], "#6d5a76", 7);
      for (const y of [446, 464, 494]) slab(ctx, 866, y, 180, 13, "#c08a68", 5, 2);
    }
    stroke(ctx, [[494, 520], [494, 330]], "#665a7c", 6); glow(ctx, 494, 318, 60, "255, 236, 176", 0.5); slab(ctx, 482, 300, 24, 32, "#ffeec0", 7, 2); shape(ctx, [[476, 302], [494, 286], [512, 302]], "#665a7c", 1.5);
    strip(ctx, view, 572, view.bottom, [[0, "rgba(51, 121, 95, 0)"], [0.4, "rgba(44, 106, 88, .6)"], [1, "rgba(32, 82, 78, .85)"]]);
    grass(ctx, view, 576, "rgba(170, 224, 140, .42)");
  }

  drawLakeScene(ctx) {
    const view = this.sceneView();
    this.drawOutdoorBase(ctx, { skyStops: [[0, "#48b2e2"], [0.58, "#a9e0ec"], [1, "#fbf2d2"]], sunAt: [980, 112, "255, 240, 180"], spots: [[190, 116, 0.9], [610, 150, 0.66], [1190, 120, 0.8]], far: ["#a4d2dc", "#8bc7c4"], near: ["#82c7a4", "#5cb08c"], lawn: ["#86cb86", "#4fa67a", "#2f7d67"] });
    for (const [x, size] of [[560, 0.5], [610, 0.62], [1080, 0.56], [1146, 0.7], [1236, 0.6]]) tree(ctx, x, 494, size, "#5cab84", "#3f8a70", "#96cf98");
    water(ctx, view, 500, view.bottom, "#79d0dc", "#2a7f9f", "255, 255, 245", 980);
    // Brzeg i pomost stoją po stronie procy.
    ctx.fillStyle = linear(ctx, 0, 484, 0, 640, [[0, "#86cb86"], [1, "#3b8a70"]]); ctx.beginPath(); ctx.moveTo(view.x, 486); ctx.lineTo(300, 484); ctx.quadraticCurveTo(420, 492, 470, 514); ctx.lineTo(view.x, 540); ctx.closePath(); ctx.fill();
    const pier = { ...view, w: 515 - view.x };
    for (const x of [70, 230, 390, 492]) slab(ctx, x, 560, 18, view.bottom - 556, "#7d5a60", 4, 2);
    ctx.save(); ctx.beginPath(); ctx.rect(view.x, 510, 515 - view.x, 78); ctx.clip(); planks(ctx, pier, 510, 588, "#d9ae80", "#a4745f"); ctx.restore();
    slab(ctx, view.x, 580, 519 - view.x, 13, "#8d6257", 3, 2);
    this.drawLakeCorner(ctx);
  }

  // Koniec jeziora: przywiązana łódka i trzciny. Łódka stoi w pustym środku
  // jeziora, nie przy prawej krawędzi: tam siada kaczka-cel.
  drawLakeCorner(ctx) {
    if (!this.model.level.towers) {
      // Lifted clear of the pond the hero skips across.
      ctx.save(); ctx.translate(0, -30);
      ctx.fillStyle = "rgba(24, 60, 92, .3)"; ctx.beginPath(); ctx.ellipse(746, 543, 112, 9, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(638, 494); ctx.quadraticCurveTo(746, 512, 854, 490); ctx.quadraticCurveTo(836, 540, 796, 544); ctx.lineTo(692, 544); ctx.quadraticCurveTo(652, 538, 638, 494); ctx.closePath();
      ctx.fillStyle = "#c98f6c"; ctx.fill(); volume(ctx, 490, 54); ctx.strokeStyle = EDGE; ctx.lineWidth = 2.5; ctx.stroke();
      stroke(ctx, [[654, 512], [746, 524], [840, 509]], "rgba(255, 240, 210, .6)", 5); stroke(ctx, [[790, 512], [892, 466]], "#a87a60", 6);
      ctx.restore();
    }
    for (const [x, h] of [[1192, 74], [1212, 98], [1232, 66], [1252, 90], [534, 58], [548, 78]]) {
      ctx.strokeStyle = "#4b9a78"; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x, 540); ctx.quadraticCurveTo(x + 9, 540 - h / 2, x + 4, 540 - h); ctx.stroke();
      slab(ctx, x, 540 - h - 20, 9, 24, "#96664f", 4, 1.5);
    }
  }

  drawSceneGag(ctx, text, accent = PALETTE.gold, x = 914, y = 90) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.035);
    roundedRect(ctx, -126, -18, 252, 36, 15);
    ctx.fillStyle = "rgba(27, 20, 45, 0.78)";
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = PALETTE.cream;
    ctx.font = "900 12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 0, 1, 228);
    ctx.restore();
  }

  drawModifierAtmosphere(ctx) {
    const modifier = this.model.modifier;
    if (modifier === Modifier.NONE) return;

    ctx.save();
    if (modifier === Modifier.LOW_GRAVITY) {
      const gradient = ctx.createLinearGradient(0, 0, 0, WORLD.height);
      gradient.addColorStop(0, "rgba(75, 89, 222, 0.28)");
      gradient.addColorStop(1, "rgba(105, 245, 225, 0.05)");
      ctx.fillStyle = gradient;
      ctx.fillRect(-this.viewport.offsetX, -this.viewport.bleedY, WORLD.width + this.viewport.offsetX * 2, WORLD.height + this.viewport.bleedY * 2);
      ctx.globalAlpha = 0.43;
      ctx.fillStyle = PALETTE.cream;
      for (let index = 0; index < 24; index += 1) {
        const x = (index * 167 + 43) % WORLD.width;
        const y = (index * 89 + this.time * 22) % 430;
        ctx.beginPath();
        ctx.arc(x, y, 1.5 + (index % 3), 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (modifier === Modifier.STRONGER_FAN) {
      ctx.fillStyle = "rgba(92, 225, 189, 0.075)";
      ctx.fillRect(-this.viewport.offsetX, -this.viewport.bleedY, WORLD.width + this.viewport.offsetX * 2, WORLD.height + this.viewport.bleedY * 2);
    } else if (modifier === Modifier.SUPER_BOUNCY) {
      ctx.fillStyle = "rgba(255, 96, 120, 0.075)";
      ctx.fillRect(-this.viewport.offsetX, -this.viewport.bleedY, WORLD.width + this.viewport.offsetX * 2, WORLD.height + this.viewport.bleedY * 2);
    } else if (modifier === Modifier.GIANT_HEAD) {
      ctx.fillStyle = "rgba(255, 211, 95, 0.07)";
      ctx.fillRect(-this.viewport.offsetX, -this.viewport.bleedY, WORLD.width + this.viewport.offsetX * 2, WORLD.height + this.viewport.bleedY * 2);
    }
    ctx.restore();
  }

  drawPhysicalObjects(ctx) {
    if (this.model.waterBounds?.enabled) this.drawWater(ctx);
    drawInteractions(ctx, this.model, this.time);
    if (this.model.world) drawTowerBlocks(ctx, this.model.world);
    this.drawGoalTarget(ctx);
  }

  drawGoalTarget(ctx) {
    // A tower's target is a body: it turns with the block it is, and once it
    // has broken there is nothing left standing to draw.
    if (this.model.world) {
      // Every alarm clock on the fort, each turning with its own body.
      for (const target of this.model.towerTargets) {
        if (target.broken) continue;
        ctx.save();
        ctx.translate(target.x, target.y);
        ctx.rotate(target.angle);
        ctx.translate(-target.x, -target.y);
        this.drawAlarmClock(ctx, target, target.width / 118);
        ctx.restore();
      }
      return;
    }
    if (drawCampaignGoal(ctx, this.model, this.time, this.successPulse, this.goalWobble)) return;
    const drawers = {
      alarm: () => this.drawAlarmClock(ctx),
      coffee: () => this.drawCoffee(ctx),
      sock: () => this.drawSock(ctx),
      remote: () => this.drawRemote(ctx),
      toaster: () => this.drawToaster(ctx),
      gnome: () => this.drawGnome(ctx),
      "ice-cream": () => this.drawIceCream(ctx),
      duck: () => this.drawDuck(ctx),
    };
    (drawers[this.model.level.goal.kind] ?? drawers.alarm)();
  }

  drawWater(ctx) {
    const box = this.model.waterBounds;
    const wave = Math.sin(this.time * 4) * 5;
    ctx.save();
    const gradient = ctx.createLinearGradient(0, box.y, 0, box.y + box.height);
    gradient.addColorStop(0, "rgba(92, 225, 221, 0.88)");
    gradient.addColorStop(1, "rgba(40, 118, 164, 0.96)");
    ctx.fillStyle = gradient;
    ctx.fillRect(box.x, box.y, box.width, box.height);
    ctx.strokeStyle = PALETTE.cream;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(box.x, box.y);
    for (let x = box.x; x <= box.x + box.width; x += 24) {
      ctx.quadraticCurveTo(x + 12, box.y - 8 - wave, x + 24, box.y);
    }
    ctx.stroke();
    ctx.fillStyle = "rgba(25,20,45,.72)";
    ctx.font = "900 12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("PŁASKO = ŚLIZG · STROMO = PLUMS", box.x + box.width * 0.5, box.y + 34);
    ctx.restore();
  }

  drawAlarmClock(ctx, centre = this.model.goalCentre, displayScale = this.model.level.goal.displayScale ?? 1) {
    const wobble = Math.sin(this.time * 26) * (0.025 + this.goalWobble * 0.11);
    const pulse = 1 + Math.sin(this.time * 5) * 0.015 + this.successPulse * 0.08;
    ctx.save();
    ctx.translate(centre.x, centre.y);
    ctx.rotate(wobble);
    ctx.scale(pulse * displayScale, pulse * displayScale);
    ctx.shadowColor = "rgba(17, 10, 28, 0.52)";
    ctx.shadowBlur = 19;
    ctx.shadowOffsetY = 10;

    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(-44, -48);
    ctx.lineTo(-62, -68);
    ctx.moveTo(44, -48);
    ctx.lineTo(62, -68);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-65, -71, 15, Math.PI * 0.1, Math.PI * 1.55);
    ctx.arc(65, -71, 15, Math.PI * 1.45, Math.PI * 0.9);
    ctx.stroke();

    roundedRect(ctx, -66, -52, 132, 104, 27);
    const body = ctx.createLinearGradient(-60, -52, 58, 52);
    body.addColorStop(0, PALETTE.coral);
    body.addColorStop(1, "#df3d73");
    strokeFill(ctx, body, PALETTE.ink, 8);
    ctx.shadowColor = "transparent";
    roundedRect(ctx, -49, -32, 98, 51, 13);
    ctx.fillStyle = "#211a36";
    ctx.fill();
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = PALETTE.gold;
    ctx.font = "900 28px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(this.model.phase === GamePhase.SUCCEEDED ? "Z Z Z" : "7:03", 0, -7);
    roundedRect(ctx, -38, 27, 76, 19, 9);
    ctx.fillStyle = PALETTE.gold;
    ctx.fill();
    ctx.fillStyle = PALETTE.ink;
    ctx.font = "900 10px system-ui, sans-serif";
    ctx.fillText(this.model.phase === GamePhase.SUCCEEDED ? "CISZA" : "DRZEMKA", 0, 36);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-37, 50);
    ctx.lineTo(-48, 66);
    ctx.moveTo(37, 50);
    ctx.lineTo(48, 66);
    ctx.stroke();

    if (this.model.phase !== GamePhase.SUCCEEDED) {
      ctx.fillStyle = PALETTE.cream;
      ctx.font = "900 12px system-ui, sans-serif";
      ctx.fillText("TRAF MNIE", 0, 79);
    }
    ctx.restore();
  }

  drawCoffee(ctx) {
    const centre = this.model.goalCentre;
    const displayScale = this.model.level.goal.displayScale ?? 1;
    const wobble = Math.sin(this.time * 5.4) * 0.018 + this.goalWobble * 0.04;
    ctx.save();
    ctx.translate(centre.x, centre.y);
    ctx.rotate(wobble);
    ctx.scale(displayScale, displayScale);
    ctx.shadowColor = "rgba(17, 10, 28, 0.48)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 10;
    ctx.beginPath();
    ctx.ellipse(0, 52, 67, 14, 0, 0, Math.PI * 2);
    strokeFill(ctx, "#f5d39a", PALETTE.ink, 6);
    roundedRect(ctx, -52, -45, 96, 92, 20);
    const mug = ctx.createLinearGradient(-45, -40, 45, 45);
    mug.addColorStop(0, PALETTE.gold);
    mug.addColorStop(1, "#ee8f5c");
    strokeFill(ctx, mug, PALETTE.ink, 7);
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.arc(49, 1, 27, -Math.PI * 0.5, Math.PI * 0.55);
    ctx.stroke();
    ctx.fillStyle = "#4a2631";
    ctx.beginPath();
    ctx.ellipse(-4, -29, 37, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath(); ctx.arc(-19, 4, 4, 0, Math.PI * 2); ctx.arc(13, 4, 4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(-3, 14, 14, 0.15, Math.PI - 0.15); ctx.stroke();
    ctx.strokeStyle = PALETTE.cream;
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    for (let index = -1; index <= 1; index += 1) {
      const sway = Math.sin(this.time * 2.3 + index) * 7;
      ctx.beginPath();
      ctx.moveTo(index * 22, -53);
      ctx.bezierCurveTo(index * 18 + sway, -72, index * 25 - sway, -87, index * 18, -105);
      ctx.stroke();
    }
    ctx.fillStyle = PALETTE.ink;
    ctx.font = "900 10px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(this.model.phase === GamePhase.SUCCEEDED ? "DZIEŃ DOBRY" : "CICHO", -4, 36);
    ctx.restore();
  }

  drawSock(ctx) {
    const centre = this.model.goalCentre;
    const displayScale = this.model.level.goal.displayScale ?? 1;
    const float = Math.sin(this.time * 3.1) * 8;
    ctx.save();
    ctx.translate(centre.x, centre.y + float);
    ctx.rotate(-0.22 + Math.sin(this.time * 2.4) * 0.08 + this.goalWobble * 0.06);
    ctx.scale(displayScale, displayScale);
    ctx.shadowColor = "rgba(17, 10, 28, 0.42)";
    ctx.shadowBlur = 17;
    ctx.shadowOffsetY = 9;
    ctx.beginPath();
    ctx.moveTo(-38, -73);
    ctx.lineTo(32, -73);
    ctx.lineTo(28, 8);
    ctx.quadraticCurveTo(67, 12, 69, 43);
    ctx.quadraticCurveTo(67, 72, 35, 72);
    ctx.lineTo(-24, 72);
    ctx.quadraticCurveTo(-55, 67, -51, 39);
    ctx.lineTo(-38, -73);
    ctx.closePath();
    strokeFill(ctx, "#5ce1bd", PALETTE.ink, 7);
    ctx.shadowColor = "transparent";
    ctx.fillStyle = PALETTE.coral;
    ctx.fillRect(-35, -52, 66, 17);
    ctx.fillRect(-48, 33, 40, 22);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 5;
    ctx.strokeRect(-35, -52, 66, 17);
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath(); ctx.arc(-15, -4, 4, 0, Math.PI * 2); ctx.arc(12, -4, 4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(-1, 11, 11, 0.12, Math.PI - 0.12); ctx.stroke();
    ctx.fillStyle = PALETTE.cream;
    ctx.font = "900 11px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(this.model.phase === GamePhase.SUCCEEDED ? "RAZEM!" : "SOLO", 0, -61);
    ctx.restore();
  }

  drawRemote(ctx) {
    const centre = this.model.goalCentre;
    const displayScale = this.model.level.goal.displayScale ?? 1;
    ctx.save();
    ctx.translate(centre.x, centre.y);
    ctx.rotate(0.16 + Math.sin(this.time * 4) * 0.02 + this.goalWobble * 0.05);
    ctx.scale(displayScale, displayScale);
    ctx.shadowColor = "rgba(17, 10, 28, 0.5)";
    ctx.shadowBlur = 19;
    ctx.shadowOffsetY = 10;
    roundedRect(ctx, -45, -78, 90, 156, 24);
    const body = ctx.createLinearGradient(-42, -74, 40, 75);
    body.addColorStop(0, "#a28bff");
    body.addColorStop(1, "#5c45b7");
    strokeFill(ctx, body, PALETTE.ink, 8);
    ctx.shadowColor = "transparent";
    ctx.fillStyle = PALETTE.coral;
    ctx.beginPath(); ctx.arc(0, -48, 14, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = PALETTE.gold;
    for (const [x, y] of [[-19, -14], [19, -14], [-19, 16], [19, 16], [-19, 46], [19, 46]]) {
      ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = PALETTE.ink;
    ctx.font = "900 10px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(this.model.phase === GamePhase.SUCCEEDED ? "BATERIE?" : "ZGUBA", 0, 69);
    ctx.restore();
  }

  drawToaster(ctx) {
    const centre = this.model.goalCentre;
    const displayScale = this.model.level.goal.displayScale ?? 1;
    const angry = this.model.phase !== GamePhase.SUCCEEDED;
    ctx.save();
    ctx.translate(centre.x, centre.y);
    ctx.rotate(Math.sin(this.time * 15) * (angry ? 0.018 : 0.006) + this.goalWobble * 0.05);
    ctx.scale(displayScale, displayScale);
    ctx.shadowColor = "rgba(17, 10, 28, 0.5)";
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 11;
    roundedRect(ctx, -72, -29, 144, 91, 26);
    const body = ctx.createLinearGradient(-65, -25, 65, 58);
    body.addColorStop(0, "#ff7c8f");
    body.addColorStop(1, "#d93f70");
    strokeFill(ctx, body, PALETTE.ink, 8);
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(-43, 62); ctx.lineTo(-51, 76); ctx.moveTo(43, 62); ctx.lineTo(51, 76); ctx.stroke();
    roundedRect(ctx, -48, -43, 96, 18, 8);
    ctx.fillStyle = "#2c203d"; ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-36, -40); ctx.lineTo(-29, -99); ctx.quadraticCurveTo(0, -116, 30, -98); ctx.lineTo(38, -40); ctx.closePath();
    strokeFill(ctx, angry ? "#9a552f" : PALETTE.gold, PALETTE.ink, 7);
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath(); ctx.arc(-13, -78, 4, 0, Math.PI * 2); ctx.arc(14, -78, 4, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 4;
    ctx.beginPath();
    if (angry) { ctx.moveTo(-15, -64); ctx.lineTo(15, -64); }
    else { ctx.arc(0, -70, 14, 0.12, Math.PI - 0.12); }
    ctx.stroke();
    ctx.strokeStyle = PALETTE.cream;
    ctx.lineWidth = 5;
    for (let index = 0; index < 3; index += 1) {
      ctx.globalAlpha = 0.5 - index * 0.1;
      ctx.beginPath();
      ctx.moveTo(-25 + index * 25, -110);
      ctx.bezierCurveTo(-38 + index * 25, -128, -10 + index * 25, -139, -24 + index * 25, -155);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = PALETTE.cream;
    ctx.font = "900 11px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(angry ? "PALI SIĘ!" : "CHRUP OK", 0, 43);
    ctx.restore();
  }

  drawGnome(ctx) {
    const centre = this.model.goalCentre;
    const scale = this.model.level.goal.displayScale ?? 1;
    const bob = Math.sin(this.time * 3.4) * 3;
    ctx.save();
    ctx.translate(centre.x, centre.y + bob);
    ctx.scale(scale, scale);
    ctx.shadowColor = "rgba(17,10,28,.45)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 9;
    ctx.beginPath();
    ctx.moveTo(0, -108); ctx.lineTo(-54, -24); ctx.lineTo(55, -24); ctx.closePath();
    strokeFill(ctx, PALETTE.coral, PALETTE.ink, 8);
    ctx.beginPath(); ctx.ellipse(0, -6, 48, 42, 0, 0, Math.PI * 2);
    strokeFill(ctx, PALETTE.skin, PALETTE.ink, 7);
    ctx.shadowColor = "transparent";
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath(); ctx.arc(-17, -14, 5, 0, Math.PI * 2); ctx.arc(17, -14, 5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-42, 10); ctx.quadraticCurveTo(0, 82, 42, 10); ctx.quadraticCurveTo(0, 43, -42, 10); ctx.fillStyle = PALETTE.cream; ctx.fill(); ctx.stroke();
    roundedRect(ctx, -51, 45, 102, 80, 24); strokeFill(ctx, PALETTE.violet, PALETTE.ink, 7);
    ctx.fillStyle = PALETTE.gold; ctx.font = "900 11px system-ui, sans-serif"; ctx.textAlign = "center";
    ctx.fillText(this.model.phase === GamePhase.SUCCEEDED ? "WOLNY!" : "RATUNKU", 0, 91);
    ctx.restore();
  }

  drawIceCream(ctx) {
    const centre = this.model.goalCentre;
    const scale = this.model.level.goal.displayScale ?? 1;
    ctx.save();
    ctx.translate(centre.x, centre.y + Math.sin(this.time * 4) * 5);
    ctx.rotate(-0.08 + Math.sin(this.time * 2.7) * 0.04);
    ctx.scale(scale, scale);
    ctx.shadowColor = "rgba(17,10,28,.45)"; ctx.shadowBlur = 18; ctx.shadowOffsetY = 9;
    ctx.beginPath(); ctx.moveTo(-39, 4); ctx.lineTo(39, 4); ctx.lineTo(0, 112); ctx.closePath();
    strokeFill(ctx, "#d99b58", PALETTE.ink, 7);
    ctx.beginPath(); ctx.arc(-23, -20, 35, 0, Math.PI * 2); strokeFill(ctx, PALETTE.coral, PALETTE.ink, 6);
    ctx.beginPath(); ctx.arc(18, -25, 39, 0, Math.PI * 2); strokeFill(ctx, PALETTE.mint, PALETTE.ink, 6);
    ctx.beginPath(); ctx.arc(0, -59, 38, 0, Math.PI * 2); strokeFill(ctx, PALETTE.gold, PALETTE.ink, 6);
    ctx.shadowColor = "transparent";
    ctx.fillStyle = PALETTE.ink; ctx.beginPath(); ctx.arc(-12, -58, 4, 0, Math.PI * 2); ctx.arc(14, -58, 4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(1, -48, 14, 0.15, Math.PI - 0.15); ctx.stroke();
    ctx.fillStyle = PALETTE.cream; ctx.font = "900 11px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.fillText("NIE DLA PTAKA", 0, 89);
    ctx.restore();
    this.drawPigeon(ctx, centre.x + 68, centre.y - 95);
  }

  drawPigeon(ctx, x, y) {
    ctx.save();
    ctx.translate(x, y + Math.sin(this.time * 7) * 3);
    ctx.fillStyle = "#6d6482"; ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.ellipse(0, 0, 38, 27, -.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(27, -19, 21, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = PALETTE.coral; ctx.beginPath(); ctx.moveTo(47, -21); ctx.lineTo(70, -14); ctx.lineTo(47, -8); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = PALETTE.white; ctx.beginPath(); ctx.arc(33, -25, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = PALETTE.ink; ctx.beginPath(); ctx.arc(36, -25, 3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-8, 25); ctx.lineTo(-10, 42); ctx.moveTo(10, 25); ctx.lineTo(12, 42); ctx.stroke();
    ctx.restore();
  }

  drawDuck(ctx) {
    const centre = this.model.goalCentre;
    const scale = this.model.level.goal.displayScale ?? 1;
    ctx.save();
    ctx.translate(centre.x, centre.y + Math.sin(this.time * 2.8) * 7);
    ctx.scale(scale, scale);
    ctx.shadowColor = "rgba(17,10,28,.42)"; ctx.shadowBlur = 17; ctx.shadowOffsetY = 10;
    ctx.beginPath(); ctx.ellipse(0, 28, 75, 43, -.08, 0, Math.PI * 2); strokeFill(ctx, PALETTE.gold, PALETTE.ink, 8);
    ctx.beginPath(); ctx.arc(44, -24, 45, 0, Math.PI * 2); strokeFill(ctx, PALETTE.gold, PALETTE.ink, 7);
    ctx.shadowColor = "transparent";
    ctx.fillStyle = PALETTE.coral; ctx.beginPath(); ctx.moveTo(79, -28); ctx.lineTo(118, -14); ctx.lineTo(78, -1); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = PALETTE.white; ctx.beginPath(); ctx.arc(52, -33, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = PALETTE.ink; ctx.beginPath(); ctx.arc(56, -33, 4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(10, -65); ctx.lineTo(65, -64); ctx.lineTo(45, -104); ctx.closePath(); strokeFill(ctx, PALETTE.ink, PALETTE.ink, 4);
    ctx.fillStyle = PALETTE.coral; ctx.beginPath(); ctx.moveTo(43, -98); ctx.quadraticCurveTo(77, -111, 82, -79); ctx.quadraticCurveTo(62, -87, 43, -77); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = PALETTE.cream; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(0, 78, 64, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    ctx.fillStyle = PALETTE.cream; ctx.font = "900 11px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.fillText("KPT. KWAK", 0, 34);
    ctx.restore();
  }

  // The sling is drawn in two passes around the hero. Everything that could
  // ever cross his face — both bands, the fork, the back of the pouch — goes
  // down BEFORE he does, so his head paints over it. Only the pouch's front
  // lip, which sits at his seat, is drawn afterwards. That is what keeps the
  // band off the face at every pull: no offset can do it, because a deep pull
  // carries the hero past the fork tips himself.
  // The copies of a split hero: the same character, smaller, tumbling.
  drawClones(ctx) {
    const model = this.model;
    if (!model.clones?.length) return;
    const scale = (model.avatarRadius / 35) * 0.72;
    for (const clone of model.clones) {
      if (!clone.alive) continue;
      ctx.save();
      ctx.translate(clone.x, clone.y);
      ctx.rotate(clone.age * clone.spin * 0.35);
      ctx.scale(scale * model.facing, scale);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      this.drawPersonalityBack(ctx, model.personality);
      this.drawLimbs(ctx, model.personality, model.phase);
      this.drawBody(ctx, model.personality);
      this.drawHead(ctx, "panic", model.personality);
      this.drawPersonalityFront(ctx, model.personality);
      ctx.restore();
    }
  }

  // The shock ring of a blast (PANIKA!) or of a stone drop (OM).
  drawBlasts(ctx) {
    if (!this.blasts?.length) return;
    ctx.save();
    for (const blast of this.blasts) {
      const life = blast.small ? 0.35 : 0.5;
      const t = clamp(blast.age / life, 0, 1);
      const radius = (blast.small ? 120 : 175) * (0.25 + t * 0.75);
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 10 * (1 - t) + 2;
      ctx.beginPath(); ctx.arc(blast.x, blast.y, radius, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = PALETTE.cream;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(blast.x, blast.y, radius * 0.7, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  // Heroes still waiting for their turn this round, lined up on the ground
  // behind the sling. Tower missions only: everywhere else a round is one shot.
  drawShotQueue(ctx) {
    const model = this.model;
    if (!model.level.towers) return;
    const loaded = model.phase === GamePhase.READY || model.phase === GamePhase.AIMING;
    const waiting = Math.max(0, model.shotsLeft - (loaded ? 1 : 0));
    if (waiting === 0) return;
    // Between the foot of the sling and the companion: the hero resting in the
    // pouch fills everything to the left of the fork.
    const radius = model.avatarRadius * 0.38;
    ctx.save();
    for (let i = 0; i < waiting; i += 1) {
      const x = model.anchor.x + 40 + i * radius * 2.05;
      const hop = Math.max(0, Math.sin(this.time * 4.2 - i * 1.3)) * 5;
      const y = model.groundY - radius - hop;
      ctx.fillStyle = "rgba(0,0,0,.16)";
      ctx.beginPath();
      ctx.ellipse(x, model.groundY + 2, radius * 0.9, radius * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffcf5a";
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = PALETTE.ink;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(x + side * radius * 0.32 + radius * 0.12, y - radius * 0.12, radius * 0.13, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x + radius * 0.12, y + radius * 0.18, radius * 0.3, 0.2, Math.PI - 0.2);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawSlingBack(ctx) {
    const model = this.model;
    const frame = slingFrame(model.anchor);
    const loaded = model.phase === GamePhase.READY || model.phase === GamePhase.AIMING;
    const grip = loaded ? slingGrip(this.heroPosition(), model.avatarRadius / 35, Boolean(this.faceImage)) : this.emptyGrip(frame);
    const ends = pouchEnds(grip, frame, model.avatarRadius / 35);

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // The fork: post to crotch, then both prongs.
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 21;
    ctx.beginPath();
    ctx.moveTo(frame.base.x, frame.base.y);
    ctx.lineTo(frame.crotch.x, frame.crotch.y);
    ctx.lineTo(frame.farTip.x, frame.farTip.y);
    ctx.moveTo(frame.crotch.x, frame.crotch.y);
    ctx.lineTo(frame.nearTip.x, frame.nearTip.y);
    ctx.stroke();
    ctx.strokeStyle = "#b86647";
    ctx.lineWidth = 13;
    ctx.stroke();
    // A lit edge on the wood, so the fork reads against a dark hero instead of
    // merging into his outline.
    ctx.strokeStyle = "rgba(255, 222, 180, 0.34)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(frame.base.x - 3, frame.base.y - 8);
    ctx.lineTo(frame.crotch.x - 3, frame.crotch.y - 6);
    ctx.lineTo(frame.farTip.x + 2, frame.farTip.y + 4);
    ctx.stroke();

    // The bands run from each tip to the pouch's two ends. At rest they are
    // slack and still drawn: two prongs plus a band is the only picture that
    // says "slingshot", and the game used to show no band at all until the
    // player already had hold of the hero.
    const slack = model.phase === GamePhase.READY ? 9 : 0;
    ctx.strokeStyle = "#2b1833";
    ctx.lineWidth = 13;
    ctx.beginPath();
    this.bandPath(ctx, frame.farTip, ends.far, slack);
    this.bandPath(ctx, frame.nearTip, ends.near, slack);
    ctx.stroke();
    ctx.strokeStyle = PALETTE.coral;
    ctx.lineWidth = 7;
    ctx.stroke();

    // The back of the pouch, which the hero then sits into.
    ctx.save();
    ctx.translate(grip.x, grip.y);
    ctx.rotate(ends.angle + Math.PI / 2);
    roundedRect(ctx, -POUCH_HALF - 3, -13, (POUCH_HALF + 3) * 2, 27, 11);
    strokeFill(ctx, "#6b3f2c", PALETTE.ink, 5);
    ctx.restore();
    ctx.restore();
  }

  // Where the empty pouch hangs once the hero has gone: it snaps back past the
  // fork and settles, so the launch leaves something behind instead of the
  // bands simply vanishing.
  // After release the pouch overshoots the frame and rings out. It used to
  // swing 26 px sideways whatever the shot: a feather tap and a full-power
  // launch let go of the band identically. Now it rings along the line the
  // hero left on, as far as the launch was hard, and dies away like a band.
  emptyGrip(frame) {
    const rest = restingGrip(frame);
    const launch = this.model.previousShot?.launchVelocity;
    const speed = launch ? Math.hypot(launch.x, launch.y) : 0;
    if (!speed) return rest;
    const t = this.model.flightTime;
    const swing = POUCH_OVERSHOOT * clamp(speed / 924, 0.3, 1) * Math.exp(-POUCH_DECAY * t) * Math.sin(POUCH_RING * t);
    return { x: rest.x + (launch.x / speed) * swing, y: rest.y + (launch.y / speed) * swing };
  }

  // A band under tension is straight; a slack one sags. `slack` is the sag in
  // pixels, used only at rest.
  bandPath(ctx, from, to, slack) {
    ctx.moveTo(from.x, from.y);
    if (!slack) { ctx.lineTo(to.x, to.y); return; }
    ctx.quadraticCurveTo((from.x + to.x) / 2, (from.y + to.y) / 2 + slack, to.x, to.y);
  }

  // Only the pouch's front lip, at the hero's seat. Nothing here is ever drawn
  // near the head — tests/sling-art.test.mjs records every coordinate this
  // paints and fails if one lands on the face.
  drawSlingFront(ctx) {
    const model = this.model;
    if (model.phase !== GamePhase.READY && model.phase !== GamePhase.AIMING) return;
    const scale = model.avatarRadius / 35;
    const frame = slingFrame(model.anchor);
    const grip = slingGrip(this.heroPosition(), scale, Boolean(this.faceImage));
    const ends = pouchEnds(grip, frame, scale);

    ctx.save();
    ctx.lineCap = "round";
    ctx.translate(grip.x, grip.y);
    ctx.rotate(ends.angle + Math.PI / 2);
    // The lip wraps over his lap: a strap across, and a stitched edge.
    ctx.beginPath();
    ctx.moveTo(-POUCH_HALF - 3, -11);
    ctx.quadraticCurveTo(0, 15, POUCH_HALF + 3, -11);
    ctx.lineWidth = 12;
    ctx.strokeStyle = PALETTE.ink;
    ctx.stroke();
    ctx.lineWidth = 7;
    ctx.strokeStyle = "#8d5238";
    ctx.stroke();
    ctx.setLineDash([4, 5]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(255, 226, 190, 0.5)";
    ctx.stroke();
    ctx.restore();
  }

  drawTrajectory(ctx) {
    const prediction = this.model.predictShot(24);
    const points = prediction.points;
    if (points.length === 0) return;
    ctx.save();
    for (let index = 0; index < points.length; index += 1) {
      const point = points[index];
      if (point.x < 0 || point.x > WORLD.width || point.y < 0 || point.y > WORLD.height) continue;
      const t = index / points.length;
      ctx.globalAlpha = 0.88 - t * 0.63;
      ctx.fillStyle = prediction.reachesGoal
        ? index % 4 === 0 ? PALETTE.white : PALETTE.mint
        : index % 4 === 0 ? PALETTE.gold : PALETTE.cream;
      const radius = Math.max(2.5, 6.5 - t * 3.6);
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
      ctx.fill();
      // Everything else in this game carries an ink outline; the aiming dots
      // did not, and they are cream — the same cream as a portal's box, a
      // switch's ring and every caption. Measured against the scene underneath:
      // the worst dot in 88 of 88 missions fell under 1.6:1 contrast, and in
      // nine missions it was exactly 1.00:1 — the dot and the prop beneath it
      // were the same colour. That is precisely where the path matters most.
      ctx.strokeStyle = "rgba(25, 20, 45, 0.85)";
      ctx.lineWidth = Math.max(1.4, radius * 0.42);
      ctx.stroke();
    }

    if (prediction.reachesGoal) {
      const goal = this.model.goalCentre;
      const pulse = 1 + Math.sin(this.time * 8) * 0.08;
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = PALETTE.mint;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.arc(goal.x, goal.y, (this.model.goalRadius + 13) * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = PALETTE.mint;
      roundedRect(ctx, goal.x - 48, goal.y - this.model.goalRadius - 48, 96, 34, 15);
      ctx.fill();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = PALETTE.ink;
      ctx.font = "900 16px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("PUŚĆ!", goal.x, goal.y - this.model.goalRadius - 31);
    }
    ctx.restore();
  }

  // Where the hero is DRAWN, which at rest is not where he launches from.
  // A slingshot at zero draw keeps its pouch at the fork, so a hero standing
  // exactly on the anchor stands on top of the slingshot and hides it — the
  // thing a player described as "the hero covers the sling with his body".
  // He leans back into the band instead. The anchor the physics launches from
  // is untouched: this only moves pixels.
  heroPosition() {
    const model = this.model;
    if (model.phase === GamePhase.READY) return restPosition(model.anchor, this.restEase);
    if (model.phase === GamePhase.AIMING && this.restEase > 0.002) {
      return {
        x: model.avatarPosition.x + REST_LEAN.x * this.restEase,
        y: model.avatarPosition.y + REST_LEAN.y * this.restEase,
      };
    }
    return model.avatarPosition;
  }

  drawAvatarShadow(ctx) {
    const landed = this.landingPose();
    const avatar = landed ?? this.heroPosition();
    // Cast onto the first real surface below, not the floor line behind it.
    const surface = landed ? this.model.groundY : surfaceBelow(this.model, avatar.x, avatar.y + this.model.avatarRadius * 0.5);
    const distance = Math.max(0, surface - avatar.y);
    const scale = clamp(1 - distance / 700, 0.28, 1);
    ctx.save();
    const height = Math.max(0, distance - this.model.avatarRadius);
    const near = Math.exp(-height / 75);
    ctx.translate(avatar.x, surface + 2);
    ctx.scale((48 + 14 * (1 - near)) * scale, 10 * scale);
    const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    shade.addColorStop(0, "rgba(22,12,43,0.64)");
    shade.addColorStop(0.52, "rgba(27,14,49,0.36)");
    shade.addColorStop(1, "rgba(27,14,49,0)");
    ctx.globalAlpha = scale * (0.54 + near * 0.46);
    ctx.fillStyle = shade;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  // Where the hero should sit once they have landed, and how far along that
  // move they are. The rim is the line the body disappears behind: the origin
  // rides eight pixels above it, which puts the chest at the rim and keeps the
  // head — a photograph of a real person — completely clear.
  landingPose() {
    if (!this.landing || this.model.phase !== GamePhase.SUCCEEDED) return null;
    const { from, at, goal, radius } = this.landing;
    const elapsed = this.time - at;
    const travel = clamp(elapsed / LANDING_SECONDS, 0, 1);
    const eased = 1 - (1 - travel) ** 3;
    const rimY = goal.y - radius * 0.15;
    // Dead centre every single time is the other thing that reads as canned, so
    // the hero keeps a little of the direction they arrived from.
    const lean = clamp((from.x - goal.x) * 0.07, -11, 11);
    const target = { x: goal.x + lean, y: rimY - 8 };

    // Three things made the first version read as a UI tween rather than a body
    // arriving: it slid along a straight diagonal, it hit the mark and stopped
    // dead, and it ended perfectly upright and perfectly still.
    //
    // 1. The path arcs. Horizontal and vertical no longer share an easing, so
    //    the hero rises over the rim and drops in behind it.
    const hop = Math.sin(travel * Math.PI) * 20;
    // 2. Arrival has weight. A damped bounce keeps them moving for a beat after
    //    they touch down, the way anything with mass does.
    const since = Math.max(0, elapsed - LANDING_SECONDS);
    const settling = Math.exp(-since * 7);
    const bounce = Math.sin(since * 24) * 12 * settling;
    // 3. Nothing ever comes fully to rest. Breathing and a slow sway fade in as
    //    the bounce fades out, so the hero is never a statue sitting in a cup.
    const alive = clamp(since / 0.45, 0, 1);
    const breath = Math.sin(this.time * 2.1) * 1.9 * alive;

    return {
      progress: travel,
      settled: alive,
      rimY,
      x: from.x + (target.x - from.x) * eased + Math.sin(this.time * 1.1) * 1.4 * alive,
      y: from.y + (target.y - from.y) * eased - hop + bounce + breath,
      tilt: Math.sin(this.time * 1.3 + 0.7) * 0.045 * alive,
      squash: Math.sin(Math.min(1, travel / 0.65) * Math.PI) * 0.16 * (1 - travel * 0.5)
        - bounce * 0.012,
    };
  }

  drawAvatar(ctx) {
    const model = this.model;
    const position = this.heroPosition();
    const speed = Math.hypot(model.avatarVelocity.x, model.avatarVelocity.y);
    const baseScale = model.avatarRadius / 35;
    const motionStretch = model.phase === GamePhase.FLYING ? clamp(speed / 1350, 0, 0.18) : 0;
    const pulse = clamp(model.impactFlash / 0.2, 0, 1);
    const squash = Math.sin(Math.PI * pulse) * (this.hitStrength ?? 1) * 0.21;
    const stretchX = 1 + motionStretch * (1 - pulse);
    const stretchY = 1 - (stretchX - 1) * 0.55;
    const idleBob = model.phase === GamePhase.READY ? Math.sin(this.time * 3.4) * 2.1 : 0;

    const landed = this.landingPose();

    ctx.save();
    if (landed) {
      // Everything below the rim belongs to the goal, so the body is simply not
      // drawn there. No re-drawing of 27 different goal sprites, and it reads
      // the same whether the target is a bin, a suitcase or an ice cream.
      ctx.beginPath();
      ctx.rect(-4000, -4000, 8000, landed.rimY + 4000);
      ctx.clip();
    }
    ctx.translate(landed ? landed.x : position.x, (landed ? landed.y : position.y) + idleBob);
    if (squash > 0 && !landed) {
      // Compress along the collision normal in world space, preserving area.
      const axis = this.hitAxis ?? -Math.PI / 2;
      ctx.rotate(axis);
      ctx.scale(1 - squash, 1 / (1 - squash));
      ctx.rotate(-axis);
    }
    // The body angle is the solver's own (physics.js stepBody): it leans into
    // the arc, tumbles on a hard hit and rights itself in the air. A landing
    // straightens it out: keeping the flight angle is what made the hero look
    // stuck to the object at whatever angle they arrived.
    const airborne = model.phase === GamePhase.FLYING || model.phase === GamePhase.FAILED;
    ctx.rotate(landed
      ? model.bodyAngle * (1 - landed.progress) + landed.tilt
      : airborne ? model.bodyAngle + (model.phase === GamePhase.FAILED ? Math.sin(this.time * 2.1) * 0.018 : 0)
        : Math.sin(this.time * 2.1) * 0.018);
    // Turning around is a turn, not a flip: the drawing narrows to its edge and
    // opens out the other way over a tenth of a second.
    const facing = airborne || landed ? model.facing : 1;
    const turn = model.turnedAt >= 0 ? clamp((model.flightTime - model.turnedAt) / TURN_SECONDS, 0, 1) : 1;
    const mirror = facing * Math.cos(Math.PI * (1 - turn));
    ctx.scale(baseScale * mirror * (stretchX + (landed?.squash ?? 0)), baseScale * (stretchY - (landed?.squash ?? 0)));
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    this.drawPersonalityBack(ctx, model.personality);
    this.drawLimbs(ctx, model.personality, model.phase);
    this.drawBody(ctx, model.personality);
    this.drawHead(ctx, model.expression, model.personality);
    this.drawPersonalityFront(ctx, model.personality);
    ctx.restore();

    // The bubble is clamped into view, so once the hero has left the frame it
    // hangs over the top edge pointing at nobody — and lands exactly where the
    // edge marker goes. The marker carries his face and his direction, so it
    // wins and the bubble waits until he is back.
    if (model.speechText && (model.phase === GamePhase.AIMING || model.phase === GamePhase.FLYING)
      && !edgeMarker(model.avatarPosition, this.viewport)) {
      const headClearance = this.faceImage ? 102 : model.avatarRadius;
      // Keep the star and the goal in view: the bubble moves below the hero,
      // or fades, rather than printing a joke over what the player aims at.
      const avoid = [{ x: model.goalCentre.x, y: model.goalCentre.y, r: model.goalRadius * 0.6 }];
      if (model.level.star && !model.collectedStar) avoid.push({ x: model.level.star.x, y: model.level.star.y, r: 22 });
      const below = this.faceImage ? 70 : model.avatarRadius;
      this.drawSpeechBubble(ctx, position.x, speechBubbleLayout(model.speechText, position, { above: headClearance, below }, avoid), model.speechText);
    }
  }

  drawPersonalityBack(ctx, personality) {
    if (personality === Personality.DRAMA_QUEEN) {
      ctx.beginPath();
      ctx.moveTo(-25, 16);
      ctx.bezierCurveTo(-58, 30, -63, 66, -27, 72);
      ctx.bezierCurveTo(-10, 54, 5, 34, 17, 20);
      strokeFill(ctx, PALETTE.coral, PALETTE.ink, 5);
    }
    if (personality === Personality.ZEN) {
      ctx.beginPath();
      ctx.arc(0, -46, 12, 0, Math.PI * 2);
      strokeFill(ctx, "#382344", PALETTE.ink, 4);
    }
  }

  drawLimbs(ctx, personality, phase) {
    const flying = phase === GamePhase.FLYING;
    const panic = personality === Personality.PANIC && flying;
    const armLift = panic ? -27 : flying ? -14 : 5;
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(-20, 14);
    ctx.quadraticCurveTo(-40, armLift, -49, panic ? -30 : 25);
    ctx.moveTo(20, 14);
    ctx.quadraticCurveTo(42, armLift + 4, 50, panic ? -24 : 27);
    ctx.moveTo(-13, 48);
    ctx.quadraticCurveTo(-23, 64, -30, 76);
    ctx.moveTo(13, 48);
    ctx.quadraticCurveTo(24, 64, 32, 76);
    ctx.stroke();

    ctx.fillStyle = PALETTE.cream;
    for (const [x, y] of [[-49, panic ? -30 : 25], [50, panic ? -24 : 27]]) {
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      strokeFill(ctx, PALETTE.cream, PALETTE.ink, 4);
    }

    ctx.save();
    ctx.translate(-32, 77);
    ctx.rotate(-0.14);
    roundedRect(ctx, -15, -7, 30, 15, 7);
    strokeFill(ctx, PALETTE.gold, PALETTE.ink, 4);
    ctx.restore();
    ctx.save();
    ctx.translate(34, 77);
    ctx.rotate(0.14);
    roundedRect(ctx, -15, -7, 30, 15, 7);
    strokeFill(ctx, PALETTE.gold, PALETTE.ink, 4);
    ctx.restore();
  }

  drawBody(ctx, personality) {
    const colors = {
      [Personality.DRAMA_QUEEN]: [PALETTE.violet, "#5a3fbd"],
      [Personality.TOUGH_GUY]: ["#3a425e", "#202a42"],
      [Personality.PANIC]: [PALETTE.mint, PALETTE.teal],
      [Personality.ZEN]: ["#f0d98a", "#d49c5f"],
    }[personality];
    const gradient = ctx.createLinearGradient(-25, 3, 27, 58);
    gradient.addColorStop(0, colors[0]);
    gradient.addColorStop(1, colors[1]);
    roundedRect(ctx, -27, 3, 54, 57, 20);
    strokeFill(ctx, gradient, PALETTE.ink, 6);
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    roundedRect(ctx, -15, 11, 12, 37, 6);
    ctx.fill();

    ctx.fillStyle = personality === Personality.TOUGH_GUY ? PALETTE.coral : PALETTE.ink;
    ctx.font = "900 21px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(personality === Personality.DRAMA_QUEEN ? "★" : personality === Personality.TOUGH_GUY ? "T" : personality === Personality.PANIC ? "!" : "○", 1, 32);
  }

  drawHead(ctx, expression, personality) {
    ctx.save();
    ctx.translate(0, -16);

    if (this.faceImage) {
      // A segmented portrait contains transparent space around the natural
      // head contour. Scale the complete custom-head layer so facial details
      // stay readable on a phone without changing the physics body.
      ctx.translate(0, CUSTOM_HEAD_LIFT);
      ctx.scale(CUSTOM_HEAD_SCALE, CUSTOM_HEAD_SCALE);
      ctx.save();
      ctx.shadowColor = "rgba(18, 11, 29, 0.38)";
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 5;
      // The portrait is a transparent, naturally shaped head. It is never
      // clipped to the stock character's circular skull.
      ctx.drawImage(this.faceFor(expression), -48, -48, 96, 96);
      ctx.restore();
      this.drawPhotoReaction(ctx, expression);

      if (personality === Personality.PANIC) {
        ctx.strokeStyle = PALETTE.gold;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(-13, -38);
        ctx.quadraticCurveTo(-20, -55, -5, -49);
        ctx.moveTo(0, -40);
        ctx.quadraticCurveTo(7, -58, 13, -45);
        ctx.moveTo(14, -36);
        ctx.quadraticCurveTo(27, -49, 25, -32);
        ctx.stroke();
      }

      // On the stock skull this band sits on the forehead. Over a photo that
      // crosses the player's eyes, so it rides the crown instead.
      if (personality === Personality.TOUGH_GUY) {
        ctx.strokeStyle = PALETTE.coral;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(0, -6, 45, Math.PI * 1.18, Math.PI * 1.82);
        ctx.stroke();
        ctx.fillStyle = PALETTE.coral;
        ctx.beginPath();
        ctx.moveTo(37, -32);
        ctx.lineTo(57, -24);
        ctx.lineTo(38, -14);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    ctx.shadowColor = "rgba(18, 11, 29, 0.32)";
    ctx.shadowBlur = 9;
    ctx.shadowOffsetY = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 36, 0, Math.PI * 2);
    strokeFill(ctx, PALETTE.skin, PALETTE.ink, 6);
    ctx.shadowColor = "transparent";

    const shade = ctx.createLinearGradient(-26, -20, 28, 27);
    shade.addColorStop(0, "rgba(255,255,255,0.20)");
    shade.addColorStop(1, "rgba(143,64,73,0.18)");
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(0, 0, 29, 0, Math.PI * 2);
    ctx.fill();

    this.drawExpression(ctx, expression);

    if (personality === Personality.PANIC) {
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-11, -33);
      ctx.quadraticCurveTo(-17, -53, -4, -46);
      ctx.moveTo(0, -35);
      ctx.quadraticCurveTo(7, -55, 12, -42);
      ctx.moveTo(12, -31);
      ctx.quadraticCurveTo(25, -46, 23, -31);
      ctx.stroke();
    }

    if (personality === Personality.TOUGH_GUY) {
      ctx.strokeStyle = PALETTE.coral;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(0, -1, 34, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.fillStyle = PALETTE.coral;
      ctx.beginPath();
      ctx.moveTo(29, -19);
      ctx.lineTo(46, -8);
      ctx.lineTo(28, -2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawExpression(ctx, expression) {
    ctx.strokeStyle = PALETTE.ink;
    ctx.fillStyle = PALETTE.ink;
    ctx.lineWidth = 4.5;
    ctx.lineCap = "round";

    const shocked = expression === "panic" || expression === "impact";
    const victory = expression === "victory";
    const defeat = expression === "defeat";
    const suspicious = expression === "suspicious";
    const nervous = expression === "nervous" || expression === "airborne";
    const bracing = expression === "bracing";
    const hopeful = expression === "hopeful";
    const dizzy = expression === "dizzy";
    const serene = expression === "serene";

    if (bracing) {
      // Eyes screwed shut: the only honest face for "this is going to hurt".
      ctx.beginPath();
      ctx.arc(-12, -1, 8, Math.PI * 1.08, Math.PI * 1.92);
      ctx.arc(12, -1, 8, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
    } else if (serene) {
      // Two separate strokes: sharing one path joins them into a dark bar that
      // reads as sunglasses rather than as calmly closed eyes.
      ctx.lineWidth = 3.5;
      for (const x of [-13, 13]) {
        ctx.beginPath();
        ctx.arc(x, -7, 7, Math.PI * 0.16, Math.PI * 0.84);
        ctx.stroke();
      }
      ctx.lineWidth = 4.5;
    } else if (dizzy) {
      for (const x of [-12, 12]) {
        ctx.beginPath();
        for (let step = 0; step <= 22; step += 1) {
          const t = (step / 22) * Math.PI * 3;
          const r = 1.2 + t * 1.05;
          const px = x + Math.cos(t) * r, py = -3 + Math.sin(t) * r;
          if (step === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.lineWidth = 4.5;
    } else if (hopeful) {
      for (const x of [-12, 12]) {
        ctx.fillStyle = PALETTE.white;
        ctx.beginPath();
        ctx.ellipse(x, -4, 9, 10, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = PALETTE.gold;
        ctx.beginPath();
        ctx.arc(x, -4, 4.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = PALETTE.white;
        ctx.beginPath();
        ctx.arc(x - 2, -6.5, 1.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = PALETTE.ink;
      }
    } else if (victory) {
      ctx.beginPath();
      ctx.arc(-12, -4, 7, Math.PI * 0.12, Math.PI * 0.88);
      ctx.arc(12, -4, 7, Math.PI * 0.12, Math.PI * 0.88);
      ctx.stroke();
    } else if (shocked) {
      for (const x of [-12, 12]) {
        ctx.fillStyle = PALETTE.white;
        ctx.beginPath();
        ctx.ellipse(x, -4, 8, 10, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = PALETTE.ink;
        ctx.beginPath();
        ctx.arc(x, -3, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (suspicious) {
      ctx.beginPath();
      ctx.moveTo(-20, -8);
      ctx.lineTo(-5, -5);
      ctx.moveTo(5, -4);
      ctx.lineTo(20, -9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-12, 0, 2.8, 0, Math.PI * 2);
      ctx.arc(12, 0, 2.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(-12, -3, nervous ? 4 : 3, 0, Math.PI * 2);
      ctx.arc(12, -3, nervous ? 4 : 3, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.beginPath();
    if (victory) {
      ctx.arc(0, 6, 13, 0.08 * Math.PI, 0.92 * Math.PI);
    } else if (shocked) {
      ctx.ellipse(0, 14, 7, 10, 0, 0, Math.PI * 2);
    } else if (bracing) {
      ctx.moveTo(-9, 15);
      ctx.lineTo(9, 15);
      ctx.moveTo(-6, 11);
      ctx.lineTo(-6, 19);
      ctx.moveTo(0, 11);
      ctx.lineTo(0, 19);
      ctx.moveTo(6, 11);
      ctx.lineTo(6, 19);
    } else if (hopeful) {
      ctx.arc(0, 4, 12, 0.06 * Math.PI, 0.94 * Math.PI);
    } else if (dizzy) {
      ctx.moveTo(-9, 15);
      ctx.quadraticCurveTo(-4.5, 9, 0, 15);
      ctx.quadraticCurveTo(4.5, 21, 9, 15);
    } else if (serene) {
      ctx.arc(0, 8, 8, 0.2 * Math.PI, 0.8 * Math.PI);
    } else if (defeat || nervous) {
      ctx.arc(0, 21, 10, 1.15 * Math.PI, 1.85 * Math.PI);
    } else if (suspicious) {
      ctx.moveTo(-8, 13);
      ctx.lineTo(9, 11);
    } else {
      ctx.arc(0, 7, 9, 0.16 * Math.PI, 0.84 * Math.PI);
    }
    ctx.stroke();
  }

  // A photo head is a real person's face. EVERY accent for it is drawn OUTSIDE
  // the 96 px portrait box — above the hair or clear of the cheeks — never over
  // the features. Accents authored against the 36 px stock skull land on the
  // face when reused here: that is how a gold star once sat on an eye, and how
  // victory sparkles ended up printed on the player's hair.
  drawPhotoReaction(ctx, expression) {
    this.drawPhotoAccent(ctx, expression);
  }

  drawPhotoAccent(ctx, expression) {
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 5;

    if (expression === "victory") {
      ctx.strokeStyle = PALETTE.ink;
      ctx.fillStyle = PALETTE.gold;
      ctx.lineWidth = 4;
      for (const [x, y, radius] of [[-64, -64, 12], [16, -80, 16], [66, -56, 11]]) {
        ctx.beginPath();
        for (let point = 0; point < 10; point += 1) {
          const r = point % 2 === 0 ? radius : radius * 0.42;
          const angle = -Math.PI / 2 + (point * Math.PI) / 5;
          const px = x + Math.cos(angle) * r, py = y + Math.sin(angle) * r;
          if (point === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    } else if (expression === "defeat") {
      ctx.strokeStyle = PALETTE.coral;
      ctx.lineWidth = 4.5;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * 58, -46);
        ctx.quadraticCurveTo(side * 74, -30, side * 66, -12);
        ctx.stroke();
      }
    } else if (expression === "panic" || expression === "impact") {
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 4.5;
      for (const [x1, y1, x2, y2] of [[-56, -40, -74, -52], [-60, -6, -80, -6], [56, -40, 74, -52], [60, -6, 80, -6]]) {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    } else if (expression === "nervous" || expression === "airborne") {
      // The sweat drop moves off the temple to just beyond the cheek.
      ctx.strokeStyle = PALETTE.ink;
      ctx.fillStyle = "#87e7f5";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(62, -40);
      ctx.quadraticCurveTo(78, -22, 65, -14);
      ctx.quadraticCurveTo(52, -22, 62, -40);
      ctx.fill();
      ctx.stroke();
    } else if (expression === "bracing") {
      // Danger lines stab inwards from beyond the portrait, never across it.
      ctx.strokeStyle = PALETTE.coral;
      for (const [x1, y1, x2, y2] of [[-58, -34, -76, -44], [-62, 4, -82, 4], [58, -34, 76, -44], [62, 4, 82, 4]]) {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    } else if (expression === "hopeful") {
      ctx.strokeStyle = PALETTE.gold;
      ctx.fillStyle = PALETTE.gold;
      for (const [x, y, r] of [[-40, -64, 7], [8, -76, 9], [46, -58, 6]]) {
        ctx.beginPath();
        for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
          ctx.moveTo(x, y);
          ctx.lineTo(x + dx * r, y + dy * r);
        }
        ctx.stroke();
      }
    } else if (expression === "dizzy") {
      ctx.strokeStyle = PALETTE.violetBright;
      ctx.lineWidth = 4;
      const wobble = Math.sin(this.time * 9) * 0.5;
      for (const [x, y, r] of [[-34, -66, 10], [6, -74, 12], [42, -62, 9]]) {
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 0.42, wobble, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (expression === "serene") {
      ctx.strokeStyle = PALETTE.mint;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(0, -66, 34, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // These accents are positioned against the 36 px stock skull. A custom head is
  // a photo of a real person drawn at CUSTOM_HEAD_SCALE, so anything authored for
  // the stock head lands on the player's face: the star sat on an eye. Accents
  // that only make sense as drawn features are dropped for a photo head, and the
  // rest move clear of it. Personality still reads from the torso badge, the
  // cape and the hair bun.
  drawPersonalityFront(ctx, personality) {
    // A photo head gets no front accent at all. Moving the star off the face was
    // not enough: parked beside a real head it reads as a stray sprite, not as
    // character. Personality still shows in the cape, the torso badge and the
    // hair bun, which are drawn on the body where they belong.
    if (this.faceImage) return;
    if (personality === Personality.DRAMA_QUEEN) {
      const centreX = 24;
      const centreY = -40;
      const outer = 12;
      ctx.fillStyle = PALETTE.gold;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let point = 0; point < 10; point += 1) {
        const radius = point % 2 === 0 ? outer : outer * 0.42;
        const angle = -Math.PI * 0.5 + (point * Math.PI) / 5;
        const x = centreX + Math.cos(angle) * radius;
        const y = centreY + Math.sin(angle) * radius;
        if (point === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    if (personality === Personality.ZEN) {
      ctx.strokeStyle = PALETTE.coral;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-28, -25);
      ctx.quadraticCurveTo(0, -17, 28, -25);
      ctx.stroke();
    }
  }

  drawSpeechBubble(ctx, anchorX, layout, text) {
    const { x, y, width, side, alpha } = layout;
    const up = side === "below";
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.shadowColor = "rgba(15,10,27,0.30)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 5;
    // Below the hero the box drops 11 px so its pointer, now on top, reaches up.
    const boxY = up ? y + 11 : y;
    roundedRect(ctx, x, boxY, width, 39, 16);
    ctx.fillStyle = PALETTE.cream;
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.beginPath();
    const pointerX = clamp(anchorX, x + 24, x + width - 24);
    if (up) {
      ctx.moveTo(pointerX - 9, boxY + 3);
      ctx.lineTo(pointerX, boxY - 11);
      ctx.lineTo(pointerX + 8, boxY + 3);
    } else {
      ctx.moveTo(pointerX - 9, y + 36);
      ctx.lineTo(pointerX, y + 50);
      ctx.lineTo(pointerX + 8, y + 36);
    }
    ctx.fill();
    ctx.stroke();
    ctx.shadowColor = "transparent";
    ctx.fillStyle = PALETTE.ink;
    ctx.font = "900 12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x + width * 0.5, boxY + 20);
    ctx.restore();
  }


  // Shown only while the next shot is being prepared: during flight it would
  // just clutter the screen the player is reading.
  drawGhostPath(ctx) {
    const aiming = this.model.phase === GamePhase.READY || this.model.phase === GamePhase.AIMING;
    if (!this.ghost || !aiming) return;
    const { path, end, won } = this.ghost;
    ctx.save();
    ctx.setLineDash([3, 13]);
    ctx.lineCap = "round";
    ctx.lineWidth = 4;
    ctx.strokeStyle = won ? "rgba(92, 225, 189, 0.5)" : "rgba(255, 245, 217, 0.42)";
    ctx.beginPath();
    ctx.moveTo(path[0].x, path[0].y);
    for (let index = 1; index < path.length; index += 1) ctx.lineTo(path[index].x, path[index].y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = won ? "rgba(92, 225, 189, 0.75)" : "rgba(255, 96, 120, 0.75)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(end.x, end.y, 13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(end.x - 7, end.y - 7);
    ctx.lineTo(end.x + 7, end.y + 7);
    ctx.moveTo(end.x + 7, end.y - 7);
    ctx.lineTo(end.x - 7, end.y + 7);
    ctx.stroke();
    ctx.restore();
  }

  drawSpeedTrail(ctx) {
    if (this.trail.length < 2) return;
    ctx.save();
    ctx.lineCap = "round";
    for (let index = 1; index < this.trail.length; index += 1) {
      const previous = this.trail[index - 1];
      const point = this.trail[index];
      const life = clamp(1 - point.age / 0.75, 0, 1);
      const taper = life * life;
      ctx.beginPath();
      ctx.moveTo(previous.x, previous.y);
      ctx.lineTo(point.x, point.y);
      ctx.strokeStyle = `rgba(255,131,48,${0.19 * taper})`;
      ctx.lineWidth = 1 + 20 * taper;
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,205,83,${0.72 * taper})`;
      ctx.lineWidth = 1 + 10 * taper;
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,253,225,${0.94 * life})`;
      ctx.lineWidth = 0.5 + 4 * taper;
      ctx.stroke();
    }
    ctx.restore();
  }

  spawnLandingPuff(x, y, count) {
    for (let index = 0; index < count; index += 1) {
      const side = index % 2 === 0 ? 1 : -1;
      this.particles.push({
        kind: "circle",
        x: x + side * (6 + this.random() * 16),
        y: y + (this.random() - 0.5) * 10,
        velocity: { x: side * (40 + this.random() * 70), y: -30 - this.random() * 45 },
        gravity: 120,
        size: 4 + this.random() * 6,
        color: PALETTE.cream,
        age: 0,
        life: 0.34 + this.random() * 0.2,
        rotation: 0,
        spin: 0,
      });
    }
  }

  spawnDust(x, y, count) {
    for (let index = 0; index < count; index += 1) {
      this.particles.push({
        kind: "circle",
        x: x + (this.random() - 0.5) * 28,
        y: y + (this.random() - 0.5) * 20,
        velocity: { x: -70 - this.random() * 90, y: -25 + (this.random() - 0.5) * 80 },
        gravity: 50,
        size: 4 + this.random() * 7,
        color: PALETTE.cream,
        age: 0,
        life: 0.38 + this.random() * 0.24,
        rotation: 0,
        spin: 0,
      });
    }
  }

  spawnImpact(x, y, count, normal = null) {
    const colors = [PALETTE.gold, PALETTE.coral, PALETTE.cream, PALETTE.mint];
    for (let index = 0; index < count; index += 1) {
      const angle = sprayAngle(this.random, normal);
      const speed = 90 + this.random() * 340;
      this.particles.push({
        kind: index % 3 === 0 ? "spark" : "circle",
        x,
        y,
        velocity: { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed },
        gravity: 520,
        size: 4 + this.random() * 9,
        color: colors[index % colors.length],
        age: 0,
        life: 0.35 + this.random() * 0.52,
        rotation: angle,
        spin: (this.random() - 0.5) * 14,
      });
    }
  }

  // A block that breaks comes apart into chips of its own material, thrown
  // outward and down with the same floor and seeded random as every effect.
  spawnDebris(piece) {
    const colour = BLOCK_COLOURS[piece.material] ?? BLOCK_COLOURS.wood;
    const count = piece.target ? 22 : Math.round(8 + (piece.width * piece.height) / 260);
    for (let index = 0; index < Math.min(count, 26); index += 1) {
      const angle = -Math.PI * (0.1 + this.random() * 0.8);
      const speed = 120 + this.random() * 320;
      this.particles.push({
        kind: piece.material === "glass" ? "spark" : "confetti",
        x: piece.x + (this.random() - 0.5) * piece.width * 0.8,
        y: piece.y + (this.random() - 0.5) * piece.height * 0.8,
        velocity: { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed },
        gravity: 900,
        size: 4 + this.random() * (piece.material === "stone" ? 9 : 6),
        color: index % 3 === 0 ? colour.edge : colour.fill,
        age: 0,
        life: 0.9 + this.random() * 0.7,
        rotation: this.random() * Math.PI,
        spin: (this.random() - 0.5) * 16,
      });
    }
    this.shake = Math.max(this.shake, piece.material === "stone" ? 6 : 3);
    if (this.particles.length > 140) this.particles.splice(0, this.particles.length - 140);
  }

  spawnConfetti(x, y, count) {
    const colors = [PALETTE.gold, PALETTE.coral, PALETTE.mint, PALETTE.violetBright, PALETTE.cream];
    for (let index = 0; index < count; index += 1) {
      const angle = -Math.PI * (0.15 + this.random() * 0.7);
      const speed = 170 + this.random() * 460;
      this.particles.push({
        kind: "confetti",
        x: x + (this.random() - 0.5) * 40,
        y: y + (this.random() - 0.5) * 35,
        velocity: { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed },
        gravity: 430,
        size: 6 + this.random() * 8,
        color: colors[index % colors.length],
        age: 0,
        life: 1.2 + this.random() * 1.3,
        rotation: this.random() * Math.PI,
        spin: (this.random() - 0.5) * 12,
        // Paper in air: terminal speed ~gravity/drag, about 200 px/s, and a
        // sideways wander so it drifts down instead of dropping.
        drag: 2.1,
        sway: 260,
        flutter: 5 + this.random() * 4,
        phase: this.random() * Math.PI * 2,
      });
    }
  }

  // A third of all shots leave the frame — 34% past the right edge, 16% over
  // the top — and while they are out there the player has nothing to look at.
  // Measured over 12 672 shots on the real solver: median 1.58s out of sight,
  // 3.76s at the 90th percentile. This pins the hero to the edge he left by,
  // facing the way he went, so the flight stays readable and a miss still
  // teaches something.
  drawOffscreenMarker(ctx) {
    if (this.model.phase !== GamePhase.FLYING) return;
    const marker = edgeMarker(this.model.avatarPosition, this.viewport);
    if (!marker) return;
    // Further away reads as smaller, so distance is legible without a number.
    // The floor matters more than the ceiling: a phone renders the world at
    // about half scale, so a 17 px badge would arrive as 9 CSS px and read as
    // a speck. The smallest this gets is 12 px on the smallest screen.
    const closeness = clamp(1 - marker.distance / 900, 0.45, 1);
    const radius = 22 * closeness + 12;

    ctx.save();
    ctx.translate(marker.x, marker.y);

    // The pointer sits outside the badge, aimed the way he went.
    ctx.save();
    ctx.rotate(marker.angle);
    ctx.beginPath();
    ctx.moveTo(radius + 17, 0);
    ctx.lineTo(radius + 2, -11);
    ctx.lineTo(radius + 2, 11);
    ctx.closePath();
    strokeFill(ctx, PALETTE.coral, PALETTE.ink, 4);
    ctx.restore();

    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    strokeFill(ctx, PALETTE.cream, PALETTE.ink, 4);

    if (this.faceImage) {
      // The player's own face peeking in from the edge, clipped to the badge.
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, radius - 3, 0, Math.PI * 2);
      ctx.clip();
      const size = (radius - 3) * 2.4;
      ctx.drawImage(this.faceFor(this.model.expression), -size / 2, -size / 2 - radius * 0.12, size, size);
      ctx.restore();
    } else {
      ctx.fillStyle = PALETTE.ink;
      ctx.beginPath();
      ctx.arc(-radius * 0.28, -radius * 0.12, radius * 0.12, 0, Math.PI * 2);
      ctx.arc(radius * 0.28, -radius * 0.12, radius * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(0, radius * 0.1, radius * 0.34, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawParticles(ctx) {
    ctx.save();
    for (const particle of this.particles) {
      const alpha = clamp(1 - particle.age / particle.life, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = particle.color;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2;
      ctx.save();
      ctx.translate(particle.x, particle.y);
      ctx.rotate(particle.rotation);
      if (particle.kind === "circle") {
        ctx.beginPath();
        ctx.arc(0, 0, particle.size * alpha, 0, Math.PI * 2);
        ctx.fill();
      } else if (particle.kind === "spark") {
        ctx.beginPath();
        ctx.moveTo(-particle.size * 1.7, -2);
        ctx.lineTo(particle.size * 1.7, 0);
        ctx.lineTo(-particle.size * 1.7, 2);
        ctx.closePath();
        ctx.fill();
      } else {
        // A flake turning over shows its edge: the width breathes with the
        // flutter, which is most of what makes paper read as paper.
        const face = particle.flutter ? Math.max(0.15, Math.abs(Math.cos(particle.age * particle.flutter * 1.3 + particle.phase))) : 1;
        const w = particle.size * face;
        ctx.fillRect(-w * 0.5, -particle.size * 0.8, w, particle.size * 1.6);
        ctx.strokeRect(-w * 0.5, -particle.size * 0.8, w, particle.size * 1.6);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  drawCallouts(ctx) {
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const callout of this.callouts) {
      const progress = callout.age / callout.life;
      const scale = progress < 0.18 ? lerp(0.55, 1.14, progress / 0.18) : lerp(1.14, 0.92, (progress - 0.18) / 0.82);
      ctx.save();
      ctx.translate(callout.x, callout.y - progress * 27);
      ctx.rotate(callout.angle);
      ctx.scale(scale, scale);
      ctx.globalAlpha = clamp(1 - Math.max(0, progress - 0.67) / 0.33, 0, 1);
      // Block points are small and white, so a collapse reads as a shower of
      // numbers without drowning the words that matter.
      ctx.font = callout.points ? "900 22px Impact, system-ui, sans-serif" : "900 33px Impact, system-ui, sans-serif";
      ctx.lineJoin = "round";
      ctx.lineWidth = callout.points ? 6 : 9;
      ctx.strokeStyle = PALETTE.ink;
      ctx.strokeText(callout.text, 0, 0);
      ctx.fillStyle = callout.failure ? PALETTE.coral : callout.points ? PALETTE.cream : PALETTE.gold;
      ctx.fillText(callout.text, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  drawWorldHints(ctx) {
    if (this.model.phase !== GamePhase.READY) return;
    if (this.model.level.number > 1 && this.model.hintStage < 3) return;
    ctx.save();
    const pulse = 0.72 + Math.sin(this.time * 4) * 0.18;
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 4;
    ctx.setLineDash([9, 8]);
    ctx.globalAlpha = pulse;
    ctx.beginPath();
    const hintRadius = this.faceImage ? this.model.avatarGrabRadius : this.model.avatarRadius + 15;
    const hintLift = this.faceImage ? -9 : 0;
    const held = this.heroPosition();
    ctx.arc(held.x, held.y + hintLift, hintRadius, 0, Math.PI * 2);
    ctx.stroke();

    const tutorial = this.model.level.tutorial;
    const activeHint = this.model.activeHint;
    const showFirstGuide = this.model.mode === GameMode.QUICK && this.model.attempts === 0 && tutorial?.pull;
    const showHintGuide = this.model.hintStage === 3 && activeHint?.pull;
    const pullGuide = showFirstGuide ? tutorial.pull : showHintGuide ? activeHint.pull : null;
    const showPullGuide = Boolean(pullGuide);
    if (showPullGuide) {
      const anchor = this.model.anchor;
      const pull = pullGuide;
      const goal = this.model.goalCentre;
      const goalRadius = this.model.level.goal.shape === "circle" ? this.model.level.goal.radius + 10 : 62;
      ctx.globalAlpha = 0.44 + Math.sin(this.time * 4) * 0.12;
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 6;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(goal.x, goal.y, goalRadius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalAlpha = 0.86;
      ctx.strokeStyle = PALETTE.coral;
      ctx.lineWidth = 5;
      ctx.setLineDash([11, 9]);
      ctx.beginPath();
      ctx.moveTo(anchor.x - 12, anchor.y + 10);
      ctx.lineTo(pull.x, pull.y);
      ctx.stroke();

      const angle = Math.atan2(pull.y - anchor.y, pull.x - anchor.x);
      ctx.setLineDash([]);
      ctx.fillStyle = PALETTE.coral;
      ctx.beginPath();
      ctx.moveTo(pull.x, pull.y);
      ctx.lineTo(pull.x - Math.cos(angle - 0.55) * 20, pull.y - Math.sin(angle - 0.55) * 20);
      ctx.lineTo(pull.x - Math.cos(angle + 0.55) * 20, pull.y - Math.sin(angle + 0.55) * 20);
      ctx.closePath();
      ctx.fill();

      if (this.model.hintStage >= 3 && activeHint?.pull) {
        const path = this.model.trajectoryForPull(activeHint.pull, 28);
        ctx.globalAlpha = 0.8;
        ctx.fillStyle = PALETTE.mint;
        for (let index = 0; index < path.length; index += 1) {
          const dot = path[index];
          ctx.beginPath();
          ctx.arc(dot.x, dot.y, Math.max(3, 7 - index * 0.11), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const travel = 0.12 + ((this.time * 0.58) % 1) * 0.88;
      const fingerX = lerp(anchor.x, pull.x, travel);
      const fingerY = lerp(anchor.y, pull.y, travel);
      ctx.globalAlpha = 0.94 - travel * 0.2;
      ctx.fillStyle = PALETTE.white;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(fingerX, fingerY, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.setLineDash([]);
    ctx.globalAlpha = showPullGuide ? 0.96 : pulse;
    ctx.fillStyle = PALETTE.cream;
    const labelX = showPullGuide ? 276 : 270;
    const labelWidth = showPullGuide ? 206 : 184;
    roundedRect(ctx, labelX, 342, labelWidth, 40, 17);
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `900 ${showPullGuide ? 15 : 11}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const hintText = showPullGuide
      ? showHintGuide
        ? this.model.hintStage >= 3 ? "PEŁNY TOR ODKRYTY" : "KIERUNEK ODKRYTY ↙"
        : "CIĄGNIJ TUTAJ ↙"
      : this.model.canAim()
        ? "ZŁAP · NACIĄGNIJ · PUŚĆ"
        : "NAJPIERW ONE MOVE";
    ctx.fillText(hintText, labelX + labelWidth * 0.5, 362);
    ctx.restore();
  }

  drawVignette(ctx) {
    // Drawn across everything the player can see, not just the authored
    // 1280x640. Stopping at the world edge put a hard darkening seam exactly on
    // the boundary, which is the frame around the board this release removes.
    const ox = this.viewport.bleedX;
    const oy = this.viewport.bleedY;
    const outer = 760 + Math.max(ox, oy) * 0.9;
    const gradient = ctx.createRadialGradient(640, 300, 210 + ox * 0.2, 640, 300, outer);
    gradient.addColorStop(0, "rgba(15, 10, 28, 0)");
    gradient.addColorStop(0.73, "rgba(15, 10, 28, 0.03)");
    gradient.addColorStop(1, "rgba(15, 10, 28, 0.28)");
    ctx.fillStyle = gradient;
    ctx.fillRect(-ox, -oy, WORLD.width + ox * 2, WORLD.height + oy * 2);
  }

  drawImageCover(ctx, image, x, y, width, height) {
    const imageRatio = image.width / image.height;
    const targetRatio = width / height;
    let sourceX = 0;
    let sourceY = 0;
    let sourceWidth = image.width;
    let sourceHeight = image.height;
    if (imageRatio > targetRatio) {
      sourceWidth = image.height * targetRatio;
      sourceX = (image.width - sourceWidth) * 0.5;
    } else {
      sourceHeight = image.width / targetRatio;
      sourceY = (image.height - sourceHeight) * 0.5;
    }
    ctx.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, x, y, width, height);
  }
}
