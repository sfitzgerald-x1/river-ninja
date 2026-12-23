// LEVEL SEAMS (`levelSeams.testkit.ts`) on small levels made here: every "not found" stands beside the same shape found.
import { describe, expect, it } from 'vitest';
import type { Level, Solid } from '../core/contract';
import { box3 } from '../core/math';
import { terrainFromFn } from '../core/terrain';
import { GROUND, levelSeams } from './levelSeams.testkit';

const level = (...solids: Solid[]): Level =>
  ({ name: 'seams', terrain: terrainFromFn(-40, -40, 1, 81, 81, () => 0), solids, zones: [], rivers: [], decor: [], forts: [], checkpoints: [],
    spawns: { player: { x: 0, y: 0, z: 0 }, playerYaw: 0, enemies: [] }, bounds: box3(-40, -10, -40, 40, 40, 40) }) as unknown as Level;

/** a shedding top: 1.4 m across, 4 m long, 3 m over the ground, its east edge at x + 1.4 */
const fill = (id = 1, x = 0, tag = 'gorge-fill'): Solid => ({ id, box: box3(x, 0, 0, x + 1.4, 3, 4), material: 'rock', tag, slideTop: true });
/** a top he can stand on, `gap` m east of it and `up` m higher */
const rock = (up = 0, gap = 0, id = 2, x = 0, tag = 'run-rock'): Solid => ({ id, box: box3(x + 1.4 + gap, 0, 0, x + 6, 3 + up, 4), material: 'rock', tag });

describe('level seams', () => {
  it('a walkable top level with a shedding one: found once, with both pieces, the place, the heights and the length', () => {
    const seams = levelSeams(level(fill(), rock()));
    expect(seams).toHaveLength(1);
    const [s] = seams;
    expect(s).toMatchObject({ kind: 'gorge-fill beside run-rock', a: { id: 1, tag: 'gorge-fill' }, b: { id: 2, tag: 'run-rock' }, aY: 3, bY: 3 });
    expect(s.at.x).toBeCloseTo(1.8, 6);
    expect(s.at.y).toBe(3);
    expect(s.at.z).toBeCloseTo(0.25, 6);
    expect(s.length).toBeCloseTo(4, 6);
  });
  it('a piece without a tag goes by its material', () => {
    const bare = rock();
    delete bare.tag;
    expect(levelSeams(level(fill(), bare)).map((s) => s.kind)).toEqual(['gorge-fill beside rock']);
  });
  it('0.35 m higher or lower (a step) is found; 0.6 m higher (a wall) and 1 m lower are not', () => {
    for (const up of [0.35, -0.35]) {
      const seams = levelSeams(level(fill(), rock(up)));
      expect(seams, `${up} m`).toHaveLength(1);
      expect(seams[0].bY - seams[0].aY).toBeCloseTo(up, 6);
    }
    for (const up of [0.6, -1]) expect(levelSeams(level(fill(), rock(up))), `${up} m`).toEqual([]);
  });
  it('across a gap of 0.3 or 0.55 m it is found; across one wider than his body (0.8 m) it is not', () => {
    for (const gap of [0.3, 0.55]) expect(levelSeams(level(fill(), rock(0, gap))), `${gap} m`).toHaveLength(1);
    expect(levelSeams(level(fill(), rock(0, 0.8)))).toEqual([]);
  });
  it('beside a top that sheds him too there is no seam; the same top without the flag has one', () => {
    expect(levelSeams(level(fill(), rock()))).toHaveLength(1);
    expect(levelSeams(level(fill(), { ...rock(), slideTop: true }))).toEqual([]);
  });
  it('without room for him over it there is no seam; under a higher roof there is', () => {
    const roof = (y: number): Solid => ({ id: 3, box: box3(-3, y, -3, 9, y + 1, 7), material: 'roof', tag: 'roof' });
    expect(levelSeams(level(fill(), rock(), roof(5)))).toHaveLength(1);
    expect(levelSeams(level(fill(), rock(), roof(4)))).toEqual([]);
  });
  it('the ground against a shedding top 0.2 m over it: found on all four sides; against one 0.6 m over it: not', () => {
    const slab = (top: number): Solid => ({ id: 1, box: box3(0, -1, 0, 1.4, top, 4), material: 'stone', tag: 'coping', slideTop: true });
    const seams = levelSeams(level(slab(0.2)));
    expect(seams.map((s) => s.kind)).toEqual(Array(4).fill(`coping beside ${GROUND}`));
    for (const s of seams) expect(s).toMatchObject({ b: { id: null, tag: GROUND }, aY: 0.2, bY: 0 });
    const lengths = seams.map((s) => s.length).sort((a, b) => a - b);
    [1.4, 1.4, 4, 4].forEach((l, i) => expect(lengths[i]).toBeCloseTo(l, 6));
    expect(levelSeams(level(slab(0.6)))).toEqual([]);
  });
});

