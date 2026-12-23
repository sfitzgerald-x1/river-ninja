// @ts-nocheck
// PROOF ONLY, never to be merged: decent 6 and 113 on the journey's fort, without and with the King's second look: does he stand idle, does anybody hit without a warning? (zzSix without its slow dump of what they remember)
import { it } from 'vitest';
import { GateController } from '../../core/gates';
import { buildJourney } from '../../world/ascent/journey';
import { fight } from './bots';
import { BENCH_OF } from './fortBench';
import { isKing, KING_FOOTING } from './king';
BENCH_OF.build = () => buildJourney(1);
const say = (s) => console.log(`[six] ${s}`), f = (n) => (typeof n === 'number' ? n.toFixed(3) : String(n)), W = (p) => (p ? `(${f(p.x)}, ${f(p.y)}, ${f(p.z)})` : '-');
it('six, lean', () => {
  for (const s of [6, 113]) {
    let n = 0;
    for (const on of [false, true]) {
      KING_FOOTING.on = on; KING_FOOTING.caught.length = 0; n = 0; let gates = null, known = 0, hooked = false, idle = { at: null, t: 0, worst: 0, when: 0, where: null }, hits = 0, bare = []; const told2 = new Map();
      try {
        fight('decent', s, { camp: 'fort', maxTime: 180, onStep: (w) => {
          (gates ??= new GateController(w.sim, { swing: true })).step();
          const k = w.sim.actors.find(isKing), now = w.sim.time;
          if (!hooked) { hooked = true; w.sim.events.on('enemyTelegraph', (e) => told2.set(e.enemyId, w.sim.time)); w.sim.events.on('hit', (e) => { if (e.targetId !== w.player.id) return; hits++; const t = told2.get(e.attackerId); if (t === undefined || w.sim.time - t > 4) bare.push(`${e.kind} by ${e.attackerId} at ${f(w.sim.time)} s, last warning ${t === undefined ? 'none' : `${f(w.sim.time - t)} s before`}`); }); }
          if (k) { const d = Math.hypot(k.pos.x - w.player.pos.x, k.pos.z - w.player.pos.z); if (!idle.at || Math.hypot(k.pos.x - idle.at.x, k.pos.z - idle.at.z) >= 0.5 || !['approach', 'hold'].includes(k.currentState())) { idle.at = { ...k.pos }; idle.t = now; } else if (now - idle.t > idle.worst) Object.assign(idle, { worst: now - idle.t, when: now, where: { ...k.pos } }); }
          if (on && k && KING_FOOTING.caught.length > known) { known = KING_FOOTING.caught.length; say(`decent/${s} ${KING_FOOTING.caught[known - 1]}; King ${W(k.pos)} ${k.currentState()}, player ${W(w.player.pos)}, his look ${JSON.stringify(k.looks).slice(0, 700)}`); }
          n++;
        } });
        say(`decent/${s} ${on ? 'WITH' : 'WITHOUT'} the second look: the King's longest stand without a strike, at any distance ${f(idle.worst)} s (until ${f(idle.when)} s at ${W(idle.where)}); hits on the player ${hits}, WITHOUT A WARNING in the 4 s before ${bare.length} ${bare.slice(0, 5).join(' | ')}`);
      } catch (e) { say(`decent/${s} ERROR ${String(e.message).slice(0, 300)}`); }
    }
  }
  KING_FOOTING.on = true;
}, 0);
