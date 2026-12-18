// Pick 2: (a) a PHASE step never ends on hostile burning ground (shared fireField) — across fire onto clear ground is
// fine, into fire its END stops ≥ 0.3 m short (v4.9; the published pose after the tick's own movement ≥ 0.1 m), out of
// the fire he started in anything clear will do, the player's own fire never counts;
// (b) a spawn-in that starts during Berserk ticks the old clocks before the spawn interrupt.
import { describe, expect, it } from 'vitest';
import type { Faction } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { inp } from './testkit';
import { createCombatKit } from '../combat/kit';
import { fireField } from '../shared/fire';
import { FREE, type MotorDirective, type MotorView, type PlayerCombatModule } from '../shared/player';
import { ABILITY } from '../shared/tuning';
import { flatLevel } from './kickkit';
import { rig, type Rig } from './testkit';

const HUD = () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null });
function seam() {
  let next: Partial<MotorDirective> | null = null;
  const m: PlayerCombatModule & { once(d: Partial<MotorDirective>): void } = {
    once: (d) => void (next = d),
    update: (): MotorDirective => {
      const d = { ...FREE, ...(next ?? {}) } as MotorDirective;
      next = null;
      return d;
    },
    interrupt: () => {},
    hud: HUD,
  };
  return m;
}
const res = (r: Rig) => (r.p.body as unknown as MotorView & { snapResult?: string }).snapResult;
const ctxOf = (r: Rig) => r.sim.context(inp({}), 1 / 60);
const light = (r: Rig, pos: Vec3, radius: number, faction: Faction = 'enemy') =>
  fireField(r.sim.physics).ignite(ctxOf(r), { ownerId: 99, faction, pos, radius, duration: 30, hitKind: faction === 'player' ? 'fire' : 'enemyFire' } as never);
/** Gap (m) between the body's footprint box at `p` and the nearest hostile patch edge (negative = inside). */
const fireGap = (r: Rig, p: Vec3) => {
  const R = 0.35;
  let g = Infinity;
  for (const v of fireField(r.sim.physics).views()) {
    if (v.faction === 'player') continue;
    const dx = Math.max(0, Math.abs(v.pos.x - p.x) - R);
    const dz = Math.max(0, Math.abs(v.pos.z - p.z) - R);
    g = Math.min(g, Math.hypot(dx, dz) - v.radius);
  }
  return g;
};
const phase = (r: Rig, c: ReturnType<typeof seam>, dir = { x: 0, z: 1 }) => {
  const p0 = { ...r.p.pos };
  c.once({ phaseStep: dir } as never);
  r.step({ yaw: 0 });
  return { from: p0, to: { ...r.p.pos }, result: res(r) };
};

