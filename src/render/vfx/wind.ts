// ONE WIND for everything that drifts: snow, petals, pollen, leaves, smoke, a scarf at rest. The user: "the winds particle effects
// that oscillate back and forth feels unnatural, the wind direction should just wander over the course of the game instead".
//
// Its velocity is a pure function of game time: the same time gives the same wind, at any frame rate and in any order of asking, so
// everyone who reads it agrees without being wired together. A run taken up again blows on from where it was (`windStartsAt`). Its direction is a smoothed random walk: it wanders over minutes, repeats nothing and never
// snaps back. Its strength is calm, with a soft gust now and then.
//
// MOVE THINGS BY A `WindDrift` of their own, never by velocity × time: it is the way the air has really come, added up. (Velocity × clock moves
// everything at once when the wind changes, and by more the longer the game has run.)

export interface Wind {
  /** Velocity of the air (m/s, world XZ), its speed, and how much of that is a gust (0 calm … 1). */
  x: number; z: number; speed: number; gust: number;
}

/** Seconds between the turns of the walk, and the most it turns from one to the next (rad). */
const TURN_S = 40, TURN = 1.15;
/** The calm speed (m/s) and how far it breathes; what a full gust adds. */
const CALM = 0.42, BREATH = 0.14, GUST = 0.75;
const BREATH_S = 23, GUST_S = 6.5;

/** A fixed hash in [0, 1). */
const hash = (n: number, k: number) => { let h = Math.imul(n | 0, 0x27d4eb2d) ^ Math.imul(k + 101, 0x165667b1); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
/** A uniform cubic B-spline through the neighbourhood of four values: smooth in value, slope and curvature. */
const spline = (a: number, b: number, c: number, d: number, t: number) => { const u = 1 - t, t2 = t * t, t3 = t2 * t; return (u * u * u * a + (3 * t3 - 6 * t2 + 4) * b + (3 * (t + t2 - t3) + 1) * c + t3 * d) / 6; };

// (45 hours of turns, laid out once; after that it blows on straight.)
const walk = new Float64Array(4096); walk[0] = hash(0, 1) * Math.PI * 2; for (let i = 1; i < walk.length; i++) walk[i] = walk[i - 1] + (hash(i, 1) * 2 - 1) * TURN;
const turn = (i: number) => walk[Math.min(walk.length - 1, Math.max(0, i))];
const over = (time: number, every: number, f: (i: number) => number) => { const s = Math.max(0, time) / every, i = Math.floor(s); return spline(f(i - 1), f(i), f(i + 1), f(i + 2), s - i); };
const breath = (i: number) => hash(i, 2) * 2 - 1, puff = (i: number) => (hash(i, 3) > 0.8 ? 1 : 0);

const velocity = (time: number, out: { x: number; z: number; speed: number; gust: number }) => {
  const heading = over(time, TURN_S, turn), gust = Math.min(1, over(time, GUST_S, puff) * 1.5), speed = CALM + BREATH * over(time, BREATH_S, breath) + GUST * gust;
  out.x = Math.sin(heading) * speed; out.z = Math.cos(heading) * speed; out.speed = speed; out.gust = gust;
};

// How far the air comes in one whole second of the wind's course, and its velocity at both ends: a pure function of that second, kept for the
// last SEGS asked for (a fixed store: nothing grows as it draws). Within a second, the curve that meets both velocities. Whoever asks can at
// most push another's seconds out of the store, to be worked out again: never change them.
const SEGS = 64, seg = new Float64Array(6 * SEGS), segOf = new Float64Array(SEGS).fill(-1), v = { x: 0, z: 0, speed: 0, gust: 0 };
const second = (s: number) => {
  const slot = s % SEGS, i = 6 * slot; if (segOf[slot] === s) return i;
  let x = 0, z = 0; for (let k = 0; k <= 8; k++) { velocity(s + k / 8, v); if (k % 8 === 0) { seg[i + 2 + k / 4] = v.x; seg[i + 3 + k / 4] = v.z; } const w = k === 0 || k === 8 ? 1 : k % 2 ? 4 : 2; x += v.x * w; z += v.z * w; }
  seg[i] = x / 24; seg[i + 1] = z / 24; segOf[slot] = s; return i;
};
/** How far it has come `u` (0..1) into the second `s`. */
const within = (s: number, u: number, axis: 0 | 1) => { const i = second(s) + axis, u2 = u * u, u3 = u2 * u; return seg[i] * (3 * u2 - 2 * u3) + seg[i + 2] * (u3 - 2 * u2 + u) + seg[i + 4] * (u3 - u2); };
const between = (a: number, b: number, axis: 0 | 1): number => {
  if (b < a) return -between(b, a, axis);
  const from = Math.floor(a), to = Math.floor(b); let d = within(to, b - to, axis) - within(from, a - from, axis);
  for (let s = from; s < to; s++) d += seg[second(s) + axis];
  return d;
};

// Bound both clocks independently. Even finite save data can be so large that adding 1 never advances.
const seconds = (t: number) => t >= 0 && t <= 0x7fffffff ? t : 0;
let start = 0, course = 0;
/** Where in its course the wind is at game time 0 (s): the time a saved run had come to, so that a reload does not turn it. */
export function windStartsAt(time: number) { start = seconds(time); course++; }

/** The wind at game time `time` (s), written into `out`. It only reads: whoever asks, on whatever clock, changes nothing for anyone else. */
export function windAt(time: number, out: Wind = { x: 0, z: 0, speed: 0, gust: 0 }): Wind { velocity(start + seconds(time), out); return out; }

/** A stretch of time longer than this (s) that nobody watched is left out, never caught up in one frame. */
const SKIP = 32;
/** THE WAY THE AIR HAS COME (m, world XZ), from an origin of no meaning: move a field of things by it. Each field keeps its own, so no other
 *  clock (a portrait's, a preview's) can move it. An older time gives what it was then, and coming back gives the same again. */
export class WindDrift {
  x = 0; z = 0;
  private at = 0; private of = -1;
  /** Bring it to game time `time` (s). */
  to(time: number) {
    const t = start + seconds(time);
    if (this.of === course && Math.abs(t - this.at) <= SKIP) { this.x += between(this.at, t, 0); this.z += between(this.at, t, 1); }
    this.at = t; this.of = course; return this;
  }
}

/** For things that must come down on a fixed spot: `out[2k], out[2k+1]` (k up to 60) = where (XZ, from its landing spot) a thing is now that lands in
 *  k seconds. Between whole seconds interpolate linearly. It rides the true wind and is exactly 0 as it lands. Pure, like the wind itself. */
export function windBeforeLanding(time: number, out: Float32Array): Float32Array {
  const t = start + seconds(time), s = Math.floor(t), u = t - s, x0 = within(s, u, 0), z0 = within(s, u, 1);
  for (let k = 0, x = 0, z = 0; k < out.length / 2; k++) {
    out[2 * k] = x0 - (x + within(s + k, u, 0)); out[2 * k + 1] = z0 - (z + within(s + k, u, 1));
    const i = second(s + k); x += seg[i]; z += seg[i + 1];
  }
  return out;
}
