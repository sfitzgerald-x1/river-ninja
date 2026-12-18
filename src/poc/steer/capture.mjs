#!/usr/bin/env node
// Headless capture for the steering experiment (Playwright headless shell only — never a visible browser).
//   node src/poc/steer/capture.mjs <bot> <outDir> [--secs 8] [--shots 1.5,3,5] [--size 960x540] [--base http://127.0.0.1:5186/] [--video] [--extra "&valley"]
// Loads pages/steer.html?bot=<bot>, optionally records a .webm, and screenshots at the given wall-clock seconds after
// the scene is ready (SwiftShader is slow: the bot runs on sim time, so shots land wherever the sim has got to).
import { mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  if (i < 0) return def;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const flag = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
};
const secs = Number(opt('--secs', '8'));
const shots = opt('--shots', '').split(',').filter(Boolean).map(Number);
const [w, h] = opt('--size', '960x540').split('x').map(Number);
const base = opt('--base', 'http://127.0.0.1:5186/');
const extra = opt('--extra', '');
const video = flag('--video');
const [bot, outDir = 'shots/steer'] = args;
if (!bot) {
  console.error('usage: capture.mjs <bot> <outDir> [--secs s] [--shots a,b] [--video]');
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: w, height: h }, ...(video ? { recordVideo: { dir: outDir, size: { width: w, height: h } } } : {}) });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('Failed to load resource') && errors.push(m.text()));
const url = new URL(`pages/steer.html?bot=${encodeURIComponent(bot)}${extra}`, base).href;
await page.goto(url, { waitUntil: 'networkidle' });
const t0 = Date.now();
let k = 0;
for (const s of shots.sort((a, b) => a - b)) {
  const wait = s * 1000 - (Date.now() - t0);
  if (wait > 0) await page.waitForTimeout(wait);
  const p = join(outDir, `${bot}-${String(++k).padStart(2, '0')}.png`);
  await page.screenshot({ path: p });
  console.log('shot', p);
}
const rest = secs * 1000 - (Date.now() - t0);
if (rest > 0) await page.waitForTimeout(rest);
const vid = video ? await page.video()?.path() : null;
await context.close();
await browser.close();
if (vid) {
  const dst = join(outDir, `${bot}.webm`);
  renameSync(vid, dst);
  console.log('video', dst);
}
if (errors.length) {
  console.error('page errors:\n' + errors.join('\n'));
  process.exit(1);
}
