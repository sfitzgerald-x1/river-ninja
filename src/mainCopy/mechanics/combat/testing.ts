// Test helpers for combat (not used by game code): an arena on the test range with any PlayerActor implementation
// (StubPlayer or the real createPlayer — the caller injects the factory, so combat code never imports player/**),
// training dummies, an event log and a recorder of every MotorDirective combat returns.
import type { Action, GameEvents, InputState, Level, Solid } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import type { MotorDirective, PlayerActor, PlayerCombatModule, PlayerOptions } from '../shared/player';
import { TrainingDummy, type DummyOptions } from '../shared/testing/stubs';
import { afterEach, beforeEach } from 'vitest';
import { DEPTH, type DepthConfig } from './depth';
import { createCombatKit } from './kit';

export const AT = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });
/** Index (0 = the press step) of the first step at or after `t` seconds into an action. */
export const stepAt = (t: number): number => Math.ceil(t / FIXED_DT - 1e-6);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Ev = [keyof GameEvents, any];
export const dummy = (id: number, pos: Vec3, o: Partial<DummyOptions> = {}): DummyOptions => ({ id, pos, hp: 100, ...o });
export const wall = (id: number, minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): Solid => ({
  id,
  box: { min: { x: minX, y: minY, z: minZ }, max: { x: maxX, y: maxY, z: maxZ } },
  material: 'stone',
});

export type PlayerMaker<P extends PlayerActor> = (o: PlayerOptions) => P;

/** Arena: the player (added first) + dummies on the test range; `level` may add solids before physics is built. */
export function makeArena<P extends PlayerActor>(make: PlayerMaker<P>, spawn: Vec3 = AT(-20, 0), yaw = 0, dummies: DummyOptions[] = [], level?: (l: Level) => void) {
  const lv = makeTestLevel();
  level?.(lv);
  const sim = new Sim(lv);
  const log: Ev[] = [];
  sim.events.onAny((t, p) => log.push([t, p]));
  const kit = createCombatKit();
  const directives: MotorDirective[] = [];
  const spy: PlayerCombatModule = {
    update: (c, s, m) => {
      const d = kit.combat.update(c, s, m);
      directives.push(d);
      return d;
    },
    interrupt: (r) => kit.combat.interrupt(r),
    hud: () => kit.combat.hud(),
    // (the shared optional hooks pass straight through: a Player that calls them must reach the real module)
    afterMotor: (c, s, m) => kit.combat.afterMotor(c, s, m),
    tickClocks: (c) => kit.combat.tickClocks(c),
  };
  const p = make({ spawn, yaw, combat: spy });
  sim.add(p);
  const ds = dummies.map((o) => {
    const d = new TrainingDummy(o);
    sim.add(d);
    return d;
  });
  let cameraYaw = yaw;
  const step = (i: InputState = emptyInput(), n = 1, dt = FIXED_DT) => {
    for (let k = 0; k < n; k++) {
      i.cameraYaw = cameraYaw;
      sim.step(i, dt);
    }
  };
  const input = (down: Action[] = [], pressed: Action[] = [], released: Action[] = []) => scriptedInput(down, pressed, released, cameraYaw);
  /** Press then release on the next step (a tap). */
  const tap = (a: Action, down: Action[] = []) => {
    step(input(down, [a]));
    step(input(down, [], [a]));
  };
  const events = (t: keyof GameEvents) => log.filter((e) => e[0] === t).map((e) => e[1]);
  const settle = (n = 20) => step(emptyInput(), n);
  return {
    sim,
    log,
    kit,
    p,
    /** The player's MotorView (mode, grounded, sneaking, modeTime …). */
    m: p.motor,
    ds,
    step,
    input,
    tap,
    events,
    settle,
    directives,
    setCamera: (y: number) => (cameraYaw = y),
    clear: () => {
      log.length = 0;
      directives.length = 0;
    },
  };
}

/**
 * Run the enclosing describe's tests with these DEPTH switches (restored after each test). Used where a test pins a
 * mechanic the depth rules deliberately leave alone (e.g. cancel / buffer ordering on a plain swipe); the depth rules
 * themselves are pinned in depth.test.ts.
 */
export function useDepth(cfg: Partial<DepthConfig>): void {
  const saved = { ...DEPTH };
  beforeEach(() => {
    Object.assign(DEPTH, saved, cfg);
  });
  afterEach(() => {
    Object.assign(DEPTH, saved);
  });
}
