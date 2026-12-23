// THE BROKEN SHELVES (`valleyShelf.ts`) on the finished journey, against the same level without them, each part for ALL FOUR:
//  a. HEIGHTS: every vertex of the four boxes that lay in its shelf's height band, and no other, 1 to 6 m up, and painted as rock;
//  b. NOTHING ELSE: what does not stand on an edited cell is identical, ids included; nothing built stands there; the same enemies;
//  c. THE LOOK: most of each is steeper than 45°, where it was flat;
//  d. THE STEP UP: the lowest place to stand on it is at least 1 m higher than it was, and 8.5 m over all he can stand on in front of it;
//  e. THE REAL PLAYER, FROM BELOW: 3,000 aimed leaps per shelf from the best places in front of it (y < 78), every second one with Phase: never on
//     his feet on it, never hanging from it. The same on the level without the slabs is only printed: that is a question about the build as it was.
//     From above is no part of this: from the upper valley (north of z 656) he can come over onto the second shelf, with the slabs or without,
//     so a try that takes him up there ends, and is no way onto the shelf from below: it is printed how many did;
//  f. THE CONTROL: with the old heights put back the measure of (c) says flat.
// Always seeds 1, 2 and 3.
import { describe, expect, it } from 'vitest';
import { FIXED_DT, type InputState, type Level, type TerrainData } from '../core/contract';
import { emptyInput } from '../core/input';
import { Rng } from '../core/math';
import { Sim } from '../core/sim';
import { PhysicsWorld } from '../core/physics';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { realStandable } from './forestGround';
import { CHAINS, chainStep, realPlayer } from './realTries.testkit';
import { VALLEY_SHELF, VALLEY_SHELF_OF } from './valleyShelf';
import { DUGOUT_OF } from './dugout';
import { DUGOUT } from './dugoutOn';

const SEEDS = [1, 2, 3];
const T = 2_400_000;
type Rect = { x0: number; x1: number; z0: number; z1: number };
interface Shelf {
  name: string;
  /** what may be raised: the vertices of the box that lay in the band */
  BOX: Rect;
  BAND: { y0: number; y1: number };
  /** the shelf as he sees it: here he must not be on his feet over `y` */
  W: Rect & { y: number };
  /** the ground in front of it, searched for the highest place he can stand on under `UNDER` */
  FRONT: Rect & { reach: number };
  /** a take-off that is always one of them, where one was seen, and the place on the shelf that one try in four is aimed at */
  NAMED?: { x: number; z: number };
  AIM: { x: number; z: number };
  /** (c) under this share of steep ground it is flat, and whether the share is of the whole window or only of its places over `W.y` */
  FLAT: number;
  /** what counts as below it: the ground he may start from lies under this */
  UNDER: number;
  /** he may come at it from any side, not only from the east */
  AROUND?: true;
  WHOLE: boolean;
  /** (e) there must be more take-offs than this; and what the seed is multiplied with for the choices */
  STARTS: number;
  RNG: number;
}
/** the boxes, the bands and the limits as they were ordered, on purpose not read from the step's own data */
const SHELVES: Shelf[] = [
  {
    name: 'the first', BOX: { x0: -62, x1: -48, z0: 562, z1: 592 }, BAND: { y0: 79.0, y1: 80.1 },
    W: { x0: -63, x1: -48, z0: 563, z1: 592, y: 78 }, FRONT: { x0: -74, x1: 10, z0: 538, z1: 656, reach: 55 }, NAMED: { x: -33, z: 552 }, AIM: { x: -51, z: 584 },
    FLAT: 0.4, UNDER: 78, WHOLE: true, STARTS: 12, RNG: 7001, // (measure and choices as they were when it was the only one: its numbers can be compared)
  },
  {
    name: 'the second', BOX: { x0: -64, x1: -52, z0: 622, z1: 636 }, BAND: { y0: 80.0, y1: 81.6 },
    W: { x0: -65, x1: -51, z0: 623, z1: 637, y: 78 }, FRONT: { x0: -74, x1: 10, z0: 568, z1: 656, reach: 55 }, AIM: { x: -55, z: 630 },
    FLAT: 0.45, UNDER: 78, WHOLE: false, STARTS: 6, RNG: 9001, // (its window's corners reach over the edge: the face below is no part of the measure)
  },
  {
    // (the shoulder in the east: from the valley's floor north of it and from the Ronin's side south of it. The hillside east of x 112 is no ground he gets to)
    name: 'the third', BOX: { x0: 90, x1: 128, z0: 532, z1: 540 }, BAND: { y0: 88.0, y1: 90.7 },
    W: { x0: 89, x1: 129, z0: 531, z1: 541, y: 87 }, FRONT: { x0: 60, x1: 112, z0: 480, z1: 600, reach: 55 }, AIM: { x: 97, z: 536 },
    FLAT: 0.4, UNDER: 75, AROUND: true, WHOLE: false, STARTS: 6, RNG: 11003,
  },
  {
    name: 'the fourth', BOX: { x0: -54, x1: -42, z0: 550, z1: 560 }, BAND: { y0: 87.4, y1: 88.6 },
    W: { x0: -55, x1: -41, z0: 550, z1: 560, y: 86 }, FRONT: { x0: -74, x1: 10, z0: 538, z1: 656, reach: 55 }, AIM: { x: -43, z: 556 },
    FLAT: 0.7, UNDER: 78, WHOLE: false, STARTS: 6, RNG: 13007, // (small and narrow: half of it is its own edge)
  },
];
const RISE = { least: 1, most: 6 };
/** (g) THE RIB north of the second shelf, x along it and z across: where it may be raised, and how far its crest has to stand over any place he stands on there (the
 *  lead's 8.5 m; a real player's reach is 6.7) */
