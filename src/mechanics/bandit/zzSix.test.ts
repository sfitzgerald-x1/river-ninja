// @ts-nocheck
// PROOF ONLY, never to be merged: decent 6 and 113 on the journey's fort, without and with the King's second look: what does he (or a man of his) first REMEMBER differently?
import { it } from 'vitest';
import { GateController } from '../../core/gates';
import { buildJourney } from '../../world/ascent/journey';
import { fight } from './bots';
import { BENCH_OF } from './fortBench';
import { isKing, KING_FOOTING } from './king';
BENCH_OF.build = () => buildJourney(1);
const say = (s) => console.log(`[six] ${s}`), f = (n) => (typeof n === 'number' ? n.toFixed(3) : String(n)), W = (p) => (p ? `(${f(p.x)}, ${f(p.y)}, ${f(p.z)})` : '-');
const SKIP = new Set(['looks', 'steep', 'planSteep', 'planner', 'henchPlanner', 'henchmen']);
/** everything he remembers, as text by name (no actors, no planners, nothing of the second look itself) */
function mind(a) {
  const o = {};
  for (const [k, v] of Object.entries(a)) {
    if (SKIP.has(k)) continue;
    if (v === null || ['number', 'string', 'boolean', 'undefined'].includes(typeof v)) o[k] = String(v);
    else if (Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype) { try { const t = JSON.stringify(v, (q, x) => (x && typeof x === 'object' && x.sim ? undefined : x)); if (t.length < 3000) o[k] = t; } catch { /* a ring: not compared */ } }
  }
  const p = a.planner; if (p) { o['planner.excluded'] = JSON.stringify(p.excluded ?? null); o['planner.opens'] = String(p.opens?.length ?? '-'); }
  return o;
}
it('six', () => {
  for (const s of [6, 113]) {
    const log = []; let n = 0, told = 0; const seen = new Set();
    for (const on of [false, true]) {
      KING_FOOTING.on = on; KING_FOOTING.caught.length = 0; n = 0; let gates = null, known = 0, hooked = false, idle = { at: null, t: 0, worst: 0, when: 0, where: null }, hits = 0, bare = []; const told2 = new Map();
      try {
        fight('decent', s, { camp: 'fort', maxTime: 180, onStep: (w) => {
          (gates ??= new GateController(w.sim, { swing: true })).step();
          const k = w.sim.actors.find(isKing), now = w.sim.time;
          if (!hooked) { hooked = true; w.sim.events.on('enemyTelegraph', (e) => told2.set(e.enemyId, w.sim.time)); w.sim.events.on('hit', (e) => { if (e.targetId !== w.player.id) return; hits++; const t = told2.get(e.attackerId); if (t === undefined || w.sim.time - t > 4) bare.push(`${e.kind} by ${e.attackerId} at ${f(w.sim.time)} s, last warning ${t === undefined ? 'none' : `${f(w.sim.time - t)} s before`}`); }); }
          if (k) { const d = Math.hypot(k.pos.x - w.player.pos.x, k.pos.z - w.player.pos.z); if (!idle.at || Math.hypot(k.pos.x - idle.at.x, k.pos.z - idle.at.z) >= 0.5 || !['approach', 'hold'].includes(k.currentState()) || d <= 3.5) { idle.at = { ...k.pos }; idle.t = now; } else if (now - idle.t > idle.worst) Object.assign(idle, { worst: now - idle.t, when: now, where: { ...k.pos } }); }
          const row = k ? [['King', mind(k)], ...k.henchmenList().map((m) => [`man ${m.id}`, mind(m)])] : [];
          if (!on) log.push(row);
          else if (log[n]) {
            row.forEach(([who, m], i) => { const old = log[n][i]?.[1]; if (!old) return; for (const key of Object.keys({ ...old, ...m })) if (old[key] !== m[key] && !seen.has(`${who}.${key}`) && told < 60) { seen.add(`${who}.${key}`); told++; say(`decent/${s} step ${n} (${f(w.sim.time)} s) ${who}.${key}: without ${String(old[key]).slice(0, 260)} | with ${String(m[key]).slice(0, 260)}`); } });
          }
          if (on && k && KING_FOOTING.caught.length > known) { known = KING_FOOTING.caught.length; say(`decent/${s} ${KING_FOOTING.caught[known - 1]}; King ${W(k.pos)} ${k.currentState()}, player ${W(w.player.pos)}, his look ${JSON.stringify(k.looks).slice(0, 700)}`); }
          n++;
        } });
        say(`decent/${s} ${on ? 'WITH' : 'WITHOUT'} the second look: the King's longest stand without a strike, over 3.5 m from the player ${f(idle.worst)} s (until ${f(idle.when)} s at ${W(idle.where)}); hits on the player ${hits}, WITHOUT A WARNING in the 4 s before ${bare.length} ${bare.slice(0, 5).join(' | ')}`);
      } catch (e) { say(`decent/${s} ERROR ${String(e.message).slice(0, 300)}`); }
    }
    say(`decent/${s}: ${told} memories differ within the replay`);
  }
  KING_FOOTING.on = true;
}, 0);
