// CharacterView.crossingReady (contract): should the trail of the crossing he jumped at flare now? THE TEST is the contract's:
// his current input and camera yaw held, a fresh directional press of the power on the next step or on one of the six after
// it commits at once, its step crosses the curtain and ends clear of it, and his first ground after it is inside `landing`.
// While an attack, a throw or a cast is active it is dark (contract): combat takes no press then, and its recovery is not played.
//
// It is played, not estimated: a hidden copy of his own motor runs ahead with the same physics and the same rules, so there
// is no second set of movement rules here to drift from the real ones. The copy never touches the real motor and emits
// nothing. The power's step still ends short of a body standing in its way; otherwise other bodies do not push the copy.
import type { Action, Crossing, InputState, SimContext } from '../../core/contract';
import { FIXED_DT, moveDirWorld } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import type { MotorDirective } from '../shared/player';
import { BODY_SIZE } from '../../core/contract';
import { ABILITY } from '../shared/tuning';
import { Motor } from './motor';

/** Fixed steps the flare leads the first press that works by (0.1 s: Movement's measured lead). */
export const CROSSING_LEAD_STEPS = Math.round(0.1 / FIXED_DT);
/** His body box ends the power's step at least this far (m, XZ) from the curtain. */
const CURTAIN_CLEAR = 0.3;
/** A forecast flight is given up after this many steps (he lands or meets the water long before). */
const MAX_FLIGHT = 300;
/** Motor steps after which a forecast starts no further trial. Every forecast begins at the immediate press, so what is left
 *  untried is only the latest presses of this step, never the one that matters now. No flight is cut short, and none is called
 *  lost for its height, its fall or its heading (a wall run or a ledge can still win it): the flare may come a step late behind
 *  several long lost falls and is never wrong. */
export const CROSSING_STEP_BUDGET = 400;
const R = BODY_SIZE.player.radius;

const inBox = (b: Box3, p: Vec3): boolean => p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y && p.z >= b.min.z && p.z <= b.max.z;

/** A deep copy of plain data. Solids keep their identity (the motor compares them), as do functions and class instances. */
function copy<T>(v: T): T {
  if (typeof v !== 'object' || v === null) return v;
  if (Array.isArray(v)) return v.map(copy) as T;
  if (v instanceof Map) return new Map(v) as T;
  if (v instanceof Set) return new Set(v) as T;
  if (Object.getPrototypeOf(v) !== Object.prototype || 'box' in v) return v;
  const o: Record<string, unknown> = {};
  for (const k in v) o[k] = copy((v as Record<string, unknown>)[k]);
  return o as T;
}

/** Do two boxes overlap while the first moves in a straight line from `a` to `b` (same size)? Touching faces do not count. */
function sweeps(a: Box3, b: Box3, c: Box3): boolean {
  let lo = 0;
  let hi = 1;
  for (const k of ['x', 'y', 'z'] as const) {
    const d = b.min[k] - a.min[k];
    const near = c.min[k] - a.max[k]; // (overlapping on this axis while near < d·t < far)
    const far = c.max[k] - a.min[k];
    if (Math.abs(d) < 1e-12) {
      if (near >= 0 || far <= 0) return false;
      continue;
    }
    lo = Math.max(lo, Math.min(near / d, far / d));
    hi = Math.min(hi, Math.max(near / d, far / d));
  }
  return lo < hi;
}

const SILENT = { emit: () => {}, on: () => () => {} } as unknown as SimContext['events'];

export class CrossingForecast {
  private scout: Motor | null = null;
  private ghost: Motor | null = null;
  /** The crossing whose `near` he took off from: the one this flight is launched at. Set at the take-off, gone when he stands
   *  again or is put anywhere (a return, a respawn, any other placement). */
  private from: Crossing | null = null;
  private placed = 0;
  private stood = false;
  private readonly feet: Vec3 = { x: 0, y: 0, z: 0 };
  /** CROSSING_STEP_BUDGET (tests lower it). */
  budget = CROSSING_STEP_BUDGET;
  /** The last forecast left its latest presses untried. */
  ranOut = false;
  /** Motor steps the last forecast ran (tests and the cost measurement). */
  steps = 0;

  /** Just before the motor's step: where he stands, should this be the step he takes off on. */
  before(m: Motor): void {
    if (m.placements !== this.placed) this.from = null;
    this.placed = m.placements;
    this.stood = m.grounded;
    this.feet.x = m.pos.x;
    this.feet.y = m.pos.y;
    this.feet.z = m.pos.z;
  }

