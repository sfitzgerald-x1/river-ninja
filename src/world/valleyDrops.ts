// TEST HELPER (the new valley's ridges): imported by tests only.
import { FIXED_DT, type Level } from '../core/contract';
import { emptyInput } from '../core/input';
import { Sim } from '../core/sim';
import { createPlayer } from '../mechanics/player';

/** the REAL player (base kit) stood at `home`, then dropped at each place: where he still is after 6 s, if he is still up there.
 *  (`home` first: one the cap stones hold between them is returned by the game to where he last stood, as in play — not to
 *  wherever the drop before this one left him) */
export function dropsHeld(level: Level, at: [number, number][], from: number, floor: number, home: [number, number]): string[] {
  const sim = new Sim(level);
  const p = createPlayer({ spawn: { x: 0, y: from, z: 0 }, yaw: 0 });
  sim.add(p);
  const out: string[] = [];
  for (const [x, z] of at) {
    p.respawn({ x: home[0], y: sim.physics.groundHeight(home[0], home[1]).y, z: home[1] }, sim.context(emptyInput(), FIXED_DT));
    for (let t = 0; t < 12; t++) sim.step(emptyInput(), FIXED_DT);
    p.pos.x = x;
    p.pos.y = from;
    p.pos.z = z;
    for (let t = 0; t < 360 && p.pos.y > floor; t++) sim.step(emptyInput(), FIXED_DT);
    if (p.pos.y > floor) out.push(`dropped at (${x.toFixed(2)}, ${z.toFixed(2)}) he is still up at (${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)})`);
  }
  return out;
}
