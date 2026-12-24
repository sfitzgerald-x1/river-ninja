// @ts-nocheck
// PROOF ONLY, never to be merged: the King to a player who really stands south of his fort, without and with `fromHere`, on three grounds, nine starts at two places.
// GAP: the longest stretch in which he neither began an attack nor came 2 m nearer along his way (the lead's bar: 4 s).
import { it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { distXZ } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { BANDIT_MOAT_ON } from '../../world/banditMoat';
import { KING_FORT_BRIDGE, WOOD_BRIDGES } from '../../world/journey/woodBridge';
import { BanditKing, KING_AI } from './king';
import { setupReal } from './kingkit';
const P = BanditKing.prototype, hangs = P.hangs, real = P.fromHere, TIME = 75, HZ = 10;
const level = (bridge, moat) => { BANDIT_MOAT_ON.on = moat; if (bridge) WOOD_BRIDGES.push(KING_FORT_BRIDGE); const lv = buildJourney(1); if (bridge) WOOD_BRIDGES.pop(); BANDIT_MOAT_ON.on = false; return lv; };
const left = (king) => { const w = king.plan?.path; if (!w?.length) return null; let best = Infinity, rest = 0; for (let i = w.length - 1; i >= 0; i--) { if (i < w.length - 1) rest += distXZ(w[i], w[i + 1]); best = Math.min(best, distXZ(w[i], king.pos) + rest); } return best; };
for (const [ground, bridge, moat] of [['main, bridge off', false, false], ['with the moat', false, true]]) it(ground, () => {
  const lv = level(bridge, moat), spawn = lv.spawns.enemies.find((e) => e.boss === 'banditKing');
  for (const cure of [false, true]) for (const z of [-164, -163]) {
    P.hangs = cure ? hangs : () => false; KING_AI.wpReached = cure ? 0.6 : -1;
    BanditKing.prototype.fromHere = cure ? real : function (_c, way) { return way.map((q) => ({ ...q })); };
    const rows = []; let back = 0;
    for (const dx of [-0.4, 0, 0.4]) for (const dz of [-0.4, 0, 0.4]) {
      const w = setupReal([{ ...spawn }], { ...spawn.pos, x: spawn.pos.x + 3 }, lv, 0, { henchmen: false, check: false }), p = w.player, king = w.king(), ph = w.sim.physics;
      const gr = (x, zz) => ({ x, y: ph.groundHeight(x, zz, 40).y + 0.01, z: zz });
      const hold = (at, s, each) => { for (let i = 1; i <= s * 60; i++) { Object.assign(p.pos, at); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); p.health.hp = p.health.max; w.step(scriptedInput([], [], [], 0)); if (each?.(i)) return; } };
      hold({ x: spawn.pos.x + 3, y: spawn.pos.y, z: spawn.pos.z }, 4);
      const at = gr(-8, z); hold(at, 0.05); at.y = p.pos.y; Object.assign(king.pos, gr(18 + dx, -116.3 + dz)); Object.assign(king.vel, { x: 0, y: 0, z: 0 });
      let there = Infinity, was = king.currentState(); const L = [], hit = []; let begun = false;
      hold(at, TIME, (i) => { if (distXZ(p.pos, at) > 1) back++; const st = king.currentState(); if (st === 'tell' && was !== 'tell') begun = true; was = st;
        if (i % (60 / HZ) === 0) { L.push(left(king)); hit.push(begun); begun = false; } if (distXZ(king.pos, at) < 10) { there = i / 60; return true; } });
      let gap = 0, from = 0; for (let s = 0; s < L.length; s++) { const base = L.slice(s).find((v) => v !== null); let t = s; while (t < L.length && !(t > s && hit[t]) && !(L[t] !== null && L[t] <= base - 2)) t++; if ((t - s) / HZ > gap) [gap, from] = [(t - s) / HZ, s / HZ]; }
      rows.push({ there, gap, from });
    }
    console.log(`[so] ${ground} | ${cure ? 'WITH' : 'without'} | player z ${z}: there after ${rows.map((r) => r.there.toFixed(1)).join(' ')} s, never ${rows.filter((r) => r.there === Infinity).length} of 9 | longest gap ${rows.map((r) => `${r.gap.toFixed(1)} (from ${r.from.toFixed(0)} s)`).join(' ')} | player put back ${back}`);
  }
  BanditKing.prototype.fromHere = real; P.hangs = hangs; KING_AI.wpReached = 0.6;
}, 0);
