#!/usr/bin/env node
// Draws the examples' launcher key art (icon, cover, background, logo) into
// examples/<name>/art, from the same shapes, colours and font the carts draw
// with, at launcher sizes. The title and screenshot pictures come from the
// running carts instead: scripts/capture-art.mjs.
//
//   node scripts/make-art.mjs              # every example
//   node scripts/make-art.mjs starcatch    # one
//
// Needs ImageMagick 7 (`magick`) for the lettering and the final sizes, and
// cargo (to find macroquad's built-in font, the one both carts print with).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { Canvas, bounds, clamp, fbm, mix, mixc, ngon, rect, rgb, rng, scalec, sdCircle, sdPoly, smooth } from './art-canvas.mjs';
import { EMBLEM_RADIUS, emblemPixel } from './emblem.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, 'target', 'art-tmp');
mkdirSync(TMP, { recursive: true });

const magick = (...args) => execFileSync('magick', args.map(String), { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });

/** macroquad's built-in font (ProggyClean), from the macroquad the carts build with. */
function gameFont() {
  const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }));
  const mq = meta.packages.find((p) => p.name === 'macroquad');
  const font = path.join(path.dirname(mq.manifest_path), 'src', 'ProggyClean.ttf');
  if (!existsSync(font)) throw new Error(`macroquad's font is not at ${font}`);
  return font;
}

/**
 * Lettering as a transparent PNG: `lines` of text in the game's font, each
 * with its own fill (top and bottom colour, or one colour per letter) and
 * `scale`, a
 * dark outline and a soft shadow, so it reads over any picture.
 */
function lettering(out, font, lines, { size = 400, outline = 16, outlineColor = '#0a0c20', gap = 0.1, width } = {}) {
  const rows = lines.map((line, i) => {
    const mask = path.join(TMP, `row-${i}-mask.png`), fill = path.join(TMP, `row-${i}-fill.png`), row = path.join(TMP, `row-${i}.png`);
    magick('-background', 'none', '-fill', 'white', '-font', font, '-pointsize', Math.round(size * (line.scale ?? 1)), `label:${line.text}`, mask);
    const [w, h] = magick('identify', '-format', '%w %h', mask).trim().split(' ').map(Number);
    if (line.letters) {
      // One colour per letter: the font is monospaced, so equal columns.
      const cw = w / line.text.length;
      const cells = line.letters.flatMap((c, k) => ['(', '-size', `${Math.round((k + 1) * cw) - Math.round(k * cw)}x${h}`, `xc:${c}`, ')']);
      magick(...cells, '+append', fill);
    } else {
      magick('-size', `${w}x${h}`, `gradient:${line.fill[0]}-${line.fill[1]}`, fill);
    }
    magick(fill, mask, '-alpha', 'off', '-compose', 'CopyOpacity', '-composite', '-trim', '+repage', row);
    return row;
  });
  const stacked = path.join(TMP, 'rows.png');
  magick(...rows.flatMap((r, i) => (i ? ['(', '-size', `1x${Math.round(size * gap)}`, 'xc:none', ')', r] : [r])), '-background', 'none', '-gravity', 'center', '-append', '-bordercolor', 'none', '-border', outline * 4, stacked);
  magick(
    stacked,
    // the outline: the letters grown by `outline`, in the dark colour
    '(', '+clone', '-alpha', 'extract', '-morphology', 'Dilate', `Square:${outline}`, '-background', outlineColor, '-alpha', 'shape', ')',
    // the shadow: the outline again, lower, blurred
    '(', '+clone', '-background', 'black', '-shadow', `70x${outline}+0+${Math.round(outline * 0.9)}`, ')',
    '-reverse', '-background', 'none', '-layers', 'merge', '+repage', '-trim', '+repage',
    ...(width ? ['-resize', `${width}x`] : []), '-depth', 8,
    out,
  );
}

/** Scale a picture down to its final size with a good filter. */
const finish = (src, out, size, extra = []) => magick(src, '-filter', 'Lanczos', '-resize', `${size}!`, ...extra, out);

