// THE PALACE, END TO END: the real player from the gate box to the inside of the Shogun's doors, on the built journey (seed 1), with
// the real enemies, the real gate controller and the real shrine tracker, wired as the game wires them (`game/main.ts`).
//
// NOTHING LOOKS TESTED WHEN IT IS NOT: every step names the pieces it needs, and a step whose piece is not on this branch yet is a
// `todo` naming that piece. It turns into a real test by itself the moment the piece is merged.
//
// WHAT THIS IS NOT. It is not a fight: the walker does not fight, and his hearts are topped up every step (except where the full
// heal and the deaths are tested), so it says nothing about how hard a court is. A squad is killed by one heavy blow a member through
// `deliverHit`, the path every sword blow takes, and only once he stands in its court. The Shogun himself is not spawned.
import { afterEach, describe, expect, it } from 'vitest';
import type { Actor, BarredGate, Checkpoint, EnemySpawn, InputState, Level } from '../../../core/contract';
import { FIXED_DT } from '../../../core/contract';
import { AWAY_MAX_S, AWAY_S, BarredGates, FIGHT_S, holdsCourt, LIFT_CLEAR_S, OUT_S } from '../../../core/barredGates';
import { emptyInput } from '../../../core/input';
import { box3, Rng, yawOf, type Box3, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { components } from '../../../game/registry';
import { healAtShrine, resumePoint, ShrineTracker, shrinesOf } from '../../../game/resume';
import { applySaveToLevel } from '../../../game/runSave';
import type { Player } from '../../../mechanics/player';
import { deliverHit, makeHit } from '../../../mechanics/shared/damage';
import { classOf } from '../../../mechanics/shared/enemy';
import { PHANTOM } from '../../../mechanics/shared/tuning';
import { driveRoute } from '../../../poc/world/routeDriver';
import { reachClosure } from '../../ascent/closure';
import { buildJourney } from '../../ascent/journey';
import { FORECOURT } from './forecourt';
import { GARDEN } from './garden';
import { courtStands } from './courtData';
import { GARDEN_GATE_HELD, GARDEN_GROUP } from './gardenGroups';
import { GARDEN_PLAN } from './gardenPlan';
import { searchWell, SKIP_ROUTES, skipRun, WELL_STARTS, wellWall, type WellResult } from './fullWalk.testkit';
import { fortGraph, palaceLift } from './graph';
import { LADDER } from './kit';
import { COURT_WAY, mainWay, WEST_WAY } from './palace';
import { COURT_HEAD_SHRINE, ENTRANCE_SHRINE } from './templeCourt';
import { worldRewind, type WorldRewind } from './rewind.testkit';
import { ownGates } from './flood.testkit';

const T = { timeout: 1_800_000 };
const SEARCH = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env.PALACE_GATE_SEARCH === '1';
type XZ = [number, number];
type Body = Actor & { groupId?: number };

interface Court {
  id: number;
  name: string;
  /** the squad that fights first, and the one that rises when it is dead */
  first: number[];
  second: number[];
  /** galleries and roofs over the court: alive when the gate lifts, they must not hold it */
  over: number[];
  /** squads that hold no gate, standing on the way to this gate: killed when he reaches them */
  onWay: number[];
  /** the garden of the four seasons: its gate waits for no squad of this file's, but until the garden is WON */
  won?: true;
}
/** in the order he meets them: the hall (gate 5) lies between the drill yard and the lane */
const OLD_COURTS: Court[] = [
  { id: 1, name: 'G-SANMON (the gate box)', first: [500], second: [], over: [], onWay: [] },
  { id: 2, name: 'G-D (the drill yard)', first: [501], second: [502], over: [], onWay: [] },
  // (its name from when it stood at the stair; it is the doors over the hall's landing now, and the test lists know it by this name)
  { id: 5, name: 'G-H, the barricade (the hall)', first: [508, 521], second: [], over: [], onWay: [] },
  { id: 3, name: 'G3 (the Arrow Walk)', first: [503], second: [], over: [504], onWay: [] },
  { id: 4, name: 'G5, the drawbridge (the garden)', first: [506], second: [507], over: [505], onWay: [] },
  { id: 6, name: 'G6 (the alleys)', first: [510, 511], second: [], over: [], onWay: [509] },
  { id: 8, name: "the Shogun's doors (the forecourt)", first: [513], second: [514], over: [], onWay: [512, 522] },
];
/** THE GARDEN stands where the old garden (gate 4 with 506 and 507), the west wing and gate 6 were. Its fights, its waves and how it is won are `gardenGroups.test.ts`'s
 *  (game and palace) and the seasons' own; here its gate holds until the game says it is won (`held`, as `game/main.ts` wires it), and he walks through it. */
const WITH_GARDEN: Court[] = [
  ...OLD_COURTS.filter((c) => [1, 2, 5, 3].includes(c.id)),
  { id: 4, name: "the temple's gate (the garden of the four seasons)", first: [], second: [], over: [], onWay: [], won: true },
  { ...OLD_COURTS.find((c) => c.id === 8)!, onWay: [] }, // (512 and 522 stood in the west wing)
];
/** the four new shrines, and the first gate still shut when he reaches each */
const OLD_SHRINES: { name: string; x: number; z: number; next: number }[] = [
  { name: 'SANMON', x: 30, z: 797, next: 2 },
  { name: 'GARDEN GATE', x: 30, z: 845, next: 4 },
  { name: 'TERRACE', x: -29, z: 888, next: 6 },
  { name: 'FORECOURT', x: FORECOURT.shrine.x, z: FORECOURT.shrine.z, next: 8 },
];

// ——— the level, built once, and which pieces stand on it ———
const BUILT = ownGates(buildJourney(1));
const GARDEN_STANDS = courtStands(BUILT);
const COURTS = GARDEN_STANDS ? WITH_GARDEN : OLD_COURTS;
const SHRINES = GARDEN_STANDS
  ? [OLD_SHRINES[0], { name: 'GARDEN GATE', x: ENTRANCE_SHRINE.x, z: ENTRANCE_SHRINE.z, next: 4 }, { name: 'FORECOURT', x: COURT_HEAD_SHRINE.x, z: COURT_HEAD_SHRINE.z, next: 8 }]
  : OLD_SHRINES;
/** The whole way: up the gate box, the main way, the garden and its great stair (without it the west wing), his door's approach, and 5 m inside his doors. */
const WAY: XZ[] = [[26, 757], [26, 772], [28, 784], ...(GARDEN_STANDS ? [...mainWay(BUILT).filter(([x, z]) => !(x === 32 && z === 839)), ...COURT_WAY] : [...mainWay(BUILT), ...WEST_WAY]), [0, 940]];
/** the new valley's lift: the heights below are the ones the palace is built at */
const UP = palaceLift(BUILT);
const copy = (): Level => structuredClone(BUILT);
const palaceSpawns = (L: Level): EnemySpawn[] => L.spawns.enemies.filter((e) => e.groupId >= 500 && e.groupId <= 522);
const gateOf = (L: Level, id: number): BarredGate => {
  const g = (L.barredGates ?? []).find((q) => q.id === id);
  if (!g) throw new Error(`no barred gate ${id} on the level`);
  return g;
};
const shrineAt = (L: Level, s: { x: number; z: number }): Checkpoint | undefined => shrinesOf(L).find((c) => Math.hypot(c.pos.x - s.x, c.pos.z - s.z) <= 3);
const raw = (m: Record<string, unknown>): string => String(Object.values(m)[0] ?? '');
const PHANTOM_SRC = raw(import.meta.glob('../../../mechanics/phantom/phantom.ts', { query: '?raw', import: 'default', eager: true }));
type HealStepper = { step(player: unknown, s: { grounded: boolean; spawning: boolean; inFight: boolean; beaten: ReadonlySet<number> }): number };
const THRESHOLD = Object.values(import.meta.glob('../../../game/threshold.ts', { eager: true }))[0] as { ThresholdHeal?: new (level: Level, bus: unknown, ground: unknown) => HealStepper } | undefined;

// (the last stair's final squad: the heavy waiting at the landing's far end, all three on guard boxes, and enemies who read them)
const GUARDS_SRC = Object.values(import.meta.glob(['../../../mechanics/enemies/*.ts', '../../../mechanics/heavy/*.ts', '../../../mechanics/shared/*.ts', '!../../../**/*.test.ts'], { query: '?raw', import: 'default', eager: true })).map(String);
const STAIR_SQUAD = [3030, 3031, 3032];

const PIECES = {
  'the wall in the last stairwell': wellWall(BUILT).length > 0,
  'the last stair’s final squad (the waiting heavy, the guard boxes and the code that keeps them)': [3031, 3032].every((id) => BUILT.spawns.enemies.some((e) => e.id === id && !!e.guardBox)) && BUILT.spawns.enemies.some((e) => e.id === 3030 && e.pos.z > 930 && !!e.ambush) && GUARDS_SRC.some((t) => /\bguardBox\b/.test(t)),
  'the garrison (rn/palace-garrison)': palaceSpawns(BUILT).length > 0,
  'the gates (rn/palace-gates)': COURTS.every((c) => (BUILT.barredGates ?? []).some((g) => g.id === c.id)),
  'the shrines (rn/palace-shrines)': SHRINES.every((s) => !!shrineAt(BUILT, s)),
  // (with the garden the Forecourt shrine heals him, just before the last court; the basin at the doors and gate 8's heal went with it)
  'the full heal (rn/palace-shrines)': GARDEN_STANDS ? !!shrineAt(BUILT, SHRINES[2]) : !!THRESHOLD?.ThresholdHeal && (BUILT.barredGates ?? []).some((g) => g.id === 8 && !!g.heal),
  'the unseen whites (rn/palace-phantom, rn/palace-boxes)': /\bunseenNow\b/.test(PHANTOM_SRC) && palaceSpawns(BUILT).some((e) => (e.ambush as { unseen?: boolean } | undefined)?.unseen),
  'the forecourt out to the hall’s wall (gate 8’s court and 514’s leash to z 934.7)': (BUILT.barredGates ?? []).some((g) => g.id === 8 && g.court.max.z >= 934.69) && palaceSpawns(BUILT).filter((e) => e.groupId === 514).every((e) => (e.ambush?.leash?.max.z ?? 0) >= 934.69),
  'the forecourt’s trigger over its whole floor (514’s radius 31 m)': palaceSpawns(BUILT).some((e) => e.groupId === 514) && palaceSpawns(BUILT).filter((e) => e.groupId === 514).every((e) => (e.ambush?.radius ?? 0) >= 30.9),
  'the rising groups (rn/palace-phantom)': /\barmAfter\b/.test(PHANTOM_SRC),
} as const;
type Piece = keyof typeof PIECES;
const WELL: Piece = 'the wall in the last stairwell';
/** the user's word: an attack in the air gives no height (rn/combat-air-float) */
const LIFTLESS = /\bfloats\b/.test(raw(import.meta.glob('../../../mechanics/combat/playerCombat.ts', { query: '?raw', import: 'default', eager: true })));
const STAIR: Piece = 'the last stair’s final squad (the waiting heavy, the guard boxes and the code that keeps them)';
const GARRISON: Piece = 'the garrison (rn/palace-garrison)', GATES: Piece = 'the gates (rn/palace-gates)', SHRINE: Piece = 'the shrines (rn/palace-shrines)', HEAL: Piece = 'the full heal (rn/palace-shrines)', RISE: Piece = 'the rising groups (rn/palace-phantom)', WIDE: Piece = 'the forecourt’s trigger over its whole floor (514’s radius 31 m)', WALL: Piece = 'the forecourt out to the hall’s wall (gate 8’s court and 514’s leash to z 934.7)', UNSEEN: Piece = 'the unseen whites (rn/palace-phantom, rn/palace-boxes)';
function step(name: string, needs: Piece[], fn: () => void): void {
  const missing = needs.filter((p) => !PIECES[p]);
  if (missing.length) it.todo(`${name} — WAITS FOR ${missing.join(', ')}`);
  else it(name, T, fn);
}

/** a row about the old west wing: with the garden built its rooms are gone, and so is the row */
const westWing: typeof step = GARDEN_STANDS ? () => {} : step;

// ——— the way as one line, measured along it ———
const CUM: number[] = [0];
for (let i = 1; i < WAY.length; i++) CUM.push(CUM[i - 1] + Math.hypot(WAY[i][0] - WAY[i - 1][0], WAY[i][1] - WAY[i - 1][1]));
const LENGTH = CUM[CUM.length - 1];
function pointAt(s: number): { x: number; z: number } {
  const q = Math.max(0, Math.min(LENGTH, s));
  let i = 1;
  while (i < WAY.length - 1 && CUM[i] < q) i++;
  const t = (q - CUM[i - 1]) / (CUM[i] - CUM[i - 1] || 1);
  return { x: WAY[i - 1][0] + (WAY[i][0] - WAY[i - 1][0]) * t, z: WAY[i - 1][1] + (WAY[i][1] - WAY[i - 1][1]) * t };
}
/** the way from `s0` to `s1`: its corners between them, and both ends */
const span = (s0: number, s1: number) => [pointAt(s0), ...WAY.filter((_, i) => CUM[i] > s0 + 0.3 && CUM[i] < s1 - 0.3).map(([x, z]) => ({ x, z })), pointAt(s1)];
const inXZ = (p: { x: number; z: number }, b: Box3, m = 0) => p.x >= b.min.x - m && p.x <= b.max.x + m && p.z >= b.min.z - m && p.z <= b.max.z + m;
/** where the way enters and leaves a gate's bar (null: it never crosses it) */
function crossing(g: BarredGate): { s0: number; s1: number } | null {
  let s0 = -1, s1 = -1;
  for (let s = 0; s <= LENGTH; s += 0.05) if (g.bar.some((b) => inXZ(pointAt(s), b))) { if (s0 < 0) s0 = s; s1 = s; } else if (s0 >= 0) break;
  return s0 < 0 ? null : { s0, s1 };
}

// ——— a run, wired as the game wires it ———
interface Run {
  L: Level; sim: Sim; player: Player; gates: BarredGates; tracker: ShrineTracker;
  /** the last save point (a shrine first reached, the save it started from, or its start), and the way back to it after a death */
  world: WorldRewind;
  lifts: Map<number, number>; warnings: string[]; deaths: Map<number, number>; heals: { gateId: number; amount: number }[];
  /** the first moment a member of a group was seen awake */
  woke: Map<number, number>;
  topUp: boolean;
  /** the garden is won (the game's `gardenWon`): until then the temple's gate is held */
  gardenWon: boolean;
  /** hearts the shrines gave him, as each was first reached */
  shrineHeals: number[];
  /** gates that lifted while an enemy they wait for was alive in the sim (checked at every lift of every run, after each step of this file) */
  early: string[];
  /** the one enemy a step loses on purpose */
  lost: number | null;
  /** run after every step, before the gates judge it */
  pin: (() => void) | null;
}
/** every run of the step under way */
const RUNS: Run[] = [];
afterEach(() => {
  const early = RUNS.splice(0).flatMap((r) => r.early);
  expect(early, 'a gate lifted while an enemy it waits for was alive').toEqual([]);
});
function start(L: Level, at: Vec3, yaw: number, o: { spawns?: EnemySpawn[]; opened?: number[]; gardenWon?: boolean } = {}): Run {
  L.spawns.player = { ...at };
  L.spawns.playerYaw = yaw;
  const sim = new Sim(L, { activation: true });
  const warnings: string[] = [];
  const player = components.createPlayer(sim, L) as unknown as Player;
  const run = { L, sim, player, tracker: new ShrineTracker(shrinesOf(L), sim.physics), lifts: new Map(), warnings, deaths: new Map(), heals: [], woke: new Map(), topUp: true, pin: null, early: [], lost: null, gardenWon: o.gardenWon ?? !!o.opened?.includes(4), shrineHeals: [] } as unknown as Run;
  RUNS.push(run);
  // (before the controller: it learns of every lift from the event)
  const heal = THRESHOLD?.ThresholdHeal ? new THRESHOLD.ThresholdHeal(L, sim.events, sim.physics) : null;
  sim.events.on('barredGate', (e) => { if (!run.lifts.has(e.gateId)) run.lifts.set(e.gateId, sim.time); });
  sim.events.on('barredGate', (e) => {
    const g = (L.barredGates ?? []).find((q) => q.id === e.gateId);
    const alive = (sim.actors as Body[]).filter((a) => a.id !== player.id && a.id !== run.lost && a.groupId !== undefined && !!g?.groups.includes(a.groupId) && a.hp() > 0);
    if (alive.length) run.early.push(`gate ${e.gateId} at ${sim.time.toFixed(2)} s, with him at (${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(2)}, ${player.pos.z.toFixed(1)}): ${list(alive)}; ${warnings.join(' / ') || 'no warning'}`);
  });
  sim.events.on('gateHeal', (e) => void run.heals.push({ gateId: e.gateId, amount: e.amount }));
  sim.events.on('heal', (e) => { if (e.source === 'shrine') run.shrineHeals.push(e.amount); });
  run.gates = new BarredGates(sim, { opened: o.opened, warn: (m) => warnings.push(m), ...(GARDEN_STANDS ? { held: (id: number) => (id === 4 && !run.gardenWon ? GARDEN_GATE_HELD : []), staysOpen: [4] } : {}) });
  const spawns = o.spawns ?? palaceSpawns(L), onLevel = new Set(L.spawns.enemies.map((e) => e.id));
  components.spawnSome(sim, L, spawns);
  const unexpected = spawns.filter((s) => s.kind !== 'ninja' || !['blade', 'phantom', 'heavy', 'archer'].includes(classOf(s)));
  expect(unexpected.map((s) => `${s.id} (group ${s.groupId}): ${s.kind}/${s.boss ?? classOf(s)}`),
    'Full Walk spawned an unwatched enemy class; widen the slow-test watch list for its mechanics folder').toEqual([]);
  if (o.opened) run.gates.restore();
  // (the save's dead are those `applySaveToLevel` took off the level)
  run.world = worldRewind({ sim, level: L, player, gates: run.gates, spawns, runSpawn: { pos: at, yaw }, killed: BUILT.spawns.enemies.filter((e) => !onLevel.has(e.id)).map((e) => e.id) });
  const step0 = sim.step.bind(sim);
  sim.step = (input, dt) => {
    if (run.topUp && player.alive()) player.health.hp = player.health.max;
    const c = step0(input, dt);
    run.pin?.();
    run.gates.step();
    const grounded = player.view().grounded;
    if (run.tracker.step({ pos: player.pos, alive: player.alive(), grounded }, false)) { healAtShrine(player, sim.events); run.world.take(); } // (after the gates' step, as in the game)
    heal?.step(player, { grounded, spawning: false, inFight: false, beaten: new Set() });
    for (const a of sim.actors as Body[]) {
      if (a.id === player.id || a.groupId === undefined) continue;
      if (a.hp() <= 0) { if (!run.deaths.has(a.id)) run.deaths.set(a.id, sim.time); } else if (a.awareness() !== 'unaware' && !run.woke.has(a.groupId)) run.woke.set(a.groupId, sim.time);
    }
    return c;
  };
  return run;
}
/** the game's camera, 5 m behind him along his facing (the white assassins arrive out of its view, so it may not stand at the origin) */
function still(run: Run): InputState {
  const i = emptyInput(), yaw = run.player.view().yaw, p = run.player.pos;
  i.cameraYaw = yaw;
  i.cameraPos = { x: p.x - 5 * Math.sin(yaw), y: p.y + 2.2, z: p.z - 5 * Math.cos(yaw) };
  i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  return i;
}
const wait = (run: Run, s: number, until?: () => boolean): boolean => {
  for (let n = Math.round(s / FIXED_DT); n > 0; n--) { if (until?.()) return true; run.sim.step(still(run), FIXED_DT); }
  return until ? until() : true;
};
const at = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(2)}, ${p.z.toFixed(1)})`;
const members = (run: Run, groups: number[]): Body[] => (run.sim.actors as Body[]).filter((a) => a.groupId !== undefined && groups.includes(a.groupId) && a.hp() > 0);
/** a white that rose and withdrew, having no place to reach him from: out of sight, not hittable, still counted by its gate */
const withdrawn = (a: Actor): boolean => !!(a as unknown as { withdrawn?(): boolean }).withdrawn?.();
const list = (as: Actor[]) => as.map((a) => `${a.id} ${at(a.pos)} ${a.awareness()}${withdrawn(a) ? ', withdrawn' : ''}`).join(', ');
/** gone home: asleep again, and not merely withdrawn until it has a place */
const asleep = (a: Actor): boolean => a.awareness() === 'unaware' && !withdrawn(a);
/** A group's `ambush` cues, told apart: its rising, and the returns of a member that had withdrawn (contract: a return cues again, and is
 *  no new rising). A later cue with nobody withdrawn the step before is a second rising, and `rises` counts it. */
function cuesOf(run: Run, group: number): { rises: number; returns: number } {
  const n = { rises: 0, returns: 0 };
  let away = false;
  const pin = run.pin;
  run.pin = () => { pin?.(); away = members(run, [group]).some(withdrawn); };
  run.sim.events.on('ambush', (e) => { if (e.groupId === group) { if (n.rises && (away || members(run, [group]).some(withdrawn))) n.returns++; else n.rises++; } });
  return n;
}
const spawnedIn = (run: Run, groups: number[]) => run.L.spawns.enemies.filter((e) => groups.includes(e.groupId)).length;

/** Drive him along the way from where he is. The driver's own failure is the step's. */
function walk(run: Run, s0: number, s1: number, what: string): void {
  const r = driveRoute(run.sim, run.player, [{ x: run.player.pos.x, z: run.player.pos.z }, ...span(s0, s1)].map((p) => ({ x: p.x, z: p.z })), { legTimeout: 30 });
  expect(r.failure ?? null, `${what}: he is at ${at(run.player.pos)}`).toBeNull();
}
/** Three seconds at a walk and three at a sprint with jumps, straight at the bar: the furthest he gets along the gate's way, against
 *  the bar's far face (≥ 0 = through). */
function push(run: Run, g: BarredGate): number {
  const c = crossing(g)!, a = pointAt(c.s0 - 1), b = pointAt(c.s1 + 1);
  const alongX = Math.abs(b.x - a.x) > Math.abs(b.z - a.z), k = alongX ? 'x' : 'z', up = b[k] > a[k];
  const far = up ? Math.max(...g.bar.map((q) => q.max[k])) : Math.min(...g.bar.map((q) => q.min[k]));
  let best = -Infinity;
  for (let n = 0; n < 360; n++) {
    const p = run.player.pos, i = still(run), yaw = yawOf({ x: b.x - p.x, y: 0, z: b.z - p.z });
    i.down.forward = true;
    i.move = { x: 0, y: 1 };
    i.cameraYaw = yaw;
    i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
    if (n >= 180) { i.down.sprint = true; i.held.sprint = 1; if (n % 45 < 12) { i.down.jump = true; if (n % 45 === 0) i.pressed.jump = true; } }
    run.sim.step(i, FIXED_DT);
    best = Math.max(best, up ? run.player.pos[k] - far : far - run.player.pos[k]);
    if (run.gates.isOpen(g.id)) break;
  }
  return best;
}
/** Down in the garden's dry moat (floor 65; he slides or is knocked off the bridge's end there): up its bank's nearest flight, as a
 *  player goes, and back to the way. Its own ways out are `garden.test`'s; here they only let the walk go on. */
function outOfTheMoat(run: Run): void {
  const M = GARDEN.moat, p = run.player.pos;
  if (p.y > LADDER.floor + UP - 1 || p.x < M.x0 - 1 || p.x > M.bankX[1] + 0.5 || p.z < M.z0 || p.z > M.z1) return;
  const bank = M.bank.reduce((a, c) => (Math.abs(c - p.z) < Math.abs(a - p.z) ? c : a)), x = (M.x0 + M.bankX[0]) / 2;
  const r = driveRoute(run.sim, run.player, [{ x: p.x, z: p.z }, { x, z: p.z }, { x, z: bank }, { x: M.bankX[1] + 4, z: bank }], { legTimeout: 15, arrive: 0.6 });
  expect(r.failure ?? null, `out of the moat: he is at ${at(run.player.pos)}`).toBeNull();
  console.log(`WALK MOAT: he was down in it and came up its bank at ${at(run.player.pos)}`);
}
/** One heavy blow at a member through the delivery every sword blow uses; a vanished white has no body yet, so it is struck when it is back. */
function slay(run: Run, groups: number[], what: string, except: number[] = []): void {
  const left = () => members(run, groups).filter((a) => !except.includes(a.id));
  const done = wait(run, 25, () => {
    const ctx = run.sim.context(emptyInput(), FIXED_DT);
    for (const a of left()) {
      deliverHit(ctx, a, makeHit(run.player as unknown as Actor, a, { kind: 'swipe', damage: 999, knockback: 0, heavy: true }));
      if (a.hp() <= 0) run.deaths.set(a.id, run.sim.time);
    }
    return !left().length;
  });
  expect(done, `${what}: still alive after 25 s of blows: ${list(left())}`).toBe(true);
}
/** the gates these courts have lifted, their side doors with them */
const openedBy = (L: Level, done: Court[]): number[] => (L.barredGates ?? []).filter((g) => done.some((c) => (c.won ? c.id === g.id : [...c.first, ...c.second].sort().join() === [...g.groups].sort().join()))).map((g) => g.id);
/** the last death of a group's members */
const lastDeath = (run: Run, groups: number[]): number => Math.max(...run.L.spawns.enemies.filter((e) => groups.includes(e.groupId)).map((e) => run.deaths.get(e.id) ?? -Infinity));

/** One court with its gate: it holds, its squads fall in their order, it lifts because they fell. He stands before the gate at the end. */
function clearCourt(run: Run, c: Court, from: number): number {
  const g = gateOf(run.L, c.id), x = crossing(g);
  expect(x, `${c.name}: the main way never crosses gate ${c.id}'s bar`).not.toBeNull();
  if (c.won) {
    // THE GARDEN: shut and held until it is won, however he presses it; then it lifts by itself, a second later, and he is not kept
    if (c.onWay.length) slay(run, c.onWay, `${c.name}: whoever is back on the way`);
    walk(run, from, x!.s0 - 1.2, `${c.name}: the walk to its gate`);
    expect(push(run, g), `${c.name}: metres past the shut bar's far face, at ${at(run.player.pos)}`).toBeLessThan(0);
    wait(run, LIFT_CLEAR_S + 2);
    expect(run.gates.isOpen(c.id), `${c.name}: open before the garden is won`).toBe(false);
    run.gardenWon = true;
    const t0 = run.sim.time;
    expect(wait(run, LIFT_CLEAR_S + 1, () => run.gates.isOpen(c.id)), `${c.name}: still shut ${(run.sim.time - t0).toFixed(2)} s after the garden is won`).toBe(true);
    expect.soft(run.warnings, `${c.name}: the gate controller gave up on an enemy, or opened a gate by its watchdog`).toEqual([]);
    run.warnings.length = 0;
    console.log(`WALK ${c.name}: held, lifted ${(run.sim.time - t0).toFixed(2)} s after the garden is won; ${run.sim.time.toFixed(1)} s in, at ${at(run.player.pos)}`);
    return x!.s0 - 1.2;
  }
  const all = [...c.first, ...c.second];
  for (const q of all) expect(spawnedIn(run, [q]), `${c.name}: nobody is posted in group ${q}, which its gate waits for`).toBeGreaterThan(0);
  expect([...g.groups].sort(), `${c.name}: the groups gate ${c.id} waits for`).toEqual([...all].sort());
  if (c.onWay.length) slay(run, c.onWay, `${c.name}: the squad on the way`);
  walk(run, from, x!.s0 - 1.2, `${c.name}: the walk to its gate`);
  // 1. IT HOLDS (its squad alive: 2 s and more after the start, so a gate with nobody to count has shown itself by now)
  expect(run.gates.isOpen(c.id), `${c.name}: open with its squad alive (${list(members(run, all))})`).toBe(false);
  expect(push(run, g), `${c.name}: metres past the shut bar's far face, at ${at(run.player.pos)}`).toBeLessThan(0);
  outOfTheMoat(run);
  // 3. THE SECOND WAVE IS PASSIVE until the first is dead
  for (const q of c.second) expect(run.woke.has(q), `${c.name}: group ${q} rose at ${run.woke.get(q)?.toFixed(2)} s, before group ${c.first} was dead`).toBe(false);
  slay(run, c.first, `${c.name}: its first squad`);
  let fell = lastDeath(run, c.first);
  if (c.second.length) {
    outOfTheMoat(run);
    // (they rise only while he is inside their court's box: where the gate's approach lies outside it — the drawbridge's — the
    //  last of the first squad has just died with him out there, and stepping back in must raise them)
    const box = run.L.spawns.enemies.find((e) => c.second.includes(e.groupId))?.ambush?.leash;
    if (box && !inXZ(run.player.pos, box)) {
      let back = x!.s0;
      while (back > from && !inXZ(pointAt(back), box, -0.6)) back -= 0.25;
      const q = pointAt(back), r = driveRoute(run.sim, run.player, [{ x: run.player.pos.x, z: run.player.pos.z }, q], { legTimeout: 10, arrive: 0.4 });
      expect(r.failure ?? null, `${c.name}: back into the court`).toBeNull();
    }
    const up = wait(run, 3, () => members(run, c.second).every((a) => a.awareness() !== 'unaware'));
    expect(up, `${c.name}: 3 s after the first squad fell: ${list(members(run, c.second))}`).toBe(true);
    wait(run, LIFT_CLEAR_S + 0.5);
    expect(run.gates.isOpen(c.id), `${c.name}: it opened with its second wave alive (${list(members(run, c.second))})`).toBe(false);
    slay(run, c.second, `${c.name}: its second wave`);
    fell = lastDeath(run, c.second);
  }
  // 2. IT LIFTS, because they fell: a second after the last death, with no watchdog, and with the archers over it still alive
  expect(wait(run, LIFT_CLEAR_S + 1, () => run.gates.isOpen(c.id)), `${c.name}: still shut ${(run.sim.time - fell).toFixed(2)} s after its last member fell`).toBe(true);
  // (soft: it fails the test, and he walks on, so one run shows the whole way)
  expect.soft(run.warnings, `${c.name}: the gate controller gave up on an enemy, or opened a gate by its watchdog`).toEqual([]);
  run.warnings.length = 0;
  expect(run.lifts.get(c.id)! - fell, `${c.name}: seconds from the last death to the lift`).toBeLessThanOrEqual(LIFT_CLEAR_S + 0.2);
  for (const q of c.over) expect(members(run, [q]).length, `${c.name}: group ${q}, over the court, should be alive when the gate lifts`).toBe(spawnedIn(run, [q]));
  for (const d of run.L.barredGates ?? []) if (d.id !== c.id && [...d.groups].sort().join() === [...g.groups].sort().join()) expect(run.gates.isOpen(d.id), `${c.name}: its side door ${d.id} is still shut`).toBe(true);
  console.log(`WALK ${c.name}: held, lifted ${(run.lifts.get(c.id)! - fell).toFixed(2)} s after the last death; ${run.sim.time.toFixed(1)} s in, at ${at(run.player.pos)}`);
  return x!.s0 - 1.2;
}
const through = (run: Run, c: Court): number => {
  const x = crossing(gateOf(run.L, c.id))!;
  outOfTheMoat(run);
  walk(run, nearWay(run), x.s1 + 3, `${c.name}: through the lifted gate`);
  if (c.over.length) slay(run, c.over, `${c.name}: the archers over the court`);
  return x.s1 + 3;
};
const ground = (L: Level, x: number, z: number, near: number): Vec3 => ({ x, y: new PhysicsWorld(L).groundHeight(x, z, near + 1).y, z });
/** He comes to `pos` FROM OUTSIDE its court, as a player does: a run that begins inside a court is a reload there — a rest, and its
 *  whites wait until he is 4 m from where he came back (`a rest with the reds dead…` judges that rule). */
