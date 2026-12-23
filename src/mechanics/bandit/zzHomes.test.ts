// @ts-nocheck
// PROOF ONLY, never to be merged, for the Mechanics Lead (7f45a90c): from every place near a post where a red or a bandit can stand, but his planner refuses the ground for a
// corner alone: does he find his way home TODAY, and how long is it against the straight line? His own class's planner, begun from where his feet stand. No fights.
//   [homes] PATCH  the places, the post, the way found from how many of them, the longest way against straight; the same from the nearest place his planner accepts
//   [homes] NOWAY  every place without a way, by name
import { expect, it } from 'vitest';
import { BODY_SIZE, FIXED_DT, MAX_WALK_SLOPE_DEG } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { WAY } from '../enemies/wayHome';
import { ENEMY_WADE_DEPTH } from '../shared/tuning';
import { BANDIT_AI } from './bandit';
import { gentlePlanner, GRID, GroundPlanner, isPartial, PENDING } from './groundPath';
const say = (s) => console.log(`[homes] ${s}`), f = (n) => n.toFixed(1), C = GRID.cell, key = (i, j) => i * 100003 + j, R = BODY_SIZE.ninja.radius, H = BODY_SIZE.ninja.height;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
it('homes', () => {
  const level = buildJourney(1), ph = new PhysicsWorld(level), T = level.terrain;
  ph.setDynamicSolids(level.forts.flatMap((g) => (g.seal ?? []).map((b, n) => ({ id: 900000 + g.id * 10 + n, box: b, material: 'stone', tag: 'seal', group: g.id }))));
  const isB = (e) => e.class === 'bandit', posts = level.spawns.enemies.filter((e) => isB(e) || (e.class ?? 'blade') === 'blade');
  const census = (foot) => new GroundPlanner(ph, R, H, BANDIT_AI.maxDrop, ENEMY_WADE_DEPTH, GRID.deckAbove, foot), a = census(false), c = census(true), gone = new Map();
  for (let i = Math.ceil(T.originX / C) + 1; i <= (T.originX + (T.cols - 1) * T.cellSize) / C - 1; i++) for (let j = Math.ceil(T.originZ / C) + 1; j <= (T.originZ + (T.rows - 1) * T.cellSize) / C - 1; j++) { const n = c.cell(i, j); if (n.ok && ph.terrain.slopeDeg(n.x, n.z) <= MAX_WALK_SLOPE_DEG && !a.cell(i, j).ok) gone.set(key(i, j), { i, j, ...n }); }
  const all = gone.size, patches = []; for (const [k, s] of [...gone]) { if (!gone.delete(k)) continue; const p = [s]; for (let n = 0; n < p.length; n++) for (const [x, z] of DIRS) { const q = gone.get(key(p[n].i + x, p[n].j + z)); if (q) { gone.delete(key(q.i, q.j)); p.push(q); } } patches.push(p); }
  // each class's own planner, asked as it asks: the reds' for their way home (wayHome.ts, gentle), a bandit's for his (homeGround, and homeHigh where that finds none)
  const red = new GroundPlanner(ph, R, H, GRID.maxRise, WAY.wade), ban = gentlePlanner(ph, R, H, BANDIT_AI.maxDrop), high = gentlePlanner(ph, R, H, BANDIT_AI.maxDrop, true); red.gentle = true;
  let now = 0; const way = (e, from) => { if (!isB(e)) return ask(red, e, from); const g = ask(ban, e, from); return g.no ? ask(high, e, from) : g; }, ask = (P, e, from) => { for (let n = 0; n < 40000; n++) { now += FIXED_DT; const r = P.path(from, e.pos, 1, now); if (r === PENDING) continue; if (r === null) return { no: 'NONE' }; if (isPartial(r)) return { no: 'no proof' }; let l = 0, q = from; for (const v of [...r, e.pos]) { l += Math.hypot(v.x - q.x, v.y - q.y, v.z - q.z); q = v; } return { l }; } return { no: 'no answer' }; };
  const feet = (x, z) => { const h = R * 0.9; return Math.max(...[[0, 0], [-h, -h], [h, -h], [-h, h], [h, h]].map(([u, v]) => ph.terrainHeight(x + u, z + v))); };
  const d = (p, e) => Math.min(...p.map((q) => Math.hypot(q.x - e.pos.x, q.z - e.pos.z))), near = patches.map((p) => ({ p, e: posts.filter((e) => d(p, e) < 25).sort((u, v) => d(p, u) - d(p, v)) })).filter((q) => q.e.length).sort((u, v) => d(u.p, u.e[0]) - d(v.p, v.e[0]));
  say(`${all} places refused for a corner alone, ${patches.length} patches, ${near.length} of them within 25 m of a post`);
  let asked = 0, none = 0, long = 0, only = 0;
  for (const { p, e: es } of near) for (const e of es) {
    const w = p.map((q) => { const y = feet(q.x, q.z), r = way(e, { x: q.x, y, z: q.z }); let b = null; if (r.no) { for (let ring = 1; ring <= 4 && !b; ring++) for (let i = -ring; i <= ring && !b; i++) for (let j = -ring; j <= ring && !b; j++) { const s = a.cell(q.i + i, q.j + j); if (s.ok && Math.abs(s.y - y) < 1.5) b = s; } } return { q, y, r, s: Math.hypot(q.x - e.pos.x, y - e.pos.y, q.z - e.pos.z), beside: b && way(e, { x: b.x, y: feet(b.x, b.z), z: b.z }) }; });
    const ok = w.filter((v) => !v.r.no), worst = ok.sort((u, v) => v.r.l / v.s - u.r.l / u.s)[0]; asked += w.length; none += w.length - ok.length; if (worst && worst.r.l > 2 * worst.s) long++;
    say(`PATCH ${p.length} at (${f(p[0].x)}, ${f(p[0].y)}, ${f(p[0].z)}), ${isB(e) ? 'bandit' : 'red'} ${e.id} ${f(d(p, e))} m off: way home from ${ok.length} of ${w.length}${worst ? `, longest against straight ${f(worst.r.l)} / ${f(worst.s)} m` : ''}`);
    for (const v of w.filter((x) => x.r.no)) { const alone = v.beside && !v.beside.no; if (alone) only++; say(`NOWAY (${f(v.q.x)}, ${f(v.y)}, ${f(v.q.z)}) to ${isB(e) ? 'bandit' : 'red'} ${e.id}, ${f(v.s)} m: ${v.r.no}; from the nearest place his planner accepts: ${v.beside ? v.beside.no ?? `${f(v.beside.l)} m` : 'none near'}`); }
  }
  say(`SUM: ${asked} questions, ${none} without a way, ${only} of them with a way from right beside; ${long} patches whose way is more than twice the straight line`);
  expect(near.length).toBeGreaterThan(0);
}, 0);
