// NOBODY GETS SHUT IN, on the finished level (seed 1), in the game's own wiring and main.ts's order of a step: what gardenGroups.test.ts has for spring's gate, for summer's, autumn's and winter's. The season opens, and as
// its gate stands open the real player runs into the room behind it, stays, and runs out again. The gate never shuts on him, he gets out, and it shuts once he has gone. While he lives nothing hurts him: his own skill is
// not the matter here. Nobody is struck: autumn's fallen would call the next ones out of the same gate.
import { beforeAll, describe, expect, it } from 'vitest';
import { BarredGates } from '../core/barredGates';
import type { EnemySpawn, InputState, Level } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import { GateController } from '../core/gates';
import { emptyInput } from '../core/input';
import { forwardFromYaw, type Vec3 } from '../core/math';
import { Sim } from '../core/sim';
import { prepareNav } from '../mechanics/enemies';
import type { Player } from '../mechanics/player';
import { buildJourney } from '../world/ascent/journey';
import { COURT_GATE } from '../world/journey/palace/courtKeepers';
import { doorPlaces } from '../world/journey/palace/gardenDoors';
import { GARDEN_GROUP as G, placeGardenGroups } from '../world/journey/palace/gardenGroups';
import { GARDEN_PLAN as P } from '../world/journey/palace/gardenPlan';
import { palaceLift } from '../world/journey/palace/graph';
import { HALL_FIRST_ON } from '../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../world/palaceGround';
import { HeartBattles } from './battles';
import { createGardenGroupsBattle, prepareGardenGroupDoors, type GardenGroupsBattle } from './gardenGroups';
import { GARDEN_SEAL_XZ, type GardenSeason } from './gardenSeasonSave';
import { components } from './registry';
import { SAVE_VERSION, applySaveToLevel, type RunSave } from './runSave';

const T = 600_000;
type Gate = 2 | 3 | 4;
const NAMES: Readonly<Record<Gate, string>> = { 2: "summer's", 3: "autumn's", 4: "winter's" };
/** m before the shut leaves' front from which he runs in, and m before the gate's face at which he is out */
const RUN_UP = 3.5, OUT = 2;
/** s he stays: longer than any of the three takes to shut (winter's stone, 0.4 + 2.4 s) */
const STAY = 6;
/** s he may take to run in and to run out, and s until it has shut behind him (whoever followed him in has to come out first) */
const RUN_S = 5, SHUT_S = 60;
/** half his body */
const BODY = 0.35;
const save = (gate: Gate): RunSave => ({
  v: SAVE_VERSION, level: 'journey', seed: 1, shrine: 23, shrines: [23], pose: null, time: 900, kills: 30, deaths: 0, bosses: 0, beaten: [], rung: [], abilities: [], killed: [], counted: [], spent: [], savedAt: 0,
  gardenSeasons: (gate - 1) as GardenSeason,
});
/** `runs`: he runs in and out. `idle`: the control, he stays at the seal. `walled`: the control, the leaves are put into the world while he is in there */
type How = 'runs' | 'idle' | 'walled';
type Phase = 'in' | 'stay' | 'out' | 'after' | 'done';