function comeTo(run: Run, pos: Vec3): void {
  wait(run, 0.2);
  (run.player as unknown as { body: { reset(p: Vec3, ph: PhysicsWorld): void } }).body.reset({ x: pos.x, y: pos.y + 0.02, z: pos.z }, run.sim.physics);
}
/** a start in the gate box */
const atTheGateBox = (L: Level): Vec3 => ground(L, WAY[0][0], WAY[0][1], 66 + UP);

/** The end of a death: the world goes back to the last save point and he to this shrine (`rewind.testkit`), and the run's records with
 *  them: who is back has not died or woken yet, and a gate that is shut again has not lifted. */
function goBack(run: Run, shrineId: number | null): ReturnType<WorldRewind['rewind']> {
  const r = run.world.rewind(shrineId), back = new Set(r.back);
  for (const id of back) run.deaths.delete(id);
  for (const e of run.L.spawns.enemies) if (back.has(e.id)) run.woke.delete(e.groupId);
  for (const id of [...run.lifts.keys()]) if (!run.gates.isOpen(id)) run.lifts.delete(id);
  return r;
}
/** He dies in front of a shut gate, and the game takes the world and him back to the last shrine (`resumeAfterDeath` in `game/main.ts`). */
function dieAndResume(run: Run): void {
  run.topUp = false;
  wait(run, 5, () => {
    if (run.player.alive()) run.player.receiveHit({ attackerId: 0, kind: 'hazard', damage: 999, knockback: { x: 0, y: 2, z: -3 }, pos: { ...run.player.pos }, heavy: true }, run.sim.context(emptyInput(), FIXED_DT));
    return !run.player.alive();
  });
  expect(run.player.alive(), 'he would not die').toBe(false);
  wait(run, 1);
  const { pose } = goBack(run, run.tracker.last);
  expect(pose.source, `the resume at shrine ${run.tracker.last}`).toBe('point');
  run.topUp = true;
  wait(run, 0.5);
  expect(run.player.alive()).toBe(true);
}
/** the way's nearest point to him that he can walk straight to: nothing between them at knee or chest height */
function nearWay(run: Run): number {
  const p = run.player.pos;
  let best = -1, d = Infinity;
  for (let s = 0; s <= LENGTH; s += 0.25) {
    const q = pointAt(s), e = Math.hypot(q.x - p.x, q.z - p.z);
    if (e >= d || e > 25 || [0.5, 1.2].some((h) => run.sim.physics.raycast({ x: p.x, y: p.y + h, z: p.z }, { x: q.x, y: p.y + h, z: q.z }))) continue;
    d = e;
    best = s;
  }
  expect(best, `no straight way from ${at(p)} back to the main way`).toBeGreaterThanOrEqual(0);
  return best;
}

