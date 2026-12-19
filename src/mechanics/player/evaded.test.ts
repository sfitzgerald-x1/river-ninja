// WHY A HIT WAS REFUSED (the Ronin rework: only a deliberate dodge earns his opening bonus): every refused hit carries
// `evadedBy` — 'roll' / 'airDash' / 'phase' (deliberate) or 'mercy' / 'grace' / 'berserk' / 'finisher' / 'assassinate' /
// 'spawn' — so an attacker can tell a roll through his cut from the post-hit window (the boss reviewer's case: a
// phantom's hit 283 ms before the cut earned the bonus with no roll).
import { describe, expect, it } from 'vitest';
import type { HitInfo } from '../../core/contract';
import { box3 } from '../../core/math';
import { FREE, type MotorDirective, type PlayerCombatModule } from '../shared/player';
import { flatLevel } from './kickkit';
import { DELIBERATE_EVADES, type EvadeReason } from './player';
import { inp, rig, type Rig } from './testkit';

const HUD = () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null });
function seam() {
  let every: Partial<MotorDirective> | null = null;
  const m: PlayerCombatModule & { hold(d: Partial<MotorDirective> | null): void } = {
    hold: (d) => void (every = d),
    update: (): MotorDirective => ({ ...FREE, ...(every ?? {}) }) as MotorDirective,
    interrupt: () => {},
    hud: HUD,
  };
  return m;
}
const HIT: HitInfo = { attackerId: 77, kind: 'enemySlash', damage: 1, knockback: { x: 0, y: 0, z: 0 }, pos: { x: 0, y: 0, z: 1 }, heavy: false };
const hit = (r: Rig) => r.p.receiveHit({ ...HIT, pos: { ...r.p.pos } }, r.sim.context(inp({}), 1 / 60)) as { applied: boolean; evaded?: boolean; evadedBy?: EvadeReason };

describe('evadedBy: the reason on every refused hit', () => {
  it("a roll's i-frames → 'roll' (deliberate)", () => {
    const r = rig({ x: 0, y: 0, z: 0 });
    r.step({ yaw: 0, down: ['forward'], pressed: ['dodge'] });
    r.run(4, { down: ['forward'] }); // (inside dodgeIFrameStart 0.03 … End 0.3 s)
    expect(r.p.motor.mode).toBe('dodge');
    const res = hit(r);
    expect(res).toMatchObject({ applied: false, evaded: true, evadedBy: 'roll' });
    expect(DELIBERATE_EVADES.includes(res.evadedBy!)).toBe(true);
  });
  it("an air dash's i-frames → 'airDash' (deliberate)", () => {
    const r = rig({ x: 0, y: 0, z: 0 });
    r.step({ yaw: 0, down: ['forward', 'jump'], pressed: ['jump'] });
    r.run(10, { down: ['forward', 'jump'] });
    r.step({ yaw: 0, down: ['forward'], pressed: ['dodge'] });
    r.run(3, { down: ['forward'] });
    expect(r.p.motor.mode).toBe('airDash');
    expect(hit(r)).toMatchObject({ applied: false, evaded: true, evadedBy: 'airDash' });
  });
  it("a Phase step's i-frames (combat's protection, no action anim) → 'phase' (deliberate)", () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: c });
    c.hold({ invulnerable: true });
    r.step({ yaw: 0 });
    expect(hit(r)).toMatchObject({ applied: false, evaded: true, evadedBy: 'phase' });
  });
  it("a finisher's and an assassination's protection → 'finisher' / 'assassinate' (not deliberate)", () => {
    for (const anim of ['finisher', 'assassinate'] as const) {
      const c = seam();
      const r = rig({ x: 0, y: 0, z: 0 }, { combat: c });
      c.hold({ invulnerable: true, anim: { anim, time: 0, progress: 0 } } as Partial<MotorDirective>);
      r.step({ yaw: 0 });
      const res = hit(r);
      expect(res).toMatchObject({ applied: false, evaded: true, evadedBy: anim });
      expect(DELIBERATE_EVADES.includes(res.evadedBy!)).toBe(false);
    }
  });
  it("Berserk → 'berserk' (refused, not evaded: the hit still deflects)", () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: c });
    c.hold({ berserk: true, invulnerable: true });
    r.step({ yaw: 0 });
    const res = hit(r);
    expect(res.applied).toBe(false);
    expect(res.evaded).toBeUndefined();
    expect(res.evadedBy).toBe('berserk');
  });
  it("the post-hit window → 'mercy': the reviewer's case, a second hit 283 ms after the first, no roll", () => {
    const r = rig({ x: 0, y: 0, z: 0 });
    expect(hit(r).applied).toBe(true);
    r.run(17, {}); // 17 ticks ≈ 283 ms, inside PLAYER.hurtInvuln
    const res = hit(r);
    expect(res).toMatchObject({ applied: false, evaded: true, evadedBy: 'mercy' });
    expect(DELIBERATE_EVADES.includes(res.evadedBy!)).toBe(false);
  });
  it("a kill-volume return's grace window → 'grace'", () => {
    const r = rig({ x: 0, y: 0, z: 0 }, { level: flatLevel([]) });
    r.sim.level.zones.push({ id: 777, kind: 'killVolume', box: box3(3, -1, -1, 5, 3, 1) });
    let returned = false;
    for (let i = 0; i < 120 && !returned; i++) {
      r.step({ yaw: Math.PI / 2, down: ['forward'] });
      returned = r.p.hazardReturns > 0;
    }
    expect(returned).toBe(true);
    expect(hit(r)).toMatchObject({ applied: false, evaded: true, evadedBy: 'grace' });
    // …and a later hit's mercy is 'mercy' again
    r.run(60, {});
    expect(hit(r).applied).toBe(true);
    expect(hit(r).evadedBy).toBe('mercy');
  });
  it("the spawn-in → 'spawn'", () => {
    const r = rig({ x: 0, y: 0, z: 0 });
    r.p.bindEvents(r.sim.events);
    r.sim.events.emit('playerSpawn', { reason: 'respawn', duration: 0.5, pos: { x: 0, y: 0, z: 0 }, yaw: 0 } as never);
    r.step({ yaw: 0 });
    expect(r.p.spawning).toBe(true);
    expect(hit(r)).toMatchObject({ applied: false, evaded: true, evadedBy: 'spawn' });
  });
  it('an applied hit carries no reason', () => {
    const r = rig({ x: 0, y: 0, z: 0 });
    const res = hit(r);
    expect(res.applied).toBe(true);
    expect(res.evadedBy).toBeUndefined();
  });
});
