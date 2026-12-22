// NO WAY THROUGH A JOINT (the lead's rule, 2026-12-22): every barred gate's bar, every boss's seal and every fort's door closes its
// opening. At both sides and at the top (and at the floor where it does not rest on it) it either touches its frame FACE TO FACE over at
// least 25 cm of its depth, all along that side, or reaches at least 5 cm into it; and no two pieces of a shut line (doors, seals, bars, a
// fight's wards, and the walls they stand against) meet only at an edge or a corner with nothing behind the joint. Such a joint has no
// width, but a line, a Phase step or a sampled check goes through it (the palace's gate 1 corner; gate 8's bar).
import type { Level, Solid } from '../core/contract';
import type { Box3 } from '../core/math';
import type { PhysicsWorld } from '../core/physics';

export const JOINT = { contact: 0.25, overlap: 0.05, touch: 0.01 };
type Axis = 'x' | 'z';
type P3 = { x: number; y: number; z: number };
export interface Closer { name: string; box: Box3; kind: 'door' | 'seal' | 'bar' | 'ward' }

/** everything that shuts a line, with its fort's or gate's number */
export function closers(level: Level): Closer[] {
  const out: Closer[] = [];
  for (const f of level.forts) {
    if (f.gate) out.push({ name: `fort ${f.id}'s door`, box: f.gate, kind: 'door' });
    (f.seal ?? []).forEach((box, i) => out.push({ name: `fort ${f.id}'s seal${i ? ` ${i + 1}` : ''}`, box, kind: 'seal' }));
    (f.wards ?? []).forEach((box, i) => out.push({ name: `fort ${f.id}'s ward ${i}`, box, kind: 'ward' }));
  }
  for (const g of level.barredGates ?? []) g.bar.forEach((box, i) => out.push({ name: `barred gate ${g.id}'s bar${i ? ` ${i + 1}` : ''}`, box, kind: 'bar' }));
  return out;
}
const near = (a: Box3, b: Box3, m: number) => a.min.x - m < b.max.x && a.max.x + m > b.min.x && a.min.y - m < b.max.y && a.max.y + m > b.min.y && a.min.z - m < b.max.z && a.max.z + m > b.min.z;
const holds = (b: Box3, p: P3) => p.x > b.min.x && p.x < b.max.x && p.y > b.min.y && p.y < b.max.y && p.z > b.min.z && p.z < b.max.z;

export interface SideFit { side: 'low' | 'high' | 'top' | 'floor'; contact: number; overlap: number; ok: boolean }
/** how a closer whose width runs along `w` meets its frame: the least contact (m of its depth) and the least overlap (m) along each side */
export function fitOf(box: Box3, w: Axis, solids: readonly Solid[], ground: (x: number, z: number) => number): SideFit[] {
  const t: Axis = w === 'x' ? 'z' : 'x', thick = box.max[t] - box.min[t], N = Math.max(20, Math.ceil(thick / 0.02));
  const round = solids.filter((s) => s.shape !== 'cylinder' && near(s.box, box, 0.3)).map((s) => s.box);
  const inside = (p: P3) => round.some((b) => holds(b, p)) || ground(p.x, p.z) > p.y;
  const V = 33;
  return (['low', 'high', 'top', 'floor'] as const).map((side) => {
    const at = (u: number, v: number, d: number): P3 => {
      const p = { x: 0, y: 0, z: 0 };
      p[t] = box.min[t] + thick * u;
      const y = box.min.y + (box.max.y - box.min.y) * v, along = box.min[w] + (box.max[w] - box.min[w]) * v;
      if (side === 'low' || side === 'high') (p.y = y), (p[w] = side === 'low' ? box.min[w] - d : box.max[w] + d);
      else (p[w] = along), (p.y = side === 'floor' ? box.min.y - d : box.max.y + d);
      return p;
    };
    let contact = Infinity, overlap = Infinity;
    for (let j = 0; j < V; j++) {
      const v = 0.005 + (0.99 * j) / (V - 1);
      let n = 0;
      for (let k = 0; k < N; k++) if (inside(at((k + 0.5) / N, v, JOINT.touch / 2))) n++;
      contact = Math.min(contact, (n / N) * thick);
      let deep = 0;
      for (const d of [0.02, JOINT.overlap, 0.1, 0.25]) if ([0.02, 0.25, 0.5, 0.75, 0.98].every((u) => inside(at(u, v, -d + 1e-4)))) deep = d; else break;
      overlap = Math.min(overlap, deep);
    }
    // (at the floor a bar, however thin, may simply rest on it: over all its depth)
    const rests = side === 'floor' && contact >= thick * 0.95;
    return { side, contact, overlap, ok: rests || contact >= JOINT.contact - 1e-6 || overlap >= JOINT.overlap };
  });
}
/** the fit along whichever way the box closes its opening (its longer side; for one nearly square, the way that fits better) */
export function bestFit(box: Box3, solids: readonly Solid[], ground: (x: number, z: number) => number): { along: Axis; sides: SideFit[] } {
  const dx = box.max.x - box.min.x, dz = box.max.z - box.min.z, long: Axis = dx >= dz ? 'x' : 'z', a = { along: long, sides: fitOf(box, long, solids, ground) };
  if (Math.min(dx, dz) < 0.6 * Math.max(dx, dz)) return a;
  const other: Axis = long === 'x' ? 'z' : 'x', b = { along: other, sides: fitOf(box, other, solids, ground) };
  const good = (q: { sides: SideFit[] }) => q.sides.filter((s) => s.ok).length;
  return good(b) > good(a) ? b : a;
}

