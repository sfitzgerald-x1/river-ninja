import { expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents, HudView, ProjectileView } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { RunStudy } from './run';

it('alternates the King’s rush with a telegraphed, spinning cleaver and one ground impact', () => {
  const actor = (id: number) => ({ id, pos: v3() } as CharacterView);
  const bus = new EventBus<GameEvents>(), shots: ProjectileView[] = [];
  const study = new RunStudy(actor(1), actor(2), {} as HudView, bus);
  const rush = vi.fn(), tell = vi.fn(), launch = vi.fn(), impact = vi.fn();
  bus.on('abilityUsed', rush); bus.on('enemyTelegraph', tell); bus.on('throw', launch); bus.on('projectileImpact', impact);
  function advance(frames: number) {
    for (let i = 0; i < frames; i++) { shots.length = 0; study.step(1 / 60, shots); }
  }
  study.enter(0); study.key('KeyF'); advance(60); expect(rush).toHaveBeenCalledOnce();
  study.key('KeyF'); advance(30); expect(shots).toHaveLength(0);
  expect(tell).toHaveBeenCalledWith(expect.objectContaining({ kind: 'throw' }));
  advance(12); expect(shots[0].kind).toBe('cleaver');
  const { id, spin, pos: { y } } = shots[0];
  advance(20); expect(shots[0].pos.y).toBeLessThan(y); expect(shots[0].spin).toBeGreaterThan(spin);
  advance(34); expect(shots).toHaveLength(0); expect(launch).toHaveBeenCalledOnce();
  expect(impact).toHaveBeenCalledOnce(); expect(impact).toHaveBeenCalledWith(expect.objectContaining({ projectileId: id }));
});

it('requires attack, not the shuriken key, to claim a shrine power', () => {
  const bus = new EventBus<GameEvents>(), hud = {} as HudView;
  const study = new RunStudy({ id: 1, pos: v3() } as CharacterView, { id: 2, pos: v3() } as CharacterView, hud, bus);
  study.enter(1); study.key('KeyB'); study.key('KeyE');
  expect(hud.prompt).toBe('Strike the bell'); expect(hud.abilities![1].unlocked).toBe(false);
  study.key('KeyF'); expect(hud.prompt).toBeNull(); expect(hud.abilities![1].unlocked).toBe(true);
});
