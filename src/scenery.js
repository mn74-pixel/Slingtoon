// The paint box of every backdrop: light, air and shaded shapes.
//
// Rules the painting obeys, because the game does:
//   * Scenery never carries the thick ink outline. That line belongs to goals
//     and colliders; here an edge is a thin, tinted one.
//   * Depth is made with air: the farther a layer, the closer its colour is to
//     the sky behind it.
//   * Everything spans `view`, the part of the world the screen really shows:
//     { x, w, top, bottom }.
//   * No randomness and no clock. A backdrop is painted once and reused.
const TAU = Math.PI * 2;
export const EDGE = "rgba(38, 26, 62, 0.42)";

export function linear(ctx, x0, y0, x1, y1, stops) {
  const paint = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [at, colour] of stops) paint.addColorStop(at, colour);
  return paint;
}

export function radial(ctx, x, y, r0, r1, stops) {
  const paint = ctx.createRadialGradient(x, y, r0, x, y, r1);
  for (const [at, colour] of stops) paint.addColorStop(at, colour);
  return paint;
}

// Fills the current path again with light from above, so one flat colour turns
// into a solid. Works on any shape, because it follows the path.
export function volume(ctx, top, height, strength = 1) {
  ctx.fillStyle = linear(ctx, 0, top, 0, top + height, [
    [0, `rgba(255, 250, 228, ${0.34 * strength})`], [0.42, "rgba(255, 250, 228, 0)"],
    [0.58, "rgba(32, 18, 60, 0)"], [1, `rgba(32, 18, 60, ${0.3 * strength})`],
  ]);
  ctx.fill();
}

function closed(ctx, points) {
  ctx.beginPath();
  points.forEach(([x, y], index) => (index ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function edge(ctx, width, colour = EDGE) {
  if (!width) return;
  ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.stroke();
}

export function slab(ctx, x, y, w, h, colour, radius = 10, width = 2.5) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, radius);
  ctx.fillStyle = colour; ctx.fill(); volume(ctx, y, h); edge(ctx, width);
}

export function ball(ctx, x, y, r, colour, width = 2.5) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = colour; ctx.fill(); volume(ctx, y - r, r * 2); edge(ctx, width);
}

export function shape(ctx, points, colour, width = 2.5) {
  const ys = points.map((point) => point[1]);
  const top = Math.min(...ys), height = Math.max(...ys) - top;
  closed(ctx, points);
  ctx.fillStyle = colour; ctx.fill(); volume(ctx, top, height); edge(ctx, width);
}