const RIB = { x0: -66, x1: -52, z0: 638, z1: 656, over: 8.5 };
/** the upper valley, reached by the proper climb: on the ground north of `z` and over `y` a try is over */
const UPPER = { z: 656, y: 77 };
/** tries per seed, build and shelf */
const TRIES = 3000;
/** m/s, the sprint he leaves the ground with */
const SPRINT = 12.5;

type At = { x: number; y: number; z: number };
/** a take-off that is always one of them. `touch`: a top that sheds him: put on it at full sprint with every move left, more than any real touch leaves him */
type Extra = At & { kind: string; touch?: true };
const show = (q: At) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;
/** every fault counted, the first 30 kept as texts */
const collector = (): { n: number; texts: string[]; note: (s: string) => void } => {
  const texts: string[] = [];
  const f = { n: 0, texts, note };
  function note(s: string): void {
    f.n++;
    if (texts.length < 30) texts.push(s);
  }
  return f;
};

const build = (seed: number, on: boolean): Level => {
  VALLEY_SHELF.on = on;
  try {
    return buildJourney(seed);
  } finally {
    VALLEY_SHELF.on = true;
  }
};
// (built once per seed: no test changes a level, the simulations run on their own copy of its lists)
const LEVELS = new Map<number, { off: Level; on: Level }>();
const levels = (seed: number) => {
  let l = LEVELS.get(seed);
  if (!l) LEVELS.set(seed, (l = { off: build(seed, false), on: build(seed, true) }));
  return l;
};

/** the finished level WITH THE HIDDEN DUGOUT beside the maze, for row (h) alone: every other row stays without it */
const WITH_DUGOUT = new Map<number, Level>();
const withDugout = (seed: number): Level => {
  let l = WITH_DUGOUT.get(seed);
  if (!l) {
    const was = DUGOUT.on;
    DUGOUT.on = true;
    try {
      WITH_DUGOUT.set(seed, (l = build(seed, true)));
    } finally {
      DUGOUT.on = was;
    }
  }
  return l;
};
/** what the dugout adds to stand on or touch, every one a take-off of its own: the bay's floor, the hump before it and the boulders' tops, read from the level */
function dugoutStarts(level: Level): Extra[] {
  const hf = new Heightfield(level.terrain);
  const out: Extra[] = [];
  for (let x = -69; x <= -49; x += 4) for (const z of [645, 649]) if (hf.height(x, z) < 67.5) out.push({ kind: 'the bay', x, y: hf.height(x, z), z });
  for (let x = -47; x <= -41; x += 2) for (let z = 643; z <= 651; z += 2) if (hf.height(x, z) > 67.5) out.push({ kind: 'the hump', x, y: hf.height(x, z), z });
  // (each boulder twice: there are only a few)
  for (const b of DUGOUT_OF.get(level)!.boulders) if (b.id !== null) for (let k = 0; k < 2; k++) out.push({ kind: 'the boulders', x: b.x, y: b.top, z: b.z, touch: true });
  return out;
}

/** (c) the share of a shelf that is steeper than 45°, every 0.125 m, from the heights 0.25 m to either side */
function steepShare(t: TerrainData, { W, WHOLE }: Shelf): number {
  const hf = new Heightfield(t);
  let [n, steep] = [0, 0];
  for (let i = 0; i <= (W.x1 - W.x0) * 8; i++)
    for (let j = 0; j <= (W.z1 - W.z0) * 8; j++) {
      const [x, z] = [W.x0 + i / 8, W.z0 + j / 8];
      if (!WHOLE && hf.height(x, z) <= W.y) continue;
      n++;
      if (Math.hypot(hf.height(x + 0.25, z) - hf.height(x - 0.25, z), hf.height(x, z + 0.25) - hf.height(x, z - 0.25)) / 0.5 > 1) steep++;
    }
  return steep / n;
}

/** every place on a shelf where he stands, every 0.125 m */
function shelfPlaces(hf: Heightfield, { W }: Shelf): At[] {
  const out: At[] = [];
  for (let i = 0; i <= (W.x1 - W.x0) * 8; i++)
    for (let j = 0; j <= (W.z1 - W.z0) * 8; j++) {
      const [x, z] = [W.x0 + i / 8, W.z0 + j / 8];
      const y = hf.height(x, z);
      if (y > W.y && realStandable(hf, x, z)) out.push({ x, y, z });
    }
  return out;
}
/** every place in front of it, under `UNDER`, where he stands, every 0.5 m */
function frontPlaces(hf: Heightfield, { FRONT, UNDER }: Shelf): At[] {
  const out: At[] = [];
  for (let x = FRONT.x0; x <= FRONT.x1; x += 0.5)
    for (let z = FRONT.z0; z <= FRONT.z1; z += 0.5) {
      const y = hf.height(x, z);
      if (y < UNDER && realStandable(hf, x, z)) out.push({ x, y, z });
    }
  return out;
}
/** (d) the lowest place on the shelf, and the highest place in front of it reachable on foot from the valley floor (no height cap: any
 *  walkable ramp or ledge from the floor is counted, while unreachable high cliffs and other closed shelves are excluded) */
