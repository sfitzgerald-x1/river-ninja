// WAVES AND LULLS (the Mechanics Lead's ruling fa15f931 on the real forest's rows): the pack attacks in a WAVE of up to
// `wave` telegraph starts (hunt-wide ≥ 2.5 s apart; a cancelled or missed attempt and a killed teller count), then FALLS
// BACK — every striker a shadow, no telegraph starts — for a LULL that ends after `lull` s or once he has travelled
// `lullTravel` m since the wave's last start; then the next wave by ordinary marked arrivals. One row per clause.
import { afterEach, describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { HUNT_STAND, HUNT_WAVES } from './hunt';
import { at, huntField, huntWorld, Puppet } from './huntkit';
import type { PhantomActor } from './phantom';
import { PHANTOM } from '../shared/tuning';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const BACKSTOP = 120_000;
const DEFAULTS = { ...HUNT_WAVES };
afterEach(() => Object.assign(HUNT_WAVES, DEFAULTS));

/** A busy hunt: a spacing-9 field, the player circling (or standing / walking straight), every hunter's telegraph logged
 *  with the controller's phase AT that start (the event precedes the stamp), the strikers counted on every lull step. */
function hunt(plan: (t: number) => { pos: Vec3; vel?: Vec3 }, seconds: number) {
  const f = huntField({ spacing: 9, glade: false });
  const pl = new Puppet(plan(0).pos);
  pl.hpNow = 999;
  pl.plan = plan;
  const w = huntWorld(f.level, pl, { activation: true });
  const tells: { t: number; by: number; phase: string; wave: number }[] = [];
  const lulls: { from: number; to: number; travel: number }[] = [];
  const wakeT = new Map<number, number>();
  let strikersInLull = 0, drawnInLull = 0, lullSteps = 0, lullFrom = -1, lastXZ: Vec3 | null = null, travel = 0;
  w.sim.events.on('enemyTelegraph', (e: B) => {
    const c = w.ctl();
    tells.push({ t: w.sim.time, by: e.enemyId, phase: c?.phase ?? '-', wave: c?.stats.waves ?? 0 });
  });
  w.run(seconds, undefined, () => {
    const c = w.ctl();
    for (const h of w.hunters) if (!wakeT.has(h.id) && h.huntRole() !== 'asleep') wakeT.set(h.id, (h as B).huntWakeT);
    if (!c?.active) return;
    if (c.phase === 'lull') {
      if (lullFrom < 0) {
        lullFrom = w.sim.time;
        travel = 0;
        lastXZ = { ...pl.pos };
      } else {
        travel += Math.hypot(pl.pos.x - lastXZ!.x, pl.pos.z - lastXZ!.z);
        lastXZ = { ...pl.pos };
        lullSteps++;
        strikersInLull += w.hunters.filter((h) => h.huntRole() === 'striker' && h.huntLiving()).length;
        drawnInLull = Math.max(drawnInLull, w.hunters.filter((h) => (h as B).huntDrawn).length);
      }
    } else if (lullFrom >= 0) {
      lulls.push({ from: lullFrom, to: w.sim.time, travel });
      lullFrom = -1;
    }
  });
  return { w, pl, tells, lulls, wakeT, strikersInLull, drawnInLull, lullSteps, stats: w.ctl()!.stats };
}
const circle = (r: number, om: number, cz: number) => (t: number) => {
  if (t < 2) return { pos: at(0, 0, -30 + t * 10), vel: at(0, 0, 10) };
  const u = t - 2;
  return { pos: { x: Math.sin(u * om) * r, y: 0, z: cz + Math.cos(u * om) * r }, vel: { x: Math.cos(u * om) * r * om, y: 0, z: -Math.sin(u * om) * r * om } };
};

describe('THE HUNT: waves and lulls', () => {
  for (const wave of [3, 2])
    it(`A WAVE is at most ${wave} telegraph starts, NO START inside a lull, and in a lull every striker has FALLEN BACK to a shadow (drawn ≤ 4)`, () => {
      HUNT_WAVES.wave = wave;
      HUNT_WAVES.lull = 8;
      HUNT_WAVES.lullTravel = 1e9; // (time only: the circle's travel would end each lull early)
      const r = hunt(circle(6, 0.7, -10), 45);
      const perWave = new Map<number, number>();
      for (const e of r.tells) perWave.set(e.wave, (perWave.get(e.wave) ?? 0) + 1);
      console.log(`[hunt waves ${wave}] telegraphs ${r.tells.length} in ${r.stats.waves} waves [${[...perWave.values()].join(' ')}], lulls ${r.stats.lulls} (${r.lulls.map((l) => (l.to - l.from).toFixed(2)).join(' ')} s), strikers on lull steps ${r.strikersInLull}, drawn ≤ ${r.drawnInLull}`);
      expect(r.stats.lulls).toBeGreaterThanOrEqual(2);
      expect(r.tells.filter((e) => e.phase === 'lull')).toEqual([]);
      for (const n of perWave.values()) expect(n).toBeLessThanOrEqual(wave);
      expect(r.strikersInLull).toBe(0);
      expect(r.drawnInLull).toBeGreaterThan(0);
      expect(r.drawnInLull).toBeLessThanOrEqual(4);
    }, BACKSTOP);
  it('A LULL ENDS ON TIME: standing still (no travel), each lull lasts `lull` s to the step, then the next wave starts by marked arrivals', () => {
    HUNT_WAVES.wave = 3;
    HUNT_WAVES.lull = 8;
    HUNT_WAVES.lullTravel = 30;
    const r = hunt((t) => (t < 2 ? { pos: at(0, 0, -30 + t * 10), vel: at(0, 0, 10) } : { pos: at(0, 0, -10) }), 45);
    console.log(`[hunt lull time] lulls ${r.lulls.map((l) => `${(l.to - l.from).toFixed(3)} s / ${l.travel.toFixed(1)} m`).join(' · ')}`);
    expect(r.lulls.length).toBeGreaterThanOrEqual(2);
    for (const l of r.lulls) expect(Math.abs(l.to - l.from - 8)).toBeLessThanOrEqual(FIXED_DT + 1e-9);
    // after every lull: a telegraph again (the hunt resumes)
    for (const l of r.lulls.slice(0, -1)) expect(r.tells.some((e) => e.t >= l.to)).toBe(true);
  }, BACKSTOP);
  it('A LULL ENDS ON TRAVEL: walking straight at 6 m/s, each lull ends once he has gone `lullTravel` m (30 m: about 5 s), before its time (16 s)', () => {
    HUNT_WAVES.wave = 2;
    HUNT_WAVES.lull = 16;
    HUNT_WAVES.lullTravel = 30;
    // back and forth along a 120 m line (no jumps)
    const r = hunt((t) => {
      const u = (t * 6) % 240, fwd = u < 120;
      return { pos: at(fwd ? -60 + u : 180 - u, 0, -10), vel: at(fwd ? 6 : -6, 0, 0) };
    }, 40);
    console.log(`[hunt lull travel] lulls ${r.lulls.map((l) => `${(l.to - l.from).toFixed(2)} s / ${l.travel.toFixed(1)} m`).join(' · ')}`);
    expect(r.lulls.length).toBeGreaterThanOrEqual(1);
    for (const l of r.lulls) {
      expect(l.to - l.from).toBeLessThan(16);
      expect(l.travel).toBeGreaterThanOrEqual(30 - 6 * FIXED_DT - 1e-6);
      expect(l.travel).toBeLessThan(30 + 6 * 2 * FIXED_DT + 1e-6);
    }
  }, BACKSTOP);
  it('THE FLOORS hold through waves: no telegraph within 0.8 s of its hunter\'s wake, no cut within 1.4 s of it (a hunter woken in a lull too)', () => {
    HUNT_WAVES.wave = 2;
    HUNT_WAVES.lull = 8;
    HUNT_WAVES.lullTravel = 30;
    const r = hunt(circle(9, -0.55, -15), 45);
    let early = 0, earlyCut = 0, inLullWoken = 0;
    for (const e of r.tells) if (e.t - (r.wakeT.get(e.by) ?? -99) < 0.8 - 1e-9) early++;
    for (const x of r.pl.hits) if (x.t - (r.wakeT.get(x.by) ?? -99) < 1.4 - 1e-9) earlyCut++;
    for (const [, t] of r.wakeT) if (r.lulls.some((l) => t >= l.from && t < l.to)) inLullWoken++;
    console.log(`[hunt floors] ${r.tells.length} telegraphs, ${r.pl.hits.length} cuts, woken ${r.wakeT.size} (${inLullWoken} in a lull): early telegraphs ${early}, early cuts ${earlyCut}`);
    expect(r.tells.length).toBeGreaterThan(4);
    expect(early).toBe(0);
    expect(earlyCut).toBe(0);
  }, BACKSTOP);
  it('A JUMP IS NOT TRAVEL: a lull is not ended early by a respawn-sized jump (120 m in one step)', () => {
    HUNT_WAVES.wave = 2;
    HUNT_WAVES.lull = 8;
    HUNT_WAVES.lullTravel = 30;
    // standing still, jumped 120 m away and back every 3 s
    const r = hunt((t) => (t < 2 ? { pos: at(0, 0, -30 + t * 10), vel: at(0, 0, 10) } : { pos: at(Math.floor(t / 3) % 2 ? 40 : -40, 0, -10) }), 40);
    console.log(`[hunt lull jump] lulls ${r.lulls.map((l) => `${(l.to - l.from).toFixed(2)} s / ${l.travel.toFixed(1)} m`).join(' · ')}`);
    expect(r.lulls.length).toBeGreaterThanOrEqual(1);
    for (const l of r.lulls) expect(Math.abs(l.to - l.from - 8)).toBeLessThanOrEqual(FIXED_DT + 1e-9);
  }, BACKSTOP);
  for (const hitAt of [-1, 0.1, 0.3])
    it(`THE PUNISH WINDOW: after its cut resolves a hunter stands its FULL recovery (${PHANTOM.recover} s), materialised and targetable, before it phases — the wave's end${hitAt >= 0 ? ` and a hit ${hitAt} s into the recovery` : ''} never shortening it`, () => {
      HUNT_WAVES.wave = 1; // (every start ends its wave: the striker's cut always resolves inside a lull)
      HUNT_WAVES.lull = 8;
      HUNT_WAVES.lullTravel = 1e9;
      const f = huntField({ spacing: 9, glade: false });
      const pl = new Puppet(at(0, 0, -30));
      pl.hpNow = 999;
      pl.plan = circle(6, 0.7, -10);
      const w = huntWorld(f.level, pl, { activation: true });
      const prev = new Map<number, string>();
      const open = new Map<number, number>();
      const hitDone = new Set<number>();
      const wins: number[] = [];
      w.run(40, undefined, () => {
        for (const h of w.hunters) {
          const sq = (h as B).debug().seq as string, was = prev.get(h.id);
          prev.set(h.id, sq);
          if (was === 'leap' && sq === 'recover' && !h.isDead()) open.set(h.id, w.sim.time); // (a cut resolved: not a leap called off)
          const t0 = open.get(h.id);
          if (t0 === undefined) continue;
          if (hitAt >= 0 && !hitDone.has(h.id) && w.sim.time - t0 >= hitAt) {
            hitDone.add(h.id);
            h.receiveHit({ attackerId: pl.id, damage: 1, kind: 'slash', knockback: { x: 0, y: 0, z: 0 }, pos: { ...pl.pos } } as never, w.sim.context(undefined as never, FIXED_DT));
          }
          const v = h.view() as B;
          if (h.isDead() || !(v.presence === undefined || v.presence >= 1) || v.untargetable) {
            wins.push(w.sim.time - t0);
            open.delete(h.id);
          }
        }
      });
      console.log(`[hunt punish window${hitAt >= 0 ? ` hit at ${hitAt}` : ''}] ${wins.length} cuts: hittable ${wins.map((x) => x.toFixed(2)).join(' ')} s`);
      expect(wins.length).toBeGreaterThan(1);
      for (const x of wins) expect(x).toBeGreaterThanOrEqual(PHANTOM.recover - FIXED_DT - 1e-9);
    }, BACKSTOP);
  it('THE STAND (HUNT_STAND.after 1.5 s): after its recovery a hunter stays on foot, hittable, 1.5 s more — a lull cannot cut it short — and starts NO strike from it', () => {
    HUNT_WAVES.wave = 1;
    HUNT_WAVES.lull = 8;
    HUNT_WAVES.lullTravel = 1e9;
    const S0 = HUNT_STAND.after;
    HUNT_STAND.after = 1.5;
    try {
      const f = huntField({ spacing: 9, glade: false });
      const pl = new Puppet(at(0, 0, -30));
      pl.hpNow = 999;
      pl.plan = circle(6, 0.7, -10);
      const w = huntWorld(f.level, pl, { activation: true });
      const prev = new Map<number, string>();
      const open = new Map<number, number>();
      const wins: number[] = [];
      const early: string[] = [];
      w.sim.events.on('enemyTelegraph', (e: B) => {
        const t0 = open.get(e.enemyId);
        if (t0 !== undefined && w.sim.time < t0 + PHANTOM.recover + 1.5 - 1e-9) early.push(`#${e.enemyId} ${(w.sim.time - t0).toFixed(2)} s after its cut`);
      });
      w.run(40, undefined, () => {
        for (const h of w.hunters) {
          const sq = (h as B).debug().seq as string, was = prev.get(h.id);
          prev.set(h.id, sq);
          if (was === 'leap' && sq === 'recover' && !h.isDead()) open.set(h.id, w.sim.time);
          const t0 = open.get(h.id);
          if (t0 === undefined) continue;
          const v = h.view() as B;
          if (h.isDead() || !(v.presence === undefined || v.presence >= 1) || v.untargetable) {
            wins.push(w.sim.time - t0);
            open.delete(h.id);
          }
        }
      });
      console.log(`[hunt stand 1.5] ${wins.length} cuts: hittable ${wins.map((x) => x.toFixed(2)).join(' ')} s · strikes inside a stand: ${early.length}`);
      expect(wins.length).toBeGreaterThan(1);
      for (const x of wins) expect(x).toBeGreaterThanOrEqual(PHANTOM.recover + 1.5 - FIXED_DT - 1e-9);
      expect(early).toEqual([]);
    } finally {
      HUNT_STAND.after = S0;
    }
  }, BACKSTOP);
  it('A WAVE COUNTS STARTS: a teller killed in its tell still counts (the wave ends on its start, not its cut)', () => {
    HUNT_WAVES.wave = 2;
    HUNT_WAVES.lull = 8;
    HUNT_WAVES.lullTravel = 1e9;
    const f = huntField({ spacing: 9, glade: false });
    const pl = new Puppet(at(0, 0, -30));
    pl.hpNow = 999;
    pl.plan = circle(6, 0.7, -10);
    const w = huntWorld(f.level, pl, { activation: true });
    const kills: number[] = [];
    let phaseAfter2nd = '';
    let n = 0, firstTeller = -1;
    w.sim.events.on('enemyTelegraph', (e: B) => {
      if (++n === 1) firstTeller = e.enemyId;
    });
    w.run(30, undefined, () => {
      if (firstTeller >= 0 && !kills.length) {
        // killed on the step its tell opened (between steps, as a player's cut lands)
        const h = w.hunters.find((q) => q.id === firstTeller) as PhantomActor;
        kills.push(h.id);
        (h as B).health.damage(999);
        (h as B).die(w.sim.context(undefined as never, FIXED_DT), false);
      }
      if (n >= 2 && !phaseAfter2nd) phaseAfter2nd = w.ctl()!.phase;
      return !!phaseAfter2nd;
    });
    console.log(`[hunt wave counts] first teller #${kills[0]} killed in its tell; after the 2nd start the phase is ${phaseAfter2nd}`);
    expect(kills.length).toBe(1);
    expect(phaseAfter2nd).toBe('lull');
  }, BACKSTOP);
});
