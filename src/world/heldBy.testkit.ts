// TEST HELPER: HELD, the Mechanics Lead's word, sharpened 2026-12-23: "Held is within 0.75 m for 2 s with a direction held and off his feet on
// at least one step: a hang for the whole 2 s, or a shake of at least four changes" (changes between on his feet and off them).
//
// Pure: it knows no Sim and no player, only what it is fed. It cannot tell a shake from jumps the track itself asks for: a caller who presses
// jump again and again on one spot gets a shake.
import { FIXED_DT } from '../core/contract';

/** m: how far he may be from where he was 2 s ago, at every tick since */
export const HELD_WITHIN = 0.75;
/** ticks: 2 s */
export const HELD_TICKS = Math.round(2 / FIXED_DT);
/** changes between on his feet and off them, within those 2 s, that make a shake */
export const SHAKE_CHANGES = 4;

/** One tick of him, after the step. The player's `body` has the first three. */
export interface HeldSample {
  pos: { x: number; y: number; z: number };
  grounded: boolean;
  /** the motor's mode: 'swim' and 'ledgeHang' (hanging from an edge by his hands) are not off his feet */
  mode: string;
  /** the input of this tick holds a direction */
  directionHeld: boolean;
}
export interface Held {
  /** off his feet for the whole of the last 2 s, or on and off them */
  how: 'hang' | 'shake';
  /** where he is now (a copy) */
  at: { x: number; y: number; z: number };
  /** how long he has been held by now: 2 s at the first answer, one more with each tick it goes on */
  ticks: number;
  /** the changes in those ticks */
  changes: number;
}

/** Feed `tick` once per tick. It answers null, or how he is held, on every tick on which the last 2 s fit the rule. One for each try. */
export function heldBy(): { tick(sample: HeldSample): Held | null } {
  /** the last 2 s, oldest first; empty after a tick without a direction */
  let last: { x: number; y: number; z: number; off: boolean }[] = [];
  let ticks = 0;
  let changes = 0;
  return {
    tick({ pos, grounded, mode, directionHeld }) {
      if (!directionHeld) {
        last = [];
        ticks = 0;
        return null;
      }
      const off = !grounded && mode !== 'swim' && mode !== 'ledgeHang';
      const changed = last.length > 0 && last[last.length - 1].off !== off;
      last.push({ x: pos.x, y: pos.y, z: pos.z, off });
      if (last.length > HELD_TICKS) last.shift();

      const first = last[0];
      const near = last.every((q) => Math.hypot(q.x - first.x, q.y - first.y, q.z - first.z) <= HELD_WITHIN);
      const within = last.filter((q, i) => i > 0 && q.off !== last[i - 1].off).length;
      const how = within >= SHAKE_CHANGES ? 'shake' : within === 0 && off ? 'hang' : null;
      if (last.length < HELD_TICKS || !near || !how) {
        ticks = 0;
        return null;
      }
      // (he cannot go from one `how` to the other without a tick between: the changes in the 2 s differ by at most one from tick to tick)
      if (ticks === 0) {
        ticks = HELD_TICKS;
        changes = within;
      } else {
        ticks++;
        if (changed) changes++;
      }
      return { how, at: { x: pos.x, y: pos.y, z: pos.z }, ticks, changes };
    },
  };
}
