// THE AUDIENCE HALL BY ITS NEW DOOR (`HALL_FIRST_ON`): who notices him, who answers a throw from outside, who heals. Only the hall's two are
// there, the red 3021 (group 508) and the heavy 3020 (521); groups 500 to 502 count as beaten. Every run starts up to 0.4 m off its place and
// sets off up to 2 s late, by the seed; his inputs come 0 to 3 frames late.
//   NOTICED: in by the door at a walk (3.5 m/s, a half-pushed stick), a sprint, crouched along the west and the east wall, the red facing east (as
//     built), west and south. He never attacks. Until he is within the silent kill's reach of the red, 30 s at most.
//   THROWN: he stands in the door, outside it or on the landing and throws at one of the two whenever he can (the game's throw, aimed by its camera).
//     15 s from each one's first hit: has it begun an attack, or left his line for 3 s in a row? (watched 3 s longer, so that the last such
//     stretch can prove itself). A shuriken the heavy's guard turns away counts as a hit here: it wakes him, but costs him nothing.
//   HEALING: one hit (odd seeds) or two, out of sight, back T s after leaving. THE CODE HAS NO RULE THAT HEALS A BLADE OR A WAITING HEAVY with time:
//     a heavy is made whole by `resetPost` alone (his boss's reset; the player's respawn gives him back the health he had), a blade by nothing.
//     Printed, not judged (the lead, 2026-12-23: an ordinary red or heavy keeps his wounds).
// Rows only under MEASURE=1. HALL_SEEDS=20  HALL_FROM=1  HALL_TRACE=1 (one line a second)  PC_LENS=1 (the game's camera, `lens.testkit.ts`)
// MEASURE=1 PC_LENS=1 npx vitest run src/mechanics/combat/palaceHallDoor.measure.test.ts --maxWorkers=1 -t THROWN
import { describe, expect, it } from 'vitest';
import type { Action, Actor, EnemySpawn, InputState, Level } from '../../core/contract';
import { BODY_SIZE, FIXED_DT } from '../../core/contract';
import { BarredGates } from '../../core/barredGates';
import { ThirdPersonCamera } from '../../core/camera';
import { scriptedInput } from '../../core/input';
import { Rng, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { HALL_FIRST_ON, hallIsFirst } from '../../world/journey/palace/hallIsFirst';
import { angleTo, chestOf } from '../shared/targeting';
import { COMBAT, MOVE } from '../shared/tuning';
import { GameEye } from './fighter';
import { CAMERA_LINE } from './lens.testkit';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const ENV = ((globalThis as B).process?.env ?? {}) as Record<string, string | undefined>;
type XZ = [number, number];
type Facing = 'east' | 'west' | 'south';
type Way = 'walk' | 'run' | 'crouched, west wall' | 'crouched, east wall';
type Place = 'door' | 'outside' | 'landing';

const RED = 3021, HEAVY = 3020, IDS = [RED, HEAVY], GROUPS = [508, 521], BEATEN = [500, 501, 502], HEARTS = 7;
const YAW: Record<Facing, number> = { east: Math.PI / 2, west: -Math.PI / 2, south: Math.PI };
const WAYS: Way[] = ['walk', 'run', 'crouched, west wall', 'crouched, east wall'];
const START: XZ = [-37.5, 826], INSIDE: XZ = [-37.5, 834.75], RED_AT: XZ = [-38, 845], HIDE: XZ = [-33, 824.5], FLOOR_AT: XZ = [-35, 845];
const PLACES: Record<Place, XZ> = { door: [-37.5, 832.2], outside: [-37.5, 829.5], landing: [-30, 834.75] };
/** the landing (`GARDEN.w5`) from above */
const LANDING = { x0: -32, x1: -29, z0: 833, z1: 836.5 };
/** heights are looked for from under the door's lintel (72.5) */
const FROM_Y = 72;
/** the start's shift (m), the latest setting off (s) */
const OFF_M = 0.4, OFF_S = 2;
/** NOTICED: s; s he goes on, in reach, for the prompt to come; the stick of a walk; m to a point of his way */
const NOTICED_S = 30, PROMPT_S = 0.5, WALK_PUSH = 0.45, ARRIVE = 0.35, ARRIVE_RUN = 0.7;
/** held up: less than HELD_M in HELD_S; then so long to the side */
const HELD_M = 0.3, HELD_S = 1, ASIDE_S = 0.4;
/** THROWN: s to wait for a line (and after his first throw for a hit); the window, a stretch out of his line that counts; s down on the floor after it */
const LINE_S = 8, WINDOW_S = 15, OUT_S = 3, DOWN_S = 15;
/** s between two presses, rad off its chest at which he throws, m that are standing still */
const PRESS_S = 0.35, AIMED = 0.035, STILL_M = 0.3;
/** HEALING: s after leaving; the brief's bar; s he waits for a second hit, and for a throw to arrive; s watched after he is back */
const BACK_S = [2, 4, 5.5, 7, 15], WHOLE_S = 6, SECOND_S = 4, FLY_S = 1, AFTER_S = 4, HEAL_SEEDS = 10;
const ATTACKS = new Set<string>(['windup', 'attack', 'throw', 'slam', 'sweep', 'thrust', 'shove', 'rush', 'chargeWindup', 'chargeSpin']);
const REST = new ThirdPersonCamera().pitch;

const live = (a: Actor) => a.hp() > 0;
const flat = (p: { x: number; z: number }, q: { x: number; z: number }) => Math.hypot(p.x - q.x, p.z - q.z);
const far = (p: Vec3, q: Vec3) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
const yawTo = (p: { x: number; z: number }, to: XZ) => Math.atan2(to[0] - p.x, to[1] - p.z);
const off = (p: { x: number; z: number }, to: XZ) => Math.hypot(to[0] - p.x, to[1] - p.z);
const p1 = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const num = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-');
const yes = (b: boolean) => (b ? 'yes' : 'no');
const med = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); return !s.length ? NaN : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const busy = (a: Actor) => { const v = a.view(); return !!v.telegraph || ATTACKS.has(v.anim); };
const roleOf = (a: Actor): string => { const d = (a as B).debug(); return d.role ?? `${d.action}${d.attack ? ` ${d.attack}` : ''}`; };
/** a bar of `k` in 20, for `n` runs */
const need = (k: number, n: number) => Math.ceil((k * n) / 20 - 1e-9);
const bar = (ok: boolean) => (ok ? 'held' : 'MISSED');

