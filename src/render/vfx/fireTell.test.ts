import { describe, expect, it } from 'vitest';
import * as T from 'three';
import { END_FAILSAFE, FireTell, WARN_FADE } from './fireTell';
import { Stamp } from './ink';
import type { Batch } from './ink';
import type { LowFire } from './lowFire';

// The user's rule: "if the whole area is going to be flamed, then the little warning flames should appear". Wherever it will burn a small
// flame stands first; where none stands it is safe. And nothing is painted: no outline, no band, no fill.

interface Spot { x: number; y: number; z: number; w: number; h: number }
/** A burning flame as it is handed to the shader: its lean, and its room to the left and right. */
interface Lit extends Spot { lean: number; left: number; right: number }
const camera = new T.PerspectiveCamera(), tau = Math.PI * 2;
const flatGround = () => ({ y: 0, normal: { x: 0, y: 1, z: 0 } });
/** Whether the stamp shader keeps this point: inside the wedge [start, start + span) round (x, z); span 0: everything. */
const kept = (px: number, pz: number, x: number, z: number, start: number, span: number) => {
  if (!(span > 0) || span >= tau) return true;
  const rx = px - x, rz = pz - z, from = Math.cos(start) * rz - Math.sin(start) * rx, to = Math.cos(start + span) * rz - Math.sin(start + span) * rx;
  return span <= Math.PI ? from >= 0 && to <= 0 : !(to > 0 && from < 0);
};
/** One frame of it: `small` flames (those bright enough to see), the flames that `burn`, the `light` and steam (mists), and every tile used. */
function look(tell: FireTell, time: number, dt = 0, camera_: T.PerspectiveCamera = camera) {
  const small: Spot[] = [], burn: Lit[] = [], light: (Spot & { alpha: number })[] = [], tiles = new Set<number>(); let stamps = 0;
  tell.low = { add: (x: number, y: number, z: number, _seed: number, w: number, h: number, lean: number, left: number, right: number) => { burn.push({ x, y, z, w, h, lean, left, right }); } } as unknown as LowFire;
  tell.draw(time, dt, camera_, { addClipped: (m: T.Matrix4, _c: T.Color, alpha: number, tile: number, x: number, z: number, start: number, span: number) => {
    const e = m.elements, at = { x: e[12], y: e[13], z: e[14], w: Math.hypot(e[0], e[1], e[2]), h: Math.hypot(e[4], e[5], e[6]) }; stamps++; tiles.add(tile);
    if (kept(at.x, at.z, x, z, start, span)) { if (tile === Stamp.Bead) { if (alpha > 0.1) small.push(at); } else light.push({ ...at, alpha }); } return 0;
  } } as unknown as Batch);
  return { small, burn, light, tiles, stamps };
}
type Tell = Parameters<FireTell['start']>[0];
const begin = (e: object, water?: (x: number, z: number) => number, flat = false, clearTo?: Parameters<FireTell['start']>[4], ground: (x: number, z: number) => number = () => 0) => { const t = new FireTell(); t.start(e as Tell, (x, z) => ({ ...flatGround(), y: ground(x, z) }), flat, water, clearTo); return t; };
const at = (e: object, time: number) => look(begin(e), time);
// The Empress's, as mechanics publishes them.
const ring = (o: object = {}) => ({ ownerId: 7, kind: 'fireRing', radius: 8, halfWidth: 1.1, a: { x: 0, y: 0, z: 0 }, duration: 2.3, dangerStart: 0.7, hurtHeight: 0.6, startTime: 0, ...o });
const lane = (o: object = {}) => ({ ownerId: 7, kind: 'fireLine', a: { x: 0, y: 0, z: 0 }, b: { x: 0, y: 0, z: 26 }, halfWidth: 1.7, duration: 0.5, dangerStart: 0.5, hurtHeight: 0.6, startTime: 0, ...o });
const unclocked = (e: object) => { const o = { ...e } as Record<string, unknown>; delete o.startTime; return o; };
/** How far a point is from the lane's middle line (its ends round), and the ring's radius at a time. */
const off = (x: number, z: number) => Math.hypot(x, z - Math.min(26, Math.max(0, z))), radiusAt = (time: number, lit = 0.7) => 8 * (1 - (time - lit) / 1.6);
const strip: [number, number][] = []; for (let z = -1.6; z <= 27.6; z += 0.25) for (let x = -1.7; x <= 1.7; x += 0.17) if (off(x, z) <= 1.7) strip.push([x, z]);
const disc = (from: number, to: number, ok: (a: number, r: number) => boolean = () => true) => { const o: [number, number][] = []; for (let r = from; r <= to; r += 0.25) for (let k = 0; k < 72; k++) { const a = tau * (k + 0.37) / 72; if (ok(a, r)) o.push([r * Math.cos(a), r * Math.sin(a)]); } return o; };
/** The widest gap: how far the worst of these places is from the nearest flame. */
const gap = (flames: Spot[], where: [number, number][]) => Math.max(...where.map(([x, z]) => Math.min(...flames.map(f => Math.hypot(f.x - x, f.z - z)))));
/** How far the flames reach by this measure, their own width included (0.47 of it each side is all that shows). */
const reach = (flames: Spot[], d: (x: number, z: number) => number) => Math.max(...flames.map(f => Math.max(d(f.x - 0.47 * f.w, f.z), d(f.x + 0.47 * f.w, f.z))));
// Walls round her ring, as 96 rays: one ray, a sector, a jagged row. It never burns that way past the shorter of the two rays beside it.
const rays = (f: (k: number) => number) => Array.from({ length: 96 }, (_, k) => f(k));
const walls = { 'one ray': rays(k => (k === 0 ? 2 : 8)), 'a sector': rays(k => (k > 10 && k < 30 ? 3 : 8)), 'a jagged row': rays(k => [8, 6.3, 5.1, 4.4, 4, 5.5, 7.2, 8, 8, 3.6, 3.9, 8][k % 12]) };
const wallAt = (w: number[], a: number) => { const k = Math.floor((((a % tau) + tau) % tau) / (tau / 96)) % 96; return Math.min(w[k], w[(k + 1) % 96]); };
const past = (flames: Spot[], w: number[]) => Math.max(-9, ...flames.map(f => { const a = Math.atan2(f.z, f.x), wall = Math.max(wallAt(w, a - 0.01), wallAt(w, a + 0.01)); return wall < 8 ? Math.hypot(f.x, f.z) - wall : -9; }));