export function stroke(ctx, points, colour, width) {
  ctx.beginPath();
  points.forEach(([x, y], index) => (index ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.stroke();
}

export function softShadow(ctx, x, y, rx, ry, alpha = 0.3) {
  ctx.save(); ctx.translate(x, y); ctx.scale(1, ry / rx);
  ctx.fillStyle = radial(ctx, 0, 0, 0, rx, [[0, `rgba(24, 14, 46, ${alpha})`], [0.6, `rgba(24, 14, 46, ${alpha * 0.5})`], [1, "rgba(24, 14, 46, 0)"]]);
  ctx.beginPath(); ctx.arc(0, 0, rx, 0, TAU); ctx.fill(); ctx.restore();
}

export function glow(ctx, x, y, r, rgb, alpha = 0.5) {
  ctx.fillStyle = radial(ctx, x, y, 0, r, [[0, `rgba(${rgb}, ${alpha})`], [0.35, `rgba(${rgb}, ${alpha * 0.45})`], [1, `rgba(${rgb}, 0)`]]);
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
}

export function sky(ctx, view, stops, horizon) {
  ctx.fillStyle = linear(ctx, 0, view.top, 0, horizon, stops);
  ctx.fillRect(view.x, view.top, view.w, view.bottom - view.top);
}

export function strip(ctx, view, y, bottom, stops) {
  ctx.fillStyle = linear(ctx, 0, y, 0, bottom, stops);
  ctx.fillRect(view.x, y, view.w, bottom - y);
}

// The sun with its halo and a fan of rays that fades out before it reaches the
// part of the board where aim is taken.
export function sun(ctx, x, y, r, rgb = "255, 236, 170") {
  glow(ctx, x, y, r * 7, rgb, 0.42);
  ctx.save(); ctx.translate(x, y);
  for (let i = 0; i < 12; i += 1) {
    const reach = r * (i % 2 ? 4.6 : 6.4), half = i % 2 ? 0.045 : 0.07;
    ctx.save(); ctx.rotate(i / 12 * TAU + 0.2);
    ctx.fillStyle = linear(ctx, r, 0, reach, 0, [[0, `rgba(${rgb}, 0.2)`], [1, `rgba(${rgb}, 0)`]]);
    closed(ctx, [[r, -r * half], [reach, -reach * half], [reach, reach * half], [r, r * half]]); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  glow(ctx, x, y, r * 2.1, "255, 250, 224", 0.75);
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = radial(ctx, x - r * 0.3, y - r * 0.3, r * 0.1, r * 1.1, [[0, "#fffdf0"], [1, `rgb(${rgb})`]]); ctx.fill();
}

// One cloud is one silhouette with a flat base: lit on top, tinted below.
export function cloud(ctx, x, y, size, light = "#ffffff", shade = "#c9d7f0", alpha = 0.92) {
  ctx.save(); ctx.translate(x, y); ctx.scale(size, size); ctx.globalAlpha = alpha;
  ctx.beginPath();
  for (const [cx, cy, r] of [[-58, -8, 22], [-28, -26, 32], [12, -38, 40], [48, -20, 29], [76, -6, 19]]) { ctx.moveTo(cx + r, cy); ctx.arc(cx, cy, r, 0, TAU); }
  ctx.rect(-66, -14, 148, 27);
  ctx.fillStyle = linear(ctx, 0, -76, 0, 24, [[0, light], [0.5, light], [1, shade]]); ctx.fill("nonzero");
  ctx.globalAlpha = alpha * 0.55; ctx.fillStyle = light;
  for (const [cx, cy, r] of [[-30, -34, 17], [8, -52, 21], [47, -30, 14]]) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill(); }
  ctx.restore();
}

export function clouds(ctx, view, spots, light, shade, alpha) {
  // The authored spots cover the board; a wider screen gets the same row again.
  for (const [x, y, size] of spots) for (const shift of [-1280, 0, 1280]) {
    if (x + shift < view.x - 120 || x + shift > view.x + view.w + 120) continue;
    cloud(ctx, x + shift, y, size, light, shade, alpha);
  }
}

// A rolling skyline. Two waves of unrelated length never look like a pattern.
export function hills(ctx, view, base, height, length, phase, top, bottom) {
  ctx.beginPath(); ctx.moveTo(view.x, view.bottom);
  for (let x = view.x; x <= view.x + view.w + 16; x += 16) {
    ctx.lineTo(x, base - height * (0.5 + 0.5 * Math.sin(x / length + phase)) - height * 0.32 * Math.sin(x / (length * 0.43) + phase * 2.3));
  }
  ctx.lineTo(view.x + view.w + 16, view.bottom); ctx.closePath();
  ctx.fillStyle = linear(ctx, 0, base - height * 1.3, 0, base + 150, [[0, top], [1, bottom]]); ctx.fill();
}

export function tree(ctx, x, y, size, leaf, dark, light) {
  ctx.save(); ctx.translate(x, y); ctx.scale(size, size);
  softShadow(ctx, 0, 0, 62, 11, 0.3);
  ctx.beginPath(); ctx.moveTo(-11, 2); ctx.quadraticCurveTo(-5, -70, -8, -125); ctx.lineTo(9, -125); ctx.quadraticCurveTo(6, -70, 13, 2); ctx.closePath();
  ctx.fillStyle = linear(ctx, -12, 0, 13, 0, [[0, "#9a6a50"], [1, "#563644"]]); ctx.fill();
  stroke(ctx, [[2, -92], [34, -132]], "#6d4748", 7);
  const crown = [[-46, -138, 36], [44, -142, 38], [-22, -178, 42], [24, -186, 40], [0, -142, 46]];
  ctx.fillStyle = dark;
  for (const [cx, cy, r] of crown) { ctx.beginPath(); ctx.arc(cx, cy + 8, r, 0, TAU); ctx.fill(); }
  ctx.fillStyle = leaf;
  for (const [cx, cy, r] of crown) { ctx.beginPath(); ctx.arc(cx - 3, cy - 3, r * 0.93, 0, TAU); ctx.fill(); }
  ctx.fillStyle = light; ctx.globalAlpha = 0.55;
  for (const [cx, cy, r] of [[-54, -152, 14], [-30, -196, 19], [14, -204, 17], [40, -160, 15], [-8, -158, 13]]) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill(); }
  ctx.restore();
}

export function bush(ctx, x, y, size, leaf, light) {
  ctx.save(); ctx.translate(x, y); ctx.scale(size, size);
  ctx.beginPath(); for (const [cx, r] of [[-34, 20], [-8, 29], [22, 25], [44, 16]]) { ctx.moveTo(cx + r, -6); ctx.arc(cx, -6, r, 0, TAU); }
  ctx.fillStyle = linear(ctx, 0, -36, 0, 22, [[0, light], [0.6, leaf], [1, leaf]]); ctx.fill(); ctx.restore();
}

export function grass(ctx, view, y, colour, step = 46) {
  ctx.strokeStyle = colour; ctx.lineWidth = 2.6; ctx.beginPath();
  for (let i = Math.floor(view.x / step); i * step < view.x + view.w; i += 1) {
    const x = i * step + (i * 17 % 23), base = y + (i * 29 % 19);
    for (const lean of [-6, 0, 6]) { ctx.moveTo(x + lean * 0.4, base); ctx.quadraticCurveTo(x + lean * 0.5, base - 8, x + lean, base - 11 - Math.abs(i % 3) * 2); }
  }
  ctx.stroke();
}

// Glints get longer and sparser towards the viewer, which is what lays a
// surface flat instead of standing it up like a wall.
export function water(ctx, view, top, bottom, far, near, shine = "255, 255, 240", sunX = null) {
  strip(ctx, view, top, bottom, [[0, far], [1, near]]);
  ctx.lineCap = "round";
  const rows = Math.max(3, Math.round((bottom - top) / 21));
  for (let row = 0; row < rows; row += 1) {
    const near01 = row / rows, y = top + 8 + near01 ** 1.25 * (bottom - top - 12), gap = 62 + near01 * 88, long = 13 + near01 * 38;
    ctx.strokeStyle = `rgba(${shine}, ${0.24 + near01 * 0.16})`; ctx.lineWidth = 1.4 + near01 * 2; ctx.beginPath();
    for (let i = Math.floor(view.x / gap); i * gap < view.x + view.w; i += 1) {
      const x = i * gap + (row * 53 + i * i * 11) % gap;
      ctx.moveTo(x, y); ctx.quadraticCurveTo(x + long / 2, y - 2 - near01 * 3, x + long, y);
    }
    ctx.stroke();
    if (sunX !== null) {
      const spread = 24 + near01 * 74, shift = Math.sin(row * 2.4) * 15;
      ctx.strokeStyle = `rgba(255, 246, 205, ${0.5 - near01 * 0.2})`; ctx.lineWidth = 2.4 + near01 * 2;
      ctx.beginPath(); ctx.moveTo(sunX - spread / 2 + shift, y - 5); ctx.lineTo(sunX + spread / 2 + shift, y - 5); ctx.stroke();
    }
  }
}

export function planks(ctx, view, y, bottom, top, low, joint = "rgba(38, 22, 50, 0.3)") {
  strip(ctx, view, y, bottom, [[0, top], [1, low]]);
  ctx.strokeStyle = joint; ctx.lineWidth = 2.4; ctx.beginPath();
  // Joints fan out from a vanishing point above the board.
  for (let i = Math.floor((view.x - 640) / 92) - 1; i * 92 + 640 < view.x + view.w + 92; i += 1) {
    const x = 640 + i * 92; ctx.moveTo(x, y); ctx.lineTo(x + (x - 640) * (bottom - y) / 560, bottom);
  }
  ctx.stroke();
  strip(ctx, view, y, y + 5, [[0, "rgba(255, 244, 214, 0.42)"], [1, "rgba(255, 244, 214, 0)"]]);
}

export function stars(ctx, view, seed, count = 120) {
  const total = Math.round(count * view.w / 1280);
  for (let i = 0; i < total; i += 1) {
    const x = view.x + (i * (197 + seed * 31) + seed * 173 + (i * i * 7) % 61) % view.w;
    const y = view.top + (i * (89 + seed * 7) + 33 + (i * i * 13) % 47) % (500 - view.top);
    const size = i % 17 === 0 ? 2.5 : i % 5 === 0 ? 1.7 : 1;
    ctx.fillStyle = i % 7 === 0 ? "#ffd9c2" : i % 4 === 0 ? "#c4dcff" : "#fff8ea";
    ctx.globalAlpha = 0.4 + (i % 5) * 0.12;
    ctx.beginPath(); ctx.arc(x, y, size, 0, TAU); ctx.fill();
    if (i % 17 === 0) { ctx.globalAlpha = 1; glow(ctx, x, y, 13, "214, 226, 255", 0.42); }
  }
  ctx.globalAlpha = 1;
}

export function nebula(ctx, spots) {
  for (const [x, y, rx, ry, turn, rgb, alpha] of spots) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(turn); ctx.scale(1, ry / rx); glow(ctx, 0, 0, rx, rgb, alpha); ctx.restore();
  }
}