let built: Level | null = null;
/** The level with the hall before the lane, built once; the switch is put back. */
function level(): Level {
  if (built) return built;
  const was = HALL_FIRST_ON.on;
  HALL_FIRST_ON.on = true;
  try { built = buildJourney(1); } finally { HALL_FIRST_ON.on = was; }
  if (!hallIsFirst(built)) throw new Error('the hall is not before the lane on this level');
  const ph = new PhysicsWorld(structuredClone(built)), at = ([x, z]: XZ) => ph.groundHeight(x, z, FROM_Y).y;
  console.log([
    'PCD3 GROUND', CAMERA_LINE, ...(Object.keys(PLACES) as Place[]).map((p) => `${p} (${PLACES[p].join(', ')}) ${num(at(PLACES[p]), 2)}`), `the floor ${num(at(FLOOR_AT), 2)}`,
    `the landing's flight at x -35.5 to -31.5, z 834.75: ${[-35.5, -35, -34, -33, -32.2, -31.5].map((x) => num(at([x, 834.75]), 2)).join(' ')}`,
    ...IDS.map((id) => { const e = built!.spawns.enemies.find((q) => q.id === id); return e ? `${id} group ${e.groupId} at ${p1(e.pos)} yaw ${num(e.yaw, 2)}` : `${id} MISSING`; }),
    ...WAYS.map((w) => `${w}: ${blocked(ph, w)}`),
  ].join(' | '));
  return built;
}
/** Every 0.1 m of a way (the red facing east): room for his body, and no step over the player's. */
function blocked(ph: PhysicsWorld, way: Way): string {
  const pts: XZ[] = [START, ...route(way, 'east')], bad: string[] = [];
  let y = ph.groundHeight(START[0], START[1], FROM_Y).y;
  for (let k = 1; k < pts.length; k++) {
    const [a, b] = [pts[k - 1], pts[k]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1);
    for (let j = 1; j <= n; j++) {
      const x = a[0] + ((b[0] - a[0]) * j) / n, z = a[1] + ((b[1] - a[1]) * j) / n, g = ph.groundHeight(x, z, FROM_Y).y;
      if (Math.abs(g - y) > MOVE.stepHeight || !fits(ph, x, g, z)) bad.push(`(${x.toFixed(1)}, ${z.toFixed(1)}) ground ${num(g, 2)}`);
      y = g;
    }
  }
  return bad.length ? `BLOCKED at ${bad.length} places, first ${bad[0]}` : `free, ${pts.slice(1).map((q) => `(${q.join(', ')})`).join(' ')}`;
}
/** (from a step's height up: a stair's next tread is no wall) */
const fits = (ph: PhysicsWorld, x: number, y: number, z: number) => {
  const r = BODY_SIZE.player.radius - 0.02;
  return ph.isFree({ min: { x: x - r, y: y + MOVE.stepHeight, z: z - r }, max: { x: x + r, y: y + BODY_SIZE.player.height, z: z + r } });
};

/** His way to the red (its last leg, to the red itself, is walked to where it is). THE EAST WALL: the landing and its flight fill the south-east corner,
 *  x -35.3 to -29, so he goes round them, 0.7 m off their north face, and is at the wall from z 837.2 on; there he passes 1.4 m from the heavy. */
function route(way: Way, facing: Facing): XZ[] {
  if (way === 'walk' || way === 'run') return [INSIDE];
  const west = way === 'crouched, west wall', x = west ? -40.4 : -29.6;
  // (level with its back where that is to this wall; facing south from 2 m behind it; else level with its near side, before he is in its view)
  const z = RED_AT[1] + (facing === 'south' ? 2 : (facing === 'east') === west ? 0 : -2.5);
  return west ? [[-37.5, 830.5], [-38.7, 833.4], [x, 834.8], [x, z]] : [[-37.5, 830.5], [-37, 834.5], [-36, 837.2], [x, 837.2], [x, z]];
}

