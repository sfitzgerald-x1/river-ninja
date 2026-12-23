// THE DRILL YARD's FIGHT AFTER TWO REDS WERE LURED INTO IT, AND WITHOUT. The mill's two (3048, 3049; group 520) used to stay in the yard when
// he lured them in through the postern and lost them there; since `enemies/wayHome.ts` they walk home. Is the yard's own fight then the same?
// One pair (a seed) is two runs on two copies of the built journey, the palace's garrison in it, 500 to 502 beaten and not in the world:
//   LURED      the lure of `palaceBank.measure.test.ts` with its BANK_END=door: WAKE → RUN → POSTERN → AWAY, set down out of their sight in the
//              gate box; until both are home, or HOME_S after that. Its steps are T.
//   NOT LURED  the same start, set down at that place at once; there he stands for T steps.
// Then the same in both: the drill court's start, 10 s of standing, 501 and 502 spawned and their gates barred, and the fight of
// `palaceCourts.measure.test.ts` (court `drill`, PC_BOT=launch). Compared from the spawn on, step by step: he, 501, 502, all that flies.
// TAKEN OUT OF THE COMPARISON, the same way in every run (`level` below), since they differ by what went before and not by where the two reds are:
//   the simulation's time (sums of 1/60 s round differently), its step count (who is thinned on which step) and its next free id;
//   the player's own clocks (motor, sword), his time since a hit and since a fight, his return points;
//   the cells of the ground planner sampled so far (a budget a step: a known cell is answered sooner), and the climbers' graph (built at the start);
//   the palace's other squads (he stood near them, or did not: thinned, asleep, awake): they leave before the 10 s and come fresh with 501 and 502.
// An enemy's random numbers are its own, seeded by its id: nothing to take out. The two reds stay as they are. What still differs in the PLAYER at
// the spawn is printed (PCY STATE). THE CONTROL: not lured with T against not lured with T + 300 steps, the first seed; it must be identical.
// Rows only under MEASURE=1. YARD_SEEDS=20  YARD_FROM=1  YARD_TRACE=1 (one line a second)
// MEASURE=1 PC_LENS=1 npx vitest run src/mechanics/combat/palaceHomeYard.measure.test.ts --maxWorkers=1
import { describe, expect, it } from 'vitest';
import type { Action, Actor, InputState, Level } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { BarredGates } from '../../core/barredGates';
import { scriptedInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { dropInFlightProjectiles } from '../../game/resume';
import { buildJourney } from '../../world/ascent/journey';
import { MAIN_WAY } from '../../world/journey/palace/palace';
import { alongYaw } from '../bandit/botkit';
import { GRID, GroundPlanner } from '../bandit/groundPath';
import { forgetSquad, prepareNav } from '../enemies';
import type { NinjaActor } from '../enemies/ninja';
import { WAY } from '../enemies/wayHome';
import { forgetWhites } from '../phantom';
import type { BenchEvent } from './bench';
import { fighterBot, GameEye, onLaunch, senseFor, viewOf } from './fighter';
import { CAMERA_LINE } from './lens.testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
type XZ = [number, number];
type Body = Actor & { groupId?: number };
type Part = 'WAKE' | 'RUN' | 'POSTERN' | 'AWAY' | 'GONE' | 'STAND' | 'FIGHT';
const ENV = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;

const REDS = [3048, 3049], MILL = 520, BEATEN = [500, 501, 502], FIRST = 501, COURT = [501, 502];
// ——— the lure, as in palaceBank.measure.test.ts
const FROM_Y = 73, POSTERN_GATE = 12, DOOR_X = 61.5;
const INN: XZ[] = [[65, 807], [72, 811.5], [80, 817], [84, 820]], POST: XZ = [63.5, 807], AWAY: XZ[] = [[56, 807], [45, 801], [20, 799.5]], GONE: XZ = [26, 757];
const WAKE_S = 25, WAIT_S = 60, RUN_S = 90, POSTERN_S = 60, DOOR_S = 30, GONE_S = 1.5, HOME_S = 120;
const WAIT_FAR = 9, GO_NEAR = 5, REACHED = 3, HOME_M = 1.5;
// ——— the fight, as court `drill` in palaceCourts.measure.test.ts
const DRILL: XZ[] = [[28, 787], ...MAIN_WAY.slice(0, 4)], FLOOR_Y = 69;
const HEARTS = 7, STAND_S = 10, FIGHT_S = 120, CONTROL_STEPS = 300;
/** the time (s) and the next free id every run goes on from: later than any lure ends, over any id it used */
const CLOCK = 1000, NEXT_ID = 500_000;

const gone = (a: Actor) => a.hp() <= 0;
const awake = (a: Actor) => !gone(a) && a.awareness() !== 'unaware';
const flat = (p: { x: number; z: number }, q: { x: number; z: number }) => Math.hypot(p.x - q.x, p.z - q.z);
const p1 = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const p6 = (p: Vec3) => `(${p.x.toFixed(6)}, ${p.y.toFixed(6)}, ${p.z.toFixed(6)})`;
const yes = (b: boolean) => (b ? 'yes' : 'no');

interface Run {
  /** steps from the start to the set-down at the court */
  steps: number;
  /** what went otherwise in the lure ('' nothing) */
  lure: string;
  /** each red: the farthest west it came, s from the moment he was lost until it was home for good (−1 not) */
  reds: { id: number; west: number; home: number }[];
  /** where the two stand at the end of the lure, at the spawn and at the end */
  lured: string;
  atSpawn: string;
  atEnd: string;
  /** a step: he, each of the court, each thing in the air */
  rows: string[][];
  end: 'cleared' | 'died' | 'time over';
  lost: number;
  secs: number;
  state: Map<string, string>;
  cam: number;
  warnings: string[];
}

/** Every plain value in the player, by its path (other actors, the world and big buffers left out): to name a counter that was not taken out. */
const SKIP = new Set(['ctx', 'level', 'physics', 'lastPhysics', 'bus', 'spawnBus', 'barrierLevel', 'barrierList', 'input']);
function stateOf(o: B, at = '', deep = 0, out = new Map<string, string>()): Map<string, string> {
  for (const [k, v] of Object.entries(o) as [string, B][]) {
    if (SKIP.has(k) || v === undefined || typeof v === 'function' || ArrayBuffer.isView(v)) continue;
    const path = at ? `${at}.${k}` : k;
    if (v === null || typeof v !== 'object') out.set(path, typeof v === 'number' ? v.toFixed(6) : String(v));
    else if (v instanceof Map || v instanceof Set) out.set(`${path}.size`, String(v.size));
    else if (Array.isArray(v) && v.length > 64) out.set(`${path}.length`, String(v.length));
    else if (typeof v.awareness !== 'function' && deep < 3) stateOf(v, path, deep + 1, out);
  }
  return out;
}

let built: Level | null = null;
/** `wait` null: LURED; else NOT LURED, standing for so many steps. */
function run(seed: number, wait: number | null, trace: boolean): Run {
  const L = structuredClone((built ??= buildJourney(1))), rng = new Rng(seed), name = wait === null ? 'LURED' : `NOT LURED ${wait}`;
  const a = rng.next() * 2 * Math.PI, d = 0.5 * Math.sqrt(rng.next()), sx = INN[0][0] + d * Math.sin(a), sz = INN[0][1] + d * Math.cos(a);
  const palace = L.spawns.enemies.filter((e) => e.groupId >= 500 && e.groupId <= 540);
  const posts = new Map(palace.map((e) => [e.id, { ...e.pos }]));
  L.spawns.player = { x: sx, y: new PhysicsWorld(L).groundHeight(sx, sz, FROM_Y).y, z: sz };
  L.spawns.playerYaw = Math.atan2(INN[1][0] - sx, INN[1][1] - sz);
  const openedBy = (beaten: number[]) => (L.barredGates ?? []).filter((g) => g.groups.every((q) => beaten.includes(q))).map((g) => g.id);
  if (!openedBy(BEATEN).includes(POSTERN_GATE)) throw new Error('the postern is not open');

  const sim = new Sim(L, { activation: true });
  prepareNav(sim.physics);
  const player = components.createPlayer(sim, L) as unknown as Actor & B;
  const o: Run = { steps: 0, lure: '', reds: REDS.map((id) => ({ id, west: Infinity, home: -1 })), lured: '-', atSpawn: '', atEnd: '', rows: [], end: 'time over', lost: 0, secs: 0, state: new Map(), cam: 0, warnings: [] };
  const gates = new BarredGates(sim, { opened: openedBy(BEATEN), warn: (m) => o.warnings.push(`${sim.time.toFixed(1)} s: ${m}`) });
  components.spawnSome(sim, L, palace.filter((e) => !BEATEN.includes(e.groupId)));
  gates.restore();
  const pair = REDS.map((id) => {
    const q = sim.actors.find((e) => e.id === id);
    if (!q) throw new Error(`no blade ${id} in the level`);
    return q as NinjaActor;
  });
  const home = (e: NinjaActor) => !gone(e) && !awake(e) && flat(e.pos, posts.get(e.id)!) <= HOME_M;
  const where = () => pair.map((e) => `${e.id} ${p1(e.pos)} ${gone(e) ? 'DEAD' : e.awareness()} ${e.debug().role}, ${flat(e.pos, posts.get(e.id)!).toFixed(1)} m from its post`).join('; ');

  let eye = new GameEye(sim.physics, player, L.spawns.playerYaw), part = 'WAKE' as Part, court: Body[] = [], n = 0;
  let heard: BenchEvent[] = [], queued: (InputState | null)[] = [];
  const him = (): Vec3 => player.pos;
  const say = (m: string) => { if (trace) console.log(`PCYT seed ${seed} ${name} | ${sim.time.toFixed(2)} s | ${part} ${m}`); };
  const step = (i: InputState | null) => {
    let q: InputState;
    try {
      q = eye.see(i);
    } catch (e) {
      // (the level put him back somewhere else: the camera behind him again, as the game does it, and counted)
      if (!(e instanceof Error) || !e.message.startsWith('CAMERA GUARD')) throw e;
      o.cam++;
      q = i ?? scriptedInput([], [], [], eye.cam.yaw);
      eye.cam.snap(him(), q.cameraYaw);
      q.cameraPos = { ...eye.cam.position };
      q.cameraPitch = eye.cam.pitch;
      q.aimDir = eye.cam.forward();
    }
    sim.step(q, FIXED_DT);
    if (part !== 'STAND') gates.step(); // (then every court is empty, and would lift its gate)
    if (court.length) o.rows.push([
      ...[player as Body, ...court].map((e) => `${e === player ? 'he' : e.id} ${p6(e.pos)} hp ${e.hp()} ${e.awareness()}`),
      ...(sim.projectiles as B[]).map((k) => `in the air ${p6(k.view().pos)}`),
    ]);
    if (n++ % 60 === 0) say(`he ${p1(him())} hp ${player.hp()} | ${[...pair, ...court].map((e) => `${e.id} ${p1(e.pos)} ${gone(e) ? 'DEAD' : e.awareness()}`).join(' | ')}`);
  };
  /** One step with his next input, `lag` steps late. */
  const lag = Math.floor(new Rng(seed * 7919 + 17).next() * 4);
  const act = (i: InputState | null) => { queued.push(i); step(queued.length > lag ? queued.shift()! : null); };
  const setDown = ([x, z]: XZ, yaw: number) => {
    player.teleport({ x, y: sim.physics.groundHeight(x, z, FLOOR_Y).y + 0.01, z }, sim.context(scriptedInput(), FIXED_DT), yaw);
    eye = new GameEye(sim.physics, player, yaw);
    queued = [];
    say(`set down at ${p1(him())}`);
  };
  for (let k = 0; k < 10; k++) step(null);
  const h = player.health as { hp: number; max: number; sinceHit: number };
  h.max = h.hp = HEARTS;
  sim.events.onAny((type, p) => {
    heard.push({ type, p: p as Record<string, unknown>, time: sim.time });
    if (type === 'playerDamaged' && part === 'FIGHT') o.lost += Number((p as B).amount);
  });

  const lure = () => {
    const rest = sim.actors.filter((q) => q !== player && !REDS.includes(q.id));
    const bot = fighterBot({ eye, seed, physics: sim.physics, view: viewOf([...pair, ...rest]), notice: onLaunch });
    const met = new Set<number>();
    let pts = INN, k = 1, from: XZ = [sx, sz], partAt = sim.time, waiting = false, returning = false, doorAt = -1, lostAt = -1;
    const toward = (to: XZ) => Math.atan2(to[0] - him().x, to[1] - him().z), left = (to: XZ) => Math.hypot(to[0] - him().x, to[1] - him().z);
    const clear = (to: XZ) => {
      const p = him(), y = sim.physics.groundHeight(to[0], to[1], p.y + 3).y;
      return sim.physics.lineOfSight({ x: p.x, y: p.y + 1, z: p.z }, { x: to[0], y: y + 1, z: to[1] });
    };
    const arrived = () => k === pts.length - 1 && left(pts[k]) < 0.8;
    const walk = (keys: Action[] = []): InputState | null => {
      // (a point he has gone past, by a roll or round a body, counts as reached)
      while (k < pts.length - 1) {
        const [x, z] = pts[k], lx = x - from[0], lz = z - from[1], l = Math.hypot(lx, lz) || 1, dx = him().x - from[0], dz = him().z - from[1];
        const past = (dx * lx + dz * lz) / l >= l && Math.abs(dx * lz - dz * lx) / l < 3;
        if (left(pts[k]) >= 1.2 && !(past && clear(pts[k + 1]))) break;
        from = pts[k++];
      }
      return arrived() ? null : alongYaw(player, toward(pts[k]), null, ['forward', ...(left(pts[pts.length - 1]) < 2.5 ? [] : keys)]);
    };
    const stand = (at: XZ): InputState | null => {
      if (left(at) > 1.5) returning = true;
      else if (left(at) < 0.5) returning = false;
      return returning ? alongYaw(player, toward(at), null, ['forward']) : null;
    };
    const enter = (p: Part, way: XZ[]) => { part = p; partAt = sim.time; waiting = returning = false; pts = way; k = 0; from = [him().x, him().z]; };
    for (;;) {
      const events = heard;
      heard = [];
      const near = Math.min(Infinity, ...pair.filter(awake).map((q) => flat(q.pos, him())));
      const roll = bot.decide(senseFor(sim, player, [...pair.filter(awake), ...rest.filter((q) => awake(q) && Math.abs(q.pos.y - him().y) < 2.5 && flat(q.pos, him()) < 12)], events));
      let inp: InputState | null = null;
      if (part === 'WAKE') inp = walk();
      else if (part === 'AWAY') inp = him().x > DOOR_X && Math.abs(him().z - POST[1]) > 0.8 ? alongYaw(player, toward(POST), null, ['forward']) : walk(['sprint']);
      else if (part !== 'GONE') {
        if (near > WAIT_FAR) waiting = true;
        else if (near < GO_NEAR) waiting = false;
        inp = part === 'POSTERN' ? stand(POST) : waiting && sim.time - partAt < WAIT_S ? null : walk();
        if (roll?.pressed.dodge) {
          inp = scriptedInput((['forward', 'back', 'left', 'right'] as Action[]).filter((q) => roll.down[q]), ['dodge'], [], roll.cameraYaw);
          inp.cameraPitch = roll.cameraPitch;
        }
      }
      act(inp);
      o.steps++;
      if (!player.alive()) throw new Error(`seed ${seed}: he died in the lure (${part})`);
      h.hp = h.max;
      const t = sim.time, since = t - partAt;
      for (const [j, e] of pair.entries()) {
        const r = o.reds[j];
        if (awake(e)) r.west = Math.min(r.west, e.pos.x);
        if (part === 'POSTERN' && awake(e) && flat(e.pos, him()) <= REACHED) met.add(e.id);
        if (lostAt >= 0) r.home = !home(e) ? -1 : r.home < 0 ? t - lostAt : r.home;
      }
      if (part === 'WAKE') {
        const alert = pair.filter((e) => !gone(e) && e.awareness() === 'alert').length;
        if (alert < pair.length && since < WAKE_S) continue;
        if (alert < pair.length) o.lure += `only ${alert} woken; `;
        enter('RUN', [...INN.slice(1, k).reverse(), POST]);
      } else if (part === 'RUN') {
        if (arrived() || since >= RUN_S) enter('POSTERN', [POST]);
      } else if (part === 'POSTERN') {
        if (met.size < pair.length && since < POSTERN_S) continue;
        if (met.size < pair.length) o.lure += `only ${met.size} with him at the postern; `;
        enter('AWAY', AWAY);
      } else if (part === 'AWAY') {
        if (doorAt < 0 && him().x < DOOR_X) doorAt = t;
        if (doorAt < 0 ? since < DOOR_S : t - doorAt < GONE_S) continue;
        if (doorAt < 0) o.lure += `NOT THROUGH THE DOOR, he stood at ${p1(him())}; `;
        setDown(GONE, 0);
        lostAt = sim.time;
        part = 'GONE';
      } else if (o.reds.every((r) => r.home >= 0) || t - lostAt >= HOME_S) break;
    }
    o.lured = where();
  };

  /** What went before, taken out (the list at the top of this file). */
  const level = () => {
    const jump = CLOCK - sim.time, s = sim as B, ctx = sim.context(scriptedInput(), FIXED_DT);
    if (jump <= 0) throw new Error(`the lure ended at ${sim.time} s, after CLOCK`);
    for (const q of sim.actors as Body[]) {
      if (q === player || REDS.includes(q.id)) continue;
      q.retire?.(ctx);
      if (q.groupId !== undefined) forgetSquad(sim.physics, q.groupId);
    }
    sim.actors = sim.actors.filter((q) => q === player || REDS.includes(q.id));
    forgetWhites(sim.physics);
    dropInFlightProjectiles(sim);
    for (const k of ['time', 'stepCount', 'idSeq', 'lastUpdate']) if (!(k in s)) throw new Error(`the simulation has no ${k}`);
    s.time = CLOCK;
    s.stepCount = Math.round(CLOCK / FIXED_DT);
    s.idSeq = NEXT_ID;
    s.lastUpdate = new WeakMap(); // (or a thinned red would live through the whole jump in one step)
    // (the two reds: what they wait for is as far off as it was)
    for (const e of pair as B[]) {
      e.lastUpdateAt += jump;
      if (e.wayHome) { e.wayHome.nextAt += jump; if (e.wayHome.held) e.wayHome.held.since += jump; }
    }
    const sword = player.combat as B;
    for (const [q, k] of [[player.body, 'time'], [sword, 'clock'], [sword, 'rclock'], [sword, 'abilityTime'], [h, 'sinceHit'], [player, 'unengagedT']] as [B, string][]) if (typeof q?.[k] !== 'number') throw new Error(`the player has no ${k}`);
    player.body.time = sword.clock = sword.rclock = sword.abilityTime = CLOCK;
    h.sinceHit = player.unengagedT = Infinity;
  };

  if (wait === null) lure();
  else {
    part = 'GONE';
    setDown(GONE, 0);
    for (; o.steps < wait; o.steps++) { step(null); h.hp = h.max; }
  }

  part = 'STAND';
  level();
  setDown(DRILL[0], Math.atan2(DRILL[1][0] - DRILL[0][0], DRILL[1][1] - DRILL[0][1]));
  for (let k = 0; k < Math.round(STAND_S / FIXED_DT); k++) step(null);
  player.restore(sim.context(scriptedInput(), FIXED_DT));
  h.max = h.hp = HEARTS;
  player.resetHazardReturnAnchors();
  o.state = stateOf(player);
  o.atSpawn = where();
  // (the planner's cells only now: a red still on his way asks during the 10 s too)
  const cells = (new GroundPlanner(sim.physics, BODY_SIZE.ninja.radius, BODY_SIZE.ninja.height, GRID.maxRise, WAY.wade) as B).store;
  for (const k of ['state', 'eKnown', 'eOk']) cells[k].fill(0);
  cells.sampled = 0;
  cells.gen++;

  gates.reset(openedBy([500]));
  (gates as B).last = sim.time;
  components.spawnSome(sim, L, palace.filter((e) => e.groupId !== 500 && e.groupId !== MILL));
  gates.restore();
  court = (sim.actors as Body[]).filter((q) => q.groupId !== undefined && COURT.includes(q.groupId));
  const rest = (sim.actors as Body[]).filter((q) => q !== player && !court.includes(q));
  if (!COURT.every((g) => court.some((q) => q.groupId === g))) throw new Error('the yard has not both its squads');
  part = 'FIGHT';
  const t0 = sim.time;
  for (let k = 0; k < 10; k++) step(null);
  heard = [];
  const bot = fighterBot({ eye, seed, physics: sim.physics, view: viewOf([...court, ...rest]), notice: onLaunch });
  let wp = 1;
  while (player.alive() && !court.every(gone) && o.rows.length < Math.round(FIGHT_S / FIXED_DT)) {
    const events = heard;
    heard = [];
    const foes = [
      ...court.filter((q) => !gone(q) && (q.groupId === FIRST || awake(q))),
      ...rest.filter((q) => awake(q) && Math.abs(q.pos.y - him().y) < 2.5 && flat(q.pos, him()) < 12),
    ];
    const his = bot.decide(senseFor(sim, player, foes, events));
    if (foes.some((q) => awake(q) || flat(q.pos, him()) < 8)) act(his);
    else {
      while (wp < DRILL.length - 1 && Math.hypot(DRILL[wp][0] - him().x, DRILL[wp][1] - him().z) < 1.2) wp++;
      act(alongYaw(player, Math.atan2(DRILL[wp][0] - him().x, DRILL[wp][1] - him().z), null, ['forward']));
    }
  }
  o.end = !player.alive() ? 'died' : court.every(gone) ? 'cleared' : 'time over';
  o.secs = sim.time - t0;
  o.atEnd = where();
  return o;
}

/** One hash over every step of a fight. */
function digest(r: Run): string {
  let k = 2166136261;
  for (const row of r.rows) for (const q of row) for (let j = 0; j < q.length; j++) k = Math.imul(k ^ q.charCodeAt(j), 16777619);
  return (k >>> 0).toString(36);
}
/** The first step on which two fights differ, and who does first; null: identical. Compared value for value, not by the hash. */
function parting(p: Run, q: Run, a: string, b: string): string | null {
  for (let k = 0; k < Math.max(p.rows.length, q.rows.length); k++) {
    const x = p.rows[k], y = q.rows[k];
    if (!x || !y) return `step ${k}: only ${x ? a : b} goes on`;
    for (let j = 0; j < Math.max(x.length, y.length); j++) if (x[j] !== y[j]) return `step ${k} (${(k * FIXED_DT).toFixed(2)} s): ${a} ${x[j] ?? 'nothing more in the air'}, ${b} ${y[j] ?? 'nothing more in the air'}`;
  }
  return null;
}
/** What differs in the player at the spawn; '' nothing. */
function stateParts(p: Run, q: Run): string {
  const found = [...new Set([...p.state.keys(), ...q.state.keys()])].filter((k) => p.state.get(k) !== q.state.get(k));
  return found.length ? `${found.length} values: ${found.slice(0, 20).map((k) => `${k} ${p.state.get(k) ?? '-'} / ${q.state.get(k) ?? '-'}`).join(', ')}` : '';
}
const bothHome = (r: Run) => r.reds.every((q) => q.home >= 0);
const fight = (r: Run) => `${r.end}, lost ${r.lost}, ${r.secs.toFixed(1)} s${r.cam ? `, camera set behind him again ${r.cam} times` : ''}${r.warnings.length ? `, gate warnings: ${r.warnings.join('; ')}` : ''}`;
function line(seed: number, l: Run, n: Run): string {
  const parts = parting(l, n, 'LURED', 'NOT LURED');
  return [
    'PCY', `seed ${seed}`, `identical ${parts ? `no, parts at ${parts}` : 'yes'}`, `T ${l.steps} steps, ${(l.steps * FIXED_DT).toFixed(1)} s`,
    `both reds home ${yes(bothHome(l))}: ${l.reds.map((q) => `${q.id} ${q.home >= 0 ? `after ${q.home.toFixed(1)} s` : 'NOT'}`).join(', ')}${bothHome(l) ? '' : `; they stand: ${l.lured}`}`,
    `in the yard: ${l.reds.map((q) => `${q.id} ${yes(q.west < DOOR_X)}, farthest west x ${q.west.toFixed(1)}`).join('; ')}`, ...(l.lure ? [`the lure: ${l.lure}`] : []),
    `LURED ${fight(l)}, ${digest(l)}`, `NOT LURED ${fight(n)}, ${digest(n)}`,
    `the two at the spawn: LURED ${l.atSpawn} / NOT LURED ${n.atSpawn}`, `at the end: LURED ${l.atEnd} / NOT LURED ${n.atEnd}`,
  ].join(' | ');
}

describe("the drill yard's fight after two reds were lured into it, and without (MEASURE=1)", () => {
  const on = ENV.MEASURE === '1' ? it : it.skip, N = Number(ENV.YARD_SEEDS ?? 20), from = Number(ENV.YARD_FROM ?? 1), trace = ENV.YARD_TRACE === '1';
  on('lured against not lured', { timeout: 7_200_000 }, () => {
    const all: { seed: number; l: Run; same: boolean }[] = [];
    let control: string | null = 'not run';
    for (let seed = from; seed < from + N; seed++) {
      const l = run(seed, null, trace), n = run(seed, l.steps, trace);
      if (seed === from) {
        const c = run(seed, l.steps + CONTROL_STEPS, trace), a = `T ${n.steps}`, b = `T ${c.steps}`, state = stateParts(n, c);
        control = parting(n, c, a, b);
        console.log(control ? `CONTROL DIFFERS | seed ${seed} | ${a} against ${b} | parts at ${control}` : `PCY CONTROL | seed ${seed} | ${a} against ${b} | identical, ${n.rows.length} steps, ${digest(n)}`);
        console.log(`PCY HEAD | ${CAMERA_LINE}`);
        if (state) console.log(`PCY STATE | the control, seed ${seed} | he differs at the spawn in ${state}`);
      }
      const state = stateParts(l, n);
      console.log(line(seed, l, n));
      if (state) console.log(`PCY STATE | seed ${seed} | LURED / NOT LURED | he differs at the spawn in ${state}`);
      all.push({ seed, same: parting(l, n, '', '') === null, l: { ...l, rows: [], state: new Map() } });
      expect([l, n].every((r) => r.rows.length > 0 && r.secs > 0), `seed ${seed} ended without a result`).toBe(true);
    }
    const differ = all.filter((r) => !r.same).map((r) => r.seed);
    console.log([
      'PCY SUM', `identical ${N - differ.length} of ${N}`, `both home ${all.filter((r) => bothHome(r.l)).length}`, `control ${control ? 'DIFFERS' : 'identical'}`, `seeds that differ: ${differ.join(', ') || 'none'}`,
      `both were in the yard ${all.filter((r) => r.l.reds.every((q) => q.west < DOOR_X)).length}`, `not both home: ${all.filter((r) => !bothHome(r.l)).map((r) => r.seed).join(', ') || 'none'}`,
    ].join(' | '));
    expect(all).toHaveLength(N);
    expect(N).toBeGreaterThan(0);
    expect(control, 'the control pair differs: the comparison proves nothing').toBeNull();
  });
});
