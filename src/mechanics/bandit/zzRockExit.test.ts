// @ts-nocheck
// PROOF ONLY, never to be merged: the Bandit King's way OUT of his fort, by the north breach and along the road past the rock, with the cut
// (KING_ROCK_ON) and as it was. Seed 1, the journey, world coordinates. The player is carried at his running speed and then stands; the King and his men
// come after him by themselves. Lines [exit].
import { expect, it } from 'vitest';
import { distXZ } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { KING_ROCK } from '../../world/kingRock';
import { checkBodies, setupReal } from './kingkit';

/** THE RIDGE beside the pillar: `false` = as on main since #615 (crest 20.6 / 20.2 / 19.8, the pillar's corner 23.3), `true` = as rn/terrain-king-ridge has it. The cut itself is on both times. */
const NEW = { crest: KING_ROCK.crest.map((c) => [...c]), trim: KING_ROCK.trim.map((c) => [...c]) } as { crest: [number, number, number][]; trim: [number, number, number][] };
const OLD = { crest: [[-30, -96, 20.6], [-28, -96, 20.2], [-26, -96, 19.8], [-28, -94, 18.6]], trim: [] } as typeof NEW;
const ridge = (on: boolean): void => { const r = on ? NEW : OLD; KING_ROCK.crest.splice(0, 99, ...r.crest); KING_ROCK.trim.splice(0, 99, ...r.trim); };
const DT = 1 / 60, RUN = 8.5, f1 = (v) => v.toFixed(1), at = (p) => `(${f1(p.x)}, ${f1(p.y)}, ${f1(p.z)})`;
const OUT = [[-2, -126], [-2, -118], [-2, -112], [-9, -111], [-16, -110]];
const ENDS = { 'along the road, past the cut': [[-24, -110], [-29, -110]], 'foot of the cut': [[-20, -107]], 'on the new ground': [[-20, -107], [-20, -102]] };
const play = (on, end) => {
  ridge(on);
  let lv; try { lv = buildJourney(1); } finally { ridge(true); }
  const all = lv.spawns.enemies, k0 = all.find((e) => e.boss === 'banditKing');
  const spawns = all.filter((e) => e.groupId === k0.groupId || (e.fortId === k0.fortId && e.class === 'archer')); lv.spawns.enemies = [];
  const far = { ...lv.spawns.player }, w = setupReal(spawns, { ...far }, lv, 0, { henchmen: true, check: false }), ph = w.sim.physics, p = w.player, king = w.king();
  const put = { ...far }; let vx = 0, vz = 0;
  const pin = () => { Object.assign(p.pos, put); Object.assign(p.vel, { x: vx, y: 0, z: vz }); };
  const real = p.update.bind(p); p.update = (ctx) => { p.health.hp = p.health.max; p.health.invuln = 5; pin(); real(ctx); pin(); };
  const stand = (x, z, from) => { put.x = x; put.z = z; put.y = ph.groundHeight(x, z, from).y + 0.001; };
  while (w.sim.time < 15 && !king.warmed) w.step();
  stand(OUT[0][0], OUT[0][1], 8); w.step(); king.notice(w.ctx(), { ...p.pos }, 'boss');
  let h = 2166136261 >>> 0, inside = 0, first = '', tells = 0, watch = false;
  const add = (v) => { h ^= Math.round(v * 1e6) | 0; h = Math.imul(h, 16777619) >>> 0; };
  w.sim.events.on('enemyTelegraph', (e) => { if (watch && e.enemyId === king.id) tells++; });
  const R = { out: NaN, there: NaN, no: 0, still: 0, stillAt: '', track: [] }; let t = 0, n = 0, base = { ...king.pos }, since = 0;
  const step = () => {
    w.step(); t += DT;
    for (const a of w.sim.actors) if (a !== p) { add(a.pos.x); add(a.pos.y); add(a.pos.z); }
    if (Number.isNaN(R.out) && king.pos.z > -114.8) R.out = t;
    if (Number.isNaN(R.there) && king.pos.z > -114.8 && distXZ(king.pos, put) < 3.2) R.there = t;
    if (king.cannotReach()) R.no += DT;
    // (held: not a third of a metre in any time in which he has not reached the player and is in no attack of his own)
    const s = king.currentState();
    if (distXZ(king.pos, base) > 0.3 || distXZ(king.pos, put) < 3.2) { base = { ...king.pos }; since = t; } else if (t - since > R.still) { R.still = t - since; R.stillAt = `${at(king.pos)} ${s}`; }
    if (n++ % 60 === 0) R.track.push(`${f1(t)} ${at(king.pos)} ${s}`);
    if (n % 30 === 0) try { checkBodies(w.sim); } catch (e) { inside++; first ||= String(e.message).slice(0, 90); }
  };
  for (let i = 0; i < 180; i++) step();
  const begun = t, pts = [...OUT, ...ENDS[end]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], l = Math.hypot(bx - ax, bz - az); vx = ((bx - ax) / l) * RUN; vz = ((bz - az) / l) * RUN;
    for (let s = RUN * DT; s < l; s += RUN * DT) { stand(ax + ((bx - ax) * s) / l, az + ((bz - az) * s) / l, put.y + 0.45); step(); }
    stand(bx, bz, put.y + 0.45);
  }
  vx = vz = 0; const stands = t; watch = true;
  for (let i = 0; i < 25 * 60; i++) step();
  const men = king.henchmenList().filter((m) => m.alive());
  return { hash: h.toString(16), engaged: king.engaged, out: R.out - begun, there: R.there - begun, stands: stands - begun, R, tells, inside, first, end: { ...king.pos }, off: distXZ(king.pos, put), player: { ...put }, men: men.map((m) => `${m.id} ${f1(distXZ(m.pos, put))}`).join(' ') };
};
it.each(Object.keys(ENDS))('%s', (end) => {
  const [a, b] = [false, true].map((on) => play(on, end));
  for (const [name, r] of [['ridge as on main', a], ['new ridge', b]]) {
    console.log(`[exit] ${end} | ${name}: engaged ${r.engaged}, the player stops at ${at(r.player)} after ${f1(r.stands)} s | the King out of the breach after ${f1(r.out)} s, at him after ${f1(r.there)} s, ${r.tells} blows begun in the 25 s after | longest held ${f1(r.R.still)} s ${r.R.stillAt || '-'} | no way for ${f1(r.R.no)} s | ends at ${at(r.end)}, ${f1(r.off)} m off | men ${r.men || 'none'} | bodies in walls ${r.inside} ${r.first} | ${r.hash}`);
    console.log(`[exit] ${end} | ${name}, second by second: ${r.R.track.join(' | ')}`);
  }
  console.log(`[exit] ${end}: ${a.hash === b.hash ? 'IDENTICAL at every step' : `different; his two ends are ${f1(distXZ(a.end, b.end))} m apart`}`);
  for (const r of [a, b]) { expect(r.engaged).toBe(true); expect(r.out).toBeGreaterThan(0); expect(r.there).toBeGreaterThan(0); }
}, 0);
