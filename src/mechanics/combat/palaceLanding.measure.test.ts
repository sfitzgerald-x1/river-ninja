// THE FIRST COURT'S FOUR FIGHT THE PLAYER ON THE LANDING BEFORE GATE 11. The landing went from 70.5 to 68.9, with five steps behind its door
// (`new`: the journey as it is; `old`: built with `PALACE_STAGES.lowLanding` off). Do the four reds (group 500) come up to him there and fight,
// does anybody get stuck, is the landing a safe perch? No heart is given back and no gate opened for him.
//   WAKE (until all four are alert) → UP (onto the landing) → FIGHT (there, 120 s at most) → STEPS (the four dead: through gate 11, up and down its steps).
// He is `PC_BOT: 'launch'` of `palaceCourts.measure.test.ts`: `fighterBot` with `onLaunch`, behind the game's camera, every input 0–3 frames late by the seed.
// WAKE and UP take only his rolls. In FIGHT his rolls, aim and strokes are his own, his walking is the bench's (`POINTS`), but while a red he goes for is
// within 3 m on the landing or the stair he fights it his own way, standing before it too. While he swings the bench's stick stays under
// `STROKES.dirDeflection`: over it his plain strokes would turn into directional ones, which this player never uses.
// SECONDS of `reached` count from his first step onto the landing (on the stair before that: below 0), all others from the start of the run.
// Rows only under MEASURE=1. LAND_SEEDS=20  LAND_FROM=1  LAND_TRACE=1 (one line a second)  PC_LENS=1 (the game's camera, `lens.testkit.ts`)
// MEASURE=1 PC_LENS=1 npx vitest run src/mechanics/combat/palaceLanding.measure.test.ts --maxWorkers=1
import { describe, expect, it } from 'vitest';
import type { Actor, InputState, Level } from '../../core/contract';
import { FIXED_DT, moveDirWorld } from '../../core/contract';
import { BarredGates } from '../../core/barredGates';
import { scriptedInput } from '../../core/input';
import { lerp, Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { DRILL_YARD } from '../../world/journey/palace/drillYard';
import { PALACE_STAGES } from '../../world/journey/palace/palace';
import { alongYaw } from '../bandit/botkit';
import type { NinjaActor } from '../enemies/ninja';
import { COMBAT, MOVE, STROKES } from '../shared/tuning';
import type { BenchEvent } from './bench';
import { fighterBot, GameEye, onLaunch, senseFor, viewOf } from './fighter';
import { CAMERA_LINE } from './lens.testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ENV = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;
type XZ = [number, number];
type Side = 'new' | 'old';
type Part = 'WAKE' | 'UP' | 'FIGHT' | 'STEPS';
type HeldPart = Exclude<Part, 'WAKE'>;

const GROUP = 500, REDS = [2212, 3000, 3001, 3002], GATE = 11;
const HEARTS = 7;
/** the landing and its stair from above (the stair's foot: `placeOf`), the landing alone up to `edge`; the steps behind the door */
const WAY = { x0: 14.5, z0: 785.8, z1: 788.6, edge: 17 }, STEPS = { x0: 13.5, x1: 18.5, z0: 788.6, z1: 790.1 };
/** heights are looked for from under the door's lintel; the court's floor from under the walls' tops */
const FROM_Y = 72, FLOOR_FROM = 69;
/** m: his body's half-width (so far past an edge he still stands on it); feet this far over the floor are on the stair */
const BODY = 0.35, OVER = 0.2;
const START: XZ = [26, 757], WAKE_TO: XZ = [26, 772];
const MIDDLE = 786.8, SPOT: XZ = [15.9, MIDDLE], FOOT: XZ = [24, MIDDLE], ROUND: XZ = [23.5, 784];
const POINTS: XZ[] = [[15, 786.6], [16, 787.4], [16, 786.2], [17.6, 786.8], [19, 786.8]];
/** where a step of his own toward a red may end */
const FREE = { x0: 14.8, x1: 20, z0: 786, z1: 787.8 };
const SILL: XZ = [16, 788.9];
const TOUR: XZ[] = [[16, 787.2], SILL, [13, 789.4], SILL, [16, 791], SILL, [19, 789.4], SILL, [13, 791], SILL];
/** s */
const WAKE_S = 20, UP_S = 20, FIGHT_S = 120, GATE_S = 5, STEPS_S = 40, POINT_S = 3;
/** m: the reds he goes for */
const NEAR = 3;
/** the stick's push when he is near his point or swings: under the push of a directional stroke. SWING_S: so long a press may still start one */
const SLOW = STROKES.dirDeflection - 0.05, SWING_S = COMBAT.attackBuffer + 0.05;
/** a red: m that are standing still, s in a row that are stuck, m to him beyond which it counts */
const STOP_M = 0.3, STUCK_S = 5, FAR = 3;
/** him: m a step, s in a row, m to the nearest red */
const HELD_M = 0.01, HELD_S = 0.5, ALONE = 1.2;
const SHAKE_M = 0.01, SHAKES = 4;
/** m, s: a fall over the edge */
const FELL_M = 1.5, FELL_S = 1;
/** m: feet so far over what is under them have left the floor */
const OFF_FLOOR = 0.25, FLUNG = new Set(['hurt', 'stagger', 'knockdown', 'launched', 'getUp', 'dead']);
/** `near` its edge: so far from it in plan, the feet at most NEAR_DOWN under the landing (on the floor at its foot too: there his sword and theirs meet) */
const NEAR_EDGE = 1.5, NEAR_DOWN = 2;
/** s after a roll's begin in which a hit follows it; free rolls needed for a median; a roll's length by the tuning, m */
const HIT_S = 0.6, FREE_ROLLS = 5, ROLL_M = ((MOVE.dodgeSpeedStart + MOVE.dodgeSpeedEnd) / 2) * MOVE.dodgeTime;
const ATTACKS = new Set(['windup', 'attack', 'throw']);
const KINDS = ['door', 'wall', 'body', 'else'] as const;
type Kind = (typeof KINDS)[number];

const live = (a: Actor) => a.hp() > 0;
const flat = (p: { x: number; z: number }, q: { x: number; z: number }) => Math.hypot(p.x - q.x, p.z - q.z);
const p1 = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const num = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-');
const yes = (b: boolean) => (b ? 'yes' : 'no');
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const med = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); return !s.length ? NaN : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

