// WHO IS FAR AWAY IS LEFT OUT UNASKED (ActorFilter.of `reach`, AutoAim): the picks stay the same as with everybody asked.
import { describe, expect, it } from 'vitest';
import type { Actor, SimContext } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Rng } from '../../core/math';
import { findAssassinationTarget } from '../shared/perception';
import { chestOf, pickLockTarget, pickSoftTarget, throwDirection } from '../shared/targeting';
import { COMBAT } from '../shared/tuning';
import { AutoAim } from './autoAim';
import { ActorFilter } from './lockOn';

/** A body of one of the sizes there are (a boss's chest is up to a step off his feet), some of whom `keep` refuses. */
function body(id: number, rng: Rng, near: number): Actor & { barred: boolean } {
  // (a third right at the reach that is asked for, where a mistake would show)
  const d = rng.next() < 0.35 ? near + (rng.next() - 0.5) * 8 : rng.next() * 160, at = rng.next() * Math.PI * 2, lean = rng.next() * 0.8;
  const pos = { x: Math.sin(at) * d, y: (rng.next() - 0.5) * 4, z: Math.cos(at) * d }, r = 0.35 + rng.next() * 0.6, h = 1.7 + rng.next() * 1.6;
  const aware = rng.next() < 0.5 ? 'alert' : 'unaware';
  return {
    id, kind: 'ninja', faction: 'enemy', pos, vel: { x: 0, y: 0, z: 0 }, yaw: rng.next() * 6.28, barred: rng.next() < 0.3,
    alive: () => true, awareness: () => aware, view: () => ({ ninjaClass: 'blade' }), canBeAssassinatedBy: () => true,
    bounds: () => ({ min: { x: pos.x + lean - r, y: pos.y, z: pos.z - r }, max: { x: pos.x + lean + r, y: pos.y + h, z: pos.z + r } }),
  } as unknown as Actor & { barred: boolean };
}

describe('the picks with and without the far ones asked', () => {
  const him = { id: 1, kind: 'player', faction: 'player', pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, alive: () => true, stealth: () => ({ sneaking: true }),
    bounds: () => ({ min: { x: -0.35, y: 0, z: -0.35 }, max: { x: 0.35, y: 1.7, z: 0.35 } }) } as unknown as Actor;
  const keep = (a: Actor) => !(a as unknown as { barred?: boolean }).barred;

  it('lock, soft pick, throw, assassination and automatic target: the same one, in 3,000 random crowds', () => {
    const rng = new Rng(7), all = new ActorFilter(keep), near = new ActorFilter(keep);
    const picked = { lock: 0, soft: 0, stab: 0, auto: 0 };
    let asked = 0, askedNear = 0;
    for (let n = 0; n < 3000; n++) {
      const reach = [COMBAT.lockRange, COMBAT.softRange, COMBAT.aimRange, 2.5, COMBAT.throwAutoRange][n % 5];
      const crowd = Array.from({ length: 40 }, (_, i) => body(10 + i, rng, reach)), yaw = rng.next() * 6.28;
      const input = { ...emptyInput(), cameraPos: { x: -Math.sin(yaw) * 5, y: 2, z: -Math.cos(yaw) * 5 }, aimDir: { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) }, cameraYaw: yaw };
      const ctx = { actors: [him, ...crowd], player: him, input, level: {}, physics: { lineOfSight: (_: unknown, b: { x: number }) => Math.sin(b.x * 97) > -0.6, raycast: () => null, level: {} } } as unknown as SimContext;
      const dir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) }, o = chestOf(him);
      const lock = pickLockTarget(near.of(ctx, him, COMBAT.lockRange), him, input);
      expect(lock?.id).toBe(pickLockTarget(all.of(ctx, him, Infinity), him, input)?.id);
      const soft = pickSoftTarget(near.of(ctx, him, COMBAT.softRange), him, dir);
      expect(soft?.id).toBe(pickSoftTarget(all.of(ctx, him, Infinity), him, dir)?.id);
      expect(throwDirection(near.of(ctx, him, COMBAT.aimRange), him, o, input, null)).toEqual(throwDirection(all.of(ctx, him, Infinity), him, o, input, null));
      const stab = findAssassinationTarget(near.of(ctx, him, Math.max(COMBAT.assassinBehindRange, COMBAT.assassinAboveRadius)), him);
      expect(stab?.target.id).toBe(findAssassinationTarget(all.of(ctx, him, Infinity), him)?.target.id);
      // the automatic target keeps the one it had: the crowd is asked twice, the second time from a little further on
      const a = new AutoAim(), b = new AutoAim();
      for (const origin of [o, { x: o.x + 1.5, y: o.y, z: o.z - 1 }]) {
        const mine = a.update(ctx, him, origin, input, (q) => (askedNear++, keep(q)));
        // (as it was: everybody filtered first, then the pick without a filter of its own)
        const list = crowd.filter((q) => (asked++, keep(q))), was = b.update({ ...ctx, actors: list }, him, origin, input);
        expect(mine?.id).toBe(was?.id);
        if (mine) picked.auto++;
      }
      if (lock) picked.lock++;
      if (soft) picked.soft++;
      if (stab) picked.stab++;
    }
    // (the crowds do give something to pick, and the far ones are indeed not asked)
    for (const v of Object.values(picked)) expect(v).toBeGreaterThan(50);
    expect(askedNear).toBeLessThan(asked * 0.6);
  });
});
