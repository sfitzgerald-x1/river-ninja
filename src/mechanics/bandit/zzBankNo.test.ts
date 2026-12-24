// @ts-nocheck
// PROBE ONLY, never to be merged: why does the planner say "no way" from the lieutenant's bank (70.3, -172.4), (68.3, -175.4)? The same place and the same goal, only the height of the player's feet
// changed: from the ground under his middle to his uphill edge, where a body rests. Asked from him down to the lieutenant (as noWayTo does) and the other way round.   [bn]
import { it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { gentlePlanner, GRID, GroundPlanner, isPartial } from './groundPath';
const f = (n) => n.toFixed(2), W = (q) => `(${f(q.x)}, ${f(q.y)}, ${f(q.z)})`;
const PLACES = [[70.3, -172.4], [68.3, -175.4], [93.3, -164.4], [68.3, -181.4], [93.3, -163.4], [68.3, -176.4]];
const GOALS = [[70.1, -158.9], [69.9, -161.5], [69.3, -164.4], [72, -164]];
it('bank', () => {
  const ph = new PhysicsWorld(buildJourney(1));
  const g = (x, z) => ph.groundHeight(x, z, 14).y, rest = (x, z, r = 0.34) => Math.max(...[[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => g(x + i * r, z + j * r)));
  const say = (r) => (r === null ? 'NONE' : isPartial(r) ? `partial ${r.partial.length}` : `way ${r.length}`);
  let now = 1e6;
  for (const [x, z] of PLACES) {
    const mid = g(x, z), top = rest(x, z), h = 0.5, slope = (Math.atan(Math.hypot(g(x + h, z) - g(x - h, z), g(x, z + h) - g(x, z - h)) / (2 * h)) * 180) / Math.PI;
    console.log(`[bn] PLACE (${x}, ${z}): middle ${f(mid)}, rests at ${f(top)} (+${f(top - mid)}), slope ${slope.toFixed(0)} degrees`);
    const p = new GroundPlanner(ph, 0.35, 1.7, GRID.maxRise), i0 = Math.round(x / GRID.cell), j0 = Math.round(z / GRID.cell), cells = [];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { let c = null; for (let k = 0; k < 5 && !c; k++) c = p.look(i0 + i, j0 + j, now++); cells.push(`${i},${j} ${c ? `${c.ok ? '' : 'NO '}${f(c.y)}` : '?'}`); }
    console.log(`[bn]   its 3 x 3 cells (its own is 0,0 at (${f(i0 * GRID.cell)}, ${f(j0 * GRID.cell)})): ${cells.join(' | ')}`);
    for (const [gx, gz] of GOALS) {
      const to = { x: gx, y: rest(gx, gz), z: gz }, row = [];
      for (const [n, y] of [['middle', mid], ['+0.2', mid + 0.2], ['+0.4', mid + 0.4], ['+0.6', mid + 0.6], ['rests', top + 0.01]]) {
        const at = { x, y, z }, ask = (mk) => { const own = mk(), other = mk(); return `${say(own.path(at, to))} / ${say(other.path(to, at))}`; };
        row.push(`${n}: his ${ask(() => new GroundPlanner(ph, 0.35, 1.7, GRID.maxRise))}, men's ${ask(() => gentlePlanner(ph, 0.35, 1.7, GRID.maxRise))}`);
      }
      console.log(`[bn]   to ${W(to)} (down / up): ${row.join(' | ')}`);
    }
  }
}, 0);
