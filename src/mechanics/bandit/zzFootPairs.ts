// @ts-nocheck
// PROOF ONLY, never to be merged: the Bandit King's fights with his planner as on main and with the second look at his footing, in one version, compared step by step.
//   [pair] CONTROL  the two planners really differ in the bench of these fights: how many places the new one adds (and that it takes none)
//   [pair] FIGHT    identical, or the first step that differs, whose place it is, where he and the player stood, and both results
import { GateController } from '../../core/gates';
import { PhysicsWorld } from '../../core/physics';
import { fight } from './bots';
import { fortBenchLevel } from './fortBench';
import { GRID, GroundPlanner } from './groundPath';
import { KING_FOOTING, KING_H, KING_R } from './king';
import { BANDIT_KING } from '../shared/tuning';
const say = (s) => console.log(`[pair] ${s}`), f = (n) => n.toFixed(2), W = (p) => `(${f(p.x)}, ${f(p.y)}, ${f(p.z)})`;
const side = (on, act) => { const was = KING_FOOTING.on; KING_FOOTING.on = on; try { return act(); } finally { KING_FOOTING.on = was; } };
export function control(name) {
  const ph = new PhysicsWorld(fortBenchLevel()), P = [false, true].map((on) => new GroundPlanner(ph, KING_R, KING_H, BANDIT_KING.walkMaxDrop, BANDIT_KING.pursuit.wadeDepth, GRID.deckAbove, on));
  let add = 0, less = 0, near = 0; const ex = [];
  for (let i = -60; i <= 60; i++) for (let j = -60; j <= 60; j++) { const [a, b] = P.map((p) => p.cell(i, j)); if (a.ok && (!b.ok || a.x !== b.x || a.y !== b.y || a.z !== b.z)) less++; if (!a.ok && b.ok) { add++; if (Math.hypot(b.x, b.z) < 40) { near++; if (ex.length < 6) ex.push(W(b)); } } }
  say(`CONTROL ${name}: within 90 m of his court the new planner adds ${add} places (${near} within 40 m: ${ex.join(' ')}), and changes or takes ${less}`);
  return { add, less };
}
export function pairs(name, camp, kinds, leaves = false) {
  const sum = { same: 0, held: 0, other: [], diff: [], won: [0, 0], stuns: [0, 0], lost: [0, 0], n: 0, asked: 0 };
  const one = (kind, s, on) => side(on, () => {
    KING_FOOTING.caught.length = 0; const tr = []; let r = null, err = '', gates = null, hearts = 0;
    try {
      r = fight(kind, s, { ...(camp ? { camp } : {}), maxTime: 180, onStep: (w) => {
        if (leaves) (gates ??= new GateController(w.sim, { swing: true })).step();
        const row = []; for (const a of w.sim.actors) row.push(a.id, a.pos.x, a.pos.y, a.pos.z, a.yaw, a.hp?.() ?? 0);
        tr.push(row); hearts = w.player.health.hp;
      } });
    } catch (e) { err = String(e.message).slice(0, 120); }
    return { tr, r, caught: [...KING_FOOTING.caught], line: r ? `${r.won ? 'W' : r.died ? 'D' : 'T'} t ${r.t.toFixed(1)} lost ${r.pipsLost} left ${hearts} stuns ${r.wallStuns}` : `ERROR ${err}` };
  });
  for (const [kind, n] of kinds) for (let s = 1; s <= n; s++) {
    const [a, b] = [one(kind, s, false), one(kind, s, true)]; sum.n++;
    if (a.caught.length) sum.held++; [a, b].forEach((q, i) => { if (q.r) { sum.won[i] += q.r.won ? 1 : 0; sum.stuns[i] += q.r.wallStuns; sum.lost[i] += q.r.pipsLost; } });
    let k = a.tr.findIndex((row, i) => { const o = b.tr[i]; return !o || row.length !== o.length || row.some((v, j) => v !== o[j]); }); if (k < 0 && a.tr.length !== b.tr.length) k = a.tr.length;
    if (k < 0 && a.line === b.line && a.r) { sum.same++; say(`FIGHT ${name}/${kind}/${s} identical | ${a.line} (${a.tr.length} steps)`); continue; }
    sum.diff.push(`${kind}/${s}`);
    const A = a.tr[k] ?? [], B = b.tr[k] ?? [], j = A.findIndex((v, i) => v !== B[i]), who = j < 0 ? '-' : A[j - (j % 6)], at = (T, id) => { const i = T.findIndex((v, q) => q % 6 === 0 && v === id); return i < 0 ? '-' : `(${f(T[i + 1])}, ${f(T[i + 2])}, ${f(T[i + 3])})`; };
    say(`FIGHT ${name}/${kind}/${s} DIFFERS from step ${k} (${(k / 60).toFixed(2)} s): actor ${who}, ${['id', 'x', 'y', 'z', 'yaw', 'health'][j % 6]}, today ${at(A, who)}, with it ${at(B, who)}; first actor (the player) at ${at(A, A[0])} | today ${a.line} | with it ${b.line} | MAIN's KING CAUGHT on a detour: ${a.caught.length ? a.caught.slice(0, 5).join(', ') : 'NO'}; with the change: ${b.caught.slice(0, 5).join(', ') || 'no'}`); if (!a.caught.length) sum.other.push(`${kind}/${s}`);
  }
  say(`SUM ${name}: identical ${sum.same} of ${sum.n}; won ${sum.won.join(' -> ')}, hearts lost ${sum.lost.join(' -> ')}, stuns ${sum.stuns.join(' -> ')}; differing: ${sum.diff.join(' ') || 'none'}; main's King caught over 4 s in ${sum.held} fights; DIFFERING ALTHOUGH HE WAS NOT: ${sum.other.join(' ') || 'none'}`);
}
