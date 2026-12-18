// Top-down ROUTE MAP of the critical path (?map=1 / key M): terrain hillshade, water, cover zones, solids, the beats
// as a labelled polyline, both ways into Heron Gate, squads as class-coloured markers, checkpoints, the close-quarters
// alley (wall-pair symbol), the fort, a legend. Pure 2D canvas over the 3D view.
import type { EnemySpawn, Level } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { PhysicsWorld } from '../../core/physics';
import { ALLEY, CAMP, CRITICAL_PATH, CRITICAL_SQUADS, FORK, SPAWN, STONES, type XZ } from '../../world/criticalPath';

export const CLASS_COLOUR: Record<string, string> = { blade: '#c62828', archer: '#ef8a17', phantom: '#8e44ad', heavy: '#1f5fbf', shogun: '#d4a017' };

/** Map window (world x / z): the critical path and the fort with a margin. North is up, EAST (−X) is to the right. */
const WIN = { x0: -12, x1: 176, z0: -224, z1: 132 };

export function drawRouteMap(cv: HTMLCanvasElement, level: Level, W = cv.width, H = cv.height): void {
  const g = cv.getContext('2d')!;
  const legendW = 250;
  const s = Math.min((W - legendW - 30) / (WIN.x1 - WIN.x0), (H - 30) / (WIN.z1 - WIN.z0));
  const ox = 15;
  const oy = (H - (WIN.z1 - WIN.z0) * s) / 2;
  const P = (x: number, z: number): [number, number] => [ox + (WIN.x1 - x) * s, oy + (WIN.z1 - z) * s];
  const hf = new Heightfield(level.terrain);
  const phys = new PhysicsWorld(level);
  // --- terrain: hillshade + height tint, water blue
  g.fillStyle = '#ece6d6';
  g.fillRect(0, 0, W, H);
  const cell = 2;
  for (let z = WIN.z0; z < WIN.z1; z += cell)
    for (let x = WIN.x0; x < WIN.x1; x += cell) {
      const h = hf.height(x + 1, z + 1);
      const n = hf.normal(x + 1, z + 1);
      const shade = Math.max(0, Math.min(1, 0.55 + 0.45 * (n.x * 0.5 + n.z * 0.4 + n.y * 0.6)));
      const w = phys.waterAt(x + 1, z + 1);
      const [px, pz] = P(x + cell, z + cell);
      if (w && w.surfaceY > h) g.fillStyle = '#7fa6c9';
      else {
        const t = Math.max(0, Math.min(1, h / 60));
        const c = Math.round((236 - 70 * t) * shade);
        g.fillStyle = `rgb(${c},${Math.round(c * 0.98)},${Math.round(c * 0.9)})`;
      }
      g.fillRect(px, pz, cell * s + 0.6, cell * s + 0.6);
    }
  // everything below stays inside the map window
  g.save();
  g.beginPath();
  g.rect(ox, oy, (WIN.x1 - WIN.x0) * s, (WIN.z1 - WIN.z0) * s);
  g.clip();
  // --- zones
  for (const zn of level.zones) {
    const col = zn.kind === 'thicket' ? 'rgba(46,125,50,0.35)' : zn.kind === 'grass' ? 'rgba(124,179,66,0.45)' : zn.kind === 'shadow' ? 'rgba(40,40,60,0.18)' : null;
    if (!col) continue;
    const [ax, az] = P(zn.box.max.x, zn.box.max.z);
    g.fillStyle = col;
    g.fillRect(ax, az, (zn.box.max.x - zn.box.min.x) * s, (zn.box.max.z - zn.box.min.z) * s);
  }
  // --- solids: footprints (trunks and canes as dots)
  for (const sd of level.solids) {
    const b = sd.box;
    if (b.max.x < WIN.x0 || b.min.x > WIN.x1 || b.max.z < WIN.z0 || b.min.z > WIN.z1) continue;
    if (sd.tag === 'trunk') {
      const [cx, cz] = P((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2);
      g.fillStyle = sd.material === 'bamboo' ? '#2e5b2f' : '#4b3b2a';
      g.beginPath();
      g.arc(cx, cz, Math.max(0.8, ((b.max.x - b.min.x) / 2) * s * 1.6), 0, 6.283);
      g.fill();
      continue;
    }
    const [ax, az] = P(b.max.x, b.max.z);
    g.fillStyle = sd.tag === 'vine' ? '#1b7a2e' : sd.tag === 'roof' ? 'rgba(90,60,50,0.55)' : sd.tag === 'bridge' ? '#8a6a45' : 'rgba(70,70,70,0.55)';
    g.fillRect(ax, az, Math.max(1, (b.max.x - b.min.x) * s), Math.max(1, (b.max.z - b.min.z) * s));
  }
  // --- forts
  for (const f of level.forts) {
    const [ax, az] = P(f.bounds.max.x, f.bounds.max.z);
    g.strokeStyle = '#7a5c00';
    g.lineWidth = 2;
    g.strokeRect(ax, az, (f.bounds.max.x - f.bounds.min.x) * s, (f.bounds.max.z - f.bounds.min.z) * s);
    g.fillStyle = '#5a4300';
    g.font = 'bold 13px serif';
    const [lx, lz] = P(f.bounds.max.x, f.bounds.max.z);
    g.fillText(f.name, lx + 4, lz - 6);
  }
  // --- the critical path
  const line = (pts: XZ[], col: string, w: number, dash: number[] = []) => {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.setLineDash(dash);
    g.beginPath();
    pts.forEach(([x, z], i) => (i ? g.lineTo(...P(x, z)) : g.moveTo(...P(x, z))));
    g.stroke();
    g.setLineDash([]);
  };
  for (const b of CRITICAL_PATH) {
    const col = b.id === 6 ? '#b71c1c' : b.id === 7 ? '#0d47a1' : '#3b2a20';
    line(b.path, 'rgba(255,255,255,0.8)', 5.5);
    line(b.path, col, 2.6, b.id === 7 ? [6, 4] : []);
  }
  // stepping stones
  for (const [x, z] of STONES) {
    const [px, pz] = P(x, z);
    g.fillStyle = '#5d5d5d';
    g.beginPath();
    g.arc(px, pz, 2.6, 0, 6.283);
    g.fill();
  }
  // close-quarters alley: the wall pair symbol
  {
    const [a1, b1] = P(ALLEY.x0, ALLEY.zSouth);
    const [a2] = P(ALLEY.x1, ALLEY.zSouth);
    const [, b2] = P(ALLEY.x0, ALLEY.zNorth);
    g.strokeStyle = '#000';
    g.lineWidth = 3;
    for (const zz of [b1 + 3, b2 - 3]) {
      g.beginPath();
      g.moveTo(a1, zz);
      g.lineTo(a2, zz);
      g.stroke();
    }
  }
  // beat labels: a numbered disc at each beat's start, its name beside
  g.font = 'bold 12px sans-serif';
  for (const b of CRITICAL_PATH) {
    const at = b.id === 0 ? SPAWN.at : b.id === 2 ? CAMP.centre : b.id >= 6 ? b.path[Math.floor(b.path.length / 2)] : b.path[Math.floor(b.path.length / 2)];
    const [px, pz] = P(at[0], at[1]);
    g.fillStyle = b.id === 6 ? '#b71c1c' : b.id === 7 ? '#0d47a1' : '#3b2a20';
    g.beginPath();
    g.arc(px, pz, 9, 0, 6.283);
    g.fill();
    g.fillStyle = '#fff';
    g.fillText(String(b.id), px - 3.5, pz + 4.5);
    g.fillStyle = '#111';
    g.fillText(b.name, px + 12, pz + 4);
  }
  // fork marker
  {
    const [px, pz] = P(FORK[0], FORK[1]);
    g.strokeStyle = '#000';
    g.lineWidth = 2;
    g.strokeRect(px - 5, pz - 5, 10, 10);
  }
  // camp: fire and sakura
  {
    const [fx, fz] = P(CAMP.fire[0], CAMP.fire[1]);
    g.fillStyle = '#ff5722';
    g.beginPath();
    g.arc(fx, fz, 3.5, 0, 6.283);
    g.fill();
    const [sx, sz] = P(CAMP.sakura[0], CAMP.sakura[1]);
    g.fillStyle = 'rgba(244,143,177,0.75)';
    g.beginPath();
    g.arc(sx, sz, 6 * s, 0, 6.283);
    g.fill();
  }
  // squads
  const marker = (e: EnemySpawn) => {
    const cls = e.kind === 'shogun' ? 'shogun' : (e.class ?? 'blade');
    const [px, pz] = P(e.pos.x, e.pos.z);
    if (e.patrol && e.patrol.length > 1) line([...e.patrol, e.patrol[0]].map((p) => [p.x, p.z] as XZ), CLASS_COLOUR[cls], 1.2, [3, 3]);
    g.fillStyle = CLASS_COLOUR[cls];
    g.strokeStyle = '#000';
    g.lineWidth = 1;
    g.beginPath();
    if (cls === 'shogun') g.rect(px - 6, pz - 6, 12, 12);
    else g.arc(px, pz, e.rest === 'sit' ? 4 : 5, 0, 6.283);
    g.fill();
    g.stroke();
    // facing tick
    g.beginPath();
    g.moveTo(px, pz);
    g.lineTo(px - Math.sin(e.yaw) * 9, pz - Math.cos(e.yaw) * 9);
    g.stroke();
  };
  // the planned squads of the critical path (from the data), then every other spawn of the level in the window
  const planned = CRITICAL_SQUADS.flatMap((q) => q.members.map((m, i) => ({ id: q.groupId * 100 + i, kind: 'ninja' as const, groupId: q.groupId, yaw: m.yaw, class: m.cls, rest: m.sit ? ('sit' as const) : undefined, pos: { x: m.x, y: 0, z: m.z }, patrol: m.patrol?.map(([x, z]) => ({ x, y: 0, z })) })));
  for (const e of planned) marker(e);
  for (const e of level.spawns.enemies)
    if (e.pos.x > WIN.x0 && e.pos.x < WIN.x1 && e.pos.z > WIN.z0 && e.pos.z < WIN.z1 && !planned.some((p) => Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z) < 0.5)) marker(e);
  // checkpoints and the start
  for (const c of level.checkpoints) {
    const [px, pz] = P(c.pos.x, c.pos.z);
    g.fillStyle = '#1565c0';
    g.beginPath();
    g.moveTo(px, pz - 6);
    g.lineTo(px + 5, pz);
    g.lineTo(px, pz + 6);
    g.lineTo(px - 5, pz);
    g.fill();
  }
  {
    const p = level.spawns.player;
    const [px, pz] = P(p.x, p.z);
    g.fillStyle = '#000';
    g.beginPath();
    g.moveTo(px, pz - 9);
    g.lineTo(px + 6, pz + 6);
    g.lineTo(px - 6, pz + 6);
    g.fill();
  }
  g.restore();
  // compass + scale
  g.fillStyle = '#111';
  g.font = 'bold 13px sans-serif';
  g.fillText('N ↑   E →', 20, 22);
  const [s0] = P(100, 0);
  const [s1] = P(50, 0);
  g.fillRect(20, H - 22, s1 - s0, 3);
  g.font = '11px sans-serif';
  g.fillText('50 m', 20, H - 28);
  // --- legend
  const lx = W - legendW;
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.fillRect(lx, 10, legendW - 10, H - 20);
  g.fillStyle = '#111';
  g.font = 'bold 15px serif';
  g.fillText('River Ninja — the critical path', lx + 10, 32);
  g.font = '12px sans-serif';
  let y = 56;
  const row = (draw: () => void, text: string) => {
    draw();
    g.fillStyle = '#111';
    g.fillText(text, lx + 34, y + 4);
    y += 20;
  };
  const dot = (col: string, r = 5) => () => {
    g.fillStyle = col;
    g.beginPath();
    g.arc(lx + 18, y, r, 0, 6.283);
    g.fill();
  };
  const bar = (col: string, dash: number[] = []) => () => {
    g.strokeStyle = col;
    g.lineWidth = 3;
    g.setLineDash(dash);
    g.beginPath();
    g.moveTo(lx + 8, y);
    g.lineTo(lx + 28, y);
    g.stroke();
    g.setLineDash([]);
  };
  row(bar('#3b2a20'), 'footpath, beats 0–5');
  row(bar('#b71c1c'), '6 the road: front assault');
  row(bar('#0d47a1', [6, 4]), '7 stepping stones: over the wall');
  row(dot(CLASS_COLOUR.blade), 'blade (small = sitting)');
  row(dot(CLASS_COLOUR.archer), 'archer');
  row(dot(CLASS_COLOUR.phantom), 'phantom');
  row(dot(CLASS_COLOUR.heavy), 'heavy samurai');
  row(() => ((g.fillStyle = CLASS_COLOUR.shogun), g.fillRect(lx + 12, y - 6, 12, 12)), 'shogun');
  row(dot('#1565c0'), 'checkpoint');
  row(() => ((g.fillStyle = 'rgba(46,125,50,0.5)'), g.fillRect(lx + 8, y - 6, 20, 12)), 'thicket (hides you)');
  row(() => ((g.fillStyle = 'rgba(124,179,66,0.6)'), g.fillRect(lx + 8, y - 6, 20, 12)), 'tall grass (cover)');
  row(dot('#2e5b2f', 2), 'bamboo cane / tree trunk');
  row(() => {
    g.fillStyle = '#000';
    g.fillRect(lx + 8, y - 4, 20, 2);
    g.fillRect(lx + 8, y + 3, 20, 2);
  }, 'close quarters (wall pair)');
  row(dot('#5d5d5d', 3), 'stepping stone');
  row(() => ((g.fillStyle = '#1b7a2e'), g.fillRect(lx + 15, y - 6, 5, 12)), 'vine (climb)');
  row(dot('#ff5722', 4), 'campfire · pink = the sakura');
  y += 8;
  g.font = 'bold 12px sans-serif';
  g.fillText('Beats', lx + 10, y);
  y += 16;
  g.font = '11px sans-serif';
  for (const b of CRITICAL_PATH) {
    const names = b.squads.flatMap((q) => q.members.map((m) => m.cls + (m.sit ? ' (sits)' : '')));
    const txt = `${b.id} ${b.name}${names.length ? ` — ${names.length}: ${summarise(names)}` : ''}`;
    for (const part of wrap(g, txt, legendW - 30)) {
      g.fillText(part, lx + 10, y);
      y += 14;
    }
  }
}

function summarise(names: string[]): string {
  const m = new Map<string, number>();
  for (const n of names) m.set(n, (m.get(n) ?? 0) + 1);
  return [...m].map(([k, v]) => `${v} ${k}`).join(', ');
}

function wrap(g: CanvasRenderingContext2D, text: string, w: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const word of text.split(' ')) {
    const t = cur ? `${cur} ${word}` : word;
    if (g.measureText(t).width > w && cur) {
      out.push(cur);
      cur = `  ${word}`;
    } else cur = t;
  }
  if (cur) out.push(cur);
  return out;
}