// ════════════════════════════════════════════════════════════════════════
// starcatch: the game's own shapes and colours (examples/starcatch/src/main.rs)
// ════════════════════════════════════════════════════════════════════════
const SC = {
  sky: rgb(8, 10, 28),
  ground: rgb(24, 30, 70),
  gold: rgb(255, 203, 0),
  glow: [1.0, 0.75, 0.25],
  rock: rgb(120, 96, 84),
  rockEdge: rgb(70, 52, 46),
  hull: [0.35, 0.85, 0.95],
  deck: [0.9, 0.95, 1.0],
  dome: [1.0, 0.5, 0.7],
};

/** Night sky: the game's navy, a faint nebula, and its star field as points of light. */
function scSky(c, u, seed, { nebula = 1, stars = 1 } = {}) {
  const { w, h } = c;
  c.fill((x, y, o) => {
    const v = y / h;
    const n = fbm(x / (190 * u) + seed, y / (190 * u), 5);
    const m = fbm(x / (90 * u) + 40 + seed, y / (90 * u) + 7, 4);
    const cloud = nebula * smooth(0.42, 0.8, n) * (0.55 + 0.45 * m);
    const tint = mixc(rgb(70, 40, 150), rgb(20, 110, 150), smooth(0.35, 0.7, m));
    o[0] = mix(0.024, 0.05, v) + tint[0] * cloud * 0.34;
    o[1] = mix(0.03, 0.062, v) + tint[1] * cloud * 0.34;
    o[2] = mix(0.095, 0.2, v) + tint[2] * cloud * 0.34;
  });
  const r = rng(seed * 977 + 3);
  const n = Math.round(((w * h) / (u * u)) / 1500 * stars);
  for (let i = 0; i < n; i++) {
    const x = r() * w, y = r() * h, z = 0.2 + 0.8 * r();
    const b = 0.3 + 0.5 * z;
    const col = [b, b, Math.min(1, b + 0.12)];
    c.glow(x, y, (1.6 + 2.6 * z) * u * 0.8, col, 0.95, 2.2);
    if (z > 0.93) {
      const f = 9 * u * z;
      c.streak(x, y, x + f, y, 1.4 * u, col, 0.6); c.streak(x, y, x - f, y, 1.4 * u, col, 0.6);
      c.streak(x, y, x, y + f, 1.4 * u, col, 0.6); c.streak(x, y, x, y - f, 1.4 * u, col, 0.6);
    }
  }
}

/** The strip of ground along the bottom, with light rising off it. */
function scGround(c, u, top) {
  c.paint([0, top - 90 * u, c.w, top], (x, y, o) => {
    o[0] = 0.2; o[1] = 0.3; o[2] = 0.75;
    o[3] = 0.3 * Math.pow(1 - (top - y) / (90 * u), 2.4);
  }, 'add');
  c.paint([0, top, c.w, c.h], (x, y, o) => {
    const t = clamp((y - top) / (c.h - top + 1));
    o[0] = mix(0.13, SC.ground[0] * 0.8, t); o[1] = mix(0.17, SC.ground[1] * 0.8, t); o[2] = mix(0.4, SC.ground[2] * 0.85, t);
    o[3] = 1;
  });
  c.paint([0, top - 1.5 * u, c.w, top + 1.5 * u], (x, y, o) => {
    o[0] = 0.45; o[1] = 0.6; o[2] = 1.0;
    o[3] = 0.55 * (1 - Math.abs(y - top) / (1.5 * u));
  }, 'add');
}

/** A falling star: the game's gold square with its white core, glowing, with a trail. */
function scStar(c, x, y, size, rot, { trail = 0, flare = 1 } = {}) {
  if (trail > 0) {
    c.streak(x, y, x, y - trail, size * 2.1, SC.glow, 0.5);
    c.streak(x, y, x, y - trail * 0.72, size * 1.0, [1, 0.95, 0.7], 0.55);
  }
  c.glow(x, y, size * 6.5, SC.glow, 0.34 * flare, 2.6);
  c.glow(x, y, size * 2.6, SC.glow, 0.5, 1.8);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    c.streak(x, y, x + dx * size * 4.6 * flare, y + dy * size * 4.6 * flare, size * 0.55, [1, 0.9, 0.6], 0.75);
  }
  const outer = ngon(x, y, 4, size, rot);
  c.shape(sdPoly(outer), bounds(outer, 2), (px, py, o) => {
    const t = clamp(Math.hypot(px - x, py - y) / size);
    o[0] = 1; o[1] = mix(0.93, SC.gold[1] * 0.92, t); o[2] = mix(0.5, 0.0, t);
  });
  const inner = ngon(x, y, 4, size * 0.5, rot + 45);
  c.shape(sdPoly(inner), bounds(inner, 2), [1, 1, 1]);
  c.glow(x, y, size * 0.9, [1, 1, 0.9], 0.35, 1.5);
}