interface Spell { s: number; at: string; what: string }
const none = (): Spell => ({ s: 0, at: '-', what: '' });
/** Standing still: the time in a row, while `on`, within STOP_M of where the stretch began. */
class Still {
  /** every stretch over STUCK_S, and the longest of the others */
  readonly long: Spell[] = [];
  under = none();
  private from: Vec3 | null = null;
  private since = 0;
  private now = none();
  step(on: boolean, p: Vec3, t: number, what: () => string): void {
    if (!on) return this.close();
    if (!this.from || flat(this.from, p) >= STOP_M) { this.close(); this.from = { ...p }; this.since = t; }
    this.now = { s: t - this.since, at: p1(p), what: what() };
  }
  close(): void {
    if (this.now.s > STUCK_S) this.long.push(this.now);
    else if (this.now.s > this.under.s) this.under = this.now;
    this.now = none();
    this.from = null;
  }
}
/** Off the landing or the stair over an edge: more than `min` m lower within FELL_S of the last step on it. (Down the stair's foot: no drop.) */
class Edge {
  n = 0;
  deepest = 0;
  private last: { y: number; t: number; counted: boolean } | null = null;
  constructor(private readonly min: number) {}
  /** on the step a fall is first counted: when it left; else null */
  step(on: boolean, p: Vec3, t: number): number | null {
    if (on) { this.last = { y: p.y, t, counted: false }; return null; }
    const q = this.last;
    if (!q) return null;
    if (t - q.t > FELL_S) { this.last = null; return null; }
    if (q.y - p.y <= this.min) return null;
    this.deepest = Math.max(this.deepest, q.y - p.y);
    if (q.counted) return null;
    q.counted = true;
    this.n++;
    return q.t;
  }
}

interface Came { s: number; kind: string; at: string; him: string }
interface Red {
  id: number;
  /** its first attack from the landing or the stair with him on the landing itself (the judged one); the same with him on the stair too */
  reached: Came | null;
  either: Came | null;
  /** attacks it began: all of them; those from the landing or the stair; those from the floor while he was up there, by kind */
  begun: number;
  begunUp: number;
  /** steps up there (his edge counts), and its role on its last living step */
  upS: number;
  nearS: number;
  /** `atEdge` on its last living step */
  on: boolean;
  role: string;
  floor: Record<string, number>;
  /** `up`: he was on the landing or the stair */
  died: { s: number; at: string; part: Part; up: boolean; edge: boolean; near: boolean } | null;
  still: Still;
  edge: Edge;
}
interface Roll { t0: number; from: Vec3; dir: { x: number; z: number }; up: boolean; m: number; done: boolean; touched: boolean; hurt: boolean; stop: Kind | null; last: Kind | null; edge: boolean; hit: boolean }
interface Tally { n: number; hit: number }
interface Rolls { free: Tally; edge: Tally; stopped: Record<Kind, Tally>; begun: number; length: number; measured: boolean }
interface Out {
  seed: number;
  lag: number;
  end: 'steps done' | 'steps not finished' | 'gate 11 stayed shut' | 'time over' | 'died' | '';
  woken: number;
  /** s after the start: first on the landing (−1 never) */
  upAt: number;
  reds: Red[];
  held: Record<HeldPart, Spell>;
  shaking: string[];
  rolls: Rolls;
  falls: { s: number; at: string; roll: boolean }[];
  /** s of the FIGHT, and those on the landing or the stair */
  fightS: number;
  fightUp: number;
  lost: number;
  lostUp: number;
  by: Record<string, number>;
  healed: number;
  secs: Record<Part, number>;
  /** gate 11: when it opened (−1 never), one of the four alive then; the last death (−1: not all dead) */
  gateAt: number;
  early: boolean;
  lastDeath: number;
  notes: string[];
  warnings: string[];
}

interface Place { level: Level; landing: number; foot: number }
const places = new Map<Side, Place>();
function placeOf(side: Side): Place {
  const old = places.get(side);
  if (old) return old;
  const was = PALACE_STAGES.lowLanding;
  if (side === 'old') PALACE_STAGES.lowLanding = false;
  let level: Level;
  try { level = buildJourney(1); } finally { PALACE_STAGES.lowLanding = was; }
  const ph = new PhysicsWorld(structuredClone(level)), top = (x: number, z: number) => ph.groundHeight(x, z, FROM_Y);
  let foot = WAY.edge;
  for (let x = WAY.edge + 0.05; x < FOOT[0]; x += 0.05) if (top(x, MIDDLE).solid?.tag === 'walk-stair') foot = x;
  const place = { level, landing: top(SPOT[0], SPOT[1]).y, foot };
  places.set(side, place);
  console.log([
    `PCL2 GROUND ${side}`, CAMERA_LINE, `landing ${num(place.landing, 2)} (DRILL_YARD.w1Door.landing ${DRILL_YARD.w1Door.landing})`, `the stair's foot x ${num(foot, 2)}`,
    `floor beside it ${num(ph.groundHeight(20, 784, FLOOR_FROM).y, 2)}`, `the stair at x 17.6, 19, 20, 21: ${[17.6, 19, 20, 21].map((x) => num(top(x, MIDDLE).y, 2)).join(' ')}`,
    `behind the door at z 788.75 to 790.55: ${[788.75, 789.05, 789.35, 789.65, 789.95, 790.55].map((z) => num(top(16, z).y, 2)).join(' ')}`,
  ].join(' | '));
  return place;
}

