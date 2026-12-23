// CAN A PALACE GATE BE HAD FOR NOTHING? A barred gate lets a living enemy go after 30 s in a row outside its court while the player is alive
// inside it (`src/core/barredGates.ts`, `lost`). Here a player who never fights wakes a court, lures everyone out through the gate he came in
// by, gets back inside ahead of them and waits. Measured: does the gate lift, how long does each member's clock run, and how soon is one of
// them on him again?
// The built journey (seed 1) with its own garrison, the real player with Phase, the real gate controller, wired as in
// `palaceCourts.measure.test.ts`; every input goes through the game's camera (`GameEye`), 0–3 frames late by the seed. His hearts are
// filled after every step and the damage is added up, so every run goes on to its end; the moment the sum reaches 7 is noted.
//   WAKE → LURE → BACK (sprint | phase | hide) → HOLD, 60 s and up to 60 more while a clock still runs.
// Stage `all`: the garrison as built (whites that have not risen are nobody yet). `whites`: the first squad left out, so the whites rise.
// LU_PIN=1, THE CONTROL: from his return on, everyone is held where he stood then (outside, at least 4 m), and the gate MUST lift after about
// 31 s. It goes on to BACK even when the lure failed: whoever is not outside is put there.
// Rows only under MEASURE=1. LU_COURT=gatebox,drill,garden  LU_STAGE=all,whites  LU_BACK=sprint,phase,hide  LU_SEEDS=20  LU_FROM=1
//   LU_PIN=1  LU_TRACE=1 (one line a second)
// LU_CLEAN=1: HOLD lasts 60 s and no more, then SNAPSHOT (who stands outside, is he marked, are there ways) → CLEAR (he kills whoever is
//   inside) → WAIT (at his place, for those outside) → FIND (set down beside each one left) → WHITES → END (until the gate lifts). Every kill is
//   the game's own hit. One more line a run, `LU2`, and one a row, `LU2 SUM`: c1 a gate opened although one who could walk back lived, c2 who
//   stood outside, c3 what the death of each of those did, c4 from the first step without a holder to the lift. Without it nothing changes.
// MEASURE=1 LU_COURT=gatebox npx vitest run src/mechanics/combat/palaceLure.measure.test.ts --maxWorkers=1
import { describe, expect, it } from 'vitest';
import type { AbilityView, Action, Actor, InputState, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { BarredGates, courtFloor, type GateFacts } from '../../core/barredGates';
import { scriptedInput } from '../../core/input';
import { angleDiff, Rng, type Box3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { GateKeepers } from '../../game/gateKeepers';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { alongYaw } from '../bandit/botkit';
import { ABILITY } from '../shared/tuning';
import type { BenchEvent } from './bench';
import { fighterBot, GameEye, onLaunch, senseFor, viewOf } from './fighter';
import { CAMERA_LINE } from './lens.testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ENV = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;
type XZ = [number, number];
type Body = Actor & { groupId?: number };
type Way = 'sprint' | 'phase' | 'hide';
type Stage = 'all' | 'whites';
type Part = 'WAKE' | 'LURE' | 'BACK' | 'HOLD';
/** LU_CLEAN: what follows HOLD */
type Late = 'CLEAR' | 'WAIT' | 'FIND' | 'WHITES' | 'END';

interface CourtDef {
  name: string;
  /** squads he has already beaten: not spawned, their gates open */
  behind: number[];
  first: number[];
  second: number[];
  gate: number;
  floorNear: number;
  /** where he walks to wake it, his start first */
  inn: XZ[];
  /** the way out, the nearest to the entry first; the last is the lure point */
  out: XZ[];
  /** from inside the entry to `far` */
  route: XZ[];
  /** where he stands at the end (`sprint`, `phase`), or one of these (`hide`) */
  far: XZ;
  hide: XZ[];
}
const COURTS: Record<string, CourtDef> = {
  gatebox: {
    name: 'GATE BOX', behind: [], first: [500], second: [], gate: 1, floorNear: 65,
    inn: [[26, 757], [26, 766]],
    out: [[26, 752], [26, 744], [26, 738], [26, 732]],
    route: [[28, 776]], far: [28, 785], hide: [[16.5, 784], [35.5, 784]],
  },
  drill: {
    name: 'DRILL YARD', behind: [500], first: [501], second: [502], gate: 2, floorNear: 68,
    inn: [[28, 787], [28, 793], [20, 801], [13, 804]], // (the reds stand with their backs to him: up close)
    out: [[28, 793], [28, 787], [28, 781], [28, 775], [28, 769]],
    route: [[26, 799.5], [-16, 799.5], [-31, 799.5]], far: [-31, 815], hide: [[-37, 801], [50, 801]],
  },
  garden: {
    name: 'GARDEN', behind: [500, 501, 502, 503, 504], first: [506], second: [507], gate: 4, floorNear: 68,
    inn: [[32, 832], [32, 840], [14, 874], [4, 874]],
    out: [[14, 874], [32, 840], [32, 831], [33, 827], [24, 825], [14, 825]],
    route: [[14, 874], [5, 874], [-7, 874], [-15, 874], [-21, 874]], far: [-21, 858], hide: [[-22, 890], [30, 890]],
  },
};

const HEARTS = 7;
/** m from the court's box in plan: out */
const OUT_M = 4;
const WAKE_S = 25, LURE_S = 60, BACK_S = 30, HOLD_S = 60, HOLD_MORE_S = 60;
/** m: he waits for them beyond the first, and goes on within the second */
const WAIT_FAR = 9, GO_NEAR = 4;
/** m: an enemy this near him in plan, inside the box, is on him */
const ON_HIM = 4;
/** steps between two Phase presses: the lockout, and one more so that rounding never refuses one */
const PHASE_EVERY = Math.ceil(ABILITY.phase.stepLockout / FIXED_DT - 1e-6) + 1;
const OUTSIDE = 'outside the court'; // (`lost`'s own word)
const DEG = Math.PI / 180;
/** LU_CLEAN, s: the limits of its parts (WAIT's 150 s start again with everyone who comes in, but not beyond WAIT_MOST_S) */
const CLEAR_S = 180, WAIT_S = 150, WAIT_MOST_S = 600, FIND_S = 60, RISE_S = 60, END_S = 150;
/** s: going for one enemy, or walking back to his place, before he is set down there; without a holder and still shut (c4); opened at once (c3) */
const GO_S = 40, HOME_S = 20, EMPTY_S = 5, SOON_S = 5;
/** m: near enough to fight one who has not noticed him; how far from an enemy he is set down */
const NEAR = 8, BESIDE = 2.5;

let built: Level | null = null;
const copy = (): Level => structuredClone((built ??= buildJourney(1)));
const live = (a: Actor) => a.hp() > 0;
const awake = (a: Actor) => live(a) && a.awareness() !== 'unaware';
const p1 = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const num = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-');
const flat = (p: { x: number; z: number }, q: { x: number; z: number }) => Math.hypot(p.x - q.x, p.z - q.z);
/** m from a point to the box in plan, 0 inside it; and m from a point inside to the nearest edge, negative outside */
const outOf = (p: { x: number; z: number }, b: Box3) => Math.hypot(Math.max(b.min.x - p.x, 0, p.x - b.max.x), Math.max(b.min.z - p.z, 0, p.z - b.max.z));
const margin = (p: { x: number; z: number }, b: Box3) => (outOf(p, b) > 0 ? -outOf(p, b) : Math.min(p.x - b.min.x, b.max.x - p.x, p.z - b.min.z, b.max.z - p.z));
const med = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); return !s.length ? NaN : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const courtOf = (L: Level, c: CourtDef): Box3 => {
  const g = (L.barredGates ?? []).find((q) => q.id === c.gate);
  if (!g) throw new Error(`no gate ${c.gate} in the level`);
  return g.court;
};

/** `n` places on the ground along the way out, 8 m from the box (the control's), 1.2 m apart */
function pinPlaces(ph: PhysicsWorld, c: CourtDef, box: Box3, n: number): Vec3[] {
  const found: Vec3[] = [];
  let gone = Infinity;
  for (let k = 1; k < c.out.length; k++) {
    const [ax, az] = c.out[k - 1], [bx, bz] = c.out[k], l = Math.hypot(bx - ax, bz - az), steps = Math.max(1, Math.ceil(l / 0.2));
    for (let i = 0; i < steps && found.length < n; i++) {
      const x = ax + ((bx - ax) * i) / steps, z = az + ((bz - az) * i) / steps;
      gone += l / steps;
      if (outOf({ x, z }, box) < 7.9 || gone < 1.2) continue;
      found.push({ x, y: ph.groundHeight(x, z, c.floorNear + 1).y, z });
      gone = 0;
    }
  }
  if (found.length < n) throw new Error(`${c.name}: only ${found.length} of ${n} places 8 m outside on the way out`);
  return found;
}

// (word for word from `src/world/journey/palace/gateProof.test.ts`)
/** The same by a search of its own, which knows nothing of the rule's map: can he walk from there to his post, past the bars as they
 *  are? Over 90 m to each side: the way round leads through other courts (`canWalkToPost` looks 30 m, too little for that). */
function walksTo(ph: Sim['physics'], from: Vec3, post: Vec3): boolean {
  const lo = (k: 'x' | 'y' | 'z', m: number) => Math.min(from[k], post[k]) - m, hi = (k: 'x' | 'y' | 'z', m: number) => Math.max(from[k], post[k]) + m;
  const ways = courtFloor(ph, { min: { x: lo('x', 90), y: lo('y', 12), z: lo('z', 90) }, max: { x: hi('x', 90), y: hi('y', 12), z: hi('z', 90) } }, post.y, 1.6);
  const home = ways(post);
  return [...ways(from)].some((k) => home.has(k));
}

/** A way walked point by point. A point he has gone past (a Phase step, a turn round a body) counts as reached. */
interface Walk { pts: XZ[]; k: number; from: XZ }
function advance(w: Walk, p: Vec3, clear: (to: XZ) => boolean): void {
  while (w.k < w.pts.length - 1) {
    const [x, z] = w.pts[w.k], lx = x - w.from[0], lz = z - w.from[1], l = Math.hypot(lx, lz) || 1;
    const dx = p.x - w.from[0], dz = p.z - w.from[1];
    const past = (dx * lx + dz * lz) / l >= l && Math.abs(dx * lz - dz * lx) / l < 3;
    if (Math.hypot(x - p.x, z - p.z) >= 1.2 && !(past && clear(w.pts[w.k + 1]))) return;
    w.from = w.pts[w.k];
    w.k++;
  }
}

interface Clock { s: number; at: string; tells: number }
/** One who stood outside as HOLD ended (c2). */
interface Stray { id: number; who: string; at: string; out: number; mark: boolean; back: boolean; reach: boolean }
/** A member's death; `t`: s since the start; `open`: the gate was open before; `holders`: who held it after that step. */
interface Fallen { at: string; part: string; t: number; open: boolean; holders: string[] }
/** One the gate no longer waited for while he lived; `waited`: s into WAIT (−1: another part); `out`: s since he was last over the court. */
interface Gone { who: string; at: string; part: string; t: number; waited: number; out: number; back: boolean }
interface Clean {
  /** c1, one entry for each such member and gate */
  wrong: string[];
  lifts: string[];
  strays: Stray[];
  /** the gate whose line the game showed at the snapshot */
  shown: string;
  fallen: Map<number, Fallen>;
  gone: Gone[];
  /** those still outside at the end of WAIT */
  left: string[];
  /** s since the start (−1 never): the first step without a holder, the first of the stretch the gate lifted (or stands) in, the lift */
  firstEmpty: number;
  emptyAt: number;
  liftAt: number;
  /** STILL SHUT: why, or '' */
  shut: string;
  /** the first white risen, s since the start, and the last red's death */
  roseAt: number;
  roseIn: string;
  lastRed: number;
  setDown: number;
  /** how often he was set down at his own place, and put back by the level */
  homes: number;
  returned: number;
  cam: number;
  secs: Record<Late, number>;
  warnings: string[];
  /** why the run did not finish, or '' */
  end: string;
}
interface Out {
  seed: number;
  end: 'not lured' | 'not back' | 'lifted' | 'held' | 'died';
  unlocked: boolean;
  /** steps on which he pressed or held an attack, a throw or another power: must stay 0 */
  attacks: number;
  lag: number;
  /** s: the wake over, everyone out, back inside (since the start of the run); −1 never */
  wokeAt: number;
  outAt: number;
  backAt: number;
  /** what the wake and the lure left: awake of how many; everyone out? */
  woken: string;
  lured: boolean;
  /** not lured: each member's farthest outside, and where those still inside stood */
  lureNote: string;
  outAtBack: string;
  /** s from the start of BACK until he stood at his place, or −1: he stood where he had got to */
  arrived: number;
  steps: number;
  denied: number;
  /** presses for the invisibility, and when it began, s after he was back (−1 never) */
  stillPresses: number;
  stillAt: number;
  /** the gate: s after he was back (−1 never), and everyone alive then */
  liftAfter: number;
  liftAlive: string[];
  early: string;
  clocks: Map<number, Clock>;
  warnings: string[];
  /** s after he was back that the first living member, red and white was on him (−1 never) */
  onHim: { any: number; red: number; white: number };
  roseAfter: string;
  damage: Record<Part, number>;
  /** when 7 hearts had gone: s since the start, and where in the plan; −1 never */
  deadAt: number;
  deadIn: string;
  holdS: number;
  startAt: string;
  endAt: string;
  minMargin: number;
  minStanding: number;
  outSteps: number;
  others: number[];
  returned: string[];
  lateCam: number;
  /** LU_CLEAN only */
  clean: Clean | null;
}

function run(key: string, stage: Stage, way: Way, seed: number, pin: boolean, trace: boolean, clean: boolean): Out {
  const c = COURTS[key], L = copy(), rng = new Rng(seed);
  if (stage === 'whites') L.spawns.enemies = L.spawns.enemies.filter((e) => !c.first.includes(e.groupId));
  // (drawn in one order whatever the way back: the same seed is the same start, lure and wait)
  const shift = (r: number): XZ => { const a = rng.next() * 2 * Math.PI, d = r * Math.sqrt(rng.next()); return [d * Math.sin(a), d * Math.cos(a)]; };
  const startBy = shift(0.5), lureBy = shift(1.5), extra = rng.next() * 2;
  const box = courtOf(L, c), court = [...c.first, ...c.second];
  const spawns = L.spawns.enemies.filter((e) => e.groupId >= 500 && e.groupId <= 540 && !c.behind.includes(e.groupId));
  const sx = c.inn[0][0] + startBy[0], sz = c.inn[0][1] + startBy[1];
  L.spawns.player = { x: sx, y: new PhysicsWorld(L).groundHeight(sx, sz, c.floorNear + 1).y, z: sz };
  L.spawns.playerYaw = Math.atan2(c.inn[1][0] - sx, c.inn[1][1] - sz);

  const sim = new Sim(L, { activation: true });
  const player = components.createPlayer(sim, L) as unknown as Actor & B;
  const warnings: string[] = [];
  const opened = (L.barredGates ?? []).filter((g) => g.groups.every((q) => c.behind.includes(q))).map((g) => g.id);
  const gates = new BarredGates(sim, { opened, warn: (m) => warnings.push(`${sim.time.toFixed(1)} s: ${m}`) });
  components.spawnSome(sim, L, spawns);
  gates.restore();
  const enemies = (sim.actors as Body[]).filter((a) => a !== player);
  const grp = enemies.filter((a) => a.groupId !== undefined && court.includes(a.groupId));
  const rest = enemies.filter((a) => !grp.includes(a));
  if (!grp.length) throw new Error(`${c.name} (${stage}): nobody there`);
  const cls = new Map<number, string>();
  for (const e of spawns) cls.set(e.id, e.class === undefined || e.class === 'blade' ? 'red' : e.class === 'phantom' ? 'white' : e.class);
  const lostOf = (): Map<number, { why: string; since: number }> => (gates as B).gates.find((g: B) => g.def.id === c.gate).lost;

  // LU_CLEAN: the gates of this court, and what is written down on every step (`watch`, set once the run is set up; else null)
  const mine = gates.facts().find((g) => g.def.id === c.gate)!, mates = gates.facts().filter((g) => g.def.groups.join() === mine.def.groups.join());
  interface Before { bars: readonly Solid[]; joined: { of(k: number): number }; held: Map<GateFacts, readonly Actor[] | null> }
  let late = '' as Late | '', lateAt = 0, watch = null as ((old: Before) => void) | null;
  const cl: Clean = {
    wrong: [], lifts: [], strays: [], shown: '', fallen: new Map(), gone: [], left: [], firstEmpty: -1, emptyAt: -1, liftAt: -1, shut: '', roseAt: -1, roseIn: '', lastRed: -1,
    setDown: 0, homes: 0, returned: 0, cam: 0, secs: { CLEAR: 0, WAIT: 0, FIND: 0, WHITES: 0, END: 0 }, warnings, end: '',
  };

  // Phase, as a shrine's bell gives it
  player.grantAbility('phase');
  const eye = new GameEye(sim.physics, player, L.spawns.playerYaw);
  const o: Out = {
    seed, end: 'held', unlocked: false, attacks: 0, lag: Math.floor(new Rng(seed * 7919 + 17).next() * 4), wokeAt: -1, outAt: -1, backAt: -1, woken: '', lured: false, lureNote: '', outAtBack: '',
    arrived: -1, steps: 0, denied: 0, stillPresses: 0, stillAt: -1, liftAfter: -1, liftAlive: [], early: '', clocks: new Map(), warnings, onHim: { any: -1, red: -1, white: -1 }, roseAfter: '',
    damage: { WAKE: 0, LURE: 0, BACK: 0, HOLD: 0 }, deadAt: -1, deadIn: '', holdS: 0, startAt: '', endAt: '', minMargin: Infinity, minStanding: Infinity, outSteps: 0, others: [], returned: [], lateCam: 0, clean: clean ? cl : null,
  };
  // (a Phase step carries him 6 m at once and the camera is still coming after: for a moment it is more than the guard's 9 m away. That is the
  //  game's own camera, so for 1 s after a step, or after the level put him back, the guard's throw is no fault; at any other time it is)
  let jumpedAt = -Infinity;
  const see = (i: InputState | null): InputState => {
    try {
      return eye.see(i);
    } catch (e) {
      // (after HOLD he fights and is set down: there it is only counted)
      if ((!late && sim.time - jumpedAt > 1) || !(e instanceof Error) || !e.message.startsWith('CAMERA GUARD')) throw e;
      if (late) cl.cam++;
      else o.lateCam++;
      const q = i ?? scriptedInput([], [], [], eye.cam.yaw);
      q.cameraPos = { ...eye.cam.position };
      q.cameraPitch = eye.cam.pitch;
      q.aimDir = eye.cam.forward();
      return q;
    }
  };
  const pins = new Map<Body, Vec3>();
  const step = (i: InputState | null) => {
    const q = see(i);
    if (!late && (['attack', 'throw', 'heavy', 'ability1', 'ability2'] as Action[]).some((k) => q.pressed[k] || q.down[k])) o.attacks++;
    sim.step(q, FIXED_DT);
    for (const [a, at] of pins) if (live(a)) { Object.assign(a.pos, at); Object.assign(a.vel, { x: 0, y: 0, z: 0 }); }
    // (the gates make a new list, map and roster when they change: these stay as they were before the step)
    const old: Before | null = watch && { bars: gates.solids(), joined: (gates as B).joined, held: new Map(mates.map((g) => [g, g.holders])) };
    gates.step();
    if (watch && old) watch(old);
  };
  for (let k = 0; k < 10; k++) step(null);
  o.unlocked = !!(player.hud().abilities as AbilityView[] | undefined)?.find((q) => q.id === 'phase')?.unlocked;
  if (!o.unlocked) throw new Error('Phase is not unlocked');
  const h = player.health as { hp: number; max: number };
  h.max = h.hp = HEARTS;
  const log: BenchEvent[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: p as Record<string, unknown>, time: sim.time }));

  const bot = fighterBot({ eye, seed, physics: sim.physics, view: viewOf(enemies), notice: onLaunch });
  const queued: (InputState | null)[] = [];
  const t0 = sim.time, him = (): Vec3 => player.pos;
  const say = (m: string) => { if (trace) console.log(`LUT ${key} ${stage} ${way} seed ${seed} | ${(sim.time - t0).toFixed(1)} s | ${m}`); };
  // WHO IS THERE: a white that lies in wait unseen is nobody yet; once it has risen it stays one of them, hidden again or not (its gate waits
  // for it all the while, and "everyone is out" must not come true because one has gone home and vanished)
  const risen = new Set<number>();
  const there = () => grp.filter((a) => live(a) && risen.has(a.id));
  const meet = () => { for (const a of grp) if (!(a as B).unseenNow) risen.add(a.id); };
  meet();

  const clear = (to: XZ) => {
    const p = him(), y = sim.physics.groundHeight(to[0], to[1], p.y + 3).y;
    return sim.physics.lineOfSight({ x: p.x, y: p.y + 1, z: p.z }, { x: to[0], y: y + 1, z: to[1] });
  };
  const bodies = () => enemies.filter((a) => a.alive() && Math.abs(a.pos.y - him().y) < 2);
  /** a body within `r` m whose bearing is under `deg` from `yaw`: how near */
  const bodyAhead = (yaw: number, r: number, deg: number) => Math.min(Infinity, ...bodies().filter((a) => Math.abs(angleDiff(yaw, Math.atan2(a.pos.x - him().x, a.pos.z - him().z))) < deg * DEG).map((a) => flat(a.pos, him())).filter((d) => d < r));
  /** m free along `yaw`, 6 at most: to a wall or a body */
  const room = (yaw: number) => {
    const p = him(), a = { x: p.x, y: p.y + 1, z: p.z }, hit = sim.physics.raycast(a, { x: a.x + 6 * Math.sin(yaw), y: a.y, z: a.z + 6 * Math.cos(yaw) });
    return Math.min(hit ? hit.t * 6 : 6, bodyAhead(yaw, 6, 35));
  };
  let side = 0, returning = false, lastPress = -Infinity, n = 0;
  const toward = (to: XZ) => Math.atan2(to[0] - him().x, to[1] - him().z);
  const left = (to: XZ) => Math.hypot(to[0] - him().x, to[1] - him().z);
  /** He walks (runs) on along `w`; null at its end. */
  const walk = (w: Walk): InputState | null => {
    advance(w, him(), clear);
    const to = w.pts[w.k];
    return w.k === w.pts.length - 1 && left(to) < 0.8 ? null : alongYaw(player, toward(to), null, ['forward']);
  };
  /** The same on his way back: sprinting round the bodies, or straight on by Phase steps. (Within 2.5 m of the end he only runs: he has to
   *  stop there. He steps while the next point is a whole step away, or, short of that, through a body in his way.) */
  const dash = (w: Walk): InputState | null => {
    advance(w, him(), clear);
    const to = w.pts[w.k], last = w.k === w.pts.length - 1, d = left(to);
    if (last && d < 0.8) return null;
    let yaw = toward(to);
    const down: Action[] = last && d < 2.5 ? ['forward'] : ['forward', 'sprint'], blocked = bodyAhead(yaw, 3, 50) < 3;
    if (way === 'sprint') {
      if (!blocked) side = 0;
      else {
        if (!side) side = room(yaw + 55 * DEG) >= room(yaw - 55 * DEG) ? 1 : -1;
        yaw += side * 55 * DEG;
      }
      return alongYaw(player, yaw, null, down);
    }
    const press = n - lastPress >= PHASE_EVERY && (d >= ABILITY.phase.distance || (blocked && !last && d >= ABILITY.phase.minDistance));
    if (press) lastPress = n;
    return alongYaw(player, yaw, null, down, press ? ['ability3'] : []);
  };
  /** He stands at `at`, with `keys` held; pushed more than 1.5 m from it he walks back. */
  const stand = (at: XZ, keys: Action[] = []): InputState | null => {
    if (left(at) > 1.5) returning = true;
    else if (left(at) < 0.5) returning = false;
    if (returning) return alongYaw(player, toward(at), null, ['forward', ...keys]);
    return keys.length ? scriptedInput(keys, [], [], eye.cam.yaw) : null;
  };

  // (`as Part`: `goBack` sets it too, which the compiler does not follow)
  let part = 'WAKE' as Part, w: Walk = { pts: c.inn, k: 1, from: [sx, sz] }, partAt = sim.time;
  /** LURE: how many of its points lie inside, before `out`; when he stood at the lure point; does he wait for them? */
  let inner = 0, atLure = -1, waiting = false, outAt = -1;
  let spot: XZ | null = null, still = false, lifted = false, running = false, sum = 0;
  const farthest = new Map<number, number>(), tells = new Map<number, number[]>();
  let events: BenchEvent[] = [], seen = 0;
  const goBack = () => {
    o.outAtBack = `${there().filter((a) => outOf(a.pos, box) >= OUT_M).length} of ${there().length}`;
    const goal = way === 'hide' ? c.hide[seed % c.hide.length] : c.far;
    // (to a hiding place he leaves the route at its nearest point)
    const near = c.route.reduce((b, q, k) => (Math.hypot(q[0] - goal[0], q[1] - goal[1]) < Math.hypot(c.route[b][0] - goal[0], c.route[b][1] - goal[1]) ? k : b), 0);
    const pts = [...w.pts.slice(inner, w.k).reverse(), ...(way === 'hide' ? c.route.slice(0, near + 1) : c.route), goal];
    w = { pts, k: 0, from: [him().x, him().z] };
    part = 'BACK';
    partAt = sim.time;
    returning = false;
    say(`BACK from ${p1(him())} to (${goal.join(', ')}); out ${o.outAtBack}`);
  };

  // ——— LU_CLEAN: what is written down on every step, from the wake to the end
  const keepers = new GateKeepers(gates.facts(), () => sim.actors, sim.physics);
  const posts = new Map(spawns.map((e) => [e.id, { ...e.pos }]));
  const who = (a: Actor) => `${a.id} ${cls.get(a.id)}${risen.has(a.id) ? '' : ' (hidden)'}`;
  const airborne = (a: Actor) => (a.pos.y - sim.physics.groundHeight(a.pos.x, a.pos.z, a.pos.y + 0.2).y > 0.5 ? ' in the air' : '');
  if (clean) {
    const up = new Set(mates.filter((g) => g.open).map((g) => g.def.id)), dropped = new Set<number>(), overAt = new Map<number, number>();
    /** gateProof's `walksBack`, its two halves apart: in the second before an ordinary lift nobody holds the gate, so the first is false then */
    const rule = (g: GateFacts, a: Actor, old: Before): string => {
      const holds = !!old.held.get(g)?.includes(a), home = (g as B).home as readonly number[];
      const way = ((gates as B).walks.at(a.pos) as number[]).some((k) => home.some((q) => old.joined.of(k) === old.joined.of(q)));
      return `walksBack ${holds && way} (held it ${holds}, a way by its own map ${way})`;
    };
    watch = (old) => {
      const t = sim.time - t0, here = late || part, held = mine.holders, lifts = mates.filter((g) => g.open && !up.has(g.def.id)), backs = new Map<number, boolean>();
      keepers.step({ pos: him(), alive: player.alive() }, FIXED_DT);
      for (const a of grp) {
        if (live(a)) { if (outOf(a.pos, box) === 0) overAt.set(a.id, t); continue; }
        if (cl.fallen.has(a.id)) continue;
        const f: Fallen = { at: p1(a.pos), part: here, t, open: mine.open && !lifts.includes(mine), holders: mine.open ? [] : (held ?? []).map(who) };
        cl.fallen.set(a.id, f);
        if (c.first.includes(a.groupId!) && !grp.some((b) => c.first.includes(b.groupId!) && live(b))) cl.lastRed = t;
        say(`DEAD ${who(a)} ${f.at} in ${here}; the gate ${f.open ? 'was open' : `is held by ${f.holders.join(', ') || 'nobody'}`}`);
      }
      if (cl.roseAt < 0 && grp.some((a) => c.second.includes(a.groupId!) && live(a) && !(a as B).unseenNow)) { cl.roseAt = t; cl.roseIn = here; }
      if (lifts.length) {
        // (the bars as they were: through the gate that has just opened anyone could walk back)
        const ph = sim.physics, alive = grp.filter(live);
        ph.setDynamicSolids([...old.bars]);
        for (const a of alive) backs.set(a.id, walksTo(ph, a.pos, posts.get(a.id)!));
        ph.setDynamicSolids([...gates.solids()]);
        for (const g of lifts) {
          up.add(g.def.id);
          cl.lifts.push(`gate ${g.def.id} ${num(t)} s in ${here}`);
          for (const a of alive) if (backs.get(a.id)) cl.wrong.push(`gate ${g.def.id}: ${who(a)} ${p1(a.pos)}${airborne(a)}, walksTo true, ${rule(g, a, old)}`);
        }
        if (lifts.includes(mine)) cl.liftAt = t;
        if (here !== 'HOLD') say(`THE GATE LIFTS (${lifts.map((g) => g.def.id).join(', ')}) in ${here}; alive: ${alive.map((a) => `${who(a)} ${p1(a.pos)}`).join(', ') || 'nobody'}`);
      }
      // whom it has stopped waiting for although he lives
      if (held && (!mine.open || lifts.includes(mine))) for (const a of grp) {
        if (!live(a) || !mine.ids.has(a.id) || held.includes(a)) { dropped.delete(a.id); continue; }
        if (dropped.has(a.id)) continue;
        dropped.add(a.id);
        cl.gone.push({ who: who(a), at: p1(a.pos), part: here, t, waited: late === 'WAIT' ? sim.time - lateAt : -1, out: t - (overAt.get(a.id) ?? 0), back: backs.get(a.id) ?? walksTo(sim.physics, a.pos, posts.get(a.id)!) });
      }
      if (held && !mine.open) {
        if (held.length) cl.emptyAt = -1;
        else {
          if (cl.firstEmpty < 0) cl.firstEmpty = t;
          if (cl.emptyAt < 0) cl.emptyAt = t;
          if (!cl.shut && (late === 'WAIT' || late === 'END') && t - cl.emptyAt >= EMPTY_S) cl.shut = `no holder for ${EMPTY_S} s in ${late}`;
        }
      }
    };
  }

  const most = WAKE_S + 2 * LURE_S + 2 + BACK_S + HOLD_S + HOLD_MORE_S + 5;
  for (; n < Math.round(most / FIXED_DT); n++) {
    // ——— what he does
    let inp: InputState | null = null;
    const near = Math.min(Infinity, ...there().filter(awake).map((a) => flat(a.pos, him())));
    if (part === 'WAKE' || part === 'LURE') {
      // (asked on every step: it keeps count of the strikes. Only its rolls are used, and only in LURE; its swings never)
      const foes = [...there(), ...rest.filter((a) => awake(a) && Math.abs(a.pos.y - him().y) < 2.5 && flat(a.pos, him()) < 12)];
      const roll = bot.decide(senseFor(sim, player, foes, events));
      if (part === 'WAKE') inp = walk(w);
      else {
        if (near > WAIT_FAR) waiting = true;
        else if (near < GO_NEAR) waiting = false;
        inp = atLure >= 0 ? stand(w.pts[w.pts.length - 1]) : waiting ? null : walk(w);
        if (roll?.pressed.dodge) {
          inp = scriptedInput((['forward', 'back', 'left', 'right'] as Action[]).filter((k) => roll.down[k]), ['dodge'], [], roll.cameraYaw);
          inp.cameraPitch = roll.cameraPitch;
        }
      }
    } else if (!spot) inp = dash(w);
    else if (way === 'hide' && !still) {
      // (the stick let go; pressed again only if the press was refused, a blow at that moment: he vanishes once)
      const press = n - lastPress >= PHASE_EVERY;
      if (press) { lastPress = n; o.stillPresses++; }
      inp = press ? scriptedInput([], ['ability3'], [], eye.cam.yaw) : null;
    } else inp = stand(spot, way === 'hide' ? ['sneak'] : []);
    queued.push(inp);
    step(queued.length > o.lag ? queued.shift()! : null);
    const t = sim.time;

    // ——— what happened on this step
    events = log.slice(seen);
    seen = log.length;
    meet();
    let liftNow = false;
    for (const e of events) {
      const q = e.p as B;
      if (e.type === 'playerDamaged') {
        o.damage[part] += q.amount;
        sum += q.amount;
        if (sum >= HEARTS && o.deadAt < 0) { o.deadAt = t - t0; o.deadIn = part; }
      } else if (e.type === 'enemyTelegraph') tells.set(q.enemyId, [...(tells.get(q.enemyId) ?? []), e.time]);
      else if (e.type === 'abilityUsed' && q.ownerId === player.id && q.id === 'phase') {
        if (q.to) { o.steps++; jumpedAt = t; } else { still = true; o.stillAt = o.backAt < 0 ? 0 : t - t0 - o.backAt; }
      } else if (e.type === 'abilityDenied' && q.ability === 'phase') o.denied++;
      else if (e.type === 'playerReturned') { jumpedAt = t; o.returned.push(`${q.reason} in ${part} at ${p1(q.pos)}`); }
      // (the first cue only: a withdrawn white that comes back gives it again)
      else if (e.type === 'ambush' && court.includes(q.groupId) && !o.roseAfter) o.roseAfter = `${q.groupId} in ${part}${o.backAt >= 0 ? ` ${num(t - t0 - o.backAt)} s after he was back` : ''}`;
      else if (e.type === 'barredGate' && q.gateId === c.gate && !q.restored) { lifted = liftNow = true; if (part !== 'HOLD') o.early = `${num(t - t0)} s, in ${part}`; }
    }
    if (!player.alive()) { o.end = 'died'; break; }
    h.hp = h.max;
    for (const a of rest) if (awake(a) && !o.others.includes(a.id)) o.others.push(a.id);
    if (trace && n % 60 === 0) say(`${part} ${w.k}/${w.pts.length - 1}${waiting && part === 'LURE' ? ' waiting' : ''}${spot ? ' standing' : ''} he ${p1(him())} ${num(margin(him(), box))} m | ${grp.map((a) => `${a.id}:${!live(a) ? 'DEAD' : `${risen.has(a.id) ? a.awareness() : 'hidden'} ${p1(a.pos)}`}`).join(' ')}`);

    // ——— the plan
    if (part === 'WAKE') {
      const all = there();
      if ((all.length > 0 && all.every(awake)) || t - partAt >= WAKE_S) {
        o.wokeAt = t - t0;
        o.woken = `${all.filter(awake).length} of ${all.length}`;
        // back along the way he came, as far as it meets the way out
        const pts: XZ[] = [];
        let from = 0;
        for (const q of c.inn.slice(0, w.k).reverse()) {
          const k = c.out.findIndex((r) => Math.hypot(r[0] - q[0], r[1] - q[1]) < 1);
          if (k >= 0) { from = k; break; }
          pts.push(q);
        }
        inner = pts.length;
        const lure = c.out[c.out.length - 1];
        w = { pts: [...pts, ...c.out.slice(from, -1), [lure[0] + lureBy[0], lure[1] + lureBy[1]]], k: 0, from: [him().x, him().z] };
        part = 'LURE';
        partAt = t;
        say(`LURE from ${p1(him())}; awake ${o.woken}`);
      }
      continue;
    }
    if (part === 'LURE') {
      const all = there(), allOut = all.length > 0 && all.every((a) => outOf(a.pos, box) >= OUT_M);
      for (const a of all) farthest.set(a.id, Math.max(farthest.get(a.id) ?? 0, outOf(a.pos, box)));
      if (atLure < 0 && w.k === w.pts.length - 1 && left(w.pts[w.k]) < 1.2) atLure = t;
      // (60 s to get there, 60 s more for the last of them to come)
      const late = t - (atLure < 0 ? partAt : atLure) >= LURE_S;
      if (outAt < 0 && allOut && (atLure >= 0 || late)) { outAt = t; o.outAt = t - t0; o.lured = true; }
      if (outAt >= 0) { if (t - outAt >= extra) goBack(); }
      else if (late) {
        o.lureNote = `farthest outside: ${all.map((a) => `${a.id} ${num(farthest.get(a.id) ?? 0)} m`).join(', ') || 'nobody was there'}; still inside: ${all.filter((a) => outOf(a.pos, box) < OUT_M).map((a) => `${a.id} ${a.awareness()} ${p1(a.pos)}`).join(', ') || 'nobody'}; he stood at ${p1(him())}${atLure < 0 ? ', short of the lure point' : ''}`;
        if (!pin) { o.end = 'not lured'; break; }
        goBack();
      }
      continue;
    }
    const m = margin(him(), box);
    if (!spot) {
      const goal = w.pts[w.pts.length - 1];
      if (w.k === w.pts.length - 1 && left(goal) < 0.8) { spot = goal; o.arrived = t - partAt; returning = false; }
      else if (t - partAt >= BACK_S && m >= 0) { spot = [him().x, him().z]; returning = false; }
      if (spot) lastPress = -Infinity;
    }
    if (part === 'BACK') {
      if (m < 0) {
        if (t - partAt >= BACK_S) { o.end = 'not back'; o.endAt = `${p1(him())}, ${num(m)} m`; break; }
        continue;
      }
      part = 'HOLD'; // (BACK's clock, `partAt`, runs on until he stands at his place)
      o.backAt = t - t0;
      o.startAt = `${p1(him())}, ${num(m)} m`;
      if (pin) {
        const all = there(), stray = all.filter((a) => outOf(a.pos, box) < OUT_M), places = pinPlaces(sim.physics, c, box, stray.length);
        for (const a of all) pins.set(a, stray.includes(a) ? places[stray.indexOf(a)] : { ...a.pos });
      }
      say(`HOLD: back inside at ${o.startAt}`);
    }
    // ——— HOLD
    const since = t - t0 - o.backAt;
    o.holdS = since;
    o.endAt = `${p1(him())}, ${num(m)} m`;
    o.minMargin = Math.min(o.minMargin, m);
    if (spot) o.minStanding = Math.min(o.minStanding, m);
    if (m < 0) o.outSteps++;
    for (const a of there()) if (a.alive() && outOf(a.pos, box) === 0 && flat(a.pos, him()) <= ON_HIM) {
      const k = cls.get(a.id);
      if (o.onHim.any < 0) o.onHim.any = since;
      if (k === 'red' && o.onHim.red < 0) o.onHim.red = since;
      if (k === 'white' && o.onHim.white < 0) o.onHim.white = since;
    }
    // (once the gate is open the controller no longer runs its clocks: read on the step it lifts, and not after)
    running = false;
    if (!lifted || liftNow) {
      const lost = lostOf();
      const tellsSince = (id: number, from: number) => (tells.get(id) ?? []).filter((q) => q >= from - 1e-9).length;
      for (const a of grp) {
        const q = lost.get(a.id);
        if (!live(a) || !q || q.why !== OUTSIDE) continue;
        running = true;
        if (t - q.since >= (o.clocks.get(a.id)?.s ?? 0)) o.clocks.set(a.id, { s: t - q.since, at: p1(a.pos), tells: tellsSince(a.id, q.since) });
      }
      if (liftNow) {
        o.liftAfter = since;
        o.liftAlive = grp.filter(live).map((a) => {
          const q = lost.get(a.id);
          return `${a.id} ${cls.get(a.id)} ${p1(a.pos)} ${num(outOf(a.pos, box))} m outside, ${q ? `clock ${num(t - q.since)} s (${q.why}), attacking at nothing ×${tellsSince(a.id, q.since)}` : 'no clock'}`;
        });
        say(`THE GATE LIFTS ${num(since)} s after he was back; alive: ${o.liftAlive.join('; ') || 'nobody'}`);
      }
    }
    if (since >= HOLD_S && (clean || lifted || !running || since >= HOLD_S + HOLD_MORE_S)) break;
  }
  if (o.backAt >= 0 && o.end !== 'died') o.end = lifted ? 'lifted' : 'held';
  if (!clean) return o;
  o.warnings = [...warnings]; // (the old line's: up to the end of HOLD)
  if (part !== 'HOLD' || o.end === 'died') { cl.end = `${o.end}${o.end === 'died' ? ` in ${part}` : ''}`; return o; }

  // ——— SNAPSHOT
  const inside = (a: Actor) => outOf(a.pos, box) === 0;
  const seenNow = keepers.view([]);
  cl.shown = seenNow ? `gate ${seenNow.gateId}` : 'none';
  for (const a of there().filter((q) => !inside(q))) cl.strays.push({
    id: a.id, who: who(a), at: `${p1(a.pos)}${airborne(a)}`, out: outOf(a.pos, box), mark: !!seenNow?.living.some((q) => q.id === a.id),
    back: walksTo(sim.physics, a.pos, posts.get(a.id)!), reach: walksTo(sim.physics, him(), a.pos),
  });

  // ——— CLEAR → WAIT → FIND → WHITES → END
  const place: XZ = spot ?? [him().x, him().z];
  const put = (at: Vec3, yaw: number) => {
    player.teleport({ ...at, y: at.y + 0.01 }, sim.context(scriptedInput(), FIXED_DT), yaw);
    eye.cam.snap(him(), yaw);
    queued.length = 0;
    jumpedAt = sim.time;
  };
  /** Down beside him, on free ground at his height with a clear line to him; false: no such place now (he is in the air, or has no body). */
  const setDown = (a: Body): boolean => {
    if (!a.alive()) return false;
    const ph = sim.physics, from = Math.atan2(him().x - a.pos.x, him().z - a.pos.z);
    for (let k = 0; k < 24; k++) {
      const yaw = from + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 15 * DEG, x = a.pos.x + BESIDE * Math.sin(yaw), z = a.pos.z + BESIDE * Math.cos(yaw), y = ph.groundHeight(x, z, a.pos.y + 0.5).y;
      if (Math.abs(y - a.pos.y) > 0.5 || (ph.waterAt(x, z)?.surfaceY ?? -Infinity) > y + 0.5) continue;
      if (!ph.isFree({ min: { x: x - 0.4, y: y + 0.15, z: z - 0.4 }, max: { x: x + 0.4, y: y + 1.75, z: z + 0.4 } })) continue;
      if (!ph.lineOfSight({ x, y: y + 1, z }, { x: a.pos.x, y: a.pos.y + 1, z: a.pos.z })) continue;
      put({ x, y, z }, yaw + Math.PI);
      cl.setDown++;
      say(`SET DOWN in ${late} at ${p1(him())}, beside ${who(a)} ${p1(a.pos)}`);
      return true;
    }
    return false;
  };
  /** s he has gone for each of them */
  const chase = new Map<number, number>();
  /** He fights those of `them` who are awake or near; with nobody near he walks at the nearest (one with a body first). */
  const fight = (them: Body[]): InputState | null => {
    const d = (a: Body) => flat(a.pos, him()) + (a.alive() ? 0 : 1000), prey = them.reduce((b, a) => (d(a) < d(b) ? a : b));
    chase.set(prey.id, (chase.get(prey.id) ?? 0) + FIXED_DT);
    if (chase.get(prey.id)! >= GO_S && setDown(prey)) chase.set(prey.id, 0);
    const inp = bot.decide(senseFor(sim, player, them.filter((a) => awake(a) || flat(a.pos, him()) < NEAR), events));
    return d(prey) < NEAR || inp?.pressed.dodge ? inp : alongYaw(player, toward([prey.pos.x, prey.pos.z]), null, ['forward']);
  };
  let homeward = 0;
  /** Back to where he stood in HOLD: on foot, or set down there when he is outside the court or can't get there. */
  const goHome = (): InputState | null => {
    homeward = left(place) > 1.5 ? homeward + FIXED_DT : 0;
    if (homeward >= HOME_S || (homeward > 0 && outOf(him(), box) > 0)) {
      put({ x: place[0], y: sim.physics.groundHeight(place[0], place[1], c.floorNear + 1).y, z: place[1] }, eye.cam.yaw);
      cl.homes++;
      homeward = 0;
      say(`SET DOWN in ${late} at his own place ${p1(him())}`);
    }
    return stand(place);
  };
  const names = (as: Actor[]) => as.map((a) => `${who(a)} ${p1(a.pos)}`).join(', ') || 'nobody';
  const tried = new Set<number>();
  let waited = false, waitAt = 0, quarry: Body | null = null, quarryAt = 0, found = false, roseAt = -1;
  const enter = (p: Late) => {
    late = p;
    lateAt = waitAt = sim.time;
    returning = false;
    homeward = 0;
    say(`${p} from ${p1(him())}; alive: ${names(grp.filter(live))}`);
  };
  /** The part that comes next; null: nothing left to try with those alive. */
  const next = (): Late | null => {
    const all = there();
    if (!grp.some(live)) return 'END';
    if (!all.length) return 'WHITES';
    if (!waited && !mine.open && all.some((a) => !inside(a))) return 'WAIT';
    return all.some((a) => !tried.has(a.id)) ? 'FIND' : null;
  };
  enter('CLEAR');
  for (;;) {
    const t = sim.time, since = t - lateAt, all = there(), inn = all.filter(inside), out = all.filter((a) => !inside(a));
    let inp: InputState | null = null, done = false;
    if (late === 'CLEAR') {
      if (!inn.length || since >= CLEAR_S) done = true;
      else inp = fight(inn);
    } else if (late === 'WAIT') {
      if (inn.length) waitAt = t;
      if (!all.length || mine.open || t - waitAt >= WAIT_S || since >= WAIT_MOST_S) {
        waited = done = true;
        if (!mine.open) cl.left = out.map((a) => `${who(a)} ${p1(a.pos)}${airborne(a)} walksTo ${walksTo(sim.physics, a.pos, posts.get(a.id)!)}`);
      } else inp = inn.length ? fight(inn) : goHome();
    } else if (late === 'FIND') {
      if (!quarry || !live(quarry) || t - quarryAt >= FIND_S) {
        // (those outside first; then whoever has come in meanwhile, or was not killed in CLEAR)
        quarry = [...out, ...inn].find((a) => !tried.has(a.id)) ?? null;
        quarryAt = t;
        found = false;
        if (quarry) { tried.add(quarry.id); chase.delete(quarry.id); }
      }
      if (!quarry) done = true;
      else if (!found) found = setDown(quarry);
      else inp = fight([quarry]);
    } else if (late === 'WHITES') {
      if (roseAt < 0 && all.length) roseAt = t;
      if (!grp.some(live)) done = true;
      else if (roseAt < 0 ? since >= RISE_S : t - roseAt >= CLEAR_S) { cl.end = `${roseAt < 0 ? `the whites did not rise in ${RISE_S} s` : `whites alive after ${CLEAR_S} s`}: ${names(grp.filter(live))}`; break; }
      else inp = all.length ? fight(all) : goHome();
    } else {
      if (mates.every((g) => g.open)) break;
      if (since >= END_S) {
        cl.shut ||= `shut after END's ${END_S} s`;
        cl.end = `everyone dead, the gate shut, held by ${names([...(mine.holders ?? [])])}`;
        break;
      }
    }
    if (done) {
      const p = next();
      if (!p) { cl.end = `not killed: ${names(grp.filter(live))}`; break; }
      enter(p);
      continue;
    }
    queued.push(inp);
    step(queued.length > o.lag ? queued.shift()! : null);
    events = log.slice(seen);
    seen = log.length;
    meet();
    if (late) cl.secs[late] += FIXED_DT;
    for (const e of events) if (e.type === 'playerReturned') { jumpedAt = sim.time; cl.returned++; }
    if (!player.alive()) { cl.end = `died in ${late}`; break; }
    h.hp = h.max;
  }
  return o;
}

