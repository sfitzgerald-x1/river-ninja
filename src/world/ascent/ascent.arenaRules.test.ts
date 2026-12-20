import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { ARENAS, classOfSpawn } from './arenas';
import { ascentOf } from './memo';
import { validateAscent } from './validate';

const T = { timeout: 900_000 };
const level = ascentOf(1);
const ofClass = (l: Level, c: string) => l.spawns.enemies.filter((e) => e.kind === 'ninja' && classOfSpawn(e) === c);
// (split from ascent.test.ts so vitest can run its heavy validations in parallel: CI wall time)

describe('the ascent (buildAscent)', () => {
  it('arena rules are enforced (mutations): a blocked charge lane, water put back in her court, a kick face made climbable, a pocket in the graveyard, a heavy by a wall, a far watch point', T, () => {
    const mut = (fn: (l: Level) => void) => {
      const l = structuredClone(level);
      fn(l);
      return validateAscent(l, { order: false });
    };
    const A1 = ARENAS.find((a) => a.stop === 'A1')!;
    const lane = A1.chargeLanes[0].rect;
    expect(mut((l) => l.solids.push({ id: 99001, box: box3(lane.x0 + 6, 6, lane.z0, lane.x0 + 7.2, 7.2, lane.z1), material: 'wood', tag: 'crate' })).some((p) => /charge lane 0 is blocked/.test(p))).toBe(true);
    // (her court is dry: a still water record put back on her floor is caught)
    expect(mut((l) => l.rivers.push({ points: [{ x: -34.5, y: 15.75 }, { x: -20, y: 15.75 }, { x: -5.5, y: 15.75 }], widths: [3.5, 3.5, 3.5], surfaceY: [24.3, 24.3, 24.3], flow: 0 })).some((p) => /water record\(s\) inside her court/.test(p))).toBe(true);
    const A2 = ARENAS.find((a) => a.stop === 'A2')!;
    expect(
      mut((l) => {
        for (const s of l.solids) if (A2.decks.includes(s.id)) s.climbable = true;
      }).some((p) => /arena A2 .*kick pair .*climbable/.test(p)),
    ).toBe(true);
    expect(mut((l) => l.solids.push({ id: 99002, box: box3(31.5, 45, 125, 32.2, 48, 131), material: 'stone', tag: 'temple-wall' }, { id: 99003, box: box3(31.5, 45, 124.3, 33.5, 48, 125), material: 'stone', tag: 'temple-wall' })).some((p) => /dead-end cell/.test(p))).toBe(true);
    const heavy = ofClass(level, 'heavy')[0];
    expect(mut((l) => l.solids.push({ id: 99004, box: box3(heavy.pos.x + 2, heavy.pos.y - 1, heavy.pos.z - 0.5, heavy.pos.x + 3, heavy.pos.y + 3, heavy.pos.z + 0.5), material: 'stone', tag: 'wall' })).some((p) => new RegExp(`heavy ${heavy.id}: solid 99004`).test(p))).toBe(true);
    const archer = ofClass(level, 'archer')[0];
    expect(
      mut((l) => {
        const a = l.spawns.enemies.find((e) => e.id === archer.id)!;
        a.watch = [...(a.watch ?? []), { x: a.pos.x + 40, y: a.pos.y, z: a.pos.z }];
      }).some((p) => new RegExp(`enemy ${archer.id}: watch point .* away`).test(p)),
    ).toBe(true);
  });
});
