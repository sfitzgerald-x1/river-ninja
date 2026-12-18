// STEERING EXPERIMENT: a scripted keyboard bot. It only "holds keys" (WASD, Space, Shift, sprint, Q …) exactly as a
// player would — it never sets the heading or the camera — so the metrics measure the real control scheme.
import type { Action, InputState } from '../core/contract';
import { ACTIONS, FIXED_DT } from '../core/contract';
import { emptyInput } from '../core/input';
import { angleDiff, yawOf, type Vec3 } from '../core/math';

/** Builds per-step InputStates (with press / release edges and hold times) from the set of keys held this step. */
export class KeyBot {
  private prev = new Set<Action>();
  private held: Partial<Record<Action, number>> = {};

  sample(keys: Iterable<Action>, dt: number = FIXED_DT): InputState {
    const s = emptyInput();
    const now = new Set(keys);
    for (const a of ACTIONS) {
      const d = now.has(a);
      s.down[a] = d;
      s.pressed[a] = d && !this.prev.has(a);
      s.released[a] = !d && this.prev.has(a);
      this.held[a] = d ? (this.held[a] ?? 0) + dt : 0;
      s.held[a] = this.held[a]!;
    }
    s.move = { x: (s.down.right ? 1 : 0) - (s.down.left ? 1 : 0), y: (s.down.forward ? 1 : 0) - (s.down.back ? 1 : 0) };
    this.prev = now;
    return s;
  }
}

/** A/D key to steer `heading` toward a world point (deadband in radians). */
export function steerKeys(heading: number, from: Vec3, to: { x: number; z: number }, deadband = 0.06): Action[] {
  const want = yawOf({ x: to.x - from.x, y: 0, z: to.z - from.z });
  const d = angleDiff(heading, want);
  if (d > deadband) return ['left']; // yaw increasing = turning left
  if (d < -deadband) return ['right'];
  return [];
}

/** ORIGINAL camera-relative movement: the 8-way WASD combination that points closest to a world point. */
export function stickKeys(camYaw: number, from: Vec3, to: { x: number; z: number }): Action[] {
  const want = yawOf({ x: to.x - from.x, y: 0, z: to.z - from.z });
  const rel = angleDiff(camYaw, want); // + = to the left of the view
  const a = Math.abs(rel);
  const k: Action[] = [];
  if (a < (67.5 * Math.PI) / 180) k.push('forward');
  if (a > (112.5 * Math.PI) / 180) k.push('back');
  if (a > (22.5 * Math.PI) / 180 && a < (157.5 * Math.PI) / 180) k.push(rel > 0 ? 'left' : 'right');
  return k;
}
