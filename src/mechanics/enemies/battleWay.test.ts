// A sorcerer may wait high up in one place and fight over another (EnemySpawn.fightAt). He flies there in a straight line and never leaves his battle's
// ground: where that line does, he would hang at the edge for good. The level check refuses such a level.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { at, bladeSpawn, flatLevel } from '../archer/testkit';
import { battleProblems } from '../shared/battle';

const G = 78;
const said = (ground: ReturnType<typeof box3>[], from: [number, number], to?: [number, number], cls: 'sorcerer' | 'blade' = 'sorcerer') => {
  const level: Level = { ...flatLevel(), battles: [{ groupId: G, gap: 0.4, ground }] };
  level.spawns.enemies = [bladeSpawn(7801, at(from[0], 4, from[1]), 0, { groupId: G, class: cls, ...(to ? { fightAt: at(to[0], 0, to[1]) } : {}) })];
  return battleProblems(level).filter((p) => p.includes('7801') && p.includes('ground'));
};

it('a sorcerer whose straight way from his post to where he fights leaves the ground is refused, by name and place', () => {
  const [left, right] = [box3(-4, 0, -6, 0.55, 0, 6), box3(3, 0, -6, 14, 0, 6)];
  // a gap between two pieces of the ground; one a finger wide; round the corner of an L
  expect(said([left, right], [0, 0], [8, 0])).toEqual([expect.stringMatching(/78: 7801 would leave its ground at .*0\.[56].*, on the straight way/)]);
  expect(said([left, box3(0.56, 0, -6, 14, 0, 6)], [0, 0], [8, 0])).toHaveLength(1);
  expect(said([box3(0, 0, 0, 20, 0, 4), box3(0, 0, 0, 4, 0, 20)], [18, 2], [2, 18])).toHaveLength(1);
  // where he fights lies outside; his post does (that one is refused already, once)
  expect(said([left], [0, 0], [8, 0])).toHaveLength(1);
  expect(said([right], [0, 0], [8, 0])).toEqual([expect.stringContaining('the post of 7801 is outside its ground')]);
});
it('one whose way lies on it is not, over a seam between two pieces neither; nor one who fights where he waits, nor another class', () => {
  const whole = box3(-4, 0, -6, 14, 0, 6);
  expect(said([whole], [0, 0], [8, 0])).toEqual([]);
  expect(said([box3(-4, 0, -6, 3, 0, 6), box3(3, 0, -6, 14, 0, 6)], [0, 0], [8, 0])).toEqual([]);
  expect(said([box3(5, 0, -6, 14, 0, 6), box3(-4, 0, -6, 6, 0, 6)], [0, 1], [8, -3])).toEqual([]);
  expect(said([whole], [0, 0])).toEqual([]);
  expect(said([whole], [0, 0], [0, 0])).toEqual([]);
  expect(said([box3(-4, 0, -6, 0.55, 0, 6), box3(3, 0, -6, 14, 0, 6)], [0, 0], [8, 0], 'blade')).toEqual([]);
});

describe("a battle's ground and a shrine", () => {
  // GUARDS shared/battle.ts groundProblems(): a shrine that names its own quiet (shared/shrineQuiet.ts) keeps every member's attacks out of it
  const ground = box3(-10, 0, 0, 10, 0, 20);
  const problems = (quiet?: ReturnType<typeof box3>[], shrine = true) =>
    battleProblems({ ...flatLevel(), battles: [{ groupId: G, gap: 0.4, ground: [ground] }], checkpoints: [{ id: 5, pos: at(2, 0, 23), shrine, name: 'terrace', ...(quiet ? { quiet } : {}) }] } as Level);
  it('outside its boxes it passes, however near, and touching them; reaching into one it is refused, whatever its height', () => {
    expect(problems([box3(-6, 13, 20.01, 11, 16, 28.5)])).toEqual([]);
    expect(problems([box3(-6, 13, 20, 11, 16, 28.5)])).toEqual([]);
    expect(problems([box3(-6, 13, 19.9, 11, 16, 28.5)])).toEqual([expect.stringContaining('reaches into the quiet of shrine 5')]);
    expect(problems([box3(-6, 13, 24, 11, 16, 28.5), box3(0, 0, 5, 1, 2, 6)])).toHaveLength(1);
  });
  it('a shrine without boxes says nothing about it, nor does a checkpoint that is no shrine', () => {
    expect(problems()).toEqual([]);
    expect(problems([box3(-6, 13, 10, 11, 16, 28.5)], false)).toEqual([]);
  });
});

