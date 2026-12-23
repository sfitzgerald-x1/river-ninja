// THE LULL BY WHERE HE STANDS: the helpers and the rows of huntlull.test.ts (the full form) and huntlull*.fast.test.ts (the short one),
// as functions that take the numbers. Test-only; nothing runs on import. A file that uses a row puts the settings back after each
// (`afterEach(putBack)`).
import { expect } from 'vitest';
import type { Vec3 } from '../../core/math';
import { FIXED_DT } from '../../core/contract';
import { HUNT_LULL, HUNT_WAVES } from './hunt';
import { at, huntField, huntWorld, Puppet } from './huntkit';
import { STEALTH } from '../shared/tuning';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const W0 = { ...HUNT_WAVES }, L0 = { ...HUNT_LULL };
export const putBack = (): void => (Object.assign(HUNT_WAVES, W0), void Object.assign(HUNT_LULL, L0));
const ON = at(0, 0, -10), DEEP = at(10, 0, -12);
type Where = { pos: Vec3; vel?: Vec3 };
type Gait = 'sneak' | 'walk' | 'run' | 'heard far';

/** Every whole lull of `seconds`: how long, how far. `plan`: where he is, by the time and by how long the lull has lasted (null: a wave). */
function lulls(plan: (t: number, inLull: number | null) => Where, o: { activation: boolean; seconds: number; lit?: boolean; gait?: Gait; clear?: boolean }) {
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
  const w = huntWorld(f.level, pl, { activation: o.activation }), out: { s: number; m: number }[] = [];
  w.run(o.seconds, undefined, () => {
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

/** both factors as the game ships them */
export function shipped(): void {
  expect([L0.lit, L0.dense]).toEqual([1, 1]);
}
/** he stands on the trail, factor 2: lit, a lull of twice `lull` s; unlit, of `lull` s */
export function onALitTrail(o: { activation: boolean; wave: number; lull: number; seconds: { lit: number; dark: number } }): void {
  Object.assign(HUNT_WAVES, { wave: o.wave, lull: o.lull, lullTravel: 1e9 });
  HUNT_LULL.lit = 2;
  const lit = lulls(still(ON), { activation: o.activation, seconds: o.seconds.lit, lit: true }), dark = lulls(still(ON), { activation: o.activation, seconds: o.seconds.dark });
  say('lit', lit), say('unlit', dark);
  near(lit, 2 * o.lull), near(dark, o.lull);
}
/** he walks the lit trail at 6 m/s, factor 2: twice `travel` m; with HUNT_LULL.travel off `travel` m */
export function itsMetres(o: { activation: boolean; wave: number; travel: number; seconds: { both: number; secondsOnly: number } }): void {
  Object.assign(HUNT_WAVES, { wave: o.wave, lull: 100, lullTravel: o.travel });
  HUNT_LULL.lit = 2;
  const walk = (t: number) => {
    const u = (t * 6) % 240, up = u < 120;
    return { pos: at(0, 0, up ? -60 + u : 180 - u), vel: at(0, 0, up ? 6 : -6) };
  };
  const both = lulls(walk, { activation: o.activation, seconds: o.seconds.both, lit: true });
  HUNT_LULL.travel = false;
  const secondsOnly = lulls(walk, { activation: o.activation, seconds: o.seconds.secondsOnly, lit: true });
  say('walking, both', both), say('walking, seconds only', secondsOnly);
  for (const [r, m] of [[both, 2 * o.travel], [secondsOnly, o.travel]] as const) {
    expect(r.length).toBeGreaterThanOrEqual(1);
    for (const q of r) expect(Math.abs(q.m - m)).toBeLessThanOrEqual(0.4);
  }
}
/** deep in dense growth, factor 0.5: heard, half of `lull` s; by the gaits of `gaits` more than `lull` − 7 s; heard on the trail `lull` s */
export function deepInDenseGrowth(o: { activation: boolean; wave: number; lull: number; gaits: readonly ('run' | 'walk' | 'sneak')[]; seconds: { heard: number; gait: number; trail: number } }): void {
  Object.assign(HUNT_WAVES, { wave: o.wave, lull: o.lull, lullTravel: 1e9 });
  HUNT_LULL.dense = 0.5;
  const go = (gait: Gait, seconds: number) => lulls(still(DEEP), { activation: o.activation, gait, clear: true, seconds });
  const NAMES = { run: 'deep, as loud and as plain as a runner', walk: 'deep, walking', sneak: 'deep, sneaking' };
  const heard = go('heard far', o.seconds.heard), others = o.gaits.map((g) => ({ g, r: go(g, o.seconds.gait) })), trail = lulls(still(ON), { activation: o.activation, gait: 'heard far', seconds: o.seconds.trail });
  say('deep, heard far', heard);
  for (const { g, r } of others) say(NAMES[g], r);
  say('trail, heard far', trail);
  near(heard, o.lull / 2), near(trail, o.lull);
  for (const { r } of others) expect(r.length).toBeGreaterThanOrEqual(1);
  for (const { r } of others) for (const q of r) (expect(q.s).toBeGreaterThan(o.lull - 7), expect(q.s).toBeLessThanOrEqual(o.lull + 2 * FIXED_DT));
}
/** the first `on` s of the lull on the lit trail (factor 2), then beside it */
export function changeOfGround(o: { activation: boolean; wave: number; lull: number; on: number; seconds: number }): void {
  Object.assign(HUNT_WAVES, { wave: o.wave, lull: o.lull, lullTravel: 1e9 });
  HUNT_LULL.lit = 2;
  const r = lulls((t, inLull) => (t < 2 ? still(ON)(t) : { pos: inLull === null || inLull < o.on ? ON : at(3.4, 0, -10) }), { activation: o.activation, seconds: o.seconds, lit: true });
  say('trail, then beside it', r);
  near(r, o.on + (o.lull - o.on / 2), 3 * FIXED_DT);
}