  /**
   * After the player's step. `pressable(n)`: would combat accept a fresh directional press n steps from now, nothing else
   * pressed? Returns the crossing's id, or undefined (no flare).
   */
  update(ctx: SimContext, m: Motor, d: MotorDirective, pressable: (n: number) => boolean): number | undefined {
    const all = ctx.level.crossings;
    this.steps = 0;
    if (!all || !all.length) return undefined;
    if (m.grounded || m.placements !== this.placed) this.from = null;
    else if (this.stood) this.from = all.find((c) => inBox(c.near, this.feet)) ?? null;
    this.stood = false;
    const c = this.from;
    this.ranOut = false;
    if (!c) return undefined;
    const move = ctx.input.move;
    if (Math.hypot(move.x, move.y) <= ABILITY.phase.stickDeadzone) return undefined; // (no direction: that press is the other power)
    let any = false;
    for (let k = 0; k <= CROSSING_LEAD_STEPS && !any; k++) any = pressable(k);
    if (!any) return undefined;

    // what he holds now, and nothing pressed or let go
    const none = Object.fromEntries(Object.keys(ctx.input.pressed).map((a) => [a, false])) as Record<Action, boolean>;
    const input: InputState = { ...ctx.input, pressed: none, released: none };
    const fctx: SimContext = { ...ctx, input, events: SILENT };
    const hold: MotorDirective = { ...d };
    for (const k of ['snapTo', 'snapYaw', 'setVelXZ', 'setVelY', 'phaseStep', 'dodgeNow', 'vanish', 'noise'] as const) delete hold[k];
    const w = moveDirWorld(input);
    const l = Math.hypot(w.x, w.z) || 1;
    const press: MotorDirective = { ...hold, phaseStep: { x: w.x / l, z: w.z / l } };

    const scout = (this.scout = this.load(this.scout, m));
    for (let k = 0; ; k++) {
      if (pressable(k)) {
        if (this.steps >= this.budget) {
          this.ranOut = true;
          return undefined;
        }
        if (this.carries(fctx, scout, press, hold, c)) return c.id;
      }
      if (k === CROSSING_LEAD_STEPS) return undefined;
      scout.step(fctx, input, hold);
      this.steps++;
      if (scout.grounded || this.lost(ctx, scout)) return undefined; // (landed or returned before any later press)
    }
  }

  /** The press on this step from `at`: applied, clear of the curtain, and down on `landing`. */
  private carries(ctx: SimContext, at: Motor, press: MotorDirective, hold: MotorDirective, c: Crossing): boolean {
    if (at.pos.y < c.lipY) return false;
    const g = (this.ghost = this.load(this.ghost, at));
    const x = g.pos.x;
    const z = g.pos.z;
    const h = g.height;
    const start = c.curtain ? g.bounds() : null;
    g.step(ctx, ctx.input, press);
    this.steps++;
    // (the power's step ends at `end`; the rest of that tick is his ordinary movement and counts for the landing only)
    const end = g.phasedTo;
    if (g.snapResult !== 'applied' || Math.hypot(end.x - x, end.z - z) < ABILITY.phase.minDistance - 1e-6) return false;
    if (c.curtain && start) {
      const b = c.curtain;
      const dx = Math.max(b.min.x - (end.x + R), end.x - R - b.max.x, 0);
      const dz = Math.max(b.min.z - (end.z + R), end.z - R - b.max.z, 0);
      if (Math.hypot(dx, dz) < CURTAIN_CLEAR - 1e-9) return false;
      // (the step itself crosses it: his body goes through this very sheet, from its approach side to its far side)
      if (!sweeps(start, g.bounds(h, end), b)) return false;
      const ux = c.step.to.x - c.rise[0].x;
      const uz = c.step.to.z - c.rise[0].z;
      const px = (b.min.x + b.max.x) / 2;
      const pz = (b.min.z + b.max.z) / 2;
      if ((x - px) * ux + (z - pz) * uz >= 0 || (end.x - px) * ux + (end.z - pz) * uz <= 0) return false;
    }
    for (let i = 0; i < MAX_FLIGHT; i++) {
      if (this.lost(ctx, g)) return false;
      if (g.grounded) return inBox(c.landing, g.pos);
      g.step(ctx, ctx.input, hold);
      this.steps++;
    }
    return false;
  }

  /** Boundary water or a kill volume has him: a return or a death (the Player's own hazard tests). */
  private lost(ctx: SimContext, m: Motor): boolean {
    return ctx.physics.inZone(m.bounds(), 'killVolume') || m.pos.y < ctx.level.bounds.min.y + 2 || ctx.physics.inZone(m.hazardBox(ctx.physics), 'deepWater');
  }

  private load(into: Motor | null, from: Motor): Motor {
    const m = into ?? new Motor(from.id, from.pos, from.yaw);
    const a = m as unknown as Record<string, unknown>;
    const b = from as unknown as Record<string, unknown>;
    for (const k of Object.keys(b)) a[k] = k === 'ctx' || k === 'd' ? b[k] : copy(b[k]);
    m.beforeMove = null; // (the Player's separation keeps state of its own: the copy is not pushed by bodies in its way)
    return m;
  }
}