interface World {
  sim: Sim;
  player: B;
  red: Actor;
  heavy: Actor;
  both: Actor[];
  eye: GameEye;
  lag: number;
  /** when he sets off, sim s */
  go: number;
  him(): Vec3;
  /** one step; the input goes in `lag` frames late */
  step(i: InputState | null): void;
  /** the camera on its chest */
  aim(at: Actor, pressed?: Action[]): InputState;
  clear(at: Actor): boolean;
  aimed(at: Actor): boolean;
  setDown(at: XZ, look: Actor): void;
  floorAt(at: XZ): number;
  trace(what: string): void;
  warnings: string[];
}
function world(name: string, at: XZ, look: XZ, seed: number, full: boolean, facing: Facing = 'east'): World {
  const L = structuredClone(level()), rng = new Rng(seed), a = rng.next() * 2 * Math.PI, d = OFF_M * Math.sqrt(rng.next()), late = rng.next() * OFF_S;
  L.spawns.enemies = L.spawns.enemies.map((e): EnemySpawn => (e.id === RED && facing !== 'east' ? { ...e, yaw: YAW[facing] } : e));
  const sim = new Sim(L, { activation: true }), ph = sim.physics, floorAt = ([x, z]: XZ) => ph.groundHeight(x, z, FROM_Y).y;
  // (a shift that would put him off the landing or into a wall is halved until he has room)
  let dx = d * Math.sin(a), dz = d * Math.cos(a);
  for (let k = 0; k < 5 && (Math.abs(floorAt([at[0] + dx, at[1] + dz]) - floorAt(at)) > 0.2 || !fits(ph, at[0] + dx, floorAt(at), at[1] + dz)); k++) { dx /= 2; dz /= 2; }
  const from: XZ = [at[0] + dx, at[1] + dz];
  L.spawns.player = { x: from[0], y: floorAt(from), z: from[1] };
  L.spawns.playerYaw = yawTo(L.spawns.player, look);
  const player = components.createPlayer(sim, L) as unknown as Actor & B, warnings: string[] = [];
  const opened = (L.barredGates ?? []).filter((g) => g.groups.every((q) => BEATEN.includes(q))).map((g) => g.id);
  const gates = new BarredGates(sim, { opened, warn: (m) => warnings.push(`${sim.time.toFixed(1)} s: ${m}`) });
  components.spawnSome(sim, L, L.spawns.enemies.filter((e) => GROUPS.includes(e.groupId)));
  gates.restore();
  const both = IDS.map((id) => { const q = sim.actors.find((e) => e.id === id); if (!q) throw new Error(`no ${id} in the level`); return q; });
  if (sim.actors.length !== 3) throw new Error(`groups ${GROUPS.join(', ')} are not the two: ${sim.actors.map((e) => e.id).join(', ')}`);
  const eye = new GameEye(ph, player, L.spawns.playerYaw), h = player.health as { hp: number; max: number }, lag = Math.floor(new Rng(seed * 7919 + 17).next() * 4);
  h.max = h.hp = HEARTS;
  const queued: (InputState | null)[] = [], him = (): Vec3 => player.pos;
  let n = 0;
  const say = (what: string) => { if (ENV.HALL_TRACE === '1') console.log(`PCDT ${name} seed ${seed} | ${num(sim.time)} s | ${what}`); };
  return {
    sim, player, red: both[0], heavy: both[1], both, eye, lag, go: late, him, floorAt, warnings, trace: say,
    step(i) {
      queued.push(i);
      let q = queued.length > lag ? queued.shift()! : null;
      try { q = eye.see(q); } catch (e) {
        // (thrown far off by a blow, the camera a moment behind: it is set behind him again)
        if (!(e instanceof Error) || !e.message.startsWith('CAMERA GUARD')) throw e;
        eye.cam.snap(him(), eye.cam.yaw);
        q = eye.see(null);
      }
      sim.step(q, FIXED_DT);
      gates.step();
      if (full && player.alive()) h.hp = h.max;
      if (n++ % 60 === 0) say(`he ${p1(him())} ${h.hp} hearts | ${both.map((e) => `${e.id} ${p1(e.pos)} ${live(e) ? e.awareness() : 'DEAD'} ${roleOf(e)} ${num(e.hp())} of ${e.maxHp()}`).join(' | ')}`);
    },
    aim(to, pressed = []) {
      // (the camera sits on the line from its shoulder point, so that line is laid through the chest)
      const c = eye.cam.target, q = chestOf(to), v = { x: q.x - c.x, y: q.y - c.y, z: q.z - c.z }, i = scriptedInput([], pressed, [], Math.atan2(v.x, v.z));
      i.cameraPitch = Math.asin(v.y / (Math.hypot(v.x, v.y, v.z) || 1)) - REST;
      return i;
    },
    clear: (to) => ph.lineOfSight(chestOf(player), chestOf(to)),
    aimed: (to) => angleTo(eye.cam.position, eye.cam.forward(), chestOf(to)) < AIMED,
    setDown(to, at2) {
      const yaw = yawTo({ x: to[0], z: to[1] }, [at2.pos.x, at2.pos.z]);
      player.teleport({ x: to[0], y: floorAt(to) + 0.02, z: to[1] }, sim.context(scriptedInput(), FIXED_DT), yaw);
      eye.cam.snap(him(), yaw);
      queued.length = 0;
      say(`SET DOWN at ${p1(him())}`);
    },
  };
}
/** Forward along `yaw`, the camera looking that way. */
function along(yaw: number, down: Action[] = [], push = 1): InputState {
  const i = scriptedInput(['forward', ...down], [], [], yaw);
  i.move = { x: 0, y: push };
  return i;
}

