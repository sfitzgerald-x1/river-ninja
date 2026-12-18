// v4 (shared ed616ac): the abilities' motor needs — MotorView.snapResult, snapTo ending attached states with the velocity
// kept, MotorDirective.vanish, interrupt('hazard') on a hazard return (no pip while berserk), Player.heal.
import { describe, expect, it } from 'vitest';
import type { Level, Solid, Zone } from '../../core/contract';
import { box3 } from '../../core/math';
import { FREE, type MotorDirective, type MotorView, type PlayerCombatModule } from '../shared/player';
import { flatLevel } from './kickkit';
import { inp, rig } from './testkit';

const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, extra: Partial<Solid> = {}): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'plaster' as Solid['material'], ...extra });
const HUD = () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null });
const scripted = (fn: (m: MotorView, step: number) => MotorDirective): PlayerCombatModule & { interrupts: string[] } => {
  let n = 0;
  const interrupts: string[] = [];
  return { interrupts, update: (_ctx, _self, m) => fn(m, n++), interrupt: (r) => void interrupts.push(r), hud: HUD };
};
const view = (m: MotorView) => m as MotorView & { snapResult?: 'applied' | 'blocked' };

describe('v4: snapTo (the Phase step)', () => {
  it('snapResult: applied when the body fits (it is there), blocked when it does not (nothing moves), absent otherwise', () => {
    let ask: { x: number; y: number; z: number } | null = null;
    const c = scripted(() => (ask ? { ...FREE, snapTo: ask } : FREE));
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([P(9001, 4, -1, -1, 6, 3, 1)]) });
    r.step({});
    expect(view(r.p.body).snapResult).toBeUndefined();
    ask = { x: 0, y: 0, z: 3 };
    r.step({});
    expect(view(r.p.body).snapResult).toBe('applied');
    expect(r.p.pos.z).toBeCloseTo(3, 1);
    ask = { x: 5, y: 0, z: 0 }; // inside the box
    const before = { ...r.p.pos };
    r.step({});
    expect(view(r.p.body).snapResult).toBe('blocked');
    expect(Math.hypot(r.p.pos.x - before.x, r.p.pos.z - before.z)).toBeLessThan(0.05);
    ask = null;
    r.step({});
    expect(view(r.p.body).snapResult).toBeUndefined();
  });
  it('a snap while climbing ends the climb into air (velocity kept, no re-grab for ledgeRegrabDelay)', () => {
    let ask: { x: number; y: number; z: number } | null = null;
    const c = scripted(() => (ask ? { ...FREE, snapTo: ask } : FREE));
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([P(9101, -3, -1, 4, 3, 9, 5, { climbable: true })]) });
    r.run(14, { down: ['forward'] });
    r.step({ down: ['forward', 'jump'], pressed: ['jump'] });
    expect(r.until(() => r.p.motor.mode === 'climb', { down: ['forward', 'jump'] }, 90)).toBeGreaterThanOrEqual(0);
    r.run(5, { down: ['forward'] });
    const v0 = { ...r.p.vel };
    ask = { x: 1, y: r.p.pos.y, z: r.p.pos.z - 0.3 };
    r.step({ down: ['forward'] });
    ask = null;
    expect(view(r.p.body).snapResult).toBe('applied');
    expect(r.p.motor.mode).toBe('air');
    expect(r.p.vel.y).toBeGreaterThan(v0.y - 1); // (kept, then one step of gravity)
    for (let i = 0; i < 5; i++) {
      r.step({ down: ['forward'] });
      expect(r.p.motor.mode, `tick ${i}: no re-grab`).not.toBe('climb');
    }
  });
});

