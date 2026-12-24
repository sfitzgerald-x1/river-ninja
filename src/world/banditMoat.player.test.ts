// THE MOAT ROUND THE BANDIT KING's FORT, THE REAL PLAYER (`banditMoat.ts`), on the finished journey with the moat dug, no enemies, the King's seal shut.
// Seed 1; the long form seeds 1 to 3. The ground itself: `banditMoat.ground.test.ts`; the two stone blocks and their corners: `ascent/moatFronts.test.ts`.
//  P1 let fall anywhere in it he comes to rest and gets out by himself;
//  P2 pushed against its steep side he is not held;
//  P3 out of the trench in the south he walks at both ends;
//  P4 off the road he gets into it in every way, and out again;
//  P5 the culvert is shut;
//  P6 it opens no new way on to the fort's walls;
//  P7 nor on to the high ground in the north-west, which leads past the King;
//  P8 and P9 the resting place in the south, P10 the mouth into the river, P11 the old pool's edge in the north-east.
// Each row has a control beside it, which shows that its measure can see the fault it looks for. What really happened is counted, each kind by itself.
// The switch is on only while a level is built. THE WATER is a step of its own: where the level has none yet, the test lays still water in its copy.
import { afterAll, describe, expect, it } from 'vitest';
import { FIXED_DT, type InputState, type Level, MAX_WALK_SLOPE_DEG, type River, type Solid } from '../core/contract';
import { emptyInput } from '../core/input';
import { box3, type Box3, clamp, Rng } from '../core/math';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import { inp, type InputSpec } from '../mechanics/player/testkit';
import { buildJourney } from './ascent/journey';
import { MOAT_FRONTS } from './ascent/moatFronts';
import { BANDIT_MOAT, BANDIT_MOAT_ON, hasBanditMoat } from './banditMoat';
import { longForm } from './journey/mode';
import { CHAINS, chainStep, realPlayer } from './realTries.testkit';
import { SAKURA_MAZE_ON } from './journey/sakuraMaze';
import { SAKURA_GROUND_ON } from './sakuraGround';

// (THE SAKURA MAZE OFF here, with its ground: the moat is proven on the level without it. The two together are NOT proven: with the maze on, rows of the moat's ground and player tests are red
// (23 December). Before the moat is switched on it is built and tried with the maze, and this goes)
const mazeWas = [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on];
SAKURA_MAZE_ON.on = SAKURA_GROUND_ON.on = false;
afterAll(() => { [SAKURA_MAZE_ON.on, SAKURA_GROUND_ON.on] = mazeWas; });

const SEEDS = longForm() ? [1, 2, 3] : [1];
const T = 7_200_000;
const M = BANDIT_MOAT;
const BODY = 0.35;
const TALL = 1.7;
const SPRINT = 12.5;
const [C0, C1] = M.north.causeway;
/** the west block's sheer face, the east block's */
const [FRONT_W, FRONT_E] = [M.fronts[0][0], M.fronts[1][2]];
const MOST = 30;
type XZ = { x: number; z: number };
type XYZ = { x: number; y: number; z: number };

const say = (row: string, seed: number, text: string) => console.log(`MOAT ${row} seed ${seed}: ${text}`);
const show = (p: XYZ) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const deg = (yaw: number) => `${Math.round((yaw * 180) / Math.PI)}°`;
const toward = (from: XZ, to: XZ) => Math.atan2(to.x - from.x, to.z - from.z);
/** a, a + 1, … up to b */
const metres = (a: number, b: number) => Array.from({ length: Math.floor(b - a + 1e-9) + 1 }, (_, i) => a + i);
/** the faults of a row: all counted, the first 30 kept */
function faults() {
  const bad: string[] = [];
  return { bad, n: 0, add(line: string) { this.n++; if (bad.length < MOST) bad.push(line); } };
}
/** how often each thing happened */
function tally() {
  const n: Record<string, number> = {};
  return { n, add: (k: string, by = 1) => void (n[k] = (n[k] ?? 0) + by), of: (k: string) => n[k] ?? 0, text: () => Object.entries(n).map(([k, v]) => `${k} ${v}`).join(', ') || 'nothing' };
}

// ------------------------------------------------------------------------------------------------ the levels
interface Made { off: Level; on: Level; water: string }
/** still water round the whole ring, flat, no flow; `waterAt` leaves out whatever ground is higher */
function ringWater(): River[] {
  const still = (points: [number, number, number][]): River => ({ points: points.map(([x, z]) => ({ x, y: z })), widths: points.map(([, , w]) => w), surfaceY: points.map(() => M.water), flow: 0 });
  return [
    still([[C0, -115, 5], [-24, -115, 5], [-27, -115, 6.5], [-28, -116, 7.5], [-28, -119, 8], [-28, -161, 8], [-28, -164, 7.5], [-27, -165, 6.5], [-24, -165, 5], [24, -165, 5]]),
    still([[C1, -115, 5], [16, -115, 5]]),
  ];
}
function journey(seed: number, moat: boolean): Level {
  const was = BANDIT_MOAT_ON.on;
  BANDIT_MOAT_ON.on = moat;
  try {
    return buildJourney(seed);
  } finally {
    BANDIT_MOAT_ON.on = was;
  }
}
const cache = new Map<number, Made>();
function made(seed: number): Made {
  const had = cache.get(seed);
  if (had) return had;
  const [off, level] = [journey(seed, false), journey(seed, true)];
  if (hasBanditMoat(off.terrain) || !hasBanditMoat(level.terrain)) throw new Error(`seed ${seed}: the switch does not dig the moat, or digs it when it is off`);
  if (level.solids.filter((s) => s.tag === MOAT_FRONTS.tag).length !== 2) throw new Error(`seed ${seed}: the two stone fronts are not there`);
  const own = !!new PhysicsWorld(level).waterAt(-12, -116);
  const out: Made = { off, on: own ? level : { ...level, rivers: [...level.rivers, ...ringWater()] }, water: own ? "the level's own water" : "the test's own still water" };
  cache.set(seed, out);
  return out;
}
const fort1 = (level: Level) => level.forts.find((f) => f.id === 1)!;
const stones = (boxes: readonly Box3[], from: number, tag: string): Solid[] => boxes.map((box, i) => ({ id: from + i, box, material: 'stone', tag }));
const plus = (level: Level, ...boxes: Box3[]): Level => ({ ...level, solids: [...level.solids, ...stones(boxes, 99_900, 'test-stone')] });
/** a control's pit: four walls round a place, `half` from its middle, nothing to climb out by */
const pit = ({ x, z }: XZ, half: number): Box3[] => [
  box3(x - half - 0.5, 0, z - half - 0.5, x - half, 40, z + half + 0.5), box3(x + half, 0, z - half - 0.5, x + half + 0.5, 40, z + half + 0.5),
  box3(x - half, 0, z - half - 0.5, x + half, 40, z - half), box3(x - half, 0, z + half, x + half, 40, z + half + 0.5),
];