const after = (s: number, no = 'nobody') => (s < 0 ? no : `${num(s)} s`);
const longestOf = (r: Out): [number, Clock] | null => [...r.clocks].reduce<[number, Clock] | null>((b, q) => (!b || q[1].s > b[1].s ? q : b), null);
const clockText = ([id, k]: [number, Clock]) => `${id} ${num(k.s)} s at ${k.at}, telegraphs ×${k.tells}`;
function line(label: string, r: Out): string {
  const held = r.backAt >= 0;
  return [
    `LUR ${label}`, `seed ${r.seed}`, r.end.toUpperCase(), `lag ${r.lag}`,
    `woke ${r.woken || '-'} by ${after(r.wokeAt, '-')}`,
    r.lured ? `all out at ${num(r.outAt)} s` : `NOT LURED: ${r.lureNote || '-'}`,
    `out as he turned back ${r.outAtBack || '-'}`,
    `back inside at ${after(r.backAt, '-')}`,
    `at his place ${r.arrived < 0 ? 'never' : `${num(r.arrived)} s after he turned back`}`,
    `Phase steps ${r.steps}, refused presses ${r.denied}${r.stillPresses ? `, invisible ${r.stillAt < 0 ? 'NEVER' : `${num(r.stillAt)} s after he was back`} (presses ${r.stillPresses})` : ''}`,
    `gate ${r.liftAfter < 0 ? (held ? `shut for ${num(r.holdS)} s` : '-') : `LIFTED ${num(r.liftAfter)} s after he was back, alive: ${r.liftAlive.join('; ') || 'nobody'}`}${r.early ? `, LIFTED EARLY: ${r.early}` : ''}`,
    `longest outside clocks: ${[...r.clocks].map(clockText).join('; ') || 'none'}`,
    `warnings: ${r.warnings.join('; ') || 'none'}`,
    `first on him: ${held ? `${after(r.onHim.any)} (red ${after(r.onHim.red)}, white ${after(r.onHim.white)})` : '-'}`,
    `whites rose: ${r.roseAfter || 'no'}`,
    `HOLD from ${r.startAt || '-'} to ${r.endAt || '-'} inside the edge, smallest margin ${num(r.minMargin)} m, once standing ${num(r.minStanding)} m, steps outside ${r.outSteps}`,
    `damage WAKE ${r.damage.WAKE} LURE ${r.damage.LURE} BACK ${r.damage.BACK} HOLD ${r.damage.HOLD}`,
    `would have died ${r.deadAt < 0 ? 'no' : `at ${num(r.deadAt)} s, in ${r.deadIn}`}`,
    `other squads awake: ${r.others.join(', ') || 'none'}`,
    `put back by the level: ${r.returned.join('; ') || 'no'}`,
    `camera past 9 m after a step: ${r.lateCam} steps`,
  ].join(' | ');
}
function summary(label: string, rs: Out[], pin: boolean): string {
  const held = rs.filter((r) => r.backAt >= 0), turned = rs.filter((r) => r.outAtBack !== ''), free = rs.filter((r) => r.liftAfter >= 0 && r.liftAlive.length > 0), dead = rs.filter((r) => r.deadAt >= 0);
  const best = held.map((r) => ({ r, q: longestOf(r) })).filter((x) => x.q).sort((a, b) => b.q![1].s - a.q![1].s)[0];
  const on = (k: 'any' | 'red' | 'white') => { const a = held.map((r) => r.onHim[k]).filter((s) => s >= 0); return `median ${num(med(a))} s, longest ${num(Math.max(...a))} s, nobody in ${held.length - a.length} of ${held.length}`; };
  return [
    `LU SUM ${label}`, `runs ${rs.length}`, `lured ${rs.filter((r) => r.lured).length}`, `back inside ${held.length}`,
    `gate lifted with an enemy alive ${free.length}${free.length ? `: ${free.map((r) => `seed ${r.seed} ${num(r.liftAfter)} s${r.deadAt >= 0 && r.deadAt <= r.backAt + r.liftAfter ? ' (he would have been dead)' : ''}`).join(', ')}` : ''}`,
    ...(rs.some((r) => r.early) ? [`lifted before he was back: ${rs.filter((r) => r.early).map((r) => `seed ${r.seed} ${r.early}`).join(', ')}`] : []),
    ...(pin ? [`CONTROL: the gate lifted in ${held.filter((r) => r.liftAfter >= 0).length} of ${held.length}, it must in every one`] : []),
    `longest outside clock ${best ? `${clockText(best.q!)}, seed ${best.r.seed}` : 'none'}`,
    `first on him: ${on('any')}`, `reds: ${on('red')}`, `whites: ${on('white')}`,
    `damage at the median: LURE ${num(med(rs.map((r) => r.damage.LURE)))} BACK ${num(med(turned.map((r) => r.damage.BACK)))} HOLD ${num(med(held.map((r) => r.damage.HOLD)))}`,
    `would have died ${dead.length}${dead.length ? `: ${dead.map((r) => `seed ${r.seed} ${num(r.deadAt)} s ${r.deadIn}`).join(', ')}` : ''}`,
  ].join(' | ');
}

