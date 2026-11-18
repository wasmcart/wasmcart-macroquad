#!/usr/bin/env node
// Generates the examples' assets from code: an emblem PNG for the shapes
// demo and the sounds for starcatch. Everything here is original and CC0.
// Re-run after editing; the outputs are committed so a build needs no Node
// step beyond packing.
//
//   node scripts/gen-assets.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// ─── PNG ────────────────────────────────────────────────────────────────
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// A 64x64 emblem: an eight-pointed star in warm orange on a teal disc,
// transparent outside the disc.
{
  const W = 64, H = 64, px = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = x + 0.5 - 32, dy = y + 0.5 - 32;
    const r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
    const i = (y * W + x) * 4;
    if (r > 30) continue;
    const star = 10 + 14 * Math.pow(Math.abs(Math.cos(a * 4)), 3);
    if (r < star) {
      const t = r / star;
      px[i] = 255; px[i + 1] = Math.round(200 - 90 * t); px[i + 2] = Math.round(60 - 40 * t);
    } else {
      const ring = r > 27 ? 1 : 0;
      px[i] = ring ? 230 : 20; px[i + 1] = ring ? 240 : 110; px[i + 2] = ring ? 250 : 120;
    }
    px[i + 3] = 255;
  }
  writeFileSync(path.join(ROOT, 'examples/shapes/assets/emblem.png'), png(W, H, px));
}

// ─── WAV ────────────────────────────────────────────────────────────────
function wav(rate, samples) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((s, i) => data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), i * 2));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}
const out = (name, rate, s) => writeFileSync(path.join(ROOT, 'examples/starcatch/assets', name), wav(rate, s));

// catch: a bright two-note chime.
{
  const rate = 44100, n = Math.round(rate * 0.25), s = new Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate, f = t < 0.08 ? 880 : 1320;
    s[i] = 0.5 * Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 12);
  }
  out('catch.wav', rate, s);
}
// hit: a low noisy thump.
{
  const rate = 22050, n = Math.round(rate * 0.35), s = new Array(n);
  let seed = 1;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const noise = seed / 0x3fffffff - 1;
    s[i] = (0.6 * Math.sin(2 * Math.PI * (90 - 120 * t) * t) + 0.35 * noise) * Math.exp(-t * 9);
  }
  out('hit.wav', rate, s);
}
// loop: a soft four-bar arpeggio pad, 4 seconds, seamless.
{
  const rate = 22050, secs = 4, n = rate * secs, s = new Array(n).fill(0);
  const chords = [[220, 277.2, 329.6], [196, 246.9, 293.7], [174.6, 220, 261.6], [196, 246.9, 329.6]];
  for (let i = 0; i < n; i++) {
    const t = i / rate, bar = Math.floor(t), ch = chords[bar % 4];
    const step = Math.floor((t - bar) * 8), f = ch[step % 3] * (step >= 6 ? 2 : 1);
    const lt = (t - bar) * 8 - step;
    s[i] += 0.16 * Math.sin(2 * Math.PI * f * t) * Math.exp(-lt * 3);
    for (const fc of ch) s[i] += 0.035 * Math.sin(2 * Math.PI * fc * 0.5 * t);
  }
  out('loop.wav', rate, s);
}
console.log('assets written');
