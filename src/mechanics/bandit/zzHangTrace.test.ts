// @ts-nocheck
// PROBE ONLY, never to be merged: in the FIRST version of kingHang's sweep, did a push move him at all, and what was he doing?   [ht]
import { it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { box3, distXZ } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { at, flatLevel, setupReal, solid } from './kingkit';
it('trace', () => {
  const lv = buildJourney(1), sp = lv.spawns.enemies.find((e) => e.boss === 'banditKing');
  for (const [name, level, spawn, pl, secs, place] of [['ledge', flatLevel([solid(box3(-12, -1, -12, 0, 6, 12), 'stone')]), { id: 900, kind: 'shogun', boss: 'banditKing', pos: at(30, 0, 0), yaw: 0, groupId: 9 }, at(34, 0, 0), 1, at(0.5, 6.01, 0)], ['fort', lv, sp, { ...sp.pos, x: sp.pos.x + 3 }, 4, at(-6.75, 7.61, -116.4)]]) for (const calm of [false, true]) {
    const w = setupReal([{ ...spawn }], pl, level, 0, { henchmen: false, check: false }), k = w.king();
    for (let i = 0; i < secs * 60; i++) { if (calm) k.decideIn = 1; Object.assign(w.player.pos, pl); w.player.health.hp = w.player.health.max; w.step(scriptedInput([], [], [], 0)); }
    console.log(`[ht] ${name}, ${calm ? 'calm' : 'as in the first version'}: state ${k.currentState()}, aimPivot ${k.aimPivotYaw}`);
    for (const d of [[1, 0], [-1, 0], [0, 1]]) for (const face of [false, true]) { Object.assign(k.pos, place); Object.assign(k.vel, { x: 0, y: 0, z: 0 }); k.campTarget = false; k.grounded = true; const at0 = { ...k.pos };
      for (let i = 0; i < 60; i++) { k.wish = { x: d[0] * 3, z: d[1] * 3 }; if (face) k.yaw = Math.atan2(d[0], d[1]); k.integrate(w.ctx(), false); w.sim.time += 1 / 60; }
      console.log(`[ht]   pushed 1 s toward ${d}, ${face ? 'facing it' : 'not turned'}: moved ${distXZ(at0, k.pos).toFixed(2)} m, fell ${(at0.y - k.pos.y).toFixed(2)} m, grounded ${k.grounded}`); }
  }
}, 0);