// ——— ROW 1
interface Moment { s: number; at: Vec3; dist: number; reason: string }
type Seen = Partial<Record<'suspicious' | 'alert', Moment>>;
interface Noticed { seed: number; end: '' | 'in reach' | 'time over' | 'died'; s: number; where: Vec3; seen: Record<number, Seen>; prompt: boolean; quiet: boolean; before: boolean; held: string[]; loud: number }
function noticed(facing: Facing, way: Way, seed: number): Noticed {
  const w = world(`NOTICED ${facing}, ${way}`, START, INSIDE, seed, false, facing), { sim, red, him } = w, crouched = way.startsWith('crouched');
  const o: Noticed = { seed, end: '', s: 0, where: { ...him() }, seen: { [RED]: {}, [HEAVY]: {} }, prompt: false, quiet: false, before: false, held: [], loud: 0 };
  sim.events.on('awareness', (e) => {
    const a = w.both.find((q) => q.id === e.enemyId);
    if (!a || (e.level !== 'suspicious' && e.level !== 'alert') || o.seen[a.id][e.level]) return;
    o.seen[a.id][e.level] = { s: sim.time - w.go, at: { ...him() }, dist: far(a.pos, him()), reason: e.reason ?? '?' };
    w.trace(`${a.id} ${e.level} (${e.reason ?? '?'}), he at ${p1(him())}`);
  });
  const pts = route(way, facing), arrive = way === 'run' ? ARRIVE_RUN : ARRIVE;
  const down: Action[] = crouched ? ['sneak'] : way === 'run' ? ['sprint'] : [], push = way === 'walk' ? WALK_PUSH : 1;
  let leg = 0, reached = -1, mark = { ...him(), t: 0 }, aside = -1, side = 1;
  while (!o.end) {
    const t = sim.time, s = t - w.go;
    if (s < 0) { w.step(null); mark = { ...him(), t: sim.time }; continue; }
    while (leg < pts.length && off(him(), pts[leg]) < arrive) leg++;
    const to: XZ = leg < pts.length ? pts[leg] : [red.pos.x, red.pos.z];
    if (flat(mark, him()) >= HELD_M) mark = { ...him(), t };
    else if (t - mark.t >= HELD_S) { o.held.push(`${p1(him())} ${num(s)} s`); side = -side; aside = t + ASIDE_S; mark = { ...him(), t }; }
    w.step(along(yawTo(him(), to) + (t < aside ? (side * Math.PI) / 2 : 0), down, push));
    if (crouched && !w.player.stealth().sneaking) o.loud += FIXED_DT;
    const now = sim.time - w.go;
    if (reached < 0) {
      o.s = now;
      o.where = { ...him() };
      if (!w.player.alive()) { o.end = 'died'; o.before = !!o.seen[RED].alert; }
      else if (flat(him(), red.pos) <= COMBAT.assassinBehindRange && Math.abs(him().y - red.pos.y) <= COMBAT.assassinLevelTolerance) {
        reached = now;
        o.before = !!o.seen[RED].alert;
        o.quiet = !o.before && !o.seen[HEAVY].alert;
      } else if (now >= NOTICED_S) { o.end = 'time over'; o.before = !!o.seen[RED].alert; }
    }
    // (the prompt is worked out a step after he is there, from his state before it: he goes on for a moment)
    if (reached >= 0) {
      o.prompt = w.player.hud().prompt === 'Assassinate';
      if (o.prompt || now - reached >= PROMPT_S || !w.player.alive()) o.end = 'in reach';
    }
  }
  return o;
}
const moment = (m?: Moment) => (m ? `${num(m.s)} s (${m.reason}) he at ${p1(m.at)}, ${num(m.dist)} m` : 'never');
const firstOf = (q: Seen): Moment | undefined => [q.suspicious, q.alert].filter((m): m is Moment => !!m).sort((a, b) => a.s - b.s)[0];
const noticedLine = (name: string, r: Noticed) => [
  `PCD3 NOTICED | ${name} | seed ${r.seed}`, `${r.end.toUpperCase()} at ${num(r.s)} s, ${p1(r.where)}`, ...IDS.flatMap((id) => [`${id} suspicious ${moment(r.seen[id].suspicious)}`, `alert ${moment(r.seen[id].alert)}`]),
  `prompt ${yes(r.prompt)}`, `in reach with neither alert ${yes(r.end === 'in reach' && r.quiet)}`, `held up ${r.held.length}${r.held.length ? ` (${r.held.slice(0, 3).join('; ')})` : ''}`, `not sneaking ${num(r.loud)} s`,
].join(' | ');
/** the run's judged answer */
const good = (way: Way, r: Noticed) => (way === 'walk' || way === 'run' ? r.before : r.end === 'in reach' && r.quiet);
function noticedSum(name: string, way: Way, rs: Noticed[]): string {
  const loud = way === 'walk' || way === 'run', ok = rs.filter((r) => good(way, r)).length, bad = rs.filter((r) => !good(way, r)), want = need(loud ? 18 : 10, rs.length);
  const of = (id: number, how: 'suspicious' | 'alert') => { const ms = rs.map((r) => r.seen[id][how]).filter((m): m is Moment => !!m); return `${how} ${ms.length}, median ${num(med(ms.map((m) => m.s)))} s ${num(med(ms.map((m) => m.dist)))} m`; };
  const first = (id: number) => { const ms = rs.map((r) => firstOf(r.seen[id])).filter((m): m is Moment => !!m); return `first notice median ${num(med(ms.map((m) => m.dist)))} m at ${num(med(ms.map((m) => m.s)))} s`; };
  return [
    `PCD3 SUM NOTICED | ${name}`, `${loud ? '3021 alert before he is in reach' : 'in reach with neither alert'} ${ok} of ${rs.length}, wanted ${want}${loud ? '' : ' on one wall at least'}: ${loud ? bar(ok >= want) : ok >= want ? 'enough' : 'not enough'}`,
    ...IDS.map((id) => `${id}: ${first(id)}, ${of(id, 'suspicious')}, ${of(id, 'alert')}`),
    `prompt ${rs.filter((r) => r.prompt).length}`, `in reach ${rs.filter((r) => r.end === 'in reach').length}, died ${rs.filter((r) => r.end === 'died').length}, held up in ${rs.filter((r) => r.held.length).length}`,
    `failed: ${bad.map((r) => `seed ${r.seed} ${r.end}${r.seen[RED].alert ? `, 3021 alert ${num(r.seen[RED].alert?.s ?? NaN)} s` : ''}${r.seen[HEAVY].alert ? `, 3020 alert ${num(r.seen[HEAVY].alert?.s ?? NaN)} s` : ''}`).join('; ') || 'none'}`,
  ].join(' | ');
}

