// The palace's stage checks (I-1): the ladder, the walks' ways up, no slot / no chimney — shared by every stage's test.
import type { Level, Solid } from '../../../core/contract';
import { PhysicsWorld } from '../../../core/physics';
import { isUnstandableTop } from '../../../mechanics/shared/kinematics';
import { STRETCH_OF } from '../../stretch';
import { COPING } from './copings';
import { LADDER, PALACE_BY } from './kit';

export const E = 1e-6;
export type Rect = { x0: number; z0: number; x1: number; z1: number };
export const centreIn = (s: Solid, r: Rect) => { const cx = (s.box.min.x + s.box.max.x) / 2, cz = (s.box.min.z + s.box.max.z) / 2; return cx > r.x0 && cx < r.x1 && cz > r.z0 && cz < r.z1; };
export const BARRIER_TAGS = new Set(['court-wall', 'gatehouse', 'lintel', 'yard-wall', 'temple-gate-post', 'granary', 'stair-tower']);

export function palaceSolids(L: Level): { ours: Set<number>; mine: Solid[]; added: Set<number> } {
  const recs = (STRETCH_OF.get(L)?.replaced ?? []).filter((r) => r.by === PALACE_BY && r.kind === 'solid' && !r.removed);
  const ours = new Set(recs.map((r) => r.id as number));
  return { ours, mine: L.solids.filter((s) => ours.has(s.id)), added: new Set(recs.filter((r) => r.added).map((r) => r.id as number)) };
}

/** a barrier's height with its coping: the slide-off piece that lies on the whole of its top is part of the wall (`copings.ts`: the edge
 *  under it gives no hold), so the wall ends where the coping does; any other wall ends at its own top */
export function barrierTop(L: Level, s: Solid): number {
  const B = s.box;
  const cap = L.solids.find((q) => q.tag === COPING.tag && q.slideTop === true && Math.abs(q.box.min.y - B.max.y) < E && q.box.min.x === B.min.x && q.box.max.x === B.max.x && q.box.min.z === B.min.z && q.box.max.z === B.max.z);
  return cap ? cap.box.max.y : B.max.y;
}

/** The solid that lies on the WHOLE of this one's top, face to face, so that nobody ever stands on that top or takes hold of its edge. (The fill of side
 *  gate 14's old door under its lintel, with the hall before the lane.) A gap over the top, or a part of it left bare, and there is none. */
export function buriedUnder(L: Level, s: Solid): Solid | undefined {
  const B = s.box;
  return L.solids.find((q) => q !== s && Math.abs(q.box.min.y - B.max.y) < E && q.box.min.x <= B.min.x + E && q.box.max.x >= B.max.x - E && q.box.min.z <= B.min.z + E && q.box.max.z >= B.max.z - E);
}

/** (A) every palace barrier in `barrierArea` ≥ 8.2 m over the highest standable non-barrier top in `court` */
export function ladder(L: Level, court: Rect, barrierArea: Rect, leaveOut: (s: Solid) => boolean = () => false): { highest: number; topTag: string; low: string[]; barriers: number } {
  const { ours } = palaceSolids(L);
  const tops = L.solids.filter((s) => centreIn(s, court) && !leaveOut(s) && !isUnstandableTop(s) && !BARRIER_TAGS.has(s.tag ?? ''));
  const highest = Math.max(...tops.map((s) => s.box.max.y));
  const need = highest + LADDER.margin - E;
  // (a low `court-wall` buried under another solid is that one's foot: the two are one wall, which must itself be high enough. So a low wall under a
  // low lintel is still found, though a lintel is not among the barriers)
  const foot = (s: Solid) => { const over = s.tag === 'court-wall' ? buriedUnder(L, s) : undefined; return !!over && barrierTop(L, over) >= need; };
  const barriers = L.solids.filter((s) => ours.has(s.id) && BARRIER_TAGS.has(s.tag ?? '') && s.tag !== 'lintel' && centreIn(s, barrierArea));
  return { highest, topTag: tops.find((s) => s.box.max.y === highest)?.tag ?? '?', barriers: barriers.length, low: barriers.filter((s) => barrierTop(L, s) < need && !foot(s)).map((s) => `#${s.id} ${s.tag} ${s.box.max.y}`) };
}

