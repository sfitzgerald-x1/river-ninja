// Test helpers for the enemy-ninja specs (imported by *.test.ts only).
import type { Action, EnemySpawn, GameEvents, InputState, Level, SimContext, Solid, Zone, ZoneKind } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Box3, Vec3 } from '../../core/math';
import { box3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { createCombatKit } from '../combat';
import { createPlayer } from '../player';
import type { ShurikenFactory } from '../shared/enemy';
import type { PlayerActor } from '../shared/player';
import { StubPlayer, stubShuriken } from '../shared/testing/stubs';
import { createNinja, NinjaActor } from './index';

export interface Logged {
  type: keyof GameEvents;
  p: Record<string, unknown>;
  time: number;
}

export const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export function spawn(id: number, pos: Vec3, yaw: number, extra: Partial<EnemySpawn> = {}): EnemySpawn {
  return { id, kind: 'ninja', pos, yaw, groupId: 1, ...extra };
}

/** Player first (update order), then ninjas. */
function world<P extends PlayerActor>(spawns: EnemySpawn[], level: Level, player: P, shuriken: ShurikenFactory) {
  const sim = new Sim(level);
  const log: Logged[] = [];
  sim.events.onAny((type, p) => log.push({ type, p: p as Record<string, unknown>, time: sim.time }));
  sim.add(player);
  const ninjas = spawns.map((s) => createNinja(s, level, { shuriken }) as NinjaActor);
  for (const n of ninjas) sim.add(n);
  // suite-wide invariant (user rule): every climb starts from the AIR — a 'jump' event by that ninja, then an airborne
  // attach ('jump' anim, not grounded, on the step before the first 'climb' frame)
  const prev = new Map<number, { anim: string; grounded: boolean }>();
  let climbStarts = 0;
  const step = (input: InputState = emptyInput()) => {
    sim.step(input, FIXED_DT);
    for (const n of ninjas) {
      const v = n.view();
      const p = prev.get(n.id);
      if (v.anim === 'climb' && p && p.anim !== 'climb') {
        climbStarts++;
        const hopped = log.some((e) => e.type === 'jump' && e.p.id === n.id && e.time > sim.time - 1);
        if (p.anim !== 'jump' || p.grounded || !hopped) throw new Error(`ninja ${n.id} attached to a face without a hop (prev ${p.anim}, grounded ${p.grounded}, jump event ${hopped})`);
      }
      prev.set(n.id, { anim: v.anim, grounded: v.grounded });
    }
  };
  const run = (seconds: number, input: InputState | ((t: number) => InputState) = emptyInput(), each?: () => void) => {
    const n = Math.round(seconds / FIXED_DT);
    for (let i = 0; i < n; i++) {
      step(typeof input === 'function' ? input(sim.time) : input);
      each?.();
    }
  };
  const ctx = () => sim.context(emptyInput(), FIXED_DT);
  const events = (type: keyof GameEvents, filter: (p: Record<string, unknown>) => boolean = () => true) => log.filter((e) => e.type === type && filter(e.p));
  const awarenessOf = (id: number) => events('awareness', (p) => p.enemyId === id).map((e) => ({ level: e.p.level as string, time: e.time }));
  return { sim, log, player, ninjas, step, run, ctx, events, awarenessOf, climbStarts: () => climbStarts };
}

/** A world with the StubPlayer and stubShuriken (shared/testing). */
export function setup(spawns: EnemySpawn[], playerAt: Vec3, level: Level = makeTestLevel(), playerYaw = 0) {
  return world(spawns, level, new StubPlayer({ spawn: playerAt, yaw: playerYaw }), stubShuriken);
}

/** A world with the REAL player (createPlayer) wired to the REAL combat kit; ninjas throw the kit's shurikens. */
export function setupReal(spawns: EnemySpawn[], playerAt: Vec3, level: Level = makeTestLevel(), playerYaw = 0) {
  const kit = createCombatKit();
  return world(spawns, level, createPlayer({ spawn: playerAt, yaw: playerYaw, combat: kit.combat }), kit.shuriken);
}

export type World = ReturnType<typeof setup>;

/** Seconds until ninja `id` goes alert (Infinity within `max`). */
export function timeToAlert(w: World, id: number, max: number, input: InputState = emptyInput()): number {
  const start = w.sim.time;
  for (let i = 0; i < max / FIXED_DT; i++) {
    w.step(input);
    const a = w.awarenessOf(id).find((e) => e.level === 'alert');
    if (a) return a.time - start + FIXED_DT;
  }
  return Infinity;
}

export const hold = (...down: Action[]) => scriptedInput(down);


let nextId = 5000;
export const solid = (b: Box3, material: Solid['material'] = 'stone'): Solid => ({ id: nextId++, box: b, material });
export const zone = (kind: ZoneKind, b: Box3): Zone => ({ id: nextId++, kind, box: b });

/** A hand-built level: terrain from `height` (flat by default) on x/z −60…60, plus the given solids and zones. */
/**
 * The test range with the (10, 28) crate stack replaced by ONE plain 5 m block (x 9…11, z 27…29): a perch no link
 * reaches (taller than a ledge grab, not climbable) — for the "unreachable player gets shurikens" fixtures.
 */
export function perchLevel(): Level {
  const l = makeTestLevel();
  l.solids = l.solids.filter((s) => !(s.tag === 'crate' && s.box.min.x < 11.6 && s.box.max.x > 8.4 && s.box.min.z < 29.6 && s.box.max.z > 26.4));
  l.solids.push(solid(box3(9, 0, 27, 11, 5, 29)));
  return l;
}

export function flatLevel(solids: Solid[] = [], zones: Zone[] = [], height: (x: number, z: number) => number = () => 0): Level {
  return {
    name: 'enemy spec level',
    bounds: box3(-60, -30, -60, 60, 60, 60),
    terrain: terrainFromFn(-60, -60, 1, 121, 121, height),
    solids,
    zones,
    rivers: [],
    decor: [],
    spawns: { player: { x: 0, y: 0, z: 0 }, playerYaw: 0, enemies: [] },
    forts: [],
    checkpoints: [],
    backdrop: { paper: '#f2eee4', ink: '#151515', wash: '#5d7b9b', accent: '#f08a4b', sunDir: { x: 0, y: 1, z: 0 }, fog: 0, seed: 1 },
  };
}

// ------------------------------------------------------------------------------------------ E-SLEEP activation harness
/**
 * The Sim's activation schedule (core `activation`, OFF by default) applied to the blades of a test world: an actor
 * whose canSleep() is true is updated every step within SLEEP_RANGES.full of the player, every 4th step
 * ((step + id) % 4 === 0) between full and thin with ctx.dt = the time since its last update, not at all beyond thin
 * (dormant), waking within SLEEP_RANGES.wake with one step's dt (no catch-up). canSleep() is evaluated every step
 * before the update; a false answer updates it at once.
 * When core's Sim gains the real option this harness switches to it: `useCoreActivation(sim)` turns it on when the
 * Sim exposes a boolean `activation` field, and the wrappers then stay out of the way (they only record the mode).
 */
export const SLEEP_RANGES = { full: 60, thin: 120, wake: 110, stride: 4 } as const;
export type ActMode = 'full' | 'thin' | 'dormant';
export interface ActState {
  last: number;
  dormant: boolean;
  updates: number;
  /** The mode of each step (index = step number since the harness was installed). */
  modes: ActMode[];
  /** Distance to the player each step. */
  dists: number[];
  /** The dt of each update actually run. */
  dts: number[];
}
export function useCoreActivation(sim: Sim): boolean {
  const s = sim as unknown as { activation?: unknown };
  if (typeof s.activation === 'boolean') {
    s.activation = true;
    return true;
  }
  return false;
}
export function withActivation(w: World): Map<number, ActState> {
  const states = new Map<number, ActState>();
  const core = useCoreActivation(w.sim);
  const start = Math.round(w.sim.time / FIXED_DT);
  for (const n of w.ninjas) {
    const st: ActState = { last: NaN, dormant: false, updates: 0, modes: [], dists: [], dts: [] };
    states.set(n.id, st);
    const orig = n.update.bind(n);
    n.update = (ctx: SimContext) => {
      const step = Math.round(w.sim.time / FIXED_DT);
      const p = ctx.player;
      const d = p ? Math.hypot(n.pos.x - p.pos.x, n.pos.y - p.pos.y, n.pos.z - p.pos.z) : Infinity;
      st.dists[step - start] = d;
      if (core) {
        st.modes[step - start] = 'full';
        st.updates++;
        st.dts.push(ctx.dt);
        orig(ctx);
        return;
      }
      const sleepy = n.canSleep();
      let run: boolean;
      let wake = false;
      if (!sleepy) {
        run = true;
        wake = st.dormant;
        st.dormant = false;
      } else if (st.dormant) {
        run = d <= SLEEP_RANGES.wake;
        if (run) {
          st.dormant = false;
          wake = true;
        }
      } else if (d > SLEEP_RANGES.thin) {
        st.dormant = true;
        run = false;
      } else if (d > SLEEP_RANGES.full) run = (step + n.id) % SLEEP_RANGES.stride === 0;
      else run = true;
      st.modes[step - start] = !sleepy ? 'full' : st.dormant ? 'dormant' : d > SLEEP_RANGES.full ? 'thin' : 'full';
      if (!run) return;
      const dt = wake || Number.isNaN(st.last) ? FIXED_DT : w.sim.time - st.last;
      st.last = w.sim.time;
      st.updates++;
      st.dts.push(dt);
      orig(dt === ctx.dt ? ctx : (Object.create(ctx, { dt: { value: dt } }) as SimContext));
    };
  }
  return states;
}
