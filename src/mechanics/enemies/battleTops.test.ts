// A BATTLE SOMEWHERE IN THE LEVEL CHANGES NOTHING ON A TOP NOBODY MAY STAND ON, unless its edge really refuses a way off it (shared/kinematics.ts offTrunkTop,
// `EXIT_WAY.shut`; the Lead, 9ee0602c). The setup is the second reader's of the berserker's part: a trunk or a ward boxed in by walls all round, so that every way
// off is blocked. Without a battle he shoves against them; with any battle in the level, however far, he was put back at his post after 0.25 s.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, NinjaClass, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { arena, at, flatLevel, solid } from '../archer/testkit';
import { setBattleAsleep, setBattleWon } from '../shared/battle';
import { offTrunkTop } from '../shared/kinematics';

const STATES = ['none', 'an empty list', 'waiting', 'won', 'asleep'] as const;
type State = (typeof STATES)[number];
/** He is set on the boxed-in top, his post 10 m away; his way over 0.8 s, and the first step on which he is at his post (-1: never). */
function boxed(cls: NinjaClass, state: State, tag: 'trunk' | 'ward', slideTop = false) {
  const e: EnemySpawn = { id: 7801, kind: 'ninja', class: cls, groupId: 1, pos: at(10, 0, 0), yaw: 0 };
  const l = flatLevel([
    solid(box3(-0.7, 0, -0.7, 0.7, 3, 0.7), 'wood', { tag, slideTop } as Partial<Solid>),
    solid(box3(-1.55, 0, -1.55, 1.55, 6, -0.95)),
    solid(box3(-1.55, 0, 0.95, 1.55, 6, 1.55)),
    solid(box3(-1.55, 0, -0.95, -0.95, 6, 0.95)),
    solid(box3(0.95, 0, -0.95, 1.55, 6, 0.95)),
  ]);
  l.spawns = { ...l.spawns, enemies: [e] };
  if (state !== 'none') l.battles = state === 'an empty list' ? [] : [{ groupId: 2, gap: 0.4, ground: [box3(48, 0, 48, 58, 2, 58)] }];
  const w = arena([e], at(20, 0, 3), { level: l }), b = w.enemies[0], steps: string[] = [];
  if (state === 'won') setBattleWon(w.sim.physics, 2, true);
  if (state === 'asleep') setBattleAsleep(w.sim.physics, 2, true);
  Object.assign(b.pos, at(0, 3.2, 0));
  let post = -1;
  w.run(0.8, undefined, () => {
    steps.push(JSON.stringify(b.pos));
    if (post < 0 && b.pos.x > 8) post = steps.length;
  });
  return { steps, post };
}

describe('a boxed-in top in a level with a battle that refuses him nothing', () => {
  for (const cls of ['blade', 'wanderer', 'berserker'] as const) for (const tag of ['trunk', 'ward'] as const)
    it(`${cls}, ${tag}: step for step as without a battle; from a flagged one (slideTop) he goes home, as ever`, () => {
      const plain = boxed(cls, 'none', tag);
      expect(plain.post, 'without a battle he is not put back').toBe(-1);
      for (const state of STATES.slice(1)) {
        const r = boxed(cls, state, tag);
        expect([r.post, r.steps.findIndex((s, i) => s !== plain.steps[i])], `${state}: at his post, first step that differs`).toEqual([-1, -1]);
      }
      expect(boxed(cls, 'none', tag, true).post, 'the control').toBeGreaterThan(0);
    });
});

// Step by step (Sol's table on dfba454a): E every way refused by the edge, W walls alone all round, F a usable way off, . off every top
describe('the count of blocked steps', () => {
  const run = (tag: 'trunk' | 'ward', sequence: string): number[] => {
    const top = solid(box3(-0.275, 0, -0.275, 0.275, 1.8, 0.275), 'wood', { tag } as Partial<Solid>), wall = (x0: number, z0: number, x1: number, z1: number) => solid(box3(x0, 0, z0, x1, 5, z1));
    const open = new PhysicsWorld(flatLevel([top])), walls = new PhysicsWorld(flatLevel([top, wall(-1, 0.4, 1, 0.6), wall(-1, -0.6, 1, -0.4), wall(0.4, -1, 0.6, 1), wall(-0.6, -1, -0.4, 1)]));
    const home = at(8, 0, 0), sent: number[] = [];
    [...sequence].forEach((key, i) => {
      const body = { pos: at(0, 1.801, 0), vel: at(0, 0, 0), radius: 0.35, height: 1.7 }, on = key !== '.';
      const acted = offTrunkTop({ grounded: on, groundSolid: on ? top : null }, body, { physics: key === 'W' ? walls : open, time: (i + 1) * FIXED_DT }, { home, shut: () => key === 'E' });
      expect(acted, `${sequence}, step ${i + 1}`).toBe(on);
      if (body.pos.x > 6) sent.push(i + 1);
    });
    return sent;
  };
  const E = (n: number) => 'E'.repeat(n), W = (n: number) => 'W'.repeat(n), away = '.'.repeat(30);
  // GUARDS shared/kinematics.ts offTrunkTop(): `refused`, `st.blocked = 0`, `st.seen = t` on every step, and the 2.5 steps after which an episode is over
  const table: [string, string, number[]][] = [
    ['blocked without a break', E(32), [15]],
    ['one free step: anew', E(14) + 'F' + E(18), [30]],
    ['one step of walls alone: neither ends the count nor adds to it', E(14) + W(1) + E(18), [16]],
    ['two of them', E(14) + W(2) + E(18), [17]],
    ['half a second of them', E(14) + W(30) + E(18), [45]],
    ['off every top, then blocked again', E(15) + away + E(18), [15, 60]],
    ['off every top, then a free step first', E(15) + away + 'F' + E(18), [15, 61]],
    ['walls alone, the edge refuses nothing', W(60), []],
  ];
  for (const tag of ['trunk', 'ward'] as const) it.each(table)(`${tag}: %s`, (_name, sequence, sent) => expect(run(tag, sequence)).toEqual(sent));
});
