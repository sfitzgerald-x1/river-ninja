// The ascent's route acceptance: walk the whole run (every path of the layout, in order) with the valley's route
// checker — the support surface, headroom, grades, water, bridges and hops — and check the checkpoints and arenas on it.
import type { Level } from '../../core/contract';
import { boxContainsXZ } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { polyDist, routeLine, type RoutePoint } from '../riverValley';
import { checkRoute } from '../route';
import { ASCENT, type AscentLayout } from './layout';

/** The run bottom to top as route points: walk legs, the pond's bridge and its stone hops. */
export function ascentRoute(layout: AscentLayout = ASCENT): RoutePoint[] {
  const out: RoutePoint[] = [];
  const water = layout.pond.surfaceY;
  for (const p of layout.paths)
    p.points.forEach(([x, y, z], i) => {
      if (out.length && i === 0) return; // the join is the previous path's last point
      const prev = out[out.length - 1];
      let move: RoutePoint['move'] = 'walk';
      if (p.id === 'pond-crossing' && prev) {
        const prevY = p.points[i - 1]?.[1] ?? y;
        if (Math.abs(y - (water + 0.35)) < 1e-6 || Math.abs(prevY - (water + 0.35)) < 1e-6) move = 'hop';
        else if (i === 2) move = 'bridge';
      }
      out.push({ x, z, move, note: i === 0 || i === p.points.length - 1 ? p.name : undefined });
    });
  return out;
}
export const ASCENT_ROUTE: RoutePoint[] = ascentRoute();

/** Route problems (empty = the run is walkable within the envelope, every checkpoint on it, every arena crossed). */
export function checkAscentRoute(level: Level): string[] {
  const phys = new PhysicsWorld(level);
  const out = checkRoute(level, ASCENT_ROUTE, 'ascent', phys);
  const line = routeLine(ASCENT_ROUTE);
  for (const c of level.checkpoints) {
    const d = polyDist(line, c.pos.x, c.pos.z);
    if (d > 2.5) out.push(`checkpoint ${c.id}: ${d.toFixed(1)} m from the route (≤ 2.5)`);
  }
  for (const f of level.forts) if (!ASCENT_ROUTE.some((p) => boxContainsXZ(f.courtyard, p.x, p.z))) out.push(`arena ${f.id} (${f.name}): the route never crosses its floor`);
  const end = ASCENT_ROUTE[ASCENT_ROUTE.length - 1];
  const last = level.forts.find((f) => f.id === 4);
  if (!last || !boxContainsXZ(last.courtyard, end.x, end.z)) out.push("ascent: does not end in the Shogun's hall");
  return out;
}
