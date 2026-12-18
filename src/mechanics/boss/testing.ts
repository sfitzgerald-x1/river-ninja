// Test fixtures for the shogun: a small walled courtyard level (flat terrain, four 8 m walls with a south gate, a Fort,
// a 'fortInterior' zone, one shogun spawn) and a harness with StubPlayer added FIRST. Not used by the game.
import type { EnemySpawn, GameEvents, InputState, Level, Solid, Zone } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import type { Health } from '../shared/damage';
import type { PlayerActor } from '../shared/player';
import { stubShuriken, StubPlayer } from '../shared/testing/stubs';
import { createShogun } from './index';
import type { Shogun } from './shogun';

export const BOSS_ID = 950;
/** Courtyard interior: x −15…15, z −15…15. Walls 1.5 m thick, 8 m tall; south gate x −3…3 (4 m tall). */
export const YARD = box3(-15, 0, -15, 15, 12, 15);

export function makeCourtyardLevel(bossPos: Vec3 = { x: 0, y: 0, z: 5 }, bossYaw = Math.PI, extra: Omit<Solid, 'id'>[] = []): Level {
  let id = 1;
  const solids: Solid[] = [];
  const zones: Zone[] = [];
  const S = (b: Solid['box'], tag = 'fort-wall') => solids.push({ id: id++, box: b, material: 'stone', climbable: true, tag, group: 1 });
  const t = 1.5;
  const h = 8;
  S(box3(-15 - t, 0, -15 - t, -3, h, -15)); // south wall, west of the gate
  S(box3(3, 0, -15 - t, 15 + t, h, -15)); // south wall, east of the gate
  S(box3(-3, 4, -15 - t, 3, h, -15), 'gate'); // lintel
  S(box3(-15 - t, 0, 15, 15 + t, h, 15 + t)); // north
  S(box3(-15 - t, 0, -15, -15, h, 15)); // west
  S(box3(15, 0, -15, 15 + t, h, 15)); // east
  for (const e of extra) solids.push({ ...e, id: id++ });
  zones.push({ id: id++, kind: 'fortInterior', box: YARD, tag: 'fort-1' });
  const shogun: EnemySpawn = { id: BOSS_ID, kind: 'shogun', pos: { ...bossPos }, yaw: bossYaw, groupId: 4, fortId: 1 };
  return {
    name: 'Shogun test courtyard',
    bounds: box3(-40, -20, -40, 40, 40, 40),
    terrain: terrainFromFn(-40, -40, 2, 41, 41, () => 0),
    solids,
    zones,
    rivers: [],
    decor: [],
    spawns: { player: { x: 0, y: 0, z: -25 }, playerYaw: 0, enemies: [shogun] },
    forts: [
      {
        id: 1,
        name: 'Yard Keep',
        bounds: box3(-15 - t, 0, -15 - t, 15 + t, h, 15 + t),
        courtyard: YARD,
        entrances: [box3(-3, 0, -15 - t, 3, 4, -15), box3(-15 - t, h, -15 - t, 15 + t, h + 2, 15 + t)],
        bossSpawnId: BOSS_ID,
      },
    ],
    checkpoints: [{ id: 1, pos: { x: 0, y: 0, z: -25 } }],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0.3, y: 0.8, z: 0.5 }, fog: 0.006, seed: 1 },
  };
}

export type Logged = { [K in keyof GameEvents]: { type: K; e: GameEvents[K] } }[keyof GameEvents];

/** Any player the boss tests can drive: the StubPlayer, or the real one (createPlayer) injected by a test file. */
export interface TestPlayer extends PlayerActor {
  readonly health: Health;
}

export interface Harness<P extends TestPlayer = StubPlayer> {
  sim: Sim;
  player: P;
  boss: Shogun;
  log: Logged[];
  /** Step n times with the given input (or emptyInput). `each` runs before every step and may return that step's input. */
  step(n?: number, input?: InputState | ((i: number) => InputState | void)): void;
  ctx(): ReturnType<Sim['context']>;
  events<K extends keyof GameEvents>(type: K): GameEvents[K][];
}

export interface HarnessOptions<P extends TestPlayer> {
  player?: Vec3;
  bossPos?: Vec3;
  bossYaw?: number;
  settle?: boolean;
  solids?: Omit<Solid, 'id'>[];
  /** Use this level instead of the courtyard fixture (e.g. buildRiverValley()); its first shogun spawn is the boss —
   *  bossPos / bossYaw override that spawn's post. `solids` are appended. */
  level?: Level;
  /** Build the player (default: StubPlayer). Test files inject createPlayer here (boss code never imports player/). */
  makePlayer?: (spawn: Vec3) => P;
}

export function harness<P extends TestPlayer = StubPlayer>(opts: HarnessOptions<P> = {}): Harness<P> {
  const level = opts.level ? withBoss(opts.level, opts) : makeCourtyardLevel(opts.bossPos, opts.bossYaw, opts.solids);
  const sim = new Sim(level);
  const spawn = opts.player ?? level.spawns.player;
  const player = (opts.makePlayer ? opts.makePlayer(spawn) : new StubPlayer({ spawn })) as P;
  sim.add(player); // player FIRST
  const boss = createShogun(level.spawns.enemies.find((e) => e.kind === 'shogun')!, level, { shuriken: stubShuriken }) as Shogun;
  sim.add(boss);
  const log: Logged[] = [];
  sim.events.onAny((type, e) => log.push({ type, e } as Logged));
  const h: Harness<P> = {
    sim,
    player,
    boss,
    log,
    step(n = 1, input) {
      for (let i = 0; i < n; i++) {
        const inp = typeof input === 'function' ? (input(i) ?? emptyInput()) : (input ?? emptyInput());
        sim.step(inp, FIXED_DT);
      }
    },
    ctx: () => sim.context(emptyInput(), FIXED_DT),
    events<K extends keyof GameEvents>(type: K): GameEvents[K][] {
      return log.filter((l) => l.type === type).map((l) => l.e as GameEvents[K]);
    },
  };
  if (opts.settle ?? true) {
    // let both bodies land without the boss reacting, then clear the log
    boss.debug.ignorePlayer = true;
    h.step(3);
    boss.debug.ignorePlayer = false;
    log.length = 0;
  }
  return h;
}

/** A copy of `level` whose (first) shogun spawn is moved to opts.bossPos / bossYaw, plus opts.solids. */
function withBoss(level: Level, opts: { bossPos?: Vec3; bossYaw?: number; solids?: Omit<Solid, 'id'>[] }): Level {
  let id = Math.max(0, ...level.solids.map((s) => s.id)) + 1;
  const enemies = level.spawns.enemies.map((e) => (e.kind === 'shogun' ? { ...e, pos: opts.bossPos ? { ...opts.bossPos } : e.pos, yaw: opts.bossYaw ?? e.yaw } : e));
  return { ...level, solids: [...level.solids, ...(opts.solids ?? []).map((s) => ({ ...s, id: id++ }))], spawns: { ...level.spawns, enemies } };
}