describe('about to burn: small flames wherever it will, and nowhere else', () => {
  it('her line: all over the strip from the first frames to the last, none past its edge or its round ends, nothing burning yet', () => {
    for (const time of [0.02, 0.1, 0.25, 0.4, 0.49]) {
      const v = at(lane(), time); expect(v.burn, `at ${time}`).toHaveLength(0); expect(gap(v.small, strip), `at ${time}`).toBeLessThan(0.75);
      for (const f of v.small) expect(off(f.x, f.z), `at ${time}`).toBeLessThan(1.7 + 0.03);
    }
  });
  it('her ring closes to its middle, so all of its disc burns in turn: small flames all over it, none past its edge, nothing burning yet', () => {
    for (const time of [0.02, 0.2, 0.45, 0.69]) {
      const v = at(ring(), time); expect(v.burn, `at ${time}`).toHaveLength(0); expect(gap(v.small, disc(0, 9.1)), `at ${time}`).toBeLessThan(1.1);
      for (const f of v.small) expect(Math.hypot(f.x, f.z), `at ${time}`).toBeLessThan(9.1 + 0.03);
    }
  });
  it.each(Object.entries(walls))('behind %s round her ring no small flame stands, at any moment; short of it they do', (_name, w) => {
    for (const time of [0.05, 0.2, 0.35, 0.5, 0.69]) {
      const v = at(ring({ reach: w }), time); expect(past(v.small, w), `at ${time}`).toBeLessThan(0.02);
      expect(gap(v.small, disc(0, 7, (a, r) => r < Math.min(wallAt(w, a - 0.05), wallAt(w, a), wallAt(w, a + 0.05)) - 0.3)), `at ${time}`).toBeLessThan(1.1);
    }
  });
  it('a wall that cuts into the ring\'s outer band: small flames right up to it, for all of that burns in its turn; none behind it', () => {
    for (const [e, wall] of [[ring(), 7.7], [ring({ radius: 2, halfWidth: 0.7 }), 1.9]] as const) for (const time of [0.1, 0.35, 0.65]) {
      const w = rays(k => (k > 20 && k < 60 ? wall : e.radius)), v = at({ ...e, reach: w }, time), inner = e.radius - e.halfWidth; expect(past(v.small, w), `at ${time}`).toBeLessThan(0.02);
      expect(gap(v.small, disc(inner, wall - 0.1, a => { const k = (((a % tau) + tau) % tau) / (tau / 96); return k > 22 && k < 58; })), `wall at ${wall}, ${time} s`).toBeLessThan(0.75);
    }
  });
  it('a wall that shuts while her ring warns: until it lights the warning keeps its whole place, then no flame burns behind the wall', () => {
    let shut = false; const clearTo = (_from: { x: number; z: number }, to: { x: number; z: number }) => { const t = 4 / to.x, z = to.z * t; return shut && to.x > 4 && Math.abs(z) < 2 ? t : 1; };
    const behind = (q: Spot[]) => q.filter(f => f.x > 4.02 && Math.abs(f.z / f.x) < 0.42).length, run = (wall: boolean, live = true) => { shut = false; const t = begin(ring({ litEvent: true, tellId: 3 }), undefined, false, clearTo); shut = wall; expect(behind(look(t, 0.5).small)).toBeGreaterThan(5); t.lit(0.7, undefined, undefined, live); let n = 0, all = 0; for (let time = 0.72; time < 1.6; time += 0.04) { const v = look(t, time, 0.04); n += behind(v.burn); all += v.burn.length; } return { n, all }; };
    expect(run(false).n).toBeGreaterThan(100); const v = run(true); expect(v.n).toBe(0); expect(v.all).toBeGreaterThan(300);
    expect(run(true, false).n, 'an owner who hurts by the published reach alone: all of it burns').toBe(run(false).n);
  });
  it('cover that is only a post, a slit or the edge of a wall never takes fire away where one can see her: every doubt goes to the fire', () => {
    const step = tau / 96, lights = (blocked: (a: number) => boolean, dark: [number, number]) => { let shut = false; const clearTo = (_f: { x: number; z: number }, to: { x: number; z: number }) => (shut && blocked(((Math.atan2(to.z, to.x) + tau) % tau) / step) ? 3.4 / 8 : 1);
      const t = begin(ring({ litEvent: true, tellId: 3 }), undefined, false, clearTo); look(t, 0.5); shut = true; t.lit(0.7, undefined, undefined, true); const n: number[] = []; for (let time = 0.72; time < 1; time += 0.04) n.push(look(t, time, 0.04).burn.filter(f => { const a = ((Math.atan2(f.z, f.x) + tau) % tau) / step; return Math.hypot(f.x, f.z) > 5 && a > dark[0] && a < dark[1]; }).length); return Math.max(...n); };
    const near = (k: number, w: number) => (a: number) => Math.abs(a - k) < w; expect(lights(near(20, 0.1), [19.1, 20.9])).toBeGreaterThan(2); // (a post on one direction)
    expect(lights(a => near(20, 0.1)(a) || near(21, 0.1)(a), [19.1, 21.9])).toBeGreaterThan(3); // (on two)
    expect(lights(a => a > 14.5 && a < 30.5 && !near(22.33, 0.05)(a), [22.1, 22.9])).toBeGreaterThan(0); // (a slit in a broad wall)
    expect(lights(a => a > 14.5 && a < 30.5, [15.3, 29.7])).toBe(0); expect(lights(a => a > 14.5 && a < 30.5, [13.5, 14.5])).toBeGreaterThan(0); // (the wall whole: dark behind it, lit up to its edges)
  });
  it('a low wall (0.75 m) beside a line, his or hers, shelters nobody for certain: in a jump he is hit over it, so it burns on behind it; one to the ceiling does', () => {
    const beside = (height: number) => (from: { x: number; y: number; z: number }, to: { x: number; y: number }) => { if (!(to.x > 0.7) || from.z < 10 || from.z > 16) return 1; const t = 0.7 / to.x; return from.y + (to.y - from.y) * t < height ? t : 1; };
    const beyond = (flat: boolean, height: number) => { const t = begin(lane(), undefined, flat, beside(height)); let n = 0; for (const time of [0.2, 0.4, 0.51, 0.55]) { const v = look(t, time); n += [...v.small, ...v.burn].filter(f => f.x > 0.75 && f.z > 11.5 && f.z < 14.5).length; } return n; };
    for (const flat of [true, false]) { expect(beyond(flat, 0.75)).toBeGreaterThan(10); expect(beyond(flat, 8)).toBe(0); }
  });
  it('a wall alongside her line shelters what is behind it: no small flame there, and no fire', () => {
    const clearTo = (from: { z: number }, to: { x: number }) => (to.x > 0 && from.z > 10 && from.z < 16 ? 0.4 : 1); // (a wall 0.68 m from its middle, on one side)
    for (const time of [0.2, 0.4, 0.52]) { const v = look(begin(lane(), undefined, false, clearTo), time), beside = [...v.small, ...v.burn].filter(f => f.z > 11.5 && f.z < 14.5); expect(beside.length).toBeGreaterThan(20); expect(Math.max(...beside.map(f => f.x))).toBeLessThan(0.7); expect(Math.min(...beside.map(f => f.x))).toBeLessThan(-1.3); }
  });
  it('no outline, no band and no fill on the ground: small flames and soft light alone, more of both as it comes nearer', () => {
    for (const [e, end] of [[lane(), 0.49], [ring(), 0.69]] as const) {
      for (const time of [0.02, 0.2, end]) for (const tile of at(e, time).tiles) expect([Stamp.Bead, Stamp.Mist]).toContain(tile);
      const early = at(e, 0.02), late = at(e, end), glow = (v: typeof early) => v.light.reduce((sum, q) => sum + q.alpha * q.w * q.h, 0);
      expect(late.small.length).toBeGreaterThan(early.small.length); expect(glow(late)).toBeGreaterThan(1.1 * glow(early));
    }
  });
});