/** A rock: the game's seven-sided stone, lit from the upper left, with a dusty trail. */
function scRock(c, x, y, size, rot, { trail = 0, dim = 1 } = {}) {
  if (trail > 0) c.streak(x, y, x, y - trail, size * 1.7, rgb(200, 120, 90), 0.2 * dim);
  const pts = ngon(x, y, 7, size, rot);
  const sdf = sdPoly(pts);
  const a0 = (rot * Math.PI) / 180, step = (2 * Math.PI) / 7;
  c.shape(sdf, bounds(pts, 2), (px, py, o) => {
    const a = Math.atan2(py - y, px - x);
    const k = Math.floor((((a - a0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) / step);
    const mid = a0 + (k + 0.5) * step;
    const light = Math.cos(mid) * -0.64 + Math.sin(mid) * -0.77;
    const r = Math.hypot(px - x, py - y) / size;
    const shade = (r < 0.5 ? 1.02 + 0.1 * light : 0.84 + 0.34 * light) * dim;
    o[0] = SC.rock[0] * shade; o[1] = SC.rock[1] * shade; o[2] = SC.rock[2] * shade;
  });
  c.stroke(sdf, bounds(pts, size * 0.1), Math.max(1.5, size * 0.09), scalec(SC.rockEdge, dim));
}

/** The ship: cyan hull, pale deck, pink dome, as the game draws it, with engine light under it. */
function scShip(c, x, y, k) {
  for (const sx of [-20, 20]) {
    c.streak(x + sx * k, y + 16 * k, x + sx * k, y + 62 * k, 15 * k, SC.hull, 0.85);
    c.streak(x + sx * k, y + 16 * k, x + sx * k, y + 40 * k, 7 * k, [1, 1, 1], 0.8);
  }
  c.glow(x, y + 4 * k, 80 * k, SC.hull, 0.2, 2.2);
  const hull = [[x - 34 * k, y + 14 * k], [x + 34 * k, y + 14 * k], [x, y - 18 * k]];
  c.shape(sdPoly(hull), bounds(hull, 2), (px, py, o) => {
    const side = px < x ? 1.1 : 0.8;
    const v = 1.06 - 0.14 * clamp((py - (y - 18 * k)) / (32 * k));
    o[0] = SC.hull[0] * side * v; o[1] = SC.hull[1] * side * v; o[2] = Math.min(1, SC.hull[2] * side * v);
  });
  const deck = rect(x, y + 14 * k, 68 * k, 8 * k);
  c.shape(sdPoly(deck), bounds(deck, 2), (px, py, o) => {
    const v = 1 - 0.22 * clamp((py - (y + 10 * k)) / (8 * k));
    o[0] = SC.deck[0] * v; o[1] = SC.deck[1] * v; o[2] = SC.deck[2] * v;
  });
  c.glow(x, y - 2 * k, 20 * k, SC.dome, 0.45, 2);
  c.shape(sdCircle(x, y - 2 * k, 7 * k), [x - 8 * k, y - 10 * k, x + 8 * k, y + 6 * k], (px, py, o) => {
    const t = clamp(Math.hypot(px - (x - 2.2 * k), py - (y - 4.4 * k)) / (9 * k));
    o[0] = 1; o[1] = mix(0.86, 0.42, t); o[2] = mix(0.92, 0.62, t);
  });
}

/** The burst of square sparks a catch throws off. */
function scSparks(c, x, y, n, spread, size, color, seed) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, d = Math.pow(r(), 0.7) * spread;
    const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d * 0.8 - spread * 0.15;
    const s = size * (0.5 + r()), al = 0.45 + 0.55 * r();
    c.glow(px, py, s * 3.2, color, 0.3 * al, 2);
    const sq = rect(px, py, s, s);
    c.shape(sdPoly(sq), bounds(sq, 1), color, { alpha: al });
  }
}

