import { it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { box3 } from '../../core/math';
import { ascentFort } from './ascent';
import { kingSpawn } from './arena';
import { KING_AI } from './king';
import { at, setupReal, flatLevel } from './kingkit';
const dt = 1 / 60;
function orbit(r: number, controlled: boolean) {
  const w = setupReal([{ ...kingSpawn(), pos: at(0, 0, 0), yaw: 0 }], at(0, 0, r), { ...flatLevel(), forts: [{ ...ascentFort(), gate: undefined, courtyard: box3(-36, -1, -36, 36, 25, 36) }] }, 0, { check: false, henchmen: false, autoRespawn: false });
  const k = w.king();
  w.step();
  k.notice(w.ctx(), w.player.pos, 'hit');
  let primary = 0, follow = 0, pips = 0, prev = '', worst = 0;
  for (let i = 0; i < 3600; i++) {
    w.player.health.hp = w.player.health.max;
    const dx = w.player.pos.x - k.pos.x, dz = w.player.pos.z - k.pos.z, len = Math.hypot(dx, dz) || 1, a = Math.atan2(dx, dz);
    if (controlled) { const t = a + (12.5 * dt) / r; Object.assign(w.player.pos, at(k.pos.x + r * Math.sin(t), 0.001, k.pos.z + r * Math.cos(t))); Object.assign(w.player.vel, at(0, 0, 0)); w.step(); }
    else { const steer = Math.max(-2, Math.min(2, (r - len) * 1.2)); w.step(scriptedInput(['forward', 'sprint'], [], [], a + Math.atan2(1, steer))); }
    pips += w.player.health.max - w.player.health.hp;
    const st = k.currentState();
    if (st === 'tell' && prev !== st) primary++;
    if (st === 'retell' && prev !== st) { follow++; worst = Math.max(worst, k.tellAimErrDeg()); }
    prev = st;
  }
  return { primary, follow, pips, worst: +worst.toFixed(1) };
}
it('orbit variants', () => {
  const K = KING_AI as unknown as Record<string, number>;
  for (const [deg, wait, lead] of [[30, 0.6, 0], [30, 0.6, 1], [45, 0.6, 1]]) {
    K.followUpAimDeg = deg; K.followUpAimWait = wait; K.flurryLead = lead;
    console.log(`[orb] followUpAimDeg ${deg}, wait ${wait}, flurryLead ${lead}: sprint ${JSON.stringify(orbit(2, false))} controlled ${JSON.stringify(orbit(2, true))} r4 ${JSON.stringify(orbit(4, true))}`);
  }
}, 0);
