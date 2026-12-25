// IN THE GARDEN OF THE FOUR SEASONS NOBODY RESTS WHO HAS A PART IN THE OPEN ACT (phantom.ts `watchBattle`, `lonePost`; the Mechanics Lead, 2026-12-25): "No member the runner has named as
// arrived (`setArrivedInAct`) ever rests, and a later season's white who sleeps while spring is fought is awake in the step his season opens."
// The real garden with its doors, gates, runner and seasons, activation ON, and a bench player whose hearts are filled on every step. Each season is played from its own opening.
// NO WHITE OF A LATER SEASON IS IN THE SIM BEFORE HIS SEASON OPENS (only the four keepers are; the others are brought in by the game). Row 2 holds that, and that a white of the open season never rests from his first step on.
import { beforeAll, describe, expect, it } from 'vitest';
import { BarredGates } from '../../core/barredGates';
import * as CAMERA from '../../core/camera';
import { FIXED_DT, type Actor, type EnemySpawn, type InputState, type Level, type SimContext } from '../../core/contract';
import { GateController } from '../../core/gates';
import { scriptedInput } from '../../core/input';
import { boxCenter, Rng, type Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { HeartBattles } from '../../game/battles';
import { createGardenGroupsBattle, prepareGardenGroupDoors, type GardenGroupsBattle, type Season } from '../../game/gardenGroups';
import { openingFromPlan } from '../../game/gardenOpening';
import { components } from '../../game/registry';
import { buildJourney } from '../../world/ascent/journey';
import { COURT_GATE } from '../../world/journey/palace/courtKeepers';
import { classOfGroups, GARDEN_GROUP as G, GARDEN_GROUPS_ON, placeGardenGroups, seasonOfGroups } from '../../world/journey/palace/gardenGroups';
import { GARDEN_PLAN as P } from '../../world/journey/palace/gardenPlan';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import { lagFrames } from '../bench/standardPlayers.copy.testkit';
import { stretchPlayerV4 } from '../bench/stretchPlayersV4.testkit';
import type { BenchEvent } from '../combat/bench';
import { GameEye, senseFor, viewOf } from '../combat/fighter';
import { prepareNav } from '../enemies';
import { HEALTH_RULES } from '../player/player';
import { arrivedInAct } from '../shared/battle';
import { COMBAT } from '../shared/tuning';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type B = any;
const NAMES = ['spring', 'summer', 'autumn', 'winter'] as const, WHITE_STEPS = 300;
/** `least`: s of fighting at least; `most`: s after which it ends although no white of the season has been in it for WHITE_STEPS (summer's come 35 s after its opening at the latest) */
interface Way { won: 0 | 1 | 2 | 3; least: number; most: number; /** (row 3) the first who has arrived says from then on that he may sleep */ liar?: true }
const WAYS: readonly Way[] = [{ won: 0, least: 40, most: 40 }, { won: 1, least: 20, most: 70 }, { won: 2, least: 20, most: 50 }, { won: 3, least: 20, most: 50 }];
interface Rest { id: number; cls: string; season: string; step: number; dist: number; said: string }
const told = (r: Rest): string => `${r.id} (${r.cls}, ${r.season}) said ${r.said} at step ${r.step}, ${r.dist.toFixed(1)} m from the player`;

let built: Level;
beforeAll(() => {
  (HEALTH_RULES as B).regenByWaiting = false;
  const flags = [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on];
  TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = HALL_FIRST_ON.on = true;
  try { built = buildJourney(1); } finally { [TEMPLE_COURT_ON.on, TEMPLE_COURT_GROUND_ON.on, HALL_FIRST_ON.on] = flags; }
}, 120_000);

function play({ won, least, most, liar }: Way) {
  // ---- the garden, as PATTERN-spring has it
  const level: Level = { ...built, spawns: { ...built.spawns, enemies: structuredClone(built.spawns.enemies) } }, seed = 1, now = NAMES[won];
  const shipped = GARDEN_GROUPS_ON.on;
  GARDEN_GROUPS_ON.on = true;
  try { placeGardenGroups(level); } finally { GARDEN_GROUPS_ON.on = shipped; }
  level.spawns.enemies = level.spawns.enemies.filter((e) => e.groupId === G);
  level.battles = level.battles!.filter((b) => b.groupId === G);
  level.barredGates = level.barredGates!.filter((g) => g.id === COURT_GATE.id);
  // (spring from the foot of the steps; a later season from the seal, where a load puts him)
  const rng = new Rng(seed * 4001 + 701), { trigger, seal } = openingFromPlan(level), c = won ? seal : boxCenter(trigger);
  level.spawns.player = { x: c.x + rng.range(-0.4, 0.4), y: c.y, z: c.z + rng.range(-0.4, 0.4) };
  level.spawns.playerYaw = 0;
  (COMBAT as B).shurikenMax = 5;
  const setup = prepareGardenGroupDoors(level)!, sim = new Sim(level, { activation: true }), barred = new BarredGates(sim, {});
  const made: { garden: GardenGroupsBattle | null } = { garden: null };
  const spawn = (s: EnemySpawn[]): void => { components.spawnSome(sim, level, s); };
  const battles = new HeartBattles(level, null, { sim, spawn, onStep: (o, x) => made.garden?.onStep(o, x), onReset: (id) => made.garden?.onReset(id), onRewind: () => made.garden?.rewind() });
  const gates = new GateController(sim, { swing: true, extraSolids: () => [...barred.solids(), ...(made.garden?.solids() ?? Object.values(setup.doorSolids).flat())] });
  barred.composeWith(() => gates.refresh());
  const player = components.createPlayer(sim, level) as B;
  player.grantAbility('berserk'); player.grantAbility('fire'); player.grantAbility('phase');
  components.spawnEnemies(sim, level);
  prepareNav(sim.physics);
  player.health.max = player.health.hp = 8;
  const garden = (made.garden = createGardenGroupsBattle({ sim, setup, battles, spawn, wonSeasons: won, onDoorChange: () => undefined }));
  const eye = new GameEye(sim.physics, player, 0), lag = lagFrames(seed), queue: (InputState | null)[] = [], passes = (CAMERA as B).cameraPasses;
  if (passes) { const fl = eye.cam.follow.bind(eye.cam) as B; (eye.cam as B).follow = (f: Vec3, d: number, ph: B, o: B = {}) => fl(f, d, ph, { ...o, passes }); }
  const foes = () => (sim.actors as Actor[]).filter((a) => a !== player && a.faction === 'enemy');
  const him = stretchPlayerV4('decent', { eye, seed, physics: sim.physics, view: (id) => viewOf(foes())(id) });
  let events: BenchEvent[] = [], resets = 0;
  sim.events.onAny((type, p) => events.push({ type: type as never, p: p as unknown as Record<string, unknown>, time: sim.time }));
  sim.events.on('battleReset', () => void resets++);

  // ---- the search: whatever anybody's canSleep answers, whoever he is and whenever he came in
  const seen = {
    steps: 0, fought: 0, resets: 0, alive: true, asks: 0, arrivedAsks: 0, whiteArrivedSteps: 0, liar: 0,
    arrived: new Map<number, string>(), never: new Set<string>(),
    /** row 1: had arrived; row 2: a white of the open season, arrived or not */
    rests: [] as Rest[], whiteRests: [] as Rest[],
    /** whites of the open season: the steps each was asked on; of later seasons: how long each was there and slept, and how near the player */
    whites: new Map<number, number>(), early: new Map<number, { steps: number; slept: number; nearest: number }>(),
  };
  let fighting = false;
  const wrapped = new WeakSet<object>();
  const note = (a: Actor, said: boolean | 'hold'): void => {
    if (!(a.hp() > 0)) return; // (a body has no part in the act any more; a white between two portals has, so not `alive()`)
    const cls = classOfGroups(a.id) ?? a.constructor.name, season = seasonOfGroups(a.id) ?? now, there = arrivedInAct(sim.physics, a);
    const dist = Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z), rest: Rest = { id: a.id, cls, season, step: seen.steps, dist, said: String(said) };
    seen.asks++;
    if (there) {
      seen.arrivedAsks++;
      seen.arrived.set(a.id, cls);
      if (said) seen.rests.push(rest);
    }
    if (cls !== 'phantom') return;
    if (NAMES.indexOf(season) > won) {
      const e = seen.early.get(a.id) ?? { steps: 0, slept: 0, nearest: Infinity };
      e.steps++;
      if (said) { e.slept++; e.nearest = Math.min(e.nearest, dist); }
      seen.early.set(a.id, e);
    } else if (season === now && fighting) {
      seen.whites.set(a.id, (seen.whites.get(a.id) ?? 0) + 1);
      if (there) seen.whiteArrivedSteps++;
      if (said) seen.whiteRests.push(rest);
    }
  };
  const wrap = (a: B): void => {
    if (a === player || wrapped.has(a)) return;
    wrapped.add(a);
    if (typeof a.canSleep !== 'function') return void seen.never.add(a.constructor.name); // (core never lets such a one sleep)
    const own = a.canSleep.bind(a) as (x?: SimContext) => boolean | 'hold';
    a.canSleep = (x?: SimContext) => { const said = own(x); note(a, said); return said; };
  };

  // ---- the fight, stepped in the game's order
  const door = setup.stage.doors[(won + 1) as Season].out, goal = won ? door : P.berserkerGate;
  for (let turns = 0; turns < (most + 30) / FIXED_DT && player.alive() && garden.wonSeasons === won; turns++) {
    const secs = seen.fought * FIXED_DT;
    if (secs >= most || (secs >= least && (won === 0 || seen.whiteArrivedSteps >= WHITE_STEPS)) || (liar && seen.rests.some((r) => r.id === seen.liar))) break;
    const near = foes().filter((a) => a.hp() > 0 && (seasonOfGroups(a.id) ?? now) === now && (a as B).awareness?.() !== 'unaware' && Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < 42);
    queue.push((near.length ? him.decide(senseFor(sim, player, near, events)) : null) ?? scriptedInput(['forward'], [], [], Math.atan2(goal.x - player.pos.x, goal.z - player.pos.z)));
    events = [];
    let sent: InputState;
    try { sent = eye.see(queue.length > lag ? queue.shift()! : null); } catch { (eye.cam as B).snap?.(player.pos); sent = eye.see(null); }
    sent.fovY = (eye.cam.fov * Math.PI) / 180;
    sent.aspect = 16 / 9;
    if (garden.stepEntrance(sent, FIXED_DT).still) continue;
    const si = garden.entrance.filterInput(sent);
    player.health.hp = player.health.max;
    fighting = battles.list().find((b) => b.groupId === G)!.state === 'fighting';
    for (const a of sim.actors) wrap(a);
    if (liar && !seen.liar) {
      const a = foes().find((q) => q.hp() > 0 && arrivedInAct(sim.physics, q)) as B;
      if (a) { seen.liar = a.id; a.canSleep = () => true; wrapped.delete(a); wrap(a); }
    }
    sim.step(si, FIXED_DT);
    battles.step(sim.context(si, FIXED_DT)); gates.step(); barred.step();
    seen.steps++;
    if (fighting) seen.fought++;
  }
  seen.alive = player.alive();
  seen.resets = resets;
  return seen;
}