function starcatch(font) {
  const art = path.join(ROOT, 'examples', 'starcatch', 'art');
  mkdirSync(art, { recursive: true });

  // Background, 3840x2160: one unit of the game's 960x540 field is four pixels.
  {
    const u = 4, c = new Canvas(3840, 2160);
    const g = (v) => v * u;
    scSky(c, u, 11);
    scRock(c, g(585), g(118), g(15), 20, { trail: g(70), dim: 0.7 });
    scRock(c, g(905), g(352), g(26), 48, { trail: g(150) });
    scRock(c, g(742), g(214), g(21), 8, { trail: g(120) });
    scStar(c, g(642), g(300), g(13), 22, { trail: g(170) });
    scStar(c, g(868), g(128), g(15), 64, { trail: g(190) });
    scStar(c, g(494), g(186), g(10), 40, { trail: g(120), flare: 0.8 });
    scStar(c, g(770), g(398), g(18), 12, { trail: g(230), flare: 1.15 });
    scSparks(c, g(748), g(448), 46, g(58), g(4), SC.gold, 5);
    scShip(c, g(742), g(480), u * 1.25);
    scGround(c, u, g(520));
    c.vignette(0.5, 0.5);
    const big = path.join(TMP, 'starcatch-background.png');
    c.save(big);
    magick(big, '-quality', 90, path.join(art, 'background.jpg'));
  }

  // Cover, 1200x1800, drawn at twice that.
  {
    const u = 5.6, c = new Canvas(2400, 3600);
    scSky(c, u, 23, { nebula: 1.25 });
    scRock(c, 380, 1880, 120, 14, { trail: 620, dim: 0.85 });
    scRock(c, 2080, 2360, 160, 52, { trail: 760 });
    scRock(c, 1940, 1420, 84, 30, { trail: 430, dim: 0.65 });
    scStar(c, 520, 2560, 70, 30, { trail: 760 });
    scStar(c, 1960, 1880, 52, 58, { trail: 560, flare: 0.85 });
    scStar(c, 330, 1440, 40, 18, { trail: 420, flare: 0.8 });
    scStar(c, 1200, 2130, 150, 20, { trail: 980, flare: 1.2 });
    scSparks(c, 1200, 2700, 60, 400, 22, SC.gold, 9);
    scShip(c, 1200, 3060, 10.5);
    scGround(c, u, 3460);
    c.vignette(0.5, 0.55);
    const big = path.join(TMP, 'starcatch-cover.png'), name = path.join(TMP, 'starcatch-cover-name.png');
    c.save(big);
    lettering(name, font, [
      { text: 'STAR', fill: ['#fff3a8', '#ffb400'] },
      { text: 'CATCH', fill: ['#ffffff', '#8fe6f7'] },
    ], { size: 520, outline: 18, width: 1010 });
    finish(big, path.join(TMP, 'starcatch-cover-small.png'), '1200x1800');
    magick(path.join(TMP, 'starcatch-cover-small.png'), name, '-gravity', 'north', '-geometry', '+0+84', '-composite', '-quality', 92, path.join(art, 'cover.jpg'));
  }

  // Icon, 512x512, drawn at 1536: a star dropping into the ship.
  {
    const u = 6, c = new Canvas(1536, 1536);
    scSky(c, u, 31, { nebula: 1.5, stars: 0.6 });
    c.glow(768, 700, 900, rgb(60, 70, 190), 0.3, 1.6);
    scStar(c, 768, 560, 150, 20, { trail: 520, flare: 0.82 });
    scSparks(c, 768, 880, 22, 230, 20, SC.gold, 4);
    scShip(c, 768, 1085, 8.6);
    c.vignette(0.55, 0.6);
    const big = path.join(TMP, 'starcatch-icon.png');
    c.save(big);
    finish(big, path.join(art, 'icon.png'), '512x512');
  }

  // Logo: the name in the game's font, as on its title screen.
  lettering(path.join(art, 'logo.png'), font, [{ text: 'STARCATCH', fill: ['#fff3a8', '#ffb400'] }], { size: 420, outline: 16, width: 1600 });
}

