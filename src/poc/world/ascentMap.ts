// The ascent's ROUTE MAP, drawn from the layout table alone (src/world/ascent/layout.ts): stops and arenas with their
// boss, the paths (stairs hatched, torii ticks), the river with its falls, the mirror pond and its island, the planned
// enemy groups by class, close-quarters marks, shrine bells, height labels, a scale bar and a legend. North up and EAST
// TO THE RIGHT: world −X is east, so the map mirrors x.
import { ASCENT, pathLength, type AscentLayout, type PlannedClass } from '../../world/ascent/layout';

export const CLASS_COLOUR: Record<PlannedClass | 'boss', string> = {
  bandit: '#8a5a2b',
  blade: '#c0392b',
  archer: '#e67e22',
  phantom: '#8e44ad',
  heavy: '#2563c9',
  boss: '#d4a017',
};

export function drawAscentMap(canvas: HTMLCanvasElement, w: number, h: number, L: AscentLayout = ASCENT): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const legendW = 300;
  const B = L.bounds;
  // the controls panel sits top-left: the map starts right of it, its stop labels go to its right
  const ox = w >= 1100 ? 440 : 15;
  const s = Math.min((w - legendW - ox - 230) / (B.x1 - B.x0), (h - 30) / (B.z1 - B.z0));
  const oy = 15;
  // mirrored x (east = −X to the right), north (+Z) up
  const X = (x: number) => ox + (B.x1 - x) * s;
  const Y = (z: number) => oy + (B.z1 - z) * s;
  g.fillStyle = '#efe9dc';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#e4dccb';
  g.fillRect(X(B.x1), Y(B.z1), (B.x1 - B.x0) * s, (B.z1 - B.z0) * s);
  // height bands: a soft shade per 10 m of the walked path's height, sampled along the paths
  g.save();
  for (const p of L.paths)
    for (let i = 0; i + 1 < p.points.length; i++) {
      const [ax, ay, az] = p.points[i];
      const [bx, , bz] = p.points[i + 1];
      g.strokeStyle = `rgba(80, 96, 70, ${0.06 + Math.min(0.22, ay / 300)})`;
      g.lineWidth = 30 * s;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(X(ax), Y(az));
      g.lineTo(X(bx), Y(bz));
      g.stroke();
    }
  g.restore();
  // river (width to scale) and falls
  g.strokeStyle = '#7fa6c9';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = L.river.width * s;
  g.beginPath();
  L.river.points.forEach(([x, , z], i) => (i ? g.lineTo(X(x), Y(z)) : g.moveTo(X(x), Y(z))));
  g.stroke();
  g.font = '11px sans-serif';
  for (const f of L.river.falls) {
    const [ax, , az] = L.river.points[f.at];
    const [bx, , bz] = L.river.points[f.at + 1];
    const mx = (X(ax) + X(bx)) / 2;
    const my = (Y(az) + Y(bz)) / 2;
    g.fillStyle = '#2d5d8a';
    for (let k = -2; k <= 2; k++) g.fillRect(mx - 7 + k * 3, my - 1, 1.5, 6);
  }
  g.fillStyle = '#2d5d8a';
  g.fillText('spring', X(L.river.points[0][0]) + 8, Y(L.river.points[0][2]));
  // pond + island + great tree
  const P = L.pond;
  g.fillStyle = '#9cc0dd';
  g.beginPath();
  g.ellipse(X(P.centre[0]), Y(P.centre[1]), P.rx * s, P.rz * s, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#cfd8b8';
  g.beginPath();
  g.arc(X(P.island.centre[0]), Y(P.island.centre[1]), P.island.r * s, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#f0a7c0';
  g.beginPath();
  g.arc(X(P.island.centre[0]), Y(P.island.centre[1]), 4 * s, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#5a2a3a';
  g.fillText('great tree', X(P.island.centre[0]) + 6 * s, Y(P.island.centre[1]) + 3);
  // stop pads / arenas
  for (const st of L.stops) {
    if (!st.pad) continue;
    const arena = st.kind === 'arena' || st.kind === 'temple';
    g.fillStyle = arena ? 'rgba(212, 160, 23, 0.18)' : 'rgba(255, 255, 255, 0.45)';
    g.strokeStyle = arena ? '#a67c00' : '#8a8a8a';
    g.lineWidth = arena ? 2 : 1;
    const x0 = X(st.pad.x1);
    const y0 = Y(st.pad.z1);
    g.fillRect(x0, y0, (st.pad.x1 - st.pad.x0) * s, (st.pad.z1 - st.pad.z0) * s);
    g.strokeRect(x0, y0, (st.pad.x1 - st.pad.x0) * s, (st.pad.z1 - st.pad.z0) * s);
  }
  // close quarters: a wall pair
  for (const cq of L.closeQuarters) {
    g.strokeStyle = '#111';
    g.lineWidth = 3;
    const l = cq.lane;
    g.beginPath();
    if (cq.axis === 'z') {
      g.moveTo(X(l.x0), Y(l.z0));
      g.lineTo(X(l.x0), Y(l.z1));
      g.moveTo(X(l.x1), Y(l.z0));
      g.lineTo(X(l.x1), Y(l.z1));
    } else {
      g.moveTo(X(l.x0), Y(l.z0));
      g.lineTo(X(l.x1), Y(l.z0));
      g.moveTo(X(l.x0), Y(l.z1));
      g.lineTo(X(l.x1), Y(l.z1));
    }
    g.stroke();
  }
  // paths: the walked line, stairs hatched, torii ticks
  for (const p of L.paths) {
    g.strokeStyle = '#2b2118';
    g.lineWidth = Math.max(2, p.width * s);
    g.lineCap = 'round';
    g.beginPath();
    p.points.forEach(([x, , z], i) => (i ? g.lineTo(X(x), Y(z)) : g.moveTo(X(x), Y(z))));
    g.stroke();
    for (let i = 0; i + 1 < p.points.length; i++) {
      const [ax, ay, az] = p.points[i];
      const [bx, by, bz] = p.points[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const nx = -(Y(bz) - Y(az)) / (len * s || 1);
      const ny = (X(bx) - X(ax)) / (len * s || 1);
      const steep = Math.abs(by - ay) / Math.max(len, 1e-6) > Math.tan((8 * Math.PI) / 180);
      if (p.stairs && steep)
        for (let t = 1.5; t < len; t += 2) {
          const cx = X(ax + ((bx - ax) * t) / len);
          const cy = Y(az + ((bz - az) * t) / len);
          g.strokeStyle = '#efe9dc';
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(cx - nx * 5, cy - ny * 5);
          g.lineTo(cx + nx * 5, cy + ny * 5);
          g.stroke();
        }
      if (p.torii)
        for (let t = p.torii / 2; t < len; t += p.torii) {
          const cx = X(ax + ((bx - ax) * t) / len);
          const cy = Y(az + ((bz - az) * t) / len);
          g.strokeStyle = '#c0392b';
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(cx - nx * 6, cy - ny * 6);
          g.lineTo(cx + nx * 6, cy + ny * 6);
          g.stroke();
        }
    }
  }
  // torii pairs at every arena entrance / exit (path endpoints on an arena pad)
  // height labels at every path vertex that changes height
  g.font = '10px sans-serif';
  g.fillStyle = '#3d3d3d';
  const labelled = new Set<string>();
  for (const p of L.paths)
    for (const [x, y, z] of [p.points[0], p.points[p.points.length - 1]]) {
      const k = `${Math.round(x)},${Math.round(z)}`;
      if (labelled.has(k)) continue;
      labelled.add(k);
      if (L.river.falls.some((f) => Math.hypot(X(L.river.points[f.at][0]) - X(x), Y(L.river.points[f.at][2]) - Y(z)) < 40)) continue;
      g.fillText(`${Math.round(y)} m`, X(x) - 26, Y(z) - 4);
    }
  // planned groups by class
  for (const gr of L.groups) {
    const n = gr.members.length;
    gr.members.forEach((c, i) => {
      const a = (i / n) * Math.PI * 2;
      const cx = X(gr.at[0]) + Math.cos(a) * (n > 1 ? 8 : 0);
      const cy = Y(gr.at[1]) + Math.sin(a) * (n > 1 ? 8 : 0);
      g.fillStyle = CLASS_COLOUR[c];
      g.beginPath();
      g.arc(cx, cy, gr.sit ? 3.5 : 4.5, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#fff';
      g.lineWidth = 1;
      g.stroke();
    });
  }
  // bosses + bells
  for (const st of L.stops) {
    if (!st.boss) continue;
    g.fillStyle = CLASS_COLOUR.boss;
    g.strokeStyle = '#111';
    g.lineWidth = 1.5;
    const bx = X(st.centre[0]);
    const by = Y(st.centre[1]) + (st.kind === 'temple' ? 0 : 0);
    g.fillRect(bx - 7, by - 7, 14, 14);
    g.strokeRect(bx - 7, by - 7, 14, 14);
  }
  for (const b of L.bells) {
    g.fillStyle = '#6b4f1d';
    g.beginPath();
    g.moveTo(X(b.at[0]), Y(b.at[1]) - 6);
    g.lineTo(X(b.at[0]) + 5, Y(b.at[1]) + 4);
    g.lineTo(X(b.at[0]) - 5, Y(b.at[1]) + 4);
    g.closePath();
    g.fill();
  }
  // stop labels: numbered, in a column right of the map with a leader line to the stop (sorted, never overlapping)
  const mapRight = X(B.x0);
  const SHORT: Record<string, string> = { banditKing: 'the Bandit King', dragonEmpress: 'the Dragon Empress', hollowRonin: 'the Hollow Ronin', shogun: 'the Shogun' };
  const order = L.stops.map((st, i) => ({ st, i, y: Y(st.centre[1]) })).sort((a, b) => a.y - b.y);
  let last = -Infinity;
  for (const o of order) {
    o.y = Math.max(o.y, last + 22);
    last = o.y;
  }
  for (const { st, i, y: ly } of order) {
    const cx = X(st.centre[0]);
    const cy = Y(st.centre[1]);
    const x = mapRight + 14;
    g.strokeStyle = 'rgba(40,30,20,0.45)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(x - 2, ly - 4);
    g.stroke();
    const ALIAS: Record<string, string> = { stairs: 'gate stairs · shrine alley', gate: 'great stair · temple gate' };
    const h = st.kind === 'pond' ? `${st.y} m, water ${L.pond.surfaceY}` : `${st.y} m`;
    const label = st.boss ? `★ ${SHORT[st.boss]} (${h})` : `${ALIAS[st.id] ?? st.name.replace(/^The /, '')} (${h})`;
    g.font = 'bold 12px sans-serif';
    const tw = g.measureText(label).width;
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.fillRect(x - 3, ly - 13, tw + 26, 18);
    g.fillStyle = st.boss ? '#7a5500' : '#2b2118';
    g.beginPath();
    g.arc(x + 8, ly - 4, 8, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.font = 'bold 10px sans-serif';
    g.fillText(String(i), x + 5, ly);
    g.font = 'bold 12px sans-serif';
    g.fillStyle = st.boss ? '#7a5500' : '#2b2118';
    g.fillText(label, x + 20, ly);
  }
  // falls labels last (over the paths), on the river's far side from the path
  g.font = '11px sans-serif';
  for (const f of L.river.falls) {
    const [ax, , az] = L.river.points[f.at];
    const mx = X(ax);
    const my = Y(az);
    g.fillStyle = 'rgba(239,233,220,0.9)';
    g.fillRect(mx - 62, my - 6, 50, 13);
    g.fillStyle = '#2d5d8a';
    g.fillText(`falls ${f.drop} m`, mx - 60, my + 4);
  }
  // compass + scale bar
  g.fillStyle = '#111';
  g.font = 'bold 14px sans-serif';
  g.fillText('N ↑', ox + 8, oy + 18);
  g.fillText('E →', ox + 44, oy + 18);
  g.font = '10px sans-serif';
  g.fillText('(world −X)', ox + 44, oy + 31);
  g.font = 'bold 14px sans-serif';
  const bar = 50 * s;
  g.fillRect(ox + 10, h - 26, bar, 4);
  g.font = '11px sans-serif';
  g.fillText('50 m', ox + 10, h - 32);
  // legend
  const lx = w - legendW - 5;
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.fillRect(lx, 10, legendW - 5, h - 20);
  g.fillStyle = '#111';
  g.font = 'bold 16px serif';
  g.fillText('River Ninja — the ascent', lx + 12, 34);
  let y = 58;
  const row = (draw: () => void, text: string) => {
    draw();
    g.fillStyle = '#222';
    g.font = '12px sans-serif';
    g.fillText(text, lx + 40, y + 4);
    y += 20;
  };
  row(() => ((g.strokeStyle = '#2b2118'), (g.lineWidth = 4), g.beginPath(), g.moveTo(lx + 12, y), g.lineTo(lx + 32, y), g.stroke()), 'path (hatched: stone stairs)');
  row(() => ((g.strokeStyle = '#c0392b'), (g.lineWidth = 2), g.beginPath(), g.moveTo(lx + 22, y - 6), g.lineTo(lx + 22, y + 6), g.stroke()), 'torii over the path');
  row(() => ((g.fillStyle = '#7fa6c9'), g.fillRect(lx + 12, y - 4, 20, 8)), 'river · pond (falls marked)');
  row(() => ((g.fillStyle = 'rgba(212,160,23,0.3)'), g.fillRect(lx + 12, y - 6, 20, 12)), 'boss arena (fight floor)');
  row(() => ((g.fillStyle = CLASS_COLOUR.boss), g.fillRect(lx + 16, y - 6, 12, 12)), 'boss');
  for (const c of ['bandit', 'blade', 'archer', 'phantom', 'heavy'] as PlannedClass[]) row(() => ((g.fillStyle = CLASS_COLOUR[c]), g.beginPath(), g.arc(lx + 22, y, 5, 0, Math.PI * 2), g.fill()), c + (c === 'bandit' ? ' (small: sitting)' : ''));
  row(() => ((g.strokeStyle = '#111'), (g.lineWidth = 3), g.beginPath(), g.moveTo(lx + 16, y - 6), g.lineTo(lx + 16, y + 6), g.moveTo(lx + 27, y - 6), g.lineTo(lx + 27, y + 6), g.stroke()), 'close quarters (wall pair: kick up, drop in)');
  row(() => ((g.fillStyle = '#6b4f1d'), g.beginPath(), g.moveTo(lx + 22, y - 6), g.lineTo(lx + 27, y + 4), g.lineTo(lx + 17, y + 4), g.closePath(), g.fill()), 'shrine bell (where the boss stands)');
  y += 6;
  g.font = 'bold 12px sans-serif';
  g.fillStyle = '#111';
  g.fillText('Stops (walking height)', lx + 12, y);
  y += 16;
  g.font = '11px sans-serif';
  L.stops.forEach((st, i) => {
    g.fillText(`${i}  ${st.name} — ${st.y} m`, lx + 12, y);
    y += 15;
  });
  y += 6;
  let total = 0;
  for (const p of L.paths) total += pathLength(p).length;
  const enemies = L.groups.reduce((a, gr) => a + gr.members.length, 0);
  g.fillText(`path ${total.toFixed(0)} m, climb ${L.stops[L.stops.length - 1].y - L.stops[0].y} m`, lx + 12, y);
  y += 15;
  g.fillText(`${enemies} enemies in ${L.groups.length} groups + 4 bosses`, lx + 12, y);
  y += 15;
  g.fillText('east is to the right (world −X)', lx + 12, y);
}