export function planet(ctx, x, y, r, light, dark, { ring = null, craters = false, bands = null, air = "190, 200, 255" } = {}) {
  glow(ctx, x, y, r * 1.75, air, 0.3);
  const loop = (from, to) => { ctx.beginPath(); ctx.ellipse(x, y, r * 1.85, r * 0.42, -0.3, from, to); ctx.strokeStyle = ring; ctx.lineWidth = r * 0.17; ctx.stroke(); };
  if (ring) loop(Math.PI, TAU);
  ctx.save(); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.clip();
  ctx.fillStyle = light; ctx.fillRect(x - r, y - r, r * 2, r * 2);
  if (bands) for (let i = 0; i < 5; i += 1) { ctx.fillStyle = bands; ctx.globalAlpha = 0.2 + (i % 2) * 0.16; ctx.beginPath(); ctx.ellipse(x, y - r + r * 0.4 * (i + 0.6), r * 1.2, r * 0.1, -0.18, 0, TAU); ctx.fill(); }
  ctx.globalAlpha = 1;
  if (craters) for (const [cx, cy, cr] of [[-0.36, -0.3, 0.2], [0.18, -0.52, 0.12], [0.1, 0.1, 0.24], [-0.48, 0.34, 0.14], [0.5, 0.42, 0.15], [0.48, -0.16, 0.09]]) {
    ctx.fillStyle = "rgba(70, 52, 104, 0.22)"; ctx.beginPath(); ctx.arc(x + cx * r, y + cy * r, cr * r, 0, TAU); ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.25)"; ctx.lineWidth = Math.max(1, r * 0.025); ctx.beginPath(); ctx.arc(x + cx * r, y + cy * r, cr * r, 0.2, 2); ctx.stroke();
  }
  ctx.fillStyle = radial(ctx, x - r * 0.45, y - r * 0.5, r * 0.3, r * 1.75, [[0, "rgba(255, 255, 255, 0.24)"], [0.4, "rgba(255, 255, 255, 0)"], [1, dark]]);
  ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.restore();
  if (ring) loop(0, Math.PI);
}

