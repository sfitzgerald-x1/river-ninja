// A BATTLE SOMEWHERE IN THE LEVEL CHANGES NOTHING ON A TOP NOBODY MAY STAND ON, unless its edge really refuses a way off it (shared/kinematics.ts offTrunkTop,
// `EXIT_WAY.shut`; the Lead, 9ee0602c). The setup is the second reader's of the berserker's part: a trunk or a ward boxed in by walls all round, so that every way
// off is blocked. Without a battle he shoves against them; with any battle in the level, however far, he was put back at his post after 0.25 s.
import { describe, expect, it } from 'vitest';
import type { EnemySpawn, NinjaClass, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { arena, at, flatLevel, solid } from '../archer/testkit';
import { setBattleAsleep, setBattleWon } from '../shared/battle';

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
