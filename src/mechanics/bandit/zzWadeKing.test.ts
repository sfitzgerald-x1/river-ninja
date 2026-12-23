// @ts-nocheck
// PROOF ONLY, never to be merged: every fight twice in one run, bandits not slowed by water (as on main) and at 60 % from 0.2 m deep. One line a
// fight that differs, and the sums. The Bandit King: 160 in his real fort, 60 in his bench court.
import { it } from 'vitest';
import { terrainFromFn } from '../../core/terrain';
import { WADE } from './water';
import { Rng } from '../../core/math';
import { decentBot, hintFor, spamBot } from '../combat/bench';
import { beforeBlow, fighterBot, GameEye, senseFor, viewOf } from '../combat/fighter';
import { fight } from './bots';
import { at, flatLevel, setupReal, spawn } from './testkit';
const hasher = () => { let h = 2166136261 >>> 0; return { add: (v) => { h ^= Math.round(v * 1e6) | 0; h = Math.imul(h, 16777619) >>> 0; }, all(as) { for (const a of as) { this.add(a.id); this.add(a.pos.x); this.add(a.pos.y); this.add(a.pos.z); this.add(a.yaw); this.add(a.hp?.() ?? 0); } }, get: () => h.toString(16) }; };

const MUL = WADE.mul;
const both = (play) => {
  const out = {};
  for (const side of ['off', 'on']) {
    WADE.mul = side === 'on' ? MUL : 1;
    try { out[side] = play(); } catch (e) { out[side] = { hash: 'ERR ' + String(e?.message ?? e).slice(0, 120), end: '?', t: 0, lost: 0, left: 0 }; } finally { WADE.mul = MUL; }
  }
  return out;
};
const sums = {};
const tell = (group, name, o) => {
  const S = (sums[group] ??= { n: 0, same: 0, off: { W: 0, D: 0, T: 0, '?': 0, lost: 0, t: 0 }, on: { W: 0, D: 0, T: 0, '?': 0, lost: 0, t: 0 }, flips: [] });
  S.n++;
  for (const side of ['off', 'on']) { S[side][o[side].end]++; S[side].lost += o[side].lost; S[side].t += o[side].t; if (o[side].end === '?') console.log(`[wf] ${group} ${name} ${side} ERROR ${o[side].hash}`); }
  const f = (q) => `${q.end} ${q.t.toFixed(1)} s, lost ${q.lost}, left ${q.left}${q.wet !== undefined ? `, men in water ${q.wet.toFixed(1)} s` : ''}`;
  if (o.off.hash === o.on.hash) S.same++;
  else console.log(`[wf] ${group} ${name} DIFFERS: today ${f(o.off)} | wading ${f(o.on)}${o.off.end !== o.on.end ? ' | RESULT CHANGED' + (o.off.end === 'D' && o.on.end === 'W' && o.on.lost === 0 ? ' TO A FREE WIN' : '') : ''}`);
  if (o.off.end !== o.on.end) S.flips.push(`${name} ${o.off.end}>${o.on.end}`);
};
const summary = () => { for (const [g, S] of Object.entries(sums)) console.log(`[wf] SUM ${g}: ${S.same} of ${S.n} identical | today W ${S.off.W} D ${S.off.D} T ${S.off.T}, hearts lost ${S.off.lost}, ${(S.off.t / S.n).toFixed(1)} s | wading W ${S.on.W} D ${S.on.D} T ${S.on.T}, hearts lost ${S.on.lost}, ${(S.on.t / S.n).toFixed(1)} s | changed: ${S.flips.join(', ') || 'none'}`); };

const king = (group, camp, kinds) => it(group, () => {
  for (const [kind, n] of kinds) for (let s = 1; s <= n; s++) tell(`${group}/${kind}`, String(s), both(() => {
    const h = hasher(); let left = 0;
    const r = fight(kind, s, { ...(camp ? { camp } : {}), maxTime: 180, onStep: (w) => { h.all(w.sim.actors); left = w.player.health.hp; } });
    return { hash: h.get(), end: r.won ? 'W' : r.died ? 'D' : 'T', t: r.t, lost: r.pipsLost, left };
  }));
  summary();
}, 0);
king('fort', 'fort', [['decent', 120], ['skilled', 40]]);
king('court', undefined, [['decent', 40], ['skilled', 20]]);