function stepUp(t: TerrainData, shelf: Shelf): { low: At; below: At; places: number } {
  const hf = new Heightfield(t);
  const on = shelfPlaces(hf, shelf);
  let low: At = { x: NaN, y: Infinity, z: NaN };
  for (const q of on) if (q.y < low.y) low = q;
  const { FRONT, W } = shelf, step = 0.5;
  const nx = Math.floor((FRONT.x1 - FRONT.x0) / step) + 1, nz = Math.floor((FRONT.z1 - FRONT.z0) / step) + 1;
  const stand = new Uint8Array(nx * nz), ht = new Float32Array(nx * nz), seen = new Uint8Array(nx * nz);
  const q: number[] = [];
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = FRONT.x0 + i * step, z = FRONT.z0 + j * step, k = j * nx + i;
      if (x >= W.x0 && x <= W.x1 && z >= W.z0 && z <= W.z1) continue;
      const y = hf.height(x, z);
      ht[k] = y;
      if (realStandable(hf, x, z)) {
        stand[k] = 1;
        if (y < 68) (seen[k] = 1), q.push(k);
      }
    }
  for (let h = 0; h < q.length; h++) {
    const k = q[h], i = k % nx, j = (k - i) / nx, y = ht[k];
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = i + di, nj = j + dj;
        if (ni < 0 || ni >= nx || nj < 0 || nj >= nz) continue;
        const nk = nj * nx + ni;
        if (!seen[nk] && stand[nk] && Math.abs(ht[nk] - y) <= 1.0) (seen[nk] = 1), q.push(nk);
      }
  }
  let below: At = { x: NaN, y: -Infinity, z: NaN };
  for (let k = 0; k < nx * nz; k++) {
    if (!seen[k] || ht[k] <= below.y) continue;
    const i = k % nx, j = (k - i) / nx, x = FRONT.x0 + i * step, z = FRONT.z0 + j * step;
    if (Math.hypot(x - low.x, z - low.z) <= FRONT.reach) below = { x, y: ht[k], z };
  }
  return { low, below, places: on.length };
}

/** the level without its enemies, the real player in it with Phase (`palaceRim.test.ts`: he has it by then, and a try without it does not press it),
 *  and what the game did to him since `ev.what` was cleared: 'unstuck', 'water', 'hazard' (put back on safe ground) or 'died' */
function simOf(level: Level) {
  const sim = new Sim({ ...level, solids: [...level.solids], zones: [...level.zones], spawns: { ...level.spawns, enemies: [] } });
  const { p, airSpins } = realPlayer(sim);
  (p as unknown as { grantAbility(id: 'phase'): void }).grantAbility('phase');
  const ev = { what: '', phase: 0 };
  /** Phase presses the game refused, by its reason */
  const refused: Record<string, number> = { geometry: 0, state: 0, cooldown: 0 };
  sim.events.on('abilityDenied', (e) => void (e.ability === 'phase' && refused[e.reason]++));
  // (a real step has a place it goes to; the vanish on the spot has none)
  sim.events.on('abilityUsed', (e) => void (e.id === 'phase' && e.to && ev.phase++));
  sim.events.on('playerReturned', (e) => void (ev.what = e.reason));
  sim.events.on('playerDied', () => void (ev.what = 'died'));
  return { sim, p, ev, airSpins, refused };
}