// ════════════════════════════════════════════════════════════════════════
// shapes: every thing the tour draws (examples/shapes/src/main.rs)
// ════════════════════════════════════════════════════════════════════════
const SH = {
  back: rgb(18, 24, 38),
  grid: rgb(40, 52, 76),
  red: rgb(230, 70, 70),
  yellow: rgb(250, 200, 80),
  green: rgb(80, 200, 120),
  blue: rgb(120, 180, 255),
  purple: rgb(200, 120, 255),
  orange: rgb(255, 140, 60),
  white: [1, 1, 1],
  panel: rgb(30, 20, 50),
};
const hsl = (h) => {
  const f = (n) => {
    const k = (n + h * 12) % 12;
    return 0.5 - 0.5 * clamp(Math.min(k - 3, 9 - k), -1, 1);
  };
  return [f(0), f(8), f(4)];
};

/** The demo's backdrop: dark slate with its grid, lit a little toward one spot. */
function shBack(c, cell, lx, ly) {
  const { w, h } = c;
  const line = Math.max(1, cell / 40);
  c.fill((x, y, o) => {
    const d = Math.hypot((x - lx) / w, (y - ly) / w);
    const lift = 1 + 0.9 * Math.pow(clamp(1 - d / 0.75), 2);
    const gx = Math.abs(((x + cell / 2) % cell) - cell / 2), gy = Math.abs(((y + cell / 2) % cell) - cell / 2);
    const g = clamp(1 - (Math.min(gx, gy) - line / 2));
    o[0] = mix(SH.back[0], SH.grid[0], g) * lift;
    o[1] = mix(SH.back[1], SH.grid[1], g) * lift;
    o[2] = mix(SH.back[2], SH.grid[2], g) * lift;
  });
}

/** A flat-coloured shape lifted off the page: shadow, a little glow, a soft light across it. */
function shSolid(c, sdf, box, color, u) {
  c.shadow(sdf, box, 10 * u, 14 * u, 22 * u, 0.5);
  c.halo(sdf, box, 46 * u, color, 0.1, 2);
  const [x0, y0, x1, y1] = box;
  c.shape(sdf, box, (x, y, o) => {
    const t = clamp(((x - x0) / (x1 - x0) + (y - y0) / (y1 - y0)) / 2);
    const k = 1.14 - 0.3 * t;
    o[0] = Math.min(1, color[0] * k); o[1] = Math.min(1, color[1] * k); o[2] = Math.min(1, color[2] * k);
  });
}
/** An outline shape (draw_*_lines), lifted the same way. */
function shLines(c, sdf, box, width, color, u) {
  const line = (x, y) => Math.abs(sdf(x, y)) - width / 2;
  const b = [box[0] - width, box[1] - width, box[2] + width, box[3] + width];
  c.shadow(line, b, 8 * u, 11 * u, 14 * u, 0.5);
  c.halo(line, b, 30 * u, color, 0.16, 2);
  c.shape(line, b, color);
}

const shRect = (c, x, y, w, h, rot, u) => { const p = rect(x, y, w * u, h * u, rot); shSolid(c, sdPoly(p), bounds(p, 2), SH.red, u); };
const shRectLines = (c, x, y, w, h, rot, u) => { const p = rect(x, y, w * u, h * u, rot); shLines(c, sdPoly(p), bounds(p, 2), 4 * u, SH.yellow, u); };
const shCircle = (c, x, y, r, u) => shSolid(c, sdCircle(x, y, r * u), [x - r * u - 2, y - r * u - 2, x + r * u + 2, y + r * u + 2], SH.green, u);
const shCircleLines = (c, x, y, r, u) => shLines(c, sdCircle(x, y, r * u), [x - r * u, y - r * u, x + r * u, y + r * u], 3 * u, SH.blue, u);
const shTriangle = (c, x, y, s, rot, u) => {
  // the tour's triangle: base 120, height 80
  const a = (rot * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a);
  const p = [[-60, 27], [0, -53], [60, 27]].map(([px, py]) => [x + (px * cs - py * sn) * s * u, y + (px * sn + py * cs) * s * u]);
  shSolid(c, sdPoly(p), bounds(p, 2), SH.purple, u);
};
const shHex = (c, x, y, r, rot, u) => { const p = ngon(x, y, 6, r * u, rot); shSolid(c, sdPoly(p), bounds(p, 2), SH.orange, u); };
const shPentLines = (c, x, y, r, rot, u) => { const p = ngon(x, y, 5, r * u, rot); shLines(c, sdPoly(p), bounds(p, 2), 3 * u, SH.white, u); };

