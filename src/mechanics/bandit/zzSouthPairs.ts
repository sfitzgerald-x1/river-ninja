// @ts-nocheck
// PROOF ONLY, never to be merged: the Bandit King's fights before and with the King's whole southern cure, in one version, compared step by step.
//   [pair] FIGHT    identical, or the first step that differs, both results, when one of the two was used
//   [pair] SUM      every differing fight by name; BAR: the lead's (14f12832), fixed before the run
import { GateController } from '../../core/gates';
import { fight } from './bots';
import { KING_SOUTH as KING_BANK } from './king';
const say = (s) => console.log(`[pair] ${s}`), f = (n) => n.toFixed(2), W = (p) => `(${f(p.x)}, ${f(p.y)}, ${f(p.z)})`;
const side = (on, act) => { const was = KING_BANK.on; KING_BANK.on = on; try { return act(); } finally { KING_BANK.on = was; } };
export function pairs(name, camp, kinds, leaves = false) {
  const all = {}, med = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : NaN), mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const sum = { over: [], same: 0, used: 0, other: [], diff: [], won: [0, 0], struck: [0, 0], high: [0, 0], stuns: [0, 0], lost: [0, 0], n: 0, asked: 0 };
  const one = (kind, s, on) => side(on, () => {
    KING_BANK.here = KING_BANK.reached = KING_BANK.hung = KING_BANK.struck = KING_BANK.high = 0; const began = performance.now(), tr = []; let r = null, err = '', gates = null, hearts = 0;
    try {
      r = fight(kind, s, { ...(camp ? { camp } : {}), maxTime: 180, onStep: (w) => {
        if (performance.now() - began > 120_000) throw new Error(`a fight of over 120 s on the clock, at ${w.sim.time.toFixed(1)} s of it`);
        if (leaves) (gates ??= new GateController(w.sim, { swing: true })).step();
        const row = []; for (const a of w.sim.actors) row.push(a.id, a.pos.x, a.pos.y, a.pos.z, a.yaw, a.hp?.() ?? 0);
        tr.push(row); hearts = w.player.health.hp;
      } });
    } catch (e) { err = String(e.message).slice(0, 120); }
    return { tr, r, caught: KING_BANK.here + KING_BANK.reached + KING_BANK.hung ? [`from here ${KING_BANK.here}, reached ${KING_BANK.reached}, hung ${KING_BANK.hung}`] : [], struck: KING_BANK.struck, high: KING_BANK.high, line: r ? `${r.won ? 'W' : r.died ? 'D' : 'T'} t ${r.t.toFixed(1)} lost ${r.pipsLost} left ${hearts} stuns ${r.wallStuns}` : `ERROR ${err}` };
  });
  for (const [kind, n, from = 1] of kinds) for (let s = from; s <= n; s++) {
    const clock = performance.now(); say(`START ${name}/${kind}/${s}`);
    const [a, b] = [one(kind, s, false), one(kind, s, true)]; sum.n++; ((all[kind] ??= [[], []])[0]).push(a.r), all[kind][1].push(b.r);
    [a, b].forEach((q, i) => { sum.struck[i] += q.struck; sum.high[i] += q.high; }); if (b.caught.length) { sum.used++; say(`PLAY ${name}/${kind}/${s}: ${b.caught[0]}`); } [a, b].forEach((q, i) => { if (q.r) { sum.won[i] += q.r.won ? 1 : 0; sum.stuns[i] += q.r.wallStuns; sum.lost[i] += q.r.pipsLost; } });
    let k = a.tr.findIndex((row, i) => { const o = b.tr[i]; return !o || row.length !== o.length || row.some((v, j) => v !== o[j]); }); if (k < 0 && a.tr.length !== b.tr.length) k = a.tr.length;
    if (k < 0 && a.line === b.line && a.r) { sum.same++; say(`FIGHT ${name}/${kind}/${s} identical | ${a.line} (${a.tr.length} steps, ${((performance.now() - clock) / 1000).toFixed(1)} s on the clock)`); continue; }
    sum.diff.push(`${kind}/${s}`);
    const A = a.tr[k] ?? [], B = b.tr[k] ?? [], j = A.findIndex((v, i) => v !== B[i]), who = j < 0 ? '-' : A[j - (j % 6)], at = (T, id) => { const i = T.findIndex((v, q) => q % 6 === 0 && v === id); return i < 0 ? '-' : `(${f(T[i + 1])}, ${f(T[i + 2])}, ${f(T[i + 3])})`; };
    say(`FIGHT ${name}/${kind}/${s} DIFFERS from step ${k} (${(k / 60).toFixed(2)} s): actor ${who}, ${['id', 'x', 'y', 'z', 'yaw', 'health'][j % 6]}, today ${at(A, who)}, with it ${at(B, who)}; first actor (the player) at ${at(A, A[0])} | today ${a.line} | with it ${b.line} | without: ${a.caught.slice(0, 4).join(', ') || '-'}; held: ${b.caught.slice(0, 6).join(', ') || '-'} | ${((performance.now() - clock) / 1000).toFixed(1)} s on the clock`); sum.other.push(`${kind}/${s}`);
  }
for (const kind of Object.keys(all)) {
    const [A, B] = all[kind].map((q) => q.filter(Boolean)), W = (q) => q.filter((r) => r.won), few = W(A).length - W(B).length, hearts = mean(B.map((r) => r.pipsLost)) - mean(A.map((r) => r.pipsLost)), len = med(W(B).map((r) => r.t)) / med(W(A).map((r) => r.t)) - 1, most = kind === 'decent' ? 6 : 2;
    if (few > most) sum.over.push(`${kind} wins`); if (kind === 'decent' && hearts > 0.5) sum.over.push(`${kind} hearts`); if (kind === 'decent' && len > 0.15) sum.over.push(`${kind} length`); if (A.length !== B.length || A.length !== all[kind][0].length) sum.over.push(`${kind} errors`);
    say(`BAR ${name}/${kind}: won ${W(A).length} -> ${W(B).length} of ${B.length}: ${few} fewer (at most ${most}) ${few > most ? 'OVER' : 'ok'}; mean hearts lost ${hearts >= 0 ? '+' : ''}${hearts.toFixed(2)} (decent at most +0.50) ${kind === 'decent' && hearts > 0.5 ? 'OVER' : 'ok'}; a won fight's median length ${(100 * len).toFixed(1)} % (decent at most +15) ${kind === 'decent' && len > 0.15 ? 'OVER' : 'ok'}`);
  }
  say(`SUM ${name}: identical ${sum.same} of ${sum.n}; won ${sum.won.join(' -> ')}, hearts lost ${sum.lost.join(' -> ')}, stuns ${sum.stuns.join(' -> ')}; differing: ${sum.diff.join(' ') || 'none'}; one of the three came into play in ${sum.used} fights; points struck off today ${sum.struck[0]}, ${sum.high[0]} of them over 1 m above or below him; with it ${sum.struck[1]}, ${sum.high[1]}`);
  return sum;
}
