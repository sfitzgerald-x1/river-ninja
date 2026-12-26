// THE LEDGE OUTSIDE THE RONIN's FORT (`roninLedge.ts`), on the finished journey:
//  - NOWHERE TO STAND on the ridge or on the rock west of the fall, every 6 cm, by the motor's own rule, but under the stones;
//  - EVERY SURVIVING RECORD KEEPS ITS ID AND PLACE, outside that patch: against the same level with only this step off. THE EXCEPTION, by
//    name: the natural rocks, trees and small plants that stood on the changed ground are gone (`REMOVED`: how many, per seed);
//  - THE PLACES THE REACH PINS GAINED (`reachTable`, fort 3: the river's edge at (78.5, 50, 523.5) and the low ground at the foot of the
//    rock west of the fall), taken from the same model: the real player rests there as he did before, and gets nowhere new from them;
//  - THE REAL PLAYER, dropped (from 1 m and more over the stones) and running along both crests, no Phase, never gets his feet down on
//    them; nor when he really lands on a stone and has his double jump and dash left;
//  - TWO CORNERS between two stones, (69.1, 71.3, 496.4) and (69.1, 80.4, 539.1), CAN BE STOOD IN, BUT ONLY BY A BODY THE GAME PLACES THERE:
//    set down less than 0.8 m over a stone, it moves him to the nearest free pose, and that was his whole "foothold" (two tests reported one,
//    2026-12-22). No fall ends there: 6,936 let fall round the two (seed 1), 26,928 over both ridges by the movement audit (seeds 1, 100): never on
//    his feet for one tick, no spent move back. So every start here is measured from the highest stone under his WHOLE footprint, and a drop
//    from which the game moved him at once is not counted;
//  - THE HILLTOPS beside it that he could stand on: the reach model gets to none;
//  - HIS FIGHT is the same;
//  - THE CONTROL (seeds 1 and 100): without the ridge the same search does find him standing on the old ledge, and with it nowhere. By the ground alone,
//    not by the step's record.
// Seeds 1, 2, 3 and 100; JOURNEY_LONG=1: 1 – 12 and 100. JOURNEY_SEEDS=4,5,6: those only.
import { afterAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type Level, MAX_WALK_SLOPE_DEG } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import type { Vec3 } from '../core/math';
import { Heightfield } from '../core/terrain';
import { roninFight, shrineArena } from '../mechanics/ronin/bots';
import { CLOSURE_OPTS } from './ascent/closure';
import { buildJourney } from './ascent/journey';
import { reachFrom } from './ascent/reachPins.testkit';
import { longForm } from './journey/mode';
import { capDrops, CHAINS, chainStep, realPlayer, type RealPlayer } from './realTries.testkit';
import { crestRock } from '../render/world/crestRock';
import { RONIN_LEDGE, RONIN_LEDGE_OF } from './roninLedge';
import { VALLEY_GORGE } from './valleyGorge';
import { WATCH_CRAGS_ON } from './watchCrags';
import { RONIN_WAY_WOODS_ON } from './journey/roninWayWoods';
import { WATCH_V2_ON } from './journey/watchV2On';