type Seen = ReturnType<typeof play>;
const played = new Map<number, Seen>();
/** each season is played once, for both rows */
const season = (way: Way): Seen => {
  let s = played.get(way.won);
  if (!s) played.set(way.won, (s = play(way)));
  return s;
};

describe('the garden of the four seasons: who has a part in the open act does not rest', () => {
  for (const way of WAYS) it(`${NAMES[way.won]}: nobody who has arrived rests`, { timeout: 120_000 }, () => {
    const s = season(way), by = new Map<string, number>();
    for (const cls of s.arrived.values()) by.set(cls, (by.get(cls) ?? 0) + 1);
    console.log(`[garden rest] ${NAMES[way.won]}: ${s.steps} steps, ${(s.fought * FIXED_DT).toFixed(1)} s fought, ${s.resets} resets; asked ${s.asks} times, ${s.arrivedAsks} of them of ${s.arrived.size} who had arrived (${[...by].map(([k, n]) => `${n} ${k}`).join(', ')}); they rested ${s.rests.length} times; without canSleep: ${[...s.never].join(', ') || 'nobody'}`);
    expect(s.alive, 'the player lives').toBe(true);
    expect(s.fought * FIXED_DT, 's of fighting').toBeGreaterThan(way.least - 0.1);
    expect(s.arrived.size, 'members who had arrived').toBeGreaterThan(3);
    expect(s.arrivedAsks, 'questions to them').toBeGreaterThan(1000);
    expect(s.rests.slice(0, 10).map(told), `rested although arrived (${s.rests.length} in all, the first ten)`).toEqual([]);
  });

  it('the whites of a later season: not in the sim before it opens, and from his first step on none of the open season rests', { timeout: 120_000 }, () => {
    for (const way of WAYS) {
      const s = season(way), name = NAMES[way.won], early = [...s.early].map(([id, e]) => `${id}: there ${e.steps} steps, slept ${e.slept}, the nearest at ${e.nearest.toFixed(1)} m`);
      console.log(`[garden rest] ${name}, ${s.steps} steps: whites of later seasons in the sim ${s.early.size}${early.length ? ` (${early.join('; ')})` : ', brought in only once their season is open'}; its own whites ${[...s.whites].map(([id, n]) => `${id}: ${n} steps`).join(', ') || 'none'}, arrived on ${s.whiteArrivedSteps}, rested ${s.whiteRests.length} times`);
      expect(s.steps, `${name}: steps`).toBeGreaterThan(1000);
      // (if this turns red the level brings them in sooner: then their sleep, and the step in which their season opens, have to be played through from the season before)
      expect(early, `${name}: whites of later seasons in the sim already`).toEqual([]);
      if (way.won) expect(s.whiteArrivedSteps, `${name}: steps with a white of its own who had arrived`).toBeGreaterThanOrEqual(WHITE_STEPS);
      expect(s.whiteRests.slice(0, 10).map(told), `${name}: a white of the open season rested`).toEqual([]);
    }
  });

  it('the search finds one who has arrived and says that he may sleep', { timeout: 120_000 }, () => {
    const s = play({ won: 0, least: 15, most: 15, liar: true });
    console.log(`[garden rest] the liar is ${s.liar}, ${s.steps} steps, ${s.arrived.size} had arrived; found: ${s.rests.slice(0, 3).map(told).join('; ') || 'nobody'}`);
    expect(s.liar, 'somebody had arrived').toBeGreaterThan(0);
    expect(s.rests.map((r) => r.id), 'row 1 names him').toContain(s.liar);
  });
});