describe('pick 2 (a): a Phase step never ends on hostile burning ground', () => {
  it("the reviewer's route: start z −3, patches at z 0 and z 3 — the step does not end in the second one", () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: -3 }, { yaw: 0, combat: c, level: flatLevel([]) });
    light(r, { x: 0, y: 0, z: 0 }, 2.2);
    light(r, { x: 0, y: 0, z: 3 }, 2.2);
    const o = phase(r, c);
    expect(fireField(r.sim.physics).burns(ctxOf(r), o.to, 'player')).toBe(false);
    if (o.result === 'applied') expect(fireGap(r, o.to)).toBeGreaterThanOrEqual(0.1 - 1e-6);
    else expect(o.to.z).toBeCloseTo(-3, 3);
  });
  it('across a 2.2 m patch onto clear ground: the full 6 m', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: -3 }, { yaw: 0, combat: c, level: flatLevel([]) });
    light(r, { x: 0, y: 0, z: 0 }, 2.2);
    const o = phase(r, c);
    expect(o.result).toBe('applied');
    expect(o.to.z - o.from.z).toBeGreaterThan(ABILITY.phase.distance - 0.12);
    expect(fireGap(r, o.to)).toBeGreaterThanOrEqual(0.1);
  });
  it('into a wide fire: the end stops ≥ 0.3 m before it (published ≥ 0.1 m); blocked when that leaves less than minDistance', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([]) });
    light(r, { x: 0, y: 0, z: 10 }, 6); // edge at z 4, beyond the full step
    const o = phase(r, c);
    expect(o.result).toBe('applied');
    expect(fireGap(r, o.to)).toBeGreaterThanOrEqual(0.1 - 1e-6);
    expect(o.to.z).toBeGreaterThan(4 - 0.35 - 0.3 - 0.15); // (as far as it may go, within one path sample)
    // too close: the edge 1.6 m ahead leaves < minDistance → blocked, nothing moves
    const c2 = seam();
    const r2 = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c2, level: flatLevel([]) });
    light(r2, { x: 0, y: 0, z: 7.6 }, 6);
    const o2 = phase(r2, c2);
    expect(o2.result).toBe('blocked');
    expect(Math.hypot(o2.to.x - o2.from.x, o2.to.z - o2.from.z)).toBeLessThan(1e-6);
  });
  it('a start inside fire: any end out of it is allowed (no standoff needed), never back into it', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([]) });
    light(r, { x: 0, y: 0, z: 0 }, 2);
    const o = phase(r, c);
    expect(o.result).toBe('applied');
    expect(fireField(r.sim.physics).burns(ctxOf(r), o.to, 'player')).toBe(false);
    expect(fireGap(r, o.to)).toBeGreaterThanOrEqual(0);
  });
  it("the player's OWN fire is ignored: the step ends in it", () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: c, level: flatLevel([]) });
    light(r, { x: 0, y: 0, z: 6 }, 2.2, 'player');
    const o = phase(r, c);
    expect(o.result).toBe('applied');
    expect(o.to.z - o.from.z).toBeGreaterThan(ABILITY.phase.distance - 0.12);
  });
  it('with the REAL kit (forward + F): the step across one patch lands clear, into a second it stops short', () => {
    for (const two of [false, true]) {
      const kit = createCombatKit();
      const r = rig({ x: 0, y: 0, z: -3 }, { yaw: 0, combat: kit.combat, level: flatLevel([]) });
      r.p.grantAbility('phase');
      light(r, { x: 0, y: 0, z: 0 }, 2.2);
      if (two) light(r, { x: 0, y: 0, z: 3 }, 2.2);
      r.step({ yaw: 0, down: ['forward', 'ability3'], pressed: ['ability3'] });
      const used = r.events('abilityUsed').filter((e) => e.id === 'phase');
      expect(fireField(r.sim.physics).burns(ctxOf(r), r.p.pos, 'player')).toBe(false);
      if (!two) {
        expect(used.length).toBe(1);
        expect(r.p.pos.z).toBeGreaterThan(2.8);
      }
      if (used.length) expect(fireGap(r, r.p.pos)).toBeGreaterThanOrEqual(0.1 - 1e-6);
    }
  });
});

describe('pick 2 (b): a spawn-in during Berserk ticks the old clocks first', () => {
  it('the Berserk cooldown reads its full value on the spawn frame', () => {
    const kit = createCombatKit();
    const r = rig({ x: 0, y: 0, z: 0 }, { yaw: 0, combat: kit.combat, level: flatLevel([]) });
    r.p.grantAbility('berserk');
    r.step({ yaw: 0, down: ['ability1'], pressed: ['ability1'] });
    r.run(10, { yaw: 0 });
    const v0 = r.p.hud().abilities!.find((a) => a.id === 'berserk')!;
    expect(v0.active).toBeGreaterThan(0);
    r.p.bindEvents?.(r.sim.events);
    r.sim.events.emit('playerSpawn', { pos: { x: 0, y: 0, z: 0 }, yaw: 0, reason: 'checkpoint', duration: 0.5 } as never);
    r.step({});
    const v = r.p.hud().abilities!.find((a) => a.id === 'berserk')!;
    expect(v.active ?? 0).toBe(0);
    expect(v.cooldown).toBeCloseTo(v.cooldownMax, 6);
  });
});