const PICK = ((globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}).JOURNEY_SEEDS;
const ASKED = (PICK ?? '').split(',').map(Number).filter((q) => q > 0);
const SEEDS = ASKED.length ? ASKED : longForm() ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 100] : [1, 2, 3, 100];
/** the seeds of the rows that compare with a record: his fights, the pins (with JOURNEY_SEEDS only those asked for) */
const PINNED = [1, 2, 3].filter((q) => !ASKED.length || ASKED.includes(q));
/** the seeds of the control without the ridge (with JOURNEY_SEEDS only those asked for) */
const CONTROL = [1, 100].filter((q) => !ASKED.length || ASKED.includes(q));
const R = RONIN_LEDGE;
// ONE BUILD PER SEED AND VARIANT, the ridge on or off: the only switch this file sets, and `buildJourney` gets nothing but the seed (a level is a
// function of these: `buildPure.test.ts`). What is kept is the level AS BUILT, the same object each time, so its records beside it (`RONIN_LEDGE_OF`, a
// WeakMap by the level) stay its own. IT IS READ ONLY: whatever runs a `Sim` or changes anything takes a copy of its own (`structuredClone`), and the
// check at the end of the file fails if a kept level, or its record, is not what was built.
const LEVELS = new Map<string, { level: Level; print: string }>();
/** a fingerprint of everything in a level and of the step's record of it */
const printOf = (level: Level): string => {
  const text = JSON.stringify([level, RONIN_LEDGE_OF.get(level) ?? null]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return `${text.length}:${h >>> 0}`;
};
function builtLevel(seed: number, closed: boolean): Level {
  const key = `seed ${seed}, the ridge ${closed ? 'on' : 'off'}`;
  const kept = LEVELS.get(key);
  if (kept) return kept.level;
  const was = R.on, wasC = WATCH_CRAGS_ON.on, wasW = WATCH_V2_ON.on, wasR = RONIN_WAY_WOODS_ON.on;
  const t0 = Date.now();
  let level: Level;
  R.on = closed;
  // Watch v2 (tower, 95.5 m waterfall cliff & 96–101 m west crag) buries 42 of the 53 old 72–83 m ridge stones; test the #481 ridge itself with Watch v2 off (Watch + crag closure is proven in arenaRecords.test.ts & Movement Audit 5700bfb15/570e98f8).
  // Ronin-way plateau wood plants decor-only (0 solids) on rim.river over the ridge, so hold it off during the on-vs-off decor comparison.
  WATCH_CRAGS_ON.on = false;
  WATCH_V2_ON.on = false;
  RONIN_WAY_WOODS_ON.on = false;
  try {
    level = buildJourney(seed);
  } finally {
    R.on = was;
    WATCH_CRAGS_ON.on = wasC;
    WATCH_V2_ON.on = wasW;
    RONIN_WAY_WOODS_ON.on = wasR;
  }
  console.log(`RONIN BUILD ${key}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  // (without the ridge a seed that is not pinned is read by one row only: not kept, for the memory of the long form)
  if (closed || PINNED.includes(seed)) LEVELS.set(key, { level, print: printOf(level) });
  return level;
}
afterAll(() => {
  expect([...LEVELS].filter(([, q]) => printOf(q.level) !== q.print).map(([key]) => key), 'kept levels that a row changed').toEqual([]);
}, 120_000);
/** the motor's walk limit (`forestGround.ts` on the stretch: `realStandable`) */
const WALK = 50.74;
/** THE RIDGE's 53 STONES by their footprints [x0, z0, x1, z1], written down here and not read from the build (Sol on #503): the falls come from the built
 *  stones, so one that moved or vanished would only be one fewer to try. South to north along the ridge, then the rock west of the fall */
const STONES: [number, number, number, number][] = [
  [69.28, 469.27, 70.72, 472], [69.28, 472, 70.72, 474], [69.28, 474, 70.72, 476], [69.28, 476, 70.72, 478], [69.28, 478, 70.72, 480],
  [69.68, 479.67, 71.12, 481.12], [70.28, 480.27, 71.72, 481.73], [70.88, 480.88, 72.32, 482.33], [71.28, 482, 72.72, 484], [71.28, 484, 72.72, 486],
  [71.28, 486, 72.72, 488], [71.28, 488, 72.72, 490], [71.28, 490, 72.72, 492], [71.28, 492, 72.72, 494], [70.88, 493.67, 72.32, 495.12],
  [70.28, 494.27, 71.72, 495.73], [68.28, 494.77, 69.72, 496.23], [69.68, 494.88, 71.12, 496.33], [69.28, 496, 70.72, 498], [69.28, 498, 70.72, 500],
  [69.28, 500, 70.72, 502], [69.28, 502, 70.72, 504], [68.88, 503.67, 70.32, 505.12], [68.28, 504.27, 69.72, 505.73], [67.68, 504.88, 69.12, 506.33],
  [67.28, 506, 68.72, 508], [67.28, 508, 68.72, 510], [67.28, 510, 68.72, 512], [67.28, 512, 68.72, 514], [67.68, 513.67, 69.12, 515.12],
  [68.28, 514.27, 69.72, 515.73], [68.88, 514.88, 70.32, 516.33], [69.28, 516, 70.72, 518], [69.28, 518, 70.72, 520], [69.28, 520, 70.72, 522],
  [69.28, 522, 70.72, 524], [69.28, 524, 70.72, 526], [69.28, 526, 70.72, 528], [69.28, 528, 70.72, 530], [69.28, 530, 70.72, 532],
  [69.28, 532, 70.72, 534], [69.28, 534, 70.72, 536], [69.28, 536, 70.72, 538], [69.28, 538, 70.72, 540], [53.27, 539.27, 56, 540.73],
  [56, 539.27, 58, 540.73], [58, 539.27, 60, 540.73], [60, 539.27, 62, 540.73], [62, 539.27, 64, 540.73], [64, 539.27, 66, 540.73],
  [66, 539.27, 68, 540.73], [68, 539.27, 70, 540.73], [70, 539.27, 72.72, 540.73],
];
/** THE MARGIN: every place on the ledge is at least so much steeper than he can stand on, in degrees (the lead, 2026-12-22: seed 6 had one at 50°, right on the
 *  limit, which the next seed or a rounding would flip). The shape's own flattest is 54.5° */
const MARGIN = 3;
const BODY = 0.35;
/** what the step takes away: [rocks and trees that are solids, plants and stones that are only drawn] */
const REMOVED: Record<number, [number, number]> = { 1: [1, 160], 2: [0, 143], 3: [0, 141], 100: [1, 122] };
/** where the REAL player stands (the movement coder's rule, `motor.ts`): the ground within the walk limit, or a rounded lip — a
 *  steeper centre whose ground one body radius uphill is within it and level with the footprint's support */
function stands(hf: Heightfield, x: number, z: number, margin = 0): boolean {
  if (hf.slopeDeg(x, z) <= WALK + margin) return true;
  const n = hf.normal(x, z);
  const l = Math.hypot(n.x, n.z) || 1;
  const [qx, qz] = [x - (BODY * n.x) / l, z - (BODY * n.z) / l];
  if (hf.slopeDeg(qx, qz) > MAX_WALK_SLOPE_DEG + margin) return false;
  let sup = hf.height(x, z);
  for (const [a, b] of [[0.315, 0.315], [0.315, -0.315], [-0.315, 0.315], [-0.315, -0.315]]) sup = Math.max(sup, hf.height(x + a, z + b));
  return Math.abs(hf.height(qx, qz) - sup) <= 0.1;
}

/** THE OLD LEDGE's ground by its height (65.5 – 66 m, `roninLedge.ts`): the hillside at its south end is lower, the rock west of the fall higher */
const SHELF = { y0: 65, y1: 66.5 };
/** where the movement audit's player came down on the old ledge, seed 100 */
const LANDING = { x: 70.5, y: 66, z: 494.5 };
type Box = Level['solids'][number]['box'];
type Search = {
  /** places to stand, the margin included, and the first twelve of them */
  n: number;
  first: string[];
  /** those on the old ledge that he can stand on without the margin, and the first of them */
  shelf: number;
  shelfAt: string;
  /** the ground at `LANDING`, the stones left out of account: its height and slope, and whether he stands there without the margin and with it */
  landing: { y: number; slope: number; stands: boolean; withMargin: boolean };
};
// THE SEARCH, ONE FOR THE ROW AND ITS CONTROL. Only what it found is kept, never the level: `level` is called only for a search not made yet, so the
// control builds no second level without the ridge after the row, and builds its own when it runs alone. (The stones are part of the key: a
// search that leaves out other ground is another search.)
const SEARCHES = new Map<string, Search>();
function searchLedge(seed: number, closed: boolean, stones: Box[], level: () => Level): Search {
  const key = JSON.stringify([seed, closed, stones]);
  const kept = SEARCHES.get(key);
  if (kept) return kept;
  const hf = new Heightfield(level().terrain);
  const K = R.rock;
  const at = LANDING;
  const out: Search = { n: 0, first: [], shelf: 0, shelfAt: '', landing: { y: hf.height(at.x, at.z), slope: hf.slopeDeg(at.x, at.z), stands: stands(hf, at.x, at.z), withMargin: stands(hf, at.x, at.z, MARGIN) } };
  const scan = (x0: number, x1: number, z0: number, z1: number, over: number, ledge: boolean) => {
    for (let z = z0; z <= z1; z += 0.0625)
      for (let x = x0; x <= x1; x += 0.0625) {
        const y = hf.height(x, z);
        if (y < over || !stands(hf, x, z, MARGIN)) continue;
        if (stones.some((c) => x > c.min.x - BODY && x < c.max.x + BODY && z > c.min.z - BODY && z < c.max.z + BODY)) continue;
        if (out.n++ < 12) out.first.push(`he stands at (${x}, ${y.toFixed(1)}, ${z}), ${hf.slopeDeg(x, z).toFixed(0)}°`);
        if (ledge && y >= SHELF.y0 && y <= SHELF.y1 && stands(hf, x, z) && out.shelf++ === 0) out.shelfAt = `(${x}, ${y.toFixed(1)}, ${z})`;
      }
  };
  scan(65, 78, R.z0 + 0.5, K.z0, 58, true);
  scan(K.x0 - 0.5, 74.5, K.z0 - 1, K.z1, 67.5, false);
  SEARCHES.set(key, out);
  return out;
}

/** the reach model's places round fort 3, everything shut, no Phase (`reachPins.testkit.ts`'s domain and starts) */
const reached = (L: Level) => {
  const f = L.forts.find((q) => q.id === 3)!;
  const b = f.bounds;
  const dom = { x0: b.min.x - 60, z0: b.min.z - 60, x1: b.max.x + 60, z1: b.max.z + 60 };
  const phase = CLOSURE_OPTS.phase, slideTops = CLOSURE_OPTS.slideTops;
  CLOSURE_OPTS.phase = 'never';
  // Do not stand on shedding tops (specifically #804's mausoleum-roof: flown by Movement Audit, 10,000 tries, 0 over, 3.83 m / 3.74 m margin; with slideTops:'stand' the model climbs over that shedding roof onto the hilltops at (48.5, 66.5, 536.5) / (51.5, 71.1, 540.5) on seeds 1-3, whereas with slideTops:'none' hill=0 on all 3 seeds).
  CLOSURE_OPTS.slideTops = 'none';
  try {
    // (never from the Ronin's own exit: it lies behind the seal this proves nobody gets round; and red if the search began nowhere)
    const c = reachFrom(L, dom, [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])]);
    return new Map(c.nodes.flatMap((n, i) => (c.reached[i] ? [[`${n.x},${n.z},${n.y.toFixed(2)},${n.solid?.id ?? -1}`, { x: n.x, y: n.y, z: n.z }] as const] : [])));
  } finally {
    CLOSURE_OPTS.phase = phase;
    CLOSURE_OPTS.slideTops = slideTops;
  }
};

/** a body of the real player's put somewhere, with a speed, a stick and presses; the first tick it is on its feet inside `inside` */
function touches(sim: Sim, p: RealPlayer, at: Vec3, vel: Vec3, move: { x: number; y: number }, inside: (q: Vec3) => boolean): Vec3 | null {
  p.respawn(at, sim.context(emptyInput(), FIXED_DT));
  const m = p.body;
  Object.assign(m.vel, vel);
  for (let t = 0; t < 300; t++) {
    const input = { ...emptyInput(), move, cameraYaw: 0 } as ReturnType<typeof emptyInput>;
    sim.step(input, FIXED_DT);
    if (m.grounded && inside(m.pos)) return { ...m.pos };
    if (m.pos.y < 58) break;
  }
  return null;
}

describe("the ledge outside the Ronin's fort is closed", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const on = builtLevel(seed, true);
      const off = builtLevel(seed, false);
      // (for the control below, while this level is at hand, and before anything here can fail)
      if (CONTROL.includes(seed)) searchLedge(seed, false, [], () => off);
      const rec = RONIN_LEDGE_OF.get(on)!;
      const bad: string[] = [];
      const note = (s: string) => bad.push(s);
      const hf = new Heightfield(on.terrain);
      const K = R.rock;
      const mine = new Set(rec.caps);
      const caps = on.solids.filter((s) => mine.has(s.id)).map((s) => s.box);
      const feet = (b: { min: { x: number; z: number }; max: { x: number; z: number } }) => [b.min.x, b.min.z, b.max.x, b.max.z].map((v) => v.toFixed(2)).join(' ');
      const listed = STONES;
      // (to the centimetre: some edges lie on a half one)
      const same = (q: readonly number[], b: { min: { x: number; z: number }; max: { x: number; z: number } }) => [b.min.x, b.min.z, b.max.x, b.max.z].every((v, k) => Math.abs(v - q[k]) < 0.0101);
      expect(listed.filter((q) => caps.filter((b) => same(q, b)).length !== 1), 'listed, but no stone stands there').toEqual([]);
      expect(caps.filter((b) => listed.filter((q) => same(q, b)).length !== 1).map(feet), 'a stone that is not listed').toEqual([]);
      expect(rec.caps.length, 'the stones the step laid').toBe(listed.length);
      const top = Math.max(...caps.map((c) => c.max.y));
      // (1) NOWHERE TO STAND, every 6 cm: the ridge from half a metre in (its first row rises out of the open hillside, 63 m), and the
      // rock west of the fall to its north foot (natural ground from there on)
      const { n, first: found } = searchLedge(seed, true, caps, () => on);
      for (const s of found) note(s);
      for (const s of on.solids) if (mine.has(s.id) && !s.slideTop) note(`stone #${s.id} is no slide-off piece`);
      if (rec.standing.length) note(`on the changed ground: ${rec.standing.join(', ')}`);

      // (2) NOTHING ELSE MOVES, ids included, outside x 51 – 77, z 469 – 547 (the lead's rule)
      const t = on.terrain;
      const X = (i: number) => t.originX + (i % t.cols) * t.cellSize;
      const Z = (i: number) => t.originZ + Math.floor(i / t.cols) * t.cellSize;
      const near = (x: number, z: number) => x >= 51 && x <= 77 && z >= 469 && z <= 547;
      // (what stands on a cell that slopes down from its edge goes with it: one cell more)
      const beside = (x: number, z: number) => x >= 51 && x <= 78 && z >= 468 && z <= 548;
      t.heights.forEach((h, i) => {
        if (h !== off.terrain.heights[i] && !near(X(i), Z(i))) note(`height at (${X(i)}, ${Z(i)}) moved`);
        // (but the foot of the hill that leaned against the rock's west end, seeds 6, 7 and 12: 8 m and more north of his court, which ends at z 521.4, and only
        // ever lowered, to 54 m)
        const F = R.foot;
        const foot = X(i) >= F.x0 && X(i) <= F.x1 && Z(i) >= F.z0 && Z(i) <= F.z1 && h === F.y && h < off.terrain.heights[i];
        if (h !== off.terrain.heights[i] && X(i) < R.x0 && Z(i) < K.z0 && !foot) note(`the court's side moved at (${X(i)}, ${Z(i)})`);
      });
      const gone = { solids: new Set(rec.removed.solids), decor: new Set(rec.removed.decor) };
      for (const s of off.solids) if (gone.solids.has(s.id) && !beside((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2)) note(`solid #${s.id} cleared outside`);
      for (const d of off.decor) if (gone.decor.has(d.id) && !beside(d.pos.x, d.pos.z)) note(`decor #${d.id} cleared outside`);
      // (ONE EXCEPTION, by name and for its id alone: the new valley's rib beside the fortress tower takes the lowest id nobody has, after the stones took theirs
      //  (`valleyGorge.ts`). Its shape, place and flags are compared like every other solid's; that no two solids share an id is its own check below)
      const rib = (s: Level['solids'][number]) => s.tag === VALLEY_GORGE.rib.tag;
      const strip = (l: Level) => ({ ...l, terrain: 0, solids: l.solids.filter((s) => !(l === on && mine.has(s.id)) && !gone.solids.has(s.id) || rib(s)).map((s) => (rib(s) ? { ...s, id: 0 } : s)), decor: l.decor.filter((d) => !gone.decor.has(d.id)) });
      const [a, b] = [strip(off), strip(on)];
      for (const k of Object.keys(a) as (keyof Level)[]) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) note(`the level's ${String(k)} changed`);
      if (new Set(on.solids.map((s) => s.id)).size !== on.solids.length) note('two solids with one id');
      const taken = off.solids.filter((s) => mine.has(s.id) && !gone.solids.has(s.id) && !rib(s));
      if (taken.length) note(`stones on ids in use: ${taken.map((s) => s.id).join(', ')}`);

      if (REMOVED[seed]) expect([gone.solids.size, gone.decor.size], 'rocks and trees, plants taken away').toEqual(REMOVED[seed]);
      for (const q of off.solids) if (gone.solids.has(q.id) && !(q.tag === 'trunk' || (q.material === 'rock' && (q.tag === undefined || q.tag === 'rock')))) note(`#${q.id} ${q.tag ?? q.material} is no natural piece, and gone`);
      // (3) THE REAL PLAYER never gets his feet down on either: not only where he ends (the PR's reviewer: a runner northbound at 12.5
      // m/s settled at (70, 72.2, 536.2) on the first shape, an idle drop at (70.9, 537.5)). Dropped idle, and running each way.
      const played = structuredClone(on);
      const sim = new Sim(played);
      const { p } = realPlayer(sim);
      const inside = (q: Vec3) => (q.y > 62 && q.x > 65 && q.x < 78 && q.z > R.z0 + 0.5 && q.z < K.z0) || (q.y > 67.5 && q.x > K.x0 - 0.5 && q.x < 74.5 && q.z >= K.z0 - 1 && q.z < K.z1);
      let tries = 0;
      const go = (x: number, z: number, vx: number, vz: number, mx: number, my: number) => {
        tries++;
        // (from over the stones there: put inside one, the game itself would set him down beside it)
        const over = Math.max(hf.height(x, z), ...caps.filter((c) => x > c.min.x - 2 && x < c.max.x + 2 && z > c.min.z - 2 && z < c.max.z + 2).map((c) => c.max.y));
        const hit = touches(sim, p, { x, y: over + 1, z }, { x: vx, y: 0, z: vz }, { x: mx, y: my }, inside);
        if (hit) note(`from (${x}, ${z}) at (${vx}, ${vz}) m/s he is on his feet at (${hit.x.toFixed(1)}, ${hit.y.toFixed(1)}, ${hit.z.toFixed(1)})`);
      };
      const dz = seed === 1 ? 1 : 3;
      for (let z = R.z0 + 1; z < K.z0; z += dz) for (const o of [-2, -1.2, -0.6, 0, 0.6, 1.2, 2]) go(R.crestX(Math.round(z / 2) * 2) + o, z, 0, 0, 0, 0);
      for (let x = K.x0; x <= K.x1; x += dz) for (const o of [-1.6, -0.9, 0, 0.9, 1.6]) go(x, K.z + o, 0, 0, 0, 0);
      for (let z = R.z0; z < K.z0; z += 2 * dz) for (const o of [-0.7, 0, 0.7]) for (const v of [12.5, -12.5]) go(R.crestX(Math.round(z / 2) * 2) + o, z, 0, v, 0, Math.sign(v));
      for (let x = K.x0; x <= K.x1; x += 2 * dz) for (const o of [-0.7, 0, 0.7]) for (const v of [12.5, -12.5]) go(x, K.z + o, v, 0, Math.sign(v), 0);
      // (3b) EVERY HALF METRE over both, from 1 m up, idle (the movement audit's sweep); every quarter where the crest changes column
      let moved = 0;
      let swept = 0;
      const lay = (x: number, z: number) => {
        const over = Math.max(hf.height(x, z), ...caps.filter((c) => x > c.min.x - BODY && x < c.max.x + BODY && z > c.min.z - BODY && z < c.max.z + BODY).map((c) => c.max.y));
        swept++;
        p.respawn({ x, y: over + 1, z }, sim.context(emptyInput(), FIXED_DT));
        if (Math.hypot(p.pos.x - x, p.pos.y - over - 1, p.pos.z - z) > 0.01) return void moved++;
        const hit = touches(sim, p, { x, y: over + 1, z }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0 }, inside);
        if (hit) note(`let fall at (${x}, ${z}) he is on his feet at (${hit.x.toFixed(1)}, ${hit.y.toFixed(1)}, ${hit.z.toFixed(1)})`);
      };
      for (let z = R.z0 + 1; z < K.z0; z += 0.5) for (let x = 66.5; x <= 75.5; x += 0.5) lay(x, z);
      for (let x = K.x0; x <= K.x1; x += 0.5) for (let z = K.z0 - 0.5; z <= K.z1 - 1; z += 0.5) lay(x, z);
      for (const zc of [481, 495, 505, 515]) for (let z = zc - 2.5; z <= zc + 2.5; z += 0.25) for (let x = 66.5; x <= 73.5; x += 0.25) lay(x, z);
      // (4) and ON EVERY STONE: a real touch, then his double jump and dash (`capDrops`: the lead's rule for such drops)
      // (he comes from the last checkpoint before the Ronin's court: a return from these stones ends there again, on his own side of the seal. A
      // body stuck 3 m and more from every stone of the ridge is not theirs: each is printed with its place. Seed 1 has one, beside the west
      // post of the Ronin's seal, (33, 61.5, 541), 20 m from the ridge, put back onto its lintel: with a solid beside him it is not bare ground to the kit)
      const from = played.checkpoints.map((c) => c.pos).filter((q) => q.z < 480).sort((a, b) => b.z - a.z)[0];
      // WHICH STONE HE HIT, by the physics' own record: the solid that stopped him first after each start, itself (`capStop`), not one that lies beside it
      const first = new Map<number, number>();
      let fresh = false;
      const respawn = p.respawn.bind(p);
      p.respawn = ((...a: Parameters<typeof respawn>) => ((fresh = true), respawn(...a))) as typeof p.respawn;
      const move = sim.physics.moveAndCollide.bind(sim.physics);
      sim.physics.moveAndCollide = (body, dt, opts) => {
        const c = move(body, dt, opts);
        if (fresh && c.capStop && body.pos === p.pos) (fresh = false), first.set(c.capStop.id, (first.get(c.capStop.id) ?? 0) + 1);
        return c;
      };
      const others: string[] = [];
      let own = 0;
      // (a zone's return, over water, is no return of a stone's: the kit asks `ok` about it at once)
      let zone = false;
      sim.events.on('playerReturned', (e) => void (zone = e.reason !== 'unstuck'));
      const byTheRidge = (q: { x: number; y: number; z: number }) => {
        const near = caps.some((c) => Math.hypot(Math.max(c.min.x - q.x, q.x - c.max.x, 0), Math.max(c.min.z - q.z, q.z - c.max.z, 0)) < 3);
        if (!zone && near) own++;
        else if (!zone) others.push(`(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`);
        zone = false;
        return near;
      };
      const on4 = capDrops(sim, p, caps, seed === 1 ? 5 : 2, inside, { grid: 1.2, back: { from, ok: (q, stuck) => { const own = byTheRidge(stuck); return !own || (q.z < 500 && q.y < 60); } } });
      for (const f of on4.faults) note(f);
      for (const e of [...on4.elsewhere, ...others.map((q) => `${q}, 3 m and more from the ridge, put back`)]) console.log(`RONIN ELSEWHERE seed ${seed}: ${e}`);
      // (Sol on #503: every single stone hit itself, not a neighbour for it: `capDrops` fails the row and names a stone that is not)
      const stones = on.solids.filter((q) => mine.has(q.id)).map((q) => ({ box: q.box, hits: first.get(q.id) ?? 0 }));
      const least = stones.reduce((m, q) => (q.hits < m.hits ? q : m));
      expect(stones.filter((q) => !q.hits).map((q) => feet(q.box)), 'stones nothing hit').toEqual([]);
      expect(on4.pieces.length, 'stones in the row').toBe(caps.length);
      // (Sol on #503: a return is sorted by its distance from the ridge first; 3 m and more from every stone it is printed, and nothing else. What is left
      // belongs to the ridge's own stones: none, so they get no allowance)
      expect(own + others.length, 'every return counted, each once').toBe(on4.rescued);
      expect(own, "returns that belong to the ridge's own stones").toBe(0);
      expect(least.hits, 'the stone hit least').toBeGreaterThan(0);
      expect(on4.covered, 'no stone of the ridge is out of reach from above').toEqual([]);
      console.log(`RONIN HITS seed ${seed}: ${stones.length} stones as listed, each hit itself (the solid that stopped him first); the least ${least.hits} times, the one at (${((least.box.min.x + least.box.max.x) / 2).toFixed(1)}, ${least.box.max.y.toFixed(1)}, ${((least.box.min.z + least.box.max.z) / 2).toFixed(1)})`);
      console.log(`RONIN STONES seed ${seed}: ${on4.drops} drops, ${on4.touched} touched, ${on4.moves} moves after it, ${on4.doubles} double jumps, put back ${on4.rescued} times (after ${on4.longest} ticks at most), ${on4.footholds.length} footholds, ${on4.unplaced} with no clear start, never less than ${on4.clearance.toFixed(2)} m over a stone; highest ${on4.highest.toFixed(1)}; the highest place he came to rest (${on4.rest.x.toFixed(1)}, ${on4.rest.y.toFixed(1)}, ${on4.rest.z.toFixed(1)}); ${on4.faults.length} faults`);
      // (5) THE HILLTOPS he could stand on beside the rock, east of the river and south of the ridge, up to 0.9 m under the crest's end (seed 7:
      // (52, 72.9, 536)): named by the lead, NOT REACHED. The first box takes in the rock's west end and the corner in front of it, (54, 537): it belongs to the
      // rock west of the fall that leads past the seal, held by height alone, and on seed 12 a body that came from above rested there before the hill was cut back
      const got = [...reached(on).values()];
      const hill = got.filter((q) => (q.x >= 40 && q.x <= 62 && q.z >= 529 && q.z <= 547 && q.y > 66) || (q.x >= 98 && q.x <= 112 && q.z >= 520 && q.z <= 547 && q.y > 66) || (q.x >= 40 && q.x <= 64 && q.z >= 436 && q.z <= 468 && q.y > 66));
      if (hill.length) note(`the model reaches ${hill.length} places on the named hilltops, the first (${hill[0].x}, ${hill[0].y.toFixed(1)}, ${hill[0].z})`);
      console.log(`RONIN HILLTOPS seed ${seed}: ${hill.length} places reached on the named hilltops`);
      // (6) FROM BELOW, at that corner (the lead: 8.5 m by the rule for earth): the rock's west end, and what is left of the hill beside it, over the highest
      // foothold the model reaches within 40 m of each
      const under = (x: number, z: number) => got.reduce((m, q) => (Math.hypot(q.x - x, q.z - z) <= 40 && q.y > m.y ? q : m), { x: 0, y: -Infinity, z: 0 });
      const low = { rock: { d: Infinity, at: '', far: Infinity }, hill: { d: Infinity, at: '', far: Infinity } };
      const above = (k: 'rock' | 'hill', x: number, y: number, z: number) => {
        const u = under(x, z);
        if (y - u.y < low[k].d) low[k] = { d: y - u.y, far: Math.hypot(u.x - x, u.z - z), at: `(${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}) over (${u.x.toFixed(1)}, ${u.y.toFixed(1)}, ${u.z.toFixed(1)})` };
      };
      for (const c of caps) if (c.min.z > 538 && c.min.x < 62) above('rock', (c.min.x + c.max.x) / 2, c.max.y, 540);
      for (let z = 529; z <= 539; z += 0.5) for (let x = 40; x <= 62; x += 0.5) if (hf.height(x, z) > 58 && stands(hf, x, z)) above('hill', x, hf.height(x, z), z);
      console.log(`RONIN CORNER BELOW seed ${seed}: the ground at (54, 536) ${hf.height(54, 536).toFixed(1)}; the rock's west end ${low.rock.d.toFixed(1)} m: ${low.rock.at}; the hill beside it ${low.hill.d.toFixed(1)} m: ${low.hill.at || 'nothing to stand on'}`);
      // (THE NATURAL SPUR beside his court, x 47 … 49, z 534 … 539, rests on distance and not on the height rule: accepted by name for seed 1, the only one the
      // game builds, on 20,000 aimed tries of the real player (0 on it, his feet 4.3 m under it at the most): 7.1 m over a foothold 34 m off. No less, no nearer)
      if (seed === 1 && !(low.hill.d >= 7 && low.hill.far >= 30)) note(`the spur beside his court: ${low.hill.d.toFixed(1)} m over a foothold ${low.hill.far.toFixed(1)} m off (at least 7 and 30): ${low.hill.at}`);
      // (a level as the game builds it has unused ids enough for every stone)
      if (rec.caps.some((id) => id <= 0)) note(`${rec.caps.filter((id) => id <= 0).length} stones found no unused id`);
      if (low.rock.d < 8.5) note(`the rock's west end stands only ${low.rock.d.toFixed(1)} m over a foothold: ${low.rock.at}`);
      if (hf.height(54, 536) > R.foot.y + 0.01) note(`the corner stands at ${hf.height(54, 536).toFixed(1)}`);
      console.log(`RONIN LEDGE seed ${seed}: ${rec.edited.length} vertices, ${gone.solids.size} trunks and rocks and ${gone.decor.size} decor gone; ${caps.length} stones, tops ${Math.min(...caps.map((c) => c.max.y)).toFixed(1)} … ${top.toFixed(1)}, ids ${Math.min(...rec.caps)} … ${Math.max(...rec.caps)}; ${n} places to stand; ${tries} drops and runs, ${swept} let fall over all of it (${moved} moved by the game, not counted); ${bad.length} faults`);
      expect(bad.slice(0, 40)).toEqual([]);
    }, 1_200_000);
});