describe('over water deeper than 5 cm her fire does not burn', () => {
  const deep = (x: number) => (x > 2 ? 0.4 : x < -6 ? 0.01 : NaN); // (deep for x > 2; a film of 1 cm for x < -6)
  it('her ring: only steam over the deep part, before and after it lights; on a film it burns', () => {
    const before = look(begin(ring(), deep), 0.4), after = look(begin(ring(), deep), 1);
    expect(before.small.filter(f => f.x > 3.3)).toHaveLength(0); expect(after.burn.filter(f => f.x > 3.3)).toHaveLength(0); expect(before.light.filter(q => q.x > 3.3).length).toBeGreaterThan(0);
    expect(before.small.filter(f => f.x < -6.5).length).toBeGreaterThan(20); expect(after.burn.filter(f => f.x < -5).length).toBeGreaterThan(5); expect(after.burn.filter(f => f.x < -6.2).length, 'on the film itself').toBeGreaterThan(5);
  });
  it('her line over it is quenched; the Shogun\'s, which water does not stop, burns on', () => {
    const across = { a: { x: -10, y: 0, z: 0 }, b: { x: 12, y: 0, z: 0 }, halfWidth: 1.4 };
    for (const time of [0.3, 0.52]) { const wet = (flat: boolean) => { const v = look(begin(lane(across), deep, flat), time); return [...v.small, ...v.burn].filter(f => f.x > 3.5).length; }; expect(wet(false)).toBe(0); expect(wet(true)).toBeGreaterThan(20); }
  });
  it('a deep channel only 0.8 m wide across her line stays free of flames, though both its banks burn', () => {
    const channel = (_x: number, z: number) => (z > 11.5 && z < 12.3 ? 0.4 : NaN);
    for (const time of [0.05, 0.2, 0.4, 0.52]) {
      const v = look(begin(lane(), channel), time), all = [...v.small, ...v.burn]; expect(all.filter(f => f.z > 11.62 && f.z < 12.18), `at ${time}`).toHaveLength(0);
      expect(all.filter(f => f.z > 10.3 && f.z < 11.5).length).toBeGreaterThan(3); expect(all.filter(f => f.z > 12.3 && f.z < 13.5).length).toBeGreaterThan(3);
    }
  });
});

