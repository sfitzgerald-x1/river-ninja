// Test helpers for the player module (not used by game code).
import type { Action, GameEvents, InputState, Level } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import type { Vec3 } from '../../core/math';
import { Sim } from '../../core/sim';
import { makeTestLevel } from '../../core/testLevel';
import type { PlayerCombatModule } from '../shared/player';
import { createPlayer } from './index';
import type { Player } from './player';

export interface InputSpec {
  down?: Action[];
  pressed?: Action[];
  released?: Action[];
  /** Camera yaw (move input is camera-relative). */
  yaw?: number;
  /** Override held seconds (e.g. { dodge: 0.3 } for a held Shift). */
  held?: Partial<Record<Action, number>>;
  /** Raw stick override (x = right, y = forward). */
  move?: { x: number; y: number };
}

export function inp(s: InputSpec = {}): InputState {
  const i = scriptedInput(s.down ?? [], s.pressed ?? [], s.released ?? [], s.yaw ?? 0);
  if (s.held) for (const [a, v] of Object.entries(s.held)) i.held[a as Action] = v as number;
  if (s.move) i.move = { ...s.move };
  return i;
}

export type EventLog = [keyof GameEvents, GameEvents[keyof GameEvents]][];

export interface Rig {
  sim: Sim;
  p: Player;
  log: EventLog;
  /** Step once with this input. */
  step(s?: InputSpec | InputState): void;
  /** Step n times with the same input. */
  run(n: number, s?: InputSpec): void;
  /** Step until `cond` (max n steps). Returns the number of steps taken, or -1 on timeout. */
  until(cond: () => boolean, s: InputSpec | ((i: number) => InputSpec), n?: number): number;
  events<K extends keyof GameEvents>(k: K): GameEvents[K][];
}

export function rig(spawn: Vec3, opts: { yaw?: number; combat?: PlayerCombatModule; settle?: number; level?: (l: Level) => void } = {}): Rig {
  const level = makeTestLevel();
  opts.level?.(level);
  const sim = new Sim(level);
  const log: EventLog = [];
  sim.events.onAny((t, p) => log.push([t, p]));
  const p = createPlayer({ spawn, yaw: opts.yaw ?? 0, combat: opts.combat });
  sim.add(p);
  const step = (s: InputSpec | InputState = {}) => {
    const i = 'cameraYaw' in s ? (s as InputState) : inp(s as InputSpec);
    sim.step(i, FIXED_DT);
  };
  const r: Rig = {
    sim,
    p,
    log,
    step,
    run(n, s = {}) {
      for (let k = 0; k < n; k++) step(s);
    },
    until(cond, s, n = 600) {
      for (let k = 0; k < n; k++) {
        if (cond()) return k;
        step(typeof s === 'function' ? s(k) : s);
      }
      return cond() ? n : -1;
    },
    events(k) {
      return log.filter((e) => e[0] === k).map((e) => e[1]) as never;
    },
  };
  for (let k = 0; k < (opts.settle ?? 30); k++) sim.step(emptyInput(), FIXED_DT);
  log.length = 0;
  return r;
}

/**
 * Hold `spec`, pressing Space on step 0 and holding it through the rise (no jump cut): climbs attach only from the air,
 * so tests JUMP onto faces (user rule).
 */
export const jumpOnto =
  (spec: InputSpec = { down: ['forward'] }) =>
  (i: number): InputSpec => {
    if (i >= 30) return spec;
    const down = [...(spec.down ?? []), 'jump' as const];
    return i === 0 ? { ...spec, down, pressed: [...(spec.pressed ?? []), 'jump'] } : { ...spec, down };
  };