// THE CONTROL, BY THE GROUND ALONE: were the ridge not built, the search above would see it. The same search in the same boxes finds places on the old ledge
// without the ridge and none anywhere with it. Nothing here reads `RONIN_LEDGE_OF`: the stones are taken from the level's own solids, so this row still
// judges a level whose record is missing. On seed 100 also the place where the audit's player came down. It lies under one of the stones, which the
// search leaves out, so its ground is asked by itself. No way past the seal is played or claimed here, on either seed: what is held is that
// there is nowhere to stand.
describe.runIf(CONTROL.length)('the control: he can stand on the old ledge without the ridge, and not with it', () => {
  for (const seed of CONTROL)
    it(`seed ${seed}`, () => {
      const open = searchLedge(seed, false, [], () => builtLevel(seed, false));
      const on = builtLevel(seed, true);
      const stones = on.solids.filter((s) => s.tag === R.stone.tag && s.slideTop).map((s) => s.box);
      const shut = searchLedge(seed, true, stones, () => on);
      const say = (q: Search) => `${q.n} places to stand, ${q.shelf} of them on the old ledge${q.shelfAt && `, the first ${q.shelfAt}`}; the ground at (${LANDING.x}, ${LANDING.z}) ${q.landing.y.toFixed(2)} m, ${q.landing.slope.toFixed(1)}°`;
      console.log(`RONIN CONTROL seed ${seed}: without the ridge ${say(open)}; with it ${say(shut)}, ${stones.length} stones`);
      expect(open.shelf, 'places on the old ledge without the ridge').toBeGreaterThan(0);
      expect(shut.first, 'places to stand with the ridge').toEqual([]);
      if (seed === 100) {
        expect(Math.abs(open.landing.y - LANDING.y), `the old landing place without the ridge: its ground at ${open.landing.y.toFixed(2)} m`).toBeLessThanOrEqual(0.25);
        expect(open.landing.stands, 'he stands at the old landing place without the ridge').toBe(true);
        expect(shut.landing.withMargin, 'he stands at the old landing place with the ridge').toBe(false);
      }
    }, 1_200_000);
});

