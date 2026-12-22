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
import { jz } from '../stretch';
import * as apply from './apply';
import type { LegStructures } from './types';

/** [first id, one past the last] */
export type Range = readonly [number, number];
type Pieces = Pick<Level, 'solids' | 'decor' | 'zones'>;
export interface LateOwn { solids: Range; decor: Range; zones: Range; /** the copies, in the order they were built */ planted: Pieces; /** the build's own record: its squads and checks (its boxes are the level's) */ structure: LegStructures }

const PLANTED = new WeakMap<LegStructures, Pieces>();
{
  const real = apply.applyLeg;
  vi.spyOn(apply, 'applyLeg').mockImplementation((level, s, ids) => {
    const before = new Set(level.zones.map((q) => q.id));
    const done = real(level, s, ids);
    const { solids, decor } = s.applied!;
    PLANTED.set(s, structuredClone({ solids: level.solids.filter((q) => within(q, solids)), decor: level.decor.filter((q) => within(q, decor)), zones: level.zones.filter((q) => !before.has(q.id)) }));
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
  const z = planted.zones.map((q) => q.id);
  const zones: Range = z.length ? [Math.min(...z), Math.max(...z) + 1] : [0, 0];
  expect(zones[1] - zones[0], 'its zones: their ids in one run').toBe(own[0].zones.length);
  if (zoneTag !== undefined) expect(on.zones.filter((q) => q.tag === zoneTag).map((q) => q.id).sort((p, q) => p - q), `the zones tagged ${zoneTag}: exactly those planted`).toEqual(z);
  return { solids: own[0].applied!.solids, decor: own[0].applied!.decor, zones, planted, structure: own[0] };
}

/** a list without the planting's own pieces, those built after them moved back by its count: what the build without it must equal */
export function without<Q extends { id: number }>(list: readonly Q[], r: Range): Q[] {
  expect(new Set(list.map((q) => q.id)).size, 'an id used twice').toBe(list.length);
  return list.filter((q) => !within(q, r)).map((q) => (q.id >= r[1] ? { ...q, id: q.id - (r[1] - r[0]) } : q));
}

/** every solid, plant and zone of the planting that is missing, or not where and as it was planted (the stretch's own move allowed for) */
export function lateFaults(on: Level, own: LateOwn): string[] {
  const out: string[] = [];
  const off = (a: number, b: number) => Math.abs(a - b) > 0.002;
  const at = <Q extends { id: number }>(list: readonly Q[]) => new Map(list.map((q) => [q.id, q]));
  type Box = Level['solids'][number]['box'];
  // (the stretch moves a solid whole, by its centre's block, and a zone by each of its ends)
  const box = (a: Box, b: Box, z: (v: number) => number) => off(a.min.x, b.min.x) || off(a.max.x, b.max.x) || off(a.min.y, b.min.y) || off(a.max.y, b.max.y) || off(a.min.z, z(b.min.z)) || off(a.max.z, z(b.max.z));
  const whole = (b: Box) => { const c = (b.min.z + b.max.z) / 2; const d = jz(c, on) - c; return (v: number) => v + d; };
  const solids = at(on.solids);
  for (const p of own.planted.solids) {
    const q = solids.get(p.id);
    if (!q) out.push(`solid ${p.id} (${p.tag}) is gone`);
    else if (box(q.box, p.box, whole(p.box)) || q.tag !== p.tag || q.shape !== p.shape || q.climbable !== p.climbable || q.slideTop !== p.slideTop) out.push(`solid ${q.id} (${p.tag}) is not as planted`);
  }
  const decor = at(on.decor);
  for (const p of own.planted.decor) {
    const q = decor.get(p.id);
    if (!q) out.push(`${p.kind} ${p.id} is gone`);
    else if (q.kind !== p.kind || q.scale !== p.scale || off(q.pos.x, p.pos.x) || off(q.pos.y, p.pos.y) || off(q.pos.z, jz(p.pos.z, on))) out.push(`${p.kind} ${q.id} is not as planted`);
  }
  const zones = at(on.zones);
  for (const p of own.planted.zones) {
    const q = zones.get(p.id);
    if (!q) out.push(`zone ${p.id} is gone`);
    else if (box(q.box, p.box, (v) => jz(v, on)) || q.kind !== p.kind || q.dense !== p.dense) out.push(`zone ${q.id} is not as planted`);
  }
  return out;
}

/** the proof that `lateFaults` sees it: one of the planting's solids deleted, moved 0.1 m, or made 0.1 m lower is named, each time */
export function expectCaught(on: Level, own: LateOwn): void {
  expect(lateFaults(on, own), 'as built').toEqual([]);
  const id = own.solids[0] + Math.floor((own.solids[1] - own.solids[0]) / 2);
  const name = `solid ${id} `;
  const having = (f: (q: Level['solids'][number]) => Level['solids'][number][]) => lateFaults({ ...on, solids: on.solids.flatMap((q) => (q.id === id ? f(q) : [q])) }, own).join();
  expect(having(() => []), 'deleted').toContain(`${name}`);
  expect(having((q) => [{ ...q, box: { min: { ...q.box.min, x: q.box.min.x + 0.1 }, max: { ...q.box.max, x: q.box.max.x + 0.1 } } }]), 'moved').toContain(name);
  expect(having((q) => [{ ...q, box: { min: q.box.min, max: { ...q.box.max, y: q.box.max.y - 0.1 } } }]), 'lower').toContain(name);
  // (the same changes made IN PLACE, on the level's own box, and undone)
  const b = on.solids.find((q) => q.id === id)!.box;
  const inPlace = (what: string, end: 'min' | 'max', axis: 'x' | 'y' | 'z', by: number) => {
    const was = b[end][axis];
    b[end][axis] = was + by;
    try { expect(lateFaults(on, own).join(), what).toContain(name); } finally { b[end][axis] = was; }
  };
  inPlace('lower, in place', 'max', 'y', -0.1);
  inPlace('wider, in place', 'min', 'x', -0.1);
  inPlace('longer, in place', 'max', 'z', 0.1);
  expect(lateFaults(on, own), 'as built again').toEqual([]);
}
