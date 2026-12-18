// v4.4 (review of the six picks): the Phase path keeps its height once it loses support (P1); a wedged-Phase rollback
// is ≤ 1.5 m and a continuous sweep (P2); the sweep tests the actual time of overlap — a clear diagonal past a corner
// is not rejected (P3); still Phase's body contact is in force in its own step (H1); a hit inside update cancels the
// directive's move (H2); a snap answer is never visible to the next update (H3).
import { describe, expect, it } from 'vitest';
import type { Actor, Solid } from '../../core/contract';
import { BODY_SIZE } from '../../core/contract';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import { FREE, type MotorDirective, type MotorView, type PlayerCombatModule } from '../shared/player';
import { TrainingDummy } from '../shared/testing/stubs';
import { ABILITY } from '../shared/tuning';
import { createPlayer } from './index';
import { flatLevel } from './kickkit';
import { inp, rig } from './testkit';

const P = (id: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => ({ id, box: box3(x0, y0, z0, x1, y1, z1), material: 'plaster' }) as Solid;
const HUD = () => ({ shuriken: 0, shurikenMax: 0, charge: 0, prompt: null, lockOn: null });
type Snap = 'applied' | 'blocked' | undefined;
const snapOf = (m: MotorView) => (m as MotorView & { snapResult?: Snap }).snapResult;
function seam() {
  let next: Partial<MotorDirective> | null = null;
  let every: Partial<MotorDirective> | null = null;
  const m: PlayerCombatModule & { once(d: Partial<MotorDirective>): void; hold(d: Partial<MotorDirective> | null): void } = {
    once: (d) => void (next = d),
    hold: (d) => void (every = d),
    update: (): MotorDirective => {
      const d = { ...FREE, ...(every ?? {}), ...(next ?? {}) } as MotorDirective;
      next = null;
      return d;
    },
    interrupt: () => {},
    hud: HUD,
  };
  return m;
}
const dt = 1 / 60;
const hit = (p: ReturnType<typeof createPlayer>, ctx: unknown, damage: number) =>
  p.receiveHit({ attackerId: 77, kind: 'enemySlash', damage, knockback: { x: 0, y: 0, z: 0 }, pos: { ...p.pos }, heavy: false } as never, ctx as never);

describe('v4.4 P1: once the Phase path loses support its height is fixed', () => {
  it('from a 4 m deck across a 5.15 m gap toward a deck 0.40 m HIGHER: no step-up onto it (ends over the gap, short of its face)', () => {
    const c = seam();
    const r = rig({ x: 0, y: 4.001, z: 0 }, { combat: c, level: flatLevel([P(1, -5, -1, -3, 5, 4, 0.2), P(2, -5, -1, 5.35, 5, 4.4, 10)]) });
    c.once({ phaseStep: { x: 0, z: 1 } } as never);
    r.step({ yaw: 0 });
    expect(r.p.pos.y).toBeLessThan(4.05);
    expect(r.p.pos.z).toBeLessThan(5.35 - BODY_SIZE.player.radius + 0.01);
  });
  it('… a far deck at the SAME height is a valid end (the full 6 m)', () => {
    const c = seam();
    const r = rig({ x: 0, y: 4.001, z: 0 }, { combat: c, level: flatLevel([P(1, -5, -1, -3, 5, 4, 0.2), P(2, -5, -1, 5.35, 5, 4, 10)]) });
    c.once({ phaseStep: { x: 0, z: 1 } } as never);
    r.step({ yaw: 0 });
    expect(r.p.pos.z).toBeCloseTo(ABILITY.phase.distance, 2);
    expect(r.p.pos.y).toBeLessThan(4.05);
  });
});

describe('v4.4 P3: the sweep tests the actual time of overlap', () => {
  it('the corner fixture with its thresholds reversed (X overlap from 2.07 m, Z overlap ends at 2.03 m — never both): the full distance', () => {
    const dg = Math.SQRT1_2;
    const rr = BODY_SIZE.player.radius;
    const panel = P(1, 2.07 * dg + rr, -1, 2.03 * dg - rr - 0.8, 2.07 * dg + rr + 0.1, 5, 2.03 * dg - rr);
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: c, level: flatLevel([panel]) });
    let hits = 0;
    for (let i = 0; i <= 6000; i++) {
      const s = i / 1000;
      if (!r.sim.physics.isFree(r.p.body.bounds(undefined, { x: s * dg, y: r.p.pos.y, z: s * dg }))) hits++;
    }
    expect(hits).toBe(0);
    c.once({ phaseStep: { x: 1, z: 1 } } as never);
    r.step({ yaw: 0 });
    expect(Math.hypot(r.p.pos.x, r.p.pos.z)).toBeCloseTo(ABILITY.phase.distance, 2);
  });
  it('and the colliding corner (X 2.03, Z 2.07 — both at once between two samples) still stops it', () => {
    const dg = Math.SQRT1_2;
    const rr = BODY_SIZE.player.radius;
    const panel = P(1, 2.03 * dg + rr, -1, 2.07 * dg - rr - 0.8, 2.03 * dg + rr + 0.1, 5, 2.07 * dg - rr);
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: c, level: flatLevel([panel]) });
    c.once({ phaseStep: { x: 1, z: 1 } } as never);
    r.step({ yaw: 0 });
    expect(Math.hypot(r.p.pos.x, r.p.pos.z)).toBeLessThan(2.1);
  });
});

