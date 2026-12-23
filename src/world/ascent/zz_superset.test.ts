// PROBE ONLY (the mechanics lead's proof for the mended reach search): main's own search next to the new one, on the same levels, from the same starts, with the same doors and seals
// shut, Phase off. Every place main reaches and the new one does not is listed, in patches, with the first hop of main's that leads into it from ground both reach.
// `zz_closureMain.ts` is main's closure.ts, unchanged. On main he stands on slide-off tops: so the new search runs once like that ('stand': the walls and limits alone are compared)
// and once as it is meant ('touch').
import { expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildAscent } from './build';
import * as fresh from './closure';
import { buildJourney } from './journey';
import { wayPatches } from './validate';
import * as main from './zz_closureMain';
const f1 = (v: number) => v.toFixed(1);
// THE AREA IS 75 m ROUND EACH FORT here, 60 in the recorded counts: at the Ronin's fort on the journey 60 m end at z 429, and the flat ground on which he walks round the gorge's
// rock lies south of z 428. With it cut off, main's search came to the 4,600 places behind the rock by one wall run alone, and the mended one not at all.
const WIDE = 75;
type N = { x: number; y: number; z: number; solid: { id: number; tag?: string } | null };
const key = (n: N) => `${n.x},${n.z},${n.y.toFixed(2)},${n.solid?.id ?? -1}`;
const at = (n: N) => `(${f1(n.x)}, ${f1(n.y)}, ${f1(n.z)})${n.solid ? ` ${n.solid.tag ?? 'solid'} ${n.solid.id}` : ''}`;
it('the new search reaches at least what main does', { timeout: 7_200_000 }, () => {
  let compared = 0;
  for (const [layout, build] of [['journey', (s: number) => buildJourney(s)], ['today', (s: number) => buildAscent(s)]] as [string, (s: number) => Level][]) for (const seed of [1, 2, 3]) {
    const L = build(seed);
    for (const id of [1, 2, 3]) {
      const f = L.forts.find((q) => q.id === id)!, b = f.bounds;
      const dom = { x0: b.min.x - WIDE, z0: b.min.z - WIDE, x1: b.max.x + WIDE, z1: b.max.z + WIDE };
      const starts = [...L.checkpoints.map((c) => c.pos), L.spawns.player].filter((p) => p.x >= dom.x0 && p.x <= dom.x1 && p.z >= dom.z0 && p.z <= dom.z1).map((p) => ({ x: p.x, y: p.y, z: p.z }));
      const shut = [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])];
      const run = (m: typeof fresh | typeof main, tops?: 'stand' | 'touch') => {
        const was = { ...m.CLOSURE_OPTS }, t0 = Date.now();
        Object.assign(m.CLOSURE_OPTS, { phase: 'never' }, tops ? { slideTops: tops } : {});
        try { const cl = m.reachClosure(L, dom, starts, shut); return { cl, s: (Date.now() - t0) / 1000 }; } finally { Object.assign(m.CLOSURE_OPTS, was); }
      };
      const old = run(main), has = (c: { nodes: N[]; reached: Uint8Array }) => new Set(c.nodes.filter((_, i) => c.reached[i]).map(key));
      const A = has(old.cl);
      expect(A.size, `${layout} seed ${seed} fort ${id}: main's search tests something`).toBeGreaterThan(1000);
      for (const tops of ['stand', 'touch'] as const) {
        const now = run(fresh, tops), B = has(now.cl);
        const lost = old.cl.nodes.map((n, i) => ({ n, i })).filter(({ n, i }) => old.cl.reached[i] && !B.has(key(n)));
        const won = now.cl.nodes.filter((n, i) => now.cl.reached[i] && !A.has(key(n)));
        compared++;
        console.log(`SUPER ${layout} seed ${seed} fort ${id}, tops '${tops}': main ${A.size} (${old.s.toFixed(0)} s), new ${B.size} (${now.s.toFixed(0)} s); LOST ${lost.length}, new places ${won.length}`);
        const P = (l: N[]) => wayPatches(l.map((n) => ({ x: n.x, y: n.y, z: n.z, on: null }))).sort((p, q) => q.n - p.n);
        for (const w of P(lost.map((q) => q.n)).slice(0, 12)) console.log(`SUPER    lost: ${w.n} at x ${w.x.join('…')}, z ${w.z.join('…')}, y ${w.y.join('…')}`);
        // the hops of main's own tree from ground both reach into what is lost: how much hangs on each
        const under = new Map<number, number>(), gone = new Set(lost.map((q) => q.i));
        for (const { i } of lost) { let k = i; while (old.cl.parent[k] >= 0 && gone.has(old.cl.parent[k])) k = old.cl.parent[k]; under.set(k, (under.get(k) ?? 0) + 1); }
        for (const [k, n] of [...under].sort((p, q) => q[1] - p[1]).slice(0, 12)) { const u = old.cl.parent[k]; console.log(`SUPER    ${n} hang on main's hop ${u >= 0 ? at(old.cl.nodes[u]) : 'a start'} → ${at(old.cl.nodes[k])}${old.cl.wall?.[k] ? ', by a wall run' : ''}`); }
        for (const w of P(won).slice(0, 6)) console.log(`SUPER    new: ${w.n} at x ${w.x.join('…')}, z ${w.z.join('…')}, y ${w.y.join('…')}`);
      }
    }
  }
  expect(compared).toBe(36);
});
