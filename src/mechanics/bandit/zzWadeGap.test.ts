// @ts-nocheck
// PROBE ONLY, never to be merged: kingWade's nine starts to a player at (-8, -164): his longest stretch without coming 2 m nearer or attacking, as committed and with the second look begun while the
// first is still searching; and a trace of the two starts that miss 4 s.   [wg] figures, [wt] trace
import { it } from 'vitest';
import { scriptedInput } from '../../core/input';
import { distXZ } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { BANDIT_MOAT_ON } from '../../world/banditMoat';
import { isPartial, PENDING } from './groundPath';
import { BanditKing } from './king';
import { setupReal } from './kingkit';
const P = BanditKing.prototype, own = P.findWay, g = (q) => (q ? `(${q.x.toFixed(1)},${q.y.toFixed(1)},${q.z.toFixed(1)})` : '-');
const early = function (c, ask, goal, dy, av) {
  const r = own.call(this, c, ask, goal, dy, av); if (ask !== 'plan') return r;
  if (r !== PENDING) { this.zzSince = null; return r; }
  if (!this.zzSince || distXZ(this.zzSince.goal, goal) > 1.5) this.zzSince = { t: c.time, goal: { ...goal } };
  const l = this.looks.plan, fresh = l && distXZ(l.goal, goal) <= 1.5 && (l.open || c.time - l.at <= 2);
  if (c.time - this.zzSince.t >= 0.3 && !fresh) this.looks.plan = { goal: { ...goal }, goalDy: dy, avoid: av, open: true, way: null, at: -Infinity };
  return r;
};
const run = (lv, x, z, trace, name) => {
  const spawn = lv.spawns.enemies.find((e) => e.boss === 'banditKing'), w = setupReal([{ ...spawn }], { ...spawn.pos, x: spawn.pos.x + 3 }, lv, 0, { henchmen: false, check: false }), p = w.player, king = w.king(), ph = w.sim.physics;
  const gr = (a, b) => ({ x: a, y: ph.groundHeight(a, b, 40).y + 0.01, z: b });
  const hold = (at, s, each) => { for (let i = 1; i <= Math.round(s * 60); i++) { Object.assign(p.pos, at); Object.assign(p.vel, { x: 0, y: 0, z: 0 }); p.health.hp = p.health.max; w.step(scriptedInput([], [], [], 0)); if (each?.(i / 60)) return; } };
  hold({ x: spawn.pos.x + 3, y: spawn.pos.y, z: spawn.pos.z }, 4); const at = gr(-8, -164); hold(at, 0.05); at.y = p.pos.y; Object.assign(king.pos, gr(x, z)); Object.assign(king.vel, { x: 0, y: 0, z: 0 });
  const left = () => { const way = king.plan?.path; if (!way?.length) return null; let best = Infinity, rest = 0; for (let i = way.length - 1; i >= 0; i--) { if (i < way.length - 1) rest += distXZ(way[i], way[i + 1]); best = Math.min(best, distXZ(way[i], king.pos) + rest); } return best; };
  let T = 0, wp = null, last = '', lk = ''; const say = (s) => { if (trace && T <= 9) console.log(`[wt] ${name} ${T.toFixed(2)} ${s}`); };
  if (trace) { const fw = king.findWay.bind(king), pw = king.planWaypoint.bind(king), wa = king.wayAside.bind(king);
    king.findWay = (c, ask, q, dy, av) => { const r = fw(c, ask, q, dy, av), l = king.looks[ask], k = `${ask} ${g(q)}: ${r === PENDING ? 'PENDING' : r === null ? 'NO WAY' : isPartial(r) ? 'part' : `${r.length} points, begins ${distXZ(r[0], king.pos).toFixed(1)} m off`}; look ${l ? `open ${l.open} way ${l.way?.length ?? '-'}` : '-'}`; if (k !== lk) say(`asks ${k}`); lk = k; return r; };
    king.planWaypoint = (...a) => (wp = pw(...a)); king.wayAside = (...a) => { const r = wa(...a); say(`STEP ASIDE ${JSON.stringify(r)}`); return r; }; }
  const log = []; let there = Infinity, state = king.currentState(), began = false, tick = 0, afoot = null;
  hold(at, 35, (t) => { T = t; if (state === 'approach') afoot ??= t; if (king.currentState() === 'tell' && state !== 'tell') began = true; if (king.currentState() !== state) say(`state ${king.currentState()}`); state = king.currentState();
    if (afoot !== null && ++tick % 6 === 0) { log.push({ left: left(), began, t }); began = false; }
    const k = wp ? g(wp) : 'STRAIGHT'; if (k !== last) say(`walks to ${k}`); last = k; if (trace && Math.round(t * 60) % 20 === 0) say(`   at ${g(king.pos)} v ${Math.hypot(king.vel.x, king.vel.z).toFixed(1)} wish ${king.wish ? `${king.wish.x.toFixed(1)},${king.wish.z.toFixed(1)}` : '-'} left ${left()?.toFixed(1) ?? '-'} hangs ${king.hangs(w.ctx())}`);
    if (distXZ(king.pos, at) < 10) there = t; return there < Infinity; });
  let gap = 0, gs = 0, ge = 0; for (let s = 0; s < log.length; s++) { const from = log.slice(s).find((q) => q.left !== null)?.left ?? Infinity; let e = s; while (e < log.length && !(e > s && log[e].began) && !((log[e].left ?? Infinity) <= from - 2)) e++; if ((e - s) / 10 > gap) { gap = (e - s) / 10; gs = log[s].t; ge = log[Math.min(e, log.length - 1)].t; } }
  return { there, gap, gs, ge, afoot };
};
it('gap', () => {
  for (const moat of [false, true]) { BANDIT_MOAT_ON.on = moat; const lv = buildJourney(1); BANDIT_MOAT_ON.on = false;
    for (const [name, fn] of [['as committed', own], ['second look at once', early]]) { P.findWay = fn; const rows = []; for (const dx of [-0.4, 0, 0.4]) for (const dz of [-0.4, 0, 0.4]) rows.push(run(lv, 18 + dx, -116.3 + dz, false, ''));
      console.log(`[wg] moat ${moat ? 'on' : 'off'}, ${name}: there ${rows.map((r) => r.there.toFixed(1)).join(' ')} | gap ${rows.map((r) => `${r.gap.toFixed(1)} (${r.gs.toFixed(1)}-${r.ge.toFixed(1)})`).join(' ')} | on foot from ${rows.map((r) => r.afoot?.toFixed(1)).join(' ')}`); }
    if (!moat) for (const [x, z] of [[17.6, -116.3], [18.4, -115.9]]) for (const [name, fn] of [['committed', own], ['at once', early]]) { P.findWay = fn; run(lv, x, z, true, `(${x}, ${z}) ${name}`); } }
  P.findWay = own;
}, 0);
