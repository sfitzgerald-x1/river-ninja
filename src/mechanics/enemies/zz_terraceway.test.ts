// MEASURING ONLY, never merged: what the two planners say of the way from the palace garden's three reds up to the terrace's edge, and how long
// the ground planner takes to say it. WAY lines; no pass or fail.
import { it } from 'vitest';
import { BODY_SIZE } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { GRID, GroundPlanner, isPartial, PENDING, type PathResult } from '../bandit/groundPath';
import { GROUND, navFor, surfaceAt } from './nav';

const R = BODY_SIZE.ninja.radius, H = BODY_SIZE.ninja.height;
it('the ways up to the terrace', { timeout: 1_800_000 }, () => {
  const L = buildJourney(1), ph = new PhysicsWorld(L), nav = navFor(ph);
  const feet = (x: number, z: number, from: number): Vec3 => ({ x, y: ph.groundHeight(x, z, from).y, z });
  const posts = L.spawns.enemies.filter((e) => e.groupId === 506).map((e) => ({ id: String(e.id), pos: e.pos }));
  const foot = { id: 'foot of the face', pos: feet(-20, 882, 70) };
  let now = 0;
  for (const x of [-27.8, -25.3]) for (const z of [874, 878, 882, 886, 890]) {
    const him = feet(x, z, 74), hs = surfaceAt(ph, him), slope = Math.acos(Math.min(1, ph.terrain.normal(x, z).y)) * 180 / Math.PI;
    for (const p of [...posts, foot]) {
      const ps = surfaceAt(ph, p.pos), links = nav.route(p.pos, ps, him, hs);
      const kinds = links === null ? 'NONE' : links.length === 0 ? 'the same surface, no links' : links.map((l) => l.kind).join(' + ');
      // down from him, as the lieutenant asks it, in a world nobody has searched yet (its cells are kept per world, so a second question would be
      // answered sooner); a new step of the world each time it waits
      const g = new GroundPlanner(new PhysicsWorld(L), R, H, GRID.maxRise);
      let r: PathResult = PENDING, steps = 0;
      while (r === PENDING && steps < 3600) { now += 1 / 60; steps++; r = g.path(him, p.pos, 1, now); }
      let say = r === PENDING ? 'no answer in 60 s' : r === null ? 'NONE' : isPartial(r) ? 'partial' : `a way of ${r.length} points`;
      if (Array.isArray(r)) {
        let y = him.y, worst = 0, at = him;
        for (const q of [...r, p.pos]) { if (Math.abs(q.y - y) > worst) { worst = Math.abs(q.y - y); at = q; } y = q.y; }
        say += `, greatest step ${worst.toFixed(2)} m at (${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)}): ${r.map((q) => `${q.x.toFixed(0)}/${q.y.toFixed(1)}/${q.z.toFixed(0)}`).join(' ')}`;
      }
      console.log(`WAY player (${x}, ${him.y.toFixed(2)}, ${z}) on ${hs === GROUND ? 'the ground' : `solid ${hs}`}, slope there ${slope.toFixed(0)} deg; ${p.id} on ${ps === GROUND ? 'the ground' : `solid ${ps}`}: reds' planner ${kinds}; on foot after ${steps} steps ${say}`);
    }
  }
});
