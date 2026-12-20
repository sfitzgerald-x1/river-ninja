import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { ascentOf } from './memo';
import { validateAscent } from './validate';

const T = { timeout: 900_000 };
const level = ascentOf(1);
// (split from ascent.test.ts so vitest can run its heavy validations in parallel: CI wall time)

describe('the ascent (buildAscent)', () => {
  it('bosses and their squads (mutations): an A3 phantom made a blade, the Ronin\'s boss tag removed, an Empress heavy moved out of her group; a sitter on a branch; a kill volume on the path; a fire on water', T, () => {
    const mut = (fn: (l: Level) => void) => {
      const l = structuredClone(level);
      fn(l);
      return validateAscent(l, { order: false });
    };
    const has = (p: string[], re: RegExp) => expect(p.some((q) => re.test(q)), `${re} in:\n${p.join('\n')}`).toBe(true);
    const ronin = level.spawns.enemies.find((e) => e.boss === 'hollowRonin')!;
    const empress = level.spawns.enemies.find((e) => e.boss === 'dragonEmpress')!;
    const ph = level.spawns.enemies.find((e) => e.groupId === ronin.groupId && e.kind === 'ninja')!;
    has(mut((l) => (l.spawns.enemies.find((e) => e.id === ph.id)!.class = 'blade')), /arena A3 .*the boss's group holds .*\(blade\)/);
    has(mut((l) => delete l.spawns.enemies.find((e) => e.id === ronin.id)!.boss), /arena A3 .*the boss spawn is unset/);
    const hv = level.spawns.enemies.find((e) => e.groupId === empress.groupId && e.kind === 'ninja')!;
    has(mut((l) => (l.spawns.enemies.find((e) => e.id === hv.id)!.groupId = 11)), /arena A2 .*1 heavy\(s\) in the boss's group/);
    const sitter = level.spawns.enemies.find((e) => e.rest === 'sit')!;
    has(mut((l) => (l.spawns.enemies.find((e) => e.id === sitter.id)!.pos.y += 4.5)), new RegExp(`enemy ${sitter.id} \\(sitting\\): stands 4\\.\\d`));
    has(mut((l) => l.zones.push({ id: 99201, kind: 'killVolume', box: box3(54, -5, -244, 58, 1.5, -240) })), /path grove: a killVolume zone 99201/);
    // (on THE POND — today's one still pool (flow 0), found from the level: her channel, where this fire used to be put, is gone)
    has(mut((l) => {
      const pond = l.rivers.find((r) => r.flow === 0)!;
      const i = Math.floor(pond.points.length / 2);
      l.decor.push({ id: 99202, kind: 'campfire', pos: { x: pond.points[i].x, y: pond.surfaceY[i], z: pond.points[i].y }, yaw: 0, scale: 1, seed: 1 });
    }), /decor 99202 \(campfire\).*a fire on water/);
  });
});
