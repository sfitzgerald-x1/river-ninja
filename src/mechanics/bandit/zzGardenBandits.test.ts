// @ts-nocheck
// PROOF ONLY, never to be merged: real bandits on spring's walk as Garrison has built it (7809b705, the door's leaves taken out): one, and four together, from the room behind the door; the player held in turn on the middle
// and the high stage, on the lawn, and then going from stage to stage. Up beside him? How soon does one strike? Who falls off?   [gb]
import { it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import * as hall from '../../world/journey/palace/hallIsFirst';
import { setupReal, spawn } from './testkit';
const f = (n) => (n === Infinity ? 'NEVER' : `${n.toFixed(1)} s`), W = (q) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
it('spring', () => {
  TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true; if (hall.HALL_FIRST_ON) hall.HALL_FIRST_ON.on = true;
  const lv = buildJourney(1); lv.solids = lv.solids.filter((s) => s.tag !== 'berserker-gate');
  const ROOM = [[109.5, 880], [110.6, 878.4], [110.6, 881.6], [108.6, 878.9]], WEST = [[42, 872], [41, 869], [40.5, 873.5], [43, 867.5]];
  const PLACES = { 'the great cherry, high': [72.5, 876, 87], 'the high stage in the west': [60, 877, 87], 'the high stage in the east': [85.5, 873, 87], 'north arm, middle': [68, 887, 84], 'south arm, middle': [68, 870, 84], 'on the lawn in the lane': [58, 881.5, 81.2], 'under the high stage': [62, 877, 81.2] };
  const play = (name, from, legs) => {
    const at0 = (ph, [x, z, y]) => ({ x, y: ph.groundHeight(x, z, y ?? 81.2).y + 0.001, z });
    let w = setupReal([spawn(1, { x: from[0][0], y: 80.01, z: from[0][1] }, 0)], { x: from[0][0], y: 80.01, z: from[0][1] }, lv, 0, { autoRespawn: false }); const ph0 = w.sim.physics, starts = from.map((q) => at0(ph0, q)), spots = legs.map((l) => at0(ph0, PLACES[l]));
    w = setupReal(starts.map((p, i) => spawn(900 + i, p, Math.atan2(spots[0].x - p.x, spots[0].z - p.z))), spots[0], lv, 0, { autoRespawn: false }); const p = w.player, bs = w.bandits(); let n = 0, falls = 0; const high = new Set(), out = [];
    const step = (q) => { Object.assign(p.pos, q); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); p.health.hp = p.health.max; p.health.invuln = 5; if (n++ % 30 === 0) for (const b of bs) b.relay(w.ctx(), { ...q }, w.sim.time); w.step(); };
    step(spots[0]); for (const b of bs) b.notice(w.ctx(), { ...spots[0] }, 'group');
    for (const [k, q] of spots.entries()) {
      const there = new Set(); let all = Infinity, first = Infinity, blow = Infinity; const seen = w.events('enemyTelegraph').length, before = new Map(bs.map((b) => [b, b.pos.y]));
      for (let i = 1; i <= 40 * 60 && (all === Infinity || blow === Infinity); i++) {
        step(q);
        for (const b of bs) {
          if (b.view().grounded) { const was = before.get(b); if (was - b.pos.y > 1.7) falls++; before.set(b, b.pos.y); }
          if (b.view().grounded && Math.abs(b.pos.y - q.y) < 0.3 && Math.hypot(b.pos.x - q.x, b.pos.z - q.z) < 6) there.add(b);
        }
        if (first === Infinity && there.size) first = i / 60; if (all === Infinity && there.size === bs.length) all = i / 60; if (blow === Infinity && w.events('enemyTelegraph').length > seen) blow = i / 60;
      }
      out.push(`${legs[k]}: first beside him ${f(first)}, all ${there.size} of ${bs.length} ${f(all)}, first blow ${f(blow)}${all === Infinity ? `, they stand at ${bs.map((b) => `${W(b.pos)} ${b.debug().action}`).join(' ')}` : ''}`);
    }
    console.log(`[gb] ${name}: ${out.join(' | then ')}; falls of over 1.7 m: ${falls}`);
  };
  for (const [src, from] of [['from the door', ROOM], ['from the lawn in the west', WEST]]) for (const l of Object.keys(PLACES)) { play(`one ${src}`, from.slice(0, 1), [l]); play(`four ${src}`, from, [l]); }
  play('four from the door, the player on the move', ROOM, ['north arm, middle', 'the great cherry, high', 'on the lawn in the lane', 'the high stage in the west', 'south arm, middle', 'under the high stage']);
}, 0);
