#!/usr/bin/env node
// The browser host check: runs the packed carts in headless Chromium through
// CartHostWeb (the browser's own WebGL2), with pad input, and asserts on
// pixels the same way check-carts.mjs does on Node.
//
//   node scripts/check-browser.mjs
//
// Skips (exit 0) when Playwright has no Chromium; REQUIRE_BROWSER=1 makes
// that a failure.
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let chromium;
try {
  const pw = await import('playwright');
  if (!existsSync(pw.chromium.executablePath())) throw new Error('no chromium: run npx playwright install chromium');
  chromium = pw.chromium;
} catch (e) {
  if (process.env.REQUIRE_BROWSER === '1') {
    console.error('browser check REQUIRED:', e.message);
    process.exit(1);
  }
  console.log('browser check SKIPPED:', e.message);
  process.exit(0);
}

const PAGE = `<!doctype html><meta charset="utf-8">
<script type="importmap">{ "imports": { "fflate": "/node_modules/fflate/esm/browser.js" } }</script>
<script type="module">
import { CartHostWeb } from '/node_modules/wasmcart/web.js';
window.runCart = async (url, schedule, frames, probes) => {
  const cart = new CartHostWeb();
  await cart.load(url, {});
  cart.setFixedStep(1000 / 60);
  const gl = cart.getGlContext();
  const { width: w, height: h } = cart.getInfo();
  const out = { w, h, fields: {}, pixels: {} };
  let first = null;
  const grab = () => {
    const raw = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    return raw;
  };
  for (let i = 0; i < frames; i++) {
    const s = schedule.find((e) => i >= e.from && i < e.to);
    cart.runFrame([{ connected: true, buttons: s ? s.buttons : 0 }]);
    if (i === frames - 31) first = grab();
  }
  const last = grab();
  let changed = 0;
  for (let i = 0; i < last.length; i += 4) {
    if (Math.abs(last[i] - first[i]) + Math.abs(last[i + 1] - first[i + 1]) + Math.abs(last[i + 2] - first[i + 2]) > 30) changed++;
  }
  out.changed = changed;
  for (const [name, [x, y]] of Object.entries(probes)) {
    const i = ((h - 1 - y) * w + x) * 4; // readPixels is bottom-up
    out.pixels[name] = [last[i], last[i + 1], last[i + 2]];
  }
  for (const f of ['ship_x', 'mode', 'score']) {
    try { out.fields[f] = cart.readDebugValue(f).value; } catch {}
  }
  cart.destroy();
  return out;
};
window.ready = true;
</script>`;

const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasc': 'application/octet-stream' };
const server = createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/') {
    res.writeHead(200, { 'content-type': 'text/html' });
    return res.end(PAGE);
  }
  const file = path.join(ROOT, url);
  if (!file.startsWith(ROOT) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404);
    return res.end();
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  browser: ${name}${detail ? '   ' + detail : ''}`);
  if (!ok) failed++;
};
const near = (a, b, tol = 24) => a.every((v, i) => Math.abs(v - b[i]) <= tol);

// Headless, so nothing reaches the display.
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('page error:', e.message));
  await page.goto(base + '/');
  await page.waitForFunction(() => window.ready === true);

  const shapes = await page.evaluate(
    ([u]) => window.runCart(u, [], 120, { red: [100, 100], green: [380, 100], bg: [20, 300] }),
    [base + '/dist/shapes.wasc'],
  );
  check('shapes renders at 960x540', shapes.w === 960 && shapes.h === 540, `${shapes.w}x${shapes.h}`);
  check('shapes red rectangle', near(shapes.pixels.red, [230, 70, 70]), shapes.pixels.red.join(','));
  check('shapes green circle', near(shapes.pixels.green, [80, 200, 120]), shapes.pixels.green.join(','));
  check('shapes background', near(shapes.pixels.bg, [18, 24, 38]), shapes.pixels.bg.join(','));
  check('shapes moves', shapes.changed > 2000, `${shapes.changed} px changed over 30 frames`);

  // Press A a few times (the cart loads its sounds first), then hold right.
  const A = 1, RIGHT = 1 << 11;
  const play = [
    { from: 30, to: 34, buttons: A }, { from: 60, to: 64, buttons: A },
    { from: 90, to: 94, buttons: A }, { from: 120, to: 170, buttons: RIGHT },
  ];
  const sc = await page.evaluate(([u, s]) => window.runCart(u, s, 180, {}), [base + '/dist/starcatch.wasc', play]);
  check('starcatch started by pad A', sc.fields.mode === 1, `mode ${sc.fields.mode}`);
  check('starcatch ship steered right by the d-pad', sc.fields.ship_x > 800, `ship_x ${sc.fields.ship_x}`);

  // Control: the same run with no input must leave the ship where it starts.
  const idle = await page.evaluate(([u]) => window.runCart(u, [], 180, {}), [base + '/dist/starcatch.wasc']);
  check('control: no input leaves the game on its title', idle.fields.mode === 0 && idle.fields.ship_x === 480,
    `mode ${idle.fields.mode} ship_x ${idle.fields.ship_x}`);
} finally {
  await browser.close();
  server.close();
}
console.log(failed ? `\n${failed} browser check(s) failed` : '\nall browser checks passed');
process.exit(failed ? 1 : 0);