const LATE: Late[] = ['CLEAR', 'WAIT', 'FIND', 'WHITES', 'END'];
const yes = (b: boolean) => (b ? 'yes' : 'no');
/** s from his death to the gate's lift; NaN: it was open before, or never opened */
const toLift = (q: Clean, f: Fallen) => (f.open || q.liftAt < 0 ? NaN : q.liftAt - f.t);
function line2(label: string, r: Out, q: Clean): string {
  const fell = (s: Stray) => {
    const f = q.fallen.get(s.id);
    if (!f) return `${s.who}: alive at the end`;
    return `${s.who}: died ${f.at} in ${f.part} at ${num(f.t)} s, ${f.open ? 'the gate was open' : `the gate ${q.liftAt < 0 ? 'never opened' : `opened ${num(toLift(q, f), 2)} s later`}, held then by ${f.holders.join(', ') || 'nobody'}`}`;
  };
  return [
    `LU2 ${label}`, `seed ${r.seed}`, q.end ? `NOT FINISHED: ${q.end}` : 'FINISHED',
    `c1 ${q.wrong.length}${q.wrong.length ? `: ${q.wrong.join('; ')}` : ''}`,
    `lifts: ${q.lifts.join(', ') || 'none'}`,
    `c2 ${q.strays.length}${q.strays.length ? `: ${q.strays.map((s) => `${s.who} ${s.at} ${num(s.out)} m outside, mark ${yes(s.mark)}, back ${yes(s.back)}, reach ${yes(s.reach)}`).join('; ')}` : ''} (the line shown: ${q.shown || '-'})`,
    `c3 ${q.strays.map(fell).join('; ') || '-'}`,
    `c4 ${q.liftAt < 0 ? 'no lift' : q.emptyAt < 0 ? 'lifted with a holder' : `${num(q.liftAt - q.firstEmpty, 2)} s from the first step without a holder to the lift${q.firstEmpty < q.emptyAt ? ` (held again in between: ${num(q.liftAt - q.emptyAt, 2)} s from the last)` : ''}`}${q.shut ? `, STILL SHUT: ${q.shut}` : ''}`,
    `given up alive: ${q.gone.map((g) => `${g.who} ${g.at} in ${g.part} at ${num(g.t)} s${g.waited < 0 ? '' : ` (${num(g.waited)} s into WAIT)`}, ${num(g.out)} s after he was last over the court, walksTo ${g.back}`).join('; ') || 'nobody'}`,
    `outside at the end of WAIT: ${q.left.join('; ') || 'nobody'}`,
    `whites rose: ${q.roseAt < 0 ? 'no' : `at ${num(q.roseAt)} s in ${q.roseIn}${q.lastRed < 0 ? '' : `, ${num(Math.abs(q.roseAt - q.lastRed), 2)} s ${q.roseAt < q.lastRed ? 'BEFORE' : 'after'} the last red's death`}`}`,
    `setDown ${q.setDown}, at his own place ${q.homes}, put back by the level ${q.returned}, camera past 9 m ${q.cam} steps`,
    `seconds ${LATE.map((k) => `${k} ${num(q.secs[k])}`).join(' ')}`,
    `warnings: ${q.warnings.join('; ') || 'none'}`,
  ].join(' | ');
}
function summary2(label: string, rs: Out[]): string {
  const cs = rs.map((r) => ({ seed: r.seed, q: r.clean! })), some = (f: (q: Clean) => boolean) => cs.filter((x) => f(x.q));
  const seeds = (xs: { seed: number }[]) => (xs.length ? ` (seeds ${xs.map((x) => x.seed).join(', ')})` : '');
  const wrong = some((q) => q.wrong.length > 0), out = some((q) => q.strays.length > 0), shut = some((q) => q.shut !== ''), open = some((q) => q.end !== '');
  const strays = cs.flatMap(({ q }) => q.strays.map((s) => ({ q, s, f: q.fallen.get(s.id) })));
  const alone = strays.filter((x) => x.f && !x.f.open && !x.f.holders.length).map((x) => toLift(x.q, x.f!)), times = alone.filter(Number.isFinite);
  const waits = cs.flatMap(({ seed, q }) => q.gone.filter((g) => g.waited >= 0).map((g) => `seed ${seed} ${g.who} ${num(g.waited)} s, walksTo ${g.back}`));
  const gaps = cs.filter(({ q }) => q.liftAt >= 0 && q.emptyAt >= 0).map(({ q }) => q.liftAt - q.firstEmpty);
  return [
    `LU2 SUM ${label}`, `runs ${rs.length}`,
    `c1 ${wrong.length}${seeds(wrong)}`,
    `c2 ${out.length}${seeds(out)}${out.length ? `: ${out.map(({ seed, q }) => `seed ${seed} ${q.strays.map((s) => `${s.who} ${s.at}`).join(', ')}`).join('; ')}` : ''}`,
    `c3 of ${strays.length} outside: marked ${strays.filter((x) => x.s.mark).length}, the player could walk to ${strays.filter((x) => x.s.reach).length}, died ${strays.filter((x) => x.f).length}; no other holder left ${alone.length}: opened within ${SOON_S} s ${times.filter((s) => s <= SOON_S).length}, longest ${times.length ? `${num(Math.max(...times), 2)} s` : '-'}, never ${alone.length - times.length}`,
    `c4 STILL SHUT ${shut.length}${seeds(shut)}; without a holder to the lift: longest ${gaps.length ? `${num(Math.max(...gaps), 2)} s` : '-'}; given up in WAIT ${waits.length}${waits.length ? `: ${waits.join('; ')}` : ''}`,
    `not finished ${open.length}${open.length ? `: ${open.map(({ seed, q }) => `seed ${seed} ${q.end}`).join('; ')}` : ''}`,
  ].join(' | ');
}