describe('two pieces of a ground that do not quite meet', () => {
  // GUARDS shared/battle.ts seamIn(): a step may jump over a few millimetres, and nobody who only asks where he stands ever sees them (Sol f73a3334; narrower than a body: the Mechanics Lead 73810bed)
  const seams = (...ground: ReturnType<typeof box3>[]) => battleProblems({ ...flatLevel(), battles: [{ groupId: G, gap: 0.4, ground }] }).filter((p) => p.includes('mm apart'));
  const left = box3(-10, 0, 0, 0, 0, 20);
  it.each([5, 40, 400, 900])('%s mm: refused, side by side, one behind the other, and corner to corner', (mm) => {
    const d = mm / 1000;
    expect(seams(left, box3(d, 0, 0, 10, 0, 20))).toEqual([expect.stringContaining(`${mm} mm apart`)]);
    expect(seams(left, box3(-10, 0, 20 + d, 0, 0, 30))).toHaveLength(1);
    expect(seams(left, box3(d, 0, 20 + d, 10, 0, 30))).toHaveLength(1);
    expect(seams(left, box3(d, 0, 0, 10, 0, 20), box3(-1, 0, 0, 1, 0, 12)), 'closed over 12 of its 20 m only').toHaveLength(1);
  });
  it('two that face each other along a mere line, joined round the back: the 0.4 m between them are refused', () => {
    // GUARDS seamIn(): a span of no width is looked at all the same (Sol on d3c301a1; (0, 2.2) lies outside)
    const four = [box3(-3, 0, 0, 0, 0, 2), box3(0, 0, 2.4, 3, 0, 4.4), box3(-3, 0, 2, -1.5, 0, 4.4), box3(-3, 0, 4.4, 3, 0, 5)];
    expect(seams(...four)).toEqual([expect.stringContaining('400 mm apart')]);
    expect(seams(...four, box3(-0.5, 0, 1.5, 0.5, 0, 3)), 'closed').toEqual([]);
  });
  it('not refused: they meet, they overlap, or a third piece lies over the whole seam', () => {
    expect(seams(left, box3(0, 0, 0, 10, 0, 20))).toEqual([]);
    expect(seams(left, box3(-1, 0, 5, 10, 0, 20))).toEqual([]);
    expect(seams(left, box3(0.02, 0, 0, 10, 0, 20), box3(-1, 0, 0, 1, 0, 20))).toEqual([]);
  });
  const pieces = (...ground: ReturnType<typeof box3>[]) => battleProblems({ ...flatLevel(), battles: [{ groupId: G, gap: 0.4, ground }] }).filter((p) => p.includes('mm apart') || p.includes('not one piece'));
  it('a hole of 2 m inside one joined ground: not refused', () => {
    // GUARDS SEAM, and apart(): through other boxes is joined too
    expect(pieces(box3(-10, 0, 0, -1, 0, 20), box3(1, 0, 0, 10, 0, 20), box3(-10, 0, 0, 10, 0, 9), box3(-10, 0, 11, 10, 0, 20))).toEqual([]);
  });
  it('two parts 2 m apart with nothing between them, or touching at a corner alone: refused, not one piece', () => {
    // GUARDS shared/battle.ts apart() (the Mechanics Lead 73810bed)
    expect(pieces(left, box3(2, 0, 0, 10, 0, 20))).toEqual([expect.stringContaining('not one piece')]);
    expect(pieces(left, box3(-10, 0, 20, 0, 0, 24), box3(2, 0, 0, 10, 0, 20), box3(2, 0, 20, 10, 0, 24)), 'two joined halves').toHaveLength(1);
    expect(pieces(left, box3(0, 0, 20, 10, 0, 30))).toEqual([expect.stringContaining('not one piece')]);
  });
});
