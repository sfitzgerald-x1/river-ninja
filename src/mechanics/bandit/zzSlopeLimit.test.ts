// @ts-nocheck
// PROOF ONLY, never to be merged. (1) THE CONTROL for "lost": the planner WITHOUT the rule compared with itself, the same way as zzSlopeCount compares it with the rule: does it "lose" ways too (a height just measured against the
// same one read back from the store)? And with the rule against without, each in a world of its own. (2) THE LIMIT: terrain.slopeDeg at the lead's six places and at the gained ones; what each limit keeps; does a player who is
// left alone there stay (m he slides in 3 s)?   [sl]
import { it } from 'vitest';
import { Rng } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { newWayAsker, wayOnFoot } from '../shared/wayOnFoot';
import { gentlePlanner, GRID, GroundPlanner, isPartial } from './groundPath';
import { setupReal, spawn } from './testkit';
const f = (n) => n.toFixed(2), W = (q) => `(${q.x.toFixed(1)}, ${f(q.y)}, ${q.z.toFixed(1)})`;
const SIX = [[70.3, -172.4], [68.3, -175.4], [68.3, -176.4], [68.3, -181.4], [93.3, -164.4], [93.3, -163.4]], GOALS = [[70.1, -158.9], [69.9, -161.5], [69.3, -164.4], [72, -164]];
it('control and limit', () => {
  const lv = buildJourney(1), ph = new PhysicsWorld(lv), ph2 = new PhysicsWorld(lv), foes = lv.spawns.enemies, rng = new Rng(4711), g = (x, z, over) => ph.groundHeight(x, z, over).y;
  const rest = (x, z) => { const o = ph.terrainHeight(x, z) + 1; return { x, y: Math.max(...[[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => g(x + i * 0.34, z + j * 0.34, o))) + 0.01, z }; };
  const spots = []; let tried = 0;
  while (spots.length < 1500 && tried++ < 60000) { const e = foes[Math.floor(rng.range(0, foes.length - 1e-6))].pos, a = rng.range(0, Math.PI * 2), r = rng.range(2, 28), q = rest(e.x + Math.sin(a) * r, e.z + Math.cos(a) * r); if (q.y - ph.terrainHeight(q.x, q.z) > 0.15 && !ph.waterAt(q.x, q.z)) spots.push(q); }
  const r2 = new Rng(99), pairs = spots.map((q) => { const a = r2.range(0, Math.PI * 2), d = r2.range(6, 20); return [q, rest(q.x + Math.sin(a) * d, q.z + Math.cos(a) * d)]; });
  const own = GroundPlanner.prototype.restsOnSlope, free = (q) => { const w = setupReal([spawn(900, { x: q.x, y: q.y + 40, z: q.z }, 0)], q, lv, 0, { autoRespawn: false }), p = w.player; for (const b of w.bandits()) Object.assign(b.pos, { x: q.x + 60, z: q.z }); p.health.invuln = 9; for (let i = 0; i < 180; i++) w.step(); return Math.hypot(p.pos.x - q.x, p.pos.z - q.z); };
  const ask = (p, a, b, rise) => Array.isArray(wayOnFoot(newWayAsker(), { path: (x, y) => { const q = p.path(x, y, 1); return isPartial(q) ? 'unproven' : (q ?? 'none'); } }, a, b, 0, rise));
  for (const [who, r, h, drop] of [['bandit up', 0.35, 1.7, GRID.maxRise], ['bandit home', 0.35, 1.7, 1.5], ['knight', 0.5, 2.05, 0.45]]) {
    const rise = (who === 'bandit home' ? 1.5 : GRID.maxRise) + 0.1;
    for (const [name, first, second, world2] of [['WITHOUT the rule against ITSELF, one world', false, false, ph], ['with the rule against without, one world', false, true, ph], ['with the rule against without, a world each', false, true, ph2]]) {
      const A = gentlePlanner(new PhysicsWorld(lv), r, h, drop), shared = name.includes('one world'), wa = shared ? new PhysicsWorld(lv) : null, P = shared ? gentlePlanner(wa, r, h, drop) : A, Q = gentlePlanner(shared ? wa : new PhysicsWorld(lv), r, h, drop); void world2;
      P.restsOnSlope = first ? own : () => null; if (!second) Q.restsOnSlope = () => null; let gained = 0; const lost = [];
      for (const [q, to] of pairs) { const x = ask(P, q, to, rise), y = ask(Q, q, to, rise); if (!x && y) gained++; if (x && !y) lost.push(`${W(q)} > ${W(to)}`); }
      console.log(`[sl] ${who}, ${name}: ${gained} gained, ${lost.length} LOST ${lost.slice(0, 6).join(' | ')}`);
    }
    const Q = gentlePlanner(ph, r, h, drop), P = gentlePlanner(ph, r, h, drop); P.restsOnSlope = () => null; const got = pairs.filter(([q, to]) => !ask(P, q, to, rise) && ask(Q, q, to, rise)).map(([q]) => ({ q, d: ph.terrain.slopeDeg(q.x, q.z) })).sort((a, b) => b.d - a.d);
    console.log(`[sl] ${who}: gained by slope under his middle: ${got.map(({ q, d }) => `${d.toFixed(1)} at ${W(q)} slides ${f(free(q))}`).join(' | ')}; kept at 50: ${got.filter((x) => x.d <= 50).length}, 55: ${got.filter((x) => x.d <= 55).length}, 60: ${got.filter((x) => x.d <= 60).length} of ${got.length}`);
  }
  for (const [x, z] of SIX) {
    const q = rest(x, z), d = ph.terrain.slopeDeg(x, z), p = gentlePlanner(ph, 0.35, 1.7, GRID.maxRise), was = gentlePlanner(ph, 0.35, 1.7, GRID.maxRise); was.restsOnSlope = () => null;
    console.log(`[sl] SIX (${x}, ${z}): slope ${d.toFixed(1)} by the terrain's own measure, rests ${f(q.y - ph.terrainHeight(x, z))} over the middle; ways to the four goals: from the feet ${GOALS.filter((t) => ask(was, q, rest(...t), GRID.maxRise + 0.1)).length}, with the rule ${GOALS.filter((t) => ask(p, q, rest(...t), GRID.maxRise + 0.1)).length}; a player left alone there slides ${f(free(q))} m in 3 s`);
  }
}, 0);
