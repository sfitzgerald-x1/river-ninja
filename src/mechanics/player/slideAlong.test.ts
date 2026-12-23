// SLIDE-ALONG (a measurement, asked by the owner of the level's reach search): on a solid with `slideTop: true`, how far does
// the REAL player get along its long side from the first touch until he has come off, and what does he keep for the flight
// after it? The search lets him slide along such a top for free (40 m in one case). Nothing here asserts how far he gets on
// the flagged tops: the numbers are printed, lines starting with SLIDE.
//
// LEVELS, flat ground at y 0: A one flagged wall (60 m along z, top at y 6); B the same length in 6 flagged pieces of 10 m;
// C as A without the flag (the control: he can run along it); D no wall (the same flight without the touch).
//
// HOW HE GETS HIS SPEED: he runs, and sprints, 3 s on level D and his speed is read. For a try he first stands on the ground
// beside the wall, then his motor's own state is written (as `putOn` in slideTop.test.ts does): position, velocity (that speed
// along +z, no vertical speed), mode 'air', no coyote time, double jump, air dash and Phase steps unspent. The heading is the
// camera's yaw with forward held, so a turned heading steers a body that starts out along +z. Because he last stood at y 0,
// combat takes an attack in the air as an air swipe, never as a drop attack (that needs a take-off 2 m above the landing).
//
// TOUCH: core's own answer for his body in that tick (`capStop`, or `groundSolid` on level C) names a wall piece. A touch ends
// when he is clear for 10 ticks. Metres run from his place before the first touching tick to his place after the last one, so
// they hold up to one tick of flight. Contact with a wall's side is no touch; it is listed apart ("side").
// MOVES are pressed on the tick after the first touching one, the earliest he can answer it. The charged spin is wound up on
// the ground before the start and let go on that tick.
//
// RUN: SLIDE=1 npx vitest run src/mechanics/player/slideAlong.test.ts
//   SECS=240      stop between rows after this many seconds (840 at most) and print what was not tried; the row "all" is cut
//                 into rounds of one random plan per start, taken over every width and level in turn
//   ONLYW=0.8     one width (0.3, 0.8, 1.5 or 3)
//   ONLYROW=dash  one row (none, double, dash, phase, attack, spin or all)
import { describe, expect, it } from 'vitest';
import type { Action, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { box3, Rng, type Vec3 } from '../../core/math';
import type { Body, Contacts, MoveOptions } from '../../core/physics';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { createCombatKit } from '../combat/kit';
import { createPlayer, type Player } from './index';
import { flatLevel } from './kickkit';
import { BODY_R } from './motor';
import { inp } from './testkit';

const env = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const ON = env.SLIDE === '1';
const SECS = Math.min(840, Number(env.SECS ?? 240));

const TOP = 6;
const LENGTH = 60;
const START_Z = -2;
const CLEAR_TICKS = 10;
const PUSH_M = 2.5;
const MAX_TICKS = 900;
const REST_TICKS = 10;
const CHARGE_TICKS = 80;
const PLANS = 40;
/** Where he stands before a try: beside the wall, on the ground. */
const PAD: Vec3 = { x: 20, y: 0, z: -20 };

type Row = 'none' | 'double' | 'dash' | 'phase' | 'attack' | 'spin' | 'all';
type Kind = 'A' | 'B' | 'C' | 'D';
const ALL_ROWS: Row[] = ['none', 'double', 'dash', 'phase', 'attack', 'spin', 'all'];
const ALL_WIDTHS = [0.3, 0.8, 1.5, 3];
const ROWS = ALL_ROWS.filter((r) => !env.ONLYROW || r === env.ONLYROW);
const WIDTHS = ALL_WIDTHS.filter((w) => !env.ONLYW || w === Number(env.ONLYW));

// ---------------------------------------------------------------- levels
function wallPieces(kind: Kind, w: number): Solid[] {
  if (kind === 'D') return [];
  const n = kind === 'B' ? 6 : 1;
  const len = LENGTH / n;
  const out: Solid[] = [];
  for (let i = 0; i < n; i++) {
    const piece: Solid = { id: 9001 + i, box: box3(-w / 2, 0, i * len, w / 2, TOP, (i + 1) * len), material: 'stone' };
    if (kind !== 'C') piece.slideTop = true;
    out.push(piece);
  }
  return out;
}

const levels = new Map<string, Level>();
/** The level, built once: no try changes it. */
function levelOf(kind: Kind, w: number): Level {
  const key = `${kind}|${w}`;
  const known = levels.get(key);
  if (known) return known;
  const l = makeTestLevel();
  flatLevel(wallPieces(kind, w))(l);
  l.terrain = terrainFromFn(-80, -60, 2, 81, 121, () => 0);
  l.bounds = box3(-78, -30, -58, 78, 60, 178);
  l.spawns.player = { ...PAD };
  levels.set(key, l);
  return l;
}

// ---------------------------------------------------------------- the player
interface World {
  sim: Sim;
  p: Player;
}
function world(kind: Kind, w: number): World {
  const kit = createCombatKit();
  kit.combat.ab.grant('berserk');
  kit.combat.ab.grant('fire');
  kit.combat.ab.grant('phase');
  const sim = new Sim(levelOf(kind, w));
  const p = createPlayer({ spawn: { ...PAD }, yaw: 0, combat: kit.combat });
  sim.add(p);
  return { sim, p };
}

/** What the start writes in the motor (partly private there). */
interface MotorState {
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  grounded: boolean;
  groundSolid: Solid | null;
  canCoyote: boolean;
  setMode(mode: string): void;
}
function putInAir(p: Player, x: number, y: number, z: number, speed: number): void {
  const m = p.body as unknown as MotorState;
  Object.assign(m.pos, { x, y, z });
  Object.assign(m.vel, { x: 0, y: 0, z: speed });
  m.yaw = 0;
  m.grounded = false;
  m.groundSolid = null;
  m.canCoyote = false;
  m.setMode('air');
}

/** His speed along +z after 3 s on the flat ground of level D. */
function groundSpeed(sprint: boolean): number {
  const { sim, p } = world('D', 0);
  const down: Action[] = sprint ? ['forward', 'sprint'] : ['forward'];
  for (let k = 0; k < REST_TICKS; k++) sim.step(inp(), FIXED_DT);
  for (let k = 0; k < 180; k++) sim.step(inp({ down }), FIXED_DT);
  return p.vel.z;
}

// ---------------------------------------------------------------- starts and keys
interface Start {
  /** Metres of his middle from the wall's middle, towards +x. */
  offset: number;
  /** Metres of his body over the edge, for the starts given that way. */
  edge?: number;
  over: number;
  /** Degrees; positive: turned towards the wall's middle (−x), negative: away from it. */
  heading: number;
  sprint: boolean;
}
function startsFor(w: number): Start[] {
  const across: { offset: number; edge?: number }[] = [{ offset: 0 }, { offset: 0.1 }, { offset: 0.25 }];
  for (const edge of [0.005, 0.01, 0.02, 0.05, 0.1]) across.push({ offset: w / 2 + BODY_R - edge, edge });
  const out: Start[] = [];
  for (const a of across)
    for (const over of [0.3, 1, 2])
      for (const heading of [0, 5, 15, 30, -5, -15, -30])
        for (const sprint of [false, true]) out.push({ ...a, over, heading, sprint });
  return out;
}

/** A key down from tick `at` for `hold` ticks; tick 0 is the first one in the air. */
interface Press {
  key: Action;
  at: number;
  hold: number;
}
interface Plan {
  /** Known before the start. */
  fixed: Press[];
  /** `at` counted from the tick after the first touching one. */
  onTouch: Press[];
  /** The wound-up attack is let go on the tick after the first touching one. */
  spin: boolean;
}
function planFor(row: Row, startIndex: number, round: number): Plan {
  if (row === 'none') return { fixed: [], onTouch: [], spin: false };
  if (row === 'double') return { fixed: [], onTouch: [{ key: 'jump', at: 0, hold: 30 }], spin: false };
  if (row === 'dash') return { fixed: [], onTouch: [{ key: 'dodge', at: 0, hold: 2 }], spin: false };
  if (row === 'phase') return { fixed: [], onTouch: [{ key: 'ability3', at: 0, hold: 2 }], spin: false };
  if (row === 'attack') return { fixed: [], onTouch: [{ key: 'attack', at: 0, hold: 3 }], spin: false };
  if (row === 'spin') return { fixed: [{ key: 'attack', at: -CHARGE_TICKS, hold: Infinity }], onTouch: [], spin: true };
  const rng = new Rng(1 + startIndex * 1000 + round);
  const keys: Action[] = ['jump', 'dodge', 'ability3', 'attack'];
  const onTouch: Press[] = [];
  const n = rng.int(1, 6);
  for (let i = 0; i < n; i++) {
    const key = rng.pick(keys);
    let hold = 2;
    if (key === 'jump') hold = rng.int(1, 30);
    if (key === 'attack') hold = rng.chance(0.6) ? rng.int(1, 5) : rng.int(20, 45);
    onTouch.push({ key, at: rng.int(0, 30), hold });
  }
  onTouch.sort((a, b) => a.at - b.at);
  return { fixed: [], onTouch, spin: false };
}

const isDown = (presses: readonly Press[], key: Action, t: number): boolean => presses.some((q) => q.key === key && t >= q.at && t < q.at + q.hold);

function stepWith(sim: Sim, presses: readonly Press[], t: number, yaw: number, base: Action[]): void {
  const down: Action[] = [...base];
  const pressed: Action[] = [];
  const released: Action[] = [];
  const held: Partial<Record<Action, number>> = {};
  for (const key of new Set(presses.map((q) => q.key))) {
    const now = isDown(presses, key, t);
    const before = isDown(presses, key, t - 1);
    if (now) {
      let n = 1;
      while (n < 120 && isDown(presses, key, t - n)) n++;
      down.push(key);
      held[key] = n * FIXED_DT;
    }
    if (now && !before) pressed.push(key);
    if (!now && before) released.push(key);
  }
  sim.step(inp({ yaw, down, pressed, released, held }), FIXED_DT);
}

// ---------------------------------------------------------------- one try
interface Touch {
  first: number;
  last: number;
}
interface Try {
  /** His place and velocity after k ticks; entry 0 is the start. */
  at: Vec3[];
  vz: number[];
  /** Metres along z a Phase step gave in tick k (absent: no step was applied). */
  phase: Map<number, number>;
  touches: Touch[];
  /** Longest run of metres along z with a wall's side at his body and no touch. */
  side: number;
  /** What the top gave back during a touch: 'jump', 'dash' (spent before, there again), 'ground' (a tick that counts as ground or allows a ground jump). */
  given: { t: number; what: string }[];
  /** Ticks to the first ground contact, or -1. */
  ground: number;
  pushed: boolean;
  /** The keys as pressed, in ticks from the start. */
  presses: Press[];
}

function fly(kind: Kind, w: number, s: Start, speed: number, plan: Plan): Try {
  const { sim, p } = world(kind, w);
  // (both are set inside the physics call, which the compiler does not follow: hence the wider type and the reset function)
  let top = false as boolean;
  let side = false as boolean;
  const reset = (): void => {
    top = false;
    side = false;
  };
  const isWall = (o: Solid | null | undefined): boolean => !!o && o.id >= 9001 && o.id <= 9006;
  const physics = sim.physics;
  const real = physics.moveAndCollide.bind(physics);
  physics.moveAndCollide = (body: Body, dt: number, opts?: MoveOptions): Contacts => {
    const c = real(body, dt, opts);
    // (only his own move: the footing probes use bodies of their own. Read here, before the motor clears the contact)
    if (body.pos === p.body.pos) {
      top = isWall(c.capStop) || isWall(c.groundSolid);
      side = c.walls.some((q) => isWall(q.solid));
    }
    return c;
  };

  const yaw = (-s.heading * Math.PI) / 180;
  const base: Action[] = s.sprint ? ['forward', 'sprint'] : ['forward'];
  const presses: Press[] = plan.fixed.map((q) => ({ ...q }));
  const before = REST_TICKS + Math.max(0, ...presses.map((q) => -q.at));
  for (let t = -before; t < 0; t++) stepWith(sim, presses, t, yaw, []);
  putInAir(p, s.offset, TOP + s.over, START_Z, speed);

  const out: Try = { at: [{ ...p.pos }], vz: [p.vel.z], phase: new Map(), touches: [], given: [], side: 0, ground: -1, pushed: false, presses };
  let sideRun = 0;
  for (let t = 0; t < MAX_TICKS; t++) {
    reset();
    const flags = p.body as unknown as { airJumpAvailable: boolean; airDashAvailable: boolean; coyoteLeft(): number };
    const hadJump = flags.airJumpAvailable;
    const hadDash = flags.airDashAvailable;
    stepWith(sim, presses, t, yaw, base);
    const a = out.at[t];
    const b = { ...p.pos };
    out.at.push(b);
    out.vz.push(p.vel.z);
    const dz = b.z - a.z;
    if (p.body.snapResult === 'applied') out.phase.set(t, dz - p.vel.z * FIXED_DT);
    else if (Math.hypot(b.x - a.x, b.y - a.y, dz) > PUSH_M) {
      out.pushed = true;
      break;
    }
    if (top) {
      if (!hadJump && flags.airJumpAvailable) out.given.push({ t, what: 'jump' });
      if (!hadDash && flags.airDashAvailable) out.given.push({ t, what: 'dash' });
      if (p.motor.grounded || flags.coyoteLeft() > 0) out.given.push({ t, what: 'ground' });
      const cur = out.touches[out.touches.length - 1];
      if (cur && t - cur.last - 1 < CLEAR_TICKS) cur.last = t;
      else out.touches.push({ first: t, last: t });
      if (out.touches.length === 1 && out.touches[0].first === t) {
        for (const q of plan.onTouch) presses.push({ ...q, at: q.at + t + 1 });
        if (plan.spin) presses[0].hold = t + 1 - presses[0].at;
      }
    }
    sideRun = side && !top ? sideRun + dz : 0;
    out.side = Math.max(out.side, sideRun);
    if (p.motor.grounded && p.body.groundSolid === null) {
      out.ground = t + 1;
      break;
    }
  }
  return out;
}

// ---------------------------------------------------------------- reading a try
interface Measured {
  metres: number;
  noPhase: number;
  steps: number;
  ticks: number;
  lost: number;
  vzIn: number;
  vzOut: number;
}
function measure(r: Try, q: Touch): Measured {
  const a = r.at[q.first];
  const b = r.at[q.last + 1];
  let steps = 0;
  let phase = 0;
  for (const [t, m] of r.phase) {
    if (t < q.first || t > q.last) continue;
    steps++;
    phase += m;
  }
  const metres = b.z - a.z;
  return { metres, noPhase: metres - phase, steps, ticks: q.last - q.first + 1, lost: a.y - b.y, vzIn: r.vz[q.first], vzOut: r.vz[q.last + 1] };
}

/** How far his feet rise above the top from the moment he touches it until he lands (the reach rules: a mere touch is worth 2.5 m at most). */
function riseAfter(r: Try, q: Touch): number {
  const end = r.ground < 0 ? r.at.length : r.ground;
  let most = -Infinity;
  for (let t = q.first + 1; t < end; t++) most = Math.max(most, r.at[t].y - TOP);
  return most;
}

function median(v: readonly number[]): number {
  if (v.length === 0) return NaN;
  const s = [...v].sort((a, b) => a - b);
  const h = Math.floor(s.length / 2);
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}
const f2 = (v: number): string => (Number.isFinite(v) ? v.toFixed(2) : '-');

interface Case {
  kind: Kind;
  w: number;
  row: Row;
  start: Start;
  speed: number;
  r: Try;
  best: Measured;
  bestTouch: Touch;
}
function describeCase(c: Case): string {
  const s = c.start;
  const where = s.edge === undefined ? `offset ${s.offset}` : `offset ${s.offset.toFixed(3)} (${s.edge} on the edge)`;
  return `${s.over} m over, ${where}, heading ${s.heading}, ${s.sprint ? 'sprint' : 'run'}, keys ${JSON.stringify(c.r.presses)}`;
}
function describeTouch(m: Measured): string {
  return `${f2(m.metres)} m (${f2(m.noPhase)} without ${m.steps} Phase steps) in ${m.ticks} ticks, lost ${f2(m.lost)} m, vz ${f2(m.vzIn)} -> ${f2(m.vzOut)}`;
}

class Tally {
  tries = 0;
  touched = 0;
  twice = 0;
  pushed = 0;
  airborne = 0;
  steps = 0;
  rounds = 0;
  side = 0;
  longestSum = 0;
  longestNoPhase = -Infinity;
  readonly singles: number[] = [];
  best: Case | null = null;

  line(name: string): string {
    const head = `SLIDE ${name}: ${this.tries} tries, ${this.touched} touched, ${this.twice} more than once, ${this.pushed} pushed (thrown away), ${this.airborne} never landed`;
    if (!this.best) return `${head}; side ${f2(this.side)} m`;
    const sums = `median ${f2(median(this.singles))} m, longest sum ${f2(this.longestSum)} m, longest without Phase ${f2(this.longestNoPhase)} m, Phase steps in touches ${this.steps}, side ${f2(this.side)} m`;
    return `${head}; longest ${describeTouch(this.best.best)} [${describeCase(this.best)}]; ${sums}`;
  }
}

// ---------------------------------------------------------------- the measurement
interface Job {
  kind: Kind;
  w: number;
  row: Row;
  round: number;
}
interface Flight {
  gain: number[];
  after: number[];
  best: { gain: number; total: number; c: Case } | null;
}
const nameOf = (j: Job): string => `${j.kind} width ${j.w} ${j.row}`;

describe.skipIf(!ON)('SLIDE-ALONG: how far a flagged top carries him along its long side (SLIDE=1)', () => {
  it('measures the touch and the flight after it', () => {
    expect(ROWS.length, `ONLYROW is one of ${ALL_ROWS.join(', ')}`).toBeGreaterThan(0);
    expect(WIDTHS.length, `ONLYW is one of ${ALL_WIDTHS.join(', ')}`).toBeGreaterThan(0);

    const lines: string[] = [];
    const run = groundSpeed(false);
    const sprint = groundSpeed(true);
    lines.push(`SLIDE speeds after 3 s on the ground: run ${run.toFixed(3)} m/s, sprint ${sprint.toFixed(3)} m/s; half width ${BODY_R} m`);

    const tallies = new Map<string, Tally>();
    const longest: Case[] = [];
    const still: Flight = { gain: [], after: [], best: null };
    const moving: Flight = { gain: [], after: [], best: null };
    const totalsD = new Map<string, number>();
    const metresA = new Map<string, number>();
    const diffBA: number[] = [];
    /** the longest touch and how many, by where he comes down across the top and by heading (A and B, all widths) */
    // the Mechanics Lead's bar for the cure: carried for at most 0.6 s, and 2 m at a run, 2.5 m at a sprint; his own dash (3.2 m) and
    // his Phase steps do not count
    const over: { c: Case; m: Measured; q: Touch; carried: number; gain: number }[] = [];
    const whys = new Map<string, number>();
    const whySay: string[] = [];
    const rises = { most: -Infinity, over: 0, say: [] as string[] };
    let longTouches = 0;
    const refills = { n: 0, kinds: new Map<string, number>(), say: [] as string[] };
    const tooLong: number[] = [];
    const gains = { n: 0, over: 0, most: -Infinity, say: '' };
    let judged = 0;
    let mostCarried = -Infinity;
    let mostTicks = 0;
    const split = new Map<string, { n: number; far: number; noPhase: number; all: number[] }>();
    let longestA = 0;
    let longestB = 0;

    /** Metres along z from the start to the ground on level D, with the same start and keys (NaN: he never landed). */
    const totalOnD = (s: Start, speed: number, presses: Press[]): number => {
      const key = JSON.stringify([s.over, s.heading, s.sprint, presses]);
      const known = totalsD.get(key);
      if (known !== undefined) return known;
      const r = fly('D', 0, s, speed, { fixed: presses, onTouch: [], spin: false });
      const total = r.ground < 0 || r.pushed ? NaN : r.at[r.ground].z - START_Z;
      totalsD.set(key, total);
      return total;
    };

    const compareFlight = (c: Case): void => {
      const { r } = c;
      if (r.ground < 0) return;
      const total = r.at[r.ground].z - START_Z;
      const gain = total - totalOnD(c.start, c.speed, r.presses);
      if (!Number.isFinite(gain)) return;
      const flight = c.row === 'none' ? still : moving;
      const off = r.touches[r.touches.length - 1].last + 1;
      flight.gain.push(gain);
      flight.after.push(r.at[r.ground].z - r.at[off].z);
      if (!flight.best || gain > flight.best.gain) flight.best = { gain, total, c };
    };

    const doJob = (job: Job, starts: { s: Start; i: number }[]): void => {
      const name = nameOf(job);
      const tally = tallies.get(name) ?? new Tally();
      tallies.set(name, tally);
      tally.rounds++;
      for (const { s, i } of starts) {
        const speed = s.sprint ? sprint : run;
        const r = fly(job.kind, job.w, s, speed, planFor(job.row, i, job.round));
        tally.tries++;
        if (r.pushed) {
          tally.pushed++;
          continue;
        }
        if (r.ground < 0) tally.airborne++;
        tally.side = Math.max(tally.side, r.side);
        const all = r.touches.map((q) => measure(r, q));
        const compareKey = `${job.w}|${job.row}|${job.round}|${i}`;
        if (all.length === 0) continue;

        let k = 0;
        for (let q = 1; q < all.length; q++) if (all[q].metres > all[k].metres) k = q;
        const best = all[k];
        const c: Case = { kind: job.kind, w: job.w, row: job.row, start: s, speed, r, best, bestTouch: r.touches[k] };
        tally.touched++;
        if (all.length > 1) tally.twice++;
        tally.singles.push(best.metres);
        tally.longestSum = Math.max(tally.longestSum, all.reduce((sum, m) => sum + m.metres, 0));
        tally.longestNoPhase = Math.max(tally.longestNoPhase, ...all.map((m) => m.noPhase));
        tally.steps += all.reduce((sum, m) => sum + m.steps, 0);
        if (!tally.best || best.metres > tally.best.best.metres) tally.best = c;
        if (job.kind === 'C') continue;
        all.forEach((m, n) => {
          const q = r.touches[n];
          const dashes = r.presses.filter((k) => k.key === 'dodge' && k.at >= q.first - 2 && k.at <= q.last).length;
          const carried = m.noPhase - Math.min(1, dashes) * 3.2;
          judged++;
          mostCarried = Math.max(mostCarried, carried);
          mostTicks = Math.max(mostTicks, m.ticks);
          const isOver = carried > (s.sprint ? 2.5 : 2) || m.ticks > 36;
          // how much farther he gets than on the same flight without the top (one touch only: with two the gain has no owner)
          const gain = r.ground > 0 ? r.at[r.ground].z - START_Z - totalOnD(s, speed, r.presses) : NaN;
          if (n === 0 && Number.isFinite(gain)) {
            gains.n++;
            if (gain > 0.5) {
              gains.over++;
              // why: the flight without the top was over (he had landed) when he pressed something the top's stop let him press in the air
              const plain = fly('D', 0, s, speed, { fixed: r.presses, onTouch: [], spin: false });
              const late = r.presses.filter((k) => k.at >= plain.ground - 2 && k.at < r.ground).map((k) => k.key);
              const stopped = r.at[q.last + 1].y > plain.at[Math.min(q.last + 1, plain.at.length - 1)].y;
              const why = `${late.length ? `pressed ${[...new Set(late)].join('+')} after the plain flight had landed` : 'no later press'}${stopped ? ', higher than the plain flight when he comes off' : ''}${r.given.length ? ', GIVEN BACK' : ''}`;
              whys.set(why, (whys.get(why) ?? 0) + 1);
              if (whySay.length < 6) whySay.push(`gain ${f2(gain)}: on top ticks ${q.first}..${q.last}, height when off ${f2(r.at[q.last + 1].y)} against ${f2(plain.at[Math.min(q.last + 1, plain.at.length - 1)].y)} without the top; lands at tick ${r.ground}, without it ${plain.ground}; [${describeCase(c)}]`);
            }
            if (gain > gains.most) {
              gains.most = gain;
              gains.say = `${job.kind} width ${job.w}, ${all.length} touches, ${describeTouch(m)} [${describeCase(c)}]`;
            }
          }
          if (m.ticks > 36) longTouches++;
          const rise = riseAfter(r, q);
          if (rise > rises.most) {
            rises.most = rise;
            rises.say[0] = `highest: ${f2(rise)} m above the top, ${describeTouch(m)}, ${job.kind} width ${job.w} [${describeCase(c)}]`;
          }
          if (rise > 2.5) {
            rises.over++;
            if (rises.say.length < 7) rises.say.push(`${f2(rise)} m above the top after ${describeTouch(m)}, Phase steps in the whole flight ${r.phase.size}, ${job.kind} width ${job.w} [${describeCase(c)}]`);
          }
          const got = r.given.filter((g) => g.t >= q.first && g.t <= q.last);
          if (got.length) {
            refills.n++;
            for (const g of new Set(got.map((v) => v.what))) refills.kinds.set(g, (refills.kinds.get(g) ?? 0) + 1);
            if (refills.say.length < 5) refills.say.push(`${got.map((g) => `${g.what} at ${g.t}`).slice(0, 4).join(', ')}: ${describeTouch(m)}, ${job.kind} width ${job.w} [${describeCase(c)}]`);
          }
          const limit = job.row === 'all' ? 60 : 36;
          if (m.ticks > limit) tooLong.push(m.ticks);
          if (isOver) over.push({ c, m, q, carried, gain });
        });
        const place = s.edge === undefined ? `${s.offset} m off the middle` : `${s.edge * 100} cm on the edge`;
        const cell = `${job.row} | ${place} | heading ${s.heading}`;
        const known = split.get(cell) ?? { n: 0, far: -Infinity, noPhase: -Infinity, all: [] };
        split.set(cell, known);
        known.n++;
        known.far = Math.max(known.far, best.metres);
        known.noPhase = Math.max(known.noPhase, ...all.map((m) => m.noPhase));
        known.all.push(best.metres);

        longest.push(c);
        longest.sort((a, b) => b.best.metres - a.best.metres);
        longest.length = Math.min(10, longest.length);
        if (job.kind === 'A') {
          metresA.set(compareKey, best.metres);
          compareFlight(c);
          continue;
        }
        const onA = metresA.get(compareKey);
        if (onA === undefined) continue;
        diffBA.push(best.metres - onA);
        longestA = Math.max(longestA, onA);
        longestB = Math.max(longestB, best.metres);
      }
    };

    // the control first: the plain top, straight along it, no keys
    for (const w of WIDTHS) {
      const straight = startsFor(w).map((s, i) => ({ s, i })).filter((q) => q.s.heading === 0);
      doJob({ kind: 'C', w, row: 'none', round: 0 }, straight);
    }

    const jobs: Job[] = [];
    for (const row of ROWS) {
      const rounds = row === 'all' ? PLANS : 1;
      for (let round = 0; round < rounds; round++)
        for (const w of WIDTHS) for (const kind of ['A', 'B'] as const) jobs.push({ kind, w, row, round });
    }
    const t0 = Date.now();
    let done = 0;
    while (done < jobs.length && (done === 0 || (Date.now() - t0) / 1000 < SECS)) {
      const job = jobs[done];
      doJob(job, startsFor(job.w).map((s, i) => ({ s, i })));
      done++;
    }

    // ---- the report
    for (const [name, tally] of tallies) {
      const rounds = name.endsWith(' all') ? ` (${tally.rounds} of ${PLANS} plans a start)` : '';
      lines.push(tally.line(name + rounds));
    }
    longest.forEach((c, n) => {
      const track: string[] = [];
      const end = c.r.ground < 0 ? c.bestTouch.last + 1 : c.r.ground;
      for (let t = c.bestTouch.first; t <= end; t += 6) {
        const q = c.r.at[t];
        track.push(`${f2(q.x)},${f2(q.y)},${f2(q.z)},${f2(c.r.vz[t])}`);
      }
      lines.push(`SLIDE longest ${n + 1}: ${c.kind} width ${c.w} ${c.row}: ${describeTouch(c.best)} [${describeCase(c)}]`);
      lines.push(`SLIDE longest ${n + 1} track from tick ${c.bestTouch.first}, every 6 ticks, x,y,z,vz: ${track.join(' ')}`);
    });
    for (const [cell, q] of split) lines.push(`SLIDE SPLIT ${cell}: ${q.n} touched, longest ${f2(q.far)} m, without Phase ${f2(q.noPhase)} m, median ${f2(median(q.all))} m`);
    over.sort((a, b) => b.carried - a.carried);
    lines.push(`SLIDE BAR: ${over.length} of ${judged} touches are over it (0.6 s, 2 m running, 2.5 m sprinting, without his dash and Phase steps); most carried ${f2(mostCarried)} m, longest ${mostTicks} ticks`);
    lines.push(`SLIDE GIVEN: ${refills.n} of ${judged} touches give something back: ${[...refills.kinds].map(([k, n]) => `${k} ${n}`).join(', ') || 'nothing'}`);
    for (const t of refills.say) lines.push(`SLIDE GIVEN case: ${t}`);
    lines.push(`SLIDE TIME: ${tooLong.length} of ${judged} touches over 0.6 s (a single move) or 1.0 s (the mix); longest ${mostTicks} ticks`);
    lines.push(`SLIDE RISE: after ${rises.over} of ${judged} touches he rises more than 2.5 m above the top; most ${f2(rises.most)} m`);
    for (const w of rises.say) lines.push(`SLIDE RISE case: ${w}`);
    lines.push(`SLIDE SHARE: ${longTouches} of ${judged} touches last longer than 0.6 s (${((100 * longTouches) / Math.max(1, judged)).toFixed(3)} %)`);
    for (const [w, n] of [...whys].sort((a, b) => b[1] - a[1]).slice(0, 14)) lines.push(`SLIDE WHY ${n}: ${w}`);
    for (const w of whySay) lines.push(`SLIDE WHY case: ${w}`);
    const known = over.filter((o) => Number.isFinite(o.gain)).sort((a, b) => b.gain - a.gain);
    lines.push(`SLIDE GAIN, all tries that touched: ${gains.over} of ${gains.n} get over 0.5 m farther than without the top; most ${f2(gains.most)} m: ${gains.say}`);
    lines.push(`SLIDE GAIN, the ${over.length} over the bar: ${known.filter((o) => o.gain > 0.5).length} of ${known.length} over 0.5 m, most ${f2(known[0]?.gain ?? NaN)} m, median ${f2(median(known.map((o) => o.gain)))} m`);
    for (const o of known.slice(0, 8)) lines.push(`SLIDE GAIN ${f2(o.gain)} m: carried ${f2(o.carried)}, ${o.c.r.touches.length} touches, ${describeTouch(o.m)}, ${o.c.kind} width ${o.c.w} [${describeCase(o.c)}]`);
    const long = over.filter((o) => o.m.ticks > 36).sort((a, b) => b.m.ticks - a.m.ticks);
    lines.push(`SLIDE LONG: ${long.length} touches over 0.6 s`);
    for (const o of long.slice(0, 5)) {
      const track: string[] = [];
      for (let t = o.q.first; t <= o.q.last + 1; t += 3) track.push(`${f2(o.c.r.at[t].x)},${f2(o.c.r.at[t].y)},${f2(o.c.r.at[t].z)},${f2(o.c.r.vz[t])}`);
      lines.push(`SLIDE LONG ${o.m.ticks} ticks, gain ${f2(o.gain)} m: ${describeTouch(o.m)}, ${o.c.kind} width ${o.c.w} [${describeCase(o.c)}]; from tick ${o.q.first}, every 3: ${track.join(' ')}`);
    }
    const groups = new Map<string, { n: number; first: (typeof over)[number] }>();
    for (const o of over) {
      const g = `${o.c.row}, ${o.c.start.edge === undefined ? `${o.c.start.offset} m off the middle` : `${o.c.start.edge * 100} cm on the edge`}, heading ${o.c.start.heading}`;
      const known = groups.get(g);
      if (known) known.n++;
      else groups.set(g, { n: 1, first: o });
    }
    for (const [g, q] of [...groups].slice(0, 60)) lines.push(`SLIDE OVER ${g}: ${q.n} times, worst ${f2(q.first.carried)} m carried, ${describeTouch(q.first.m)}, ${q.first.c.kind} width ${q.first.c.w} [${describeCase(q.first.c)}]`);
    const longer = diffBA.filter((d) => d > 0.1).length;
    const shorter = diffBA.filter((d) => d < -0.1).length;
    lines.push(
      `SLIDE B against A, ${diffBA.length} equal starts and plans that touched on both: longest ${f2(longestB)} against ${f2(longestA)} m; B minus A median ${f2(median(diffBA))} m, over 0.1 m longer ${longer}, shorter ${shorter}`,
    );
    const flightText = (what: string, q: Flight): string => {
      if (!q.best) return `${what}: none`;
      const b = q.best;
      return `${what}: ${q.gain.length} flights, total metres A minus D best ${f2(b.gain)} (A ${f2(b.total)}; width ${b.c.w} ${b.c.row}, ${describeCase(b.c)}), median ${f2(median(q.gain))}; metres after coming off, median ${f2(median(q.after))}`;
    };
    lines.push(`SLIDE flight after a touch on A against D | ${flightText('no moves', still)} | ${flightText('with moves', moving)}`);

    const left = new Map<string, number>();
    for (const job of jobs.slice(done)) left.set(nameOf(job), (left.get(nameOf(job)) ?? 0) + 1);
    const leftText = [...left].map(([name, n]) => (name.endsWith(' all') ? `${name} (${n} of ${PLANS} plans a start)` : name)).join('; ');
    lines.push(`SLIDE not tried within ${SECS} s: ${leftText || 'nothing, all rows ran'}`);

    // the longest try once more, with a new player and the same keys
    const top = longest.length > 0 ? longest[0] : null;
    let again = NaN;
    if (top) {
      const r = fly(top.kind, top.w, top.start, top.speed, { fixed: top.r.presses, onTouch: [], spin: false });
      again = Math.max(...r.touches.map((q) => measure(r, q).metres));
      lines.push(`SLIDE replay of the longest: ${again.toFixed(4)} m, first ${top.best.metres.toFixed(4)} m`);
    }
    console.log(lines.join('\n'));

    // ---- the controls (nothing about how far he gets on A and B)
    let onC = 0;
    let touchedA = 0;
    for (const [name, tally] of tallies) {
      if (name.startsWith('C ') && tally.best) onC = Math.max(onC, tally.best.best.metres);
      if (name.startsWith('A ')) touchedA += tally.touched;
    }
    expect(onC, 'C: metres run along the plain top').toBeGreaterThan(40);
    expect(touchedA, 'A: tries that touched the flagged top').toBeGreaterThan(0);
    expect(top).not.toBeNull();
    expect(Math.abs(again - (top?.best.metres ?? NaN)), 'the replay of the longest try').toBeLessThan(0.01);
  }, 900_000);
});

// ---------------------------------------------------------------- the short test: a shedding top is no foothold
// The Mechanics Lead's bars (2026-12-23, after this file's measurement): a touch never gives a spent double jump or dash back and is never ground; with
// one move the top carries him at most 0.5 m farther than the same flight without it, for at most 0.6 s; in a mix of moves he is on it at most 1.0 s
// and rises at most 2.5 m above it. Before the cure he glided along the whole wall, 60 m, with 0.5 to 2 cm of his body on its edge.
// Measured by the Movement Audit.
describe('SLIDE-ALONG: a flagged top is no foothold (always)', () => {
  const widths = [0.3, 3];
  const picked = (w: number): { s: Start; i: number }[] =>
    startsFor(w)
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => s.over > 0.5 && [0, 5, 15, 30, -5].includes(s.heading) && (s.edge === undefined ? s.offset !== 0.1 : [0.005, 0.01, 0.02, 0.05].includes(s.edge)));

  const check = (row: Row, rounds: number): { touched: number; carried: number; gain: number; ticks: number; rise: number; given: string[]; faults: string[] } => {
    const run = groundSpeed(false);
    const sprint = groundSpeed(true);
    const out = { touched: 0, carried: 0, gain: -Infinity, ticks: 0, rise: -Infinity, given: [] as string[], faults: [] as string[] };
    for (let round = 0; round < rounds; round++) {
      for (const [kind, w] of [['A', widths[0]], ['A', widths[1]], ['B', widths[1]]] as const) {
        for (const { s, i } of picked(w)) {
          const speed = s.sprint ? sprint : run;
          const r = fly(kind, w, s, speed, planFor(row, i, round));
          if (r.pushed) out.faults.push(`pushed by the physics: ${kind} ${w} ${JSON.stringify(s)}`);
          for (const q of r.touches) {
            const m = measure(r, q);
            out.touched++;
            out.carried = Math.max(out.carried, m.noPhase);
            out.ticks = Math.max(out.ticks, m.ticks);
            out.rise = Math.max(out.rise, riseAfter(r, q));
          }
          for (const g of r.given) out.given.push(`${g.what} at tick ${g.t}: ${kind} ${w} ${JSON.stringify(s)} ${JSON.stringify(r.presses)}`);
          if (row === 'all' || r.touches.length === 0 || r.ground < 0) continue;
          const plain = fly('D', 0, s, speed, { fixed: r.presses, onTouch: [], spin: false });
          out.gain = Math.max(out.gain, r.at[r.ground].z - plain.at[plain.ground].z);
        }
      }
    }
    return out;
  };

  it.each(['none', 'double', 'dash', 'phase', 'attack', 'spin'] as const)('one move, %s: nothing given back, at most 0.5 m farther and 0.6 s', (row) => {
    const o = check(row, 1);
    expect(o.touched, 'touches of the top').toBeGreaterThan(50);
    expect(o.faults).toEqual([]);
    expect(o.given.slice(0, 3)).toEqual([]);
    expect(o.gain, 'metres farther than without the top').toBeLessThanOrEqual(0.5);
    expect(o.ticks, 'steps on the top').toBeLessThanOrEqual(36);
  }, 60_000);

  it('a mix of moves: nothing given back, at most 1.0 s on it and 2.5 m above it', () => {
    const o = check('all', 6);
    expect(o.touched, 'touches of the top').toBeGreaterThan(300);
    expect(o.faults).toEqual([]);
    expect(o.given.slice(0, 3)).toEqual([]);
    expect(o.ticks, 'steps on the top').toBeLessThanOrEqual(60);
    expect(o.rise, 'metres above the top after a touch').toBeLessThanOrEqual(2.5);
  }, 60_000);

  it('the test can see a long way: he runs along a top that is not flagged', () => {
    const { s } = { s: startsFor(3).find((q) => q.over === 1 && q.offset === 0 && q.heading === 0 && !q.sprint)! };
    const r = fly('C', 3, s, groundSpeed(false), planFor('none', 0, 0));
    expect(Math.max(...r.touches.map((q) => measure(r, q).metres))).toBeGreaterThan(40);
  });
});
