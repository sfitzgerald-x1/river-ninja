// Top-down map of leg 4 from the level's own data (study/leg4-*.json) -> SVG -> PNG (headless chromium).
// usage: node study/map.mjs <in.json> <out.png> [overlay.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
const [, , IN, OUT, OVER] = process.argv;
const d = JSON.parse(readFileSync(IN, 'utf8'));
const over = OVER ? JSON.parse(readFileSync(OVER, 'utf8')) : null;
const X0 = -150, X1 = 150, Z0 = 540, Z1 = 890, S = 2.6, M = 46;
const W = (X1 - X0) * S + 2 * M, H = (Z1 - Z0) * S + 2 * M + 150;
// north (+z) up
const px = (x) => M + (x - X0) * S, pz = (z) => M + (Z1 - z) * S;
const t = d.terrain;
const hAt = (i, j) => t.heights[j * t.cols + i];
let svg = [];
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
// terrain bands (5 m) + contours
const band = (h) => Math.floor(h / 5);
for (let j = 0; j < t.rows - 1; j++) {
  const z = t.originZ + j * t.cellSize;
  if (z < Z0 - 2 || z > Z1) continue;
  for (let i = 0; i < t.cols - 1; i++) {
    const x = t.originX + i * t.cellSize;
    const h = hAt(i, j);
    const b = band(h);
    const l = Math.max(18, Math.min(92, 30 + (h - 40) * 0.75));
    const paint = t.paint ? t.paint[j * t.cols + i] : 0;
    const fill = paint === 5 ? '#bfe3f2' : `hsl(${100 - Math.min(60, Math.max(0, h - 60))}, 14%, ${l}%)`;
    svg.push(`<rect x="${px(x).toFixed(1)}" y="${pz(z + t.cellSize).toFixed(1)}" width="${(t.cellSize * S + 0.4).toFixed(1)}" height="${(t.cellSize * S + 0.4).toFixed(1)}" fill="${fill}"/>`);
    // contour edges
    if (band(hAt(i + 1, j)) !== b) svg.push(`<line x1="${px(x + t.cellSize)}" y1="${pz(z)}" x2="${px(x + t.cellSize)}" y2="${pz(z + t.cellSize)}" stroke="#4a4030" stroke-width="0.7" opacity="0.55"/>`);
    if (band(hAt(i, j + 1)) !== b) svg.push(`<line x1="${px(x)}" y1="${pz(z + t.cellSize)}" x2="${px(x + t.cellSize)}" y2="${pz(z + t.cellSize)}" stroke="#4a4030" stroke-width="0.7" opacity="0.55"/>`);
  }
}
// contour labels every 20 m along a few columns
for (const xl of [-120, -60, 0, 60, 120]) {
  let last = null;
  for (let z = Z0; z <= Z1; z += 2) {
    const i = Math.round((xl - t.originX) / t.cellSize), j = Math.round((z - t.originZ) / t.cellSize);
    const h = hAt(i, j), b = Math.floor(h / 10);
    if (last !== null && b !== last && b % 2 === 0) svg.push(`<text x="${px(xl) + 2}" y="${pz(z)}" font-size="8" fill="#2a2418" opacity="0.8">${b * 10}</text>`);
    last = b;
  }
}
// rivers
for (const r of d.rivers) {
  const pts = r.points.filter((p) => p.y >= Z0 - 20);
  if (pts.length < 2) continue;
  svg.push(`<polyline points="${pts.map((p) => `${px(p.x).toFixed(1)},${pz(p.y).toFixed(1)}`).join(' ')}" fill="none" stroke="#3d7fb8" stroke-width="${Math.max(2, (r.width ?? 4) * S * 0.6)}" opacity="0.75" stroke-linecap="round"/>`);
}
// zones
for (const z of d.zones) {
  const [x0, z0, x1, z1] = z.b;
  const c = z.kind === 'thicket' ? '#2e7d32' : z.kind === 'fortInterior' ? '#b71c1c' : z.kind === 'killVolume' ? '#000' : null;
  if (!c) continue;
  svg.push(`<rect x="${px(x0)}" y="${pz(z1)}" width="${(x1 - x0) * S}" height="${(z1 - z0) * S}" fill="${c}" opacity="${z.kind === 'thicket' ? 0.28 : 0.08}" stroke="${c}" stroke-width="${z.kind === 'thicket' ? 0.5 : 1.2}" ${z.kind === 'fortInterior' ? 'stroke-dasharray="4 3"' : ''}/>`);
}
// paths
for (const p of d.paths) {
  const col = p.s === 'stone' ? '#e8dfc8' : p.s === 'wood' ? '#a77b4f' : '#c9a66b';
  svg.push(`<polyline points="${p.pts.map((q) => `${px(q[0]).toFixed(1)},${pz(q[2]).toFixed(1)}`).join(' ')}" fill="none" stroke="${col}" stroke-width="${Math.max(1.5, p.w * S)}" stroke-linejoin="round" stroke-linecap="round" opacity="0.95"/>`);
}
// solids
const solidCol = (tag, m) => /wall|palace|crown|gate|seal|temple-hall|temple-pillar|temple-beam/.test(tag) ? '#5d4037' : /run|rock|outcrop|tor/.test(tag) || m === 'rock' ? '#616161' : /roof|house|thatch|store|tea|lodg|bell|well|porch/.test(tag) ? '#8d6e63' : tag === 'trunk' ? '#33691e' : /pagoda/.test(tag) ? '#6a1b9a' : /step|stair|terrace|platform|plinth/.test(tag) ? '#9e9e9e' : '#795548';
for (const s of d.solids) {
  const [x0, , z0, x1, y1, z1] = s.b;
  if (x1 < X0 || x0 > X1 || z1 < Z0 || z0 > Z1) continue;
  svg.push(`<rect x="${px(x0).toFixed(1)}" y="${pz(z1).toFixed(1)}" width="${Math.max(0.8, (x1 - x0) * S).toFixed(1)}" height="${Math.max(0.8, (z1 - z0) * S).toFixed(1)}" fill="${solidCol(s.tag, s.m)}" opacity="0.85" stroke="#111" stroke-width="0.3"/>`);
}
// forts
for (const f of d.forts) {
  const b = f.bounds;
  if (b.max.z < Z0) continue;
  svg.push(`<rect x="${px(b.min.x)}" y="${pz(b.max.z)}" width="${(b.max.x - b.min.x) * S}" height="${(b.max.z - b.min.z) * S}" fill="none" stroke="#c62828" stroke-width="1.6" stroke-dasharray="6 3"/>`);
  svg.push(`<text x="${px(b.min.x) + 3}" y="${pz(b.max.z) - 4}" font-size="11" fill="#c62828" font-weight="bold">fort ${f.id}${f.id === 4 ? ': the Shogun\'s hall (fixed)' : ''}</text>`);
}
// parkour route(s)
for (const r of d.routes) {
  const pts = [r.start, ...r.pts.map((q) => ({ x: q[0], z: q[2] })), r.end].filter((q) => q && q.x !== undefined);
  svg.push(`<polyline points="${pts.map((q) => `${px(q.x)},${pz(q.z)}`).join(' ')}" fill="none" stroke="#ff6f00" stroke-width="2.4" stroke-dasharray="5 3"/>`);
}
// checkpoints
for (const c of d.checkpoints) {
  if (c.z < Z0) continue;
  const r = c.shrine ? 6 : 3.5;
  svg.push(`<circle cx="${px(c.x)}" cy="${pz(c.z)}" r="${r}" fill="${c.shrine ? '#ffd54f' : '#fff'}" stroke="#333" stroke-width="1.2"/><text x="${px(c.x) + 8}" y="${pz(c.z) + 4}" font-size="10" fill="#111" font-weight="${c.shrine ? 'bold' : 'normal'}" paint-order="stroke" stroke="#fff" stroke-width="3">${esc(c.name)}</text>`);
}
// enemies
const ecol = { phantom: '#f5f5f5', archer: '#1565c0', heavy: '#e65100', blade: '#c62828', shogun: '#ffd600' };
const eltr = { phantom: 'P', archer: 'A', heavy: 'H', blade: 'B', shogun: 'S' };
for (const e of d.enemies) {
  if (e.z < Z0) continue;
  // (an overlay may hide existing spawns it re-posts: drawn at their new post instead)
  if ((over?.hideEnemies ?? []).includes(e.id)) continue;
  const c = ecol[e.cls] ?? '#9c27b0';
  svg.push(`<circle cx="${px(e.x)}" cy="${pz(e.z)}" r="5" fill="${c}" stroke="#000" stroke-width="1.3"/><text x="${px(e.x)}" y="${pz(e.z) + 3.2}" font-size="8" text-anchor="middle" font-weight="bold" fill="${e.cls === 'phantom' ? '#000' : '#fff'}">${eltr[e.cls] ?? '?'}</text>`);
}
// overlay (the proposal)
if (over) svg.push(...(over.svg ?? []).map((s) => s.replace(/\{px:([-\d.]+)\}/g, (_, v) => px(+v).toFixed(1)).replace(/\{pz:([-\d.]+)\}/g, (_, v) => pz(+v).toFixed(1)).replace(/\{S:([-\d.]+)\}/g, (_, v) => (+v * S).toFixed(1))));
// bounds
const b = d.bounds;
svg.push(`<rect x="${px(Math.max(X0, b.min.x))}" y="${pz(Math.min(Z1, b.max.z))}" width="${(Math.min(X1, b.max.x) - Math.max(X0, b.min.x)) * S}" height="${(Math.min(Z1, b.max.z) - Z0) * S}" fill="none" stroke="#000" stroke-width="2.5"/>`);
svg.push(`<text x="${px(0)}" y="${pz(b.max.z) - 8}" font-size="12" text-anchor="middle" font-weight="bold">THE LEVEL's EDGE: z ${b.max.z} (bounds x ${b.min.x} … ${b.max.x})</text>`);
// axes
for (let x = -150; x <= 150; x += 25) { svg.push(`<line x1="${px(x)}" y1="${pz(Z0)}" x2="${px(x)}" y2="${pz(Z0) + 6}" stroke="#000"/><text x="${px(x)}" y="${pz(Z0) + 18}" font-size="10" text-anchor="middle">${x}</text>`); }
for (let z = 550; z <= 890; z += 25) { svg.push(`<line x1="${px(X0) - 6}" y1="${pz(z)}" x2="${px(X0)}" y2="${pz(z)}" stroke="#000"/><text x="${px(X0) - 8}" y="${pz(z) + 3}" font-size="10" text-anchor="end">${z}</text>`); }
svg.push(`<text x="${px(0)}" y="${pz(Z0) + 34}" font-size="12" text-anchor="middle">x (m)</text><text x="12" y="${pz((Z0 + Z1) / 2)}" font-size="12" transform="rotate(-90 12 ${pz((Z0 + Z1) / 2)})" text-anchor="middle">z (m), north up</text>`);
// title + legend
const title = over?.title ?? `Leg 4 as built — buildJourney(1) on main (${d.mainSha ?? ''}): terrain bands 5 m (contours), labels every 20 m`;
svg.push(`<text x="${M}" y="22" font-size="14" font-weight="bold">${esc(title)}</text>`);
const ly = pz(Z0) + 50;
const leg = [['#ffd54f', 'shrine (resume)', 'c'], ['#fff', 'checkpoint', 'c'], ['#f5f5f5', 'P phantom', 'e'], ['#1565c0', 'A archer', 'e'], ['#e65100', 'H heavy', 'e'], ['#c62828', 'B blade', 'e'], ['#ffd600', 'S boss', 'e'], ['#2e7d32', 'thicket zone', 'r'], ['#bfe3f2', 'lake ice', 'r'], ['#3d7fb8', 'river', 'r'], ['#c9a66b', 'earth path', 'r'], ['#e8dfc8', 'stone path', 'r'], ['#5d4037', 'walls / gates / hall', 'r'], ['#616161', 'rock / runnable face', 'r'], ['#8d6e63', 'houses / roofs', 'r'], ['#6a1b9a', 'pagoda', 'r'], ['#ff6f00', 'parkour line (dashed)', 'r']];
leg.forEach(([c, n, k], i) => {
  const lx = M + (i % 6) * 120, yy = ly + Math.floor(i / 6) * 18;
  svg.push(k === 'r' ? `<rect x="${lx}" y="${yy - 9}" width="12" height="10" fill="${c}" stroke="#333" stroke-width="0.5"/>` : `<circle cx="${lx + 6}" cy="${yy - 4}" r="5" fill="${c}" stroke="#000"/>`);
  svg.push(`<text x="${lx + 16}" y="${yy}" font-size="10">${n}</text>`);
});
if (over?.legend) over.legend.forEach((n, i) => svg.push(`<text x="${M}" y="${ly + 60 + i * 14}" font-size="10">${esc(n)}</text>`));
const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="100%" height="100%" fill="#fbfaf6"/>${svg.join('')}</svg>`;
writeFileSync(OUT.replace(/\.png$/, '.svg'), doc);
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: Math.ceil(W), height: Math.ceil(H) } });
await page.setContent(`<html><body style="margin:0">${doc}</body></html>`);
await page.screenshot({ path: OUT, fullPage: true });
await browser.close();
console.log('wrote', OUT, Math.ceil(W), 'x', Math.ceil(H));
