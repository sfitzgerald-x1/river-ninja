// THE LEVEL CHECK BETWEEN HIGH WALLS (shared/battleOverlook.ts and battle.ts deepWater; the Mechanics Lead 484df082, for the garden before the Shogun's temple): a top that sheds everybody
// is no place to stand or to be seen on, and a zone that only gives back whoever lands behind a wall is no water beside a battle. Every battle already on the level answers as it did.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level, NinjaClass, Solid, Zone } from '../../core/contract';
import { box3, type Box3, type Vec3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { at, bladeSpawn, flatLevel, solid } from '../archer/testkit';
import { battleProblems, battleWarnings } from './battle';
import { overlooking } from './battleOverlook';

const G = 78, GROUND = box3(-10, 0, 0, 10, 0, 20);
const level = (cls: NinjaClass, pos: Vec3, extra: Partial<EnemySpawn> = {}, solids: Solid[] = [], zones: Zone[] = []): Level => {
  const l: Level = { ...flatLevel(solids), zones, battles: [{ groupId: G, gap: 0.4, ground: [GROUND] }] };
  l.spawns.enemies = [bladeSpawn(7801, at(0, 0, 10), 0, { groupId: G }), bladeSpawn(7901, pos, 0, { groupId: 79, class: cls, ...extra })];
  return l;
};
/** Does he see a player on the ground? Asked with only the reds keeping to an edge, whichever classes have learnt their part by now. */
const seen = (l: Level) => overlooking(l, G, [GROUND], (e) => e.class ?? 'blade', (cls) => cls === 'blade').filter((o) => o.how === 'sees');
const block = (box: Box3, sheds: boolean): Solid => ({ ...solid(box), ...(sheds ? { slideTop: true } : {}) });

describe('a top that sheds is no place', () => {
  /** his wall, 8 m high, 6 m from his post and inside his leash; the ground's own wall along its south edge, as high, its top over the ground's first metre */
  const walls = (his: boolean, hers: boolean) => [block(box3(-20, 0, -11, 20, 8, -10), his), block(box3(-20, 0, 0, 20, 8, 1), hers)];
  it('from coping to coping nobody looks; the same line between two plain tops is refused, and one plain top is not enough', () => {
    const heavy = (his: boolean, hers: boolean) => seen(level('heavy', at(0, 0, -17), {}, walls(his, hers)));
    expect(heavy(false, false), 'THE CONTROL: two plain tops').toHaveLength(1);
    expect(heavy(true, true)).toEqual([]);
    // (from a plain top of his own he looks down onto the floor behind her wall or not: what is asked is that her shedding top is no spot)
    expect(heavy(false, true).every((o) => o.z > 1), 'the spot he sees is not on the shedding top').toBe(true);
    // (between the walls he looks up at her plain top: from the floor, not from his shedding one)
    expect(heavy(true, false).every((o) => o.from.y < 1), 'he stands on no shedding top').toBe(true);
  });
  it('a wall\'s own top under its shedding coping is no floor either', () => {
    // (the temple's garden: a wall to 7.7 m, 0.3 m of coping on it. Its lower top has room for a body, but over the coping)
    const coped = (z: number, sheds: boolean) => [block(box3(-20, 0, z, 20, 7.7, z + 1), false), block(box3(-20, 7.7, z, 20, 8, z + 1), sheds)];
    const heavy = (sheds: boolean) => seen(level('heavy', at(0, 0, -17), {}, [...coped(-11, sheds), block(box3(-20, 0, -4, 20, 6, -3), false)]));
    expect(heavy(false), 'THE CONTROL: from a plain coping he looks over the second wall').toHaveLength(1);
    expect(heavy(false)[0].from.y).toBeGreaterThan(7);
    expect(heavy(true).every((o) => o.from.y < 7), JSON.stringify(heavy(true))).toBe(true);
  });
  it('his own post counts, whatever it is on', () => {
    const post = (sheds: boolean) => seen(level('archer', at(0, 6, -10), { watch: [at(0, 0, 10)] }, [block(box3(-3, 0, -13, 3, 6, -7), sheds)]));
    expect(post(false)).toHaveLength(1);
    expect(post(true)).toHaveLength(1);
    expect(post(true)[0].from.y).toBe(6);
  });
  it('the floor under it counts as ever: his, and the player\'s', () => {
    // (a shedding roof over a walkway he guards; and one over the whole ground)
    const roof = (box: Box3) => block(box, true);
    const his = seen(level('heavy', at(0, 0, -40), { guardBox: box3(-2, 0, -12, 2, 4, -8) }, [roof(box3(-3, 4, -13, 3, 4.5, -7))]));
    expect(his).toHaveLength(1);
    expect(his[0].from.y).toBe(0);
    expect(seen(level('heavy', at(0, 0, -8), { guardBox: box3(-1, 0, -9, 1, 4, -7) }, [roof(box3(-10, 4, 0, 10, 4.5, 20))]))).toHaveLength(1);
  });
  it('a sorcerer hovers over it all the same', () => {
    const tall = (sheds: boolean) => [block(box3(-30, 0, -14, 30, 8, -13), sheds), block(box3(-30, 0, -4, 30, 8, -3.5), false)];
    expect(seen(level('sorcerer', at(0, 0, -20), {}, tall(false)))).toHaveLength(1);
    expect(seen(level('sorcerer', at(0, 0, -20), {}, tall(true)))).toHaveLength(1);
  });
});

describe('a zone that only gives back', () => {
  const wet = (box: Box3, returnOnly: boolean) => battleProblems(level('blade', at(0, 0, -60), {}, [], [{ id: 9001, kind: 'deepWater', box, ...(returnOnly ? { returnOnly: true as const } : {}) }])).filter((m) => m.includes('water deeper'));
  it('behind the wall beside the ground it is not reported; real deep water in the same place is', () => {
    for (const box of [box3(-10, -5, 21, 10, 8, 30), box3(-10, -5, 20, 10, 8, 30), box3(-10, -5, 19.6, 10, 8, 30)]) {
      expect(wet(box, true), JSON.stringify(box.min)).toEqual([]);
      expect(wet(box, false), JSON.stringify(box.min)).toHaveLength(1);
    }
  });
  it('more than half a metre onto the ground it is reported: there it would take him out of the fight', () => {
    expect(wet(box3(-10, -5, 19.4, 10, 8, 30), true)).toHaveLength(1);
    expect(wet(box3(-2, -5, 8, 2, 8, 12), true)).toHaveLength(1);
  });
});

it('all battles are clean; stripping the marks adds only deep water beside yard 501 (seed 1)', () => {
  const L = buildJourney(1), before: Level = { ...L, solids: L.solids.map(({ slideTop: _, ...s }) => s), zones: L.zones.map(({ returnOnly: _, ...z }) => z) };
  const ids = L.battles!.map((b) => b.groupId);
  expect(ids).toContain(271);
  expect(L.solids.some((s) => s.slideTop) && L.zones.some((z) => z.returnOnly), 'the level has both marks').toBe(true);
  const problems = battleProblems(L), warnings = battleWarnings(L);
  console.log('BATTLES', ids.join(' '), '| problems', problems.length, '| warnings', warnings.length);
  expect(problems, `live battles ${ids}`).toEqual([]);
  expect(warnings, `live battles ${ids}`).toEqual([]);
  // Stripping returnOnly turns the hillside return beside the yard into simulated deep water.
  const yard = L.battles!.find((b) => b.yard);
  if (yard) expect(yard.groupId).toBe(501);
  expect(battleProblems(before)).toEqual(yard
    ? [...problems, expect.stringMatching(/^Battle 501: water deeper than 0\.9 m /)]
    : problems);
  expect(battleWarnings(before)).toEqual(warnings);
}, 3_600_000);