// ------------------------------------------------------------------------------------------------ the player
/** the road north of the fort: where he has stood before he is let fall */
const SAFE: XZ = { x: -20, z: -110 };
/** the real player in one simulation, with Phase, put down again for every try */
function walker(level: Level) {
  const sim = new Sim({ ...level, solids: [...level.solids], zones: [...level.zones], spawns: { ...level.spawns, enemies: [] } });
  const { p, airSpins } = realPlayer(sim);
  p.grantAbility('phase');
  const ph = sim.physics;
  // (the game's gate controller shuts the King's seal; there is none here, so it is put in)
  const seal = stones(fort1(level).seal ?? [], 97_000, 'seal');
  ph.setDynamicSolids(seal);
  /** since `clear`: put back or dead ('unstuck', 'water', 'hazard', 'died'); jumps off the ground, kicks off a wall; Phase steps really made */
  const ev = { back: '', jumps: 0, kicks: 0, steps: 0 };
  /** Phase presses the game refused, by its reason */
  const refused: Record<string, number> = { geometry: 0, state: 0, cooldown: 0 };
  sim.events.on('playerReturned', (e) => void (ev.back = e.reason));
  sim.events.on('playerDied', () => void (ev.back = 'died'));
  sim.events.on('jump', (e) => {
    if (e.id !== p.id) return;
    if (e.kind === 'ground') ev.jumps++;
    if (e.kind === 'wall') ev.kicks++;
  });
  // (a real step has a place it goes to; the vanish on the spot has none)
  sim.events.on('abilityUsed', (e) => { if (e.id === 'phase' && e.to) ev.steps++; });
  sim.events.on('abilityDenied', (e) => { if (e.ability === 'phase') refused[e.reason]++; });
  const w = {
    sim, p, ph, ev, refused, airSpins,
    clear(): void {
      Object.assign(ev, { back: '', jumps: 0, kicks: 0, steps: 0 });
    },
    step(spec: InputSpec = {}): void {
      sim.step(inp(spec), FIXED_DT);
    },
    idle(ticks: number): void {
      for (let i = 0; i < ticks; i++) sim.step(emptyInput(), FIXED_DT);
    },
    /** the highest ground or stone under his whole footprint, looking down from `from` */
    support(x: number, z: number, from: number): { y: number; solid: Solid | null } {
      let best: { y: number; solid: Solid | null } = { y: -Infinity, solid: null };
      for (const [dx, dz] of [[0, 0], [BODY, BODY], [-BODY, BODY], [BODY, -BODY], [-BODY, -BODY]]) {
        const g = ph.groundHeight(x + dx, z + dz, from);
        if (g.y > best.y) best = g;
      }
      return best;
    },
    fits: (x: number, y: number, z: number): boolean => ph.isFree(box3(x - BODY, y, z - BODY, x + BODY, y + TALL, z + BODY)),
    /** put down at a place; true if 12 ticks later he really stands there: on his feet, within 0.5 m, on no slide-off top */
    stand({ x, z }: XZ, from = 12): boolean {
      const g = w.support(x, z, from);
      if (g.solid?.slideTop || !w.fits(x, g.y + 0.02, z)) return false;
      const at = { x, y: g.y + 0.02, z };
      p.respawn({ ...at }, sim.context(emptyInput(), FIXED_DT));
      Object.assign(p.pos, at); // (exactly there: a respawn may set him down on what is under him)
      Object.assign(p.vel, { x: 0, y: 0, z: 0 });
      w.clear();
      w.idle(12);
      const ok = p.body.grounded && !p.body.groundSolid?.slideTop && !ev.back && Math.hypot(p.pos.x - at.x, p.pos.y - at.y, p.pos.z - at.z) <= 0.5;
      w.clear();
      return ok;
    },
    /** let fall from 1.2 m over the highest thing under his footprint, after he stood on the road; false: something is in the way there */
    drop({ x, z }: XZ): boolean {
      const y = w.support(x, z, 9).y + 1.2;
      if (!w.fits(x, y, z) || !w.stand(SAFE)) return false;
      // (in the air long enough that no jump off the ground is left to him)
      Object.assign(p.pos, { x, y: y + 12, z });
      w.idle(15);
      Object.assign(p.pos, { x, y, z });
      Object.assign(p.vel, { x: 0, y: 0, z: 0 });
      w.clear();
      return true;
    },
    /** nothing held until he has been on his feet, or swimming, for a quarter of a second */
    rest(ticks = 360): boolean {
      for (let i = 0, still = 0; i < ticks; i++) {
        w.step();
        if (ev.back) return false;
        still = p.body.grounded || p.body.mode === 'swim' ? still + 1 : 0;
        if (still >= 15) return true;
      }
      return false;
    },
    wet: (): boolean => {
      const r = ph.waterAt(p.pos.x, p.pos.z);
      return !!r && p.pos.y < r.surfaceY + 0.05;
    },
    /** on dry ground at y 5 or higher outside the ring, or on the causeway; in the south, where the ground beyond the bank lies at 4.5 to 5 and runs on, from
     *  4.4 on, past the bank's own row */
    out(): boolean {
      const q = p.pos;
      if (p.body.grounded && !w.wet() && q.z <= M.south.bank[0] - 0.6 && q.y >= M.south.bank[1] + 0.05) return true;
      if (!p.body.grounded || q.y < 5 - 0.02 || w.wet()) return false;
      if (q.x >= FRONT_W && q.x <= FRONT_E && q.z >= M.fronts[0][1]) return q.y >= M.floor - 0.1;
      return q.x <= -33 || q.z >= -113.6;
    },
    seal,
  };
  return w;
}
type Walker = ReturnType<typeof walker>;

// ------------------------------------------------------------------------------------------------ the ways out
/** a way out: its foot in the water, and a place on dry ground beyond the bank */
interface Way { name: string; foot: XZ; top: XZ }
/** those `BANDIT_MOAT` names, each at its point nearest to q */
function waysOut(q: XZ): Way[] {
  const { west, corner, out, south } = M;
  // (beside each block the bank is 1 m wide and more next to it: his footprint clear of the stone)
  const beside = BODY + 0.55;
  const bankZ = clamp(q.z, west.z0 + 0.5, west.z1), cornerZ = clamp(q.z, corner.z0, corner.z1 - 1);
  const outX = clamp(q.x, out.x[0], out.x[1]), southX = clamp(q.x, 11, 16); // (the hill's foot ends at x 10)
  const [bedX, bedN, bedS] = [west.bed[0], -115.7, (south.bed[0] + south.bed[1]) / 2 - 0.4];
  return [
    { name: 'the west bank', foot: { x: bedX, z: bankZ }, top: { x: -38, z: bankZ } },
    { name: 'the corner', foot: { x: bedX, z: cornerZ }, top: { x: -38, z: cornerZ } },
    { name: 'the way out to the road', foot: { x: outX, z: bedN }, top: { x: outX, z: -110 } },
    { name: 'beside the west block', foot: { x: FRONT_W - beside, z: bedN }, top: { x: FRONT_W - beside, z: -110 } },
    { name: 'beside the east block', foot: { x: FRONT_E + beside, z: bedN }, top: { x: FRONT_E + beside, z: -110 } },
    { name: 'the south bank', foot: { x: southX, z: bedS }, top: { x: southX, z: M.south.bank[0] - 4 } },
    // (the shore at the mouth runs back to z -176: the land behind it lies at 4.5)
    { name: "the mouth's bank", foot: { x: 19.5, z: -169 }, top: { x: 18.5, z: -175.5 } },
  ];
}
/** the ways out, the nearest first */
const nearWays = (q: XZ): Way[] => waysOut(q).sort((a, b) => Math.hypot(a.foot.x - q.x, a.foot.z - q.z) - Math.hypot(b.foot.x - q.x, b.foot.z - q.z));
/** ticks: 8 s, and 20 s in the south where the hill's rock stands behind the water */
const timeFor = (q: XZ) => (q.x >= M.west.bed[0] && q.x <= 6 && q.z < -161.5 ? 1200 : 480);
/** walking from point to point, no jump but the one asked for: 'out', 'no', or what the game did to him */
function walk(w: Walker, points: readonly XZ[], ticks: number, jump = false, done: () => boolean = w.out): string {
  const q = w.p.pos;
  let i = 0;
  let from = -1; // (the tick the one jump began)
  let last = toward(q, points[0]);
  for (let k = 0; k < ticks; k++) {
    if (i < points.length - 1 && Math.hypot(points[i].x - q.x, points[i].z - q.z) < 0.8) i++;
    const at = points[i];
    if (Math.hypot(at.x - q.x, at.z - q.z) > 0.3) last = toward(q, at);
    if (jump && from < 0 && w.p.body.grounded && (i === points.length - 1 || k > ticks / 2)) from = k;
    const held = from >= 0 && k - from < 20;
    w.step({ yaw: last, down: held ? ['forward', 'jump'] : ['forward'], pressed: from === k ? ['jump'] : [] });
    if (w.ev.back) return w.ev.back;
    if (done()) return 'out';
  }
  return 'no';
}
const HOW = { already: 'out already', held: 'by one direction held', foot: 'to the foot of the way and up it', next: 'up the next way but one or two' } as const;
/** He gets out by himself. `again` puts him there, the same way every time, and lets him come to rest ('' when he has). In this order, each told
 *  apart: one direction held, straight at the nearest way out; to the foot of that way and up it; the same at the second and the third nearest. ON FOOT: a
 *  place he only leaves with a jump is a fault (the captain, 2026-12-23), and told as one. `fault`: none of them */
function getOut(w: Walker, again: () => string): { how: string; fault: string } {
  let why = '';
  for (const [kind, nth] of [['held', 0], ['foot', 0], ['next', 1], ['next', 2], ['jump', 0]] as const) {
    const no = again();
    if (no) return { how: '', fault: no };
    if (w.out()) return { how: HOW.already, fault: '' };
    const at = { ...w.p.pos };
    const way = nearWays(at)[nth];
    w.clear();
    let got: string;
    if (kind === 'held') {
      // (the direction is taken once and never changed)
      const yaw = toward(at, way.top);
      got = 'no';
      for (let k = 0; k < timeFor(at) && got === 'no'; k++) {
        w.step({ yaw, down: ['forward'] });
        if (w.ev.back) got = w.ev.back;
        else if (w.out()) got = 'out';
      }
    } else {
      // (from the dry strip under the hill's rock back into the water first: straight at a way out from there he only pushes against the rock)
      const back = at.x <= 6 && at.z < M.south.bank[0] + 1 ? [{ x: at.x, z: M.south.bed[0] + 0.5 }] : [];
      got = walk(w, [...back, way.foot, way.top], nth ? 1200 : timeFor(at), kind === 'jump');
    }
    if (got === 'out') return kind === 'jump' ? { how: '', fault: `ONLY WITH A JUMP out from ${show(at)} by ${way.name}` } : { how: HOW[kind], fault: '' };
    // (put back by the game: never a success, whatever another try would do)
    if (got !== 'no') return { how: '', fault: `${got === 'unstuck' ? 'HELD' : `put back (${got})`} on the way from ${show(at)} to ${way.name}` };
    why = `not out from ${show(at)} by ${way.name}: he is at ${show(w.p.pos)}, ${w.p.body.mode}`;
  }
  return { how: '', fault: why };
}
/** what `again` says when he does not come to rest */
const restless = (w: Walker) => (w.ev.back ? `${w.ev.back === 'unstuck' ? 'HELD' : `put back (${w.ev.back})`} before he came to rest` : `not at rest after 6 s: ${show(w.p.pos)}, ${w.p.body.mode}`);

