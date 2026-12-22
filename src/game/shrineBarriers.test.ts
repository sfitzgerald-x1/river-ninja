// The level rule for resume shrines on small worlds: far sides near a shrine, and activation zones that reach to one.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../core/contract';
import { box3, type Box3 } from '../core/math';
import { terrainFromFn } from '../core/terrain';
import { farPatches, shrineBarrierProblems, shrineZoneProblems } from './shrineBarriers';

const stone = (id: number, box: Box3, tag = 'wall'): Solid => ({ id, box, material: 'stone', tag });
/** Flat ground 80 m wide with one shrine at the origin. */
const world = (solids: Solid[] = [], zones?: Box3[], gate?: Box3): Level =>
  ({
    terrain: terrainFromFn(-40, -40, 1, 81, 81, () => 0),
    solids, zones: [], rivers: [], decor: [], bounds: box3(-40, -10, -40, 40, 60, 40),
    spawns: { player: { x: 0, y: 0, z: 0 }, playerYaw: 0, enemies: [] },
    checkpoints: [{ id: 1, pos: { x: 0, y: 0, z: 0 }, shrine: true, name: 'Test shrine', ...(zones ? { activateZones: zones } : {}) }],
    forts: gate ? [{ id: 1, gate }] : [],
  }) as unknown as Level;
/** a wall across the whole ground, from x0 to x1 */
const across = (x0: number, x1: number, tag?: string) => stone(1, box3(x0, -1, -40, x1, 5, 40), tag);

describe('no shrine within 5 m of the far side of a barrier', () => {
  it('a thin wall whose far side is a sliver inside the 5 m: the patch is measured whole, its nearest place to 5 cm', () => {
    const p = farPatches(world([across(4.43, 4.45)])); // (Sol: he fits beyond it from 4.80 on)
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ kind: 'wall', by: 'wall', counts: null });
    expect(p[0].dist).toBeGreaterThan(4.79);
    expect(p[0].dist).toBeLessThan(4.86);
    expect(p[0].area).toBeGreaterThan(100);
    // between the grid's cells too: only the last 5 cm are inside the radius; then none
    expect(farPatches(world([across(4.55, 4.57)]))).toHaveLength(1);
    expect(farPatches(world([across(4.7, 4.72)]))).toEqual([]);
  });

  it('the foot of a terrace is one, though a long staircase near by leads up to it (the palace\u2019s Forecourt shrine)', () => {
    // the shrine on a terrace 4.8 m up; its foot 2 m away; the stair starts 9 m off and comes up at the terrace's far corner
    const steps = Array.from({ length: 12 }, (_, i) => stone(10 + i, box3(1.6 + i * 0.6, -1, 10, 2.2 + i * 0.6, 4.8 - 0.4 * i, 12), 'stair'));
    const L = world([stone(1, box3(-12, -1, -12, 1.6, 4.8, 12), 'terrace'), ...steps]);
    L.checkpoints[0].pos.y = 4.8;
    const p = farPatches(L);
    expect(p).toHaveLength(1);
    expect(p[0].dy).toBeCloseTo(-4.8, 1);
    expect(p[0].dist).toBeLessThan(2.1);
    // the same stair right beside the shrine is a local way
    const near = steps.map((q) => ({ ...q, box: { min: { ...q.box.min, z: -2 }, max: { ...q.box.max, z: 2 } } }));
    const M = world([stone(1, box3(-12, -1, -12, 1.6, 4.8, 12), 'terrace'), ...near]);
    M.checkpoints[0].pos.y = 4.8;
    expect(farPatches(M)).toEqual([]);
  });

  it('a cliff: its foot under the shrine is the far side; its top over the shrine is not (he drops to it)', () => {
    // a bank 6 m high and 2 m wide (72°) across the whole ground, from x 3 to 5
    const cliff = (rise: number): Level => ({ ...world(), terrain: terrainFromFn(-40, -40, 0.5, 161, 161, (x) => rise * Math.max(0, Math.min(1, (x - 3) / 2))) }) as Level;
    // (the shrine 1.4 m nearer to the edge's foot or top than 5 m)
    const at = (L: Level): Level => ({ ...L, checkpoints: [{ ...L.checkpoints[0], pos: { x: 0.8, y: 0, z: 0 } }] });
    expect(farPatches(at(cliff(-6))).map((p) => [p.kind, Math.round(p.dy)])).toEqual([['cliff', -6]]);
    expect(farPatches(at(cliff(6)))).toEqual([]);
    // a high ledge set back 1.6 m behind a wall's top he can't stand on: he drops over it (the palace, west of the Forecourt)
    const ledge = [stone(1, box3(4.6, -1, -40, 40, 11, 40), 'court-wall'), { ...stone(2, box3(3.4, -1, -40, 4.6, 3, 40), 'temple-wall'), slideTop: true }];
    expect(farPatches(world(ledge))).toEqual([]);
  });

  it('open ground, a post, a boulder\u2019s top and a wall with a way round it are no barrier', () => {
    expect(shrineBarrierProblems(world())).toEqual([]);
    expect(shrineBarrierProblems(world([stone(1, box3(3.2, -1, -0.4, 4, 3, 0.4))]))).toEqual([]);
    expect(shrineBarrierProblems(world([stone(1, box3(3, -1, -6, 3.4, 5, 6))]))).toEqual([]);
  });

  it('a shut gate in a wall is one', () => {
    const wall = [stone(1, box3(3, -1, -40, 3.4, 5, -2)), stone(2, box3(3, -1, 2, 3.4, 5, 40))];
    expect(farPatches(world(wall))).toEqual([]);
    expect(farPatches(world(wall, undefined, box3(3, -1, -2, 3.4, 5, 2))).map((p) => p.kind)).toEqual(['gate']);
  });
});