/** What became of the rolls that began up there, and of the free ones: judged once the run is over, by the median of its free rolls. */
function judge(all: Roll[]): Rolls {
  const done = all.filter((r) => r.done), free = done.filter((r) => !r.touched && !r.edge && !r.hurt), measured = free.length >= FREE_ROLLS;
  const length = measured ? med(free.map((r) => r.m)) : ROLL_M;
  const tally = (rs: Roll[]): Tally => ({ n: rs.length, hit: rs.filter((r) => r.hit).length });
  const up = done.filter((r) => r.up), short = up.filter((r) => !r.edge && r.m < length / 2);
  const of = (k: Kind) => tally(short.filter((r) => (r.stop ?? r.last ?? 'else') === k));
  return { free: tally(free), edge: tally(up.filter((r) => r.edge)), stopped: { door: of('door'), wall: of('wall'), body: of('body'), else: of('else') }, begun: up.length, length, measured };
}

function run(side: Side, seed: number, trace: boolean): Out {
  const place = placeOf(side), L = structuredClone(place.level), rng = new Rng(seed);
  const a = rng.next() * 2 * Math.PI, d = 0.5 * Math.sqrt(rng.next()), sx = START[0] + d * Math.sin(a), sz = START[1] + d * Math.cos(a);
  L.spawns.player = { x: sx, y: new PhysicsWorld(L).groundHeight(sx, sz, FLOOR_FROM).y, z: sz };
  L.spawns.playerYaw = Math.atan2(WAKE_TO[0] - sx, WAKE_TO[1] - sz);

  const sim = new Sim(L, { activation: true });
  const player = components.createPlayer(sim, L) as unknown as Actor & B;
  const warnings: string[] = [];
  const gates = new BarredGates(sim, { warn: (m) => warnings.push(`${sim.time.toFixed(1)} s: ${m}`) });
  components.spawnSome(sim, L, L.spawns.enemies.filter((e) => e.groupId === GROUP));
  const four = REDS.map((id) => {
    const q = sim.actors.find((e) => e.id === id);
    if (!q) throw new Error(`no red ${id} in the level`);
    return q as NinjaActor;
  });
  if (sim.actors.length !== REDS.length + 1) throw new Error(`group ${GROUP} is not the four: ${sim.actors.map((e) => e.id).join(', ')}`);

  const eye = new GameEye(sim.physics, player, L.spawns.playerYaw);
  const o: Out = {
    seed, lag: Math.floor(new Rng(seed * 7919 + 17).next() * 4), end: '', woken: 0, upAt: -1,
    reds: REDS.map((id) => ({ id, reached: null, either: null, begun: 0, begunUp: 0, upS: 0, nearS: 0, on: false, role: '', floor: {}, died: null, still: new Still(), edge: new Edge(FELL_M) })),
    held: { UP: none(), FIGHT: none(), STEPS: none() }, shaking: [], rolls: judge([]), falls: [], fightS: 0, fightUp: 0, lost: 0, lostUp: 0, by: {}, healed: 0,
    secs: { WAKE: 0, UP: 0, FIGHT: 0, STEPS: 0 }, gateAt: -1, early: false, lastDeath: -1, notes: [], warnings,
  };
  let far = 0;
  /** One step; the input as it went in. (The camera far behind him, as after the level put him back, is only counted.) */
  const step = (i: InputState | null): InputState => {
    let q: InputState;
    try {
      q = eye.see(i);
    } catch (e) {
      if (!(e instanceof Error) || !e.message.startsWith('CAMERA GUARD')) throw e;
      far++;
      q = i ?? scriptedInput([], [], [], eye.cam.yaw);
      q.cameraPos = { ...eye.cam.position };
      q.cameraPitch = eye.cam.pitch;
      q.aimDir = eye.cam.forward();
    }
    sim.step(q, FIXED_DT);
    gates.step();
    return q;
  };
  for (let k = 0; k < 10; k++) step(null);
  const h = player.health as { hp: number; max: number };
  h.max = h.hp = HEARTS;
  let heard: BenchEvent[] = [], events: BenchEvent[] = [];
  sim.events.onAny((type, p) => heard.push({ type, p: p as Record<string, unknown>, time: sim.time }));

  const bot = fighterBot({ eye, seed, physics: sim.physics, view: viewOf(four), notice: onLaunch });
  const queued: (InputState | null)[] = [];
  const t0 = sim.time, him = (): Vec3 => player.pos;
  const say = (m: string) => { if (trace) console.log(`PCLT ${side} seed ${seed} | ${num(sim.time - t0)} s | ${m}`); };

  // ——— where one stands. `pad`: so far past the edge his feet still stand on it
  const over = (p: Vec3) => p.y > sim.physics.terrainHeight(p.x, p.z) + OVER;
  const onWay = (p: Vec3, pad = 0) => p.x >= WAY.x0 - pad && p.x <= place.foot + pad && p.z >= WAY.z0 - pad && p.z <= WAY.z1 && over(p);
  const onTop = (p: Vec3) => onWay(p) && p.x <= WAY.edge;
  const onSteps = (p: Vec3) => p.x >= STEPS.x0 && p.x <= STEPS.x1 && p.z >= STEPS.z0 && p.z <= STEPS.z1 && p.y > place.landing - 0.1;
  /** up there: it stands on the landing or the stair, or its feet have left the floor at the landing's or the stair's face (a climb, a jump up; not
   *  flung there by a blow). The judged count (the Mechanics Lead, 2026-12-23 08:53). */
  const atEdge = (e: NinjaActor) => {
    const p = e.pos;
    if (onWay(p, BODY)) return true;
    const face = p.x >= WAY.x0 - NEAR_EDGE && p.x <= place.foot + NEAR_EDGE && p.z >= WAY.z0 - NEAR_EDGE && p.z <= WAY.z1;
    return face && !FLUNG.has(e.view().anim) && p.y - sim.physics.groundHeight(p.x, p.z, p.y + 0.1).y > OFF_FLOOR;
  };
  const nearEdge = (p: Vec3) => p.x >= WAY.x0 - NEAR_EDGE && p.x <= place.foot + NEAR_EDGE && p.z >= WAY.z0 - NEAR_EDGE && p.z <= WAY.z1 && p.y > place.landing - NEAR_DOWN;
  const arrivedUp = () => onTop(him()) && player.motor.grounded && Math.abs(him().y - place.landing) < 0.1;

  // ——— how he walks
  const toward = (to: XZ) => Math.atan2(to[0] - him().x, to[1] - him().z), left = (to: XZ) => Math.hypot(to[0] - him().x, to[1] - him().z);
  let swungAt = -Infinity;
  /** The input `b` (null: the camera as it is) with the stick toward `to`: gently within `slow` m of it and while he swings, let go at it. */
  const walking = (b: InputState | null, to: XZ, slow: number): InputState => {
    const i = b ?? scriptedInput([], [], [], eye.cam.yaw), l = left(to);
    const m = l < 0.25 ? 0 : l < slow || sim.time - swungAt < SWING_S ? SLOW : 1;
    const ux = ((to[0] - him().x) / (l || 1)) * m, uz = ((to[1] - him().z) / (l || 1)) * m, s = Math.sin(i.cameraYaw), c = Math.cos(i.cameraYaw);
    // (the inverse of `moveDirWorld`)
    i.move = { x: s * uz - c * ux, y: s * ux + c * uz };
    i.down.forward = i.move.y > 0.1;
    i.down.back = i.move.y < -0.1;
    i.down.right = i.move.x > 0.1;
    i.down.left = i.move.x < -0.1;
    return i;
  };
  /** The next point on his way up, from wherever he is: round the stair's foot, not into its side. */
  const wayUp = (): XZ => {
    const p = him();
    if (onWay(p, BODY)) return SPOT;
    if (p.z >= WAY.z0) return p.x <= place.foot + 0.4 || Math.abs(p.z - MIDDLE) < 0.6 ? SPOT : FOOT;
    return p.x < ROUND[0] - 0.6 ? ROUND : FOOT;
  };
  const forward = (to: XZ) => alongYaw(player, toward(to), null, ['forward']);
  /** The points in the order drawn by the seed: all five, then all five again in another order, never the same twice running. */
  const dice = new Rng(seed * 104729 + 11);
  let order: number[] = [], point = -1, pointAt = -Infinity;
  const nextPoint = () => {
    if (!order.length) {
      order = POINTS.map((_, k) => k);
      for (let k = order.length - 1; k > 0; k--) { const j = dice.int(0, k); [order[k], order[j]] = [order[j], order[k]]; }
      if (order[0] === point) order.push(order.shift()!);
    }
    point = order.shift()!;
    pointAt = sim.time;
  };
  /** Does he fight a red up there his own way on this step (`NEAR`), his next step still inside `FREE`? */
  const goesFor = (b: InputState | null): boolean => {
    const foe = four.filter(live).sort((x, y) => flat(x.pos, him()) - flat(y.pos, him()))[0];
    if (!b || !foe || flat(foe.pos, him()) > NEAR || !onWay(foe.pos, BODY)) return false;
    const w = moveDirWorld(b), m = MOVE.runSpeed * FIXED_DT * (o.lag + 1), x = him().x + w.x * m, z = him().z + w.z * m;
    return (w.x === 0 && w.z === 0) || (x >= FREE.x0 && x <= FREE.x1 && z >= FREE.z0 && z <= FREE.z1);
  };

  // ——— his rolls
  const rolls: Roll[] = [];
  /** the door, a wall right before him in the roll's direction (from over the stair's next treads) */
  const wallAhead = (dir: { x: number; z: number }): Kind | null => {
    for (const up of [0.85, 1.3]) for (const off of [0, -0.25, 0.25]) {
      const from = { x: him().x - dir.z * off, y: him().y + up, z: him().z + dir.x * off };
      const hit = sim.physics.raycast(from, { x: from.x + dir.x * (BODY + 0.15), y: from.y, z: from.z + dir.z * (BODY + 0.15) });
      if (hit?.solid) return hit.solid.tag === 'gate' ? 'door' : 'wall';
    }
    return null;
  };
  const bodyAhead = (dir: { x: number; z: number }, reach: number) => four.some((e) => {
    const x = e.pos.x - him().x, z = e.pos.z - him().z;
    return live(e) && Math.abs(e.pos.y - him().y) < 1.7 && Math.hypot(x, z) <= reach && x * dir.x + z * dir.z > 0 && Math.abs(x * dir.z - z * dir.x) < 2 * BODY;
  });
  const hisEdge = new Edge(0.5);
  /** the roll he was in at `t`, or had just come out of */
  const rollAt = (t: number) => rolls.filter((r) => t >= r.t0 - 1e-9 && t - r.t0 <= MOVE.dodgeTime + 0.1).pop();

  // (`as Part`: `enter` sets it, which the compiler does not follow)
  let part = 'WAKE' as Part, partAt = sim.time, off = false, heldS = 0, wasUp = false, lastUp = -Infinity, leg = -1, openAt = -1;
  let rose = 0, turns: number[] = [];
  const attacking = new Map<number, boolean>();
  const enter = (p: Part) => {
    part = p;
    partAt = sim.time;
    heldS = 0;
    say(`${p} from ${p1(him())}`);
  };

  for (let n = 0; !o.end; n++) {
    // ——— what he does (the bot is asked on every step: it keeps count of the strikes)
    const b = bot.decide(senseFor(sim, player, four.filter(live), events));
    let inp: InputState | null;
    if (part === 'STEPS') {
      if (leg <= 0 && !onWay(him(), BODY)) inp = forward(wayUp());
      else if (leg < 0) inp = null;
      else inp = walking(alongYaw(player, toward(TOUR[leg]), null, []), TOUR[leg], 0.6);
    } else if (b?.pressed.dodge) inp = b;
    else if (part === 'WAKE') inp = left(WAKE_TO) < 0.8 ? null : forward(WAKE_TO);
    else if (part === 'UP') inp = forward(wayUp());
    else {
      if (sim.time - pointAt >= POINT_S - 1e-9) nextPoint();
      if (b?.pressed.attack) swungAt = sim.time;
      if (off) inp = walking(b, wayUp(), 0);
      else inp = goesFor(b) ? b : walking(b, POINTS[point], 1);
    }
    queued.push(inp);
    const before = { ...him() }, q = step(queued.length > o.lag ? queued.shift()! : null), t = sim.time, s = t - t0;

    // ——— what happened on this step: to him (`wasUp`: where he was when it began)
    events = heard;
    heard = [];
    for (const e of events) {
      const p = e.p as B;
      if (e.type === 'dodge' && p.id === player.id && !p.air) rolls.push({ t0: e.time, from: { ...p.pos }, dir: { x: p.dir.x, z: p.dir.z }, up: onWay(p.pos, BODY), m: 0, done: false, touched: false, hurt: false, stop: null, last: null, edge: false, hit: false });
      else if (e.type === 'playerDamaged') {
        // (the damage is reported just before its hit, on the same step)
        const blow = events.find((x) => x.type === 'hit' && x.p.targetId === player.id && (x.p.damage as number) > 0 && Math.abs(x.time - e.time) < 1e-9)?.p as B;
        const who = blow ? `${blow.attackerId} ${blow.kind}` : 'the level';
        o.lost += p.amount;
        if (wasUp) o.lostUp += p.amount;
        o.by[who] = (o.by[who] ?? 0) + p.amount;
        for (const r of rolls) if (e.time - r.t0 <= HIT_S + 1e-9) r.hit = true;
        say(`HE IS HIT by ${who}: −${p.amount}, ${p.hp} left, at ${p1(him())}`);
      } else if (e.type === 'heal') o.healed += p.amount;
      else if (e.type === 'playerReturned') o.notes.push(`put back by the level (${p.reason}) in ${part} at ${num(s)} s`);
    }
    const v = player.view(), up = onWay(him(), BODY), moved = flat(before, him());
    const roll = rolls[rolls.length - 1];
    if (roll && !roll.done) {
      if (player.motor.mode === 'dodge') {
        roll.m = flat(roll.from, him());
        const wall = wallAhead(roll.dir), what: Kind | null = wall ?? (bodyAhead(roll.dir, 1) ? 'body' : null);
        if (wall || bodyAhead(roll.dir, 2 * BODY + 0.1)) roll.touched = true;
        // (half the pace a roll has by then, or less: something stops it)
        if (moved < 0.5 * FIXED_DT * lerp(MOVE.dodgeSpeedStart, MOVE.dodgeSpeedEnd, Math.min(1, player.motor.modeTime / MOVE.dodgeTime))) roll.stop ??= what;
        roll.last = what;
      } else { roll.done = true; roll.hurt = player.motor.mode === 'hurt' || player.motor.mode === 'dead'; }
    }
    const leftAt = hisEdge.step(up, him(), t);
    if (leftAt !== null) { const r = rollAt(leftAt); if (r) r.edge = true; }
    if (part !== 'WAKE') {
      // (while he swings his feet stand: his own stroke, not the ground)
      heldS = (q.move.x !== 0 || q.move.y !== 0) && v.anim !== 'swipe' && v.grounded && moved < HELD_M && !four.some((e) => live(e) && flat(e.pos, him()) < ALONE && Math.abs(e.pos.y - him().y) < 1.7) ? heldS + FIXED_DT : 0;
      if (heldS > o.held[part].s) o.held[part] = { s: heldS, at: p1(him()), what: v.anim };
    }
    const dy = him().y - before.y;
    if (rose > SHAKE_M && dy < -SHAKE_M && (up || onSteps(him()))) turns.push(t);
    rose = dy;
    turns = turns.filter((k) => t - k <= 1);
    if (turns.length > SHAKES) { o.shaking.push(`${part} at ${p1(him())}, ${num(s)} s`); turns = []; }
    if (o.upAt < 0 && arrivedUp()) o.upAt = s;
    if (part === 'FIGHT') {
      o.fightS += FIXED_DT;
      if (up) o.fightUp += FIXED_DT;
    }
    if (up) { lastUp = t; if (off && arrivedUp()) { off = false; say('he is on the landing again'); } }
    else if (part === 'FIGHT' && !off && player.motor.grounded) {
      off = true;
      o.falls.push({ s, at: p1(him()), roll: rollAt(lastUp) !== undefined });
      say(`OFF the landing and the stair, at ${p1(him())}`);
    }

    // ——— to the reds
    const top = onTop(him());
    for (const [k, e] of four.entries()) {
      const r = o.reds[k];
      if (!live(e)) {
        r.still.close();
        if (r.died) continue;
        r.died = { s, at: p1(e.pos), part, up: up || wasUp, edge: r.on, near: nearEdge(e.pos) };
        say(`${e.id} DIES at ${r.died.at}`);
        if (four.every((x) => !live(x))) o.lastDeath = s;
        continue;
      }
      r.role = e.debug().role;
      r.on = atEdge(e);
      if (up && r.on) r.upS += FIXED_DT;
      if (up && nearEdge(e.pos)) r.nearS += FIXED_DT;
      const ev = e.view(), busy = !!ev.telegraph || ATTACKS.has(ev.anim);
      if (busy && !attacking.get(e.id)) {
        const came: Came = { s, kind: ev.telegraph ?? ev.anim, at: p1(e.pos), him: p1(him()) };
        r.begun++;
        if (onWay(e.pos)) {
          r.begunUp++;
          if (top) r.reached ??= { ...came };
          if (up) r.either ??= { ...came };
        } else if (up) r.floor[came.kind] = (r.floor[came.kind] ?? 0) + 1;
        say(`${e.id} begins a ${came.kind} at ${came.at}, he ${came.him}`);
      }
      attacking.set(e.id, busy);
      const off3 = Math.hypot(e.pos.x - him().x, e.pos.y - him().y, e.pos.z - him().z);
      r.still.step(e.awareness() === 'alert' && !busy && off3 > FAR, e.pos, t, () => `${e.debug().role} in ${part}, he ${num(off3)} m away`);
      r.edge.step(onWay(e.pos, BODY), e.pos, t);
    }
    wasUp = up;
    if (o.gateAt < 0 && gates.isOpen(GATE)) { o.gateAt = s; o.early = four.some(live); say(`gate ${GATE} opens`); }
    if (trace && n % 60 === 0) say(`${part}${off ? ' off' : ''} he ${p1(him())} ${h.hp} hearts | ${four.map((e) => `${e.id} ${p1(e.pos)} ${live(e) ? e.awareness() : 'DEAD'} ${e.debug().role}`).join(' | ')}`);

    // ——— the plan
    const since = t - partAt;
    o.secs[part] = since;
    if (!player.alive()) o.end = 'died';
    else if (part !== 'STEPS' && !four.some(live)) enter('STEPS');
    else if (part === 'WAKE') {
      o.woken = four.filter((e) => live(e) && e.awareness() === 'alert').length;
      if (o.woken === four.length || since >= WAKE_S) enter('UP');
    } else if (part === 'UP') {
      if (arrivedUp()) enter('FIGHT');
      else if (since >= UP_S) { o.notes.push(`not up within ${UP_S} s, at ${p1(him())}`); off = true; enter('FIGHT'); }
    } else if (part === 'FIGHT') {
      if (since >= FIGHT_S) o.end = 'time over';
    } else if (openAt < 0) {
      if (gates.isOpen(GATE)) { openAt = t; leg = 0; }
      else if (since >= GATE_S) o.end = 'gate 11 stayed shut';
    } else {
      if (left(TOUR[leg]) < 0.4) leg++;
      if (leg === TOUR.length) o.end = 'steps done';
      else if (t - openAt >= STEPS_S) { o.end = 'steps not finished'; o.notes.push(`on his way to (${TOUR[leg].join(', ')}), point ${leg + 1} of ${TOUR.length}, he stood at ${p1(him())}`); }
    }
  }
  for (const r of o.reds) {
    r.still.close();
    // (from his first step onto the landing; never there: no number)
    for (const c of [r.reached, r.either]) if (c) c.s -= o.upAt < 0 ? NaN : o.upAt;
  }
  if (far) o.notes.push(`camera past 9 m ${far} steps`);
  o.rolls = judge(rolls);
  return o;
}

