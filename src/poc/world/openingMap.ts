// THE OPENING MAP (cut 1A): spawn → the first fort, drawn from the BUILT level (not the layout table): the valley floor
// and its walls (terrain relief: steep ground hatched dark), the bamboo (every cane a dot) and its thicket zones, the
// road (Level.paths) with its edge stones, the closed gate, the glade with the sakura and the fire, the scout, the
// ambushers and their triggers, the river, the Bandit King's toll camp, the stepping stones. North up, EAST (−X) TO
// THE RIGHT (the map mirrors x, as the route map does).
import type { Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { CLASS_COLOUR } from './ascentMap';
import { classOfSpawn } from '../../world/ascent/arenas';

/** The opening stretch's extent (x0, z0, x1, z1). */
export const OPENING_BOX = { x0: -25, z0: -445, x1: 105, z1: -115 } as const; // (layout v0.8: the gate at z −435)

export function drawOpeningMap(canvas: HTMLCanvasElement, w: number, h: number, level: Level): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const B = OPENING_BOX;
  const legendW = 260;
  const s = Math.min((w - legendW - 30) / (B.x1 - B.x0), (h - 30) / (B.z1 - B.z0));
  const ox = 15;
  const oy = 15;
  const X = (x: number) => ox + (B.x1 - x) * s;
  const Y = (z: number) => oy + (B.z1 - z) * s;
  const phys = new PhysicsWorld(level);
  g.fillStyle = '#efe9dc';
  g.fillRect(0, 0, w, h);
  // terrain: floor pale, steep ground (the valley walls) dark, height as a soft shade
  const step = 1;
  for (let z = B.z0; z < B.z1; z += step)
    for (let x = B.x0; x < B.x1; x += step) {
      const y = phys.terrainHeight(x + 0.5, z + 0.5);
      const gx = phys.terrainHeight(x + 1.5, z + 0.5) - phys.terrainHeight(x - 0.5, z + 0.5);
      const gz = phys.terrainHeight(x + 0.5, z + 1.5) - phys.terrainHeight(x + 0.5, z - 0.5);
      const slope = (Math.atan(Math.hypot(gx, gz) / 2) * 180) / Math.PI;
      const shade = Math.max(0, Math.min(1, y / 40));
      g.fillStyle = slope > 50 ? `rgb(${90 - shade * 30}, ${86 - shade * 30}, ${80 - shade * 30})` : slope > 30 ? '#b9b2a2' : `rgb(${228 - shade * 40}, ${222 - shade * 40}, ${206 - shade * 40})`;
      g.fillRect(X(x + step), Y(z + step), step * s + 0.5, step * s + 0.5);
    }
  // water
  g.fillStyle = 'rgba(110, 150, 195, 0.85)';
  for (let z = B.z0; z < B.z1; z += 1)
    for (let x = B.x0; x < B.x1; x += 1) if (phys.waterAt(x + 0.5, z + 0.5)) g.fillRect(X(x + 1), Y(z + 1), s + 0.5, s + 0.5);
  // thicket zones (bamboo cover)
  g.fillStyle = 'rgba(70, 120, 60, 0.18)';
  for (const zn of level.zones) if (zn.kind === 'thicket') g.fillRect(X(zn.box.max.x), Y(zn.box.max.z), (zn.box.max.x - zn.box.min.x) * s, (zn.box.max.z - zn.box.min.z) * s);
  // canes and trees
  for (const d of level.decor) {
    if (d.pos.x < B.x0 || d.pos.x > B.x1 || d.pos.z < B.z0 || d.pos.z > B.z1) continue;
    if (d.kind === 'bamboo') {
      g.fillStyle = 'rgba(40, 90, 40, 0.75)';
      g.fillRect(X(d.pos.x) - 0.8, Y(d.pos.z) - 0.8, 1.6, 1.6);
    } else if (d.tag === 'path-edge') {
      g.fillStyle = '#6b6457';
      g.fillRect(X(d.pos.x) - 1, Y(d.pos.z) - 1, 2, 2);
    }
  }
  // the road
  for (const p of level.paths ?? []) {
    if (!p.points.some((q) => q.z < B.z1 && q.z > B.z0)) continue;
    g.strokeStyle = p.surface === 'earth' ? 'rgba(176, 140, 92, 0.9)' : 'rgba(150, 150, 150, 0.9)';
    g.lineWidth = p.width * s;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    p.points.forEach((q, i) => (i ? g.lineTo(X(q.x), Y(q.z)) : g.moveTo(X(q.x), Y(q.z))));
    g.stroke();
  }
  // solids: structures dark brown, rocks grey
  for (const sd of level.solids) {
    const b = sd.box;
    if (b.max.x < B.x0 || b.min.x > B.x1 || b.max.z < B.z0 || b.min.z > B.z1) continue;
    if (sd.tag === 'trunk' && sd.shape === 'cylinder' && b.max.x - b.min.x < 0.5) continue;
    g.fillStyle = sd.material === 'rock' ? '#8d8a84' : sd.tag?.startsWith('gate') ? '#5a2f1c' : '#7a5236';
    g.fillRect(X(b.max.x), Y(b.max.z), Math.max(1.5, (b.max.x - b.min.x) * s), Math.max(1.5, (b.max.z - b.min.z) * s));
  }
  // forts
  g.strokeStyle = '#d4a017';
  g.lineWidth = 2;
  for (const f of level.forts ?? []) {
    const c = f.courtyard;
    if (c.max.z < B.z0 || c.min.z > B.z1) continue;
    g.strokeRect(X(c.max.x), Y(c.max.z), (c.max.x - c.min.x) * s, (c.max.z - c.min.z) * s);
  }
  // decor landmarks
  const label = (x: number, z: number, t: string, col = '#222') => {
    g.fillStyle = col;
    g.font = '12px sans-serif';
    g.fillText(t, X(x) + 6, Y(z) + 4);
  };
  for (const d of level.decor) {
    if (d.pos.z < B.z0 || d.pos.z > B.z1) continue;
    if (d.kind === 'campfire' && d.tag !== 'brazier') {
      g.fillStyle = '#e8641e';
      g.beginPath();
      g.arc(X(d.pos.x), Y(d.pos.z), 4, 0, Math.PI * 2);
      g.fill();
    } else if (d.tag === 'great-tree') {
      g.strokeStyle = '#e48aa8';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(X(d.pos.x), Y(d.pos.z), 4.5 * d.scale * s * 0.5, 0, Math.PI * 2);
      g.stroke();
    } else if (d.kind === 'routeMarker') {
      g.fillStyle = '#c0392b';
      g.fillRect(X(d.pos.x) - 2, Y(d.pos.z) - 2, 4, 4);
    }
  }
  // enemies: class colour, ambush triggers as dashed circles
  for (const e of level.spawns.enemies) {
    if (e.pos.z < B.z0 || e.pos.z > B.z1 || e.pos.x < B.x0 || e.pos.x > B.x1) continue;
    const col = e.kind === 'shogun' ? CLASS_COLOUR.boss : CLASS_COLOUR[classOfSpawn(e) as keyof typeof CLASS_COLOUR] ?? '#c0392b';
    g.fillStyle = col;
    g.beginPath();
    g.arc(X(e.pos.x), Y(e.pos.z), e.kind === 'shogun' ? 6 : 4, 0, Math.PI * 2);
    g.fill();
    // facing
    g.strokeStyle = col;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(X(e.pos.x), Y(e.pos.z));
    g.lineTo(X(e.pos.x + Math.sin(e.yaw) * 3), Y(e.pos.z + Math.cos(e.yaw) * 3));
    g.stroke();
    if (e.ambush) {
      g.setLineDash([4, 3]);
      g.strokeStyle = '#c0392b';
      g.beginPath();
      g.arc(X(e.ambush.at.x), Y(e.ambush.at.z), e.ambush.radius * s, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
      g.beginPath();
      g.moveTo(X(e.pos.x), Y(e.pos.z));
      g.lineTo(X(e.ambush.at.x), Y(e.ambush.at.z));
      g.stroke();
    }
  }
  // the player's start and facing
  const sp = level.spawns.player;
  g.fillStyle = '#111';
  g.beginPath();
  g.arc(X(sp.x), Y(sp.z), 5, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#111';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(X(sp.x), Y(sp.z));
  g.lineTo(X(sp.x + Math.sin(level.spawns.playerYaw) * 8), Y(sp.z + Math.cos(level.spawns.playerYaw) * 8));
  g.stroke();
  label(sp.x, sp.z, 'start');
  const gate = level.solids.find((sd) => sd.tag === 'gate-door');
  if (gate) label((gate.box.min.x + gate.box.max.x) / 2, gate.box.min.z - 2, 'closed gate');
  const fire = level.decor.find((d) => d.kind === 'campfire' && d.pos.z < -200);
  if (fire) label(fire.pos.x, fire.pos.z, 'the sakura glade');
  // the road's three river crossings (cut 1A-2)
  const crossing = (tag: string, n: string) => {
    const ss = level.solids.filter((sd) => sd.group === 1320 && sd.tag === tag);
    if (!ss.length) return;
    const cx = ss.reduce((a, sd) => a + (sd.box.min.x + sd.box.max.x) / 2, 0) / ss.length;
    const cz = ss.reduce((a, sd) => a + (sd.box.min.z + sd.box.max.z) / 2, 0) / ss.length;
    label(cx + 3, cz, n, '#1d4f7a');
  };
  crossing('bridge', '(i) plank bridge');
  crossing('stepping-stone', '(ii) stepping stones');
  crossing('ford-paving', '(iii) the ford');
  const f1 = (level.forts ?? []).find((f) => f.id === 1);
  if (f1) label((f1.courtyard.min.x + f1.courtyard.max.x) / 2, (f1.courtyard.min.z + f1.courtyard.max.z) / 2, "the Bandit King's toll camp", '#7a5a00');
  // scale bar + legend
  g.fillStyle = '#222';
  g.fillRect(ox, h - 18, 20 * s, 3);
  g.font = '11px sans-serif';
  g.fillText('20 m', ox + 20 * s + 6, h - 13);
  const lx = w - legendW + 10;
  let ly = 30;
  g.font = 'bold 14px sans-serif';
  g.fillText('Spawn → the first fort', lx, ly);
  g.font = '12px sans-serif';
  const row = (col: string, t: string) => {
    ly += 20;
    g.fillStyle = col;
    g.fillRect(lx, ly - 9, 12, 10);
    g.fillStyle = '#222';
    g.fillText(t, lx + 18, ly);
  };
  row('#55534c', 'valley walls (steep rock)');
  row('rgba(40, 90, 40, 0.75)', 'bamboo canes (decor)');
  row('rgba(70, 120, 60, 0.35)', 'thicket zones (hiding)');
  row('rgba(176, 140, 92, 0.9)', 'the road (earth) + edge stones');
  row('#5a2f1c', 'the closed gate');
  row('#e8641e', 'camp fire');
  row('#e48aa8', 'great sakura (crown)');
  row(CLASS_COLOUR.bandit, 'bandits (scout, sitters, ambush)');
  row(CLASS_COLOUR.heavy, 'heavy samurai');
  row(CLASS_COLOUR.archer, 'archers');
  row(CLASS_COLOUR.boss, 'boss / fort courtyard');
  row('#c0392b', 'ambush trigger (dashed)');
  row('rgba(110, 150, 195, 0.85)', 'river');
  // the road's lengths: gate → the glade's fire → the reveal (the bamboo's end) → the toll bridge
  const road = (level.paths ?? []).find((p) => p.id === 'grove');
  const toll = (level.paths ?? []).find((p) => p.id === 'toll-road');
  const len = (pts: { x: number; z: number }[], upTo?: (q: { x: number; z: number }) => boolean) => {
    let a = 0;
    for (let k = 1; k < pts.length; k++) {
      if (upTo && upTo(pts[k])) break;
      a += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z);
    }
    return a;
  };
  ly += 26;
  g.fillStyle = '#222';
  if (road && fire) {
    let best = 0;
    for (let k = 1; k < road.points.length; k++) if (Math.hypot(road.points[k].x - fire.pos.x, road.points[k].z - fire.pos.z) < Math.hypot(road.points[best].x - fire.pos.x, road.points[best].z - fire.pos.z)) best = k;
    const toFire = len(road.points.slice(0, best + 1));
    const all = len(road.points);
    g.fillText(`road: gate → glade ${toFire.toFixed(0)} m`, lx, ly);
    ly += 18;
    g.fillText(`        glade → reveal ${(all - toFire).toFixed(0)} m`, lx, ly);
    ly += 18;
    if (toll) g.fillText(`toll road → the camp's bridge ${len(toll.points).toFixed(0)} m`, lx, ly);
    ly += 18;
  }
  g.fillStyle = '#444';
  g.fillText('north up · east (−X) to the right', lx, ly);
}
