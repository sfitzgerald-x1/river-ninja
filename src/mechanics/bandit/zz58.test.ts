// @ts-nocheck
// PROOF ONLY, never to be merged: decent seed 58 on his fort: why does the King stand still with the new planner?
import { it } from 'vitest';
import { fight } from './bots';
import { GRID, GroundPlanner, isPartial } from './groundPath';
import { isKing, KING_FOOTING, KING_H, KING_R } from './king';
import { BANDIT_KING } from '../shared/tuning';
it('58', () => {
  const f = (n) => (n ?? NaN).toFixed(2), W = (p) => (p ? `(${f(p.x)}, ${f(p.y)}, ${f(p.z)})` : '-');
  for (const on of [false, true]) {
    KING_FOOTING.on = on; let next = 81, P = null, last = null;
    try {
      const r = fight('decent', 58, { camp: 'fort', maxTime: 180, onStep: (w) => {
        const k = w.sim.actors.find(isKing), p = w.player, t = w.sim.time; if (!k || t < next) return; next += t < 92 ? 0.5 : 8;
        P ??= [false, true].map((o) => new GroundPlanner(w.sim.physics, KING_R, KING_H, BANDIT_KING.walkMaxDrop, BANDIT_KING.pursuit.wadeDepth, GRID.deckAbove, o));
        const way = (q, dy) => { const v = q.path(k.pos, p.pos, dy); return v === null ? 'NONE' : isPartial(v) ? `partial ${(v.partial ?? []).length}` : `${v.length}: ${v.slice(0, 4).map(W).join(' ')}`; };
        const c = (q) => { const i = Math.round(k.pos.x / GRID.cell), j = Math.round(k.pos.z / GRID.cell); q.cell(i, j); const s = q.cell(i, j); return `${s.ok ? (s.foot ? 'FOOT' : 'ok') : 'no'} y ${f(s.y)}`; };
        console.log(`[58] ${on ? 'NEW' : 'today'} ${f(t)} s: ${k.currentState()} at ${W(k.pos)} vel ${f(Math.hypot(k.vel.x, k.vel.z))} wish ${f(Math.hypot(k.wish?.x ?? 0, k.wish?.z ?? 0))} cannotReach ${k.cannotReach()} | player ${W(p.pos)} hp ${p.health.hp} | his cell today ${c(P[0])}, new ${c(P[1])} | plan ${k.plan ? `${f(k.plan.at)} to ${W(k.plan.goal)}: ${k.plan.path ? `${k.plan.path.length}: ${k.plan.path.slice(0, 4).map(W).join(' ')}` : 'none'}` : '-'} full ${k.planFull} stallTurn ${k.stallTurn} camp ${JSON.stringify(k.campProg)} pursuit ${JSON.stringify(k.pursuitProg)} passed ${(k.passed ?? []).map(W).join(' ')} | way today ${way(P[0], 1.2)} | new ${way(P[1], 1.2)}`);
        const flat = Object.fromEntries(Object.entries(k).filter(([, v]) => ['number', 'string', 'boolean'].includes(typeof v))); if (on && t > 88 && last) console.log(`[58]   moved fields: ${Object.keys(flat).filter((q) => flat[q] !== last[q]).map((q) => `${q}=${typeof flat[q] === 'number' ? f(flat[q]) : flat[q]}`).join(' ').slice(0, 500)}`); last = flat;
      } }); console.log(`[58] ${on ? 'NEW' : 'today'} END won ${r.won} died ${r.died} t ${f(r.t)}`);
    } catch (e) { console.log(`[58] ERROR ${String(e.message).slice(0, 900)}`); } finally { KING_FOOTING.on = true; }
  }
}, 0);
