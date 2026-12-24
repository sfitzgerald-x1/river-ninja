// @ts-nocheck
// PROBE ONLY, never to be merged: the bandit lieutenant below his bank in the sakura maze (Arena Audit, lieut-s1.json): what raises his guard toward a perch there, the height (he asks for a way) or
// the time he has stood below in vain (he does not); and does his own map, or his men's, know a way?   [ls]
import { it } from 'vitest';
import { distXZ } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { gentlePlanner, GRID, GroundPlanner, isPartial } from './groundPath';
import { LieutenantActor } from './lieutenant';
import { setupReal } from './testkit';
const f = (n) => n.toFixed(2), W = (q) => (q ? `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})` : '-');
const PLACES = [[70.3, -172.4], [68.3, -175.4], [93.3, -164.4], [68.3, -181.4], [93.3, -163.4], [68.3, -176.4]], STARTS = [[69.8, -158.9], [76, -160], [72, -164], [72, -156]]; // (the audit's four)
it('siege', () => {
  const lv = buildJourney(1), his = lv.spawns.enemies.filter((e) => [2500, 2501, 2502].includes(e.id)); console.log(`[ls] his group ${his.map((e) => `${e.id} ${e.ninjaClass ?? e.kind} ${W(e.pos)}`).join(', ')}`);
  for (const [px, pz] of PLACES) for (const [k, [sx, sz]] of STARTS.entries()) {
    const w = setupReal(his.map((e) => ({ ...e })), { ...his[0].pos, x: his[0].pos.x + 4 }, lv, 0, { autoRespawn: false }), p = w.player, ph = w.sim.physics, L = w.sim.actors.find((a) => a instanceof LieutenantActor);
    const top = (x, z, r) => Math.max(...[[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => ph.groundHeight(x + i * r, z + j * r, 14).y)); // (a body on a slope rests on its uphill edge)
    const at = { x: px, y: top(px, pz, 0.34) + 0.01, z: pz }, G = w.sim.actors.filter((a) => a !== p && a.relay); let n = 0, know = false;
    const hold = (q, s, each) => { for (let i = 1; i <= s * 60; i++) { if (know && n++ % 30 === 0) for (const b of G) b.relay(w.ctx(), { ...p.pos }, w.sim.time); Object.assign(p.pos, q); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); p.health.hp = p.health.max; w.step(); each?.(i / 60); } };
    hold({ ...his[0].pos, x: his[0].pos.x + 4 }, 1.5); Object.assign(L.pos, { x: sx, y: top(sx, sz, 0.34) + 0.01, z: sz }); Object.assign(L.vel, { x: 0, y: 0, z: 0 }); hold(at, 0.02); for (const b of G) b.notice(w.ctx(), { ...p.pos }, 'group'); know = true;
    let T = 0, alert = 0, asked = [], was = null, cause = null, by = { height: 0, step: 0 }, up = 0, near = Infinity, struck = 0, state = '', still = 0, last = { ...L.pos };
    const nw = L.noWayTo.bind(L); L.noWayTo = (c, a) => { const r = nw(c, a); if (r !== null) asked.push(`${T.toFixed(1)} ${r ? 'NO way' : 'way'}`); return r; };
    hold(at, 30, (t) => { T = t; const s = L.siege; if (s && !was) { const dy = p.pos.y - L.pos.y; cause = `${t.toFixed(1)} s at ${W(L.pos)}, ${f(dy)} m below: stepSpot ${L.stepSpot ? 'yes' : 'no'}, below ${L.belowT.toFixed(1)} s, vain ${L.vain}`; if (state.length < 900) state += ` | UP ${cause}`; } if (!s && was && state.length < 900) state += ` | DOWN ${t.toFixed(1)}`; was = s; if (L.awareness() === 'alert') alert++; if (s) { up++; by[L.stepSpot && distXZ(L.stepSpot.at, p.pos) <= 3.5 ? 'step' : 'height']++; } near = Math.min(near, distXZ(L.pos, p.pos)); if (t > 4 && distXZ(L.pos, last) < 0.004) still++; last = { ...L.pos }; });
    struck = w.events('enemyTelegraph').length;
    if (k === 0) { const own = new GroundPlanner(ph, 0.35, L.stand, GRID.maxRise), men = gentlePlanner(ph, 0.35, L.stand, GRID.maxRise), say = (g) => { const r = g.path(at, L.pos, 1); return r === null ? 'NONE' : isPartial(r) ? `partial ${r.partial.length}` : `${r.length} points, highest leg ${f(Math.max(...[at, ...r].slice(1).map((q, i) => Math.abs(q.y - [at, ...r][i].y))))}`; }; console.log(`[ls] PLACE ${W(at)}: from there to him at ${W(L.pos)}: his map ${say(own)}; his men's ${say(men)}; slope there ${ph.terrainSlopeDeg?.(px, pz)?.toFixed(0) ?? '-'}`); }
    console.log(`[ls] place ${W(at)} start ${k + 1}: alert ${(alert / 18).toFixed(0)} %, guard ${(up / 18).toFixed(0)} % of 30 s (step ${(by.step / 60).toFixed(1)} s, height ${(by.height / 60).toFixed(1)} s), nearest ${f(near)} m, stands still ${(still / 60).toFixed(1)} s, warnings ${struck}, ends ${W(L.pos)}; asked ${asked.length}: ${asked.slice(0, 6).join(', ') || '-'}${state}`);
  }
}, 0);
