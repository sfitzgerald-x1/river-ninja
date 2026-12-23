// @ts-nocheck
// PROOF ONLY, never to be merged. For Perf (c893754e): what does ONE step's search cost, everybody together, while the King and all his men are after a player who is somewhere else round the
// fort every 2 s? Thread CPU time beside the clock. The bandits' limit (GRID.askWork) off and on, two rounds in turn after a throwaway one.
import { it } from 'vitest';
import { GateController } from '../../core/gates';
import { scriptedInput } from '../../core/input';
import { buildJourney } from '../../world/ascent/journey';
import { GRID, gentlePlanner, GroundPlanner, PENDING } from './groundPath';
import { setupReal } from './kingkit';
// …and SIX BANDITS on their way home, whom the limit is for: each asks on every step, from one of the places to another, and starts the next question as soon as he has his answer
const PLACES = [[0, -113], [-28, -140], [21, -140], [-10, -115.7], [8, -110], [22, -124], [0, -148], [-28, -118], [20, -156], [-20, -112]], S = 40, f = (n) => n.toFixed(2);
it('ask all', () => {
  const base = buildJourney(1), king = base.spawns.enemies.find((e) => e.boss === 'banditKing'), P = GroundPlanner.prototype, real = { path: P.path, warm: P.warm }, limit = GRID.askWork;
  base.spawns.enemies = base.spawns.enemies.filter((e) => e.groupId === king.groupId || e.fortId === king.fortId || (e.class === 'bandit' && Math.hypot(e.pos.x - king.pos.x, e.pos.z - king.pos.z) < 60));
  let cpu = 0, clock = 0, who = null, warm = 0, at = null;
  const meter = (name) => function (...a) { if (name === 'path' && a[3] !== undefined && a[3] !== null) at = a[3]; const c = process.threadCpuUsage(), t = performance.now(), r = real[name].apply(this, a); clock += performance.now() - t; const d = process.threadCpuUsage(c); cpu += (d.user + d.system) / 1000; who?.add(name === 'warm' ? 'warm' : `${this.radius > 0.6 ? 'King' : 'man'}${this.footing ? '+' : ''}${this.gentle ? '~' : ''}`); if (name === 'warm') warm++; return r; };
  P.path = meter('path'); P.warm = meter('warm');
  try {
    for (const [round, on] of [['throwaway', true], ['1', false], ['1', true], ['2', true], ['2', false]]) {
      GRID.askWork = on ? limit : Infinity;
      const w = setupReal(base.spawns.enemies.map((e) => ({ ...e })), { x: 0, y: king.pos.y, z: -148 }, structuredClone(base), 0, { henchmen: true, check: false }), p = w.player, k = w.king(), ph = w.sim.physics, gates = new GateController(w.sim, { swing: true }), rows = [], G = ([x, z]) => ({ x, y: ph.groundHeight(x, z, 6.6).y + 0.01, z });
      const six = Array.from({ length: 6 }, (_, n) => ({ g: gentlePlanner(ph, 0.35, 1.7, 1.5), n, k: n, t: 0 })), waits = [];
      const asks = () => { for (const q of six) { q.t++; const r = q.g.path(G(PLACES[q.k % 10]), G(PLACES[(q.k * 3 + 1 + q.n) % 10]), 1, at ?? w.sim.time); if (r !== PENDING) { waits.push(q.t); q.t = 0; q.k += 7; } } };
      const step = ([x, z]) => { Object.assign(p.pos, { x, y: ph.groundHeight(x, z, 6.6).y + 0.01, z }); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); p.health.hp = p.health.max; gates.step(); w.step(scriptedInput([], [], [], 0)); };
      for (let i = 0; i < 180; i++) step([0, -148]);
      for (let i = 0; i < S * 60; i++) { cpu = clock = 0; who = new Set(); at = null; step(PLACES[Math.floor(i / 120) % PLACES.length]); asks(); rows.push({ i, cpu, clock, who: [...who] }); }
      const s = [...rows].sort((a, b) => b.cpu - a.cpu), c = [...rows].sort((a, b) => b.clock - a.clock), all = rows.filter((q) => q.who.some((v) => v.startsWith('King')) && q.who.includes('man~'));
      console.log(`[askall] round ${round}, limit ${on ? limit : 'OFF'}: ${k.henchmenList().length} men; the six got ${waits.length} answers, longest wait ${Math.max(...waits)} steps; CPU dearest ${s.slice(0, 5).map((q) => `${f(q.cpu)} (${q.who.join(' ')}, step ${q.i})`).join(', ')} ms; over 3 ms ${rows.filter((q) => q.cpu > 3).length}, over 8 ms ${rows.filter((q) => q.cpu > 8).length} of ${rows.length} | clock dearest ${f(c[0].clock)}, over 3 ms ${rows.filter((q) => q.clock > 3).length}, over 8 ms ${rows.filter((q) => q.clock > 8).length} | King and the six on one step ${all.length} times, dearest ${f(Math.max(0, ...all.map((q) => q.cpu)))} ms CPU | King engaged ${k.bossInfo().engaged}`);
    }
  } finally { Object.assign(P, real); GRID.askWork = limit; }
}, 0);
