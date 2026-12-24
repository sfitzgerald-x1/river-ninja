// @ts-nocheck
// PROBE ONLY, never to be merged: does the blue knight's planner find a way up and down built steps of 0.25 by 0.40 m, 3 m wide, 18 of them (+4.5 m), wherever they stand on its 1.5 m grid,
// and which of its rules refuses it?  [step] lines.
import { it } from 'vitest';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { gentlePlanner, GRID, GroundPlanner } from './groundPath';
const RISE = 0.25, N = 18, WIDE = 3, TOP = RISE * N; let TREAD = 0.4, RUN = TREAD * N;
const world = (ox, oz, alongX, sides) => {
  const solids = []; let id = 1; const add = (x0, y0, z0, x1, y1, z1) => solids.push({ id: id++, box: alongX ? box3(z0 + oz, y0, x0 + ox, z1 + oz, y1, x1 + ox) : box3(x0 + ox, y0, z0 + oz, x1 + ox, y1, z1 + oz), material: 'stone' });
  for (let k = 0; k < N; k++) add(-WIDE / 2, -1, TREAD * k, WIDE / 2, RISE * (k + 1), TREAD * (k + 1));
  add(-4, -1, RUN, 4, TOP, RUN + 8);
  if (sides) for (const s of [-1]) add(s > 0 ? WIDE / 2 : -WIDE / 2 - 0.4, -1, 0, s > 0 ? WIDE / 2 + 0.4 : -WIDE / 2, TOP + 1, RUN);
  return new PhysicsWorld({ terrain: terrainFromFn(-30, -30, 1.5, 41, 41, () => 0), solids, zones: [], rivers: [] });
};
const KINDS = [['blue knight R 0.50 H 2.05 drop 0.45', (p) => gentlePlanner(p, 0.5, 2.05, 0.45, true)], ['same, drop 0.9', (p) => gentlePlanner(p, 0.5, 2.05, 0.9, true)], ['bandit R 0.35 H 1.75 drop 0.9', (p) => gentlePlanner(p, 0.35, 1.75, 0.9, true)]];
it('built steps', () => {
  for (const tread of [0.4, 0.417, 0.422, 0.433]) for (const [name, make] of KINDS) for (const sides of [false, true]) {
    TREAD = tread; RUN = TREAD * N;
    let n = 0, up = 0, down = 0; const lost = [], why = { cellFull: 0, cells: 0, stepUp: 0, stepDown: 0, pass: 0, pairs: 0 }, drops = {};
    for (const alongX of [false, true]) for (let a = 0; a < 1.5; a += 0.15) for (let b = 0; b < 1.5; b += 0.15) {
      const phys = world(a, b, alongX, sides), at = (x, y, z) => (alongX ? { x: z + b, y, z: x + a } : { x: x + a, y, z: z + b }), pl = make(phys);
      const foot = at(0, 0, -4), head = at(0, TOP, RUN + 3), U = Array.isArray(pl.path(foot, head, 1)), D = Array.isArray(pl.path(head, foot, 1));
      n++; up += U; down += D; if ((!U || !D) && lost.length < 6) lost.push(`${alongX ? 'x' : 'z'} ${a.toFixed(2)}/${b.toFixed(2)} ${U ? '' : 'UP '}${D ? '' : 'DOWN'}`);
      const cells = []; for (let i = -14; i <= 14; i++) for (let j = -14; j <= 14; j++) { const c = pl.cell(i, j), u = alongX ? c.z - a : c.x - a, v = alongX ? c.x - b : c.z - b; if (Math.abs(u) <= WIDE / 2 - 0.5 && v >= -0.2 && v <= RUN + 0.6) cells.push({ c, i, j }); }
      for (const { c } of cells) { why.cells++; if (!c.ok) why.cellFull++; }
      for (const p of cells) for (const q of cells) if (Math.abs(p.i - q.i) + Math.abs(p.j - q.j) === 1 && p.c.ok && q.c.ok && q.c.y > p.c.y + 0.05) {
        why.pairs++; const dy = (q.c.y - p.c.y).toFixed(2); if (!pl.step(p.c, q.c)) why.stepUp++; if (!pl.step(q.c, p.c)) { why.stepDown++; drops[dy] = (drops[dy] ?? 0) + 1; }
        if (!pl.passable(p.c, q.c, null, 0, 0)) why.pass++;
      }
    }
    console.log(`[step] tread ${TREAD}, ${name}, ${sides ? 'a wall on one side' : 'open sides'}: way UP ${up} of ${n}, DOWN ${down} of ${n} | cells on the steps without room ${why.cellFull} of ${why.cells}; neighbours ${why.pairs}: refused up ${why.stepUp}, down ${why.stepDown} (heights ${JSON.stringify(drops)}), nothing between ${why.pass} not free | e.g. ${lost.join('; ') || '-'}`);
  }
}, 0);
