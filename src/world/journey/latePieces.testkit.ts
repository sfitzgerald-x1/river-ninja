// A LATE PLANTING's OWN PIECES on a built journey (TEST CODE). A wood built late was the last thing on the level once, and its test took
// "everything after what was there" to be its own; then the next wood was built after it (the gates' wood, #499; the camp woods, #502).
// So: a planting's pieces are the ids it was GIVEN (`LegStructures.applied`), whatever is built after it. For every wood, maze or
// village that is planted late:
//
//   const own = lateOwn(on, (s) => s.checks.farBank !== undefined, 'far-bank');   // which structure, and its zones' tag
//   const trunks = on.solids.filter((q) => within(q, own.solids));
//   expect(without(on.solids, own.solids)).toEqual(off.solids);                   // it only adds: the rest is the build without it
//   expect(lateFaults(on, own)).toEqual([]);                                      // and each of its pieces stands as it was planted
//
// "As it was planted" is a COPY of its numbers, taken as `applyLeg` puts the pieces down (Sol's review of 820905364). The structure's own
// records won't do: their boxes ARE the level's (a change in place would alter both sides), and the stretch moves them with it (north of a
// cut its shift would count twice). So the copies stay in the coordinates from before the stretch, and `jz` is applied to them once.
import type { Level } from '../../core/contract';
import { expect, vi } from 'vitest';
import { JOURNEY_PARTS } from '../ascent/journey';
import { jz, jzBox } from '../stretch';
import * as apply from './apply';
import type { LegStructures } from './types';

/** [first id, one past the last] */
export type Range = readonly [number, number];
type Pieces = Pick<Level, 'solids' | 'decor' | 'zones'>;
export interface LateOwn { solids: Range; decor: Range; zones: Range; /** the copies, in the order they were built */ planted: Pieces; /** the build's own record: its squads and checks (its boxes are the level's) */ structure: LegStructures }

const PLANTED = new WeakMap<LegStructures, Pieces & { /** the first zone id it was handed */ zone: number }>();
{
  const real = apply.applyLeg;
  vi.spyOn(apply, 'applyLeg').mockImplementation((level, s, ids) => {
    const before = new Set(level.zones.map((q) => q.id));
    const done = real(level, s, ids);
    const { solids, decor } = s.applied!;
    PLANTED.set(s, structuredClone({ zone: ids.zone, solids: level.solids.filter((q) => within(q, solids)), decor: level.decor.filter((q) => within(q, decor)), zones: level.zones.filter((q) => !before.has(q.id)) }));
    return done;
  });
}
export const within = (q: { id: number }, [from, to]: Range): boolean => q.id >= from && q.id < to;

/** the planting `is` picks out of the build's records; `zoneTag` marks its zones, which no other planting may carry (absent: not checked) */
export function lateOwn(on: Level, is: (s: LegStructures) => boolean, zoneTag?: string): LateOwn {
  const own = JOURNEY_PARTS.get(on)!.legs.flatMap((l) => l.late ?? []).map((a) => a.structures).filter(is);
  expect(own.length, "the build's record of the planting").toBe(1);
  const planted = PLANTED.get(own[0]);
  if (!planted) throw new Error('the planting was built before latePieces.testkit.ts was imported: import it at the top of the test');
  // (the copies hold every id that was handed out: a planting nested in this one could replace a piece before they are taken)
  for (const [k, [a, b]] of [['solids', own[0].applied!.solids], ['decor', own[0].applied!.decor]] as const)
    expect(planted[k].map((q) => q.id).sort((p, q) => p - q), `its ${k}: every id it was given`).toEqual(Array.from({ length: b - a }, (_, i) => a + i));
  const z = planted.zones.map((q) => q.id);
  const zones: Range = z.length ? [Math.min(...z), Math.max(...z) + 1] : [0, 0];
  expect([...z].sort((p, q) => p - q), 'its zones: every id it was given').toEqual(own[0].zones.map((_, i) => planted.zone + i));
  if (zoneTag !== undefined) expect(on.zones.filter((q) => q.tag === zoneTag).map((q) => q.id).sort((p, q) => p - q), `the zones tagged ${zoneTag}: exactly those planted`).toEqual(z);
  return { solids: own[0].applied!.solids, decor: own[0].applied!.decor, zones, planted, structure: own[0] };
}

/** a list without the planting's own pieces, those built after them moved back by its count: what the build without it must equal */
export function without<Q extends { id: number }>(list: readonly Q[], r: Range): Q[] {
  expect(new Set(list.map((q) => q.id)).size, 'an id used twice').toBe(list.length);
  return list.filter((q) => !within(q, r)).map((q) => (q.id >= r[1] ? { ...q, id: q.id - (r[1] - r[0]) } : q));
}

/** every solid, plant and zone of the planting that is missing, or not where and as it was planted (the stretch's own move allowed for).
 *  NOT ALLOWED FOR: the new valley's lift (`northLift.ts`). For a planting north of z 658 (`NORTH_LIFT.z`) on the finished valley every piece would look changed */
