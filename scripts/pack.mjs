#!/usr/bin/env node
// Pack built examples into dist/<name>.wasc with wasmcart-pack. The cart's
// version is its crate's; title, description and controls come from the
// example's cart.json when it has one.
//
//   node scripts/pack.mjs shapes starcatch
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pack = path.join(ROOT, 'node_modules', '.bin', 'wasmcart-pack');
if (!existsSync(pack)) {
  console.error('wasmcart-pack missing: run npm install');
  process.exit(1);
}
mkdirSync(path.join(ROOT, 'dist'), { recursive: true });

for (const name of process.argv.slice(2)) {
  const dir = path.join(ROOT, 'examples', name);
  const toml = readFileSync(path.join(dir, 'Cargo.toml'), 'utf8');
  const version = toml.match(/^version\s*=\s*"([^"]+)"/m)[1];
  const wasm = path.join(ROOT, 'target', 'wasm32-unknown-unknown', 'release', `${name}.wasm`);
  const out = path.join(ROOT, 'dist', `${name}.wasc`);
  const args = ['--wasm', wasm, '--name', name, '--version', version, '-o', out];
  if (existsSync(path.join(dir, 'assets'))) args.push('--assets', path.join(dir, 'assets'));
  const meta = path.join(dir, 'cart.json');
  if (existsSync(meta)) {
    const c = JSON.parse(readFileSync(meta, 'utf8'));
    for (const k of ['title', 'description', 'author', 'controls']) if (c[k]) args.push(`--${k}`, c[k]);
  }
  execFileSync(pack, args, { stdio: ['ignore', 'ignore', 'inherit'] });
  console.log(`${name.padEnd(12)} wasm ${String(statSync(wasm).size).padStart(8)} bytes   wasc ${String(statSync(out).size).padStart(8)} bytes`);
}