/** A bar as the closure must see it: with the lintel over it, one wall (it is fitted jamb to jamb and up to the lintel — `gates.test` —
 *  and the closure, on 1 m cells, climbs a half-metre bar's top where the lintel's underside meets it). */
function wallOf(L: Level, b: Box3): Box3 {
  const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
  const over = L.solids.filter((s) => cx > s.box.min.x && cx < s.box.max.x && cz > s.box.min.z && cz < s.box.max.z && Math.abs(s.box.min.y - b.max.y) < 0.3)[0]?.box;
  if (!over) return b;
  const alongX = b.max.x - b.min.x < b.max.z - b.min.z;
  return { min: { x: alongX ? over.min.x : b.min.x, y: b.min.y, z: alongX ? b.min.z : over.min.z }, max: { x: alongX ? over.max.x : b.max.x, y: over.max.y, z: alongX ? b.max.z : over.max.z } };
}

describe('the palace, from the gate box to inside the Shogun’s doors', () => {
  it('the way itself: nobody posted and every gate lifted, the real player walks it end to end', T, () => {
    const L = copy(), run = start(L, atTheGateBox(L), 0, { spawns: [], gardenWon: true });
    expect(wait(run, LIFT_CLEAR_S + 0.5, () => (L.barredGates ?? []).every((g) => run.gates.isOpen(g.id))), 'a gate with nobody in the sim to wait for stayed shut').toBe(true);
    const t0 = run.sim.time;
    walk(run, 0, LENGTH, 'the empty walk');
    console.log(`WALK empty: ${LENGTH.toFixed(0)} m in ${(run.sim.time - t0).toFixed(1)} s, ends at ${at(run.player.pos)}; gates on the level: ${(L.barredGates ?? []).map((g) => g.id).join(', ')}`);
    expect(run.player.pos.z).toBeGreaterThan(FORECOURT.gate.bar.z1);
  });

  // NOTHING IN HERE MAY FALL SILENT: a piece that is missing turns every row that needs it into a `todo`, which no run counts as red. When the garden was switched on,
  // gate 6 was gone, and 84 rows about courts that still stood went quiet at once. So whatever is missing is named here, and only the old west wing's two pieces may be
  it('no row of this file waits for a piece: only what went with the west wing is missing', () => {
    expect((Object.keys(PIECES) as Piece[]).filter((q) => !PIECES[q])).toEqual(GARDEN_STANDS ? [WELL, STAIR] : []);
    // (and nobody is posted in the palace whom no row knows: the squads of the courts, the garden's own, and the two pairs in the wards beside the gate box)
    const known = new Set([...COURTS.flatMap((c) => [...c.first, ...c.second, ...c.over, ...c.onWay]), ...(GARDEN_STANDS ? [GARDEN_GROUP, 518, 520] : [])]);
    if (GARDEN_STANDS) expect([...new Set(BUILT.spawns.enemies.filter((e) => e.groupId >= 500 && e.groupId < 600 && !known.has(e.groupId)).map((e) => e.groupId))]).toEqual([]);
  });

  // THE GARDEN's FOUR GROUNDS ON FOOT, nobody there and every gate lifted: from the way in along the plan's own paths through each season and out by the temple's gate.
  if (GARDEN_STANDS) it('the garden on foot: through the grounds of all four seasons, over its bridges, and out by the temple’s gate', T, () => {
    const L = copy(), S = GARDEN_PLAN.sidePaths as readonly (readonly (readonly [number, number])[])[], g4 = gateOf(L, 4), run = start(L, ground(L, ENTRANCE_SHRINE.x, ENTRANCE_SHRINE.z, 70 + UP), 0, { spawns: [], gardenWon: true });
    expect(wait(run, LIFT_CLEAR_S + 0.5, () => run.gates.isOpen(4)), 'the gate with nobody to wait for').toBe(true);
    const back = (q: readonly (readonly [number, number])[]) => [...q].reverse(), way: (readonly [number, number])[] = [
      [32, 844.5], [31, 851], [31, 859], ...S[3], ...S[0], ...S[7].slice(0, 1), ...back(S[6]), // south-east by the tower, and over the river's arm at x 98
      ...back(S[1]), [31, 873], ...S[8].slice(0, 9), [5, 884.5], [5, 862], [8.5, 859.8], // spring's length back to the seal, round to the lake and over the red bridge southward
      ...back(S[9].slice(0, 6)), ...S[9].slice(0, 17), ...S[11], [-10, 889.6], [0, 891.5], [0, 905], // autumn there and back, west round the lake through winter, to the gate
    ];
    const own: Record<number, (p: Vec3) => boolean> = {}, stood: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
    // (each season's OWN quarter: the middle, 32 by 32 m, is everybody's)
    for (const k of [1, 2, 3, 4] as const) own[k] = (p) => GARDEN_PLAN.grounds[k].slice(1).some((r) => p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1);
    const r = driveRoute(run.sim, run.player, [{ x: run.player.pos.x, z: run.player.pos.z }, ...way.map(([x, z]) => ({ x, z }))], { legTimeout: 30, onStep: () => { for (const k of [1, 2, 3, 4]) if (own[k](run.player.pos)) stood[k] += FIXED_DT; return null; } });
    console.log(`WALK GARDEN: ${run.sim.time.toFixed(0)} s, in spring ${stood[1].toFixed(0)} s, summer ${stood[2].toFixed(0)}, autumn ${stood[3].toFixed(0)}, winter ${stood[4].toFixed(0)}; ends at ${at(run.player.pos)}, ${r.failure ?? 'the whole way'}`);
    expect(r.failure ?? null, `the garden on foot: he is at ${at(run.player.pos)}`).toBeNull();
    for (const k of [1, 2, 3, 4]) expect(stood[k], `seconds on the ground of season ${k} alone`).toBeGreaterThan(5);
    expect(run.player.pos.z, 'through the temple’s gate').toBeGreaterThan(Math.max(...g4.bar.map((b) => b.max.z)) + 1);
    expect(run.player.hp(), 'unhurt').toBe(run.player.maxHp());
  });

  const POSTED = GARDEN_STANDS ? 25 : 48;
  step(`the pieces agree: ${POSTED} enemies, and every gate is still shut 2 s after the start`, [GARRISON, GATES], () => {
    const L = copy(), run = start(L, atTheGateBox(L), 0);
    expect(palaceSpawns(L).length).toBe(POSTED);
    wait(run, 2);
    expect((L.barredGates ?? []).filter((g) => run.gates.isOpen(g.id)).map((g) => `gate ${g.id} (groups ${g.groups})`)).toEqual([]);
  });

  step('the first gate alone: he clears the gate box, the portcullis lifts, and he walks into the drill yard', [GARRISON, GATES], () => {
    const L = copy(), run = start(L, atTheGateBox(L), 0), c = COURTS[0];
    wait(run, 2);
    clearCourt(run, c, 0);
    through(run, c);
    console.log(`WALK FIRST GATE: he stands in the drill yard at ${at(run.player.pos)}, ${run.sim.time.toFixed(1)} s in`);
    expect(run.player.pos.z).toBeGreaterThan(gateOf(L, 1).bar[0].max.z + 0.35);
  });

  // HE KILLS THE LAST OF THE FIRST SQUAD FROM THE GATE'S OWN APPROACH, OUTSIDE THE COURT'S BOX, AND JUST WAITS (the drawbridge's bank)
  for (const c of COURTS.filter((q) => q.second.length))
    step(`${c.name}: the first squad's last member dies while he stands at the gate, and he waits there`, [GARRISON, GATES, RISE], () => {
      const L = copy(), g = gateOf(L, c.id), all = [...c.first, ...c.second], p = pointAt(crossing(g)!.s0 - 1.2);
      const box = L.spawns.enemies.find((e) => c.second.includes(e.groupId))!.ambush!.leash!;
      const run = start(L, atTheGateBox(L), 0, { spawns: L.spawns.enemies.filter((e) => all.includes(e.groupId)) });
      comeTo(run, ground(L, p.x, p.z, g.court.min.y + 0.5));
      wait(run, 0.5);
      const from = { ...run.player.pos }, inside = inXZ(from, box);
      slay(run, c.first, `${c.name}: its first squad`);
      const t0 = run.sim.time, up = () => members(run, c.second).some((a) => a.awareness() !== 'unaware');
      wait(run, 170, () => up() || run.gates.isOpen(c.id));
      const waited = run.sim.time - t0, rose = up(), opened = run.gates.isOpen(c.id);
      let back = 0;
      if (!rose && !opened) {
        // back along the way, half a metre at a time, until they rise
        const at0 = nearWay(run);
        while (back < 30 && !up()) { back += 0.5; const q = pointAt(at0 - back); driveRoute(run.sim, run.player, [{ x: run.player.pos.x, z: run.player.pos.z }, q], { legTimeout: 3, arrive: 0.3 }); }
      }
      console.log(`WALK WAITING ${c.name}: he stands at ${at(from)}, ${inside ? 'inside' : 'OUTSIDE'} the court's box; ${rose ? `the whites rise after ${waited.toFixed(2)} s` : opened ? `the gate opens by itself after ${waited.toFixed(0)} s` : `nothing happens in ${waited.toFixed(0)} s; they rise once he has walked back ${back.toFixed(1)} m, at ${at(run.player.pos)}`}; warnings: ${run.warnings.length}`);
      expect(rose, `${c.name}: standing at the gate at ${at(from)}, ${waited.toFixed(0)} s after the last of its first squad died, its second wave is still hidden and the gate ${opened ? 'has opened by itself' : 'shut'}; walking back ${back.toFixed(1)} m raises them`).toBe(true);
    });

  // WHEREVER HE CAN STAND AND FIGHT, THE NEXT SQUAD STILL RISES (the captain's check): the last of the first squad dies while he stands on
  // each threshold, stair, walk and bridge approach touching the three courts with hidden whites. On the way OUT and ON the court's own
  // walks they rise with him standing there; on the way IN it is enough that they rise as he walks on (`on`: a point of the floor).
  const ALL_PLACES: { gate: number; where: string; kind: 'in' | 'on' | 'out'; x: number; y: number; z: number; on?: XZ[]; wide?: true }[] = [
    { gate: 2, where: "the sanmon's passage", kind: 'in', x: 28, y: 68, z: 790.2, on: [[26, 799.5]] },
    { gate: 2, where: "W1's walk, west", kind: 'on', x: 0, y: 70.5, z: 790.3 },
    { gate: 2, where: "W1's rubble ramp", kind: 'on', x: -35.7, y: 69.4, z: 794.4 },
    { gate: 2, where: "W1's stair at x 6", kind: 'on', x: 6, y: 69.4, z: 793.8 },
    { gate: 2, where: "W1's walk, east", kind: 'on', x: 45, y: 70.5, z: 790.3 },
    { gate: 2, where: "W1's stair at x 50", kind: 'on', x: 50, y: 69.4, z: 793.8 },
    { gate: 2, where: "W2's walk", kind: 'out', x: 10, y: 70.5, z: 820.5, on: [[52, 820.6], [52, 813]] },
    { gate: 2, where: "W2's rubble ramp", kind: 'out', x: -28, y: 69.4, z: 816 },
    { gate: 2, where: "W2's stair at x 52", kind: 'out', x: 52, y: 69.4, z: 816.8 },
    { gate: 2, where: "W2's walk at its door", kind: 'out', x: -30, y: 70.5, z: 820, on: [[-28, 820.6], [-28, 811]] },
    { gate: 2, where: "the postern's threshold", kind: 'out', x: 62, y: 68, z: 807, on: [[57, 807]] },
    { gate: 2, where: "G-D's approach", kind: 'out', x: -34, y: 68, z: 817.6 },
    { gate: 4, where: "G3's passage", kind: 'in', x: 32, y: 68, z: 834.8, on: [[31, 845]] },
    { gate: 4, where: "W4's walk, east", kind: 'on', x: 10, y: 70.5, z: 834.7 },
    { gate: 4, where: "W4's east flight", kind: 'on', x: 25, y: 69.4, z: 838 },
    { gate: 4, where: "W4's west flight", kind: 'on', x: -19.5, y: 69.4, z: 838 },
    { gate: 4, where: "W4's walk at its door", kind: 'out', x: -27, y: 70.5, z: 834.5 },
    { gate: 4, where: 'the drawbridge approach', kind: 'out', x: -26.8, y: 68, z: 856 },
    { gate: 4, where: "the moat's floor", kind: 'out', x: -26.6, y: 65, z: 850 },
    { gate: 4, where: "the moat's north flight", kind: 'out', x: -26, y: 66.5, z: 866 },
    { gate: 4, where: "the terrace face's top", kind: 'out', x: -28, y: 72.5, z: 890, on: [[-21, 890], [-16, 890]] },
    { gate: 4, where: "the gorge stair's foot", kind: 'out', x: 47, y: 68, z: 838, on: [[35, 842]] },
    { gate: 8, where: 'the west gap', kind: 'in', x: -21.6, y: 78, z: 910.5, on: [[-8, 911.7], [0, 913], [0, 919]] },
    { gate: 8, where: "S4's top landing", kind: 'in', x: -25, y: 78, z: 913, on: [[-20, 910.5], [-8, 911.7], [0, 913], [0, 919]] },
    { gate: 8, where: 'the east doorway', kind: 'in', x: 21.8, y: 78, z: 920, on: [[18.5, 922], [6, 920]] },
    { gate: 8, where: "the doors' approach", kind: 'out', x: 0, y: 78, z: 933.2 },
    // the forecourt's worst spots (the combat coder's): with the trigger over its whole floor they rise wherever he stands in it
    { gate: 8, where: 'the north-west corner', kind: 'on', x: -20.9, y: 78, z: 933.9, wide: true },
    { gate: 8, where: 'the north-east corner', kind: 'on', x: 20.9, y: 78, z: 933.9, wide: true },
    { gate: 8, where: 'the lee of the bell', kind: 'on', x: -15, y: 78, z: 917.2, wide: true },
    { gate: 8, where: 'the lee of the west screen', kind: 'on', x: -14, y: 78, z: 912.6, wide: true },
    { gate: 8, where: 'just inside the east doorway', kind: 'on', x: 20.6, y: 78, z: 920, wide: true },
    { gate: 8, where: 'the farthest place, the south-east plinth', kind: 'on', x: 20.9, y: 79, z: 907, wide: true },
  ];
  // (with the garden: the old garden's twelve and the west wing's are gone with their rooms, the forecourt's east doorway is walled up, and he comes up the great stair)
  const PLACES = !GARDEN_STANDS ? ALL_PLACES : [
    ...ALL_PLACES.filter((q) => q.gate !== 4 && !['the west gap', "S4's top landing", 'the east doorway'].includes(q.where)),
    { gate: 8, where: 'the great stair, halfway up', kind: 'in' as const, x: 0, y: 72.1, z: 905, on: [[0, 913], [0, 919]] as XZ[] },
    { gate: 8, where: 'the head of the great stair, at the shrine', kind: 'in' as const, x: 0, y: 78, z: 913, on: [[0, 919], [0, 925]] as XZ[] },
  ];
  for (const q of PLACES) q.y += UP;
  // THE SIDE WAYS OUT (the lead's ruling): the only places touching these courts where the whites may stay down with him standing there.
  // At each he is not held — he walks back in with every gate from this court on still barred — and doing so raises them at once, with
  // their cue, and no cut lands before their full tell has run. A fourth such place fails its own `the next squad rises` step.
  /** THE KNOWN GAP (the palace owner, for tonight's build): W2's top lies outside the drill yard's box, so there the whites stay down
   *  until he comes down off it. Each place is still walked: they must rise on his way down, and one that starts to rise with him up
   *  there fails, so that it is taken off this list. */
  const KNOWN_GAP = ["W2's walk", "W2's walk at its door"];
  const SIDE_WAYS = GARDEN_STANDS ? ["the postern's threshold"] : ["the postern's threshold", "the terrace face's top", "the gorge stair's foot"];
  it('every opening the palace map gives these courts has a place in the list', () => {
    // (the courts with hidden whites; the garden has none of this kind)
    const g = fortGraph(BUILT), space: Record<number, string> = GARDEN_STANDS ? { 2: 'KD', 8: 'K8' } : { 2: 'KD', 4: 'K5', 8: 'K8' };
    expect(Object.keys(space).map(Number)).toEqual(COURTS.filter((c) => c.second.length).map((c) => c.id).sort((a, b) => a - b));
    const bare = Object.entries(space).flatMap(([gate, id]) => g.links.filter((l) => l.a === id || l.b === id)
      .filter((l) => !PLACES.some((q) => q.gate === Number(gate) && inXZ(q, l.at, 2.5) && q.y >= l.at.min.y - 1 && q.y <= l.at.max.y + 1))
      .map((l) => `gate ${gate}: ${l.a}–${l.b} (${l.kind}) x ${l.at.min.x.toFixed(1)} … ${l.at.max.x.toFixed(1)}, z ${l.at.min.z.toFixed(1)} … ${l.at.max.z.toFixed(1)}`));
    expect(bare).toEqual([]);
    expect(SIDE_WAYS.filter((w) => !PLACES.some((q) => q.where === w))).toEqual([]);
  });
  for (const q of PLACES.filter((z) => SIDE_WAYS.includes(z.where)))
    step(`a side way out, ${q.where}: he is not held there, and walking back into the court raises the whites with their full warning`, [GARRISON, GATES, RISE], () => {
      const L = copy(), i = COURTS.findIndex((c) => c.id === q.gate), c = COURTS[i], before = new Set(COURTS.slice(0, i).flatMap((z) => [...z.first, ...z.second, ...z.over, ...z.onWay]));
      const opened = openedBy(L, COURTS.slice(0, i));
      applySaveToLevel(L, { beaten: [], killed: L.spawns.enemies.filter((e) => before.has(e.groupId)).map((e) => e.id), spent: [] });
      const run = start(L, ground(L, q.x, q.z, q.y + 0.4), 0, { opened });
      wait(run, 0.5);
      slay(run, c.first, `${c.name}: its first squad`);
      wait(run, 3);
      const ids = new Set(L.spawns.enemies.filter((e) => c.second.includes(e.groupId)).map((e) => e.id)), up = () => members(run, c.second).some((a) => a.awareness() !== 'unaware');
      let cue = -1, hurt = -1;
      run.sim.events.on('ambush', (e) => { if (cue < 0 && c.second.includes(e.groupId)) cue = run.sim.time; });
      run.sim.events.on('hit', (e) => { if (hurt < 0 && ids.has(e.attackerId)) hurt = run.sim.time; });
      const early = up();
      for (const g of (L.barredGates ?? []).filter((z) => !opened.includes(z.id))) expect(run.gates.isOpen(g.id), `${q.where}: gate ${g.id} is open`).toBe(false);
      const r = driveRoute(run.sim, run.player, [{ x: run.player.pos.x, z: run.player.pos.z }, ...q.on!.map(([x, z]) => ({ x, z }))], { legTimeout: 10, arrive: 0.6 });
      expect(r.failure ?? null, `${q.where}: held there: he is at ${at(run.player.pos)}`).toBeNull();
      const t0 = run.sim.time;
      expect(wait(run, 1, up), `${q.where}: back in the court at ${at(run.player.pos)} for a second, the whites are ${list(members(run, c.second))}`).toBe(true);
      const rose = run.woke.get(c.second[0]) ?? run.sim.time;
      wait(run, 8, () => hurt >= 0);
      console.log(`WALK SIDE WAY ${q.where}: ${early ? 'they had risen with him out there' : `they rise ${rose <= t0 ? 'on his way in' : `${(rose - t0).toFixed(2)} s after he is back in`}`}; cue ${cue < 0 ? 'NONE' : `${(cue - rose).toFixed(2)} s from the rise`}; first cut ${hurt < 0 ? 'none in 8 s' : `${(hurt - rose).toFixed(2)} s after it`}`);
      expect(cue, `${q.where}: no ambush cue`).toBeGreaterThanOrEqual(0);
      if (hurt >= 0) expect(hurt - rose, `${q.where}: a cut before their full tell`).toBeGreaterThanOrEqual(PHANTOM.appearTell);
    });
  for (const q of PLACES.filter((z) => !SIDE_WAYS.includes(z.where)))
    step(`${KNOWN_GAP.includes(q.where) ? 'KNOWN GAP, only once he comes down: ' : ''}the next squad rises: the last red of ${COURTS.find((c) => c.id === q.gate)!.name} dies while he stands on ${q.where}`, q.wide ? [GARRISON, GATES, RISE, WIDE] : [GARRISON, GATES, RISE], () => {
      const L = copy(), c = COURTS.find((z) => z.id === q.gate)!, all = [...c.first, ...c.second];
      const run = start(L, atTheGateBox(L), 0, { spawns: L.spawns.enemies.filter((e) => all.includes(e.groupId)) });
      comeTo(run, ground(L, q.x, q.z, q.y + 0.4));
      wait(run, 0.5);
      const from = { ...run.player.pos };
      expect(Math.hypot(from.x - q.x, from.y - q.y, from.z - q.z), `${q.where}: he is put at (${q.x}, ${q.y}, ${q.z}) and stands at ${at(from)}`).toBeLessThan(1.2);
      slay(run, c.first, `${c.name}: its first squad`);
      const t0 = run.sim.time, up = () => members(run, c.second).some((a) => a.awareness() !== 'unaware');
      wait(run, 10, up);
      const gap = KNOWN_GAP.includes(q.where);
      if (gap) expect(up(), `${q.where}: the whites rise with him up there now: take it off KNOWN_GAP`).toBe(false);
      let how = up() ? `they rise ${(run.sim.time - t0).toFixed(2)} s after, with him standing there` : 'NOT with him standing there for 10 s';
      if (!up() && q.on) {
        const t1 = run.sim.time;
        let far = '';
        driveRoute(run.sim, run.player, [{ x: from.x, z: from.z }, ...q.on.map(([x, z]) => ({ x, z }))], { legTimeout: 6, arrive: 0.5, onStep: () => (up() ? 'up' : null) });
        far = Math.hypot(run.player.pos.x - from.x, run.player.pos.z - from.z).toFixed(1);
        how += up() ? `; they rise ${(run.sim.time - t1).toFixed(2)} s after he walks on, ${far} m in` : `; nor ${far} m further in, at ${at(run.player.pos)}`;
      }
      console.log(`WALK RISE gate ${c.id} [${gap ? 'KNOWN GAP' : q.kind}] ${q.where} ${at(from)}: ${how}`);
      expect(up(), `${c.name}, ${q.where} at ${at(from)}: ${how}`).toBe(true);
      if (!q.wide) return;
      // (at once, and they stay out: ten seconds on none has gone home)
      expect(run.sim.time - t0, `${q.where}: seconds from the last red to the whites`).toBeLessThanOrEqual(0.1);
      // (he stands within a blow's push of the court's edge at some of them: knocked out through it, he is put back at once, or they
      //  would go home after a second, as they should)
      const box = L.spawns.enemies.find((e) => c.second.includes(e.groupId))!.ambush!.leash!;
      let knocked = 0, far = 0;
      const home = () => members(run, c.second).filter(asleep);
      const hold = () => {
        far = Math.max(far, Math.hypot(run.player.pos.x - from.x, run.player.pos.z - from.z));
        if (inXZ(run.player.pos, box)) return;
        knocked++;
        (run.player as unknown as { body: { reset(p: Vec3, ph: PhysicsWorld): void } }).body.reset({ ...from, y: from.y + 0.02 }, run.sim.physics);
      };
      wait(run, 1, () => (hold(), false));
      const gone = wait(run, 10, () => (hold(), home().length > 0));
      console.log(`WALK STAY ${q.where}: ${gone ? 'GONE HOME' : 'all still out 10 s on'}; blows moved him up to ${far.toFixed(1)} m${knocked ? `, and out of the court ${knocked} times (put back)` : ''}`);
      expect(gone, `${q.where}: gone home: ${list(home())}, with him at ${at(run.player.pos)}`).toBe(false);
    });

  for (const [k, c] of COURTS.entries()) {
    // THE PARKOUR THE USER APPROVED leads round two of them (the terrace's face past the barricade, the slot gorge past G6): there the
    // closure is kept to the court and 5 m round its bar — nothing goes through, over or under it; for the rest, the whole palace
    // A SIEVE, NOT A VERDICT: what it never reaches is shut; a route it does report may still be one nobody can do (it works on 1 m cells).
    // So it is out of the default run until its routes are confirmed by the real player: PALACE_GATE_SEARCH=1 turns it on (≈ 3.5 min)
    const local = c.id === 5 || c.id === 6;
    if (!SEARCH) { it.skip(`no way past ${c.name} while it is barred — PALACE_GATE_SEARCH=1 runs the search`, () => {}); continue; }
    step(`no way past ${c.name} while it is barred: jumps, climbs, wall runs and Phase included${local ? ' (its own court; the approved parkour goes round)' : ''}`, [GATES], () => {
      const L = copy();
      // (the closure knows no slide-off top; a tree's is the top it never stands on, so the flagged ones take that tag here)
      for (const q of L.solids) if (q.slideTop) q.tag = 'trunk';
      const g = gateOf(L, c.id), x = crossing(g)!, shut = COURTS.slice(k).map((q) => gateOf(L, q.id).groups.join());
      const bars = (but?: BarredGate) => (L.barredGates ?? []).filter((q) => q !== but && shut.includes(q.groups.join())).flatMap((q) => q.bar.map((z) => wallOf(L, z)));
      const b = g.bar[0], dom = local
        ? { x0: Math.min(g.court.min.x, b.min.x - 5), z0: Math.min(g.court.min.z, b.min.z - 5), x1: Math.max(g.court.max.x, b.max.x + 5), z1: Math.max(g.court.max.z, b.max.z + 5) }
        : { x0: -72, z0: 740, x1: 118, z1: 966 };
      const a = pointAt(x.s0 - 1.5), from = [ground(L, a.x, a.z, g.court.min.y + 0.5)], far = pointAt(x.s1 + 2), farY = ground(L, far.x, far.z, g.court.min.y + 5).y;
      const beyond = (extra: Box3[]) => {
        const cl = reachClosure(L, dom, from, extra), i = cl.near(far.x, far.z, 1.5).find((q) => cl.reached[q] && Math.abs(cl.nodes[q].y - farY) < 1.2);
        return i === undefined ? null : cl.chain(i).join(' → ');
      };
      expect(beyond(bars(g)), `${c.name}: the check itself: with this one bar gone the far side must be reached`).not.toBeNull();
      const chain = beyond(bars());
      if (chain) console.log(`WALK ROUND ${c.name}: ${chain.slice(-900)}`);
      expect(chain && `reached at (${far.x.toFixed(1)}, ${far.z.toFixed(1)})`, `${c.name}: a way past it while barred`).toBeNull();
    });
  }

  step('the whole walk: each gate holds, lifts when its squads fall, second waves rise in turn, and a hurt player is healed before his doors', [GARRISON, GATES, RISE, HEAL], () => {
    const L = copy(), run = start(L, atTheGateBox(L), 0);
    wait(run, 2);
    let s = 0;
    for (const c of COURTS) {
      if (GARDEN_STANDS && c.id === 8) {
        // THE FULL HEAL: one heart left, he comes up the great stair, and the Forecourt shrine makes him whole before the last court
        const sh = SHRINES[2];
        run.topUp = false;
        run.player.health.hp = 1;
        run.shrineHeals.length = 0;
        let k = s;
        while (k < LENGTH && Math.hypot(pointAt(k).x - sh.x, pointAt(k).z - sh.z) > 0.3) k += 0.1;
        walk(run, s, k, 'up the great stair to the Forecourt shrine');
        expect(run.tracker.last, 'the shrine he last reached').toBe(shrineAt(L, sh)!.id);
        expect(run.player.hp(), `hearts at ${at(run.player.pos)}, at the shrine`).toBe(run.player.maxHp());
        expect(run.shrineHeals, 'one heal, of every heart he lacked').toEqual([run.player.maxHp() - 1]);
        run.topUp = true;
        s = k;
      }
      s = clearCourt(run, c, s);
      if (c.id !== 8) s = through(run, c);
    }
    // THE FULL HEAL: one heart left, he walks to the basin itself (its south side, (−10, 930))
    if (GARDEN_STANDS) {
      // (a figure, not a rule: a shrine heals once a run. Hurt by the last court's five, what does the shrine behind him still give, two steps from the Shogun's doors?)
      const sh = SHRINES[2];
      run.topUp = false;
      run.player.health.hp = 1;
      run.shrineHeals.length = 0;
      const r = driveRoute(run.sim, run.player, [run.player.pos, { x: 0, z: 926 }, { x: sh.x, z: sh.z }].map((p) => ({ x: p.x, z: p.z })), { legTimeout: 15, arrive: 0.3 });
      wait(run, 1);
      console.log(`WALK AFTER THE LAST COURT: back at the Forecourt shrine with 1 heart of ${run.player.maxHp()} (${r.failure ?? 'he stands at it'}): it gives him ${run.shrineHeals.reduce((x, y) => x + y, 0)}, he has ${run.player.hp()}`);
      run.topUp = true;
    }
    if (!GARDEN_STANDS) {
      const h = gateOf(L, 8).heal!;
      run.topUp = false;
      run.player.health.hp = 1;
      run.heals.length = 0;
      const r = driveRoute(run.sim, run.player, [run.player.pos, { x: -10, z: 930 }].map((p) => ({ x: p.x, z: p.z })), { legTimeout: 15, arrive: 0.3 });
      expect(r.failure ?? null, 'the walk to the basin').toBeNull();
      expect(Math.hypot(run.player.pos.x + 10, run.player.pos.z - 930), `he stands at the basin: ${at(run.player.pos)}`).toBeLessThan(0.6);
      expect(inXZ(run.player.pos, h), 'the basin is in the heal box').toBe(true);
      wait(run, 0.5);
      expect(run.player.hp(), `hearts at ${at(run.player.pos)}, inside the heal box`).toBe(run.player.maxHp());
      expect(run.heals, 'one heal, at gate 8').toEqual([{ gateId: 8, amount: run.player.maxHp() - 1 }]);
    }
    walk(run, nearWay(run), LENGTH, 'through his doors');
    expect(run.player.pos.z, 'inside his hall').toBeGreaterThan(FORECOURT.gate.bar.z1);
    console.log(`WALK whole: ${run.sim.time.toFixed(1)} s, ends at ${at(run.player.pos)}`);
  });

  // (at each gate one red of its court falls to him first: killed after the shrine, whatever the way's own squads were)
  step('no trap: he dies before each gate past a shrine, resumes at that shrine with everyone he killed since alive again, and still finishes', [GARRISON, GATES, RISE, SHRINE], () => {
    const L = copy(), run = start(L, atTheGateBox(L), 0);
    wait(run, 2);
    let s = 0;
    for (const c of COURTS) {
      const sh = SHRINES.find((q) => q.next === c.id);
      let onWay = c.onWay;
      if (sh) {
        const cp = shrineAt(L, sh)!, c0 = crossing(gateOf(L, c.id))!;
        if (c.onWay.length) slay(run, c.onWay, `${c.name}: the squad on the way`);
        walk(run, s, c0.s0 - 1.2, `${sh.name}: on to the next gate`);
        expect(run.tracker.last, `${sh.name}: the shrine he last reached, walking the main way past it`).toBe(cp.id);
        // (the garden: nobody of this file's to kill there, he dies before its shut gate)
        const [red, ...others] = members(run, c.first);
        if (!c.won) slay(run, c.first, `${sh.name}: one red of the court ahead`, others.map((a) => a.id));
        // who fell up to the save point, and who after it
        const { point, takenAt } = run.world, fell = [...run.deaths].sort((a, b) => a[0] - b[0]);
        const before = fell.filter(([, t]) => t <= takenAt).map(([id]) => id), after = fell.filter(([, t]) => t > takenAt).map(([id]) => id);
        expect(point.killed, `${sh.name}: the dead of the save point are those who fell before it`).toEqual(before);
        expect(before.length, `${sh.name}: somebody fell before the shrine`).toBeGreaterThan(0);
        if (!c.won) expect(after, `${sh.name}: the red fell after the shrine`).toContain(red.id);
        dieAndResume(run);
        const alive = new Set((run.sim.actors as Body[]).filter((a) => a.id !== run.player.id && a.hp() > 0).map((a) => a.id));
        expect(before.filter((id) => alive.has(id)), `${sh.name}: killed before the shrine, and back`).toEqual([]);
        expect(after.filter((id) => !alive.has(id)), `${sh.name}: killed after the shrine, and still dead`).toEqual([]);
        // whoever is back and is not of the court ahead stands on his way: he has to beat them again
        const again = new Set(L.spawns.enemies.filter((e) => after.includes(e.id)).map((e) => e.groupId));
        onWay = [...again].filter((q) => ![...c.first, ...c.second, ...c.over].includes(q));
        console.log(`WALK DEATH ${sh.name}: ${before.length} stay dead, ${after.length} are back (${after.join(', ')}); on the way again: ${onWay.join(', ') || 'nobody'}`);
        expect(Math.hypot(run.player.pos.x - cp.pos.x, run.player.pos.z - cp.pos.z), `${sh.name}: he resumes at ${at(run.player.pos)}`).toBeLessThanOrEqual(3);
        expect(run.gates.isOpen(c.id), `${sh.name}: ${c.name} opened by his death`).toBe(false);
        s = nearWay(run);
      }
      s = clearCourt(run, { ...c, onWay }, s);
      s = through(run, c);
    }
    walk(run, s, LENGTH, 'through his doors');
    expect(run.player.pos.z).toBeGreaterThan(FORECOURT.gate.bar.z1);
  });

  for (const sh of SHRINES)
    step(`no trap: a reload at ${sh.name} (the save's kills and lifted gates) opens the way to the next gate and through it`, [GARRISON, GATES, RISE, SHRINE], () => {
      const L = copy(), i = COURTS.findIndex((c) => c.id === sh.next), before = COURTS.slice(0, i), dead = new Set(before.flatMap((c) => [...c.first, ...c.second, ...c.over, ...c.onWay]));
      const opened = openedBy(L, before);
      const cp = shrineAt(L, sh)!, pt = resumePoint(L, cp.id, { pos: cp.pos, yaw: 0 });
      applySaveToLevel(L, { beaten: [], killed: L.spawns.enemies.filter((e) => dead.has(e.groupId)).map((e) => e.id), spent: [] });
      const run = start(L, { ...cp.pos }, pt.yaw, { opened });
      run.tracker.restore(cp.id, [cp.id]);
      wait(run, 2);
      expect(run.gates.openedIds(), `${sh.name}: the gates open 2 s after the reload`).toEqual([...opened].sort((a, b) => a - b));
      clearCourt(run, COURTS[i], nearWay(run));
      through(run, COURTS[i]);
    });

  // A SAVE MADE BEFORE THE HALL (at the Sanmon shrine with the drill yard still to clear, or with gate 2 lifted): its two are alive and gate 5 is barred,
  // it stays so while either lives, and opens when both have fallen; the lane's gate waits for its own squad
  for (const [when, done] of [['at the Sanmon shrine', 1], ['right after gate 2', 2]] as const)
    step(`a save from before the hall, ${when}: after the reload gate 5 is shut with 3020 and 3021 alive, and it opens once both have fallen`, [GARRISON, GATES, SHRINE], () => {
      const L = copy(), before = COURTS.slice(0, done), dead = new Set(before.flatMap((c) => [...c.first, ...c.second])), hall = COURTS.find((c) => c.id === 5)!;
      const opened = openedBy(L, before);
      const cp = shrineAt(L, SHRINES[0])!, pt = resumePoint(L, cp.id, { pos: cp.pos, yaw: 0 });
      applySaveToLevel(L, { beaten: [], killed: L.spawns.enemies.filter((e) => dead.has(e.groupId)).map((e) => e.id), spent: [] });
      const run = start(L, { ...cp.pos }, pt.yaw, { opened }), alive = () => members(run, hall.first).map((a) => a.id).sort();
      run.tracker.restore(cp.id, [cp.id]);
      wait(run, 2);
      expect(run.gates.openedIds()).toEqual([...opened].sort((a, b) => a - b));
      expect([run.gates.isOpen(2), run.gates.isOpen(5), alive()]).toEqual([done === 2, false, [3020, 3021]]);
      if (done === 1) clearCourt(run, COURTS[1], nearWay(run));
      // (in by the door, down on the hall's floor: he stands in its court when they fall)
      const door = crossing(gateOf(L, 2))!.s1, [ix, iz] = [-37.5, 836];
      walk(run, nearWay(run), door + 3, 'through G-D');
      const r = driveRoute(run.sim, run.player, [{ x: run.player.pos.x, z: run.player.pos.z }, { x: -37.5, z: 828.5 }, { x: ix, z: iz }], { legTimeout: 15 });
      expect(r.failure ?? null, `into the hall: he is at ${at(run.player.pos)}`).toBeNull();
      slay(run, [508], 'the hall\'s red');
      wait(run, LIFT_CLEAR_S + 0.5);
      expect([alive(), run.gates.isOpen(5)], 'the red dead, the heavy alive').toEqual([[3020], false]);
      slay(run, [521], 'the hall\'s heavy');
      expect(wait(run, LIFT_CLEAR_S + 1, () => run.gates.isOpen(5)), 'both dead, and gate 5 is still shut').toBe(true);
      expect([run.gates.isOpen(3), run.warnings]).toEqual([false, []]);
    });

  // NOT THERE UNTIL THEY RISE (contract: `ambush.unseen`; 502, 507 and K9's 517): with one red left alive, he walks through every
  // white's post, stands on it, cuts, spins, throws and dashes there, and every kind of blow of his is delivered at it. None lands,
  // none wakes one, none moves one or shows one, and the gate stays shut. Then the last red falls, and they come with one cue.
  const UNSEEN_SQUADS = ([[502, 501, 'the drill yard'], [507, 506, 'the garden'], [517, 516, 'the upper ward']] as const).filter(([gid]) => !GARDEN_STANDS || gid === 502);
  it('every squad that is not there until it rises has its row below', () => {
    expect([...new Set(palaceSpawns(BUILT).filter((e) => (e.ambush as { unseen?: boolean } | undefined)?.unseen).map((e) => e.groupId))].sort()).toEqual(UNSEEN_SQUADS.map(([gid]) => gid));
  });
  for (const [gid, first, name] of UNSEEN_SQUADS)
    step(`the unseen whites of ${name} (${gid}): nothing he does wakes, moves or hits them before they rise`, [GARRISON, GATES, RISE, UNSEEN], () => {
      const L = copy(), gate = (L.barredGates ?? []).find((g) => g.groups.includes(gid)), sp = L.spawns.enemies.filter((e) => e.groupId === first || e.groupId === gid);
      const w0 = sp.find((e) => e.groupId === gid)!;
      const run = start(L, ground(L, w0.pos.x + 5, w0.pos.z, w0.pos.y + 0.5), 0, { spawns: sp });
      const cues: number[] = [], shown: string[] = [];
      run.sim.events.on('ambush', (e) => void (e.groupId === gid && cues.push(run.sim.time)));
      const whites = members(run, [gid]), hp = new Map(whites.map((a) => [a.id, a.hp()])), post = new Map(whites.map((a) => [a.id, { ...a.pos }])), reds = members(run, [first]), held = new Map(reds.map((a) => [a.id, { ...a.pos }]));
      expect(whites.length).toBeGreaterThan(0);
      const keep = reds[0], trace: string[] = [], court = gate?.court;
      let lastHit = 'nothing', lastLine = '';
      run.sim.events.on('hit', (e) => void (e.targetId === keep.id && (lastHit = `${e.kind} for ${e.damage} by ${e.attackerId} at ${run.sim.time.toFixed(2)} s`)));
      // (the kept red, tick by tick: a line whenever anything about him changes)
      const watchRed = () => {
        const line = `hp ${keep.hp()}, ${keep.awareness()}, ${court ? (holdsCourt(run.sim, court, keep) ? 'counted' : 'NOT COUNTED') : 'no gate'}, y ${keep.pos.y.toFixed(2)}, last hit: ${lastHit}`;
        if (line !== lastLine) trace.push(`${run.sim.time.toFixed(2)} s at ${at(keep.pos)}: ${line}`);
        lastLine = line;
      };
      const bad = (when: string) => {
        watchRed();
        for (const a of whites) {
          const v = a.view(), p = post.get(a.id)!, d = Math.hypot(a.pos.x - p.x, a.pos.y - p.y, a.pos.z - p.z);
          const why = [a.awareness() !== 'unaware' && `awake (${a.awareness()})`, a.hp() !== hp.get(a.id) && `hp ${a.hp()}`, (v.presence ?? 1) !== 0 && `presence ${v.presence ?? 1}`, d > 0.05 && `moved ${d.toFixed(2)} m`].filter(Boolean);
          if (why.length && shown.length < 6) shown.push(`${a.id} ${when}: ${why.join(', ')}`);
        }
        if (cues.length && shown.length < 6) shown.push(`a cue ${when}; the kept red ${keep.id}: hp ${keep.hp()} at ${at(keep.pos)}, ${keep.awareness()}; warnings: ${run.warnings.join(' / ') || 'none'}`);
        if (gate && run.gates.isOpen(gate.id) && shown.length < 6) shown.push(`gate ${gate.id} opened ${when}`);
      };
      // (one red is kept, unhurt and at his post: while he lives they may not rise; the others fall)
      // (his hp too: the player's thrown blades find him across the yard, and his death would raise them, rightly)
      const full = keep.hp(), hold = keep as unknown as { health: { hp: number } };
      run.pin = () => { if (keep.hp() > 0) { hold.health.hp = full; Object.assign(keep.pos, held.get(keep.id)!); } };
      wait(run, 0.5);
      bad('at the start');
      slay(run, [first], `${name}: all its reds but one`, [keep.id]);
      let nearest = Infinity;
      for (const a of whites) {
        const p = post.get(a.id)!, through = [{ x: p.x + 3, z: p.z }, { x: p.x, z: p.z }, { x: p.x - 3, z: p.z }, { x: p.x, z: p.z }];
        let close = Infinity;
        const r = driveRoute(run.sim, run.player, [{ x: run.player.pos.x, z: run.player.pos.z }, ...through], { legTimeout: 6, arrive: 0.25, onStep: () => { close = Math.min(close, Math.hypot(run.player.pos.x - p.x, run.player.pos.z - p.z)); bad(`as he walks through ${a.id}'s post`); return null; } });
        expect(r.failure ?? null, `through ${a.id}'s post: he is at ${at(run.player.pos)}`).toBeNull();
        nearest = Math.min(nearest, close);
        expect(close, `metres from the middle of ${a.id}'s post`).toBeLessThan(0.3);
        // the player's own blows, by the keys: a cut, a held spin, a throw, a dash, standing on the post
        for (let n = 0; n < 420; n++) {
          const i = still(run), k = n % 140;
          if (k === 0) { i.pressed.attack = true; i.down.attack = true; }
          if (k >= 20 && k < 80) { i.down.attack = true; i.held.attack = (k - 20) * FIXED_DT; if (k === 20) i.pressed.attack = true; }
          if (k === 80) i.released.attack = true;
          if (k === 100) { i.pressed.throw = true; i.down.throw = true; }
          if (k === 101) i.released.throw = true;
          if (k === 120) { i.pressed.dodge = true; i.down.dodge = true; i.move = { x: 0, y: 1 }; }
          run.sim.step(i, FIXED_DT);
          bad(`as he fights on ${a.id}'s post`);
        }
        // …and every kind of blow, delivered straight at it
        for (const kind of ['swipe', 'spin', 'shuriken', 'drop', 'fire', 'sprintSlash', 'legSweep', 'heavy', 'launcher', 'finisher', 'assassination'] as const) {
          const res = deliverHit(run.sim.context(emptyInput(), FIXED_DT), a, makeHit(run.player as unknown as Actor, a, { kind, damage: 50, knockback: 4, heavy: true }));
          if (res.applied && shown.length < 6) shown.push(`${a.id}: a ${kind} landed`);
          run.sim.step(still(run), FIXED_DT);
          bad(`after a ${kind} at ${a.id}`);
        }
      }
      wait(run, 2);
      bad('two seconds later');
      if (shown.length) console.log(`WALK KEPT RED ${name}: ${trace.slice(-14).join(' | ')}`);
      expect(shown).toEqual([]);
      // the last red falls, with him where he is: they come, with one cue (a later one may only be a withdrawn white's return)
      run.pin = null;
      const rising = cuesOf(run, gid);
      slay(run, [first], `${name}: the last red`);
      const t0 = run.sim.time;
      expect(wait(run, 4, () => whites.every((a) => a.awareness() !== 'unaware' && (a.view().presence ?? 1) > 0)), `${name}: 4 s after the last red: ${list(whites)}`).toBe(true);
      expect(rising.rises, `one cue for the rising (cues at ${cues.map((t) => t.toFixed(2)).join(', ')} s)`).toBe(1);
      console.log(`WALK UNSEEN ${name} (${gid}): ${whites.length} whites, untouched and unwoken; he passed within ${nearest.toFixed(2)} m of a post's middle; all in sight ${(run.sim.time - t0).toFixed(2)} s after the last red fell`);
    });

  // FROM THE GATE BOX WITH EVERY GATE SHUT HE REACHES NO COURT PAST THE FIRST (the movement coder's runner, `fullWalk.testkit`; the lead's
  // ruling): four routes, 10 tries each, with and without Phase. The east ward is not a later court: he can jump into it, a dead end by
  // design — and the check bites: with the short wall across its strip gone, the east route walks into the garden
  const skipLevel = () => { const L = copy(); L.spawns.enemies = []; return L; };
  for (const [name, pts] of Object.entries(SKIP_ROUTES))
    step(`from the gate box, every gate shut: no later court by the ${name} route, 20 of 20`, [GATES], () => {
      const L = skipLevel(), past: string[] = [];
      let far = -Infinity;
      for (const phase of [false, true]) for (let n = 0; n < 10; n++) {
        const r = skipRun(L, pts, n, phase);
        if (r.at.x > 62.5) far = Math.max(far, r.at.z);
        if (r.past) past.push(`${phase ? 'Phase, ' : ''}try ${n}: ${r.past} at ${at(r.at)} in ${r.seconds.toFixed(1)} s`);
      }
      console.log(`WALK SKIP ${name}: ${20 - past.length} of 20 held${name === 'east' ? `; in the east ward he ends as far north as z ${far.toFixed(1)}` : ''}${past.length ? `; ${past.slice(0, 3).join(' | ')}` : ''}`);
      expect(past, `the ${name} route`).toEqual([]);
      if (name === 'east') expect(far, 'he does get into the east ward and up to its strip').toBeGreaterThan(830);
    });
  step('…and that check bites: without the wall across the east ward’s strip, the east route reaches the garden', [GATES], () => {
    // (with the garden of the four seasons: its own south wall, which runs on over the strip, x 57 to 70)
    const L = skipLevel(), S = GARDEN.strip, wall = GARDEN_STANDS
      ? L.solids.filter((q) => (q.tag === 'court-wall' || q.tag === 'court-coping') && q.box.min.x > 56.5 && q.box.max.x < 70.5 && q.box.min.z > 831 && q.box.max.z < 833.5)
      : L.solids.filter((q) => q.box.min.x >= S.x0 - 0.1 && q.box.max.x <= S.x1 + 0.1 && q.box.min.z >= S.z0 - 0.1 && q.box.max.z <= S.z1 + 0.1);
    expect(wall.length, 'the wall across the strip').toBeGreaterThan(0);
    L.solids = L.solids.filter((q) => !wall.includes(q));
    expect(skipRun(L, SKIP_ROUTES.east, 0).past).toBe('K5');
  });

  // WHITES WHO CAN'T REACH HIM WITHDRAW, AND COME BACK (contract: `ambush`, `BarredGate`): halfway up W1's rubble ramp, the camera behind him
  // to the south, the drill yard's two find no place to arrive at him from (on W1's top, one step up, they do). Once both have risen he stands
  // there 25 s: they go out of sight, nothing of his touches them, and their gate stays shut. He walks down the ramp: each comes back, its own cue, for the place it comes to, at least 0.8 s before it is there again, and
  // that is no second rising. They fall, and only then the gate lifts.
  step('the drill yard’s whites withdraw while he stands where they can’t reach him, come back as he comes down, and hold their gate all the while', [GARRISON, GATES, RISE, UNSEEN], () => {
    const L = copy(), c = COURTS.find((q) => q.id === 2)!, run = start(L, atTheGateBox(L), 0, { spawns: L.spawns.enemies.filter((e) => [...c.first, ...c.second].includes(e.groupId)) });
    const spot = ground(L, -35.5, 794.5, 70.6 + UP), cues = cuesOf(run, c.second[0]), told: { t: number; pos: Vec3; used: boolean }[] = [], since = new Map<number, number>(), log: string[] = [], bad: string[] = [];
    expect(Math.abs(spot.y - 69.3 - UP), `the ramp at ${at(spot)}`).toBeLessThan(0.2);
    run.sim.events.on('ambush', (e) => void (c.second.includes(e.groupId) && told.push({ t: run.sim.time, pos: { ...e.pos }, used: false })));
    comeTo(run, spot);
    slay(run, c.first, `${c.name}: its first squad`);
    const whites = members(run, c.second), away = new Map<number, boolean>(), gone = new Map<number, number>(), backs = new Map<number, number>();
    expect(whites.length).toBe(2);
    expect(wait(run, 4, () => whites.every((a) => a.awareness() !== 'unaware')), `both risen: ${list(whites)}`).toBe(true);
    const t0 = run.sim.time, t = () => (run.sim.time - t0).toFixed(1);
    const look = () => {
      if (run.gates.isOpen(c.id) && members(run, c.second).length && !bad.length) bad.push(`${t()} s: the gate is open with ${list(members(run, c.second))}`);
      for (const a of whites) {
        const w = a.hp() > 0 && withdrawn(a), was = away.get(a.id) ?? false;
        if (w && !was) { since.set(a.id, run.sim.time); gone.set(a.id, (gone.get(a.id) ?? 0) + 1); log.push(`${t()} s ${a.id} withdraws`); }
        if (w) {
          const hp = a.hp(), r = deliverHit(run.sim.context(emptyInput(), FIXED_DT), a, makeHit(run.player as unknown as Actor, a, { kind: 'shuriken', damage: 5, knockback: 0, heavy: false }));
          if ((r.applied || a.hp() < hp) && bad.length < 6) bad.push(`${t()} s: ${a.id} was hit while withdrawn`);
        }
        if (!w && was && a.hp() > 0 && a.awareness() !== 'unaware') {
          backs.set(a.id, (backs.get(a.id) ?? 0) + 1);
          // (its own cue: one given since it withdrew, for the place it now stands at, and for no other return)
          const cue = told.find((q) => !q.used && q.t >= since.get(a.id)! && Math.hypot(q.pos.x - a.pos.x, q.pos.z - a.pos.z) < 1), ago = cue ? run.sim.time - cue.t : NaN;
          if (cue) cue.used = true;
          log.push(`${t()} s ${a.id} back at ${at(a.pos)}, ${ago.toFixed(2)} s after its cue`);
          if (!(ago >= 0.8 - 1e-6) && bad.length < 6) bad.push(`${t()} s: ${a.id} is back at ${at(a.pos)} ${cue ? `only ${ago.toFixed(2)} s after its cue` : 'with no cue of its own'}`);
        }
        away.set(a.id, w);
      }
    };
    // held on his spot: a blow, or a dash of his, puts him off it for a step at most
    for (let n = 0; n < 25 / FIXED_DT; n++) {
      const i = still(run);
      i.cameraYaw = 0;
      i.cameraPos = { x: run.player.pos.x, y: run.player.pos.y + 2.2, z: run.player.pos.z - 5 };
      i.aimDir = { x: 0, y: 0, z: 1 };
      run.sim.step(i, FIXED_DT);
      if (Math.hypot(run.player.pos.x - spot.x, run.player.pos.z - spot.z) > 0.3) (run.player as unknown as { body: { reset(p: Vec3, ph: PhysicsWorld): void } }).body.reset({ ...spot, y: spot.y + 0.02 }, run.sim.physics);
      look();
    }
    const left = whites.filter(withdrawn).length, times = [...gone.values()].reduce((a, b) => a + b, 0);
    const r = driveRoute(run.sim, run.player, [{ x: run.player.pos.x, z: run.player.pos.z }, { x: -35.5, z: 799 }, { x: -29, z: 803 }], { legTimeout: 8, arrive: 0.6, onStep: () => { look(); return null; } });
    const down = run.sim.time;
    wait(run, 15, () => { look(); return whites.every((a) => !withdrawn(a) && a.awareness() !== 'unaware'); });
    const here = whites.every((a) => !withdrawn(a) && a.awareness() !== 'unaware'), took = run.sim.time - down;
    console.log(`WALK WITHDRAW: at ${at(spot)} ${times} withdrawals in 25 s, ${left} of 2 away at the end of them; he comes down to ${at(run.player.pos)}, and both are there ${here ? `${took.toFixed(1)} s later` : 'NOT within 15 s'}; ${cues.rises} rising, ${cues.returns} cues of a return, ${[...backs.values()].reduce((a, b) => a + b, 0)} returns; ${log.slice(0, 14).join(' | ')}`);
    expect(times, 'nobody withdrew: this step shows nothing').toBeGreaterThan(0);
    expect(r.failure ?? null, 'down the ramp').toBeNull();
    expect(here, `back: ${list(whites)}, with him at ${at(run.player.pos)}`).toBe(true);
    expect([...backs.values()].reduce((a, b) => a + b, 0), 'returns').toBeGreaterThan(0);
    expect(bad).toEqual([]);
    expect(cues.rises, 'one rising').toBe(1);
    expect(cues.returns, 'cues of a return').toBeGreaterThan(0);
    expect(run.gates.isOpen(c.id), 'shut with both alive').toBe(false);
    slay(run, c.second, `${c.name}: its whites`);
    const fell = lastDeath(run, c.second);
    expect(wait(run, 5, () => run.gates.isOpen(c.id)), 'the gate lifts once they are dead').toBe(true);
    expect(run.sim.time - fell, 'seconds from the last death').toBeLessThan(LIFT_CLEAR_S + 0.2);
    expect(run.warnings).toEqual([]);
  });

  // A WHITE THAT HAS FOLLOWED HIM OFF THE FLOOR STILL HOLDS ITS GATE (the fault that held the push: gate 2 lifted with both whites alive beside
  // him on W1, gate 4 with them down in the moat): he stands there 25 s among them; the gate stays shut, and lifts once both have fallen
  for (const { gate, where, x, y, z } of [{ gate: 2, where: 'on W1', x: -32.75, y: 70.5 + UP, z: 789.25 }, ...PLACES.filter((q) => q.where === "the moat's floor").map((q) => ({ ...q, where: 'down in the moat' }))])
    step(`the whites ${where} with him hold their gate`, [GARRISON, GATES, RISE], () => {
      const L = copy(), c = COURTS.find((q) => q.id === gate)!, g = gateOf(L, gate), run = start(L, atTheGateBox(L), 0, { spawns: L.spawns.enemies.filter((e) => [...c.first, ...c.second].includes(e.groupId)) }), spot = ground(L, x, z, y + 0.4);
      comeTo(run, spot);
      slay(run, c.first, `${c.name}: its first squad`);
      const whites = members(run, c.second);
      expect(wait(run, 4, () => whites.every((a) => a.awareness() !== 'unaware')), `risen: ${list(whites)}`).toBe(true);
      const t0 = run.sim.time;
      let bare = 0, open = -1;
      for (let n = 0; n < 25 / FIXED_DT; n++) {
        const i = still(run);
        i.cameraYaw = 0;
        i.cameraPos = { x: run.player.pos.x, y: run.player.pos.y + 2.2, z: run.player.pos.z - 5 };
        i.aimDir = { x: 0, y: 0, z: 1 };
        run.sim.step(i, FIXED_DT);
        if (Math.hypot(run.player.pos.x - spot.x, run.player.pos.z - spot.z) > 0.3) (run.player as unknown as { body: { reset(p: Vec3, ph: PhysicsWorld): void } }).body.reset({ ...spot, y: spot.y + 0.02 }, run.sim.physics);
        // (the floor band's own test, which the gate used to ask)
        if (!whites.some((a) => holdsCourt(run.sim, g.court, a))) bare += FIXED_DT;
        if (open < 0 && run.gates.isOpen(gate)) open = run.sim.time - t0;
      }
      console.log(`WALK FOLLOWED ${where}, ${at(spot)}: for ${bare.toFixed(1)} of 25 s neither white was on the court's floor; the gate ${open < 0 ? 'stayed shut' : `LIFTED after ${open.toFixed(1)} s`}; ${list(whites)}`);
      expect(bare, 'neither white ever left the floor: this step shows nothing').toBeGreaterThan(LIFT_CLEAR_S);
      expect(open, 'the gate lifted with both alive').toBe(-1);
      slay(run, c.second, `${c.name}: its whites`);
      expect(wait(run, LIFT_CLEAR_S + 1, () => run.gates.isOpen(gate)), 'the gate lifts once they are dead').toBe(true);
      expect(run.warnings).toEqual([]);
    });

  // PAST THE LAST STAIR THERE IS NO WAY BUT THE STAIR (the captain's and the lead's word, 6007cd9f): one jump and a pull-up from the floor used
  // to put him on the top landing, past its whole fight. 500 tries (WELL_TRIES=n) over every place of the well he can start from, half of them
  // with Phase, without an attack and again with attacks in the air, and none of them stands beyond the wall; with the wall taken away the
  // same search gets there from the floor. The wall's height (82.3) is from this search: at 79.6 plain jumps got over, at 81 the spin's lift.
  // KNOWN GAP while an attack in the air still lifts him (until the user's word against it, `floats`, is in the game): 2 of 6,000 got over
  // 82.3, both from the middle landing, where the stair is open to him anyway. So with that lift, tries with attacks from the flights and the
  // middle landing are only counted; without it (0 of 12,000, his feet never over 81.57) they must be none too.
  const WELL_TRIES = Number((globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env.WELL_TRIES ?? 500);
  const well = (attacks: boolean, o: { wall?: boolean; tries?: number; starts?: string[] } = {}) => {
    const L = copy(), starts = o.starts ?? Object.keys(WELL_STARTS), each = Math.ceil((o.tries ?? WELL_TRIES) / starts.length / 2), rows: { start: string; phase: boolean; r: WellResult }[] = [];
    L.spawns.enemies = [];
    if (o.wall === false) { const w = new Set(wellWall(L)); L.solids = L.solids.filter((q) => !w.has(q)); }
    for (const start of starts) for (const phase of [false, true]) rows.push({ start, phase, r: searchWell(L, start, each, { attacks, phase }) });
    return rows;
  };
  const told = (rows: ReturnType<typeof well>) => rows.map((q) => `${q.start}${q.phase ? ' + Phase' : ''} ${q.r.over}/${q.r.tries} (highest ${q.r.highest.toFixed(2)})`).join(', ');
  const overs = (rows: ReturnType<typeof well>) => rows.filter((q) => q.r.over).map((q) => `${q.start}${q.phase ? ' + Phase' : ''}: ${q.r.over} of ${q.r.tries}, first ${q.r.first}`);
  westWing('the last stairwell: from its floor, its flights and its middle landing nothing but the stair puts him on the top landing, and without the wall it does', [GATES, WELL], () => {
    const top = Math.min(...wellWall(BUILT).map((q) => q.box.max.y)), plain = well(false), armed = well(true), bare = well(false, { wall: false, tries: 120, starts: ['floor', 'floor south of the landing'] });
    console.log(`WALK WELL, wall to y ${top}: no attack: ${told(plain)}\nWALK WELL with attacks (${LIFTLESS ? 'no lift' : 'TODAY they lift him'}): ${told(armed)}\nWALK WELL without the wall: ${told(bare)}`);
    expect(overs(plain), 'over the wall').toEqual([]);
    expect(overs(armed.filter((q) => LIFTLESS || /^(floor|ledge)/.test(q.start))), 'over the wall, with attacks').toEqual([]);
    expect(bare.reduce((n, q) => n + q.r.over, 0), 'without the wall: tries that get there').toBeGreaterThan(0);
  });

  // …AND THE WALL HIDES NOBODY: the heavy waiting at the back of the middle landing is in sight from where the stair's two reds stand and are
  // fought (their posts, and the floor within 1.5 m of them), eyes to head or chest
  westWing('the last stairwell: its waiting heavy is in sight from where its two reds are fought', [GARRISON, WELL], () => {
    const L = copy(), ph = new PhysicsWorld(L), heavy = L.spawns.enemies.find((e) => e.id === 3030)!, dark: string[] = [];
    let seen = 0;
    for (const id of [3031, 3032]) {
      const e = L.spawns.enemies.find((q) => q.id === id)!;
      for (let k = 0; k < 17; k++) {
        const a = (k * Math.PI) / 4, m = k === 0 ? 0 : k < 9 ? 0.8 : 1.5, q = ground(L, e.pos.x + m * Math.sin(a), e.pos.z + m * Math.cos(a), e.pos.y + 0.6);
        if (Math.abs(q.y - e.pos.y) > 1 || q.x < -32.2 || q.x > -22.4 || !ph.isFree({ min: { x: q.x - 0.3, y: q.y + 0.4, z: q.z - 0.3 }, max: { x: q.x + 0.3, y: q.y + 1.7, z: q.z + 0.3 } })) continue;
        const eye = { ...q, y: q.y + 1.5 }, clear = [1.1, 1.8].some((h) => ph.lineOfSight(eye, { ...heavy.pos, y: heavy.pos.y + h }));
        if (clear) seen++; else dark.push(`${id}: ${at(q)}`);
      }
    }
    console.log(`WALK WELL SIGHT of 3030 at ${at(heavy.pos)}: from ${seen} of ${seen + dark.length} places round the two reds${dark.length ? `; not from ${dark.join(' ')}` : ''}`);
    expect(seen).toBeGreaterThan(8);
    expect(dark).toEqual([]);
  });

  // …AND THE SQUAD LETS HIM GO: from the middle landing, beside the heavy so that he has risen, all three awake and told where he is, he goes up
  // the second flight and out by the west gap to the forecourt's shrine: none of them knows of him any more within 15 s of his leaving their ground (the lead)
  westWing('the last stair’s squad forgets him within 15 s of his leaving over the stair, 20 of 20', [GARRISON, GATES, STAIR], () => {
    const forgot: number[] = [], still: string[] = [], edge = BUILT.spawns.enemies.find((e) => e.id === 3031)!.guardBox!.max.x;
    for (let k = 0; k < 20; k++) {
      const L = copy(), ids = new Set(STAIR_SQUAD), rng = new Rng(0x3a7 + k * 911);
      const run = start(L, ground(L, rng.range(-26.8, -25.2), rng.range(926.4, 927.8), 76 + UP), Math.PI, { spawns: L.spawns.enemies.filter((e) => ids.has(e.id)), opened: (L.barredGates ?? []).map((g) => g.id) });
      const squad = (run.sim.actors as Body[]).filter((a) => ids.has(a.id));
      expect(squad.length).toBe(3);
      const tell = () => { for (const a of squad) (a as unknown as { notice?(c: unknown, p: Vec3, why: string): void }).notice?.(run.sim.context(emptyInput(), FIXED_DT), { ...run.player.pos }, 'sight'); };
      tell();
      wait(run, 0.5 + (k % 4) * 0.5);
      tell();
      expect(squad.every((a) => a.awareness() !== 'unaware'), `run ${k + 1}: all three awake: ${list(squad)}`).toBe(true);
      let left = -1;
      driveRoute(run.sim, run.player, [{ x: run.player.pos.x, z: run.player.pos.z }, { x: -25, z: 922 }, { x: -25, z: 912.5 }, { x: -20.6, z: 910.5 }, { x: FORECOURT.shrine.x, z: FORECOURT.shrine.z }], { legTimeout: 6, arrive: 0.5, onStep: () => { if (left < 0 && run.player.pos.x > edge) { left = run.sim.time; tell(); } return null; } });
      expect(left, `run ${k + 1}: he never left their ground: ${at(run.player.pos)}`).toBeGreaterThanOrEqual(0);
      const quiet = wait(run, 40, () => squad.every((a) => a.hp() <= 0 || a.awareness() === 'unaware'));
      forgot.push(quiet ? run.sim.time - left : Infinity);
      if (!quiet) still.push(`run ${k + 1}: ${list(squad.filter((a) => a.awareness() !== 'unaware'))}, he at ${at(run.player.pos)}`);
    }
    forgot.sort((a, b) => a - b);
    console.log(`WALK STAIR SQUAD forgets him ${forgot[10].toFixed(1)} s (median), ${forgot[19].toFixed(1)} s (longest) after he leaves their ground${still.length ? `; 40 s on, still aware: ${still.slice(0, 6).join(' | ')}` : ''}`);
    expect(forgot[19], 'seconds until the last of them forgets him').toBeLessThanOrEqual(15);
  });

  // PRESSED AGAINST THE HALL's WALL: his feet reach z ≈ 934.65 there. The second red dies while he pushes at it: the whites rise, and they
  // stay out — ten seconds on, still pressed there, none has gone home (a strip outside the leash would send them off after one second)
  // WITH 514's TRIGGER AT 31 m (the lead) both are ordinary places. Until that number is on the level, x 17 is
  // THE SECOND KNOWN GAP (the palace owner, for the first build): the trigger is 14 m round (0, 928), the radius its fight was measured
  // with, and the wall's far end lies outside it. From x 17 he walks along the wall toward the doors: all three must be up, with their one
  // cue, as he comes inside the 14 m; and should they rise with him still at x 17, the step fails, so that it is taken off as a gap
  for (const { x, gap } of [{ x: -11.5, gap: false }, { x: 17, gap: !PIECES[WIDE] }])
    step(`${gap ? 'KNOWN GAP, only once he walks toward the doors: ' : ''}the forecourt, pressed against the hall's wall at x ${x}, as the second red dies: the whites rise and stay out`, [GARRISON, GATES, RISE, WALL], () => {
      const L = copy(), run = start(L, atTheGateBox(L), 0, { spawns: L.spawns.enemies.filter((e) => e.groupId === 513 || e.groupId === 514) });
      comeTo(run, ground(L, x, 933.6, 78.5 + UP));
      const cues = cuesOf(run, 514);
      const press = (s: number, until?: () => boolean): boolean => {
        for (let n = Math.round(s / FIXED_DT); n > 0; n--) {
          if (until?.()) return true;
          const i = still(run);
          i.cameraYaw = 0; // (+z: at the wall)
          i.aimDir = { x: 0, y: 0, z: 1 };
          i.down.forward = true;
          i.move = { x: 0, y: 1 };
          run.sim.step(i, FIXED_DT);
          // (a blow knocks him off the wall: he is back at it at once)
          if (Math.abs(run.player.pos.x - x) > 0.8 || run.player.pos.z < 933.4) (run.player as unknown as { body: { reset(p: Vec3, ph: PhysicsWorld): void } }).body.reset({ ...ground(L, x, 934.2, 78.5 + UP) }, run.sim.physics);
        }
        return until ? until() : true;
      };
      press(1);
      const z = run.player.pos.z, up = () => members(run, [514]).some((a) => a.awareness() !== 'unaware');
      expect(z, `he is pressed against the wall: ${at(run.player.pos)}`).toBeGreaterThan(934.5);
      expect(up(), 'the whites are down while the reds live').toBe(false);
      const reds = members(run, [513]);
      expect(reds.length).toBe(2);
      slay(run, [513], 'the first red', [reds[1].id]);
      press(0.5);
      const pressed = run.player.pos.z;
      const ctx = run.sim.context(emptyInput(), FIXED_DT);
      deliverHit(ctx, reds[1], makeHit(run.player as unknown as Actor, reds[1], { kind: 'swipe', damage: 999, knockback: 0, heavy: true }));
      expect(reds[1].hp(), 'the second red').toBeLessThanOrEqual(0);
      const t0 = run.sim.time;
      if (gap) {
        const a = L.spawns.enemies.find((e) => e.groupId === 514)!.ambush!, off = () => Math.hypot(run.player.pos.x - a.at.x, run.player.pos.z - a.at.z);
        expect(press(3, up), `x ${x}: the whites rise with him at the wall's far end now: take it off as a gap`).toBe(false);
        expect(off(), 'he is outside the trigger there').toBeGreaterThan(a.radius);
        let inside = -1, all = -1, nearest = off(), back = 0;
        const r = driveRoute(run.sim, run.player, [{ x: run.player.pos.x, z: run.player.pos.z }, { x: 9, z: 934 }], { legTimeout: 6, arrive: 0.5, onStep: () => {
          back = Math.max(back, off() - nearest);
          nearest = Math.min(nearest, off());
          if (inside < 0 && off() <= a.radius) inside = run.sim.time;
          if (all < 0 && members(run, [514]).length === 3 && members(run, [514]).every((q) => q.awareness() !== 'unaware')) { all = run.sim.time; return 'all up'; }
          return null;
        } });
        expect(all, `on to ${at(run.player.pos)} (${r.failure ?? 'arrived'}), ${off().toFixed(1)} m from the trigger's middle: ${list(members(run, [514]))}`).toBeGreaterThanOrEqual(0);
        expect(back, 'metres he had to walk back').toBeLessThan(0.05);
        expect(all - inside, 'seconds from his first step inside the 14 m to all three up').toBeLessThanOrEqual(0.1);
        expect(cues.rises, 'one cue for the rising').toBe(1);
        const from = all, still3 = () => members(run, [514]).filter(asleep);
        wait(run, 1);
        expect(wait(run, 10, () => still3().length > 0), `gone home: ${list(still3())}`).toBe(false);
        console.log(`WALK WALL x ${x} [KNOWN GAP]: down for 3 s with him pressed at z ${pressed.toFixed(2)}; all three up ${(all - inside).toFixed(2)} s after he came inside ${a.radius} m, ${(from - t0 - 3).toFixed(2)} s after he set off, ${cues.rises} cue, ${cues.returns} returns; all still out 10 s on`);
        return;
      }
      expect(press(3, up), `at ${at(run.player.pos)}, 3 s after the second red: ${list(members(run, [514]))}`).toBe(true);
      const rose = run.sim.time - t0;
      press(1);
      let home = '';
      press(10, () => { const down = members(run, [514]).filter(asleep); if (down.length) home = `${list(down)}, ${(run.sim.time - t0).toFixed(1)} s after the second red`; return !!home; });
      console.log(`WALK WALL x ${x}: pressed at z ${pressed.toFixed(2)}; the whites rise after ${rose.toFixed(2)} s; ${home ? `GONE HOME: ${home}` : 'all still out 10 s on'}`);
      expect(home, 'a white went home with him against the wall').toBe('');
      expect(cues.rises, 'one cue for the rising').toBe(1);
    });

  // A SHRINE IS A REST (the lead's rule): he resumes there as after a death, with every squad ahead alive and the stair's heavy (509)
  // still up, stands 10 s, then wanders anywhere within 3 m for 10 s: nobody notices him, 20 runs of 20 (each run comes
  // back 0.45 s later on the world's clock, to enemies fresh at their posts, and wanders its own way). Reported, not judged: who first sees him once he sets off, and where.
  // (at the garden's entrance with the garden's real eight and the lane's people: `templeCourtRest.test.ts`)
  const RESTS = SHRINES.filter((q) => !COURTS.find((c) => c.id === q.next)!.won);
  for (const sh of RESTS)
    step(`a rest: nobody notices him at ${sh.name}, standing 10 s and wandering 3 m round it, 20 of 20`, [GARRISON, GATES, RISE, SHRINE], () => {
      const seen: string[] = [], off: string[] = [];
      for (let n = 0; n < 20; n++) {
        const L = copy(), i = COURTS.findIndex((c) => c.id === sh.next), before = COURTS.slice(0, i);
        const dead = new Set(before.flatMap((c) => [...c.first, ...c.second, ...c.over, ...c.onWay]));
        const opened = openedBy(L, before);
        const cp = shrineAt(L, sh)!, pt = resumePoint(L, cp.id, { pos: cp.pos, yaw: 0 });
        applySaveToLevel(L, { beaten: [], killed: L.spawns.enemies.filter((e) => dead.has(e.groupId)).map((e) => e.id), spent: [] });
        // (the world's clock first runs with him far off, in the gate box; then it goes back to the save, and he resumes, as after a death)
        const run = start(L, atTheGateBox(L), pt.yaw, { opened }), rng = new Rng(0x5e17 + n * 977);
        run.tracker.restore(cp.id, [cp.id]);
        wait(run, 0.5 + n * 0.45);
        goBack(run, cp.id);
        const who = () => (run.sim.actors as Body[]).filter((a) => a.groupId !== undefined && a.hp() > 0 && a.awareness() !== 'unaware');
        const say = (a: Body) => `${a.id} (group ${a.groupId}) at ${at(a.pos)}, ${Math.hypot(a.pos.x - run.player.pos.x, a.pos.z - run.player.pos.z).toFixed(1)} m off`;
        const t0 = run.sim.time;
        let caught = wait(run, 10, () => who().length > 0);
        let doing = 'standing';
        while (!caught && run.sim.time - t0 < 20) {
          doing = 'wandering';
          const a = rng.next() * 2 * Math.PI, r = 3 * Math.sqrt(rng.next());
          const q = { x: cp.pos.x + r * Math.sin(a), z: cp.pos.z + r * Math.cos(a) };
          // (only ground he can walk straight to from the shrine, on its own level: FORECOURT has a wall 1.9 m off and the west gap beside it)
          if (run.sim.physics.raycast({ ...cp.pos, y: cp.pos.y + 0.6 }, { ...q, y: cp.pos.y + 0.6 }) || Math.abs(ground(L, q.x, q.z, cp.pos.y).y - cp.pos.y) > 0.4 || (sh.name === 'FORECOURT' && q.x < FORECOURT.court.x0 + 1.2)) { run.sim.step(still(run), FIXED_DT); continue; }
          driveRoute(run.sim, run.player, [{ x: run.player.pos.x, z: run.player.pos.z }, q], { legTimeout: 1.5, arrive: 0.4, onStep: () => (who().length ? 'seen' : null) });
          caught = who().length > 0;
        }
        if (caught) { seen.push(`run ${n}: ${(run.sim.time - t0).toFixed(1)} s in, ${doing} at ${at(run.player.pos)}, by ${who().map(say).join(' and ')}`); continue; }
        // and on: along the way toward the next gate
        const t1 = run.sim.time, s0 = nearWay(run), s1 = crossing(gateOf(L, sh.next))!.s0 - 1.2;
        driveRoute(run.sim, run.player, [{ x: run.player.pos.x, z: run.player.pos.z }, ...span(s0, s1)], { legTimeout: 20, onStep: () => (who().length ? 'seen' : null) });
        off.push(who().length ? `${(run.sim.time - t1).toFixed(1)} s and ${Math.hypot(run.player.pos.x - cp.pos.x, run.player.pos.z - cp.pos.z).toFixed(1)} m out, at ${at(run.player.pos)}, by ${say(who()[0])}` : 'not seen before the gate');
      }
      console.log(`WALK REST ${sh.name}: noticed in ${seen.length} of 20${seen.length ? `: ${seen.slice(0, 4).join(' | ')}` : ''}; first seen after setting off: ${[...new Set(off)].slice(0, 3).join(' | ') || '—'}`);
      expect(seen, `${sh.name}: noticed at rest`).toEqual([]);
    });

  // …AND WITH THE COURT's REDS DEAD AND ITS WHITES STILL DOWN (the lead's row): he resumes inside that court's box and stands still. For
  // 10 s nothing at all happens — no cue, no warning, no white moves — and nobody strikes him in 90 s. By a death, and by a page reload:
  // the reds were dead when the save point was reached, so both lead to the same world.
  for (const sh of RESTS.filter((q) => q.name !== 'TERRACE')) // (TERRACE's next court has no whites)
    for (const by of ['a death', 'a page reload'] as const)
      step(`a rest with the reds dead and the whites down: ${sh.name}, back by ${by}`, [GARRISON, GATES, RISE, SHRINE], () => {
        const back = (how: 'a death' | 'a page reload' = by) => {
          const L = copy(), i = COURTS.findIndex((c) => c.id === sh.next), c = COURTS[i], before = COURTS.slice(0, i);
          const dead = new Set([...before.flatMap((z) => [...z.first, ...z.second, ...z.over, ...z.onWay]), ...c.first]);
          const opened = openedBy(L, before);
          const cp = shrineAt(L, sh)!, pt = resumePoint(L, cp.id, { pos: cp.pos, yaw: 0 });
          applySaveToLevel(L, { beaten: [], killed: L.spawns.enemies.filter((e) => dead.has(e.groupId)).map((e) => e.id), spent: [] });
          const run = start(L, how === 'a death' ? atTheGateBox(L) : { ...cp.pos }, pt.yaw, { opened });
          run.tracker.restore(cp.id, [cp.id]);
          run.topUp = false;
          if (how === 'a death') {
            wait(run, 1);
            goBack(run, cp.id);
          }
          return { L, run, c };
        };
        const world = (r: Run) => ({
          enemies: (r.sim.actors as (Body & { inAmbush?(): boolean })[]).filter((a) => a.id !== r.player.id).sort((a, b) => a.id - b.id).map((a) => `${a.id} ${at(a.pos)} hp ${a.hp()} ${a.awareness()}${a.inAmbush?.() ? ' hidden' : ''}`),
          open: r.gates.openedIds(),
          dead: [...r.world.point.killed],
        });
        const reloaded = by === 'a death' ? world(back('a page reload').run) : null;
        const { run, c } = back();
        if (reloaded) expect(world(run), `${sh.name}: a death and a page reload lead to the same world`).toEqual(reloaded);
        expect(members(run, c.first).map((a) => a.id), `${sh.name}: its reds were dead at the save point`).toEqual([]);
        const t0 = run.sim.time, whites = members(run, c.second), posts = new Map(whites.map((a) => [a.id, { ...a.pos }])), ids = new Set(whites.map((a) => a.id)), log: string[] = [];
        expect(whites.length, `${sh.name}: its whites are on the level`).toBeGreaterThan(0);
        let struck = '';
        const note = (what: string) => void log.push(`${what} at ${(run.sim.time - t0).toFixed(2)} s`);
        run.sim.events.on('ambush', (e) => void (c.second.includes(e.groupId) && note('cue')));
        run.sim.events.on('teleport', (e) => void (ids.has(e.actorId) && note(`teleport ${e.phase} ${e.actorId}`)));
        run.sim.events.on('enemyTelegraph', (e) => note(`warning ${e.kind} by ${e.enemyId}`));
        run.sim.events.on('playerDamaged', (e) => void (struck ||= `${e.amount} at ${(run.sim.time - t0).toFixed(1)} s`));
        wait(run, 10);
        const quiet = log.slice(), moved = whites.filter((a) => Math.hypot(a.pos.x - posts.get(a.id)!.x, a.pos.z - posts.get(a.id)!.z) > 0.05).map((a) => `${a.id} moved to ${at(a.pos)}`);
        wait(run, 80, () => !!struck);
        console.log(`WALK REST, REDS DEAD ${sh.name}, by ${by}: in 10 s ${quiet.length + moved.length ? [...quiet.slice(0, 4), ...moved].join(', ') : 'nothing'}; in 90 s ${struck ? `STRUCK for ${struck}` : 'never struck'}; first event ${log[0] ?? 'none'}`);
        expect.soft([...quiet, ...moved], `${sh.name}, by ${by}: the first 10 s`).toEqual([]);
        expect(struck, `${sh.name}, by ${by}: struck while resting`).toBe('');
        // …and the rest ends as he sets off, here after 10 s (at 90 s the gate alerts its court, wherever he is): they are up once he is
        // 4 m or so from where he came back (at FORECOURT, once 514's trigger covers the shrine)
        if (sh.name === 'FORECOURT' && !PIECES[WIDE]) return;
        const again = back().run;
        wait(again, 10);
        again.topUp = true;
        const o = { ...again.player.pos }, off = () => Math.hypot(again.player.pos.x - o.x, again.player.pos.z - o.z), awake = () => members(again, c.second).some((a) => a.awareness() !== 'unaware');
        expect(awake(), `${sh.name}: up before he sets off`).toBe(false);
        const s0 = nearWay(again);
        driveRoute(again.sim, again.player, [{ x: o.x, z: o.z }, ...span(s0, Math.min(LENGTH, s0 + 14))], { legTimeout: 8, onStep: () => (awake() || off() > 12 ? 'enough' : null) });
        console.log(`WALK REST ENDS ${sh.name}, by ${by}: ${awake() ? `the whites are up once he is ${off().toFixed(1)} m from where he came back` : `still down ${off().toFixed(1)} m off`}`);
        expect(awake(), `${sh.name}: still down with him ${off().toFixed(1)} m off, at ${at(again.player.pos)}`).toBe(true);
        expect(off()).toBeGreaterThan(3.5);
        expect(off()).toBeLessThan(6);
      });

  /** a free place to stand up to 3 m beyond a gate's bars, on the side away from its court (behind the drawbridge that is past its moat); if there is none
   *  at the bars' own level, then higher up (behind the barricade a stair begins) */
  const pastTheBars = (ph: PhysicsWorld, g: BarredGate) => {
    for (const up of [1, 3]) for (const d of [0.6, 0.9, 1.3, 2, 3]) for (const b of g.bar) for (const s of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      const [k, o] = b.max.x - b.min.x < b.max.z - b.min.z ? (['x', 'z'] as const) : (['z', 'x'] as const);
      const out = (b.min[k] + b.max[k]) / 2 > (g.court.min[k] + g.court.max[k]) / 2, q = { x: 0, y: 0, z: 0 };
      q[k] = out ? b.max[k] + d : b.min[k] - d;
      q[o] = b.min[o] + (b.max[o] - b.min[o]) * s;
      q.y = ph.groundHeight(q.x, q.z, b.min.y + up).y + 0.01;
      if (Math.abs(q.y - b.min.y) < up + 0.2 && ph.isFree(box3(q.x - 0.3, q.y + 0.05, q.z - 0.3, q.x + 0.3, q.y + 1.6, q.z + 0.3))) return q;
    }
    return null;
  };

  for (const c of COURTS.filter((q) => !q.won))
    for (const how of ['knocked out of its court', 'fallen out of the world'] as const)
      step(`an enemy lost (${how}) does not keep ${c.name} shut`, c.second.length ? [GARRISON, GATES, RISE] : [GARRISON, GATES], () => {
        const L = copy(), g = gateOf(L, c.id), x = crossing(g)!, all = [...c.first, ...c.second];
        // (he stands on the way inside the court, 3 m in from its edges)
        let s = x.s0 - 1.2;
        // (…and 4 m from every hidden white: one he stands beside is FOUND, and stays passive while he is there — the contract's rule)
        const whites = L.spawns.enemies.filter((e) => c.second.includes(e.groupId)), beside = (q: { x: number; z: number }) => whites.some((e) => Math.hypot(e.pos.x - q.x, e.pos.z - q.z) < 4);
        while (s > 0 && (!inXZ(pointAt(s), g.court, -3) || beside(pointAt(s)))) s -= 0.25;
        // (the way only crosses the hall's landing, never 3 m in from the court's edges: there, the middle of its floor)
        const p = s > 0 ? pointAt(s) : { x: (g.court.min.x + g.court.max.x) / 2, z: (g.court.min.z + g.court.max.z) / 2 }, run = start(L, atTheGateBox(L), 0, { spawns: L.spawns.enemies.filter((e) => all.includes(e.groupId)) });
        const lost = members(run, c.first)[0], fallen = how === 'fallen out of the world';
        run.lost = lost.id;
        // (a hit it takes or deals, or an attack it begins before or after being knocked out, holds its clock back by FIGHT_S: barredGates.ts `fighting`)
        let struck = -Infinity;
        run.sim.events.on('hit', (e) => { if (e.targetId === lost.id || e.attackerId === lost.id) struck = run.sim.time; });
        run.sim.events.on('enemyTelegraph', (e) => { if (e.enemyId === lost.id) struck = run.sim.time; });
        comeTo(run, ground(L, p.x, p.z, g.court.min.y + 0.5));
        wait(run, 0.5);
        // past the gate's own bars, alive, and held there on the ground: from there no way on foot leads back to the court while they are down (one
        // who could walk back holds his gate, however long: `twoGates.test.ts`); or let go 5 m under the floor, to fall as it will
        const away = fallen ? { x: lost.pos.x, y: g.court.min.y - 5, z: lost.pos.z } : pastTheBars(run.sim.physics, g)!;
        expect(away, `${c.name}: room to stand behind its bars`).toBeTruthy();
        const out = run.sim.time;
        Object.assign(lost.pos, away);
        if (!fallen) run.pin = () => void (lost.hp() > 0 && (Object.assign(lost.pos, away), Object.assign(lost.vel, { x: 0, y: 0, z: 0 })));
        slay(run, c.first, `${c.name}: the first squad but the lost one`, [lost.id]);
        // (a body the ground gives back stands in the court again: not lost, and struck like the rest)
        if (fallen) wait(run, 12, () => { if (lost.hp() > 0 && lost.pos.y >= g.court.min.y) slay(run, c.first, `${c.name}: ${lost.id}, back on the floor`); return lost.hp() <= 0; });
        const t0 = run.sim.time;
        if (c.second.length) {
          expect(wait(run, 4, () => members(run, c.second).every((a) => a.awareness() !== 'unaware')), `${c.name}: with ${lost.id} lost at ${at(away)}, 4 s on the second wave is ${list(members(run, c.second))}`).toBe(true);
          slay(run, c.second, `${c.name}: its second wave`);
        }
        const alive = lost.hp() > 0, since = () => run.sim.time - out;
        if (!fallen) {
          // outside the footprint it holds its gate for 30 s, with him inside the court all the while
          expect(alive, 'the lost one is alive').toBe(true);
          expect(wait(run, 25 - since(), () => run.gates.isOpen(c.id)), `${c.name}: open ${since().toFixed(1)} s after ${lost.id} was knocked out of it`).toBe(false);
        }
        const by = () => (!alive ? t0 - out : fallen ? Math.max(OUT_S, t0 - out) : Math.min(AWAY_MAX_S, AWAY_S + Math.max(0, struck + FIGHT_S - out))) + LIFT_CLEAR_S;
        wait(run, AWAY_MAX_S + 5, () => run.gates.isOpen(c.id) || since() > by() + 1);
        console.log(`WALK LOST ${c.name}, ${how}: ${lost.id} ${alive ? `alive at ${at(lost.pos)}` : 'dead'}, ${run.gates.isOpen(c.id) ? `the gate lifts ${since().toFixed(1)} s after` : `STILL SHUT ${since().toFixed(1)} s after`}${struck > out ? ` (its last hit ${(struck - out).toFixed(1)} s after)` : ''}; ${run.warnings.join(' / ') || 'no warning'}`);
        expect(run.gates.isOpen(c.id), `${c.name}: still shut ${since().toFixed(1)} s after ${lost.id} was lost; it should lift by ${by().toFixed(1)} s`).toBe(true);
        expect(run.warnings.filter((w) => w.includes('FAULT')), `${c.name}: the watchdog opened it`).toEqual([]);
      });
});