describe('v4: vanish, hazard interrupt, heal', () => {
  it('vanish: presence 0 and untargetable for that step only', () => {
    let v = false;
    const c = scripted(() => (v ? ({ ...FREE, vanish: true } as MotorDirective) : FREE));
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([]) });
    r.step({});
    expect(r.p.view().presence).toBeUndefined();
    v = true;
    r.step({});
    expect(r.p.view().presence).toBe(0);
    expect(r.p.stealth().untargetable).toBe(true);
    v = false;
    r.step({});
    expect(r.p.view().presence).toBeUndefined();
    expect(r.p.stealth().untargetable).toBeFalsy();
  });
  const pit = (l: Level) => {
    flatLevel([])(l);
    l.zones = [{ id: 990, kind: 'killVolume', box: box3(-2, -1, 3, 2, 3, 6) } as Zone];
  };
  for (const berserk of [false, true])
    it(`a hazard return calls interrupt('hazard')${berserk ? ' — and costs no pip while berserk' : ' (and costs a pip)'}`, () => {
      const c = scripted(() => (berserk ? { ...FREE, berserk: true, invulnerable: true } : FREE));
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: pit });
      const hp0 = r.p.hud().hp;
      r.until(() => c.interrupts.includes('hazard'), { down: ['forward'] }, 120);
      expect(c.interrupts).toContain('hazard');
      expect(r.p.hud().hp).toBe(berserk ? hp0 : hp0 - 1);
    });
  it('M-RETURN 5: no valid return pose anywhere is lethal EVEN while berserk (it is not a hit): one search, playerDied', () => {
    const c = scripted(() => ({ ...FREE, berserk: true, invulnerable: true }));
    const lvl = (l: Level) => {
      flatLevel([])(l);
      l.zones = [{ id: 9351, kind: 'killVolume', box: box3(-10, -1, -10, 10, 3, 10) } as Zone];
      l.spawns.player = { x: 0, y: 0, z: 0 };
      l.checkpoints = [];
    };
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, settle: 0, combat: c, level: lvl });
    r.run(30, {});
    expect(r.events('playerDied')).toHaveLength(1);
    expect(r.p.alive()).toBe(false);
    expect((r.p.body as unknown as { returnSearches: number }).returnSearches).toBe(1);
  });
  it('heal: full HP → 0; two pips missing, heal(1) → 1, then heal(3) → 1; dead → 0; the HUD follows', () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, level: flatLevel([]) });
    const p = r.p as typeof r.p & { heal(n: number): number };
    expect(p.heal(1)).toBe(0);
    const max = r.p.hud().maxHp;
    (r.p as unknown as { health: { hp: number } }).health.hp = max - 2;
    expect(p.heal(1)).toBe(1);
    expect(r.p.hud().hp).toBe(max - 1);
    expect(p.heal(3)).toBe(1);
    expect(r.p.hud().hp).toBe(max);
    r.p.receiveHit({ attackerId: 7, kind: 'enemySlash', damage: 99, knockback: { x: 0, y: 0, z: 0 }, pos: { x: 0, y: 1, z: 1 }, heavy: true }, r.sim.context(inp({}), 1 / 60));
    expect(r.p.alive()).toBe(false);
    expect(p.heal(2)).toBe(0);
  });
});

describe('v4: Berserk resolves dodge evasion first', () => {
  const slash = { attackerId: 7, kind: 'enemySlash' as const, damage: 2, knockback: { x: 0, y: 2, z: -4 }, pos: { x: 0, y: 1, z: 1 }, heavy: false };
  it('a roll through a slash during Berserk is still a perfect dodge (evaded + perfectDodge), exactly as without Berserk', () => {
    for (const berserk of [false, true]) {
      const c = scripted(() => (berserk ? { ...FREE, berserk: true, invulnerable: true } : FREE));
      const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([]) });
      r.step({ down: ['forward'], pressed: ['dodge'] });
      r.run(3, { down: ['forward'] });
      const res = r.p.receiveHit(slash, r.sim.context(inp({}), 1 / 60));
      expect(res, `berserk ${berserk}`).toMatchObject({ applied: false, evaded: true });
      expect(r.events('perfectDodge').length, `berserk ${berserk}`).toBe(1);
    }
  });
  it('a hit taken standing still during Berserk deflects (not applied, not evaded, no damage, no hurt)', () => {
    const c = scripted(() => ({ ...FREE, berserk: true, invulnerable: true }));
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([]) });
    r.step({});
    const hp = r.p.hud().hp;
    const res = r.p.receiveHit(slash, r.sim.context(inp({}), 1 / 60));
    expect(res.applied).toBe(false);
    expect((res as { evaded?: boolean }).evaded).toBeFalsy();
    expect(r.p.hud().hp).toBe(hp);
    expect(r.p.motor.mode).not.toBe('hurt');
    expect(r.events('perfectDodge').length).toBe(0);
  });
});
