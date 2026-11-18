#!/usr/bin/env node
// The cart gate: checks the packed examples in dist/ on the wasmcart Node host
// (CartHost, real GL through webgl-node).
//
//   1. imports: only env/gl/wasi* modules, env only wc_* functions, nothing
//      from wasm-bindgen; the wasmcart exports are present.
//   2. shapes: pixels where the demo draws known colours, an asset texture
//      on screen, and motion between two frames.
//   3. starcatch: a bot driving pad 0 starts the game, steers and scores;
//      the music reaches the audio ring.
//
// Every check has a control that must FAIL (a black frame, a frame compared
// with itself, a run with no input, a cart with no sound). A control that
// passes means the check cannot tell good from broken, and fails the gate.
//
//   node scripts/check-carts.mjs [--shots <dir>]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { CartHost } from 'wasmcart';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const shotsArg = process.argv.indexOf('--shots');
const SHOTS = shotsArg > 0 ? path.resolve(process.argv[shotsArg + 1]) : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

let failed = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? '   ' + detail : ''}`);
  if (!ok) failed++;
}
/** A control must fail: `wouldPass` true means the check is blind. */
function control(name, wouldPass, detail = '') {
  check(`control: ${name} is rejected`, !wouldPass, detail);
}

// ─── 1. imports ─────────────────────────────────────────────────────────

const WC_EXPORTS = ['wc_get_info', 'wc_init', 'wc_render', 'memory'];
function importProblems(bytes) {
  const mod = new WebAssembly.Module(bytes);
  const problems = [];
  for (const i of WebAssembly.Module.imports(mod)) {
    const okModule = i.module === 'env' || i.module === 'gl' || i.module.startsWith('wasi');
    if (!okModule) problems.push(`module ${i.module}.${i.name}`);
    if (i.module === 'env' && !i.name.startsWith('wc_')) problems.push(`env.${i.name} is not a wasmcart import`);
    if (/wbindgen|wbg/.test(i.name) || /wbindgen|wbg/.test(i.module)) problems.push(`wasm-bindgen import ${i.module}.${i.name}`);
  }
  const exports = WebAssembly.Module.exports(mod).map((e) => e.name);
  for (const e of WC_EXPORTS) if (!exports.includes(e)) problems.push(`missing export ${e}`);
  return { problems, imports: WebAssembly.Module.imports(mod) };
}

for (const name of ['shapes', 'starcatch']) {
  const bytes = readFileSync(path.join(ROOT, 'target', 'wasm32-unknown-unknown', 'release', `${name}.wasm`));
  const { problems, imports } = importProblems(bytes);
  const mods = [...new Set(imports.map((i) => i.module))].join(',');
  check(`${name}: imports are wasmcart only`, problems.length === 0,
    problems.length ? problems.join('; ') : `${imports.length} imports from ${mods}`);
}
{
  // Control: an unpatched miniquad build imports gl.js's env functions.
  const wat = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 2, 20, 1, 3, 101, 110, 118, 12,
    99, 97, 110, 118, 97, 115, 95, 119, 105, 100, 116, 104, 0, 0,
  ]); // (module (import "env" "canvas_width" (func)))
  control('a cart importing env.canvas_width', importProblems(wat).problems.every((p) => !p.includes('canvas_width')));
}

// ─── helpers ────────────────────────────────────────────────────────────

async function boot(name) {
  const cart = new CartHost();
  await cart.load(path.join(DIST, `${name}.wasc`), {});
  cart.setFixedStep(1000 / 60);
  return cart;
}

/** The GL frame as top-down RGBA. */
function grab(cart) {
  const gl = cart.getGlContext();
  const { width: w, height: h } = cart.getInfo();
  const raw = new Uint8Array(w * h * 4);
  const read = () => gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
  if (!cart.withRenderedFrame(read)) read();
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) out.set(raw.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
  return { w, h, data: out };
}

const px = (f, x, y) => Array.from(f.data.subarray((y * f.w + x) * 4, (y * f.w + x) * 4 + 3));
const near = (a, b, tol = 24) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
function changed(a, b) {
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 30) n++;
  }
  return n;
}
function countWhere(f, pred, box = { x: 0, y: 0, w: f.w, h: f.h }) {
  let n = 0;
  for (let y = box.y; y < box.y + box.h; y++) {
    for (let x = box.x; x < box.x + box.w; x++) {
      const i = (y * f.w + x) * 4;
      if (pred(f.data[i], f.data[i + 1], f.data[i + 2])) n++;
    }
  }
  return n;
}
function rms(chunks) {
  let s = 0, n = 0;
  for (const c of chunks) for (const v of c) { s += v * v; n++; }
  return { rms: n ? Math.sqrt(s / n) : 0, samples: n };
}

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function savePng(file, f) {
  if (!SHOTS) return;
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const raw = Buffer.alloc((f.w * 4 + 1) * f.h);
  for (let y = 0; y < f.h; y++) Buffer.from(f.data.buffer, y * f.w * 4, f.w * 4).copy(raw, y * (f.w * 4 + 1) + 1);
  const ih = Buffer.alloc(13); ih.writeUInt32BE(f.w, 0); ih.writeUInt32BE(f.h, 4); ih[8] = 8; ih[9] = 6;
  writeFileSync(path.join(SHOTS, file), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

// ─── 2. shapes ──────────────────────────────────────────────────────────

let shapesAudio;
{
  const cart = await boot('shapes');
  const audio = [];
  let f60, f120;
  for (let i = 1; i <= 120; i++) {
    const fr = cart.runFrame([]);
    if (fr.audio) audio.push(Float32Array.from(fr.audio));
    if (i === 60) f60 = grab(cart);
  }
  f120 = grab(cart);
  savePng('shapes.png', f120);
  shapesAudio = rms(audio);

  check('shapes: resolution from the game Conf', f120.w === 960 && f120.h === 540, `${f120.w}x${f120.h}`);
  const expect = [
    ['red rectangle', 100, 100, [230, 70, 70]],
    ['green circle', 380, 100, [80, 200, 120]],
    ['background', 20, 300, [18, 24, 38]],
    ['code texture', 426, 326, [242, 95, 140]],
  ];
  const pixelChecks = (f) => expect.map(([n, x, y, c]) => ({ n, got: px(f, x, y), ok: near(px(f, x, y), c) }));
  for (const r of pixelChecks(f120)) check(`shapes: ${r.n}`, r.ok, `got ${r.got.join(',')}`);
  // The emblem (assets/emblem.png) is orange and orbits inside this box;
  // nothing else drawn there is.
  const orbit = { x: 30, y: 300, w: 340, h: 180 };
  const orange = (f) => countWhere(f, (r, g, b) => r > 230 && g > 110 && g < 210 && b < 70, orbit);
  check('shapes: texture loaded from cart assets is drawn', orange(f120) > 300, `${orange(f120)} orange px`);
  const moved = changed(f60, f120);
  check('shapes: picture moves between frames 60 and 120', moved > 2000, `${moved} px changed`);

  const black = { w: f120.w, h: f120.h, data: new Uint8Array(f120.data.length) };
  control('pixel checks against a black frame', pixelChecks(black).some((r) => r.ok) || orange(black) > 300);
  control('motion check of a frame against itself', changed(f120, f120) > 2000);
  cart.destroy?.();
}

// ─── 3. starcatch ───────────────────────────────────────────────────────

const BTN_A = 1 << 0, BTN_LEFT = 1 << 10, BTN_RIGHT = 1 << 11;

/** Play `frames` frames. `bot` true steers toward stars; false holds nothing. */
async function play(frames, bot) {
  const cart = await boot('starcatch');
  const v = (n) => { try { return cart.readDebugValue(n).value; } catch { return null; } };
  const audio = [];
  let maxScore = 0, minX = Infinity, maxX = -Infinity, started = false;
  for (let i = 0; i < frames; i++) {
    let buttons = 0;
    if (bot) {
      if (v('mode') !== 1) buttons = i % 20 < 3 ? BTN_A : 0;
      else {
        const sx = v('next_star_x'), x = v('ship_x');
        if (sx >= 0 && sx < x - 8) buttons = BTN_LEFT;
        else if (sx >= 0 && sx > x + 8) buttons = BTN_RIGHT;
      }
    }
    const fr = cart.runFrame([{ connected: true, buttons }]);
    if (fr.audio) audio.push(Float32Array.from(fr.audio));
    if (v('mode') === 1) {
      started = true;
      const x = v('ship_x');
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    }
    maxScore = Math.max(maxScore, v('score') ?? 0);
  }
  const shot = grab(cart);
  cart.destroy?.();
  return { started, maxScore, travel: started ? maxX - minX : 0, audio: rms(audio), shot };
}

{
  const run = await play(1200, true);
  savePng('starcatch.png', run.shot);
  check('starcatch: pad A starts the game', run.started);
  check('starcatch: pad d-pad steers the ship', run.travel > 200, `travel ${run.travel.toFixed(0)} px`);
  check('starcatch: the bot catches stars', run.maxScore >= 30, `best score ${run.maxScore}`);
  check('starcatch: sound reaches the audio ring', run.audio.rms > 0.01, `rms ${run.audio.rms.toFixed(4)} over ${run.audio.samples} samples`);

  const idle = await play(600, false);
  control('a run with no input as a played game', idle.started || idle.maxScore > 0 || idle.travel > 0,
    `started=${idle.started} score=${idle.maxScore}`);
  // debug::input_i32: a host write switches the cart's autopilot on.
  {
    const auto = async (on) => {
      const cart = await boot('starcatch');
      for (let i = 0; i < 10; i++) cart.runFrame([]);
      cart.writeDebugValue('autopilot', on ? 1 : 0);
      for (let i = 0; i < 900; i++) cart.runFrame([]);
      const r = { mode: cart.readDebugValue('mode').value, score: cart.readDebugValue('score').value, flag: cart.readDebugValue('autopilot').value };
      cart.destroy?.();
      return r;
    };
    const on = await auto(true);
    check('starcatch: a host write to debug::input_i32 turns the autopilot on', on.flag === 1 && on.mode !== 0 && on.score >= 30, `mode ${on.mode} score ${on.score}`);
    const off = await auto(false);
    control('the autopilot left off as one that plays', off.mode !== 0 || off.score > 0, `mode ${off.mode} score ${off.score}`);
  }
  control('a silent cart (shapes) as one with sound', shapesAudio.rms > 0.01, `rms ${shapesAudio.rms.toFixed(4)}`);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall cart checks passed');
process.exit(failed ? 1 : 0);
