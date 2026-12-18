// SHOGUN-PRESENCE B: his footwork's PUBLISHED velocity. A glide move places him kinematically (his `vel` stays 0 for
// physics); his VIEW publishes the displacement actually applied each tick ÷ dt, so the renderer can bank the step:
// the integral of the published `vel` over the move equals the move's displacement (± 2 cm), and its direction matches
// `footwork` ('sidestep' lateral to his facing, 'backstep' away from the player, 'dashIn' toward, 'hop' to a new angle).
import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { COMBAT } from '../../shared/tuning';
import { MASTER_AI } from './master';
import { at, engage, setupReal } from './testkit';

type W = ReturnType<typeof setupReal>;
type Priv = {
  setState(s: string): void;
  onPlayerSwing(ctx: unknown, p: unknown, combo: number): void;
  startDashTell(ctx: unknown, tp: unknown): boolean;
  startHop(ctx: unknown): boolean;
  reactCd: number;
  dashCd: number;
  swingsSinceStep: number;
  cooldown: number;
  debugStartAttack(k: string, c: unknown): boolean;
};
const MR = MASTER_AI.scale * 0.45;

/** Steps while the move runs; sums the published vel × dt over every tick that began in it, and the displacement. */
function measure(w: W, active: () => boolean, maxTicks = 90) {
  const from = { ...w.master.view().pos };
  const sum = { x: 0, y: 0, z: 0 };
  let ticks = 0;
  let lastVel = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < maxTicks && active(); i++) {
    w.step(emptyInput());
    const v = w.master.view().vel;
    sum.x += v.x * FIXED_DT;
    sum.y += v.y * FIXED_DT;
    sum.z += v.z * FIXED_DT;
    lastVel = v;
    ticks++;
  }
  const to = { ...w.master.view().pos };
  w.step(emptyInput()); // the tick after the move: its published vel is back to his own
  return { from, to, sum, ticks, lastVel, after: { ...w.master.view().vel } };
}
function fresh(playerDist: number): { w: W; m: Priv } {
  const w = setupReal(at(0, 0, 6 - playerDist));
  w.run(0.05);
  engage(w);
  const m = w.master as unknown as Priv;
  m.setState('idle');
  m.cooldown = 99; // (no attack of his own interferes)
  return { w, m };
}
const footOf = (w: W) => (w.master.view() as { footwork?: string }).footwork;

