// THE LULL BY WHERE HE STANDS (HUNT_LULL; the Mechanics Lead, 2026-12-22: the thick bamboo is to push the player onto the paths): on a
// lit trail the hunt rests longer, at full depth in dense growth and noticed it rests less. Both factors are 1 by default.
import { afterEach, describe, expect, it } from 'vitest';
import type { Vec3 } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { HUNT_LULL, HUNT_WAVES } from './hunt';
import { at, huntField, huntWorld, Puppet } from './huntkit';
import { STEALTH } from '../shared/tuning';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const W0 = { ...HUNT_WAVES }, L0 = { ...HUNT_LULL };
afterEach(() => (Object.assign(HUNT_WAVES, W0), void Object.assign(HUNT_LULL, L0)));
const ON = at(0, 0, -10), DEEP = at(10, 0, -12);
type Where = { pos: Vec3; vel?: Vec3 };

/** Every whole lull of 60 s: how long, how far. `plan`: where he is, by the time and by how long the lull has lasted (null: a wave). */
function lulls(plan: (t: number, inLull: number | null) => Where, o: { lit?: boolean; gait?: 'sneak' | 'walk' | 'run' | 'heard far'; seconds?: number; clear?: boolean } = {}) {
  const f = huntField({ spacing: 9, glade: false }) as B;
  f.hunt.denseOffTrail = true;
  // (no hunter's post within 8 m of where he stands: seen there only by the shadows round him)
  if (o.clear) f.level.spawns.enemies = f.level.spawns.enemies.filter((e: B) => Math.hypot(e.pos.x - DEEP.x, e.pos.z - DEEP.z) > 8);
  if (o.lit) f.level.paths[0].main = true;
  const pl = new Puppet(plan(0, null).pos);
  pl.hpNow = 9999;
  // (what the real player publishes in dense growth, by his gait: STEALTH.dense)
  const D = STEALTH.dense, seen = { sneak: D.seenSneak, walk: D.seenWalk, run: D.seenRun, 'heard far': D.seenRun };
  if (o.gait) pl.stealth = () => ({ sneaking: false, hidden: true, hiddenRange: seen[o.gait!], noiseRadius: o.gait === 'run' ? D.noiseRun : o.gait === 'heard far' ? 30 : 0 }) as B;
  let since: number | null = null, gone = 0, last: Vec3 = { ...pl.pos };
  pl.plan = (t) => plan(t, since === null ? null : t - since);
  const w = huntWorld(f.level, pl, { activation: true }), out: { s: number; m: number }[] = [];
  w.run(o.seconds ?? 60, undefined, () => {
    const c = w.ctl();
    if (!c?.active) return;
    if (c.phase === 'lull') {
      if (since === null) (since = w.sim.time), (gone = 0);
      else gone += Math.hypot(pl.pos.x - last.x, pl.pos.z - last.z);
    } else if (since !== null) (out.push({ s: w.sim.time - since, m: gone }), (since = null));
    last = { ...pl.pos };
  });
  return out;
}
const say = (name: string, r: { s: number; m: number }[]) => console.log(`[lull] ${name}: ${r.map((q) => `${q.s.toFixed(2)} s / ${q.m.toFixed(1)} m`).join(' · ')}`);
const still = (pos: Vec3) => (t: number) => (t < 2 ? { pos: at(0, 0, -30 + t * 10), vel: at(0, 0, 10) } : { pos });
const near = (r: { s: number }[], s: number, slack = 2 * FIXED_DT) => {
  expect(r.length).toBeGreaterThanOrEqual(1);
  for (const q of r) expect(Math.abs(q.s - s), `${q.s} s, not ${s}`).toBeLessThanOrEqual(slack + 1e-9);
};

describe('THE LULL BY WHERE HE STANDS', () => {
  it('both factors are 1 as shipped', () => expect([L0.lit, L0.dense]).toEqual([1, 1]));

  it('ON A LIT TRAIL, factor 2: an 8 s lull lasts 16 s; on an unlit one 8 s', () => {
    Object.assign(HUNT_WAVES, { wave: 2, lull: 8, lullTravel: 1e9 });
    HUNT_LULL.lit = 2;
    const lit = lulls(still(ON), { lit: true }), dark = lulls(still(ON));
    say('lit', lit), say('unlit', dark);
    near(lit, 16), near(dark, 8);
  }, 120_000);

  it('its metres too: walking the lit trail at 6 m/s, 30 m become 60 m; `travel` off: 30 m', () => {
    Object.assign(HUNT_WAVES, { wave: 2, lull: 100, lullTravel: 30 });
    HUNT_LULL.lit = 2;
    const walk = (t: number) => {
      const u = (t * 6) % 240, up = u < 120;
      return { pos: at(0, 0, up ? -60 + u : 180 - u), vel: at(0, 0, up ? 6 : -6) };
    };
    const both = lulls(walk, { lit: true });
    HUNT_LULL.travel = false;
    const secondsOnly = lulls(walk, { lit: true });
    say('walking, both', both), say('walking, seconds only', secondsOnly);
    for (const [r, m] of [[both, 60], [secondsOnly, 30]] as const) {
      expect(r.length).toBeGreaterThanOrEqual(1);
      for (const q of r) expect(Math.abs(q.m - m)).toBeLessThanOrEqual(0.4);
    }
  }, 120_000);

  it('DEEP IN DENSE GROWTH, factor 0.5: heard, the 22 s lull lasts 11 s; otherwise only the hunter that has just cut him still sees him, for a few seconds (the shadows pace 13 m off, a runner is seen and heard at 12 there): 15 s and more; heard on the trail: 22 s', () => {
    Object.assign(HUNT_WAVES, { wave: 2, lull: 22, lullTravel: 1e9 });
    HUNT_LULL.dense = 0.5;
    const go = (gait: 'sneak' | 'walk' | 'run' | 'heard far') => lulls(still(DEEP), { gait, clear: true, seconds: 75 });
    const heard = go('heard far'), run = go('run'), walk = go('walk'), sneak = go('sneak'), trail = lulls(still(ON), { gait: 'heard far', seconds: 75 });
    say('deep, heard far', heard), say('deep, as loud and as plain as a runner', run), say('deep, walking', walk), say('deep, sneaking', sneak), say('trail, heard far', trail);
    near(heard, 11), near(trail, 22);
    for (const r of [run, walk, sneak]) expect(r.length).toBeGreaterThanOrEqual(1);
    for (const q of [...run, ...walk, ...sneak]) (expect(q.s).toBeGreaterThan(15), expect(q.s).toBeLessThanOrEqual(22 + 2 * FIXED_DT));
  }, 240_000);

  it('A CHANGE OF GROUND resets nothing: 4 s on the lit trail (factor 2), then beside it at the ordinary rate: 4 + 6 = 10 s', () => {
    Object.assign(HUNT_WAVES, { wave: 2, lull: 8, lullTravel: 1e9 });
    HUNT_LULL.lit = 2;
    const r = lulls((t, inLull) => (t < 2 ? still(ON)(t) : { pos: inLull === null || inLull < 4 ? ON : at(3.4, 0, -10) }), { lit: true });
    say('trail, then beside it', r);
    near(r, 10, 3 * FIXED_DT);
  }, 120_000);
});