// Shafts of light, wide and soft; under water and through a window alike.
export function shafts(ctx, view, spots, bottom, rgb, alpha) {
  for (const [x, width, lean] of spots) {
    ctx.fillStyle = linear(ctx, 0, view.top, 0, bottom, [[0, `rgba(${rgb}, ${alpha})`], [1, `rgba(${rgb}, 0)`]]);
    closed(ctx, [[x, view.top], [x + width, view.top], [x + width * 1.9 + lean, bottom], [x + lean, bottom]]); ctx.fill();
  }
}

// A room: papered wall, skirting board, boarded floor and one patch of sun.
export function room(ctx, view, { wall, floor, pattern = "stripes", ink = "255, 255, 255", light = 470 }) {
  strip(ctx, view, view.top, 511, [[0, wall[0]], [0.6, wall[1]], [1, wall[2]]]);
  ctx.fillStyle = `rgba(${ink}, 0.1)`;
  if (pattern === "stripes") for (let i = Math.floor(view.x / 84); i * 84 < view.x + view.w; i += 1) ctx.fillRect(i * 84, view.top, 40, 496 - view.top);
  if (pattern === "dots") for (let row = Math.floor(view.top / 58); row * 58 < 480; row += 1) for (let i = Math.floor(view.x / 78) - 1; i * 78 < view.x + view.w; i += 1) { ctx.beginPath(); ctx.arc(i * 78 + (row & 1) * 39, row * 58 + 30, 6, 0, TAU); ctx.fill(); }
  if (pattern === "tiles") {
    ctx.strokeStyle = `rgba(${ink}, 0.24)`; ctx.lineWidth = 2; ctx.beginPath();
    for (let row = Math.floor(view.top / 58); row * 58 < 496; row += 1) {
      ctx.moveTo(view.x, row * 58); ctx.lineTo(view.x + view.w, row * 58);
      for (let i = Math.floor(view.x / 104) - 1; i * 104 < view.x + view.w; i += 1) { const x = i * 104 + (row & 1) * 52; ctx.moveTo(x, row * 58); ctx.lineTo(x, Math.min(496, row * 58 + 58)); }
    }
    ctx.stroke();
  }
  // Four panes of morning thrown across the wall.
  ctx.save(); ctx.transform(1, 0.16, -0.42, 1, light, 60);
  for (const [px, py] of [[0, 0], [118, 0], [0, 142], [118, 142]]) {
    ctx.fillStyle = linear(ctx, 0, 0, 0, 290, [[0, "rgba(255, 240, 190, 0.3)"], [1, "rgba(255, 224, 160, 0.13)"]]); ctx.fillRect(px, py, 106, 130);
  }
  ctx.restore();
  planks(ctx, view, 510, view.bottom, floor[0], floor[1]);
  strip(ctx, view, 484, 511, [[0, "rgba(255, 250, 236, 0.82)"], [0.16, "rgba(255, 250, 236, 0.6)"], [1, "rgba(214, 194, 206, 0.62)"]]);
  strip(ctx, view, 511, 530, [[0, "rgba(28, 15, 46, 0.32)"], [1, "rgba(28, 15, 46, 0)"]]);
}

