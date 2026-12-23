// THE ORDINARY PLAYER's LEAP over a gap (Movement's measure): one run, a jump at the edge, a second at its top, and with Phase one step
// after it, every press up to 0.15 s off. For the stone bridge's tests and its measurements.
import type { Action } from '../core/contract';
import { FIXED_DT } from '../core/contract';
import type { Rng } from '../core/math';
import type { Sim } from '../core/sim';
import type { Player } from '../mechanics/player';
import { inp } from '../mechanics/player/testkit';

export interface LeapOpts {
  phase: boolean;
  /** he means to stop on it: lets go over it and brakes */
  stop: boolean;
  z: number;
}
/** From where he stands, along x (`dir`), over the edge at `edge` onto the slab that begins at `a`, its top at `y`. `rng` null: every
 *  press right on time. `why`: '' when he stands on it, else what became of him */
export function leap(sim: Sim, p: Player, rng: Rng | null, dir: 1 | -1, edge: number, a: number, y: number, o: LeapOpts): { ok: boolean; why: '' | 'fell' | 'slid off' | 'stuck' } {
  let back = false;
  const off = sim.events.on('playerReturned', () => void (back = true));
  try {
    const err = () => rng?.range(-0.15, 0.15) ?? 0;
    const early = err();
    const aside = rng?.range(-0.05, 0.05) ?? 0;
    const lets = 0.7 + err() * 8;
    const yaw = (dir * Math.PI) / 2;
    const standing = () => p.motor.grounded && Math.abs(p.pos.y - y) < 0.15;
    let jumpAt = -1;
    let second = -1;
    let step = -1;
    let hang = 0;
    let braking = false;
    for (let k = 0; k < 700; k++) {
      if (back) return { ok: false, why: 'fell' };
      const v = p.vel.x * dir;
      const on = p.motor.grounded;
      if (on && jumpAt >= 0 && k > jumpAt + 4 && (p.pos.x - a) * dir > -0.35 && standing()) {
        // (down on it: does it hold him?)
        for (let q = 0; q < 45 && !back; q++) sim.step(inp({ yaw, down: o.stop && p.vel.x * dir > 1.5 ? ['back'] : [], pressed: [] }), FIXED_DT);
        return !back && standing() ? { ok: true, why: '' } : { ok: false, why: 'slid off' };
      }
      const down: Action[] = [];
      const pressed: Action[] = [];
      const out = (p.pos.x - edge) * dir;
      if (o.stop && !on && (p.pos.x - a) * dir > lets) braking = true;
      if (p.motor.mode === 'ledgeHang') {
        if (++hang === 18) pressed.push('jump'), (hang = 0);
      } else if (jumpAt < 0 && ((on && out > -0.8 + early * Math.max(1, v)) || (!on && out > 0))) {
        jumpAt = k;
        pressed.push('jump');
        second = k + Math.round((0.36 + err()) * 60);
        if (o.phase) step = second + Math.round((0.33 + err()) * 60);
      } else if (!on) {
        if (k === second) pressed.push('jump');
        if (k === step && (a - p.pos.x) * dir > 1) pressed.push('ability3');
      }
      if (!braking) down.push('forward', 'sprint');
      else if (v > 1.5) down.push('back');
      if (jumpAt >= 0 && !on) down.push('jump');
      sim.step(inp({ yaw: yaw + Math.atan2((o.z - p.pos.z) * 0.25, 1) * -dir + aside, down, pressed }), FIXED_DT);
    }
    return { ok: false, why: 'stuck' };
  } finally {
    off();
  }
}