// THE TWO CORNERS between stones that can be stood in, each by its own falls (Sol on #503): no key pressed, both air moves spent, every 15 cm round it,
// still and at 10 m/s each way. Nobody who falls there is on his feet for one tick, hangs, or gets a move back. It cannot pass by skipping: every
// still fall must start clear and count, and enough of them must come down AT the corner. And the check sees a body that does stand there: one
// put into the corner on purpose does (seed 1), and is seen.
const CORNERS = [{ x: 69.1, z: 496.4 }, { x: 69.1, z: 539.1 }];
describe('the two corners only a placed body can stand in', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const on = builtLevel(seed, true);
      const hf = new Heightfield(on.terrain);
      const mine = new Set(RONIN_LEDGE_OF.get(on)!.caps);
      const caps = on.solids.filter((q) => mine.has(q.id)).map((q) => q.box);
      const played = structuredClone(on);
      const sim = new Sim({ ...played, spawns: { ...played.spawns, enemies: [] } });
      const { p } = realPlayer(sim);
      /** the highest thing under his whole footprint */
      const over = (x: number, z: number) => Math.max(...[-BODY, 0, BODY].flatMap((a) => [-BODY, 0, BODY].map((b) => hf.height(x + a, z + b))), ...caps.filter((c) => x > c.min.x - BODY && x < c.max.x + BODY && z > c.min.z - BODY && z < c.max.z + BODY).map((c) => c.max.y));
      const bad: string[] = [];
      for (const C of CORNERS) {
        const y = hf.height(C.x, C.z);
        /** ticks on his feet or hanging, and whether a move came back, while he is at the corner; how near he came to its middle */
        const watch = (ticks: number) => {
          let [feet, refund, near] = [0, false, Infinity];
          for (let k = 0; k < ticks; k++) {
            sim.step(emptyInput(), FIXED_DT);
            const d = Math.hypot(p.pos.x - C.x, p.pos.z - C.z);
            if (p.pos.y < y - 4) break;
            if (d > 1.8) continue;
            if (p.pos.y < y + 1.5) near = Math.min(near, d);
            if (p.body.grounded || p.body.mode === 'ledgeHang') feet++;
            if (p.body.airJumpAvailable || p.body.airDashAvailable) refund = true;
          }
          return { feet, refund, near };
        };
        const n = { still: 0, moving: 0, unclear: 0, there: 0 };
        for (let i = -8; i <= 8; i++)
          for (let j = -8; j <= 8; j++)
            for (const [vx, vz] of [[0, 0], [10, 0], [-10, 0], [0, 10], [0, -10]]) {
              const [x, z] = [C.x + i * 0.15, C.z + j * 0.15];
              // (moving: from as far back as he covers on the way down)
              const from = { x: x - vx * 0.086, y: 0, z: z - vz * 0.086 };
              from.y = Math.max(over(x, z), over(from.x, from.z)) + 1.2;
              p.respawn({ ...from }, sim.context(emptyInput(), FIXED_DT));
              const still = !vx && !vz;
              if (Math.hypot(p.pos.x - from.x, p.pos.y - from.y, p.pos.z - from.z) > 0.01) {
                n.unclear++;
                if (still) bad.push(`(${C.x}, ${C.z}): the still fall at (${x.toFixed(2)}, ${z.toFixed(2)}) has no clear start`);
                continue;
              }
              Object.assign(p.vel, { x: vx, y: still ? 0 : -14, z: vz });
              p.body.airJumpAvailable = p.body.airDashAvailable = false;
              n[still ? 'still' : 'moving']++;
              const w = watch(480);
              if (w.near < 0.5) n.there++;
              if (w.feet || w.refund) bad.push(`(${C.x}, ${C.z}): let fall at (${x.toFixed(2)}, ${z.toFixed(2)}), ${vx || vz ? `(${vx}, ${vz}) m/s` : 'still'}: ${w.feet} ticks on his feet${w.refund ? ', a spent move back' : ''}`);
            }
        // (the control: put right into it. He is partly in the stones there, so the player's own net (`insideSolid`, #629) would fetch him after half a
        //  second; this one body is meant to stand there, so for it alone that test is off)
        const net = p as unknown as { insideSolid?: () => boolean };
        expect(typeof net.insideSolid, "the net's test, by its name in player.ts").toBe('function');
        net.insideSolid = () => false;
        p.respawn({ x: C.x, y: y + 0.05, z: C.z }, sim.context(emptyInput(), FIXED_DT));
        const placed = watch(90).feet;
        delete net.insideSolid;
        console.log(`RONIN CORNER seed ${seed} (${C.x}, ${y.toFixed(1)}, ${C.z}): ${n.still} still falls and ${n.moving} moving ones, ${n.unclear} with no clear start, ${n.there} of them came down within 0.5 m of it; a body put into it is on its feet for ${placed} of 90 ticks`);
        if (n.still !== 289) bad.push(`(${C.x}, ${C.z}): only ${n.still} of 289 still falls counted`);
        if (n.moving < 1000) bad.push(`(${C.x}, ${C.z}): only ${n.moving} moving falls counted`);
        // (seed 1: 86 at the first corner, 187 at the second)
        if (n.there < 50) bad.push(`(${C.x}, ${C.z}): only ${n.there} falls came down at the corner`);
        if (seed === 1 && placed < 30) bad.push(`(${C.x}, ${C.z}): the check does not see a body standing there`);
      }
      expect(bad.slice(0, 20)).toEqual([]);
    }, 600_000);
});

