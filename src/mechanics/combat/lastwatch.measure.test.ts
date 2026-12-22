// THE LAST WATCH (the Mechanics Lead's request): what a final set of white assassins in the Shogun's court costs, MEASURED.
// A fixture court (K8): 44 × 29 m flat floor, 3 m walls all round (their tops are standing places), a 3 m entry gap in
// the west wall near its south end, a 3 m doorway in the east wall, his 10 m door in the middle of the north side. N white
// assassins (class 'phantom', ambush-marked, ONE group, a leashed road ambush — no `pursue`, no hunt), posted on a ring
// across the court's middle third; the trigger at the court's centre, radius 8 m. The game's real factories
// (components.createPlayer / spawnEnemies) and the REAL Player, with the max and current pips each row names. The fighter
// is the enemies coder's (zz_app2): the bench's decentBot (walks in, dodges on the telegraph, cuts what stands in reach)
// with a 0–3 frame reaction delay per seed, NO ability. Every run goes to its end (all dead, he dies, or 150 s): no
// healing, no pinning. Rows only under MEASURE=1 (LW_ROWS picks rows: 1,2,3,4,5); one smoke fight by default.
// Row 5 is a control on the ROAD: main's journey seed 1, the forest's F1 group (groupId 260) as authored.
import { describe, expect, it } from 'vitest';
import type { Actor, BarredGate, EnemySpawn, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { ThirdPersonCamera } from '../../core/camera';
import { BarredGates } from '../../core/barredGates';
import { emptyInput, scriptedInput } from '../../core/input';
import { box3, Rng, yawOf, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { ThresholdHeal } from '../../game/threshold';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { components } from '../../game/registry';
import * as A from '../../world/ascent';
import { alongYaw } from '../bandit/botkit';
import { chestOf } from '../shared/targeting';
import { decentBot, hintFor, type BenchEvent, type BotSense } from './bench';
import { everyStrike, fighterBot, GameEye, onLaunch, onSeenLeap, senseFor, viewOf, type Notice, type StrikeLog } from './fighter';
import { PHANTOM_AI } from '../phantom/phantom';
import { sees } from '../phantom/seen.testkit';
// THE BUILT FORECOURT, exported from the level itself (rn/world-palace 2b328959, buildJourney(1)): every solid within
// x −23.5…23.5, z 904.5…936.5 (its tag, shape, slide-off flag, box) and the ground heights round it (1 m grid)
import FORECOURT_RAW from './lastwatch.forecourt.json?raw';
// the world coder's `forecourtData(level)` dump of the same court (seeds 1–3; seed 1 used), committed beside it
import WORLD_RAW from './lastwatch.forecourt.world.json?raw';
// THE FORECOURT AND THE UPPER WARD together (x −45…75, z 895…965: every solid, the bars, groups 513–517, the ground), for the
// row that asks whether group 516 hears or sees the patio's fight
import WARD_RAW from './lastwatch.ward.json?raw';

const ENV = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const DEADA = new Set(['dead', 'assassinated', 'finished']);

// ------------------------------------------------------------------------------------------------ the court (K8)
export const COURT = { x0: 0, x1: 44, z0: 0, z1: 29, wall: 3, gap: { z0: 2, z1: 5 }, east: { z0: 13, z1: 16 }, door: { x0: 17, x1: 27 } };
export const CENTRE = { x: 22, y: 0, z: 14.5 };
export const TRIGGER_RADIUS = 8;
let sid = 80_000;
const solid = (l: Level, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, tag = 'lastwatch') =>
  l.solids.push({ id: sid++, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone', tag });
/** Six low pieces (2 × 1 m plinths and fallen blocks, 0.6–1.0 m high), off the court's centre axis and clear of the posts. */
export const DRESSING: [number, number, number, number, number][] = [
  // x0, z0, x1, z1, height
  [11, 7, 13, 8, 1.0],
  [11, 21, 13, 22, 0.8],
  [31, 7, 33, 8, 0.6],
  [31, 21, 33, 22, 1.0],
  [16.5, 4, 17.5, 6, 0.9],
  [26.5, 23, 27.5, 25, 0.7],
];
export function courtLevel(dressing: boolean): Level {
  const { x0, x1, z0, z1, wall: H } = COURT;
  const l: Level = {
    name: 'the last watch (K8 fixture)',
    bounds: box3(-60, -30, -60, 90, 60, 90),
    terrain: terrainFromFn(-60, -60, 1, 151, 151, () => 0),
    solids: [],
    zones: [],
    rivers: [],
    decor: [],
    spawns: { player: { x: -2, y: 0, z: 3.5 }, playerYaw: Math.PI / 2, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0, y: 1, z: 0 }, fog: 0, seed: 1 },
  };
  // west wall with its entry gap near the south end
  solid(l, x0 - 0.5, 0, z0 - 0.5, x0, H, COURT.gap.z0);
  solid(l, x0 - 0.5, 0, COURT.gap.z1, x0, H, z1 + 0.5);
  // east wall with its doorway
  solid(l, x1, 0, z0 - 0.5, x1 + 0.5, H, COURT.east.z0);
  solid(l, x1, 0, COURT.east.z1, x1 + 0.5, H, z1 + 0.5);
  // south wall
  solid(l, x0, 0, z0 - 0.5, x1, H, z0);
  // north wall with his 10 m door
  solid(l, x0, 0, z1, COURT.door.x0, H, z1 + 0.5);
  solid(l, COURT.door.x1, 0, z1, x1, H, z1 + 0.5);
  if (dressing) for (const [a, b, c, d, h] of DRESSING) solid(l, a, 0, b, c, h, d, 'dressing');
  return l;
}
/** N posts on an ellipse (6 × 4 m) round the centre — inside the court's middle third — facing the centre. */
/** `far`: the posts on the FAR (east) half of the middle third instead (x 26–29, z 10–19): none within reach of a
 *  player who springs the trigger coming in from the west gap. */
export function posts(n: number, far = false): EnemySpawn[] {
  const out: EnemySpawn[] = [];
  for (let k = 0; k < n; k++) {
    const a = Math.PI / 4 + (k * 2 * Math.PI) / n;
    const pos = far ? { x: k % 2 ? 26 : 29, y: 0, z: 10 + (n === 1 ? 4.5 : (9 * k) / (n - 1)) } : { x: CENTRE.x + Math.sin(a) * 6, y: 0, z: CENTRE.z + Math.cos(a) * 4 };
    out.push({ id: 900 + k, kind: 'ninja', class: 'phantom', pos, yaw: yawOf({ x: CENTRE.x - pos.x, y: 0, z: CENTRE.z - pos.z }), groupId: 77, ambush: { at: { ...CENTRE }, radius: TRIGGER_RADIUS } });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ one run, measured
export interface Fair {
  /** damaging hits on him by a phantom with no telegraph of its own ≥ 0.8 s before. */
  untold: number;
  /** the shortest telegraph → hit time (s). */
  minTell: number;
  /** the first cut earlier than 1.4 s after the spring. */
  early: number;
  firstCutAfterSpring: number;
  /** two cuts (different attackers) landing within 0.25 s. */
  doubles: number;
  /** two different members' telegraphs open at once. */
  overlaps: number;
}
export interface RunOut {
  died: boolean;
  won: boolean;
  timedOut: boolean;
  lost: number;
  secs: number;
  kills: number;
  tells: number;
  cuts: number;
  /** gaps (s) between consecutive telegraph starts of DIFFERENT members. */
  gaps: number[];
  /** s from a member's cut to its next vanish. */
  onFeet: number[];
  arrivals: number;
  arrivalsOnDressing: number;
  letGo: number;
  phaseOuts: number;
  heals: number;
  fair: Fair;
  reachedDoor?: boolean;
  /** s he spent outside the court after entering it (the where guard) */
  outsideS?: number;
  sprung: boolean;
  /** wall: s from the spring to his first stand on the top (−1: never); s he stood on it; cuts landed while on it. */
  toTop?: number;
  onTopSecs?: number;
  cutsOnTop?: number;
  tellsWhileOnTop?: number;
  /** arrivals (portal appears) 2.5 m or more above the floor */
  arrivalsHigh?: number;
  /** the longest stretch (s) from the spring with no damage to him while a member of the watch lived */
  unhurtMax?: number;
  /** highest feet (m) */
  maxY?: number;
  /** portal arrivals outside the forecourt's walls (|x| > 22 or z < 0 or z > 29) */
  arrivalsOutside?: number;
}
const isDead = (a: Actor) => ((a as B).isDead ? (a as B).isDead() : !a.alive());
function senseOf(sim: Sim, player: Actor, foes: Actor[], events: BenchEvent[]): BotSense {
  const p = player as B;
  return {
    t: sim.time, me: p.view(), hp: p.hud().hp, ammo: p.hud().shuriken, abilities: p.hud().abilities ?? [], prompt: p.hud().prompt,
    enemies: foes.filter((e) => e.alive()).map((e) => (e as B).view()).filter((v: B) => !DEADA.has(v.anim)),
    projectiles: (sim.projectiles as B[]).map((q) => q.view()).filter((v: B) => v.owner !== p.faction && !v.stuck),
    events,
    dist: (v) => Math.hypot(v.pos.x - player.pos.x, v.pos.z - player.pos.z),
    chest: (v) => ({ x: v.pos.x, y: v.pos.y + 1.0, z: v.pos.z }),
    aim: (target, down = [], pressed = [], released = []) => {
      const from = chestOf(player);
      const d = { x: target.x - from.x, y: target.y - from.y, z: target.z - from.z };
      const l = Math.hypot(d.x, d.y, d.z) || 1;
      const u = { x: d.x / l, y: d.y / l, z: d.z / l };
      const inp = scriptedInput(down as never, pressed as never, released as never, yawOf(u));
      inp.cameraPos = { x: from.x - u.x * 0.5, y: from.y - u.y * 0.5, z: from.z - u.z * 0.5 };
      inp.aimDir = u;
      inp.cameraPitch = Math.asin(Math.max(-1, Math.min(1, u.y)));
      return inp;
    },
  };
}

export type Policy = 'fighter' | 'sprintStraight' | 'sprintCentre' | 'standOnBlock' | 'wall';
interface RunOpts {
  level: Level;
  start: Vec3;
  /** waypoints he walks (fighter: until a member is awake and present; again whenever none is) */
  route: Vec3[];
  /** the group's members (ids) */
  group: (sim: Sim) => Actor[];
  maxHp: number;
  hp: number;
  seed: number;
  policy: Policy;
  maxTime?: number;
  /** remove every other enemy (the journey control) */
  only?: (a: Actor) => boolean;
  door?: (p: Vec3) => boolean;
  /** print a per-run trace of each member's first arrival, its tell, his view and what he was doing (LWF lines) */
  trace?: string;
  /** THE WHERE GUARD: the court he fights in (null: none, the journey road). */
  court?: Court | null;
  /** standOnBlock: the tops he may stand on (x, top y, z). Default: the K8 fixture's DRESSING. */
  blocks?: Vec3[];
  /** wall: after the spring he walks to `at` (on the floor, facing the wall along `yaw`), climbs onto the wall's top
   *  (height `top`) and stands there `hold` s. */
  wall?: { at: Vec3; yaw: number; top: number; hold: number; fromSpring?: boolean; stand?: boolean };
}
export function runOne(o: RunOpts): RunOut {
  const L = o.level;
  L.spawns.player = { ...o.start };
  const sim = new Sim(L);
  const player = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnEnemies(sim, L);
  if (o.only) for (const a of sim.actors.filter((q) => q !== player && !o.only!(q))) sim.actors.splice(sim.actors.indexOf(a), 1);
  for (let k = 0; k < 10; k++) sim.step(emptyInput(), FIXED_DT);
  const h = player.health as { hp: number; max: number };
  h.max = o.maxHp;
  h.hp = o.hp;
  const grp = o.group(sim);
  const ids = new Set(grp.map((a) => a.id));
  const log: BenchEvent[] = [];
  sim.events.onAny((type, p) => log.push({ type: type as never, p: p as Record<string, unknown>, time: sim.time }));
  if (ENV.LW_TRACE) {
    console.log('LWT hp ' + grp.map((a) => `${a.id}:${(a as B).view().hp}/${(a as B).view().maxHp} snow ${(a as B).view().snowAssassin}`).join(' '));
    sim.events.onAny((t, e) => {
      if (['ambush', 'hit', 'enemyTelegraph', 'teleport', 'playerDamaged'].includes(t as string)) console.log(`LWT ${sim.time.toFixed(2)} ${t} ${JSON.stringify(e).slice(0, 170)}`);
    });
  }
  const vr = new Rng(o.seed * 7919 + 17);
  const reactFrames = Math.floor(vr.next() * 4);
  const bot = decentBot(hintFor())(new Rng(o.seed));
  const queued: InputState[] = [];
  let wp = 0;
  let seen = 0;
  let springAt = -1;
  let endAt = -1;
  let reachedDoor = false;
  let block: Vec3 | null = null;
  const where = new WhereGuard(o.court ?? null, o.wall ? o.wall.at : null, o.policy === 'wall' && o.wall && !o.wall.stand ? 3 : 0.6);
  let whereBlock = Infinity;
  let maxY = -Infinity;
  const samples: { t: number; yaw: number; pos: Vec3; mode: string; anim: string; atk: boolean; dodge: boolean; hp: number; mem: string }[] = [];
  let topAt = -1;
  let onTopTicks = 0;
  let climbF = -1;
  let climbs = 0;
  let prevMode = '';
  const onTopAt: number[] = [];
  const maxSteps = Math.round((o.maxTime ?? 150) / FIXED_DT);
  let died = false;
  for (let n = 0; n < maxSteps; n++) {
    const events = log.slice(seen);
    seen = log.length;
    if (springAt < 0 && events.some((e) => e.type === 'ambush' && grp.some((a) => (a as B).groupId === e.p.groupId))) springAt = sim.time;
    if (!player.alive() || events.some((e) => e.type === 'playerDied')) {
      died = true;
      endAt = sim.time;
      break;
    }
    if (grp.every(isDead)) {
      endAt = sim.time;
      break;
    }
    if (o.door && o.door(player.pos)) {
      reachedDoor = true;
      endAt = sim.time;
      break;
    }
    const awake = grp.filter((a) => !isDead(a) && (a as B).awareness() !== 'unaware');
    const present = awake.filter((a) => a.alive());
    let inp: InputState;
    const walk = (sprint: boolean) => {
      while (wp < o.route.length - 1 && Math.hypot(o.route[wp].x - player.pos.x, o.route[wp].z - player.pos.z) < 1.2) wp++;
      const g = o.route[wp];
      return alongYaw(player, Math.atan2(g.x - player.pos.x, g.z - player.pos.z), null, sprint ? ['forward', 'sprint'] : ['forward']);
    };
    if (o.policy === 'sprintStraight' || o.policy === 'sprintCentre') inp = walk(true);
    else if (o.policy === 'standOnBlock') {
      // to the nearest dressing top, then stand there (no attack, no dodge)
      if (!block) {
        let bd = Infinity;
        const tops = o.blocks ?? DRESSING.map(([a, b, c, d, hh]) => ({ x: (a + c) / 2, y: hh, z: (b + d) / 2 }));
        for (const q of tops) {
          const dd = Math.hypot(q.x - player.pos.x, q.z - player.pos.z);
          if (springAt >= 0 && dd < bd) { bd = dd; block = q; }
        }
      }
      if (!block || springAt < 0) inp = walk(false);
      else {
        const d = Math.hypot(block.x - player.pos.x, block.z - player.pos.z);
        const onTop = player.pos.y > block.y - 0.1 && d < 0.6;
        if (onTop) inp = emptyInput();
        else {
          const m = player.motor?.mode;
          inp = alongYaw(player, Math.atan2(block.x - player.pos.x, block.z - player.pos.z), null, d < 2.2 ? ['forward', 'jump'] : ['forward'], d < 2.2 && m === 'ground' ? ['jump'] : []);
        }
      }
    } else if (o.policy === 'wall') {
      const W = o.wall!;
      if (W.fromSpring && springAt >= 0 && sim.time - springAt >= W.hold) { endAt = sim.time; break; }
      const onTop = !W.stand && player.pos.y > W.top - 0.15 && player.motor?.mode === 'ground';
      if (onTop) {
        if (topAt < 0) topAt = sim.time;
        onTopTicks++;
        inp = emptyInput();
        if (!W.fromSpring && sim.time - topAt >= W.hold) { endAt = sim.time; break; }
      } else if (springAt < 0) inp = walk(false);
      else {
        const m = player.motor?.mode as string;
        const d = Math.hypot(W.at.x - player.pos.x, W.at.z - player.pos.z);
        if (W.stand) inp = d > 0.25 ? alongYaw(player, Math.atan2(W.at.x - player.pos.x, W.at.z - player.pos.z), null, ['forward']) : emptyInput();
        else if (climbF < 0 && m === 'ground' && d > 0.4) inp = alongYaw(player, Math.atan2(W.at.x - player.pos.x, W.at.z - player.pos.z), null, ['forward']);
        else {
          // the climb (the movement coder's recipe): run at the face, jump on frame 3 and hold it, jump again when hanging
          if (climbF < 0) { climbF = 0; climbs++; }
          const down = ['forward', 'sprint'] as never[];
          if (climbF >= 3) (down as string[]).push('jump');
          const pressed = (climbF === 3 || (m === 'ledgeHang' && prevMode !== 'ledgeHang') ? ['jump'] : []) as never[];
          inp = alongYaw(player, W.yaw, null, down, pressed);
          climbF++;
          if (climbF > 150 || (climbF > 10 && m === 'ground' && player.pos.y < 0.5)) climbF = -1; // back on the floor: walk back and try again
        }
        prevMode = m;
      }
    } else inp = present.length ? bot(senseOf(sim, player, grp, events)) : awake.length ? bot(senseOf(sim, player, grp, events)) : walk(false);
    if (o.policy === 'wall' || o.policy === 'standOnBlock') sim.step(inp, FIXED_DT); // (a scripted climb: no reaction delay)
    else {
      queued.push(inp);
      const applied = queued.length > reactFrames ? queued.shift()! : emptyInput();
      sim.step(applied, FIXED_DT);
      if (o.trace) {
        const pv = player.view?.() as B;
        samples.push({ t: sim.time, yaw: applied.cameraYaw, pos: { ...player.pos }, mode: player.motor?.mode, anim: pv?.anim, atk: !!(applied.pressed as B)?.attack, dodge: !!(applied.pressed as B)?.dodge, hp: player.hp?.() ?? 0, mem: grp.map((a) => { const d = (a as B).debug?.(); return `${a.id}:${isDead(a) ? 'DEAD' : `${d?.role}/${d?.seq}/${d?.fallback ? 'fb' : ''}`}`; }).join(' ') });
      }
    }
    if (o.wall && player.pos.y > o.wall.top - 0.15) onTopAt.push(sim.time);
    where.step(player.pos);
    if (block) whereBlock = Math.min(whereBlock, Math.hypot(player.pos.x - block.x, player.pos.z - block.z));
    maxY = Math.max(maxY, player.pos.y);
  }
  if (endAt < 0) endAt = sim.time;
  // ---- THE WHERE GUARD: a scripted place he never reached fails the row
  if (o.policy === 'wall' && o.wall?.stand) where.assertAt(`stander (seed ${o.seed})`, player.pos, 0.6, player.alive() ? 'end' : 'reached');
  if (o.policy === 'wall' && o.wall && !o.wall.stand && springAt >= 0) where.assertAt(`climber (seed ${o.seed})`, player.pos, 1.2, 'reached');
  if (o.policy === 'standOnBlock' && block && !(whereBlock <= 1.0)) throw new Error(`WHERE GUARD: stander on a piece (seed ${o.seed}): he came at best ${whereBlock.toFixed(2)} m from it`);
  if (o.policy === 'wall' || o.policy === 'standOnBlock') where.assertInside(`seed ${o.seed}`);
  // ---- the measurements, from the event log
  const tells = log.filter((e) => e.type === 'enemyTelegraph' && ids.has(e.p.enemyId as number));
  const hits = log.filter((e) => e.type === 'hit' && e.p.targetId === player.id && ids.has(e.p.attackerId as number) && (e.p.damage as number) > 0);
  const lost = Math.min(o.hp, log.filter((e) => e.type === 'playerDamaged').reduce((a, e) => a + (e.p.amount as number), 0));
  const heals = log.filter((e) => e.type === 'heal').length;
  void climbs;
  const fair: Fair = { untold: 0, minTell: Infinity, early: 0, firstCutAfterSpring: -1, doubles: 0, overlaps: 0 };
  for (const hh of hits) {
    const t = [...tells].reverse().find((e) => e.p.enemyId === hh.p.attackerId && e.time <= hh.time + 1e-9);
    const dt = t ? hh.time - t.time : -1;
    if (!t || dt < 0.8 - 1e-6) fair.untold++;
    if (t) fair.minTell = Math.min(fair.minTell, dt);
  }
  if (hits.length && springAt >= 0) {
    fair.firstCutAfterSpring = hits[0].time - springAt;
    if (fair.firstCutAfterSpring < 1.4 - 1e-6) fair.early++;
  }
  for (let i = 1; i < hits.length; i++) if (hits[i].p.attackerId !== hits[i - 1].p.attackerId && hits[i].time - hits[i - 1].time < 0.25 - 1e-9) fair.doubles++;
  // open telegraphs: [start, start + duration], closed early by the member's cancelled teleport or its death
  const open: { id: number; a: number; b: number }[] = [];
  for (const t of tells) {
    const id = t.p.enemyId as number;
    let b = t.time + (t.p.duration as number);
    const cut = log.find((e) => e.time > t.time && e.time < b && ((e.type === 'teleportCancelled' && e.p.actorId === id) || (e.type === 'hit' && e.p.targetId === id && e.p.killed === true)));
    if (cut) b = cut.time;
    open.push({ id, a: t.time, b });
  }
  for (let i = 0; i < open.length; i++)
    for (let j = i + 1; j < open.length; j++)
      if (open[i].id !== open[j].id && open[i].a < open[j].b - 1e-9 && open[j].a < open[i].b - 1e-9) {
        fair.overlaps++;
        if (ENV.LW_OVL) {
          const kind = (q: { id: number; a: number }) => tells.find((t) => t.p.enemyId === q.id && Math.abs(t.time - q.a) < 1e-9)?.p.kind;
          const hitOf = (q: { id: number; a: number; b: number }) => hits.find((hh) => hh.p.attackerId === q.id && hh.time >= q.a && hh.time <= q.a + 1.0)?.time;
          console.log(`LWO seed ${o.seed} #${open[i].id} ${kind(open[i])} ${open[i].a.toFixed(2)}–${open[i].b.toFixed(2)} hit ${hitOf(open[i])?.toFixed(2) ?? '-'} | #${open[j].id} ${kind(open[j])} ${open[j].a.toFixed(2)}–${open[j].b.toFixed(2)} hit ${hitOf(open[j])?.toFixed(2) ?? '-'}`);
        }
      }
  const gaps: number[] = [];
  for (let i = 1; i < tells.length; i++) if (tells[i].p.enemyId !== tells[i - 1].p.enemyId) gaps.push(tells[i].time - tells[i - 1].time);
  const onFeet: number[] = [];
  for (const hh of hits) {
    const v = log.find((e) => e.time > hh.time && e.type === 'teleport' && e.p.actorId === hh.p.attackerId && e.p.phase === 'vanish');
    if (v) onFeet.push(v.time - hh.time);
  }
  // (a cut that missed still ends its sequence: its next vanish after its strike) — from the swing's own 'swipe'
  const appears = log.filter((e) => e.type === 'teleport' && e.p.phase === 'appear' && ids.has(e.p.actorId as number));
  if (o.trace) {
    const at = (t: number) => samples.find((q) => q.t >= t - 1e-9) ?? samples.at(-1);
    const sp = springAt >= 0 ? at(springAt) : undefined;
    const parts: string[] = [`${o.trace} seed ${o.seed} spring ${springAt.toFixed(2)} at (${sp?.pos.x.toFixed(1)},${sp?.pos.z.toFixed(1)}) ${died ? 'DIED' : 'won'} lost ${died ? o.hp : lost} end ${endAt.toFixed(2)}`];
    for (const m of grp) {
      const id = m.id;
      const v = log.find((e) => e.type === 'teleport' && e.p.actorId === id && e.p.phase === 'vanish');
      const ap = log.find((e) => e.type === 'teleport' && e.p.actorId === id && e.p.phase === 'appear');
      const te = tells.find((e) => e.p.enemyId === id);
      const deathHit = log.find((e) => e.type === 'hit' && e.p.targetId === id && e.p.killed === true);
      const hitsTaken = log.filter((e) => e.type === 'hit' && e.p.targetId === id && (e.p.damage as number) > 0 && (!deathHit || e.time <= deathHit.time)).length;
      let view = '-';
      if (ap) {
        const q = at(ap.time)!;
        const to = ap.p.to as Vec3;
        const yaw = Math.atan2(to.x - q.pos.x, to.z - q.pos.z);
        let dy = yaw - q.yaw;
        while (dy > Math.PI) dy -= 2 * Math.PI;
        while (dy < -Math.PI) dy += 2 * Math.PI;
        view = `${Math.abs(dy) <= Math.PI / 3 ? 'IN' : 'out'} ${((Math.abs(dy) * 180) / Math.PI).toFixed(0)}°, he ${q.mode}/${q.anim}${q.atk ? ' atk' : ''}${q.dodge ? ' dodge' : ''} at (${q.pos.x.toFixed(1)},${q.pos.z.toFixed(1)}) ${Math.hypot(to.x - q.pos.x, to.z - q.pos.z).toFixed(1)} m`;
      }
      const dAt = deathHit ? at(deathHit.time) : undefined;
      parts.push(`#${id} vanish ${v ? v.time.toFixed(2) : '-'} appear ${ap ? `${ap.time.toFixed(2)} → (${(ap.p.to as Vec3).x.toFixed(1)},${(ap.p.to as Vec3).z.toFixed(1)})` : '-'} [${view}] tell ${te ? `${te.time.toFixed(2)} ${te.p.kind}` : '-'} died ${deathHit ? `${deathHit.time.toFixed(2)} (${hitsTaken} hits; its state before: ${samples.find((q) => q.t >= deathHit.time - 0.5)?.mem.split(' ').find((x) => x.startsWith(id + ':')) ?? '?'})` : '-'}`);
      void dAt;
    }
    console.log('LWF ' + parts.join(' || '));
  }
  const arrivalsOnDressing = appears.filter((e) => ((e.p.to as Vec3)?.y ?? 0) > 0.3).length;
  const letGo = log.filter((e) => e.type === 'ambush' && grp.some((a) => (a as B).groupId === e.p.groupId)).length - (springAt >= 0 ? 1 : 0);
  return {
    died,
    won: !died && grp.every(isDead),
    timedOut: !died && !grp.every(isDead) && !reachedDoor,
    lost: died ? o.hp : lost,
    secs: springAt >= 0 ? endAt - springAt : -1,
    kills: grp.filter(isDead).length,
    tells: tells.length,
    cuts: hits.length,
    gaps,
    onFeet,
    arrivals: appears.length,
    arrivalsOnDressing,
    letGo: Math.max(0, letGo),
    phaseOuts: grp.reduce((a, q) => a + ((q as B).perchOuts ?? 0), 0),
    heals,
    fair,
    reachedDoor,
    outsideS: where.outsideS,
    sprung: springAt >= 0,
    toTop: topAt >= 0 && springAt >= 0 ? topAt - springAt : -1,
    onTopSecs: onTopTicks * FIXED_DT,
    cutsOnTop: o.wall ? hits.filter((hh) => onTopAt.some((t) => Math.abs(t - hh.time) < FIXED_DT * 0.5)).length : undefined,
    tellsWhileOnTop: o.wall ? tells.filter((t) => onTopAt.some((q) => Math.abs(q - t.time) < FIXED_DT * 0.5)).length : undefined,
    arrivalsHigh: appears.filter((e) => ((e.p.to as Vec3)?.y ?? 0) >= 2.5).length,
    unhurtMax: (() => {
      if (springAt < 0) return -1;
      const deaths = grp.map((a) => log.find((e) => e.type === 'hit' && e.p.targetId === a.id && e.p.killed === true)?.time ?? Infinity);
      const allDead = Math.min(endAt, Math.max(...deaths));
      const dmg = log.filter((e) => e.type === 'playerDamaged' && e.time >= springAt && e.time <= allDead).map((e) => e.time);
      let best = 0;
      let from = springAt;
      for (const t of dmg) { best = Math.max(best, t - from); from = t; }
      return Math.max(best, allDead - from);
    })(),
    maxY,
    arrivalsOutside: appears.filter((e) => { const q = e.p.to as Vec3; return Math.abs(q.x) > 22 || q.z < 0 || q.z > 29; }).length,
  };
}

// ------------------------------------------------------------------------------------------------ THE WHERE GUARD
// (the Mechanics Lead, after three harness artifacts: a stander outside the walls, a walker stuck on a screen, a "wall run
//  on a trunk" that was the hall's face) — every row checks where the test player ended and what he touched: a scripted
//  place he never reached THROWS (the row fails); a fighter who leaves the court is counted on the row.
export interface Court { x0: number; x1: number; z0: number; z1: number }
export const K8_COURT: Court = { x0: 0, x1: 44, z0: 0, z1: 29 };
export const FC_COURT: Court = { x0: -22, x1: 22, z0: 0, z1: 29 };
export const inCourt = (c: Court, p: { x: number; z: number }, margin = 0.6) => p.x >= c.x0 - margin && p.x <= c.x1 + margin && p.z >= c.z0 - margin && p.z <= c.z1 + margin;
export class WhereGuard {
  entered = false;
  outsideS = 0;
  /** s before he first stood in the court (Infinity-like when he never does: read `entered`) */
  beforeS = 0;
  nearestToSpot = Infinity;
  constructor(readonly court: Court | null, readonly spot: Vec3 | null = null, readonly margin = 0.6) {}
  step(p: Vec3): void {
    if (this.spot) this.nearestToSpot = Math.min(this.nearestToSpot, Math.hypot(p.x - this.spot.x, p.z - this.spot.z));
    if (!this.court) return;
    const ins = inCourt(this.court, p, this.margin);
    if (ins) this.entered = true;
    else if (this.entered) this.outsideS += FIXED_DT;
    else this.beforeS += FIXED_DT;
  }
  /** A scripted spot: he must END within `tol` of it (a stander) or have REACHED within `tol` of it (a climber). */
  assertAt(what: string, end: Vec3, tol: number, mode: 'end' | 'reached'): void {
    const d = mode === 'end' ? Math.hypot(end.x - this.spot!.x, end.z - this.spot!.z) : this.nearestToSpot;
    if (!(d <= tol)) throw new Error(`WHERE GUARD: ${what}: he ${mode === 'end' ? 'ended' : 'came at best'} ${d.toFixed(2)} m from (${this.spot!.x.toFixed(2)}, ${this.spot!.z.toFixed(2)}) — the row would report a place he never stood on`);
  }
  assertInside(what: string, maxS = 1.0): void {
    if (this.outsideS > maxS + 1e-9) throw new Error(`WHERE GUARD: ${what}: he spent ${this.outsideS.toFixed(1)} s outside the court`);
  }
}

// ------------------------------------------------------------------------------------------------ rows
const med = (a: number[]) => {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const f1 = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : '-');
const f2 = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '-');
export function rowLine(name: string, rs: RunOut[]): string {
  const deaths = rs.filter((r) => r.died).length;
  const wins = rs.filter((r) => r.won).length;
  const tos = rs.filter((r) => r.timedOut).length;
  const lost = rs.map((r) => r.lost);
  const secs = rs.filter((r) => r.secs >= 0).map((r) => r.secs);
  const gaps = rs.flatMap((r) => r.gaps);
  const feet = rs.flatMap((r) => r.onFeet);
  const fr = rs.reduce((a, r) => ({ u: a.u + r.fair.untold, e: a.e + r.fair.early, d: a.d + r.fair.doubles, o: a.o + r.fair.overlaps, mt: Math.min(a.mt, r.fair.minTell) }), { u: 0, e: 0, d: 0, o: 0, mt: Infinity });
  const first = rs.filter((r) => r.fair.firstCutAfterSpring >= 0).map((r) => r.fair.firstCutAfterSpring);
  return (
    `LW | ${name.padEnd(44)} | deaths ${deaths}/${rs.length} wins ${wins} timeouts ${tos} | pips lost median ${f1(med(lost))} worst ${Math.max(...lost)} | s median ${f1(med(secs))} | kills median ${f1(med(rs.map((r) => r.kills)))} | ` +
    `tells ${rs.reduce((a, r) => a + r.tells, 0)} cuts landed ${rs.reduce((a, r) => a + r.cuts, 0)} | gap between members' tells median ${f2(med(gaps))} min ${f2(Math.min(...gaps))} | cut → its next vanish median ${f2(med(feet))} | ` +
    `arrivals ${rs.reduce((a, r) => a + r.arrivals, 0)} (on dressing ${rs.reduce((a, r) => a + r.arrivalsOnDressing, 0)}) let-go ${rs.reduce((a, r) => a + r.letGo, 0)} phase-outs ${rs.reduce((a, r) => a + r.phaseOuts, 0)} heals ${rs.reduce((a, r) => a + r.heals, 0)} | ` +
    `FAIR untold ${fr.u} (min tell→hit ${f2(fr.mt)} s) first cut < 1.4 s ${fr.e} (min ${f2(Math.min(...first))} s) two within 0.25 s ${fr.d} overlapping tells ${fr.o}` +
    (rs.some((r) => r.outsideS !== undefined) ? ` | WHERE: left the court > 1 s in ${rs.filter((r) => (r.outsideS ?? 0) > 1).length}/${rs.length}` : '')
  );
}

const GAP_IN: Vec3 = { x: 1.5, y: 0, z: 3.5 };
const START: Vec3 = { x: -2, y: 0, z: 3.5 };
const DOOR: Vec3 = { x: 22, y: 0, z: 30 };
const atDoor = (p: Vec3) => p.z >= COURT.z1 && p.x > COURT.door.x0 && p.x < COURT.door.x1;
function courtRun(n: number, maxHp: number, hp: number, seed: number, policy: Policy, dressing: boolean, far = false): RunOut {
  const level = courtLevel(dressing);
  level.spawns.enemies = posts(n, far);
  const route = policy === 'sprintStraight' ? [GAP_IN, DOOR] : policy === 'sprintCentre' ? [GAP_IN, { ...CENTRE }, DOOR] : [GAP_IN, { ...CENTRE }];
  return runOne({
    level, start: START, route, maxHp, hp, seed, policy,
    group: (sim) => sim.actors.filter((a) => (a as B).groupId === 77),
    door: policy === 'sprintStraight' || policy === 'sprintCentre' ? atDoor : undefined,
    court: K8_COURT,
    maxTime: policy === 'standOnBlock' ? 40 : 150,
  });
}


// ------------------------------------------------------------------------------------------------ THE FORECOURT (the lead's layout)
// /Users/scott/workspace/river-ninja-mechanics-lead/shots/upper-valley/last-watch.md, DRAFT 1, on a flat floor: the same x,
// z' = z − 906 (z' 0 = the south wall, 29 = his hall's face). Walls 3 m (west, east, south; `wallT` thick, built outward);
// the hall's face 8 m high with his doors x −5…5 open (the fixture's only stand-in for the hall); the west gap z' 3…6, the
// east doorway z' 12.5…15.5. THE PIECES (solid, `pieces`): the two screens' bases, the gate's piers (6 m posts), the fallen
// lintel (as an axis box: the draft's lies at a slant from (4.5, 9) to (9.5, 7)), the bell, five garden stones, the basin.
// The kerb (0.3 m) and the guardian plinths are not built. The three hides; the trigger at the gate (0, 11), radius 7.
export const FC = { x0: -22, x1: 22, z0: 0, z1: 29, wall: 3, gap: { z0: 3, z1: 6 }, east: { z0: 12.5, z1: 15.5 }, door: { x0: -5, x1: 5 } };
export const FC_TRIGGER = { x: 0, y: 0, z: 11 };
export const FC_TRIGGER_RADIUS = 7;
/** [x0, z0, x1, z1, height, name] */
export const FC_PIECES: [number, number, number, number, number, string][] = [
  [-19, 7.8, -13, 8.2, 1.0, 'west screen base'],
  [15.8, 9, 16.2, 17, 1.0, 'east screen base'],
  [-4.2, 10, -3.0, 11.5, 6.0, 'gate pier W'],
  [3.0, 10, 4.2, 11.5, 6.0, 'gate pier E'],
  [4.5, 7.5, 9.5, 8.5, 0.9, 'fallen lintel'],
  [-13.2, 12, -10.8, 14, 1.0, 'bell'],
  [-8.5, 1.6, -7.5, 2.4, 0.9, 'stone 1'],
  [-5, 3.6, -4, 4.4, 0.7, 'stone 2'],
  [-1.5, 1.1, -0.5, 1.9, 0.5, 'stone 3'],
  [5, 2.1, 6, 2.9, 0.8, 'stone 4'],
  [8, 3.8, 9, 4.6, 0.6, 'stone 5'],
  [-9.8, 22.5, -8.2, 23.5, 0.9, 'basin'],
];
/** The draft's three hides; a 4th and 5th are mine (the draft names three), at the court's NW and SE. */
export const FC_HIDES: Vec3[] = [
  { x: -12.5, y: 0, z: 15.5 },
  { x: 14.5, y: 0, z: 17.5 },
  { x: 2, y: 0, z: 3 },
  { x: -17, y: 0, z: 22 },
  { x: 18, y: 0, z: 4 },
];
/** LAYOUT VARIANTS (follow-up 1): the trigger's point / radius and the hides, overriding the draft's. */
export const FC_OVR: { trigger?: Vec3; radius?: number; hides?: Vec3[] } = {};
/** SLIDE-OFF (follow-up 2): the court's wall tops and the piers tagged 'trunk' (the motor slides off a trunk's top), the
 *  bell a 1.8 m slide-off dome, the screens 2.4 m slide-off solids; `westGap`: the west screen moved so this many m stay
 *  between its west end and the west wall (draft: 3). */
export const FC_SLIDE: { on: boolean; westGap?: number; southSlot?: number } = { on: false };
/** LAYOUT VARIANTS of the pieces (the lead's second loose end): a piece's box replaced ([x0, z0, x1, z1, h]) or removed
 *  (null), and extra low solids. */
export const FC_PIECE_OVR: { pieces: Record<string, [number, number, number, number, number] | null>; extra: [number, number, number, number, number][]; trunks?: [number, number][] } = { pieces: {}, extra: [] };
/** THE PATIO's TWO SNOW-COVERED TREES (the user, approved): a tree is a 0.56 m square trunk 8 m tall tagged 'trunk' (the
 *  game's trees), 1.5 m off each outer corner of the patio on the diagonal; the east screen at its measured 6 m (b2). */
export const FC_TREES: [number, number][] = [[-13.5, 13.5], [13.5, 13.5]];
export const FC_SCREEN_B2: [number, number, number, number, number] = [15.8, 9, 16.2, 15, 1.0];
/** THE BUILT FORECOURT (the lead, 04039661): when on, forecourtLevel is the EXPORTED court — no typed numbers. The
 *  fixture's frame: x as built, z = z − 906, y = y − 78 (the court's floor). A slide-off solid (`slideTop`) takes the tag
 *  'trunk' (this branch's motor slides off a trunk's top and never climbs it); the eighth barred gate's bar stands shut. */
export const BUILT: { on: boolean; barSlide?: boolean; world?: boolean; stoneSouth?: boolean; screenTop?: number; closeCorners?: boolean; redsAtGate?: boolean; lintelOld?: boolean; tagSlide?: boolean; ward?: boolean } = { on: false, world: true, barSlide: true };
// THE REAL CODE (the palace owner, 5c17d770), on rn/palace-main: a slide-off solid carries the level's own `slideTop` flag and
// its own tag (`tagSlide` puts the old 'trunk' stand-in back, for a comparison); the whites' trigger, `armAfter` and `leash`
// are the level's own spawn fields for group 514, moved into the fixture's frame — no stand-in is left in P1.
// V1c RULED (the lead, 55556a0d) and BUILT at rn/world-palace 55d928c4: the reds at the gate (±6, 918), the court's two north
// corners walled, the garden stone 1 m south, the lintel against the east pier — all now from the level's own export, so the
// fixture's stand-ins (stoneSouth, closeCorners, redsAtGate) are off. The bar's slide-off flag stays the fixture's until the
// captain's controller builds it.
// (A) RULED (the lead, 582369e0): a barred gate's bar is never footing — slide-off. (D) RULED: the garden stone at (−7, 909)
// moves 1 m south (the pinch round the west screen's east end: 4.39 → 5.31 m). (C) screenTop: both screens' top over the
// floor (built 3.5; the lead's draft 2.4).
/** The world coder's `forecourtData(level)` dump (BUILT.world, seed 1): the court's solids, the bar and the five's posts.
 *  The approach outside the court (the west stairwell's landing) and the ground come from this branch's own export. */
interface WorldDump { floor: number; bar: { min: Vec3; max: Vec3 }[]; posts: { group: number; class: string; x: number; z: number }[]; shrine?: { x: number; z: number }; solids: { id: number; tag: string | null; box: { min: Vec3; max: Vec3 }; slideTop?: boolean; shape?: string }[] }
const WORLD_J = JSON.parse(WORLD_RAW) as { sha?: string; note: string; seed1?: WorldDump; seeds?: Record<string, WorldDump> };
const worldDump = (): WorldDump | null => (BUILT.world ? (WORLD_J.seed1 ?? WORLD_J.seeds!['1']) : null);
export const WORLD_NOTE: string = `${WORLD_J.sha ? `${WORLD_J.sha}: ` : ''}${WORLD_J.note}`;
/** the FORECOURT shrine's resume point (fixture frame): from the world coder's dump when it carries it */
export const shrineAt = (): Vec3 => { const w = BUILT.world ? worldDump() : null; return w?.shrine ? { x: w.shrine.x, y: 0, z: w.shrine.z - 906 } : { x: -19.5, y: 0, z: 3.5 }; };
/** the five's posts as built (fixture frame): from the world dump when given, else the typed pin (identical on 2b328959) */
export function builtPosts(): { reds: Vec3[]; whites: Vec3[] } {
  const w = worldDump();
  const gate: Vec3[] = [{ x: -6, y: 0, z: 12 }, { x: 6, y: 0, z: 12 }];
  if (BUILT.ward) { const f = (g: number) => WARD.spawns.filter((e) => e.groupId === g).map((e) => ({ x: e.pos.x, y: e.pos.y - 78, z: e.pos.z - 906 })); return { reds: f(513), whites: f(514) }; }
  if (!w) return { reds: BUILT.redsAtGate ? gate : PATIO_REDS, whites: PATIO_WHITES };
  const at = (p: { x: number; z: number }) => ({ x: p.x, y: 0, z: p.z - 906 });
  return { reds: BUILT.redsAtGate ? gate : w.posts.filter((p) => p.group === 513).map(at), whites: w.posts.filter((p) => p.group === 514).map(at) };
}
interface Exported { source: string; floor: number; solids: { id: number; tag: string | null; material: string; shape: string | null; slideTop: boolean; min: Vec3; max: Vec3 }[]; spawns: EnemySpawn[]; gates: { bar: { min: Vec3; max: Vec3 }[] }[]; terrain: { x0: number; z0: number; step: number; nx: number; nz: number; h: number[][] } }
const COURT_ONLY = JSON.parse(FORECOURT_RAW) as Exported;
const WARD = JSON.parse(WARD_RAW) as Exported;
let EXPORTED = COURT_ONLY;
export function useWard(on: boolean): void { EXPORTED = on ? WARD : COURT_ONLY; BUILT.world = !on; BUILT.ward = on; }
/** group 514's authored ambush, in the fixture's frame and its group ids (reds 513 → 61) */
export function builtAmbush(): NonNullable<EnemySpawn['ambush']> {
  const a = EXPORTED.spawns.filter((e) => e.groupId === 514).map((e) => e.ambush!);
  if (a.length !== 3 || a.some((q) => !q?.leash || JSON.stringify(q) !== JSON.stringify(a[0]))) throw new Error('group 514 is not three whites with one ambush record');
  const q = a[0], b = q.leash!;
  if (JSON.stringify(q.armAfter) !== '[513]') throw new Error(`group 514 waits for ${JSON.stringify(q.armAfter)}, not [513]`);
  const dn = (v: Vec3): Vec3 => ({ x: v.x, y: v.y - EXPORTED.floor, z: v.z - 906 });
  const max = dn(b.max);
  if (ENV.LW_ZMAX) max.z = Number(ENV.LW_ZMAX) - 906; // (a trial of the leash's north edge)
  return { at: dn(q.at), radius: ENV.LW_R ? Number(ENV.LW_R) : q.radius, armAfter: [61], leash: { min: dn(b.min), max } }; // (LW_R: a trial of the trigger's radius)
}
export function builtLevel(): Level {
  const E = EXPORTED;
  const T = E.terrain;
  const hAt = (x: number, zf: number) => {
    // (bilinear over the exported grid, clamped at its edge; in the fixture frame)
    const gx = Math.max(0, Math.min(T.nx - 1.000001, (x - T.x0) / T.step));
    const gz = Math.max(0, Math.min(T.nz - 1.000001, (zf + 906 - T.z0) / T.step));
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    const a = T.h[j][i], b = T.h[j][i + 1], c = T.h[j + 1][i], d = T.h[j + 1][i + 1];
    return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz - E.floor;
  };
  const l = courtLevel(false);
  l.name = `the last watch: the BUILT forecourt (${E.source})`;
  l.terrain = terrainFromFn(-60, -30, 1, 121, 121, hAt);
  l.solids = [];
  const W = worldDump();
  const court = (b: { min: Vec3; max: Vec3 }) => b.max.x > -22.5 && b.min.x < 22.5 && b.max.z > 905.5 && b.min.z < 935.5 && b.max.y > 77.0;
  const src = W
    ? [...W.solids.map((q) => ({ id: q.id, tag: q.tag, material: 'stone', shape: q.shape ?? null, slideTop: !!q.slideTop, min: q.box.min, max: q.box.max })), ...E.solids.filter((q) => !W.solids.some((w) => w.id === q.id) && !court(q))]
    : E.solids;
  if (W) l.name += ` + the world coder's dump (${WORLD_NOTE})`;
  for (const q of src) {
    const tag = BUILT.tagSlide && q.slideTop && q.tag !== 'trunk' ? 'trunk' : (q.tag ?? 'built');
    const cx = (q.min.x + q.max.x) / 2, cz = (q.min.z + q.max.z) / 2;
    const dz = (BUILT.stoneSouth && q.tag === 'garden-stone' && Math.abs(cx + 7) < 0.01 && Math.abs(cz - 909) < 0.01 ? -1 : 0) + (BUILT.lintelOld && q.tag === 'forecourt-lintel' ? -1.5 : 0);
    const top = BUILT.screenTop !== undefined && q.tag === 'forecourt-screen' ? BUILT.screenTop : q.max.y - E.floor;
    l.solids.push({ id: sid++, box: box3(q.min.x, q.min.y - E.floor, q.min.z - 906 + dz, q.max.x, top, q.max.z - 906 + dz), material: q.material as never, tag, ...(q.shape ? { shape: q.shape } : {}), ...(q.slideTop && !BUILT.tagSlide ? { slideTop: true } : {}) } as never);
  }
  // FIXTURE ONLY (a finding, not the level): the court is open at its two north corners — x ±(19.06…21.34) at z 935, between
  // the hall's corner post and the court's — onto floor-level ground beside the hall; closeCorners shuts them for a clean row
  if (BUILT.closeCorners) for (const sx of [-1, 1]) l.solids.push({ id: sid++, box: box3(sx > 0 ? 19.06 : -21.34, -0.6, 28.3, sx > 0 ? 21.34 : -19.06, 3.0, 29.06), material: 'stone', tag: 'trunk' } as never);
  // THE GATE's OWN RECORD (id 8): the whites' `armAfter` judges the reds by the court of the barred gate that waits for them
  // too (its floor band, its count), not only by their leash
  const dn = (v: Vec3): Vec3 => ({ x: v.x, y: v.y - E.floor, z: v.z - 906 });
  const rec = E.gates[0] as unknown as BarredGate;
  if (rec.groups.join() !== '513,514') throw new Error(`gate 8 waits for ${rec.groups}`);
  l.barredGates = [{ ...rec, bar: rec.bar.map((b) => ({ min: dn(b.min), max: dn(b.max) })), court: { min: dn(rec.court.min), max: { ...dn(rec.court.max), ...(ENV.LW_ZMAX ? { z: Number(ENV.LW_ZMAX) - 906 } : {}) } }, groups: [61, 77], heal: undefined }];
  for (const g of W ? [{ bar: W.bar }] : E.gates) for (const bar of g.bar) l.solids.push({ id: sid++, box: box3(bar.min.x, bar.min.y - E.floor, bar.min.z - 906, bar.max.x, bar.max.y - E.floor, bar.max.z - 906), material: 'wood', tag: BUILT.barSlide && BUILT.tagSlide ? 'trunk' : 'barred-gate', ...(BUILT.barSlide && !BUILT.tagSlide ? { slideTop: true } : {}) } as never);
  return l;
}
/** ROW 7: THE WIDTH OF A WAY. Free ground = the court's floor where no solid stands between 0.4 m (over a step) and 1.7 m (his
 *  height); a cylinder by its circle. On a 0.1 m grid, each free cell's clearance is its distance to the nearest blocked cell; the
 *  WIDEST PATH (the one whose narrowest point is widest) from `from` to `to`, kept out of the `forbid` boxes (which force the way),
 *  gives the way's width = 2 × the clearance at its narrowest point, and where that is. */
export function wayWidth(level: Level, from: [number, number], to: [number, number], forbid: [number, number, number, number][]): { width: number; at: [number, number] } {
  const x0 = -22, z0 = 0, h = 0.1, nx = 441, nz = 291;
  const blocked = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * h, z = z0 + j * h;
    for (const sd of level.solids) {
      const b = sd.box;
      if (b.max.y <= 0.4 || b.min.y >= 1.7) continue;
      if ((sd as { shape?: string }).shape === 'cylinder') {
        const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, r = (b.max.x - b.min.x) / 2;
        if (Math.hypot(x - cx, z - cz) <= r) { blocked[j * nx + i] = 1; break; }
      } else if (x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z) { blocked[j * nx + i] = 1; break; }
    }
  }
  // clearance: the EXACT Euclidean distance to the nearest blocked cell (Felzenszwalb & Huttenlocher's two 1-D passes);
  // the grid's edge (outside the court) counts as blocked
  const INF = 1e12;
  const f = new Float64Array(nx * nz);
  for (let k = 0; k < nx * nz; k++) f[k] = blocked[k] ? 0 : INF;
  for (let i = 0; i < nx; i++) { f[i] = 0; f[(nz - 1) * nx + i] = 0; }
  for (let j = 0; j < nz; j++) { f[j * nx] = 0; f[j * nx + nx - 1] = 0; }
  const dt1 = (get: (q: number) => number, set: (q: number, v: number) => void, n: number) => {
    const v = new Int32Array(n), zz = new Float64Array(n + 1), d = new Float64Array(n);
    let k = 0; v[0] = 0; zz[0] = -INF; zz[1] = INF;
    for (let q = 1; q < n; q++) {
      let sx = ((get(q) + q * q) - (get(v[k]) + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (sx <= zz[k]) { k--; sx = ((get(q) + q * q) - (get(v[k]) + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; zz[k] = sx; zz[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) { while (zz[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + get(v[k]); }
    for (let q = 0; q < n; q++) set(q, d[q]);
  };
  for (let i = 0; i < nx; i++) dt1((q) => f[q * nx + i], (q, val) => { f[q * nx + i] = val; }, nz);
  for (let j = 0; j < nz; j++) dt1((q) => f[j * nx + q], (q, val) => { f[j * nx + q] = val; }, nx);
  const clear = new Float32Array(nx * nz);
  for (let k = 0; k < nx * nz; k++) clear[k] = blocked[k] ? 0 : Math.sqrt(f[k]) * h;
  // a way's two ends count as open (within 1.5 m): the way's width is what lies BETWEEN them (the entries are measured apart)
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * h, z = z0 + j * h;
    if (!blocked[j * nx + i] && (Math.hypot(x - from[0], z - from[1]) < 1.5 || Math.hypot(x - to[0], z - to[1]) < 1.5)) clear[j * nx + i] = 99;
  }
  const out = (i: number, j: number) => forbid.some(([a, b, c, d]) => { const x = x0 + i * h, z = z0 + j * h; return x >= a && x <= c && z >= b && z <= d; });
  // maximin (widest path) by a bucketed best-first search
  const best = new Float32Array(nx * nz).fill(-1);
  const via = new Int32Array(nx * nz).fill(-1);
  const si = Math.round((from[0] - x0) / h), sj = Math.round((from[1] - z0) / h);
  const ti = Math.round((to[0] - x0) / h), tj = Math.round((to[1] - z0) / h);
  const heap: [number, number][] = [[clear[sj * nx + si], sj * nx + si]];
  best[sj * nx + si] = clear[sj * nx + si];
  const push = (v: number, k: number) => { heap.push([v, k]); let c = heap.length - 1; while (c > 0) { const p2 = (c - 1) >> 1; if (heap[p2][0] >= heap[c][0]) break; [heap[p2], heap[c]] = [heap[c], heap[p2]]; c = p2; } };
  const pop = () => { const top = heap[0]; const last = heap.pop()!; if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] > heap[m][0]) m = l; if (r < heap.length && heap[r][0] > heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  while (heap.length) {
    const [v, k] = pop();
    if (v < best[k]) continue;
    if (k === tj * nx + ti) break;
    const i = k % nx, j = (k / nx) | 0;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
      const kk = b * nx + a;
      if (blocked[kk] || out(a, b)) continue;
      const nv = Math.min(v, clear[kk]);
      if (nv > best[kk]) { best[kk] = nv; via[kk] = k; push(nv, kk); }
    }
  }
  // the narrowest point along the found path (the first such from `from`)
  const chain: number[] = [];
  for (let k = tj * nx + ti; k >= 0; k = via[k]) chain.push(k);
  chain.reverse();
  let w = Infinity, at: [number, number] = [NaN, NaN];
  for (const k of chain) if (clear[k] < w - 1e-6) { w = clear[k]; at = [x0 + (k % nx) * h, z0 + ((k / nx) | 0) * h]; }
  return { width: 2 * w, at };
}
/** the built west screen: the tall slide-off slab across the court's west half, south of the patio (any layout's) */
export const westScreen = (l: Level) => {
  const q = l.solids.find((x) => x.box.max.y > 2 && x.box.min.x < -17 && x.box.max.x < 0 && x.box.max.z - x.box.min.z < 1 && x.box.min.z > 5 && x.box.max.z < 10);
  if (!q) throw new Error('the west screen was not found in the loaded court');
  return q;
};
export function forecourtLevel(pieces: boolean, wallT = 0.5, extra: [number, number, number, number, number][] = []): Level {
  if (BUILT.on) return builtLevel();
  const { x0, x1, z0, z1, wall: H } = FC;
  const l = courtLevel(false);
  l.name = 'the last watch: the forecourt (fixture)';
  l.solids = [];
  const wt = FC_SLIDE.on ? 'trunk' : 'lastwatch';
  solid(l, x0 - wallT, 0, z0 - wallT, x0, H, FC.gap.z0, wt);
  solid(l, x0 - wallT, 0, FC.gap.z1, x0, H, z1, wt);
  solid(l, x1, 0, z0 - wallT, x1 + wallT, H, FC.east.z0, wt);
  solid(l, x1, 0, FC.east.z1, x1 + wallT, H, z1, wt);
  solid(l, x0, 0, z0 - wallT, x1, H, z0, wt);
  // his hall's face (8 m), doors x −5…5
  solid(l, x0 - wallT, 0, z1, FC.door.x0, 8, z1 + 1);
  solid(l, FC.door.x1, 0, z1, x1 + wallT, 8, z1 + 1);
  if (pieces)
    for (const [a00, b0, c00, d0, h00, name] of FC_PIECES) {
      const ov = FC_PIECE_OVR.pieces[name];
      if (ov === null) continue;
      const [a0, b, c0, d, h0] = ov ?? [a00, b0, c00, d0, h00];
      let [a, c, h, tag] = [a0, c0, h0, 'piece'];
      if (FC_SLIDE.on) {
        if (name.startsWith('gate pier')) tag = 'trunk';
        if (name === 'bell') [h, tag] = [1.8, 'trunk'];
        if (name.endsWith('screen base')) [h, tag] = [2.4, 'trunk'];
        if (name === 'west screen base' && FC_SLIDE.westGap !== undefined) [a, c] = [x0 + FC_SLIDE.westGap, x0 + FC_SLIDE.westGap + 6];
      }
      solid(l, a, 0, b, c, h, d, tag);
    }
  for (const [a, b, c, d, h] of [...extra, ...FC_PIECE_OVR.extra]) solid(l, a, 0, b, c, h, d, 'extra');
  for (const [x, z] of FC_PIECE_OVR.trunks ?? []) solid(l, x - 0.28, 0, z - 0.28, x + 0.28, 8, z + 0.28, 'trunk');
  // a slot INSIDE the leash: a 6 × 0.4 m, 2.4 m slide-off screen this many m north of the south wall (x −3…3)
  if (FC_SLIDE.southSlot !== undefined) solid(l, -3, 0, FC_SLIDE.southSlot, 3, 2.4, FC_SLIDE.southSlot + 0.4, 'trunk');
  return l;
}
export function fcSpawns(n: number): EnemySpawn[] {
  const T = FC_OVR.trigger ?? FC_TRIGGER;
  const hides = FC_OVR.hides ?? FC_HIDES;
  return hides.slice(0, n).map((pos, k) => ({ id: 900 + k, kind: 'ninja' as const, class: 'phantom' as const, pos: { ...pos }, yaw: yawOf({ x: T.x - pos.x, y: 0, z: T.z - pos.z }), groupId: 77, ambush: { at: { ...T }, radius: FC_OVR.radius ?? FC_TRIGGER_RADIUS } }));
}
export type Entry = 'west' | 'east' | 'shrine';
const FC_ROUTE: Record<Entry, { start: Vec3; route: Vec3[] }> = {
  west: { start: { x: -24, y: 0, z: 4.5 }, route: [{ x: -19, y: 0, z: 4.5 }, { x: -11, y: 0, z: 6 }, { x: -2, y: 0, z: 9 }, { x: 0, y: 0, z: 13 }] },
  // THE FORECOURT SHRINE (the lead's ruling via the world coder, 2026-12-21): a resume just inside the west gap behind the west
  // screen, about (−19.5, 78, 909.5) stretched: he resumes there at full hearts and goes on as the west entry does
  shrine: { start: { x: -19.5, y: 0, z: 3.5 }, route: [{ x: -19.2, y: 0, z: 3.8 }, { x: -11, y: 0, z: 6 }, { x: -2, y: 0, z: 9 }, { x: 0, y: 0, z: 13 }] },
  east: { start: { x: 24, y: 0, z: 14 }, route: [{ x: 19, y: 0, z: 14 }, { x: 18.5, y: 0, z: 7.5 }, { x: 11, y: 0, z: 6 }, { x: 4, y: 0, z: 6.5 }, { x: 1.5, y: 0, z: 9 }, { x: 0, y: 0, z: 13 }] },
};
const FC_DOOR: Vec3 = { x: 0, y: 0, z: 29.8 };
const fcAtDoor = (p: Vec3) => p.z >= FC.z1 && p.x > FC.door.x0 && p.x < FC.door.x1;
export function fcRun(n: number, maxHp: number, hp: number, seed: number, policy: Policy, entry: Entry, pieces: boolean, wall?: RunOpts['wall'], wallT = 0.5): RunOut {
  const level = forecourtLevel(pieces, wallT);
  level.spawns.enemies = fcSpawns(n);
  const R = FC_ROUTE[entry];
  const sprint = policy === 'sprintStraight' || policy === 'sprintCentre';
  return runOne({
    level, start: R.start, route: sprint ? [...R.route, FC_DOOR] : R.route, maxHp, hp, seed, policy,
    group: (sim) => sim.actors.filter((a) => (a as B).groupId === 77),
    door: sprint ? fcAtDoor : undefined,
    court: FC_COURT,
    blocks: FC_PIECES.filter((q) => q[4] <= 1.0).map(([a, b, c, d, h]) => ({ x: (a + c) / 2, y: h, z: (b + d) / 2 })),
    wall,
    trace: ENV.LW_TRACEF ? `${entry} ${pieces ? 'pieces' : 'bare'} N${n}` : undefined,
    maxTime: policy === 'standOnBlock' ? 40 : policy === 'wall' ? 120 : 150,
  });
}

// ------------------------------------------------------------------------------------------------ (follow-up 3) THE GUARD, THEN THE WATCH
/** The enemies coder's five (z' = z − 906): a blade squad at (−13, 6), (−9, 11), (−4, 7); a heavy at (15, 14) with a
 *  blade at (11, 17). The watch (the draft's three) is spawned the moment the last of the five dies (`armAfter` stand-in). */
export const FC_GUARD: EnemySpawn[] = [
  { id: 950, kind: 'ninja', class: 'blade', pos: { x: -13, y: 0, z: 6 }, yaw: Math.PI, groupId: 50 },
  { id: 951, kind: 'ninja', class: 'blade', pos: { x: -9, y: 0, z: 11 }, yaw: Math.PI, groupId: 50 },
  { id: 952, kind: 'ninja', class: 'blade', pos: { x: -4, y: 0, z: 7 }, yaw: Math.PI, groupId: 50 },
  { id: 953, kind: 'ninja', class: 'heavy', pos: { x: 15, y: 0, z: 14 }, yaw: Math.PI, groupId: 51 },
  { id: 954, kind: 'ninja', class: 'blade', pos: { x: 11, y: 0, z: 17 }, yaw: Math.PI, groupId: 51 },
];
/** The blade squad of three only (the lead's ruling: the heavy and its blade leave the forecourt). */
export const FC_SQUAD3 = FC_GUARD.slice(0, 3);
export interface GWOut { died: 'guard' | 'watch' | null; lostGuard: number; lostTotal: number; secsGuard: number; secsWatch: number; timedOut: boolean; guardKilled: number; watchKilled: number; sprung: boolean; hide3Free: boolean }
export function guardWatchRun(entry: Entry, seed: number, hp = 7, guardSpawns: EnemySpawn[] = FC_GUARD, watchN = 3): GWOut {
  const L = forecourtLevel(true);
  L.spawns.enemies = guardSpawns.map((g) => ({ ...g, pos: { ...g.pos } }));
  const R = FC_ROUTE[entry];
  L.spawns.player = { ...R.start };
  const sim = new Sim(L);
  const player = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnEnemies(sim, L);
  for (let k = 0; k < 10; k++) sim.step(emptyInput(), FIXED_DT);
  const h = player.health as { hp: number; max: number };
  h.max = 7;
  h.hp = hp;
  const guard = sim.actors.filter((a) => [50, 51].includes((a as B).groupId));
  let watch: Actor[] = [];
  const log: BenchEvent[] = [];
  sim.events.onAny((type, p) => log.push({ type: type as never, p: p as Record<string, unknown>, time: sim.time }));
  const reactFrames = Math.floor(new Rng(seed * 7919 + 17).next() * 4);
  const bot = decentBot(hintFor())(new Rng(seed));
  const queued: InputState[] = [];
  let wp = 0;
  let seen = 0;
  let t0 = -1;
  let guardEnd = -1;
  let springAt = -1;
  let endAt = -1;
  let died: GWOut['died'] = null;
  let lostGuard = -1;
  const hp0 = player.hp();
  for (let n = 0; n < Math.round(240 / FIXED_DT); n++) {
    const events = log.slice(seen);
    seen = log.length;
    if (!player.alive()) { died = guardEnd < 0 ? 'guard' : 'watch'; endAt = sim.time; break; }
    if (guardEnd < 0 && guard.every(isDead)) {
      guardEnd = sim.time;
      lostGuard = hp0 - player.hp();
      components.spawnSome(sim, L, fcSpawns(watchN));
      watch = sim.actors.filter((a) => (a as B).groupId === 77);
    }
    if (springAt < 0 && events.some((e) => e.type === 'ambush' && e.p.groupId === 77)) springAt = sim.time;
    if (guardEnd >= 0 && watch.length && watch.every(isDead)) { endAt = sim.time; break; }
    const alerted = guard.filter((a) => !isDead(a) && (a as B).awareness() !== 'unaware');
    if (t0 < 0 && alerted.length) t0 = sim.time;
    const foes = guardEnd < 0 ? guard.filter((a) => !isDead(a)) : watch.filter((a) => !isDead(a));
    const awake = guardEnd < 0 ? foes : foes.filter((a) => (a as B).awareness() !== 'unaware');
    let inp: InputState;
    if (awake.length && (guardEnd >= 0 || alerted.length || awake.some((a) => Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < 8))) inp = bot(senseOf(sim, player, foes, events));
    else {
      while (wp < R.route.length - 1 && Math.hypot(R.route[wp].x - player.pos.x, R.route[wp].z - player.pos.z) < 1.2) wp++;
      const g = guardEnd < 0 && wp >= R.route.length - 1 ? (foes[0]?.pos ?? R.route[wp]) : R.route[wp];
      inp = alongYaw(player, Math.atan2(g.x - player.pos.x, g.z - player.pos.z), null, ['forward']);
    }
    queued.push(inp);
    sim.step(queued.length > reactFrames ? queued.shift()! : emptyInput(), FIXED_DT);
  }
  if (endAt < 0) endAt = sim.time;
  const lostTotal = died ? hp0 : hp0 - player.hp();
  return {
    died,
    lostGuard: died === 'guard' ? hp0 : lostGuard,
    lostTotal,
    secsGuard: t0 >= 0 ? (guardEnd >= 0 ? guardEnd : endAt) - t0 : -1,
    secsWatch: guardEnd >= 0 ? endAt - guardEnd : -1,
    timedOut: !died && !(guardEnd >= 0 && watch.length && watch.every(isDead)),
    guardKilled: guard.filter(isDead).length,
    watchKilled: watch.filter(isDead).length,
    sprung: springAt >= 0,
    // the 3rd member (hide 3): killed without ever vanishing (cut down at its hide)
    hide3Free: (() => {
      const m = watch.find((a) => a.id === 902);
      if (!m || !isDead(m)) return false;
      const dh = log.find((e) => e.type === 'hit' && e.p.targetId === 902 && e.p.killed === true);
      return !!dh && !log.some((e) => e.type === 'teleport' && e.p.actorId === 902 && e.p.phase === 'vanish' && e.time < dh.time);
    })(),
  };
}

// ------------------------------------------------------------------------------------------------ THE PATIO (the user's change)
// "a stone patio that reaches out. This is where the 3 white ninjas should be waiting and add 2 red ninjas. Upon defeating
// the 5, the shogun's door unlocks". The patio is flush with the floor (no solid): x −12…12, z' 15…29. The court's walls,
// piers, bell (1.8 m dome) and screens (2.4 m) are slide-off; the hides are not used. Whites at the doors facing south,
// the two blades at the patio's front corners. The phantoms' leash and post tie are 45 m (PHANTOM_AI.ambushLeash /
// .leash, set for the run, restored after): the whole court.
export const PATIO = { x0: -12, x1: 12, z0: 15, z1: 29 };
export const PATIO_WHITES: Vec3[] = [{ x: -4, y: 0, z: 26 }, { x: 0, y: 0, z: 25 }, { x: 4, y: 0, z: 26 }];
export const PATIO_REDS: Vec3[] = [{ x: -8, y: 0, z: 17 }, { x: 8, y: 0, z: 17 }];
const FAR: Vec3 = { x: 0, y: 0, z: 500 };
const PATIO_TRIGGER: Vec3 = { x: 0, y: 0, z: 22 };
const PATIO_RADIUS = 14; // covers the whole patio (its half-diagonal is 13.9 m)
export type PatioMode = 'P1' | 'P2' | 'P3';
export type PatioPolicy = 'retreat' | 'fighter' | 'assassinate' | 'shuriken' | 'pull' | 'stand';
export interface PatioOut {
  died: boolean;
  won: boolean;
  timedOut: boolean;
  lost: number;
  /** pips lost before any white engaged (its spring; P2: its first telegraph) */
  lostBefore: number;
  secs: number;
  /** the most enemies with a telegraphed strike or throw under way at once */
  maxAtOnce: number;
  whiteCuts: number;
  redCuts: number;
  redThrows: number;
  /** probes */
  whitesDownBeforeReds: number;
  assassinations: number;
  springBy: 'reds' | 'hit' | 'none';
  shurikenHitWhite: boolean;
  unhurtMax: number;
  firstLander: string;
  redsAlerted: boolean;
  /** when a red first became alert (s; −1 never) */
  alertAt: number;
  /** (B) an early spring (before the reds were all down): the blow that woke them and where everyone stood */
  spring: SpringInfo | null;
  throwsDropped: number;
  /** the upper ward's members that stopped being unaware during the fight, and the closest he came to any of them (m) */
  wardSeen: string[];
  /** 'retreat': the ward's members that went alert and when; how many before the patio was cleared; how often he backed off; when the patio was cleared and what he had lost by then */
  joined: { id: number; t: number }[];
  joinedBefore: number;
  backings: number;
  clearedAt: number;
  lostAtClear: number;
  nearWard: number;
  endZ: number;
  strikes: StrikeLog[];
  eyeFar: number;
  /** where the whites' portals opened */
  arrivals: Vec3[];
  roseAt: number;
  redsDownAt: number;
  /** where he stood when a red first became alert */
  alertPos: { x: number; z: number } | null;
  /** the most enemies alert at once while a red lived */
  maxAwake: number;
  whitesSprung: boolean;
  /** stand: how far from the spot he ended (m) */
  standErr: number;
  /** s outside the court after entering (the where guard) */
  outsideS: number;
  /** the where guard: did he ever stand in the court, and how long it took */
  entered: boolean;
  beforeS: number;
}
export interface SpringInfo { t: number; kind: string; thrown: boolean; he: { x: number; z: number }; white: { x: number; z: number } | null; whiteOffPost: number; apart: number; sinceContact: number; redsAlive: number; reds: { x: number; z: number; maxZ: number; postZ: number }[] }
/** THE TRIGGER'S REACH: he stands at `at` when the second red falls; how long until the whites rise (Infinity: not in 6 s).
 *  The reds stand inert at their posts until then (their update is off), so it is the place that is tested, not a fight; he
 *  walks 5 m or more to it (a group that finds him in its box on its first step waits until he has moved 4 m). */
export function riseRun(at: Vec3, radius: number): { after: number; before: boolean; off: number; end: Vec3; from: Vec3 } {
  const keep = FC_SLIDE.on;
  FC_SLIDE.on = true;
  try {
    const L = forecourtLevel(true);
    const amb = { ...builtAmbush(), radius };
    const posts = builtPosts();
    L.spawns.enemies = [
      ...posts.reds.map((pos, k) => ({ id: 960 + k, kind: 'ninja' as const, class: 'blade' as const, pos: { ...pos }, yaw: Math.PI, groupId: 61 })),
      ...posts.whites.map((pos, k) => ({ id: 900 + k, kind: 'ninja' as const, class: 'phantom' as const, pos: { ...pos }, yaw: Math.PI, groupId: 77, ambush: { ...amb, at: { ...amb.at } } })),
    ];
    const probe = new PhysicsWorld(L);
    const free = (x: number, z: number) => { const y = probe.groundHeight(x, z, 1.2).y; return Math.abs(y - at.y) < 0.3 && inCourt(FC_COURT, { x, z }, 0) && probe.isFree({ min: { x: x - 0.4, y: y + 0.05, z: z - 0.4 }, max: { x: x + 0.4, y: y + 1.7, z: z + 0.4 } }); };
    let start: Vec3 | null = null;
    for (const r of [5, 5.5, 6, 7]) for (let k = 0; k < 32 && !start; k++) {
      const a = (k * Math.PI) / 16, x = at.x + Math.sin(a) * r, z = at.z + Math.cos(a) * r;
      let ok = true;
      for (let t = 0.6; t <= r && ok; t += 0.25) ok = free(at.x + Math.sin(a) * t, at.z + Math.cos(a) * t);
      if (ok && free(x, z)) start = { x, y: probe.groundHeight(x, z, 1.2).y + 0.02, z };
    }
    if (!start) throw new Error(`no straight way to (${at.x}, ${at.z})`);
    L.spawns.player = start;
    const sim = new Sim(L);
    const player = components.createPlayer(sim, L) as unknown as Actor & B;
    components.spawnEnemies(sim, L);
    player.health.max = player.health.hp = 999;
    const reds = sim.actors.filter((a) => (a as B).groupId === 61) as B[];
    for (const r of reds) r.update = () => {};
    let rose = -1;
    sim.events.on('ambush', (e) => { if (e.groupId === 77 && rose < 0) rose = sim.time; });
    let there = -1, felled = -1, stood = { ...player.pos };
    for (let n = 0; n < 60 * 14; n++) {
      const dx = at.x - player.pos.x, dz = at.z - player.pos.z, d = Math.hypot(dx, dz);
      if (there < 0 && d < 0.2) there = sim.time;
      if (there >= 0 && felled < 0 && sim.time - there >= 1) { for (const r of reds) r.health.hp = 0; felled = sim.time; stood = { ...player.pos }; if (Math.hypot(at.x - stood.x, at.z - stood.z) > 0.6) throw new Error(`he slid off to (${stood.x.toFixed(2)}, ${(stood.z + 906).toFixed(2)}) before the reds fell`); }
      if (felled >= 0 && (rose >= 0 || sim.time - felled > 6)) break;
      const go = d > 1.5 || (d > 0.2 && n % 4 === 0);
      sim.step(go ? alongYaw(player, Math.atan2(dx, dz), null, ['forward']) : scriptedInput([], [], [], 0), FIXED_DT);
    }
    if (felled < 0) throw new Error(`he never stood at (${at.x}, ${at.z}): ended (${player.pos.x.toFixed(2)}, ${player.pos.z.toFixed(2)})`);
    return { after: rose >= 0 ? rose - felled : Infinity, before: rose >= 0 && rose < felled, off: Math.hypot(at.x - player.pos.x, at.z - player.pos.z), end: { ...stood }, from: start };
  } finally {
    FC_SLIDE.on = keep;
  }
}
/** Group 514's whites alone or with the upper ward as posted, their reds dead: he stands still at `at` for `secs`. Which groups'
 *  whites rose, who noticed him, and where the 514 whites' portals opened (`sprung`: they have risen already). */
export function standWith(at: Vec3, yaw: number, radius: number, secs: number, o: { ward?: boolean; sprung?: boolean } = {}): { rose: number[]; noticed: number[]; arrivals: Vec3[]; end: Vec3 } {
  const keep = FC_SLIDE.on;
  FC_SLIDE.on = true;
  try {
    const L = forecourtLevel(true), a = builtAmbush(), amb = o.sprung ? { at: a.at, radius: 60, leash: a.leash } : { ...a, radius };
    const dn = (v: Vec3): Vec3 => ({ x: v.x, y: v.y - 78, z: v.z - 906 });
    L.spawns.enemies = builtPosts().whites.map((pos, k) => ({ id: 900 + k, kind: 'ninja' as const, class: 'phantom' as const, pos: { ...pos }, yaw: Math.PI, groupId: 77, ambush: { ...amb, at: { ...amb.at } } }));
    if (o.ward) for (const e of WARD.spawns.filter((q) => q.groupId === 516 || q.groupId === 517)) {
      const am = e.ambush;
      L.spawns.enemies.push({ ...e, pos: dn(e.pos), groupId: e.groupId === 516 ? 62 : 78, ...(am ? { ambush: { ...am, at: dn(am.at), armAfter: [62], leash: { min: dn(am.leash!.min), max: dn(am.leash!.max) } } } : {}) });
    }
    // (sprung: he walks 5 m to his place, so that no first-step rule holds them)
    const from = o.sprung ? { x: at.x + (at.x < -11 ? 5 : -5), y: at.y + 0.1, z: at.z } : { ...at, y: at.y + 0.1 };
    L.spawns.player = from;
    L.spawns.playerYaw = yaw;
    const sim = new Sim(L);
    const player = components.createPlayer(sim, L) as unknown as Actor & B;
    components.spawnEnemies(sim, L);
    player.health.max = player.health.hp = 999;
    const eye = new GameEye(sim.physics, player, yaw);
    const rose = new Set<number>(), noticed = new Set<number>(), arrivals: Vec3[] = [];
    const mine = new Set(sim.actors.filter((q) => (q as B).groupId === 77).map((q) => q.id));
    sim.events.on('ambush', (e) => void rose.add(e.groupId));
    sim.events.on('awareness', (e) => void (e.level !== 'unaware' && noticed.add(e.enemyId)));
    sim.events.on('teleport', (e) => void (e.phase === 'appear' && mine.has(e.actorId) && arrivals.push({ ...e.to })));
    let there = !o.sprung;
    for (let n = 0; n < secs / FIXED_DT; n++) {
      const dx = at.x - player.pos.x, dz = at.z - player.pos.z;
      if (Math.hypot(dx, dz) < 0.25) there = true;
      else if (Math.hypot(dx, dz) > 0.8) there = false; // (cut off his place: he walks back)
      sim.step(eye.see(o.sprung && !there ? scriptedInput(['forward'], [], [], Math.atan2(dx, dz)) : null), FIXED_DT);
      if (there) eye.cam.yaw = yaw;
    }
    return { rose: [...rose], noticed: [...noticed], arrivals, end: { ...player.pos } };
  } finally {
    FC_SLIDE.on = keep;
  }
}
/** RESUMED AT THE SHRINE with the reds already dead and the whites alive: does his rest wake them, and after how many metres
 *  toward the patio do they rise? */
export function shrineRest(radius: number): { roseInRest: boolean; roseAfterM: number; at: Vec3 } {
  const keep = FC_SLIDE.on;
  FC_SLIDE.on = true;
  try {
    const L = forecourtLevel(true), sh = shrineAt(), amb = { ...builtAmbush(), radius };
    L.spawns.enemies = builtPosts().whites.map((pos, k) => ({ id: 900 + k, kind: 'ninja' as const, class: 'phantom' as const, pos: { ...pos }, yaw: Math.PI, groupId: 77, ambush: { ...amb, at: { ...amb.at } } }));
    L.spawns.player = { x: sh.x, y: 0, z: sh.z };
    const sim = new Sim(L);
    const player = components.createPlayer(sim, L) as unknown as Actor & B;
    components.spawnEnemies(sim, L);
    player.health.max = player.health.hp = 999;
    let rose = -1;
    sim.events.on('ambush', () => { if (rose < 0) rose = sim.time; });
    for (let n = 0; n < 600; n++) sim.step(scriptedInput([], [], [], 0), FIXED_DT);
    const roseInRest = rose >= 0;
    const way: Vec3[] = [{ x: -11, y: 0, z: 6 }, { x: -7.5, y: 0, z: 8.5 }, { x: 0, y: 0, z: 13 }];
    let w = 0;
    for (let n = 0; n < 900 && rose < 0 && w < way.length; n++) {
      const g = way[w];
      if (Math.hypot(g.x - player.pos.x, g.z - player.pos.z) < 0.7) { w++; continue; }
      sim.step(alongYaw(player, Math.atan2(g.x - player.pos.x, g.z - player.pos.z), null, ['forward']), FIXED_DT);
    }
    return { roseInRest, roseAfterM: rose >= 0 ? Math.hypot(player.pos.x - sh.x, player.pos.z - sh.z) : Infinity, at: { ...player.pos } };
  } finally {
    FC_SLIDE.on = keep;
  }
}
export function patioRun(o: { mode: PatioMode; entry: Entry; seed: number; hp: number; policy?: PatioPolicy; at?: Vec3; reds?: Vec3[]; whites?: Vec3[]; whitesAwakeAtStart?: boolean; hold?: number; trace?: 'timeout' | 'search' | 'members' | 'hits' | 'outside' | 'timeoutfine'; idle?: number; alertReds?: boolean; noThrowNorth?: boolean; walkOnly?: boolean; back?: Vec3; fighter?: 'warning' | 'leap' | 'seen' | (() => Notice); sightGate?: boolean; gates?: boolean }): PatioOut {
  const policy = o.policy ?? 'fighter';
  const reds = o.reds ?? (BUILT.on ? builtPosts().reds : PATIO_REDS);
  const whites = o.whites ?? (BUILT.on ? builtPosts().whites : PATIO_WHITES);
  const PA = PHANTOM_AI as unknown as { ambushLeash: number; leash: number };
  const keep = { a: PA.ambushLeash, l: PA.leash };
  if (o.mode === 'P3') PA.ambushLeash = PA.leash = 45; // (P3 has no field in the contract: it keeps the stand-in)
  FC_SLIDE.on = true;
  try {
    const L = forecourtLevel(true);
    const real = BUILT.on ? builtAmbush() : { at: { ...PATIO_TRIGGER }, radius: PATIO_RADIUS, armAfter: [61], leash: box3(-22, -0.5, 0, 22, 3, 28.5) };
    const amb: EnemySpawn['ambush'] | undefined = o.mode === 'P2' ? undefined : o.mode === 'P3' ? { at: { ...FAR }, radius: 0.1 }
      : o.whitesAwakeAtStart ? { at: real.at, radius: 60, leash: real.leash } : real;
    L.spawns.enemies = [
      ...reds.map((pos, k) => ({ id: 960 + k, kind: 'ninja' as const, class: 'blade' as const, pos: { ...pos }, yaw: Math.PI, groupId: 61 })),
      ...whites.map((pos, k) => ({ id: 900 + k, kind: 'ninja' as const, class: 'phantom' as const, pos: { ...pos }, yaw: Math.PI, groupId: 77, ...(amb ? { ambush: { ...amb, at: { ...amb.at } } } : {}) })),
    ];
    // (the upper ward's squad and its whites, as posted: 516 → 62, 517 → 78; the fight is over when the patio's five are)
    if (BUILT.ward) for (const e of WARD.spawns.filter((q) => q.groupId === 516 || q.groupId === 517)) {
      const dn = (v: Vec3): Vec3 => ({ x: v.x, y: v.y - 78, z: v.z - 906 });
      const am = e.ambush;
      L.spawns.enemies.push({ ...e, pos: dn(e.pos), groupId: e.groupId === 516 ? 62 : 78, ...(am ? { ambush: { ...am, at: dn(am.at), armAfter: am.armAfter!.map((g) => (g === 516 ? 62 : g)), leash: { min: dn(am.leash!.min), max: dn(am.leash!.max) } } } : {}) });
    }
    const R = FC_ROUTE[o.entry];
    L.spawns.player = { ...R.start, y: BUILT.on ? 0.2 : R.start.y }; // (built: the west entry's landing tops at 0.1)
    if (o.entry === 'shrine') { const sh = shrineAt(); L.spawns.player = { x: sh.x, y: 0, z: sh.z }; L.spawns.playerYaw = Math.atan2(0 - R.start.x, 22 - R.start.z); }
    const sim = new Sim(L);
    const player = components.createPlayer(sim, L) as unknown as Actor & B;
    components.spawnEnemies(sim, L);
    for (let k = 0; k < 10; k++) sim.step(emptyInput(), FIXED_DT);
    const h = player.health as { hp: number; max: number };
    h.max = 7;
    h.hp = o.hp;
    const R5 = sim.actors.filter((a) => (a as B).groupId === 61);
    const W = sim.actors.filter((a) => (a as B).groupId === 77);
    const all = [...R5, ...W];
    const WARDERS = sim.actors.filter((a) => (a as B).groupId === 62 || (a as B).groupId === 78);
    if (BUILT.ward && WARDERS.length !== 6) throw new Error(`the ward has ${WARDERS.length} of its six`);
    const wardSeen = new Map<number, string>();
    const log: BenchEvent[] = [];
    sim.events.onAny((type, p) => log.push({ type: type as never, p: p as Record<string, unknown>, time: sim.time }));
    // (the game's own gate controller, as main.ts wires it: its stall alert calls the last members to him after 90 s)
    const barred = o.gates ? new BarredGates(sim) : null;
    const reactFrames = Math.floor(new Rng(o.seed * 7919 + 17).next() * 4);
    // A PLAYER WHO DOES NOTHING STILL HAS A CAMERA: the whites' arrival search refuses a point he can see, judged from it. An
    // emptyInput() leaves it at (0, 0, 0) — in this frame the middle of the court's south wall, looking north — so every
    // standing row before 2026-12-22 05:05 UTC was judged from there. The game's chase camera, behind the way he faces:
    // the resume's facing at the shrine, else a facing by seed (five, 72° apart).
    const cam = new ThirdPersonCamera();
    const faces = o.entry === 'shrine' ? L.spawns.playerYaw : ((o.seed - 1) % 5) * ((2 * Math.PI) / 5);
    let camOn = false;
    const still = (): InputState => {
      if (!camOn) { cam.snap(player.pos, faces); camOn = true; }
      cam.follow(player.pos, FIXED_DT, sim.physics);
      const i = scriptedInput([], [], [], faces);
      i.cameraPos = { ...cam.position };
      return i;
    };
    const oldBot = decentBot(hintFor())(new Rng(o.seed));
    // THE SHARED FIGHTER (fighter.ts), when asked for: the game's camera on every step, and an answer to portal strikes
    const eye = o.fighter ? new GameEye(sim.physics, player, Math.atan2(0 - player.pos.x, 22 - player.pos.z)) : null;
    const shared = eye ? fighterBot({ eye, seed: o.seed, physics: sim.physics, view: viewOf(sim.actors.filter((a) => a.faction === 'enemy')), notice: typeof o.fighter === 'function' ? o.fighter() : o.fighter === 'leap' ? onLaunch : o.fighter === 'seen' ? onSeenLeap(sees) : everyStrike, ...(o.sightGate ? { sightGate: true } : {}) }) : null;
    const IDLE = emptyInput();
    const bot = (s: BotSense): InputState => (shared ? shared.decide(s) ?? IDLE : oldBot(s));
    const sense = shared ? senseFor : senseOf;
    const queued: InputState[] = [];
    const route = [...R.route, { x: 0, y: 0, z: 20 }];
    let wp = 0;
    let seen = 0;
    let armed = false;
    let springAt = -1;
    let springBy: PatioOut['springBy'] = 'none';
    let firstAlert = -1;
    let endAt = -1;
    let died = false;
    let redsDownAt = -1;
    let lockedId: number | null = null;
    let firstContact = -1;
    const redMaxZ = new Map<number, number>();
    let spring: SpringInfo | null = null;
    let throwsDropped = 0;
    let nearWard = Infinity;
    let lastHp = o.hp, backing = -1, backings = 0, clearedAt = -1, hpAtClear = o.hp, joinedBefore = 0;
    const joined = new Map<number, number>();
    const BACK: Vec3[] = [{ x: 18.5, y: 0, z: 16.6 }, o.back ?? { x: 21.7, y: 0, z: 14 }];
    let alertPos: { x: number; z: number } | null = null;
    let maxAwake = 0;
    let threw = false;
    let pulled = false;
    let p2alerted = false;
    const hp0 = o.hp;
    const maxSteps = Math.round((policy === 'stand' ? (o.hold ?? 60) + 20 : 180) / FIXED_DT);
    const awake = (a: Actor) => !isDead(a) && (a as B).awareness() !== 'unaware';
    const trace: string[] = [];
    const searches: string[] = [];
    const lastSearch = new Map<number, unknown>();
    let firstCutAt = 0;
    let inside = false;
    // round the screens: from the west gap, by the west screen's west end for a spot west of the patio, else by its east end;
    // from the east doorway, south of the east screen for a spot by the gate
    const A = o.at;
    const via: Vec3[] = !A || !BUILT.on ? [] : o.entry === 'west'
      ? A.z < 8 ? [] : A.x < -15.5 && A.z < 12.5 ? [{ x: -20, y: 0, z: 9.5 }] : A.x < -10.9 && A.z > 15.8 ? [{ x: -20, y: 0, z: 9.5 }, { x: -18.5, y: 0, z: 15 }] : A.x < -18 ? [] : [{ x: -11, y: 0, z: 6 }, { x: -7.5, y: 0, z: 8.5 }]
      : o.entry === 'east' && A.x < 6 && A.z < 15 ? [{ x: 18.5, y: 0, z: 7.5 }, { x: 11, y: 0, z: 6 }] : [];
    let viaI = 0;
    const pWhere = new WhereGuard(FC_COURT, o.at ?? null);
    for (let n = 0; n < maxSteps; n++) {
      const events = log.slice(seen);
      seen = log.length;
      for (const g of WARDERS) {
        const aw = (g as B).awareness() as string;
        nearWard = Math.min(nearWard, Math.hypot(g.pos.x - player.pos.x, g.pos.z - player.pos.z));
        if (aw !== 'unaware' && !wardSeen.has(g.id)) wardSeen.set(g.id, `#${g.id} ${aw} at ${sim.time.toFixed(1)} s, he at (${player.pos.x.toFixed(1)}, ${(player.pos.z + 906).toFixed(1)}), it at (${g.pos.x.toFixed(1)}, ${(g.pos.z + 906).toFixed(1)}), reds alive ${R5.filter((r) => !isDead(r)).length} whites ${W.filter((r) => !isDead(r)).length}`);
      }
      if (!player.alive()) { died = true; endAt = sim.time; break; }
      if (clearedAt < 0 && all.every(isDead)) { clearedAt = sim.time; hpAtClear = player.health.hp; joinedBefore = WARDERS.filter((g) => ((g as B).awareness() as string) === 'alert' || isDead(g)).length; }
      if (all.every(isDead) && (policy !== 'retreat' || !WARDERS.some((g) => !isDead(g) && awake(g)))) { endAt = sim.time; break; }
      if (policy === 'retreat') for (const g of WARDERS) if (((g as B).awareness() as string) === 'alert') joined.set(g.id, Math.min(joined.get(g.id) ?? Infinity, sim.time));
      if (firstAlert < 0 && R5.some(awake)) { firstAlert = sim.time; alertPos = { x: player.pos.x, z: player.pos.z }; }
      for (const r of R5) if (!isDead(r)) { const nw = W.filter((w) => !isDead(w) && awake(w)).length + R5.filter((q) => !isDead(q) && awake(q)).length; if (nw > maxAwake) maxAwake = nw; }
      if (policy === 'stand' && firstAlert >= 0 && sim.time - firstAlert >= (o.hold ?? 60)) { endAt = sim.time; break; }
      if (policy === 'stand' && o.whitesAwakeAtStart && sim.time >= 60 + 2) { endAt = sim.time; break; }
      // ARM (the `armAfter` stand-in): P1 when the second red dies, P3 when the first does — the trigger moves onto the patio
      const redsDead = R5.filter(isDead).length;
      if (redsDownAt < 0 && redsDead === R5.length) redsDownAt = sim.time;
      if (o.mode !== 'P2' && !armed && !o.whitesAwakeAtStart && redsDead >= (o.mode === 'P3' ? 1 : R5.length)) {
        armed = true;
        if (o.mode === 'P3') for (const w of W) if ((w as B).ambush) { (w as B).ambush.at = { ...PATIO_TRIGGER }; (w as B).ambush.radius = PATIO_RADIUS; }
      }
      // P2: the whites are alerted with the reds
      if (o.mode === 'P2' && !p2alerted && R5.some(awake)) {
        p2alerted = true;
        for (const w of W) if (!isDead(w)) (w as B).notice(sim.context(emptyInput(), FIXED_DT), { ...player.pos }, 'group');
      }
      for (const e of events) if (e.type === 'lockOn') lockedId = (e.p.targetId as number | null) ?? null;
      if (firstContact < 0 && events.some((e) => e.type === 'hit' && ((e.p.attackerId === player.id && R5.some((r) => r.id === e.p.targetId)) || (e.p.targetId === player.id && R5.some((r) => r.id === e.p.attackerId))))) firstContact = sim.time;
      for (const r of R5) if (!isDead(r)) redMaxZ.set(r.id, Math.max(redMaxZ.get(r.id) ?? -99, r.pos.z));
      if (springAt < 0) {
        const amb = events.find((e) => e.type === 'ambush' && e.p.groupId === 77);
        if (amb) { springAt = sim.time; springBy = armed ? 'reds' : 'hit'; }
        if (amb && !armed) {
          // (B) the blow that woke them: his hit on a waiting white in this step
          const hit = events.find((e) => e.type === 'hit' && e.p.attackerId === player.id && W.some((w) => w.id === e.p.targetId));
          const w = W.find((x) => x.id === hit?.p.targetId);
          const k = w ? W.indexOf(w) : -1;
          const post = k >= 0 ? whites[k] : null;
          const reds = R5.filter((r) => !isDead(r));
          spring = {
            t: sim.time, kind: String(hit?.p.kind ?? 'NO HIT FOUND'), thrown: !!hit?.p.thrown || hit?.p.kind === 'shuriken',
            he: { x: player.pos.x, z: player.pos.z }, white: w ? { x: w.pos.x, z: w.pos.z } : null,
            whiteOffPost: w && post ? Math.hypot(w.pos.x - post.x, w.pos.z - post.z) : NaN,
            apart: w ? Math.hypot(w.pos.x - player.pos.x, w.pos.z - player.pos.z) : NaN,
            sinceContact: firstContact >= 0 ? sim.time - firstContact : NaN, redsAlive: reds.length,
            reds: reds.map((r) => ({ x: r.pos.x, z: r.pos.z, maxZ: redMaxZ.get(r.id) ?? r.pos.z, postZ: (o.reds ?? (BUILT.on ? builtPosts().reds : PATIO_REDS))[R5.indexOf(r)]?.z ?? NaN })),
          };
        }
        if (o.mode === 'P2' && events.some((e) => e.type === 'enemyTelegraph' && W.some((w) => w.id === e.p.enemyId))) { springAt = sim.time; springBy = 'reds'; }
      }
      const foes = [...all.filter((a) => !isDead(a) && (R5.includes(a) || awake(a))), ...WARDERS.filter((a) => !isDead(a) && awake(a) && !(a as B).view().untargetable)];
      if (policy === 'retreat') {
        const hpNow = player.health.hp as number;
        if (hpNow < lastHp) { backing = 0; backings++; }
        lastHp = hpNow;
      }
      let inp: InputState;
      // the reds told where he is on the first step (as if he had been seen and then hid): do they reach him there?
      if (o.alertReds && n === 0) for (const r of R5) (r as B).notice(sim.context(emptyInput(), FIXED_DT), { ...o.at! }, 'group');
      if (o.idle !== undefined && sim.time < o.idle) { sim.step(still(), FIXED_DT); continue; }
      const walkTo = (g: Vec3, sprint = false) => alongYaw(player, Math.atan2(g.x - player.pos.x, g.z - player.pos.z), null, sprint ? ['forward', 'sprint'] : ['forward']);
      // EVERY scripted policy goes in through his entry first: a straight line from outside runs along the outside of the walls
      if (!inside && Math.hypot(R.route[0].x - player.pos.x, R.route[0].z - player.pos.z) < 1.0) inside = true;
      if (policy !== 'fighter' && !inside) {
        inp = walkTo(R.route[0]);
      } else if (policy === 'stand') {
        while (viaI < via.length && Math.hypot(via[viaI].x - player.pos.x, via[viaI].z - player.pos.z) < 0.8) viaI++;
        const tgt = viaI < via.length ? via[viaI] : o.at!;
        const d = Math.hypot(tgt.x - player.pos.x, tgt.z - player.pos.z);
        inp = d > 0.25 ? walkTo(tgt) : still();
      } else if (policy === 'assassinate' && W.some((w) => !isDead(w) && !awake(w)) && R5.some((r) => !isDead(r))) {
        // straight for the nearest waiting white, ignoring the reds; at 1.6 m the blade (an assassination when prompted)
        const tgt = W.filter((w) => !isDead(w) && !awake(w)).sort((a, b) => Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) - Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z))[0];
        const d = Math.hypot(tgt.pos.x - player.pos.x, tgt.pos.z - player.pos.z);
        inp = d > 1.4 ? walkTo(tgt.pos, d > 4) : senseOf(sim, player, [tgt], events).aim({ x: tgt.pos.x, y: tgt.pos.y + 1, z: tgt.pos.z }, [], n % 8 === 0 ? ['attack'] : []);
      } else if (policy === 'shuriken' && !threw) {
        const tgt = W[1];
        const spot = { x: 0, y: 0, z: 12 };
        const d = Math.hypot(spot.x - player.pos.x, spot.z - player.pos.z);
        if (d > 0.4) inp = walkTo(spot, true);
        else {
          inp = senseOf(sim, player, [tgt], events).aim({ x: tgt.pos.x, y: tgt.pos.y + 1, z: tgt.pos.z }, [], ['throw']);
          threw = true;
        }
      } else if (policy === 'retreat' && backing >= 0) {
        // (north of the east screen, then to the entry; already east of the screen: straight there)
        if (backing === 0 && player.pos.x > 16.8) backing = 1;
        const g = BACK[backing];
        if (Math.hypot(g.x - player.pos.x, g.z - player.pos.z) < 0.8) backing = backing === 1 ? -1 : 1;
        inp = backing >= 0 ? walkTo(BACK[backing], true) : bot(sense(sim, player, foes, events));
      } else if (policy === 'pull' && !pulled && R5.some((r) => !isDead(r))) {
        // back off the patio to the garden (0, 3) once the reds are alerted; fight them there
        const g = { x: 0, y: 0, z: 3 };
        if (!R5.some(awake)) inp = walkTo({ x: 0, y: 0, z: 13 });
        else if (Math.hypot(g.x - player.pos.x, g.z - player.pos.z) > 1.0) inp = walkTo(g, true);
        else { pulled = true; inp = bot(sense(sim, player, R5.filter((r) => !isDead(r)), events)); }
      } else if (foes.some((a) => awake(a) || Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < 8)) inp = bot(sense(sim, player, foes, events));
      else {
        while (wp < route.length - 1 && Math.hypot(route[wp].x - player.pos.x, route[wp].z - player.pos.z) < 1.2) wp++;
        inp = walkTo(route[wp]);
      }
      // V4 (a diagnostic): while a red lives he never throws toward the doors — camera within ±75° of north (+z) or a
      // white locked — the press is dropped
      if (o.noThrowNorth && R5.some((r) => !isDead(r)) && (inp.pressed as Record<string, boolean> | undefined)?.throw) {
        const yaw = Math.atan2(Math.sin(inp.cameraYaw), Math.cos(inp.cameraYaw));
        if (Math.abs(yaw) < (75 * Math.PI) / 180 || W.some((w) => w.id === lockedId)) {
          inp = { ...inp, pressed: { ...(inp.pressed as Record<string, boolean>), throw: false } } as InputState;
          throwsDropped++;
        }
      }
      let applied = inp;
      if (policy === 'stand') sim.step(inp, FIXED_DT);
      else {
        queued.push(inp);
        applied = queued.length > reactFrames ? queued.shift()! : IDLE;
        if (eye) applied = eye.see(applied === IDLE ? null : applied);
        sim.step(applied, FIXED_DT);
        barred?.step();
      }
      if (o.trace === 'outside' && n % 10 === 0 && !inCourt(FC_COURT, player.pos, 0.6)) {
        const near = all.filter((a) => !isDead(a)).map((a) => `${a.id}@(${a.pos.x.toFixed(1)},${(a.pos.z + 906).toFixed(1)})`).join(' ');
        const hurt = log.filter((e) => e.type === 'hit' && e.p.targetId === player.id && e.time > sim.time - 0.5).map((e) => `hit by ${e.p.attackerId} ${e.p.kind}`).join(', ');
        console.log(`PO ${sim.time.toFixed(2)} he OUTSIDE at (${player.pos.x.toFixed(2)}, ${player.pos.y.toFixed(2)}, ${(player.pos.z + 906).toFixed(2)}) ${player.motor?.mode} | ${hurt} | alive ${near}`);
      }
      if ((o.trace === 'timeout' || (o.trace === 'timeoutfine' && sim.time > 96 && sim.time < 112)) && n % 30 === 0) {
        // every 0.5 s: him (pos, mode, anim, what the bot pressed / held), each red and each white
        const pv = player.view?.() as B;
        const pr = Object.entries((applied.pressed ?? {}) as Record<string, boolean>).filter(([, v]) => v).map(([k]) => k).join('+');
        const dn = Object.entries((applied.down ?? {}) as Record<string, boolean>).filter(([, v]) => v).map(([k]) => k).join('+');
        const chest = { x: player.pos.x, y: player.pos.y + 1.2, z: player.pos.z };
        const red = R5.map((r) => {
          const d = (r as B).debug?.() as B;
          const los = (sim.physics as B).lineOfSight({ x: r.pos.x, y: r.pos.y + 1.6, z: r.pos.z }, chest);
          return `${r.id}:${isDead(r) ? 'DEAD' : `${(r as B).awareness()}/${d?.role}/${d?.action} @(${r.pos.x.toFixed(1)},${r.pos.z.toFixed(1)}) ${Math.hypot(r.pos.x - player.pos.x, r.pos.z - player.pos.z).toFixed(1)}m ${los ? 'LOS' : 'noLOS'} seen ${d?.seen ? 1 : 0}`}`;
        }).join(' ');
        const wh = W.map((w) => {
          if (isDead(w)) return `${w.id}:DEAD`;
          const d = (w as B).debug?.() as B;
          const los = (sim.physics as B).lineOfSight({ x: w.pos.x, y: w.pos.y + 1.6, z: w.pos.z }, chest);
          const v = (w as B).view?.() as B;
          return `${w.id}:${(w as B).awareness()}/${d?.seq}/${d?.role ?? '-'} @(${w.pos.x.toFixed(1)},${w.pos.y.toFixed(1)},${w.pos.z.toFixed(1)}) ${Math.hypot(w.pos.x - player.pos.x, w.pos.z - player.pos.z).toFixed(1)}m ${los ? 'LOS' : 'noLOS'}${v?.untargetable ? ' UNTARGETABLE' : ''}${v?.presence !== undefined ? ` pres ${(+v.presence).toFixed(2)}` : ''}`;
        }).join(' ');
        trace.push(`${sim.time.toFixed(1)} he (${player.pos.x.toFixed(1)},${player.pos.z.toFixed(1)}) ${player.motor?.mode}/${pv?.anim} hp ${player.hp?.()} in[${pr}|${dn}] | ${red} | W ${wh}`);
      }
      if (o.trace === 'members' && n % 30 === 0 && sim.time < 20) {
        const chest = { x: player.pos.x, y: player.pos.y + 1.2, z: player.pos.z };
        console.log(`PM ${sim.time.toFixed(1)} he (${player.pos.x.toFixed(1)},${player.pos.z.toFixed(1)}) hp ${player.hp?.()} | ` + W.map((w) => {
          const d = (w as B).debug?.() as B;
          const los = (sim.physics as B).lineOfSight({ x: w.pos.x, y: w.pos.y + 1.6, z: w.pos.z }, chest);
          return `${w.id}:${isDead(w) ? 'DEAD' : `${(w as B).awareness()}/${d?.role}/${d?.seq} cd ${Number(d?.cooldown ?? 0).toFixed(1)} tries ${d?.tries} fb ${d?.fallback ? 1 : 0} hold ${d?.holdsStrike ? 1 : 0} @(${w.pos.x.toFixed(1)},${w.pos.z.toFixed(1)}) ${Math.hypot(w.pos.x - player.pos.x, w.pos.z - player.pos.z).toFixed(1)}m ${los ? 'LOS' : 'noLOS'} lk ${d?.lastKnown ? `(${d.lastKnown.x.toFixed(0)},${d.lastKnown.z.toFixed(0)})` : '-'}`}`;
        }).join(' | '));
      }
      if (o.trace === 'search')
        for (const w of W) {
          const sr = (w as B).debug?.().search;
          if (sr && sr !== lastSearch.get(w.id) && (springAt >= 0 || o.whitesAwakeAtStart) && !firstCutAt) {
            lastSearch.set(w.id, sr);
            const rej: Record<string, number> = {};
            for (const c of sr.candidates) if (!c.ok) rej[c.reason] = (rej[c.reason] ?? 0) + 1;
            searches.push(`${sim.time.toFixed(2)} #${w.id} ${sr.chosen ? `OK → (${sr.chosen.pos.x.toFixed(1)},${sr.chosen.pos.z.toFixed(1)})` : 'FAILED'} of ${sr.candidates.length} [${Object.entries(rej).map(([k, v]) => `${k} ${v}`).join(', ')}]`);
          }
        }
      if (!firstCutAt && log.some((e) => e.type === 'hit' && e.p.targetId === player.id && (e.p.damage as number) > 0)) firstCutAt = sim.time;
      pWhere.step(player.pos);
    }
    if (endAt < 0) endAt = sim.time;
    // THE WHERE GUARD: a stander must end on his spot (alive) or have stood within 0.6 m of it (dead); a stander stays in the court
    // (a walk whose measure is WHERE he is first seen — a place he stood — needs no end check; every stander keeps it)
    if (policy === 'stand' && !o.walkOnly) pWhere.assertAt(`patio stander (seed ${o.seed})`, player.pos, 0.6, player.alive() ? 'end' : 'reached');
    if (policy === 'stand') pWhere.assertInside(`patio stander (seed ${o.seed})`);
    if (o.trace === 'hits') {
      // every hit on him: when, by whom (red / white, its position), its kind and damage; and the fight's other events
      const who = (id: number) => (R5.some((r) => r.id === id) ? 'red' : W.some((w) => w.id === id) ? 'white' : `#${id}`);
      for (const e of log) if (e.type === 'hit' && e.p.targetId === player.id) console.log(`PH seed ${o.seed} ${e.time.toFixed(2)} s ${who(e.p.attackerId as number)} ${e.p.attackerId} ${e.p.kind} dmg ${e.p.damage}`);
      for (const e of log) if (e.type === 'hit' && e.p.attackerId === player.id && e.p.killed) console.log(`PH seed ${o.seed} ${e.time.toFixed(2)} s he KILLS ${who(e.p.targetId as number)} ${e.p.targetId}`);
      console.log(`PH seed ${o.seed} end ${sim.time.toFixed(2)} died ${died} hp ${player.hp?.()}`);
    }
    if (o.trace === 'timeoutfine') {
      for (const line of trace) console.log('PF   ' + line);
      console.log(`PF seed ${o.seed} events 96…112 s: ${log.filter((e) => e.time > 96 && e.time < 112 && ['awareness', 'teleport', 'enemyTelegraph', 'teleportCancelled', 'hit'].includes(e.type as string)).map((e) => `${e.time.toFixed(2)} ${e.type} ${e.p.level ?? e.p.phase ?? e.p.kind ?? ''}`).join('; ')}`);
    }
    if (o.trace === 'timeout' && !died && !all.every(isDead)) {
      const lastDmg = log.filter((e) => e.type === 'hit' && (e.p.damage as number) > 0).at(-1);
      const from = lastDmg ? lastDmg.time : 0;
      console.log(`PT seed ${o.seed} TIMED OUT; last damage at ${from.toFixed(2)} (${lastDmg ? `${lastDmg.p.attackerId} → ${lastDmg.p.targetId}` : '-'})`);
      for (const line of trace.filter((l) => Number(l.split(' ')[0]) >= from - 0.6).filter((_, i, arr) => i < 12 || i % 20 === 0 || i === arr.length - 1)) console.log('PT   ' + line);
    }
    if (o.trace === 'search') console.log(`PS ${o.at ? `(${o.at.x}, ${o.at.z})` : ''} seed ${o.seed} first cut ${firstCutAt ? (firstCutAt - (springAt >= 0 ? springAt : 0)).toFixed(1) : '-'} s after the spring | ${searches.join(' || ')}`);
    const ids = new Set(all.map((a) => a.id));
    const wIds = new Set(W.map((a) => a.id));
    const hits = log.filter((e) => e.type === 'hit' && e.p.targetId === player.id && ids.has(e.p.attackerId as number) && (e.p.damage as number) > 0);
    const dmg = log.filter((e) => e.type === 'playerDamaged');
    const lost = Math.min(hp0, dmg.reduce((a, e) => a + (e.p.amount as number), 0));
    const lostBefore = Math.min(hp0, dmg.filter((e) => springAt < 0 || e.time < springAt).reduce((a, e) => a + (e.p.amount as number), 0));
    const tells = log.filter((e) => e.type === 'enemyTelegraph' && ids.has(e.p.enemyId as number));
    const iv = tells.map((t) => {
      let b = t.time + (t.p.duration as number);
      const id = t.p.enemyId;
      const cut = log.find((e) => e.time > t.time && e.time < b && ((e.type === 'teleportCancelled' && e.p.actorId === id) || (e.type === 'hit' && e.p.targetId === id && e.p.killed === true)));
      if (cut) b = cut.time;
      return { a: t.time, b, id };
    });
    let maxAtOnce = 0;
    for (const q of iv) maxAtOnce = Math.max(maxAtOnce, new Set(iv.filter((r) => r.a <= q.a + 1e-9 && r.b > q.a + 1e-9).map((r) => r.id)).size);
    const deathOf = (a: Actor) => log.find((e) => e.type === 'hit' && e.p.targetId === a.id && e.p.killed === true)?.time ?? Infinity;
    const redsAllDown = Math.max(...R5.map(deathOf));
    const t0 = firstAlert >= 0 ? firstAlert : 0;
    const allDead = Math.min(endAt, Math.max(...all.map(deathOf)));
    let best = 0;
    let from = t0;
    for (const e of dmg.filter((d) => d.time >= t0 && d.time <= allDead)) { best = Math.max(best, e.time - from); from = e.time; }
    best = Math.max(best, allDead - from);
    const fh = hits[0];
    const firstLander = !fh ? 'none' : wIds.has(fh.p.attackerId as number) ? 'white' : fh.p.kind === 'enemyShuriken' ? 'red throw' : 'red blade';
    return {
      died,
      won: !died && all.every(isDead),
      timedOut: !died && !all.every(isDead),
      lost: died ? hp0 : lost,
      lostBefore: died && springAt < 0 ? hp0 : lostBefore,
      secs: endAt - t0,
      maxAtOnce,
      whiteCuts: hits.filter((e) => wIds.has(e.p.attackerId as number)).length,
      redCuts: hits.filter((e) => !wIds.has(e.p.attackerId as number) && e.p.kind !== 'enemyShuriken').length,
      redThrows: hits.filter((e) => !wIds.has(e.p.attackerId as number) && e.p.kind === 'enemyShuriken').length,
      whitesDownBeforeReds: W.filter((w) => deathOf(w) < redsAllDown).length,
      assassinations: log.filter((e) => e.type === 'assassinate' && e.p.attackerId === player.id).length,
      springBy,
      shurikenHitWhite: log.some((e) => e.type === 'hit' && e.p.attackerId === player.id && wIds.has(e.p.targetId as number) && e.p.kind === 'shuriken'),
      unhurtMax: best,
      firstLander,
      redsAlerted: firstAlert >= 0,
      alertAt: firstAlert,
      spring,
      wardSeen: [...wardSeen.values()],
      joined: [...joined.entries()].map(([id, t]) => ({ id, t })),
      joinedBefore, backings, clearedAt, lostAtClear: clearedAt >= 0 ? o.hp - hpAtClear : NaN,
      nearWard,
      endZ: player.pos.z,
      throwsDropped,
      alertPos,
      maxAwake,
      strikes: shared?.strikes ?? [],
      eyeFar: eye?.farthest ?? 0,
      arrivals: log.filter((e) => (e.type as string) === 'teleport' && e.p.phase === 'appear' && W.some((w) => w.id === e.p.actorId)).map((e) => ({ ...(e.p.to as Vec3) })),
      roseAt: (log.find((e) => (e.type as string) === 'ambush' && e.p.groupId === 77)?.time ?? -1),
      redsDownAt,
      standErr: o.at ? Math.hypot(player.pos.x - o.at.x, player.pos.z - o.at.z) : 0,
      outsideS: pWhere.outsideS,
      entered: pWhere.entered,
      beforeS: pWhere.beforeS,
      whitesSprung: springAt >= 0,
    };
  } finally {
    PA.ambushLeash = keep.a;
    PA.leash = keep.l;
    FC_SLIDE.on = false;
  }
}

// ------------------------------------------------------------------------------------------------ THE TREES' probes
/** (3) a red blade chasing him round a trunk: he circles the stem (radius 1.3 m) for 20 s; its attacks and its stalls. */
export function trunkChase(seed: number, at: [number, number], radius = 1.3): { tells: number; maxGap: number; hits: number; stallS: number; lostSight: number } {
  const L = forecourtLevel(true);
  L.spawns.enemies = [{ id: 960, kind: 'ninja', class: 'blade', pos: { x: at[0], y: 0, z: at[1] - 4 }, yaw: 0, groupId: 61 }];
  L.spawns.player = { x: at[0], y: 0, z: at[1] + radius };
  const sim = new Sim(L);
  const player = components.createPlayer(sim, L) as unknown as Actor & B;
  components.spawnEnemies(sim, L);
  const red = sim.actors.find((a) => a.id === 960)!;
  const h = player.health as { hp: number; max: number };
  h.max = h.hp = 99;
  for (let k = 0; k < 10; k++) sim.step(emptyInput(), FIXED_DT);
  (red as B).notice(sim.context(emptyInput(), FIXED_DT), { ...player.pos }, 'group');
  const log: BenchEvent[] = [];
  sim.events.onAny((type, p) => log.push({ type: type as never, p: p as Record<string, unknown>, time: sim.time }));
  const t0 = sim.time;
  let ang = Math.PI / 2;
  let stall = 0;
  let stallS = 0;
  let lost = 0;
  let prev = { ...red.pos };
  const dir = seed % 2 ? 1 : -1;
  for (let n = 0; n < Math.round(20 / FIXED_DT); n++) {
    // keep on the circle: aim at the point a little ahead round the stem
    ang += dir * 0.06;
    const g = { x: at[0] + Math.cos(ang) * radius, z: at[1] + Math.sin(ang) * radius };
    const yaw = Math.atan2(g.x - player.pos.x, g.z - player.pos.z);
    sim.step(alongYaw(player, yaw, null, ['forward']), FIXED_DT);
    const sp = Math.hypot(red.pos.x - prev.x, red.pos.z - prev.z) / FIXED_DT;
    prev = { ...red.pos };
    const d = Math.hypot(red.pos.x - player.pos.x, red.pos.z - player.pos.z);
    stall = sp < 0.2 && d > 2.0 ? stall + FIXED_DT : 0;
    if (stall >= 1 - 1e-9) stallS += FIXED_DT;
    if ((red as B).awareness() !== 'alert') lost += FIXED_DT;
  }
  const tells = log.filter((e) => e.type === 'enemyTelegraph' && e.p.enemyId === 960).map((e) => e.time);
  let maxGap = 0;
  let from = t0;
  for (const t of tells) { maxGap = Math.max(maxGap, t - from); from = t; }
  maxGap = Math.max(maxGap, sim.time - from);
  return { tells: tells.length, maxGap, hits: log.filter((e) => e.type === 'hit' && e.p.attackerId === 960 && e.p.targetId === player.id && (e.p.damage as number) > 0).length, stallS, lostSight: lost };
}
/** (4) the real Player at a trunk: stand on it, grab it, spring off it (the pier's six ways, from the floor). */
export function trunkTry(how: 'jump' | 'doubleJump' | 'runUp' | 'runUpDouble' | 'runUpKick' | 'phase', k: number, at: [number, number]): { got: boolean; maxY: number; hung: boolean; wallRan: boolean; kicked: boolean; wallElsewhere: boolean } {
  const level = forecourtLevel(true);
  const r = new Rng(7001 + k * 31 + how.length * 101);
  const off = r.range(-0.2, 0.2);
  const d = r.range(1.0, 5.0);
  level.spawns.player = { x: at[0] + off, y: 0, z: at[1] - 0.28 - d };
  const sim = new Sim(level);
  const player = components.createPlayer(sim, level) as unknown as Actor & B;
  for (let q = 0; q < 10; q++) sim.step(emptyInput(), FIXED_DT);
  if (how === 'phase') player.grantAbility?.('phase');
  const jf = 2 + Math.floor(r.next() * 8);
  const j2 = jf + 8 + Math.floor(r.next() * 25);
  let got = false, hung = false, wallRan = false, kicked = false, maxY = 0, prev = '';
  let wallElsewhere = false;
  let maxYNear = 0;
  const modes = new Set<string>();
  for (let f = 0; f < 240; f++) {
    const m = player.motor?.mode as string;
    const down: string[] = ['forward'];
    const pressed: string[] = [];
    if (how !== 'jump' && how !== 'doubleJump') down.push('sprint');
    if (f >= jf) down.push('jump');
    if (f === jf) pressed.push('jump');
    if ((how === 'doubleJump' || how === 'runUpDouble' || how === 'runUpKick') && f === j2) pressed.push('jump');
    if (how === 'phase' && f === j2) pressed.push('ability3');
    if (m === 'ledgeHang' && prev !== 'ledgeHang') pressed.push('jump');
    const yaw = how === 'runUpKick' && f > j2 && f < j2 + 10 ? Math.PI : 0;
    sim.step(alongYaw(player, yaw, null, down as never[], pressed as never[]), FIXED_DT);
    const m2 = player.motor?.mode as string;
    if (m2 === 'ledgeHang' || m2 === 'climb') hung = true;
    // (the where guard: only within ~1 m of the stem counts — a sprint past it reaches the hall's face 15 m behind)
    const nearStem = Math.hypot(player.pos.x - at[0], player.pos.z - at[1]) <= 0.28 + 1.0;
    if (m2 === 'wallRun' && nearStem) wallRan = true;
    if (m2 === 'wallRun' && !nearStem) wallElsewhere = true;
    if (nearStem) maxYNear = Math.max(maxYNear, player.pos.y);
    if (m2 !== prev) modes.add(`${m2}@${player.pos.y.toFixed(2)}`);
    if (prev === 'wallRun' && m2 === 'air' && nearStem) kicked = true;
    prev = m2;
    maxY = Math.max(maxY, player.pos.y);
    if (player.pos.y > 1.2 && m2 === 'ground' && Math.abs(player.pos.x - at[0]) < 0.4 && Math.abs(player.pos.z - at[1]) < 0.4) got = true;
  }
  if (ENV.LW_MODES && k < 2) console.log(`TM ${how} k ${k} modes ${[...modes].join(' → ')}`);
  void maxY;
  return { got, maxY: maxYNear, hung, wallRan, kicked, wallElsewhere };
}

// ------------------------------------------------------------------------------------------------ (8) THE PIERS
/** One scripted try at the east pier (x 3.0–4.2, z' 10–11.5, 6 m): does the real Player get his feet onto its top? */
export interface PierTry { got: boolean; maxY: number; hung: boolean }
export function pierTry(how: 'jump' | 'doubleJump' | 'runUp' | 'runUpDouble' | 'runUpKick' | 'phase', from: 'floor' | 'block', k: number): PierTry {
  // the 1.0 m piece beside it: a 1.2 × 1.5 block against the pier's south face (x 3.0–4.2, z' 8.5–10)
  const extra: [number, number, number, number, number][] = from === 'block' ? [[3.0, 8.5, 4.2, 10, 1.0]] : [];
  const level = forecourtLevel(true, 0.5, extra);
  const r = new Rng(9001 + k * 31 + (from === 'block' ? 7 : 0) + how.length * 101);
  // he faces the pier's south face (+z) from a run-up of d m (floor) or stands on the block (block), offset in x
  const off = r.range(-0.45, 0.45);
  const d = from === 'floor' ? r.range(1.0, 5.0) : r.range(0.2, 1.2);
  const startZ = from === 'floor' ? 10 - d : 8.5 + 1.5 - d;
  const start = { x: 3.6 + off, y: from === 'floor' ? 0 : 1.0, z: Math.max(from === 'floor' ? 3 : 8.6, startZ) };
  level.spawns.player = start;
  const sim = new Sim(level);
  const player = components.createPlayer(sim, level) as unknown as Actor & B;
  for (let q = 0; q < 10; q++) sim.step(emptyInput(), FIXED_DT);
  if (how === 'phase') player.grantAbility?.('phase');
  const jf = 2 + Math.floor(r.next() * 8); // the first jump's frame
  const j2 = jf + 8 + Math.floor(r.next() * 25); // the second press (double jump / kick / Phase)
  let got = false;
  let hung = false;
  let maxY = player.pos.y;
  let prev = '';
  for (let f = 0; f < 240 && !got; f++) {
    const m = player.motor?.mode as string;
    const down: string[] = ['forward'];
    const pressed: string[] = [];
    if (how !== 'jump' && how !== 'doubleJump') down.push('sprint');
    if (f >= jf) down.push('jump');
    if (f === jf) pressed.push('jump');
    if ((how === 'doubleJump' || how === 'runUpDouble' || how === 'runUpKick') && f === j2) pressed.push('jump');
    if (how === 'phase' && f === j2) pressed.push('ability3');
    // (the where guard: a hang or a height counts only within 1 m of the pier — the hall's face is 18 m behind it)
    const nearPier = player.pos.x > 1.9 && player.pos.x < 5.3 && player.pos.z > 7.4 && player.pos.z < 12.6;
    if (m === 'ledgeHang' && prev !== 'ledgeHang') { pressed.push('jump'); if (nearPier) hung = true; }
    // a kick: away from the face (back), then forward again for the double jump
    const yaw = how === 'runUpKick' && f > j2 && f < j2 + 10 ? Math.PI : 0;
    sim.step(alongYaw(player, yaw, null, down as never[], pressed as never[]), FIXED_DT);
    prev = m;
    if (nearPier) maxY = Math.max(maxY, player.pos.y);
    if (player.pos.y >= 5.9 && player.pos.x > 2.9 && player.pos.x < 4.3 && player.pos.z > 9.9 && player.pos.z < 11.6 && player.motor?.mode === 'ground') got = true; // (feet ON the top, standing: a hang does not count)
  }
  return { got, maxY, hung };
}

describe('THE LAST WATCH (K8 fixture)', () => {
  it('smoke: the court builds, three assassins spring and the fighter fights one seed to its end', { timeout: 600_000 }, () => {
    const r = courtRun(3, 7, 7, 1, 'fighter', false);
    console.log(rowLine('smoke N 3, 7 / 7, seed 1', [r]));
    expect(r.sprung).toBe(true);
    expect(r.won || r.died || r.timedOut).toBe(true);
  });

  const rows = new Set((ENV.LW_ROWS ?? '1,2,3,4,5').split(','));
  const SEEDS = Number(ENV.LW_SEEDS ?? 20);
  const runs = (f: (seed: number) => RunOut) => Array.from({ length: SEEDS }, (_, i) => f(i + 1));

  it.runIf(ENV.MEASURE === '1')('THE ROWS', { timeout: 12 * 3_600_000 }, () => {
    if (rows.has('1') || rows.has('2'))
      for (const n of [3, 4, 5]) {
        if (n === 3 && !rows.has('1')) continue;
        if (n > 3 && !rows.has('2')) continue;
        for (const hp of [7, 4, 2]) console.log(rowLine(`(${n === 3 ? 1 : 2}) N ${n}, fighter, 7 max / ${hp}`, runs((s) => courtRun(n, 7, hp, s, 'fighter', false))));
      }
    if (rows.has('1b')) for (const n of [3, 4, 5]) for (const hp of [7, 4, 2]) console.log(rowLine(`(1b) N ${n}, fighter, FAR-HALF posts, 7 max / ${hp}`, runs((s) => courtRun(n, 7, hp, s, 'fighter', false, true))));
    if (rows.has('3')) {
      const st = runs((s) => courtRun(3, 7, 7, s, 'sprintStraight', false));
      console.log(rowLine('(3) N 3, sprinter gap → door, straight', st) + ` | sprung ${st.filter((r) => r.sprung).length} reached the door ${st.filter((r) => r.reachedDoor).length}`);
      const sc = runs((s) => courtRun(3, 7, 7, s, 'sprintCentre', false));
      console.log(rowLine('(3) N 3, sprinter gap → centre → door', sc) + ` | sprung ${sc.filter((r) => r.sprung).length} reached the door ${sc.filter((r) => r.reachedDoor).length}`);
    }
    if (rows.has('4')) {
      for (const hp of [7, 4, 2]) console.log(rowLine(`(4) N 3, fighter, DRESSING, 7 max / ${hp}`, runs((s) => courtRun(3, 7, hp, s, 'fighter', true))));
      console.log(rowLine('(4) N 3, stands on a block (40 s), DRESSING, 7 / 7', runs((s) => courtRun(3, 7, 7, s, 'standOnBlock', true))));
    }
    if (rows.has('5')) {
      // THE ROAD CONTROL: journey seed 1, the forest's F1 group (groupId 260) as authored; the player 15 m before its
      // trigger on the forest road, walking it
      const out: RunOut[] = [];
      for (let s = 1; s <= SEEDS; s++) {
        const L = (A.buildJourney as (seed: number) => Level)(1);
        const g = L.spawns.enemies.filter((e) => e.groupId === 260);
        const at = g[0].ambush!.at;
        const path = ['snow-road', 'snow-road-narrows-1', 'snow-road-2'].flatMap((id) => (L.paths ?? []).find((p) => p.id === id)!.points); // (the road through F1's trigger)
        let k = 0;
        let bd = Infinity;
        path.forEach((q, i) => {
          const d = Math.hypot(q.x - at.x, q.z - at.z);
          if (d < bd) { bd = d; k = i; }
        });
        let j = k;
        while (j > 0 && Math.hypot(path[j].x - at.x, path[j].z - at.z) < 15) j--;
        const start = { ...path[j], y: path[j].y + 0.05 };
        out.push(runOne({ level: L, start, route: [...path.slice(j + 1, k + 1).map((q) => ({ ...q })), { ...at }], maxHp: 7, hp: 7, seed: s, policy: 'fighter', group: (sim) => sim.actors.filter((a) => (a as B).groupId === 260), only: (a) => (a as B).groupId === 260 }));
      }
      console.log(rowLine('(5) ROAD: journey seed 1, F1 (group 260), fighter 7 / 7', out));
    }
  });
});

describe('THE LAST WATCH (the forecourt layout)', () => {
  const rows = new Set((ENV.LW_ROWS ?? '').split(','));
  const SEEDS = Number(ENV.LW_SEEDS ?? 20);
  const runs = (f: (seed: number) => RunOut) => Array.from({ length: SEEDS }, (_, i) => f(i + 1));
  const both = (name: string, f: (e: Entry) => (seed: number) => RunOut, tail: (rs: RunOut[]) => string = () => '') => {
    for (const e of ['west', 'east'] as Entry[]) {
      const rs = runs(f(e));
      console.log(rowLine(`${name}, ${e}`, rs) + tail(rs));
    }
  };
  it('smoke: the forecourt builds and springs (one seed, west)', { timeout: 600_000 }, () => {
    const r = fcRun(3, 7, 7, 1, 'fighter', 'west', true);
    console.log(rowLine('FC smoke N 3, 7 / 7, seed 1, west', [r]));
    expect(r.sprung).toBe(true);
  });
  it.runIf(ENV.MEASURE === '1')('THE FORECOURT ROWS', { timeout: 12 * 3_600_000 }, () => {
    if (rows.has('f1') || rows.has('f2'))
      for (const n of [3, 4, 5]) {
        if (n === 3 && !rows.has('f1')) continue;
        if (n > 3 && !rows.has('f2')) continue;
        for (const hp of [7, 4, 2]) both(`FC (${n === 3 ? 1 : 2}) N ${n}, fighter, pieces, 7 / ${hp}`, (e) => (s) => fcRun(n, 7, hp, s, 'fighter', e, true));
      }
    if (rows.has('f3')) both('FC (3) N 3, sprinter → his doors', (e) => (s) => fcRun(3, 7, 7, s, 'sprintCentre', e, true), (rs) => ` | sprung ${rs.filter((r) => r.sprung).length} reached the doors ${rs.filter((r) => r.reachedDoor).length}`);
    if (rows.has('f4')) {
      for (const hp of [7, 4, 2]) both(`FC (4) N 3, fighter, BARE (no pieces), 7 / ${hp}`, (e) => (s) => fcRun(3, 7, hp, s, 'fighter', e, false));
      both('FC (4) N 3, stands on the nearest ≤ 1 m piece (40 s), 7 / 7', (e) => (s) => fcRun(3, 7, 7, s, 'standOnBlock', e, true));
    }
    if (rows.has('f7'))
      for (const t of [0.5, 1.0, 2.0]) {
        // the west wall (22 m from the trigger) and the south wall (11 m from it), from inside the court
        const W = { at: { x: -20.6, y: 0, z: 10 }, yaw: -Math.PI / 2, top: FC.wall, hold: 60 };
        const S = { at: { x: -4, y: 0, z: 1.4 }, yaw: Math.PI, top: FC.wall, hold: 60 };
        for (const [nm, wall] of [['west wall', W], ['south wall', S]] as const) {
          const rs = runs((s) => fcRun(3, 7, 7, s, 'wall', 'west', true, wall, t));
          console.log(rowLine(`FC (7) N 3, climbs the ${nm} (${t} m thick) and stays 60 s`, rs) + ` | on top ${rs.filter((r) => (r.toTop ?? -1) >= 0).length}/${rs.length} (to the top median ${f1(med(rs.filter((r) => (r.toTop ?? -1) >= 0).map((r) => r.toTop!)))} s) secs on top median ${f1(med(rs.map((r) => r.onTopSecs ?? 0)))} | cuts on the top ${rs.reduce((a, r) => a + (r.cutsOnTop ?? 0), 0)} tells while he stood there ${rs.reduce((a, r) => a + (r.tellsWhileOnTop ?? 0), 0)} arrivals ≥ 2.5 m up ${rs.reduce((a, r) => a + (r.arrivalsHigh ?? 0), 0)}`);
        }
      }
    if (rows.has('f8'))
      for (const from of ['floor', 'block'] as const)
        for (const how of ['jump', 'doubleJump', 'runUp', 'runUpDouble', 'runUpKick', 'phase'] as const) {
          const t = Array.from({ length: 20 }, (_, k) => pierTry(how, from, k));
          console.log(`FC (8) PIER from the ${from}, ${how}: on its top ${t.filter((q) => q.got).length}/20 | highest feet median ${f2(med(t.map((q) => q.maxY)))} max ${f2(Math.max(...t.map((q) => q.maxY)))} m | hung on its edge ${t.filter((q) => q.hung).length}`);
        }
    if (rows.has('g1')) {
      // FOLLOW-UP 1: layout variants (pieces on), N 3, both entries, 7 / 7 and 7 / 2
      const V: [string, typeof FC_OVR][] = [
        ['draft', {}],
        ['A trigger radius 5', { radius: 5 }],
        ['B trigger at (0, 13)', { trigger: { x: 0, y: 0, z: 13 } }],
        ['C hide 3 → (6, 1.5)', { hides: [FC_HIDES[0], FC_HIDES[1], { x: 6, y: 0, z: 1.5 }] }],
        ['D hide 3 → (-2, 18)', { hides: [FC_HIDES[0], FC_HIDES[1], { x: -2, y: 0, z: 18 }] }],
        ['E hide 1 → (-12.5, 18.5)', { hides: [{ x: -12.5, y: 0, z: 18.5 }, FC_HIDES[1], FC_HIDES[2]] }],
      ];
      for (const [nm, ov] of V) {
        for (const k of Object.keys(FC_OVR)) delete (FC_OVR as B)[k];
        Object.assign(FC_OVR, ov);
        for (const hp of [7, 2]) both(`FC g1 [${nm}] N 3, fighter, pieces, 7 / ${hp}`, (e) => (s) => fcRun(3, 7, hp, s, 'fighter', e, true));
      }
      for (const k of Object.keys(FC_OVR)) delete (FC_OVR as B)[k];
    }
    if (rows.has('g2')) {
      // FOLLOW-UP 2: the wall tops, the piers, the bell's dome and the screens as slide-off solids; he tries for 60 s after
      // the spring (an idle stander once up); the slot between the west screen and the west wall; the corner behind it
      FC_SLIDE.on = true;
      const T = (nm: string, wall: NonNullable<RunOpts['wall']>, entry: Entry = 'west') => {
        const rs = runs((s) => fcRun(3, 7, 7, s, 'wall', entry, true, { ...wall, hold: 60, fromSpring: true }));
        console.log(rowLine(`FC g2 SLIDE-OFF: ${nm}`, rs) + ` | stood on the top ${rs.filter((r) => (r.toTop ?? -1) >= 0).length}/${rs.length} (s on it median ${f1(med(rs.map((r) => r.onTopSecs ?? 0)))}) highest feet median ${f2(med(rs.map((r) => r.maxY ?? 0)))} | LONGEST UNHURT while a member lives median ${f1(med(rs.map((r) => r.unhurtMax ?? -1)))} max ${f1(Math.max(...rs.map((r) => r.unhurtMax ?? -1)))} s; runs with > 6 s ${rs.filter((r) => (r.unhurtMax ?? 0) > 6).length}`);
      };
      T('jumps at the west wall', { at: { x: -20.6, y: 0, z: 10 }, yaw: -Math.PI / 2, top: FC.wall, hold: 60 });
      T('jumps at the south wall', { at: { x: -4, y: 0, z: 1.4 }, yaw: Math.PI, top: FC.wall, hold: 60 });
      T('jumps at the east wall', { at: { x: 20.6, y: 0, z: 10 }, yaw: Math.PI / 2, top: FC.wall, hold: 60 }, 'east');
      T('jumps at the east pier', { at: { x: 3.6, y: 0, z: 8.2 }, yaw: 0, top: 6, hold: 60 });
      T('jumps at the bell (1.8 m dome)', { at: { x: -12, y: 0, z: 10.4 }, yaw: 0, top: 1.8, hold: 60 });
      T('jumps at the west screen (2.4 m)', { at: { x: -16, y: 0, z: 6.4 }, yaw: 0, top: 2.4, hold: 60 });
      T('jumps at the east screen (2.4 m)', { at: { x: 14.4, y: 0, z: 13 }, yaw: Math.PI / 2, top: 2.4, hold: 60 }, 'east');
      for (const g of [3, 1.5, 1.0, 0.8]) {
        FC_SLIDE.westGap = g;
        T(`stands in the ${g} m slot between the west screen and the west wall`, { at: { x: -22 + g / 2, y: 0, z: 8 }, yaw: 0, top: 99, hold: 60, stand: true });
        T(`stands in the corner behind the west screen (${g} m slot)`, { at: { x: -22 + g + 0.6, y: 0, z: 8.75 }, yaw: 0, top: 99, hold: 60, stand: true });
      }
      delete FC_SLIDE.westGap;
      FC_SLIDE.on = false;
    }
    if (rows.has('g5')) {
      // where an IDLE stander goes unhurt: slots inside the leash (behind a 2.4 m screen 0.8 / 1.0 / 1.5 m off the south
      // wall, 10.5 m from the trigger), and points across the court (the leash: 18 m from the trigger (0, 11))
      FC_SLIDE.on = true;
      const S = (nm: string, at: Vec3) => {
        const rs = Array.from({ length: Number(ENV.LW_SEEDS ?? 5) }, (_, i) => fcRun(3, 7, 7, i + 1, 'wall', 'west', true, { at, yaw: 0, top: 99, hold: 60, fromSpring: true, stand: true }));
        console.log(rowLine(`FC g5 IDLE STANDER ${nm} (${Math.hypot(at.x - FC_TRIGGER.x, at.z - FC_TRIGGER.z).toFixed(1)} m from the trigger)`, rs) + ` | LONGEST UNHURT while a member lives median ${f1(med(rs.map((r) => r.unhurtMax ?? -1)))} s; died ${rs.filter((r) => r.died).length}`);
      };
      for (const g of [0.8, 1.0, 1.5]) {
        FC_SLIDE.southSlot = g;
        S(`in a ${g} m slot behind a 2.4 m screen off the south wall`, { x: 0, y: 0, z: g / 2 });
      }
      delete FC_SLIDE.southSlot;
      for (const [nm, at] of [['west margin (−20, 11)', { x: -20, y: 0, z: 11 }], ['west margin (−17, 11)', { x: -17, y: 0, z: 11 }], ['east margin (19, 11)', { x: 19, y: 0, z: 11 }], ['SW corner (−20, 1.5)', { x: -20, y: 0, z: 1.5 }], ['NW corner (−20, 27)', { x: -20, y: 0, z: 27 }], ['before the doors (0, 27.5)', { x: 0, y: 0, z: 27.5 }]] as const) S(nm, at as Vec3);
      FC_SLIDE.on = false;
    }
    const gwLine = (name: string, rs: GWOut[]) => {
      const alive = rs.filter((r) => !r.died);
      return `FC ${name} | deaths ${rs.filter((r) => r.died).length}/${rs.length} (in the guard ${rs.filter((r) => r.died === 'guard').length}, in the watch ${rs.filter((r) => r.died === 'watch').length}) timeouts ${rs.filter((r) => r.timedOut).length} | pips lost at the end of the guard median ${f1(med(rs.map((r) => r.lostGuard)))} worst ${Math.max(...rs.map((r) => r.lostGuard))} | at the end median ${f1(med(rs.map((r) => r.lostTotal)))} worst ${Math.max(...rs.map((r) => r.lostTotal))} | s guard median ${f1(med(rs.filter((r) => r.secsGuard >= 0).map((r) => r.secsGuard)))} watch median ${f1(med(rs.filter((r) => r.secsWatch >= 0).map((r) => r.secsWatch)))} | watch sprung ${rs.filter((r) => r.sprung).length} | survivors' pips left median ${f1(med(alive.map((r) => r.lostTotal >= 0 ? (r as B).hp0 - r.lostTotal : NaN)))} | hide 3 cut down before it ever vanished ${rs.filter((r) => r.hide3Free).length}/${rs.length}`;
    };
    if (rows.has('h')) {
      // THE NEW ORDER (the lead's ruling): the blade squad of three, then the watch with the trigger at (0, 13), radius 7
      Object.assign(FC_OVR, { trigger: { x: 0, y: 0, z: 13 } });
      const V: [string, EnemySpawn[], number][] = [
        ['(A) squad of 3 → watch of 3', FC_SQUAD3, 3],
        ['(A1) squad of 3 posted apart (−13, 6) (2, 20) (14, 5) → watch of 3', [{ ...FC_SQUAD3[0] }, { ...FC_SQUAD3[1], pos: { x: 2, y: 0, z: 20 } }, { ...FC_SQUAD3[2], pos: { x: 14, y: 0, z: 5 } }], 3],
        ['(A2) squad of 2 → watch of 3', FC_SQUAD3.slice(0, 2), 3],
        ['(A3) squad of 3 → watch of 2', FC_SQUAD3, 2],
      ];
      const which = (ENV.LW_H ?? 'A,A1,A2,A3').split(',');
      for (const [nm, g, wn] of V) {
        const tag = nm.slice(1, nm.indexOf(')'));
        if (!which.includes(tag)) continue;
        for (const hp of (ENV.LW_HP ?? '7').split(',').map(Number))
          for (const e of ['west', 'east'] as Entry[]) {
            const rs = Array.from({ length: SEEDS }, (_, i) => ({ ...guardWatchRun(e, i + 1, hp, g, wn), hp0: hp }));
            console.log(gwLine(`h ${nm}, enters at ${hp} / 7, ${e}`, rs));
          }
      }
      for (const k of Object.keys(FC_OVR)) delete (FC_OVR as B)[k];
    }
    if (rows.has('h3')) {
      // (D) hide 3's member with the trigger at (0, 13): its hide moved (layout only)
      Object.assign(FC_OVR, { trigger: { x: 0, y: 0, z: 13 } });
      for (const [nm, h3] of [['hide 3 as drafted (2, 3)', FC_HIDES[2]], ['hide 3 behind the fallen lintel (7, 9.4)', { x: 7, y: 0, z: 9.4 }], ['hide 3 at (9, 1.2)', { x: 9, y: 0, z: 1.2 }]] as const) {
        FC_OVR.hides = [FC_HIDES[0], FC_HIDES[1], h3 as Vec3];
        for (const e of ['west', 'east'] as Entry[]) {
          const rs = Array.from({ length: SEEDS }, (_, i) => ({ ...guardWatchRun(e, i + 1, 7, FC_SQUAD3, 3), hp0: 7 }));
          console.log(gwLine(`h3 [${nm}] squad of 3 → watch of 3, 7 / 7, ${e}`, rs));
        }
      }
      for (const k of Object.keys(FC_OVR)) delete (FC_OVR as B)[k];
    }
    if (rows.has('hc')) {
      // (C) THE LEASH AS THE COURT: PHANTOM_AI.ambushLeash (18 m from the trigger) and PHANTOM_AI.leash (30 m from its post)
      // are read at run time: set to 45 m (the whole 44 × 29 court inside both), the trigger at (0, 13); restored after
      const PA = PHANTOM_AI as unknown as { ambushLeash: number; leash: number };
      const keep = { a: PA.ambushLeash, l: PA.leash };
      for (const leash of (ENV.LW_LEASH ?? '45,18').split(',').map(Number)) {
        PA.ambushLeash = leash;
        PA.leash = Math.max(keep.l, leash);
        Object.assign(FC_OVR, { trigger: { x: 0, y: 0, z: 13 } });
        FC_SLIDE.on = true;
        const S = (nm: string, at: Vec3) => {
          const rs = Array.from({ length: Number(ENV.LW_SEEDS ?? 5) }, (_, i) => fcRun(3, 7, 7, i + 1, 'wall', 'west', true, { at, yaw: 0, top: 99, hold: 60, fromSpring: true, stand: true }));
          console.log(rowLine(`hc LEASH ${leash} m: IDLE STANDER ${nm} (${Math.hypot(at.x, at.z - 13).toFixed(1)} m from the trigger)`, rs) + ` | LONGEST UNHURT while a member lives median ${f1(med(rs.map((r) => r.unhurtMax ?? -1)))} max ${f1(Math.max(...rs.map((r) => r.unhurtMax ?? -1)))} s; died ${rs.filter((r) => r.died).length} | arrivals outside the court ${rs.reduce((a, r) => a + (r.arrivalsOutside ?? 0), 0)}`);
        };
        for (const [nm, at] of [['west margin (−20, 11)', { x: -20, y: 0, z: 11 }], ['east margin (20, 11)', { x: 20, y: 0, z: 11 }], ['SW corner (−20.5, 1.5)', { x: -20.5, y: 0, z: 1.5 }], ['SE corner (20.5, 1.5)', { x: 20.5, y: 0, z: 1.5 }], ['NW corner (−20.5, 27.5)', { x: -20.5, y: 0, z: 27.5 }], ['NE corner (20.5, 27.5)', { x: 20.5, y: 0, z: 27.5 }], ['before the doors (0, 27.5)', { x: 0, y: 0, z: 27.5 }], ['IN the west gap (−22, 4.5)', { x: -22, y: 0, z: 4.5 }], ['IN the east doorway (22, 14)', { x: 22, y: 0, z: 14 }]] as const) S(nm, at as Vec3);
        for (const g of [0.8, 1.0, 1.5]) {
          FC_SLIDE.westGap = g;
          S(`in the ${g} m slot between the west screen and the west wall`, { x: -22 + g / 2, y: 0, z: 8 });
        }
        delete FC_SLIDE.westGap;
        FC_SLIDE.on = false;
        for (const k of Object.keys(FC_OVR)) delete (FC_OVR as B)[k];
      }
      PA.ambushLeash = keep.a;
      PA.leash = keep.l;
    }
    const pLine = (name: string, rs: PatioOut[]) =>
      `FC ${name} | WHERE: never entered ${rs.filter((r) => !r.entered).length}/${rs.length}, entered after max ${f1(Math.max(...rs.map((r) => r.beforeS)))} s, left the court > 1 s in ${rs.filter((r) => r.outsideS > 1).length}/${rs.length} | deaths ${rs.filter((r) => r.died).length}/${rs.length} timeouts ${rs.filter((r) => r.timedOut).length} | rose after the second red fell ${(() => { const q = rs.filter((r) => r.roseAt >= 0 && r.redsDownAt >= 0).map((r) => r.roseAt - r.redsDownAt); return q.length ? `${q.length}/${rs.length} fights, ${Math.min(...q).toFixed(2)}…${Math.max(...q).toFixed(2)} s` : 'never'; })()} | pips lost in all median ${f1(med(rs.map((r) => r.lost)))} worst ${Math.max(...rs.map((r) => r.lost))} | before the whites engage median ${f1(med(rs.map((r) => r.lostBefore)))} worst ${Math.max(...rs.map((r) => r.lostBefore))} | s median ${f1(med(rs.map((r) => r.secs)))} | most attacks under way at once ${Math.max(...rs.map((r) => r.maxAtOnce))} (median ${f1(med(rs.map((r) => r.maxAtOnce)))}) | landed: white cuts ${rs.reduce((a, r) => a + r.whiteCuts, 0)} red cuts ${rs.reduce((a, r) => a + r.redCuts, 0)} red throws ${rs.reduce((a, r) => a + r.redThrows, 0)}`;
    if (rows.has('p')) {
      const modes = (ENV.LW_P ?? 'P1,P2').split(',') as PatioMode[];
      for (const mode of modes)
        for (const hp of [7, 5, 3])
          for (const e of ['west', 'east'] as Entry[]) console.log(pLine(`p ${mode}, enters at ${hp} / 7, ${e}`, Array.from({ length: SEEDS }, (_, i) => patioRun({ mode, entry: e, seed: i + 1, hp }))));
    }
    if (rows.has('pv')) {
      // the single changes nearest the bar: one red; two whites
      const mode = (ENV.LW_PV_MODE ?? 'P1') as PatioMode;
      for (const [nm, reds, whites] of [['one red', [PATIO_REDS[0]], PATIO_WHITES], ['two whites', PATIO_REDS, [PATIO_WHITES[0], PATIO_WHITES[2]]]] as const)
        for (const hp of [7, 5, 3])
          for (const e of ['west', 'east'] as Entry[]) console.log(pLine(`pv ${mode} ${nm}, enters at ${hp} / 7, ${e}`, Array.from({ length: SEEDS }, (_, i) => patioRun({ mode, entry: e, seed: i + 1, hp, reds: [...reds], whites: [...whites] }))));
    }
    if (rows.has('pa')) {
      // (a) the waiting whites: straight for them while the reds live (blade / assassination); a shuriken from the gate
      for (const e of ['west', 'east'] as Entry[]) {
        const rs = Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: e, seed: i + 1, hp: 7, policy: 'assassinate' }));
        console.log(pLine(`pa P1 GOES FOR THE WAITING WHITES, 7 / 7, ${e}`, rs) + ` | whites down before the reds: median ${f1(med(rs.map((r) => r.whitesDownBeforeReds)))} total ${rs.reduce((a, r) => a + r.whitesDownBeforeReds, 0)} | assassinations ${rs.reduce((a, r) => a + r.assassinations, 0)} | the whites sprung by: his blow ${rs.filter((r) => r.springBy === 'hit').length}, the reds' death ${rs.filter((r) => r.springBy === 'reds').length}, never ${rs.filter((r) => r.springBy === 'none').length}`);
        const ss = Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: e, seed: i + 1, hp: 7, policy: 'shuriken' }));
        console.log(pLine(`pa P1 SHURIKEN FROM THE GATE AT A WAITING WHITE, then fights, 7 / 7, ${e}`, ss) + ` | the shuriken hit ${ss.filter((r) => r.shurikenHitWhite).length}/${ss.length} | sprung by his hit ${ss.filter((r) => r.springBy === 'hit').length}`);
      }
    }
    if (rows.has('pb'))
      for (const e of ['west', 'east'] as Entry[]) {
        const rs = Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: e, seed: i + 1, hp: 7, policy: 'pull' }));
        console.log(pLine(`pb P1 PULLS THE REDS INTO THE GARDEN (0, 3), 7 / 7, ${e}`, rs) + ` | the whites sprung before the reds fell ${rs.filter((r) => r.springBy === 'hit').length}`);
      }
    if (rows.has('pc')) {
      // (c) RESTS: an idle stander; c1 all five as in P1 (the whites wait until the reds fall: only the reds can reach him);
      // c2 the whites already sprung, the reds gone
      const spots: [string, Vec3][] = [
        ['patio SW corner (−11.5, 15.5)', { x: -11.5, y: 0, z: 15.5 }], ['patio SE corner (11.5, 15.5)', { x: 11.5, y: 0, z: 15.5 }], ['patio NW corner (−11.5, 28.5)', { x: -11.5, y: 0, z: 28.5 }], ['patio NE corner (11.5, 28.5)', { x: 11.5, y: 0, z: 28.5 }],
        ['patio centre (0, 22)', { x: 0, y: 0, z: 22 }], ['before the doors (0, 28.4)', { x: 0, y: 0, z: 28.4 }], ['west margin (−20, 11)', { x: -20, y: 0, z: 11 }], ['east margin (20, 11)', { x: 20, y: 0, z: 11 }],
        ['court SW corner (−20.5, 1.5)', { x: -20.5, y: 0, z: 1.5 }], ['court SE corner (20.5, 1.5)', { x: 20.5, y: 0, z: 1.5 }], ['court NW corner (−20.5, 27.5)', { x: -20.5, y: 0, z: 27.5 }], ['court NE corner (20.5, 27.5)', { x: 20.5, y: 0, z: 27.5 }],
        ['IN the west gap (−22, 4.5)', { x: -22, y: 0, z: 4.5 }], ['IN the east doorway (22, 14)', { x: 22, y: 0, z: 14 }], ['behind the bell (−12, 14.6)', { x: -12, y: 0, z: 14.6 }], ['behind the west screen (−20.6, 8.8)', { x: -20.6, y: 0, z: 8.8 }], ['behind the fallen lintel (7, 9.2)', { x: 7, y: 0, z: 9.2 }],
      ];
      for (const [nm, at] of spots)
        for (const c of ['c1', 'c2'] as const) {
          const rs = Array.from({ length: Number(ENV.LW_SEEDS ?? 5) }, (_, i) => patioRun({ mode: 'P1', entry: at.x < 0 ? 'west' : 'east', seed: i + 1, hp: 7, policy: 'stand', at, hold: 60, whitesAwakeAtStart: c === 'c2', reds: c === 'c2' ? [] : PATIO_REDS }));
          const lands: Record<string, number> = {};
          for (const r of rs) lands[r.firstLander] = (lands[r.firstLander] ?? 0) + 1;
          console.log(`FC pc ${c === 'c1' ? 'ALL FIVE (P1)' : 'THE WHITES SPRUNG, NO REDS'}: stands at ${nm} | died ${rs.filter((r) => r.died).length}/${rs.length} | the reds alerted ${rs.filter((r) => r.redsAlerted).length} | LONGEST UNHURT while any lives median ${f1(med(rs.map((r) => r.unhurtMax)))} max ${f1(Math.max(...rs.map((r) => r.unhurtMax)))} s | first to land: ${Object.entries(lands).map(([k, v]) => `${k} ${v}`).join(', ')} | ended ${f2(Math.max(...rs.map((r) => r.standErr)))} m from the spot at most`);
        }
    }
    if (rows.has('pt'))
      // (1) THE TIMEOUTS: the east entry, the reds pulled to the garden; a 0.5 s trace from the last damage (timed-out runs only)
      for (let i = 1; i <= SEEDS; i++) patioRun({ mode: 'P1', entry: 'east', seed: i, hp: 7, policy: 'pull', trace: 'timeout' });
    // (the slowest first cuts once he stands INSIDE the court — the first table's 17.1 / 13.5 / 10.4 / 9.9 s were a stander
    //  who walked a straight line from outside the entry and stood outside the walls)
    const SLOW: [string, Vec3][] = [['behind the lintel (7, 9.2)', { x: 7, y: 0, z: 9.2 }], ['patio NW corner (−11.5, 28.5)', { x: -11.5, y: 0, z: 28.5 }], ['court SW corner (−20.5, 1.5)', { x: -20.5, y: 0, z: 1.5 }], ['behind the bell (−12, 14.6)', { x: -12, y: 0, z: 14.6 }]];
    const ALLSLOW: [string, Vec3][] = [...SLOW, ['patio SW corner (−11.5, 15.5)', { x: -11.5, y: 0, z: 15.5 }], ['patio NE corner (11.5, 28.5)', { x: 11.5, y: 0, z: 28.5 }], ['west margin (−20, 11)', { x: -20, y: 0, z: 11 }], ['court NW corner (−20.5, 27.5)', { x: -20.5, y: 0, z: 27.5 }], ['court NE corner (20.5, 27.5)', { x: 20.5, y: 0, z: 27.5 }], ['behind the west screen (−20.6, 8.8)', { x: -20.6, y: 0, z: 8.8 }]];
    if (rows.has('ps'))
      // (2) the four slowest spots, whites sprung alone: each white's appear searches from the spring to the first cut
      for (const [, at] of SLOW) for (let i = 1; i <= Number(ENV.LW_SEEDS ?? 5); i++) patioRun({ mode: 'P1', entry: at.x < 0 ? 'west' : 'east', seed: i, hp: 7, policy: 'stand', at, hold: 60, whitesAwakeAtStart: true, reds: [], trace: 'search' });
    if (rows.has('pl')) {
      // (2) LAYOUT VARIANTS: first cuts at the slow spots (whites sprung alone, 5 seeds) and the P1 row (20 seeds, both entries, 7 / 7 and 5 / 7)
      const V: [string, typeof FC_PIECE_OVR][] = [
        ['draft', { pieces: {}, extra: [] }],
        ['(a1) basin to (−10, 20)', { pieces: { basin: [-10.8, 19.5, -9.2, 20.5, 0.9] }, extra: [] }],
        ['(a2) basin out, onto the threshold\u2019s east side (16, 26)', { pieces: { basin: [15.2, 25.5, 16.8, 26.5, 0.9] }, extra: [] }],
        ['(b1) east screen 2 m south (z 7…15)', { pieces: { 'east screen base': [15.8, 7, 16.2, 15, 1.0] }, extra: [] }],
        ['(b2) east screen 2 m shorter at its north end (z 9…15)', { pieces: { 'east screen base': [15.8, 9, 16.2, 15, 1.0] }, extra: [] }],
        ['(c) west screen flush to the west wall (x −22…−16)', { pieces: { 'west screen base': [-22, 7.8, -16, 8.2, 1.0] }, extra: [] }],
        ['(d) corner plinths 1.5 × 1.5 by the doors', { pieces: {}, extra: [[-12, 27.5, -10.5, 29, 1.0], [10.5, 27.5, 12, 29, 1.0]] }],
      ];
      const which = (ENV.LW_PL ?? 'draft,a1,a2,b1,b2,c,d').split(',');
      for (const [nm, ov] of V) {
        const tag = nm === 'draft' ? 'draft' : nm.slice(1, nm.indexOf(')'));
        if (!which.includes(tag)) continue;
        FC_PIECE_OVR.pieces = { ...ov.pieces };
        FC_PIECE_OVR.extra = [...ov.extra];
        const spots = ALLSLOW.map(([n2, at]) => {
          // (d): a corner spot inside a plinth moves to the plinth's open edge
          const a2 = tag === 'd' && Math.abs(at.x) > 10.4 && at.z > 27.4 && Math.abs(at.x) < 12.1 ? { x: Math.sign(at.x) * 10.1, y: 0, z: 28.4 } : at;
          const rs = Array.from({ length: Number(ENV.LW_SEEDS ?? 5) }, (_, i) => patioRun({ mode: 'P1', entry: a2.x < 0 ? 'west' : 'east', seed: i + 1, hp: 7, policy: 'stand', at: a2, hold: 60, whitesAwakeAtStart: true, reds: [] }));
          return `${n2}${a2 !== at ? ` → (${a2.x}, ${a2.z})` : ''} ${f1(med(rs.map((r) => r.unhurtMax)))} (max ${f1(Math.max(...rs.map((r) => r.unhurtMax)))}; off the spot ≤ ${f2(Math.max(...rs.map((r) => r.standErr)))} m)`;
        });
        console.log(`FC pl [${nm}] FIRST CUT (whites alone, median of 5): ${spots.join(' | ')}`);
        for (const hp of [7, 5]) for (const e of ['west', 'east'] as Entry[]) console.log(pLine(`pl [${nm}] P1, enters at ${hp} / 7, ${e}`, Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: e, seed: i + 1, hp }))));
      }
      FC_PIECE_OVR.pieces = {};
      FC_PIECE_OVR.extra = [];
    }
    if (rows.has('wd')) {
      // THE UPPER WARD POSTED (the Lead, via the palace owner): in 20 of 20 fights no member of 516 joins or is alerted
      // before the patio is cleared
      BUILT.on = true;
      useWard(true);
      try {
        console.log(`FC wd source: ${WARD.source} | 516 at ${WARD.spawns.filter((e) => e.groupId === 516).map((e) => `(${e.pos.x}, ${e.pos.z})`).join(' ')} | 517 at ${WARD.spawns.filter((e) => e.groupId === 517).map((e) => `(${e.pos.x}, ${e.pos.z})`).join(' ')} | the whites' ambush ${JSON.stringify(builtAmbush())}`);
        if (ENV.LW_WD !== 'plain') for (const [nm, back] of [['to the doorway itself (21.7, 920)', { x: 21.7, y: 0, z: 14 }], ['3 m through it, into the ward (25, 920)', { x: 25, y: 0, z: 14 }]] as [string, Vec3][]) {
          const rs = Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: 'west', seed: i + 1, hp: 7, policy: 'retreat', back }));
          const hist = [0, 1, 2, 3, 4, 5, 6].map((k) => rs.filter((r) => r.joined.length === k).length);
          const withJ = rs.filter((r) => r.joined.length), no = rs.filter((r) => !r.joined.length);
          console.log(`FC wd BACKS OFF ${nm} whenever he is cut, from the west gap, 7 / 7: the ward joined in ${withJ.length}/${rs.length} fights (members joining 0…6: ${hist.join(' ')}); before the patio was cleared in ${rs.filter((r) => r.joinedBefore > 0 || (r.clearedAt < 0 && r.joined.length)).length} | deaths ${rs.filter((r) => r.died).length}, timeouts ${rs.filter((r) => r.timedOut).length} | backed off ${f1(med(rs.map((r) => r.backings)))} times a fight (most ${Math.max(...rs.map((r) => r.backings))}, never in ${rs.filter((r) => !r.backings).length}) | hearts lost in all: median ${f1(med(rs.map((r) => r.lost)))} worst ${Math.max(...rs.map((r) => r.lost))}; fights they joined ${withJ.length ? `${f1(med(withJ.map((r) => r.lost)))} (${Math.max(...withJ.map((r) => r.lost))})` : '-'}; fights they did not ${no.length ? `${f1(med(no.map((r) => r.lost)))} (${Math.max(...no.map((r) => r.lost))})` : '-'} | s median ${f1(med(rs.map((r) => r.secs)))} | closest to one of them ${f1(Math.min(...rs.map((r) => r.nearWard)))} m`);
          console.log(`FC wd   each fight (backed off / joined / hearts lost): ${rs.map((r) => `${r.backings}/${r.joined.length}/${r.lost}${r.died ? ' DIED' : ''}`).join('  ')}`);
          for (const [i, r] of rs.entries()) if (r.wardSeen.length && i < 6) console.log(`FC wd   seed ${i + 1}: ${r.wardSeen[0]}`);
        }
        for (const [e, hp, policy] of [['east', 7, 'fighter'], ['east', 5, 'fighter'], ['east', 7, 'assassinate'], ['west', 7, 'fighter'], ['shrine', 7, 'fighter']] as [Entry, number, PatioPolicy][]) {
          const rs = Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: e, seed: i + 1, hp, policy }));
          const seen = rs.flatMap((r, i) => r.wardSeen.map((q) => `seed ${i + 1} ${q}`));
          console.log(pLine(`wd THE WARD POSTED, ${e}, ${hp} / 7, ${policy}`, rs) + ` | EARLY SPRINGS ${rs.filter((r) => r.spring).length}/${rs.length}`);
          console.log(`FC wd ${e}, ${hp} / 7, ${policy}: fights in which a member of the ward was alerted or suspicious ${rs.filter((r) => r.wardSeen.length).length}/${rs.length}; closest he came to one ${f1(Math.min(...rs.map((r) => r.nearWard)))} m${seen.length ? ` | ${seen.slice(0, 6).join(' ; ')}` : ''}`);
        }
      } finally {
        BUILT.on = false;
        useWard(false);
      }
    }
    if (rows.has('r')) {
      // THE WHITES' TRIGGER (the palace owner, f139eec4): 14 m as built, 19 m, and the number that covers the court
      BUILT.on = true;
      try {
        FC_SLIDE.on = true;
        const L = forecourtLevel(true), ph = new PhysicsWorld(L), c = builtAmbush();
        FC_SLIDE.on = false;
        let far = 0, farAt = '', n = 0;
        const outside: Record<number, number> = { 14: 0, 19: 0, 23: 0, 31: 0 };
        for (let x = -22; x <= 22 + 1e-9; x += 0.1) for (let z = 0; z <= 28.7 + 1e-9; z += 0.1) {
          const y = ph.groundHeight(x, z, 1.2).y;
          if (y > 1.1 || !ph.isFree({ min: { x: x - 0.35, y: y + 0.05, z: z - 0.35 }, max: { x: x + 0.35, y: y + 1.7, z: z + 0.35 } })) continue;
          n++;
          const d = Math.hypot(x - c.at.x, z - c.at.z);
          for (const r of [14, 19, 23, 31]) if (d > r) outside[r]++;
          if (d > far) { far = d; farAt = `(${x.toFixed(1)}, ${(z + 906).toFixed(1)})`; }
        }
        console.log(`FC r SCAN of the court on a 0.1 m grid: ${n} standing places; outside the circle: ${Object.entries(outside).map(([r, k]) => `${r} m ${((100 * k) / n).toFixed(1)}%`).join(', ')}; the farthest is ${far.toFixed(2)} m, at ${farAt}`);
        const SPOTS: [string, number, number][] = [['the hall wall, east end', 17, 28.6], ['the hall wall, west end', -17, 28.6], ['the NE corner', 21.0, 27.9], ['the NW corner', -20.9, 28.0], ['the patio', 0, 20], ['the gate', 0, 10.7], ['just inside the east doorway', 21, 14], ['the east margin', 20, 11], ['the west margin', -20, 11], ['behind the bell', -16.6, 12], ['behind the west screen', -14.7, 6.3], ['the forecourt shrine', -20, 3.75], ['the garden', 0, 3], ['by the SE plinth', 20, 2.5], ['by the SW plinth', -19.5, 1.6], ['south wall, middle', 10, 1]];
        for (const [nm, x, z] of SPOTS) {
          const out: string[] = [];
          for (const r of [14, 19, 31]) {
            try { const q = riseRun({ x, y: 0, z }, r); out.push(`${r} m: ${q.before ? 'ROSE BEFORE THE REDS FELL' : Number.isFinite(q.after) ? `rose after ${q.after.toFixed(2)} s` : 'NOT IN 6 s'} (stood at ${q.end.x.toFixed(1)}, ${(q.end.z + 906).toFixed(2)}, ${Math.hypot(q.end.x - c.at.x, q.end.z - c.at.z).toFixed(1)} m)`); } catch (err) { out.push(`${r} m: [${(err as Error).message}]`); }
          }
          console.log(`FC r ${nm} (${x}, ${z + 906}), ${Math.hypot(x - c.at.x, z - c.at.z).toFixed(1)} m from the centre | ${out.join(' | ')}`);
        }
        for (const r of [14, 19, 31]) { const q = shrineRest(r); console.log(`FC r RESUMES AT THE SHRINE, reds dead, whites alive, trigger ${r} m: woke them in 10 s of rest: ${q.roseInRest}; walking to the patio they rise ${Number.isFinite(q.roseAfterM) ? `${q.roseAfterM.toFixed(1)} m from the shrine, at (${q.at.x.toFixed(1)}, ${(q.at.z + 906).toFixed(1)})` : 'NEVER'}`); }
        // the heal at the doors, by the game's own controller: against the wall, beside the doors
        for (const z1 of [28.5, 28.7]) {
          const fns: ((e: B) => void)[] = [];
          const bus = { on: (_: string, f: (e: B) => void) => { fns.push(f); return () => {}; }, emit: () => {} };
          const lv = { barredGates: [{ id: 8, heal: box3(-12, -0.5, 23, 12, 3, z1) }], forts: [{ id: 1, bossSpawnId: 1, courtyard: box3(-18, 0, 30, 18, 8, 54) }], spawns: { enemies: [{ id: 1, kind: 'shogun' }] } };
          const heal = new ThresholdHeal(lv as B, bus as B, ph);
          for (const f of fns) f({ gateId: 8 });
          const got = [-11.8, -8, -5.4, 5.4, 8, 11.8].map((x) => { let hp = 3; const pl = { pos: { x, y: 0, z: 28.64 }, alive: () => true, hp: () => hp, maxHp: () => 7, heal: (k: number) => { hp += k; return k; } }; heal.step(pl as B, { spawning: false, grounded: true, inFight: false, beaten: new Set<number>() } as B); return hp; });
          console.log(`FC r THE HEAL, box to z ${(z1 + 906).toFixed(1)}, he stands against the wall at z 934.64 with 3 of 7 (x ±11.8, ±8, ±5.4): hearts after one step ${got.join(' ')}`);
        }
      } finally {
        BUILT.on = false;
      }
    }
    if (rows.has('st')) {
      // THE FIGHTS THAT DO NOT END: back at the shrine with the reds dead, the judged fighter; each unfinished one again, traced
      BUILT.on = true;
      try {
        const o = (seed: number) => ({ mode: 'P1' as const, entry: 'shrine' as Entry, seed, hp: 7, fighter: 'leap' as const, reds: [] });
        const open = (ENV.LW_STLIST ? ENV.LW_STLIST.split(',').map(Number) : Array.from({ length: Number(ENV.LW_ST ?? 60) }, (_, i) => i + 1)).filter((seed) => patioRun(o(seed)).timedOut);
        console.log(`FC st unfinished seeds: ${open.join(' ')}`);
        for (const seed of open.slice(0, Number(ENV.LW_STN ?? 99))) patioRun({ ...o(seed), trace: ENV.LW_STFINE ? 'timeoutfine' : 'timeout' });
        for (const seed of open) { const r = patioRun({ ...o(seed), gates: true, trace: 'timeoutfine' }); console.log(`FC st seed ${seed} with the game's gate controller: ${r.timedOut ? 'UNFINISHED' : r.died ? 'died' : 'won'} at ${f1(r.secs)} s, hearts lost ${r.lost}`); }
        // the same fighter, but he goes only for an enemy he can see (or saw within the last second)
        const seeing = Array.from({ length: Number(ENV.LW_ST ?? 60) }, (_, i) => patioRun({ ...o(i + 1), sightGate: true }));
        console.log(`FC st the same fights, he fights only what he can see: unfinished ${seeing.flatMap((r, i) => (r.timedOut ? [i + 1] : [])).join(' ') || 'none'}; died ${seeing.filter((r) => r.died).length}; hearts lost median ${f1(med(seeing.map((r) => r.lost)))} worst ${Math.max(...seeing.map((r) => r.lost))}; longest ${f1(Math.max(...seeing.map((r) => r.secs)))} s, median ${f1(med(seeing.map((r) => r.secs)))} s`);
      } finally {
        BUILT.on = false;
      }
    }
    if (rows.has('r4')) {
      // THE LEAD's FOUR CHECKS for group 514's trigger at 31 m (via the palace owner)
      BUILT.on = true;
      try {
        const R = Number(ENV.LW_R ?? 31), sh = shrineAt();
        for (const [ward, spots] of [[false, [[22.6, 14], [23, 11.8], [23, 16.2], [24.5, 14], [27, 11], [30, 15], [35, 24], [41, 29], [45, 40]]], [true, [[22.6, 14], [23, 11.8], [23, 16.2]]]] as [boolean, [number, number][]][]) {
          BUILT.ward = true; EXPORTED = WARD;
          for (const [x, z] of spots) {
            const rs = [0, 1, 2, 3].map((k) => standWith({ x, y: 0, z }, (k * Math.PI) / 2, R, 20, { ward }));
            console.log(`FC r4 (a) reds dead, trigger ${R} m, ${ward ? 'the ward posted' : 'the patio’s whites alone'}: 20 s at (${x}, ${z + 906}), four facings: groups that rose ${JSON.stringify(rs.map((r) => r.rose))} (77 = the patio's, 78 = the ward's), noticed by ${JSON.stringify(rs.map((r) => r.noticed))}, ended (${rs[0].end.x.toFixed(1)}, ${(rs[0].end.z + 906).toFixed(1)})`);
          }
        }
        BUILT.ward = false; EXPORTED = COURT_ONLY;
        for (const fighter of ['leap', 'warning'] as const) for (const [hp, k] of [[7, 60], [5, 80]] as [number, number][]) {
          const rs = Array.from({ length: k }, (_, i) => patioRun({ mode: 'P1', entry: 'shrine', seed: i + 1, hp, fighter, reds: [] }));
          const ds = rs.flatMap((r) => r.arrivals).map((v) => Math.hypot(v.x - sh.x, v.z - sh.z));
          console.log(`FC r4 (b) REDS DEAD, he comes back at the shrine, rolls on the ${fighter}, ${hp} / 7: deaths ${rs.filter((r) => r.died).length}/${k}, timeouts ${rs.filter((r) => r.timedOut).length}, never rose ${rs.filter((r) => r.roseAt < 0).length}; hearts lost median ${f1(med(rs.map((r) => r.lost)))} worst ${Math.max(...rs.map((r) => r.lost))}; ${f1(med(rs.map((r) => r.secs)))} s | (c) ${ds.length} arrivals, the nearest ${Math.min(...ds).toFixed(1)} m from the shrine, within 3 m ${ds.filter((d) => d < 3).length}`);
        }
        {
          // (c) at its worst: they have risen, and he stands 1 … 9 m from the shrine on the side of the court, 20 places
          const all: number[] = [];
          for (let i = 0; i < 20; i++) {
            const d = 1 + (8 * i) / 19, a = 0.35 + 0.9 * ((i * 0.618) % 1);
            const at = { x: sh.x + Math.sin(a + 0.6) * d, y: 0, z: Math.max(1, sh.z + Math.cos(a + 0.6) * d * 0.5) };
            const r = standWith(at, (i / 20) * 2 * Math.PI, R, 25, { sprung: true });
            const ds = r.arrivals.map((v) => Math.hypot(v.x - sh.x, v.z - sh.z));
            all.push(...ds);
            console.log(`FC r4 (c) he stands ${d.toFixed(1)} m from the shrine, at (${at.x.toFixed(1)}, ${(at.z + 906).toFixed(1)}), ended (${r.end.x.toFixed(1)}, ${(r.end.z + 906).toFixed(1)}): ${ds.length} arrivals, nearest to the shrine ${ds.length ? Math.min(...ds).toFixed(1) : '-'} m`);
          }
          console.log(`FC r4 (c) he stands near the shrine with them risen: ${all.length} arrivals, within 3 m of it ${all.filter((d) => d < 3).length}`);
        }
        const rest = Array.from({ length: 20 }, (_, i) => standWith({ x: sh.x, y: 0, z: sh.z }, (i / 20) * 2 * Math.PI, R, 10));
        console.log(`FC r4 (d) rests 10 s at the shrine, reds dead, 20 facings: woke them in ${rest.filter((r) => r.rose.length || r.noticed.length).length}/20`);
      } finally {
        BUILT.on = false; BUILT.ward = false; EXPORTED = COURT_ONLY;
      }
    }
    if (rows.has('nf')) {
      // THE PATIO WITH THE SHARED FIGHTER (the palace owner, 82dcb4d5). The bar: 7 hearts no death in 60, 5 hearts at most 1 in
      // 50 on 80, a median of 3 lost at most
      BUILT.on = true;
      try {
        console.log(`FC nf source: ${EXPORTED.source} | the whites' ambush ${JSON.stringify(builtAmbush())}`);
        for (const fighter of (ENV.LW_NF ?? 'leap,warning').split(',') as ('leap' | 'warning' | 'seen')[])
          for (const [e, hp, k] of [['west', 7, 60], ['east', 7, 60], ['shrine', 7, 60], ['west', 5, 80], ['east', 5, 80], ['shrine', 5, 80]] as [Entry, number, number][]) {
            const rs = Array.from({ length: ENV.LW_SEEDS ? SEEDS : k }, (_, i) => patioRun({ mode: 'P1', entry: e, seed: i + 1, hp, fighter, gates: true, ...(ENV.LW_NFGATE ? { sightGate: true } : {}) }));
            const st = rs.flatMap((r) => r.strikes), split = (kind: string) => { const q = st.filter((x) => x.kind === kind), h = q.filter((x) => x.hitAt !== null), why: Record<string, number> = {}; for (const x of h) why[x.why ?? '?'] = (why[x.why ?? '?'] ?? 0) + 1; const un = q.filter((x) => x.askedAt === null), dice = un.filter((x) => (x as unknown as { missed: boolean }).missed); return `${h.length} of ${q.length} ${kind} strikes landed ${JSON.stringify(why)}, ${un.length - dice.length} never answered though the dice let him (${un.filter((x) => x.hitAt !== null && !(x as unknown as { missed: boolean }).missed).length} of those landed), ${dice.length} missed by the dice, rolled a median ${f1(1000 * med(q.filter((x) => x.rolledAt !== null).map((x) => x.rolledAt! - x.landsAt)))} ms after the cut`; };
            const died = rs.flatMap((r, i) => (r.died ? [i + 1] : []));
            console.log(pLine(`nf rolls on the ${fighter}${ENV.LW_NFGATE ? ', fights only what he can see' : ''}, ${e}, ${hp} / 7`, rs) + ` | EARLY SPRINGS ${rs.filter((r) => r.spring).length}/${rs.length} | ${split('portal')}; ${split('windup')} | camera at most ${f1(Math.max(...rs.map((r) => r.eyeFar)))} m${died.length ? ` | DIED: seeds ${died.join(' ')}` : ''}`);
          }
      } finally {
        BUILT.on = false;
      }
    }
    if (rows.has('bv')) {
      // THE LEAD's 55556a0d: the final rows on V1c (reds at the gate, corners shut, bar flagged, stone moved, screens 3.5 m)
      BUILT.on = true;
      const part = (ENV.LW_BV ?? 'a,b,c,d,e').split(',');
      const st = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : '-');
      try {
        const P = builtPosts();
        console.log(`FC bv source: ${EXPORTED.source} | world dump ${WORLD_NOTE} | the whites' authored ambush (fixture frame) ${JSON.stringify(builtAmbush())}`);
        console.log(`FC bv layout: reds ${P.reds.map((r) => `(${st(r.x)}, ${st(r.z + 906)})`).join(' ')}; whites ${P.whites.map((r) => `(${st(r.x)}, ${st(r.z + 906)})`).join(' ')}; corners shut ${!!BUILT.closeCorners}; bar slide-off ${!!BUILT.barSlide}; stone south ${!!BUILT.stoneSouth}`);
        if (part.includes('a')) {
          // (a) the shrine: standing 10 s at the resume point and 1 m either side; the walk to the screen's east end
          const SH = shrineAt();
          for (const r of P.reds) console.log(`FC bv (a) the red at (${st(r.x)}, ${st(r.z + 906)}) to the shrine: ${Math.hypot(r.x - SH.x, r.z - SH.z).toFixed(2)} m, ${((Math.abs(Math.atan2(SH.x - r.x, -(SH.z - r.z))) * 180) / Math.PI).toFixed(0)}° off its facing (south)`);
          const pts: [string, Vec3][] = [['the resume point', { ...SH }], ['1 m east', { x: SH.x + 1, y: 0, z: SH.z }], ['1 m west', { x: SH.x - 1, y: 0, z: SH.z }], ['1 m north', { x: SH.x, y: 0, z: SH.z + 1 }], ['1 m south', { x: SH.x, y: 0, z: SH.z - 1 }]].map(([n, p]) => [`${n} (${(p as Vec3).x}, ${(p as Vec3).z + 906})`, p as Vec3]);
          for (const [nm, at] of pts) {
            const rs = Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: 'shrine', seed: i + 1, hp: 7, policy: 'stand', at, hold: 10, idle: 0 }));
            const seen = rs.filter((r) => r.alertAt >= 0 && r.alertAt < 12);
            console.log(`FC bv (a) stands 10 s at ${nm} | a red alerted in ${seen.length}/${rs.length}${seen.length ? ` (at ${seen.map((r) => st(r.alertAt)).join(', ')} s)` : ''} | off the spot ≤ ${f2(Math.max(...rs.map((r) => r.standErr)))} m`);
          }
          // the walk from the shrine along the screen's south side to past its east end: where is he first seen?
          for (const [nm, at] of [['to past the screen\'s east end (−8.7, 912.5)', { x: -8.7, y: 0, z: 6.5 }], ['to the gap between the screen and the pier (−7, 914.5)', { x: -7, y: 0, z: 8.5 }]] as [string, Vec3][]) {
            const rs = Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: 'shrine', seed: i + 1, hp: 7, policy: 'stand', at, hold: 5, walkOnly: true }));
            const seen = rs.filter((r) => r.alertPos);
            console.log(`FC bv (a) walks from the shrine ${nm} | first seen in ${seen.length}/${rs.length} runs, where: ${seen.length ? `x ${st(Math.min(...seen.map((r) => r.alertPos!.x)))}…${st(Math.max(...seen.map((r) => r.alertPos!.x)))}, z ${st(Math.min(...seen.map((r) => r.alertPos!.z + 906)))}…${st(Math.max(...seen.map((r) => r.alertPos!.z + 906)))} (median x ${st(med(seen.map((r) => r.alertPos!.x)))}) at ${st(med(seen.map((r) => r.alertAt)))} s` : 'never'}`);
          }
          const ps = Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: 'shrine', seed: i + 1, hp: 7 }));
          console.log(pLine(`bv (a) P1 FROM THE FORECOURT SHRINE, 7 / 7`, ps) + ` | EARLY SPRINGS ${ps.filter((r) => r.spring).length}/${ps.length}`);
        }
        if (part.includes('b')) {
          // (b) the standing table on V1c: whites only, and a red alerted to him
          const L0 = builtLevel();
          const sc = westScreen(L0);
          const S: [string, Vec3][] = [
            ['behind the west screen x −17.8', { x: -17.8, y: 0, z: sc.box.min.z - 0.7 }], ['behind the west screen x −14.7', { x: -14.7, y: 0, z: sc.box.min.z - 0.7 }], ['behind the west screen x −10.1', { x: -10.1, y: 0, z: sc.box.min.z - 0.7 }],
            ['the west screen\'s west end', { x: -19.9, y: 0, z: sc.box.min.z + 0.3 }], ['past the west screen\'s east end', { x: sc.box.max.x + 0.8, y: 0, z: sc.box.min.z + 0.3 }],
            ['behind the east screen (17.0, 918)', { x: 17.0, y: 0, z: 12 }],
            ['behind the west pier (−3.6, 915.3)', { x: -3.6, y: 0, z: 9.3 }], ['behind the east pier (3.6, 915.3)', { x: 3.6, y: 0, z: 9.3 }],
            ['behind the bell (−16.6, 918)', { x: -16.6, y: 0, z: 12.0 }],
            ['behind the west pine (−14.42, 922.12)', { x: -14.42, y: 0, z: 16.12 }], ['behind the east pine (14.42, 922.12)', { x: 14.42, y: 0, z: 16.12 }],
            ['beside the basin (−11.5, 931)', { x: -11.5, y: 0, z: 25 }],
            ['behind the lantern post (−12.3, 926)', { x: -13.0, y: 0, z: 19.9 }], ['behind the lantern post (12.3, 926)', { x: 13.0, y: 0, z: 19.9 }],
            ['behind the lantern post (−12.3, 930)', { x: -13.0, y: 0, z: 24.1 }], ['behind the lantern post (12.3, 930)', { x: 13.0, y: 0, z: 24.1 }],
            ['behind the lantern post (−3.5, 920)', { x: -3.78, y: 0, z: 13.36 }], ['behind the lantern post (3.5, 920)', { x: 3.78, y: 0, z: 13.36 }],
            ['beside the SW plinth', { x: -19.6, y: 0, z: 1.2 }], ['beside the SE plinth', { x: 19.6, y: 0, z: 1.2 }],
            ['court SW corner', { x: -20.6, y: 0, z: 2.6 }], ['court SE corner', { x: 20.6, y: 0, z: 2.6 }], ['court NW corner', { x: -20.6, y: 0, z: 27.9 }], ['court NE corner', { x: 20.6, y: 0, z: 27.9 }],
            ['west margin (−20, 917)', { x: -20, y: 0, z: 11 }], ['east margin (20, 917)', { x: 20, y: 0, z: 11 }],
            ['patio SW corner', { x: -11.5, y: 0, z: 15.5 }], ['patio SE corner', { x: 11.5, y: 0, z: 15.5 }], ['patio NW corner', { x: -11.5, y: 0, z: 28.4 }], ['patio NE corner', { x: 11.5, y: 0, z: 28.4 }],
            ['the forecourt shrine', shrineAt()],
          ];
          if (ENV.LW_CORNER) {
            // THE CORNERS BEFORE THE HALL's FACE: what each white does there (the trace), and how far from the wall the rest reaches
            for (const [x, z] of ENV.LW_ZMAX ? [[-18.6, 28.6], [-17, 28.6], [-12, 28.6], [-11.5, 28.6], [-8, 28.6], [-6, 28.6], [-5.4, 28.55], [-4.5, 27.62], [0, 27.62], [4.5, 27.62], [5.4, 28.55], [6, 28.6], [8, 28.6], [11.5, 28.6], [12, 28.6], [17, 28.6], [18.6, 28.6], [20.6, 28.0], [-20.6, 28.0]] as [number, number][] : [[11.5, 28.4], [11.5, 28.0], [11.5, 27.5], [11.5, 27.0], [11.5, 26.0], [8, 28.4], [0, 28.0], [-8, 28.4], [-11.5, 28.4], [17, 28.4]] as [number, number][]) {
              const rs: string[] = [];
              for (let k = 1; k <= 5; k++) {
                try { const r = patioRun({ mode: 'P1', entry: x < 0 ? 'west' : 'east', seed: k, hp: 7, policy: 'stand', at: { x, y: 0, z }, hold: 40, whitesAwakeAtStart: true, reds: [], ...(ENV.LW_PM && k === 1 && x === 11.5 && z === 28.4 ? { trace: 'members' as const } : {}) }); rs.push(`${f1(r.unhurtMax)}${r.died ? '' : ' (lived)'}@z${(r.endZ + 906).toFixed(2)}`); } catch (err) { rs.push(`[${(err as Error).message.slice(0, 90)}]`); }
              }
              console.log(`FC bv CORNER (${x}, ${z + 906}): longest without a cut in 40 s, five facings: ${rs.join(' / ')} s`);
            }
          }
          if (!ENV.LW_CORNER) for (const c of (ENV.LW_WO ? ['whites only'] : ['whites only', 'a red alerted to him']) as ('whites only' | 'a red alerted to him')[])
            for (const [nm, at] of S) {
              let line: string;
              try {
                const rs = Array.from({ length: Number(ENV.LW_SEEDS ?? 5) }, (_, i) => patioRun({ mode: 'P1', entry: at.x < 0 ? 'west' : 'east', seed: i + 1, hp: 7, policy: 'stand', at, hold: 60, ...(c === 'whites only' ? { whitesAwakeAtStart: true, reds: [] } : { alertReds: true }) }));
                const lands: Record<string, number> = {};
                for (const r of rs) lands[r.firstLander] = (lands[r.firstLander] ?? 0) + 1;
                const fc = med(rs.map((r) => r.unhurtMax));
                line = `first cut median ${f1(fc)} max ${f1(Math.max(...rs.map((r) => r.unhurtMax)))} s${fc > 6.5 ? ' — OVER 6.5 s' : ''} | died ${rs.filter((r) => r.died).length}/${rs.length} | first to land ${Object.entries(lands).map(([k, v]) => `${k} ${v}`).join(', ')} | off the spot ≤ ${f2(Math.max(...rs.map((r) => r.standErr)))} m`;
              } catch (err) {
                line = `${(err as Error).message}`;
              }
              console.log(`FC bv (b) ${c.toUpperCase()}: stands ${nm} | ${line}`);
            }
        }
        if (part.includes('c'))
          for (const [nm, at] of [['the west pier', [-3.6, 10.75]], ['the east pier', [3.6, 10.75]]] as [string, [number, number]][]) {
            const rs = Array.from({ length: SEEDS }, (_, i) => trunkChase(i + 1, at, 1.6));
            console.log(`FC bv (c) A RED CHASES HIM ROUND ${nm}, 20 s | its attack tells median ${f1(med(rs.map((q) => q.tells)))} min ${Math.min(...rs.map((q) => q.tells))} | longest gap median ${f1(med(rs.map((q) => q.maxGap)))} max ${f1(Math.max(...rs.map((q) => q.maxGap)))} s | hits landed median ${f1(med(rs.map((q) => q.hits)))} | stalled ≥ 1 s (> 2 m from him) total ${f1(rs.reduce((a2, q) => a2 + q.stallS, 0))} s over ${rs.length} | not alert ${f1(rs.reduce((a2, q) => a2 + q.lostSight, 0))} s`);
          }
        if (part.includes('d'))
          for (const e of ['west', 'east'] as Entry[]) {
            for (const pol of ['assassinate', 'shuriken'] as const) {
              const rs = Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: e, seed: i + 1, hp: 7, policy: pol }));
              const two = rs.filter((r) => r.spring && r.spring.redsAlive === 2).length, one = rs.filter((r) => r.spring && r.spring.redsAlive === 1).length;
              console.log(pLine(`bv (d) ${pol === 'assassinate' ? 'STRAIGHT FOR THE WAITING WHITES' : 'A SHURIKEN FROM THE GATE AT A WAITING WHITE'}, 7 / 7, ${e}`, rs) + ` | sprung before the reds were down ${rs.filter((r) => r.spring).length}/${rs.length} (with both reds alive ${two}, one ${one}) | most enemies alert at once median ${f1(med(rs.map((r) => r.maxAwake)))} max ${Math.max(...rs.map((r) => r.maxAwake))}`);
            }
          }
        if (part.includes('e'))
          for (const e of ['west', 'east'] as Entry[]) {
            for (const [hp, n] of [[7, SEEDS], [5, SEEDS], [3, 40]] as [number, number][]) {
              const rs = Array.from({ length: n }, (_, i) => patioRun({ mode: 'P1', entry: e, seed: i + 1, hp }));
              console.log(pLine(`bv (e) P1 on V1c, ${e}, ${hp} / 7 (${n} runs)`, rs) + ` | EARLY SPRINGS ${rs.filter((r) => r.spring).length}/${rs.length}`);
            }
          }
      } finally {
        BUILT.on = false;
      }
    }
    if (rows.has('bb')) {
      // THE LEAD's 582369e0: (B) the early spring traced, the variants V0–V4; (C) both screens at 2.4 m
      BUILT.on = true;
      const part = (ENV.LW_BB ?? 'T,V,C').split(',');
      const fmt = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : '-');
      try {
        if (part.includes('T'))
          for (const e of ['west', 'east'] as Entry[]) {
            const rs = Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: e, seed: i + 1, hp: 7 }));
            for (const [i, r] of rs.entries()) {
              const q = r.spring;
              if (!q) { console.log(`FC bb T ${e} seed ${i + 1}: no early spring (the whites rose when the second red fell${r.redsDownAt >= 0 ? ` at ${fmt(r.redsDownAt)} s` : ''})`); continue; }
              console.log(`FC bb T ${e} seed ${i + 1}: EARLY at ${fmt(q.t)} s by ${q.kind}${q.thrown ? ' (THROWN)' : ''} | he (${fmt(q.he.x)}, ${fmt(q.he.z + 906)}) | the white (${q.white ? `${fmt(q.white.x)}, ${fmt(q.white.z + 906)}` : '-'}) ${fmt(q.whiteOffPost)} m off its post | apart ${fmt(q.apart)} m | ${fmt(q.sinceContact)} s after his first contact with a red | reds alive ${q.redsAlive}: ${q.reds.map((r) => `at (${fmt(r.x)}, ${fmt(r.z + 906)}) furthest north ${fmt(r.maxZ + 906)} (post ${fmt(r.postZ + 906)})`).join('; ')} | lost ${r.lost} died ${r.died}`);
            }
            const sp = rs.filter((r) => r.spring).map((r) => r.spring!);
            const kinds: Record<string, number> = {};
            for (const q of sp) kinds[q.kind + (q.thrown ? ' (thrown)' : '')] = (kinds[q.kind + (q.thrown ? ' (thrown)' : '')] ?? 0) + 1;
            console.log(`FC bb T ${e} SUMMARY: early springs ${sp.length}/${rs.length} | by ${Object.entries(kinds).map(([k, v]) => `${k} ${v}`).join(', ')} | the struck white off its post median ${fmt(med(sp.map((q) => q.whiteOffPost)))} m | apart median ${fmt(med(sp.map((q) => q.apart)))} m | his z at the blow median ${fmt(med(sp.map((q) => q.he.z + 906)))} | after first red contact median ${fmt(med(sp.map((q) => q.sinceContact)))} s | reds alive ${sp.filter((q) => q.redsAlive === 2).length}× two, ${sp.filter((q) => q.redsAlive === 1).length}× one | a red came ≥ 3 m north of its post in ${sp.filter((q) => q.reds.some((r) => r.maxZ - r.postZ >= 3)).length}`);
          }
        if (part.includes('V')) {
          const P = builtPosts();
          const V1R: Vec3[] = [{ x: -6, y: 0, z: 12 }, { x: 6, y: 0, z: 12 }];
          const V2W: Vec3[] = P.whites.map((w) => ({ ...w, z: 27.4 }));
          const vs: [string, Partial<Parameters<typeof patioRun>[0]>][] = [
            ['V0 as built (bar slide-off, the stone 1 m south)', {}],
            ['V1 the reds forward at the gate (±6, 918)', { reds: V1R }],
            ['V2 the whites against the doors (z 933.4)', { whites: V2W }],
            ['V3 V1 + V2', { reds: V1R, whites: V2W }],
            ['V4 (diagnostic) no throw toward the doors while a red lives', { noThrowNorth: true }],
            ['V1c V1 with the court’s two north corners shut (fixture only)', { reds: V1R, closeCorners: true } as never],
          ];
          for (const [nm, ov] of (ENV.LW_V ? vs.filter(([n]) => ENV.LW_V!.split(',').includes(n.split(' ')[0])) : vs))
            for (const e of ['west', 'east'] as Entry[])
              for (const hp of [7, 5, 3]) {
                const cc = (ov as { closeCorners?: boolean }).closeCorners;
                if (cc) BUILT.closeCorners = true;
                let rs: PatioOut[];
                try { rs = Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: e, seed: i + 1, hp, ...ov })); } finally { BUILT.closeCorners = false; }
                console.log(pLine(`bb ${nm}, ${e}, ${hp} / 7`, rs) + ` | EARLY SPRINGS ${rs.filter((r) => r.spring).length}/${rs.length}${ov.noThrowNorth ? ` | throws dropped ${rs.reduce((a2, r) => a2 + r.throwsDropped, 0)}` : ''}`);
              }
        }
        if (part.includes('C')) {
          BUILT.screenTop = 2.4;
          try {
            const L0 = builtLevel();
            const sc = westScreen(L0);
            const ec = L0.solids.find((q) => q.box.min.x > 15 && q.box.max.x < 17 && q.box.max.z - q.box.min.z > 4 && q.box.max.y > 2 && q.box.max.y < 4)!;
            console.log(`FC bb C: the screens at 2.4 m: west x ${f2(sc.box.min.x)}…${f2(sc.box.max.x)} z ${f2(sc.box.min.z + 906)}…${f2(sc.box.max.z + 906)} top ${f2(sc.box.max.y)}; east x ${f2(ec.box.min.x)}…${f2(ec.box.max.x)} z ${f2(ec.box.min.z + 906)}…${f2(ec.box.max.z + 906)} top ${f2(ec.box.max.y)}`);
            const sx0 = sc.box.min.x, sx1 = sc.box.max.x, sz = sc.box.min.z;
            const spots: [string, Vec3][] = [['the west screen: its west end, in the gap to the wall', { x: (sx0 - 21.4) / 2, y: 0, z: sz + 0.3 }]];
            for (let x = sx0 + 0.6; x < sx1 - 0.3; x += (sx1 - sx0 - 1.2) / 5) spots.push([`behind the west screen at x ${f1(x)}`, { x, y: 0, z: sz - 0.7 }]);
            spots.push(['behind the west screen\'s east end', { x: sx1 - 0.4, y: 0, z: sz - 0.7 }], ['past the west screen\'s east end', { x: sx1 + 0.8, y: 0, z: sz + 0.3 }]);
            const ex = ec.box.max.x + 0.7;
            spots.push(['the east screen: past its south end', { x: (ec.box.min.x + ec.box.max.x) / 2, y: 0, z: ec.box.min.z - 0.8 }]);
            for (const z of [ec.box.min.z + 0.5, (ec.box.min.z + ec.box.max.z) / 2, ec.box.max.z - 0.5]) spots.push([`behind the east screen at z ${f1(z + 906)}`, { x: ex, y: 0, z }]);
            spots.push(['the east screen: past its north end', { x: (ec.box.min.x + ec.box.max.x) / 2, y: 0, z: ec.box.max.z + 0.8 }]);
            for (const c of ['whites only', 'the reds alerted to him'] as const)
              for (const [nm, at] of spots) {
                let line: string;
                try {
                  const rs = Array.from({ length: Number(ENV.LW_SEEDS ?? 5) }, (_, i) => patioRun({ mode: 'P1', entry: at.x < 0 ? 'west' : 'east', seed: i + 1, hp: 7, policy: 'stand', at, hold: 60, ...(c === 'whites only' ? { whitesAwakeAtStart: true, reds: [] } : { alertReds: true }) }));
                  const lands: Record<string, number> = {};
                  for (const r of rs) lands[r.firstLander] = (lands[r.firstLander] ?? 0) + 1;
                  const fc = med(rs.map((r) => r.unhurtMax));
                  line = `first cut median ${f1(fc)} max ${f1(Math.max(...rs.map((r) => r.unhurtMax)))} s${fc > 6.5 ? ' — OVER 6.5 s' : ''} | died ${rs.filter((r) => r.died).length}/${rs.length} | first to land ${Object.entries(lands).map(([k, v]) => `${k} ${v}`).join(', ')} | off the spot ≤ ${f2(Math.max(...rs.map((r) => r.standErr)))} m`;
                } catch (err) {
                  line = `${(err as Error).message}`;
                }
                console.log(`FC bb C 2.4 m, ${c.toUpperCase()}: stands ${nm} (${f1(at.x)}, ${f1(at.z + 906)}) | ${line}`);
              }
            const rs = Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: 'shrine', seed: i + 1, hp: 7, idle: 10 }));
            const early = rs.filter((r) => r.alertAt >= 0 && r.alertAt < 10);
            console.log(`FC bb C 2.4 m: RESUMES AT THE FORECOURT SHRINE, stands 10 s | a red alerted within the 10 s in ${early.length}/${rs.length}${early.length ? ` (at ${early.map((r) => f1(r.alertAt)).join(', ')} s)` : ''}`);
            console.log(pLine(`bb C 2.4 m: P1 FROM THE SHRINE (after the 10 s), 7 / 7`, rs));
          } finally {
            BUILT.screenTop = undefined;
          }
        }
      } finally {
        BUILT.on = false;
      }
    }
    if (rows.has('bf')) {
      // THE BUILT FORECOURT (exported from rn/world-palace 2b328959): the re-take, with the where guard on every row
      BUILT.on = true;
      const part = (ENV.LW_BF ?? '1,2,3,4').split(',');
      try {
        if (part.includes('1'))
          for (const hp of [7, 5, 3]) for (const e of ['west', 'east', ...(hp === 7 ? ['shrine'] : [])] as Entry[]) console.log(pLine(`bf (1) BUILT P1, ${e === 'shrine' ? 'RESUMES AT THE FORECOURT SHRINE at full hearts' : `enters at ${hp} / 7, ${e}`}${BUILT.barSlide ? ' [bar slide-off]' : ''}`, Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: e, seed: i + 1, hp }))));
        if (part.includes('2')) {
          const S: [string, Vec3][] = [
            ['behind the west screen (−15.7, 7.0)', { x: -15.7, y: 0, z: 7.0 }], ['behind the east screen (17.0, 12)', { x: 17.0, y: 0, z: 12 }],
            ['behind the west pier (−3.6, 9.3)', { x: -3.6, y: 0, z: 9.3 }], ['behind the east pier (3.6, 9.3)', { x: 3.6, y: 0, z: 9.3 }],
            ['behind the bell (−16.6, 12.0)', { x: -16.6, y: 0, z: 12.0 }],
            ['behind the west pine (−14.42, 16.12)', { x: -14.42, y: 0, z: 16.12 }], ['behind the east pine (14.42, 16.12)', { x: 14.42, y: 0, z: 16.12 }],
            ['beside the basin (−11.5, 25)', { x: -11.5, y: 0, z: 25 }],
            ['lantern post (−12.3, 20): behind it (−13.0, 19.9)', { x: -13.0, y: 0, z: 19.9 }], ['lantern post (12.3, 20): behind it (13.0, 19.9)', { x: 13.0, y: 0, z: 19.9 }],
            ['lantern post (−12.3, 24): behind it (−13.0, 24.1)', { x: -13.0, y: 0, z: 24.1 }], ['lantern post (12.3, 24): behind it (13.0, 24.1)', { x: 13.0, y: 0, z: 24.1 }],
            ['lantern post (−3.5, 14): behind it (−3.78, 13.36)', { x: -3.78, y: 0, z: 13.36 }], ['lantern post (3.5, 14): behind it (3.78, 13.36)', { x: 3.78, y: 0, z: 13.36 }],
            ['beside the SW plinth (−19.6, 1.2)', { x: -19.6, y: 0, z: 1.2 }], ['beside the SE plinth (19.6, 1.2)', { x: 19.6, y: 0, z: 1.2 }],
            ['court SW corner (−20.6, 2.6)', { x: -20.6, y: 0, z: 2.6 }], ['court SE corner (20.6, 2.6)', { x: 20.6, y: 0, z: 2.6 }], ['court NW corner (−20.6, 27.9)', { x: -20.6, y: 0, z: 27.9 }], ['court NE corner (20.6, 27.9)', { x: 20.6, y: 0, z: 27.9 }],
            ['west margin (−20, 11)', { x: -20, y: 0, z: 11 }], ['east margin (20, 11)', { x: 20, y: 0, z: 11 }],
            ['patio SW corner (−11.5, 15.5)', { x: -11.5, y: 0, z: 15.5 }], ['patio SE corner (11.5, 15.5)', { x: 11.5, y: 0, z: 15.5 }], ['patio NW corner (−11.5, 28.4)', { x: -11.5, y: 0, z: 28.4 }], ['patio NE corner (11.5, 28.4)', { x: 11.5, y: 0, z: 28.4 }],
          ];
          for (const [nm, at] of S) {
            let line: string;
            try {
              const rs = Array.from({ length: Number(ENV.LW_SEEDS ?? 5) }, (_, i) => patioRun({ mode: 'P1', entry: at.x < 0 ? 'west' : 'east', seed: i + 1, hp: 7, policy: 'stand', at, hold: 60, whitesAwakeAtStart: true, reds: [] }));
              const lands: Record<string, number> = {};
              for (const r of rs) lands[r.firstLander] = (lands[r.firstLander] ?? 0) + 1;
              const fc = med(rs.map((r) => r.unhurtMax));
              line = `first cut median ${f1(fc)} max ${f1(Math.max(...rs.map((r) => r.unhurtMax)))} s${fc > 6 ? ' — OVER 6 s' : ''} | died ${rs.filter((r) => r.died).length}/${rs.length} | first to land ${Object.entries(lands).map(([k, v]) => `${k} ${v}`).join(', ')} | off the spot ≤ ${f2(Math.max(...rs.map((r) => r.standErr)))} m`;
            } catch (err) {
              line = `${(err as Error).message}`;
            }
            console.log(`FC bf (2) BUILT, THE WHITES ONLY: stands ${nm} | ${line}`);
          }
        }
        if (part.includes('5')) {
          // (5) THE FORECOURT SHRINE: he resumes there at full hearts, facing the patio, and stands 10 s; then P1 from there
          const rs = Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: 'shrine', seed: i + 1, hp: 7, idle: 10 }));
          const early = rs.filter((r) => r.alertAt >= 0 && r.alertAt < 10);
          console.log(`FC bf (5) BUILT: RESUMES AT THE FORECOURT SHRINE, stands 10 s | a red alerted within the 10 s in ${early.length}/${rs.length}${early.length ? ` (at ${early.map((r) => f1(r.alertAt)).join(', ')} s)` : ''}`);
          console.log(pLine(`bf (5) BUILT P1 FROM THE FORECOURT SHRINE (after the 10 s), 7 / 7`, rs));
          console.log(pLine(`bf (5) BUILT P1 FROM THE FORECOURT SHRINE (straight away), 7 / 7`, Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: 'shrine', seed: i + 1, hp: 7 }))));
        }
        if (part.includes('6')) {
          // (6) THE WEST SCREEN: behind it (its south side) along its whole length and at both ends; whites only and all five
          const L0 = builtLevel();
          const scr = westScreen(L0);
          const sx0 = scr.box.min.x, sx1 = scr.box.max.x, sz = scr.box.min.z;
          console.log(`FC bf (6) BUILT: THE WEST SCREEN as loaded: x ${f2(sx0)}…${f2(sx1)} at z ${f2(sz + 906)}…${f2(scr.box.max.z + 906)} (stretched)`);
          const spots: [string, Vec3][] = [['west end, in the gap to the west wall', { x: (sx0 - 21.4) / 2, y: 0, z: sz + 0.3 }]];
          for (let x = sx0 + 0.6; x < sx1 - 0.3; x += Math.max(1.5, (sx1 - sx0 - 1.2) / 5)) spots.push([`behind it at x ${f1(x)}`, { x, y: 0, z: sz - 0.7 }]);
          spots.push([`behind its east end`, { x: sx1 - 0.4, y: 0, z: sz - 0.7 }], [`past its east end`, { x: sx1 + 0.8, y: 0, z: sz + 0.3 }]);
          for (const c of ['whites only', 'all five', 'all five, the reds alerted to him'] as const)
            for (const [nm, at] of spots) {
              let line: string;
              try {
                const rs = Array.from({ length: Number(ENV.LW_SEEDS ?? 5) }, (_, i) => patioRun({ mode: 'P1', entry: 'west', seed: i + 1, hp: 7, policy: 'stand', at, hold: 60, ...(c === 'whites only' ? { whitesAwakeAtStart: true, reds: [] } : {}), ...(c === 'all five, the reds alerted to him' ? { alertReds: true } : {}) }));
                const lands: Record<string, number> = {};
                for (const r of rs) lands[r.firstLander] = (lands[r.firstLander] ?? 0) + 1;
                const fc = med(rs.map((r) => r.unhurtMax));
                line = `first cut median ${f1(fc)} max ${f1(Math.max(...rs.map((r) => r.unhurtMax)))} s${fc > 6 ? ' — OVER 6 s' : ''} | died ${rs.filter((r) => r.died).length}/${rs.length} | first to land ${Object.entries(lands).map(([k, v]) => `${k} ${v}`).join(', ')}${c !== 'whites only' ? ` | reds alerted ${rs.filter((r) => r.redsAlerted).length}/${rs.length}` : ''} | off the spot ≤ ${f2(Math.max(...rs.map((r) => r.standErr)))} m`;
              } catch (err) {
                line = `${(err as Error).message}`;
              }
              console.log(`FC bf (6) BUILT, ${c.toUpperCase()}: stands ${nm} (${f1(at.x)}, ${f1(at.z)}) | ${line}`);
            }
        }
        if (part.includes('7')) {
          // (7) THE WAYS from the west gap to the patio, and their widths (free ground at body height; see wayWidth)
          const L0 = builtLevel();
          const scr = westScreen(L0);
          const sx0 = scr.box.min.x, sx1 = scr.box.max.x, zs0 = scr.box.min.z, zs1 = scr.box.max.z;
          const gap: [number, number] = [-20.6, 4.5], patio: [number, number] = [0, 16];
          const ways: [string, [number, number], [number, number], [number, number, number, number][]][] = [
            ['round the west screen\'s EAST end', gap, patio, [[-21.5, zs0 - 0.3, sx0, zs1 + 0.3]]],
            ['by the west screen\'s WEST end (between it and the west wall)', gap, patio, [[sx1, zs0 - 0.3, 22.5, zs1 + 0.3]]],
            ['along the SOUTH WALL to the east side (south of the garden)', gap, [19, 4], [[-0.15, 2.2, 0.15, 30]]],
            ['through the ruined gate (between the piers)', [0, 6], patio, [[-22.5, 10, -3.0, 11.5], [3.0, 10, 22.5, 11.5]]],
            ['round the WEST pier', [0, 6], patio, [[-3.0, 9, 22.5, 12.5]]],
            ['round the EAST pier', [0, 6], patio, [[-22.5, 9, 3.0, 12.5]]],
            ['from the shrine to the patio', [-19.5, 3.5], patio, []],
          ];
          // the entries themselves, as built: the west gap and the east doorway (their openings in the wall)
          const opening = (x: number, zLo: number, zHi: number) => {
            const wl = L0.solids.filter((q) => q.box.min.x <= x + 0.3 && q.box.max.x >= x - 0.3 && q.box.max.y > 1.7 && q.box.min.y < 0.4);
            const below = Math.max(...wl.filter((q) => q.box.max.z <= zLo + 0.6).map((q) => q.box.max.z));
            const above = Math.min(...wl.filter((q) => q.box.min.z >= zHi - 0.6).map((q) => q.box.min.z));
            return { w: above - below, z0: below + 906, z1: above + 906 };
          };
          const wg = opening(-21.7, 3.0, 6.0), ed = opening(21.7, 11.5, 16.5);
          console.log(`FC bf (7) BUILT: THE WEST GAP itself ${f2(wg.w)} m (z ${f1(wg.z0)}…${f1(wg.z1)}) | THE EAST DOORWAY itself ${f2(ed.w)} m (z ${f1(ed.z0)}…${f1(ed.z1)})`);
          for (const [nm, a, b, fb] of ways) {
            const w = wayWidth(L0, a, b, fb);
            console.log(`FC bf (7) BUILT: THE WAY ${nm} | width ${f2(w.width)} m at its narrowest, at (${f1(w.at[0])}, ${f1(w.at[1] + 906)}) stretched${w.width < 5 ? ' — UNDER 5 m' : ''}`);
          }
        }
        if (part.includes('3'))
          for (const [nm, at, r] of [['the east pier', [3.6, 10.75], 1.6], ['the lantern post (3.5, 14)', [3.5, 14], 1.0], ['the east pine', [13.5, 16.5], 1.3]] as [string, [number, number], number][]) {
            const rs = Array.from({ length: SEEDS }, (_, i) => trunkChase(i + 1, at, r));
            console.log(`FC bf (3) BUILT: A RED CHASES HIM ROUND ${nm}, 20 s | its attack tells median ${f1(med(rs.map((q) => q.tells)))} min ${Math.min(...rs.map((q) => q.tells))} | longest gap median ${f1(med(rs.map((q) => q.maxGap)))} max ${f1(Math.max(...rs.map((q) => q.maxGap)))} s | hits landed median ${f1(med(rs.map((q) => q.hits)))} | stalled ≥ 1 s (> 2 m from him) total ${f1(rs.reduce((a, q) => a + q.stallS, 0))} s over ${rs.length} | not alert ${f1(rs.reduce((a, q) => a + q.lostSight, 0))} s`);
          }
        if (part.includes('4'))
          for (const e of ['west', 'east'] as Entry[]) {
            const rs = Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: e, seed: i + 1, hp: 7, policy: 'assassinate' }));
            console.log(pLine(`bf (4) BUILT P1 GOES FOR THE WAITING WHITES, 7 / 7, ${e}`, rs) + ` | whites down before the reds ${rs.reduce((a, r) => a + r.whitesDownBeforeReds, 0)} | assassinations ${rs.reduce((a, r) => a + r.assassinations, 0)} | sprung by his blow ${rs.filter((r) => r.springBy === 'hit').length}`);
            const ss = Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: e, seed: i + 1, hp: 7, policy: 'shuriken' }));
            console.log(pLine(`bf (4) BUILT P1 SHURIKEN FROM THE GATE, then fights, 7 / 7, ${e}`, ss) + ` | the shuriken hit ${ss.filter((r) => r.shurikenHitWhite).length}/${ss.length} | sprung by it ${ss.filter((r) => r.springBy === 'hit').length}`);
          }
      } finally {
        BUILT.on = false;
      }
    }
    if (rows.has('tr')) {
      // THE TWO TREES (the east screen at 6 m, b2): (1) P1 with and without the trees, per seed; (2) the four new spots;
      // (3) a red chasing him round a trunk; (4) the trunk itself
      const B2 = { pieces: { 'east screen base': FC_SCREEN_B2 }, extra: [] as [number, number, number, number, number][] };
      const set = (trees: boolean) => { FC_PIECE_OVR.pieces = { ...B2.pieces }; FC_PIECE_OVR.extra = []; FC_PIECE_OVR.trunks = trees ? [...FC_TREES] : []; };
      if (!ENV.LW_TR || ENV.LW_TR.includes('1'))
        for (const hp of [7, 5])
          for (const e of ['west', 'east'] as Entry[]) {
            set(false);
            const base = Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: e, seed: i + 1, hp }));
            set(true);
            const rs = Array.from({ length: SEEDS }, (_, i) => patioRun({ mode: 'P1', entry: e, seed: i + 1, hp }));
            const moved = rs.map((r, i) => ({ seed: i + 1, a: base[i].lost, b: r.lost, da: base[i].died, db: r.died })).filter((q) => q.a !== q.b || q.da !== q.db);
            console.log(pLine(`tr (1) P1 WITH THE TREES, enters at ${hp} / 7, ${e}`, rs) + ` || without: median ${f1(med(base.map((r) => r.lost)))} worst ${Math.max(...base.map((r) => r.lost))} deaths ${base.filter((r) => r.died).length} || seeds that moved: ${moved.map((q) => `${q.seed}: ${q.a}→${q.b}${q.db !== q.da ? (q.db ? ' DIED' : ' lived') : ''}`).join(', ') || 'none'}`);
          }
      if (!ENV.LW_TR || ENV.LW_TR.includes('2')) {
        set(true);
        const spots: [string, Vec3][] = [];
        for (const [tx, tz] of FC_TREES) {
          const dx = tx - 0, dz = tz - 22, l = Math.hypot(dx, dz);
          spots.push([`behind the ${tx < 0 ? 'west' : 'east'} tree from the patio's centre (${(tx + (dx / l) * 0.9).toFixed(2)}, ${(tz + (dz / l) * 0.9).toFixed(2)})`, { x: tx + (dx / l) * 0.9, y: 0, z: tz + (dz / l) * 0.9 }]);
          spots.push([`between the ${tx < 0 ? 'west' : 'east'} tree and (${Math.sign(tx) * 12}, 17): (${((tx + Math.sign(tx) * 12) / 2).toFixed(2)}, ${((tz + 17) / 2).toFixed(2)})`, { x: (tx + Math.sign(tx) * 12) / 2, y: 0, z: (tz + 17) / 2 }]);
        }
        for (const [nm, at] of spots)
          for (const c of ['c1', 'c2'] as const) {
            // (behind the east tree: in from the WEST — the east entry's straight line runs into the east screen)
            const ent: Entry = at.x < 0 || nm.startsWith('behind the east') ? 'west' : 'east';
            const rs = Array.from({ length: Number(ENV.LW_SEEDS ?? 5) }, (_, i) => patioRun({ mode: 'P1', entry: ent, seed: i + 1, hp: 7, policy: 'stand', at, hold: 60, whitesAwakeAtStart: c === 'c2', reds: c === 'c2' ? [] : PATIO_REDS }));
            const lands: Record<string, number> = {};
            for (const r of rs) lands[r.firstLander] = (lands[r.firstLander] ?? 0) + 1;
            console.log(`FC tr (2) [in from the ${ent}] ${c === 'c1' ? 'ALL FIVE (P1)' : 'THE WHITES ONLY'}: stands ${nm} | first cut / longest unhurt median ${f1(med(rs.map((r) => r.unhurtMax)))} max ${f1(Math.max(...rs.map((r) => r.unhurtMax)))} s | died ${rs.filter((r) => r.died).length}/${rs.length} reds alerted ${rs.filter((r) => r.redsAlerted).length} | first to land ${Object.entries(lands).map(([k, v]) => `${k} ${v}`).join(', ')} | off the spot ≤ ${f2(Math.max(...rs.map((r) => r.standErr)))} m`);
          }
      }
      if (!ENV.LW_TR || ENV.LW_TR.includes('3')) {
        set(true);
        for (const t of FC_TREES) {
          const rs = Array.from({ length: SEEDS }, (_, i) => trunkChase(i + 1, t));
          console.log(`FC tr (3) A RED CHASES HIM ROUND THE ${t[0] < 0 ? 'WEST' : 'EAST'} TRUNK, 20 s | its attack tells median ${f1(med(rs.map((r) => r.tells)))} min ${Math.min(...rs.map((r) => r.tells))} | longest gap between them median ${f1(med(rs.map((r) => r.maxGap)))} max ${f1(Math.max(...rs.map((r) => r.maxGap)))} s | hits landed median ${f1(med(rs.map((r) => r.hits)))} | stalled (≥ 1 s still, > 2 m from him) total ${f1(rs.reduce((a, r) => a + r.stallS, 0))} s over ${rs.length} runs | not alert ${f1(rs.reduce((a, r) => a + r.lostSight, 0))} s`);
        }
      }
      if (!ENV.LW_TR || ENV.LW_TR.includes('4')) {
        set(true);
        for (const how of ['jump', 'doubleJump', 'runUp', 'runUpDouble', 'runUpKick', 'phase'] as const) {
          const t = Array.from({ length: 20 }, (_, k) => trunkTry(how, k, FC_TREES[1]));
          console.log(`FC tr (4) THE TRUNK, ${how}: stood on it ${t.filter((q) => q.got).length}/20 | grabbed (ledge hang / climb) ${t.filter((q) => q.hung).length} | wall-ran ON THE STEM (within 1 m) ${t.filter((q) => q.wallRan).length} | sprang off it ${t.filter((q) => q.kicked).length} | highest feet within 1 m of the stem median ${f2(med(t.map((q) => q.maxY)))} max ${f2(Math.max(...t.map((q) => q.maxY)))} m | (a wall run elsewhere: ${t.filter((q) => q.wallElsewhere).length}/20)`);
        }
      }
      FC_PIECE_OVR.pieces = {};
      FC_PIECE_OVR.extra = [];
      FC_PIECE_OVR.trunks = [];
    }
    if (rows.has('g3'))
      for (const e of ['west', 'east'] as Entry[]) {
        const rs = Array.from({ length: SEEDS }, (_, i) => guardWatchRun(e, i + 1));
        const alive = rs.filter((r) => !r.died);
        console.log(`FC g3 GUARD THEN WATCH, 7 / 7, ${e} | deaths ${rs.filter((r) => r.died).length}/${rs.length} (in the guard ${rs.filter((r) => r.died === 'guard').length}, in the watch ${rs.filter((r) => r.died === 'watch').length}) timeouts ${rs.filter((r) => r.timedOut).length} | pips lost at the end of the guard median ${f1(med(rs.map((r) => r.lostGuard)))} worst ${Math.max(...rs.map((r) => r.lostGuard))} | at the end of the watch median ${f1(med(rs.map((r) => r.lostTotal)))} worst ${Math.max(...rs.map((r) => r.lostTotal))} | s guard median ${f1(med(rs.filter((r) => r.secsGuard >= 0).map((r) => r.secsGuard)))} watch median ${f1(med(rs.filter((r) => r.secsWatch >= 0).map((r) => r.secsWatch)))} | watch sprung ${rs.filter((r) => r.sprung).length} | survivors' pips left median ${f1(med(alive.map((r) => 7 - r.lostTotal)))} min ${Math.min(...alive.map((r) => 7 - r.lostTotal))}`);
      }
    if (rows.has('g4'))
      // the fairness case on ORDINARY GROUND: an idle stander in the open court (bare) and among the pieces, N 3 / 4 / 5
      for (const n of [3, 4, 5])
        for (const pieces of [false, true]) {
          const rs = runs((s) => fcRun(n, 7, 7, s, 'wall', 'west', pieces, { at: { x: 0, y: 0, z: 13 }, yaw: 0, top: 99, hold: 40, fromSpring: true, stand: true }));
          console.log(rowLine(`FC g4 IDLE STANDER on the floor at the gate, N ${n}, ${pieces ? 'pieces' : 'bare'}`, rs));
        }
    if (rows.has('f5')) {
      const out: RunOut[] = [];
      for (let s = 1; s <= SEEDS; s++) {
        const L = (A.buildJourney as (seed: number) => Level)(1);
        const g = L.spawns.enemies.filter((e) => e.groupId === 260);
        const at = g[0].ambush!.at;
        const path = ['snow-road', 'snow-road-narrows-1', 'snow-road-2'].flatMap((id) => (L.paths ?? []).find((p) => p.id === id)!.points); // (the road through F1's trigger)
        let k = 0;
        let bd = Infinity;
        path.forEach((q, i) => {
          const d = Math.hypot(q.x - at.x, q.z - at.z);
          if (d < bd) { bd = d; k = i; }
        });
        let j = k;
        while (j > 0 && Math.hypot(path[j].x - at.x, path[j].z - at.z) < 15) j--;
        const start = { ...path[j], y: path[j].y + 0.05 };
        out.push(runOne({ level: L, start, route: [...path.slice(j + 1, k + 1).map((q) => ({ ...q })), { ...at }], maxHp: 7, hp: 7, seed: s, policy: 'fighter', group: (sim) => sim.actors.filter((a) => (a as B).groupId === 260), only: (a) => (a as B).groupId === 260 }));
      }
      console.log(rowLine('(5) ROAD: journey seed 1, F1 (group 260, pursue as authored), fighter 7 / 7', out));
    }
  });
});