export function windowFrame(ctx, x, y, w, h, skyTop, skyLow, { night = false } = {}) {
  glow(ctx, x + w / 2, y + h / 2, w * 1.05, night ? "150, 160, 255" : "255, 236, 184", 0.4);
  slab(ctx, x - 13, y - 13, w + 26, h + 26, "#f3e6d0", 12);
  ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, w, h, 6); ctx.clip();
  ctx.fillStyle = linear(ctx, 0, y, 0, y + h, [[0, skyTop], [1, skyLow]]); ctx.fillRect(x, y, w, h);
  cloud(ctx, x + w * 0.32, y + h * 0.42, w / 420, "#ffffff", "#e3e6f7", 0.85);
  cloud(ctx, x + w * 0.8, y + h * 0.28, w / 560, "#ffffff", "#e3e6f7", 0.7);
  ctx.fillStyle = "rgba(92, 164, 132, 0.8)"; ctx.beginPath(); ctx.ellipse(x + w * 0.24, y + h + 12, w * 0.44, h * 0.32, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = "rgba(70, 142, 122, 0.85)"; ctx.beginPath(); ctx.ellipse(x + w * 0.86, y + h + 14, w * 0.46, h * 0.26, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = "rgba(255, 255, 255, 0.2)"; closed(ctx, [[x + w * 0.1, y + h], [x + w * 0.42, y], [x + w * 0.56, y], [x + w * 0.24, y + h]]); ctx.fill();
  ctx.restore();
  ctx.fillStyle = "#f3e6d0"; ctx.fillRect(x + w / 2 - 5, y, 10, h); ctx.fillRect(x, y + h / 2 - 5, w, 10);
  slab(ctx, x - 24, y + h + 9, w + 48, 15, "#fff4de", 5);
}

export function curtain(ctx, x, y, w, h, colour, side) {
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y);
  ctx.quadraticCurveTo(x + w * (side > 0 ? 0.4 : 1.02), y + h * 0.6, x + w * (side > 0 ? 0.62 : 0.98), y + h);
  ctx.lineTo(x + w * (side > 0 ? 0.02 : 0.38), y + h);
  ctx.quadraticCurveTo(x + w * (side > 0 ? -0.02 : 0.6), y + h * 0.6, x, y); ctx.closePath();
  ctx.fillStyle = colour; ctx.fill(); volume(ctx, y, h, 0.8); edge(ctx, 2);
  ctx.save(); ctx.clip(); ctx.strokeStyle = "rgba(32, 18, 60, 0.17)"; ctx.lineWidth = 6;
  for (let i = 1; i < 5; i += 1) { ctx.beginPath(); ctx.moveTo(x + w * i / 5, y); ctx.quadraticCurveTo(x + w * (i / 5 - side * 0.12), y + h * 0.6, x + w * (i / 5 - side * 0.1), y + h); ctx.stroke(); }
  ctx.restore();
}

