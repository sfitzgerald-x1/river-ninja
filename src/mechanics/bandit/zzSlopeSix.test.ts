// @ts-nocheck
// PROOF ONLY, never to be merged: the lead's six places on the lieutenant's bank: the slope by the terrain's own measure, does a player who is left alone stay there, and which ways a limit of 50 degrees leaves (zzSlopeLimit threw before it got here).   [s6]
import { it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { newWayAsker, wayOnFoot } from '../shared/wayOnFoot';
import { gentlePlanner, GRID, isPartial } from './groundPath';
import { setupReal } from './testkit';
const f = (n) => n.toFixed(2), SIX = [[70.3, -172.4], [68.3, -175.4], [68.3, -176.4], [68.3, -181.4], [93.3, -164.4], [93.3, -163.4]], GOALS = [[70.1, -158.9], [69.9, -161.5], [69.3, -164.4], [72, -164]];
it('six', () => {
  const lv = buildJourney(1), ph = new PhysicsWorld(lv), g = (x, z, o) => ph.groundHeight(x, z, o).y, rest = (x, z) => { const o = ph.terrainHeight(x, z) + 1; return { x, y: Math.max(...[[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => g(x + i * 0.34, z + j * 0.34, o))) + 0.01, z }; };
  const far = lv.spawns.enemies.filter((e) => e.class === 'bandit' && !e.boss && Math.hypot(e.pos.x - 80, e.pos.z + 170) > 150)[0], ask = (p, a, b) => Array.isArray(wayOnFoot(newWayAsker(), { path: (x, y) => { const q = p.path(x, y, 1); return isPartial(q) ? 'unproven' : (q ?? 'none'); } }, a, b, 0, GRID.maxRise + 0.1));
  for (const [x, z] of SIX) {
    const q = rest(x, z), w = setupReal([structuredClone(far)], { ...q }, lv, 0, { autoRespawn: false }), p = w.player, path = []; for (let i = 1; i <= 300; i++) { w.step(); if (i % 60 === 0) path.push(f(Math.hypot(p.pos.x - x, p.pos.z - z))); }
    const e = { ...p.pos }, n = (from, rule) => { const pl = gentlePlanner(ph, 0.35, 1.7, GRID.maxRise); if (!rule) pl.restsOnSlope = () => null; return GOALS.filter((t) => ask(pl, from, rest(...t))).length; };
    console.log(`[s6] (${x}, ${z}): slope ${ph.terrain.slopeDeg(x, z).toFixed(1)}, rests ${f(q.y - ph.terrainHeight(x, z))} over the ground under his middle; ways to the four goals from the feet ${n(q, false)}, with the rule ${n(q, true)}; left alone he is ${path.join(', ')} m off after 1..5 s, then at (${f(e.x)}, ${f(e.y)}, ${f(e.z)}) on ${ph.terrain.slopeDeg(e.x, e.z).toFixed(1)} degrees: from there from the feet ${n(e, false)}, with the rule ${n(e, true)}`);
  }
}, 0);
