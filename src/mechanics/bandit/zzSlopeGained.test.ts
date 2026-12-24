// @ts-nocheck
// PROOF ONLY, never to be merged: every way the slope's start GAINS among the 1,500 places of zzSlopeCount (the same places, the same goals): what is under both its ends, and does a real bandit who asks from the
// goal's end walk it and arrive at the player? With the rule and without it, for he may get there anyhow; `way`: s he was on a way his map gave him.   [sg]
import { it } from 'vitest';
import { Rng } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { newWayAsker, wayOnFoot } from '../shared/wayOnFoot';
import { gentlePlanner, GRID, GroundPlanner, isPartial } from './groundPath';
import { setupReal, spawn } from './testkit';
const f = (n) => n.toFixed(1), W = (q) => `(${f(q.x)}, ${q.y.toFixed(2)}, ${f(q.z)})`;
it('the ways gained', () => {
  const lv = buildJourney(1), ph = new PhysicsWorld(lv), foes = lv.spawns.enemies, rng = new Rng(4711);
  const g = (x, z, over) => ph.groundHeight(x, z, over), C = [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]];
  const rest = (x, z) => { const o = ph.terrainHeight(x, z) + 1; return { x, y: Math.max(...C.map(([i, j]) => g(x + i * 0.34, z + j * 0.34, o).y)) + 0.01, z }; };
  const under = (q) => { const built = C.some(([i, j]) => { const s = g(q.x + i * 0.34, q.z + j * 0.34, q.y + 0.05); return s.solid && s.y > q.y - 0.1; }), deg = ph.terrain.slopeDeg(q.x, q.z); return { built, deg, text: built ? 'BUILT' : deg < 10 ? `level (${deg.toFixed(0)})` : `slope ${deg.toFixed(0)}` }; };
  const spots = []; let tried = 0;
  while (spots.length < 1500 && tried++ < 60000) { const e = foes[Math.floor(rng.range(0, foes.length - 1e-6))].pos, a = rng.range(0, Math.PI * 2), r = rng.range(2, 28), q = rest(e.x + Math.sin(a) * r, e.z + Math.cos(a) * r); if (q.y - ph.terrainHeight(q.x, q.z) > 0.15 && !ph.waterAt(q.x, q.z)) spots.push(q); }
  const found = new Map();
  for (const [who, mk] of [['bandit up', () => gentlePlanner(ph, 0.35, 1.7, GRID.maxRise)], ['bandit home', () => gentlePlanner(ph, 0.35, 1.7, 1.5)], ['lieutenant', () => new GroundPlanner(ph, 0.35, 1.7, GRID.maxRise)], ['knight', () => gentlePlanner(ph, 0.5, 2.05, 0.45)]]) {
    const now = mk(), was = mk(); was.restsOnSlope = () => null; const rise = (who === 'bandit home' ? 1.5 : GRID.maxRise) + 0.1, r2 = new Rng(99), n = { all: 0, slope: 0, level: 0, built: 0 };
    const ask = (p, a, b) => Array.isArray(wayOnFoot(newWayAsker(), { path: (x, y) => { const q = p.path(x, y, 1); return isPartial(q) ? 'unproven' : (q ?? 'none'); } }, a, b, 0, rise));
    for (const q of spots) {
      const a = r2.range(0, Math.PI * 2), d = r2.range(6, 20), to = rest(q.x + Math.sin(a) * d, q.z + Math.cos(a) * d);
      if (ask(was, q, to) || !ask(now, q, to)) continue;
      const s = under(q); n.all++; n[s.built ? 'built' : s.deg < 10 ? 'level' : 'slope']++;
      const key = `${W(q)} ${W(to)}`; if (!found.has(key)) found.set(key, { q, to, who: [] }); found.get(key).who.push(who);
    }
    console.log(`[sg] ${who}: ${n.all} gained; the player at their start stands on a slope ${n.slope}, on level ground ${n.level}, on something built ${n.built}`);
  }
  const list = [...found.values()].sort((a, b) => under(b.q).deg - under(a.q).deg), sum = { walked: 0, there: 0, thereWithout: 0, byWay: 0 };
  for (const { q, to, who } of list) {
    const run = (rule) => {
      const keep = GroundPlanner.prototype.restsOnSlope; if (!rule) GroundPlanner.prototype.restsOnSlope = () => null;
      try {
        const w = setupReal([spawn(900, to, Math.atan2(q.x - to.x, q.z - to.z))], q, lv, 0, { autoRespawn: false }), p = w.player, b = w.bandits()[0]; let n = 0, near = Infinity, t = Infinity, way = 0;
        const step = () => { Object.assign(p.pos, q); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); p.health.hp = p.health.max; p.health.invuln = 5; if (n++ % 30 === 0) b.relay(w.ctx(), { ...q }, w.sim.time); w.step(); };
        step(); b.notice(w.ctx(), { ...q }, 'group');
        for (let i = 1; i <= 25 * 60 && t === Infinity; i++) { step(); if (b.way) way++; const d = Math.hypot(b.pos.x - q.x, b.pos.z - q.z); near = Math.min(near, d); if (d <= 2.2 && q.y - b.pos.y <= 1.6) t = i / 60; }
        return { t, near, way: way / 60, at: W(b.pos) };
      } finally { GroundPlanner.prototype.restsOnSlope = keep; }
    };
    const bandits = who.includes('bandit up') || who.includes('lieutenant'), a = run(true), z = run(false), say = (r) => `${r.t === Infinity ? `NOT THERE in 25 s, nearest ${f(r.near)} m, ends at ${r.at}` : `there after ${f(r.t)} s`}, on a way ${f(r.way)} s`;
    if (bandits) { sum.walked++; if (a.t < Infinity) sum.there++; if (z.t < Infinity) sum.thereWithout++; if (a.way > 0) sum.byWay++; }
    console.log(`[sg] player ${W(q)} on ${under(q).text}, bandit from ${W(to)} on ${under(to).text}, ${(q.y - to.y).toFixed(1)} m up; gained by ${who.join(', ')} | with the rule: ${say(a)} | without: ${say(z)}`);
  }
  console.log(`[sg] SUM of the ways gained by a bandit on his way up or the lieutenant's map: ${JSON.stringify(sum)}`);
}, 0);
