// ONE WIND for everything that drifts: snow, petals, pollen, leaves, smoke, a scarf at rest. The user: "the winds particle effects
// that oscillate back and forth feels unnatural, the wind direction should just wander over the course of the game instead".
//
// Its velocity is a pure function of game time: the same time gives the same wind, at any frame rate and in any order of asking, so
// everyone who reads it agrees without being wired together. A run taken up again blows on from where it was (`windStartsAt`). Its direction is a smoothed random walk: it wanders over minutes, repeats nothing and never
// snaps back. Its strength is calm, with a soft gust now and then.
//
// MOVE THINGS BY `drift`, never by velocity × time: `drift` is the way the air has really come, added up. (Velocity × clock moves
// everything at once when the wind changes, and by more the longer the game has run.)

export interface Wind {
  /** Velocity of the air (m/s, world XZ), its speed, and how much of that is a gust (0 calm … 1). */
  x: number; z: number; speed: number; gust: number;
  /** The way the air has come (m, world XZ), from an origin of no meaning: use its change. It runs on without a jump for as long as anyone
   *  asks at least every half minute; a longer time that nobody watched is left out. */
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

// (45 hours of turns, laid out once; after that it blows on straight.)
const walk = new Float64Array(4096); walk[0] = hash(0, 1) * Math.PI * 2; for (let i = 1; i < walk.length; i++) walk[i] = walk[i - 1] + (hash(i, 1) * 2 - 1) * TURN;
const turn = (i: number) => walk[Math.min(walk.length - 1, Math.max(0, i))];
const over = (time: number, every: number, f: (i: number) => number) => { const s = Math.max(0, time) / every, i = Math.floor(s); return spline(f(i - 1), f(i), f(i + 1), f(i + 2), s - i); };
const breath = (i: number) => hash(i, 2) * 2 - 1, puff = (i: number) => (hash(i, 3) > 0.8 ? 1 : 0);

const velocity = (time: number, out: { x: number; z: number; speed: number; gust: number }) => {
  const heading = over(time, TURN_S, turn), gust = Math.min(1, over(time, GUST_S, puff) * 1.5), speed = CALM + BREATH * over(time, BREATH_S, breath) + GUST * gust;
  out.x = Math.sin(heading) * speed; out.z = Math.cos(heading) * speed; out.speed = speed; out.gust = gust;
};

// The way come at each whole second, for the last KEEP of them (a fixed store: nothing grows as it draws), each second in four Simpson steps;
// within one, the curve that meets both velocities. A gap of more than SKIP seconds is skipped, never caught up in one frame.
const KEEP = 64, SKIP = 32, way = new Float64Array(2 * KEEP), pace = new Float64Array(2 * KEEP), v = { x: 0, z: 0, speed: 0, gust: 0 };
// The ring reaches into the future for falling leaves. Only a real frame advances the drift anchor.
let origin = 0, first = 0, last = -1, drawn = 0, driftX = 0, driftZ = 0;
const put = (s: number, x: number, z: number) => { const i = 2 * (s % KEEP); velocity(origin + s, v); way[i] = x; way[i + 1] = z; pace[i] = v.x; pace[i + 1] = v.z; last = s; first = Math.max(first, s - KEEP + 1); };
const known = (s: number) => {
  while (last <= s) {
    const from = last; let x = 0, z = 0; for (let k = 0; k <= 8; k++) { velocity(origin + from + k / 8, v); const w = k === 0 || k === 8 ? 1 : k % 2 ? 4 : 2; x += v.x * w; z += v.z * w; }
    const i = 2 * (from % KEEP); put(from + 1, way[i] + x / 24, way[i + 1] + z / 24);
  }
};
const come = (t: number, axis: 0 | 1) => {
  const s = Math.floor(t), u = t - s; known(s);
  const i = 2 * (s % KEEP) + axis, j = 2 * ((s + 1) % KEEP) + axis, u2 = u * u, u3 = u2 * u;
  return way[i] * (2 * u3 - 3 * u2 + 1) + pace[i] * (u3 - 2 * u2 + u) + way[j] * (3 * u2 - 2 * u3) + pace[j] * (u3 - u2);
};

// Bound both clocks independently. Even finite save data can be so large that adding 1 never advances.
const seconds = (t: number) => t >= 0 && t <= 0x7fffffff ? t : 0;
let start = 0;
/** Where in its course the wind is at game time 0 (s): the time a saved run had come to, so that a reload does not turn it. */
export function windStartsAt(time: number) {
  start = seconds(time);
  last = -1;
}

function frame(time: number) {
  const t = start + seconds(time);
  if (last < 0 || t - origin < first || t > drawn + SKIP) {
    origin = t;
    first = 0;
    put(0, driftX, driftZ);
  }
  drawn = t;
  driftX = come(t - origin, 0);
  driftZ = come(t - origin, 1);
  return t;
}

/** The wind at game time `time` (s), written into `out`. */
export function windAt(time: number, out: Wind = { x: 0, z: 0, speed: 0, gust: 0, driftX: 0, driftZ: 0 }): Wind {
  velocity(frame(time), out);
  out.driftX = driftX; out.driftZ = driftZ;
  return out;
}

/** For things that must come down on a fixed spot: `out[2k], out[2k+1]` (k up to 60) = where (XZ, from its landing spot) a thing is now that lands in
 *  k seconds. Between whole seconds interpolate linearly. It rides the true wind and is exactly 0 as it lands. */
export function windBeforeLanding(time: number, out: Float32Array): Float32Array {
  const t = frame(time) - origin;
  for (let k = 0; k < out.length / 2; k++) { out[2 * k] = driftX - come(t + k, 0); out[2 * k + 1] = driftZ - come(t + k, 1); }
  return out;
}
