// THE HUNT TRIAL's two options (trial-only; rn/trial-hunt): ?hunt=a and ?hunt=b differ EXACTLY in the stand — a striker's
// on-foot time after its cut (a: its 1.1 s recovery + 3 s; b: its 1.1 s recovery) — and in nothing else.
import { afterEach, describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../core/contract';
import { HUNT_PUNISH, HUNT_SNARE, HUNT_STAND, HUNT_WAVES } from './hunt';
import { applyHuntTrial } from './huntTrial';
import { at, huntField, huntWorld, Puppet } from './huntkit';
import { PHANTOM } from '../shared/tuning';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const BACKSTOP = 120_000;
const W0 = { ...HUNT_WAVES }, P0 = { ...HUNT_PUNISH }, S0 = { ...HUNT_STAND }, N0 = { ...HUNT_SNARE };
afterEach(() => {
  Object.assign(HUNT_WAVES, W0);
  Object.assign(HUNT_PUNISH, P0);
  Object.assign(HUNT_STAND, S0);
  Object.assign(HUNT_SNARE, N0);
});
const tunables = () => JSON.stringify({ w: HUNT_WAVES, p: HUNT_PUNISH, s: HUNT_STAND });

/** A busy hunt under the option: every resolved cut's on-foot window (from its leap's end to the hunter's first step
 *  phased, untargetable or dead), and a per-step trace of every hunter (position, role, sequence) and every event. */
function play(option: 'a' | 'b') {
  applyHuntTrial(new URLSearchParams(`hunt=${option}`));
  const f = huntField({ spacing: 9, glade: false });
  const pl = new Puppet(at(0, 0, -30));
  pl.hpNow = 999;
  pl.plan = (t: number) => {
    if (t < 2) return { pos: at(0, 0, -30 + t * 10), vel: at(0, 0, 10) };
    const u = t - 2, r = 6, om = 0.7;
    return { pos: { x: Math.sin(u * om) * r, y: 0, z: -10 + Math.cos(u * om) * r }, vel: { x: Math.cos(u * om) * r * om, y: 0, z: -Math.sin(u * om) * r * om } };
  };
  const w = huntWorld(f.level, pl, { activation: true });
  const prev = new Map<number, string>(), open = new Map<number, number>();
  const wins: number[] = [];
  const trace: string[] = [];
  let firstCut = -1;
  w.run(60, undefined, () => {
    const row: string[] = [];
    for (const h of w.hunters) {
      const sq = (h as B).debug().seq as string, was = prev.get(h.id);
      prev.set(h.id, sq);
      if (was === 'leap' && sq === 'recover' && !h.isDead()) {
        open.set(h.id, w.sim.time);
        if (firstCut < 0) firstCut = w.sim.time;
      }
      const t0 = open.get(h.id);
      const v = h.view() as B;
      if (t0 !== undefined && (h.isDead() || !(v.presence === undefined || v.presence >= 1) || v.untargetable)) {
        wins.push(w.sim.time - t0);
        open.delete(h.id);
      }
      row.push(`${h.id}:${h.pos.x},${h.pos.y},${h.pos.z}:${h.huntRole()}:${sq}`);
    }
    trace.push(row.join(';'));
  });
  const events = w.log.map((e: B) => `${e.step}:${e.type}`);
  return { wins, trace, events, firstCut, tun: tunables() };
}

describe('THE HUNT TRIAL: ?hunt=a against ?hunt=b', () => {
  it('the switch: a = waves 2 / 22 s / 45 m, stand 3 s, hold on; b = the same with stand 0; absent = a; only `hunt=` asks for 6 pips', () => {
    const a = applyHuntTrial(new URLSearchParams('hunt=a'));
    const ta = tunables();
    expect(a).toEqual({ option: 'a', startPips: 6 });
    expect({ ...HUNT_WAVES }).toEqual({ ...HUNT_WAVES, wave: 2, lull: 22, lullTravel: 45 });
    expect(HUNT_STAND.after).toBe(3);
    expect(HUNT_PUNISH.on).toBe(true);
    const b = applyHuntTrial(new URLSearchParams('hunt=b'));
    expect(b).toEqual({ option: 'b', startPips: 6 });
    expect(HUNT_STAND.after).toBe(0);
    expect(tunables()).toBe(ta.replace('"after":3', '"after":0'));
    expect(applyHuntTrial(new URLSearchParams(''))).toEqual({ option: 'a', startPips: null });
    expect(HUNT_SNARE.on).toBe(false);
    applyHuntTrial(new URLSearchParams('hunt=a&trip=1'));
    expect(HUNT_SNARE.on).toBe(true);
    applyHuntTrial(new URLSearchParams('hunt=a'));
    expect(HUNT_SNARE.on).toBe(false);
    expect(tunables()).toBe(ta);
  });
  it('the play: a striker stands 4.1 s after its cut under a, 1.1 s under b; the two hunts are identical up to the first cut\'s recovery end', () => {
    const A = play('a'), B = play('b');
    const firstDiff = A.trace.findIndex((r, k) => r !== B.trace[k]);
    const evDiff = A.events.findIndex((e, k) => e !== B.events[k]);
    const recEnd = A.firstCut + PHANTOM.recover;
    const med = (xs: number[]) => [...xs].sort((p, q) => p - q)[Math.floor(xs.length / 2)];
    console.log(`[trial] a: ${A.wins.length} cuts, on foot ${A.wins.map((x) => x.toFixed(2)).join(' ')} s (median ${med(A.wins).toFixed(2)})`);
    console.log(`[trial] b: ${B.wins.length} cuts, on foot ${B.wins.map((x) => x.toFixed(2)).join(' ')} s (median ${med(B.wins).toFixed(2)})`);
    console.log(`[trial] first cut resolved at ${A.firstCut.toFixed(3)} s (b: ${B.firstCut.toFixed(3)}); traces first differ at ${(firstDiff * FIXED_DT).toFixed(3)} s, events at step ${evDiff}; the recovery ends at ${recEnd.toFixed(3)} s`);
    expect(A.firstCut).toBeGreaterThan(0);
    expect(B.firstCut).toBe(A.firstCut);
    expect(A.wins.length).toBeGreaterThan(1);
    expect(B.wins.length).toBeGreaterThan(1);
    for (const x of A.wins) expect(x).toBeGreaterThanOrEqual(PHANTOM.recover + 3 - FIXED_DT - 1e-9);
    for (const x of B.wins) expect(x).toBeGreaterThanOrEqual(PHANTOM.recover - FIXED_DT - 1e-9);
    expect(med(B.wins)).toBeLessThan(PHANTOM.recover + 0.5);
    // identical until the stand begins to matter (the first cut's recovery end)
    expect(firstDiff * FIXED_DT).toBeGreaterThanOrEqual(recEnd - FIXED_DT - 1e-9);
  }, BACKSTOP);
});
