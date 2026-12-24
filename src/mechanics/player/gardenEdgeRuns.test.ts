// THE FOUR-SEASONS GARDEN's EDGE WALL, RUN ALONG (the Mechanics Lead's two rows): the real player with the real sword on the real journey, seed 1, the garden's two
// switches on for this file's one build. The wall is 2.2 m high and may be run along on the battle's side of the six stretches of `GARDEN_PLAN.edge.runs`.
//   ROW 1  300 wall runs along them, ended by the wall's own end, letting go, a strike, a kick, a kick + air strike or a kick + dive, NEVER a jump off the ground or a
//          double jump: nobody gets outside, nobody stays on the tiles. Its control: a double jump over each stretch, seen by the same detector.
//   ROW 2  from 20 places outside, where such a double jump really came down: back inside within 3 s by a run and a double jump, the outer face closed to a run.
// "Outside" is his middle beyond the battle's ground and its avenue (both end on the walls' middle lines); going out through an open round gate is told apart from
// going over the wall. The GARDEN_EDGE lines are printed before anything is asserted.
import { beforeAll, describe, expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, type Action, type Level } from '../../core/contract';
import { box3, Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { buildJourney } from '../../world/ascent/journey';
import { EDGE_PARTS, edgeGates } from '../../world/journey/palace/gardenEdge';
import { GARDEN_PLAN, type EdgeRun, type Rect } from '../../world/journey/palace/gardenPlan';
import { palaceLift } from '../../world/journey/palace/graph';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import { createCombatKit } from '../combat/kit';
import { isUnstandableTop } from '../shared/kinematics';
import { MOVE } from '../shared/tuning';
import { createPlayer } from './index';
import { inp, type InputSpec } from './testkit';

const T = 900_000, DEG = Math.PI / 180;
const RUNS_EACH = 50, PLACES_EACH = 5, BACK_TICKS = 180, MAX_DROP = 1.4;
const R = BODY_SIZE.player.radius, TALL = BODY_SIZE.player.height;
const HALF = GARDEN_PLAN.edge.thick / 2;
/** his middle this far from the wall's middle line: just clear of its face */
const FACE = HALF + R + 0.02;
const G: Rect = GARDEN_PLAN.ground, A: Rect = GARDEN_PLAN.avenue;

type XZ = { x: number; z: number };
/** one of the plan's stretches, with the pieces of the built wall that are open to a run on the battle's side (its gates cut it) */
interface Stretch {
  name: string;
  run: EdgeRun;
  /** out of the wall, into the battle's ground */
  n: XZ;
  pieces: { lo: number; hi: number }[];
}
const at = (s: Stretch, u: number, off: number): XZ => (s.run.along === 'z' ? { x: s.run.line + s.n.x * off, z: u } : { x: u, z: s.run.line + s.n.z * off });
/** how far he is from the wall's middle line, positive on the battle's side */
const offOf = (s: Stretch, p: XZ): number => (s.run.along === 'z' ? (p.x - s.run.line) * s.n.x : (p.z - s.run.line) * s.n.z);
const alongOf = (s: Stretch, p: XZ): number => (s.run.along === 'z' ? p.z : p.x);
const within = (r: Rect, p: XZ): boolean => p.x >= r.x0 && p.x <= r.x1 && p.z >= r.z0 && p.z <= r.z1;
const inside = (p: XZ): boolean => within(G, p) || within(A, p);
const yawTo = (a: XZ, b: XZ): number => Math.atan2(b.x - a.x, b.z - a.z);
const f2 = (v: number): string => v.toFixed(2);
const show = (p: Vec3): string => `(${f2(p.x)}, ${f2(p.y)}, ${f2(p.z)})`;

let L: Level, ph: PhysicsWorld, floor: number, stretches: Stretch[];
beforeAll(() => {
  const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on];
  try {
    TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true;
    L = buildJourney(1);
  } finally {
    [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on] = shipped;
  }
  ph = new PhysicsWorld(L);
  floor = GARDEN_PLAN.floor + palaceLift(L);
  stretches = GARDEN_PLAN.edge.runs.map((run): Stretch => {
    const sign = run.side[0] === '+' ? 1 : -1, z = run.along === 'z';
    const pieces = L.solids
      .filter((s) => s.tag === EDGE_PARTS.tag && typeof s.runSide === 'object' && s.runSide.includes(run.side))
      .filter(({ box: b }) => Math.abs((z ? b.min.x + b.max.x : b.min.z + b.max.z) / 2 - run.line) < 0.01)
      .map(({ box: b }) => (z ? { lo: b.min.z, hi: b.max.z } : { lo: b.min.x, hi: b.max.x }))
      .filter((q) => q.lo > run.from - 0.01 && q.hi < run.to + 0.01 && q.hi - q.lo >= MOVE.wallRunMinWidth)
      .sort((p, q) => p.lo - q.lo);
    return { name: `${run.along} ${run.line} side ${run.side}`, run, n: z ? { x: sign, z: 0 } : { x: 0, z: sign }, pieces };
  });
}, T);

