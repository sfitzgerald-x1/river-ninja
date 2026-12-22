import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { Sim } from '../../core/sim';
import { createPlayer } from '../../mechanics/player';
import { BANK, BANKS, PICTURE, scriptInput, scriptStart, spinKit, spinLevel, type SpinRule, type SpinScript } from './spinDemo';
const env = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const world = (rule: SpinRule) => { const sim = new Sim(spinLevel()); const p = createPlayer({ spawn: { x: 0, y: 0, z: 0 }, yaw: 0, combat: spinKit(() => rule).combat }); sim.add(p); return { sim, p }; };
/** one scripted try from a standstill (or running at a bank); the peak of his feet and whether he stood on a top of `h` */
function run(w: ReturnType<typeof world>, s: SpinScript, at?: { x: number; h: number; from: number }): { peak: number; stood: boolean; tick: number } {
  const { sim, p } = w; p.respawn({ x: at?.x ?? 0, y: 0, z: at ? BANK.z0 - at.from : 0 }, sim.context(emptyInput(), FIXED_DT));
  let peak = 0, tick = 0, stand = 0;
  for (let t = scriptStart(s); t < 200; t++) { sim.step(scriptInput(s, t, p, 0, !!at && t >= 0), FIXED_DT); if (p.pos.y > peak) { peak = p.pos.y; tick = t; } stand = t > 0 && p.motor.grounded ? stand + 1 : 0; if (at && stand >= 6 && p.pos.y > at.h - 0.1) return { peak, stood: true, tick }; if (stand > 20) break; }
  return { peak, stood: false, tick };
}
/** A random key sequence, with or without the attack key. */
function sequences(seed: number, atk: boolean): () => SpinScript {
  let s = seed;
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647), ri = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  return () => {
    const double = ri(16, 60);
    if (!atk) return { attack: [], double };
    const k = rnd(), rel = ri(-1, 12);
    const a: [number, number][] = k < 0.8 ? [[rel - ri(20, 45), rel]] : [];
    if (k > 0.35) { const q = Math.max(rel + 2, double + ri(-6, 8)); a.push([q, q + (rnd() < 0.8 ? ri(18, 32) : ri(1, 6))]); }
    if (k >= 0.8 && rnd() < 0.5) a.unshift([ri(1, 6), ri(7, 10)]);
    return { attack: a, double };
  };
}
const N = env.LONG === '1' ? 4000 : 700;
const best = (rule: SpinRule, atk: boolean) => { const w = world(rule), next = sequences(9, atk); let peak = 0; for (let i = 0; i < N; i++) peak = Math.max(peak, run(w, next()).peak); return peak; };
const landings = (rule: SpinRule, atk: boolean) => { const w = world(rule), next = sequences(23, atk); return BANKS.map((b) => { let ok = 0; for (let i = 0; i < N; i++) if (run(w, next(), { x: b.x, h: b.h, from: [0.9, 1.5, 2.5, 3.5, 5][i % 5] }).stood) ok++; return ok; }); };

describe('the air spin demo', () => {
  it('the picture: each column reaches the height written under it', () => {
    for (const c of PICTURE) expect(run(world('today'), c.script).peak, c.title).toBeCloseTo(c.feet, 1);
  });
  it('without the attack key: 3.83 m at most, and no bank is stood on', () => {
    const peak = best('today', false);
    expect(peak).toBeGreaterThan(3.7);
    expect(peak).toBeLessThan(3.9);
    expect(landings('today', false)).toEqual([0, 0, 0]);
  }, 120_000);
  it("today's rule: the two lower banks are landed on", () => {
    const [low, mid] = landings('today', true);
    expect(low).toBeGreaterThan(50);
    expect(mid).toBeGreaterThan(10);
  }, 120_000);
  it('the spin falling-only: well under today, a little over the plain double jump', () => {
    const peak = best('spin', true);
    expect(peak).toBeGreaterThan(3.9);
    expect(peak).toBeLessThan(4.8);
  }, 120_000);
  it('the spin and the air swipe falling-only: the plain double jump again, and no bank', () => {
    expect(best('both', true)).toBeLessThan(3.9);
    expect(landings('both', true)).toEqual([0, 0, 0]);
  }, 120_000);
});
