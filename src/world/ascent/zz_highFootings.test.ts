// @ts-nocheck
// PROBE ONLY: from where can he come at a gate? For each of the three seals, shut, with what he has there (no Phase): every place the reach search gets him to on the approach side within
// 55 m of it, highest first, nothing that sheds him: how far under the gate's edge, how far away. FLIGHT: without a wall he keeps 3.83 m over his footing to 20 m, 2.74 at 30 (the
// Movement Audit, every ability); so "edge minus footing minus that" is the air left on paper, below 3.6 the place has to be flown.
import { expect, it } from 'vitest';
import { buildJourney } from './journey';
import { beyondSeal, CLOSURE_OPTS, reachClosure } from './closure';
import { wayPatches } from './validate';
const rise = (d) => (d <= 20 ? 3.83 : d <= 30 ? 3.83 - 0.109 * (d - 20) : d <= 40 ? 2.74 - 0.86 * (d - 30) : -5.86 - (d - 40));
for (const seed of [1, 2, 3])
  it(`high footings before the gates, seed ${seed}`, { timeout: 1_800_000 }, () => {
    const l = buildJourney(seed), B = l.bounds, sealed = l.forts.filter((f) => f.seal?.length).slice(0, 3);
    for (let k = 0; k < sealed.length; k++) {
      const was = CLOSURE_OPTS.phase; CLOSURE_OPTS.phase = 'never';
      const starts = k === 0 ? [l.spawns.player] : beyondSeal(sealed[k - 1].seal.at(-1), l).slice(2, 12);
      let cl; try { cl = reachClosure(l, { x0: B.min.x, z0: B.min.z, x1: B.max.x, z1: B.max.z }, starts.map((p) => ({ x: p.x, z: p.z, y: p.y })), sealed.slice(k).flatMap((f) => f.seal)); } finally { CLOSURE_OPTS.phase = was; }
      const S = sealed[k].seal.at(-1), edge = S.max.y + 1, off = (n) => Math.hypot(Math.max(S.min.x - n.x, 0, n.x - S.max.x), Math.max(S.min.z - n.z, 0, n.z - S.max.z));
      const near = cl.nodes.filter((n, i) => cl.reached[i] && !n.solid?.slideTop && n.z < S.max.z && off(n) <= 55), air = (n) => edge - n.y - rise(off(n));
      const shed = cl.nodes.filter((n, i) => cl.reached[i] && n.solid?.slideTop && n.z < S.max.z && off(n) <= 55 && n.y > edge - 8.7).length;
      console.log(`HIGH seed ${seed}, seal ${sealed[k].id}: edge ${edge.toFixed(1)}; ${near.length} places within 55 m before it; over the lead's 8.7 m line (above ${(edge - 8.7).toFixed(1)}): ${near.filter((n) => n.y > edge - 8.7).length}, within 26 m ${near.filter((n) => n.y > edge - 8.7 && off(n) <= 26).length}; on paper less than 3.6 m of air: ${near.filter((n) => air(n) < 3.6).length}; (${shed} more on tops that shed him)`);
      const bad = near.filter((n) => n.y > edge - 8.7 || air(n) < 3.6);
      for (const w of wayPatches(bad.map((n) => ({ x: n.x, y: n.y, z: n.z, on: null }))).sort((a, b) => b.y[1] - a.y[1]).slice(0, 25)) {
        const own = bad.filter((n) => n.x >= w.x[0] && n.x <= w.x[1] && n.z >= w.z[0] && n.z <= w.z[1] && n.y >= w.y[0] - 0.05 && n.y <= w.y[1] + 0.05), least = own.reduce((a, b) => (air(b) < air(a) ? b : a));
        console.log(`HIGH seed ${seed}, seal ${sealed[k].id}: ${w.n} at x ${w.x.join('…')}, z ${w.z.join('…')}, y ${w.y.join('…')} on ${[...new Set(own.map((n) => n.solid?.tag ?? (n.solid ? n.solid.material : 'ground')))].slice(0, 4).join(', ')}; least air ${air(least).toFixed(1)} m from (${least.x.toFixed(1)}, ${least.y.toFixed(1)}, ${least.z.toFixed(1)}), ${off(least).toFixed(1)} m away; how he gets there: ${cl.route(cl.nodes.indexOf(least)).slice(-4).map((n) => `(${n.x.toFixed(0)}, ${n.y.toFixed(1)}, ${n.z.toFixed(0)})${n.solid ? ` ${n.solid.tag ?? n.solid.material}${n.solid.slideTop ? ' SHEDS' : ''}` : ''}`).join(' > ')}`);
      }
    }
    expect(sealed.length).toBe(3);
  });