/** his standing body has room all the way from a to b, on ground at most `drop` off the garden's floor */
function clearLine(a: XZ, b: XZ, drop: number): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.2));
  for (let i = 0; i <= n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n, z = a.z + ((b.z - a.z) * i) / n, y = ph.groundHeight(x, z, floor + 0.5).y;
    if (Math.abs(y - floor) > drop || !ph.isFree(box3(x - R, y + 0.05, z - R, x + R, y + TALL, z + R))) return false;
  }
  return true;
}
/** in the opening of a round gate, `more` m wider on either side */
const inGate = (p: Vec3, more = 0): boolean => edgeGates().some((g) => Math.abs(p.x - g.at[0]) < 1.5 && Math.abs(p.z - g.at[1]) < g.wide / 2 + more && p.y < floor + g.high);

/** the player at rest there, and what is noted of him at every step */
function world(from: XZ, yaw: number) {
  const spawn: Vec3 = { x: from.x, y: ph.groundHeight(from.x, from.z, floor + 0.5).y + 0.01, z: from.z };
  const sim = new Sim(L), p = createPlayer({ spawn, yaw, combat: createCombatKit().combat });
  sim.add(p);
  const w = {
    p, kicks: 0, jumps: 0, strikes: 0, dives: 0, returned: 0,
    /** every time his middle changed sides: over the wall or through a gate, and his feet's height over the floor there */
    crossed: [] as { way: 'over' | 'gate'; out: boolean; y: number; at: string }[],
    /** steps on which he stood on a top that sheds; steps of a wall run outside; his feet's greatest height over the floor */
    perched: 0, ranOutside: 0, high: -Infinity,
    step(s: InputSpec): void {
      const was = inside(p.pos);
      sim.step(inp(s), FIXED_DT);
      const now = inside(p.pos);
      if (was !== now) w.crossed.push({ way: inGate(p.pos) ? 'gate' : 'over', out: was, y: p.pos.y - floor, at: show(p.pos) });
      if (p.motor.grounded && isUnstandableTop(p.body.groundSolid)) w.perched++;
      if (p.motor.mode === 'wallRun' && !now) w.ranOutside++;
      w.high = Math.max(w.high, p.pos.y - floor);
    },
  };
  sim.events.on('jump', (e) => void (e.kind === 'wall' ? w.kicks++ : w.jumps++));
  sim.events.on('swipe', () => void w.strikes++);
  sim.events.on('dropStart', () => void w.dives++);
  sim.events.on('playerReturned', () => void w.returned++);
  for (let k = 0; k < 30; k++) w.step({ yaw });
  w.high = -Infinity;
  return w;
}
const resting = (w: ReturnType<typeof world>): boolean => w.p.motor.grounded && w.p.motor.mode === 'ground';

// ---------------------------------------------------------------------------------------------- row 1: a wall run and how it ends
const FINISHES = ['end', 'letGo', 'strike', 'kick', 'kickStrike', 'kickDive'] as const;
type Finish = (typeof FINISHES)[number];
/** the stick once he is off the wall: on toward it (the worst case), let go, or back */
const STICKS = ['in', 'none', 'back'] as const;
interface Try { from: XZ; to: XZ; left: number; finish: Finish; stick: (typeof STICKS)[number]; sprint: boolean; when: number }

function draw(s: Stretch, rng: Rng, i: number): Try | null {
  const q = rng.pick(s.pieces), long = q.hi - q.lo, dir = rng.chance(0.5) ? 1 : -1, need = Math.min(2.5, long * 0.6);
  const left = rng.range(need, long - 0.3), u = dir > 0 ? q.hi - left : q.lo + left, a = rng.range(18, 52) * DEG, d = rng.range(4, 7);
  const to = at(s, u, FACE), from = at(s, u - dir * Math.cos(a) * d, FACE + Math.sin(a) * d);
  if (!inside(from) || !clearLine(from, to, 0.35)) return null;
  return { from, to, left, finish: FINISHES[i % FINISHES.length], stick: STICKS[Math.floor(i / FINISHES.length) % STICKS.length], sprint: !rng.chance(0.3), when: rng.range(0.15, 0.8) };
}

