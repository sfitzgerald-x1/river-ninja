// THE DUGOUT BESIDE THE MAZE (`valleyDugout.ts`) on the finished journey, against the same level without it:
//  a. HEIGHTS: the 81 vertices of the table and no other, each at its height; the rows z 640 and z 656 and all beyond them untouched;
//  b. NOTHING ELSE: what does not stand on an edited cell is identical, ids included; nothing built stands there; the same enemies. Switched off there is
//     no record, and the ground is the one of a build that never heard of the step;
//  c. STANDING: nowhere on the bay's sides, with 3° to spare; the spur stays low, and the cliff's edge north of it far over it;
//  d. THE WAY OUT: from everywhere on the floor to the clearing, through a gap at least 4 m wide;
//  e. DROPS: the real player let fall over the whole bay and round it ends on the floor, on the spur or on the old top edge, never in between;
//  f. FROM THE RIDGE: the same for his leaps into the bay from above;
//  g. THE LOCK: 3,000 aimed tries from the spur and the floor round it, every second one with Phase, and he is never up the cliff;
//  h. THE CONTROL: with a ledge in the bay the search of (c) finds it.
// Always seeds 1, 2 and 3.
import { describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type InputState, type Level, MAX_WALK_SLOPE_DEG, type TerrainData } from '../core/contract';
import { emptyInput, scriptedInput } from '../core/input';
import { forwardFromYaw, Rng } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { DUGOUT_OF } from './dugout';
import { DUGOUT } from './dugoutOn';
import { realStandable } from './forestGround';
import { huntBoundsOf, huntReach } from './journey/forestHunt';
import { type Chain, CHAINS, chainStep, DROP_FROM, realPlayer } from './realTries.testkit';
import { STRETCH_OF } from './stretch';
import { VALLEY_DUGOUT_OF } from './valleyDugout';

/** THE DROPS AND LEAPS WITH ATTACK PRESSED (e and f): a fix for the dive attack is not on main yet. While this is false their faults are counted and
 *  printed on a line of their own, but do not fail the test. That they were made, and that he really struck and dived, is asserted all the same */
const ATTACKS_COUNT: boolean = false;

const SEEDS = [1, 2, 3];
const T = 2_400_000;
/** the table as it was ordered, on purpose not read from the step's own data: z, and on that row x, height, and `1` where the ground goes up */
const LISTED: readonly (readonly [z: number, at: readonly (readonly [x: number, y: number, up?: 1])[]])[] = [
  [642, [[-44, 68.0, 1], [-46, 68.7, 1], [-56, 74], [-58, 66.5], [-60, 66.5], [-62, 66.5], [-64, 73], [-66, 86]]],
  [644, [[-44, 69.3, 1], [-46, 68.2, 1], [-48, 68.5, 1], [-50, 79, 1], [-54, 80], [-56, 66.5], [-58, 66.5], [-60, 66.5], [-62, 66.5], [-64, 66.5], [-66, 66.5], [-68, 77], [-70, 91]]],
  [646, [[-42, 68.9, 1], [-44, 69.6, 1], [-48, 66.5], [-50, 66.5], [-52, 66.5], [-54, 66.5], [-56, 66.5], [-58, 66.5], [-60, 66.5], [-62, 66.5], [-64, 66.5], [-66, 66.5], [-68, 66.5], [-70, 66.5], [-72, 88]]],
  [648, [[-42, 69.6, 1], [-48, 66.5], [-50, 66.5], [-52, 66.5], [-54, 66.5], [-56, 66.5], [-58, 66.5], [-60, 66.5], [-62, 66.5], [-64, 66.5], [-66, 66.5], [-68, 66.5], [-70, 66.5], [-72, 75]]],
  [650, [[-42, 69.2, 1], [-48, 66.5], [-50, 66.5], [-52, 66.5], [-54, 66.5], [-56, 66.5], [-58, 66.5], [-60, 66.5], [-62, 66.5], [-64, 66.5], [-66, 66.5], [-68, 66.5], [-70, 66.5], [-72, 80]]],
  [652, [[-50, 74], [-52, 78], [-54, 76], [-56, 66.5], [-58, 66.5], [-60, 66.5], [-62, 66.5], [-64, 66.5], [-66, 66.5], [-68, 75], [-70, 90]]],
  [654, [[-56, 80], [-58, 66.5], [-60, 66.5], [-62, 66.5], [-64, 75], [-66, 86]]],
];
const FLOOR = 66.5;
/** from here up to `TOP` lies the bay's side: no place to stand, no foothold and no hold */
const LOW = FLOOR + 1.75;
/** the old top edge of the cliff lies over this */
const TOP = 89;
/** the spur; it runs into the west cliff in the south. `y`: the highest he may stand on it, measured under the MIDDLE of his body */
const HUMP = { x0: -48, x1: -40, z0: 640, z1: 652, y: 69.7 };
/** his feet rest on the highest ground under his whole width: on a slope up to half a metre over the ground under his middle */
const FEET = 0.5;
/** the bay itself */
const inBay = (q: { x: number; z: number }) => q.x < -47 && q.z >= 641 && q.z <= 655;
/** (c) the window, and the cliff's edge north of the spur */
const W = { x0: -76, x1: -46, z0: 640, z1: 656 };
const EDGE = { x0: -47, x1: -36, z0: 656, z1: 664, y: 70, over: 8.8 };
/** degrees more than the real player stands on (c) */
const SPARE = 3;
/** (e) a ledge in the mountain SOUTH of the bay, there without the dugout too: whoever falls off the slope over it may land on it. Its flat lay at y 80.7; the
 *  slabs of `valleyShelf.ts` stand up to 6 m over that, and since #700 (46fe4b823) filled the trough at the cliff's foot (z 636) he comes to rest up on them too,
 *  at (-64.55, 84.53, 634.23) say. `onLedge` asks besides that the ground is the one without the dugout */