// ——— his throws, for rows 2 and 3
interface Contact { id: number; t: number; damage: number; turned: boolean }
/** Every shuriken of his that met one of the two (`turned`: by the heavy's guard). */
function contacts(w: World, on: (c: Contact) => void): void {
  const mine = (e: { attackerId: number; targetId: number; kind?: string }) => e.attackerId === w.player.id && e.kind === 'shuriken' && IDS.includes(e.targetId);
  w.sim.events.on('hit', (e) => { if (mine(e)) on({ id: e.targetId, t: w.sim.time, damage: e.damage, turned: false }); });
  w.sim.events.on('deflect', (e) => { if (mine(e)) on({ id: e.targetId, t: w.sim.time, damage: 0, turned: true }); });
}
/** Standing where he is: the camera on it, and a throw when he has one, a clear line and it in the picture's middle. */
class Thrower {
  thrown = 0;
  private pressed = -Infinity;
  constructor(private readonly w: World, private readonly at: Actor) { w.sim.events.on('throw', (e) => { if (e.ownerId === w.player.id) this.thrown++; }); }
  input(may: boolean): InputState | null {
    const { w, at } = this, t = w.sim.time;
    if (!live(at)) return null;
    const now = may && t - this.pressed >= PRESS_S && w.player.hud().shuriken > 0 && w.clear(at) && w.aimed(at);
    if (now) this.pressed = t;
    return w.aim(at, now ? ['throw'] : []);
  }
}