const spell = (q: Spell) => `${num(q.s)} s at ${q.at}${q.what ? ` (${q.what})` : ''}`;
const spells = (qs: Spell[]) => qs.map(spell).join('; ') || 'no';
const cameText = (c: Came | null) => (c ? `${num(c.s)} s ${c.kind} at ${c.at}, he ${c.him}` : 'NO');
const floorOf = (r: Red) => sum(Object.values(r.floor));
const counts = (m: Record<string, number>) => Object.entries(m).map(([k, n]) => `${k} ${n}`).join(', ') || 'none';
const tally = (q: Tally) => `${q.n}, hit after ${q.hit}`;
/** killed before it began any attack, while he was on the landing or the stair */
const mute = (r: Red) => !!r.died && r.died.up && r.begun === 0;
/** cut down up there or on the edge, with him up there, before it began any attack from up there */
const cut = (r: Red) => !!r.died && r.died.up && r.died.edge && r.begunUp === 0;
/** dead before it reached him: what it had done till then */
const first = (r: Red) => (!r.died ? 'alive at the end' : r.reached ? `dead at ${num(r.died.s)} s` : `DIED FIRST at ${num(r.died.s)} s, ${r.begun === 0 ? 'without an attack' : floorOf(r) ? 'having attacked from the floor' : 'having attacked only at other times'}`);
const HELD_PARTS: HeldPart[] = ['UP', 'FIGHT', 'STEPS'];
const stuckReds = (r: Out) => r.reds.filter((q) => q.still.long.length > 0);
const reachedN = (r: Out) => r.reds.filter((q) => q.reached).length;

