// @ts-nocheck
// PROOF ONLY, never to be merged: over the whole journey, bodies that rest on slopes ask for ways to places 6 to 20 m off, once as before (from their feet) and once from the ground under their middle. How many ways are
// gained, how many LOST, and each lost one by name: down (as an enemy asks from the player) and up (as one asks from his own feet).   [sc]
import { it } from 'vitest';
import { Rng } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { newWayAsker, wayOnFoot } from '../shared/wayOnFoot';
import { gentlePlanner, GRID, GroundPlanner, isPartial } from './groundPath';
const f = (n) => n.toFixed(1), W = (q) => `(${f(q.x)}, ${q.y.toFixed(2)}, ${f(q.z)})`;
it('ways gained and lost', () => {
  const lv = buildJourney(1), ph = new PhysicsWorld(lv), foes = lv.spawns.enemies, rng = new Rng(4711);
  const g = (x, z, over) => ph.groundHeight(x, z, over).y, rest = (x, z) => { const o = ph.terrainHeight(x, z) + 1; return { x, y: Math.max(...[[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => g(x + i * 0.34, z + j * 0.34, o))) + 0.01, z }; };
  const spots = []; let tried = 0;
  while (spots.length < 1500 && tried++ < 60000) { const e = foes[Math.floor(rng.range(0, foes.length - 1e-6))].pos, a = rng.range(0, Math.PI * 2), r = rng.range(2, 28), q = rest(e.x + Math.sin(a) * r, e.z + Math.cos(a) * r); if (q.y - ph.terrainHeight(q.x, q.z) > 0.15 && !ph.waterAt(q.x, q.z)) spots.push(q); }
  console.log(`[sc] ${spots.length} places on slopes within 28 m of an enemy's post (${tried} tried)`);
  for (const [who, mk] of [['bandit up', () => gentlePlanner(ph, 0.35, 1.7, GRID.maxRise)], ['bandit home', () => gentlePlanner(ph, 0.35, 1.7, 1.5)], ['lieutenant', () => new GroundPlanner(ph, 0.35, 1.7, GRID.maxRise)], ['knight', () => gentlePlanner(ph, 0.5, 2.05, 0.45)]]) {
    const now = mk(), was = mk(); was.restsOnSlope = () => null; const rise = (who === 'bandit home' ? 1.5 : GRID.maxRise) + 0.1;
    const ask = (p, a, b) => { const r = wayOnFoot(newWayAsker(), { path: (x, y) => { const q = p.path(x, y, 1); return isPartial(q) ? 'unproven' : (q ?? 'none'); } }, a, b, 0, rise); return Array.isArray(r) ? 'way' : r; };
    const n = { down: { same: 0, way: 0, gained: 0, lost: 0 }, up: { same: 0, way: 0, gained: 0, lost: 0 } }, lost = [], r2 = new Rng(99), used = { on: 0 };
    for (const q of spots) {
      if (now.restsOnSlope(q) !== null) used.on++;
      const a = r2.range(0, Math.PI * 2), d = r2.range(6, 20), to = rest(q.x + Math.sin(a) * d, q.z + Math.cos(a) * d), dir = to.y < q.y ? 'down' : 'up', A = ask(was, q, to), B = ask(now, q, to), N = n[dir];
      if (A === B) { N.same++; if (A === 'way') N.way++; } else if (B === 'way') N.gained++; else if (A === 'way') { N.lost++; lost.push(`${dir} ${W(q)} > ${W(to)} ${B}`); }
    }
    for (const dir of ['down', 'up']) console.log(`[sc] ${who}, ${dir}: ${n[dir].same} the same (${n[dir].way} ways), ${n[dir].gained} gained, ${n[dir].lost} LOST`);
    console.log(`[sc] ${who}: ${used.on} of ${spots.length} rest on bare ground by the rule${lost.length ? `; LOST: ${lost.slice(0, 25).join(' | ')}` : ''}`);
  }
}, 0);
