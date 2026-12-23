// @ts-nocheck
// PROBE ONLY: the ground of the moat round the Bandit King's fort (11d530ac) with the culvert's two stone fronts and the water (41594eb0), on against off: which places does main's reach search win and lose within
// 75 m of the fort, in patches, with the first hop into what is new? And do the fort's walls keep their feet under the ground along their outer faces?
import { expect, it } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { BANDIT_MOAT_ON } from '../banditMoat';
import { reachClosure, CLOSURE_OPTS } from './closure';
import { buildJourney } from './journey';
import { wayPatches } from './validate';
const at = (n) => `(${n.x.toFixed(1)}, ${n.y.toFixed(1)}, ${n.z.toFixed(1)})`;
it('the moat, on against off', { timeout: 7_200_000 }, () => {
  let done = 0;
  for (const seed of [1, 2, 3]) {
    const build = (on) => { const was = BANDIT_MOAT_ON.on; BANDIT_MOAT_ON.on = on; try { return buildJourney(seed); } finally { BANDIT_MOAT_ON.on = was; } };
    const off = build(false), on = build(true), f = on.forts.find((q) => q.id === 1), b = f.bounds;
    const dom = { x0: b.min.x - 75, z0: b.min.z - 75, x1: b.max.x + 75, z1: b.max.z + 75 };
    // (which solids the digging takes, and which only got another number)
    const flat = (q) => JSON.stringify({ ...q, id: 0 }), left = new Map(); for (const q of on.solids) left.set(flat(q), (left.get(flat(q)) ?? 0) + 1);
    const took = off.solids.filter((q) => { const k = flat(q), n = left.get(k) ?? 0; if (n) left.set(k, n - 1); return !n; }), more = [...left].filter(([, n]) => n > 0).map(([k]) => JSON.parse(k));
    console.log(`MOAT seed ${seed}: solids ${off.solids.length} → ${on.solids.length}; gone or changed ${took.length}: ${took.slice(0, 12).map((q) => `${q.tag ?? q.material} ${at(q.box.min)}…${at(q.box.max)}`).join(' | ')}; new or changed ${more.length}: ${more.slice(0, 12).map((q) => `${q.tag ?? q.material} ${at(q.box.min)}…${at(q.box.max)}`).join(' | ')}`);
    const same = (k) => JSON.stringify(off[k]) === JSON.stringify(on[k]);
    console.log(`MOAT seed ${seed}: bounds ${at(b.min)} … ${at(b.max)}; solids equal ${same('solids')}, zones ${same('zones')}, enemies ${JSON.stringify(off.spawns.enemies) === JSON.stringify(on.spawns.enemies)}, decor ${off.decor.length} → ${on.decor.length}`);
    const run = (L) => {
      const was = CLOSURE_OPTS.phase;
      CLOSURE_OPTS.phase = 'never';
      const starts = [...L.checkpoints.map((c) => c.pos), L.spawns.player].filter((p) => p.x >= dom.x0 && p.x <= dom.x1 && p.z >= dom.z0 && p.z <= dom.z1).map((p) => ({ ...p }));
      try { return reachClosure(L, dom, starts, [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])]); } finally { CLOSURE_OPTS.phase = was; }
    };
    const A = run(off), B = run(on);
    const set = (c) => c.nodes.map((n, i) => ({ n, i })).filter(({ i }) => c.reached[i]);
    const a = set(A), c = set(B);
    const near = (l) => { const m = new Map(); for (const { n } of l) { const k = `${Math.floor(n.x)} ${Math.floor(n.z)}`; (m.get(k) ?? m.set(k, []).get(k)).push(n.y); } return m; };
    const inA = near(a), inB = near(c);
    // (the trench's own bed is lower by design: a place counts as the same when it is in the same square metre within 0.6 m of height)
    const has = (m, n) => (m.get(`${Math.floor(n.x)} ${Math.floor(n.z)}`) ?? []).some((y) => Math.abs(y - n.y) < 0.6);
    const won = c.filter(({ n }) => !has(inA, n)), lost = a.filter(({ n }) => !has(inB, n));
    const P = (l) => wayPatches(l.map(({ n }) => ({ x: n.x, y: n.y, z: n.z, on: n.solid?.id ?? null }))).sort((p, q) => q.n - p.n);
    console.log(`MOAT seed ${seed}: ${a.length} places without it, ${c.length} with it; new ${won.length}, gone ${lost.length}`);
    for (const [name, l] of [['new', won], ['gone', lost]]) for (const w of P(l).slice(0, 14)) console.log(`MOAT seed ${seed}   ${name}: ${w.n} at x ${w.x.join('…')}, z ${w.z.join('…')}, y ${w.y.join('…')}`);
    const fresh = new Set(won.map((q) => q.i)), first = won.filter(({ i }) => B.parent[i] < 0 || !fresh.has(B.parent[i])).slice(0, 14);
    for (const { n, i } of first) console.log(`MOAT seed ${seed}   first hop into new ground: ${B.parent[i] < 0 ? 'a start' : at(B.nodes[B.parent[i]])} → ${at(n)}${n.solid ? ` on ${n.solid.tag} ${n.solid.id}` : ''}`);
    // the walls' feet along their outlines
    const hf = new Heightfield(on.terrain), bad = [];
    let walls = 0;
    for (const s of on.solids) {
      const q = s.box;
      if (q.max.x < b.min.x - 6 || q.min.x > b.max.x + 6 || q.max.z < b.min.z - 6 || q.min.z > b.max.z + 6 || q.max.y - q.min.y < 3 || q.min.y > 8) continue;
      walls++;
      let low = Infinity;
      for (let x = q.min.x; x <= q.max.x + 1e-6; x += 0.25) for (const z of [q.min.z, q.max.z]) low = Math.min(low, hf.height(Math.min(x, q.max.x), z));
      for (let z = q.min.z; z <= q.max.z + 1e-6; z += 0.25) for (const x of [q.min.x, q.max.x]) low = Math.min(low, hf.height(x, Math.min(z, q.max.z)));
      if (low < q.min.y) bad.push(`#${s.id} ${s.tag ?? s.material} foot ${q.min.y.toFixed(2)}, ground ${low.toFixed(2)} at ${at(q.min)}`);
    }
    console.log(`MOAT seed ${seed}: ${walls} tall pieces at the fort, ${bad.length} with their foot above the ground: ${bad.slice(0, 10).join(' | ') || 'none'}`);
    done++;
  }
  expect(done).toBe(3);
});