describe('burning: it burns where it hurts, no wider and no higher', () => {
  it('her line: flames over the whole strip, none reaching past its edge, none higher than 0.6 m but for a few cm of tip', () => {
    for (const time of [0.5, 0.55, 0.65]) {
      const v = at(lane(), time); expect(v.small).toHaveLength(0); expect(gap(v.burn, strip)).toBeLessThan(1.05); expect(reach(v.burn, off)).toBeLessThan(1.7 + 0.01);
      for (const f of v.burn) expect(f.y + f.h).toBeLessThan(0.7);
    }
  });
  it('the Shogun\'s line ends square where a wall stops it: no flame\'s width past either end, along or across the picture', () => {
    for (const b of [{ x: 12, y: 0, z: 0 }, { x: 0, y: 0, z: 12 }]) { const v = look(begin(lane({ b, halfWidth: 1.4 }), undefined, true), 0.52); expect(v.burn.length).toBeGreaterThan(100); for (const f of v.burn) for (const k of [-0.47, 0.47]) { const u = b.x ? f.x + k * f.w : f.z; expect(u).toBeGreaterThan(-0.01); expect(u).toBeLessThan(12.01); } }
  });
  it('her ring as it closes: flames across its whole band and no wider, outward or inward', () => {
    for (const time of [0.7, 0.9, 1.5, 2]) {
      const v = at(ring(), time), r = radiusAt(time); expect(v.small).toHaveLength(0); expect(gap(v.burn, disc(Math.max(0, r - 1.1), r + 1.1)), `at ${time}`).toBeLessThan(0.75);
      expect(reach(v.burn, Math.hypot), `at ${time}`).toBeLessThan(r + 1.1 + 0.01); for (const f of v.burn) { expect(Math.hypot(f.x, f.z)).toBeGreaterThan(r - 1.1); expect(f.y + f.h).toBeLessThan(0.7); }
    }
  });
  it('closed in, her ring burns as a whole disc through its last tick (it still hurts there), and is gone a tick later', () => {
    for (const time of [2.2, 2.3]) { const v = at(ring(), time), R = radiusAt(time) + 1.1; expect(gap(v.burn, disc(0, R)), `at ${time}`).toBeLessThan(0.65); expect(reach(v.burn, Math.hypot)).toBeLessThan(R + 0.01); }
    const gone = at(ring(), 2.3 + 1 / 60); expect(gone.burn).toHaveLength(0); expect(gone.stamps).toBe(0);
  });
  it.each(Object.entries(walls))('behind %s round her ring nothing burns', (_name, w) => { for (const time of [0.8, 1.1, 1.5, 1.9, 2.3]) expect(past(at(ring({ reach: w }), time).burn, w), `at ${time}`).toBeLessThan(0.02); });
  it('a wall 1 m away on one side: at its last tick the disc burns out to that wall there, and its full 1.1 m elsewhere', () => {
    const w = rays(k => (k > 90 || k < 6 ? 0.6 : 8)), v = at(ring({ reach: w }), 2.3); expect(past(v.burn, w)).toBeLessThan(0.02);
    expect(gap(v.burn, disc(0, 1.05, (a, r) => r < Math.min(wallAt(w, a - 0.05), wallAt(w, a + 0.05))))).toBeLessThan(0.65);
  });
});

