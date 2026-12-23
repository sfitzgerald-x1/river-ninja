// THE MINI-BOSSES' EXITS CHANGE THREE CHECKPOINTS AND NOTHING ELSE: the finished journey as the game builds it, with their switch on and off,
// every field of the level, seeds 1-3 (Sol on #549). The stair-foot watch's tie to the King's fort is not under the switch: it is in both.
import { describe, expect, it } from 'vitest';
import type { Checkpoint, Level } from '../../core/contract';
import { buildJourney } from '../ascent/journey';
import { inShort, levelDiff } from '../featureOnly.testkit';
import { BOSS_EXITS, BOSS_EXITS_ON } from './bossExits';

const T = { timeout: 1_800_000 };
const make = (seed: number, on: boolean): Level => {
  const was = BOSS_EXITS_ON.on;
  BOSS_EXITS_ON.on = on;
  try {
    return buildJourney(seed);
  } finally {
    BOSS_EXITS_ON.on = was;
  }
};

describe('the exits: three checkpoints, nothing else', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: every other field is identical, ids and order too`, T, () => {
      const off = make(seed, false), on = make(seed, true);
      const d = levelDiff(off, on);
      console.log(`EXITS ONLY seed ${seed}: ${inShort(d).join(' | ') || 'no difference'}`);
      expect(inShort(d)).toEqual(['checkpoints +3 -0 ~0']);
      expect((d.checkpoints.added as Checkpoint[]).map((c) => [c.id, c.bossExit, c.name, c.pos.x, c.pos.z, c.yaw, Object.keys(c).sort().join(' ')])).toEqual(
        BOSS_EXITS.map((e) => [e.id, e.fort, e.name, e.at[0], e.at[1], e.yaw, 'bossExit id name pos yaw']),
      );
      for (const l of [off, on]) expect(l.spawns.enemies.filter((e) => e.groupId === 13).map((e) => [e.id, e.fortId])).toEqual([[119, 1], [120, 1]]);
      // THE COMPARISON SEES what it is there for: one thing gone, moved, renumbered, doubled, swapped, or a field nobody knows
      const spoil = (f: (l: Level) => void) => {
        const l = structuredClone(off);
        f(l);
        return inShort(levelDiff(off, l)).join(' | ');
      };
      expect(spoil(() => {})).toBe('');
      // (an ink cache taken away, as Sol put it; the journey may have none yet, so one is added first)
      const caches = [...(off.pickups ?? []), { id: 9_999, leg: 1, kind: 'pip', pos: { x: 0, y: 0, z: 0 } }] as NonNullable<Level['pickups']>;
      expect(inShort(levelDiff({ ...off, pickups: caches }, off))).toEqual(['pickups +0 -1 ~0']);
      expect(spoil((l) => void (l.decor[5].pos.x += 1e-9))).toMatch(/^decor \+0 -0 ~1 #\S+: pos$/);
      expect(spoil((l) => void (l.solids[7].id = 9_999_999))).toBe('solids +1 -1 ~0');
      expect(spoil((l) => void l.solids.push(structuredClone(l.solids[3])))).toBe('solids +0 -0 ~0 (an id stands twice)');
      expect(spoil((l) => void l.checkpoints.reverse())).toBe('checkpoints +0 -0 ~0 (the order)');
      expect(spoil((l) => void (l.terrain.heights[1234] += 1e-3))).toBe('terrain.heights +0 -0 ~0 (the value)');
      expect(spoil((l) => void ((l as unknown as Record<string, unknown>).new = NaN))).toBe('new +0 -0 ~0 (the value)');
    });
});