/** two pieces of a shut line that meet only at a vertical edge, with a free way past the joint on both sides of it */
export function edgeJoints(level: Level, ground: (x: number, z: number) => number): string[] {
  const shut = closers(level), out: string[] = [];
  const walls = level.solids.filter((s) => s.shape !== 'cylinder' && s.box.max.y - s.box.min.y > 1.5 && shut.some((c) => near(c.box, s.box, JOINT.touch)));
  const all = [...shut.map((c) => ({ name: c.name, box: c.box })), ...walls.map((s) => ({ name: `solid ${s.id} (${s.tag ?? s.material})`, box: s.box }))];
  const every = [...shut.map((c) => c.box), ...level.solids.map((s) => s.box)];
  const e = JOINT.touch;
  for (let i = 0; i < shut.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const A = all[i].box, B = all[j].box;
      if (!near(A, B, e)) continue;
      const len = (k: 'x' | 'y' | 'z') => Math.min(A.max[k], B.max[k]) - Math.max(A.min[k], B.min[k]);
      if (len('x') > e || len('z') > e || len('y') < 0.5) continue;
      const x = (Math.min(A.max.x, B.max.x) + Math.max(A.min.x, B.min.x)) / 2, z = (Math.min(A.max.z, B.max.z) + Math.max(A.min.z, B.min.z)) / 2;
      const [y0, y1] = [Math.max(A.min.y, B.min.y), Math.min(A.max.y, B.max.y)];
      const round = every.filter((b) => b !== A && b !== B && near(b, { min: { x, y: y0, z }, max: { x, y: y1, z } }, 0.1));
      // (the two free quarters at the joint: open on both sides at one height is a way through)
      const sx = (A.min.x + A.max.x) / 2 < x ? 1 : -1, sz = (A.min.z + A.max.z) / 2 < z ? 1 : -1, d = 0.03;
      for (let k = 0; k <= 20; k++) {
        const y = y0 + 0.05 + ((y1 - y0 - 0.1) * k) / 20;
        const free = (px: number, pz: number) => ground(px, pz) < y && !round.some((b) => holds(b, { x: px, y, z: pz }));
        if (!free(x + sx * d, z - sz * d) || !free(x - sx * d, z + sz * d)) continue;
        out.push(`${all[i].name} and ${all[j].name} meet only at an edge, at (${x.toFixed(2)}, ${y.toFixed(1)}, ${z.toFixed(2)})`);
        break;
      }
    }
  return out;
}

/** the level row: every door, seal and bar fits its frame, and no shut line has a joint at an edge only */
export function gateJointProblems(level: Level, phys: PhysicsWorld): string[] {
  const ground = (x: number, z: number) => phys.terrainHeight(x, z), out: string[] = [];
  for (const c of closers(level)) {
    if (c.kind === 'ward') continue; // (a fight's wards stand on and beside walls by design; their joints are checked below)
    for (const s of bestFit(c.box, level.solids, ground).sides) if (!s.ok) out.push(`${c.name}: its ${s.side === 'low' || s.side === 'high' ? `${s.side} side` : s.side} touches its frame over ${s.contact.toFixed(2)} m of depth and reaches ${s.overlap.toFixed(2)} m into it (≥ ${JOINT.contact} or ≥ ${JOINT.overlap})`);
  }
  return [...out, ...edgeJoints(level, ground)];
}