describe('when it lights: with the mechanics, never before', () => {
  const burns = (t: FireTell, time: number, dt = 0) => look(t, time, dt).burn.length > 0, told = { litEvent: true, tellId: 3 };
  it('by its clock: at dangerStart exactly', () => { for (const e of [lane(), ring()]) { expect(burns(begin(e), e.dangerStart - 0.001)).toBe(false); expect(burns(begin(e), e.dangerStart)).toBe(true); } });
  it('her line hurts on one step: it flares for a moment, then is gone (the patches burn on)', () => { for (const [time, lit] of [[0.3, false], [0.499, false], [0.5, true], [0.55, true]] as const) expect(burns(begin(lane()), time), `at ${time}`).toBe(lit); expect(at(lane(), 0.75).stamps).toBe(0); });
  it('announced, without a start time: never lit on its own, however long; lit on its event', () => {
    const t = begin(unclocked(ring(told))); for (let k = 0; k < 120; k++) { const v = look(t, k / 60, 1 / 60); expect(v.burn, `tick ${k}`).toHaveLength(0); expect(v.small.length, `tick ${k}`).toBeGreaterThan(100); }
    t.lit(2); expect(burns(t, 2 + 1 / 60, 1 / 60)).toBe(true);
  });
  it('announced, on render frames of 250 ms: lit on the frame of its event', () => { const t = begin(unclocked(lane(told))); for (const time of [0, 0.25, 0.5, 0.75]) expect(burns(t, time, time ? 0.25 : 0), `at ${time}`).toBe(false); t.lit(1); expect(burns(t, 1, 0.25)).toBe(true); });
  it('announced and late: the small flames hold over the whole disc until it lights, and it closes from there', () => {
    const t = begin(ring(told)); for (const time of [0.69, 0.71, 1, 1.5]) { const v = look(t, time); expect(v.burn, `at ${time}`).toHaveLength(0); expect(gap(v.small, disc(0, 9.1)), `at ${time}`).toBeLessThan(1.1); expect(t.warningAt(time)).toBe(true); }
    t.lit(1.5); expect(burns(t, 1.5)).toBe(true); const v = look(t, 2.3); expect(reach(v.burn, Math.hypot)).toBeLessThan(5.11); expect(gap(v.burn, disc(2.9, 5.1))).toBeLessThan(0.75); // (half way in, 0.8 s after it lit)
  });
  it('called off, it never burns: its small flames fade out and it is gone', () => { const t = begin(ring(told)); look(t, 0.6); t.drop(0.6, true); t.lit(0.65); const v = look(t, 0.7); expect(v.burn).toHaveLength(0); expect(v.stamps).toBeGreaterThan(0); expect(look(t, 0.6 + WARN_FADE + 0.01).stamps).toBe(0); });
  it('without a tell id nothing can announce it: by its clock', () => { expect(burns(begin(ring({ litEvent: true })), 0.75)).toBe(true); });
  it('announced, under hit stop: it burns until its owner says it is over, past its planned end; gone the frame after', () => {
    const t = begin(ring({ litEvent: true, tellId: 9 })); for (const time of [1, 2, 3, 4]) look(t, time); t.lit(4.033333); // (its planned end: 5.633333)
    for (const time of [5.6, 5.633333, 5.64]) expect(burns(t, time), `at ${time}`).toBe(true); t.ended(); expect(burns(t, 5.65)).toBe(true); expect(look(t, 5.666667).stamps + look(t, 5.666667).burn.length).toBe(0);
    const lost = begin(ring({ litEvent: true, tellId: 9 })); look(lost, 1); lost.lit(1); expect(burns(lost, 2.6 + END_FAILSAFE - 0.01)).toBe(true); expect(burns(lost, 2.6 + END_FAILSAFE + 0.02)).toBe(false); // (that word never came)
  });
  it('her line once it has struck: its flames sink within 0.22 s', () => { const t = begin(lane(told)), tall = (v: ReturnType<typeof look>) => Math.max(0, ...v.burn.map(f => f.h)); look(t, 0.4); t.lit(0.5); t.ended(); const first = tall(look(t, 0.5)), later = tall(look(t, 0.65)); expect(first).toBeGreaterThan(0.4); expect(later).toBeGreaterThan(0); expect(later).toBeLessThan(0.7 * first); expect(look(t, 0.73).burn).toHaveLength(0); });
});