export function plant(ctx, x, y, size, pot = "#d9866a") {
  ctx.save(); ctx.translate(x, y); ctx.scale(size, size); softShadow(ctx, 0, 0, 46, 9);
  for (const [lean, tall, tint] of [[-46, 88, "#3f9a7d"], [44, 92, "#3f9a7d"], [-26, 122, "#55b38e"], [24, 126, "#55b38e"], [0, 142, "#6fc9a0"]]) {
    ctx.beginPath(); ctx.moveTo(-4, -44); ctx.quadraticCurveTo(lean * 0.2 - 15, -tall * 0.7, lean, -tall); ctx.quadraticCurveTo(lean * 0.6 + 16, -tall * 0.6, 5, -44); ctx.closePath();
    ctx.fillStyle = tint; ctx.fill(); volume(ctx, -tall, tall, 0.6);
  }
  shape(ctx, [[-31, -52], [31, -52], [23, 0], [-23, 0]], pot); slab(ctx, -36, -60, 72, 15, pot, 5); ctx.restore();
}

export function lamp(ctx, x, top, bottom, colour) {
  softShadow(ctx, x, bottom, 48, 9);
  stroke(ctx, [[x, bottom - 4], [x, top + 50]], "#8a6a7c", 7);
  slab(ctx, x - 34, bottom - 11, 68, 12, "#8a6a7c", 6);
  glow(ctx, x, top + 58, 178, "255, 226, 152", 0.5);
  shape(ctx, [[x - 31, top], [x + 31, top], [x + 53, top + 62], [x - 53, top + 62]], colour);
}

export function picture(ctx, x, y, w, h, frame, paint) {
  softShadow(ctx, x + w / 2, y + h + 7, w * 0.6, 12, 0.24);
  slab(ctx, x, y, w, h, frame, 7);
  ctx.save(); ctx.beginPath(); ctx.rect(x + 11, y + 11, w - 22, h - 22); ctx.clip(); paint(x + 11, y + 11, w - 22, h - 22); ctx.restore();
  ctx.strokeStyle = "rgba(38, 26, 62, 0.3)"; ctx.lineWidth = 2; ctx.strokeRect(x + 11, y + 11, w - 22, h - 22);
}

export function shelf(ctx, x, y, w, items) {
  softShadow(ctx, x + w / 2, y + 22, w * 0.56, 11, 0.24);
  let at = x + 12;
  for (const [kind, width, tall, colour] of items) {
    if (kind === "jar") { slab(ctx, at, y - tall, width, tall, colour, 8); slab(ctx, at + 3, y - tall - 8, width - 6, 10, "#f3e6d0", 3, 2); ctx.fillStyle = "rgba(255, 255, 255, 0.34)"; ctx.fillRect(at + 6, y - tall + 8, 4, tall - 18); }
    else { slab(ctx, at, y - tall, width, tall, colour, 3); ctx.fillStyle = "rgba(255, 250, 228, 0.5)"; ctx.fillRect(at + 3, y - tall + 9, width - 6, 4); }
    at += width + 5;
  }
  slab(ctx, x, y, w, 14, "#c99a72", 4);
}

// The last coat: air over the whole picture, light where the flight happens and
// a ground that is darker towards the viewer. It replaces one flat purple tint
// that made all 120 boards the same mud.
const AIR = Object.freeze({
  laundry: "214, 240, 238", "living-room": "236, 220, 246", kitchen: "255, 232, 208", garden: "226, 244, 226", park: "232, 240, 224", lake: "214, 240, 246",
  beach: "240, 238, 224", reef: "70, 160, 190", wreck: "74, 110, 170", harbour: "240, 214, 214", fairground: "150, 110, 180",
  spaceport: "138, 116, 186", moon: "104, 90, 160", station: "104, 100, 160", comet: "104, 90, 170", bedroom: "120, 90, 150",
});
export function finishScene(ctx, view, scene) {
  const air = AIR[scene] ?? AIR.bedroom;
  ctx.fillStyle = linear(ctx, 0, view.top, 0, view.bottom, [[0, `rgba(${air}, 0.05)`], [0.55, `rgba(${air}, 0.2)`], [0.86, `rgba(${air}, 0.1)`], [1, `rgba(${air}, 0)`]]);
  ctx.fillRect(view.x, view.top, view.w, view.bottom - view.top);
  strip(ctx, view, 586, view.bottom, [[0, "rgba(24, 12, 44, 0.12)"], [1, "rgba(24, 12, 44, 0.42)"]]);
}
