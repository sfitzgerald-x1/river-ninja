// THE PATHS LIE ON THE FLOOR: every point of the palace's paths, and of the road where it runs through the palace, is a place the player
// stands: his body is free there, and set down it stays where it is, to 5 cm. (Taken from the terrain, the points on S4's stair lay up to
// 7 m under it, inside the stone: a runner set down on one could not move.)
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../../core/math';
import { PhysicsWorld } from '../../../core/physics';
import { buildJourney, JOURNEY_PARTS } from '../../ascent/journey';
import { asBuilt } from './lift.testkit';
import { TEMPLE_COURT_ON } from './templeCourt';

/** main's own points, not the palace's: the gorge stair's foot, half on its first step, and the two lips of the gorge's jump */
const OLD_ROAD = ['55,844', '55,870', '55,918'];
// (the west path and the moat's island went with the old garden, 26 Dec: with the Garden of the Four Seasons built they must have no point left)
const GONE = ['palace-west', 'palace-island-loop'], PATHS = TEMPLE_COURT_ON.on ? ['temple-forecourt'] : [...GONE, 'temple-forecourt'], R = 0.35, H = 1.7, OFF = 0.05;

describe('the palace’s paths and its road lie on the floor', () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}`, { timeout: 600_000 }, () => {
      const L = asBuilt(() => buildJourney(seed)), ph = new PhysicsWorld(L), bad: string[] = [], at = (p: Vec3) => `(${p.x.toFixed(1)}, ${p.y.toFixed(2)}, ${p.z.toFixed(1)})`;
      const lines: [string, Vec3[]][] = PATHS.map((id) => [id, L.paths!.filter((p) => p.id === id).flatMap((p) => p.points)]);
      const roads = JOURNEY_PARTS.get(L)!.legs.map((l) => (l.checks as { road?: Vec3[] }).road ?? []).filter((r) => r.some((q) => q.x === -34 && q.z === 818));
      expect(roads.length, 'the road through the drill yard').toBe(1);
      lines.push(['the road', roads[0].filter((q) => q.z >= 788 && q.z <= (TEMPLE_COURT_ON.on ? 832 : 934))]); // (the old road ends at the garden's south wall: past it the way is the garden's own, walked by the real player from the sanmon to the Shogun)
      if (TEMPLE_COURT_ON.on) expect(L.paths!.filter((p) => GONE.includes(p.id)).flatMap((p) => p.points), 'paths of the old garden').toEqual([]);
      let n = 0;
      for (const [name, points] of lines) {
        expect(points.length, name).toBeGreaterThan(5);
        for (const q of points) {
          if (OLD_ROAD.includes(`${q.x},${q.z}`)) continue;
          n++;
          const free = ph.isFree({ min: { x: q.x - R + 0.01, y: q.y + 0.06, z: q.z - R + 0.01 }, max: { x: q.x + R - 0.01, y: q.y + H, z: q.z + R - 0.01 } });
          const body = { pos: { ...q, y: q.y + 0.02 }, vel: { x: 0, y: 0, z: 0 }, radius: R, height: H };
          for (let k = 0; k < 40; k++) { body.vel.x = body.vel.z = 0; body.vel.y -= 0.5; if (ph.moveAndCollide(body, 1 / 60).grounded) body.vel.y = 0; }
          const up = body.pos.y - q.y, aside = Math.hypot(body.pos.x - q.x, body.pos.z - q.z);
          if (!free || Math.abs(up) > OFF || aside > OFF) bad.push(`${name} ${at(q)}: ${free ? 'free' : 'inside something'}, set down he is at ${at(body.pos)}`);
        }
      }
      console.log(`[path floors] seed ${seed}: ${n} points (the road's ${lines[lines.length - 1][1].length}${roads[0].some((q) => q.x === -25 && q.z === 926) ? ', up the last stair' : ', not by the last stair'}), ${bad.length} off the floor${bad.length ? `: ${bad.join(' | ')}` : ''}`);
      expect(bad).toEqual([]);
    });
});
