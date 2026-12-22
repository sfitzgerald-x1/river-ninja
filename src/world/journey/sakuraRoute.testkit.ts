// THE WAY THROUGH THE SAKURA MAZE for the tests that drive a fixed route (test tool): the ascent's own route follows the old road, which
// the maze's ridges close. With the maze on, the part from the glade to the bridge is the maze's trail; with it off the route is as it was.
import type { RoutePoint } from '../riverValley';
import { SAKURA_MAZE_ON, sakuraTrail } from './sakuraMaze';

export function throughSakura(route: readonly RoutePoint[]): RoutePoint[] {
  if (!SAKURA_MAZE_ON.on) return [...route];
  const trail = sakuraTrail(), last = trail[trail.length - 1];
  const from = route.findIndex((q) => q.z > trail[0][1]);
  const to = route.findIndex((q, i) => i > from && q.x < last[0] && Math.abs(q.z - last[1]) < 12);
  if (from < 0 || to < 0) throw new Error('the sakura maze: the route does not pass from its glade to its bridge');
  return [...route.slice(0, from), ...trail.filter((_, i) => i % 3 === 0 || i === trail.length - 1).map(([x, z]) => ({ x, z, move: 'walk' as const })), ...route.slice(to)];
}
