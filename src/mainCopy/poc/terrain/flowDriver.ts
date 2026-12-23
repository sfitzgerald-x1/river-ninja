// Scripted player for the terrain flow lines and escape tests: steers the REAL player (createPlayer) along a line of
// points, holding SPRINT the whole way (the lines are meant to be run flat out), pressing jump where the leg's move needs
// it — 'jumpUp': a ledge / rock face right ahead → jump and hold toward it (grab + mantle), a terrain step → jump and
// double-jump at the apex; 'climb': a face within 1 m →
// jump (climbs start from the air) and hold; 'gap': the ground drops away ahead → jump, holding Space through the air.
// 'vault' and 'walk' legs just run (the motor vaults obstacles ≤ 1.25 m at speed). Pure (no DOM).
import { FIXED_DT, type InputState } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { yawOf, type Vec3 } from '../../core/math';
import type { Sim } from '../../core/sim';
import type { Player } from '../../mechanics/player';
import type { FlowPoint } from '../../world/landforms';

export interface FlowResult {
  ok: boolean;
  legs: number;
  failure: string | null;
  /** Sim seconds from the first point to the last. */
  seconds: number;
  /** Motor modes seen (deduplicated, in order). */
  modes: string[];
  /** Highest horizontal speed (m/s). */
  topSpeed: number;
}

export function driveFlow(sim: Sim, player: Player, line: FlowPoint[], opts: { sprint?: boolean; legTimeout?: number; arrive?: number } = {}): FlowResult {
  const sprint = opts.sprint ?? true;
  const arrive = opts.arrive ?? 1.2;
  const legSteps = Math.round((opts.legTimeout ?? 12) / FIXED_DT);
  const physics = sim.physics;
  const ahead = (p: Vec3, yaw: number, d: number) => ({ x: p.x + Math.sin(yaw) * d, y: p.y, z: p.z + Math.cos(yaw) * d });
  const modes: string[] = [];
  let steps = 0;
  let topSpeed = 0;
  let jumpCool = 0;
  let holdJump = false;
  let doubleArmed = false;
  let failure: string | null = null;
  let i = 1;
  for (; i < line.length && !failure; i++) {
    const t = line[i];
    const move = t.move ?? 'walk';
    let n = 0;
    for (; n < legSteps; n++) {
      const m = player.motor;
      const p = m.pos;
      const dx = t.x - p.x;
      const dz = t.z - p.z;
      if (Math.hypot(dx, dz) < arrive && (m.mode === 'ground' || m.mode === 'slide' || m.mode === 'swim')) break;
      const yaw = yawOf({ x: dx, y: 0, z: dz });
      const down: (keyof InputState['down'])[] = ['forward'];
      const pressed: (keyof InputState['down'])[] = [];
      if (sprint) down.push('sprint');
      jumpCool -= FIXED_DT;
      if (holdJump && m.grounded && jumpCool < 0.5) holdJump = false;
      if (holdJump) down.push('jump');
      if (doubleArmed && !m.grounded && m.vel.y <= 0.5) {
        const a = ahead(p, yaw, 1.2);
        if (physics.groundHeight(a.x, a.z, p.y + 4).y > p.y + 0.2) {
          pressed.push('jump');
          down.push('jump');
        }
        doubleArmed = false;
      }
      if (m.grounded && jumpCool < 0.3) doubleArmed = false;
      if (m.grounded && jumpCool <= 0) {
        if (move === 'climb') {
          const from = { x: p.x, y: p.y + 1, z: p.z };
          const hit = physics.raycast(from, ahead(from, yaw, 1.35));
          if (hit && hit.solid) {
            pressed.push('jump');
            jumpCool = 0.8;
          }
        } else if (move === 'jumpUp') {
          // a face right ahead at knee height (further out at sprint speed: the take-off needs room)
          const v = Math.hypot(m.vel.x, m.vel.z);
          const from = { x: p.x, y: p.y + 0.5, z: p.z };
          const hit = physics.raycast(from, ahead(from, yaw, 1.3 + Math.max(0, v - 8.5) * 0.12));
          if (hit) {
            // a rock face (grab it) or a terrain step (jump, then double-jump at the apex if it is higher than a jump)
            pressed.push('jump');
            jumpCool = 0.6;
            holdJump = true;
            doubleArmed = !hit.solid;
          }
        } else if (move === 'gap') {
          const a = ahead(p, yaw, 0.9);
          const g = physics.groundHeight(a.x, a.z, p.y + 0.5).y;
          const w = physics.waterAt(a.x, a.z);
          if (g < p.y - 0.25 || (w && w.surfaceY > g)) {
            pressed.push('jump');
            jumpCool = 0.45;
            holdJump = true;
          }
        }
      }
      const input = emptyInput();
      for (const a of down) input.down[a] = true;
      for (const a of pressed) {
        input.pressed[a] = true;
        input.down[a] = true;
      }
      input.held.sprint = sprint ? 1 : 0;
      input.move = { x: 0, y: 1 };
      input.cameraYaw = yaw;
      input.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
      sim.step(input, FIXED_DT);
      steps++;
      topSpeed = Math.max(topSpeed, Math.hypot(m.vel.x, m.vel.z));
      if (modes[modes.length - 1] !== m.mode) modes.push(m.mode);
    }
    if (n >= legSteps) {
      const p = player.motor.pos;
      failure = `leg ${i} [${move}${t.note ? `: ${t.note}` : ''}] timed out at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}) in mode ${player.motor.mode}, target (${t.x.toFixed(1)}, ${t.z.toFixed(1)})`;
    }
  }
  return { ok: !failure, legs: failure ? i - 2 : line.length - 1, failure, seconds: steps * FIXED_DT, modes, topSpeed };
}
