// @ts-nocheck
// PROOF ONLY: when the archers of the King's fort begin a draw, and when he falls.
import { it } from 'vitest';
import { distXZ } from '../../core/math';
import { fight } from './bots';
it('draws', () => {
  for (const s of [22, 41, 55, 80, 89]) {
    let n = 0, heard = false, fell = -1; const out = [];
    const r = fight('decent', s, { camp: 'fort', maxTime: 180, onStep: (w) => {
      n++;
      const king = w.sim.actors.find((a) => a.boss === 'banditKing' || a.bossInfo?.()?.boss === 'banditKing');
      if (!heard) { heard = true; w.sim.events.on('enemyTelegraph', (e) => { const a = w.sim.actors.find((q) => q.id === e.enemyId); if ([113, 114, 115].includes(e.enemyId)) out.push(`${e.enemyId} draws in step ${n + 1} (${w.sim.time.toFixed(2)} s), ${distXZ(a.pos, w.player.pos).toFixed(1)} m from the player in plan, ${Math.hypot(distXZ(a.pos, w.player.pos), a.pos.y + 1.35 - (w.player.pos.y + 1.1)).toFixed(1)} m about bow to chest, the King ${king && king.alive() ? 'alive' : 'DOWN'}`); }); }
      if (fell < 0 && king && !king.alive()) fell = n;
    } });
    console.log(`[draw] seed ${s}: the King falls in step ${fell} of ${n}, ${r.won ? 'won' : 'lost'} | ${out.join(' | ')}`);
  }
}, 0);
