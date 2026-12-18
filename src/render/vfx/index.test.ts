import { describe, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { InkVfx } from './index';

const pos = { x: 43, y: 77 };
function harness() {
  const bus = new EventBus<GameEvents>();
  const vfx = new InkVfx();
  vfx.attach(bus);
  const translate = vi.fn();
  const ctx = new Proxy({ translate, globalAlpha: 1 }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  return { vfx, bus, ctx, translate };
}

describe('InkVfx', () => {
  it('uses bounded trauma, clears it on respawn, and leaves the previous bus', () => {
    const { bus, vfx } = harness();
    bus.emit('shake', { trauma: 10 }); vfx.update(1 / 60, []);
    const offset = vfx.shakeOffset();
    expect(Math.abs(offset.x)).toBeGreaterThan(0);
    expect(Math.abs(offset.x)).toBeLessThanOrEqual(10);
    bus.emit('playerRespawn', { pos });
    expect(vfx.shakeOffset().x).toBe(0);
    vfx.attach(new EventBus());
    bus.emit('shake', { trauma: 1 }); vfx.update(1 / 60, []);
    expect(vfx.shakeOffset().y).toBeCloseTo(0);
  });

  it('follows a moving owner and drops a cancelled charge without waiting for release', () => {
    const { bus, vfx, translate, ctx } = harness();
    const actor = { id: 1, pos, height: 46, hp: 2, anim: 'chargeWindup', facing: 1, charge: 0.5 } as CharacterView;
    bus.emit('chargeStart', { ownerId: 1, pos: { x: 0, y: 0 } });
    vfx.update(0.25, [actor]); vfx.drawOver(ctx, 0.25);
    expect(translate).toHaveBeenCalledWith(43, 54);
    translate.mockClear(); actor.anim = 'hurt';
    vfx.update(0.017, [actor]); vfx.drawOver(ctx, 0.267);
    expect(translate).not.toHaveBeenCalled();
  });

  it('terminates only the impacted projectile streak, then expires all transient marks', () => {
    const { bus, vfx, translate, ctx } = harness();
    for (let i = 0; i < 2; i++) {
      bus.emit('throw', { ownerId: 5, projectileId: i, pos: { x: 123 + i, y: 10 }, vel: { x: 700, y: 0 } });
    }
    bus.emit('projectileImpact', { projectileId: 1, pos, normal: { x: -1, y: 0 }, onEntity: false });
    vfx.update(0.07, []); vfx.drawUnder(ctx, 0.07);
    expect(translate).toHaveBeenCalledWith(123, 10);
    expect(translate).not.toHaveBeenCalledWith(124, 10);
    translate.mockClear(); vfx.update(1, []); vfx.drawUnder(ctx, 1); vfx.drawOver(ctx, 1);
    expect(translate).not.toHaveBeenCalled();
  });

  it('drops actor-bound effects when a lethal hit removes the target before the next view', () => {
    const { bus, vfx, translate, ctx } = harness();
    bus.emit('awareness', { enemyId: 9, pos, level: 'alert' });
    bus.emit('enemyTelegraph', { enemyId: 9, pos, kind: 'slash', duration: 0.8 });
    bus.emit('chargeStart', { ownerId: 9, pos });
    bus.emit('hit', { attackerId: 1, targetId: 9, pos: { x: 60, y: 30 }, damage: 2,
      kind: 'swipe', dir: { x: 1, y: 0 }, killed: true, heavy: false });
    vfx.update(1 / 60, []); vfx.drawOver(ctx, 1 / 60);
    expect(translate.mock.calls).toEqual([[60, 30]]); // Only the impact burst remains.
  });

  it('replaces suspicion with alert without stacking and clears on unaware', () => {
    const { bus, vfx, translate, ctx } = harness();
    for (const level of ['suspicious', 'alert'] as const) bus.emit('awareness', { enemyId: 9, pos, level });
    vfx.update(0.11, []); vfx.drawOver(ctx, 0.11);
    expect(translate).toHaveBeenCalledTimes(1);
    bus.emit('awareness', { enemyId: 9, pos, level: 'unaware' });
    vfx.drawOver(ctx, 0.11); expect(translate).toHaveBeenCalledTimes(1);
  });
});