function wallRun(s: Stretch, o: Try) {
  const yaw = yawTo(o.from, o.to), w = world(o.from, yaw), { p } = w;
  const toward: Action[] = o.sprint ? ['forward', 'sprint'] : ['forward'];
  // (the tick of the run on which it is ended: a share of the time the stretch, or the run itself, lasts)
  const cut = Math.max(2, Math.round((o.when * Math.min(MOVE.wallRunTime, o.left / MOVE.wallRunSpeed)) / FIXED_DT));
  let ran = 0, kickAt = -1, still = 0, attacked = false, down = false;
  for (let k = 0; k < 480 && still < 20; k++) {
    const running = p.motor.mode === 'wallRun', off = ran > 0 && !running, pressed: Action[] = [];
    if (running && ++ran === cut) {
      if (o.finish === 'letGo') pressed.push('sneak');
      else if (o.finish === 'strike') pressed.push('attack');
      else if (o.finish !== 'end') (kickAt = k), pressed.push('jump');
    }
    // (the air strike while he still rises under a dive's least height, the dive inside the kick's window and over it)
    if (kickAt >= 0 && w.kicks > 0 && ((o.finish === 'kickStrike' && k === kickAt + 3) || (o.finish === 'kickDive' && k === kickAt + 14))) pressed.push('attack');
    if (off && resting(w)) down = true;
    // (toward the wall no further than a gate's opening: walking out through an open gate is not what is asked here)
    const stick = down || k > 180 || (off && inGate({ ...p.pos, y: floor }, 1.5)) ? 'none' : off ? o.stick : 'in';
    w.step({ yaw, down: stick === 'in' ? toward : stick === 'back' ? ['back'] : [], pressed, released: attacked ? ['attack'] : [] });
    attacked = pressed.includes('attack');
    still = (down || k > 180) && resting(w) ? still + 1 : 0;
  }
  const onTiles = Math.abs(p.pos.y - floor - GARDEN_PLAN.edge.high) < 0.1 && Math.abs(offOf(s, p.pos)) < HALF + R;
  return { w, ran, still: still >= 20, onTiles };
}

// ---------------------------------------------------------------------------------------------- over the wall with a double jump
/** Run at the wall along `yaw`, jump `before` m from its middle line, double jump at the top of the jump, hold on until he stands. `ticks`: until he stood on the
 *  other side, -1: not within `limit` */
function over(s: Stretch, from: XZ, yaw: number, before: number, limit: number) {
  const w = world(from, yaw), { p } = w, start = inside(p.pos);
  let jumpAt = -1, ticks = -1, tries = 0;
  for (let k = 0; k < limit && ticks < 0; k++) {
    const pressed: Action[] = [], speed = Math.hypot(p.vel.x, p.vel.z);
    if (jumpAt >= 0 && k > jumpAt + 3 && resting(w)) jumpAt = -1; // (down again on the same side: once more)
    if (jumpAt < 0 && p.motor.grounded && Math.abs(offOf(s, p.pos)) <= before && (speed >= 5 || k > 20)) (jumpAt = k), tries++, pressed.push('jump');
    else if (jumpAt >= 0 && k === jumpAt + 22) pressed.push('jump');
    const rising = jumpAt >= 0 && !p.motor.grounded && p.vel.y > 0;
    w.step({ yaw, down: rising ? ['forward', 'jump'] : ['forward'], pressed });
    if (inside(p.pos) !== start && resting(w)) ticks = k + 1;
  }
  return { w, ticks, tries, pos: { ...p.pos } };
}

interface Place { s: Stretch; pos: Vec3 }
/** WHERE A JUMP OVER THE WALL COMES DOWN: from inside, straight at each stretch, `PLACES_EACH` places spread along it. Where a tree or a lantern is in the way, or he
 *  comes down on something that sheds him, the next spot beside it is tried. `cleared`: jumps over, by stretch (row 1's control) */
