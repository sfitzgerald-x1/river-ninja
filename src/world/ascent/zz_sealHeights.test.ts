// @ts-nocheck
// PROBE ONLY: the three gates of the journey, posts, leaves and lintel: how high does the edge stand over the ground right in front of it, on the arena's side? For each the
// highest ground within 1, 3, 6 and 12 m of its face, and the highest solid top there he could stand on. The player holds an edge at most 6.7 m over his last firm place.
import { expect, it } from 'vitest';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from './journey';
import { beyondSeal } from './closure';
it('the gates over the ground before them', { timeout: 1_200_000 }, () => {
  let n = 0;
  for (const seed of [1, 2, 3]) {
    const L = buildJourney(seed), ph = new PhysicsWorld(L);
    for (const f of L.forts.filter((q) => q.seal?.length)) {
      const S = f.seal.at(-1), past = beyondSeal(S, L)[4], up = past.z > S.max.z ? 1 : -1;
      const own = L.solids.filter((s) => (s.tag === 'seal-post' || s.tag === 'seal-lintel') && s.box.max.x > S.min.x - 3 && s.box.min.x < S.max.x + 3 && s.box.max.z > S.min.z - 3 && s.box.min.z < S.max.z + 3);
      const top = Math.max(S.max.y, ...own.map((s) => s.box.max.y)), x0 = Math.min(S.min.x, ...own.map((s) => s.box.min.x)), x1 = Math.max(S.max.x, ...own.map((s) => s.box.max.x)), face = up > 0 ? S.min.z : S.max.z;
      const row = [1, 3, 6, 12].map((far) => {
        let g = { y: -Infinity }, t = { y: -Infinity };
        for (let x = x0 + 0.4; x <= x1 - 0.4; x += 0.25) for (let d = 0.4; d <= far; d += 0.25) {
          const z = face - up * d;
          if (ph.terrain.slopeDeg(x, z) <= 50 && ph.terrainHeight(x, z) < top - 3) { // (the way itself, not the rim of the cut beside it)
            const y = ph.terrainHeight(x, z); if (y > g.y) g = { x, y, z }; }
          const q = ph.groundHeight(x, z, top - 1);
          if (q.solid && !q.solid.slideTop && q.solid.tag !== 'trunk' && !own.includes(q.solid) && q.y > t.y) t = { x, y: q.y, z, tag: q.solid.tag };
        }
        return `within ${far} m: ground ${g.y.toFixed(2)} at (${g.x?.toFixed(1)}, ${g.z?.toFixed(1)}), the edge ${(top - g.y).toFixed(2)} over it${t.y > -Infinity ? `; a top ${t.y.toFixed(2)} (${t.tag}) at (${t.x.toFixed(1)}, ${t.z.toFixed(1)}), ${(top - t.y).toFixed(2)} under the edge` : ''}`;
      });
      // every solid with a face he could run on (upright, 1.5 m or more, nothing that sheds him) within 14 m of the gate on the arena's side, the gate's own parts left out
      const near = L.solids.filter((s) => s.shape !== 'cylinder' && !s.slideTop && !['trunk', 'vine', 'ward'].includes(s.tag) && !own.includes(s) && s.box.max.y - s.box.min.y >= 1.5)
        .map((s) => { const b = s.box, off = Math.hypot(Math.max(b.min.x - x1, 0, x0 - b.max.x), Math.max(b.min.z - S.max.z, 0, S.min.z - b.max.z)); return { s, b, off, out: b.max.y - ph.terrainHeight((b.min.x + b.max.x) / 2, up > 0 ? b.min.z - 0.4 : b.max.z + 0.4) }; })
        .filter((q) => q.off <= 14 && q.out >= 1.5 && (up > 0 ? q.b.min.z < S.max.z : q.b.max.z > S.min.z)).sort((a, b) => a.off - b.off);
      if (seed === 1) console.log(`GATE seed ${seed}, fort ${f.id}: ${near.length} plain solids within 14 m: ${near.slice(0, 30).map(({ s, b, off, out }) => `${s.tag ?? s.material} ${s.id} x ${b.min.x.toFixed(1)}…${b.max.x.toFixed(1)} z ${b.min.z.toFixed(1)}…${b.max.z.toFixed(1)} top ${b.max.y.toFixed(1)}, ${out.toFixed(1)} m out of the ground, ${off.toFixed(1)} m off`).join('; ')}`);
      n++;
      // the bed of the way through it, in the middle, every metre from 12 m before its face to 4 m past it
      const mid = (x0 + x1) / 2, bed = []; for (let d = -4; d <= 12; d++) { let lo = Infinity, at = 0; for (let x = x0; x <= x1; x += 0.25) { const y = ph.terrainHeight(x, face - up * d); if (y < lo) (lo = y), (at = x); } bed.push(`${d}: ${lo.toFixed(1)} at x ${at.toFixed(1)}`); }
      if (seed === 1) console.log(`GATE seed ${seed}, fort ${f.id}: ${(S.max.z - S.min.z).toFixed(1)} m deep; the lowest ground across it, m before its face: ${bed.join(', ')}`);
      console.log(`GATE seed ${seed}, fort ${f.id}: x ${x0.toFixed(1)}…${x1.toFixed(1)}, z ${S.min.z.toFixed(1)}…${S.max.z.toFixed(1)}, leaves to ${S.max.y.toFixed(1)}, edge at ${top.toFixed(1)}; ${own.map((s) => `${s.tag} ${s.box.max.y.toFixed(1)}`).join(', ')}; ${row.join(' | ')}`);
    }
  }
  expect(n).toBe(9);
});
