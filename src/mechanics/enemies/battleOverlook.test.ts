// WHO COULD ATTACK INTO A BATTLE FROM OUTSIDE (shared/battleOverlook.ts, the Mechanics Lead 859f8e5e, 727ea890, 875948b6): the level check refuses a battle onto whose
// ground an enemy without a battle part can see from wherever he may stand, and names those whom nothing holds.
import { describe, expect, it, onTestFinished } from 'vitest';
import type { EnemySpawn, Level, NinjaClass, Solid } from '../../core/contract';
import { box3, type Vec3 } from '../../core/math';
import { ARCHER_AI } from '../archer/archer';
import { at, bladeSpawn, flatLevel, solid } from '../archer/testkit';
import { BANDIT_AI } from '../bandit/bandit';
import { BERSERKER_AI } from '../berserker/tuning';
import { PHANTOM_AI } from '../phantom/phantom';
import { battleProblems, battleWarnings } from '../shared/battle';
import { FOLLOWS, OUTSIDERS, QUIET_PLACES, WATCH_POST } from '../shared/battleOverlook';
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
const refused = (l: Level) => battleProblems(l).filter((p) => p.includes('7901'));

it('the numbers are the classes\' own', () => {
  expect(OUTSIDERS.heavy).toEqual({ reach: HEAVY.visionRangeAlert, leash: HEAVY.guardLeash });
  expect(OUTSIDERS.phantom).toEqual({ reach: NINJA.visionRangeAlert, leash: PHANTOM_AI.leash });
  // (the sorcerer's 60 m draft: then it is SORCERER.reach; his coder, c01ba53a)
  expect(OUTSIDERS.sorcerer).toEqual({ reach: Math.max(NINJA.visionRangeAlert, SORCERER.castRange), leash: SORCERER.leash, up: SORCERER.height });
  expect(OUTSIDERS.archer).toEqual({ reach: ARCHER.visionRangeAlert });
  expect(WATCH_POST).toBe(ARCHER_AI.postRadius);
  expect(OUTSIDERS.berserker).toEqual({ reach: BERSERKER_AI.visionRangeAlert });
  for (const cls of ['bandit', 'lieutenant']) expect(OUTSIDERS[cls]).toEqual({ reach: BANDIT_AI.visionRangeAlert });
});

describe('refused: he sees a player on the ground', () => {
  it('from his post, within his reach; not beyond it, not through a wall, not a red, who keeps to the edge', () => {
    const watch = { watch: [at(0, 0, 0)] };
    expect(refused(level('archer', at(0, 0, -40), watch))).toHaveLength(1);
    expect(refused(level('archer', at(0, 0, -50), watch))).toEqual([]);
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

describe('where the player stands, and how much of him shows', () => {
  const watch = { watch: [at(0, 0, 0)] };
  /** The same battle 5 m over the earth, its member up there: on a court, stone down to the earth (as at the palace); or, with `rail`, on an open deck with a parapet along its south edge. */
  const deck = (archer: Vec3, rail: boolean) => {
    const l = level('archer', archer, watch, [solid(box3(-13, rail ? 4 : 0, -3, 13, 5, 23)), ...(rail ? [solid(box3(-13, 5, -3.5, 13, 8, -3))] : []), solid(box3(-2, 0, -22, 2, archer.y, -18))].filter((q) => q.box.max.y > q.box.min.y));
    l.spawns.enemies[0].pos = at(0, 5, 10);
    return l;
  };
  // GUARDS floors(): probed from the members' posts (the Lead ac91bbc8). From the terrain he would stand inside the stone, and nobody would see him
  it('on the floor its members stand on: a court an archer looks onto is refused', () => {
    expect(refused(deck(at(0, 7, -20), false)), 'a clear line to the court').toHaveLength(1);
  });
  it('not on the earth beneath it: a deck she only sees under is not', () => {
    expect(refused(deck(at(0, 0, -20), true)), 'only the earth under the deck in view').toEqual([]);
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
    expect(battleWarnings(far)).toEqual([expect.stringMatching(/7901 \(bandit\).*35 m.*no leash/)]);
    expect(battleWarnings(level('bandit', at(0, 0, -FOLLOWS - 5)))).toEqual([]);
    expect(battleWarnings(level('bandit', at(0, 0, -35), { guardBox: box3(-2, 0, -37, 2, 4, -33) }))).toEqual([]);
    expect(battleWarnings(level('archer', at(0, 0, -20), {}, WALL))).toHaveLength(1);
    expect(battleWarnings(level('archer', at(0, 0, -20), { watch: [at(0, 0, 0)] }, WALL))).toEqual([]);
    // (she sees 44 m, and moves a little when alarmed: named to 5 m beyond her reach)
    expect(battleWarnings(level('archer', at(0, 0, -47), {}, WALL))).toHaveLength(1);
    expect(battleWarnings(level('bandit', at(0, 0, -47), {}, WALL))).toEqual([]);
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
  it('refused, whatever quiet places the level declares, as long as no hunter reads them', () => {
    // GUARDS QUIET_PLACES.read. The change that teaches the hunters to keep out of them turns it on and this row round, with a row that one really does
    expect(QUIET_PLACES.read).toBe(false);
    expect(hunter('phantom', hunt([{ pos: at(0, 0, 10), radius: 15 }]))).toEqual([expect.stringMatching(/no hunter reads quiet places yet/)]);
  });
  it('once they do: refused unless its quiet places together cover the ground; the message names a spot outside', () => {
    QUIET_PLACES.read = true;
    onTestFinished(() => void (QUIET_PLACES.read = false));
    expect(hunter('phantom', hunt())).toHaveLength(1);
    expect(hunter('phantom', hunt([{ pos: at(0, 0, 10), radius: 15 }]))).toEqual([]);
    const halves = [{ pos: at(0, 0, 4), radius: 12 }, { pos: at(0, 0, 16), radius: 12 }];
    expect(hunter('phantom', hunt(halves))).toEqual([]);
    expect(hunter('phantom', hunt(halves.slice(0, 1)))).toEqual([expect.stringMatching(/at \(.*in none of that hunt's quiet places/)]);
    expect(hunter('blade', hunt()), 'its hunters keep to the edge').toEqual([]);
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
