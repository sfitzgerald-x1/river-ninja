// @ts-nocheck
// PROOF ONLY, never to be merged: the Bandit King's fights against players who also THROW, the bandits' star rule off and on, same seeds.
// Three sides: TODAY (his planner as on main, the rule off), OFF (his new planner, the rule off), ON (his new planner and the rule).
//   [stars] FIGHT  won / died / out of time, length, hearts lost and left; stars thrown, landed on the King / his men, sparked; hits on the player by King / men
//   [stars] SUM    the same over all, and who won only on one side
import { STAR_RULE_OFF } from '../shared/starGuard';
import { fight } from './bots';
import { isBandit } from './bandit';
import { isKing, KING_FOOTING } from './king';
const say = (s) => console.log(`[stars] ${s}`), med = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : NaN), sum = (a) => a.reduce((x, y) => x + y, 0), mean = (a) => (a.length ? sum(a) / a.length : NaN);
function one(kind, s, camp, every, side) {
  const on = side === 'ON'; KING_FOOTING.on = side !== 'TODAY';
  if (on) STAR_RULE_OFF.delete('bandit'); else STAR_RULE_OFF.add('bandit');
  const c = { thrown: 0, king: 0, men: 0, lostKing: 0, lostMen: 0, spark: 0, sparkMen: 0, held: 0, byKing: 0, byMen: 0, left: 0 }; let hooked = false;
  try {
    const r = fight(kind, s, { ...(camp ? { camp } : {}), maxTime: 180, stars: every, onStep: (w) => {
      if (!hooked) {
        hooked = true; const p = w.player, who = (id) => w.sim.actors.find((a) => a.id === id), K = (id) => { const a = who(id); return !!a && isKing(a); };
        w.sim.events.on('throw', (e) => { if (e.ownerId === p.id) c.thrown++; });
        w.sim.events.on('hit', (e) => {
          if (e.attackerId === p.id && e.kind === 'shuriken') { if (K(e.targetId)) { c.king++; c.lostKing += e.damage; } else { c.men++; c.lostMen += e.damage; } }
          if (e.targetId === p.id) { if (K(e.attackerId)) c.byKing++; else c.byMen++; }
        });
        w.sim.events.on('deflect', (e) => { if (e.attackerId === p.id && e.kind === 'shuriken') { c.spark++; const a = who(e.targetId); if (a && isBandit(a)) { c.sparkMen++; if (e.by === 'guard') c.held++; } } });
      }
      c.left = w.player.health.hp;
    } });
    return { ...c, res: r.won ? 'W' : r.died ? 'D' : 'T', t: r.t, lost: r.pipsLost, stuns: r.wallStuns };
  } catch (e) { return { ...c, res: 'ERROR', err: String(e.message).slice(0, 140), t: 0, lost: 0, stuns: 0 }; } finally { STAR_RULE_OFF.delete('bandit'); KING_FOOTING.on = true; }
}
const line = (q) => `${q.res} ${q.t.toFixed(1)} s lost ${q.lost} left ${q.left} stuns ${q.stuns} | stars ${q.thrown}: King ${q.king} (${q.lostKing}), men ${q.men} (${q.lostMen}), sparks ${q.spark} (off bandits ${q.sparkMen}, ${q.held} only because of an earlier star) | hit by King ${q.byKing}, men ${q.byMen}${q.err ? ` ${q.err}` : ''}`;
export function starFights(name, camp, kind, seeds, every) {
  const Z = [], A = [], B = [];
  for (let s = 1; s <= seeds; s++) { const z = one(kind, s, camp, every, 'TODAY'), a = one(kind, s, camp, every, 'OFF'), b = one(kind, s, camp, every, 'ON'); Z.push(z); A.push(a); B.push(b); say(`FIGHT ${name}/${kind}/${every || 'none'}/${s} TODAY ${line(z)} || OFF ${line(z) === line(a) ? 'as today' : line(a)} || ON ${line(b)}`); }
  for (const [side, Q] of [['TODAY', Z], ['OFF', A], ['ON', B]]) { const w = Q.filter((q) => q.res === 'W'); say(`SUM ${name}/${kind}/${every || 'none'} ${side}: won ${w.length} of ${Q.length}, died ${Q.filter((q) => q.res === 'D').length}, out of time ${Q.filter((q) => q.res === 'T').length}, errors ${Q.filter((q) => q.res === 'ERROR').length}; hearts lost ${sum(Q.map((q) => q.lost))}, mean ${mean(Q.map((q) => q.lost)).toFixed(2)}, median left after a win ${med(w.map((q) => q.left))}; length median ${med(Q.map((q) => q.t)).toFixed(1)} s, of the won ${med(w.map((q) => q.t)).toFixed(1)} s; stars ${sum(Q.map((q) => q.thrown))}, landed on the King ${sum(Q.map((q) => q.king))}, on his men ${sum(Q.map((q) => q.men))}, sparks ${sum(Q.map((q) => q.spark))}, off bandits ${sum(Q.map((q) => q.sparkMen))}, of them only because of an earlier star ${sum(Q.map((q) => q.held))} in ${Q.filter((q) => q.held).length} fights; hits on the player by the King ${sum(Q.map((q) => q.byKing))}, by his men ${sum(Q.map((q) => q.byMen))}`); }
  say(`SUM ${name}/${kind}/${every || 'none'}: won only OFF ${A.map((q, i) => (q.res === 'W' && B[i].res !== 'W' ? i + 1 : 0)).filter(Boolean).join(' ') || 'none'}; won only ON ${B.map((q, i) => (q.res === 'W' && A[i].res !== 'W' ? i + 1 : 0)).filter(Boolean).join(' ') || 'none'}`);
  const W = (Q) => Q.filter((q) => q.res === 'W'), few = W(A).length - W(B).length, hearts = mean(B.map((q) => q.lost)) - mean(A.map((q) => q.lost)), len = med(W(B).map((q) => q.t)) / med(W(A).map((q) => q.t)) - 1, most = kind === 'decent' ? 6 : 2;
  say(`BAR ${name}/${kind}/${every || 'none'}, OFF against ON: ${few} fewer wins of ${seeds} (at most ${most}) ${few > most ? 'OVER' : 'ok'}; mean hearts lost ${hearts >= 0 ? '+' : ''}${hearts.toFixed(2)} (at most +0.50) ${hearts > 0.5 ? 'OVER' : 'ok'}; a won fight's median length ${(100 * len).toFixed(1)} % (at most +15) ${len > 0.15 ? 'OVER' : 'ok'}`);
  return { thrown: sum(A.map((q) => q.thrown)), sparksOff: sum(A.map((q) => q.sparkMen)), sparksOn: sum(B.map((q) => q.sparkMen)), same: A.filter((q, i) => line(q) === line(B[i]) && line(q) === line(Z[i])).length, n: seeds };
}