let found: { places: Place[]; cleared: number[]; tried: number } | null = null;
function landings(): NonNullable<typeof found> {
  if (found) return found;
  const places: Place[] = [], cleared: number[] = [], RUNUP = 8.3, TAKEOFF = 5.5;
  let tried = 0;
  for (const s of stretches) {
    let n = 0;
    const spots = s.pieces.flatMap((q) => Array.from({ length: Math.max(0, Math.floor((q.hi - q.lo - 0.8) / 0.1 + 1e-6) + 1) }, (_, i) => q.lo + 0.4 + i * 0.1))
      .filter((u) => clearLine(at(s, u, RUNUP), at(s, u, FACE), 0.6) && clearLine(at(s, u, -FACE), at(s, u, -1.5), MAX_DROP));
    for (let b = 0; b < PLACES_EACH; b++) {
      const bin = spots.slice(Math.floor((b * spots.length) / PLACES_EACH), Math.floor(((b + 1) * spots.length) / PLACES_EACH)), mid = (bin.length - 1) / 2;
      const order = bin.map((u, i) => ({ u, d: Math.abs(i - mid) })).sort((p, q) => p.d - q.d);
      for (const { u } of order) {
        const from = at(s, u, RUNUP), r = over(s, from, yawTo(from, at(s, u, 0)), TAKEOFF, 240);
        tried++;
        const went = r.w.crossed.some((c) => c.out && c.way === 'over');
        if (went) n++;
        if (!went || r.ticks < 0 || inside(r.pos) || isUnstandableTop(r.w.p.body.groundSolid)) continue;
        places.push({ s, pos: r.pos });
        break;
      }
    }
    cleared.push(n);
  }
  return (found = { places, cleared, tried });
}

