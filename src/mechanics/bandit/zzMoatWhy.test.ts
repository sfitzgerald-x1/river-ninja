// @ts-nocheck
// PROOF ONLY, never merged: WHY does the King's planner find no way between the moat's bed and the causeway? No fight: the journey's ground, seed 1, moat off and on.
//   [why] path    the planner's own answer between places, both ways, for the King and for a man of his
//   [why] parts   every cell reachable from the causeway's top (down) and every cell that reaches it (up), and which of the bed's places are among them
//   [why] edge    the pairs of neighbouring cells where the way breaks, with both heights and the reason, nearest to the place first
//   [why] map     the cells round the causeway: height, or X (no room), w (too deep), h (hazard)
import { expect, it } from 'vitest';
import { BODY_SIZE } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { BANDIT_MOAT_ON } from '../../world/banditMoat';
import { BANDIT_KING, ENEMY_WADE_DEPTH, MOVE } from '../shared/tuning';
import { GRID, GroundPlanner, isPartial } from './groundPath';
import { BANDIT_AI } from './bandit';

const say = (s) => console.log(`[why] ${s}`), C = GRID.cell, f = (n) => n.toFixed(2);
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
const TOP = [-2, -112], BED = { 'north W': [-10, -115.7], 'north E': [6, -115.7], 'stuck home': [5.3, -115.8], 'stuck round': [17, -115.5], 'west': [-28, -128], 'pool edge': [13, -113.5] }, HOME = [4, -134];
const [I0, I1, J0, J1] = [-27, 20, -121, -66]; // x -40.5 … 30, z -181.5 … -99
const key = (i, j) => `${i},${j}`;

function level(on) {
  const was = BANDIT_MOAT_ON.on; BANDIT_MOAT_ON.on = on;
  try { return new PhysicsWorld(buildJourney(1)); } finally { BANDIT_MOAT_ON.on = was; }
}
const floor = (ph, [x, z]) => { const t = ph.terrainHeight(x, z), g = ph.groundHeight(x, z, t + GRID.deckAbove); return { x, y: Math.max(t, Number.isFinite(g.y) ? g.y : t), z }; };
const bed = (ph, [x, z]) => ({ x, y: ph.terrainHeight(x, z), z });

