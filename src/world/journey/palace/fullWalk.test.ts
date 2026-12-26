// THE PALACE, END TO END: the real player from the entry hall through the five rooms, the drill yard, the audience hall, the lane and the garden to the
// inside of the Shogun's doors, on the built journey (seed 1), with the real enemies, battles, gates and shrines, stepped in the game's order (`game/main.ts`).
// It is no fight: his hearts are topped up in every step, a squad falls to one heavy blow a member once he stands in its court, and the garden is won by word
// (its fights: `gardenVictory.test.ts`, `game/gardenGroups.test.ts`). Deaths in the middle of the yard's and the forecourt's fights: `gateDeath.test.ts`.
import { afterEach, describe, expect, it } from 'vitest';
import { AWAY_MAX_S, BarredGates, LIFT_CLEAR_S } from '../../../core/barredGates';
import { FIXED_DT, type Actor, type BarredGate, type EnemySpawn, type InputState } from '../../../core/contract';
import { emptyInput } from '../../../core/input';
import { box3, yawOf, type Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { Sim } from '../../../core/sim';
import { HeartBattles } from '../../../game/battles';
import { carryOver, MAP_EDITIONS, unseenEditions } from '../../../game/mapEdition';
import { components } from '../../../game/registry';
import { previousShrinePos, resolveResumePose, resumeAt, resumePoint, resumePointsOf, routeFacts, ShrineTracker, shrinesOf } from '../../../game/resume';
import { applySaveToLevel, levelShape, resumePoseOf, SAVE_VERSION, type RunSave } from '../../../game/runSave';
import type { Player } from '../../../mechanics/player';
import { deliverHit, makeHit } from '../../../mechanics/shared/damage';
import { driveRoute } from '../../../poc/world/routeDriver';
import { buildJourney } from '../../ascent/journey';
import { FORECOURT } from './forecourt';
import { GARDEN_GATE_HELD } from './gardenGroups';
import { palaceLift } from './graph';
import { INNER_MAZE } from './innerMaze';
import { MAZE_GROUPS } from './innerMazeBattle';
import { COURT_WAY, mainWay } from './palace';
import { worldRewind } from './rewind.testkit';

const T = { timeout: 600_000 };
type Body = Actor & { groupId?: number };
interface Court {
  gate: number; name: string;
  /** who its gate waits for: the first squad, and the one that rises when that is dead */
  first: number[]; second?: number[];
  /** archers over the court: alive when the gate lifts, they do not hold it */
  over?: number[];
  /** a room: the door behind him, shut from the alarm until the room is won */
  behind?: number;
  /** the garden: its gate waits until the garden is won */
  won?: true;
}
/** in the order he meets them */
const COURTS: Court[] = [
  { gate: 31, name: 'the guardroom', first: [MAZE_GROUPS.guard], behind: 35 },
  { gate: 32, name: 'the dark storerooms', first: [MAZE_GROUPS.stores], behind: 36 },
  { gate: 33, name: 'the tall beam hall', first: [MAZE_GROUPS.beams], behind: 37 },
  { gate: 34, name: 'the armoury', first: [MAZE_GROUPS.armoury], behind: 38 },
  { gate: 1, name: "the knights' hall", first: [MAZE_GROUPS.knights], behind: 39 },
  { gate: 2, name: 'the drill yard', first: [501] },
  { gate: 5, name: 'the audience hall', first: [508, 521] },
  { gate: 3, name: 'the Arrow Walk', first: [503], over: [504] },
  { gate: 4, name: 'the garden of the four seasons', first: [], won: true },
  { gate: 8, name: 'the forecourt', first: [513], second: [514] },
];
/** the shrines on the way, and the first gate still shut when he reaches each */
const SHRINES: [id: number, name: string, next: number][] = [[26, 'the Inner Keep shrine', 34], [22, 'the Sanmon shrine', 2], [23, 'the Garden gate shrine', 4], [25, 'the Forecourt shrine', 8]];

const BUILT = buildJourney(1), UP = palaceLift(BUILT);
// (the gatekeepers' gates, 20 to 29, stand before the entry hall and in the valley: they have their own tests)
BUILT.barredGates = BUILT.barredGates!.filter((g) => g.id < 20 || g.id > 29);
const everyone = (c: Court): number[] => [...c.first, ...(c.second ?? []), ...(c.over ?? [])];
const GROUPS = COURTS.flatMap(everyone);
const gateOf = (id: number): BarredGate => BUILT.barredGates!.find((g) => g.id === id)!;
const at = (p: Vec3): string => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const sorted = (ids: Iterable<number>): number[] => [...ids].sort((a, b) => a - b);

// ——— the way ———
const WAY: readonly (readonly [number, number])[] = [...INNER_MAZE.way.slice(1), ...mainWay(BUILT).filter(([x, z]) => !(x === 32 && z === 839)), ...COURT_WAY, [0, 940]];
const CUM = [0];
for (let i = 1; i < WAY.length; i++) CUM.push(CUM[i - 1] + Math.hypot(WAY[i][0] - WAY[i - 1][0], WAY[i][1] - WAY[i - 1][1]));
const LENGTH = CUM[CUM.length - 1];
function pointAt(s: number): { x: number; z: number } {
  const q = Math.max(0, Math.min(LENGTH, s));
  let i = 1;
  while (i < WAY.length - 1 && CUM[i] < q) i++;
  const t = (q - CUM[i - 1]) / (CUM[i] - CUM[i - 1] || 1);
  return { x: WAY[i - 1][0] + (WAY[i][0] - WAY[i - 1][0]) * t, z: WAY[i - 1][1] + (WAY[i][1] - WAY[i - 1][1]) * t };
}
/** where the way enters and leaves a gate's bar */
function crossing(id: number): { s0: number; s1: number } {
  let s0 = -1, s1 = -1;
  const on = (p: { x: number; z: number }) => gateOf(id).bar.some((b) => p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z);
  for (let s = 0; s <= LENGTH; s += 0.05) if (on(pointAt(s))) { if (s0 < 0) s0 = s; s1 = s; } else if (s0 >= 0) break;
  expect(s0, `the way never crosses gate ${id}`).toBeGreaterThan(0);
  return { s0, s1 };
}

// ——— a run, wired as the game wires it ———
const early: string[] = [];
afterEach(() => expect(early.splice(0), 'a gate lifted while somebody it waits for was alive').toEqual([]));

/** `done`: the courts a save has behind it; he starts at shrine `shrine` then, else in the entry hall */
function start(done: Court[] = [], shrine: number | null = null) {
  const L = structuredClone(BUILT), dead = new Set(done.flatMap(everyone)), warnings: string[] = [];
  // (the garden's own battle is left out: nobody of it is in these runs)
  L.battles = L.battles!.filter((b) => GROUPS.includes(b.groupId));
  const spawns: EnemySpawn[] = L.spawns.enemies.filter((e) => GROUPS.includes(e.groupId) && !dead.has(e.groupId));
  const killed = L.spawns.enemies.filter((e) => dead.has(e.groupId)).map((e) => e.id);
  const opened = L.barredGates!.filter((g) => !g.shutsBehind && (g.id === 4 ? done.some((c) => c.won) : g.groups.every((q) => dead.has(q)))).map((g) => g.id);
  const save = { beaten: [], battles: L.battles.map((b) => b.groupId).filter((g) => dead.has(g)), killed, spent: [] };
  const ph = new PhysicsWorld(L), [x, z] = WAY[0], entry = { pos: { x, y: ph.groundHeight(x, z, INNER_MAZE.floor + UP + 1).y + 0.02, z }, yaw: 0 };
  const from = resumePoint(L, shrine, entry);
  L.spawns.player = shrine === null ? entry.pos : resolveResumePose(ph, from, null, entry.pos, previousShrinePos(L, shrine)).pos;
  L.spawns.playerYaw = from.yaw;
  const sim = new Sim(L, { activation: true });
  const run = { L, sim, warnings, opened, topUp: true, gardenWon: opened.includes(4), lost: -1, spawns };
  const gates = new BarredGates(sim, {
    opened: shrine === null ? undefined : opened, warn: (m) => void warnings.push(m), alarm: (id) => battles.roomAlarm(id),
    held: (id) => (id === 4 && !run.gardenWon ? GARDEN_GATE_HELD : []), staysOpen: [4],
  });
  const battles: HeartBattles = new HeartBattles(L, save, { sim, spawn: (es) => components.spawnSome(sim, L, es) });
  applySaveToLevel(L, save);
  const player = components.createPlayer(sim, L) as unknown as Player, tracker = new ShrineTracker(shrinesOf(L), sim.physics);
  if (shrine !== null) tracker.restore(shrine, [shrine]);
  components.spawnSome(sim, L, spawns);
  if (shrine !== null) gates.restore();
  const world = worldRewind({ sim, level: L, player, gates, spawns, runSpawn: entry, killed, forget: () => battles.rewind() });
  const members = (groups: number[]): Body[] => (sim.actors as Body[]).filter((a) => a.groupId !== undefined && groups.includes(a.groupId) && a.hp() > 0);
  sim.events.on('barredGate', (e) => {
    const g = L.barredGates!.find((q) => q.id === e.gateId)!, alive = g.shutsBehind ? [] : members(g.groups).filter((a) => a.id !== run.lost);
    if (alive.length) early.push(`gate ${g.id} with ${alive.map((a) => `${a.id} ${at(a.pos)}`).join(', ')}`);
  });
  const raw = sim.step.bind(sim);
  sim.step = (input, dt) => {
    if (run.topUp && player.alive()) player.health.hp = player.health.max;
    const c = raw(input, dt);
    battles.step(sim.context(input ?? emptyInput(), dt ?? FIXED_DT));
    const reached = tracker.step({ pos: player.pos, alive: player.alive(), grounded: player.view().grounded }, false);
    gates.step();
    if (reached) world.take();
    return c;
  };
  return { ...run, set: run, gates, battles, player, tracker, world, members };
}
type Run = ReturnType<typeof start>;

const ctx = (run: Run) => run.sim.context(emptyInput(), FIXED_DT);
/** the game's camera, 5 m behind him (the whites arrive out of its view) */
function looking(run: Run, yaw = run.player.view().yaw): InputState {
  const i = emptyInput(), p = run.player.pos;
  i.cameraYaw = yaw;
  i.cameraPos = { x: p.x - 5 * Math.sin(yaw), y: p.y + 2.2, z: p.z - 5 * Math.cos(yaw) };
  i.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  return i;
}
const wait = (run: Run, s: number, until?: () => boolean): boolean => {
  for (let n = Math.round(s / FIXED_DT); n > 0 && !until?.(); n--) run.sim.step(looking(run), FIXED_DT);
  return until?.() ?? true;
};
/** Is this gate's bar solid now? */
const barred = (run: Run, id: number): boolean => {
  const b = gateOf(id).bar[0];
  return run.gates.solids().some(({ box: s }) => Math.abs(s.min.x - b.min.x) + Math.abs(s.min.z - b.min.z) + Math.abs(s.max.x - b.max.x) + Math.abs(s.max.z - b.max.z) < 0.01);
};
/** along the way from where he is to `s` */
function walk(run: Run, s: number, what: string): void {
  const p = run.player.pos;
  let near = -1, d = Infinity;
  for (let q = 0; q <= s; q += 0.25) {
    const w = pointAt(q), e = Math.hypot(w.x - p.x, w.z - p.z);
    if (e < d && e < 25 && ![0.5, 1.2].some((h) => run.sim.physics.raycast({ x: p.x, y: p.y + h, z: p.z }, { x: w.x, y: p.y + h, z: w.z }))) [near, d] = [q, e];
  }
  expect(near, `${what}: no straight way from ${at(p)} to the way`).toBeGreaterThanOrEqual(0);
  const legs = [pointAt(near), ...WAY.filter((_, i) => CUM[i] > near + 0.3 && CUM[i] < s - 0.3).map(([x, z]) => ({ x, z })), pointAt(s)];
  const r = driveRoute(run.sim, run.player, [{ x: p.x, z: p.z }, ...legs], { legTimeout: 30 });
  expect(r.failure, `${what}: he is at ${at(run.player.pos)}`).toBeNull();
}
/** three seconds at a run and three at a sprint with jumps at the shut bar: the furthest he gets past its far face (below 0: held) */
function push(run: Run, id: number): number {
  const { s0, s1 } = crossing(id), a = pointAt(s0 - 1), b = pointAt(s1 + 1), k = Math.abs(b.x - a.x) > Math.abs(b.z - a.z) ? 'x' : 'z', up = b[k] > a[k];
  const far = up ? Math.max(...gateOf(id).bar.map((q) => q.max[k])) : Math.min(...gateOf(id).bar.map((q) => q.min[k]));
  let best = -Infinity;
  for (let n = 0; n < 360; n++) {
    const p = run.player.pos, i = looking(run, yawOf({ x: b.x - p.x, y: 0, z: b.z - p.z }));
    i.down.forward = true;
    i.move = { x: 0, y: 1 };
    if (n >= 180) { i.down.sprint = true; i.held.sprint = 1; if (n % 45 < 12) { i.down.jump = true; i.pressed.jump = n % 45 === 0; } }
    run.sim.step(i, FIXED_DT);
    best = Math.max(best, up ? run.player.pos[k] - far : far - run.player.pos[k]);
  }
  return best;
}
/** one heavy blow a member every half second until `keep` of them live (a vanished white has no body, and a knight parries: they are struck again) */
function slay(run: Run, groups: number[], what: string, keep = 0): void {
  const left = () => run.members(groups).filter((a) => a.id !== run.set.lost);
  let n = 0;
  const done = wait(run, 25, () => {
    if (n++ % 30 === 0) for (const a of left().slice(keep)) deliverHit(ctx(run), a, makeHit(run.player as unknown as Actor, a, { kind: 'swipe', damage: 999, knockback: 0, heavy: true }));
    return left().length <= keep;
  });
  expect(done, `${what}: alive after 25 s of blows: ${left().map((a) => `${a.id} ${at(a.pos)}`).join(', ')}`).toBe(true);
}

/** He goes to its gate, which holds while one of its people lives, and lifts by itself when the last has fallen; and on through it. */
function clear(run: Run, c: Court): void {
  const { s0, s1 } = crossing(c.gate), open = () => run.gates.isOpen(c.gate), waits = [...c.first, ...(c.second ?? [])];
  for (const q of waits) expect(run.members([q]).length, `${c.name}: group ${q} is whole`).toBe(BUILT.spawns.enemies.filter((e) => e.groupId === q).length);
  if (!c.won) expect(sorted(gateOf(c.gate).groups), `${c.name}: whom its gate waits for`).toEqual(sorted(waits));
  walk(run, s0 - 1.5, `${c.name}: to its gate`);
  if (c.first.length) slay(run, c.first, c.name, 1);
  if (c.behind) expect(wait(run, 2, () => barred(run, c.behind!)), `${c.name}: the door behind him shuts at the alarm`).toBe(true);
  expect(open(), `${c.name}: open with ${c.won ? 'the garden not won' : 'one alive'}`).toBe(false);
  expect(push(run, c.gate), `${c.name}: metres past its shut gate, at ${at(run.player.pos)}`).toBeLessThan(0);
  if (c.won) run.set.gardenWon = true;
  else slay(run, c.first, c.name);
  if (c.second) {
    expect(wait(run, 4, () => run.members(c.second!).every((a) => a.awareness() !== 'unaware')), `${c.name}: its second squad rises`).toBe(true);
    wait(run, LIFT_CLEAR_S + 0.5);
    expect(open(), `${c.name}: open over its second squad`).toBe(false);
    slay(run, c.second, c.name);
  }
  const t = run.sim.time;
  expect(wait(run, LIFT_CLEAR_S + 0.5, open), `${c.name}: still shut ${(run.sim.time - t).toFixed(1)} s after its last fell`).toBe(true);
  if (c.behind) expect(wait(run, 2, () => !barred(run, c.behind!)), `${c.name}: the door behind him opens again`).toBe(true);
  if (c.over) expect(run.members(c.over).length, `${c.name}: the archers over it do not hold it`).toBeGreaterThan(0);
  expect(run.warnings, `${c.name}: the gates' controller gave up on somebody`).toEqual([]);
  walk(run, s1 + 3, `${c.name}: through its gate`);
  if (c.over) slay(run, c.over, `${c.name}: the archers over it`);
}

describe("the palace on foot, from the entry hall to inside the Shogun's doors", () => {
  it('the whole walk: every gate holds while one of its people lives and lifts when the last has fallen, and each of the four shrines is reached', T, () => {
    const run = start(), lit: (number | null)[] = [];
    wait(run, 2);
    expect(run.gates.openedIds().filter((id) => !gateOf(id).shutsBehind), 'open before he has won anything').toEqual([]);
    for (const c of COURTS) { clear(run, c); if (lit.at(-1) !== run.tracker.last) lit.push(run.tracker.last); }
    walk(run, LENGTH, 'through his doors');
    expect(run.player.pos.z).toBeGreaterThan(FORECOURT.gate.bar.z1);
    expect(lit.filter((id) => id !== null)).toEqual(SHRINES.map(([id]) => id));
  });

  for (const [id, name, next] of SHRINES)
    it(`no trap at ${name}: he reloads there, dies in the court ahead, comes back to everybody alive and the gate shut, and wins on through it`, T, () => {
      const i = COURTS.findIndex((c) => c.gate === next), c = COURTS[i], run = start(COURTS.slice(0, i), id), cp = shrinesOf(BUILT).find((q) => q.id === id)!;
      const home = () => Math.hypot(run.player.pos.x - cp.pos.x, run.player.pos.z - cp.pos.z);
      const shut = () => run.gates.openedIds().filter((g) => !gateOf(g).shutsBehind);
      wait(run, 2);
      expect(home(), 'm from the shrine after the reload').toBeLessThan(3);
      expect(sorted(shut()), 'the gates open after the reload').toEqual(sorted(run.opened));
      walk(run, crossing(next).s0 - 1.5, `${c.name}: to its gate`);
      if (c.first.length) slay(run, c.first, c.name, Math.floor(run.members(c.first).length / 2));
      run.set.topUp = false;
      wait(run, 5, () => {
        if (run.player.alive()) run.player.receiveHit({ attackerId: 0, kind: 'hazard', damage: 999, knockback: { x: 0, y: 2, z: 0 }, pos: { ...run.player.pos }, heavy: true }, ctx(run));
        return !run.player.alive();
      });
      expect(run.player.alive(), 'he would not die').toBe(false);
      wait(run, 2);
      run.world.rewind(run.tracker.last);
      run.set.topUp = true;
      wait(run, 1);
      expect([run.tracker.last, run.player.alive()]).toEqual([id, true]);
      expect(home(), 'm from the shrine after the death').toBeLessThan(3);
      expect(sorted(shut()), 'the gates open after the death').toEqual(sorted(run.opened));
      if (c.behind) expect(barred(run, c.behind), 'the door into the court ahead').toBe(false);
      clear(run, c);
    });

  it('one enemy lost under the floor does not keep a gate shut', T, () => {
    const run = start(), c = COURTS[0];
    walk(run, crossing(c.gate).s0 - 1.5, c.name);
    const lost = run.members(c.first)[0], floor = INNER_MAZE.floor + UP;
    run.set.lost = lost.id;
    slay(run, c.first, c.name);
    lost.pos.y = floor - 8;
    // (put back at his post he is an enemy like any other: he falls, and the gate lifts)
    const open = wait(run, AWAY_MAX_S + 10, () => {
      const him = run.members(c.first)[0];
      if (him && him.pos.y > floor - 0.5) deliverHit(ctx(run), him, makeHit(run.player as unknown as Actor, him, { kind: 'swipe', damage: 999, knockback: 0, heavy: true }));
      return run.gates.isOpen(c.gate);
    });
    expect(open, `still shut, with ${run.members(c.first).map((a) => `${a.id} ${at(a.pos)}`).join(', ') || 'nobody alive'}`).toBe(true);
  });

  it('a save from before the rooms, left in the old outer court, wakes at its shrine, clear of every wall, with the rooms still to win', T, () => {
    const L = structuredClone(BUILT), ph = new PhysicsWorld(L), order = resumePointsOf(L).map((q) => q.id), before = order[order.indexOf(26) - 1];
    const old = { x: 28, y: INNER_MAZE.floor + UP + 0.02, z: 780, yaw: 0 }, outer = [...INNER_MAZE.gone];
    const shogun = L.forts.reduce((a, f) => (L.spawns.enemies.find((e) => e.id === f.bossSpawnId)!.pos.z > L.spawns.enemies.find((e) => e.id === a.bossSpawnId)!.pos.z ? f : a)).id;
    // (whoever stood there had beaten every boss before it)
    const beaten = L.forts.filter((f) => f.id !== shogun).map((f) => ({ fortId: f.id, boss: L.spawns.enemies.find((e) => e.id === f.bossSpawnId)!.boss ?? 'shogun', time: 600 })) as unknown as RunSave['beaten'];
    // (the outer court won or not, and the next shrine reached or not)
    for (const [shrine, opened] of [[before, []], [before, [1, 11]], [22, [1, 11]]] as [number, number[]][]) {
      const save: RunSave = {
        v: SAVE_VERSION, level: 'journey', seed: 1, shrine, shrines: order.slice(0, order.indexOf(26)).concat(shrine === 22 ? [22] : []), pose: old, time: 900, kills: 60, deaths: 1, bosses: beaten.length,
        beaten, rung: [], abilities: [], killed: outer, counted: outer, spent: [], opened, savedAt: 0, shape: levelShape(L), edition: 18,
      };
      const route = routeFacts(L, ph), today = carryOver(save, unseenEditions(save, MAP_EDITIONS), L, route), id = resumeAt(L, today, route);
      const pt = resumePoint(L, id, { pos: L.spawns.player, yaw: 0 }), { pos } = resolveResumePose(ph, pt, resumePoseOf(today, L), L.spawns.player, previousShrinePos(L, id));
      expect(id, 'the shrine he wakes at').toBe(shrine);
      expect(Math.hypot(pos.x - pt.pos.x, pos.z - pt.pos.z), `m from it, at ${at(pos)}`).toBeLessThan(4);
      expect(ph.isFree(box3(pos.x - 0.35, pos.y + 0.05, pos.z - 0.35, pos.x + 0.35, pos.y + 1.7, pos.z + 0.35)), `clear of every wall at ${at(pos)}`).toBe(true);
      const rooms = Object.values(MAZE_GROUPS) as number[], posted = L.spawns.enemies.filter((e) => rooms.includes(e.groupId)).map((e) => e.id);
      expect(today.killed.filter((k) => posted.includes(k)), 'dead in the rooms').toEqual([]);
    }
  });
});