describe('the garden’s edge wall, run along (seed 1)', () => {
  it('the six stretches of the plan are built and open to a run on the battle’s side', () => {
    expect(stretches.length).toBe(6);
    for (const s of stretches) {
      expect(s.pieces.length, s.name).toBeGreaterThan(0);
      for (const q of s.pieces) {
        const u = (q.lo + q.hi) / 2;
        expect([inside(at(s, u, FACE)), inside(at(s, u, -FACE))], `${s.name}: which side is the battle's`).toEqual([true, false]);
        expect(ph.groundHeight(at(s, u, 0).x, at(s, u, 0).z, floor + 3).y - floor, `${s.name}: its height`).toBeCloseTo(GARDEN_PLAN.edge.high, 2);
      }
    }
  }, T);

  it('ROW 1: 300 runs along it with kicks and strikes, no jump over it: nobody gets outside, nobody stays on its tiles', () => {
    const rng = new Rng(20261224), bad: string[] = [], per: number[] = [], finishes: Record<string, number> = {};
    let runs = 0, tries = 0, kicks = 0, strikes = 0, dives = 0, jumps = 0, overWall = 0, gate = 0, perched = 0, tiles = 0, unsettled = 0, returned = 0, ranTicks = 0, high = 0;
    for (const s of stretches) {
      let mine = 0;
      // (only a try with a real wall run counts toward the 300; the others are watched all the same)
      for (let d = 0, n = 0; d < 5000 && n < 3 * RUNS_EACH && mine < RUNS_EACH; d++) {
        const o = draw(s, rng, mine);
        if (!o) continue;
        n++, tries++;
        const { w, ran, still, onTiles } = wallRun(s, o), out = w.crossed.filter((c) => c.out);
        if (ran > 0) {
          mine++, runs++;
          ranTicks += ran;
          finishes[o.finish] = (finishes[o.finish] ?? 0) + 1;
        }
        kicks += w.kicks, strikes += w.strikes, dives += w.dives, jumps += w.jumps, perched += w.perched, returned += w.returned;
        high = Math.max(high, w.high);
        if (out.some((c) => c.way === 'over')) overWall++;
        if (out.some((c) => c.way === 'gate')) gate++;
        if (onTiles) tiles++;
        if (!still) unsettled++;
        if (out.length || onTiles || !still || w.jumps || w.returned || w.perched) bad.push(`${s.name}, ${o.finish}/${o.stick} from (${f2(o.from.x)}, ${f2(o.from.z)}) to (${f2(o.to.x)}, ${f2(o.to.z)}): ends at ${show(w.p.pos)}, ${w.p.motor.mode}, out ${JSON.stringify(out)}`);
      }
      per.push(mine);
    }
    const { cleared } = landings(), control = cleared.every((n) => n > 0);
    console.log(`GARDEN_EDGE: runs ${runs}/${stretches.length * RUNS_EACH} (tries ${tries}), wall-runs by stretch ${per.join('/')}, mean ${f2((ranTicks * FIXED_DT) / Math.max(1, runs))} s, ended by ${JSON.stringify(finishes)}`);
    console.log(`GARDEN_EDGE: kicks ${kicks}, strikes ${strikes}, dives ${dives}, highest feet ${f2(high)} m; outside crossings over the wall = ${overWall}, through a gate = ${gate}, on the tiles ${tiles} (perched steps ${perched}), not at rest ${unsettled}, put back ${returned}`);
    console.log(`GARDEN_EDGE: control cleared = ${control} (double jumps over, by stretch ${cleared.join('/')})`);
    if (bad.length) console.log(`GARDEN_EDGE: ${bad.length} bad tries\n  ${bad.slice(0, 10).join('\n  ')}`);
    expect(per, 'real wall runs on every stretch').toEqual(stretches.map(() => RUNS_EACH));
    expect(Math.min(kicks, strikes, dives), 'kicks, strikes and dives all happened').toBeGreaterThan(0);
    expect(jumps, 'no jump off the ground and no double jump in these tries').toBe(0);
    expect(overWall, 'over the wall to the outside').toBe(0);
    expect(gate, 'out through an open gate').toBe(0);
    expect([tiles, perched], 'on the tiles at the end, or standing on a top that sheds').toEqual([0, 0]);
    expect([unsettled, returned], 'never at rest, or put back').toEqual([0, 0]);
    // THE CONTROL: a double jump does clear each stretch, and the same detector sees it
    expect(control, `cleared by stretch ${cleared.join('/')}`).toBe(true);
  }, T);

  it('ROW 2: from 30 places outside, where a jump over it comes down, he is back inside within 3 s', () => {
    const { places, tried } = landings(), bad: string[] = [], seconds: number[] = [];
    let ranOutside = 0, gate = 0, lowest = Infinity, again = 0;
    for (const { s, pos } of places) {
      const y = ph.groundHeight(pos.x, pos.z, pos.y + 0.1).y - floor;
      lowest = Math.min(lowest, y);
      // (he looks where he runs: straight at the wall, or past the tree that stands in the way)
      const off = offOf(s, pos), u = alongOf(s, pos);
      const aim = [0, 20, -20, 35, -35].map((a) => u + Math.tan(a * DEG) * Math.abs(off)).find((v) => s.pieces.some((q) => v > q.lo + 0.4 && v < q.hi - 0.4) && clearLine(pos, at(s, v, -FACE), MAX_DROP)) ?? u;
      const r = over(s, pos, yawTo(pos, at(s, aim, 0)), 3.9, BACK_TICKS);
      ranOutside += r.w.ranOutside;
      if (r.tries > 1) again++;
      const back = r.w.crossed.filter((c) => !c.out);
      if (back.some((c) => c.way === 'gate')) gate++;
      if (r.ticks >= 0) seconds.push(r.ticks * FIXED_DT);
      else bad.push(`${s.name} from ${show(pos)}: at ${show(r.pos)} after ${BACK_TICKS} ticks, ${r.w.p.motor.mode}, crossed ${JSON.stringify(r.w.crossed)}`);
    }
    const want = stretches.length * PLACES_EACH, most = seconds.length ? Math.max(...seconds) : NaN;
    console.log(`GARDEN_EDGE: returns ${seconds.length}/${want}, max time ${f2(most)} s; places by stretch ${stretches.map((s) => places.filter((q) => q.s === s).length).join('/')} (of ${tried} jumps over tried), lowest ground outside ${f2(lowest)} m from the floor, second attempts ${again}, through a gate ${gate}, wall-run steps outside ${ranOutside}`);
    console.log(`GARDEN_EDGE: places ${places.map((q) => show(q.pos)).join(' ')}`);
    if (bad.length) console.log(`GARDEN_EDGE: not back\n  ${bad.join('\n  ')}`);
    expect(places.length, 'landing places').toBe(want);
    expect(lowest, 'the ground outside, against the floor').toBeGreaterThanOrEqual(-MAX_DROP);
    expect(bad).toEqual([]);
    expect(seconds.length).toBe(want);
    expect(most).toBeLessThanOrEqual(BACK_TICKS * FIXED_DT + 1e-9);
    expect(gate, 'over the wall, not through a gate').toBe(0);
    expect(ranOutside, 'the outer face is closed to a run').toBe(0);
  }, T);
});
