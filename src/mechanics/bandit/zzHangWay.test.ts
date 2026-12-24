// @ts-nocheck
// PROBE ONLY, never to be merged: the falls deeper than his limit from places where the King hangs by an edge: which rule let him step, how far he drifts in the air; at 3 and at 9 m/s (his walk); the
// same for his ORDINARY steps today; and two cures.   [hd]
// THIS COPY: only the falls as committed, all of them, and from where he lands: is there a way for him to a player in his court, before his north wall, south of the fort (his planner, and its second look)?   [hw]
import { it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { bodyBox } from '../../core/physics';
import { distXZ } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { BANDIT_KING } from '../shared/tuning';
import { supportedAt } from './common';
import { BanditKing, KING_H, KING_R } from './king';
import { setupReal } from './kingkit';
import { GroundPlanner } from './groundPath';
const LIMIT = BANDIT_KING.walkMaxDrop, P = BanditKing.prototype, own = P.treads, f = (n) => n.toFixed(2);
const DIRS = Array.from({ length: 16 }, (_, k) => ({ x: Math.sin((k * Math.PI) / 8), z: Math.cos((k * Math.PI) / 8) }));
it('way', () => {
  const lv = buildJourney(1), sp = lv.spawns.enemies.find((e) => e.boss === 'banditKing'), pl = { ...sp.pos, x: sp.pos.x + 3 };
  const w = setupReal([{ ...sp }], pl, lv, 0, { henchmen: false, check: false }), k = w.king(), ph = w.sim.physics, ctx = w.ctx();
  for (let i = 0; i < 240; i++) { k.decideIn = 1; Object.assign(w.player.pos, pl); w.player.health.hp = w.player.health.max; w.step(scriptedInput([], [], [], 0)); }
  console.log(`[hd] state ${k.currentState()}`);
  // gravity, measured: his fall from 20 m in 0.5 s
  const put = (p) => { Object.assign(k.pos, p); Object.assign(k.vel, { x: 0, y: 0, z: 0 }); k.campTarget = false; k.grounded = true; k.aside = null; k.asideAt = null; k.heldT = 0; };
  put({ x: 0, y: 40, z: -140 }); k.grounded = false; for (let i = 0; i < 30; i++) { k.wish = { x: 0, z: 0 }; k.integrate(ctx, false); } const G = -k.vel.y / 0.5; console.log(`[hd] gravity ${f(G)}`);
  let by = '';
  const rule = (cure) => { P.treads = function (c, from, x, z, hangs) {
    if (supportedAt(c.physics, from, x, z, KING_R, KING_H, LIMIT)) { by = hangs ? 'middle (hanging)' : 'ordinary'; return true; }
    if (!hangs || !own.call(this, c, from, x, z, hangs)) return false;
    if (cure === 'lands') { const y = this.restsAt(c, x, z, from.y), h = from.y - y; if (h > 0.4) { const t = Math.sqrt((2 * h) / G); for (const q of [0.34, 0.67, 1, 1.25]) if (from.y - this.restsAt(c, x + this.vel.x * t * q, z + this.vel.z * t * q, from.y) > LIMIT + 0.02) return false; } }
    by = 'body (hanging)'; return true; }; };
  const push = (place, d, speed, cure) => { put(place); let floor = place.y, last = { ...place }, pred = 0, who = '', moved = false;
    for (let i = 0; i < 180; i++) { const hung = k.hangs(ctx), v = cure === 'slow' && (hung || !k.grounded) ? Math.min(speed, 1) : speed; k.wish = { x: d.x * v, z: d.z * v }; k.yaw = Math.atan2(d.x, d.z); by = ''; const was = k.grounded, b = { ...k.pos }; k.integrate(ctx, false); w.sim.time += 1 / 60;
      if (distXZ(k.pos, place) > 0.3) moved = true; if (was && !k.grounded) { last = b; who = by; pred = b.y - k.restsAt(ctx, k.pos.x, k.pos.z, b.y); }
      const deep = floor - k.pos.y; if (!k.grounded && deep < 4) continue;
      if (deep > LIMIT + 0.05) return { moved, deep, who: who || by, pred, drift: distXZ(k.pos, last), at: { ...k.pos } };
      floor = k.pos.y; if (!k.hangs(ctx)) break; }
    return { moved, deep: 0 }; };
  const top = (x, z, from) => Math.max(...[[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => ph.groundHeight(x + i * KING_R * 0.98, z + j * KING_R * 0.98, from).y));
  const hang = [], stand = []; let n = 0;
  for (let x = -30; x <= 30; x += 0.9) for (let z = -166; z <= -110; z += 0.9) { let seen = null; for (const from of [30, 9]) { const y = top(x, z, from); if (!Number.isFinite(y) || y === seen || !ph.isFree(bodyBox({ pos: { x, y: y + 0.45, z }, radius: KING_R, height: KING_H - 0.5 }))) continue; seen = y; const at = { x, y: y + 0.01, z }; put(at); for (let i = 0; i < 6; i++) { k.wish = { x: 0, z: 0 }; k.integrate(ctx, false); } if (distXZ(k.pos, at) > 0.05 || Math.abs(k.pos.y - y) > 0.05 || !k.grounded) continue; if (k.hangs(ctx)) hang.push(at); else if (n++ % 4 === 0) stand.push(at); } }
  const tell = (name, places, speed, cure, list) => { const bad = []; let all = 0, moved = 0; for (const p of places) for (const d of DIRS) { all++; const r = push(p, d, speed, cure); if (r.moved) moved++; if (r.deep) bad.push([p, d, r]); }
    const by = {}; for (const [, , r] of bad) by[r.who] = (by[r.who] ?? 0) + 1; const s = bad.map((q) => q[2].deep).sort((a, b) => a - b);
    console.log(`[hd] ${name}, ${speed} m/s, ${cure}: ${places.length} places, ${moved} of ${all} pushes moved him; too deep ${bad.length} ${JSON.stringify(by)}; median ${s.length ? f(s[s.length >> 1]) : '-'}, deepest ${s.length ? f(s.at(-1)) : '-'}, over 2 m ${s.filter((q) => q > 2).length}`);
    for (const [p, d, r] of bad.sort((a, b) => b[2].deep - a[2].deep).slice(0, list)) console.log(`[hd]    (${f(p.x)}, ${f(p.y)}, ${f(p.z)}) toward ${f(d.x)}, ${f(d.z)}: fell ${f(r.deep)} by ${r.who}; under him at the edge ${f(r.pred)}; drift ${f(r.drift)} m, lands (${f(r.at.x)}, ${f(r.at.y)}, ${f(r.at.z)})`); };
  const W = BANDIT_KING.pursuit.wadeDepth, one = new GroundPlanner(ph, KING_R, KING_H, LIMIT, W), two = new GroundPlanner(ph, KING_R, KING_H, LIMIT, W, undefined, true);
  const goals = [['court', sp.pos.x + 3, sp.pos.z], ['north', -10, -112], ['south', -8, -164]].map(([m, x, z]) => [m, { x, y: ph.groundHeight(x, z, 9).y, z }]);
  const ways = (q) => goals.map(([m, g]) => `${m} ${Array.isArray(one.path(q, g, 1.4)) ? 'yes' : Array.isArray(two.path(q, g, 1.4)) ? 'yes (second look)' : 'NO'}`);
  rule('as committed');
  for (const speed of [3, 9]) { const spots = new Map(); let all = 0, none = 0; for (const p of hang) for (const d of DIRS) { const q = push(p, d, speed, 'as committed'); if (!q.deep) continue; all++; const key = `${Math.round(q.at.x)},${Math.round(q.at.z)}`, e = spots.get(key) ?? { n: 0, deep: 0, from: p, at: q.at, w: ways(q.at) }; e.n++; e.deep = Math.max(e.deep, q.deep); spots.set(key, e); if (e.w.every((t) => t.endsWith('NO'))) none++; }
    console.log(`[hw] ${speed} m/s: ${all} falls too deep onto ${spots.size} spots; ${none} of them with no way to any of the three players`);
    for (const e of [...spots.values()].sort((a, b) => b.deep - a.deep).slice(0, 40)) console.log(`[hw]    ${e.n} x, up to ${f(e.deep)} m, from (${f(e.from.x)}, ${f(e.from.y)}, ${f(e.from.z)}) onto (${f(e.at.x)}, ${f(e.at.y)}, ${f(e.at.z)}): ${e.w.join(', ')}`); }
  P.treads = own;
}, 0);
