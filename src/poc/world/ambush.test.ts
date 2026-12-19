// THE AMBUSH IS HIDDEN (cut 1A-2b): from the road's centre line, at the player's eye height, no ambusher is visible
// until the player is inside his group's trigger — rays to his chest and head are blocked by terrain / solids or by the
// drawn decor (the shrub screen in front of him; bamboo stems are see-through below their crowns). Seeds 1, 2, 3, 7, 42
// (the shrine clearings cut canes beside the road: the lead asked for this re-run on five seeds).
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { buildAscent } from '../../world/ascent/build';
import { ASCENT } from '../../world/ascent/layout';
import { decorBlocking } from './sight';

const EYE = 1.6;
/** The game camera over the road: core's rig sits 3.1 m over the feet (6.3 m behind the player — tested here from the
 *  road point itself, the nearer and harder case). */
const CAM = 4.7;

describe('the road ambushes (concealment)', () => {
  for (const seed of [1, 2, 3, 7, 42]) {
    it(`seed ${seed}: no ambusher is visible from the road's centre line (the player's eye, the game camera's height) until the player is inside the trigger`, { timeout: 120_000 }, () => {
      const level = buildAscent(seed);
      const phys = new PhysicsWorld(level);
      const road = [...ASCENT.paths.find((p) => p.id === 'grove')!.points, ...ASCENT.paths.find((p) => p.id === 'toll-road')!.points];
      // the road sampled every metre
      const pts: { x: number; z: number }[] = [];
      for (let k = 1; k < road.length; k++) {
        const [ax, , az] = road[k - 1];
        const [bx, , bz] = road[k];
        const L = Math.hypot(bx - ax, bz - az);
        for (let t = 0; t < L; t += 1) pts.push({ x: ax + ((bx - ax) * t) / L, z: az + ((bz - az) * t) / L });
      }
      const ambushers = level.spawns.enemies.filter((e) => e.ambush);
      expect(ambushers.length).toBeGreaterThanOrEqual(5);
      const seen: string[] = [];
      let rays = 0;
      for (const e of ambushers) {
        const trig = e.ambush!;
        for (const p of pts) {
          const d = Math.hypot(p.x - e.pos.x, p.z - e.pos.z);
          if (d > 40 || Math.hypot(p.x - trig.at.x, p.z - trig.at.z) <= trig.radius) continue;
          for (const h of [EYE, CAM])
          for (const dy of [1.2, 1.7]) {
            const eye = { x: p.x, y: phys.groundHeight(p.x, p.z).y + h, z: p.z };
            const t = { x: e.pos.x, y: e.pos.y + dy, z: e.pos.z };
            rays++;
            if (!phys.lineOfSight(eye, t)) continue;
            if (decorBlocking(level, eye, t, 0, () => false)) continue;
            if (seen.length < 8) seen.push(`enemy ${e.id} (${dy === 1.2 ? 'chest' : 'head'}) from the road at (${p.x.toFixed(1)}, ${p.z.toFixed(1)}), ${d.toFixed(1)} m`);
            else seen.push('…');
          }
        }
      }
      if (seed === 1) console.log(`ambush concealment (seed 1): ${ambushers.length} ambushers, ${rays} rays from the road outside the triggers, ${seen.length} clear`);
      expect(seen, seen.join('\n')).toEqual([]);
    });
  }
});