// Sol on ce785934: the flames kept the height of the edge they were placed from, the middle of a ring always counted as dry, a wall that shut
// during the warning went unseen, and the guard only knew the old stamps.
describe('every flame stands on the ground that burns, at that ground\'s own height', () => {
  const slope = (x: number) => 0.5 * x, on = (f: Spot, low: number, high: number) => { const d = f.y - slope(f.x); expect(d, `at ${f.x.toFixed(2)}, ${f.z.toFixed(2)}`).toBeGreaterThanOrEqual(low); expect(d).toBeLessThanOrEqual(high); };
  it('her line across a slope of 50 %: neither sunk nor floating, none on ground more than 0.6 m below its base, and no part of the rest bare', () => {
    const wide = lane({ halfWidth: 1.7 }), burnt = strip.filter(([x]) => slope(x) > -0.6 + 0.08); expect(burnt.length).toBeLessThan(strip.length);
    for (const time of [0.1, 0.4]) { const v = look(begin(wide, undefined, false, undefined, slope), time); for (const f of v.small) { on(f, 0, 1.15); expect(slope(f.x)).toBeGreaterThanOrEqual(-0.6 - 1e-6); } expect(gap(v.small, burnt), `at ${time}`).toBeLessThan(0.75); }
    const v = look(begin(wide, undefined, false, undefined, slope), 0.52); expect(v.burn.length).toBeGreaterThan(150); for (const f of v.burn) { on(f, 0, 0.1); expect(slope(f.x)).toBeGreaterThanOrEqual(-0.6 - 1e-6); } expect(gap(v.burn, burnt)).toBeLessThan(1.05);
  });
  it('her ring on a slope, all the way in: on its ground, and only as far up and down as her fire reaches', () => {
    for (const time of [0.3, 0.7, 1.2, 1.8, 2.2, 2.3]) { const v = look(begin(ring(), undefined, false, undefined, slope), time); for (const f of v.small) on(f, 0, 1.15); for (const f of v.burn) on(f, 0, 0.1); for (const f of [...v.small, ...v.burn]) { expect(slope(f.x)).toBeGreaterThanOrEqual(-0.61); expect(slope(f.x)).toBeLessThanOrEqual(1.81); } }
  });
  it('a pool 40 cm deep in the middle of her ring: not one flame over it, to the last tick; its banks burn', () => {
    const pool = (x: number, z: number) => (Math.hypot(x, z) < 0.6 ? 0.4 : NaN); for (const time of [0.2, 0.6, 1.9, 2.2, 2.3]) { const v = look(begin(ring(), pool), time), all = [...v.small, ...v.burn]; expect(all.length).toBeGreaterThan(5); expect(Math.min(...all.map(f => Math.hypot(f.x, f.z))), `at ${time}`).toBeGreaterThanOrEqual(0.6); }
    expect(gap(look(begin(ring(), pool), 2.3).burn, disc(0.65, 1.05))).toBeLessThan(0.65);
  });
  it('the ground is asked once: drawing it, on a slope, asks nothing more', () => {
    for (const e of [lane(), ring()]) { let asked = 0; const t = new FireTell(); t.start(e as Tell, x => { asked++; return { ...flatGround(), y: 0.2 * x }; }); const once = asked; expect(once).toBeGreaterThan(100); for (let k = 0; k < 20; k++) look(t, k * 0.12); expect(asked).toBe(once); }
  });
});

