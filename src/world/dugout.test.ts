// THE HIDDEN DUGOUT's PIECES (`dugout.ts`) on the finished journey, with the real player: the boulders before the gap, the knight, the stone, the find
// and the candles; the ways in and out; nobody held, nobody up on the rock. Always seeds 1, 2 and 3, the switch on for the build only.
// Each "never" has a control beside it, on a copy of the level, that shows its measure can fail.
//  HELD, two measures. `still` (falls and pushing): a second without moving 3 cm and without ground, water or an edge in his hands. `lead` (his word for
//   the boulders, 01311246): within 0.75 m for 2 s with a direction held and off his feet on at least one step; where he is only slowed, letting go
//   frees him. In both, the game having to free him counts as held.
//  SHAKING: a second in which he stays within 0.15 m and yet travels 0.3 m, or leaves the ground and comes back three times. Written here: this
//   checkout's `gorgeFill.test.ts` has no such measure.
//  THE IMPORT of `highTops` runs `forestTops.test.ts`'s own rows here too (12 seeds, the dugout off): it is exported from a test file.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT, MAX_WALK_SLOPE_DEG, type InputState, type Level, type Solid } from '../core/contract';
import { emptyInput } from '../core/input';
import { box3, type Box3, type Vec3 } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { findProblems } from '../game/finds';
import { denseDepth } from '../mechanics/shared/growth';
import { buildJourney } from './ascent/journey';
import { DUGOUT_OF, DUGOUT_PIECES } from './dugout';
import { DUGOUT } from './dugoutOn';
import { realStandable } from './forestGround';
import { highTops } from './journey/forestTops.test';
import { capDrops, chainStep, CHAINS, type RealPlayer, realPlayer } from './realTries.testkit';
import { capExitProblems, slideTopProblems } from './slideTop';

const T = 7_200_000;
const SEEDS = [1, 2, 3];
/** all that may differ with the dugout on */
const REGION = { x0: -74, x1: -39, z0: 640, z1: 656 };
const GAP = { x0: -54, x1: -48, z0: 646, z1: 650 };
const BAY = { x0: -72, x1: -54, z0: 641, z1: 655 };
/** the maze's dead end, and the way to it out of the gap: north round the hump */
const D5 = { x: -37, z: 650 };
const WAY: readonly (readonly [number, number])[] = [[-48, 648], [-46, 650], [-44, 653], [-42.8, 654.2], [-39.5, 654.2], [D5.x, D5.z]];
const MIDDLE = { x: -62, z: 648 };
const CAP = 69.85;
/** nobody on the ground above this, north, west or south of the bay */
const HIGH = 78;
const R = 0.35;
const TALL = 1.7;

type Rect = { x0: number; x1: number; z0: number; z1: number };
const show = (q: Vec3) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;
const deg = (yaw: number) => `${Math.round((yaw * 180) / Math.PI)}°`;
const within = (q: { x: number; z: number }, r: Rect) => q.x >= r.x0 && q.x <= r.x1 && q.z >= r.z0 && q.z <= r.z1;
const touches = (b: Box3, r: Rect) => b.max.x >= r.x0 && b.min.x <= r.x1 && b.max.z >= r.z0 && b.min.z <= r.z1;
const directions = (n: number) => Array.from({ length: n }, (_, i) => (2 * Math.PI * i) / n);
const say = (seed: number, row: string, text: string) => console.log(`DUGOUT seed ${seed} ${row}: ${text}`);

function switched<Q>(on: boolean, f: () => Q): Q {
  const was = DUGOUT.on;
  DUGOUT.on = on;
  try {
    return f();
  } finally {
    DUGOUT.on = was;
  }
}
// (built once per seed: no test changes a level, every simulation runs on its own copy of the lists)
const LEVELS = new Map<number, { off: Level; on: Level }>();
function levels(seed: number): { off: Level; on: Level } {
  let l = LEVELS.get(seed);
  if (!l) LEVELS.set(seed, (l = { off: switched(false, () => buildJourney(seed)), on: switched(true, () => buildJourney(seed)) }));
  return l;
}
function recordOf(L: Level) {
  const rec = DUGOUT_OF.get(L);
  if (!rec) throw new Error('no record: is addDugout(level, stretch) called in newValley.ts, right before addStables?');
  return rec;
}
const solidOf = (L: Level, id: number): Solid => {
  const s = L.solids.find((q) => q.id === id);
  if (!s) throw new Error(`solid ${id} does not stand in the finished level`);
  return s;
};
const boulders = (L: Level) => recordOf(L).boulders.flatMap((b, i) => (b.id === null ? [] : [{ ...b, i, solid: solidOf(L, b.id) }]));

/** a copy of a level: other solids, other heights ([x, z, y] of a vertex) */
function copy(L: Level, o: { solids?: Solid[]; heights?: readonly (readonly [number, number, number])[] }): Level {
  const t = { ...L.terrain, heights: [...L.terrain.heights] };
  for (const [x, z, y] of o.heights ?? []) t.heights[Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize)] = y;
  return { ...L, terrain: t, solids: o.solids ?? [...L.solids] };
}
const alone = (L: Level): Level => ({ ...L, solids: [...L.solids], zones: [...L.zones], spawns: { ...L.spawns, enemies: [] }, checkpoints: [], barredGates: [] });
/** CONTROL: a slab before the bay's back wall. Between it and the steep rock behind it a body hangs in the air */
const wedged = (L: Level): Level => {
  const floor = new Heightfield(L.terrain).height(MIDDLE.x, MIDDLE.z);
  return copy(L, { solids: [...L.solids, { id: 990001, box: box3(-69.9, floor - 1, 642, -69.3, floor + 60, 654), material: 'rock' }] });
};

/** the highest thing under his whole footprint */
const under = (ph: PhysicsWorld, x: number, z: number): number =>
  Math.max(...[-R, 0, R].flatMap((a) => [-R, 0, R].map((b) => ph.groundHeight(x + a, z + b).y)));
const bodyAt = (x: number, y: number, z: number): Box3 => box3(x - R, y, z - R, x + R, y + TALL, z + R);
/** can a body walk here: ground he can stand on, and no solid in his way */
const walkable = (ph: PhysicsWorld, x: number, z: number): boolean =>
  ph.terrain.slopeDeg(x, z) <= MAX_WALK_SLOPE_DEG && !ph.querySolids(bodyAt(x, ph.terrainHeight(x, z) + 0.05, z)).length;

function press(yaw: number | null, sprint = false): InputState {
  const i = { ...emptyInput(), cameraYaw: yaw ?? 0 };
  if (yaw === null) return i;
  i.move = { x: 0, y: 1 };
  i.down = { ...i.down, forward: true, sprint };
  if (sprint) i.held = { ...i.held, sprint: 1 };
  return i;
}