/** the tries that press Phase, by where they start: 9 m and more to the rock before the shelf (a step has room), or nearer. `rock`: no step made, and refused for the rock in front of him */
interface Presses { tries: number; stepped: number; got: number; rock: number }
interface Tries { /** tries by the kind of the caller's take-offs */ by: Record<string, number>; tries: number; got: number; feet: string[]; highest: number; fired: number; twice: number; refused: Record<string, number>; phased: number; spins: number; starts: At[]; room: number; far: Presses; near: Presses; named: boolean; unplaced: number; upper: number }
/** (e) aimed leaps at a shelf from the places in front of it, all of them under `UNDER`. `upper`: how many ended in the upper valley */
function tries(level: Level, seed: number, shelf: Shelf, extra: Extra[] = []): Tries {
  const { W, NAMED, AIM, AROUND, UNDER } = shelf;
  const { sim, p, ev, airSpins, refused } = simOf(level);
  const hf = sim.physics.terrain;
  /** HE STARTS ON HIS FEET ON REAL GROUND, so the height he may grab an edge at counts from there: put down, he stands for 12 ticks. False: no such place */
  const stand = (q: At): boolean => {
    const y = Math.max(...[[0, 0], [0.315, 0.315], [0.315, -0.315], [-0.315, 0.315], [-0.315, -0.315]].map(([a, b]) => hf.height(q.x + a, q.z + b)));
    p.respawn({ x: q.x, y: y + 0.05, z: q.z }, sim.context(emptyInput(), FIXED_DT));
    ev.what = '';
    for (let k = 0; k < 12; k++) sim.step(emptyInput(), FIXED_DT);
    return !ev.what && p.body.grounded && !p.body.groundSolid && Math.hypot(p.pos.x - q.x, p.pos.z - q.z) < 0.3 && p.pos.y < W.y;
  };
  /** the bare ground: no solid over it, no water on it */
  const bare = (q: At) => !sim.physics.groundHeight(q.x, q.z).solid && !sim.physics.waterAt(q.x, q.z);
  const usable = (q: At) => q.y < UNDER && realStandable(hf, q.x, q.z) && bare(q) && stand(q);
  // THE TAKE-OFFS: the named one, where there is one, and what lies within 2 m of it, every metre …
  const starts: At[] = [];
  const ground = (x: number, z: number): At => ({ x, y: hf.height(x, z), z });
  let named = false;
  if (NAMED) {
    named = usable(ground(NAMED.x, NAMED.z));
    if (named) starts.push(ground(NAMED.x, NAMED.z));
    for (let a = -2; a <= 2; a++)
      for (let b = -2; b <= 2; b++) {
        const q = ground(NAMED.x + a, NAMED.z + b);
        if ((a || b) && Math.hypot(a, b) <= 2 && usable(q)) starts.push(q);
      }
    // (the point itself is a slope on seed 3; what counts is that he starts there or within those 2 m)
    named = starts.length > 0;
  }
  // … and the 12 with least to climb for their distance to a place on the shelf (of those the lowest on each square metre), east of it: behind it is no way
  const squares = new Map<string, At>();
  for (const q of shelfPlaces(hf, shelf)) {
    const k = `${Math.floor(q.x)} ${Math.floor(q.z)}`;
    const was = squares.get(k);
    if (!was || q.y < was.y) squares.set(k, q);
  }
  const goals = [...squares.values()];
  const costs: { q: At; cost: number }[] = [];
  for (const q of frontPlaces(hf, shelf)) {
    if (AROUND ? q.x > W.x0 && q.x < W.x1 && q.z > W.z0 && q.z < W.z1 : q.x <= W.x1) continue;
    let cost = Infinity;
    for (const g of goals) {
      const d = Math.hypot(g.x - q.x, g.z - q.z);
      if (d >= 6 && d <= 45) cost = Math.min(cost, g.y - q.y + 0.35 * d);
    }
    if (cost < Infinity) costs.push({ q, cost });
  }
  costs.sort((a, b) => a.cost - b.cost);
  const best: At[] = [];
  for (const { q } of costs) {
    if (best.length === 12) break;
    if (best.every((o) => Math.hypot(o.x - q.x, o.z - q.z) > 2) && usable(q)) best.push(q);
  }
  starts.push(...best);
  // … and ten more with 9 m and more to the rock: right at the foot of the rock a Phase step ends in it at once, from here it carries him
  /** THE ROOM A STEP HAS from here: metres toward the nearest point of the shelf until the ground stands 2.5 m over him. Not the distance to the shelf: before the
   *  fourth the rock juts out up to 8 m in front of it, and of 1,125 tries from "9 m and more" only 329 could step (2026-12-23) */
  const off = (q: At): number => {
    const [tx, tz] = [Math.min(Math.max(q.x, W.x0), W.x1), Math.min(Math.max(q.z, W.z0), W.z1)];
    const d = Math.hypot(tx - q.x, tz - q.z);
    for (let u = 0.5; u < d; u += 0.25) if (hf.height(q.x + ((tx - q.x) * u) / d, q.z + ((tz - q.z) * u) / d) > q.y + 2.5) return u;
    return d;
  };
  // … and the ones named by the caller, all of them on which he stands
  const kinds = new Map<At, string>();
  for (const q of extra) if (q.touch || usable(q)) starts.push(q), kinds.set(q, q.kind);
  let more = 0;
  for (const { q } of costs) {
    if (more === 10) break;
    if (off(q) >= 9 && starts.every((o) => Math.hypot(o.x - q.x, o.z - q.z) > 4) && usable(q)) starts.push(q), more++;
  }

  // THE TAKE-OFFS WITH ROOM FOR A STEP, 9 m and more to the rock: nearer than that he is at the foot of the rock when he presses, and the game refuses a step into
  // rock (2026-12-23: the most of all refusals). There Phase cannot help him; three in four of the tries that press it start out here, the fourth at the foot: a player does stand there and press everything
  const room = starts.filter((q) => off(q) >= 9);
  const close = starts.filter((q) => off(q) < 9);
  // (Phase on top of what the chain does, pressed from tick `at` on until the game lets him: pressed for one tick only it was refused in five tries of six, in the middle of a stroke or right at the rock)
  let ask = false;
  const through = { step: (input: InputState, dt: number) => sim.step(ask ? { ...input, pressed: { ...input.pressed, ability3: true }, down: { ...input.down, ability3: true } } : input, dt) } as unknown as Sim;
  const out: Tries = { by: {}, tries: 0, got: 0, feet: [], highest: -Infinity, fired: 0, twice: 0, refused, phased: 0, spins: 0, starts, room: room.length, far: { tries: 0, stepped: 0, got: 0, rock: 0 }, near: { tries: 0, stepped: 0, got: 0, rock: 0 }, named, unplaced: 0, upper: 0 };
  const spins0 = airSpins();
  const rng = new Rng(shelf.RNG * seed); // (the same choices on both builds and in every run)
  const turns = new Map<At[], number>();
  for (let n = 0; n < TRIES && starts.length; n++) {
    // (every take-off in turn, once without and once with Phase; one try in four at `AIM`, the others along the east edge)
    const phase = n % 2 === 1;
    const pool = !phase ? starts : n % 8 !== 1 && room.length ? room : close.length ? close : starts;
    // (each pool by its own count: every take-off of it in turn, and round by round one Phase step or two)
    const turn = turns.get(pool) ?? 0;
    turns.set(pool, turn + 1);
    const from = pool[turn % pool.length];
    const aim = rng.chance(0.25) ? AIM : AROUND ? { x: rng.range(W.x0, W.x1), z: rng.chance(0.5) ? W.z0 + 1 : W.z1 - 1 } : { x: rng.range(W.x1 - 2, W.x1), z: rng.range(W.z0, W.z1) };
    const spread = (rng.range(-14, 14) * Math.PI) / 180;
    const c = rng.int(0, CHAINS.length - 1);
    const at = rng.int(8, 67);
    const [, ...rest] = CHAINS[c];
    const touch = (from as Extra).touch;
    if (touch) {
      p.respawn({ x: from.x, y: from.y + 1.2, z: from.z }, sim.context(emptyInput(), FIXED_DT));
      Object.assign(p.pos, { x: from.x, y: from.y + 0.02, z: from.z });
      p.body.airJumpAvailable = p.body.airDashAvailable = true;
    } else if (!stand(from)) {
      out.unplaced++;
      continue;
    }
    out.tries++;
    if (kinds.has(from)) out.by[kinds.get(from)!] = (out.by[kinds.get(from)!] ?? 0) + 1;
    const yaw = Math.atan2(aim.x - p.pos.x, aim.z - p.pos.z) + spread;
    // (the run-up as in the pattern: he has his full sprint on the spot, one tick before the jump. More than he has from a small place: it can only help him)
    Object.assign(p.body.vel, { x: Math.sin(yaw) * SPRINT, y: 0, z: Math.cos(yaw) * SPRINT });
    ev.what = '';
    ev.phase = 0;
    const [got0, rock0] = [out.got, refused.geometry];
    // (one step, or both he has in the air — alternating every turn so pools larger than their budget still get two-step tries)
    const steps = 1 + ((turn + Math.floor(turn / pool.length)) % 2);
    let stepped = false;
    for (let k = 0; k < 200; k++) {
      ask = phase && k >= at && ev.phase < steps;
      const [ax, az] = [p.pos.x, p.pos.z];
      chainStep(through, p, yaw, k, [1, ...rest]);
      const q = p.pos;
      // (pressed in the middle of a stroke the step comes some ticks later: any tick from the press on that carries him over 1.5 m is one)
      if (phase && k >= at && !ev.what && Math.hypot(q.x - ax, q.z - az) > 1.5) stepped = true;
      if (Math.hypot(Math.max(W.x0 - q.x, 0, q.x - W.x1), Math.max(W.z0 - q.z, 0, q.z - W.z1)) <= 2.5) out.highest = Math.max(out.highest, q.y);
      const hangs = p.body.mode === 'ledgeHang';
      if (q.x >= W.x0 && q.x <= W.x1 && q.z >= W.z0 && q.z <= W.z1 && q.y > W.y && (p.body.grounded || hangs)) {
        out.got++;
        if (out.feet.length < 30) out.feet.push(`from ${show(from)} at (${aim.x.toFixed(1)}, ${aim.z.toFixed(1)}), ${((yaw * 180) / Math.PI).toFixed(0)}°, chain ${c}${phase ? `, Phase at tick ${at}${stepped ? '' : ' (no step made)'}` : ''}: ${ev.what ? `put there by the game (${ev.what})` : hangs ? 'hanging' : 'on his feet'} at ${show(q)} after ${k + 1} ticks`);
        break;
      }
      // (on his feet in the upper valley, where the proper climb takes him anyway: what he reaches from there he does not reach from below. Over, and not counted as a way up)
      if (!ev.what && p.body.grounded && q.z > UPPER.z && q.y > UPPER.y) {
        out.upper++;
        break;
      }
      // (put back by the game, or down again after his moves: this try is over)
      if (ev.what || (k > 60 && p.body.grounded)) break;
    }
    ask = false;
    if (stepped) out.phased++;
    if (ev.phase) out.fired++;
    if (ev.phase > 1) out.twice++;
    if (phase) {
      const kind = off(from) >= 9 ? out.far : out.near;
      kind.tries++;
      if (ev.phase) kind.stepped++;
      else if (refused.geometry > rock0) kind.rock++;
      kind.got += out.got - got0;
    }
  }
  out.spins = airSpins() - spins0;
  return out;
}