it('why', () => {
  const grounds = [false, true].map(level);
  let differ = 0;
  for (let x = -40; x <= 30; x++) for (let z = -181; z <= -99; z++) if (Math.abs(grounds[0].terrainHeight(x, z) - grounds[1].terrainHeight(x, z)) > 0.01) differ++;
  say(`control: ${differ} whole metres of ground differ between the two`);
  expect(differ).toBeGreaterThan(100);
  for (const [n, ph] of grounds.entries()) for (const who of ['King', 'man']) {
    const b = who === 'King' ? { r: BANDIT_KING.radius, h: BANDIT_KING.height, drop: BANDIT_KING.walkMaxDrop } : { r: BODY_SIZE.ninja.radius, h: BODY_SIZE.ninja.height, drop: BANDIT_AI.maxDrop };
    const P = new GroundPlanner(ph, b.r, b.h, b.drop, who === 'King' ? ENEMY_WADE_DEPTH : Infinity), tag = `moat ${n ? 'on ' : 'off'} ${who}`;
    const ans = (a, z, dy) => { const r = P.path(a, z, dy); return r === null ? 'NONE' : isPartial(r) ? `partial ${r.partial.length}` : `${r.length} points`; };
    const top = floor(ph, TOP), home = floor(ph, HOME);
    for (const [name, at] of Object.entries(BED)) {
      const q = bed(ph, at), w = ph.waterAt(q.x, q.z);
      say(`path ${tag} ${name} (${q.x}, ${f(q.y)}, ${q.z}) ${w ? f(w.surfaceY - q.y) : '0'} m under: from the causeway, height within 1.2: ${ans(top, q, 1.2)}, any height: ${ans(top, q, Infinity)} | to the causeway ${ans(q, top, 1.2)} | home ${ans(q, home, 1.2)}`);
    }
    // the search's own rules, one step at a time, without its window
    const cells = new Map(); for (let i = I0; i <= I1; i++) for (let j = J0; j <= J1; j++) cells.set(key(i, j), { i, j, ...P.cell(i, j) });
    const why = (a, c, di, dj) => {
      if (!c) return 'outside';
      if (!c.ok) return 'no cell';
      if (!P.step(a, c)) return c.y > a.y ? (c.y - a.y > GRID.maxRise ? 'RISE' : 'RISER') : 'DROP';
      if (!P.passable(a, c, null, 0, 0)) return 'WALL BETWEEN';
      if (di && dj && (!cells.get(key(a.i + di, a.j))?.ok || !cells.get(key(a.i, a.j + dj))?.ok)) return 'CORNER';
      return '';
    };
    const start = cells.get(key(Math.round(TOP[0] / C), Math.round(TOP[1] / C)));
    const flood = (up) => { // up: the cells that reach the start
      const seen = new Set([key(start.i, start.j)]), q = [start];
      while (q.length) { const a = q.pop(); for (const [di, dj] of DIRS) { const c = cells.get(key(a.i + di, a.j + dj)); if (!c || !c.ok || seen.has(key(c.i, c.j))) continue; if ((up ? why(c, a, -di, -dj) : why(a, c, di, dj)) === '') { seen.add(key(c.i, c.j)); q.push(c); } } }
      return seen;
    };
    const down = flood(false), upw = flood(true);
    const cellOf = ([x, z]) => cells.get(key(Math.round(x / C), Math.round(z / C)));
    say(`parts ${tag}: start (${f(start.x)}, ${f(start.y)}, ${f(start.z)}) ok ${start.ok}; ${[...cells.values()].filter((c) => c.ok).length} cells stand, ${down.size} reached from it, ${upw.size} reach it | ${Object.entries(BED).map(([k, at]) => { const c = cellOf(at), id = key(c.i, c.j); return `${k}: cell ${c.ok ? f(c.y) : 'none'}${c.top ? ' SOLID TOP' : ''}, down ${down.has(id)}, up ${upw.has(id)}`; }).join(' | ')}`);
    if (!n) continue;
    for (const [name, at] of [['north W', BED['north W']], ['north E', BED['north E']], ['stuck round', BED['stuck round']]]) for (const [dir, set] of [['down', down], ['up', upw]]) {
      const out = [], count = {};
      for (const a of cells.values()) if (a.ok) for (const [di, dj] of DIRS) {
        const c = cells.get(key(a.i + di, a.j + dj)); if (!c?.ok) continue;
        if (dir === 'down' ? !(set.has(key(a.i, a.j)) && !set.has(key(c.i, c.j))) : !(set.has(key(c.i, c.j)) && !set.has(key(a.i, a.j)))) continue;
        const d = Math.hypot(a.x - at[0], a.z - at[1]); if (d > 14) continue;
        const r = why(a, c, di, dj); count[r] = (count[r] ?? 0) + 1; out.push([d, `(${f(a.x)}, ${f(a.y)}, ${f(a.z)})${a.top ? 't' : ''} > (${f(c.x)}, ${f(c.y)}, ${f(c.z)})${c.top ? 't' : ''} ${c.y > a.y ? '+' : ''}${f(c.y - a.y)} ${r}`]);
      }
      say(`edge ${tag} ${name} ${dir}, within 14 m: ${JSON.stringify(count)} | ${out.sort((x, y) => x[0] - y[0]).slice(0, 8).map((x) => x[1]).join(' ; ')}`);
    }
    if (who === 'King') for (let j = -72; j >= -80; j--) say(`map ${tag} z ${f(j * C)}: ${Array.from({ length: 31 }, (_, k) => k - 14).map((i) => { const c = cells.get(key(i, j)); if (c.ok) return f(c.y) + (c.top ? 't' : ' '); const w = ph.waterAt(i * C, j * C); return w && w.surfaceY - c.y > ENEMY_WADE_DEPTH ? '  w  ' : '  X  '; }).join(' ')}`);
  }
  say(`(map: x from ${-14 * C} to ${16 * C} in steps of ${C}; rise allowed ${GRID.maxRise}, step ${MOVE.stepHeight})`);
}, 3_600_000);
