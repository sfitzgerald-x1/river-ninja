import { buildJourney } from '../../world/ascent/journey';
// WHO COULD ATTACK INTO A BATTLE FROM OUTSIDE (shared/battleOverlook.ts, the Mechanics Lead 859f8e5e, 727ea890, 875948b6): the level check refuses a battle onto whose
// ground an enemy without a battle part can see from wherever he may stand, and names those whom nothing holds.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, Level, NinjaClass, Solid } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { ARCHER_AI } from '../archer/archer';
import { at, bladeSpawn, flatLevel, solid } from '../archer/testkit';
import { BANDIT_AI } from '../bandit/bandit';
import { BERSERKER_AI } from '../berserker/tuning';
import { PHANTOM_AI } from '../phantom/phantom';
import { battleProblems, battleWarnings } from '../shared/battle';
import { FOLLOWS, OUTSIDERS, overlooking, QUIET_PLACES, WATCH_POST } from '../shared/battleOverlook';
import { ARCHER, HEAVY, NINJA } from '../shared/tuning';
import { SORCERER } from '../sorcerer/spells';

const G = 78, GROUND = box3(-10, 0, 0, 10, 0, 20);
/** The ground is x -10 … 10, z 0 … 20, one red on it; `e` stands outside, south of it (z below 0). */
const level = (cls: NinjaClass, pos: Vec3, extra: Partial<EnemySpawn> = {}, solids: Solid[] = [], more: Partial<Level> = {}): Level => {
  const l: Level = { ...flatLevel(solids), battles: [{ groupId: G, gap: 0.4, ground: [GROUND] }], ...more };
  l.spawns.enemies = [bladeSpawn(7801, at(0, 0, 10), 0, { groupId: G }), bladeSpawn(7901, pos, 0, { groupId: 79, class: cls, ...extra })];
  return l;
};
const WALL = [solid(box3(-60, 0, -3, 60, 8, -2))];
/** What the level check itself says of him. */
const problems = (l: Level) => battleProblems(l).filter((p) => p.includes('7901'));
/** Does he see a player on the ground? Asked with only the reds keeping to an edge, whichever classes have learnt their part by now (BATTLE_READY grows: the sorcerer with #671). */
const refused = (l: Level) => overlooking(l, l.battles![0].groupId, l.battles![0].ground!, (e) => e.class ?? 'blade', (cls) => cls === 'blade').filter((o) => o.how === 'sees' && o.spawn.id === 7901);
/** The same of one whom nothing holds: how far off he is posted. (No class is left that has neither a leash nor its part in battles: the level check itself names none any more.) */
const free = (l: Level) => overlooking(l, l.battles![0].groupId, l.battles![0].ground!, (e) => e.class ?? 'blade', (cls) => cls === 'blade').filter((o) => o.how === 'free' && o.spawn.id === 7901).map((o) => o.far);

it('the numbers are the classes\' own', () => {
  expect(OUTSIDERS.heavy).toEqual({ reach: HEAVY.visionRangeAlert, leash: HEAVY.guardLeash, eye: HEAVY.height - 0.15 });
  expect(OUTSIDERS.phantom).toEqual({ reach: NINJA.visionRangeAlert, leash: PHANTOM_AI.leash });
  // (the sorcerer's 60 m draft: then it is SORCERER.reach; his coder, c01ba53a)
  expect(OUTSIDERS.sorcerer).toEqual({ reach: Math.max(NINJA.visionRangeAlert, SORCERER.castRange), leash: SORCERER.leash, up: SORCERER.height });
  expect(OUTSIDERS.archer).toEqual({ reach: ARCHER.visionRangeAlert });
  expect(WATCH_POST).toBe(ARCHER_AI.postRadius);
  expect(OUTSIDERS.berserker).toEqual({ reach: BERSERKER_AI.visionRangeAlert, eye: BERSERKER_AI.eyeHeight });
  for (const cls of ['bandit', 'lieutenant']) expect(OUTSIDERS[cls]).toEqual({ reach: BANDIT_AI.visionRangeAlert });
  expect(BANDIT_AI.eyeHeight, 'no `eye` in the table: a red\'s').toBe(NINJA.eyeHeight);
});