describe('level seams: the region and the accepted pairs', () => {
  /** two seams: gorge-fill (1) beside run-rock (2), and 20 m east of it coping (3) beside walk (4) */
  const two = () => level(fill(), rock(), fill(3, 20, 'coping'), rock(0, 0, 4, 20, 'walk'));
  const FILL = { a: 'gorge-fill', b: 'run-rock', why: 'test' };
  const COPING = { a: 'coping', b: 'walk', why: 'test' };
  const ids = (seams: { a: { id: number | null } }[]) => seams.map((s) => s.a.id);

  it('the region keeps what lies in it', () => {
    expect(ids(levelSeams(two()))).toEqual([1, 3]);
    expect(ids(levelSeams(two(), box3(-5, 0, -5, 10, 0, 10)))).toEqual([1]);
    expect(ids(levelSeams(two(), { min: { x: 15, z: -5 }, max: { x: 30, z: 10 } }))).toEqual([3]);
    expect(levelSeams(two(), { min: { x: -5, z: 20 }, max: { x: 30, z: 30 } })).toEqual([]);
  });
  it('a seam that reaches into the region is reported at its first place in it, with its whole length', () => {
    const seams = levelSeams(two(), { min: { x: -5, z: 3 }, max: { x: 10, z: 10 } });
    expect(ids(seams)).toEqual([1]);
    expect(seams[0].at.z).toBeCloseTo(3.25, 6);
    expect(seams[0].length).toBeCloseTo(4, 6);
  });
  it('an accepted pair is dropped, and only that one; with nothing accepted both stay', () => {
    const none = levelSeams(two(), undefined, []);
    expect(ids(none.seams)).toEqual([1, 3]);
    expect(none.unused).toEqual([]);
    const one = levelSeams(two(), undefined, [FILL]);
    expect(ids(one.seams)).toEqual([3]);
    expect(one.unused).toEqual([]);
    expect(levelSeams(two(), undefined, [FILL, COPING])).toEqual({ seams: [], unused: [] });
  });
  it('an entry that matches nothing comes back and drops nothing: a gone name, part of a name, the pair the wrong way round', () => {
    const dead = [{ a: 'gone', b: 'run-rock', why: 'test' }, { a: 'gorge', b: 'run-rock', why: 'test' }, { a: 'run-rock', b: 'gorge-fill', why: 'test' }];
    const r = levelSeams(two(), undefined, [dead[0], COPING, dead[1], dead[2]]);
    expect(ids(r.seams)).toEqual([1]);
    expect(r.unused).toEqual(dead);
  });
  it('a pair used only outside the region counts as unused there', () => {
    const r = levelSeams(two(), { min: { x: -5, z: -5 }, max: { x: 10, z: 10 } }, [FILL, COPING]);
    expect(r).toEqual({ seams: [], unused: [COPING] });
  });
});