describe('a wall that shuts during the warning', () => {
  const told = { litEvent: true, tellId: 3 };
  it('across her line: it lights only on her side of it, on the very frame it lights', () => {
    const t = begin(lane(told)); expect(look(t, 0.4).small.some(f => f.z > 20)).toBe(true); t.lit(0.5, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 10 }); t.ended();
    for (const time of [0.5, 0.55, 0.65]) { const v = look(t, time), to = v.burn.map(f => f.z); expect(to.length).toBeGreaterThan(60); expect(Math.max(...to)).toBeLessThanOrEqual(10 + 1.7); expect(Math.max(...to)).toBeGreaterThan(10.5); expect(gap(v.burn, strip.filter(([, z]) => z < 10))).toBeLessThan(1.05); }
  });
  it('right in front of her: what is left of it burns round its start alone', () => { const t = begin(lane(told)); look(t, 0.4); t.lit(0.5, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }); const v = look(t, 0.5); expect(v.burn.length).toBeGreaterThan(5); for (const f of v.burn) expect(Math.hypot(f.x, f.z)).toBeLessThan(1.8); });
  it('beside her line: what is behind it stays dark as it lights', () => {
    let shut = false; const t = begin(lane(told), undefined, false, (_from, to) => (shut && to.x > 0 ? 0.4 : 1)); expect(Math.max(...look(t, 0.4).small.map(f => f.x))).toBeGreaterThan(1.3); shut = true; t.lit(0.5); const v = look(t, 0.5); expect(Math.max(...v.burn.map(f => f.x))).toBeLessThan(0.69); expect(Math.min(...v.burn.map(f => f.x))).toBeLessThan(-1.2);
  });
});