// HIS FIGHT DOES NOT CHANGE (the lead's condition): on the journey's own court, the same bot on the same draw, with the step on and
// off — the whole record of the fight, hit by hit and frame-exact in time, is the same.
describe.runIf(PINNED.length)("the Hollow Ronin's reference fights are identical with the ledge closed", () => {
  for (const seed of PINNED)
    it(`seed ${seed}`, () => {
      const [off, on] = [builtLevel(seed, false), builtLevel(seed, true)];
      expect(RONIN_LEDGE_OF.has(on) && !RONIN_LEDGE_OF.has(off)).toBe(true);
      for (const kind of ['decent', 'skilled'] as const)
        for (const draw of [0, 1, 2]) {
          const [a, b] = [off, on].map((l) => JSON.stringify(roninFight(kind, draw, { ...shrineArena(seed), level: () => structuredClone(l), trace: true })));
          if (draw === 0) console.log(`RONIN FIGHT seed ${seed} ${kind}: ${a.length} characters of record, ${(JSON.parse(a) as { t: number }).t.toFixed(2)} s; ${a === b ? 'identical' : 'DIFFERENT'}`);
          expect(b === a, `${kind}, draw ${draw}`).toBe(true);
        }
    }, 1_200_000);
});

// THE PLACES THE PINS GAINED (Sol on #503): the reach model's surfaces round fort 3 with the ridge and without it, the same domain, starts and
// shut seals as `reachPins.testkit.ts`. On each place that is new, the real player (every move he has there; Phase comes with this
// boss) is put down and left, then sent off in 24 directions with ten chains of run-up, jump, double jump, dash, spin and kick
// (`realTries.testkit.ts`: his real combat kit; the spins are counted).
describe.runIf(PINNED.length)('the places the reach pins gained: he rests there as before, and gets nowhere new from them', () => {
  for (const seed of PINNED)
    it(`seed ${seed}`, () => {
      const off = builtLevel(seed, false);
      const on = builtLevel(seed, true);
      const [was, now] = [reached(off), reached(on)];
      const gained = [...now].filter(([k]) => !was.has(k)).map(([, q]) => q);
      // (the places the pins gained on 2026-12-22 are tried by name too, with the dry ground between them: a
      // model that no longer counts them does not empty this row, and at the river's edge he only swims)
      for (const [x, z] of [[78.5, 523.5], [52.5, 535.5], [53.5, 535.5], [54.5, 535.5], [55.5, 535.5], [56.5, 535.5], [57.5, 535.5]]) if (!gained.some((q) => q.x === x && q.z === z)) gained.push({ x, y: new Heightfield(on.terrain).height(x, z), z });

      /** on one level: where he comes to rest on each place, and every place over 57 m he then gets his feet on (the ground here is 50 – 55) */
      const probe = (kept: Level) => {
        const L = structuredClone(kept);
        const f = L.forts.find((q) => q.id === 3)!;
        const boxes = [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])];
        const sim = new Sim({ ...L, spawns: { ...L.spawns, enemies: [] }, solids: [...L.solids, ...boxes.map((box, i) => ({ id: 97000 + i, box, material: 'wood', tag: 'seal' }) as Level['solids'][number])] });
        const { p, airSpins } = realPlayer(sim);
        const rest: { ok: boolean; at: Vec3 }[] = [];
        const high = new Map<string, string>();
        let tries = 0;
        let top = -Infinity;
        for (const g of gained) {
          const y = sim.physics.groundHeight(g.x, g.z, 56).y;
          p.respawn({ x: g.x, y: y + 0.05, z: g.z }, sim.context(emptyInput(), FIXED_DT));
          for (let k = 0; k < 180; k++) sim.step(emptyInput(), FIXED_DT);
          rest.push({ ok: p.body.grounded && Math.hypot(p.pos.x - g.x, p.pos.z - g.z) < 1, at: { ...p.pos } });
          for (let d = 0; d < 24; d++)
            for (const chain of CHAINS) {
              tries++;
              const yaw = (d * Math.PI) / 12;
              p.respawn({ x: g.x, y: y + 0.05, z: g.z }, sim.context(emptyInput(), FIXED_DT));
              for (let k = 0; k < chain[0] + 170; k++) {
                chainStep(sim, p, yaw, k, chain);
                top = Math.max(top, p.pos.y);
                if (p.body.grounded && p.pos.y > 57) {
                  const key = `${Math.round(p.pos.x / 3)},${Math.round(p.pos.z / 3)}`;
                  if (!high.has(key)) high.set(key, `(${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}) from (${g.x}, ${g.z})`);
                  break;
                }
              }
            }
        }
        return { rest, high, tries, top, spins: airSpins() };
      };
      const [a, b] = [probe(off), probe(on)];
      const fresh = [...b.high].filter(([k]) => ![0, 1, -1].some((dx) => [0, 1, -1].some((dz) => a.high.has(`${Number(k.split(',')[0]) + dx},${Number(k.split(',')[1]) + dz}`)))).map(([, v]) => v);
      const say = (r: typeof a) => `rests on ${r.rest.filter((q) => q.ok).length} of ${gained.length}, over 57 m at ${r.high.size} places, highest ${r.top.toFixed(1)}, ${r.spins} spins in the air`;
      console.log(`RONIN GAINED seed ${seed}: ${gained.length} places (${gained.slice(0, 3).map((g) => `(${g.x}, ${g.y.toFixed(1)}, ${g.z})`).join(' ')} …); without the ridge ${say(a)}; with it ${say(b)}; ${b.tries} tries each; new high places: ${fresh.join(' ') || 'none'}; does not rest: ${b.rest.map((q, i) => (q.ok ? '' : `(${gained[i].x}, ${gained[i].z}) → (${q.at.x.toFixed(1)}, ${q.at.y.toFixed(1)}, ${q.at.z.toFixed(1)})`)).filter(Boolean).join(' ') || 'none'}`);
      // (nine chains of ten ask for one; some are cut short by water or a wall)
      // #804/#861 shifted ground on the without-ridge comparison control (1,651/7,440; Movement confirmed identical with/without roll): control bar 1/5, with-ridge stays 1/4 (1,880).
      expect(a.spins, 'spins that really fired in the air (without ridge control)').toBeGreaterThan(a.tries / 5);
      expect(b.spins, 'spins that really fired in the air (with ridge)').toBeGreaterThan(b.tries / 4);
      expect(fresh, 'high places he gets to only with the ridge').toEqual([]);
      expect(b.rest.filter((q) => !q.ok).length, 'places he does not rest on, beside before').toBeLessThanOrEqual(a.rest.filter((q) => !q.ok).length);
    }, 1_200_000);
});