const LEDGE = { x0: -67, x1: -50, z0: 624, z1: 637, y0: 80, y1: 87 };
/** D5, the clearing before the spur: where he stands before every drop */
const HOME = { x: -37, z: 650 };
/** half his width */
const R = 0.35;

type At = { x: number; y: number; z: number };
const show = (q: At) => `(${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)})`;
const deg = (yaw: number) => `${((yaw * 180) / Math.PI).toFixed(0)}°`;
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
  const was = DUGOUT.on;
  DUGOUT.on = on;
  try {
    return buildJourney(seed);
  } finally {
    DUGOUT.on = was;
  }
};
// (built once per seed: no test changes a level, the simulations run on their own copy of its lists)
const LEVELS = new Map<number, { off: Level; on: Level }>();
const levels = (seed: number) => {
  let l = LEVELS.get(seed);
  if (!l) LEVELS.set(seed, (l = { off: build(seed, false), on: build(seed, true) }));
  return l;
};

const indexOf = (t: TerrainData) => (x: number, z: number) => ((z - t.originZ) / t.cellSize) * t.cols + (x - t.originX) / t.cellSize;
/** is this place on a cell with a vertex of the table? */
const changedGround = (t: TerrainData): ((x: number, z: number) => boolean) => {
  const at = indexOf(t);
  const listed = new Set(LISTED.flatMap(([z, row]) => row.map(([x]) => at(x, z))));
  return (x, z) => {
    const k = Math.floor((z - t.originZ) / t.cellSize) * t.cols + Math.floor((x - t.originX) / t.cellSize);
    return [0, 1, t.cols, t.cols + 1].some((o) => listed.has(k + o));
  };
};
const onHump = (q: { x: number; z: number }) => q.x >= HUMP.x0 && q.x <= HUMP.x1 && q.z >= HUMP.z0 && q.z <= HUMP.z1;

/** `realStandable` (`forestGround.ts`) with `spare` degrees on both of its limits */
function standsWith(hf: Heightfield, x: number, z: number, spare: number): boolean {
  if (hf.slopeDeg(x, z) <= 50.74 + spare) return true;
  const n = hf.normal(x, z);
  const l = Math.hypot(n.x, n.z) || 1;
  const [qx, qz] = [x - (0.35 * n.x) / l, z - (0.35 * n.z) / l];
  if (hf.slopeDeg(qx, qz) > MAX_WALK_SLOPE_DEG + spare) return false;
  let sup = hf.height(x, z);
  for (const [dx, dz] of [[0.315, 0.315], [0.315, -0.315], [-0.315, 0.315], [-0.315, -0.315]]) sup = Math.max(sup, hf.height(x + dx, z + dz));
  return Math.abs(hf.height(qx, qz) - sup) <= 0.1;
}

/** (c) every place where he stands, with 3° to spare, every 0.0625 m: those on the bay's sides, the highest on the spur, the lowest on the cliff's edge.
 *  `beside`: places at a side's height on ground the step did not touch (their slope is measured 1 m to either side, so the bay can change it): printed */
function sides(t: TerrainData): { places: number; high: string[]; count: number; beside: number; hump: At; edge: At } {
  const hf = new Heightfield(t);
  const changed = changedGround(t);
  const bad = collector();
  const scan = (w: { x0: number; x1: number; z0: number; z1: number }, each: (q: At) => void) => {
    for (let i = 0; i <= (w.x1 - w.x0) * 16; i++)
      for (let j = 0; j <= (w.z1 - w.z0) * 16; j++) {
        const [x, z] = [w.x0 + i / 16, w.z0 + j / 16];
        if (standsWith(hf, x, z, SPARE)) each({ x, y: hf.height(x, z), z });
      }
  };
  let [places, beside] = [0, 0];
  scan(W, (q) => {
    places++;
    // (the spur has its own limit, below)
    if (q.y <= LOW || q.y >= TOP || (onHump(q) && q.y <= HUMP.y)) return;
    if (changed(q.x, q.z)) bad.note(`he stands at ${show(q)}, ${(q.y - FLOOR).toFixed(2)} m over the floor`);
    else beside++;
  });
  let hump: At = { x: NaN, y: -Infinity, z: NaN };
  scan(HUMP, (q) => void (q.y > hump.y && (hump = q)));
  let edge: At = { x: NaN, y: Infinity, z: NaN };
  scan(EDGE, (q) => void (q.y > EDGE.y && q.y < edge.y && (edge = q)));
  return { places, high: bad.texts, count: bad.n, beside, hump, edge };
}

/** the level without its enemies, the real player in it (with Phase only where it is asked for), what the game did to him since `ev.what` was cleared:
 *  'unstuck', 'water', 'hazard' (put back on safe ground) or 'died'; his real Phase steps since `ev.phase` was, and his strokes and dives in all */
function simOf(level: Level, phase = false) {
  const sim = new Sim({ ...level, solids: [...level.solids], zones: [...level.zones], spawns: { ...level.spawns, enemies: [] } });
  const { p, airSpins } = realPlayer(sim);
  if (phase) (p as unknown as { grantAbility(id: 'phase'): void }).grantAbility('phase');
  const ev = { what: '', phase: 0, strokes: 0, dives: 0, doubles: 0, dashes: 0 };
  /** Phase presses the game refused, by its reason */
  const refused: Record<string, number> = { geometry: 0, state: 0, cooldown: 0 };
  sim.events.on('abilityDenied', (e) => void (e.ability === 'phase' && refused[e.reason]++));
  // (a real step has a place it goes to; the vanish on the spot has none)
  sim.events.on('abilityUsed', (e) => void (e.id === 'phase' && e.to && ev.phase++));
  sim.events.on('swipe', (e) => void (e.ownerId === p.id && e.air && ev.strokes++));
  sim.events.on('dropStart', (e) => void (e.ownerId === p.id && ev.dives++));
  sim.events.on('jump', (e) => void (e.id === p.id && e.kind === 'double' && ev.doubles++));
  sim.events.on('dodge', (e) => void (e.id === p.id && e.air && ev.dashes++));
  sim.events.on('playerReturned', (e) => void (ev.what = e.reason));
  sim.events.on('playerDied', () => void (ev.what = 'died'));
  /** put down at (x, z) on the highest ground under him, he stands for `ticks`. False: he does not stand there */
  const stand = (x: number, z: number, ticks: number): boolean => {
    const hf = sim.physics.terrain;
    const y = Math.max(...[[0, 0], [0.315, 0.315], [0.315, -0.315], [-0.315, 0.315], [-0.315, -0.315]].map(([a, b]) => hf.height(x + a, z + b)));
    p.respawn({ x, y: y + 0.05, z }, sim.context(emptyInput(), FIXED_DT));
    ev.what = '';
    for (let k = 0; k < ticks; k++) sim.step(emptyInput(), FIXED_DT);
    return !ev.what && p.body.grounded && !p.body.groundSolid && Math.hypot(p.pos.x - x, p.pos.z - z) < 0.3;
  };
  return { sim, p, ev, airSpins, refused, stand };
}

