// Input helpers for the scripted bots (test-only): camera-relative input with the camera fields the real kit reads.
import type { Action, Actor, InputState } from '../../core/contract';
import { scriptedInput } from '../../core/input';
import { norm3, sub3 } from '../../core/math';
import { chestOf, yawToward } from '../shared/targeting';

/** Input aimed at `target` (camera behind `from`, looking at it), with `down` held and `pressed` this step. */
export function aimedAt(from: Actor, target: { pos: { x: number; y: number; z: number } } & Partial<Actor>, down: Action[] = [], pressed: Action[] = [], yawOffset = 0): InputState {
  const yaw = yawToward(from.pos, target.pos) + yawOffset;
  const i = scriptedInput(down, pressed, [], yaw);
  const c = chestOf(from);
  const fwd = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  i.cameraPos = { x: c.x - fwd.x * 3, y: c.y + 1, z: c.z - fwd.z * 3 };
  const tc = target.bounds ? chestOf(target as Actor) : { x: target.pos.x, y: target.pos.y + 1, z: target.pos.z };
  i.aimDir = norm3(sub3(tc, i.cameraPos));
  return i;
}

/** Input along world yaw `yaw` (camera there), aiming at `look` when given. */
export function alongYaw(from: Actor, yaw: number, look: Actor | null, down: Action[] = ['forward'], pressed: Action[] = []): InputState {
  const i = scriptedInput(down, pressed, [], yaw);
  const c = chestOf(from);
  i.cameraPos = { x: c.x - Math.sin(yaw) * 3, y: c.y + 1, z: c.z - Math.cos(yaw) * 3 };
  i.aimDir = look ? norm3(sub3(chestOf(look), i.cameraPos)) : { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
  return i;
}
