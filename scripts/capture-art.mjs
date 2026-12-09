#!/usr/bin/env node
// Shoots each example's title picture and play screenshots from the packed
// cart in dist/ (scripts/build.sh first), running in a romdev server, and
// writes them with art.json (the labels) into examples/<name>/art. The other
// four pictures are drawn by scripts/make-art.mjs.
//
//   node scripts/capture-art.mjs              # every example
//   node scripts/capture-art.mjs starcatch    # one
//
// ROMDEV_URL names the server (default http://127.0.0.1:7331).
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL_BASE = (process.env.ROMDEV_URL ?? 'http://127.0.0.1:7331').replace(/\/(mcp)?$/, '');
const SESSION = `wasmcart-macroquad-art-${process.pid}`;

async function tool(name, args) {
  const res = await fetch(`${URL_BASE}/tool/${name}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-romdev-session': SESSION },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = { text }; }
  if (!res.ok || body.error) throw new Error(`${name}: ${body.error?.message ?? body.error ?? text}`);
  return body;
}
const idle = { ports: [{}] };

// What to shoot. `frame` counts from the first frame of play; a starcatch
// run is the same every time (the game seeds its own random numbers).
const CARTS = {
  starcatch: {
    // the title screen, then the game's own autopilot plays (a debug field)
    title: 30,
    autopilot: true,
    shots: [
      { frame: 380, label: 'A caught star bursts into sparks while rocks fall on both sides' },
      { frame: 740, label: 'Sparks from a catch, three more stars on the way down, one life left' },
      { frame: 580, label: 'A rock hits the ship and costs a life' },
      { frame: 1160, label: 'Late in a run: big rocks crowd the stars worth chasing' },
    ],
  },
  shapes: {
    // no title screen: the tour is one scene, so the title is its first second
    title: 60,
    shots: [
      { frame: 150, label: 'The whole tour: shapes, text, an emblem from the cart, a checkerboard made in code, a render target' },
      { frame: 420, label: 'The emblem orbits and the polygons turn while the dots circle in the render target' },
      { frame: 700, label: 'Seconds later, the bar sweeping the bottom edge shows the frame loop is live' },
    ],
  },
};

async function capture(name) {
  const spec = CARTS[name];
  if (!spec) throw new Error(`no shots listed for "${name}": ${Object.keys(CARTS).join(', ')}`);
  const art = path.join(ROOT, 'examples', name, 'art');
  mkdirSync(art, { recursive: true });
  const loaded = await tool('loadMedia', { platform: 'wasmcart', path: path.join(ROOT, 'dist', `${name}.wasc`) });
  await tool('frame', { op: 'stepAndShot', frames: spec.title, path: path.join(art, 'title.png') });
  if (spec.autopilot) await tool('wasm', { op: 'write', name: 'autopilot', value: 1 });
  const inOrder = spec.shots.map((s, i) => ({ ...s, file: `screenshot-${i + 1}.png` })).sort((a, b) => a.frame - b.frame);
  const ran = await tool('input', {
    op: 'sequence',
    steps: [{ input: idle, frames: inOrder.at(-1).frame }],
    looks: inOrder.map((s) => ({ frame: s.frame, shot: path.join(art, s.file), ...(spec.autopilot && { fields: ['mode', 'score'] }) })),
  });
  if (spec.autopilot) {
    // mode 1 is play: a shot of the title or the game-over screen is not a play screenshot
    for (const look of ran.lookResults) if (look.fields.mode !== 1) throw new Error(`${name}: frame ${look.frame} is not in play (mode ${look.fields.mode})`);
  }
  writeFileSync(path.join(art, 'art.json'), JSON.stringify({
    icon: 'icon.png',
    cover: 'cover.jpg',
    background: 'background.jpg',
    logo: 'logo.png',
    title: 'title.png',
    screenshots: spec.shots.map((s, i) => ({ path: `screenshot-${i + 1}.png`, label: s.label })),
  }, null, 2) + '\n');
  console.log(`${name}: title + ${spec.shots.length} screenshots at ${loaded.fbWidth}x${loaded.fbHeight} -> examples/${name}/art`);
}

const want = process.argv.slice(2);
try {
  for (const name of want.length ? want : Object.keys(CARTS)) await capture(name);
} finally {
  await tool('host', { op: 'shutdown' }).catch(() => {});
}