describe('refused: he sees a player on the ground', () => {
  it('the level check says so by name, of a class without a part in battles only', () => {
    // GUARDS battleProblems(): the lines of `outsiders`, and BATTLE_READY asked there
    expect(problems(level('heavy', at(0, 0, -20)))).toHaveLength(1);
    for (const cls of ['blade', 'sorcerer', 'archer', 'bandit', 'lieutenant'] as const) expect(problems(level(cls, at(0, 0, -15))), cls).toEqual([]);
  });
  it('from his post, within his reach; not beyond it, not through a wall, not a red, who keeps to the edge', () => {
    const watch = { watch: [at(0, 0, 0)] };
    expect(refused(level('archer', at(0, 0, -40), watch))).toHaveLength(1);
    expect(refused(level('archer', at(0, 0, -50), watch))).toEqual([]);
    // (GUARDS BETWEEN: 44.1 m off with 44 m of sight, it errs toward refusing)
    expect(refused(level('archer', at(0, 0, -44.1 - WATCH_POST), watch))).toHaveLength(1);
    expect(refused(level('archer', at(0, 0, -20), watch, WALL))).toEqual([]);
    expect(refused(level('bandit', at(0, 0, -20)))).toHaveLength(1);
    expect(refused(level('blade', at(0, 0, -5)))).toEqual([]);
  });
  it('from where his leash lets him go; a guard box holds him nearer', () => {
    // (22 m of sight: from his post at 30 m he sees nothing of it, 14 m nearer he does)
    expect(refused(level('heavy', at(0, 0, -30)))).toHaveLength(1);
    expect(refused(level('heavy', at(0, 0, -40)))).toEqual([]);
    expect(refused(level('heavy', at(0, 0, -30), { guardBox: box3(-2, 0, -32, 2, 4, -28) }))).toEqual([]);
    expect(refused(level('phantom', at(0, 0, -50)))).toHaveLength(1);
    expect(refused(level('sorcerer', at(0, 0, -44)))).toHaveLength(1);
    expect(refused(level('sorcerer', at(0, 0, -50)))).toEqual([]);
  });
  it('from his patrol, his own ground, his ambush\'s court, and from where a sorcerer fights', () => {
    expect(refused(level('bandit', at(0, 0, -60), { patrol: [at(0, 0, -60), at(0, 0, -15)] }))).toHaveLength(1);
    expect(refused(level('heavy', at(0, 0, -60), { ground: [box3(-3, 0, -62, 3, 4, -15)] }))).toHaveLength(1);
    expect(refused(level('phantom', at(0, 0, -60), { ambush: { at: at(0, 0, -60), radius: 4, leash: box3(-3, 0, -62, 3, 4, -15) } }))).toHaveLength(1);
    expect(refused(level('sorcerer', at(0, 0, -90), { fightAt: at(0, 0, -30) }))).toHaveLength(1);
  });
});