// HOW THE STONES ARE DRAWN (World Art's `crestRock`): never outside the solid; at the long sides the drawn rock ends under the solid's top.
// MEASURED on seeds 1 – 3, where neither the ground nor a neighbouring stone hides it: typically 1.4 m, one place in ten over 1.65 m,
// at most 2.25 m (2.37 m with the places inside a neighbour's box, which is what this row looks at).
// THE LIMIT, 2.5 m, IS FOR THIS RIDGE ONLY (the captain, 2026-12-22): nobody gets up here or comes to rest here, and the broken
// outline is the point; a full block read as a wall. Where a player can come close, the drawn rock follows its solid to within about 0.5 m
// at his height.
describe('the stones as drawn', () => {
  it('stay inside their solids; at the sides they end at most 2.5 m under the top (this ridge only)', () => {
    let worst = 0;
    let where = '';
    let raw = 0;
    for (const seed of ASKED.length ? ASKED : PINNED) {
      const lv = builtLevel(seed, true);
      const hf = new Heightfield(lv.terrain);
      const mine = new Set(RONIN_LEDGE_OF.get(lv)!.caps);
      for (const s of lv.solids.filter((q) => mine.has(q.id))) {
        const { min, max } = s.box;
        const [w, h, d] = [max.x - min.x, max.y - min.y, max.z - min.z];
        const [cx, cz] = [(min.x + max.x) / 2, (min.z + max.z) / 2];
        const g = crestRock(w, h, d, s.id);
        const at = g.getAttribute('position');
        const side: [Vec3[], Vec3[]] = [[], []];
        for (let i = 0; i < at.count; i++) {
          const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
          expect(Math.abs(x) <= w / 2 + 1e-4 && Math.abs(z) <= d / 2 + 1e-4 && y >= -1e-4 && y <= h + 1e-4, `stone #${s.id} stays inside`).toBe(true);
          // (rings of 7: 1 and 5 are the upper corners at the two long sides)
          if (i % 7 === 1) side[0].push({ x, y, z });
          if (i % 7 === 5) side[1].push({ x, y, z });
        }
        for (const line of side)
          for (let k = 1; k < line.length; k++)
            for (let f = 0; f <= 1; f += 0.125) {
              const q = { x: line[k - 1].x + (line[k].x - line[k - 1].x) * f, y: line[k - 1].y + (line[k].y - line[k - 1].y) * f, z: line[k - 1].z + (line[k].z - line[k - 1].z) * f };
              const seen = max.y - Math.max(min.y + q.y, hf.height(cx + q.x, cz + q.z));
              raw = Math.max(raw, h - q.y);
              if (seen > worst) (worst = seen), (where = `#${s.id} at (${(cx + q.x).toFixed(1)}, ${(cz + q.z).toFixed(1)}), seed ${seed}`);
            }
        g.dispose();
      }
    }
    console.log(`RONIN STONES DRAWN: at the sides at most ${worst.toFixed(2)} m under the solid's top over the ground (${where}); ${raw.toFixed(2)} m with what the ground hides`);
    expect(worst, where).toBeLessThanOrEqual(2.5);
  }, 600_000);
});