// ——— ROW 2
/** One of the two from his first hit on. All s but `first` count from there. */
class Struck {
  first = -1;
  n = 0;
  turned = 0;
  damage = 0;
  died = -1;
  attack: { s: number; kind: string } | null = null;
  /** when the first stretch of OUT_S out of his line began */
  out: number | null = null;
  /** the longest it stood in his line, hit twice or more, no attack under way */
  stood = 0;
  private was = false;
  private hid = -1;
  private from = -1;
  private hits = 0;
  constructor(readonly a: Actor) {}
  hit(c: Contact): void {
    if (this.first < 0) this.first = c.t;
    if (c.t - this.first > WINDOW_S) return;
    this.n++;
    if (c.turned) this.turned++;
    this.damage += c.damage;
    if (this.from < 0) { this.from = c.t; this.hits = 0; }
    this.hits++;
  }
  step(t: number, clear: boolean): void {
    const now = live(this.a) && busy(this.a), began = now && !this.was;
    this.was = now;
    if (this.first < 0 || this.died >= 0) return;
    const s = t - this.first;
    if (!live(this.a)) { this.died = s; return; }
    if (began) this.attack ??= { s, kind: this.a.view().telegraph ?? this.a.view().anim };
    if (clear) this.hid = -1;
    else {
      if (this.hid < 0) this.hid = t;
      if (t - this.hid >= OUT_S - 1e-6 && this.hid - this.first <= WINDOW_S) this.out ??= this.hid - this.first;
    }
    if (now || !clear) this.from = -1;
    else if (this.from >= 0 && this.hits > 1 && s <= WINDOW_S) this.stood = Math.max(this.stood, t - this.from);
  }
  /** s to its answer (NaN: none within the window) */
  answer(): number {
    const s = Math.min(this.attack?.s ?? Infinity, this.out ?? Infinity);
    return s <= WINDOW_S ? s : NaN;
  }
}
interface Up { came: number; s: number; idle: number; idleAt: string; there: boolean; end: string }
interface Thrown { seed: number; end: '' | 'watched' | 'no line' | 'no hit'; target: Struck; other: Struck; thrown: number; moved: number; up: Up | null; warnings: string[] }
function thrown(place: Place, id: number, seed: number): Thrown {
  const at = PLACES[place], w = world(`THROWN ${place}, ${id}`, at, id === RED ? RED_AT : [-31, 843], seed, true), { sim, heavy, him } = w;
  const both = w.both.map((a) => new Struck(a)), target = both[IDS.indexOf(id)], other = both[1 - IDS.indexOf(id)];
  contacts(w, (c) => { both[IDS.indexOf(c.id)].hit(c); w.trace(`${c.id} HIT for ${num(c.damage)}${c.turned ? ', turned away' : ''}`); });
  const o: Thrown = { seed, end: '', target, other, thrown: 0, moved: 0, up: place === 'landing' ? { came: -1, s: 0, idle: 0, idleAt: '-', there: false, end: '' } : null, warnings: w.warnings };
  const from = { ...him() }, arm = new Thrower(w, target.a), top = w.floorAt(PLACES.landing);
  const onTop = (p: Vec3) => p.x >= LANDING.x0 - 0.5 && p.x <= LANDING.x1 && p.z >= LANDING.z0 && p.z <= LANDING.z1 + 0.5 && p.y > top - 0.3;
  let still: { p: Vec3; t: number } | null = null;
  const tick = (i: InputState | null) => {
    w.step(i);
    for (const q of both) q.step(sim.time, w.clear(q.a));
    const u = o.up;
    if (!u) return;
    u.there = live(heavy) && onTop(heavy.pos);
    if (!u.there) { still = null; return; }
    if (u.came < 0) { u.came = sim.time - w.go; w.trace(`${HEAVY} is on the landing`); }
    u.s += FIXED_DT;
    if (busy(heavy)) { still = null; return; }
    if (!still || flat(still.p, heavy.pos) >= STILL_M) still = { p: { ...heavy.pos }, t: sim.time };
    if (sim.time - still.t > u.idle) { u.idle = sim.time - still.t; u.idleAt = p1(heavy.pos); }
  };
  while (sim.time < w.go) tick(w.aim(target.a));
  let lineAt = -1;
  while (!o.end) {
    const t = sim.time;
    if (lineAt < 0 && w.clear(target.a)) lineAt = t;
    if (target.first < 0 && lineAt < 0 && t - w.go >= LINE_S) o.end = 'no line';
    else if (target.first < 0 && lineAt >= 0 && t - lineAt >= LINE_S) o.end = 'no hit';
    // (`other`: a throw at the one can hit the other; its own window is watched to the end too)
    else if (target.first >= 0 && t >= Math.max(target.first, other.first) + WINDOW_S + OUT_S) o.end = 'watched';
    if (!o.end) tick(arm.input(target.first < 0 || t - target.first <= WINDOW_S));
    o.moved = Math.max(o.moved, flat(from, him()));
  }
  o.thrown = arm.thrown;
  if (o.up) {
    const there = o.up.there;
    if (!live(heavy)) o.up.end = 'he is dead';
    else {
      // (set down 11 m off: whoever is alert loses him for a moment, as at a respawn, `respawnJump`)
      w.setDown(FLOOR_AT, heavy);
      const t0 = sim.time;
      let was = busy(heavy), hit = '', down = -1;
      while (sim.time - t0 < DOWN_S) {
        tick(null);
        const now = live(heavy) && busy(heavy);
        if (now && !was && !hit) hit = `yes, ${heavy.view().telegraph ?? heavy.view().anim} at ${num(sim.time - t0)} s from ${p1(heavy.pos)}`;
        was = now;
        if (there && down < 0 && heavy.pos.y < w.floorAt(FLOOR_AT) + 0.5) down = sim.time - t0;
      }
      o.up.end = `${hit || 'no'}, ${there ? (down < 0 ? 'STAYED UP' : `came down at ${num(down)} s`) : 'he was down already'}`;
    }
  }
  return o;
}
const struckText = (q: Struck) => {
  if (q.first < 0) return `${q.a.id}: not hit`;
  const s = q.answer(), how = !Number.isFinite(s) ? (q.died >= 0 ? 'DIED FIRST' : 'NO ANSWER') : `answered at ${num(s)} s`;
  return `${q.a.id}: ${how}, hit ${q.n}${q.turned ? ` (${q.turned} turned away)` : ''} for ${num(q.damage)}, attack ${q.attack ? `${num(q.attack.s)} s ${q.attack.kind}` : 'none'}, out of his line ${q.out === null ? 'no' : `${num(q.out)} s`}, stood there hit ${num(q.stood)} s${q.died >= 0 ? `, dead at ${num(q.died)} s` : ''}`;
};
const upText = (u: Up) => `3020 on the landing ${u.came < 0 ? 'never' : `at ${num(u.came)} s, ${num(u.s)} s in all, idle ${num(u.idle)} s at ${u.idleAt}`}, up there at the end ${yes(u.there)}, attacks him on the floor after: ${u.end || '-'}`;
const thrownLine = (name: string, r: Thrown) => [
  `PCD3 THROWN | ${name} | seed ${r.seed}`, r.end.toUpperCase(), struckText(r.target), struckText(r.other), `threw ${r.thrown}`, `he was moved ${num(r.moved)} m`, ...(r.up ? [upText(r.up)] : []), `gate warnings ${r.warnings.length}`,
].join(' | ');
/** Printed only: reds dead before they could answer, and what the stars cost the heavy. */
const SOON_S = 3;
function judgedNot(hit: Thrown[]): string[] {
  if (!hit.length) return [];
  const q = hit.map((r) => r.target), sum = (f: (t: Struck) => number) => q.reduce((a, t) => a + f(t), 0);
  if (q[0].a.id === HEAVY) return [`stars: thrown ${hit.reduce((a, r) => a + r.thrown, 0)}, met him ${sum((t) => t.n)}, turned away ${sum((t) => t.turned)}, landed ${sum((t) => t.n - t.turned)}, health lost ${num(sum((t) => t.damage))} in ${q.length} runs, most in one ${num(Math.max(...q.map((t) => t.damage)))}`];
  const soon = q.filter((t) => t.died >= 0 && t.died <= SOON_S && !Number.isFinite(t.answer())), rest = q.filter((t) => !soon.includes(t));
  return [`dead within ${SOON_S} s of the first hit without an answer ${soon.length} of ${q.length}, of the rest answered within ${WINDOW_S} s ${rest.filter((t) => Number.isFinite(t.answer())).length} of ${rest.length}`];
}
/** The lead's bar for the red, on a head with #628 (2026-12-23, 10:07): of 20 hit, at most 2 dead without an answer, at least 18 answered within
 *  WINDOW_S. An answer: an attack begun, or out of his line for OUT_S in a row. The heavy is not judged. */