describe('SHOGUN-PRESENCE B: the published velocity of his footwork', () => {
  it('a reactive SIDESTEP / BACKSTEP: ∫ vel = displacement (± 2 cm); a sidestep is lateral to his facing, a backstep away', () => {
    const reach = COMBAT.swipes[0].radius + MR;
    const seen: Record<string, number> = {};
    for (let seed = 0; seed < 12 && Object.keys(seen).length < 2; seed++) {
      const { w, m } = fresh(reach + 0.2);
      for (let k = 0; k < seed; k++) w.master.view(); // (no-op: different seeds come from the side roll below)
      m.reactCd = 0;
      m.swingsSinceStep = 9;
      const yaw0 = w.master.view().yaw;
      m.onPlayerSwing(w.ctx(), w.player, 0);
      const kind = footOf(w);
      expect(kind === 'sidestep' || kind === 'backstep').toBe(true);
      const r = measure(w, () => footOf(w) === kind);
      const d = { x: r.to.x - r.from.x, z: r.to.z - r.from.z };
      const len = Math.hypot(d.x, d.z);
      expect(len).toBeGreaterThan(1.5);
      expect(Math.hypot(r.sum.x - d.x, r.sum.z - d.z)).toBeLessThan(0.02);
      const fwd = { x: Math.sin(yaw0), z: Math.cos(yaw0) };
      const along = (d.x * fwd.x + d.z * fwd.z) / len;
      if (kind === 'sidestep') expect(Math.abs(along)).toBeLessThan(0.3);
      else expect(along).toBeLessThan(-0.7);
      // the tick after: footRecover (no glide) publishes his own vel, 0
      expect(Math.hypot(r.after.x, r.after.z)).toBeLessThan(1e-6);
      seen[kind!] = (seen[kind!] ?? 0) + 1;
      if (seed > 3 && seen.sidestep) break;
    }
    expect(seen.sidestep).toBeGreaterThan(0);
  });
  it('the DASH TELL (the crouch) travels < 3 cm, its published vel matching it, and is followed by the dash-in', () => {
    const { w, m } = fresh(MASTER_AI.foot.dash.from[0] + 0.6);
    m.dashCd = 0;
    expect(m.startDashTell(w.ctx(), w.player.pos)).toBe(true);
    const tell = measure(w, () => footOf(w) === 'dashTell');
    // (the crouch: no travel of its own — what remains is his ordinary velocity settling, published as it is)
    expect(Math.hypot(tell.to.x - tell.from.x, tell.to.z - tell.from.z)).toBeLessThan(0.03);
    expect(Math.hypot(tell.sum.x - (tell.to.x - tell.from.x), tell.sum.z - (tell.to.z - tell.from.z))).toBeLessThan(0.02);
    expect(footOf(w) === 'dashIn' || w.master.debug().state === 'chainWindup').toBe(true);
  });
  it('a DASH-IN measured from its first tick', () => {
    const { w, m } = fresh(MASTER_AI.foot.dash.from[0] + 0.6);
    m.dashCd = 0;
    m.startDashTell(w.ctx(), w.player.pos);
    for (let i = 0; i < 40 && footOf(w) === 'dashTell'; i++) w.step(emptyInput());
    expect(footOf(w)).toBe('dashIn');
    const P = { ...w.player.pos };
    const r = measure(w, () => footOf(w) === 'dashIn');
    const d = { x: r.to.x - r.from.x, z: r.to.z - r.from.z };
    const len = Math.hypot(d.x, d.z);
    expect(len).toBeGreaterThan(0.5);
    expect(Math.hypot(r.sum.x - d.x, r.sum.z - d.z)).toBeLessThan(0.02);
    const to = { x: P.x - r.from.x, z: P.z - r.from.z };
    expect((d.x * to.x + d.z * to.z) / (len * Math.hypot(to.x, to.z))).toBeGreaterThan(0.95);
  });
  it('a HOP: ∫ vel = displacement (± 2 cm), its vertical arc included (it ends on the floor)', () => {
    const { w, m } = fresh(MASTER_AI.chainRange + 0.5);
    expect(m.startHop(w.ctx())).toBe(true);
    const y0 = w.master.view().pos.y;
    const r = measure(w, () => footOf(w) === 'hop');
    const d = { x: r.to.x - r.from.x, z: r.to.z - r.from.z };
    expect(Math.hypot(d.x, d.z)).toBeGreaterThan(1);
    expect(Math.hypot(r.sum.x - d.x, r.sum.z - d.z)).toBeLessThan(0.02);
    expect(Math.abs(r.sum.y - (r.to.y - r.from.y))).toBeLessThan(0.02);
    expect(Math.abs(r.to.y - y0)).toBeLessThan(0.02);
  });
  it("his COUNTER's sidestep (a glide too) publishes its velocity: ∫ vel = displacement (± 2 cm)", () => {
    const { w, m } = fresh(2.3 + MASTER_AI.chainRange - 3.0);
    expect(m.debugStartAttack('counter', w.ctx())).not.toBe(false);
    const r = measure(w, () => w.master.debug().state === 'counterStep');
    const d = { x: r.to.x - r.from.x, z: r.to.z - r.from.z };
    expect(Math.hypot(d.x, d.z)).toBeGreaterThan(0.5);
    expect(Math.hypot(r.sum.x - d.x, r.sum.z - d.z)).toBeLessThan(0.02);
  });
});