/** (C) a deck meets ≥ 1 flight (≥ 2 m wide, its top at the deck) and no point of the deck lies > 30 m along it from one */
export function waysUp(decks: Solid[], flights: Solid[], alongX = true): string[] {
  const out: string[] = [];
  for (const d of decks) {
    const meet = flights.filter((f) => Math.abs(f.box.max.y - d.box.max.y) < 0.01 && touches(f, d) && width(f, d) >= 2 - E);
    if (!meet.length) { out.push(`deck #${d.id}: no way up`); continue; }
    const at = meet.map((f) => (alongX ? (f.box.min.x + f.box.max.x) / 2 : (f.box.min.z + f.box.max.z) / 2));
    const [a0, a1] = alongX ? [d.box.min.x, d.box.max.x] : [d.box.min.z, d.box.max.z];
    const far = Math.max(a1 - Math.max(...at), Math.min(...at) - a0);
    if (a1 - a0 > 30 && far > 30 + E) out.push(`deck #${d.id}: a point ${far.toFixed(1)} m from its nearest way up`);
  }
  return out;
}
const touches = (f: Solid, d: Solid) => Math.max(f.box.min.x - d.box.max.x, d.box.min.x - f.box.max.x, f.box.min.z - d.box.max.z, d.box.min.z - f.box.max.z) <= 0.01;
const width = (f: Solid, d: Solid) => Math.max(Math.min(f.box.max.x, d.box.max.x) - Math.max(f.box.min.x, d.box.min.x), Math.min(f.box.max.z, d.box.max.z) - Math.max(f.box.min.z, d.box.min.z));

/** no flight step buried: each stands over the lowest ground under it */
export function buried(L: Level, flights: Solid[]): string[] {
  const ph = new PhysicsWorld(L);
  return flights.filter((f) => {
    let g = Infinity;
    for (let x = f.box.min.x; x <= f.box.max.x + E; x += 0.25) for (let z = f.box.min.z; z <= f.box.max.z + E; z += 0.25) g = Math.min(g, ph.terrainHeight(x, z));
    return f.box.max.y - g <= 0.05;
  }).map((f) => `#${f.id} ${f.tag}`);
}

/** (D) NO SLOT (0.5–1.4 m) and NO CHIMNEY (1.4–3.5 m, both faces over 3 m) between a palace record and any solid in `near`,
 *  every height measured from what the piece stands on; a gap another solid fills, or a chimney a solid caps, is neither */
export function slots(L: Level, mine: Solid[], near: Solid[]): string[] {
  const ph = new PhysicsWorld(L);
  const support = (s: Solid) => {
    const cx = (s.box.min.x + s.box.max.x) / 2, cz = (s.box.min.z + s.box.max.z) / 2;
    let y = ph.terrainHeight(cx, cz);
    for (const o of L.solids) if (o !== s && o.box.max.y <= s.box.min.y + 0.05 && o.box.max.y > y && cx >= o.box.min.x && cx <= o.box.max.x && cz >= o.box.min.z && cz <= o.box.max.z) y = o.box.max.y;
    return Math.max(y, s.box.min.y);
  };
  const tall = (s: Solid) => s.box.max.y - support(s) > 1.2 + E;
  const inside = (x: number, y: number, z: number, not: Solid[]) => L.solids.some((c) => !not.includes(c) && x >= c.box.min.x - E && x <= c.box.max.x + E && z >= c.box.min.z - E && z <= c.box.max.z + E && y >= c.box.min.y - E && y <= c.box.max.y + E);
  const gapPoints = (a: Solid, b: Solid, alongX: boolean, ys: number[]) => {
    const [g0, g1] = alongX ? [Math.min(a.box.max.z, b.box.max.z), Math.max(a.box.min.z, b.box.min.z)] : [Math.min(a.box.max.x, b.box.max.x), Math.max(a.box.min.x, b.box.min.x)];
    const [o0, o1] = alongX ? [Math.max(a.box.min.x, b.box.min.x), Math.min(a.box.max.x, b.box.max.x)] : [Math.max(a.box.min.z, b.box.min.z), Math.min(a.box.max.z, b.box.max.z)];
    const pts: [number, number, number][] = [];
    for (const t of [0.15, 0.5, 0.85]) for (const y of ys) { const m = (g0 + g1) / 2, o = o0 + (o1 - o0) * t; pts.push(alongX ? [o, y, m] : [m, y, o]); }
    return pts;
  };
  const filled = (a: Solid, b: Solid, alongX: boolean) => {
    const lo = Math.max(support(a), support(b)) + 0.1, hi = Math.min(a.box.max.y, b.box.max.y) - 0.1;
    const ys: number[] = [];
    for (let y = lo; y <= hi + E; y += 0.5) ys.push(y);
    return gapPoints(a, b, alongX, ys).every(([x, y, z]) => inside(x, y, z, [a, b]));
  };
  const capped = (a: Solid, b: Solid, alongX: boolean) => {
    const top = Math.min(a.box.max.y, b.box.max.y);
    return gapPoints(a, b, alongX, [top - 0.05]).every(([x, , z]) => L.solids.some((c) => c !== a && c !== b && c.box.min.y <= top && x >= c.box.min.x - E && x <= c.box.max.x + E && z >= c.box.min.z - E && z <= c.box.max.z + E && c.box.max.y >= top - 0.1));
  };
  const out: string[] = [];
  for (const a of mine) {
    if (!tall(a)) continue;
    for (const b of near) {
      if (a === b || !tall(b) || b.box.max.y < a.box.min.y || b.box.min.y > a.box.max.y) continue;
      const ox = Math.min(a.box.max.x, b.box.max.x) - Math.max(a.box.min.x, b.box.min.x);
      const oz = Math.min(a.box.max.z, b.box.max.z) - Math.max(a.box.min.z, b.box.min.z);
      const gz = Math.max(a.box.min.z - b.box.max.z, b.box.min.z - a.box.max.z);
      const gx = Math.max(a.box.min.x - b.box.max.x, b.box.min.x - a.box.max.x);
      for (const [o, gp, alongX] of [[ox, gz, true], [oz, gx, false]] as [number, number, boolean][]) {
        if (o <= 0.3 || gp <= 0 || filled(a, b, alongX)) continue;
        if (gp > 1.4 && capped(a, b, alongX)) continue;
        if (gp >= 0.5 && gp <= 1.4) out.push(`#${a.id} ${a.tag} — #${b.id} ${b.tag}: a ${gp.toFixed(2)} m slot over ${o.toFixed(2)} m`);
        else if (gp > 1.4 && gp <= 3.5 && a.box.max.y - support(a) > 3 && b.box.max.y - support(b) > 3) out.push(`#${a.id} ${a.tag} — #${b.id} ${b.tag}: a ${gp.toFixed(2)} m chimney over ${o.toFixed(2)} m`);
      }
    }
  }
  return out;
}

