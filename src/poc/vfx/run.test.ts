import { expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents, HudView, ProjectileView } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { RunStudy } from './run';

it('alternates the King’s rush with a telegraphed, spinning cleaver and one ground impact', () => {
  const actor = (id: number) => ({ id, pos: v3() } as CharacterView);
  const bus = new EventBus<GameEvents>(), shots: ProjectileView[] = [];
  const study = new RunStudy(actor(1), actor(2), {} as HudView, bus);
  const tell = vi.fn(), launch = vi.fn(), impact = vi.fn();
  bus.on('enemyTelegraph', tell); bus.on('throw', launch); bus.on('projectileImpact', impact);
  function advance(frames: number) {
    for (let i = 0; i < frames; i++) { shots.length = 0; study.step(1 / 60, shots); }
  }
  study.enter(0); study.key('Mouse0'); advance(60); expect(tell).toHaveBeenCalledWith(expect.objectContaining({ kind: 'rush' }));
  study.key('Mouse0'); advance(30); expect(shots).toHaveLength(0);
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
  study.enter(1); study.key('KeyB'); study.key('KeyE'); study.key('KeyF');
  expect(hud.prompt).toBe('Strike the bell'); expect(hud.abilities![1].unlocked).toBe(false);
  study.key('Mouse0'); expect(hud.prompt).toBeNull(); expect(hud.abilities![1].unlocked).toBe(true);
});

function powers() {
  const bus = new EventBus<GameEvents>(), hud = {} as HudView, shots: ProjectileView[] = [];
  const player = { id: 1, pos: v3() } as CharacterView;
  const study = new RunStudy(player, { id: 2, pos: v3() } as CharacterView, hud, bus);
  study.enter(3);
  function advance(n: number) { for (let i = 0; i < n; i++) { shots.length = 0; study.step(1 / 60, shots); } }
  return { bus, hud, study, player, shots, advance };
}

it.each(['KeyK', 'KeyC', 'KeyB'])('clears active abilities before publishing runEnd via %s', key => {
  const { bus, hud, study, player, advance } = powers();
  study.key('KeyX'); study.key('KeyF'); advance(30);
  expect(player.berserk && player.phased && hud.hidden).toBe(true);
  const end = vi.fn(() => {
    expect(player).toMatchObject({ berserk: false, phased: false, hidden: false });
    expect(hud.hidden).toBe(false);
    expect(hud.abilities!.some(a => a.active)).toBe(false);
  });
  bus.on('runEnd', end); study.key(key); expect(end).toHaveBeenCalledOnce();
});

it('shows 5 s Berserk before starting the 30 s cooldown, excluding pause', () => {
  const { hud, study, player, advance } = powers(), skill = hud.abilities![0];
  study.key('KeyX'); advance(240); expect(player.berserk).toBe(true); expect(skill.active).toBeCloseTo(1);
  study.key('Tab'); advance(200); expect(skill.active).toBeCloseTo(1); study.key('Tab');
  advance(62); expect(player.berserk).toBe(false); expect(skill.cooldown).toBeGreaterThan(29);
  study.key('KeyX'); expect(player.berserk).toBe(false);
});

it('rehearses a Ronin feint and cancels both fakes before the reveal', () => {
  const { bus, study, advance } = powers();
  const open = vi.fn(), close = vi.fn(); bus.on('teleport', open); bus.on('teleportCancelled', close);
  study.enter(2); study.key('Mouse0'); advance(50);
  expect(open.mock.calls.slice(1).map(([e]) => e.portalId)).toEqual([0, 1, 2]);
  expect(close).not.toHaveBeenCalled(); advance(12);
  expect(close.mock.calls.map(([e]) => e.portalId)).toEqual([0, 2]);
});

it('launches three distinct bolts, each impacting once, then refills one at a time', () => {
  const { bus, hud, study, shots, advance, player } = powers(), skill = hud.abilities![1];
  const impact = vi.fn(); bus.on('projectileImpact', impact);
  for (let i = 0; i < 3; i++) {
    study.key('KeyR'); advance(12); expect(player.anim).toBe('cast'); expect(shots[0]).toMatchObject({ owner: 'player', kind: 'fireBolt' }); advance(21);
  }
  study.key('KeyR'); advance(31); expect(skill.charges).toBe(0); expect(impact).toHaveBeenCalledTimes(3);
  expect(new Set(impact.mock.calls.map(([e]) => e.projectileId)).size).toBe(3); expect(study.zones).toEqual([]);
  advance(300); expect(skill.charges).toBe(1); advance(420); expect(skill.charges).toBe(2);
});

it('spends half for a directional Phase, refuses a partial veil, breaks a full veil on click or timeout', () => {
  const { bus, hud, player, study, advance } = powers(), skill = hud.abilities![2];
  const teleport = vi.fn(), x = player.pos.x; bus.on('teleport', teleport);
  study.key('KeyD'); study.key('KeyF'); study.up('KeyD'); advance(20);
  expect(player.pos.x).toBeGreaterThan(x); expect(skill.charges).toBe(0.5);
  expect(teleport.mock.calls.map(([e]) => e.phase)).toEqual(['vanish', 'appear']);
  study.key('KeyF'); expect(player.phased).toBe(false);
  study.key('KeyA'); study.key('KeyF'); study.up('KeyA'); advance(20);
  expect(player.pos.x).toBeCloseTo(x); expect(skill.charges).toBe(0);
  advance(600); study.key('KeyF'); advance(30); expect(player.phased).toBe(true); expect(skill.active).toBeCloseTo(4.5);
  study.key('Mouse0'); expect(player.phased).toBe(false); expect(skill.active).toBe(0);
  advance(600); study.key('KeyF'); advance(302); expect(player.phased).toBe(false);
});