/** The emblem texture from the cart's assets, at any size and turn. */
function shEmblem(c, x, y, r, rot, u) {
  const R = r * u, k = EMBLEM_RADIUS / R, a = (-rot * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a);
  const sdf = sdCircle(x, y, R), box = [x - R - 2, y - R - 2, x + R + 2, y + R + 2];
  c.shadow(sdf, box, 10 * u, 14 * u, 22 * u, 0.5);
  c.halo(sdf, box, 50 * u, rgb(255, 170, 60), 0.12, 2);
  c.shape(sdf, box, (px, py, o) => {
    // four samples a pixel: the formula has hard edges of its own
    let r0 = 0, g0 = 0, b0 = 0;
    for (const [ox, oy] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) {
      const dx = (px + ox - x) * k, dy = (py + oy - y) * k;
      const e = emblemPixel(dx * cs - dy * sn, dx * sn + dy * cs) ?? [230, 240, 250];
      r0 += e[0]; g0 += e[1]; b0 += e[2];
    }
    o[0] = r0 / 1020; o[1] = g0 / 1020; o[2] = b0 / 1020;
  });
}
/** The checkerboard texture the tour makes in code: 32x32 texels, drawn with hard texel edges. */
function shChecker(c, x, y, size, rot, u) {
  const S = size * u, p = rect(x, y, S, S, rot), a = (-rot * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a);
  const sdf = sdPoly(p), box = bounds(p, 2);
  c.shadow(sdf, box, 10 * u, 14 * u, 22 * u, 0.5);
  c.shape(sdf, box, (px, py, o) => {
    const dx = px - x, dy = py - y;
    const tx = clamp(Math.floor(((dx * cs - dy * sn) / S + 0.5) * 32), 0, 31), ty = clamp(Math.floor(((dx * sn + dy * cs) / S + 0.5) * 32), 0, 31);
    const on = ((tx >> 3) + (ty >> 3)) % 2 === 0, g = (tx + ty) / 62;
    if (on) { o[0] = 0.95; o[1] = 0.35 + 0.4 * g; o[2] = 0.55; } else { o[0] = 0.15; o[1] = 0.2 + 0.3 * g; o[2] = 0.35; }
  });
}
/** The render target: six coloured dots circling in a 160x90 picture, shown large in a white frame. */
function shTarget(c, x, y, w, rot, t, u) {
  const W = w * u, H = (W * 9) / 16, p = rect(x, y, W, H, rot), a = (-rot * Math.PI) / 180, cs = Math.cos(a), sn = Math.sin(a);
  const sdf = sdPoly(p), box = bounds(p, 4 * u);
  c.shadow(sdf, box, 12 * u, 16 * u, 26 * u, 0.55);
  const dots = [];
  for (let i = 0; i < 6; i++) dots.push([80 + 50 * Math.cos(t * 1.5 + i), 45 + 25 * Math.sin(t * 1.5 + i), hsl(i / 6)]);
  c.shape(sdf, box, (px, py, o) => {
    const dx = px - x, dy = py - y;
    const tx = Math.floor(((dx * cs - dy * sn) / W + 0.5) * 160) + 0.5, ty = Math.floor(((dx * sn + dy * cs) / H + 0.5) * 90) + 0.5;
    o[0] = SH.panel[0]; o[1] = SH.panel[1]; o[2] = SH.panel[2];
    for (const [cx, cy, col] of dots) if (Math.hypot(tx - cx, ty - cy) < 6) { o[0] = col[0]; o[1] = col[1]; o[2] = col[2]; }
  });
  c.shape((px, py) => Math.abs(sdf(px, py)) - 1.5 * u, box, SH.white);
}

