// TWO BLADES CHASE THE PLAYER OVER A BANK AND WALK HOME. The ground outside the palace's east wall (`BANK`) is to be cut lower; the blades
// 3048 and 3049 (group 520) sit by the mill east of it. Measured with the cut (`on`) and without it (`off`): does each of them chase him
// across, does it stop or get stuck there, does it get home afterwards?
// The built journey with the palace's garrison, the first two courts beaten, wired as in `palaceLure.measure.test.ts`: the real player, the
// real gates, every input through the game's camera (`GameEye`), 0–3 frames late by the seed; his hearts are filled after every step.
//   WAKE → RUN (back to the postern, waiting for them) → POSTERN (until both have reached him) → AWAY (through it, out of their sight).
// He never attacks. The bot's rolls are used in RUN and POSTERN only: it rolls at the enemy, which in AWAY would carry him back to them.
// (63.5, 807) lies OUTSIDE the wall, on the bank: the postern leads west, into the drill yard.
// `globalThis.BANK_LEVELS` = { on, off }, each () => Level, called once; without it both are the journey as it is.
// Rows only under MEASURE=1. BANK_SEEDS=20  BANK_FROM=1  BANK_TRACE=1 (one line a second)
// MEASURE=1 npx vitest run src/mechanics/combat/palaceBank.measure.test.ts --maxWorkers=1
import { describe, expect, it } from 'vitest';
import type { Action, Actor, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { BarredGates } from '../../core/barredGates';
import { scriptedInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { alongYaw } from '../bandit/botkit';
import type { NinjaActor } from '../enemies/ninja';
import type { BenchEvent } from './bench';
import { fighterBot, GameEye, onLaunch, senseFor, viewOf } from './fighter';
import { CAMERA_LINE } from './lens.testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ENV = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;
type XZ = [number, number];
type Side = 'off' | 'on';
type Part = 'WAKE' | 'RUN' | 'POSTERN' | 'AWAY';

const BLADES = [3048, 3049];
const BEATEN = [500, 501, 502];
const BANK = { x0: 62, x1: 70, z0: 774, z1: 840 };
const GROUND_X = [62.8, 64, 66, 68, 70], GROUND_Z = [776, 790, 800, 807, 815, 830, 838];
/** the height the ground is looked for from: over the bank, under the postern wall's top */
const FROM_Y = 73;
const INN: XZ[] = [[65, 807], [72, 811.5], [80, 817], [84, 820]];
const POST: XZ = [63.5, 807];
const AWAY: XZ[] = [[56, 807], [45, 801], [20, 799.5]];
/** the wall's west face: past it he is through the postern (gate 12) */
const DOOR_X = 61.5, POSTERN_GATE = 12;
/** the wall's east face and a body: east of it nobody stands in the postern. The default ending waits until all three do, he back at his post (his own
 *  rolls carry him through the opening: in two spare runs he was gone from the yard's side, and the reds had followed him there) */
const OUTSIDE_X = 62.9, AT_POST = 1.5;
/** On foot he does not lose them (two spare runs: both still on him 90 s later, in the yard). So GONE_S after the door he is set down in the
 *  gate box, behind its walls: what is measured is their way back over the bank. */
const GONE_S = 1.5, GONE: XZ = [26, 757];
/** BANK_END=door: he goes through the postern first, and they after him (two spare runs: neither finds the door again on its way home, bank or
 *  no bank). The default: he is gone from the postern's outer side, while they are still on the bank; `door` below then counts from there. */
const BY_DOOR = ENV.BANK_END === 'door';

const HEARTS = 7;
const WAKE_S = 25, POSTERN_S = 60, HOME_S = 90;
/** s: so long he waits for them in RUN at all; RUN's end, wherever he is; to get through the door */
const WAIT_S = 60, RUN_S = 90, DOOR_S = 30;
/** m: he waits for them beyond the first, and goes on within the second */
const WAIT_FAR = 9, GO_NEAR = 5;
const REACHED = 3, HOME_M = 1.5;
/** m in plan: less is standing still (a stop; stuck); s in a row that count */
const STOP_M = 0.3, STUCK_M = 0.05, LONG_S = 3;
/** m a step, s in a row: the player held */
const HELD_M = 0.01, HELD_S = 0.5;
/** the way home (`PCB2 WAY`): m, s: standing against something, and from when on it is listed (WAY.held, `wayHome.ts`; the red asks after 2 s, or up to 6) */
const LEAN_M = 0.1, LEAN_S = 1;
/** the inside of the first court's east wall, where they stood up to 5.4 s */
const AT_WALL = (p: Vec3) => p.x > 57 && p.x < 62 && p.z > 817 && p.z < 825;
/** the roles that walk, and how near its goal each counts as there (`moveTo`'s arrival in `ninja.ts`, 5 cm more) */
const WALKS: Partial<Record<string, number>> = { chase: 0.85, search: 0.85, investigate: 0.65, return: 0.3 };
/** the same for one that is after a player it SEES: its role is then one of these, never `chase` */
const CLOSES: Partial<Record<string, number>> = { melee: 1.2, ring: 0.4 };
const ATTACKS = new Set(['windup', 'attack', 'throw']);

const live = (a: Actor) => a.hp() > 0;
const awake = (a: Actor) => live(a) && a.awareness() !== 'unaware';
const flat = (p: { x: number; z: number }, q: { x: number; z: number }) => Math.hypot(p.x - q.x, p.z - q.z);
const onBank = (p: Vec3) => p.x >= BANK.x0 && p.x <= BANK.x1 && p.z >= BANK.z0 && p.z <= BANK.z1;
const p1 = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const num = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-');
const secs = (v: number, no: string) => (v < 0 ? no : `${num(v)} s`);
const med = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); return !s.length ? NaN : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

interface Spell { s: number; at: string; what: string }
/** Standing still: the time in a row, while `on`, within `r` m of where the stretch began. */
class Still {
  best: Spell = { s: 0, at: '-', what: '' };
  /** every stretch of LONG_S and more */
  readonly long: Spell[] = [];
  private from: Vec3 | null = null;
  private since = 0;
  private open: Spell | null = null;
  constructor(private readonly r: number, private readonly least = LONG_S) {}
  step(on: boolean, p: Vec3, t: number, what: () => string): void {
    if (!on) { this.from = null; this.open = null; return; }
    if (!this.from || flat(this.from, p) >= this.r) { this.from = { ...p }; this.since = t; this.open = null; }
    const s = t - this.since;
    if (this.open) this.open.s = s;
    else if (s >= this.least - 1e-6) this.long.push((this.open = { s, at: p1(p), what: what() }));
    if (s > this.best.s) this.best = { s, at: p1(p), what: what() };
  }
}
interface Deep { m: number; at: string }

interface Blade {
  id: number;
  /** s since the start: first on the bank while alert, first within REACHED of him in POSTERN; −1 never */
  bankAt: number;
  posternAt: number;
  /** within REACHED of him, awake, on the bank or in POSTERN */
  crossed: boolean;
  /** the farthest west it came while awake */
  west: number;
  /** on the bank, awake, he more than REACHED away: without an attack under way (the brief's), and attacks or not (one that stands and throws) */
  stop: Still;
  stood: Still;
  /** walking by its role and not there yet; and the same for one that sees him, he more than REACHED away */
  stuck: Still;
  balked: Still;
  /** s after he went through the door: home for good (−1 not), and when it was last alert (−1 never since) */
  home: number;
  alertTill: number;
  /** s in each phase of its way home (`wayHome.ts`) after he was lost, and s it stood still in all until it was home */
  phases: Record<string, number>;
  stoodAway: number;
  /** on its way home and not looking for one: every stand of LEAN_S and more; and each time it began to look (s after the door, where, out of which phase, s stood there) */
  lean: Still;
  asks: { s: number; at: string; out: string; stood: number; wall: boolean; mate: number; sinceWall: number; sinceNear: number }[];
  /** on its STRAIGHT way home: s after the door when it first came to the inside of the first court's east wall (−1 never); its nearest to its post, m, and when */
  wallAt: number;
  nearD: number;
  nearAt: number;
  phase: string;
  leanS: number;
  leanAt: Vec3 | null;
  end: string;
  alertAtEnd: boolean;
  water: Deep;
}
interface Out {
  seed: number;
  lag: number;
  end: 'both home' | 'time over' | 'not through the door' | 'died' | '';
  /** alert at the end of WAKE */
  woken: number[];
  wokeAt: number;
  runS: number;
  notes: string[];
  /** from where he vanished, the two and gate 12 at that step */
  gone: string;
  doorAt: number;
  blades: Blade[];
  water: Deep;
  held: Spell;
  damage: number;
  others: number[];
  cam: number;
  warnings: string[];
}

let levels: Record<Side, Level> | null = null;
function levelOf(side: Side): Level {
  if (!levels) {
    const given = (globalThis as B).BANK_LEVELS as { on: () => Level; off: () => Level } | undefined;
    console.log(`PCB2 ${CAMERA_LINE}`);
    if (given) levels = { off: given.off(), on: given.on() };
    else {
      console.log('PCB2 NO SWITCH: both levels the same');
      const one = buildJourney(1);
      levels = { off: one, on: one };
    }
    for (const k of ['off', 'on'] as Side[]) {
      const ph = new PhysicsWorld(structuredClone(levels[k]));
      console.log(`PCB2 GROUND ${k} | x ${GROUND_X.join(', ')} | ${GROUND_Z.map((z) => `z ${z}: ${GROUND_X.map((x) => num(ph.groundHeight(x, z, FROM_Y).y, 2)).join(' ')}`).join(' | ')}`);
    }
  }
  return levels[side];
}

/** A way walked point by point. A point he has gone past (a roll, a turn round a body) counts as reached. */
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

function run(side: Side, seed: number, trace: boolean): Out {
  const L = structuredClone(levelOf(side)), rng = new Rng(seed);
  const a = rng.next() * 2 * Math.PI, d = 0.5 * Math.sqrt(rng.next()), sx = INN[0][0] + d * Math.sin(a), sz = INN[0][1] + d * Math.cos(a);
  const spawns = L.spawns.enemies.filter((e) => e.groupId >= 500 && e.groupId <= 540 && !BEATEN.includes(e.groupId));
  const posts = new Map(spawns.map((e) => [e.id, { ...e.pos }]));
  L.spawns.player = { x: sx, y: new PhysicsWorld(L).groundHeight(sx, sz, FROM_Y).y, z: sz };
  L.spawns.playerYaw = Math.atan2(INN[1][0] - sx, INN[1][1] - sz);

  const sim = new Sim(L, { activation: true });
  const player = components.createPlayer(sim, L) as unknown as Actor & B;
  const warnings: string[] = [];
  const opened = (L.barredGates ?? []).filter((g) => g.groups.every((q) => BEATEN.includes(q))).map((g) => g.id);
  const gates = new BarredGates(sim, { opened, warn: (m) => warnings.push(`${sim.time.toFixed(1)} s: ${m}`) });
  components.spawnSome(sim, L, spawns);
  gates.restore();
  if (!opened.includes(POSTERN_GATE)) throw new Error('the postern is not open');
  const enemies = sim.actors.filter((q) => q !== player);
  const pair = BLADES.map((id) => {
    const q = enemies.find((e) => e.id === id);
    if (!q) throw new Error(`no blade ${id} in the level`);
    return q as NinjaActor;
  });
  const rest = enemies.filter((q) => !BLADES.includes(q.id));

  const eye = new GameEye(sim.physics, player, L.spawns.playerYaw);
  const o: Out = {
    seed, lag: Math.floor(new Rng(seed * 7919 + 17).next() * 4), end: '', woken: [], wokeAt: -1, runS: 0, notes: [], gone: '', doorAt: -1,
    blades: BLADES.map((id) => ({
      id, bankAt: -1, posternAt: -1, crossed: false, west: Infinity, stop: new Still(STOP_M), stood: new Still(STOP_M), stuck: new Still(STUCK_M), balked: new Still(STUCK_M),
      home: -1, alertTill: -1, phases: {}, stoodAway: 0, lean: new Still(LEAN_M, LEAN_S), asks: [], phase: '', leanS: 0, leanAt: null, wallAt: -1, nearD: Infinity, nearAt: -1, end: '', alertAtEnd: false, water: { m: 0, at: '-' },
    })),
    water: { m: 0, at: '-' }, held: { s: 0, at: '-', what: '' }, damage: 0, others: [], cam: 0, warnings,
  };
  /** One step; the input as it went in. (The camera far behind him, as after the level put him back, is only counted.) */
  const step = (i: InputState | null): InputState => {
    let q: InputState;
    try {
      q = eye.see(i);
    } catch (e) {
      if (!(e instanceof Error) || !e.message.startsWith('CAMERA GUARD')) throw e;
      o.cam++;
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

  const bot = fighterBot({ eye, seed, physics: sim.physics, view: viewOf(enemies), notice: onLaunch });
  const queued: (InputState | null)[] = [];
  const t0 = sim.time, him = (): Vec3 => player.pos;
  const say = (m: string) => { if (trace) console.log(`PCBT ${side} seed ${seed} | ${num(sim.time - t0)} s | ${m}`); };
  const clear = (to: XZ) => {
    const p = him(), y = sim.physics.groundHeight(to[0], to[1], p.y + 3).y;
    return sim.physics.lineOfSight({ x: p.x, y: p.y + 1, z: p.z }, { x: to[0], y: y + 1, z: to[1] });
  };
  const toward = (to: XZ) => Math.atan2(to[0] - him().x, to[1] - him().z);
  const left = (to: XZ) => Math.hypot(to[0] - him().x, to[1] - him().z);
  let w: Walk = { pts: INN, k: 1, from: [sx, sz] };
  const arrived = () => w.k === w.pts.length - 1 && left(w.pts[w.k]) < 0.8;
  const walk = (keys: Action[] = []): InputState | null => {
    advance(w, him(), clear);
    return arrived() ? null : alongYaw(player, toward(w.pts[w.k]), null, ['forward', ...(left(w.pts[w.pts.length - 1]) < 2.5 ? [] : keys)]);
  };
  let returning = false;
  /** He stands at `at`; pushed more than 1.5 m from it he walks back. */
  const stand = (at: XZ): InputState | null => {
    if (left(at) > 1.5) returning = true;
    else if (left(at) < 0.5) returning = false;
    return returning ? alongYaw(player, toward(at), null, ['forward']) : null;
  };
  const wet = (deep: Deep, p: Vec3) => {
    const m = (sim.physics.waterAt(p.x, p.z)?.surfaceY ?? -Infinity) - p.y;
    if (m > deep.m) { deep.m = m; deep.at = p1(p); }
  };

  // (`as Part`: `enter` sets it, which the compiler does not follow)
  let part = 'WAKE' as Part, partAt = sim.time, waiting = false, there = false, heldS = 0;
  let gone = false;
  const enter = (p: Part, pts: XZ[]) => {
    part = p;
    partAt = sim.time;
    waiting = there = returning = false;
    w = { pts, k: 0, from: [him().x, him().z] };
    say(`${p} from ${p1(him())}`);
  };

  for (let n = 0; !o.end; n++) {
    // ——— what he does (the bot is asked on every step: it keeps count of the strikes)
    const near = Math.min(Infinity, ...pair.filter(awake).map((q) => flat(q.pos, him())));
    const roll = bot.decide(senseFor(sim, player, [...pair.filter(awake), ...rest.filter((q) => awake(q) && Math.abs(q.pos.y - him().y) < 2.5 && flat(q.pos, him()) < 12)], events));
    let inp: InputState | null;
    if (part === 'WAKE') inp = walk();
    else if (part === 'AWAY') {
      // (first into line with the opening, 3 m wide, so that he doesn't rub along its jamb)
      if (gone) inp = stand(GONE);
      else if (him().x > DOOR_X && Math.abs(him().z - POST[1]) > 0.8) inp = alongYaw(player, toward(POST), null, ['forward']);
      else inp = walk(['sprint']);
    } else {
      if (near > WAIT_FAR) waiting = true;
      else if (near < GO_NEAR) waiting = false;
      inp = part === 'POSTERN' ? stand(POST) : waiting && sim.time - partAt < WAIT_S ? null : walk();
      if (roll?.pressed.dodge) {
        inp = scriptedInput((['forward', 'back', 'left', 'right'] as Action[]).filter((k) => roll.down[k]), ['dodge'], [], roll.cameraYaw);
        inp.cameraPitch = roll.cameraPitch;
      }
    }
    queued.push(inp);
    const before = { ...him() }, q = step(queued.length > o.lag ? queued.shift()! : null), t = sim.time;

    // ——— what happened on this step
    events = heard;
    heard = [];
    for (const e of events) {
      if (e.type === 'playerDamaged') o.damage += Number(e.p.amount);
      else if (e.type === 'playerReturned') o.notes.push(`put back by the level (${String(e.p.reason)}) in ${part} at ${num(t - t0)} s`);
    }
    if (part === 'AWAY' && o.doorAt < 0 && him().x < DOOR_X) { o.doorAt = t - t0; say('through the door'); }
    const door = o.doorAt < 0 ? -1 : t - t0 - o.doorAt;
    wet(o.water, him());
    const v = player.view();
    heldS = (q.move.x !== 0 || q.move.y !== 0) && flat(before, him()) < HELD_M && v.grounded && onBank(him()) ? heldS + FIXED_DT : 0;
    if (heldS > o.held.s) o.held = { s: heldS, at: p1(him()), what: `${part}, ${v.anim}` };
    for (const [k, e] of pair.entries()) {
      const b = o.blades[k], g = e.debug(), ev = e.view(), up = awake(e), bank = onBank(e.pos), far = flat(e.pos, him()), off = far > REACHED;
      const what = () => `${g.role} ${g.awareness} in ${part}, he ${num(far)} m away`;
      if (up) b.west = Math.min(b.west, e.pos.x);
      if (up && bank && b.bankAt < 0 && g.awareness === 'alert') b.bankAt = t - t0;
      if (up && !off && (bank || part === 'POSTERN')) b.crossed = true;
      if (up && !off && part === 'POSTERN' && b.posternAt < 0) b.posternAt = t - t0;
      b.stop.step(up && bank && off && !ev.telegraph && !ATTACKS.has(ev.anim), e.pos, t, what);
      b.stood.step(up && bank && off, e.pos, t, what);
      // (no goal: it is not walking just now, but looks round, or is in the middle of an action)
      const under = (roles: Partial<Record<string, number>>) => live(e) && g.goal !== null && flat(e.pos, g.goal) > (roles[g.role] ?? Infinity);
      b.stuck.step(under(WALKS), e.pos, t, what);
      b.balked.step(up && off && under(CLOSES), e.pos, t, what);
      wet(b.water, e.pos);
      if (door >= 0) {
        if (g.awareness === 'alert') b.alertTill = door;
        if (b.home < 0) {
          const ph = (e as B).wayHome?.phase as string | undefined, v = (e as B).vel as Vec3 | undefined;
          if (ph) b.phases[ph] = (b.phases[ph] ?? 0) + FIXED_DT;
          const asking = ph === 'ask' || ph === 'wait', walking = live(e) && g.role === 'return' && !asking;
          b.lean.step(walking, e.pos, t, () => `${ph ?? 'straight'}${AT_WALL(e.pos) ? ', east wall' : ''}`);
          if (walking && !ph) {
            if (b.wallAt < 0 && e.pos.x > 59.5 && e.pos.x < 62 && e.pos.z > 795 && e.pos.z < 830) b.wallAt = door;
            const d = flat(e.pos, posts.get(e.id)!);
            if (d < b.nearD - 0.05) { b.nearD = d; b.nearAt = door; }
          }
          if (ph === 'ask' && b.phase !== 'ask') b.asks.push({ s: door, at: p1(e.pos), out: b.phase || 'straight', stood: b.leanS, wall: AT_WALL(e.pos), mate: Math.min(...pair.filter((m) => m !== e && live(m)).map((m) => flat(m.pos, e.pos))), sinceWall: b.wallAt < 0 ? NaN : door - b.wallAt, sinceNear: b.nearAt < 0 ? NaN : door - b.nearAt });
          if (!walking || !b.leanAt || flat(b.leanAt, e.pos) > LEAN_M) { b.leanAt = walking ? { ...e.pos } : null; b.leanS = 0; } else b.leanS += FIXED_DT;
          b.phase = ph ?? '';
          if (v && Math.hypot(v.x, v.z) < 0.2) b.stoodAway += FIXED_DT;
        }
        if (!live(e) || up || flat(e.pos, posts.get(e.id)!) > HOME_M) b.home = -1;
        else if (b.home < 0) b.home = door;
      }
    }
    for (const r of rest) if (awake(r) && !o.others.includes(r.id)) o.others.push(r.id);
    if (trace && n % 60 === 0) say(`${part}${waiting && part === 'RUN' ? ' waiting' : ''}${there ? ' standing' : ''} he ${p1(him())} | ${pair.map((e) => `${e.id} ${p1(e.pos)} ${live(e) ? e.awareness() : 'DEAD'} ${e.debug().role}`).join(' | ')}`);

    // ——— the plan
    const since = t - partAt;
    if (!player.alive()) o.end = 'died';
    else if (part === 'WAKE') {
      const alert = pair.filter((e) => live(e) && e.awareness() === 'alert');
      if (alert.length === pair.length || since >= WAKE_S) {
        o.woken = alert.map((e) => e.id);
        o.wokeAt = t - t0;
        enter('RUN', [...INN.slice(1, w.k).reverse(), POST]);
      }
    } else if (part === 'RUN') {
      if (arrived() || since >= RUN_S) {
        o.runS = since;
        if (!arrived()) o.notes.push(`RUN over after ${RUN_S} s at ${p1(him())}`);
        enter('POSTERN', [POST]);
      }
    } else if (part === 'POSTERN') {
      const outside = him().x > OUTSIDE_X && left(POST) < AT_POST && pair.every((e) => !live(e) || e.pos.x > OUTSIDE_X);
      if ((o.blades.every((b) => b.posternAt >= 0) && (BY_DOOR || outside)) || since >= POSTERN_S) {
        o.gone = `he ${p1(him())}, ${pair.map((e) => `${e.id} ${p1(e.pos)}`).join(', ')}, ${outside ? 'all outside the wall' : 'NOT ALL OUTSIDE'}, gate ${POSTERN_GATE} ${gates.openedIds().includes(POSTERN_GATE) ? 'open' : 'SHUT'}`;
        enter('AWAY', AWAY);
        if (!BY_DOOR) o.doorAt = t - t0;
      }
    } else {
      if (!gone && door >= (BY_DOOR ? GONE_S : 0)) {
        gone = there = true;
        player.teleport({ x: GONE[0], y: sim.physics.groundHeight(GONE[0], GONE[1], 69).y + 0.01, z: GONE[1] }, sim.context(scriptedInput(), FIXED_DT), 0);
        queued.length = 0;
        say('set down out of their sight');
      }
      there ||= arrived();
      if (door < 0) { if (since >= DOOR_S) { o.end = 'not through the door'; o.notes.push(`he stood at ${p1(him())}`); } }
      else if (o.blades.every((b) => b.home >= 0)) o.end = 'both home';
      else if (door >= HOME_S) { o.end = 'time over'; if (!there) o.notes.push(`never at the end of his way, but at ${p1(him())}`); }
    }
    h.hp = h.max;
  }
  for (const [k, e] of pair.entries()) {
    const b = o.blades[k], g = e.debug(), moved = flat(g.post, posts.get(e.id)!);
    b.end = `${p1(e.pos)} ${live(e) ? g.awareness : 'DEAD'} ${g.role}, ${num(flat(e.pos, posts.get(e.id)!))} m from its post${moved > 0.5 ? `, HAS GIVEN IT UP for ${p1(g.post)}` : ''}`;
    // (rn/enemies-way-home: how his way home stands, `wayHome.ts`; nothing on a head without it)
    const w = e as B, last = w.trail?.last?.() as Vec3 | null | undefined;
    if (b.home < 0) b.end += `, wayHome ${w.wayHome ? `phase ${w.wayHome.phase}, tries ${w.wayHome.tries}` : 'none'}, trail's last ${last ? p1(last) : 'none'}`;
    b.alertAtEnd = live(e) && g.awareness === 'alert';
  }
  return o;
}

const yes = (b: boolean) => (b ? 'yes' : 'no');
const spell = (q: Spell) => `${num(q.s)} s at ${q.at}${q.what ? ` (${q.what})` : ''}`;
const spells = (qs: Spell[]) => qs.map(spell).join('; ') || 'no';
const deep = (q: Deep) => (q.m > 0 ? `${num(q.m, 2)} m at ${q.at}` : 'none');
const homeText = (r: Out, b: Blade) => (b.home >= 0 ? `${num(b.home)} s` : r.doorAt < 0 ? `not measured, ${b.end}` : `NOT HOME: ${b.end}`);
function line(side: Side, r: Out): string {
  return [
    `PCB2 ${side}`, `seed ${r.seed}`, r.end.toUpperCase(), `lag ${r.lag}`,
    `woke ${r.woken.length} of ${BLADES.length} by ${num(r.wokeAt)} s`, `RUN ${num(r.runS)} s`, `${BY_DOOR ? 'through the door' : 'gone from the postern'} at ${secs(r.doorAt, 'never')}`, `at that step ${r.gone || '-'}`,
    ...r.blades.flatMap((b) => [
      `${b.id}: on the bank ${secs(b.bankAt, 'never')}`, `crossed ${yes(b.crossed)}, with him at the postern ${secs(b.posternAt, 'never')}, farthest west x ${num(b.west)}`,
      `longest stop on it ${spell(b.stop.best)}, attacks included ${num(b.stood.best.s)} s`,
      `stuck ${spells(b.stuck.long)}`, `still though closing in on him ${spells(b.balked.long)}`,
      `home ${homeText(r, b)}`, `stood ${num(b.stoodAway)} s till then`, `way home ${Object.entries(b.phases).map(([k, v]) => `${k} ${num(v)} s`).join(', ') || 'not needed'}`, `last alert ${secs(b.alertTill, 'before the door')}${b.alertTill < 0 ? '' : ' after the door'}`, `water ${deep(b.water)}`,
    ]),
    `he: water ${deep(r.water)}`, `held ${spell(r.held)}`, `damage ${r.damage}`,
    `others awake: ${r.others.join(', ') || 'none'}`, `camera past 9 m ${r.cam} steps`, `notes: ${r.notes.join('; ') || 'none'}`, `gate warnings: ${r.warnings.join('; ') || 'none'}`,
  ].join(' | ');
}
/** The way home, red by red: its stands and its questions. */
const wayLine = (r: Out) => [`PCB2 WAY | seed ${r.seed}`, ...r.blades.map((b) => `${b.id}: home ${secs(b.home, 'NOT')}, stood ${spells(b.lean.long)}, asked ${b.asks.length}${b.asks.map((a) => ` [${num(a.s)} s at ${a.at}${a.wall ? ' east wall' : ''}, out of ${a.out}, after standing ${num(a.stood)} s, ${num(a.sinceWall)} s after he came to the wall, ${num(a.sinceNear)} s after his nearest to his post, the other ${num(a.mate)} m off]`).join('')}`)].join(' | ');
function waySum(rs: Out[]): string {
  return ['PCB2 WAY SUM', `runs ${rs.length}`, ...BLADES.map((id, k) => {
    const bs = rs.map((r) => r.blades[k]), at = (wall: boolean) => bs.flatMap((b) => b.lean.long.filter((q) => q.what.includes('east wall') === wall)), top = (qs: Spell[]) => `${qs.length}, longest ${num(Math.max(0, ...qs.map((q) => q.s)))} s`;
    return `${id}: home ${bs.filter((b) => b.home >= 0).length}, stands of ${LEAN_S} s and more at the east wall ${top(at(true))}, elsewhere ${top(at(false))}, asked ${bs.reduce((n, b) => n + b.asks.length, 0)} times (${bs.map((b) => b.asks.length).join(' ')}), of these at the east wall ${bs.reduce((n, b) => n + b.asks.filter((a) => a.wall).length, 0)}, first question after he came to the wall: median ${num(med(bs.flatMap((b) => b.asks.slice(0, 1).map((a) => a.sinceWall)).filter(Number.isFinite)))} s, longest ${num(Math.max(0, ...bs.flatMap((b) => b.asks.slice(0, 1).map((a) => a.sinceWall)).filter(Number.isFinite)))} s, after his nearest to his post: median ${num(med(bs.flatMap((b) => b.asks.slice(0, 1).map((a) => a.sinceNear)).filter(Number.isFinite)))} s`;
  })].join(' | ');
}
function summary(side: Side, rs: Out[]): string {
  const seeds = (f: (r: Out) => string | false) => { const a = rs.map((r) => ({ r, s: f(r) })).filter((x) => x.s !== false); return `${a.length}${a.length ? ` (${a.map((x) => `seed ${x.r.seed}${x.s ? ` ${x.s}` : ''}`).join('; ')})` : ''}`; };
  const deepest = (of: (r: Out) => Deep) => { const r = rs.reduce((b, q) => (of(q).m > of(b).m ? q : b)); return of(r).m > 0 ? `${deep(of(r))}, seed ${r.seed}` : 'none'; };
  return [
    `PCB2 SUM ${side}`, `runs ${rs.length}`, `not all outside the wall as he vanished ${rs.filter((r) => !r.gone.includes('all outside the wall')).length}`, `both woken ${rs.filter((r) => r.woken.length === BLADES.length).length}`, `not through the door ${seeds((r) => r.doorAt < 0 && '')}`,
    ...BLADES.flatMap((id, k) => {
      const of = (r: Out) => r.blades[k], home = rs.map((r) => of(r).home).filter((s) => s >= 0);
      return [
        `${id}: crossed ${rs.filter((r) => of(r).crossed).length}, not ${seeds((r) => !of(r).crossed && `farthest west x ${num(of(r).west)}`)}`,
        `with him at the postern ${rs.filter((r) => of(r).posternAt >= 0).length}`,
        `stopped over ${LONG_S} s ${seeds((r) => of(r).stop.long.length > 0 && spells(of(r).stop.long))}`,
        `the same, attacks included ${seeds((r) => of(r).stood.long.length > 0 && '')}`,
        `stuck ${seeds((r) => of(r).stuck.long.length > 0 && spells(of(r).stuck.long))}`,
        `still though closing in on him ${seeds((r) => of(r).balked.long.length > 0 && spells(of(r).balked.long))}`,
        `home within ${HOME_S} s ${home.length}, median ${num(med(home))} s, longest ${num(Math.max(...home))} s`,
        `not home, still after him ${seeds((r) => r.doorAt >= 0 && of(r).home < 0 && of(r).alertAtEnd && of(r).end)}`,
        `not home, else ${seeds((r) => r.doorAt >= 0 && of(r).home < 0 && !of(r).alertAtEnd && of(r).end)}`,
        `deepest water ${deepest((r) => of(r).water)}`,
      ];
    }),
    `he: deepest water ${deepest((r) => r.water)}`, `held longer than ${HELD_S} s ${seeds((r) => r.held.s > HELD_S && spell(r.held))}`,
  ].join(' | ');
}
/** The seeds in which the two levels differ: a yes against a no, with what each run wrote. */
function pairs(off: Out[], on: Out[]): string {
  const found: string[] = [];
  for (const p of off) {
    const q = on.find((r) => r.seed === p.seed);
    if (!q) continue;
    for (const [k, id] of BLADES.entries()) {
      const tell = (name: string, is: (b: Blade) => boolean, text: (r: Out, b: Blade) => string) => {
        if (is(p.blades[k]) !== is(q.blades[k])) found.push(`seed ${p.seed} ${id} ${name}: off ${text(p, p.blades[k])}, on ${text(q, q.blades[k])}`);
      };
      tell('crossed', (b) => b.crossed, (_, b) => yes(b.crossed));
      tell('stopped', (b) => b.stop.long.length > 0, (_, b) => spell(b.stop.best));
      tell('stuck', (b) => b.stuck.long.length > 0, (_, b) => spells(b.stuck.long));
      tell('home', (b) => b.home >= 0, homeText);
    }
  }
  return ['PCB2 PAIRS', `seeds ${off.length}`, ...(found.length ? found : ['no difference'])].join(' | ');
}

describe('two blades chase him over the bank by the east wall and walk home (MEASURE=1)', () => {
  const on = ENV.MEASURE === '1' ? it : it.skip, N = Number(ENV.BANK_SEEDS ?? 20), from = Number(ENV.BANK_FROM ?? 1);
  const all: Record<Side, Out[]> = { off: [], on: [] };
  // (BANK_ONE=1: the level as it is, once)
  const one = ENV.BANK_ONE === '1';
  for (const side of (one ? ['off'] : ['off', 'on']) as Side[])
    on(side, { timeout: 7_200_000 }, () => {
      for (let k = 0; k < N; k++) {
        const r = run(side, from + k, ENV.BANK_TRACE === '1');
        all[side].push(r);
        console.log(line(side, r));
        console.log(wayLine(r));
      }
      expect(all[side].length).toBeGreaterThan(0);
      expect(all[side].filter((r) => r.end !== '')).toHaveLength(N);
      console.log(summary(side, all[side]));
      console.log(waySum(all[side]));
    });
  (one ? it.skip : on)('off against on', { timeout: 7_200_000 }, () => {
    expect([all.off.length, all.on.length], 'both rows are needed').toEqual([N, N]);
    console.log(pairs(all.off, all.on));
  });
});
