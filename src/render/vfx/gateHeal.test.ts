import { describe, expect, it } from 'vitest';
import { Rng } from '../../core/math';
import type { Level } from '../../core/contract';
import { GateHeal, HealPuff, RISE } from './gateHeal';

const solid = (id: number, tag: string, x: number, z: number, hx: number, hz: number, top: number) =>
  ({ id, material: 'stone', tag, box: { min: { x: x - hx, y: 78, z: z - hz }, max: { x: x + hx, y: top, z: z + hz } } });
// The palace forecourt's own layout, and a lantern of somewhere else.
const lamps = [[-12.3, 926], [-12.3, 930], [12.3, 926], [12.3, 930], [-3.5, 920], [3.5, 920]];
const solids = [solid(1, 'forecourt-basin', -10, 931, 0.8, 0.5, 78.9), ...lamps.map(([x, z], i) => solid(2 + i, 'lantern-post', x, z, 0.15, 0.15, 80)),
  solid(9, 'lantern-post', 0, 700, 0.15, 0.15, 80), solid(10, 'garden-stone', -8, 931, 0.4, 0.4, 78.5)] as unknown as Level['solids'];
const heal = { gateId: 8, pos: { x: 0, y: 77.5, z: 931.75 }, amount: 3 };

function rig(level: Level['solids'] | undefined = solids) {
  const fx = new GateHeal(), rand = new Rng(5), puffs: { x: number; y: number; z: number; kind: HealPuff; s: number; t: number }[] = [];
  fx.setSolids(level);
  const step = (t: number) => fx.step(t, rand, (x, y, z, kind, s) => puffs.push({ x, y, z, kind, s, t }));
  return { fx, puffs, step, of: (...k: HealPuff[]) => puffs.filter(p => k.includes(p.kind)) };
}

describe('the full heal at the Shogun\'s doors', () => {
  it('raises ink off the basin\'s own water, inside its rim, thinning over RISE, then stops', () => {
    const { fx, puffs, step, of } = rig();
    fx.begin(heal, 10);
    for (let i = 0; i <= 60 * RISE + 2; i++) step(10 + i / 60);
    const water = of(HealPuff.Splash, HealPuff.Strand, HealPuff.Bead);
    for (const p of water) { expect(p.y).toBeCloseTo(78.86, 9); expect(Math.abs(p.x + 10)).toBeLessThanOrEqual(0.68 + 1e-9); expect(Math.abs(p.z - 931)).toBeLessThanOrEqual(0.38 + 1e-9); }
    const strands = of(HealPuff.Strand);
    expect(strands.length).toBeGreaterThan(50); expect(strands[0].s).toBeCloseTo(1, 6); expect(strands[strands.length - 1].s).toBeLessThan(0.05);
    expect(fx.active).toBe(false);
    const n = puffs.length; step(12.5); expect(puffs.length).toBe(n);
  });
  it('flares each of the forecourt\'s six lamps once, at the lamp, and no lantern of another place', () => {
    const { fx, step, of } = rig();
    fx.begin(heal, 0);
    for (let i = 0; i < 120; i++) step(i / 60);
    const at = of(HealPuff.Flare).map(p => [p.x, p.z]);
    expect(at).toHaveLength(6); expect(new Set(at.map(String))).toEqual(new Set(lamps.map(String)));
    for (const p of of(HealPuff.Flare)) expect(p.y).toBeCloseTo(79.4, 9);
  });
  it('with no basin in the level it rises where the heal is; a second heal starts it again; clear ends it', () => {
    const { fx, step, of } = rig([]);
    fx.begin(heal, 0); step(0);
    expect(of(HealPuff.Strand)[0].x).toBeCloseTo(0, 0); expect(of(HealPuff.Flare)).toHaveLength(0);
    step(1); fx.begin(heal, 1); step(1); expect(of(HealPuff.Splash)).toHaveLength(32);
    fx.clear(); const n = of(HealPuff.Strand).length; step(1.5); expect(of(HealPuff.Strand)).toHaveLength(n);
  });
});