/** does he shake on the spot? fed once a tick; true at the end of a second that shook */
function shakes(): (q: Vec3, grounded: boolean) => boolean {
  let n = 0, path = 0, flips = 0;
  let last: Vec3 | null = null, was = false;
  let lo = { x: 0, y: 0, z: 0 }, hi = lo;
  return (q, grounded) => {
    if (!last || n === 0) (lo = { ...q }), (hi = { ...q }), (path = 0), (flips = 0);
    else {
      path += Math.hypot(q.x - last.x, q.y - last.y, q.z - last.z);
      if (grounded !== was) flips++;
      lo = { x: Math.min(lo.x, q.x), y: Math.min(lo.y, q.y), z: Math.min(lo.z, q.z) };
      hi = { x: Math.max(hi.x, q.x), y: Math.max(hi.y, q.y), z: Math.max(hi.z, q.z) };
    }
    last = { ...q };
    was = grounded;
    if (++n < 60) return false;
    n = 0;
    return Math.max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z) < 0.15 && (path > 0.3 || flips >= 6);
  };
}

/** One player for many tries, each begun in the air at `start`, after he has stood at D5 */
function tries(L: Level) {
  const sim = new Sim(alone(L)), { p } = realPlayer(sim);
  const home = { x: D5.x, y: sim.physics.terrainHeight(D5.x, D5.z), z: D5.z };
  const held: string[] = [], shaking: string[] = [];
  let freed = 0, n = 0, slowed = 0;
  sim.events.on('playerReturned', () => void freed++);
  const step = (i: InputState) => void sim.step(i, FIXED_DT);
  /** he lets go, and then walks off, back first */
  const walksOff = (yaw: number): boolean => {
    for (let k = 0; k < 30; k++) step(press(null));
    if (!p.body.grounded) return false;
    const at = { ...p.pos };
    for (const d of [4, 3, 5, 2, 6, 1, 7, 0])
      for (let k = 0; k < 90; k++) {
        step(press(yaw + (d * Math.PI) / 4));
        if (Math.hypot(p.pos.x - at.x, p.pos.z - at.z) > 0.75) return true;
      }
    return false;
  };
  const go = (what: string, start: Vec3, vel: Vec3, yaw: number | null, sprint: boolean, ticks: number, rule: 'still' | 'lead') => {
    p.respawn(home, sim.context(emptyInput(), FIXED_DT));
    for (let i = 0; i < 5; i++) step(press(null));
    Object.assign(p.pos, start);
    Object.assign(p.vel, vel);
    const was = freed;
    const shook = shakes();
    let spot = { ...p.pos }, still = 0;
    let anchor = { ...p.pos }, near = 0, off = false, landed = false, hang = 0, longest = 0, flips = 0, was2 = false;
    n++;
    for (let k = 0; k < ticks; k++) {
      step(press(yaw, sprint));
      const q = p.pos, on = p.body.grounded;
      const loose = !on && p.body.mode !== 'swim' && p.body.mode !== 'ledgeHang';
      if (freed > was) return void held.push(`${what}, from ${show(start)}: the game freed him near ${show(spot)}`);
      if (shook(q, on)) return void shaking.push(`${what}, from ${show(start)}: he shakes at ${show(q)}`);
      if (Math.hypot(q.x - spot.x, q.y - spot.y, q.z - spot.z) >= 0.03) (spot = { ...q }), (still = 0);
      else still = loose ? still + 1 : 0;
      if (rule === 'still') {
        if (still >= 60) return void held.push(`${what}, from ${show(start)}: held at ${show(spot)}`);
        continue;
      }
      // (the fall itself is no step off his feet: counted from his first landing, or from 1.5 s where he never lands)
      landed ||= on || k >= 90;
      if (!landed || Math.hypot(q.x - anchor.x, q.y - anchor.y, q.z - anchor.z) > 0.75) (anchor = { ...q }), (near = 0), (off = false), (hang = 0), (longest = 0), (flips = 0);
      else near++, (off ||= loose), (hang = loose ? hang + 1 : 0), (longest = Math.max(longest, hang)), (flips += loose !== was2 ? 1 : 0);
      was2 = loose;
      if (near >= 120 && off) return void held.push(`${what}, from ${show(start)}: 2 s at ${show(q)}, not always on his feet; HANG ${longest} ticks, ${flips} changes, letting go ${yaw === null || walksOff(yaw) ? 'frees him' : 'DOES NOT free him'}`);
    }
    if (rule === 'lead' && near >= 60 && yaw !== null) {
      slowed++;
      if (!walksOff(yaw)) held.push(`${what}, from ${show(start)}: at ${show(p.pos)} letting go does not free him`);
    }
  };
  return { go, held, shaking, count: () => n, slowed: () => slowed };
}
const STILL: Vec3 = { x: 0, y: 0, z: 0 };
/** let fall from 1.2 m over whatever is under him, still and moving four ways */
function falls(L: Level, r: Rect) {
  const t = tries(L), ph = new PhysicsWorld(L);
  for (let x = r.x0; x <= r.x1 + 1e-9; x += 0.5)
    for (let z = r.z0; z <= r.z1 + 1e-9; z += 0.5) {
      const start = { x, y: under(ph, x, z) + 1.2, z };
      for (const [vx, vz] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]]) t.go(`a fall at (${vx}, ${vz}) m/s`, start, { x: vx, y: 0, z: vz }, null, false, 240, 'still');
    }
  return t;
}
/** from each place let fall and pushed one way for 6 s, in 72 directions */
function pushes(L: Level, places: readonly { x: number; z: number }[], sprints: readonly boolean[], rule: 'still' | 'lead') {
  const t = tries(L), ph = new PhysicsWorld(L);
  for (const { x, z } of places) {
    const start = { x, y: under(ph, x, z) + 1.2, z };
    for (const sprint of sprints) for (const yaw of directions(72)) t.go(`${sprint ? 'sprinting' : 'on foot'} ${deg(yaw)}`, start, STILL, yaw, sprint, 360, rule);
  }
  return t;
}

/** he walks to (x, z), never a jump; false: not there in time */
function walkTo(sim: Sim, p: RealPlayer, x: number, z: number, near = 0.5, ticks = 1200): boolean {
  for (let k = 0; k < ticks; k++) {
    if (Math.hypot(x - p.pos.x, z - p.pos.z) < near) return true;
    sim.step(press(Math.atan2(x - p.pos.x, z - p.pos.z)), FIXED_DT);
  }
  return false;
}
const walkAll = (sim: Sim, p: RealPlayer, way: readonly (readonly [number, number])[]): string => {
  for (const [x, z] of way) if (!walkTo(sim, p, x, z)) return `he does not come to (${x}, ${z}): he is at ${show(p.pos)}`;
  return '';
};

