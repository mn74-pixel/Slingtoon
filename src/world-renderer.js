// Lightweight vector art for the travel chapters. Decorative silhouettes stay
// behind the gameplay wash; interactive geometry is drawn by interactions-renderer.
import { ball, clouds as skyClouds, finishScene, glow, hills, linear, nebula, planet, planks, shafts, shape, sky, slab, softShadow, stars, strip, stroke, sun, volume, water } from "./scenery.js?v=0.54.0";
const C = { ink: "#19142d", cream: "#fff5d9", mint: "#5ce1bd", coral: "#ff6078", gold: "#ffd35f", violet: "#a28bff", teal: "#2cae9d" };
const TAU = Math.PI * 2;
// Decoration and gameplay used the same hard ink outline, so a painted parasol
// read exactly like a solid obstacle. Scenery now strokes in a muted tint while
// goals and colliders keep full ink — the outline itself says what is real.
const DECOR_STROKE = "rgba(25, 20, 45, 0.34)";
let outline = C.ink;

// How far past the authored 1280x640 the scenery must reach. A screen wider than
// 2:1 reveals world the scenes never painted; the old answer was a second,
// zoomed, blurred copy of the scene in the margin, which read as a band because
// the SCALE and SHARPNESS broke at the world edge — not because it was darker.
// Bands, gradients and horizons now simply extend, so the picture is one drawing
// from edge to edge. Props stay inside 0..1280: they carry the gameplay reading,
// and the margin does not exist at 2:1 or on an iPad.
let bleed = { left: 0, right: 0, top: 0, bottom: 0 };
export function setSceneBleed(left = 0, right = 0, top = 0, bottom = 0) {
  bleed = { left: Math.max(0, left), right: Math.max(0, right), top: Math.max(0, top), bottom: Math.max(0, bottom) };
}
const spanX = () => -bleed.left;
const spanW = () => 1280 + bleed.left + bleed.right;
// A horizontal band of scenery (sea, quay, floor) drawn across everything visible.
function band(ctx, y, height, fill) { ctx.fillStyle = fill; ctx.fillRect(spanX(), y, spanW(), height); }
// A ground silhouette: the authored profile, carried out flat to both edges and
// closed below the bottom of the screen.
function ground(ctx, points, fill) {
  const first = points[0], last = points[points.length - 1];
  path(ctx, [[spanX(), first[1]], ...points, [spanX() + spanW(), last[1]], [spanX() + spanW(), 640 + bleed.bottom], [spanX(), 640 + bleed.bottom]], fill, 0);
}
function finish(ctx, fill, width = 5, stroke = outline) { ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = stroke; ctx.lineWidth = width; if (width) ctx.stroke(); }
// Goals and companions get the same light from above as everything else. Tiny
// parts (eyes, dots) and shadows stay flat.
function lit(ctx, fill, width, top, height) { if (width) { ctx.fillStyle = fill; ctx.fill(); if (height > 16) volume(ctx, top, height, .8); ctx.strokeStyle = outline; ctx.lineWidth = width; ctx.stroke(); } else finish(ctx, fill, width); }
function box(ctx, x, y, w, h, fill, r = 12, width = 5) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); lit(ctx, fill, width, y, h); }
function oval(ctx, x, y, rx, ry, fill, width = 5) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); lit(ctx, fill, width, y - ry, ry * 2); }
function path(ctx, points, fill, width = 5) { ctx.beginPath(); points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); const ys = points.map((point) => point[1]), top = Math.min(...ys); lit(ctx, fill, width, top, Math.max(...ys) - top); }
function line(ctx, points, color = C.ink, width = 5) { ctx.beginPath(); points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); }
function text(ctx, value, x, y, size = 16, color = C.cream) { ctx.fillStyle = color; ctx.font = `900 ${size}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.fillText(value, x, y); }
function eyes(ctx, x = 0, y = 0, happy = false, size = 5) {
  if (happy) {
    line(ctx, [[x - 17, y + 2], [x - 11, y - 4], [x - 5, y + 2]], C.ink, 4);
    line(ctx, [[x + 5, y + 2], [x + 11, y - 4], [x + 17, y + 2]], C.ink, 4);
  } else { oval(ctx, x - 11, y, size, size + 1, C.ink, 0); oval(ctx, x + 11, y, size, size + 1, C.ink, 0); }
  ctx.beginPath(); ctx.arc(x, y + 9, 10, .1, Math.PI - .1); ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.stroke();
}
// Eight missions share a chapter, so each one gets its own hour of the day and
// its own arrangement of scenery. Without this the whole chapter reads as one
// level replayed eight times.
const pick = (variant, list) => list[variant % list.length];
function palm(ctx, x, y, lean) {
  const px = x + lean * .8, py = y - 235;
  softShadow(ctx, x, y + 2, 58, 9);
  ctx.beginPath(); ctx.moveTo(x - 13, y + 3); ctx.quadraticCurveTo(x + lean * .9 - 9, y - 120, px - 7, py); ctx.lineTo(px + 7, py); ctx.quadraticCurveTo(x + lean * .9 + 11, y - 120, x + 14, y + 3); ctx.closePath();
  ctx.fillStyle = linear(ctx, x - 14 + lean * .5, 0, x + 16 + lean * .5, 0, [[0, "#d39a72"], [1, "#7d5058"]]); ctx.fill();
  for (let i = 1; i < 11; i++) { const t = i / 11, bx = x + lean * (1.5 * t - .7 * t * t); stroke(ctx, [[bx - 9 + t * 3, y - t * 235], [bx + 9 - t * 3, y - t * 235 + 4]], "rgba(70, 36, 56, .3)", 2.4); }
  for (const [reach, rise, fall, tint] of [[-128, -40, 62, "#2f8f77"], [128, -40, 62, "#2f8f77"], [-140, -70, 14, "#44aa86"], [140, -70, 14, "#44aa86"], [-86, -104, -30, "#62c594"], [92, -104, -30, "#62c594"]]) {
    ctx.beginPath(); ctx.moveTo(px, py - 3); ctx.quadraticCurveTo(px + reach * .5, py + rise, px + reach, py + fall); ctx.quadraticCurveTo(px + reach * .5, py + rise + 36, px, py + 7); ctx.closePath(); ctx.fillStyle = tint; ctx.fill();
    ctx.strokeStyle = "rgba(230, 255, 214, .4)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(px + reach * .5, py + rise + 12, px + reach * .93, py + fall - 1); ctx.stroke();
  }
  ball(ctx, px - 8, py + 9, 9, "#9c6455", 2); ball(ctx, px + 9, py + 11, 9, "#8a5550", 2);
}
function coral(ctx, x, y, color, size = 1) {
  ctx.save(); ctx.translate(x, y); ctx.scale(size, size); ctx.lineCap = "round"; ctx.lineJoin = "round";
  const limbs = [[[[0, 0], [0, -110], [18, -140]], 17], [[[0, -45], [-37, -65], [-42, -105]], 14], [[[0, -70], [40, -93], [43, -130]], 12], [[[-39, -84], [-58, -112]], 9], [[[42, -108], [62, -124]], 8]];
  softShadow(ctx, 0, 2, 44, 8);
  for (const [points, width] of limbs) stroke(ctx, points, color, width);
  ctx.globalAlpha = .4; for (const [points, width] of limbs) stroke(ctx, points.map(([px, py]) => [px - width * .2, py - 1]), "#ffe6dc", width * .26);
  ctx.restore();
}
function fish(ctx, x, y, scale, color, happy = false) {
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
  path(ctx, [[35, -5], [70, -32], [70, 30]], color);
  oval(ctx, 0, 0, 46, 30, color); path(ctx, [[-8, -23], [8, -47], [23, -19]], color, 3);
  eyes(ctx, -12, -3, happy, 4); ctx.restore();
}
export function drawCampaignScene(ctx, level) {
  const variant = level.visual?.variant ?? 0, scene = level.scene;
  ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
  outline = DECOR_STROKE;
  const view = { x: spanX(), w: spanW(), top: -bleed.top, bottom: 640 + bleed.bottom };
  if (scene === "beach") {
    const [skyTop, skyMid, skyLow, seaFar, seaNear, sandTop, sandLow, cloudShade] = pick(variant, [
      ["#3fa9e0", "#93d8ee", "#fdeccb", "#3fb4c6", "#1f8fae", "#f7dca4", "#d9a56c", "#cfe3f2"],
      ["#54b8e6", "#a9e2ee", "#fff2d6", "#4fc3c8", "#2a9ab2", "#fae2b2", "#dcae76", "#d5e8f2"],
      ["#6a5fb0", "#f08c84", "#ffd79a", "#b77d95", "#6f6496", "#f3c08c", "#b9785f", "#d98f9c"],
      ["#2f97d3", "#7fcfe6", "#f9e5c2", "#35a9c2", "#1c82a6", "#f2d298", "#cf985f", "#c4dcf0"],
    ]);
    sky(ctx, view, [[0, skyTop], [0.6, skyMid], [1, skyLow]], 345);
    const sunX = pick(variant, [1120, 960, 330, 1190]), sunY = pick(variant, [120, 96, 205, 112]);
    sun(ctx, sunX, sunY, 42, variant % 4 === 2 ? "255, 214, 150" : "255, 238, 176");
    skyClouds(ctx, view, pick(variant, [[[215, 128, .95], [600, 92, .62], [860, 188, .5]], [[330, 104, .8], [700, 170, .56], [1190, 150, .9]], [[640, 120, .85], [1040, 170, .7], [120, 96, .55]], [[180, 170, .7], [520, 96, 1], [900, 150, .55]]]), variant % 4 === 2 ? "#ffd9b8" : "#ffffff", cloudShade);
    const seaTop = 325 + pick(variant, [0, 16, -12, 8]);
    // Two islands the colour of the air between here and there.
    hills(ctx, { ...view, bottom: seaTop }, seaTop + 6, 34, 118, variant * 1.7, skyMid, seaFar);
    water(ctx, view, seaTop, 500, seaFar, seaNear, "255, 255, 245", sunX);
    if (!level.towers) {
      const boatX = pick(variant, [560, 700, 860, 470]);
      shape(ctx, [[boatX - 2, seaTop - 50], [boatX - 2, seaTop + 6], [boatX - 40, seaTop + 6]], "#fff7e6", 1.5); shape(ctx, [[boatX + 3, seaTop - 38], [boatX + 3, seaTop + 6], [boatX + 28, seaTop + 6]], "#ff9f8e", 1.5);
      shape(ctx, [[boatX - 44, seaTop + 9], [boatX + 36, seaTop + 9], [boatX + 23, seaTop + 23], [boatX - 32, seaTop + 23]], "#a9617a", 1.5);
    }
    // Surf where the water meets the sand, then the dune itself.
    ground(ctx, [[0, 470], [260, 443], [560, 477], [830, 461], [1280, 470]], "rgba(255, 255, 250, .8)");
    ground(ctx, [[0, 480], [260, 452], [560, 486], [830, 470], [1280, 480]], linear(ctx, 0, 455, 0, 640, [[0, sandTop], [1, sandLow]]));
    for (let i = Math.floor(spanX() / 74); i * 74 < spanX() + spanW(); i++) { oval(ctx, i * 74 + (i * 31 & 31), 512 + (i * 43 & 63), 3 + (i & 3), 2, i % 3 ? "rgba(140, 86, 70, .25)" : "rgba(255, 255, 255, .5)", 0); }
    for (const [x, y, lean] of pick(variant, [
      [[1200, 480, -40], [72, 400, 25]], [[1160, 492, -26], [118, 414, 18], [995, 470, -14]],
      [[60, 396, 30]], [[1215, 474, -44], [150, 420, 22]],
    ])) palm(ctx, x, y, lean);
    const hutX = pick(variant, [915, 840, 960, 890]);
    // Decorative words sit at gameplay altitude and compete for the player's
    // reading, so the hut keeps its silhouette and loses its sign.
    // Behind a fort, a hut reads as one more block of it: forts go without.
    if (!level.towers) {
      softShadow(ctx, hutX + 78, 484, 118, 15); slab(ctx, hutX, 355, 155, 128, "#8fc7c9", 7);
      for (let i = 0; i < 6; i++) { ctx.fillStyle = i % 2 ? "rgba(255,255,255,.4)" : "rgba(255,255,255,0)"; ctx.fillRect(hutX + 3 + i * 25, 358, 25, 122); }
      slab(ctx, hutX + 24, 386, 107, 44, "#4b5d86", 5); slab(ctx, hutX + 12, 428, 131, 11, "#fff0d2", 3);
      shape(ctx, [[hutX - 22, 357], [hutX + 77, 298], [hutX + 177, 357]], "#f0a47c");
    }
    const parasolX = 215 + variant * 26;
    softShadow(ctx, parasolX + 72, 470, 70, 9); stroke(ctx, [[parasolX + 65, 468], [parasolX + 88, 332]], "#c9a792", 6);
    for (let i = 0; i < 4; i++) shape(ctx, [[parasolX + 92, 306], [parasolX - 6 + i * 44, 352 + i * 6], [parasolX + 38 + i * 44, 358 + i * 6]], i % 2 ? "#fff1d8" : "#e68497", 1.5);
  } else if (scene === "reef" || scene === "wreck") {
    const isReef = scene === "reef";
    const [top, mid, bottom, sandTop, sandLow] = isReef
      ? pick(variant, [["#58d3d6", "#2497b8", "#17578f", "#d9c6a2", "#6d6f8c"], ["#4ec9d2", "#1f8bb0", "#154f86", "#d2c09f", "#666a89"], ["#6adbd2", "#2ea3b5", "#1d6391", "#decaa4", "#737590"], ["#48bfd3", "#1c80ab", "#13477e", "#cbbc9f", "#5f6687"]])
      : pick(variant, [["#4a9cc4", "#2c5f96", "#232d66", "#9a93a4", "#3f3d66"], ["#4392bb", "#28568c", "#1f285e", "#928c9f", "#39385f"], ["#55a8c9", "#336b9e", "#29356f", "#a29aa8", "#45436c"], ["#3b86b3", "#244d84", "#1b2356", "#89849a", "#343459"]]);
    sky(ctx, view, [[0, top], [0.5, mid], [1, bottom]], 610);
    glow(ctx, pick(variant, [760, 520, 900, 640]), view.top - 20, 520, "214, 255, 246", isReef ? .5 : .3);
    const shaftLean = pick(variant, [195, 150, 245, 120]);
    shafts(ctx, view, [[60, 90, shaftLean], [330, 48, shaftLean * .9], [560, 120, shaftLean * .75], [860, 60, shaftLean * .6], [1090, 100, shaftLean * .5]], 575, "226, 255, 246", isReef ? .2 : .13);
    hills(ctx, view, 520, 92, 128, variant * 1.3 + 1, `rgba(30, 88, 138, ${isReef ? .5 : .55})`, "rgba(20, 52, 104, .5)");
    hills(ctx, view, 560, 74, 84, variant * 2.1, isReef ? "rgba(26, 92, 128, .75)" : "rgba(34, 50, 104, .8)", "rgba(24, 44, 92, .7)");
    if (scene === "wreck") {
      ctx.save(); ctx.translate(615 + pick(variant, [0, -70, 55, -25]), 395); ctx.rotate(pick(variant, [-.08, .06, -.13, .02]));
      shape(ctx, [[-285, -112], [262, -112], [232, 150], [-196, 150]], "#51517f");
      for (let i = 0; i < 5; i++) stroke(ctx, [[-268 + i * 12, -72 + i * 46], [254 - i * 5, -72 + i * 46]], "rgba(24, 20, 60, .3)", 3);
      slab(ctx, -150, -196, 250, 88, "#5f5b88", 12); slab(ctx, 40, -262, 46, 72, "#6e5474", 6); slab(ctx, 36, -270, 54, 14, "#8a6b80", 4);
      for (const x of [-116, -46, 24]) { slab(ctx, x, -176, 48, 40, "#2c3a69", 8); ctx.fillStyle = "rgba(255, 214, 130, .34)"; ctx.fillRect(x + 7, -169, 15, 26); }
      for (const x of [-190, -95, 0, 95, 180]) { ball(ctx, x, -20, 25, "#7c7597"); ball(ctx, x, -20, 17, "#27335f", 1.5); ctx.strokeStyle = "rgba(160, 230, 240, .4)"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, -20, 11, 3.4, 4.6); ctx.stroke(); }
      text(ctx, "HOTEL PLUSK", -8, 52, 24, "rgba(230, 214, 226, .4)");
      shape(ctx, [[84, 74], [128, 58], [168, 86], [152, 118], [104, 122]], "#242552", 2);
      ctx.restore();
    } else {
      const shoal = pick(variant, [4, 6, 3, 5]);
      for (let i = 0; i < shoal; i++) fish(ctx, 350 + i * 145 - variant * 22, 130 + i % 2 * 50 + variant * 9, .35, "#5fb3c2");
      for (const [x, y, r] of [[470, 556, 74], [545, 572, 58], [706, 568, 66]]) { ctx.beginPath(); ctx.ellipse(x, y, r, r * .72, 0, Math.PI, 0); ctx.closePath(); ctx.fillStyle = "#3b7f9d"; ctx.fill(); volume(ctx, y - r * .72, r * .72); }
    }
    ground(ctx, [[0, 552], [200, 535], [425, 568], [765, 544], [1030, 556], [1280, 540]], linear(ctx, 0, 535, 0, 640, [[0, sandTop], [1, sandLow]]));
    for (const [x, y, tint, size] of pick(variant, [
      [[80, 555, "#b8618f", 1.3], [1180, 550, "#e0826f", 1.55], [930, 576, "#4fae9e", .8]],
      [[145, 560, "#e0826f", 1.1], [1215, 545, "#b8618f", 1.4]],
      [[40, 548, "#4fae9e", 1.5], [1100, 566, "#b8618f", .95], [835, 572, "#e0826f", 1.15]],
      [[210, 570, "#b8618f", .9], [1240, 552, "#4fae9e", 1.45]],
    ])) coral(ctx, x, y, tint, size);
    for (const [x, tall] of [[24, 120], [52, 84], [1012, 74], [1034, 104], [1262, 138]]) { ctx.beginPath(); ctx.moveTo(x - 7, 580); ctx.bezierCurveTo(x - 24, 580 - tall * .4, x + 20, 580 - tall * .6, x + (variant % 2 ? 14 : -10), 575 - tall); ctx.bezierCurveTo(x + 32, 580 - tall * .5, x - 6, 580 - tall * .3, x + 9, 580); ctx.closePath(); ctx.fillStyle = isReef ? "#2f9a86" : "#356f86"; ctx.fill(); volume(ctx, 575 - tall, tall, .7); }
    for (let i = 0; i < 20; i++) { const x = (i * (109 + variant * 13) + 47) % 1280, y = (i * 67 + 100 + variant * 23) % 500, r = 3 + i % 6; ctx.strokeStyle = "rgba(226, 255, 252, .38)"; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke(); oval(ctx, x - r * .3, y - r * .3, r * .26, r * .26, "rgba(255, 255, 255, .6)", 0); }
  } else if (scene === "harbour") {
    const [skyTop, skyMid, skyLow, seaFar, seaNear, far] = pick(variant, [
      ["#5a6fc0", "#e59aa8", "#ffd9a0", "#d99a98", "#4a7f9e", "#9d86b4"], ["#4c5fb0", "#c98bb4", "#ffc7a0", "#c08aa0", "#3f6f96", "#8a78ae"],
      ["#58a5dc", "#b5dcec", "#fff0cf", "#7fc3cf", "#3a8bab", "#8fb4cf"], ["#3f4f9c", "#b0709c", "#ff9f86", "#b06f8c", "#365f88", "#74639c"],
    ]);
    sky(ctx, view, [[0, skyTop], [0.62, skyMid], [1, skyLow]], 420);
    const sunX = pick(variant, [980, 860, 1130, 760]), dusk = variant % 4 !== 2;
    sun(ctx, sunX, dusk ? 318 : 128, 38, dusk ? "255, 218, 150" : "255, 240, 184");
    skyClouds(ctx, view, pick(variant, [[[170, 118, .9], [620, 176, .6], [1160, 104, .8]], [[420, 96, .8], [1010, 150, .9]], [[240, 150, .8], [720, 92, .95], [1110, 210, .5]], [[560, 130, 1], [130, 190, .6], [1190, 130, .7]]]), dusk ? "#ffd6c4" : "#ffffff", dusk ? "#b58bb4" : "#cfe0f0", .85);
    const quay = 397 + pick(variant, [0, 14, -10, 6]);
    // A town across the water, one tone away from the sky.
    for (let i = Math.floor(spanX() / 46); i * 46 < spanX() + spanW(); i++) { const h = 22 + (i * i * 17 + variant * 23 & 63); ctx.fillStyle = far; ctx.fillRect(i * 46, quay - h, 47, h); ctx.fillStyle = "rgba(255, 230, 160, .55)"; if (i & 1) { ctx.fillRect(i * 46 + 11, quay - h + 9, 5, 6); ctx.fillRect(i * 46 + 26, quay - h + 19, 5, 6); } }
    const towerX = pick(variant, [1190, 1130, 90, 1215]);
    shape(ctx, [[towerX - 15, quay - 148], [towerX + 15, quay - 148], [towerX + 25, quay + 6], [towerX - 25, quay + 6]], "#f2dcd4", 1.5);
    for (const at of [.24, .62]) shape(ctx, [[towerX - 15 - at * 10, quay - 148 + at * 150], [towerX + 15 + at * 10, quay - 148 + at * 150], [towerX + 18 + at * 10, quay - 114 + at * 150], [towerX - 18 - at * 10, quay - 114 + at * 150]], "#d9707c", 0);
    glow(ctx, towerX, quay - 160, 92, "255, 236, 160", .6); slab(ctx, towerX - 12, quay - 172, 24, 24, "#ffe9a8", 4, 1.5); shape(ctx, [[towerX - 18, quay - 170], [towerX, quay - 190], [towerX + 18, quay - 170]], "#a95a72", 1.5);
    water(ctx, view, quay, 545, seaFar, seaNear, "255, 244, 226", dusk ? sunX : null);
    const stackBase = pick(variant, [650, 590, 700, 630]);
    // The container stack likewise: crates behind a fort look like its blocks.
    for (let i = 0; i < (level.towers ? 0 : pick(variant, [3, 4, 2, 3])); i++) {
      const x = stackBase + i * 165, y = 398 - i % 2 * 82; softShadow(ctx, x + 76, 546, 92, 11);
      slab(ctx, x, y, 153, 145, ["#7f9fc4", "#d08f86", "#6fae9f", "#b494bd"][i % 4], 3);
      for (let rib = x + 13; rib < x + 145; rib += 17) { ctx.fillStyle = "rgba(255, 255, 255, .15)"; ctx.fillRect(rib, y + 10, 4, 125); ctx.fillStyle = "rgba(30, 18, 60, .15)"; ctx.fillRect(rib + 4, y + 10, 4, 125); }
      ctx.fillStyle = "rgba(255, 255, 255, .22)"; ctx.fillRect(x + 3, y + 3, 147, 5);
    }
    const craneX = pick(variant, [320, 245, 395, 290]), steel = "#b9808c";
    stroke(ctx, [[craneX - 16, 545], [craneX - 16, 122]], steel, 7); stroke(ctx, [[craneX + 16, 545], [craneX + 16, 122]], steel, 7);
    for (let y = 150; y < 540; y += 38) stroke(ctx, [[craneX - 16, y], [craneX + 16, y + 38], [craneX - 16, y + 38]], "rgba(150, 96, 116, .8)", 3);
    stroke(ctx, [[craneX - 90, 116], [craneX + 410, 116]], steel, 7); stroke(ctx, [[craneX - 60, 140], [craneX + 385, 140]], steel, 5);
    for (let x = craneX - 60; x < craneX + 380; x += 32) stroke(ctx, [[x, 140], [x + 16, 118], [x + 32, 140]], "rgba(150, 96, 116, .8)", 3);
    stroke(ctx, [[craneX - 80, 114], [craneX, 58], [craneX + 380, 114]], "rgba(120, 84, 110, .65)", 2.5);
    slab(ctx, craneX - 108, 118, 46, 40, "#7a6a8c", 5); slab(ctx, craneX + 22, 142, 42, 42, "#e8c08a", 7); slab(ctx, craneX + 29, 149, 28, 18, "#5b7ba0", 4, 1.5);
    stroke(ctx, [[craneX + 330, 142], [craneX + 330, 246]], "rgba(98, 87, 112, .7)", 3); ctx.strokeStyle = "#d9a866"; ctx.lineWidth = 7; ctx.beginPath(); ctx.arc(craneX + 330, 262, 15, -1.6, 2.6); ctx.stroke();
    planks(ctx, view, 542, view.bottom, "#c99a86", "#7c5a72");
    for (let i = Math.floor(spanX() / 214); i * 214 < spanX() + spanW(); i++) { slab(ctx, i * 214 + 32, 524, 27, 24, "#6b5676", 5); slab(ctx, i * 214 + 27, 518, 37, 10, "#8a7090", 5); }
  } else if (scene === "fairground") {
    const [skyTop, skyMid, skyLow] = pick(variant, [["#2b2a6b", "#7c4a9c", "#ff9a8e"], ["#26285f", "#6b4697", "#f58a92"], ["#3a3580", "#9458a4", "#ffb08e"], ["#1f2356", "#5b3f8d", "#e57a90"]]);
    sky(ctx, view, [[0, skyTop], [0.55, skyMid], [1, skyLow]], 545);
    stars(ctx, view, variant + 2, 70);
    glow(ctx, 640, 580, 640, "255, 186, 130", .36);
    hills(ctx, view, 520, 46, 150, variant * 1.4, "rgba(92, 58, 128, .8)", "rgba(70, 42, 104, .9)");
    const wheelX = pick(variant, [910, 985, 845, 930]), wheelY = pick(variant, [283, 246, 310, 265]), wheelR = pick(variant, [175, 150, 196, 163]);
    glow(ctx, wheelX, wheelY, wheelR * 1.7, "255, 170, 200", .26);
    stroke(ctx, [[wheelX - 85, 548], [wheelX, wheelY], [wheelX + 90, 548]], "#6b4f94", 13); stroke(ctx, [[wheelX - 55, 430], [wheelX + 58, 430]], "#6b4f94", 7);
    for (const [r, tint, width] of [[wheelR, "#b27fc0", 8], [wheelR * .88, "#8f68ae", 4], [wheelR * .3, "#8f68ae", 4]]) { ctx.strokeStyle = tint; ctx.lineWidth = width; ctx.beginPath(); ctx.arc(wheelX, wheelY, r, 0, TAU); ctx.stroke(); }
    for (let i = 0; i < 16; i++) { const a = i / 16 * TAU + variant * .19; if (i % 2 === 0) stroke(ctx, [[wheelX, wheelY], [wheelX + Math.cos(a) * wheelR, wheelY + Math.sin(a) * wheelR]], "rgba(160, 120, 190, .75)", 3.5); const bx = wheelX + Math.cos(a) * wheelR, by = wheelY + Math.sin(a) * wheelR; glow(ctx, bx, by, 15, "255, 222, 140", .6); oval(ctx, bx, by, 3, 3, "#fff3c8", 0); }
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU + variant * .19, cx = wheelX + Math.cos(a) * wheelR, cy = wheelY + Math.sin(a) * wheelR; stroke(ctx, [[cx, cy], [cx, cy + 12]], "#6b4f94", 3); shape(ctx, [[cx - 21, cy + 26], [cx + 21, cy + 26], [cx + 15, cy + 46], [cx - 15, cy + 46]], ["#d97a92", "#d9a86a", "#6faeb2", "#9c7fd0"][i % 4], 1.5); shape(ctx, [[cx - 24, cy + 18], [cx, cy + 6], [cx + 24, cy + 18]], ["#d97a92", "#d9a86a", "#6faeb2", "#9c7fd0"][i % 4], 1.5); }
    ball(ctx, wheelX, wheelY, 17, "#d9a86a");
    const tentX = pick(variant, [185, 120, 240, 160]);
    softShadow(ctx, tentX + 185, 550, 230, 16); glow(ctx, tentX + 185, 440, 260, "255, 190, 130", .26);
    for (let i = 0; i < 8; i++) { const x0 = tentX + 18 + i * 42; shape(ctx, [[x0, 340], [x0 + 42, 340], [x0 + 43, 548], [x0 - 1, 548]], i % 2 ? "#e9c9c0" : "#b85a80", 0); }
    for (let i = 0; i < 8; i++) shape(ctx, [[tentX + 186, 168], [tentX - 12 + i * 49.5, 346], [tentX + 38 + i * 49.5, 346]], i % 2 ? "#efd2c4" : "#c76289", 0);
    for (let i = 0; i < 11; i++) { ctx.beginPath(); ctx.arc(tentX + 6 + i * 36, 346, 18, 0, Math.PI); ctx.closePath(); ctx.fillStyle = i % 2 ? "#c76289" : "#efd2c4"; ctx.fill(); }
    ctx.beginPath(); ctx.moveTo(tentX + 136, 548); ctx.quadraticCurveTo(tentX + 146, 432, tentX + 186, 396); ctx.quadraticCurveTo(tentX + 228, 432, tentX + 238, 548); ctx.closePath(); ctx.fillStyle = linear(ctx, 0, 396, 0, 548, [[0, "#3a2459"], [1, "#e08a62"]]); ctx.fill();
    stroke(ctx, [[tentX + 186, 170], [tentX + 186, 138]], "#d9c0c0", 4); shape(ctx, [[tentX + 188, 138], [tentX + 226, 148], [tentX + 188, 160]], "#f0b860", 0);
    // Strings of bulbs instead of flat bunting: the fair is lit, not printed.
    for (const [y0, sag] of [[84, 62], [128, 48]]) for (let i = Math.floor(spanX() / 320); i * 320 < spanX() + spanW(); i++) {
      const x0 = i * 320 + (y0 === 84 ? 0 : 150);
      ctx.strokeStyle = "rgba(40, 26, 74, .55)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x0 + 160, y0 + sag * 2, x0 + 320, y0); ctx.stroke();
      for (let b = 0; b < 8; b++) { const t = b / 8, x = x0 + t * 320, y = y0 + 4 * sag * t * (1 - t) + 5; glow(ctx, x, y, 19, ["255, 214, 130", "255, 150, 170", "150, 230, 220"][b % 3], .55); oval(ctx, x, y, 4, 5, ["#ffe6a8", "#ffb9c6", "#bdf3e8"][b % 3], 0); }
    }
    strip(ctx, view, 548, view.bottom, [[0, "#a86a84"], [.4, "#7a4a78"], [1, "#4a2f60"]]);
    for (let i = 0; i < 7; i++) { ctx.save(); ctx.translate(100 + i * 190, 588); ctx.scale(1, .16); glow(ctx, 0, 0, 95, "255, 206, 140", .35); ctx.restore(); }
  } else if (["spaceport", "moon", "station", "comet"].includes(scene)) {
    const [skyTop, skyMid, skyLow] = scene === "spaceport" ? pick(variant, [["#1d1c55", "#6a4a98", "#ff9f8c"], ["#191a4d", "#5c4390", "#ef8a92"], ["#262263", "#7c55a0", "#ffb294"], ["#161743", "#503b86", "#dd7a90"]])
      : pick(variant, [["#0f1038", "#2c2468", "#5a3f8a"], ["#0c0e32", "#25205e", "#4a3a86"], ["#14123f", "#352a70", "#6b4690"], ["#0a0c2c", "#201d56", "#41357c"]]);
    sky(ctx, view, [[0, skyTop], [0.55, skyMid], [1, skyLow]], 590);
    nebula(ctx, pick(variant, [
      [[760, 180, 460, 150, -.35, "214, 96, 190", .26], [420, 280, 380, 120, -.3, "86, 130, 240", .28]],
      [[380, 150, 420, 130, .3, "80, 190, 214", .22], [900, 270, 460, 140, .25, "190, 90, 210", .26]],
      [[620, 230, 540, 150, -.2, "240, 120, 150", .22], [980, 110, 300, 110, -.4, "110, 130, 250", .28]],
      [[860, 150, 420, 160, .4, "96, 120, 246", .3], [300, 260, 360, 120, .2, "206, 100, 180", .22]],
    ]));
    stars(ctx, view, variant, scene === "spaceport" ? 90 : 170);
    const moonX = pick(variant, [1120, 205, 940, 1180]), moonY = pick(variant, [140, 112, 175, 96]), moonR = pick(variant, [80, 62, 95, 71]);
    if (scene === "spaceport") planet(ctx, moonX, moonY, moonR * .8, "#e9dbe6", "rgba(74, 44, 120, .8)", { craters: true });
    else if (variant % 2) planet(ctx, moonX, moonY, moonR * .8, "#e2a06f", "rgba(70, 24, 90, .88)", { ring: "rgba(240, 206, 170, .55)", bands: "#9c5168", air: "255, 190, 150" });
    // From the moon, home hangs in the sky.
    else { planet(ctx, moonX, moonY, moonR, "#4a9fdc", "rgba(12, 14, 66, .88)", { air: "130, 200, 255" }); ctx.save(); ctx.beginPath(); ctx.arc(moonX, moonY, moonR * .97, 0, TAU); ctx.clip(); ctx.globalAlpha = .6; for (const [dx, dy, rx, ry, turn] of [[-.35, -.35, .38, .22, .4], [.1, .12, .3, .2, -.5], [-.5, .3, .2, .3, .2]]) { ctx.fillStyle = "#6fc78f"; ctx.beginPath(); ctx.ellipse(moonX + dx * moonR, moonY + dy * moonR, rx * moonR, ry * moonR, turn, 0, TAU); ctx.fill(); } ctx.fillStyle = "#ffffff"; for (const [dx, dy, rx] of [[-.1, -.6, .4], [-.4, .02, .5], [.05, .5, .45]]) { ctx.beginPath(); ctx.ellipse(moonX + dx * moonR, moonY + dy * moonR, rx * moonR, .07 * moonR, -.2, 0, TAU); ctx.fill(); } ctx.restore(); }
    if (scene === "spaceport") {
      hills(ctx, view, 530, 52, 170, variant * 1.9, "rgba(96, 58, 124, .85)", "rgba(80, 46, 104, .9)");
      const rocketX = pick(variant, [670, 600, 720, 645]), gantryX = pick(variant, [430, 360, 475, 405]);
      glow(ctx, rocketX + 56, 520, 280, "255, 196, 140", .36);
      stroke(ctx, [[gantryX, 545], [gantryX, 155], [gantryX + 150, 155], [gantryX + 150, 545]], "#6d558f", 9);
      for (let y = 175; y < 515; y += 65) stroke(ctx, [[gantryX, y], [gantryX + 150, y + 65], [gantryX, y + 65]], "rgba(109, 85, 143, .75)", 4);
      for (const y of [205, 330, 455]) { stroke(ctx, [[gantryX + 150, y], [rocketX + 4, y + 8]], "#6d558f", 7); glow(ctx, gantryX + 150, y, 24, "255, 120, 120", .7); oval(ctx, gantryX + 150, y, 4, 4, "#ffc0b0", 0); }
      softShadow(ctx, rocketX + 56, 546, 130, 14, .4);
      shape(ctx, [[rocketX + 6, 402], [rocketX - 46, 530], [rocketX + 14, 508]], "#b8577a"); shape(ctx, [[rocketX + 106, 402], [rocketX + 158, 530], [rocketX + 98, 508]], "#b8577a");
      ctx.beginPath(); ctx.moveTo(rocketX + 56, 92); ctx.bezierCurveTo(rocketX + 130, 190, rocketX + 120, 420, rocketX + 98, 526); ctx.lineTo(rocketX + 14, 526); ctx.bezierCurveTo(rocketX - 8, 420, rocketX - 18, 190, rocketX + 56, 92); ctx.closePath();
      ctx.fillStyle = linear(ctx, rocketX - 6, 0, rocketX + 118, 0, [[0, "#f0dfe0"], [.35, "#fff6ec"], [.7, "#c5aac2"], [1, "#84699c"]]); ctx.fill(); ctx.strokeStyle = DECOR_STROKE; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.save(); ctx.clip(); ctx.fillStyle = "rgba(200, 84, 118, .85)"; ctx.fillRect(rocketX - 20, 88, 160, 82); ctx.fillRect(rocketX - 20, 432, 160, 18); ctx.restore();
      ball(ctx, rocketX + 56, 268, 31, "#d9a86a"); ball(ctx, rocketX + 56, 268, 22, "#49679c", 1.5); slab(ctx, rocketX + 30, 524, 52, 18, "#6b5676", 4);
      strip(ctx, view, 542, view.bottom, [[0, "#a77894"], [.35, "#7b5684"], [1, "#46325f"]]);
      for (let i = Math.floor(spanX() / 160); i * 160 < spanX() + spanW(); i++) { ctx.fillStyle = "rgba(255, 214, 130, .4)"; ctx.fillRect(i * 160 + 20, 552, 74, 5); }
    } else if (scene === "station") {
      // One panoramic window: the sky stays the subject, the station frames it.
      const hullTop = pick(variant, [104, 92, 116, 98]), deck = 424;
      strip(ctx, view, view.top, hullTop, [[0, "#262350"], [1, "#4a4480"]]); strip(ctx, view, deck, 556, [[0, "#5d5590"], [.12, "#4a4480"], [1, "#312d60"]]);
      strip(ctx, view, hullTop, hullTop + 26, [[0, "rgba(10, 8, 36, .55)"], [1, "rgba(10, 8, 36, 0)"]]);
      ctx.fillStyle = "rgba(180, 190, 255, .5)"; ctx.fillRect(spanX(), hullTop - 3, spanW(), 3); ctx.fillRect(spanX(), deck, spanW(), 3);
      for (let i = Math.floor((spanX() - 60) / 330); i * 330 + 40 < spanX() + spanW(); i++) { const x = i * 330 + 40 - variant * 7; shape(ctx, [[x, hullTop - 4], [x + 34, hullTop - 4], [x + 26, deck + 4], [x + 8, deck + 4]], "#54508c", 2); glow(ctx, x + 17, hullTop + 22, 40, "150, 220, 255", .5); oval(ctx, x + 17, hullTop + 22, 5, 5, "#d6f4ff", 0); ctx.fillStyle = "rgba(255, 255, 255, .05)"; ctx.beginPath(); ctx.moveTo(x + 90, hullTop); ctx.lineTo(x + 160, hullTop); ctx.lineTo(x + 96, deck); ctx.lineTo(x + 26, deck); ctx.closePath(); ctx.fill(); }
      const deskX = pick(variant, [340, 275, 400, 315]);
      shape(ctx, [[deskX, 438], [deskX + 575, 438], [deskX + 596, 530], [deskX - 21, 530]], "#6a62a2");
      for (let i = 0; i < 4; i++) { const x = deskX + 22 + i * 138; slab(ctx, x, 450, 116, 42, "#1e2050", 6, 2); ctx.strokeStyle = ["rgba(110, 230, 210, .7)", "rgba(255, 190, 120, .7)", "rgba(150, 170, 255, .75)", "rgba(255, 140, 170, .7)"][(i + variant) % 4]; ctx.lineWidth = 2.5; ctx.beginPath(); for (let p = 0; p <= 10; p++) { const y = 471 + Math.sin(p * 1.3 + i * 2 + variant) * 11 * Math.sin(p * .32); if (p) ctx.lineTo(x + 10 + p * 9.6, y); else ctx.moveTo(x + 10, y); } ctx.stroke(); }
      for (let i = 0; i < 18; i++) oval(ctx, deskX + 26 + i * 31, 511, 5, 5, ["#ff9a8e", "#ffd98a", "#8fe6d0"][(i + variant) % 3], 0);
      strip(ctx, view, 553, view.bottom, [[0, "#8a7fbc"], [.06, "#5f5794"], [1, "#2b2752"]]);
      for (let i = Math.floor(spanX() / 128); i * 128 < spanX() + spanW(); i++) stroke(ctx, [[i * 128 + 64, 556], [i * 128 + 64 + (i * 128 - 576) * .16, view.bottom]], "rgba(20, 16, 56, .35)", 3);
    } else {
      const [dustTop, dustLow] = scene === "moon" ? ["#cbbcd6", "#665485"] : ["#a99bd0", "#4f4180"];
      hills(ctx, view, 505, 66, 142, variant * 1.6 + .8, scene === "moon" ? "#8d7ca8" : "#6f61a4", "#4b3d72");
      ground(ctx, [[0, 542], [165, 515], [380, 550], [545, 530], [840, 560], [1100, 535], [1280, 548]], linear(ctx, 0, 515, 0, 640, [[0, dustTop], [1, dustLow]]));
      for (let i = Math.floor(spanX() / 170) - 1; i * 170 < spanX() + spanW() + 120; i++) {
        const x = 80 + i * 170 - variant * 14, y = 572 + (i & 1) * 34, rx = 50 - (i * i * 7 & 15), ry = 11;
        ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fillStyle = linear(ctx, 0, y - ry, 0, y + ry, [[0, "rgba(60, 42, 96, .75)"], [1, "rgba(130, 110, 164, .5)"]]); ctx.fill();
        ctx.strokeStyle = "rgba(255, 246, 255, .4)"; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.ellipse(x, y + 1, rx, ry, 0, .15, Math.PI - .15); ctx.stroke();
      }
      if (scene === "comet") {
        const cometX = pick(variant, [505, 415, 590, 460]), cometY = pick(variant, [140, 108, 172, 124]);
        for (const [reach, spread, rgb, alpha] of [[430, 62, "120, 170, 255", .3], [360, 34, "190, 230, 255", .5], [230, 14, "255, 255, 255", .7]]) { ctx.beginPath(); ctx.moveTo(cometX + 8, cometY - 10); ctx.lineTo(cometX - reach, cometY - reach * .2 - spread); ctx.quadraticCurveTo(cometX - reach * .9, cometY - reach * .12, cometX - reach, cometY - reach * .2 + spread); ctx.lineTo(cometX + 4, cometY + 14); ctx.closePath(); ctx.fillStyle = linear(ctx, cometX, cometY, cometX - reach, cometY - reach * .2, [[0, `rgba(${rgb}, ${alpha})`], [1, `rgba(${rgb}, 0)`]]); ctx.fill(); }
        glow(ctx, cometX, cometY, 92, "200, 236, 255", .8); ball(ctx, cometX, cometY, 21, "#e6f4ff", 0);
      } else {
        const flagX = pick(variant, [308, 235, 380, 275]);
        softShadow(ctx, flagX, 546, 34, 6); stroke(ctx, [[flagX, 545], [flagX, 347]], "#d9cfe2", 5); ctx.beginPath(); ctx.moveTo(flagX + 2, 350); ctx.bezierCurveTo(flagX + 30, 338, flagX + 52, 370, flagX + 84, 354); ctx.lineTo(flagX + 80, 398); ctx.bezierCurveTo(flagX + 52, 412, flagX + 30, 384, flagX + 2, 398); ctx.closePath(); ctx.fillStyle = "#c56f92"; ctx.fill(); volume(ctx, 345, 60); text(ctx, "Zzz", flagX + 42, 384, 19, "rgba(255, 245, 217, .8)");
        const domeX = pick(variant, [560, 640, 520, 600]);
        softShadow(ctx, domeX, 540, 120, 13); glow(ctx, domeX, 500, 190, "255, 214, 150", .3); ctx.beginPath(); ctx.arc(domeX, 540, 84, Math.PI, 0); ctx.closePath(); ctx.fillStyle = "#8f86b8"; ctx.fill(); volume(ctx, 456, 84); ctx.strokeStyle = DECOR_STROKE; ctx.lineWidth = 2.5; ctx.stroke();
        for (const dx of [-42, 0, 42]) { slab(ctx, domeX + dx - 12, 490, 24, 24, "#ffdf9c", 12, 2); }
        slab(ctx, domeX + 82, 512, 52, 28, "#7a70a6", 9);
      }
    }
  } else { outline = C.ink; ctx.restore(); return false; }
  finishScene(ctx, view, scene);
  outline = C.ink;
  ctx.restore(); return true;
}

const GOALS = new Set(["sandwich", "umbrella", "buoy", "suitcase", "bottle", "fish", "shell", "octopus", "treasure", "submarine", "ticket", "balloon", "bear", "rocket", "helmet", "flag", "satellite", "alien", "bell"]);
export function drawCampaignGoal(ctx, model, time, pulse = 0, wobble = 0) {
  const kind = model.level.goal.kind;
  if (!GOALS.has(kind)) return false;
  const happy = model.phase === "succeeded", pos = model.goalCentre;
  ctx.save(); ctx.translate(pos.x, pos.y);
  // A nearby bounce reads as the target noticing the danger: a fast startled
  // shudder, not the slow victory sway `pulse` already owns. `wobble` decays on
  // its own in render.js, so this only ever multiplies zero back to nothing.
  ctx.rotate(Math.sin(time * 3) * .025 + (happy ? Math.sin(pulse * 12) * pulse * .12 : 0) + Math.sin(time * 30) * wobble * .05);
  const size = .9 + pulse * .12 - wobble * .05; ctx.scale(size, size); ctx.lineCap = "round"; ctx.lineJoin = "round";
  oval(ctx, 0, 61, 62, 10, "rgba(25,20,45,.18)", 0);
  if (kind === "sandwich") {
    box(ctx, -55, -36, 110, 88, "#da8d69", 22); box(ctx, -59, -30, 118, 65, C.cream, 22);
    path(ctx, [[-59, 18], [-36, 27], [-8, 16], [17, 28], [59, 17], [59, 31], [-59, 37]], C.mint, 3);
    line(ctx, [[-52, 40], [49, 40]], C.coral, 8); eyes(ctx, 0, -4, happy);
  } else if (kind === "umbrella") {
    line(ctx, [[0, -35], [0, 58], [20, 58], [25, 43]], C.gold, 7);
    ctx.beginPath(); ctx.arc(0, 0, 63, Math.PI, 0); ctx.closePath(); finish(ctx, C.coral);
    path(ctx, [[0, -62], [-23, -1], [23, -1]], C.cream, 3); eyes(ctx, 0, -24, happy, 4);
  } else if (kind === "buoy") {
    oval(ctx, 0, 0, 62, 62, C.cream); oval(ctx, 0, 0, 31, 31, "#4cb8c5");
    for (let i = 0; i < 4; i++) { ctx.save(); ctx.rotate(i * Math.PI / 2); box(ctx, -15, -61, 30, 29, C.coral, 6, 3); ctx.restore(); }
    eyes(ctx, 0, -3, happy, 3);
  } else if (kind === "suitcase") {
    box(ctx, -23, -65, 46, 23, C.gold, 8); box(ctx, -62, -44, 124, 96, C.violet, 17);
    box(ctx, -40, -44, 10, 96, C.gold, 4, 2); box(ctx, 30, -44, 10, 96, C.gold, 4, 2);
    eyes(ctx, 0, -2, happy, 4); oval(ctx, -40, 57, 8, 8, C.ink, 0); oval(ctx, 40, 57, 8, 8, C.ink, 0);
  } else if (kind === "bottle") {
    box(ctx, -16, -68, 32, 38, C.mint, 7); box(ctx, -36, -35, 72, 90, C.mint, 24); box(ctx, -20, -77, 40, 18, "#d99b6e", 4, 3);
    box(ctx, -29, -9, 58, 43, C.cream, 5, 2); eyes(ctx, 0, 3, happy, 3);
  } else if (kind === "fish") fish(ctx, 0, 0, 1.1, C.gold, happy);
  else if (kind === "shell") {
    ctx.beginPath(); ctx.moveTo(0, 47); ctx.bezierCurveTo(-96, 0, -60, -77, 0, -46); ctx.bezierCurveTo(60, -77, 96, 0, 0, 47); finish(ctx, C.coral);
    for (const x of [-35, -15, 15, 35]) line(ctx, [[0, 42], [x, -38]], "#f59eaa", 3);
    eyes(ctx, 0, -7, happy, 4); oval(ctx, 0, 44, 23, 13, C.gold, 3);
  } else if (kind === "octopus" || kind === "alien" || kind === "bear") {
    if (kind === "octopus") for (let i = 0; i < 8; i++) { const x = -49 + i * 14; line(ctx, [[x * .65, 24], [x, 52 + Math.sin(time * 4 + i) * (happy ? 14 : 4)], [x + 6, 42]], C.ink, 16); line(ctx, [[x * .65, 24], [x, 52 + Math.sin(time * 4 + i) * (happy ? 14 : 4)], [x + 6, 42]], C.violet, 10); }
    if (kind === "bear") { oval(ctx, -38, -45, 20, 20, "#d69a75"); oval(ctx, 38, -45, 20, 20, "#d69a75"); oval(ctx, 0, 35, 38, 30, "#d69a75"); }
    if (kind === "alien") { line(ctx, [[-20, -40], [-32, -65]], C.ink, 5); line(ctx, [[20, -40], [32, -65]], C.ink, 5); oval(ctx, -32, -65, 7, 7, C.gold, 3); oval(ctx, 32, -65, 7, 7, C.gold, 3); }
    oval(ctx, 0, -5, 49, 49, kind === "octopus" ? C.violet : kind === "alien" ? C.mint : "#edb48b"); eyes(ctx, 0, -9, happy, kind === "alien" ? 8 : 5);
    if (kind === "bear") { oval(ctx, 0, 12, 14, 10, C.cream, 2); oval(ctx, 0, 6, 6, 4, C.ink, 0); }
    if (kind === "octopus") { box(ctx, -28, -60, 56, 18, C.gold, 5, 3); text(ctx, "HOTEL", 0, -47, 10, C.ink); }
  } else if (kind === "treasure") {
    box(ctx, -62, -40, 124, 94, "#c78664", 17); box(ctx, -67, -45, 134, 45, C.gold, 17);
    box(ctx, -14, -10, 28, 34, C.cream, 6, 3); eyes(ctx, 0, 17, happy, 4); text(ctx, "SKARB (PODOBNO)", 0, -18, 10, C.ink);
  } else if (kind === "submarine") {
    line(ctx, [[0, -33], [0, -65], [25, -65]], C.ink, 13); line(ctx, [[0, -33], [0, -65], [25, -65]], C.gold, 7);
    oval(ctx, 0, 4, 78, 43, C.gold); oval(ctx, -20, 0, 26, 26, C.mint, 5); eyes(ctx, -20, -5, happy, 4); box(ctx, 68, -19, 24, 48, C.coral, 8);
    line(ctx, [[-12, 55], [44, 55]], C.ink, 6);
  } else if (kind === "ticket") {
    box(ctx, -64, -39, 128, 78, C.gold, 9); line(ctx, [[30, -32], [30, 32]], "#b08762", 3);
    for (let i = 0; i < 5; i++) oval(ctx, -63, -29 + i * 14, 4, 4, C.cream, 0);
    eyes(ctx, -10, -8, happy, 4); text(ctx, "JEDEN LOT", -8, 29, 11, C.ink);
  } else if (kind === "balloon") {
    ctx.beginPath(); ctx.moveTo(0, 30); ctx.bezierCurveTo(25, 55, -15, 65, 10, 82); ctx.strokeStyle = C.cream; ctx.lineWidth = 3; ctx.stroke();
    oval(ctx, 0, -15, 44, 57, C.coral); path(ctx, [[0, 33], [-8, 48], [10, 48]], C.coral, 3); eyes(ctx, 0, -20, happy, 4);
  } else if (kind === "rocket") {
    if (happy) path(ctx, [[-21, 52], [0, 95 + Math.sin(time * 18) * 15], [21, 52]], C.gold, 3);
    path(ctx, [[-32, 6], [-63, 56], [-30, 47]], C.coral); path(ctx, [[32, 6], [63, 56], [30, 47]], C.coral);
    box(ctx, -32, -50, 64, 109, C.cream, 25); path(ctx, [[-32, -33], [0, -85], [32, -33]], C.coral);
    oval(ctx, 0, -5, 24, 26, C.mint, 4); eyes(ctx, 0, -8, happy, 3); line(ctx, [[-21, 52], [21, 52]], C.violet, 7);
  } else if (kind === "helmet") {
    oval(ctx, 0, -1, 57, 59, C.cream); oval(ctx, 0, -3, 43, 41, C.mint); eyes(ctx, 0, -9, happy); box(ctx, -38, 40, 76, 22, C.violet, 7); oval(ctx, 48, -10, 12, 20, C.gold, 4);
  } else if (kind === "flag") {
    line(ctx, [[-20, 62], [-20, -69]], C.ink, 7); path(ctx, [[-17, -66], [66, -50], [48, -10], [-17, -23]], C.coral); eyes(ctx, 19, -44, happy, 3); oval(ctx, -20, 61, 43, 11, C.violet, 3);
  } else if (kind === "satellite") {
    for (const sign of [-1, 1]) { box(ctx, sign < 0 ? -95 : 38, -30, 57, 65, C.violet, 5, 4); for (let i = 1; i < 3; i++) line(ctx, [[sign < 0 ? -95 : 38, -30 + i * 21], [sign < 0 ? -38 : 95, -30 + i * 21]], C.cream, 2); }
    box(ctx, -33, -35, 66, 77, C.cream, 14); eyes(ctx, 0, -6, happy, 4); line(ctx, [[0, -38], [14, -64]], C.ink, 5); oval(ctx, 15, -67, 9, 9, C.gold, 3);
  } else if (kind === "bell") {
    oval(ctx, 0, -56, 12, 12, C.gold, 4); path(ctx, [[-24, -47], [24, -47], [40, 27], [55, 43], [-55, 43], [-40, 27]], C.gold); oval(ctx, 0, 51, 13, 10, C.coral, 3); eyes(ctx, 0, -5, happy, 4);
  }
  ctx.restore(); return true;
}

export function drawWorldCompanion(ctx, model, time) {
  if (!model.level.chapterId || model.level.number < 9) return;
  const id = model.level.chapterId, happy = model.phase === "succeeded";
  // On a tower the heroes waiting their turn queue up at the foot of the
  // sling, so the companion steps aside for them.
  const x = model.level.towers ? 336 : 290, y = 558 - (happy ? Math.abs(Math.sin(time * 9)) * 13 : 0);
  ctx.save(); ctx.globalAlpha = .8;
  if (id === "reef" || id === "wreck") fish(ctx, x, 180 + Math.sin(time * 1.8) * 9, .44, C.coral, happy);
  else {
    ctx.translate(x, y); ctx.rotate(model.phase === "failed" ? .15 : Math.sin(time * 2) * .025);
    oval(ctx, 0, 10, 33, 20, id === "beach" || id === "harbour" ? C.gold : C.mint, 3);
    oval(ctx, 13, -9, 22, 22, id === "beach" || id === "harbour" ? C.gold : C.mint, 3);
    if (id === "beach" || id === "harbour") { oval(ctx, 34, -5, 12, 7, C.coral, 3); box(ctx, -6, -32, 38, 8, C.cream, 3, 2); }
    else { line(ctx, [[2, -24], [-3, -41]], C.ink, 3); oval(ctx, -3, -42, 5, 5, C.gold, 2); }
    oval(ctx, 17, -12, 3, happy ? 1 : 4, C.ink, 0);
    // A tiny mug is dropped on a miss and raised on success: a visual punchline.
    box(ctx, happy ? -23 : -38, happy ? -23 : model.phase === "failed" ? 18 : 0, 18, 19, C.cream, 5, 2);
  }
  ctx.restore();
}