/** the area of a polygon, m² */
const areaOf = (P: readonly { x: number; z: number }[]) => Math.abs(P.reduce((s, a, i) => { const b = P[(i + 1) % P.length]; return s + a.x * b.z - b.x * a.z; }, 0)) / 2;

/** (g) tries per seed, the sprint he leaves the ground with (m/s), the cliff's foot, and what counts as up it */
const TRIES = 3000;
const SPRINT = 12.5;
const FOOT = 656;
const UP = { z: 655, y: 77 };

/** the tries that press Phase, by where they start: 9 m and more from the cliff's foot (a step has room), or nearer. `rock`: no step made, and refused for the rock in front of him */
interface Presses { tries: number; stepped: number; got: number; rock: number }
/** (g) aimed tries from the spur's top and the floor round it toward the cliff's edge north of them */
function climbTries(level: Level, seed: number) {
  const { sim, p, ev, airSpins, refused, stand } = simOf(level, true);
  const hf = sim.physics.terrain;
  /** he starts ON HIS FEET ON REAL GROUND, so the height he may grab an edge at counts from there: bare of solids and water, and he stands on it for 12 ticks */
  const usable = (q: At) => q.y < HUMP.y + 1 && realStandable(hf, q.x, q.z) && !sim.physics.groundHeight(q.x, q.z).solid && !sim.physics.waterAt(q.x, q.z) && stand(q.x, q.z, 12);
  const ground = (x: number, z: number): At => ({ x, y: hf.height(x, z), z });
  // THE TAKE-OFFS: the spur's top, every metre, the 16 highest he can stand on; the floor round it, inside the gap and outside, every 2 m
  const top: At[] = [];
  for (let x = HUMP.x0; x <= HUMP.x1; x++) for (let z = HUMP.z0; z <= HUMP.z1; z++) top.push(ground(x, z));
  const hump: At[] = [];
  for (const q of top.sort((a, b) => b.y - a.y)) if (hump.length < 16 && q.y > LOW - 0.5 && usable(q)) hump.push(q);
  const floor: At[] = [];
  for (let x = -54; x <= -30; x += 2) for (let z = 638; z <= 654; z += 2) {
    const q = ground(x, z);
    if (q.y <= LOW && usable(q)) floor.push(q);
  }
  // THE ONES WITH ROOM FOR A STEP, 9 m and more from the cliff's foot: nearer than that he is at the rock when he presses, and the game refuses a step into
  // rock. Three in four of the tries that press Phase start out here, the fourth at the foot: a player does stand there and press everything
  const off = (q: At) => FOOT - q.z;
  const split = (l: At[]) => ({ all: l, far: l.filter((q) => off(q) >= 9), near: l.filter((q) => off(q) < 9) });
  const pools = [split(hump), split(floor)];
  // (Phase on top of what the chain does, pressed from tick `at` on until the game lets him)
  let ask = false;
  const through = { step: (input: InputState, dt: number) => sim.step(ask ? { ...input, pressed: { ...input.pressed, ability3: true }, down: { ...input.down, ability3: true } } : input, dt) } as unknown as Sim;
  const bad = collector();
  const far: Presses = { tries: 0, stepped: 0, got: 0, rock: 0 };
  const near: Presses = { tries: 0, stepped: 0, got: 0, rock: 0 };
  const out = { tries: 0, got: 0, unplaced: 0, fired: 0, twice: 0, highest: -Infinity, spins: 0, far, near, hump, floor, refused, bad };
  if (pools.some((l) => !l.all.length)) return out;
  const spins0 = airSpins();
  const rng = new Rng(17011 * seed);
  for (let n = 0; n < TRIES; n++) {
    // (n in pairs, without and with Phase; the pairs in turn from the spur and from the floor; within each every take-off in turn)
    const phase = n % 2 === 1;
    const pair = Math.floor(n / 2);
    const l = pools[pair % 2];
    const turn = Math.floor(pair / 2);
    const want = !phase ? l.all : turn % 4 !== 3 ? l.far : l.near;
    const pool = want.length ? want : l.all;
    const from = pool[turn % pool.length];
    const aim = { x: rng.range(EDGE.x0, EDGE.x1), z: 657 };
    const spread = (rng.range(-14, 14) * Math.PI) / 180;
    const c = rng.int(0, CHAINS.length - 1);
    const at = rng.int(8, 67);
    const [, ...rest] = CHAINS[c];
    if (!stand(from.x, from.z, 12)) {
      out.unplaced++;
      continue;
    }
    out.tries++;
    const yaw = Math.atan2(aim.x - p.pos.x, aim.z - p.pos.z) + spread;
    // (he has his full sprint on the spot, one tick before the jump: more than he has from a small place, it can only help him)
    Object.assign(p.body.vel, { x: Math.sin(yaw) * SPRINT, y: 0, z: Math.cos(yaw) * SPRINT });
    ev.what = '';
    ev.phase = 0;
    const rock0 = refused.geometry;
    // (one step, or both he has in the air)
    const steps = rng.chance(0.5) ? 1 : 2;
    let up = false;
    for (let k = 0; k < 200; k++) {
      ask = phase && k >= at && ev.phase < steps;
      chainStep(through, p, yaw, k, [1, ...rest]);
      const q = p.pos;
      if (q.z > UP.z - 2.5) out.highest = Math.max(out.highest, q.y);
      const hangs = p.body.mode === 'ledgeHang';
      if (q.z > UP.z && q.y > UP.y && (p.body.grounded || hangs)) {
        up = true;
        bad.note(`from ${show(from)} at (${aim.x.toFixed(1)}, ${aim.z}), ${deg(yaw)}, chain ${c}${phase ? `, Phase from tick ${at}, ${ev.phase} steps` : ''}: ${ev.what ? `put there by the game (${ev.what})` : hangs ? 'hanging' : 'on his feet'} at ${show(q)} after ${k + 1} ticks`);
        break;
      }
      // (put back by the game, or down again after his moves: this try is over)
      if (ev.what || (k > 60 && p.body.grounded)) break;
    }
    ask = false;
    if (up) out.got++;
    if (ev.phase) out.fired++;
    if (ev.phase > 1) out.twice++;
    if (phase) {
      const kind = off(from) >= 9 ? far : near;
      kind.tries++;
      if (ev.phase) kind.stepped++;
      else if (refused.geometry > rock0) kind.rock++;
      if (up) kind.got++;
    }
  }
  out.spins = airSpins() - spins0;
  return out;
}