describe('the broken shelves', () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}: a. the vertices of the four flat tops, 1 to 6 m up, the rib behind the second, and no other`, () => {
      const { off, on } = levels(seed);
      const [a, b] = [off.terrain, on.terrain];
      expect([b.originX, b.originZ, b.cellSize, b.cols, b.rows, b.heights.length]).toEqual([a.originX, a.originZ, a.cellSize, a.cols, a.rows, a.heights.length]);
      const bad = collector();
      const changed: number[] = [];
      let rib = 0;
      const sums = SHELVES.map(({ name }) => ({ name, want: 0, raised: 0, least: Infinity, most: -Infinity }));
      for (let i = 0; i < a.heights.length; i++) {
        const [was, is] = [a.heights[i], b.heights[i]];
        const [x, z] = [a.originX + (i % a.cols) * a.cellSize, a.originZ + Math.floor(i / a.cols) * a.cellSize];
        // (the shelf it is of, if any: the boxes do not meet)
        const listed = sums[SHELVES.findIndex(({ BOX, BAND }) => x >= BOX.x0 && x <= BOX.x1 && z >= BOX.z0 && z <= BOX.z1 && was >= BAND.y0 && was <= BAND.y1)] as (typeof sums)[number] | undefined;
        if (listed) listed.want++;
        if (is === was) {
          if (listed) bad.note(`not raised: (${x}, ${z}), ${was}`);
          continue;
        }
        changed.push(i);
        if (!listed && x >= RIB.x0 && x <= RIB.x1 && z >= RIB.z0 && z <= RIB.z1) {
          rib++;
          if (is < was) bad.note(`the rib lowered: (${x}, ${z}), ${was} → ${is}`);
          if (b.paint?.[i] !== 2) bad.note(`not painted as rock: (${x}, ${z}) is ${b.paint?.[i]}`);
          continue;
        }
        if (listed) {
          listed.raised++;
          listed.least = Math.min(listed.least, is - was);
          listed.most = Math.max(listed.most, is - was);
        } else bad.note(`changed, but of no shelf: (${x}, ${z}), ${was} → ${is}`);
        // (the difference of two heights near 80 is exact to about 1e-14)
        if (is - was < RISE.least - 1e-9 || is - was > RISE.most + 1e-9) bad.note(`raised by ${is - was} at (${x}, ${z})`);
        if (b.paint?.[i] !== 2) bad.note(`not painted as rock: (${x}, ${z}) is ${b.paint?.[i]}`);
      }
      for (const s of sums) console.log(`SHELF seed ${seed} a: ${s.name}: ${s.raised} of ${s.want} vertices raised, by ${s.least.toFixed(2)} to ${s.most.toFixed(2)} m; ${bad.n} faults on all`);
      expect(bad.texts).toEqual([]);
      for (const s of sums) {
        expect(s.want, s.name).toBeGreaterThan(0);
        expect(s.raised, s.name).toBe(s.want);
      }
      expect(rib, 'the rib raised').toBeGreaterThan(0);
      expect(VALLEY_SHELF_OF.get(on)!.rib.length).toBe(rib);
      expect(changed.length).toBe(sums.reduce((n, s) => n + s.want, 0) + rib);
      expect([...VALLEY_SHELF_OF.get(on)!.edited].sort((p, q) => p - q)).toEqual(changed);
      expect(VALLEY_SHELF_OF.has(off), 'built without it').toBe(false);
    }, T);

    it(`seed ${seed}: b. nothing else changes`, () => {
      const { off, on } = levels(seed);
      const t = off.terrain;
      const moved = t.heights.map((h, i) => h !== on.terrain.heights[i]);
      const cell = (v: number, o: number) => Math.floor((v - o) / t.cellSize);
      /** does this footprint touch a cell with a changed vertex? */
      const edited = (x0: number, z0: number, x1: number, z1: number) => {
        for (let r = Math.max(0, cell(z0, t.originZ)); r <= Math.min(t.rows - 2, cell(z1, t.originZ)); r++)
          for (let c = Math.max(0, cell(x0, t.originX)); c <= Math.min(t.cols - 2, cell(x1, t.originX)); c++) if ([0, 1, t.cols, t.cols + 1].some((o) => moved[r * t.cols + c + o])) return true;
        return false;
      };
      const bad = collector();
      const counts: string[] = [];
      const same = <Q>(kind: string, a: readonly Q[], b: readonly Q[], onIt: (q: Q) => boolean) => {
        const [p, q] = [a, b].map((l) => l.filter((s) => !onIt(s)).map((s) => JSON.stringify(s)));
        const [inA, inB] = [new Set(p), new Set(q)];
        for (const s of p) if (!inB.has(s)) bad.note(`${kind} gone or changed: ${s}`);
        for (const s of q) if (!inA.has(s)) bad.note(`${kind} new or changed: ${s}`);
        if (p.length !== q.length) bad.note(`${kind}: ${p.length} → ${q.length}`);
        expect(p.length, `${kind} compared`).toBeGreaterThan(0);
        counts.push(`${p.length} ${kind} compared (on the edited cells ${a.length - p.length} → ${b.length - q.length})`);
      };
      const boxed = (q: { box: { min: At; max: At } }) => edited(q.box.min.x, q.box.min.z, q.box.max.x, q.box.max.z);
      same('solids', off.solids, on.solids, boxed);
      same('decor', off.decor, on.decor, (d) => edited(d.pos.x, d.pos.z, d.pos.x, d.pos.z));
      same('zones', off.zones, on.zones, boxed);
      same('enemies', off.spawns.enemies, on.spawns.enemies, () => false);
      const left = new Set(on.decor.map((d) => d.id));
      const went = off.decor.filter((d) => !left.has(d.id)).length;
      const rec = VALLEY_SHELF_OF.get(on)!;
      console.log(`SHELF seed ${seed} b: ${went} decor items went, ${rec.removed.length} trunks and rocks; ${counts.join(', ')}; standing there: ${rec.standing.join(', ') || 'none'}; ${bad.n} faults`);
      expect(bad.texts).toEqual([]);
      expect(rec.standing).toEqual([]);
      expect(JSON.stringify(on.spawns.enemies)).toBe(JSON.stringify(off.spawns.enemies)); // (in the same order too)
    }, T);

    for (const shelf of SHELVES) {
      it(`seed ${seed}: c. ${shelf.name}: no terrace any more: most of it is steep`, () => {
        const { off, on } = levels(seed);
        const [before, after] = [steepShare(off.terrain, shelf), steepShare(on.terrain, shelf)];
        console.log(`SHELF seed ${seed} c: ${shelf.name}: steeper than 45°: ${(before * 100).toFixed(1)} % before, ${(after * 100).toFixed(1)} % after`);
        expect(before).toBeLessThan(shelf.FLAT);
        expect(after).toBeGreaterThanOrEqual(0.6);
      }, T);

      it(`seed ${seed}: d. ${shelf.name}: the step up to it is higher than it was`, () => {
        const { off, on } = levels(seed);
        const [before, after] = [stepUp(off.terrain, shelf), stepUp(on.terrain, shelf)];
        const line = (s: ReturnType<typeof stepUp>) => `the lowest of ${s.places} places on it ${show(s.low)}, the highest in front of it ${show(s.below)}, ${(s.low.y - s.below.y).toFixed(2)} m between them`;
        console.log(`SHELF seed ${seed} d: ${shelf.name}: before: ${line(before)}; after: ${line(after)}`);
        for (const s of [before, after]) {
          expect(s.places).toBeGreaterThan(0);
          expect(Number.isFinite(s.below.y), 'a place in front of it').toBe(true);
        }
        expect(after.low.y - before.low.y).toBeGreaterThanOrEqual(1);
        expect(after.low.y - after.below.y).toBeGreaterThanOrEqual(8.5);
      }, T);

      it(`seed ${seed}: e. ${shelf.name}: the real player does not get up from below`, () => {
        const { off, on } = levels(seed);
        const [before, after] = [tries(off, seed, shelf), tries(on, seed, shelf)];
        const line = (r: Tries) => `${r.got} of ${r.tries} tries on it, his feet up to ${r.highest.toFixed(2)} beside it, ${r.fired} tries with a Phase step (${r.twice} with two; refused presses: rock ${r.refused.geometry}, in a stroke or landing ${r.refused.state}, too soon ${r.refused.cooldown}), ${r.phased} of them longer than 1.5 m, ${r.spins} spins in the air, ${r.starts.length} take-offs (${r.room} with room for a step), Phase pressed with 9 m and more to the rock: ${r.far.tries} tries, ${r.far.stepped} with a real step, ${r.far.got} up; from nearer: ${r.near.tries} tries, ${r.near.stepped} with a real step, ${r.near.rock} refused for rock, ${r.near.got} up; ${r.upper} tries ended in the upper valley${r.unplaced ? `, ${r.unplaced} tries without a stand` : ''}`;
        console.log(`SHELF seed ${seed} e: ${shelf.name}: before: ${line(before)}; after: ${line(after)}`);
        console.log(`SHELF seed ${seed} e: ${shelf.name}: the take-offs before: ${before.starts.map(show).join(' ')}; after: ${after.starts.map(show).join(' ')}`);
        console.log(`SHELF seed ${seed} e: ${shelf.name}: how he got up before: ${before.feet.slice(0, 5).join(' | ') || 'he did not'}`);
        for (const [name, r] of [['before', before], ['after', after]] as const) {
          if (shelf.NAMED) expect(r.named, `${name}: he stands at the named take-off or within 2 m of it`).toBe(true);
          expect(r.starts.length, `${name}: take-offs`).toBeGreaterThan(shelf.STARTS);
          expect(r.tries, `${name}: tries`).toBe(TRIES);
          // (asked of the starts where a step has room: at the foot of the face Phase cannot help him, and a refused press is the true answer (the lead, 2026-12-23))
          expect(r.far.tries, `${name}: tries with Phase from 9 m and more`).toBeGreaterThan(TRIES / 4);
          expect(r.far.stepped, `${name}: Phase really stepped`).toBeGreaterThan(r.far.tries / 3);
          expect(r.near.tries, `${name}: tries with Phase from nearer`).toBeGreaterThan(TRIES / 16);
          expect(r.phased, `${name}: Phase carried him`).toBeGreaterThan(100);
          expect(r.spins, `${name}: spins really fired`).toBeGreaterThan(300);
          // (from the valley's floor past the climb: none in any run; one would be a way)
          expect(r.upper, `${name}: leaps from below into the upper valley`).toBe(0);
        }
        expect(after.feet).toEqual([]);
        expect(after.got).toBe(0);
      }, T);
    }
  }

  /** (g) the least the rib's crest stands over a place on the second shelf where he stands, within 3 m along it */
  const ribOver = (t: TerrainData) => {
    const hf = new Heightfield(t);
    const crest = new Map<number, number>();
    for (let i = 0; i <= (RIB.x1 - RIB.x0) * 4; i++) {
      const x = RIB.x0 + i / 4;
      let y = -Infinity;
      for (let z = RIB.z0 - 1; z <= RIB.z1; z += 0.25) y = Math.max(y, hf.height(x, z));
      crest.set(x, y);
    }
    const out = { least: Infinity, at: '', places: 0 };
    // (from the shelf's front to the rib's foot, and 3 m past either end of it)
    for (let x = RIB.x0 - 3; x <= RIB.x1 + 3; x += 0.125)
      for (let z = 618; z <= RIB.z0 - 0.5; z += 0.125) {
        const y = hf.height(x, z);
        // (the mountainside west of the slabs rises past the rib by itself: only what lies under the crest there can be a way over it)
        if (y < 78 || x < -65.5 || !realStandable(hf, x, z)) continue;
        out.places++;
        for (const [cx, cy] of crest) if (Math.abs(cx - x) <= 3 && cy - y < out.least) (out.least = cy - y), (out.at = `from ${show({ x, y, z })} to the crest at x ${cx}, ${cy.toFixed(2)}`);
      }
    return out;
  };
  // THE RIB CLOSES THE WAY OVER THE TOP ONLY. What closes the shelf is row (e): from below nobody gets onto it. Set down on it, he still gets round the rib's
  // east end into the upper valley, 4, 11 and 4 times in 3,000 on seeds 1, 2 and 3, with two Phase steps. The lead accepts that (2026-12-23): whoever stands
  // there is already past the climb. ROW (e) HAS TO RUN AGAIN whenever anything new comes within reach of the shelf from below: a post, a boulder, a trunk.
  // If his feet ever come within 3 m of the shelf there, the east end is closed then.
  for (const seed of SEEDS)
    it(`seed ${seed}: g. the rib behind the second shelf stands ${RIB.over} m over it`, () => {
      const { off, on } = levels(seed);
      const now = ribOver(on.terrain);
      // THE CONTROL: the slabs as they are, the rib as it was before they came
      const t: TerrainData = { ...on.terrain, heights: [...on.terrain.heights] };
      for (const i of VALLEY_SHELF_OF.get(on)!.rib) t.heights[i] = off.terrain.heights[i];
      const was = ribOver(t);
      console.log(`SHELF seed ${seed} g: the rib: least ${now.least.toFixed(2)} m, ${now.at} (${now.places} places); as it was under the slabs ${was.least.toFixed(2)} m, ${was.at}`);
      expect(now.places).toBeGreaterThan(100);
      expect(now.least).toBeGreaterThanOrEqual(RIB.over);
      expect(was.least, 'the control: the old rib').toBeLessThan(RIB.over);
    }, T);

  /** (h) drop-sweep across the rib's foot (z 635.7): nobody held in the air or freed by the rescue clock */
  const ribFootDrops = (L: Level, r: { x0: number; x1: number; z0: number; z1: number }) => {
    const sim = new Sim({ ...L, solids: [...L.solids], zones: [...L.zones], spawns: { ...L.spawns, enemies: [] }, checkpoints: [], barredGates: [] });
    const { p } = realPlayer(sim);
    let freed = 0;
    sim.events.on('playerReturned', (e) => { if (e.reason === 'unstuck') freed++; });
    const home = { ...L.spawns.player }, ph = new PhysicsWorld(L), press = { ...emptyInput(), cameraYaw: 0 };
    const under = (x: number, z: number) => Math.max(...[-0.35, 0, 0.35].flatMap((u) => [-0.35, 0, 0.35].map((v) => ph.groundHeight(x + u, z + v).y)));
    const held: string[] = [];
    let n = 0;
    for (let x = r.x0; x <= r.x1 + 1e-9; x += 0.5)
      for (let z = r.z0; z <= r.z1 + 1e-9; z += 0.5) {
        const start = { x, y: under(x, z) + 1.2, z };
        for (const [vx, vz] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]]) {
          p.respawn(home, sim.context(emptyInput(), FIXED_DT));
          for (let i = 0; i < 5; i++) sim.step(press, FIXED_DT);
          Object.assign(p.pos, start);
          Object.assign(p.vel, { x: vx, y: 0, z: vz });
          const was = freed;
          let spot = { ...p.pos }, still = 0;
          n++;
          for (let k = 0; k < 240; k++) {
            sim.step(press, FIXED_DT);
            const q = p.pos, loose = !p.body.grounded && p.body.mode !== 'swim' && p.body.mode !== 'ledgeHang';
            if (freed > was) { held.push(`freed near ${show(spot)} from ${show(start)}`); break; }
            if (Math.hypot(q.x - spot.x, q.y - spot.y, q.z - spot.z) >= 0.03) (spot = { ...q }), (still = 0);
            else still = loose ? still + 1 : 0;
            if (still >= 60) { held.push(`still at ${show(spot)} from ${show(start)}`); break; }
          }
        }
      }
    return { n, held };
  };
  for (const seed of SEEDS)
    it(`seed ${seed}: h. the rib's foot at z 635.7 holds nobody`, () => {
      const { on } = levels(seed);
      const got = ribFootDrops(on, { x0: -65, x1: -50, z0: 634, z1: 640 });
      // THE CONTROL: put back the 3 m V-trough at (-62, 636) and drop over it
      const t: TerrainData = { ...on.terrain, heights: [...on.terrain.heights] };
      const i = Math.round((636 - t.originZ) / t.cellSize) * t.cols + Math.round((-62 - t.originX) / t.cellSize);
      t.heights[i] -= 3;
      const ctrl = ribFootDrops({ ...on, terrain: t }, { x0: -63.5, x1: -60.5, z0: 635, z1: 638 });
      console.log(`SHELF seed ${seed} h: rib foot z 635.7: ${got.held.length} of ${got.n} held; control (3 m trough at (-62, 636)): ${ctrl.held.length} of ${ctrl.n} held`);
      expect(got.n).toBeGreaterThan(1500);
      expect(got.held).toEqual([]);
      expect(ctrl.held.length, 'the control: a V-trough at the rib foot must hold drops').toBeGreaterThan(10);
    }, T);


  // (h) WITH THE HIDDEN DUGOUT beside the maze (switched on for these rows only): its bay cuts into the rib's strip, and its floor, the hump and the boulders are new
  // ground to come at the shelf from. The two rows the shelf hangs on, (g) and (e), once more on that level
  for (const seed of SEEDS) {
    it(`seed ${seed}: i. with the dugout the rib still stands ${RIB.over} m over the second shelf`, () => {
      const level = withDugout(seed);
      expect(DUGOUT_OF.has(level), 'the dugout is there').toBe(true);
      expect(DUGOUT_OF.has(levels(seed).on), 'and only here').toBe(false);
      const [now, without] = [ribOver(level.terrain), ribOver(levels(seed).on.terrain)];
      console.log(`SHELF seed ${seed} h: the rib WITH THE DUGOUT: least ${now.least.toFixed(2)} m, ${now.at} (${now.places} places); without it ${without.least.toFixed(2)} m`);
      expect(now.places).toBeGreaterThan(100);
      expect(now.least).toBeGreaterThanOrEqual(RIB.over);
    }, T);

    it(`seed ${seed}: i. with the dugout nobody gets onto the second shelf from below, nor within 3 m of it`, () => {
      const level = withDugout(seed), shelf = SHELVES[1], extra = dugoutStarts(level);
      const r = tries(level, seed, shelf, extra), { low } = stepUp(level.terrain, shelf);
      const kinds = ['the bay', 'the hump', 'the boulders'];
      console.log(`SHELF seed ${seed} h: from below WITH THE DUGOUT: ${r.got} of ${r.tries} tries on it, his feet up to ${r.highest.toFixed(2)} within 2.5 m of it, ${(low.y - r.highest).toFixed(2)} m under its lowest place ${show(low)}; ${kinds.map((k) => `${r.by[k] ?? 0} tries from ${k}`).join(', ')}; Phase from 9 m and more: ${r.far.stepped} of ${r.far.tries} stepped; from nearer: ${r.near.stepped} of ${r.near.tries}; ${r.upper} into the upper valley; ${r.unplaced} without a stand`);
      console.log(`SHELF seed ${seed} h: the take-offs WITH THE DUGOUT: ${r.starts.map(show).join(' ')}`);
      // (every kind really tried: a dugout without its boulders, or a bay he cannot stand in, would prove nothing)
      for (const k of kinds) expect(r.by[k] ?? 0, `tries from ${k}`).toBeGreaterThan(100);
      expect(r.tries).toBeGreaterThan(TRIES * 0.95);
      expect(r.far.tries, 'tries with Phase from 9 m and more').toBeGreaterThan(TRIES / 4);
      expect(r.far.stepped, 'Phase really stepped').toBeGreaterThan(r.far.tries / 3);
      expect(r.spins, 'spins really fired').toBeGreaterThan(300);
      expect(r.feet).toEqual([]);
      expect(r.got).toBe(0);
      expect(r.upper, 'leaps from below into the upper valley').toBe(0);
      // (nearer than that and the rib's east end has to be closed: the lead, 2026-12-23)
      expect(low.y - r.highest, 'his feet under the shelf, m').toBeGreaterThanOrEqual(3);
    }, T);
  }

  it('seed 1: f. the control: with the old heights put back all are flat', () => {
    const { off, on } = levels(1);
    const t: TerrainData = { ...on.terrain, heights: [...on.terrain.heights] };
    const { edited } = VALLEY_SHELF_OF.get(on)!;
    for (const i of edited) t.heights[i] = off.terrain.heights[i];
    expect(edited.length).toBeGreaterThan(0);
    for (const shelf of SHELVES) {
      const share = steepShare(t, shelf);
      console.log(`SHELF seed 1 f: ${shelf.name}: with all ${edited.length} vertices of all four lowered again ${(share * 100).toFixed(1)} % steeper than 45°, under ${(shelf.FLAT * 100).toFixed(0)} % as it must be`);
      expect(share, shelf.name).toBeLessThan(shelf.FLAT);
    }
  }, T);
});