export function lateFaults(on: Level, own: LateOwn): string[] {
  // (a spread copy of the level has no stretch record: north of a cut every piece would look moved, and any check would "catch" it)
  if (!JOURNEY_PARTS.has(on)) throw new Error('not the level that was built: a copy of it loses its build and stretch records');
  const out: string[] = [];
  const off = (a: number, b: number) => Math.abs(a - b) > 0.002;
  const at = <Q extends { id: number }>(list: readonly Q[]) => new Map(list.map((q) => [q.id, q]));
  type Box = Level['solids'][number]['box'];
  const box = (a: Box, b: Box) => (['x', 'y', 'z'] as const).some((k) => off(a.min[k], b.min[k]) || off(a.max[k], b.max[k]));
  // (where the stretch puts a box: a solid whole, by its centre's block; a zone by each end, by the stretch's own rule for an end that
  // lies exactly on a cut)
  const whole = (b: Box): Box => { const c = (b.min.z + b.max.z) / 2; const d = jz(c, on) - c; return { min: { ...b.min, z: b.min.z + d }, max: { ...b.max, z: b.max.z + d } }; };
  // (everything else a piece carries, whatever it is: material, tag, shape, what may be climbed or stood on, yaw, seed, scale …)
  const rest = (o: object) => JSON.stringify(Object.entries(o).filter(([k, v]) => k !== 'box' && k !== 'pos' && v !== undefined).sort(([p], [q]) => (p < q ? -1 : 1)));
  const solids = at(on.solids);
  for (const p of own.planted.solids) {
    const q = solids.get(p.id);
    if (!q) out.push(`solid ${p.id} (${p.tag}) is gone`);
    else if (box(q.box, whole(p.box)) || rest(q) !== rest(p)) out.push(`solid ${q.id} (${p.tag}) is not as planted`);
  }
  const decor = at(on.decor);
  for (const p of own.planted.decor) {
    const q = decor.get(p.id);
    if (!q) out.push(`${p.kind} ${p.id} is gone`);
    else if (rest(q) !== rest(p) || off(q.pos.x, p.pos.x) || off(q.pos.y, p.pos.y) || off(q.pos.z, jz(p.pos.z, on))) out.push(`${p.kind} ${q.id} is not as planted`);
  }
  const zones = at(on.zones);
  for (const p of own.planted.zones) {
    const q = zones.get(p.id);
    if (!q) out.push(`zone ${p.id} is gone`);
    else if (box(q.box, jzBox(p.box, on)) || rest(q) !== rest(p)) out.push(`zone ${q.id} is not as planted`);
  }
  return out;
}

/** the proof that `lateFaults` sees it: one of the planting's solids and one of its plants deleted, moved, resized or swapped for another
 *  sort, on the real level (undone after each), is named, and nothing else is */
export function expectCaught(on: Level, own: LateOwn): void {
  expect(lateFaults(on, own), 'as built').toEqual([]);
  const only = (what: string, name: string) => {
    const f = lateFaults(on, own);
    expect(f.length, `${what}: ${f.slice(0, 3).join('; ')}`).toBe(1);
    expect(f[0], what).toContain(name);
  };
  const swapped = <K extends 'solids' | 'decor'>(k: K, id: number, what: string, name: string, f: (q: Level[K][number]) => Level[K][number][]) => {
    const was = on[k];
    on[k] = (was as Level[K][number][]).flatMap((q) => (q.id === id ? f(q) : [q])) as Level[K];
    try { only(what, name); } finally { on[k] = was; }
  };
  const mid = ([a, b]: Range) => a + Math.floor((b - a) / 2);
  const id = mid(own.solids);
  const name = `solid ${id} `;
  const solid = (what: string, f: (q: Level['solids'][number]) => Level['solids'][number][]) => swapped('solids', id, what, name, f);
  // (the control: an exact copy in its place is no fault. Only so do the changed ones prove anything)
  {
    const was = on.solids;
    on.solids = was.map((q) => (q.id === id ? structuredClone(q) : q));
    try { expect(lateFaults(on, own), 'an exact copy').toEqual([]); } finally { on.solids = was; }
  }
  solid('deleted', () => []);
  solid('moved', (q) => [{ ...q, box: { min: { ...q.box.min, x: q.box.min.x + 0.1 }, max: { ...q.box.max, x: q.box.max.x + 0.1 } } }]);
  solid('lower', (q) => [{ ...q, box: { min: q.box.min, max: { ...q.box.max, y: q.box.max.y - 0.1 } } }]);
  solid('of another material', (q) => [{ ...q, material: q.material === 'stone' ? 'wood' : 'stone' }]);
  solid('of another tag', (q) => [{ ...q, tag: 'something-else' }]);
  // (changes made IN PLACE, on the level's own box)
  const b = on.solids.find((q) => q.id === id)!.box;
  const inPlace = (what: string, end: 'min' | 'max', axis: 'x' | 'y' | 'z', by: number) => {
    const was = b[end][axis];
    b[end][axis] = was + by;
    try { only(what, name); } finally { b[end][axis] = was; }
  };
  inPlace('lower, in place', 'max', 'y', -0.1);
  inPlace('wider, in place', 'min', 'x', -0.1);
  inPlace('longer, in place', 'max', 'z', 0.1);
  if (own.decor[1] > own.decor[0]) {
    const d = mid(own.decor);
    const plant = (what: string, f: (q: Level['decor'][number]) => Level['decor'][number][]) => swapped('decor', d, what, ` ${d} `, f);
    plant('a plant deleted', () => []);
    plant('a plant moved', (q) => [{ ...q, pos: { ...q.pos, z: q.pos.z + 0.1 } }]);
    plant('a plant turned', (q) => [{ ...q, yaw: (q.yaw ?? 0) + 0.5 }]);
    plant('a plant resized', (q) => [{ ...q, scale: (q.scale ?? 1) * 1.1 }]);
  }
  expect(lateFaults(on, own), 'as built again').toEqual([]);
}