describe('the drawn flame itself, as wide as the shader makes it and as far as it leans, never leaves what burns', () => {
  // Its quad is 1.7 times its width; it leans in a straight line from foot to tip; and it is torn off at its room to either side (lowFire.ts).
  const views = [0, 0.7, 1.5708, 2.4, 3.6, 5.1].map(yaw => { const c = new T.PerspectiveCamera(); c.rotation.set(-0.3, yaw, 0, 'YXZ'); c.updateMatrixWorld(true); return c; });
  const drawn = (v: Lit[], cam: T.Camera) => { const r = new T.Vector3(1, 0, 0).applyQuaternion(cam.quaternion), out: [number, number][] = []; for (const f of v) for (const k of [0, 0.25, 0.5, 0.75, 1]) for (const e of [-0.85, -0.4, 0, 0.4, 0.85]) { const t = Math.min(f.right, Math.max(-f.left, f.lean * k + e * f.w)); out.push([f.x + r.x * t, f.z + r.z * t]); } return out; };
  it('at a blocked sector of her ring: no part of any flame behind the wall, from any side', () => {
    for (const cam of views) for (const w of Object.values(walls)) for (const time of [0.8, 1.5, 2.1, 2.3]) {
      const v = look(begin(ring({ reach: w })), time, 0, cam); expect(v.burn.length).toBeGreaterThan(5);
      for (const [x, z] of drawn(v.burn, cam)) { const a = Math.atan2(z, x), wall = Math.max(wallAt(w, a - 0.012), wallAt(w, a + 0.012)); if (wall < 8) expect(Math.hypot(x, z), `at ${time}`).toBeLessThanOrEqual(wall + 0.02); }
    }
  });
  it('at the square ends of the Shogun\'s line, and along both its sides', () => {
    for (const cam of views) for (const b of [{ x: 12, y: 0, z: 0 }, { x: 5, y: 0, z: 9 }]) { const L = Math.hypot(b.x, b.z), dx = b.x / L, dz = b.z / L, v = look(begin(lane({ b, halfWidth: 1.4 }), undefined, true), 0.52, 0, cam); expect(v.burn.length).toBeGreaterThan(80);
      for (const [x, z] of drawn(v.burn, cam)) { const u = x * dx + z * dz; expect(u).toBeGreaterThanOrEqual(-0.001); expect(u).toBeLessThanOrEqual(L + 0.001); expect(Math.abs(x * dz - z * dx)).toBeLessThanOrEqual(1.4 + 0.001); } }
  });
});

it('costs no more than the effects have room for, on any tick, whatever the walls', () => {
  let stamps = 0, flames = 0;
  for (const w of [undefined, ...Object.values(walls), rays(k => (k % 2 ? 2 : 8)), rays(k => 3 + 5 * Math.abs(Math.sin(k * 0.7)))]) for (let tick = 0; tick <= 138; tick += 3) { const v = at(ring(w ? { reach: w } : {}), tick / 60); stamps = Math.max(stamps, v.stamps); flames = Math.max(flames, v.burn.length); }
  for (let tick = 0; tick < 42; tick++) { const v = at(lane(), tick / 60); stamps = Math.max(stamps, v.stamps); flames = Math.max(flames, v.burn.length); }
  expect(stamps).toBeLessThanOrEqual(2600); expect(flames).toBeLessThanOrEqual(800); // (measured: 2143 and 672; the low fire holds 1500)
});