function redBar(hit: Thrown[]): string {
  if (hit[0].target.a.id === HEAVY) return 'the heavy: not judged';
  const n = hit.length, want = need(18, n), ok = hit.filter((r) => Number.isFinite(r.target.answer())).length, dead = hit.filter((r) => r.target.died >= 0 && !Number.isFinite(r.target.answer())).length;
  return `JUDGED: dead without an answer ${dead}, at most ${n - want}: ${dead <= n - want ? 'held' : 'MISSED'}, answered ${ok}, at least ${want}: ${ok >= want ? 'held' : 'MISSED'}`;
}
function thrownSum(name: string, rs: Thrown[]): string {
  const hit = rs.filter((r) => r.target.first >= 0), ok = hit.filter((r) => Number.isFinite(r.target.answer())), ups = rs.flatMap((r) => (r.up ? [r.up] : [])), others = rs.filter((r) => r.other.first >= 0);
  return [
    `PCD3 SUM THROWN | ${name}`, ...judgedNot(hit),
    hit.length ? `answered ${ok.length} of ${hit.length} hit | ${redBar(hit)}` : 'NEVER HIT', `runs ${rs.length}, no line ${rs.filter((r) => r.end === 'no line').length}, no hit ${rs.filter((r) => r.end === 'no hit').length}`,
    `median ${num(med(ok.map((r) => r.target.answer())))} s to the answer`, `by an attack ${ok.filter((r) => (r.target.attack?.s ?? Infinity) <= (r.target.out ?? Infinity)).length}, by leaving his line ${ok.filter((r) => (r.target.out ?? Infinity) < (r.target.attack?.s ?? Infinity)).length}`,
    `died first ${hit.filter((r) => r.target.died >= 0 && !Number.isFinite(r.target.answer())).length}, died ${hit.filter((r) => r.target.died >= 0).length}`, `stood there hit, longest ${num(Math.max(0, ...hit.map((r) => r.target.stood)))} s, median ${num(med(hit.map((r) => r.target.stood)))} s`,
    `the other hit in ${others.length}, answered ${others.filter((r) => Number.isFinite(r.other.answer())).length}`,
    ...(ups.length ? [`3020 came up ${ups.filter((u) => u.came >= 0).length}, still there at the end ${ups.filter((u) => u.there).length}, idle up there longest ${num(Math.max(0, ...ups.map((u) => u.idle)))} s, attacked him on the floor after ${ups.filter((u) => u.end.startsWith('yes')).length}, stayed up ${ups.filter((u) => u.end.includes('STAYED UP')).length}`] : []),
    `failed: ${rs.filter((r) => !Number.isFinite(r.target.answer())).map((r) => `seed ${r.seed} ${r.target.first < 0 ? r.end : r.target.died >= 0 ? `died first, ${num(r.target.died)} s` : `no answer, stood ${num(r.target.stood)} s`}`).join('; ') || 'none'}`,
  ].join(' | ');
}

