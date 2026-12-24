// @ts-nocheck
// PROBE ONLY, never to be merged: why the bandits on spring's walk don't come down or along to the player, and why some of four get stuck by the far steps: every second where each is, what he thinks, whether he has a way;
// and at the end what the maps say from there to the player.   [gt]
import { it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import * as hall from '../../world/journey/palace/hallIsFirst';
import { gentlePlanner, GRID, isPartial } from './groundPath';
import { setupReal, spawn } from './testkit';
const f = (n) => n.toFixed(1), W = (q) => (q ? `(${f(q.x)}, ${f(q.y)}, ${f(q.z)})` : '-');
it('trace', () => {
  TEMPLE_COURT_ON.on = TEMPLE_COURT_GROUND_ON.on = true; if (hall.HALL_FIRST_ON) hall.HALL_FIRST_ON.on = true;
  const lv = buildJourney(1); lv.solids = lv.solids.filter((s) => s.tag !== 'berserker-gate');
  const play = (name, from, q0, secs) => {
    const ph0 = setupReal([spawn(1, { x: 42, y: 80.01, z: 872 }, 0)], { x: 40, y: 80.01, z: 872 }, lv, 0, { autoRespawn: false }).sim.physics, on = ([x, y, z]) => ({ x, y: ph0.groundHeight(x, z, y + 0.6).y + 0.001, z }), q = on(q0), S = from.map(on);
    const w = setupReal(S.map((p, i) => spawn(900 + i, p, Math.atan2(q.x - p.x, q.z - p.z))), q, lv, 0, { autoRespawn: false }), p = w.player, bs = w.bandits(), last = new Map(); let n = 0; const mem = bs.map(() => []);
    const step = () => { Object.assign(p.pos, q); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); p.health.hp = p.health.max; p.health.invuln = 5; if (n++ % 30 === 0) for (const b of bs) b.relay(w.ctx(), { ...q }, w.sim.time); w.step(); };
    step(); for (const b of bs) b.notice(w.ctx(), { ...q }, 'group');
    console.log(`[gt] ${name}: player at ${W(q)}, from ${S.map(W).join(' ')}`);
    for (let i = 1; i <= secs * 60; i++) { step(); for (const [k, b] of bs.entries()) { const y = last.get(b) ?? b.pos.y; if (b.view().grounded) { if (y - b.pos.y > 1.7) mem[k].push(`FELL ${f(y - b.pos.y)} at ${W(b.pos)}`); last.set(b, b.pos.y); } if (i % 60 === 0) mem[k].push(`${i / 60}: ${W(b.pos)}${b.way ? ` way ${b.way.i + 1}/${b.way.path.length}${b.way.twoGen !== undefined ? ' two' : ''} to ${W(b.way.path[b.way.i])}` : ''}${b.wayAsk.held || b.second ? ' asks' : ''}${b.wayRefused ? ' refused' : ''}${b.detour ? ' detour' : ''}${b.debug().action !== 'none' ? ` ${b.debug().action}` : ''}`); } }
    for (const [k, b] of bs.entries()) {
      console.log(`[gt]    ${k + 1}: ${mem[k].filter((s, i, a) => i < 26 || i > a.length - 3 || s.includes('FELL')).join(' | ')}`);
      const pl = gentlePlanner(w.sim.physics, 0.35, 1.7, GRID.maxRise, true, 2), say = (r) => (Array.isArray(r) ? `way of ${r.length}: ${r.slice(0, 5).map(W).join(' ')}` : isPartial(r) ? 'partial' : 'NONE'); console.log(`[gt]       at the end ${W(b.pos)}, player ${f(q.y - b.pos.y)} over him; two floors, him to the player: ${say(pl.path(b.pos, q, 1))}; player to him: ${say(pl.path(q, b.pos, 1))}`);
    }
  };
  play('one from the west to the south arm', [[42, 80, 872]], [68, 83.6, 870], 25);
  play('one from the high stage down to the south arm', [[60, 86.6, 877]], [68, 83.6, 870], 15);
  play('one from the high stage down to the lawn', [[60, 86.6, 877]], [58, 80, 881.5], 15);
  play('one from the south arm along to the north arm', [[68, 83.6, 870]], [68, 83.6, 887], 20);
  play('four from the door to the great cherry', [[109.5, 80, 880], [110.6, 80, 878.4], [110.6, 80, 881.6], [108.6, 80, 878.9]], [72.5, 86.6, 876], 26);
  play('two at the far steps to the great cherry', [[82, 83.6, 869], [80, 83.6, 869]], [72.5, 86.6, 876], 15);
}, 0);
