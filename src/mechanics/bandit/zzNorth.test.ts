// @ts-nocheck
// PROOF ONLY, never to be merged: the King from the middle of his court to a player who stands south of his fort (moat off): does he stand on the north side, four ways: with neither cure, with
// his kept goal, with `fromHere`, with both; and a trace of what he waits for there.   [no] SUM lines, [nt] trace
import { it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { distXZ } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { BANDIT_MOAT_ON } from '../../world/banditMoat';
import { isPartial, PENDING } from './groundPath';
import { BanditKing } from './king';
import { setupReal } from './kingkit';
const here = BanditKing.prototype.fromHere, g = (q) => (q ? `(${q.x.toFixed(1)},${q.y.toFixed(1)},${q.z.toFixed(1)})` : '-');
const run = (lv, spawn, cx, z, keep, cure, trace) => {
  BanditKing.prototype.fromHere = cure ? here : function (_c, way) { return way.map((q) => ({ ...q })); };
  const w = setupReal(lv.spawns.enemies.filter((e) => distXZ(e.pos, spawn.pos) < 40), { ...spawn.pos, x: spawn.pos.x + 3 }, lv, 0, { henchmen: true, check: false }), p = w.player, king = w.king(), ph = w.sim.physics;
  const gr = (x, zz, from = 40) => ({ x, y: ph.groundHeight(x, zz, from).y + 0.01, z: zz });
  const pin = { at: null }, up = p.update.bind(p); p.update = (c) => { p.health.hp = p.health.max; Object.assign(p.pos, pin.at); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); up(c); Object.assign(p.pos, pin.at); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); };
  const hold = (at, s, each) => { pin.at = at; for (let i = 1; i <= s * 60; i++) { if (!keep) king.planAsk = null; king.health.hp = king.health.max; w.step(scriptedInput([], [], [], 0)); if (each?.(i)) return; } };
  hold(gr(cx, -148.5, 7), 4); for (let i = 0; i < 480 && !['approach', 'hold'].includes(king.currentState()); i++) hold(pin.at, 1 / 60);
  Object.assign(king.pos, gr(0, -140, 7)); Object.assign(king.vel, { x: 0, y: 0, z: 0 });
  const at = gr(-8, z); hold(at, 0.05); let T = 0, spot = { ...king.pos }, since = 0, best = { s: 0 }, there = Infinity, last = '';
  if (trace) { const fw = king.findWay.bind(king), pw = king.planWaypoint.bind(king), wa = king.wayAside.bind(king), ex = king.excludeStalledLeg.bind(king), say = (s) => console.log(`[nt] ${T.toFixed(2)} ${s}`);
    king.findWay = (c, ask, q, dy, av) => { const r = fw(c, ask, q, dy, av), l = king.looks[ask]; if (r !== PENDING && ask === 'plan') say(`asks for ${g(q)}: ${r === null ? 'NO WAY' : isPartial(r) ? `part ${r.partial.length}` : `${r.length} points: ${r.slice(0, 5).map(g).join(' ')}`}${king.planSteep ? ' second look' : ''}${l ? ` | look open ${l.open} way ${l.way?.length ?? '-'}` : ''}`); return r; };
    king.planWaypoint = (...x) => { const r = pw(...x), k = r ? g(r) : 'STRAIGHT'; if (k !== last) say(`walks to ${k}`); last = k; return r; };
    king.wayAside = (...x) => { const r = wa(...x); say(`STEP ASIDE ${JSON.stringify(r)}`); return r; }; king.excludeStalledLeg = (...x) => { say('LEG CLOSED'); return ex(...x); }; }
  hold(at, 75, (i) => { T = i / 60; if (distXZ(king.pos, spot) >= 0.5 || !['approach', 'hold'].includes(king.currentState())) { spot = { ...king.pos }; since = T; } if (T - since > best.s) best = { s: T - since, at: { ...king.pos }, from: since }; if (distXZ(king.pos, at) < 10 && there === Infinity) there = T;
    if (trace && i % 30 === 0) console.log(`[nt] ${T.toFixed(1)}   at ${g(king.pos)} ${king.currentState()} v ${Math.hypot(king.vel.x, king.vel.z).toFixed(1)} wish ${king.wish ? `${king.wish.x.toFixed(1)},${king.wish.z.toFixed(1)}` : '-'} ground ${king.grounded} held ${(king.heldT ?? 0).toFixed(2)} stall ${king.stallTurn} campStall ${king.campDetouring} unreach ${king.unreachable} campTarget ${king.campTarget} dist ${distXZ(king.pos, at).toFixed(1)}`);
    return !trace && T - since > 40; });
  BanditKing.prototype.fromHere = here; return { best, there };
};
it('four ways', () => {
  const lv = buildJourney(1), spawn = lv.spawns.enemies.find((e) => e.boss === 'banditKing'); let worst = null;
  for (const [name, keep, cure] of [['neither', false, false], ['kept goal alone', true, false], ['fromHere alone', false, true], ['both', true, true]]) for (const z of [-163, -164]) {
    const rows = [-4, -2, 0, 2, 4].map((cx) => { const r = run(lv, spawn, cx, z, keep, cure, false); if (keep && r.best.s > 40 && !worst) worst = [cx, z, keep, cure]; return r; });
    console.log(`[no] ${name}, player z ${z}: longest stand ${rows.map((r) => `${r.best.s.toFixed(1)}${r.best.s > 4 ? ` at ${g(r.best.at)}` : ''}`).join(' | ')} (ended at 40 s) | within 10 m after ${rows.map((r) => r.there.toFixed(1)).join(' ')} s`);
  }
  BANDIT_MOAT_ON.on = true; const lm = buildJourney(1), sm = lm.spawns.enemies.find((e) => e.boss === 'banditKing');
  for (const [name, keep, cure] of [['neither', false, false], ['kept goal alone', true, false], ['both', true, true]]) {
    const rows = [-4, -2, 0, 2, 4].map((cx) => run(lm, sm, cx, -164, keep, cure, false));
    console.log(`[no] MOAT ON, ${name}, player z -164: longest stand ${rows.map((r) => `${r.best.s.toFixed(1)}${r.best.s > 4 ? ` at ${g(r.best.at)}` : ''}`).join(' | ')} (ended at 40 s) | within 10 m after ${rows.map((r) => r.there.toFixed(1)).join(' ')} s`);
  }
  BANDIT_MOAT_ON.on = false;
  if (!worst) worst = [0, -163, true, true]; console.log(`[nt] trace of ${JSON.stringify(worst)}`); run(lv, spawn, ...worst, true);
}, 0);