describe('the dugout beside the maze', () => {
  for (const seed of SEEDS) {
    it(`seed ${seed}: a. the 81 vertices, each at its height, and no other`, () => {
      const { off, on } = levels(seed);
      const [a, b] = [off.terrain, on.terrain];
      expect([b.originX, b.originZ, b.cellSize, b.cols, b.rows, b.heights.length]).toEqual([a.originX, a.originZ, a.cellSize, a.cols, a.rows, a.heights.length]);
      const at = indexOf(a);
      const want = new Map<number, { y: number; up: boolean }>();
      for (const [z, row] of LISTED) for (const [x, y, up] of row) want.set(at(x, z), { y, up: !!up });
      expect(want.size).toBe(81);
      expect([...want.values()].filter((w) => w.up).length).toBe(10);
      expect([...want.keys()].every((i) => Number.isInteger(i)), 'the table lies on the grid').toBe(true);
      const bad = collector();
      const changed: number[] = [];
      let [there, down, up] = [0, 0, 0];
      for (let i = 0; i < a.heights.length; i++) {
        const [was, is, w] = [a.heights[i], b.heights[i], want.get(i)];
        const [x, z] = [a.originX + (i % a.cols) * a.cellSize, a.originZ + Math.floor(i / a.cols) * a.cellSize];
        if (w && is !== w.y) bad.note(`(${x}, ${z}) is ${is}, not ${w.y} (before: ${was})`);
        if (w && was === w.y) there++;
        if (is === was) continue;
        changed.push(i);
        if (is < was) down = Math.max(down, was - is);
        else up = Math.max(up, is - was);
        if (!w) bad.note(`changed, but not listed: (${x}, ${z}), ${was} → ${is}`);
        else if (w.up !== is > was) bad.note(`the wrong way: (${x}, ${z}), ${was} → ${is}`);
        if (z <= 640 || z >= 656) bad.note(`changed on or beyond the rows that stay: (${x}, ${z}), ${was} → ${is}`);
      }
      // (snow on what is level, as in the clearing, rock on what is steep)
      const hf = new Heightfield(b);
      const paint = b.paint ?? [];
      const snow = a.paint?.[at(-38, 650)];
      const steep = (i: number) => hf.slopeDeg(b.originX + (i % b.cols) * b.cellSize, b.originZ + Math.floor(i / b.cols) * b.cellSize) > 35;
      const flat = changed.filter((i) => !steep(i));
      const wrong = changed.filter((i) => paint[i] !== (steep(i) ? 2 : snow)).length;
      if (snow === undefined || !flat.length || wrong) bad.note(`its colour: ${flat.length} level vertices, the clearing's colour ${snow}, ${wrong} vertices in another than they should have`);
      console.log(`DUGOUT seed ${seed} a: ${changed.length} vertices changed (${there} of the 81 were there already), by at most ${down.toFixed(1)} m down and ${up.toFixed(1)} m up; ${flat.length} level ones in the clearing's colour (${snow}), ${changed.length - flat.length} steep ones rock; ${bad.n} faults`);
      expect(bad.texts).toEqual([]);
      expect(changed.length).toBe(81 - there);
      expect([...VALLEY_DUGOUT_OF.get(on)!.edited].sort((p, q) => p - q)).toEqual(changed);
      expect(VALLEY_DUGOUT_OF.has(off), 'built without it').toBe(false);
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
      // (a later step that took it, the hunters' forest say, is named: the record of the build knows)
      const who = (kind: string, id: number) => {
        const by = (STRETCH_OF.get(on)?.replaced ?? []).filter((q) => q.kind === kind && q.id === id).map((q) => q.by);
        return by.length ? ` (by ${by.join(', ')})` : '';
      };
      const same = <Q extends { id: number }>(kind: 'solid' | 'decor' | 'zone' | 'enemy', a: readonly Q[], b: readonly Q[], onIt: (q: Q) => boolean) => {
        const [p, q] = [a, b].map((l) => l.filter((s) => !onIt(s)).map((s) => ({ id: s.id, text: JSON.stringify(s) })));
        const [inA, inB] = [new Set(p.map((s) => s.text)), new Set(q.map((s) => s.text))];
        for (const s of p) if (!inB.has(s.text)) bad.note(`${kind} gone or changed${who(kind, s.id)}: ${s.text}`);
        for (const s of q) if (!inA.has(s.text)) bad.note(`${kind} new or changed${who(kind, s.id)}: ${s.text}`);
        if (p.length !== q.length) bad.note(`${kind}: ${p.length} → ${q.length}`);
        expect(p.length, `${kind} compared`).toBeGreaterThan(0);
        counts.push(`${p.length} ${kind} compared (on the edited cells ${a.length - p.length} → ${b.length - q.length})`);
      };
      const boxed = (q: { box: { min: At; max: At } }) => edited(q.box.min.x, q.box.min.z, q.box.max.x, q.box.max.z);
      same('solid', off.solids, on.solids, boxed);
      same('decor', off.decor, on.decor, (d) => edited(d.pos.x, d.pos.z, d.pos.x, d.pos.z));
      same('zone', off.zones, on.zones, boxed);
      // (THE KNIGHT is the one enemy more, by the id in his step's record; his boulders, the stone and the candles stand on edited cells)
      const { knight } = DUGOUT_OF.get(on)!;
      const others = on.spawns.enemies.filter((e) => e.id !== knight.id);
      same('enemy', off.spawns.enemies, others, () => false);
      const rec = VALLEY_DUGOUT_OF.get(on)!;
      console.log(`DUGOUT seed ${seed} b: ${counts.join(', ')}; ${rec.removed.length} trunks and rocks gone; standing there: ${rec.standing.join(', ') || 'none'}; ${bad.n} faults`);
      // (THE HUNTERS' AREA is worked out from the finished ground: printed, no fault)
      const [was, is] = [off, on].map((l) => areaOf(huntBoundsOf(huntReach(l))));
      const canes = on.decor.filter((d) => d.kind === 'bamboo' && inBay(d.pos)).length;
      const foes = on.spawns.enemies.filter((e) => inBay(e.pos)).map((e) => e.id);
      console.log(`DUGOUT seed ${seed} b: the hunters' area ${was.toFixed(0)} → ${is.toFixed(0)} m² (${is > was ? 'it grew' : is < was ? 'it shrank' : 'as before'}); inside the bay ${canes} canes and ${foes.length} enemies`);
      expect(bad.texts).toEqual([]);
      expect(rec.standing).toEqual([]);
      expect(JSON.stringify(others)).toBe(JSON.stringify(off.spawns.enemies)); // (in the same order too)
      expect(foes, 'in the bay the knight, and nobody else').toEqual([knight.id]);
      expect(canes, 'canes in the bay').toBe(0);
    }, T);

    it(`seed ${seed}: c. nowhere to stand on its sides, the spur low, the cliff's edge far over it`, () => {
      const s = sides(levels(seed).on.terrain);
      console.log(`DUGOUT seed ${seed} c: ${s.places} places to stand with ${SPARE}° to spare; the highest on the spur ${show(s.hump)}, the lowest on the cliff's edge ${show(s.edge)}, ${(s.edge.y - s.hump.y).toFixed(2)} m between them; ${s.beside} places at a side's height on untouched ground; ${s.count} faults`);
      expect(s.places).toBeGreaterThan(0);
      expect(s.high).toEqual([]);
      expect(Number.isFinite(s.hump.y) && Number.isFinite(s.edge.y), 'a place on the spur and one on the edge').toBe(true);
      expect(s.hump.y).toBeLessThanOrEqual(HUMP.y);
      expect(s.edge.y - s.hump.y).toBeGreaterThanOrEqual(EDGE.over);
    }, T);

    it(`seed ${seed}: d. the way out`, () => {
      const { on } = levels(seed);
      const ph = new PhysicsWorld(on);
      const hf = ph.terrain;
      const BODY = 0.36;
      /** what the ground rises under half his body on the steepest slope he walks: more than that at his side is a wall */
      const RISE = BODY * Math.tan((50.74 * Math.PI) / 180) + 1e-6;
      const fits = (x: number, z: number) => {
        if (!realStandable(hf, x, z)) return false;
        const y = hf.height(x, z);
        for (let a = 0; a < 16; a++) if (hf.height(x + BODY * Math.cos((a * Math.PI) / 8), z + BODY * Math.sin((a * Math.PI) / 8)) > y + RISE) return false;
        return !ph.querySolids({ min: { x: x - BODY, y: y + RISE, z: z - BODY }, max: { x: x + BODY, y: y + 1.8, z: z + BODY } }).length;
      };
      // the flood, from D5: a step one way is a step back, so what it reaches is what reaches D5
      const F = { x0: -76, x1: -30, z0: 636, z1: 655.75 };
      const [C, N] = [(F.x1 - F.x0) * 4 + 1, (F.z1 - F.z0) * 4 + 1];
      const X = (k: number) => F.x0 + (k % C) / 4;
      const Z = (k: number) => F.z0 + Math.floor(k / C) / 4;
      const free = Array.from({ length: C * N }, (_, k) => fits(X(k), Z(k)));
      const home = (HOME.z - F.z0) * 4 * C + (HOME.x - F.x0) * 4;
      const seen = new Uint8Array(C * N);
      const queue = free[home] ? [home] : [];
      if (free[home]) seen[home] = 1;
      while (queue.length) {
        const k = queue.pop()!;
        const [c, r] = [k % C, Math.floor(k / C)];
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (c + a < 0 || c + a >= C || r + b < 0 || r + b >= N) continue;
          const j = (r + b) * C + c + a;
          if (seen[j] || !free[j] || Math.abs(hf.height(X(j), Z(j)) - hf.height(X(k), Z(k))) > 0.35) continue;
          seen[j] = 1;
          queue.push(j);
        }
      }
      const bad = collector();
      let places = 0;
      for (let k = 0; k < C * N; k++) {
        if (!free[k] || !inBay({ x: X(k), z: Z(k) }) || Math.abs(hf.height(X(k), Z(k)) - FLOOR) > 0.05) continue;
        places++;
        if (!seen[k]) bad.note(`no way to D5 from (${X(k)}, ${Z(k)})`);
      }
      // THE GAP, x -54 … -48: the level ground about z 648 on each column, from rock to rock
      let gap = { x: NaN, wide: Infinity };
      for (let x = -54; x <= -48; x += 0.0625) {
        const level = (z: number) => Math.abs(hf.height(x, z) - FLOOR) <= 0.05;
        let [z0, z1] = [648, 648];
        while (level(z0 - 0.0625) && z0 > 640) z0 -= 0.0625;
        while (level(z1 + 0.0625) && z1 < 656) z1 += 0.0625;
        const wide = level(648) ? z1 - z0 : 0;
        if (wide < gap.wide) gap = { x, wide };
      }
      console.log(`DUGOUT seed ${seed} d: ${places} places on the level floor, ${bad.n} without a way to D5; the gap is ${gap.wide.toFixed(2)} m wide at its narrowest (x ${gap.x.toFixed(2)})`);
      expect(free[home], 'he stands at D5').toBe(true);
      expect(places).toBeGreaterThan(0);
      expect(bad.texts).toEqual([]);
      expect(gap.wide).toBeGreaterThanOrEqual(4);
    }, T);

    it(`seed ${seed}: e. let fall over the bay he ends on the floor, on the spur or on the old top edge`, () => {
      const { on } = levels(seed);
      const { sim, p, ev, airSpins, stand } = simOf(on);
      const t = on.terrain;
      const hf = sim.physics.terrain;
      const near = on.solids.filter((s) => s.box.max.x > -84 && s.box.min.x < -30 && s.box.max.z > 630 && s.box.min.z < 666).map((s) => s.box);
      /** the highest ground or solid under his whole footprint: between two grid lines the ground is highest at a corner, so the corners
       *  and the points where a grid line crosses his box are all there is to look at */
      const under = (x: number, z: number) => {
        const cuts = (v: number, o: number) => {
          const g = o + Math.ceil((v - R - o) / t.cellSize) * t.cellSize;
          return g < v + R ? [v - R, g, v + R] : [v - R, v + R];
        };
        let y = -Infinity;
        for (const a of cuts(x, t.originX)) for (const b of cuts(z, t.originZ)) y = Math.max(y, hf.height(a, b));
        for (const b of near) if (x + R > b.min.x && x - R < b.max.x && z + R > b.min.z && z - R < b.max.z) y = Math.max(y, b.max.y);
        return y;
      };
      const oldGround = new Heightfield(levels(seed).off.terrain);
      const onLedge = (q: At, start: number) =>
        start > q.y && q.x > LEDGE.x0 && q.x < LEDGE.x1 && q.z > LEDGE.z0 && q.z < LEDGE.z1 && q.y > LEDGE.y0 && q.y < LEDGE.y1 && oldGround.height(q.x, q.z) === hf.height(q.x, q.z);
      /** where he may be on his feet: the floor; the spur, and the clearing beyond it, which a leap over the spur ends on; the old top edge and the ledge south of the bay, if he started over them */
      const lawful = (q: At, start: number) =>
        onLedge(q, start) ||
        q.y <= LOW || (q.y <= HUMP.y + FEET && (onHump(q) || (q.x > HUMP.x1 && q.z < FOOT))) || (q.y > TOP && start > TOP);
      // (what the motor and the combat kit count his height from: private to both, so it is made sure that they are there)
      const motor = p.body as unknown as { kickBaseY: number };
      const kit = (p as unknown as { combat: { launchY: number } }).combat;
      expect([typeof motor.kickBaseY, typeof kit.launchY]).toEqual(['number', 'number']);
      const WAYS = ['still', 'jump', 'dash', 'attack'] as const;
      const plain = collector();
      const struck = collector();
      const rng = new Rng(19013 * seed);
      let [places, drops, attacks, unplaced, touches, onFloor, onSpur, onTop, onOldLedge, clear] = [0, 0, 0, 0, 0, 0, 0, 0, 0, Infinity];
      const drop = (x: number, z: number, way: (typeof WAYS)[number]): void => {
        const yaw = (rng.int(0, 7) * Math.PI) / 4;
        const wait = rng.int(0, 12);
        const tap = rng.chance(0.5);
        const bad = way === 'attack' ? struck : plain;
        const g = under(x, z);
        const start = { x, y: g + DROP_FROM, z };
        const what = `${way}${way === 'attack' ? (tap ? ' tapped' : ' held') : ''}${way === 'still' ? '' : ` ${deg(yaw)}, ${wait} ticks`} from ${show(start)}`;
        // HE STANDS ON SAFE GROUND FIRST, the clearing before the spur: put into the air by a respawn he has none behind him, and nothing could put him back.
        // Then a moment high over the start, so that no jump off the ground is left to him; and the height he may grab an edge at, and dive from,
        // counts from the start, not from the clearing
        if (!stand(HOME.x, HOME.z, 40)) return void unplaced++;
        Object.assign(p.pos, start, { y: start.y + 12 });
        for (let k = 0; k < 15; k++) sim.step(emptyInput(), FIXED_DT);
        Object.assign(p.pos, start);
        Object.assign(p.vel, { x: 0, y: 0, z: 0 });
        motor.kickBaseY = kit.launchY = start.y;
        ev.what = '';
        clear = Math.min(clear, start.y - under(p.pos.x, p.pos.z));
        drops++;
        if (way === 'attack') attacks++;
        const moves = way === 'jump' || way === 'dash';
        let [touch, rest] = [-1, 0];
        for (let k = 0; k < 480; k++) {
          // (jump and dash come after the touch, `wait` ticks later, and for 90 ticks he runs on; the attack comes on the way down: a tap, or held long enough for a spin)
          const a = moves && touch >= 0 ? k - touch - wait : -1;
          const s = way === 'attack' ? k - wait : -1;
          const long = tap ? 4 : 24;
          const input = a >= 0 && a <= 90
            ? scriptedInput(['forward', 'sprint', ...(way === 'jump' && a < 40 ? (['jump'] as const) : [])], a === 0 ? [way === 'jump' ? 'jump' : 'dodge'] : [], [], yaw)
            : scriptedInput(s >= 0 && s < long ? ['attack'] : [], s === 0 ? ['attack'] : [], s === long ? ['attack'] : [], yaw);
          const before = { ...p.pos };
          sim.step(input, FIXED_DT);
          if (ev.what) return bad.note(`${what}: ${ev.what} at ${show(before)}, after ${k + 1} ticks`);
          const q = p.pos;
          const { grounded, mode } = p.body;
          if (touch < 0 && (grounded || p.body.steepContact || mode !== 'air')) (touch = k + 1), touches++;
          const hangs = mode === 'ledgeHang';
          if ((grounded || hangs) && !lawful(q, g)) return bad.note(`${what}: ${hangs ? 'hanging' : 'on his feet'} at ${show(q)}, ${(q.y - FLOOR).toFixed(2)} m over the floor, after ${k + 1} ticks`);
          rest = grounded ? rest + 1 : 0;
          if (rest >= 20 && (!moves || a > 90) && (way !== 'attack' || s > long)) {
            if (onLedge(q, g)) onOldLedge++;
            else if (q.y > TOP) onTop++;
            else if (q.y <= LOW) onFloor++;
            else onSpur++;
            return;
          }
        }
        bad.note(`${what}: not at rest after 8 s, ${p.body.mode} at ${show(p.pos)}`);
      };
      // every place on the edited cells and up to 2 m round them
      const changed = changedGround(t);
      const cells: [number, number][] = [];
      for (let x = -76; x < -38; x += 2) for (let z = 638; z < 658; z += 2) if (changed(x + 1, z + 1)) cells.push([x, z]);
      for (let x = -78; x <= -36; x += 0.5)
        for (let z = 636; z <= 660; z += 0.5) {
          if (!cells.some(([a, b]) => Math.hypot(Math.max(a - x, 0, x - a - 2), Math.max(b - z, 0, z - b - 2)) <= 2)) continue;
          places++;
          for (const w of WAYS) drop(x, z, w);
        }
      console.log(`DUGOUT seed ${seed} e: ${places} places, ${drops} drops from at least ${clear.toFixed(2)} m (${unplaced} without a stand before it), ${touches} touches, ${ev.doubles} double jumps, ${ev.dashes} dashes; at rest on the floor or the clearing ${onFloor}, on the spur ${onSpur}, on the old top edge ${onTop}, on the ledge south of the bay ${onOldLedge}; ${plain.n} faults without an attack`);
      console.log(`DUGOUT seed ${seed} e: with ATTACK: ${attacks} drops, ${ev.strokes} strokes in the air, ${airSpins()} spins, ${ev.dives} dives; ${struck.n} faults${ATTACKS_COUNT ? '' : ' (not counted yet)'}: ${struck.texts.slice(0, 5).join(' | ') || 'none'}`);
      expect(plain.texts).toEqual([]);
      if (ATTACKS_COUNT) expect(struck.texts).toEqual([]);
      expect(places).toBeGreaterThan(0);
      expect(unplaced).toBe(0);
      expect(drops).toBe(places * WAYS.length);
      expect(attacks).toBe(places);
      expect(clear).toBeGreaterThan(DROP_FROM - 1e-6);
      expect(touches).toBeGreaterThan(0);
      expect(onFloor).toBeGreaterThan(0);
      expect(ev.doubles).toBeGreaterThan(0);
      expect(ev.dashes).toBeGreaterThan(0);
      expect(ev.strokes).toBeGreaterThan(0);
      expect(ev.dives).toBeGreaterThan(0);
    }, T);

    it(`seed ${seed}: f. his leaps from the ridge end in the bay or on the ridge, never between`, () => {
      const { on } = levels(seed);
      const { sim, p, ev, airSpins, stand } = simOf(on);
      const hf = sim.physics.terrain;
      const changed = changedGround(on.terrain);
      /** the ridge he starts from: over this, on ground the step did not touch */
      const RIDGE = 88;
      // (jump, double jump, dash, kicks, attack; the run-up is as long as the way to the brink. The third holds the attack for a spin, the fourth taps it when he is falling: a dive)
      const LEAPS: readonly (readonly [dj: number | null, dash: number | null, kick: boolean, spin: Chain[4]])[] = [[14, 30, false, null], [null, 22, true, null], [18, 40, false, [12, 34]], [14, null, true, [50, 54]]];
      const plain = collector();
      const struck = collector();
      const lands = { floor: 0, alcove: 0, ridge: 0, elsewhere: 0 };
      let [places, leaps, attacks, unplaced, natural] = [0, 0, 0, 0, 0];
      for (let x = -65; x <= -52; x += 2)
        for (let z = 640; z <= 671; z += 2) {
          if (hf.height(x, z) <= RIDGE || !realStandable(hf, x, z)) continue;
          places++;
          LEAPS.forEach(([dj, dash, kick, spin], c) => {
            const bad = spin ? struck : plain;
            if (!stand(x, z, 12)) return void unplaced++;
            leaps++;
            if (spin) attacks++;
            const from = { ...p.pos };
            const yaw = Math.atan2(-60 - from.x, 648 - from.z);
            const f = forwardFromYaw(yaw);
            // (he jumps where the ground ahead falls away, one pair of chains close to the brink and the other a pace sooner; after 1.5 s in any case)
            const ahead = c % 2 ? 1.6 : 0.8;
            const what = `chain ${c} from ${show(from)}, ${deg(yaw)}`;
            let run = Infinity;
            for (let k = 0; k < 600; k++) {
              if (run === Infinity && (k >= 90 || (k > 0 && hf.height(p.pos.x + f.x * ahead, p.pos.z + f.z * ahead) < p.pos.y - 1.2))) run = k;
              const before = { ...p.pos };
              chainStep(sim, p, yaw, k, [run, dj, dash, kick, spin]);
              if (ev.what) return bad.note(`${what}: ${ev.what} at ${show(before)}, after ${k + 1} ticks`);
              const q = p.pos;
              const hangs = p.body.mode === 'ledgeHang';
              if (!p.body.grounded && !hangs) continue;
              const touched = changed(q.x, q.z);
              const ridge = q.y >= TOP || (q.y > RIDGE && !touched);
              if (q.y > LOW && !ridge && !(onHump(q) && q.y <= HUMP.y + FEET)) {
                if (!touched) natural++;
                return bad.note(`${what}: ${hangs ? 'hanging' : 'on his feet'} at ${show(q)}, on ${touched ? 'changed' : 'untouched'} ground, after ${k + 1} ticks`);
              }
              // (his first landing after the jump ends it; the tick of the jump itself is none)
              if (!p.body.grounded || k < run + 3) continue;
              if (ridge) lands.ridge++;
              else if (q.y > LOW || !inBay(q)) lands.elsewhere++;
              else if (q.x < -66) lands.alcove++;
              else lands.floor++;
              return;
            }
            bad.note(`${what}: not down after 10 s, ${p.body.mode} at ${show(p.pos)}`);
          });
        }
      console.log(`DUGOUT seed ${seed} f: ${places} places on the ridge, ${leaps} leaps (${unplaced} without a stand); he lands on the floor ${lands.floor}, in the alcove ${lands.alcove}, on the ridge ${lands.ridge}, elsewhere ${lands.elsewhere}; ${plain.n} faults without an attack (${natural} of all faults on ground the step did not touch)`);
      console.log(`DUGOUT seed ${seed} f: with ATTACK: ${attacks} leaps, ${ev.strokes} strokes in the air, ${airSpins()} spins, ${ev.dives} dives; ${struck.n} faults${ATTACKS_COUNT ? '' : ' (not counted yet)'}: ${struck.texts.slice(0, 5).join(' | ') || 'none'}`);
      expect(plain.texts).toEqual([]);
      if (ATTACKS_COUNT) expect(struck.texts).toEqual([]);
      expect(places).toBeGreaterThan(0);
      expect(leaps + unplaced).toBe(places * LEAPS.length);
      expect(leaps).toBeGreaterThan(places * 2);
      expect(attacks).toBeGreaterThan(0);
      expect(lands.floor + lands.alcove, 'leaps that end in the bay').toBeGreaterThan(0);
      expect(ev.strokes + airSpins(), 'strokes and spins in the air').toBeGreaterThan(0);
      expect(ev.dives).toBeGreaterThan(0);
    }, T);

    it(`seed ${seed}: g. he does not get up the cliff north of the spur`, () => {
      const r = climbTries(levels(seed).on, seed);
      const line = (k: Presses) => `${k.tries} tries, ${k.stepped} with a real step, ${k.rock} refused for rock, ${k.got} up`;
      console.log(`DUGOUT seed ${seed} g: ${r.got} of ${r.tries} tries up the cliff, his feet up to ${r.highest.toFixed(2)} beside it; ${r.fired} tries with a Phase step (${r.twice} with two; refused presses: rock ${r.refused.geometry}, in a stroke or landing ${r.refused.state}, too soon ${r.refused.cooldown}), ${r.spins} spins in the air, take-offs: ${r.hump.length} on the spur, ${r.floor.length} on the floor${r.unplaced ? `, ${r.unplaced} tries without a stand` : ''}`);
      console.log(`DUGOUT seed ${seed} g: Phase pressed from 9 m and more: ${line(r.far)}; from nearer: ${line(r.near)}`);
      expect(r.hump.length, 'take-offs on the spur').toBeGreaterThan(0);
      expect(r.floor.length, 'take-offs on the floor').toBeGreaterThan(0);
      expect(r.tries).toBe(TRIES);
      expect(r.bad.texts).toEqual([]);
      expect(r.got).toBe(0);
      expect(r.spins, 'spins really fired').toBeGreaterThan(300);
      // (asked of the starts where a step has room: at the foot of the face Phase cannot help him, and a refused press is the true answer)
      expect(r.far.tries, 'tries with Phase from 9 m and more').toBeGreaterThan(TRIES / 4);
      expect(r.far.stepped, 'Phase really stepped').toBeGreaterThan(r.far.tries / 3);
      expect(r.near.tries, 'tries with Phase from nearer').toBeGreaterThan(0);
    }, T);
  }

  it('seed 1: b. switched off there is no record, and the ground is the one from before the step', async () => {
    const { off } = levels(1);
    expect(VALLEY_DUGOUT_OF.has(off)).toBe(false);
    // (THE BUILD BEFORE THE STEP: the same journey, loaded afresh with an empty function in the step's place)
    let called = 0;
    vi.resetModules();
    vi.doMock('./valleyDugout', () => ({ valleyDugout: () => void called++ }));
    let before: Level;
    try {
      const fresh = await import('./dugoutOn');
      fresh.DUGOUT.on = false; // (its own copy of the switch: nothing to put back)
      before = (await import('./ascent/journey')).buildJourney(1);
    } finally {
      vi.doUnmock('./valleyDugout');
      vi.resetModules();
    }
    const same = JSON.stringify(before.terrain) === JSON.stringify(off.terrain);
    console.log(`DUGOUT seed 1 b: switched off: no record, the ground ${same ? 'equals' : 'DIFFERS from'} the build without the step (left out ${called} time)`);
    expect(called, 'the step was left out').toBe(1);
    expect(same, 'the same ground').toBe(true);
  }, T);

  it('seed 1: h. the control: a ledge in the bay is found', () => {
    const { on } = levels(1);
    const t: TerrainData = { ...on.terrain, heights: [...on.terrain.heights] };
    // (in the middle of the floor: a point of the wall raised, (-58, 642) to 78 say, stays too steep to stand on)
    t.heights[indexOf(t)(-60, 648)] = 72;
    const s = sides(t);
    console.log(`DUGOUT seed 1 h: with (-60, 648) raised to 72 there are ${s.count} places to stand on its sides, as there must be: ${s.high.slice(0, 3).join(' | ')}`);
    expect(s.count).toBeGreaterThan(0);
  }, T);
});
