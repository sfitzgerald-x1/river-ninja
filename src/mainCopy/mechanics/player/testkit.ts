// Test helpers for the player module (not used by game code).
import type { Action, GameEvents, InputState, Level, Solid } from '../../core/contract';
import { BODY_SIZE, FIXED_DT, GRAVITY, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { emptyInput, scriptedInput } from '../../core/input';
import { forwardFromYaw, type Vec3 } from '../../core/math';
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

export function rig(spawn: Vec3, opts: { yaw?: number; combat?: PlayerCombatModule; settle?: number; level?: (l: Level) => void; maxHp?: number } = {}): Rig {
  const level = makeTestLevel();
  opts.level?.(level);
  const sim = new Sim(level);
  const log: EventLog = [];
  sim.events.onAny((t, p) => log.push([t, p]));
  const p = createPlayer({ spawn, yaw: opts.yaw ?? 0, combat: opts.combat, ...(opts.maxHp !== undefined ? { maxHp: opts.maxHp } : {}) });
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

/**
 * Standing ON a solid whose top is `top` (± 0.05): grounded, supported by that very solid (groundSolid), the body
 * centre over its box, the feet at its top — a height-only check can be satisfied anywhere on the map.
 */
export function onTop(r: Rig, top: number, pred: (s: Solid) => boolean = () => true): boolean {
  const s = r.p.body.groundSolid;
  if (!r.p.motor.grounded || !s || !pred(s)) return false;
  const b = s.box;
  return Math.abs(b.max.y - top) < 0.05 && Math.abs(r.p.pos.y - top) < 0.06 && r.p.pos.x >= b.min.x && r.p.pos.x <= b.max.x && r.p.pos.z >= b.min.z && r.p.pos.z <= b.max.z;
}

/** until() that fails loudly on timeout, naming the goal, the position and the mode. Inputs stop on success. */
export function reach(r: Rig, cond: () => boolean, s: InputSpec | ((i: number) => InputSpec), n: number, what: string): number {
  const k = r.until(cond, s, n);
  if (k < 0) throw new Error(`${what}: not reached in ${n} steps — at ${JSON.stringify(r.p.pos)} (${r.p.motor.mode})`);
  return k;
}

/**
 * CORE-ONLY probe (no motor): does core's physics stop a plain grounded body WALKING (1.4 m/s — main's core lets a
 * slow body step up any slope; a fast one is already stopped at the toe) toward `yaw` from `start` from climbing more
 * than 1 m? Gates the tests that depend on core's slope fix (d591e43): the motor's own steep-terrain rules (no standing
 * on unwalkable terrain, v2.2 S1) must not open that gate by themselves.
 */
export function coreBlocksClimb(level: (l: Level) => void, start: Vec3, yaw: number, steps = 420, speed = 1.4): boolean {
  const l = makeTestLevel();
  level(l);
  const ph = new Sim(l).physics;
  const f = forwardFromYaw(yaw);
  const body = { pos: { ...start }, vel: { x: 0, y: 0, z: 0 }, radius: BODY_SIZE.player.radius, height: BODY_SIZE.player.height };
  let grounded = true;
  let peak = start.y;
  for (let i = 0; i < steps; i++) {
    body.vel.x = f.x * speed;
    body.vel.z = f.z * speed;
    body.vel.y -= GRAVITY * FIXED_DT;
    const c = ph.moveAndCollide(body, FIXED_DT, { wasGrounded: grounded, stepHeight: 0.4, snapDown: 0.3 });
    grounded = c.grounded;
    if (grounded && body.vel.y < 0) body.vel.y = 0;
    peak = Math.max(peak, body.pos.y);
  }
  return peak - start.y < 1;
}

/**
 * Is the player standing over terrain really too steep to stand on — by the motor's rule for a GROUNDED body: the centre
 * normal AND the normal a body radius uphill are both below the walk limit minus the grounded hysteresis (0.01 in
 * normal y), unless that uphill sample is a lip within 0.1 m of the five-point footprint support (the motor counts a
 * rounded lip the footprint stands on as ground)?
 */
export function onSteepTerrain(r: Rig): boolean {
  const t = r.sim.physics.terrain;
  const { x, z } = r.p.pos;
  const ny = Math.cos((MAX_WALK_SLOPE_DEG * Math.PI) / 180) - 0.01;
  const n = t.normal(x, z);
  if (n.y >= ny) return false;
  const h = Math.hypot(n.x, n.z);
  if (h < 1e-9) return true;
  const R = BODY_SIZE.player.radius;
  const ux = x - (n.x / h) * R;
  const uz = z - (n.z / h) * R;
  if (t.normal(ux, uz).y < ny) return true;
  const k = R * 0.9;
  const support = Math.max(t.height(x, z), t.height(x - k, z - k), t.height(x - k, z + k), t.height(x + k, z - k), t.height(x + k, z + k));
  return Math.abs(t.height(ux, uz) - support) > 0.1;
}