type Start = { name: string; at: Vec3; /** put there, off his feet: a slide-off top */ placed: boolean };
/** every chain in 24 directions from every start; `see` gets every place where he is on his feet */
function chains(L: Level, starts: readonly Start[], see: (q: Vec3, what: string) => void, ticks = 260): number {
  const sim = new Sim(alone(L)), { p } = realPlayer(sim);
  const home = { x: D5.x, y: sim.physics.terrainHeight(D5.x, D5.z), z: D5.z };
  let n = 0;
  for (const s of starts)
    CHAINS.forEach((c, ci) => {
      // (from a slide-off top the run-up would be spent on the ground beside it: there also with the take-off at once)
      for (const skip of s.placed && c[0] > 0 ? [0, c[0]] : [0])
        for (const yaw of directions(24)) {
          p.respawn(s.placed ? home : s.at, sim.context(emptyInput(), FIXED_DT));
          for (let i = 0; i < 4; i++) sim.step(press(null), FIXED_DT);
          if (s.placed) {
            Object.assign(p.pos, s.at);
            Object.assign(p.vel, STILL);
            // (how high he may grab an edge counts from here, as if he had stood there)
            (p.body as unknown as { kickBaseY: number }).kickBaseY = s.at.y;
          }
          n++;
          for (let k = skip; k < skip + ticks; k++) {
            chainStep(sim, p, yaw, k, c);
            if (p.body.grounded) see(p.pos, `${s.name}, chain ${ci}${skip ? ' at once' : ''}, ${deg(yaw)}`);
          }
        }
    });
  return n;
}
/** faults counted, the first of each metre kept */
function collector() {
  const texts = new Map<string, string>();
  let n = 0;
  return {
    note: (q: Vec3, text: string) => {
      n++;
      const k = `${Math.round(q.x)} ${Math.round(q.y)} ${Math.round(q.z)}`;
      if (!texts.has(k)) texts.set(k, `${text} at ${show(q)}`);
    },
    count: () => n,
    list: () => [...texts.values()].slice(0, 8),
  };
}

/** every value that differs, as text: the first five and how many */
function differences(a: unknown, b: unknown): { n: number; first: string[] } {
  const out = { n: 0, first: [] as string[] };
  const text = (v: unknown) => (JSON.stringify(v) ?? 'nothing').slice(0, 160);
  const walk = (p: unknown, q: unknown, path: string): void => {
    if (Object.is(p, q)) return;
    if (p && q && typeof p === 'object' && typeof q === 'object') {
      const [P, Q] = [p as Record<string, unknown>, q as Record<string, unknown>];
      for (const k of new Set([...Object.keys(P), ...Object.keys(Q)])) walk(P[k], Q[k], `${path}.${k}`);
      return;
    }
    out.n++;
    if (out.first.length < 5) out.first.push(`${path}: ${text(p)} → ${text(q)}`);
  };
  walk(a, b, 'level');
  return out;
}
/** what differs outside `REGION`, ids included */
function outside(a: Level, b: Level): { bad: string[]; counts: string } {
  const bad: string[] = [], counts: string[] = [];
  const same = <Q>(kind: string, p: readonly Q[], q: readonly Q[], inside: (s: Q) => boolean) => {
    const [A, B] = [p, q].map((l) => l.filter((s) => !inside(s)).map((s) => JSON.stringify(s)));
    const [inA, inB] = [new Set(A), new Set(B)];
    bad.push(...A.filter((s) => !inB.has(s)).map((s) => `${kind} gone or changed: ${s}`), ...B.filter((s) => !inA.has(s)).map((s) => `${kind} new or changed: ${s}`));
    if (A.length !== B.length) bad.push(`${kind}: ${A.length} → ${B.length}`);
    counts.push(`${A.length} ${kind}`);
  };
  same('solids', a.solids, b.solids, (s) => touches(s.box, REGION));
  same('zones', a.zones, b.zones, (s) => touches(s.box, REGION));
  same('decor', a.decor, b.decor, (s) => within(s.pos, REGION));
  same('enemies', a.spawns.enemies, b.spawns.enemies, (s) => within(s.pos, REGION));
  const t = a.terrain;
  let vertices = 0;
  if (t.heights.length !== b.terrain.heights.length) bad.push('another grid');
  t.heights.forEach((h, i) => {
    const q = { x: t.originX + (i % t.cols) * t.cellSize, z: t.originZ + Math.floor(i / t.cols) * t.cellSize };
    if (within(q, REGION)) return;
    vertices++;
    if (h !== b.terrain.heights[i]) bad.push(`the ground at (${q.x}, ${q.z}): ${h} → ${b.terrain.heights[i]}`);
  });
  return { bad, counts: [...counts, `${vertices} heights`].join(', ') };
}

/** THE WAY OUT, measured across every 0.5 m along it: the free ground, seen no farther than 5 m to each side */
function narrowest(L: Level): { width: number; at: string } {
  const ph = new PhysicsWorld(L);
  let best = { width: Infinity, at: '' };
  for (let i = 0; i + 1 < WAY.length; i++) {
    const [[ax, az], [bx, bz]] = [WAY[i], WAY[i + 1]];
    const len = Math.hypot(bx - ax, bz - az), n = Math.ceil(len / 0.5);
    const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
    for (let k = 0; k <= n; k++) {
      const [x, z] = [ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n];
      const side = (s: number) => {
        let d = 0;
        while (d < 5 && walkable(ph, x - uz * s * (d + 0.05), z + ux * s * (d + 0.05))) d += 0.05;
        return d;
      };
      // (where his middle can go, and half his body to each side)
      const width = walkable(ph, x, z) ? side(1) + side(-1) + 2 * R : 0;
      if (width < best.width) best = { width, at: `(${x.toFixed(1)}, ${z.toFixed(1)})` };
    }
  }
  return best;
}

/** x -72 … -48 in the gap's rows, and the bay's own floor: not the rock in the corners of its rectangle */
function openGround(L: Level): (x: number, z: number) => boolean {
  const hf = new Heightfield(L.terrain), floor = hf.height(MIDDLE.x, MIDDLE.z);
  return (x, z) => within({ x, z }, { ...GAP, x0: BAY.x0 }) || (within({ x, z }, BAY) && hf.height(x, z) < floor + 0.5);
}
/** ground he can walk to from (x, z), every 0.5 m */
function walked(L: Level, x0: number, z0: number): (q: Vec3) => boolean {
  const hf = new Heightfield(L.terrain);
  const key = (i: number, j: number) => `${i} ${j}`;
  const seen = new Map<string, number>();
  const start = [Math.round(x0 * 2), Math.round(z0 * 2)] as const;
  const queue: (readonly [number, number])[] = [start];
  seen.set(key(...start), hf.height(start[0] / 2, start[1] / 2));
  while (queue.length) {
    const [i, j] = queue.pop()!;
    const h = seen.get(key(i, j))!;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const [x, z] = [(i + a) / 2, (j + b) / 2];
      if (x < -90 || x > 10 || z < 590 || z > 690 || seen.has(key(i + a, j + b)) || !realStandable(hf, x, z)) continue;
      const y = hf.height(x, z);
      if (Math.abs(y - h) > 0.7) continue;
      seen.set(key(i + a, j + b), y);
      queue.push([i + a, j + b]);
    }
  }
  return (q) => {
    const [i, j] = [Math.round(q.x * 2), Math.round(q.z * 2)];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (Math.abs((seen.get(key(i + a, j + b)) ?? Infinity) - q.y) < 0.8) return true;
    return false;
  };
}
/** the ground right beside a boulder, where he can stand */
function beside(L: Level, b: { x: number; z: number; r: number }): Start[] {
  const ph = new PhysicsWorld(L);
  return directions(8).flatMap((a): Start[] => {
    const [x, z] = [b.x + Math.sin(a) * (b.r + 0.55), b.z + Math.cos(a) * (b.r + 0.55)];
    return walkable(ph, x, z) ? [{ name: `the ground beside it, ${deg(a)}`, at: { x, y: ph.terrainHeight(x, z), z }, placed: false }] : [];
  });
}
/** where he stands from `top` and neither stands from `ground` with the same tries nor simply walks to */
function stepUp(L: Level, top: Start, ground: readonly Start[]) {
  const places = (starts: readonly Start[]) => {
    const m = new Map<string, { q: Vec3; what: string }>();
    const n = chains(L, starts, (q, what) => {
      const k = `${Math.round(q.x * 2)} ${Math.round(q.y * 2)} ${Math.round(q.z * 2)}`;
      if (!m.has(k)) m.set(k, { q: { ...q }, what });
    });
    return { n, all: [...m.values()] };
  };
  const [up, low] = [places([top]), places(ground)];
  const foot = walked(L, D5.x, D5.z);
  const only = up.all.filter(({ q }) => !foot(q) && !low.all.some((s) => Math.hypot(s.q.x - q.x, s.q.z - q.z) < 1.5 && Math.abs(s.q.y - q.y) < 1));
  // (the rock over the entrance: beside and over the gap, clear of its floor)
  const floor = new Heightfield(L.terrain).height(MIDDLE.x, MIDDLE.z);
  const entrance = [...up.all, ...low.all].filter(({ q }) => q.x > -57 && q.x < -46 && q.z > 640 && q.z < 657 && q.y > floor + 3);
  return { n: up.n + low.n, only, entrance, seen: up.all.length };
}

