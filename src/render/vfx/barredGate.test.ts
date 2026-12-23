import { describe, expect, it } from 'vitest';
import { Rng } from '../../core/math';
import type { Level } from '../../core/contract';
import { GateDust, GatePuff } from './barredGate';

// A 6 m bar along x, its foot at y 2, its top at y 5.
const bar = { min: { x: 10, y: 2, z: 5 }, max: { x: 16, y: 5, z: 5.4 } };
const gates = [{ id: 3, bar: [bar], court: { min: { x: 0, y: 1.5, z: 6 }, max: { x: 26, y: 5, z: 30 } }, groups: [1] }] as Level['barredGates'];
const lift = (extra: object = {}) => ({ gateId: 3, pos: { x: 13, y: 3.5, z: 5.2 }, liftIn: 1.2, ...extra });

function rig() {
  const dust = new GateDust(), rand = new Rng(5), puffs: { x: number; y: number; z: number; kind: GatePuff; s: number; t: number }[] = [];
  dust.setGates(gates);
  let now = 0;
  const step = (t: number) => { now = t; dust.step(t, rand, (x, y, z, kind, s) => puffs.push({ x, y, z, kind, s, t: now })); };
  return { dust, puffs, step };
}

describe('a barred gate lifting: the ink dust off its bar', () => {
  it('bursts off the bar\'s whole foot and flecks off its top at the lift, trickles through liftIn (thinning), settles as it clears, then stops', () => {
    const { dust, puffs, step } = rig();
    dust.begin(lift(), 0);
    step(0);
    const burst = puffs.filter(p => p.kind === GatePuff.Burst), top = puffs.filter(p => p.kind === GatePuff.Top);
    expect(burst.length).toBe(14); // every 0.45 m along its 6 m
    for (const p of burst) { expect(p.y).toBeCloseTo(2.12, 6); expect(p.z).toBeCloseTo(5.2, 6); expect(p.x).toBeGreaterThanOrEqual(10.6 - 1e-9); expect(p.x).toBeLessThanOrEqual(15.4 + 1e-9); }
    expect(Math.max(...burst.map(p => p.x)) - Math.min(...burst.map(p => p.x))).toBeCloseTo(4.8, 6); // its whole length (ends inset)
    expect(top.length).toBe(8); for (const p of top) expect(p.y).toBe(5);
    for (let k = 1; k < 72; k++) step(k / 60); // to 1.183 s
    const trickle = puffs.filter(p => p.kind === GatePuff.Trickle);
    expect(trickle.length).toBeGreaterThanOrEqual(14);
    for (const p of trickle) { expect(p.y).toBeCloseTo(2.12, 6); expect(p.x).toBeGreaterThanOrEqual(10); expect(p.x).toBeLessThanOrEqual(16); }
    expect(trickle[0].s).toBeGreaterThan(0.9); expect(trickle.at(-1)!.s).toBeLessThan(0.15); // thinning toward the clear
    expect(puffs.filter(p => p.kind === GatePuff.Settle)).toHaveLength(0);
    step(1.2);
    expect(puffs.filter(p => p.kind === GatePuff.Settle)).toHaveLength(8);
    expect(dust.active).toBe(false);
    const n = puffs.length; step(1.5); expect(puffs.length).toBe(n);
  });
  it('a restored gate (a resume or restore: drawn already open) raises no dust; a second event for a lifting gate restarts nothing', () => {
    const r = rig();
    r.dust.begin(lift({ restored: true }), 0); r.step(0); r.step(0.5);
    expect(r.puffs).toHaveLength(0); expect(r.dust.active).toBe(false);
    r.dust.begin(lift(), 0); r.step(0); r.dust.begin(lift(), 0.3); r.step(0.3);
    expect(r.puffs.filter(p => p.kind === GatePuff.Burst)).toHaveLength(14); // one burst
  });
  it('an unknown gate (a fake event) dusts a 3 m foot under its centre; clear() ends it', () => {
    const r = rig();
    r.dust.begin(lift({ gateId: 99 }), 0); r.step(0);
    const burst = r.puffs.filter(p => p.kind === GatePuff.Burst);
    expect(burst.length).toBeGreaterThan(4);
    for (const p of burst) { expect(Math.abs(p.x - 13)).toBeLessThanOrEqual(1.5 + 1e-9); expect(p.y).toBeCloseTo(2.12, 6); }
    r.dust.clear(); const n = r.puffs.length; r.step(0.5); expect(r.puffs.length).toBe(n);
  });
});
