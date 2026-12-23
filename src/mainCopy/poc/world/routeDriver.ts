// Scripted "player" for level tests and the POC autopilot: steers the REAL player (createPlayer) along a declared
// route, pressing jump / sneak / sprint where the leg's declared move needs it: a 'climb' leg JUMPS at the face and holds
// toward it (climbs start from the air), a 'jumpUp' jumps at the ledge, a 'gap' sprints and jumps at the edge (and jumps
// onto a climbable lip it meets). Rule (the user's): anything climbable the route goes UP is entered by a jump. Pure.
import type { Actor, GameEvents, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { emptyInput } from '../../core/input';
import { yawOf, type Vec3 } from '../../core/math';
import type { Sim } from '../../core/sim';
import type { Player } from '../../mechanics/player';
import type { RoutePoint } from '../../world';

export interface DriveResult {
  /** Legs completed (index of the first unfinished leg = legs + 1). */
  legs: number;
  ok: boolean;
  /** Why it stopped early (leg, position, mode). */
  failure: string | null;
  steps: number;
  checkpoints: number[];
  /** Resume shrines reached (feet within 4 m horizontally of a `Checkpoint.shrine`, as the game shell marks them; shrines
   *  emit no `checkpoint` event — movement's P-SHRINE), once each, in the order reached. */
  shrines: number[];
  damage: number;
  hp: number;
  /** Most of the leg failures in practice: the motor mode history around the stop. */
  lastModes: string[];
}

export interface DriveOptions {
  /** Seconds allowed per leg (default 25). */
  legTimeout?: number;
  /** Arrival radius on x/z (default 1.2 m). */
  arrive?: number;
  /** Hold sneak (silent approach) on walking legs from this leg index on (true = from the first leg). */
  sneak?: boolean | number;
  /** Called every step (extra assertions: engagement, hazards…). Return a string to abort with that failure. */
  onStep?: (sim: Sim, player: Player, leg: number) => string | null | void;
}

/** Drive `player` (already in `sim`) along `route` starting from route[0]. */
export function driveRoute(sim: Sim, player: Player, route: RoutePoint[], opts: DriveOptions = {}): DriveResult {
  const arrive = opts.arrive ?? 1.2;
  const legSteps = Math.round((opts.legTimeout ?? 25) / FIXED_DT);
  const checkpoints: number[] = [];
  let damage = 0;
  const offCp = sim.events.on('checkpoint', (e: GameEvents['checkpoint']) => checkpoints.push(e.id));
  const shrines: number[] = [];
  const shrineList = sim.level.checkpoints.filter((c) => c.shrine);
  const offDmg = sim.events.on('playerDamaged', (e: GameEvents['playerDamaged']) => (damage += e.amount));
  const modes: string[] = [];
  let steps = 0;
  let failure: string | null = null;
  let i = 1;
  let jumpCool = 0;
  let sneakCool = 0;
  let holdJump = false;
  const physics = sim.physics;
  const ahead = (p: Vec3, yaw: number, d: number) => ({ x: p.x + Math.sin(yaw) * d, y: p.y, z: p.z + Math.cos(yaw) * d });
  for (; i < route.length && !failure; i++) {
    const t = route[i];
    const move = t.move ?? 'walk';
    const next = route[i + 1];
    let n = 0;
    for (; n < legSteps; n++) {
      const m = player.motor;
      const p = m.pos;
      const dx = t.x - p.x;
      const dz = t.z - p.z;
      // a hop lands on a small top: arrive within 0.6 m of its centre
      if (Math.hypot(dx, dz) < (move === 'hop' ? 0.6 : arrive) && (m.mode === 'ground' || m.mode === 'slide' || m.mode === 'swim')) break;
      const yaw = yawOf({ x: dx, y: 0, z: dz });
      const down: (keyof InputState['down'])[] = ['forward'];
      const pressed: (keyof InputState['down'])[] = [];
      const sprint = move === 'gap' || (next?.move === 'gap' && Math.hypot(dx, dz) < 12);
      if (sprint) down.push('sprint');
      if ((opts.sneak === true || (typeof opts.sneak === 'number' && i >= opts.sneak)) && move !== 'gap' && move !== 'climb' && move !== 'jumpUp' && move !== 'vault') down.push('sneak');
      jumpCool -= FIXED_DT;
      sneakCool -= FIXED_DT;
      // a gap jump holds Space through the airborne phase (a tap is cut short by the variable jump height)
      if (holdJump && m.grounded && jumpCool < 0.5) holdJump = false;
      if (holdJump) down.push('jump');
      if (m.grounded && jumpCool <= 0) {
        if (move === 'climb') {
          // climbs start from the AIR: a face within 1 m ahead → jump; holding forward then grabs it on contact
          const from = { x: p.x, y: p.y + 1, z: p.z };
          const hit = physics.raycast(from, ahead(from, yaw, 1.0 + 0.35));
          if (hit && hit.solid) {
            pressed.push('jump');
            jumpCool = 0.8;
          }
        } else if (move === 'jumpUp') {
          // a ledge right ahead (knee height) → jump; holding forward grabs and mantles it
          const from = { x: p.x, y: p.y + 0.5, z: p.z };
          const hit = physics.raycast(from, ahead(from, yaw, 1.3));
          if (hit && hit.solid) {
            pressed.push('jump');
            jumpCool = 0.6;
          }
        } else if (move === 'hop') {
          // one jump onto the next top (a stepping stone): at a walk, from ≤ 3.3 m out
          const d = Math.hypot(dx, dz);
          if (d <= 3.3 && d > 0.8) {
            pressed.push('jump');
            jumpCool = 0.7;
            holdJump = true;
          }
        } else if (move === 'gap') {
          // the ground drops away just ahead at sprint speed → sprint jump; a CLIMBABLE lip right ahead (a jump that fell
          // short, or the far side of the pit) → jump onto it: climbs only start from the air
          const a = ahead(p, yaw, 0.9);
          const g = physics.groundHeight(a.x, a.z, p.y + 0.5).y;
          const from = { ...p, y: p.y + 1 };
          const lip = physics.raycast(from, ahead(from, yaw, 1.35));
          if ((g < p.y - 1 && Math.hypot(m.vel.x, m.vel.z) > 10) || lip?.solid?.climbable) {
            pressed.push('jump');
            jumpCool = 0.6;
            holdJump = true;
          }
        }
      }
      if (move === 'slide' && m.mode === 'ground' && sneakCool <= 0) {
        // a low beam ahead at chest height → slide under it
        const from = { x: p.x, y: p.y + 1.4, z: p.z };
        const hit = physics.raycast(from, ahead(from, yaw, 2.2));
        if (hit && hit.solid) {
          pressed.push('sneak');
          sneakCool = 1;
        }
      }
      const input = emptyInput();
      for (const a of down) input.down[a] = true;
      for (const a of pressed) {
        input.pressed[a] = true;
        input.down[a] = true;
      }
      input.held.sprint = sprint ? 1 : 0;
      // hops are taken at a walk (a run jump would overshoot a 1.3 m stone)
      input.move = { x: 0, y: move === 'hop' || (next?.move === 'hop' && Math.hypot(dx, dz) < 3) ? 0.5 : 1 };
      input.cameraYaw = yaw;
      input.aimDir = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
      sim.step(input, FIXED_DT);
      steps++;
      for (const c of shrineList) if (!shrines.includes(c.id) && Math.hypot(player.pos.x - c.pos.x, player.pos.z - c.pos.z) <= 4) shrines.push(c.id);
      if (modes[modes.length - 1] !== m.mode) {
        modes.push(m.mode);
        if (modes.length > 12) modes.shift();
      }
      const extra = opts.onStep?.(sim, player, i);
      if (extra) {
        failure = `leg ${i} [${move}${t.note ? `: ${t.note}` : ''}]: ${extra}`;
        break;
      }
    }
    if (!failure && n >= legSteps) {
      const p = player.motor.pos;
      failure = `leg ${i} [${move}${t.note ? `: ${t.note}` : ''}] timed out at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}) in mode ${player.motor.mode}, target (${t.x}, ${t.z})`;
    }
  }
  offCp?.();
  offDmg?.();
  const done = failure ? i - 1 : route.length - 1;
  return { legs: done, ok: !failure, failure, steps, checkpoints, shrines, damage, hp: (player as Actor).hp(), lastModes: modes };
}