describe('activation zones lie on the shrine\u2019s side of every barrier', () => {
  const zone = box3(12, -1, -2, 16, 3, 2);
  it('on open ground, and behind a wall with a way round, a far zone is fine', () => {
    expect(shrineZoneProblems(world([], [zone]))).toEqual([]);
    expect(shrineZoneProblems(world([stone(1, box3(8, -1, -5, 8.4, 5, 5))], [zone]))).toEqual([]);
  });
  it('wholly behind a wall, behind a shut gate, or a sliver of it past a wall: each is reported', () => {
    expect(shrineZoneProblems(world([across(8, 8.4)], [zone]))).toEqual([expect.stringMatching(/activation zone 0 arms it from the far side of a wall/)]);
    const wall = [stone(1, box3(8, -1, -40, 8.4, 5, -2)), stone(2, box3(8, -1, 2, 8.4, 5, 40))];
    expect(shrineZoneProblems(world(wall, [zone], box3(8, -1, -2, 8.4, 5, 2)))).toEqual([expect.stringMatching(/far side of a gate/)]);
    // he fits beyond the wall from x 15.77 on: 23 cm of the zone, and then none of it
    expect(shrineZoneProblems(world([across(15.4, 15.42)], [zone]))).toHaveLength(1);
    expect(shrineZoneProblems(world([across(15.7, 15.72)], [zone]))).toEqual([]);
  });
  it('the second zone is checked as well as the first; a zone nobody can stand in is reported', () => {
    expect(shrineZoneProblems(world([across(8, 8.4)], [box3(-3, -1, -1, -1, 3, 1), zone]))).toEqual([expect.stringMatching(/activation zone 1 arms/)]);
    expect(shrineZoneProblems(world([], [box3(12, 5, -2, 16, 8, 2)]))).toEqual([expect.stringMatching(/zone 0 holds no place to stand/)]);
  });
  it('the level rule reports them', () => {
    expect(shrineBarrierProblems(world([across(8, 8.4)], [zone]))).toHaveLength(1);
  });
});
