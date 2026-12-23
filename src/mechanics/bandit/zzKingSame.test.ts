// @ts-nocheck
// PROOF ONLY, never to be merged: the Bandit King's 220 fights (160 in his real fort: decent 1-120, skilled 1-40; 60 in his bench court: decent 1-40,
// skilled 1-20), one line a fight: its end, a fingerprint of every body and arrow at every step, and the same fingerprint every 2 s, so that two commits can be
// laid side by side. And who of his fort's archers drew: a fight without them says nothing about archers.
import { it } from 'vitest';
import { fight } from './bots';
const play = (group, camp, kinds) => it(group, () => {
  let n = 0, with_ = 0; const sum = { W: 0, D: 0, T: 0, lost: 0 };
  for (const [kind, last] of kinds) for (let s = 1; s <= last; s++) {
    let h = 2166136261 >>> 0, steps = 0, left = 0, heard = false; const marks = [], drew = {}, archers = new Set();
    const add = (v) => { h ^= Math.round(v * 1e6) | 0; h = Math.imul(h, 16777619) >>> 0; };
    let line;
    try {
      const r = fight(kind, s, { ...(camp ? { camp } : {}), maxTime: 180, onStep: (w) => {
        if (!heard) { heard = true; for (const a of w.sim.actors) if (a.kind === 'archer' || a.view?.().kind === 'archer' || (w.sim.level.spawns.enemies.find((e) => e.id === a.id) ?? {}).class === 'archer') archers.add(a.id); w.sim.events.on('enemyTelegraph', (e) => { if (archers.has(e.enemyId)) drew[e.enemyId] = (drew[e.enemyId] ?? 0) + 1; }); }
        for (const a of w.sim.actors) { add(a.id); add(a.pos.x); add(a.pos.y); add(a.pos.z); add(a.yaw ?? 0); add(a.hp?.() ?? 0); }
        for (const p of w.sim.projectiles ?? []) { add(p.pos.x); add(p.pos.y); add(p.pos.z); }
        left = w.player.health.hp; if (++steps % 120 === 0) marks.push((h & 0xffff).toString(16).padStart(4, '0'));
      } });
      const end = r.won ? 'W' : r.died ? 'D' : 'T'; sum[end]++; sum.lost += r.pipsLost;
      line = `${end} ${r.t.toFixed(2)} s lost ${r.pipsLost} left ${left} steps ${steps} hash ${h.toString(16).padStart(8, '0')}`;
    } catch (e) { line = `ERROR ${String(e?.message ?? e).slice(0, 120)}`; }
    n++; if (Object.keys(drew).length) with_++;
    console.log(`[same] ${group}/${kind}/${s} ${line} | archers ${[...archers].join(' ') || 'none'}, drew ${Object.entries(drew).map(([i, k]) => `${i}:${k}`).join(' ') || 'never'} | ${marks.join('')}`);
  }
  console.log(`[same] SUM ${group}: ${n} fights, W ${sum.W} D ${sum.D} T ${sum.T}, hearts lost ${sum.lost}; in ${with_} of them an archer of his drew`);
}, 0);
play('fort', 'fort', [['decent', 120], ['skilled', 40]]);
play('court', undefined, [['decent', 40], ['skilled', 20]]);
