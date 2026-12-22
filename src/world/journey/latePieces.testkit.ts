// A LATE PLANTING's OWN PIECES on a built journey (TEST CODE). A wood built late was the last thing on the level once, and its test took
// "everything after what was there" to be its own; then the next wood was built after it (the gates' wood, #499; the camp woods, #502).
// So: a planting's pieces are the ids it was GIVEN (`LegStructures.applied`), whatever is built after it. For every wood, maze or
// village that is planted late:
//
//   const own = lateOwn(on, (s) => s.checks.farBank !== undefined, 'far-bank');   // which structure, and its zones' tag
//   const trunks = on.solids.filter((q) => within(q, own.solids));
//   expect(without(on.solids, own.solids)).toEqual(off.solids);                   // it only adds: the rest is the build without it
//   expect(lateFaults(on, own)).toEqual([]);                                      // and each of its pieces stands as it was planted
import type { Level } from '../../core/contract';
import { expect } from 'vitest';
import { JOURNEY_PARTS } from '../ascent/journey';
import { jz } from '../stretch';
import type { LegStructures } from './types';

/** [first id, one past the last] */
export type Range = readonly [number, number];
export interface LateOwn { solids: Range; decor: Range; zones: Range; planted: LegStructures }
export const within = (q: { id: number }, [from, to]: Range): boolean => q.id >= from && q.id < to;

/** the planting `is` picks out of the build's records; `zoneTag` marks its zones, which no other planting may carry */
export function lateOwn(on: Level, is: (s: LegStructures) => boolean, zoneTag: string): LateOwn {
  const own = JOURNEY_PARTS.get(on)!.legs.flatMap((l) => l.late ?? []).map((a) => a.structures).filter(is);
  expect(own.length, "the build's record of the planting").toBe(1);
  const z = on.zones.filter((q) => q.tag === zoneTag).map((q) => q.id);
  const zones: Range = z.length ? [Math.min(...z), Math.max(...z) + 1] : [0, 0];
  expect([z.length, zones[1] - zones[0]], `the zones tagged ${zoneTag}: as many as were planted, their ids in one run`).toEqual([own[0].zones.length, own[0].zones.length]);
  return { solids: own[0].applied!.solids, decor: own[0].applied!.decor, zones, planted: own[0] };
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
  const box = (a: Level['solids'][number]['box'], b: Level['solids'][number]['box']) => off(a.min.x, b.min.x) || off(a.max.x, b.max.x) || off(a.min.y, b.min.y) || off(a.max.y, b.max.y) || off(a.min.z, jz(b.min.z, on)) || off(a.max.z, jz(b.max.z, on));
  const solids = at(on.solids);
  own.planted.solids.forEach((p, i) => {
    const q = solids.get(own.solids[0] + i);
    if (!q) out.push(`solid ${own.solids[0] + i} (${p.tag}) is gone`);
    else if (box(q.box, p.box) || q.tag !== p.tag || q.shape !== p.shape || q.climbable !== p.climbable || q.slideTop !== p.slideTop) out.push(`solid ${q.id} (${p.tag}) is not as planted`);
  });
  const decor = at(on.decor);
  own.planted.decor.forEach((p, i) => {
    const q = decor.get(own.decor[0] + i);
    if (!q) out.push(`${p.kind} ${own.decor[0] + i} is gone`);
    else if (q.kind !== p.kind || q.scale !== p.scale || off(q.pos.x, p.pos.x) || off(q.pos.y, p.pos.y) || off(q.pos.z, jz(p.pos.z, on))) out.push(`${p.kind} ${q.id} is not as planted`);
  });
  const zones = at(on.zones);
  own.planted.zones.forEach((p, i) => {
    const q = zones.get(own.zones[0] + i);
    if (!q) out.push(`zone ${own.zones[0] + i} is gone`);
    else if (box(q.box, p.box) || q.kind !== p.kind || q.dense !== p.dense) out.push(`zone ${q.id} is not as planted`);
  });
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
}
