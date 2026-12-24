// @ts-nocheck
// PROOF ONLY, never to be merged: the count's bench at three places south of the King's fort, from his court, MOAT ON, three ways: main's King (neither cure), with his kept goal alone (#799),
// with both; and as soon as he stands over 5 s, what he waits for.   [moat] the bench's lines, [sd] which way, and the trace
import { it } from 'vitest';
import { distXZ } from '../../core/math';
import { BanditKing, KING_AI } from './king';
import { stand } from './zzStandFig';
const P = BanditKing.prototype, hangs = P.hangs, here = P.fromHere, wp = P.planWaypoint, up = P.update, g = (q) => (q ? `(${q.x.toFixed(2)},${q.y.toFixed(2)},${q.z.toFixed(2)})` : '-');
for (const [name, keep, cure] of [['today (#797 + #799)', true, false], ['with the whole southern cure', true, true]]) it(name, async () => {
  console.log(`[sd] WAY ${name}`); let told = 0; const seen = new WeakMap(), last = new WeakMap();
  P.hangs = cure ? hangs : () => false; KING_AI.wpReached = cure ? 0.6 : -1;
  let hung = 0, steps = 0; if (cure) P.hangs = function (c) { const h = hangs.call(this, c); steps++; if (h) hung++; return h; };
  P.fromHere = cure ? here : function (_c, way) { return way.map((q) => ({ ...q })); };
  P.planWaypoint = function (c, goal) { if (!keep) this.planAsk = null; const r = wp.call(this, c, goal); last.set(this, { goal, r }); return r; };
  P.update = function (c) {
    up.call(this, c); const s = seen.get(this) ?? { at: { ...this.pos }, t: c.time, n: 0 };
    if (distXZ(s.at, this.pos) >= 0.5 || !['approach', 'hold'].includes(this.currentState())) { s.at = { ...this.pos }; s.t = c.time; s.n = 0; }
    else if (c.time - s.t > 5 + s.n * 1.3 && s.n < 9 && told < 45) { s.n++; told++; const l = last.get(this) ?? {}, w = this.plan?.path;
      console.log(`[sd] ${name} | t ${c.time.toFixed(1)} stood ${(c.time - s.t).toFixed(1)} s at ${g(this.pos)} ${this.currentState()} v ${Math.hypot(this.vel.x, this.vel.z).toFixed(2)} wish ${this.wish ? `${this.wish.x.toFixed(2)},${this.wish.z.toFixed(2)}` : '-'} ground ${this.grounded} held ${(this.heldT ?? 0).toFixed(2)} | player ${g(c.player?.pos)} unreach ${this.unreachable} stallTurn ${this.stallTurn} campTarget ${this.campTarget} | goal ${g(l.goal)} waypoint ${g(l.r)} | plan ${w ? `${w.length}: ${w.slice(0, 5).map(g).join(' ')}` : 'none'} steep ${this.planSteep} age ${this.plan ? (c.time - this.plan.at).toFixed(1) : '-'} | hold ${g(this.holdSpot)} perch ${g(this.perchSpot)} edge ${JSON.stringify(this.edge)?.slice(0, 160)} | walls ${JSON.stringify((this.walls ?? []).map((q) => q.solid?.id ?? 'ground')).slice(0, 80)}`); }
    seen.set(this, s);
  };
  try { await stand([[true, true]], 10); } catch (e) { console.log(`[sd] ${name}: the bench ended with ${String(e.message).slice(0, 120)}`); } finally { console.log(`[sd] ${name}: he hung by an edge in ${hung} of ${steps} looks`); P.hangs = hangs; KING_AI.wpReached = 0.6; P.fromHere = here; P.planWaypoint = wp; P.update = up; }
}, 0);