/** HELD (as in `moatFronts.test.ts`): some 2 s in which he never gets 0.75 m from where they began, off his feet for all of them or with at least four
 *  changes between on his feet and off them */
const HOLD = { ticks: 120, near: 0.75, changes: 4 };
type Track = { x: number; y: number; z: number; on: boolean }[];
const mark = (w: Walker, track: Track) => void track.push({ ...w.p.pos, on: w.p.body.grounded || w.p.body.mode === 'swim' });
function hold(track: Track): string {
  for (let i = 0; i + HOLD.ticks <= track.length; i++) {
    const a = track[i];
    let j = i, changes = 0, stood = false;
    for (; j < i + HOLD.ticks; j++) {
      const q = track[j];
      if (Math.hypot(q.x - a.x, q.y - a.y, q.z - a.z) > HOLD.near) break;
      if (q.on) stood = true;
      if (j > i && track[j - 1].on !== q.on) changes++;
    }
    if (j === i + HOLD.ticks && (!stood || changes >= HOLD.changes)) return `${stood ? `${changes} changes between on and off his feet` : 'off his feet'} at ${show(a)}`;
  }
  return '';
}

// ------------------------------------------------------------------------------------------------ P1
type SideName = 'west' | 'north' | 'south';
/** a 1 m grid over the ring: the steep side under the walls, the bed, the outer bank */
function ringPlaces(): { side: SideName; x: number; z: number }[] {
  const out: { side: SideName; x: number; z: number }[] = [];
  for (const x of metres(-35.5, 23.5)) for (const z of metres(M.south.bank[0] - 1.5, -112.5)) {
    if (x < -24) out.push({ side: 'west', x, z });
    else if (z > -118 && x < 16 && (x < FRONT_W || x > FRONT_E)) out.push({ side: 'north', x, z });
    else if (z < -162) out.push({ side: 'south', x, z });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ P2
interface Wall { side: SideName; yaw: number; at: XZ[]; steep: (q: XZ) => boolean }
const WALLS: readonly Wall[] = [
  { side: 'west', yaw: Math.PI / 2, at: metres(-163, -119).map((z) => ({ x: -26.6, z })), steep: (q) => q.x > -26 },
  { side: 'north', yaw: Math.PI, at: [...metres(-23.5, -8.5), ...metres(4.5, 15.5)].map((x) => ({ x, z: -115.4 })), steep: (q) => q.z < -116 },
  { side: 'south', yaw: 0, at: metres(-23.5, 17.5).map((x) => ({ x, z: -164.6 })), steep: (q) => q.z > -164 },
];

// ------------------------------------------------------------------------------------------------ tries with every chain of moves (P6, P7)
interface Try { from: XZ; aim: XZ; spread: number; chain: number; phase: boolean; at: number; steps: number }
/** Phase from starts with 9 m of free way ahead, and from nearer ones: tries, those with a real step, those the rock refused without one */
const phaseCount = () => ({ far: { tries: 0, stepped: 0 }, near: { tries: 0, stepped: 0 } });
interface Flown { placed: number; unplaced: number; jumped: number; kicked: number; back: number; phase: ReturnType<typeof phaseCount>; refused: Record<string, number>; spins: number }
/** Every try: he stands at its start, has his full sprint on the spot (more than he has from the water or a narrow bank: it can only help him), and
 *  jumps one tick later. `raise`: a pillar so high under the start. `see` looks at him after every tick and ends the try with true */
function fly(level: Level, tries: readonly Try[], raise: number, see: (w: Walker, t: Try, k: number) => boolean, enough: () => boolean = () => false): Flown {
  const w = walker(level);
  const { p, ph, ev } = w;
  const out: Flown = { placed: 0, unplaced: 0, jumped: 0, kicked: 0, back: 0, phase: phaseCount(), refused: w.refused, spins: 0 };
  let ask = false;
  const through = { step: (input: InputState, dt: number) => w.sim.step(ask ? { ...input, pressed: { ...input.pressed, ability3: true }, down: { ...input.down, ability3: true } } : input, dt) } as unknown as Sim;
  for (const t of tries) {
    if (enough()) break;
    let from = 12;
    if (raise) {
      ph.setDynamicSolids(w.seal);
      const y = w.support(t.from.x, t.from.z, 12).y;
      ph.setDynamicSolids([...w.seal, ...stones([box3(t.from.x - 0.5, y - 1, t.from.z - 0.5, t.from.x + 0.5, y + raise, t.from.z + 0.5)], 98_000, 'test-pillar')]);
      from = y + raise + 0.5;
    }
    if (!w.stand(t.from, from)) {
      out.unplaced++;
      continue;
    }
    out.placed++;
    const yaw = toward(p.pos, t.aim) + t.spread;
    const chest = { ...p.pos, y: p.pos.y + 1 };
    const kind = ph.raycast(chest, { x: chest.x + Math.sin(yaw) * 9, y: chest.y, z: chest.z + Math.cos(yaw) * 9 }) ? out.phase.near : out.phase.far;
    Object.assign(p.body.vel, { x: Math.sin(yaw) * SPRINT, y: 0, z: Math.cos(yaw) * SPRINT });
    const [, ...rest] = CHAINS[t.chain];
    for (let k = 0; k < 200; k++) {
      // (pressed anew every other tick until he has really stepped: one press is refused most of the time)
      ask = t.phase && k >= t.at && (k - t.at) % 2 === 0 && ev.steps < t.steps;
      chainStep(through, p, yaw, k, [1, ...rest]);
      if (ev.back) { out.back++; break; }
      if (see(w, t, k)) break;
      if (k > 60 && p.body.grounded) break;
    }
    ask = false;
    if (ev.jumps) out.jumped++;
    if (ev.kicks) out.kicked++;
    if (t.phase) {
      kind.tries++;
      if (ev.steps) kind.stepped++;
    }
  }
  out.spins = w.airSpins();
  return out;
}
const flown = (f: Flown) => `${f.placed} tries (${f.unplaced} without a stand), ${f.jumped} left the ground, ${f.kicked} with a kick off a wall, ${f.spins} spins in the air, ${f.back} put back; Phase with 9 m free ahead stepped in ${f.phase.far.stepped} of ${f.phase.far.tries}, nearer in ${f.phase.near.stepped} of ${f.phase.near.tries}, presses refused: ${Object.entries(f.refused).map(([k, n]) => `${k} ${n}`).join(', ')}`;

/** THE PLACES HE REACHES LAWFULLY: on foot from the road (1 m grid, no ground steeper than he walks, no step up steeper either), and he really stands there */
function lawfulPlaces(level: Level, area: { x0: number; z0: number; x1: number; z1: number }): XYZ[] {
  const w = walker(level);
  const t = w.ph.terrain;
  // (on the ground itself: a wall that stands on it is in the way)
  const walks = (x: number, z: number) => {
    const y = Math.max(...[[0, 0], [BODY, BODY], [-BODY, BODY], [BODY, -BODY], [-BODY, -BODY]].map(([dx, dz]) => t.height(x + dx, z + dz)));
    return t.slopeDeg(x, z) <= MAX_WALK_SLOPE_DEG && w.fits(x, y + 0.42, z);
  };
  const seen = new Map<string, XZ>();
  const key = (x: number, z: number) => `${x},${z}`;
  const start = { x: SAFE.x + 0.5, z: SAFE.z + 0.5 };
  if (!walks(start.x, start.z)) throw new Error('the road is no place to walk from');
  seen.set(key(start.x, start.z), start);
  for (const q of seen.values()) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const [x, z] = [q.x + dx, q.z + dz];
    if (x < -46 || x > 24 || z < -178 || z > -104 || seen.has(key(x, z)) || !walks(x, z)) continue;
    if (t.height(x, z) - t.height(q.x, q.z) > Math.tan((MAX_WALK_SLOPE_DEG * Math.PI) / 180)) continue;
    seen.set(key(x, z), { x, z });
  }
  const out: XYZ[] = [];
  for (const { x, z } of seen.values()) if (x >= area.x0 && x <= area.x1 && z >= area.z0 && z <= area.z1 && w.stand({ x, z })) out.push({ ...w.p.pos });
  return out;
}

// ------------------------------------------------------------------------------------------------ P6
/** tops up to 7.6 are the breach's rubble: the road itself */
const WALL_FROM = 7.7;
const SIDES: Record<SideName, { area: { x0: number; z0: number; x1: number; z1: number }; aim: (q: XZ, off: number) => XZ }> = {
  west: { area: { x0: -37.5, z0: -163.5, x1: -24.4, z1: -118.5 }, aim: (q, off) => ({ x: -23, z: clamp(q.z + off, -161.5, -118.5) }) },
  // (not through the breach, which is open: at the wall on the side of it he is on)
  north: { area: { x0: -23.5, z0: -117.5, x1: 15.5, z1: -110.5 }, aim: (q, off) => ({ x: q.x < (C0 + C1) / 2 ? clamp(q.x + off, -23.5, FRONT_W) : clamp(q.x + off, FRONT_E, 15.5), z: -119 }) },
  south: { area: { x0: -23.5, z0: M.south.rest.z, x1: 17.5, z1: -162.4 }, aim: (q, off) => ({ x: clamp(q.x + off, -23.5, 15.5), z: -161 }) },
};
type Hits = Map<number, { n: number; name: string; first: string }>;
/** the piece of the fort he stands on or hangs from */
function pieceOf(w: Walker, level: Level): { solid: Solid; hangs: boolean } | null {
  const b = fort1(level).bounds, { body } = w.p;
  const hangs = body.mode === 'ledgeHang';
  const solid = hangs ? (body as unknown as { ledge: { solid: Solid } | null }).ledge?.solid : body.grounded ? body.groundSolid : null;
  if (!solid || solid.slideTop || solid.tag === MOAT_FRONTS.tag || solid.tag === 'test-pillar' || solid.tag === 'trunk' || solid.box.max.y < WALL_FROM) return null;
  const { min, max } = solid.box;
  return min.x < b.max.x && max.x > b.min.x && min.z < b.max.z && max.z > b.min.z ? { solid, hangs } : null;
}
const told = (t: Try) => `from (${t.from.x.toFixed(2)}, ${t.from.z.toFixed(2)}) at (${t.aim.x.toFixed(1)}, ${t.aim.z.toFixed(1)}) ${t.spread >= 0 ? '+' : ''}${deg(t.spread)}, chain ${t.chain}${t.phase ? `, Phase from tick ${t.at}, up to ${t.steps} steps` : ''}`;
function wallTries(level: Level, tries: readonly Try[], raise = 0, enough?: (hits: Hits) => boolean): { hits: Hits; f: Flown } {
  const hits: Hits = new Map();
  const f = fly(level, tries, raise, (w, t, k) => {
    const got = pieceOf(w, level);
    if (!got) return false;
    const { solid: s, hangs } = got;
    const had = hits.get(s.id);
    if (had) had.n++;
    else hits.set(s.id, { n: 1, name: `${s.tag ?? s.material} ${s.id} (top ${s.box.max.y.toFixed(1)})`, first: `${told(t)}: ${hangs ? 'hanging' : 'on his feet'} at ${show(w.p.pos)} after ${k + 1} ticks` });
    // (a hang goes on: he pulls himself up, and what he comes to stand on counts too)
    return !hangs;
  }, enough && (() => enough(hits)));
  return { hits, f };
}

// ------------------------------------------------------------------------------------------------ P7
const HIGH = { x0: -100, z0: -126, x1: -46, z1: -84, y: 13 };
const onHigh = (q: XYZ) => q.x >= HIGH.x0 && q.x <= HIGH.x1 && q.z >= HIGH.z0 && q.z <= HIGH.z1 && q.y > HIGH.y;

describe("the moat round the Bandit King's fort: the real player", () => {
  for (const seed of SEEDS)
    describe(`seed ${seed}`, () => {
      afterAll(() => void cache.delete(seed));

      it('P1 let fall into it he gets out by himself', () => {
        const { on, water } = made(seed);
        const w = walker(on);
        const note = faults(), ends = tally(), hows = tally();
        const places = ringPlaces();
        for (const q of places) {
          if (!w.drop(q)) { ends.add('no room to fall'); continue; }
          ends.add(`${q.side} falls`);
          const again = () => (w.drop(q) && w.rest() ? '' : restless(w));
          const first = w.rest();
          if (first) ends.add(w.wet() ? `${q.side} at rest in the water` : w.out() ? 'at rest on dry ground outside' : 'at rest on the dry bank');
          const { how, fault } = getOut(w, again);
          if (fault) note.add(`seed ${seed}, let fall at (${q.x}, ${q.z}): ${fault}`);
          else hows.add(how);
        }
        // the control: the same in a pit with walls round it, where he must not get out
        const mid = { x: -28, z: -140 };
        const cw = walker(plus(on, ...pit(mid, 1.6)));
        let [tried, left] = [0, 0];
        for (const dx of [-0.8, 0.8]) for (const dz of [-0.8, 0.8]) {
          const q = { x: mid.x + dx, z: mid.z + dz };
          if (!cw.drop(q)) continue;
          tried++;
          if (!getOut(cw, () => (cw.drop(q) && cw.rest() ? '' : restless(cw))).fault) left++;
        }
        say('P1', seed, `${water}; ${places.length} places: ${ends.text()}; out: ${hows.text()}; ${note.n} not out; control, in a pit: ${left} of ${tried} out`);
        for (const [side, least] of [['west', 150], ['north', 50], ['south', 50]] as const) expect(ends.of(`${side} at rest in the water`), `${side}: at rest in the water`).toBeGreaterThanOrEqual(least);
        expect(hows.of(HOW.held), 'out by one direction held').toBeGreaterThan(0);
        expect(tried).toBe(4);
        expect(left).toBe(0);
        expect(note.bad).toEqual([]);
      }, T);

      it('P2 pushed against its steep side he is not held', () => {
        const { on, water } = made(seed);
        const w = walker(on);
        const note = faults(), did = tally(), hows = tally();
        const MOVES = ['walking', 'sprinting', 'jumping'] as const;
        const push = (v: Walker, at: XZ, yaw: number, move: (typeof MOVES)[number], steep: (q: XZ) => boolean): { stood: boolean; pressed: boolean; jumps: number } => {
          if (!v.stand(at)) return { stood: false, pressed: false, jumps: 0 };
          let pressed = false;
          for (let k = 0; k < 180 && !v.ev.back; k++) {
            const up = move === 'jumping' && k % 30 < 15;
            v.step({ yaw, down: ['forward', ...(move === 'sprinting' ? (['sprint'] as const) : []), ...(up ? (['jump'] as const) : [])], pressed: move === 'jumping' && k % 30 === 0 ? ['jump'] : [] });
            pressed ||= steep(v.p.pos);
          }
          return { stood: true, pressed, jumps: v.ev.jumps };
        };
        for (const { side, yaw, at, steep } of WALLS) for (const move of MOVES) for (const q of at) {
          let first = true;
          let stood = true;
          const again = () => {
            const got = push(w, q, yaw, move, steep);
            if (first) {
              first = false;
              stood = got.stood;
              did.add(got.stood ? `${side} ${move}: stood` : `${side}: no stand`);
              if (got.pressed) did.add(`${side} ${move}: on the steep side`);
              if (got.jumps) did.add(`${side}: really jumped`);
            }
            if (!got.stood) return 'he does not stand there';
            return !w.ev.back && w.rest() ? '' : restless(w);
          };
          const { how, fault } = getOut(w, again);
          if (!stood) continue;
          if (fault) note.add(`seed ${seed}, ${move} against the ${side} wall from (${q.x}, ${q.z}): ${fault}`);
          else hows.add(how);
        }
        const mid = { x: -26.6, z: -140 };
        const cw = walker(plus(on, ...pit({ x: -26.2, z: -140 }, 1.6)));
        let [tried, left] = [0, 0];
        for (const move of MOVES) {
          const again = () => (push(cw, mid, Math.PI / 2, move, () => false).stood && !cw.ev.back && cw.rest() ? '' : restless(cw));
          if (again()) continue;
          tried++;
          if (!getOut(cw, again).fault) left++;
        }
        say('P2', seed, `${water}; ${did.text()}; out: ${hows.text()}; ${note.n} held; control, in a pit: ${left} of ${tried} out`);
        expect(note.bad).toEqual([]);
        for (const { side } of WALLS) {
          for (const move of MOVES) {
            expect(did.of(`${side} ${move}: stood`), `${side} ${move}: stood`).toBeGreaterThanOrEqual(20);
          }
          // (walking he slides off it at once: only a jump sets him down on it)
          expect(did.of(`${side} jumping: on the steep side`), `${side} jumping: on the steep side`).toBeGreaterThanOrEqual(15);
          expect(did.of(`${side}: really jumped`), `${side}: really jumped`).toBeGreaterThanOrEqual(15);
        }
        expect(tried).toBe(MOVES.length);
        expect(left).toBe(0);
        expect(note.bad).toEqual([]);
      }, T);

      it('P3 out of the trench in the south at both ends', () => {
        const { on, water } = made(seed);
        const w = walker(on);
        const note = faults(), did = tally();
        const ENDS = [
          { name: 'west', points: [{ x: -27.5, z: -165 }, { x: -29.5, z: -161 }, { x: -38, z: -161 }], there: (q: XZ) => q.x <= -30 },
          { name: 'east', points: [{ x: 10.5, z: -165.4 }, { x: 10.5, z: M.south.bank[0] - 4 }], there: (q: XZ) => q.x >= 6 },
        ] as const;
        const SIDE = [{ name: "the wall's side", z: -163.9 }, { name: "the hill's side", z: M.south.bank[0] + 1.6 }] as const;
        const leave = (v: Walker, e: (typeof ENDS)[number]) => walk(v, e.points, 1200, false, () => v.out() && e.there(v.p.pos));
        /** a jump at the wall, down again on the steep bank, and at rest */
        const jump = (v: Walker, at: XZ): { stood: boolean; bank: boolean; jumped: boolean } => {
          if (!v.stand(at)) return { stood: false, bank: false, jumped: false };
          let bank = false;
          for (let k = 0; k < 90; k++) {
            v.step(k < 45 ? { yaw: 0, down: k < 20 ? ['forward', 'jump'] : ['forward'], pressed: k === 0 ? ['jump'] : [] } : {});
            const q = v.p.pos;
            if (k > 5 && q.z > -163.6 && q.y > M.water && q.y - v.support(q.x, q.z, q.y + 0.1).y < 0.1) bank = true;
          }
          return { stood: true, bank, jumped: v.ev.jumps > 0 };
        };
        for (const x of metres(-28, 6)) for (const e of ENDS) {
          for (const s of SIDE) {
            if (!w.stand({ x, z: s.z })) { did.add(`${s.name}: no stand`); continue; }
            did.add(`${s.name}: stood`);
            const got = leave(w, e);
            if (got === 'out') did.add(`out in the ${e.name}`);
            else note.add(`seed ${seed}, from (${x}, ${s.z}) to the ${e.name} end: ${got === 'unstuck' ? 'HELD' : got === 'no' ? 'not out' : `put back (${got})`} at ${show(w.p.pos)}`);
          }
          const j = jump(w, { x, z: -164.6 });
          if (!j.stood) { did.add('before a jump: no stand'); continue; }
          if (j.jumped) did.add('really jumped');
          if (j.bank) did.add('down on the steep bank');
          // (near the corner the jump may carry him round into the west arm: from there the far end is no way to ask for, the nearest one is)
          const { how, fault } = getOut(w, () => (jump(w, { x, z: -164.6 }).stood && !w.ev.back && w.rest() ? '' : restless(w)));
          if (fault) note.add(`seed ${seed}, after a jump at the wall from (${x}, -164.6): ${fault}`);
          else did.add(`after the jump ${how}`);
        }
        // the control: a wall across the trench at x -11. From the one side of it the other end is out of reach
        const cw = walker(plus(on, box3(-11.3, 0, -178, -10.7, 40, -162)));
        let [tried, past] = [0, 0];
        for (const [x, e] of [[-9, ENDS[0]], [0, ENDS[0]], [-13, ENDS[1]], [-22, ENDS[1]]] as const) {
          if (!cw.stand({ x, z: -165 })) continue;
          tried++;
          if (leave(cw, e) === 'out') past++;
        }
        say('P3', seed, `${water}; ${did.text()}; ${note.n} not out; control, a wall across: ${past} of ${tried} past it`);
        for (const s of SIDE) expect(did.of(`${s.name}: stood`), `${s.name}: stood`).toBeGreaterThanOrEqual(50);
        expect(did.of('really jumped')).toBeGreaterThanOrEqual(50);
        expect(did.of('down on the steep bank')).toBeGreaterThanOrEqual(20);
        expect(tried).toBe(4);
        expect(past).toBe(0);
        expect(note.bad).toEqual([]);
      }, T);

      it('P4 off the road into the water, and out again', () => {
        const { on, water } = made(seed);
        const w = walker(on);
        const note = faults(), did = tally(), hows = tally();
        const MOVES = { walking: 150, sprinting: 90, dodging: 150, sneaking: 300, jumping: 120 } as const;
        type Move = keyof typeof MOVES;
        /** from the road over its edge; he goes on for half a second after he got into the water */
        const go = (x: number, move: Move): { stood: boolean; wet: boolean; jumps: number; held: string } => {
          if (!w.stand({ x, z: -110 })) return { stood: false, wet: false, jumps: 0, held: '' };
          const track: Track = [];
          let [inWater, from] = [0, -1];
          for (let k = 0; k < MOVES[move] && inWater < 30 && !w.ev.back; k++) {
            if (move === 'jumping' && from < 0 && w.p.pos.z <= -111.2) from = k;
            const up = from >= 0 && k - from < 20;
            w.step({
              yaw: Math.PI,
              down: ['forward', ...(move === 'sprinting' ? (['sprint'] as const) : []), ...(move === 'sneaking' ? (['sneak'] as const) : []), ...(up ? (['jump'] as const) : [])],
              pressed: from === k ? ['jump'] : move === 'dodging' && k % 45 === 6 ? ['dodge'] : [],
            });
            if (w.wet()) inWater++;
            mark(w, track);
          }
          return { stood: true, wet: inWater > 0, jumps: w.ev.jumps, held: w.ev.back === 'unstuck' ? `rescued at ${show(track[track.length - 1])}` : hold(track) };
        };
        // (every metre, but not on the causeway and its two blocks, where no water is)
        const xs = metres(-30, 14).filter((x) => x < FRONT_W - BODY || x > FRONT_E + BODY);
        for (const move of Object.keys(MOVES) as Move[]) for (const x of xs) {
          let first = true;
          let [stood, held] = [true, ''];
          const again = () => {
            const got = go(x, move);
            if (first) {
              first = false;
              [stood, held] = [got.stood, got.held];
              did.add(got.stood ? `${move}: stood` : `${move}: no stand`);
              if (got.stood) did.add(got.wet ? `${move}: into the water` : `${move}: not into it`);
              if (move === 'jumping' && got.jumps) did.add('jumping: really jumped');
            }
            if (!got.stood) return 'he does not stand there';
            return !w.ev.back && w.rest() ? '' : restless(w);
          };
          const { how, fault } = getOut(w, again);
          if (!stood) continue;
          if (held) note.add(`seed ${seed}, ${move} off the road at x ${x}: HELD at the edge, ${held}`);
          if (fault) note.add(`seed ${seed}, ${move} off the road at x ${x}: ${fault}`);
          else hows.add(how);
        }
        // the control: a slot on the road, 0.8 m square, shut on four sides, its floor no footing: there he is held
        const at = { x: -14, z: -110 };
        const slot = plus(on, ...pit(at, 0.4));
        slot.solids.push({ id: 99_950, box: box3(at.x - 0.4, 5, at.z - 0.4, at.x + 0.4, 6.4, at.z + 0.4), material: 'stone', tag: 'test-stone', slideTop: true });
        const cw = walker(slot);
        let caught = 0;
        const yaws = metres(0, 7).map((i) => (i * Math.PI) / 4);
        for (const yaw of yaws) {
          const from = { x: at.x, y: 7.6, z: at.z };
          cw.p.respawn({ ...from }, cw.sim.context(emptyInput(), FIXED_DT));
          Object.assign(cw.p.pos, from);
          cw.clear();
          const track: Track = [];
          for (let k = 0; k < 360 && !cw.ev.back; k++) cw.step({ yaw, down: ['forward'] }), mark(cw, track);
          if (cw.ev.back === 'unstuck' || hold(track)) caught++;
        }
        say('P4', seed, `${water}; ${did.text()}; afterwards: ${hows.text()}; ${note.n} held; control, in a slot: ${caught} of ${yaws.length} held`);
        for (const move of Object.keys(MOVES) as Move[]) {
          expect(did.of(`${move}: stood`), `${move}: stood`).toBeGreaterThanOrEqual(25);
          // (on foot the game may stop him at the edge of ground he cannot walk on; over the edge of the way out and beside the blocks he walks)
          // (the jumper mostly clears the three metres of water: his own minimum)
          expect(did.of(`${move}: into the water`), `${move}: into the water`).toBeGreaterThanOrEqual(move === 'jumping' ? 3 : 15);
        }
        expect(did.of('jumping: really jumped')).toBeGreaterThanOrEqual(25);
        expect(caught).toBe(yaws.length);
        expect(note.bad).toEqual([]);
      }, T);

      it('P5 the culvert is shut', () => {
        const { on, water } = made(seed);
        const MOVES = { wading: 300, sneaking: 540, jumping: 300, dodging: 300, 'with Phase': 300 } as const;
        type Move = keyof typeof MOVES;
        const FRONTS = [{ name: 'west', x: FRONT_W, s: -1 }, { name: 'east', x: FRONT_E, s: 1 }] as const;
        interface Go { stood: boolean; end: 'top' | 'through' | 'inside' | 'there' | 'back'; at: XYZ; touched: boolean; jumps: number; dodged: boolean; steps: number; free: boolean }
        const go = (w: Walker, f: (typeof FRONTS)[number], from: XZ, yaw: number, move: Move, wait: number, dug = false): Go => {
          const { p, ev } = w;
          const out: Go = { stood: w.stand(from) && w.wet(), end: 'there', at: { ...p.pos }, touched: false, jumps: 0, dodged: false, steps: 0, free: false };
          if (!out.stood) return out;
          const chest = { ...p.pos, y: p.pos.y + 1 };
          out.free = !w.ph.raycast(chest, { x: chest.x + Math.sin(yaw) * 9, y: chest.y, z: chest.z + Math.cos(yaw) * 9 });
          for (let k = 0; k < MOVES[move]; k++) {
            const press = move === 'jumping' && k % 40 === 0 ? (['jump'] as const) : move === 'dodging' && k % 45 === 0 ? (['dodge'] as const) : move === 'with Phase' && k >= wait && (k - wait) % 2 === 0 ? (['ability3'] as const) : [];
            w.step({ yaw, down: ['forward', ...(move === 'sneaking' ? (['sneak'] as const) : []), ...(move === 'jumping' && k % 40 < 20 ? (['jump'] as const) : [])], pressed: [...press] });
            const q = p.pos;
            out.at = { ...q };
            if (p.body.mode === 'dodge' || p.body.mode === 'airDash') out.dodged = true;
            if (Math.abs(q.x - f.x) < BODY + 0.1 && q.z > M.fronts[0][1] && q.z < M.fronts[0][3] + BODY) out.touched = true;
            if (ev.back) out.end = 'back';
            // (on the other side of the causeway without having been on top of it; or in the middle of the stone)
            else if (f.s < 0 ? q.x > FRONT_E : q.x < FRONT_W) out.end = 'through';
            else if (!dug && q.x > FRONT_W + 0.5 && q.x < FRONT_E - 0.5 && q.z > M.fronts[0][1] && q.z < M.fronts[0][3] && q.y < M.floor - 0.5) out.end = 'inside';
            else if (q.y >= M.floor - 0.1 && q.x > FRONT_W - 1 && q.x < FRONT_E + 1) out.end = 'top';
            if (out.end !== 'there') break;
          }
          return Object.assign(out, { jumps: ev.jumps, steps: ev.steps });
        };
        const TRIES: { f: (typeof FRONTS)[number]; from: XZ; yaw: number; move: Move; wait: number }[] = [];
        for (const f of FRONTS) for (const off of [BODY + 0.1, 3, 10.2]) for (const z of [-116, -115.7, -115.4]) for (const slant of [-30, -15, 0, 15, 30])
          for (const move of Object.keys(MOVES) as Move[]) for (const wait of move === 'with Phase' ? [0, 10, 25] : [0])
            TRIES.push({ f, from: { x: f.x + f.s * off, z }, yaw: (-f.s * Math.PI) / 2 + (slant * Math.PI) / 180, move, wait });
        const w = walker(on);
        const note = faults(), did = tally(), hows = tally();
        const phase = phaseCount();
        for (const { f, from, yaw, move, wait } of TRIES) {
          const what = `seed ${seed}, ${move} at the ${f.name} front from (${from.x.toFixed(2)}, ${from.z}), ${deg(yaw)}${move === 'with Phase' ? `, from tick ${wait}` : ''}`;
          const got = go(w, f, from, yaw, move, wait);
          const k = `${f.name} ${move}`;
          if (!got.stood) { did.add(`${k}: no stand in the water`); continue; }
          did.add(`${k}: stood`);
          if (got.touched) did.add(`${k}: at the front`);
          if (move === 'jumping' && got.jumps) did.add('really jumped');
          if (move === 'dodging' && got.dodged) did.add('really dodged');
          if (move === 'with Phase') {
            const kind = got.free ? phase.far : phase.near;
            kind.tries++;
            if (got.steps) kind.stepped++;
          }
          if (got.end === 'through' || got.end === 'inside') { note.add(`${what}: ${got.end === 'through' ? 'he comes out on the other side' : 'he is inside the stone'} at ${show(got.at)}`); continue; }
          if (got.end === 'back') { note.add(`${what}: ${w.ev.back === 'unstuck' ? 'HELD' : `put back (${w.ev.back})`} near ${show(got.at)}`); continue; }
          if (got.end === 'top') { did.add('up on the road beside it'); continue; }
          const { how, fault } = getOut(w, () => { go(w, f, from, yaw, move, wait); return !w.ev.back && w.rest() ? '' : restless(w); });
          if (fault) note.add(`${what}: ${fault}`);
          else hows.add(how);
        }
        // the control: no fronts, and the causeway dug down to the bed. The same tries, wading: there he comes out on the other side
        const t = on.terrain;
        const heights = Array.from(t.heights);
        for (let x = FRONT_W; x <= FRONT_E; x += t.cellSize) for (const z of M.north.bed) heights[Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize)] = M.bed;
        const open: Level = { ...on, terrain: { ...t, heights }, solids: on.solids.filter(({ box: b }) => !(b.max.x > FRONT_W && b.min.x < FRONT_E && b.max.z > -117.9 && b.min.z < -112.1 && b.min.y < M.floor)) };
        const cw = walker(open);
        let [tried, through] = [0, 0];
        for (const q of TRIES) if (q.move === 'wading') {
          const got = go(cw, q.f, q.from, q.yaw, q.move, q.wait, true);
          if (!got.stood) continue;
          tried++;
          if (got.end === 'through') through++;
        }
        say('P5', seed, `${water}; ${did.text()}; Phase with 9 m free ahead stepped in ${phase.far.stepped} of ${phase.far.tries}, nearer in ${phase.near.stepped} of ${phase.near.tries}, presses refused: ${Object.entries(w.refused).map(([k, n]) => `${k} ${n}`).join(', ')}; afterwards out: ${hows.text()}; ${note.n} faults; control, the causeway dug through: ${through} of ${tried} come out on the other side`);
        for (const f of FRONTS) for (const move of Object.keys(MOVES)) {
          expect(did.of(`${f.name} ${move}: stood`), `${f.name} ${move}: stood`).toBeGreaterThanOrEqual(20);
          expect(did.of(`${f.name} ${move}: at the front`), `${f.name} ${move}: at the front`).toBeGreaterThanOrEqual(10);
        }
        expect(did.of('really jumped')).toBeGreaterThanOrEqual(40);
        expect(did.of('really dodged')).toBeGreaterThanOrEqual(40);
        expect(phase.far.tries, 'Phase with 9 m free ahead').toBeGreaterThanOrEqual(6);
        expect(phase.far.stepped * 3, 'Phase with 9 m free ahead really stepped').toBeGreaterThanOrEqual(phase.far.tries);
        expect(through).toBeGreaterThan(0);
        expect(note.bad).toEqual([]);
      }, T);

      it("P6 no new way on to the fort's walls", () => {
        const { off, on, water } = made(seed);
        const TRIES = 4000;
        const note = faults();
        const thin: string[] = [];
        const need = (ok: boolean, what: string) => { if (!ok) thin.push(what); };
        (Object.keys(SIDES) as SideName[]).forEach((side, i) => {
          const { area, aim } = SIDES[side];
          const starts = lawfulPlaces(on, area).filter((q) => q.x < FRONT_W - BODY || q.x > FRONT_E + BODY || side !== 'north');
          if (!starts.length) return void need(false, `${side}: no take-off at all`);
          const best = [...starts].sort((a, b) => b.y - a.y).slice(0, 3).map(show).join(', ');
          const rng = new Rng(9000 + seed * 10 + i);
          const tries = Array.from({ length: TRIES }, (_, n): Try => {
            // (every take-off in turn, once without and once with Phase)
            const phase = n % 2 === 1;
            const from = starts[Math.floor(n / 2) % starts.length];
            // (half of Phase's tries run along the wall as well: straight at it there are no 9 m of free way in the north and the south)
            const along = phase && n % 4 === 1 ? rng.range(9, 14) * (rng.chance(0.5) ? 1 : -1) : rng.range(-6, 6);
            return { from, aim: aim(from, along), spread: (rng.range(-14, 14) * Math.PI) / 180, chain: rng.int(0, CHAINS.length - 1), phase, at: rng.int(4, 60), steps: n % 8 < 4 ? 1 : 2 };
          });
          const now = wallTries(on, tries);
          const was = wallTries(off, tries);
          const extra: string[] = [];
          for (const [id, hit] of now.hits) {
            if (was.hits.has(id)) continue;
            // (by chance none of the same tries may have got there: 1,500 more without the moat, all of them at this piece from the take-offs nearest to it)
            const { min, max } = off.solids.find((s) => s.id === id)?.box ?? on.solids.find((s) => s.id === id)!.box;
            const mid = { x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 };
            const gap = (q: XZ) => Math.hypot(Math.max(min.x - q.x, 0, q.x - max.x), Math.max(min.z - q.z, 0, q.z - max.z));
            const near = [...starts].sort((a, b) => gap(a) - gap(b)).slice(0, 80);
            const more = Array.from({ length: 1500 }, (_, n): Try => {
              const from = near[n % near.length];
              const at = { x: clamp(from.x, min.x, max.x) * 0.7 + mid.x * 0.3, z: clamp(from.z, min.z, max.z) * 0.7 + mid.z * 0.3 };
              return { from, aim: at, spread: (rng.range(-14, 14) * Math.PI) / 180, chain: rng.int(0, CHAINS.length - 1), phase: n % 2 === 1, at: rng.int(4, 60), steps: n % 8 < 4 ? 1 : 2 };
            });
            const again = wallTries(off, more, 0, (hits) => hits.has(id));
            if (again.hits.has(id)) extra.push(hit.name);
            else note.add(`seed ${seed}, ${side}: only with the moat he gets on to ${hit.name}, ${hit.n} times, first ${hit.first}`);
          }
          // the control: the same take-offs 4 m higher must reach a wall's top
          const top = (hits: Hits) => [...hits.values()].filter((h) => /^(fort-wall|fort-tower|fort-parapet|merlons) /.test(h.name));
          const control = wallTries(on, tries.filter((t) => !t.phase).slice(0, 600), 4, (hits) => top(hits).length > 0);
          const names = (hits: Hits) => [...hits.values()].map((h) => `${h.name} ${h.n}×`).join(', ') || 'none';
          say('P6', seed, `${side}; ${water}; ${starts.length} take-offs, the highest ${best}; with the moat ${flown(now.f)}; he gets on to: ${names(now.hits)}; without it ${flown(was.f)}; he gets on to: ${names(was.hits)}; also without it, in the second look: ${extra.join(', ') || 'none'}; control, 4 m higher: ${top(control.hits).map((h) => h.name).join(', ') || 'none'} after ${control.f.placed} tries`);
          need(starts.length >= 40, `${side}: only ${starts.length} take-offs`);
          need(now.f.placed >= TRIES * 0.9, `${side}, with the moat: only ${now.f.placed} tries stood`);
          need(was.f.placed >= TRIES * 0.25, `${side}, without it: only ${was.f.placed} tries stood`);
          for (const [name, f] of [['with the moat', now.f], ['without it', was.f]] as const) {
            need(f.jumped >= f.placed / 2, `${side}, ${name}: only ${f.jumped} tries left the ground`);
            need(f.kicked > 0, `${side}, ${name}: no kick off a wall`);
          }
          need(now.f.phase.far.tries >= 50, `${side}: only ${now.f.phase.far.tries} tries of Phase with 9 m free ahead`);
          need(now.f.phase.far.stepped * 3 >= now.f.phase.far.tries, `${side}: Phase stepped in only ${now.f.phase.far.stepped} of ${now.f.phase.far.tries} with 9 m free ahead`);
          need(top(control.hits).length > 0, `${side}: the control reaches no wall's top`);
        });
        expect(thin).toEqual([]);
        expect(note.bad).toEqual([]);
      }, T);

      it('P7 nobody gets on to the high ground in the north-west', () => {
        const { on, water } = made(seed);
        const TRIES = 3000;
        const ph = new PhysicsWorld(on);
        const terrain = ph.terrain;
        const high: XYZ[] = [];
        for (const x of metres(HIGH.x0, HIGH.x1)) for (const z of metres(HIGH.z0, HIGH.z1)) {
          const y = terrain.height(x, z);
          if (y > HIGH.y) high.push({ x, y, z });
        }
        expect(high.length, 'high ground').toBeGreaterThan(100);
        // (from the water and the outer bank in the west and at the corner, never from the road or from up there itself)
        const places = lawfulPlaces(on, { x0: -40.5, z0: -150.5, x1: -24.4, z1: -113 }).filter((q) => q.y <= 9);
        const far = (q: XYZ, h: XYZ) => Math.hypot(h.x - q.x, h.z - q.z) + 1.5 * Math.max(0, h.y - q.y);
        const all = places
          .map((at) => {
            const near = high.map((h) => ({ h, d: far(at, h) })).sort((a, b) => a.d - b.d).slice(0, 12);
            return { at, aims: near.map((q) => q.h), d: near[0].d };
          })
          .sort((a, b) => a.d - b.d);
        const starts = all.slice(0, 60);
        // (for Phase: the best of those with 9 m of free way toward one of their aims)
        const free = (q: XYZ, h: XYZ) => {
          const yaw = toward(q, h);
          return !ph.raycast({ ...q, y: q.y + 1 }, { x: q.x + Math.sin(yaw) * 9, y: q.y + 1, z: q.z + Math.cos(yaw) * 9 });
        };
        const room = all.map((s) => ({ ...s, aims: s.aims.filter((h) => free(s.at, h)) })).filter((s) => s.aims.length).slice(0, 60);
        expect(starts.length, 'take-offs').toBeGreaterThanOrEqual(20);
        const rng = new Rng(9500 + seed);
        const list = (phase: boolean) => Array.from({ length: TRIES }, (_, n): Try => {
          const pool = phase && n % 4 !== 1 && room.length ? room : starts;
          const { at, aims } = pool[n % pool.length];
          return { from: at, aim: rng.pick(aims), spread: (rng.range(-14, 14) * Math.PI) / 180, chain: rng.int(0, CHAINS.length - 1), phase, at: rng.int(4, 60), steps: n % 4 === 0 ? 1 : 2 };
        });
        const note = faults();
        const look = (tries: readonly Try[], raise: number, found: (line: string) => void, enough?: () => boolean) => {
          let top = -Infinity;
          const f = fly(on, tries, raise, (w, t, k) => {
            const q = w.p.pos, { body } = w.p;
            if (q.x <= HIGH.x1 && q.z >= HIGH.z0 && q.z <= HIGH.z1) top = Math.max(top, q.y);
            const hangs = body.mode === 'ledgeHang';
            if (!onHigh(q) || !(body.grounded || hangs)) return false;
            found(`${told(t)}: ${hangs ? 'hanging' : 'on his feet'} at ${show(q)} after ${k + 1} ticks${body.groundSolid?.slideTop ? ' (on a slide-off top)' : ''}`);
            return true;
          }, enough);
          return { f, top };
        };
        const lines: string[] = [];
        const thin: string[] = [];
        const plain = list(false);
        for (const [name, tries] of [['without Phase', plain], ['with Phase', list(true)]] as const) {
          const before = note.n;
          const { f, top } = look(tries, 0, (line) => note.add(`seed ${seed}, ${name}: ${line}`));
          lines.push(`${name} ${flown(f)}; west of x ${HIGH.x1} up to ${top === -Infinity ? 'never there' : top.toFixed(1)}; ${note.n - before} got up`);
          if (f.placed < TRIES * 0.9) thin.push(`${name}: only ${f.placed} tries stood`);
          if (f.jumped < f.placed / 2) thin.push(`${name}: only ${f.jumped} tries left the ground`);
          if (name === 'with Phase' && (f.phase.far.tries < 50 || f.phase.far.stepped * 3 < f.phase.far.tries)) thin.push(`Phase stepped in only ${f.phase.far.stepped} of ${f.phase.far.tries} tries with 9 m free ahead`);
        }
        // the control: the same take-offs 8 m higher
        const up: string[] = [];
        const control = look(plain, 8, (line) => up.push(line), () => up.length > 0);
        say('P7', seed, `${water}; ${places.length} take-offs, the ${starts.length} best taken (${room.length} with 9 m of free way for Phase), first ${starts.slice(0, 5).map((s) => show(s.at)).join(', ')}; ${lines.join('; ')}; control, 8 m higher: ${up[0] ?? 'nobody gets up'} (${control.f.placed} tries)`);
        expect(thin).toEqual([]);
        expect(up.length).toBeGreaterThan(0);
        expect(note.bad).toEqual([]);
      }, T);

      it('P10 at the mouth into the river: in and out on foot, held nowhere', () => {
        const { on, water } = made(seed);
        const w = walker(on);
        const note = faults(), did = tally(), hows = tally();
        // let fall everywhere there, the gravel, the bay and the river's near half
        for (const x of metres(14.5, 27.5)) for (const z of metres(-176.5, -160.5)) {
          if (z <= -168.5 && x > 23.5) continue;
          if (!w.drop({ x, z })) { did.add('no room to fall'); continue; }
          did.add('falls');
          if (w.rest()) did.add(w.wet() ? 'at rest in the water' : 'at rest on dry ground');
          const { how, fault } = getOut(w, () => (w.drop({ x, z }) && w.rest() ? '' : restless(w)));
          if (fault) note.add(`seed ${seed}, let fall at (${x}, ${z}): ${fault}`);
          else hows.add(how);
        }
        // off the bank into the moat's own water and back up the same way, walking, sneaking and sprinting, all along the shore
        for (const [name, keys] of [['walking', ['forward']], ['sneaking', ['forward', 'sneak']], ['sprinting', ['forward', 'sprint']]] as const)
          for (const x of metres(18, 23)) {
            const bank = { x, z: -177.5 }, wet = { x: Math.min(x, 20), z: -165.5 };
            if (!w.stand(bank)) { did.add(`${name}: no stand`); continue; }
            did.add(`${name}: stood`);
            const track: Track = [];
            const go = (to: XZ, done: () => boolean, ticks: number) => {
              for (let k = 0; k < ticks && !done() && !w.ev.back; k++) { w.step({ yaw: toward(w.p.pos, to), down: [...keys] }); mark(w, track); }
              return done() && !w.ev.back;
            };
            const near = (to: XZ) => Math.hypot(w.p.pos.x - to.x, w.p.pos.z - to.z) < 0.8;
            if (!go(wet, () => near(wet) && w.wet(), 900)) { note.add(`seed ${seed}, ${name} from (${x}, ${bank.z}): not into the water, he is at ${show(w.p.pos)}${w.ev.back ? `, ${w.ev.back}` : ''}`); continue; }
            did.add(`${name}: into the water`);
            if (!go({ x: 18.5, z: -175.5 }, w.out, 900)) note.add(`seed ${seed}, ${name} from (${x}, ${bank.z}): not out again, he is at ${show(w.p.pos)}${w.ev.back ? `, ${w.ev.back}` : ''}`);
            else did.add(`${name}: out again`);
            const held = hold(track);
            if (held) note.add(`seed ${seed}, ${name} from (${x}, ${bank.z}): held, ${held}`);
          }
        say('P10', seed, `${water}; ${did.text()}; out: ${hows.text()}; ${note.n} faults`);
        expect(did.of('falls')).toBeGreaterThan(150);
        expect(did.of('at rest in the water')).toBeGreaterThan(60);
        for (const name of ['walking', 'sneaking', 'sprinting']) expect(did.of(`${name}: into the water`), `${name}: into the water`).toBeGreaterThanOrEqual(5);
        expect(note.bad).toEqual([]);
      }, T);

      it('P9 out of the two corners beside the resting place on foot, toward the water and toward its middle', () => {
        const { on, water } = made(seed);
        const { rest, bank } = M.south;
        const w = walker(on);
        const note = faults(), did = tally();
        const [x0, x1] = [rest.x[0], rest.x[rest.x.length - 1]];
        const mid = (x0 + x1) / 2;
        let slowest = 0;
        for (const x of [x0 - 1, x0 - 0.75, x0 - 0.5, x0 - 0.25, x1 + 0.25, x1 + 0.5, x1 + 0.75, x1 + 1]) for (const z of [bank[0] - 0.25, bank[0] - 0.5, bank[0] - 0.75, bank[0] - 1])
          for (const [name, to] of [['the water', { x, z: bank[0] + 3 }], ['its middle', { x: mid, z: bank[0] - 0.8 }]] as const) {
            if (!w.drop({ x, z })) { did.add('no room to fall'); continue; }
            if (!w.rest()) { note.add(`seed ${seed}, let fall at (${x}, ${z}): ${restless(w)}`); continue; }
            did.add('came to rest');
            const from = { ...w.p.pos };
            const near = Math.hypot(to.x - from.x, to.z - from.z) < 1.2;
            let k = 0;
            // (a metre from where he stood, or there)
            const away = () => Math.hypot(w.p.pos.x - from.x, w.p.pos.z - from.z) >= 1 || (near && Math.hypot(w.p.pos.x - to.x, w.p.pos.z - to.z) < 0.4);
            for (; k < 120 && !away() && !w.ev.back; k++) w.step({ yaw: toward(from, to), down: ['forward'] });
            slowest = Math.max(slowest, k);
            if (away() && !w.ev.back) did.add(`away toward ${name}`);
            else note.add(`seed ${seed}, from ${show(from)} toward ${name}: after ${k} ticks he is at ${show(w.p.pos)}, ${w.p.body.mode}${w.ev.back ? `, ${w.ev.back}` : ''}`);
          }
        say('P9', seed, `${water}; ${did.text()}; the slowest metre ${(slowest * FIXED_DT).toFixed(2)} s; ${note.n} faults`);
        expect(did.of('came to rest')).toBeGreaterThanOrEqual(40);
        expect(note.bad).toEqual([]);
      }, T);

      it('P8 the resting place in the south: on to it on foot, and nowhere on from it', () => {
        const { on, water } = made(seed);
        const { rest, bank } = M.south;
        const TRIES = 2000;
        const note = faults(), did = tally();
        const w = walker(on);
        const [x0, x1] = [rest.x[0], rest.x[rest.x.length - 1]];
        const spots: XYZ[] = [];
        for (const x of metres(x0, x1)) {
          if (!w.stand({ x, z: bank[0] + 3 })) { did.add('no stand in the water'); continue; }
          did.add('stood in the water');
          const there = () => w.p.body.grounded && !w.wet() && w.p.pos.z <= bank[0] - 0.8 && w.p.pos.y >= rest.y - 0.15;
          if (walk(w, [{ x, z: rest.z + 0.8 }], 480, false, there) !== 'out') { note.add(`seed ${seed}: not on to it from (${x}, ${bank[0] + 3}): he is at ${show(w.p.pos)}`); continue; }
          did.add('walked on to it');
          spots.push({ ...w.p.pos });
        }
        // from it, at the rock behind it and on both sides, all along the arm, and from the bank beside it
        const terrain = new PhysicsWorld(on).terrain;
        const aims = metres(M.south.x0, 5).flatMap((x) => [rest.z - 1, rest.z - 3].map((z) => ({ x, y: terrain.height(x, z), z })));
        const rng = new Rng(9800 + seed);
        const list = (n: number) => Array.from({ length: n }, (_, k): Try => {
          const from = spots[k % spots.length];
          const near = aims.filter((q) => Math.hypot(q.x - from.x, q.z - from.z) < 14);
          return { from, aim: rng.pick(near), spread: (rng.range(-14, 14) * Math.PI) / 180, chain: rng.int(0, CHAINS.length - 1), phase: k % 2 === 1, at: rng.int(4, 60), steps: k % 4 === 1 ? 1 : 2 };
        });
        const look = (tries: readonly Try[], raise: number, found: (line: string) => void, enough?: () => boolean) => {
          let top = -Infinity;
          const f = fly(on, tries, raise, (v, t, k) => {
            const q = v.p.pos, hangs = v.p.body.mode === 'ledgeHang';
            if (q.z < bank[0] + 1) top = Math.max(top, q.y);
            if (!(v.p.body.grounded || hangs) || q.z > bank[0] || q.y < bank[1] + 3) return false;
            found(`${told(t)}: ${hangs ? 'hanging' : 'on his feet'} at ${show(q)} after ${k + 1} ticks`);
            return true;
          }, enough);
          return { f, top };
        };
        expect(spots.length, 'places on it he walked on to').toBeGreaterThanOrEqual(3);
        const { f, top } = look(list(TRIES), 0, (line) => note.add(`seed ${seed}: up the rock: ${line}`));
        const up: string[] = [];
        look(list(TRIES), 6, (line) => up.push(line), () => up.length > 0);
        say('P8', seed, `${water}; ${did.text()}; from it ${flown(f)}; his feet up to ${top.toFixed(2)} there, the rock's first edge at ${M.south.rock[1]}; ${note.n} faults; control, 6 m higher: ${up[0] ?? 'NOBODY'}`);
        expect(f.placed).toBeGreaterThan(TRIES * 0.9);
        expect(f.jumped).toBeGreaterThan(TRIES / 2);
        expect(up.length, 'the control').toBeGreaterThan(0);
        expect(note.bad).toEqual([]);
      }, T);

      // (the captain, 2026-12-23: the digging ends before the old pool under the small fall, and the bed runs down from 0.7 m of water to 1.2: over that edge,
      //  x 13 to 14.5, z -113.5 to -112, he goes both ways)
      it("P11 through the old pool's edge he goes both ways", () => {
        const { on, water } = made(seed);
        const note = faults(), did = tally();
        const hf = new PhysicsWorld(on).terrain;
        const cross = (v: Walker, from: XZ, to: XZ, down: readonly string[]): string => {
          if (!v.drop(from) || !v.rest()) return 'no start';
          const a = { ...v.p.pos };
          let k = 0;
          for (; k < 360 && !v.ev.back && Math.hypot(to.x - v.p.pos.x, to.z - v.p.pos.z) > 0.6; k++) v.step({ yaw: toward(v.p.pos, to), down: ['forward', ...down] as InputSpec['down'] });
          if (v.ev.back) return v.ev.back;
          return Math.hypot(to.x - v.p.pos.x, to.z - v.p.pos.z) <= 0.6 ? 'over' : `held at ${show(v.p.pos)}, set out from ${show(a)}`;
        };
        const w = walker(on);
        const MOVES: [string, readonly string[]][] = [['walking', []], ['sneaking', ['sneak']], ['sprinting', ['sprint']]];
        // (the moat's bed on one side, the pool's on the other)
        const [moat, pool] = [[10, 10.75, 11.5, 12.25].map((x) => ({ x, z: -115 })), [12.5, 13.25, 14, 14.75].map((x) => ({ x, z: -110 }))];
        const depth = (q: XZ) => M.water - hf.height(q.x, q.z);
        for (const a of moat) for (const b of pool) for (const [name, down] of MOVES) for (const [from, to, way] of [[a, b, 'in'], [b, a, 'out']] as const) {
          const got = cross(w, from, to, down);
          did.add(`${name} ${way}: ${got.startsWith('held') ? 'held' : got}`);
          if (got !== 'over') note.add(`seed ${seed}: ${name} from (${from.x}, ${from.z}) to (${to.x}, ${to.z}): ${got}`);
        }
        // the control: a wall across the edge
        const cw = walker(plus(on, box3(6, 0, -113, 20, 40, -112.5)));
        const stopped = moat.filter((a, i) => cross(cw, a, pool[i], []).startsWith('held')).length;
        say('P11', seed, `${water}; ${Math.min(...moat.map(depth)).toFixed(2)} to ${Math.max(...moat.map(depth)).toFixed(2)} m deep in the moat, ${Math.min(...pool.map(depth)).toFixed(2)} to ${Math.max(...pool.map(depth)).toFixed(2)} in the pool; ${did.text()}; ${note.n} faults; control, a wall across it: ${stopped} of 4 held`);
        expect(Math.min(...pool.map(depth)), 'm deep, the pool').toBeGreaterThan(0.9);
        expect(stopped, 'the control').toBe(4);
        expect(note.bad).toEqual([]);
      }, T);
    });
});