function line(side: Side, r: Out): string {
  return [
    `PCL2 ${side}`, `seed ${r.seed}`, r.end.toUpperCase(), `lag ${r.lag}`, `woke ${r.woken} of ${REDS.length}`, `on the landing at ${r.upAt < 0 ? 'never' : `${num(r.upAt)} s`}`,
    `WAKE ${num(r.secs.WAKE)} s, UP ${num(r.secs.UP)} s, FIGHT ${num(r.secs.FIGHT)} s, STEPS ${num(r.secs.STEPS)} s`,
    ...r.reds.flatMap((q) => [
      `${q.id}: reached ${cameText(q.reached)}`, `he on the landing or the stair ${cameText(q.either)}`, first(q), `attacks ${q.begun}, from the floor ${counts(q.floor)}`,
      `cut down climbing or up there before an attack from there ${cut(q) ? `YES, at ${q.died!.at} (${q.role})` : 'no'}`, `attacks from up there ${q.begunUp}, ${num(q.upS)} s up there or on the edge`,
      `killed before any attack ${mute(q) ? `YES, at ${q.died!.at}` : 'no'}`, `stuck ${spells(q.still.long)}, longest under ${STUCK_S} s ${spell(q.still.under)}`,
      `over the edge ${q.edge.n}${q.edge.n ? `, deepest ${num(q.edge.deepest)} m` : ''}`,
    ]),
    `he: held ${HELD_PARTS.map((p) => `${p} ${spell(r.held[p])}`).join(', ')}`, `shaking ${r.shaking.length}${r.shaking.length ? ` (${r.shaking.join('; ')})` : ''}`,
    `rolls begun up there ${r.rolls.begun}, stopped by ${KINDS.map((k) => `${k} ${tally(r.rolls.stopped[k])}`).join('; ')}`, `over the edge ${tally(r.rolls.edge)}`,
    `free rolls ${tally(r.rolls.free)}, a roll's length ${num(r.rolls.length, 2)} m ${r.rolls.measured ? '(their median)' : '(the tuning\'s)'}`,
    `falls ${r.falls.length}, out of a roll ${r.falls.filter((f) => f.roll).length}${r.falls.length ? ` (${r.falls.map((f) => `${num(f.s)} s ${f.at}`).join('; ')})` : ''}`,
    `up there ${num(r.fightS ? (100 * r.fightUp) / r.fightS : NaN, 0)} % of the FIGHT`, `hearts lost ${r.lost}, up there ${r.lostUp}, by ${counts(r.by)}${r.healed ? `, healed ${r.healed}` : ''}`, `dead ${yes(r.end === 'died')}`,
    `gate ${GATE} ${r.gateAt < 0 ? 'never opened' : r.early ? `OPENED at ${num(r.gateAt)} s OVER THE LIVING` : `opened ${num(r.gateAt - r.lastDeath, 2)} s after the last death`}`,
    `notes: ${r.notes.join('; ') || 'none'}`, `gate warnings: ${r.warnings.join('; ') || 'none'}`,
  ].join(' | ');
}
function summary(side: Side, rs: Out[]): string {
  const seeds = (f: (r: Out) => string | false) => { const a = rs.map((r) => ({ r, s: f(r) })).filter((x) => x.s !== false); return `${a.length}${a.length ? ` (${a.map((x) => `seed ${x.r.seed}${x.s ? ` ${x.s}` : ''}`).join('; ')})` : ''}`; };
  const all = (of: (r: Rolls) => Tally) => tally({ n: sum(rs.map((r) => of(r.rolls).n)), hit: sum(rs.map((r) => of(r.rolls).hit)) });
  const lost = rs.map((r) => r.lost), sec = (p: Part) => `${p} ${num(med(rs.map((r) => r.secs[p]).filter((s) => s > 0)))} s`;
  return [
    `PCL2 SUM ${side}`, `runs ${rs.length}`, `all four woken ${rs.filter((r) => r.woken === REDS.length).length}`,
    ...REDS.flatMap((id, k) => {
      const of = (r: Out) => r.reds[k], came = rs.map((r) => of(r).reached).filter((c): c is Came => c !== null), either = rs.map((r) => of(r).either).filter((c): c is Came => c !== null && Number.isFinite(c.s));
      return [
        `${id}: reached him on the landing in ${came.length}, median ${num(med(came.map((c) => c.s)))} s, not ${seeds((r) => !of(r).reached && first(of(r)))}`,
        `he on the landing or the stair ${either.length}, median ${num(med(either.map((c) => c.s)))} s`,
        `died first, having attacked from the floor ${rs.filter((r) => !of(r).reached && of(r).died && floorOf(of(r)) > 0).length}`,
      ];
    }),
    `ALL FOUR reached him ${seeds((r) => reachedN(r) === REDS.length && '')}`,
    `somebody stuck over ${STUCK_S} s ${seeds((r) => stuckReds(r).length > 0 && stuckReds(r).map((q) => `${q.id} ${spells(q.still.long)}`).join(', '))}`,
    `somebody killed with him up there before any attack ${seeds((r) => r.reds.some(mute) && r.reds.filter(mute).map((q) => `${q.id} at ${q.died!.at}`).join(', '))}`,
    `cut down climbing or up there before an attack from there ${sum(rs.map((r) => r.reds.filter(cut).length))} of ${sum(rs.map((r) => r.reds.filter((q) => q.died).length))} dead, climbing ${sum(rs.map((r) => r.reds.filter((q) => cut(q) && q.role === 'climb').length))}; runs with one or more ${seeds((r) => r.reds.some(cut) && r.reds.filter(cut).map((q) => q.id).join(' '))}`,
    `came near the edge (${NEAR_EDGE} m in plan, feet at most ${NEAR_DOWN} m under the landing) or up ${REDS.map((id, k) => `${id} ${rs.filter((r) => r.reds[k].nearS > 0).length}`).join(', ')}, together ${sum(rs.map((r) => r.reds.filter((q) => q.nearS > 0).length))} of ${rs.length * REDS.length}`,
    `died there without an attack from up there ${sum(rs.map((r) => r.reds.filter((q) => q.died?.up && q.died.near && q.begunUp === 0).length))} of ${sum(rs.map((r) => r.reds.filter((q) => q.died).length))} dead`,
    `died without any attack in the whole fight ${seeds((r) => r.reds.some((q) => q.died && q.begun === 0) && r.reds.filter((q) => q.died && q.begun === 0).map((q) => q.id).join(' '))}`,
    `CLIMBED AT ITS FACE OR CAME UP ${REDS.map((id, k) => `${id} ${rs.filter((r) => r.reds[k].upS > 0).length}`).join(', ')}, together ${sum(rs.map((r) => r.reds.filter((q) => q.upS > 0).length))} of ${rs.length * REDS.length}; attacks from up there ${sum(rs.flatMap((r) => r.reds.map((q) => q.begunUp)))}`,
    `attacks from the floor ${sum(rs.flatMap((r) => r.reds.map(floorOf)))}`, `reds over the edge ${sum(rs.flatMap((r) => r.reds.map((q) => q.edge.n)))}, deepest ${num(Math.max(0, ...rs.flatMap((r) => r.reds.map((q) => q.edge.deepest))))} m`,
    `he: held over ${HELD_S} s ${seeds((r) => { const a = HELD_PARTS.filter((p) => r.held[p].s > HELD_S); return a.length > 0 && a.map((p) => `${p} ${spell(r.held[p])}`).join(', '); })}`,
    `shaking ${seeds((r) => r.shaking.length > 0 && r.shaking.join(', '))}`,
    `falls ${sum(rs.map((r) => r.falls.length))}, out of a roll ${sum(rs.map((r) => r.falls.filter((f) => f.roll).length))}`,
    `rolls begun up there ${sum(rs.map((r) => r.rolls.begun))}, stopped by ${KINDS.map((k) => `${k} ${all((q) => q.stopped[k])}`).join('; ')}`, `over the edge ${all((q) => q.edge)}`, `free rolls ${all((q) => q.free)}`,
    `deaths ${seeds((r) => r.end === 'died' && '')}`, `hearts lost median ${num(med(lost))}, mean ${num(sum(lost) / rs.length, 2)}, worst ${Math.max(...lost)}, up there ${sum(rs.map((r) => r.lostUp))} of ${sum(lost)}`,
    `up there ${num((100 * sum(rs.map((r) => r.fightUp))) / sum(rs.map((r) => r.fightS)), 0)} % of the FIGHT`, `seconds, median: ${(['WAKE', 'UP', 'FIGHT', 'STEPS'] as Part[]).map(sec).join(', ')}, in all ${num(med(rs.map((r) => sum(Object.values(r.secs)))))} s`,
    `STEPS finished ${rs.filter((r) => r.end === 'steps done').length} of ${rs.filter((r) => r.secs.STEPS > 0).length} begun, not ${seeds((r) => r.secs.STEPS > 0 && r.end !== 'steps done' && `${r.end}: ${r.notes.join('; ')}`)}`,
    `time over ${seeds((r) => r.end === 'time over' && '')}`, `gate ${GATE} opened over the living ${seeds((r) => r.early && '')}`,
  ].join(' | ');
}
/** Seed by seed, the new level against the old one. */
function pairs(now: Out[], old: Out[]): string {
  const tell = (r: Out) => `lost ${r.lost}, dead ${yes(r.end === 'died')}, reached ${reachedN(r)}, stuck ${stuckReds(r).map((q) => q.id).join(' ') || 'no'}`;
  const both = now.flatMap((p) => { const q = old.find((r) => r.seed === p.seed); return q ? [{ p, q }] : []; });
  return ['PCL2 PAIRS', `seeds ${both.length}, each new / old`, ...both.map(({ p, q }) => `seed ${p.seed}: ${tell(p)} / ${tell(q)}`)].join(' | ');
}

describe('the first court\'s four fight him on the landing before gate 11 (MEASURE=1)', () => {
  const on = ENV.MEASURE === '1' ? it : it.skip, N = Number(ENV.LAND_SEEDS ?? 20), from = Number(ENV.LAND_FROM ?? 1);
  const all: Record<Side, Out[]> = { new: [], old: [] };
  for (const side of ['new', 'old'] as Side[])
    on(side, { timeout: 7_200_000 }, () => {
      for (let k = 0; k < N; k++) {
        const r = run(side, from + k, ENV.LAND_TRACE === '1');
        all[side].push(r);
        console.log(line(side, r));
      }
      console.log(summary(side, all[side]));
      expect(all[side].filter((r) => r.end !== ''), 'runs that ended with a result').toHaveLength(N);
      expect(all[side].filter((r) => r.early).map((r) => r.seed), `seeds in which gate ${GATE} opened over the living`).toEqual([]);
    });
  on('new against old', { timeout: 7_200_000 }, () => console.log(pairs(all.new, all.old)));
});