describe('nothing is missed by the spacing (Sol on a971bea5; the Lead ad9d617f)', () => {
  it('a guard box: the one corner beside the battle, farthest from his post', () => {
    // GUARDS spread(): all four corners of a box, not two opposite ones
    expect(refused(level('bandit', at(70, 0, -60), { guardBox: box3(10.5, 0, -60, 70, 4, -0.5) }))).toHaveLength(1);
  });
  it('a guard box narrower than the step: its middle, in front of a passage', () => {
    // GUARDS across(): from its corners he only sees the passage's walls (0.76 m wide, 13.5 m long)
    const walls = [solid(box3(-60, 0, -16.5, -0.38, 8, -3)), solid(box3(0.38, 0, -16.5, 60, 8, -3))];
    expect(refused(level('bandit', at(1, 0, -17), { guardBox: box3(-1, 0, -17, 1, 4, -16.9) }, walls))).toHaveLength(1);
  });
  it('the rim of his leash, between two far places on it', () => {
    // GUARDS stands(): the rim at the step. With 32 points they lie 5.9 m apart on a phantom's 30 m; here he sees only from 3 m beside its nearest point, through a gap, with a wall behind him
    const walls = [solid(box3(-60, 0, -12.1, 60, 8, -10.5)), solid(box3(-60, 0, -9.8, 2.6, 8, -8.3)), solid(box3(3.36, 0, -9.8, 60, 8, -8.3))];
    expect(refused(level('phantom', at(0, 0, -40), {}, walls))).toHaveLength(1);
  });
  it('his own floor under a canopy, not only the canopy\'s top', () => {
    // GUARDS stands(): every floor on which his body has room (Sol on d3c301a1). The screen hides him at his post, the fascia whoever stands on top
    const screen = solid(box3(-3, 0, -14, 3, 1.9, -13)), canopy = solid(box3(-60, 1.9, -17, 60, 2, -7)), fascia = solid(box3(-60, 1.9, -7.1, 60, 12, -6.9));
    expect(refused(level('bandit', at(0, 0, -16), { guardBox: box3(-4, 0, -16, 4, 4, -8) }, [screen, canopy, fascia]))).toHaveLength(1);
  });
  it('a white 54.1 m off, 30 m of leash and 24 m of sight: the hand\'s breadth counts there too', () => {
    // GUARDS overlooking(): BETWEEN in the sorting out before the lines are looked along
    expect(refused(level('phantom', at(0, 0, -54.1)))).toHaveLength(1);
    expect(refused(level('phantom', at(0, 0, -55)))).toEqual([]);
  });
  it('an archer who watches from a far anchor, 2.5 m nearer than it', () => {
    // GUARDS spread(): WATCH_POST
    expect(refused(level('archer', at(0, 0, -75), { watch: [at(0, 0, 0)], patrol: [at(0, 0, -45.5)] }))).toHaveLength(1);
  });
  it('a low deck over the ground: he is seen under it, though not on it', () => {
    // GUARDS floors(): both standing surfaces. The curtain over the deck's edge hides who stands on top
    const roof = [solid(box3(-13, 1.8, -1, 13, 1.9, 21)), solid(box3(-60, 1.8, -3, 60, 12, -2))];
    expect(refused(level('bandit', at(0, 0, -15), {}, roof))).toHaveLength(1);
  });
  it('a deck so low that he can only crouch under it: seen there all the same; one with no room at all is no floor', () => {
    // GUARDS floors(): CROUCH_HEIGHT, not his standing height
    const roof = (y: number) => [solid(box3(-13, y, -1, 13, y + 0.1, 21)), solid(box3(-60, y, -3, 60, 12, -2))];
    expect(refused(level('bandit', at(0, 0, -15), {}, roof(1.2)))).toHaveLength(1);
    expect(refused(level('bandit', at(0, 0, -15), {}, roof(0.9)))).toEqual([]);
  });
  it('a berserker looks over a wall a bandit does not', () => {
    // GUARDS OUTSIDERS.eye
    const wall = [solid(box3(-60, 0, -3, 60, 1.59, -2))];
    expect(refused(level('berserker', at(0, 0, -15), {}, wall))).toHaveLength(1);
    expect(refused(level('bandit', at(0, 0, -15), {}, wall))).toEqual([]);
  });
});