function shapes(font) {
  const art = path.join(ROOT, 'examples', 'shapes', 'art');
  mkdirSync(art, { recursive: true });

  // Background, 3840x2160: the tour's pieces let loose across its grid, the left kept calm.
  {
    const u = 4, c = new Canvas(3840, 2160);
    shBack(c, 160, 2700, 1000);
    shRectLines(c, 2050, 560, 190, 126, -14, u);
    shCircleLines(c, 3590, 1800, 58, u);
    shPentLines(c, 1730, 1500, 66, 12, u);
    shTarget(c, 2850, 1640, 290, 7, 0.9, u);
    shRect(c, 2520, 420, 200, 132, 9, u);
    shChecker(c, 3290, 560, 150, -11, u);
    shTriangle(c, 2140, 1130, 1.55, 14, u);
    shCircle(c, 2760, 1010, 74, u);
    shHex(c, 3330, 1090, 80, 22, u);
    shEmblem(c, 2180, 1740, 66, 24, u);
    c.vignette(0.5, 0.5);
    const big = path.join(TMP, 'shapes-background.png');
    c.save(big);
    magick(big, '-quality', 90, path.join(art, 'background.jpg'));
  }

  // Cover, 1200x1800, drawn at twice that.
  {
    const u = 4.4, c = new Canvas(2400, 3600);
    shBack(c, 200, 1200, 2300);
    shRectLines(c, 1650, 1700, 190, 126, 12, u);
    shCircleLines(c, 420, 3060, 70, u);
    shPentLines(c, 1980, 2500, 64, -8, u);
    shTarget(c, 1520, 3170, 270, -6, 2.2, u);
    shRect(c, 600, 1800, 200, 132, -10, u);
    shChecker(c, 1940, 2060, 110, 14, u);
    shCircle(c, 1500, 2160, 84, u);
    shTriangle(c, 760, 2500, 1.7, -12, u);
    shHex(c, 1250, 2620, 86, 18, u);
    shEmblem(c, 520, 2260, 56, -20, u);
    c.vignette(0.5, 0.55);
    const big = path.join(TMP, 'shapes-cover.png'), name = path.join(TMP, 'shapes-cover-name.png');
    c.save(big);
    lettering(name, font, [
      { text: 'macroquad', fill: ['#ffffff', '#b9c6e2'] },
      { text: 'SHAPES', scale: 1.5, letters: ['#e64646', '#fac850', '#50c878', '#78b4ff', '#c878ff', '#ff8c3c'] },
    ], { size: 400, outline: 15, width: 1060, outlineColor: '#070a12' });
    finish(big, path.join(TMP, 'shapes-cover-small.png'), '1200x1800');
    magick(path.join(TMP, 'shapes-cover-small.png'), name, '-gravity', 'north', '-geometry', '+0+96', '-composite', '-quality', 92, path.join(art, 'cover.jpg'));
  }

  // Icon, 512x512, drawn at 1536: three of the shapes, overlapping.
  {
    const u = 6.2, c = new Canvas(1536, 1536);
    shBack(c, 192, 768, 768);
    shCircleLines(c, 768, 768, 88, u);
    shHex(c, 985, 930, 44, 16, u);
    shCircle(c, 560, 930, 44, u);
    shTriangle(c, 768, 570, 0.95, 0, u);
    c.vignette(0.5, 0.6);
    const big = path.join(TMP, 'shapes-icon.png');
    c.save(big);
    finish(big, path.join(art, 'icon.png'), '512x512');
  }

  lettering(path.join(art, 'logo.png'), font, [
    { text: 'macroquad shapes', letters: [...Array(10).fill('#ffffff'), '#e64646', '#fac850', '#50c878', '#78b4ff', '#c878ff', '#ff8c3c'] },
  ], { size: 360, outline: 14, width: 1800, outlineColor: '#070a12' });
}

// ════════════════════════════════════════════════════════════════════════
const all = { starcatch, shapes };
const want = process.argv.slice(2);
const font = gameFont();
for (const name of want.length ? want : Object.keys(all)) {
  if (!all[name]) throw new Error(`no key art for "${name}": ${Object.keys(all).join(', ')}`);
  all[name](font);
  console.log(`${name}: icon, cover, background, logo -> examples/${name}/art`);
}
rmSync(TMP, { recursive: true, force: true });
