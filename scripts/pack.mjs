#!/usr/bin/env node
// Pack built examples into dist/<name>.wasc with wasmcart-pack. The cart's
// version is its crate's; title, description, author, controls, players and
// size come from the example's cart.json when it has one, and its launcher art
// from examples/<name>/art once that holds a picture (or an art.json).
//
//   node scripts/pack.mjs shapes starcatch
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pack = path.join(ROOT, 'node_modules', '.bin', 'wasmcart-pack');
if (!existsSync(pack)) {
  console.error('wasmcart-pack missing: run npm install');
  process.exit(1);
}
mkdirSync(path.join(ROOT, 'dist'), { recursive: true });

/** True when dir holds something wasmcart-pack --art reads: a picture or an art.json. */
const hasArt = (dir) => existsSync(dir) && readdirSync(dir).some((n) => /\.(png|jpe?g)$/i.test(n) || n === 'art.json');

for (const name of process.argv.slice(2)) {
  const dir = path.join(ROOT, 'examples', name);
  const toml = readFileSync(path.join(dir, 'Cargo.toml'), 'utf8');
  const version = toml.match(/^version\s*=\s*"([^"]+)"/m)[1];
  const wasm = path.join(ROOT, 'target', 'wasm32-unknown-unknown', 'release', `${name}.wasm`);
  const out = path.join(ROOT, 'dist', `${name}.wasc`);
  const args = ['--wasm', wasm, '--name', name, '--version', version, '-o', out];
  if (existsSync(path.join(dir, 'assets'))) args.push('--assets', path.join(dir, 'assets'));
  if (hasArt(path.join(dir, 'art'))) args.push('--art', path.join(dir, 'art'));
  const meta = path.join(dir, 'cart.json');
  if (existsSync(meta)) {
    const c = JSON.parse(readFileSync(meta, 'utf8'));
    for (const k of ['title', 'description', 'author', 'controls']) if (c[k]) args.push(`--${k}`, c[k]);
    if (c.players) args.push('--players', String(c.players));
    if (c.width && c.height) args.push('--width', String(c.width), '--height', String(c.height));
  }
  const said = execFileSync(pack, args, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
  console.log(`${name.padEnd(12)} wasm ${String(statSync(wasm).size).padStart(8)} bytes   wasc ${String(statSync(out).size).padStart(8)} bytes`);
  // wasmcart-pack 0.47.0 and later list what the cart lacks that launchers show.
  const list = said.indexOf('Checklist:');
  if (list >= 0) console.log(said.slice(list).trimEnd().replace(/^/gm, '  '));
}