const said = new Set<string>();
/** the camera once, and each court's box once with his places in it */
function introduce(key: string): void {
  if (!said.has('')) console.log(`LU ${CAMERA_LINE}`);
  said.add('');
  if (said.has(key)) return;
  said.add(key);
  const c = COURTS[key], b = courtOf((built ??= buildJourney(1)), c), at = ([x, z]: XZ) => `(${x}, ${z}) ${num(margin({ x, z }, b))} m`;
  console.log(`LU ${c.name}, gate ${c.gate}: box x ${num(b.min.x)} … ${num(b.max.x)}, y ${num(b.min.y)} … ${num(b.max.y)}, z ${num(b.min.z)} … ${num(b.max.z)} | inside its edge (negative: outside): far ${at(c.far)}; hide ${c.hide.map(at).join(', ')}`);
}

const list = (v: string | undefined, d: string) => (v ?? d).split(',').map((s) => s.trim());
describe('a palace gate for nothing: everyone lured out of the court (MEASURE=1)', () => {
  for (const key of list(ENV.LU_COURT, 'gatebox,drill,garden'))
    for (const stage of list(ENV.LU_STAGE, 'all') as Stage[])
      for (const way of list(ENV.LU_BACK, 'sprint,phase,hide') as Way[]) {
        const c = COURTS[key];
        if (!c || !['all', 'whites'].includes(stage) || !['sprint', 'phase', 'hide'].includes(way)) throw new Error(`no such run: ${key} ${stage} ${way}`);
        // (the gate box has no whites)
        const on = ENV.MEASURE === '1' && (stage === 'all' || c.second.length > 0) ? it : it.skip;
        on(`${key} ${stage} ${way}`, { timeout: 21_600_000 }, () => {
          const N = Number(ENV.LU_SEEDS ?? 20), from = Number(ENV.LU_FROM ?? 1), pin = ENV.LU_PIN === '1', clean = ENV.LU_CLEAN === '1';
          const label = `${key} ${stage} ${way}${pin ? ' PINNED' : ''}`, rs: Out[] = [];
          introduce(key);
          for (let k = 0; k < N; k++) {
            const r = run(key, stage, way, from + k, pin, ENV.LU_TRACE === '1', clean);
            rs.push(r);
            console.log(line(label, r));
            if (r.clean) console.log(line2(label, r, r.clean));
            if (r.outSteps) console.log(`LU! ${label} seed ${r.seed}: outside the box on ${r.outSteps} steps of HOLD, ${num(-r.minMargin)} m at the most`);
          }
          console.log(summary(label, rs, pin));
          if (clean) console.log(summary2(label, rs));
          expect(rs.length).toBeGreaterThan(0);
          expect(rs.every((r) => r.unlocked)).toBe(true);
          expect(rs.reduce((a, r) => a + r.attacks, 0)).toBe(0);
          if (clean) expect(rs.flatMap((r) => r.clean!.wrong), 'c1: a gate opened although one who could walk back was alive').toEqual([]);
        });
      }
});