describe('where the player stands, and how much of him shows', () => {
  const watch = { watch: [at(0, 0, 0)] };
  /** The same battle 5 m over the earth, its member up there: on a court, stone down to the earth (as at the palace), or on an open deck; `rail`: a parapet along its south edge. */
  const deck = (archer: Vec3, open: boolean, rail: boolean) => {
    const l = level('archer', archer, watch, [solid(box3(-13, open ? 4 : 0, -3, 13, 5, 23)), ...(rail ? [solid(box3(-13, 5, -3.5, 13, 8, -3))] : []), solid(box3(-2, 0, -22, 2, archer.y, -18))].filter((q) => q.box.max.y > q.box.min.y));
    l.spawns.enemies[0].pos = at(0, 5, 10);
    return l;
  };
  // GUARDS floors(): every surface in the column (the Lead ac91bbc8, 460ea053). From the terrain alone he would stand inside the stone, and nobody would see him
  it('on a court of stone an archer looks onto: refused', () => {
    expect(refused(deck(at(0, 7, -20), false, false))).toHaveLength(1);
  });
  it('inside the stone under a court he does not stand: not refused', () => {
    expect(refused(deck(at(0, 0, -20), false, true)), 'only the stone in view').toEqual([]);
  });
  it('on the earth 5 m under the open deck his enemies stand on: refused, though the deck is hidden from her', () => {
    expect(refused(deck(at(0, 0, -20), true, true))).toHaveLength(1);
  });
  it('on a landing 2.5 m over the floor his enemies stand on: refused, though the floor is hidden from her', () => {
    const wall = solid(box3(-60, 0, -3, 60, 2.4, -2)), landing = solid(box3(-4, 0, 12, 4, 2.5, 16));
    expect(refused(level('archer', at(0, 0, -20), watch, [wall, landing]))).toHaveLength(1);
    expect(refused(level('archer', at(0, 0, -20), watch, [wall])), 'the control: the floor alone').toEqual([]);
  });
  it('on a landing 1.3 m wide, between two of the places tried: refused all the same', () => {
    // GUARDS floors(): the middle of every solid's top (Sol on d3c301a1; the Lead b9e26154)
    const wall = solid(box3(-60, 0, -3, 60, 2.4, -2)), perch = solid(box3(0.35, 0, 12.35, 1.65, 2.5, 13.65));
    expect(refused(level('archer', at(0, 0, -20), watch, [wall, perch]))).toHaveLength(1);
  });
  it('his head over a low wall is enough', () => {
    // GUARDS HIM: canSee's three points, not his middle alone
    expect(refused(level('archer', at(0, 0, -20), watch, [solid(box3(-60, 0, -3, 60, 1.3, -2))]))).toHaveLength(1);
  });
});

describe('named, not refused: nothing holds him', () => {
  it('posted within 40 m, though he sees nothing of it from there; farther off, or held, he is not named', () => {
    const far = level('bandit', at(0, 0, -35));
    expect(refused(far)).toEqual([]);
    expect(free(far)).toEqual([35]);
    expect(free(level('bandit', at(0, 0, -FOLLOWS - 5)))).toEqual([]);
    expect(free(level('bandit', at(0, 0, -35), { guardBox: box3(-2, 0, -37, 2, 4, -33) }))).toEqual([]);
    expect(free(level('bandit', at(0, 0, -20), {}, WALL))).toHaveLength(1);
    expect(free(level('bandit', at(0, 0, -47), {}, WALL))).toEqual([]);
    // (archer and bandit are in BATTLE_READY and keep to the edge, so nobody is ever warned about them)
    expect(battleWarnings(far)).toEqual([]);
    expect(battleWarnings(level('bandit', at(0, 0, -20), {}, WALL))).toEqual([]);
    expect(battleWarnings(level('archer', at(0, 0, -20), {}, WALL))).toEqual([]);
    expect(battleWarnings(level('archer', at(0, 0, -47), {}, WALL))).toEqual([]);
  });
  it('a boss whose post has a clear line to the ground: his fight would put the battle to sleep; never refused', () => {
    const boss = (z: number, solids: Solid[] = []) => {
      const l = level('blade', at(0, 0, -70), {}, solids);
      l.spawns.enemies.push({ id: 7950, kind: 'shogun', boss: 'shogun', pos: at(0, 0, z), yaw: 0, groupId: 90 });
      return l;
    };
    expect(battleWarnings(boss(-20))).toEqual([expect.stringMatching(/7950 \(shogun\).*put this battle to sleep/)]);
    expect(battleWarnings(boss(-20, WALL))).toEqual([]);
    expect(battleWarnings(boss(-30))).toEqual([]);
    expect(battleProblems(boss(-20)).filter((q) => q.includes('7950'))).toEqual([]);
  });
});

