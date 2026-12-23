#!/usr/bin/env node
// Screenshot a page of the running dev/preview server with headless Chromium.
// Usage:
//   node scripts/shot.mjs <url-or-path> [out.png] [--wait ms] [--keys "Right:1500,Space:100"] [--size 1280x720]
// Examples:
//   npm run dev &   # serves http://127.0.0.1:5173
//   node scripts/shot.mjs pages/movement.html shots/movement.png --keys "KeyD:1200,Space:200" --wait 500
// --keys holds each key for the given ms, in sequence (Playwright key names: KeyD, Space, ShiftLeft, ArrowRight…).
// Keys joined with + are held together ("ShiftLeft+KeyW:4000"). --until "<js>" shoots the moment that page expression is
// true, with the keys still held (an error if it never is).
// Uses Playwright's bundled Chromium, falling back to the installed Google Chrome.
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  if (i < 0) return def;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const wait = Number(opt('--wait', '1500'));
const keys = opt('--keys', '');
const until = opt('--until', '');
const [w, h] = opt('--size', '1280x720').split('x').map(Number);
let [target, out = 'shots/shot.png'] = args;
if (!target) {
  console.error('usage: node scripts/shot.mjs <url-or-path> [out.png] [--wait ms] [--keys "Key:ms,..."] [--size WxH]');
  process.exit(2);
}
const base = process.env.SHOT_BASE || 'http://127.0.0.1:5173/';
const url = /^https?:/.test(target) ? target : new URL(target.replace(/^\//, ''), base).href;

// Always Playwright's own headless shell: never fall back to the user's installed Google Chrome
// (launching the real Chrome app can steal focus / interfere with the user's mouse and windows).
let browser;
try {
  browser = await chromium.launch({ headless: true, args: process.env.SHOT_GPU ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : [] });
} catch (e) {
  console.error('Playwright headless shell missing — run: npx playwright install chromium-headless-shell');
  throw e;
}
const page = await browser.newPage({ viewport: { width: w, height: h } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(m.text()));
page.on('response', (r) => r.status() >= 400 && !r.url().endsWith('favicon.ico') && errors.push(`HTTP ${r.status()} ${r.url()}`));
await page.goto(url, { waitUntil: 'networkidle' });
await page.click('canvas', { position: { x: w / 2, y: h / 2 } }).catch(() => {});
await page.waitForTimeout(wait);
const seen = until ? page.waitForFunction(until, undefined, { timeout: 0 }).then(() => true, () => false) : null;
let hit = false;
for (const step of keys.split(',').filter(Boolean)) {
  const [key, ms = '100'] = step.split(':');
  const held = key.split('+');
  for (const k of held) await page.keyboard.down(k);
  hit = await Promise.race([page.waitForTimeout(Number(ms)).then(() => false), ...(seen ? [seen] : [])]);
  if (hit) break; // shoot with the keys still held
  for (const k of held) await page.keyboard.up(k);
}
if (until && !hit) errors.push('--until never became true');
mkdirSync(dirname(out), { recursive: true });
await page.screenshot({ path: out });
await browser.close();
console.log(`saved ${out} from ${url}`);
if (errors.length) {
  console.error('page errors:\n' + errors.join('\n'));
  process.exit(1);
}
