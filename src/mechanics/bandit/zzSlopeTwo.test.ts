// @ts-nocheck
// PROBE ONLY, never to be merged. (1) The one way LOST on the way home, (40.6, -388.8) > (56.1, -393.4): the raw answer of both planners, every point with its height, and where wayOnFoot's check refuses it.
// (2) The gained way nobody walks, to a player on 67 degrees at (69.8, -62.5): its points, and what the bandit hears and does while he stands below.   [st]
import { it } from 'vitest';
import { Rng } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { newWayAsker, wayOnFoot } from '../shared/wayOnFoot';
import { gentlePlanner, GRID, isPartial } from './groundPath';
import { setupReal, spawn } from './testkit';
const f = (n) => n.toFixed(2), W = (q) => `(${f(q.x)}, ${f(q.y)}, ${f(q.z)})`;
it('two places', () => {
  const lv = buildJourney(1), ph = new PhysicsWorld(lv), foes = lv.spawns.enemies, rng = new Rng(4711), g = (x, z, over) => ph.groundHeight(x, z, over).y;
  const rest = (x, z) => { const o = ph.terrainHeight(x, z) + 1; return { x, y: Math.max(...[[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => g(x + i * 0.34, z + j * 0.34, o))) + 0.01, z }; };
  const spots = []; let tried = 0;
  while (spots.length < 1500 && tried++ < 60000) { const e = foes[Math.floor(rng.range(0, foes.length - 1e-6))].pos, a = rng.range(0, Math.PI * 2), r = rng.range(2, 28), q = rest(e.x + Math.sin(a) * r, e.z + Math.cos(a) * r); if (q.y - ph.terrainHeight(q.x, q.z) > 0.15 && !ph.waterAt(q.x, q.z)) spots.push(q); }
  const r2 = new Rng(99), pairs = spots.map((q) => { const a = r2.range(0, Math.PI * 2), d = r2.range(6, 20); return [q, rest(q.x + Math.sin(a) * d, q.z + Math.cos(a) * d)]; });
  const at = (x, z) => pairs.find(([q]) => Math.abs(q.x - x) < 0.06 && Math.abs(q.z - z) < 0.06);
  const lay = (name, [q, to], drop) => {
    const rise = drop + 0.1, i0 = Math.round(q.x / GRID.cell), j0 = Math.round(q.z / GRID.cell);
    console.log(`[st] ${name}: from ${W(q)}, ground under the middle ${f(ph.terrainHeight(q.x, q.z))}, slope ${ph.terrain.slopeDeg(q.x, q.z).toFixed(0)}, to ${W(to)}, drop ${drop}, check ${f(rise)}`);
    for (const rule of [false, true]) {
      const p = gentlePlanner(ph, 0.35, 1.7, drop); if (!rule) p.restsOnSlope = () => null;
      const r = p.path(q, to, 1), cells = [];
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const c = p.cell(i0 + i, j0 + j); cells.push(`${i},${j} ${c.ok ? '' : 'NO '}${f(c.y)}`); }
      if (!rule) console.log(`[st]    cells round the start: ${cells.join(' | ')}`);
      const list = Array.isArray(r) ? r : isPartial(r) ? r.partial : [], w = wayOnFoot(newWayAsker(), { path: () => (Array.isArray(r) ? r : isPartial(r) ? 'unproven' : 'none') }, q, to, 0, rise);
      let y = q.y; const pts = [...list, to].map((v) => { const d = v.y - y; y = v.y; return `${W(v)} ${d >= 0 ? '+' : ''}${f(d)}${Math.abs(d) > rise ? ' <<< TOO MUCH' : ''}`; });
      console.log(`[st]    ${rule ? 'with the rule' : 'from the feet'}: planner ${Array.isArray(r) ? `way of ${r.length}` : isPartial(r) ? 'partial' : 'NULL'}, expanded ${p.lastExpanded}, wayOnFoot ${Array.isArray(w) ? 'way' : w}; ${pts.join(' ')}`);
    }
  };
  lay('LOST on the way home', at(40.6, -388.8), 1.5); lay('the same with a bandit\'s way up', at(40.6, -388.8), GRID.maxRise);
  const [q, to] = at(69.8, -62.5); lay('NOT WALKED', [q, to], GRID.maxRise);
  const w = setupReal([spawn(900, to, Math.atan2(q.x - to.x, q.z - to.z))], q, lv, 0, { autoRespawn: false }), p = w.player, b = w.bandits()[0]; let n = 0, last = '';
  const step = () => { Object.assign(p.pos, q); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); p.health.hp = p.health.max; p.health.invuln = 5; if (n++ % 30 === 0) b.relay(w.ctx(), { ...q }, w.sim.time); w.step(); };
  step(); b.notice(w.ctx(), { ...q }, 'group');
  for (let i = 1; i <= 25 * 60; i++) { step(); const s = `way ${b.way ? 'YES' : 'no'}, asking ${b.wayAsk.held ? 'yes' : 'no'}, refused ${b.wayRefused ? `at ${W(b.wayRefused.at)}` : 'no'}, ${q.y - b.pos.y > 1.6 ? 'more than 1.6 below' : 'within 1.6'}, ${b.debug().action}`; if (s !== last && i < 1500) console.log(`[st]    t ${f(i / 60)} he at ${W(b.pos)}, ${f(q.y - b.pos.y)} below: ${s}`); last = s; }
}, 0);