// ——— ROW 3
interface Healed { seed: number; end: '' | 'watched' | 'no line' | 'no hit' | 'died first'; max: number; left: number; hits: number; turned: number; changes: string[]; back: number; seenHid: number; whole: number; died: number; atBack: number }
function healed(place: Place, id: number, T: number, seed: number): Healed {
  const w = world(`HEALING ${place}, ${id}, ${T} s`, PLACES[place], id === RED ? RED_AT : [-31, 843], seed, true), { sim, him } = w, a = w.both[IDS.indexOf(id)], arm = new Thrower(w, a);
  const o: Healed = { seed, end: '', max: a.maxHp(), left: NaN, hits: 0, turned: 0, changes: [], back: -1, seenHid: 0, whole: -1, died: -1, atBack: NaN }, want = seed % 2 ? 1 : 2;
  let first = -1, last = -Infinity, lineAt = -1;
  contacts(w, (c) => { if (c.id !== id) return; o.hits++; if (c.turned) o.turned++; if (first < 0) first = c.t; w.trace(`${id} HIT for ${num(c.damage)}${c.turned ? ', turned away' : ''}`); });
  while (sim.time < w.go) w.step(w.aim(a));
  // (one throw in the air at a time: never a hit more than he means)
  for (let threw = 0; !(o.hits >= want || (first >= 0 && sim.time - first >= SECOND_S));) {
    if (!live(a)) { o.end = 'died first'; return o; }
    if (lineAt < 0 && w.clear(a)) lineAt = sim.time;
    if (first < 0 && sim.time - (lineAt < 0 ? w.go : lineAt) >= LINE_S) { o.end = lineAt < 0 ? 'no line' : 'no hit'; return o; }
    const i = arm.input(sim.time - last >= FLY_S || o.hits > threw);
    if (i?.pressed.throw) { last = sim.time; threw = o.hits; }
    w.step(i);
  }
  const t0 = sim.time, to = place === 'door' ? PLACES.door : PLACES.outside;
  let hp = (o.left = a.hp());
  w.trace(`HE LEAVES, ${id} at ${num(hp)}`);
  if (place === 'landing') w.setDown(HIDE, a);
  // (he sets off so early that he is back at about T, on foot; in the landing's runs to the place outside the door)
  const setOff = T - Math.hypot(to[0] - HIDE[0], to[1] - HIDE[1]) / MOVE.runSpeed;
  while (!o.end) {
    const s = sim.time - t0, coming = s >= setOff, goal = coming ? to : HIDE;
    w.step(off(him(), goal) > (coming ? 0.5 : 0.4) ? along(yawTo(him(), goal)) : coming ? w.aim(a) : null);
    const now = sim.time - t0, line = live(a) && w.clear(a);
    if (Math.abs(a.hp() - hp) > 1e-6) { o.changes.push(`${num(now, 2)} s ${num(hp)} to ${num(a.hp())}`); hp = a.hp(); }
    if (o.whole < 0 && o.left < o.max - 1e-6 && hp >= o.max - 1e-6) o.whole = now;
    if (o.died < 0 && !live(a)) o.died = now;
    if (coming && o.back < 0 && line) { o.back = now; o.atBack = hp; }
    if (!coming && line && off(him(), HIDE) < 1) o.seenHid += FIXED_DT;
    if (now >= Math.max(T, WHOLE_S) + AFTER_S) o.end = 'watched';
  }
  return o;
}
const hurt = (r: Healed) => r.end === 'watched' && r.left < r.max - 1e-6;
const healedLine = (name: string, r: Healed) => [
  `PCD3 HEALING | ${name} | seed ${r.seed}`, r.end.toUpperCase(), `hit ${r.hits}${r.turned ? ` (${r.turned} turned away)` : ''}`, `left it at ${num(r.left)} of ${r.max}${r.end === 'watched' && !hurt(r) ? ', UNHURT' : ''}`, `changes ${r.changes.join(', ') || 'none'}`,
  `back with a line at ${r.back < 0 ? 'never' : `${num(r.back)} s, it at ${num(r.atBack)}`}`, `whole again ${r.whole < 0 ? 'no' : `at ${num(r.whole, 2)} s`}`, `in his sight while he hid ${num(r.seenHid)} s`, `died ${r.died < 0 ? 'no' : `at ${num(r.died)} s`}`,
].join(' | ');
function healedSum(name: string, rs: Healed[]): string {
  const h = rs.filter(hurt), soon = h.filter((r) => r.whole >= 0 && r.whole < WHOLE_S), ever = h.filter((r) => r.whole >= 0), back = h.filter((r) => r.whole >= 0 && r.back >= 0 && r.whole <= r.back + 1e-6);
  return [
    `PCD3 SUM HEALING | ${name}`, h.length ? `the wound still there within ${WHOLE_S} s of his leaving ${h.length - soon.length} of ${h.length} hurt (a printed fact, no bar)` : 'NEVER HURT', `whole when he was back ${back.length}, at any time ${ever.length}, median ${num(med(ever.map((r) => r.whole)), 2)} s`,
    `runs ${rs.length}, unhurt ${rs.filter((r) => r.end === 'watched' && !hurt(r)).length}, not hit ${rs.filter((r) => r.end !== 'watched').length}, never back with a line ${h.filter((r) => r.back < 0).length}`, `health left, median ${num(med(h.map((r) => r.left)))}`, `back, median ${num(med(h.filter((r) => r.back >= 0).map((r) => r.back)))} s`,
    `failed: ${soon.map((r) => `seed ${r.seed} whole at ${num(r.whole, 2)} s`).join('; ') || 'none'}`,
  ].join(' | ');
}

describe('the audience hall by its new door (MEASURE=1)', () => {
  const on = ENV.MEASURE === '1' ? it : it.skip, N = Number(ENV.HALL_SEEDS ?? 20), from = Number(ENV.HALL_FROM ?? 1), T = { timeout: 7_200_000 };
  /** One case: `n` runs, a line each, its sum. */
  const row = <R extends { end: string }>(n: number, one: (seed: number) => R, line: (r: R) => string, sum: (rs: R[]) => string): R[] => {
    const rs: R[] = [];
    for (let k = 0; k < n; k++) { rs.push(one(from + k)); console.log(line(rs[k])); }
    console.log(sum(rs));
    expect(rs.filter((r) => r.end !== ''), 'runs that ended with a result').toHaveLength(n);
    return rs;
  };
  on('NOTICED', T, () => {
    for (const facing of ['east', 'west', 'south'] as Facing[]) {
      const ok = new Map<Way, number>();
      for (const way of WAYS) {
        const name = `facing ${facing}, ${way}`, rs = row(N, (s) => noticed(facing, way, s), (r) => noticedLine(name, r), (q) => noticedSum(name, way, q));
        ok.set(way, rs.filter((r) => good(way, r)).length);
      }
      const n = (w: Way) => ok.get(w) ?? 0, sneak = Math.max(n('crouched, west wall'), n('crouched, east wall'));
      console.log(`PCD3 SUM NOTICED | facing ${facing}, all four ways | crouched, the better wall ${sneak} of ${N}, wanted ${need(10, N)}: ${bar(sneak >= need(10, N))} | walk ${n('walk')}: ${bar(n('walk') >= need(18, N))} | run ${n('run')}: ${bar(n('run') >= need(18, N))}`);
    }
  });
  on('THROWN', T, () => {
    for (const place of Object.keys(PLACES) as Place[]) for (const id of IDS) {
      const name = `from ${place}, at ${id}`;
      row(N, (s) => thrown(place, id, s), (r) => thrownLine(name, r), (rs) => thrownSum(name, rs));
    }
  });
  on('HEALING', T, () => {
    for (const place of Object.keys(PLACES) as Place[]) for (const id of IDS) for (const s of BACK_S) {
      const name = `from ${place}, ${id}, back after ${s} s${s === 15 ? ' (control)' : ''}`;
      row(Math.min(N, HEAL_SEEDS), (seed) => healed(place, id, s, seed), (r) => healedLine(name, r), (rs) => healedSum(name, rs));
    }
  });
});
