// @ts-nocheck
import { it } from 'vitest';
import { buildJourney } from '../../ascent/journey';
import { closers } from '../../gateJoints';
it('round pieces near what shuts a line', { timeout: 600_000 }, () => {
  for (const seed of [1, 2, 3]) {
    const L = buildJourney(seed), rounds = L.solids.filter((s) => s.shape === 'cylinder');
    console.log(`ZC seed ${seed}: ${rounds.length} round pieces, ${closers(L).filter((c) => c.kind !== 'ward').length} doors, seals and bars`);
    // THE CLEAR WIDTH between a round piece and another: as the physics has it (the inscribed circle), and as the stated boxes give it
    const cen = (q) => [(q.box.min.x + q.box.max.x) / 2, (q.box.min.z + q.box.max.z) / 2], rad = (q) => Math.min(q.box.max.x - q.box.min.x, q.box.max.z - q.box.min.z) / 2;
    const stated = (a, b) => Math.hypot(Math.max(a.box.min.x - b.box.max.x, b.box.min.x - a.box.max.x, 0), Math.max(a.box.min.z - b.box.max.z, b.box.min.z - a.box.max.z, 0));
    const real = (a, b) => { const [x, z] = cen(a); if (b.shape === 'cylinder') { const [u, v] = cen(b); return Math.max(0, Math.hypot(x - u, z - v) - rad(a) - rad(b)); } return Math.max(0, Math.hypot(x - Math.max(b.box.min.x, Math.min(x, b.box.max.x)), z - Math.max(b.box.min.z, Math.min(z, b.box.max.z))) - rad(a)); };
    const others = [...L.solids, ...closers(L).filter((c) => c.kind !== 'ward').map((c) => ({ id: -1, tag: c.name, box: c.box }))], beside = (a) => others.filter((b) => b !== a && stated(a, b) < 3 && Math.min(a.box.max.y, b.box.max.y) - Math.max(a.box.min.y, b.box.min.y) > 0.9);
    const told = new Set();
    const wide = []; for (const a of rounds) for (const b of beside(a)) if (!(b.shape === 'cylinder' && b.id < a.id) && real(a, b) >= 0.7 && stated(a, b) < 0.7) wide.push(`#${a.id} ${a.tag} / #${b.id} ${b.tag} ${real(a, b).toFixed(2)}/${stated(a, b).toFixed(2)} at (${cen(a).map((v) => v.toFixed(0)).join(', ')})`);
    console.log(`ZC seed ${seed}: in the whole journey, pairs with 0.70 m and more for real and less as stated: ${wide.length}: ${wide.slice(0, 25).join(' | ')}`);
    for (const c of closers(L)) {
      const d = (s) => Math.hypot(Math.max(c.box.min.x - s.box.max.x, s.box.min.x - c.box.max.x, 0), Math.max(c.box.min.y - s.box.max.y, s.box.min.y - c.box.max.y, 0), Math.max(c.box.min.z - s.box.max.z, s.box.min.z - c.box.max.z, 0));
      const near = rounds.map((s) => [d(s), s]).filter(([q]) => q < 3).sort((a, b) => a[0] - b[0]);
      console.log(`ZC seed ${seed}, ${c.name} (${c.kind}): ${near.length ? near.map(([q, s]) => `#${s.id} ${s.tag} ${(s.box.max.x - s.box.min.x).toFixed(2)} x ${(s.box.max.z - s.box.min.z).toFixed(2)} at (${((s.box.min.x + s.box.max.x) / 2).toFixed(1)}, ${((s.box.min.z + s.box.max.z) / 2).toFixed(1)}), y ${s.box.min.y.toFixed(1)}..${s.box.max.y.toFixed(1)}, ${q.toFixed(2)} m off`).join(' | ') : 'none'}`);
      for (const [, a] of near) {
        if (told.has(a.id)) continue; told.add(a.id);
        const all = beside(a).map((b) => ({ b, r: real(a, b), s: stated(a, b) })).sort((p, q) => p.r - q.r), say = (q) => `#${q.b.id} ${q.b.tag} real ${q.r.toFixed(2)} stated ${q.s.toFixed(2)}`;
        console.log(`ZC    #${a.id} ${a.tag}: nearest ${all.length ? say(all[0]) : 'nothing within 3 m'}`);
        for (const q of all) if (q.r >= 0.7 && q.s < 0.7) console.log(`ZC    !!! seed ${seed}, ${c.name}: #${a.id} ${a.tag} and ${say(q)}: he fits, the stated boxes say no`);
      }
    }
  }
});
