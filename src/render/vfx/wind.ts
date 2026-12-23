// ONE WIND for everything that drifts: snow, petals, pollen, leaves, smoke, a scarf at rest. The user: "the winds particle effects
// that oscillate back and forth feels unnatural, the wind direction should just wander over the course of the game instead".
//
// A pure function of game time: the same time gives the same wind, at any frame rate and in any order of asking, so everyone who reads
// it agrees without being wired together. Its direction is a smoothed random walk: it wanders over minutes, repeats nothing and never
// snaps back. Its strength is calm, with a soft gust now and then.
//
// MOVE THINGS BY `drift`, never by velocity × time: `drift` is the way the air has really come, added up. (Velocity × clock moves
// everything at once when the wind changes, and by more the longer the game has run.)

export interface Wind {
  /** Velocity of the air (m/s, world XZ), its speed, and how much of that is a gust (0 calm … 1). */
  x: number; z: number; speed: number; gust: number;
  /** The way the air has come since time 0 (m, world XZ). */
  driftX: number; driftZ: number;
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

const walk: number[] = [hash(0, 1) * Math.PI * 2];
const turn = (i: number) => { if (i < 0) return walk[0]; while (walk.length <= i) walk.push(walk[walk.length - 1] + (hash(walk.length, 1) * 2 - 1) * TURN); return walk[i]; };
const over = (time: number, every: number, f: (i: number) => number) => { const s = Math.max(0, time) / every, i = Math.floor(s); return spline(f(i - 1), f(i), f(i + 1), f(i + 2), s - i); };
const breath = (i: number) => hash(i, 2) * 2 - 1, puff = (i: number) => (hash(i, 3) > 0.8 ? 1 : 0);

const velocity = (time: number, out: { x: number; z: number; speed: number; gust: number }) => {
  const heading = over(time, TURN_S, turn), gust = Math.min(1, over(time, GUST_S, puff) * 1.5), speed = CALM + BREATH * over(time, BREATH_S, breath) + GUST * gust;
  out.x = Math.sin(heading) * speed; out.z = Math.cos(heading) * speed; out.speed = speed; out.gust = gust;
};

// The way come, kept at every whole second (each second in four Simpson steps); within one, the curve that meets both velocities.
const way: number[] = [0, 0], pace: number[] = [], v = { x: 0, z: 0, speed: 0, gust: 0 };
const known = (s: number) => {
  if (!pace.length) { velocity(0, v); pace.push(v.x, v.z); }
  for (let n = way.length / 2; n <= s; n++) {
    let x = 0, z = 0; for (let k = 0; k <= 8; k++) { velocity(n - 1 + k / 8, v); const w = k === 0 || k === 8 ? 1 : k % 2 ? 4 : 2; x += v.x * w; z += v.z * w; }
    way.push(way[2 * n - 2] + x / 24, way[2 * n - 1] + z / 24); pace.push(v.x, v.z);
  }
};
const come = (time: number, axis: 0 | 1) => {
  const t = Math.max(0, time), s = Math.floor(t), u = t - s; known(s + 1);
  const a = way[2 * s + axis], b = way[2 * s + 2 + axis], va = pace[2 * s + axis], vb = pace[2 * s + 2 + axis], u2 = u * u, u3 = u2 * u;
  return a * (2 * u3 - 3 * u2 + 1) + va * (u3 - 2 * u2 + u) + b * (3 * u2 - 2 * u3) + vb * (u3 - u2);
};

/** The wind at game time `time` (s), written into `out`. */
export function windAt(time: number, out: Wind = { x: 0, z: 0, speed: 0, gust: 0, driftX: 0, driftZ: 0 }): Wind {
  velocity(time, out); out.driftX = come(time, 0); out.driftZ = come(time, 1); return out;
}

/** For things that must come down on a fixed spot: `out[2k], out[2k+1]` = where (XZ, from its landing spot) a thing is now that lands in
 *  k seconds. Between whole seconds interpolate linearly. It rides the true wind and is exactly 0 as it lands. */
export function windBeforeLanding(time: number, out: Float32Array): Float32Array {
  const x = come(time, 0), z = come(time, 1);
  for (let k = 0; k < out.length / 2; k++) { out[2 * k] = x - come(time + k, 0); out[2 * k + 1] = z - come(time + k, 1); }
  return out;
}