describe("nobody gets shut in behind the garden's gates (seed 1)", () => {
  let built: Level;
  beforeAll(() => {
    const shipped = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
    TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = HALL_FIRST_ON.on = true;
    try { built = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = shipped; }
  }, T);

  /** One page of the game, loaded from a save with the seasons before this gate's won. (The registry has one combat kit: use a page only until the next is made.) */
  function page(g: Gate) {
    const saved = save(g), level: Level = { ...built, spawns: { ...built.spawns, enemies: structuredClone(built.spawns.enemies) } };
    placeGardenGroups(level);
    // (the garden alone: its people, its battle, its gate)
    level.spawns.enemies = level.spawns.enemies.filter((e) => e.groupId === G);
    level.battles = level.battles!.filter((b) => b.groupId === G);
    level.barredGates = level.barredGates!.filter((b) => b.id === COURT_GATE.id);
    const lift = palaceLift(level);
    level.spawns.player = { x: P.terrace.view[0], y: P.terrace.top + lift, z: P.terrace.view[1] };
    const setup = prepareGardenGroupDoors(level)!, sim = new Sim(level, { activation: true }), barred = new BarredGates(sim, { opened: saved.opened ?? [] });
    const made: { garden: GardenGroupsBattle | null } = { garden: null };
    const spawn = (s: EnemySpawn[]): void => components.spawnSome(sim, level, s);
    const battles = new HeartBattles(level, saved, {
      sim, spawn,
      onStep: (out, c) => made.garden?.onStep(out, c),
      onReset: (id) => made.garden?.onReset(id),
      onRewind: () => made.garden?.rewind(),
    });
    applySaveToLevel(level, saved);
    const gates = new GateController(sim, { swing: true, extraSolids: () => [...barred.solids(), ...(made.garden?.solids() ?? Object.values(setup.doorSolids).flat())] });
    barred.composeWith(() => gates.refresh());
    const player = components.createPlayer(sim, level) as Player;
    components.spawnEnemies(sim, level);
    prepareNav(sim.physics);
    const garden = (made.garden = createGardenGroupsBattle({ sim, setup, battles, spawn, wonSeasons: g - 1 }));
    barred.restore();

    /** which way he looks, and does he run that way */
    const his = { yaw: 0, runs: false };
    const looking = (): InputState => {
      const i = emptyInput(), p = player.pos, pitch = 0.1, f = forwardFromYaw(his.yaw);
      i.cameraYaw = his.yaw;
      i.cameraPitch = pitch;
      i.cameraPos = { x: p.x - f.x * 4, y: p.y + 2.2, z: p.z - f.z * 4 };
      i.aimDir = { x: f.x * Math.cos(pitch), y: Math.sin(pitch), z: f.z * Math.cos(pitch) };
      i.fovY = Math.PI / 3;
      i.aspect = 16 / 9;
      i.move = { x: 0, y: his.runs ? 1 : 0 };
      i.down.forward = his.runs;
      return i;
    };
    /** One fixed step, as main.ts has it. */
    const step = (): void => {
      const raw = looking();
      if (garden.stepEntrance(raw, FIXED_DT).still) return;
      if (player.alive()) player.health.invuln = 1;
      const si = garden.entrance.filterInput(raw);
      sim.step(si, FIXED_DT);
      battles.step(sim.context(si, FIXED_DT));
      gates.step();
      barred.step();
    };
    const until = (ok: () => boolean, secs: number, why: string): void => {
      for (let n = 0; !ok() && n < secs / FIXED_DT; n++) step();
      expect(ok(), why).toBe(true);
    };
    const go = (p: Vec3, yaw: number): void => { his.yaw = yaw; player.teleport({ ...p }, sim.context(emptyInput(), FIXED_DT), yaw); };
    const state = () => battles.list().find((b) => b.groupId === G)!.state;
    return { lift, setup, sim, player, garden, his, step, until, go, state };
  }

  function visit(g: Gate, how: How) {
    const p = page(g), { sim, player, garden, his } = p, D = doorPlaces().find((d) => d.group === g)!, tag = p.setup.stage.doors[g].tag, floor = P.floor + p.lift;
    /** m he is behind the shut leaves' front, and m beside the gate's middle (both gates' ways out are +z or +x) */
    const alongX = D.into === '+x', depth = (): number => D.leaf - (alongX ? player.pos.x : player.pos.z), aside = (): number => Math.abs((alongX ? player.pos.z : player.pos.x) - D.mid);
    const before = (m: number): Vec3 => (alongX ? { x: D.leaf + m, y: floor, z: D.mid } : { x: D.mid, y: floor, z: D.leaf + m });
    const outward = alongX ? Math.PI / 2 : 0, inward = alongX ? -Math.PI / 2 : Math.PI;
    /** how deep the room's middle and its end are, and how far before the leaves the gate's face with OUT m more */
    const room = alongX ? [D.inside.x0, D.inside.x1] : [D.inside.z0, D.inside.z1], middle = D.leaf - (room[0] + room[1]) / 2, end = D.leaf - room[0], outside = Math.max(0, D.face - D.leaf) + OUT;
    /** the leaves of this gate that stand in the world */
    const leaves = (): number => sim.physics.dynamicSolids().filter((s) => s.tag === tag).length;

    // THE SEASON OPENS at the seal; as he has control again its gate still stands open
    p.go({ x: GARDEN_SEAL_XZ.x, y: floor + 0.05, z: GARDEN_SEAL_XZ.z }, 0);
    p.until(() => garden.entrance.active, 2, `${NAMES[g]} season opens`);
    p.until(() => !garden.entrance.active, 12, 'its entrance is over');
    expect([garden.doorState(g), leaves()], `${NAMES[g]} gate stands open`).toEqual([true, 0]);
    if (how !== 'idle') {
      const q = before(RUN_UP);
      p.go({ ...q, y: sim.physics.groundHeight(q.x, q.z, q.y + 0.6).y + 0.02 }, inward);
    }

    const t0 = sim.time, now = (): number => sim.time - t0, seen: string[] = [], faults: string[] = [];
    let phase = (how === 'idle' ? 'after' : 'in') as Phase, since = 0, was = '', deepest = -Infinity, apart = 0, shutOn = 0, inAt = Infinity, outAt = Infinity, shutAt = Infinity;
    const next = (to: Phase): void => { phase = to; since = now(); };
    for (let n = 0; n < 60 * (2 * RUN_S + STAY + SHUT_S + 5) && phase !== 'done'; n++) {
      his.runs = phase === 'in' || phase === 'out' || (phase === 'after' && how !== 'idle' && depth() > -outside - 8);
      his.yaw = phase === 'out' || phase === 'after' ? outward : inward;
      if (how === 'walled' && phase === 'stay' && !leaves()) sim.physics.setDynamicSolids([...sim.physics.dynamicSolids(), ...p.setup.doorSolids[g]]);
      p.step();
      const t = now(), door = garden.doorState(g), solid = leaves(), w = depth();
      if (`${door} ${solid}` !== was) { was = `${door} ${solid}`; seen.push(`${t.toFixed(1)} s ${door}, ${solid} solid`); }
      // WHAT STOPS HIM HE SEES: its leaves stand in the world exactly while they are drawn shut
      if ((door === true || door === 'closing') !== (solid === 0)) apart++;
      // IT NEVER SHUTS ON HIM: no leaf stands while any of him is between them or in the room behind
      if (solid > 0 && w > -BODY && w < end + BODY && aside() < P.doors.half + BODY) shutOn++;
      if (how !== 'idle') deepest = Math.max(deepest, w);
      if (shutAt === Infinity && door === false) shutAt = t;
      if (phase === 'in') {
        if (w >= middle - 0.3) { inAt = t; next('stay'); } else if (t - since > RUN_S) { faults.push('he never got in'); break; }
      } else if (phase === 'stay') {
        if (t - since >= STAY) next('out');
      } else if (phase === 'out') {
        if (w < -outside) { outAt = t; shutAt = Infinity; next('after'); } else if (t - since > RUN_S) { faults.push(`${RUN_S} s and he is not out, ${w.toFixed(1)} m behind its leaves`); break; }
      } else if (door === false && solid === p.setup.doorSolids[g].length) next('done');
      else if (t - since > SHUT_S) { faults.push(`${SHUT_S} s after he has gone it is '${door}', ${solid} solid`); break; }
    }
    if (shutOn) faults.push(`it was shut on him for ${shutOn} steps`);
    if (apart) faults.push(`picture and solid apart for ${apart} steps`);
    if (phase !== 'done' && !faults.length) faults.push(`it ended in '${phase}'`);
    if (p.state() !== 'fighting') faults.push(`the battle is ${p.state()}`);
    const s = (v: number): string => (Number.isFinite(v) ? v.toFixed(1) : '-');
    console.log(`GATE ${g} (${NAMES[g]}), ${how}: ${seen.join(' | ')} | in the room at ${s(inAt)}, out at ${s(outAt)}, shut at ${s(shutAt)}, deepest ${s(deepest)} of ${end.toFixed(1)} m | ${faults.join('; ') || 'no fault'}`);
    return { faults, inAt, outAt, shutAt };
  }

  it.each([2, 3, 4] as const)('gate %i: he runs in as it stands open and stays: it does not shut on him, he gets out, and it shuts once he has gone', (g) => {
    const he = visit(g, 'runs');
    expect(he.faults).toEqual([]);
    expect(he.shutAt, 'it shuts only after he has gone').toBeGreaterThan(he.outAt);
    // THE CONTROLS: with nobody in it, it would have shut while he was in there; and the leaves in the world while he is in there are found
    const idle = visit(g, 'idle');
    expect(idle.faults, 'the control, nobody goes in').toEqual([]);
    // (winter's stone takes 2.4 s to roll shut, and stands open for its first three: so it is held against his own visit)
    expect(idle.shutAt, 'the control, nobody goes in: it shuts sooner than with him in it').toBeLessThan(he.shutAt - 1);
    expect(visit(g, 'walled').faults.some((f) => f.includes('shut on him')), 'the control, its leaves put in while he is in the room').toBe(true);
  }, T);
});
