import { PALACE_WALK_DECK } from './courtData';
// THE PALACE's KIT (fortress v2): pieces built straight into the stretched level by the palace's post-stretch job. New solids take
// fresh ids past the last one; a built piece is changed IN PLACE (its id kept). Every record added or changed is listed in the
// stretch's `replaced` by "the palace".
import type { Decor, Level, Solid } from '../../../core/contract';
import type { Box3 } from '../../../core/math';
import { box3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { STRETCH_OF } from '../../stretchRecord';

/** The palace job's name in the stretch's `replaced` record. */
export const PALACE_BY = 'the palace';

/** The ladder (fortress v2 (1)): every class the palace builds to. */
export const LADDER = {
  floor: 68,
  /** wall-walk decks, and the highest any top a court's walk carries may stand (parapet) */
  deck: PALACE_WALK_DECK,
  parapet: 1.2,
  /** the court-to-court barriers: 80 / 81 near the pagoda, 86.2 within reach of the gorge's spine, 89.2 by his court */
  barrier: 80,
  barrierPagoda: 81,
  /** THE LANE's SOUTH WALL with G-D's gatehouse, and the drill yard's WEST WALL beside the stable (the Mechanics Lead, 2026-12-23): a wall that closes something shut stands 10.8 m over every footing of his
   *  within a flight of it, 7.3 m for his best one, two bounces off a launched enemy in it, and 3.5 to spare. The yard's highest are the stable's roof, 71.8, and
   *  W2's merlons, 71.7; the Movement Audit's player came to 78.94 from that roof (at 80 1.1 m under the
   *  top). The west wall shuts off the hillside, whose return zone sets him back, but behind its north corner lies the lane */
  barrierLane: 83,
  barrierSpine: 86.2,
  barrierCourt: 89.2,
  /** the THICK gatehouse tops (over 1.5 m: too wide for a slide-off coping, so he could stand on them) stand higher than the walls
   *  beside them: G3's by 0.6 m, G-D's by 1 m (the lead's heights): level with them he walked onto it from the west wall's end, and from there down into the lane */
  thickGd: 84,
  thickG3: 86.8,
  /** a barrier stands at least this far over the highest standable top of the court before it */
  margin: 8.2,
  /** a stair's or ramp's risers (the motor's step) and its least width */
  riser: 0.3,
  tread: 0.36,
  stairWidth: 2.5,
} as const;

/** Does the palace's gate `name` stand in the level already: its number, its groups, and its bar in the same opening (seen from above: the
 *  valley's lift moves it straight up; several of its gates share their groups)? Another gate under its number is an error: taken
 *  for the palace's own, it would leave this opening without a bar and nobody would hear of it. */
export function gateStands(level: Level, name: string, id: number, groups: readonly number[], bar: Box3): boolean {
  const q = (level.barredGates ?? []).find((g) => g.id === id);
  if (!q) return false;
  const here = q.bar.some((b) => b.min.x < bar.max.x && b.max.x > bar.min.x && b.min.z < bar.max.z && b.max.z > bar.min.z);
  if (here && q.groups.join() === groups.join()) return true;
  const at = q.bar[0]?.min;
  throw new Error(`barred gate ${id}: the palace's ${name} needs this number, but the ${q.look ?? 'portcullis'} gate of groups ${q.groups.join(', ')}${at ? ` at (${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)})` : ''} already has it`);
}

