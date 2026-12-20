// Two section drawings for the fortress study (Variant A): S1 north–south along x 28 (then x 0 at the pad), S2 east–west along z 800.
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
const d = JSON.parse(readFileSync('study/leg4-main.json', 'utf8'));
const t = d.terrain;
const H = (i, j) => t.heights[j * t.cols + i];
const h = (x, z) => { const fx = (x - t.originX) / t.cellSize, fz = (z - t.originZ) / t.cellSize; const i = Math.max(0, Math.min(t.cols - 2, Math.floor(fx))), j = Math.max(0, Math.min(t.rows - 2, Math.floor(fz))); const u = fx - i, v = fz - j; return (H(i, j) * (1 - u) + H(i + 1, j) * u) * (1 - v) + (H(i, j + 1) * (1 - u) + H(i + 1, j + 1) * u) * v; };
function section({ title, s0, s1, at, y0 = 58, y1 = 122, items, notes }) {
  const W = 1100, Hh = 430, M = 50, sx = (W - 2 * M) / (s1 - s0), sy = (Hh - 2 * M - 40) / (y1 - y0);
  const X = (s) => M + (s - s0) * sx, Y = (y) => Hh - M - 40 - (y - y0) * sy;
  const out = [];
  // grid
  for (let y = Math.ceil(y0 / 10) * 10; y <= y1; y += 10) out.push(`<line x1="${M}" y1="${Y(y)}" x2="${W - M}" y2="${Y(y)}" stroke="#ddd"/><text x="${M - 6}" y="${Y(y) + 3}" font-size="10" text-anchor="end">${y}</text>`);
  for (let s = Math.ceil(s0 / 20) * 20; s <= s1; s += 20) out.push(`<line x1="${X(s)}" y1="${Y(y0)}" x2="${X(s)}" y2="${Y(y0) + 5}" stroke="#000"/><text x="${X(s)}" y="${Y(y0) + 17}" font-size="10" text-anchor="middle">${s}</text>`);
  // terrain
  const pts = [];
  for (let s = s0; s <= s1; s += 1) { const [x, z] = at(s); pts.push(`${X(s).toFixed(1)},${Y(h(x, z)).toFixed(1)}`); }
  out.push(`<polygon points="${X(s0)},${Y(y0)} ${pts.join(' ')} ${X(s1)},${Y(y0)}" fill="#cfd8c4" stroke="#556b2f" stroke-width="1.5"/>`);
  for (const it of items) {
    if (it.box) { const [a, b, ya, yb] = it.box; out.push(`<rect x="${X(a)}" y="${Y(yb)}" width="${(b - a) * sx}" height="${(yb - ya) * sy}" fill="${it.fill ?? '#795548'}" opacity="${it.op ?? 0.9}" stroke="#000" stroke-width="0.8"/>`); }
    if (it.line) out.push(`<polyline points="${it.line.map(([s, y]) => `${X(s)},${Y(y)}`).join(' ')}" fill="none" stroke="${it.col ?? '#000'}" stroke-width="${it.w ?? 2}" stroke-dasharray="${it.dash ?? ''}"/>`);
    if (it.label) out.push(`<text x="${X(it.label[0])}" y="${Y(it.label[1])}" font-size="${it.fs ?? 10}" fill="${it.lc ?? '#111'}" font-weight="bold" text-anchor="${it.anchor ?? 'middle'}" paint-order="stroke" stroke="#fff" stroke-width="3">${it.label[2]}</text>`);
  }
  out.push(`<text x="${M}" y="22" font-size="14" font-weight="bold">${title}</text>`);
  notes.forEach((n, i) => out.push(`<text x="${M}" y="${Hh - 30 + i * 13}" font-size="10">${n}</text>`));
  return { W, Hh, svg: out.join('') };
}
const S1 = section({
  title: 'SECTION S1 — north–south along x 28 (to z 800), then along x 0 to the mountain (Variant A; heights in m, z in m)',
  s0: 680, s1: 900, at: (s) => [s < 800 ? 28 : 0, s],
  items: [
    { box: [694, 706, 64.6, 65], fill: '#bcaaa4', label: [700, 67.5, 'landing 65 (L2)'] },
    { box: [716, 719.5, 65, 80.5], fill: '#b71c1c', label: [717, 83, 'curtain + gatehouse, top ≥ 80'] },
    { box: [719.5, 744, 67.9, 68], fill: '#90caf9', label: [731, 70.5, 'W1 outer ward 68'] },
    { box: [744, 747, 68, 74], fill: '#5d4037', label: [745, 76.5, 'inner wall 1, rampart 74; gate BARRED'] },
    { box: [747, 798, 67.9, 68], fill: '#a5d6a7', label: [772, 70.5, 'W2 garden 68 (lake ice 67.7 off this line)'] },
    { box: [798, 806, 68, 72], fill: '#9e9e9e', label: [794, 74, 'grand stair COLLAPSED (gap)'] },
    { line: [[798, 68], [800, 69.5], [802, 71], [803, 71]], col: '#d50000', w: 2 },
    { box: [806, 835, 77.9, 78], fill: '#ce93d8', label: [820, 80.5, 'W4 inner ward 78'] },
    { box: [835, 861, 78, 90], fill: '#6d4c41', label: [848, 92.5, 'THE HALL (unchanged): roof 87.2, ridge ≈ 90'] },
    { label: [886, 118, 'mountain ≈ 115 (extended north)'] },
  ],
  notes: ['The curtain top (≥ 80) must clear every standing place within 30 m by the lip + 1.5 m: from the landing (65) at 10–20 m the lip is 6.7 → top ≥ 73.2 + 1.5; from W1 (68) the curtain is an INNER face (no walk on it).', 'Each tier is a step up the hill: W1 68 → rampart 74 → W2 68 (the garden below) → W3 73 (west terrace, off this line) → W4 78 → the hall. The obvious ways (inner gate 1, the grand stair) are shut or broken.'],
});
const S2 = section({
  title: 'SECTION S2 — east–west along z 800 (Variant A), west on the left',
  s0: -95, s1: 125, at: (s) => [s, 800],
  items: [
    { box: [-56, -24, 72.9, 73], fill: '#ffcc80', label: [-40, 75.5, 'W3 west terrace 73 (fill on the west valley)'] },
    { box: [-26, -22, 68, 78], fill: '#5d4037', label: [-24, 80.5, 'rampart 2 (78)'] },
    { box: [-22, 38, 67.9, 68], fill: '#a5d6a7', label: [8, 70.5, 'W2 garden 68: the lake ice 67.7 (x −20…14), the island 69'] },
    { box: [51.8, 53, 69.5, 86.5], fill: '#616161', label: [52, 88.5, 'gorge faces 86.5'] },
    { box: [57, 58.2, 69.5, 86.5], fill: '#616161' },
    { box: [53, 57, 69.9, 70], fill: '#ff8a65', label: [55, 66, 'pit 70'] },
    { box: [64, 125, 68, 105], fill: '#8d6e63', op: 0.35, label: [94, 100, 'TERRAIN ask: the river valley ends in a cliff here'] },
    { label: [-80, 108, 'west rim ≈ 97–112'] },
  ],
  notes: ['The parkour entry crosses the slot gorge (x 53…57, the "inner moat") north to the far deck; nothing of the fortress touches the gorge, its decks or its proofs.', 'Without the terrain ask, Variant B closes the river valley with the curtain itself (a water gate over the river at x ≈ 78) and an inner east wall along x 64.'],
});
for (const [name, S] of [['S1', S1], ['S2', S2]]) {
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${S.W}" height="${S.Hh}"><rect width="100%" height="100%" fill="#fbfaf6"/>${S.svg}</svg>`;
  writeFileSync(`study/section-${name}.svg`, doc);
  const b = await chromium.launch({ headless: true }); const p = await b.newPage({ viewport: { width: S.W, height: S.Hh } });
  await p.setContent(`<html><body style="margin:0">${doc}</body></html>`); await p.screenshot({ path: `study/section-${name}.png` }); await b.close();
  console.log('wrote', name);
}