/** does his footprint, at the height of its top, rest on this solid and not on the ground? */
function restsOn(ph: PhysicsWorld, s: Solid, q: Vec3): boolean {
  const b = s.box;
  if (q.y < b.max.y - 0.05 || q.y > b.max.y + 0.3) return false;
  if ([-R, 0, R].some((i) => [-R, 0, R].some((j) => ph.terrainHeight(q.x + i, q.z + j) > q.y - 0.05))) return false;
  if (s.shape !== 'cylinder') return q.x > b.min.x - R && q.x < b.max.x + R && q.z > b.min.z - R && q.z < b.max.z + R;
  const [cx, cz] = [(b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2];
  const [dx, dz] = [Math.max(0, Math.abs(q.x - cx) - R), Math.max(0, Math.abs(q.z - cz) - R)];
  return Math.hypot(dx, dz) < (b.max.x - b.min.x) / 2;
}
/** `capDrops` on these solids; a spot where the hillside stands over the top is no part of the row */
function dropsOn(L: Level, solids: readonly Solid[], per: number) {
  const sim = new Sim(alone(L)), ph = sim.physics;
  const buried = (q: Vec3) => [-R, 0, R].some((i) => [-R, 0, R].some((j) => ph.terrainHeight(q.x + i, q.z + j) > q.y - 0.02));
  return capDrops(sim, realPlayer(sim).p, solids.map((s) => s.box), per, (q) => solids.some((s) => restsOn(ph, s, q)), { grid: 0.3, skip: buried });
}

for (const seed of SEEDS)
  describe(`the hidden dugout, seed ${seed}`, () => {
    it.skip('1. switched off: the level is the one built without the step', async () => {
      const { off, on } = levels(seed);
      expect(DUGOUT_OF.has(off)).toBe(false);
      // (the journey loaded once more, with a step that does nothing)
      vi.resetModules();
      vi.doMock('./dugout', async (original) => ({ ...(await original<typeof import('./dugout')>()), addDugout: () => {} }));
      let bare: Level;
      try {
        bare = (await import('./ascent/journey')).buildJourney(seed);
      } finally {
        vi.doUnmock('./dugout');
        vi.resetModules();
      }
      const [d, control] = [differences(bare, off), differences(bare, on)];
      say(seed, '1', `${d.n} differences${d.n ? `: ${d.first.join(' | ')}` : ''}; the control, switched on: ${control.n}`);
      expect(control.n).toBeGreaterThan(0);
      expect(d.first).toEqual([]);
    }, T);

    it.skip('2. switched on: nothing outside its own ground differs, ids included; no id is used twice', () => {
      const { off, on } = levels(seed);
      const rec = recordOf(on);
      const d = outside(off, on);
      const lists: [string, readonly { id: number }[]][] = [['solid', on.solids], ['decor', on.decor], ['zone', on.zones], ['enemy', on.spawns.enemies]];
      const twice: string[] = [];
      for (const [kind, list] of lists) {
        const seen = new Set<number>();
        for (const { id } of list) {
          if (seen.has(id)) twice.push(`${kind} ${id}`);
          seen.add(id);
        }
      }
      const far = on.solids.findIndex((s) => !touches(s.box, REGION));
      const control = outside(off, { ...on, solids: on.solids.map((s, i) => (i === far ? { ...s, id: 990002 } : s)) });
      say(seed, '2', `compared ${d.counts}; ${d.bad.length} differ; ${twice.length} ids twice; solids ${rec.added.solids.join(', ')}, decor ${rec.added.decor.join(', ')}; the control, one id changed: ${control.bad.length}`);
      expect(control.bad.length).toBeGreaterThan(d.bad.length);
      expect(d.bad.slice(0, 5)).toEqual([]);
      expect(twice.slice(0, 5)).toEqual([]);
      expect(rec.removed).toEqual([]);
    }, T);

    it.skip('2a. nobody stands or rests on a boulder; the forest’s rule for high tops holds', () => {
      const { on } = levels(seed);
      const own = boulders(on).map((b) => b.solid);
      const r = dropsOn(on, own, 13);
      say(seed, '2a', `${r.touched} of ${r.drops} drops touch, ${r.unplaced} without a clear start; ${r.footholds.length} footholds, ${r.rescued} put back; hits ${r.pieces.map((q) => q.hits).join(', ')}`);
      // (the same boulders without the flag)
      const ids = new Set(own.map((s) => s.id));
      const plain = copy(on, { solids: on.solids.map((s) => (ids.has(s.id) ? { ...s, slideTop: undefined } : s)) });
      const c = dropsOn(plain, own, 1), ph = new PhysicsWorld(plain);
      const rests = own.map((s) => c.footholds.filter((f) => f.rest && restsOn(ph, s, f.at)).length);
      say(seed, '2a', `the control, without the flag: rests on each ${rests.join(', ')}`);
      const tops = switched(true, () => highTops(on));
      say(seed, '2a', `the forest's tops: ${tops.solids.length} solids, ${tops.cells} cells, ${tops.bad.length} too high`);
      expect(rests.filter((n) => n === 0), 'a boulder nobody stands on even without the flag').toEqual([]);
      expect(r.footholds.slice(0, 5)).toEqual([]);
      expect(r.faults.slice(0, 8)).toEqual([]);
      expect(tops.bad.slice(0, 8)).toEqual([]);
    }, T);

    it.skip('2b. the boulders stand in the finished level, as low as asked, the way round the hump clear of them', () => {
      const { on } = levels(seed);
      const rec = recordOf(on), all = boulders(on);
      for (const [i, b] of rec.boulders.entries()) say(seed, '2b', `boulder ${i + 1} at (${b.x}, ${b.z}): ${b.id === null ? 'none' : `#${b.id}, ground ${b.ground.toFixed(2)}, top ${b.top.toFixed(2)}`}${b.note ? `; ${b.note}` : ''}`);
      expect(rec.boulders.map((b) => [b.x, b.z, b.r])).toEqual(DUGOUT_PIECES.boulders.at.map(([x, z, r]) => [x, z, r]));
      const ph = new PhysicsWorld(on);
      const bad: string[] = [];
      for (const { i, solid: s, ground, r } of all) {
        const height = s.box.max.y - ground;
        if (s.box.max.y > CAP + 1e-6 || height < 0.3 - 1e-6 || height > DUGOUT_PIECES.boulders.at[i][3] + 0.001) bad.push(`boulder ${i + 1}: top ${s.box.max.y.toFixed(2)}, ${height.toFixed(2)} m over its ground`);
        if (s.tag !== 'outcrop' || s.material !== 'rock' || s.shape !== 'cylinder' || !s.climbable || !s.slideTop || s.leg !== 4) bad.push(`boulder ${i + 1}: not as ordered`);
        for (const a of directions(16)) if (ph.terrainHeight((s.box.min.x + s.box.max.x) / 2 + r * Math.sin(a), (s.box.min.z + s.box.max.z) / 2 + r * Math.cos(a)) < s.box.min.y) bad.push(`boulder ${i + 1}: it hangs free at ${deg(a)}`);
      }
      // PAIRS: they overlap by 0.1 m with tops 0.15 m apart, or are 1.2 m apart; or a third one fills the space between them (2 and 3 are
      // 0.82 m apart as ordered, with 1 across the line between them)
      all.forEach((a, i) => all.slice(i + 1).forEach((b) => {
        const gap = Math.hypot(a.x - b.x, a.z - b.z) - a.r - b.r;
        if (gap <= 0) {
          if (gap > -0.1) bad.push(`boulders ${a.i + 1} and ${b.i + 1} overlap by ${(-gap).toFixed(2)} m only`);
          if (Math.abs(a.solid.box.max.y - b.solid.box.max.y) < 0.15 - 1e-6) bad.push(`boulders ${a.i + 1} and ${b.i + 1}: tops level`);
          return;
        }
        const filled = all.find((c) => {
          if (c === a || c === b) return false;
          const t = ((c.x - a.x) * (b.x - a.x) + (c.z - a.z) * (b.z - a.z)) / ((b.x - a.x) ** 2 + (b.z - a.z) ** 2);
          return t > 0 && t < 1 && Math.hypot(a.x + (b.x - a.x) * t - c.x, a.z + (b.z - a.z) * t - c.z) < c.r;
        });
        if (gap < 1.2) say(seed, '2b', `boulders ${a.i + 1} and ${b.i + 1} are ${gap.toFixed(2)} m apart${filled ? `, boulder ${filled.i + 1} across the line between them` : ''}`);
        if (gap > 0.5 && gap < 1.2 && !filled) bad.push(`boulders ${a.i + 1} and ${b.i + 1}: a gap of ${gap.toFixed(2)} m`);
      }));
      // … and none stands 0.5 to 1.2 m from ground too steep to walk
      for (const b of all) {
        let d = Infinity;
        for (let x = b.x - 3; x <= b.x + 3; x += 0.1) for (let z = b.z - 3; z <= b.z + 3; z += 0.1) if (ph.terrain.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG) d = Math.min(d, Math.max(0, Math.hypot(x - b.x, z - b.z) - b.r));
        if (d > 0.5 && d < 1.2) bad.push(`boulder ${b.i + 1}: ${d.toFixed(2)} m from the rock`);
      }
      const way = narrowest(on);
      say(seed, '2b', `${all.length} of ${rec.boulders.length} stand; the way round the hump ${way.width.toFixed(2)} m at its narrowest, ${way.at}; ${bad.length} faults`);
      expect(bad).toEqual([]);
      expect(way.width).toBeGreaterThanOrEqual(1.2);
      // (one may be missing for the cap only)
      expect(rec.boulders.filter((b) => b.id === null && !b.note?.includes('cap')).map((b) => b.note)).toEqual([]);
    }, T);

    it('2c (i). the spaces between the boulders, and between them and the hump, hold nobody', () => {
      const { on } = levels(seed);
      const all = boulders(on), ph = new PhysicsWorld(on);
      const places: { x: number; z: number }[] = [];
      for (const b of all) for (const a of directions(8)) places.push({ x: b.x + Math.sin(a) * (b.r + 0.4), z: b.z + Math.cos(a) * (b.r + 0.4) });
      all.forEach((a, i) => all.slice(i + 1).forEach((b) => void (Math.hypot(a.x - b.x, a.z - b.z) < 3.5 && places.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }))));
      // (the hump's crest runs along x -42 … -44)
      for (const b of all) places.push({ x: (b.x - 43) / 2, z: b.z });
      const t = pushes(on, places, [false, true], 'lead');
      // CONTROLS: the two highest 0.65 m apart, the second moved away from the first; and the slab before the back wall
      const [a, b] = [...all].sort((p, q) => q.top - p.top);
      const d = Math.hypot(b.x - a.x, b.z - a.z), k = (a.r + b.r + 0.65) / d;
      const [bx, bz] = [a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k];
      const moved = copy(on, { solids: on.solids.map((s) => (s.id === b.id ? { ...s, box: box3(bx - b.r, ph.terrainHeight(bx, bz) - 1.5, bz - b.r, bx + b.r, ph.terrainHeight(bx, bz) + b.top - b.ground, bz + b.r) } : s)) });
      const mid = (a.r + 0.325) / (a.r + b.r + 0.65);
      const slot = { x: a.x + (bx - a.x) * mid, z: a.z + (bz - a.z) * mid };
      const apart = pushes(moved, [slot, { x: slot.x + 0.2, z: slot.z }, { x: slot.x - 0.2, z: slot.z }, { x: slot.x, z: slot.z + 0.2 }, { x: slot.x, z: slot.z - 0.2 }], [false, true], 'lead');
      const wedge = pushes(wedged(on), [{ x: -70.4, z: 646 }, { x: -70.4, z: 648 }, { x: -70.4, z: 650 }], [false, true], 'lead');
      say(seed, '2c (i)', `${t.held.length} of ${t.count()} held, ${t.shaking.length} shake, ${t.slowed()} only slowed: ${t.held.slice(0, 3).join(' | ')}`);
      say(seed, '2c (i)', `controls: two boulders 0.65 m apart ${apart.held.length} of ${apart.count()} held, ${apart.shaking.length} shake; behind a slab ${wedge.held.length} of ${wedge.count()} held`);
      // PROBE: other arrangements of the stones, on seed 1: which of them holds nobody?
      if (seed === 1) {
        const [s1, s2, s3] = all;
        const put = (b: (typeof all)[number], o: { x?: number; z?: number; h?: number; r?: number }) => {
          const x = o.x ?? b.x, z = o.z ?? b.z, rr = o.r ?? b.r, g = ph.terrainHeight(x, z), top = g + (o.h ?? b.top - b.ground);
          return { ...b, x, z, r: rr, ground: g, top, solid: { ...b.solid, box: box3(x - rr, g - 1.6, z - rr, x + rr, top, z + rr) } };
        };
        const sets: [string, typeof all][] = [
          ['A as built', all],
          ['B without the small one (3)', [s1, s2]],
          ['C the front one (1) highest, 1.8 m', [put(s1, { h: 1.8 }), s2, s3]],
          ['D only the tall one (2)', [s2]],
          ['E the front one (1) highest, without 3', [put(s1, { h: 1.8 }), s2]],
          ['F apart: 1 stays, 2 at (-41.9, 643.6)', [s1, put(s2, { x: -41.9, z: 643.6 })]],
          ['G one broad stone at (-40.8, 645.7), r 1.1, 1.3 m', [put(s1, { x: -40.8, z: 645.7, r: 1.1, h: 1.3 })]],
        ];
        const ids = new Set(all.map((b) => b.id));
        for (const [name, set] of sets) {
          const L = copy(on, { solids: [...on.solids.filter((s) => !ids.has(s.id)), ...set.map((b) => b.solid)] });
          const at: { x: number; z: number }[] = [];
          for (const b of set) for (const k of directions(8)) at.push({ x: b.x + Math.sin(k) * (b.r + 0.4), z: b.z + Math.cos(k) * (b.r + 0.4) }, { x: b.x + Math.sin(k) * b.r * 0.5, z: b.z + Math.cos(k) * b.r * 0.5 });
          set.forEach((a, i) => set.slice(i + 1).forEach((b) => void at.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 })));
          for (const b of set) at.push({ x: (b.x - 43) / 2, z: b.z });
          const q = pushes(L, at, [false, true], 'lead');
          say(seed, '2c (i)', `STONES ${name}: ${q.held.length} of ${q.count()} held, ${q.shaking.length} shake; ${q.held.filter((h) => h.includes('DOES NOT')).length} not free when he lets go; ${[...q.held, ...q.shaking].slice(0, 4).join(' | ')}`);
        }
      }
      expect(wedge.held.length).toBeGreaterThan(0);
      expect(t.held.slice(0, 8)).toEqual([]);
      expect(t.shaking.slice(0, 8)).toEqual([]);
      expect(apart.held.length, 'the control as ordered: two of them 0.65 m apart hold him').toBeGreaterThan(0);
    }, T);

    it.skip('2c (ii). the way out of the gap past the hump to D5 stays 3 m wide', () => {
      const { on } = levels(seed);
      const y = new Heightfield(on.terrain).height(-41.5, 653.7);
      const [way, control] = [narrowest(on), narrowest(copy(on, { solids: [...on.solids, { id: 990003, box: box3(-42.5, y - 1, 652.7, -40.5, y + 2, 654.7), material: 'rock', shape: 'cylinder' }] }))];
      say(seed, '2c (ii)', `${way.width.toFixed(2)} m at its narrowest, ${way.at}; the control, one boulder more in it: ${control.width.toFixed(2)} m at ${control.at}`);
      expect(control.width).toBeLessThan(3);
      expect(way.width).toBeGreaterThanOrEqual(3);
    }, T);

    it.skip('2c (iii). no boulder is a step up', () => {
      const { on } = levels(seed);
      const all = boulders(on), faults: string[] = [];
      {
        const b = [...all].sort((p, q) => q.top - p.top)[0];
        const ground = beside(on, b);
        const r = stepUp(on, { name: `the top of boulder ${b.i + 1}`, at: { x: b.x, y: b.top + 0.02, z: b.z }, placed: true }, ground);
        say(seed, '2c (iii)', `the tallest, boulder ${b.i + 1}: ${r.n} tries, ${ground.length} places beside it, ${r.seen} places stood on from its top; ${r.only.length} only from there, ${r.entrance.length} on the rock over the entrance`);
        expect(ground.length, 'places beside it').toBeGreaterThan(0);
        faults.push(...r.only.map(({ q, what }) => `${what}: only from the top, ${show(q)}`), ...r.entrance.map(({ q, what }) => `${what}: on the rock over the entrance, ${show(q)}`));
      }
      // CONTROL: the first of them a pillar 10 m high, and beside it a shelf one metre higher, out of reach from the ground
      const b = all[0], g = b.ground;
      const pillar: Solid = { id: b.solid.id, box: box3(b.x - 0.75, g - 2, b.z - 0.75, b.x + 0.75, g + 10, b.z + 0.75), material: 'rock' };
      const shelf: Solid = { id: 990004, box: box3(b.x + 2.2, g + 10.5, b.z - 2.5, b.x + 7.2, g + 11, b.z + 2.5), material: 'rock' };
      const tall = copy(on, { solids: [...on.solids.map((s) => (s.id === b.solid.id ? pillar : s)), shelf] });
      const c = stepUp(tall, { name: 'the pillar', at: { x: b.x, y: g + 10.02, z: b.z }, placed: true }, beside(tall, { x: b.x, z: b.z, r: 0.75 }));
      const onShelf = c.only.filter(({ q }) => Math.abs(q.y - shelf.box.max.y) < 0.1).length;
      say(seed, '2c (iii)', `the control, a shelf beside a pillar: ${onShelf} places on it only from the top`);
      expect(onShelf).toBeGreaterThan(0);
      expect(faults.slice(0, 8)).toEqual([]);
    }, T);

    it.skip('3. one enemy, the knight; nothing left standing there', () => {
      const { on } = levels(seed);
      const rec = recordOf(on), K = DUGOUT_PIECES.knight, hf = new Heightfield(on.terrain);
      const there = on.spawns.enemies.filter((e) => within(e.pos, REGION));
      expect(there).toHaveLength(1);
      const [e] = there, y = hf.height(K.x, K.z);
      expect(e).toEqual({ leg: 4, id: rec.knight.id, kind: 'ninja', class: 'heavy', pos: { x: -61.5, y, z: 648 }, yaw: Math.PI / 2, groupId: rec.knight.group, ambush: { at: { x: -62.25, y: hf.height(-62.25, 648), z: 648 }, radius: 8.25 } });
      const others = on.spawns.enemies.filter((q) => q !== e);
      const lowest = (used: readonly number[]) => { let n = 9700; while (used.includes(n)) n++; return n; };
      expect([e.id, e.groupId]).toEqual([lowest(others.map((q) => q.id)), lowest(others.map((q) => q.groupId))]);
      const open = openGround(on);
      const stands = (b: Box3): boolean => {
        for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) if (open(b.min.x + ((b.max.x - b.min.x) * i) / 8, b.min.z + ((b.max.z - b.min.z) * j) / 8)) return true;
        return false;
      };
      const left = [
        ...on.solids.filter((s) => !rec.added.solids.includes(s.id) && (touches(s.box, GAP) || touches(s.box, BAY)) && stands(s.box)).map((s) => `${s.tag ?? s.material} #${s.id}`),
        ...on.decor.filter((d) => !rec.added.decor.includes(d.id) && open(d.pos.x, d.pos.z)).map((d) => `${d.kind} ${d.id} at ${show(d.pos)}`),
      ];
      const finds = on.finds?.filter((f) => f.id === 704) ?? [];
      expect(findProblems(on), 'the game’s own check of the finds').toEqual([]);
      const stone = solidOf(on, rec.stone).box;
      expect(finds).toEqual([{ id: 704, kind: 'shuriken', pos: { x: -69.7, y: stone.max.y, z: 648 } }]);
      expect(rec.candles.map((id) => on.decor.find((d) => d.id === id)?.tag)).toEqual(['dugout-candle', 'dugout-candle']); // (never 'mourners-candle': those are the offerings in the Mourners' battle)
      say(seed, '3', `the knight #${e.id}, group ${e.groupId}; left standing: ${left.join(', ') || 'nothing'}`);
      expect(left).toEqual([]);
    }, T);

    it.skip('3. no slow growth from x -72 to the gap’s mouth, x -48', () => {
      const { on } = levels(seed);
      const ph = new PhysicsWorld(on);
      const depth = (x: number, z: number) => denseDepth({ level: on, physics: ph }, { x, y: ph.terrainHeight(x, z), z });
      const deep: { x: number; z: number; d: number }[] = [];
      const open = openGround(on);
      let n = 0;
      for (let x = BAY.x0; x <= GAP.x1; x += 0.5) for (let z = BAY.z0; z <= BAY.z1; z += 0.5) {
        if (!open(x, z)) continue;
        n++;
        const d = depth(x, z);
        if (d > 0) deep.push({ x, z, d });
      }
      const worst = deep.reduce((m, q) => (q.d > m.d ? q : m), { x: 0, z: 0, d: 0 });
      const control = Math.max(...[-47, -46, -45, -44, -43].map((x) => depth(x, 648)));
      say(seed, '3', `growth at ${deep.length} of ${n} points${deep.length ? `, x ${Math.min(...deep.map((q) => q.x))} … ${Math.max(...deep.map((q) => q.x))}, the deepest ${worst.d.toFixed(2)} m at (${worst.x}, ${worst.z})` : ''}; the control, before the gap: ${control.toFixed(2)} m`);
      expect(control).toBeGreaterThan(0);
      expect(deep.slice(0, 5)).toEqual([]);
    }, T);

    it.skip('4. he walks in from D5 and out again, and to the find, without a jump', () => {
      const { on } = levels(seed);
      const sim = new Sim(alone(on)), { p } = realPlayer(sim);
      let jumps = 0, put = 0;
      sim.events.on('jump', () => void jumps++);
      sim.events.on('playerReturned', () => void put++);
      p.respawn({ x: D5.x, y: sim.physics.terrainHeight(D5.x, D5.z), z: D5.z }, sim.context(emptyInput(), FIXED_DT));
      const inside: [number, number][] = [[-53, 648], [MIDDLE.x, MIDDLE.z]];
      const wrong = [walkAll(sim, p, [...[...WAY].reverse(), ...inside]), walkAll(sim, p, [...[...inside].reverse(), ...WAY])].filter(Boolean);
      const find = on.finds!.find((f) => f.id === 704)!.pos;
      p.respawn({ x: -66, y: sim.physics.terrainHeight(-66, 648), z: 648 }, sim.context(emptyInput(), FIXED_DT));
      const far = () => Math.hypot(p.pos.x - find.x, p.pos.y - find.y, p.pos.z - find.z);
      let near = far();
      for (let k = 0; k < 300; k++) sim.step(press(Math.atan2(find.x - p.pos.x, find.z - p.pos.z)), FIXED_DT), (near = Math.min(near, far()));
      say(seed, '4', `${wrong.join(' | ') || 'in and out'}; ${near.toFixed(2)} m from the find; ${jumps} jumps, put back ${put} times`);
      expect(wrong).toEqual([]);
      expect(near).toBeLessThanOrEqual(1);
      expect([jumps, put]).toEqual([0, 0]);
    }, T);

    it('5. nobody is held, and nobody shakes: let fall over all of it, and pushing from twelve places', () => {
      const { on, off } = levels(seed);
      const area = { x0: BAY.x0 - 3, x1: -38, z0: BAY.z0 - 3, z1: BAY.z1 + 3 };
      const f = falls(on, area);
      const g = falls(off, area);
      say(seed, '5', `RIM, #520's crest AND Movement's final cure in: dugout on ${f.held.length} of ${f.count()} held, off ${g.held.length} of ${g.count()}`);
      for (const [name, l] of [['on', f.held], ['off', g.held]] as const) for (const h of l.slice(0, 40)) say(seed, '5', `RIM ${name}: ${h}`);
      const places = [[-57, 645.5], [-57, 650.5], [-62, 643], [-62, 653], [-66, 645.5], [-66, 650.5], [-69, 647], [-69, 649], [-53, 648], [-49, 648], [-41.7, 650.2], [-41.6, 646.3]].map(([x, z]) => ({ x, z }));
      const t = pushes(on, places, [false], 'still');
      const c = falls(wedged(on), { x0: -70.5, x1: -70.5, z0: 645, z1: 651 });
      // (the shaking measure, on a track 4 cm to and fro, and on one that stands still)
      const track = (d: number) => { const s = shakes(); return Array.from({ length: 60 }, (_, k) => s({ x: k % 2 ? d : 0, y: 0, z: 0 }, true)).some(Boolean); };
      say(seed, '5', `falls: ${f.held.length} of ${f.count()} held, ${f.shaking.length} shake: ${[...f.held, ...f.shaking].slice(0, 3).join(' | ')}`);
      say(seed, '5', `pushing: ${t.held.length} of ${t.count()} held, ${t.shaking.length} shake: ${[...t.held, ...t.shaking].slice(0, 3).join(' | ')}; the control, behind a slab: ${c.held.length} of ${c.count()} held`);
      expect(c.held.length).toBeGreaterThan(0);
      expect([track(0.04), track(0)]).toEqual([true, false]);
      expect(t.count()).toBe(12 * 72);
      expect([...f.held, ...t.held].slice(0, 8)).toEqual([]);
      expect([...f.shaking, ...t.shaking].slice(0, 8)).toEqual([]);
    }, T);

    it('6. a fall from the rim ends on the bay’s floor, on his feet and unhurt, and he walks out', () => {
      const run = (L: Level) => {
        const sim = new Sim(alone(L)), { p } = realPlayer(sim), hf = sim.physics.terrain;
        const floor = hf.height(MIDDLE.x, MIDDLE.z), faults: string[] = [];
        let n = 0, what = '';
        sim.events.on('playerReturned', (e) => void (what = `put back (${e.reason})`));
        sim.events.on('playerDied', () => void (what = 'died'));
        for (const a of directions(24)) {
          // THE RIM: the first place outwards, more than 8 m up, where he could stand; none in 16 m: the wall itself, 8 m up
          let rim: Vec3 | null = null, wall: Vec3 | null = null;
          for (let d = 4; d <= 16 && !rim; d += 0.25) {
            const q = { x: MIDDLE.x + Math.sin(a) * d, y: 0, z: MIDDLE.z + Math.cos(a) * d };
            q.y = under(sim.physics, q.x, q.z);
            if (q.y < floor + 8) continue;
            wall ??= q;
            if (realStandable(hf, q.x, q.z)) rim = q;
          }
          const from = rim ?? wall;
          if (!from) continue; // (towards the gap there is no rim)
          n++;
          p.respawn({ x: MIDDLE.x, y: floor, z: MIDDLE.z }, sim.context(emptyInput(), FIXED_DT));
          for (let k = 0; k < 5; k++) sim.step(press(null), FIXED_DT);
          Object.assign(p.pos, from, { y: from.y + 0.5 });
          Object.assign(p.vel, STILL);
          what = '';
          const hp = p.hp();
          // (on towards the middle until he is off the rim, then he lets go)
          for (let k = 0; k < 600; k++) sim.step(press(p.pos.y > floor + 5 && k < 240 ? a + Math.PI : null), FIXED_DT);
          const q = p.pos;
          const say2 = (s: string) => faults.push(`from the rim at ${show(from)}: ${s}`);
          if (what) { say2(what); continue; }
          if (p.hp() < hp) say2(`hurt, ${hp} → ${p.hp()}`);
          // (the wall's foot slopes up from the floor: up to 1.5 m over it he is in the bay, and the walk out below is the proof)
          if (!p.body.grounded || Math.abs(q.y - floor) > 1.5 || !within(q, BAY)) { say2(`he ends at ${show(q)}, ${p.body.grounded ? 'on his feet' : p.body.mode}`); continue; }
          const out = walkAll(sim, p, [[-58, 648], [-53, 648], ...WAY]);
          if (out) say2(out);
        }
        return { n, faults };
      };
      const { on } = levels(seed);
      const [r, c] = [run(on), run(wedged(on))];
      say(seed, '6', `RIM ${r.n} falls, ${r.faults.length} faults: ${r.faults.join(' | ')}; the control, a slab before the back wall: ${c.faults.length} of ${c.n}`);
      expect(r.n).toBeGreaterThan(12);
      expect(c.faults.length).toBeGreaterThan(0);
      expect(r.faults.slice(0, 8)).toEqual([]);
    }, T);

    it.skip('7. nobody climbs out of the bay, and from the spur and the boulders nobody gets up on the rock', () => {
      const { on } = levels(seed);
      const hf = new Heightfield(on.terrain), floor = hf.height(MIDDLE.x, MIDDLE.z);
      const starts = [[-57, 648], [-58, 645], [-58, 651], [-61.5, 643.5], [-62, 652.5], [-65, 645.5], [-65, 650.5], [-68, 648]].map(([x, z]): Start => ({ name: `the floor (${x}, ${z})`, at: { x, y: hf.height(x, z), z }, placed: false }));
      const inBay = (L: Level) => {
        const c = collector();
        let highest = -Infinity;
        const n = chains(L, starts, (q, what) => {
          if (!within(q, BAY)) return;
          highest = Math.max(highest, q.y - floor);
          if (q.y > floor + 3) c.note(q, what);
        });
        return { n, c, highest };
      };
      // THE SPUR's TOPS: the highest places on it where he can stand, 1 m apart
      const spots: Vec3[] = [];
      for (let x = -47; x <= -40.5; x += 0.5) for (let z = 641; z <= 652; z += 0.5) if (hf.height(x, z) > floor + 1 && hf.height(x, z) < floor + 4 && realStandable(hf, x, z)) spots.push({ x, y: hf.height(x, z), z });
      const spur: Vec3[] = [];
      for (const q of spots.sort((a, b) => b.y - a.y)) if (spur.length < 8 && spur.every((s) => Math.hypot(s.x - q.x, s.z - q.z) >= 1)) spur.push(q);
      const tops: Start[] = [...spur.map((at) => ({ name: `the spur ${show(at)}`, at, placed: false })), ...boulders(on).map((b) => ({ name: `boulder ${b.i + 1}`, at: { x: b.x, y: b.top + 0.02, z: b.z }, placed: true }))];
      const above = (L: Level, ticks?: number) => {
        const c = collector();
        let highest = -Infinity;
        const n = chains(L, tops, (q, what) => {
          highest = Math.max(highest, q.y);
          if (q.y > HIGH) c.note(q, what);
        }, ticks);
        return { n, c, highest };
      };
      const [a, b] = [inBay(on), above(on)];
      // CONTROLS: a shelf 3.6 m up in the bay's back wall; the northern cliff laid down to a slope he runs up
      const shelf = inBay(copy(on, { heights: [-70, -72, -74].flatMap((x) => [646, 648, 650].map((z) => [x, z, floor + 3.6] as const)) }));
      const slope: [number, number, number][] = [];
      for (let x = -52; x <= -30; x += 2) for (let z = 656; z <= 680; z += 2) slope.push([x, z, Math.min(HIGH + 1, floor + (z - 654) * 1.05)]);
      const ramp = above(copy(on, { heights: slope }), 420);
      say(seed, '7', `from the floor: ${a.n} tries, the highest ${a.highest.toFixed(2)} m over it, ${a.c.count()} steps over 3 m; the control, a shelf: ${shelf.c.count()}`);
      say(seed, '7', `from ${spur.length} places on the spur and ${tops.length - spur.length} boulders: ${b.n} tries, the highest y ${b.highest.toFixed(2)}, ${b.c.count()} steps over ${HIGH}; the control, a slope: ${ramp.c.count()}`);
      expect(spur.length).toBeGreaterThan(0);
      expect(shelf.c.count()).toBeGreaterThan(0);
      expect(ramp.c.count()).toBeGreaterThan(0);
      expect(a.c.list()).toEqual([]);
      expect(b.c.list()).toEqual([]);
    }, T);

    it.skip('8. the find’s stone is no place to stand or rest; the rules for slide-off tops hold', () => {
      const { off, on } = levels(seed);
      const s = solidOf(on, recordOf(on).stone);
      const r = dropsOn(on, [s], 13);
      const plain = copy(on, { solids: on.solids.map((q) => (q.id === s.id ? { ...q, slideTop: undefined } : q)) });
      const c = dropsOn(plain, [s], 1);
      const was = new Set(capExitProblems(off, new PhysicsWorld(off)));
      const exits = capExitProblems(on, new PhysicsWorld(on)).filter((q) => !was.has(q));
      say(seed, '8', `${r.touched} of ${r.drops} drops touch, ${r.unplaced} without a clear start, ${r.footholds.length} footholds, ${r.rescued} put back; the control, without the flag: ${c.footholds.filter((f) => f.rest).length} rests; ${was.size} older faults of other tops`);
      expect(c.footholds.filter((f) => f.rest).length).toBeGreaterThan(0);
      expect(r.footholds.slice(0, 5)).toEqual([]);
      expect(r.faults.slice(0, 8)).toEqual([]);
      expect(slideTopProblems(on)).toEqual([]);
      expect(exits).toEqual([]);
      expect([...was]).toEqual([]);
    }, T);
  });
