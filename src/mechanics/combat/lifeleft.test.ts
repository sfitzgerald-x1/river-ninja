// ProjectileView.lifeLeft (the captain's contract): the seconds until a projectile expires if it hits nothing — its
// launch's own life minus the time it has flown, reaching 0 at expiry; absent once it is stuck.
import { describe, expect, it } from 'vitest';
import type { ProjectileLike } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { box3 } from '../../core/math';
import type { ShurikenSpec } from '../shared/enemy';
import { StubPlayer } from '../shared/testing/stubs';
import { COMBAT } from '../shared/tuning';
import { createShuriken } from './shuriken';
import { AT, makeArena } from './testing';

const stub = (o: { spawn: { x: number; y: number; z: number } }) => new StubPlayer(o as never);
const boltSpec = (o: Partial<ShurikenSpec> = {}): ShurikenSpec => ({
  kind: 'fireBolt',
  ownerId: 9999,
  faction: 'enemy',
  pos: { x: -30, y: 40, z: 0 },
  vel: { x: 20, y: 0, z: 0 },
  damage: 1,
  hitKind: 'enemyFire',
  gravity: 0,
  life: 0.9,
  ...o,
});

describe('ProjectileView.lifeLeft', () => {
  it('a fireBolt: spec life minus elapsed time on every step, 0 at expiry', () => {
    const w = makeArena(stub as never, AT(-20, -8), 0);
    const ctx = w.sim.context(emptyInput(), FIXED_DT);
    const p = createShuriken(ctx, boltSpec()) as ProjectileLike;
    expect(p.view().lifeLeft).toBeCloseTo(0.9, 9);
    let steps = 0;
    while (p.alive() && steps < 200) {
      p.update(ctx);
      steps++;
      const left = p.view().lifeLeft!;
      expect(left).toBeCloseTo(Math.max(0, 0.9 - steps * FIXED_DT), 9);
      expect(left).toBeGreaterThanOrEqual(0);
    }
    expect(p.alive()).toBe(false);
    expect(p.view().lifeLeft).toBe(0);
    expect(steps).toBe(Math.round(0.9 / FIXED_DT));
  });
  it('the default life (no spec life) counts down from COMBAT.shurikenLife; absent once stuck', () => {
    const w = makeArena(stub as never, AT(-20, -8), 0, [], (l) => l.solids.push({ id: 9990, box: box3(-27, 30, -3, -26, 50, 3), material: 'wood' } as never));
    const ctx = w.sim.context(emptyInput(), FIXED_DT);
    const p = createShuriken(ctx, boltSpec({ kind: 'shuriken', hitKind: 'enemyShuriken', life: undefined })) as ProjectileLike;
    expect(p.view().lifeLeft).toBeCloseTo(COMBAT.shurikenLife, 9);
    for (let k = 0; k < 30 && !p.view().stuck; k++) p.update(ctx);
    expect(p.view().stuck).toBe(true);
    expect(p.view().lifeLeft).toBeUndefined();
  });
});