export class PalaceBuilder {
  readonly ph: PhysicsWorld;
  private next: number;
  readonly added: Solid[] = [];
  constructor(readonly level: Level) {
    this.ph = new PhysicsWorld(level);
    this.next = Math.max(0, ...level.solids.map((s) => s.id)) + 1;
  }
  private record(id: number, added: boolean, kind: 'solid' | 'decor' = 'solid', removed = false): void {
    const s = STRETCH_OF.get(this.level);
    if (s) (s.replaced ??= []).push({ kind, id, by: PALACE_BY, ...(added ? { added: true } : {}), ...(removed ? { removed: true } : {}) });
  }
  /** a barrier's footprint clear (the accepted mechanism, as the shell's walls do): every rock within `rocks` m of it and every
   *  tree (its trunk and the decor standing on it) within `trees` m go; their ids are left unused */
  clearAround(x0: number, z0: number, x1: number, z1: number, rocks = 3.5, trees = 1.5): void {
    const L = this.level;
    const d = (s: { box: Box3 }) => Math.hypot(Math.max(x0 - s.box.max.x, s.box.min.x - x1, 0), Math.max(z0 - s.box.max.z, s.box.min.z - z1, 0));
    for (let i = L.solids.length - 1; i >= 0; i--) {
      const s = L.solids[i];
      if (this.added.includes(s)) continue;
      const gone = (s.tag === 'rock' && d(s) < rocks) || (s.tag === 'trunk' && d(s) < trees);
      if (!gone) continue;
      L.solids.splice(i, 1);
      this.record(s.id, false, 'solid', true);
      if (s.tag === 'trunk') {
        const cx = (s.box.min.x + s.box.max.x) / 2, cz = (s.box.min.z + s.box.max.z) / 2;
        for (let j = L.decor.length - 1; j >= 0; j--) if (Math.hypot(L.decor[j].pos.x - cx, L.decor[j].pos.z - cz) < 0.05) { this.record(L.decor[j].id, false, 'decor', true); L.decor.splice(j, 1); }
      }
    }
  }
  /** the lowest ground under a footprint (every 0.25 m) */
  low(x0: number, z0: number, x1: number, z1: number): number {
    let m = Infinity;
    const nx = Math.max(1, Math.ceil((x1 - x0) / 0.25)), nz = Math.max(1, Math.ceil((z1 - z0) / 0.25));
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) m = Math.min(m, this.ph.terrainHeight(x0 + ((x1 - x0) * i) / nx, z0 + ((z1 - z0) * j) / nz));
    return m;
  }
  /** a new solid (fresh id) */
  solid(box: Box3, material: Solid['material'], tag: string, extra: Partial<Solid> = {}): Solid {
    const s: Solid = { id: this.next++, box, material, tag, ...extra };
    this.level.solids.push(s);
    this.added.push(s);
    this.record(s.id, true);
    return s;
  }
  /** `n` numbers used up without a solid, where solids stood that are gone for good: every later one keeps its number, and with it its look (the renderer draws by it) */
  reserve(n: number): void {
    this.next += n;
  }
  /** a BUILT solid given the slide-off flag IN PLACE (its id kept), listed in `replaced` */
  flag(s: Solid): Solid {
    s.slideTop = true;
    this.record(s.id, false);
    return s;
  }
  /** a new decor record (fresh id) */
  addDecor(d: Omit<Decor, 'id'>): Decor {
    const r: Decor = { ...d, id: Math.max(0, ...this.level.decor.map((q) => q.id)) + 1 };
    this.level.decor.push(r);
    this.record(r.id, true, 'decor');
    return r;
  }
  /** remove every decor record matching `pred` (ids left unused) */
  removeDecor(pred: (d: Decor) => boolean): number[] {
    const gone: number[] = [];
    for (let j = this.level.decor.length - 1; j >= 0; j--) if (pred(this.level.decor[j])) { gone.push(this.level.decor[j].id); this.record(this.level.decor[j].id, false, 'decor', true); this.level.decor.splice(j, 1); }
    return gone;
  }
  /** a block standing from 0.6 m under the lowest ground of its footprint to `top` */
  block(x0: number, z0: number, x1: number, z1: number, top: number, material: Solid['material'], tag: string): Solid {
    if (tag === 'court-wall' || tag === 'gatehouse') this.clearAround(x0, z0, x1, z1);
    return this.solid(box3(x0, this.low(x0, z0, x1, z1) - 0.6, z0, x1, top, z1), material, tag);
  }
  /** a slab hanging between two heights (a lintel, a roof) */
  slab(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, material: Solid['material'], tag: string): Solid {
    return this.solid(box3(x0, y0, z0, x1, y1, z1), material, tag);
  }
  /** every `rock` whose centre stands in the rect and whose top is more than `over` m above the floor `floor` goes (ids unused) */
  clearRocks(x0: number, z0: number, x1: number, z1: number, floor: number, over: number): number[] {
    const gone: number[] = [];
    for (let i = this.level.solids.length - 1; i >= 0; i--) {
      const q = this.level.solids[i];
      if (q.tag !== 'rock') continue;
      const cx = (q.box.min.x + q.box.max.x) / 2, cz = (q.box.min.z + q.box.max.z) / 2;
      if (cx < x0 || cx > x1 || cz < z0 || cz > z1 || q.box.max.y <= floor + over) continue;
      this.level.solids.splice(i, 1);
      gone.push(q.id);
      this.record(q.id, false, 'solid', true);
    }
    return gone;
  }
  /** take a built piece away (its id left unused) */
  remove(s: Solid): void {
    const i = this.level.solids.indexOf(s);
    if (i < 0) throw new Error(`solid ${s.id} is not in the level`);
    this.level.solids.splice(i, 1);
    this.record(s.id, false, 'solid', true);
  }
  /** change a built piece IN PLACE (its id, tag and material kept) */
  reshape(s: Solid, box: Box3): void {
    s.box = box;
    this.record(s.id, false);
  }
  /** a straight flight of steps from the ground at its foot up to `top`, rising toward `dir` across [a0, a1] (along) and
   *  [w0, w1] (across): one box per step, each from 0.6 m under the ground to its tread; risers ≤ LADDER.riser */
  stair(dir: '+x' | '-x' | '+z' | '-z', a0: number, a1: number, w0: number, w1: number, top: number, tag: string, footAt?: number): Solid[] {
    const alongX = dir === '+x' || dir === '-x';
    const up = dir === '+x' || dir === '+z';
    const foot = footAt !== undefined ? footAt : alongX ? this.low(up ? a0 : a1 - 0.4, w0, up ? a0 + 0.4 : a1, w1) : this.low(w0, up ? a0 : a1 - 0.4, w1, up ? a0 + 0.4 : a1);
    const n = Math.max(1, Math.ceil((top - foot) / LADDER.riser));
    const run = (a1 - a0) / n;
    const out: Solid[] = [];
    for (let k = 0; k < n; k++) {
      const y = foot + ((top - foot) * (k + 1)) / n;
      const s0 = up ? a0 + run * k : a1 - run * (k + 1), s1 = up ? a0 + run * (k + 1) : a1 - run * k;
      // each step runs to the flight's high end (no undercut: one solid mass under the treads)
      const [b0, b1] = up ? [s0, a1] : [a0, s1];
      // (a step whose tread would stand under the ground at its own run is left out: the ground is that step)
      const [t0, t1] = up ? [s0, s1] : [s0, s1];
      const gHere = alongX ? this.ph.terrainHeight((t0 + t1) / 2, (w0 + w1) / 2) : this.ph.terrainHeight((w0 + w1) / 2, (t0 + t1) / 2);
      if (y < Math.max(gHere, footAt ?? -Infinity) + 0.05) continue;
      const box = alongX ? box3(b0, this.low(b0, w0, b1, w1) - 0.6, w0, b1, y, w1) : box3(w0, this.low(w0, b0, w1, b1) - 0.6, b0, w1, y, b1);
      out.push(this.solid(box, 'stone', tag));
    }
    return out;
  }
  /** a broken parapet along one edge of a deck: merlons `len` long with `gap` between, `thick` deep, 1.2 m over the deck,
   *  skipping any span listed in `skip` (stair heads, doors) */
  merlons(alongX: boolean, a0: number, a1: number, w0: number, w1: number, deck: number, skip: [number, number][] = [], len = 2.5, gap = 1.5, high: number = LADDER.parapet): Solid[] {
    const out: Solid[] = [];
    for (let a = a0; a + 0.5 <= a1; a += len + gap) {
      const e = Math.min(a + len, a1);
      if (skip.some(([s0, s1]) => e > s0 - 1e-6 && a < s1 + 1e-6)) continue;
      out.push(this.slab(alongX ? a : w0, deck, alongX ? w0 : a, alongX ? e : w1, deck + high, alongX ? w1 : e, 'stone', 'merlon'));
    }
    return out;
  }
}