/** THE ASSASSINS' ARRIVAL (the lead's rule (3), listed until the hunt's predicate is the test): in a court where white assassins
 *  rise, every standable top more than 1.0 m over the floor round it, and every floor cell (1 m) with walls (solids standing
 *  over 1.2 m) within 2.5 m on three or four sides */
export function arrivalList(L: Level, court: Rect, leaveOut: (s: Solid) => boolean = () => false): { high: string[]; boxed: string[] } {
  const ph = new PhysicsWorld(L);
  const high: string[] = [];
  for (const s of L.solids) {
    if (!centreIn(s, court) || leaveOut(s) || isUnstandableTop(s) || BARRIER_TAGS.has(s.tag ?? '')) continue;
    let floor = -Infinity;
    for (let x = s.box.min.x - 1; x <= s.box.max.x + 1 + E; x += 0.5) for (let z = s.box.min.z - 1; z <= s.box.max.z + 1 + E; z += 0.5) if (x < s.box.min.x || x > s.box.max.x || z < s.box.min.z || z > s.box.max.z) floor = Math.max(floor, ph.terrainHeight(x, z));
    if (s.box.max.y - floor > 1.0 + E) high.push(`#${s.id} ${s.tag} ${(s.box.max.y - floor).toFixed(2)} m`);
  }
  const boxed: string[] = [];
  const wallAt = (x: number, z: number, y: number) => L.solids.some((c) => x >= c.box.min.x && x <= c.box.max.x && z >= c.box.min.z && z <= c.box.max.z && c.box.min.y <= y + 0.5 && c.box.max.y > y + 1.2);
  for (let x = court.x0 + 0.5; x < court.x1; x += 1)
    for (let z = court.z0 + 0.5; z < court.z1; z += 1) {
      const y = ph.groundHeight(x, z, ph.terrainHeight(x, z) + 1).y;
      if (wallAt(x, z, y - 0.6)) continue; // (inside a solid: not floor)
      let sides = 0;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let d = 0.5; d <= 2.5 + E; d += 0.5) if (wallAt(x + dx * d, z + dz * d, y)) { sides++; break; }
      if (sides >= 3) boxed.push(`(${x}, ${z})`);
    }
  return { high, boxed };
}
