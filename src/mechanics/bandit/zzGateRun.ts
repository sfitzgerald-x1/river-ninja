// @ts-nocheck
// PROOF ONLY, never to be merged: the Bandit King's fights, one line each, to be compared between two commits (his gate as on main, and half a metre higher and shedding).
//   [gate] CONTROL  the pieces of his gate in the bench of these fights, and its leaves once he is engaged: the two halves must differ here, and only as the change says
//   [gate] FIGHT    who won, a hash of every step, and one each 5 s (the first that differs says when), and how near the player, the King and his men came to the gate
import { GateController } from '../../core/gates';
import { fight } from './bots';
import { fortBenchLevel } from './fortBench';
const say = (s) => console.log(`[gate] ${s}`), f = (n) => n.toFixed(2);
const mix = (h, v) => Math.imul(h ^ (Math.round(v * 1e6) | 0), 16777619) >>> 0;
const isGate = (s) => ['seal-post', 'seal-lintel', 'seal'].includes(s.tag);
const text = (s) => `${s.tag} (${f(s.box.min.x)}, ${f(s.box.min.y)}, ${f(s.box.min.z)})..(${f(s.box.max.x)}, ${f(s.box.max.y)}, ${f(s.box.max.z)})${s.slideTop ? ' SHEDS' : ''}`;
/** The pieces of fort 1's gate: those within 60 m of his court's middle (the bench's origin). */
const pieces = (solids) => solids.filter((s) => isGate(s) && Math.hypot((s.box.min.x + s.box.max.x) / 2, (s.box.min.z + s.box.max.z) / 2) < 60);
const gap = (b, p) => Math.hypot(Math.max(b.min.x - p.x, 0, p.x - b.max.x), Math.max(b.min.z - p.z, 0, p.z - b.max.z));
export function control(name) {
  const own = pieces(fortBenchLevel().solids);
  for (const s of own) say(`CONTROL ${name}: ${text(s)}`);
  return own;
}
/** `leaves`: the game's own gate controller runs with the fight (the ordinary bench has none: posts and lintel stand there, the leaves between them do not). */
export function fights(name, camp, kinds, leaves = false) {
  let told = false;
  const gate = camp ? pieces(fortBenchLevel().solids) : [];
  for (const [kind, n] of kinds) for (let s = 1; s <= n; s++) {
    let h = 2166136261, steps = 0, r = null, err = '', hearts = 0; let gates = null; const every = [], near = [Infinity, Infinity, Infinity];
    try {
      r = fight(kind, s, { ...(camp ? { camp } : {}), maxTime: 180, onStep: (w) => {
        steps++;
        if (leaves) (gates ??= new GateController(w.sim, { swing: true })).step();
        for (const a of w.sim.actors) {
          for (const v of [a.id, a.pos.x, a.pos.y, a.pos.z, a.yaw, a.hp?.() ?? 0]) h = mix(h, v);
          const who = a === w.player ? 0 : a.view().boss || a.id === 900 ? 1 : 2;
          for (const g of gate) near[who] = Math.min(near[who], gap(g.box, a.pos));
        }
        if (steps % 300 === 0) every.push((h >>> 0).toString(36));
        hearts = w.player.health.hp;
if (!told && gate.length && steps === 2) {
          told = true;
          const own = pieces(w.sim.physics.dynamicSolids());
          say(`CONTROL ${name}: leaves in the fight: ${own.map(text).join(' ; ') || 'NONE (open, as in every recorded fight)'}`);
          if (leaves && !own.length) throw new Error('the leaves are missing');
        }
      } });
    } catch (e) { err = String(e.message).slice(0, 120); }
    say(`FIGHT ${name}/${kind}/${s} ${(h >>> 0).toString(16)} ${steps} ${r ? `${r.won ? 'W' : r.died ? 'D' : 'T'} t ${r.t.toFixed(1)} lost ${r.pipsLost} left ${hearts} stuns ${r.wallStuns}` : `ERROR ${err}`} | nearest to the gate: player ${f(near[0])}, King ${f(near[1])}, men ${f(near[2])} | ${every.join(' ')}`);
  }
}
