// BENCH, never merged: HOW LONG A HEAVY STANDS STUCK, for every fight of palaceCourts.measure.test.ts, without a change to it. Stuck: awake, free to
// walk and wanting to, and yet within 0.3 m of one place for 2 s and more; the seconds count from the first. It only looks: it is read after each
// step. The figure goes to the end of the fight's own PCY line ("| stuck <s> s: #<id> <s> at (x, z)"); the count begins anew after it.
import { Sim } from '../../core/sim';
import { isHeavy } from '../heavy';

type B = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const at = new Map<number, { x: number; z: number; t: number }>();
const sum = new Map<number, { t: number; where: string }>();
const step = Sim.prototype.step;
Sim.prototype.step = function (this: Sim, ...a: Parameters<typeof step>) {
  const r = step.apply(this, a);
  const dt = a[1] ?? 1 / 60;
  for (const h of this.actors as B[]) {
    if (!isHeavy(h)) continue;
    const w = (h as B).wish, wants = h.alive() && (h as B).awareness() !== 'unaware' && (h as B).debug().action === 'none' && Math.hypot(w.x, w.z) > 0.3;
    const q = at.get(h.id);
    if (!wants || !q || Math.hypot(h.pos.x - q.x, h.pos.z - q.z) >= 0.3) {
      at.set(h.id, { x: h.pos.x, z: h.pos.z, t: 0 });
      continue;
    }
    const was = q.t;
    q.t += dt;
    if (q.t < 2) continue;
    const s = sum.get(h.id) ?? { t: 0, where: `(${h.pos.x.toFixed(1)}, ${h.pos.z.toFixed(1)})` };
    s.t += was < 2 ? q.t : dt;
    sum.set(h.id, s);
  }
  return r;
};
const log = console.log.bind(console);
console.log = (...a: unknown[]) => {
  if (typeof a[0] !== 'string' || !a[0].startsWith('PCY ')) return log(...a);
  const all = [...sum].map(([id, s]) => `#${id} ${s.t.toFixed(1)} at ${s.where}`);
  log(`${a[0]} | stuck ${[...sum.values()].reduce((n, s) => n + s.t, 0).toFixed(1)} s${all.length ? `: ${all.join(', ')}` : ''}`, ...a.slice(1));
  sum.clear();
  at.clear();
};
