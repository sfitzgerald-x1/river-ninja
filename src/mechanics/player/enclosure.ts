// THE NET's ENCLOSURE PROBE, as a standalone predicate (the Lead, ad15ff7d): the unstuck net (rn/movement-unstuck,
// Player.openHeadings) returns a body confined off the ground, or boxed in on it, only where he CANNOT WALK AWAY; this is
// that test, exactly as the net runs it, for other measures to import (the world coder's journeyGaps "held" count) rather
// than copy. Mechanics only: no three, render or ui.
//
// OPEN heading: from `start`, a walk of UNSTUCK_WALK (1.2 m) at 3 m/s with physics' moveAndCollide (step-up, snap-down, the
// slope limit, body clearance; the wish slid along every wall it meets, as the motor slides him), then 0.5 s with no
// input, leaves him at least UNSTUCK_WALK_OPEN (1.0 m, plan) from the start, not fallen more than 2 m, not in deep water
// or a kill volume — whatever he stands or rests on (a slope band he does not slide back from counts; sliding back inside
// 1.0 m is closed). ENCLOSED = fewer than UNSTUCK_OPEN_MAX (5) of the 8 headings open. Readings (enclosure.test.ts): a
// plain wall 7, a 90° box corner 5, a terrain notch 5–6, a closed one-body pocket 0.
import { BODY_SIZE } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { MOVE } from '../shared/tuning';

export const UNSTUCK_WALK = 1.2;
export const UNSTUCK_WALK_OPEN = 1.0;
export const UNSTUCK_OPEN_MAX = 5;

/** Of 8 headings (0°, 45°, … from +z), how many short walks from `start` (the feet) leave him ≥ 1.0 m away. `anywhere`: a
 *  deep fall, deep water and a kill volume count as away too (is he HELD here, not: is it wise to leave). */
export function openHeadings(physics: PhysicsWorld, start: Vec3, anywhere = false): number {
  const r = BODY_SIZE.player.radius, h = BODY_SIZE.player.height, dt = 1 / 60, speed = 3;
  let open = 0;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
    const b = { pos: { ...start, y: start.y + 0.001 }, vel: { x: 0, y: 0, z: 0 }, radius: r, height: h };
    let grounded = true;
    let wx = dx * speed, wz = dz * speed;
    const step = (vx: number, vz: number) => {
      b.vel.x = vx; b.vel.z = vz; b.vel.y = grounded ? -1 : b.vel.y - MOVE.gravity * dt;
      const c = physics.moveAndCollide(b, dt, { wasGrounded: grounded });
      grounded = c.grounded;
      return c.walls;
    };
    for (let k = 0; k < Math.ceil(UNSTUCK_WALK / speed / dt) + 30; k++) {
      for (const w of step(wx, wz)) { const into = wx * w.normal.x + wz * w.normal.z; if (into < 0) { wx -= into * w.normal.x; wz -= into * w.normal.z; } }
      if (Math.hypot(b.pos.x - start.x, b.pos.z - start.z) >= UNSTUCK_WALK - 1e-9) break;
    }
    for (let k = 0; k < 30; k++) step(0, 0); // 0.5 s with no input: does he stay away?
    const d = Math.hypot(b.pos.x - start.x, b.pos.z - start.z);
    const bb = { min: { x: b.pos.x - r, y: b.pos.y, z: b.pos.z - r }, max: { x: b.pos.x + r, y: b.pos.y + h, z: b.pos.z + r } };
    if (d >= UNSTUCK_WALK_OPEN - 1e-9 && (anywhere || (b.pos.y >= start.y - 2 && !physics.inZone(bb, 'deepWater') && !physics.inZone(bb, 'killVolume')))) open++;
  }
  return open;
}

/** The net's enclosure predicate: fewer than UNSTUCK_OPEN_MAX of the 8 headings open — he cannot walk away. */
export function enclosed(physics: PhysicsWorld, start: Vec3): boolean {
  return openHeadings(physics, start) < UNSTUCK_OPEN_MAX;
}