describe('v4.4 P2: a wedged-Phase rollback is at most 1.5 m, by a continuous sweep', () => {
  it('a row of seven overlapping dummies against a wall: the expiry never moves him more than 1.5 m', () => {
    const c = seam();
    const r = rig({ x: 0, y: 0, z: 0 }, { combat: c, level: flatLevel([P(1, -5, -1, 4.4, 5, 7, 4.6)]) });
    for (let j = 0; j < 7; j++) r.sim.add(new TrainingDummy({ id: 100 + j, pos: { x: 0, y: 0.001, z: 0.88 + j * 0.49 } }) as unknown as Actor);
    c.hold({ phased: true, allowParkour: false });
    r.run(100, { down: ['forward'] });
    const from = { ...r.p.pos };
    c.hold({ allowParkour: false });
    let worst = 0;
    for (let j = 0; j < 6; j++) {
      const a = { ...r.p.pos };
      r.step({});
      worst = Math.max(worst, Math.hypot(r.p.pos.x - a.x, r.p.pos.z - a.z));
    }
    expect(worst).toBeLessThanOrEqual(1.5 + 1e-6);
    expect(Math.hypot(r.p.pos.x - from.x, r.p.pos.z - from.z)).toBeLessThanOrEqual(1.5 + 1e-6);
  });
  it('the reviewer\'s 1.40 m diagonal probe: a solid between the 5 cm samples rejects the stored destination', () => {
    const dg = Math.SQRT1_2;
    const rr = BODY_SIZE.player.radius;
    const panel = P(1, 0.709 * dg + rr, -1, 0.721 * dg - rr - 0.8, 0.709 * dg + rr + 0.1, 5, 0.721 * dg - rr);
    const r = rig({ x: 0, y: 0, z: 0 }, { level: flatLevel([panel]) });
    r.step({});
    const to = { x: 1.4 * dg, y: r.p.pos.y, z: 1.4 * dg };
    const got = r.p.body.unwedgeTarget(to);
    expect(got === null || Math.hypot(got.x - to.x, got.z - to.z) > 0.01).toBe(true);
  });
});

describe('v4.4 H1–H3: the step order of the combat seam', () => {
  function setup(combat: PlayerCombatModule, solids: Solid[] = []) {
    const level = makeTestLevel();
    flatLevel(solids)(level);
    const sim = new Sim(level);
    const p = createPlayer({ spawn: { x: 0, y: 0, z: 0 }, yaw: 0, combat });
    sim.add(p);
    p.bindEvents(sim.events);
    return { sim, p };
  }
  it('H1: still Phase\'s body contact is in force on its first and gone on its last step (no push on activation, a push on expiry)', () => {
    let phased = false;
    const { sim, p } = setup({ update: () => ({ ...FREE, phased }) as MotorDirective, interrupt: () => {}, hud: HUD } as PlayerCombatModule);
    sim.step(inp(), dt);
    sim.add(new TrainingDummy({ id: 77, pos: { x: 0.4, y: 0, z: 0 } }) as unknown as Actor);
    phased = true;
    sim.step(inp(), dt);
    expect(Math.abs(p.pos.x)).toBeLessThan(0.01); // (untargetable this very step: not pushed)
    expect(p.stealth().untargetable).toBe(true);
    p.pos.x = 0;
    phased = false;
    sim.step(inp(), dt);
    expect(Math.abs(p.pos.x)).toBeGreaterThan(0.05); // (targetable again this very step: pushed)
    expect(p.stealth().untargetable).toBeFalsy();
  });
  for (const damage of [1, 99])
    it(`H2: a ${damage}-damage hit taken inside update cancels the returned phaseStep — 'blocked', no move, no blink, one afterMotor`, () => {
      let armed = false;
      let answer: Snap = 'applied';
      let after = 0;
      const combat = {
        update(ctx: unknown, self: ReturnType<typeof createPlayer>) {
          if (!armed) return FREE;
          hit(self, ctx, damage);
          return { ...FREE, phaseStep: { x: 0, z: 1 } } as MotorDirective;
        },
        afterMotor(_c: unknown, self: { directive: MotorDirective }, m: MotorView) {
          if (!armed) return;
          after++;
          answer = snapOf(m);
          if (answer === 'applied') Object.assign(self.directive, { vanish: true, invulnerable: true });
        },
        tickClocks() {},
        interrupt() {},
        hud: HUD,
      } as unknown as PlayerCombatModule;
      const { sim, p } = setup(combat);
      sim.step(inp(), dt);
      armed = true;
      const z0 = p.pos.z;
      sim.step(inp(), dt);
      expect(after).toBe(1);
      expect(answer).toBe('blocked');
      expect(Math.abs(p.pos.z - z0)).toBeLessThan(0.05);
      expect(p.view().presence ?? 1).not.toBe(0);
      expect(p.stealth().untargetable).toBeFalsy();
    });
  it('H3: after an applied Phase the next update sees no snapResult (only that step\'s afterMotor did)', () => {
    let frame = 0;
    const seen: [string, number, Snap][] = [];
    const combat = {
      update(_c: unknown, _s: unknown, m: MotorView) {
        seen.push(['U', frame, snapOf(m)]);
        return { ...FREE, ...(frame === 0 ? { phaseStep: { x: 0, z: 1 } } : {}) } as MotorDirective;
      },
      afterMotor(_c: unknown, _s: unknown, m: MotorView) {
        seen.push(['A', frame, snapOf(m)]);
      },
      tickClocks() {},
      interrupt() {},
      hud: HUD,
    } as unknown as PlayerCombatModule;
    const { sim } = setup(combat);
    sim.step(inp(), dt);
    frame = 1;
    sim.step(inp(), dt);
    expect(seen).toEqual([
      ['U', 0, undefined],
      ['A', 0, 'applied'],
      ['U', 1, undefined],
      ['A', 1, undefined],
    ]);
  });
});