describe('a battle on a hunt\'s ground', () => {
  const hunt = (quiet?: { pos: Vec3; radius: number }[]) => ({ hunts: [{ id: 5, bounds: [{ x: -40, z: -40 }, { x: 40, z: -40 }, { x: 40, z: 40 }, { x: -40, z: 40 }], trails: [], ...(quiet ? { quiet } : {}) }] }) as Partial<Level>;
  const hunter = (cls: NinjaClass, more: Partial<Level>) => battleProblems(level(cls, at(0, 0, -38), { ambush: { at: at(0, 0, -38), radius: 3, hunt: 5 } }, [], more)).filter((p) => p.includes('hunt 5'));
  it('hunters read quiet places on main: a battle covered by them passes, while one without them is refused', () => {
    // GUARDS QUIET_PLACES.read (phantom/huntController.ts + huntquiet.test.ts read Hunt.quiet on main)
    expect(QUIET_PLACES.read).toBe(true);
    expect(hunter('phantom', hunt([{ pos: at(0, 0, 10), radius: 15 }]))).toEqual([]);
    expect(hunter('phantom', hunt())).toEqual([expect.stringMatching(/in none of that hunt's quiet places/)]);
  });
  it.each([['along it', [{ x: -30, z: 5.4 }, { x: 30, z: 5.4 }, { x: 30, z: 5.7 }, { x: -30, z: 5.7 }]], ['across it', [{ x: 3.4, z: -30 }, { x: 3.7, z: -30 }, { x: 3.7, z: 30 }, { x: 3.4, z: 30 }]], ['a corner of it', [{ x: 9.8, z: 19.8 }, { x: 30, z: 19.8 }, { x: 30, z: 40 }, { x: 9.8, z: 40 }]]] as const)('a strip of a hunt 0.3 m wide, %s, is found', (_n, bounds) => {
    // GUARDS bareSpot(): the shapes themselves, no grid
    expect(hunter('phantom', { hunts: [{ id: 5, bounds: [...bounds], trails: [] }] } as Partial<Level>)).toHaveLength(1);
  });
  it('a hunt that only touches the ground along its edge does not count', () => {
    expect(hunter('phantom', { hunts: [{ id: 5, bounds: [{ x: -30, z: -30 }, { x: 30, z: -30 }, { x: 30, z: 0 }, { x: -30, z: 0 }], trails: [] }] } as Partial<Level>)).toEqual([]);
  });
  it('once they read them: a gap of 0.3 m between two quiet places is found', () => {
    const R = 1000, two = (gap: number) => hunt([{ pos: at(0, 0, 9 - R), radius: R }, { pos: at(0, 0, 9 + gap + R), radius: R }]);
    expect(hunter('phantom', two(0.3))).toHaveLength(1);
    expect(hunter('phantom', two(-0.3)), 'they overlap').toEqual([]);
  });
  describe('once they read them: circles that only just touch', () => {
    // GUARDS bareSpot(): the middles of the edges' pieces, not round their corners (Sol on d3c301a1)
    const triangle = [{ x: 0, z: 5 }, { x: 2, z: 5 }, { x: 1, z: 5 + Math.sqrt(3) }];
    const three = (radius: number) => ({ hunts: [{ id: 5, bounds: triangle, trails: [], quiet: triangle.map((q) => ({ pos: at(q.x, 0, q.z), radius })) }] }) as Partial<Level>;
    it('three of 1 m round the corners of a triangle of 2 m: the hole between them is found, and its spot lies in it', () => {
      expect(hunter('phantom', three(1))).toEqual([expect.stringMatching(/at \((0\.[5-9]|1\.[0-5]), 5\.[0-9]\)/)]);
      expect(hunter('phantom', three(1.15)), 'the hole 5 mm round').toHaveLength(1);
    });
    it('the same three meeting in the middle: covered, and it passes', () => {
      expect(hunter('phantom', three(2 / Math.sqrt(3) + 1e-6))).toEqual([]);
      expect(hunter('phantom', three(1.2))).toEqual([]);
    });
    it('one circle through the four corners of the ground: covered; a hand\'s breadth smaller: a corner is bare', () => {
      const round = (radius: number) => hunt([{ pos: at(0, 0, 10), radius }]);
      expect(hunter('phantom', round(10 * Math.SQRT2 + 1e-6))).toEqual([]);
      expect(hunter('phantom', round(10 * Math.SQRT2 - 0.1))).toHaveLength(1);
    });
    it('two that touch each other on the way across the ground, a third over the place where they do: covered', () => {
      const R = 1000, z = 10, far = [{ pos: at(0, 0, z - R), radius: R }, { pos: at(0, 0, z + R), radius: R }];
      expect(hunter('phantom', hunt(far)), 'they touch in one point, and gape beside it').toHaveLength(1);
      expect(hunter('phantom', hunt([...far, { pos: at(0, 0, z), radius: 10.5 }]))).toEqual([]);
    });
  });
  it('once they do: refused unless its quiet places together cover the ground; the message names a spot outside', () => {
    expect(hunter('phantom', hunt())).toHaveLength(1);
    expect(hunter('phantom', hunt([{ pos: at(0, 0, 10), radius: 15 }]))).toEqual([]);
    const halves = [{ pos: at(0, 0, 4), radius: 12 }, { pos: at(0, 0, 16), radius: 12 }];
    expect(hunter('phantom', hunt(halves))).toEqual([]);
    expect(hunter('phantom', hunt(halves.slice(0, 1)))).toEqual([expect.stringMatching(/at \(.*in none of that hunt's quiet places/)]);
    expect(hunter('blade', hunt()), 'a hunter keeps to no edge whatever its class').toHaveLength(1);
    // (the first well: its ground lies on two hunts whose hunters are not in the level yet)
    const none = (more: Partial<Level>) => battleProblems(level('blade', at(0, 0, -38), {}, [], more)).filter((p) => p.includes('hunt 5'));
    expect(none(hunt()), 'no hunters yet').toHaveLength(1);
    expect(none(hunt([{ pos: at(0, 0, 10), radius: 15 }]))).toEqual([]);
    expect(none({ hunts: [{ ...hunt().hunts![0], bounds: [{ x: 30, z: 30 }, { x: 60, z: 30 }, { x: 60, z: 60 }] }] }), 'a hunt elsewhere').toEqual([]);
  });
});

it('a level without battles: nothing to say', () => {
  const l = level('bandit', at(0, 0, -5));
  delete l.battles;
  expect(battleProblems(l)).toEqual([]);
  expect(battleWarnings(l)).toEqual([]);
});

it('a long-bow archer (ARCHER.longBow.ids) is checked at 64 m while ordinary archers stay at 44 m; seed 1 journey battleProblems unchanged', () => {
  const long = level('archer', at(0, 0, -58), { watch: [at(0, 0, 0)] });
  long.spawns.enemies.find((e) => e.class === 'archer')!.id = ARCHER.longBow.ids[0];
  const ord = level('archer', at(0, 0, -58), { watch: [at(0, 0, 0)] });
  const sees = (l: Level) => overlooking(l, G, [GROUND], (e) => e.class ?? 'blade', (cls) => cls === 'blade').filter((o) => o.how === 'sees');
  expect(sees(long)).toHaveLength(1);
  expect(sees(ord)).toEqual([]);
  expect(battleProblems(buildJourney(1))).toEqual([]);
});
