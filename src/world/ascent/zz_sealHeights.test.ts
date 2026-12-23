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
        for (let x = x0 - 1; x <= x1 + 1; x += 0.25) for (let d = 0.4; d <= far; d += 0.25) {
          const z = face - up * d;
          if (ph.terrain.slopeDeg(x, z) <= 50) { const y = ph.terrainHeight(x, z); if (y > g.y) g = { x, y, z }; }
          const q = ph.groundHeight(x, z, top - 1);
          if (q.solid && !q.solid.slideTop && q.solid.tag !== 'trunk' && !own.includes(q.solid) && q.y > t.y) t = { x, y: q.y, z, tag: q.solid.tag };
        }
        return `within ${far} m: ground ${g.y.toFixed(2)} at (${g.x?.toFixed(1)}, ${g.z?.toFixed(1)}), the edge ${(top - g.y).toFixed(2)} over it${t.y > -Infinity ? `; a top ${t.y.toFixed(2)} (${t.tag}) at (${t.x.toFixed(1)}, ${t.z.toFixed(1)}), ${(top - t.y).toFixed(2)} under the edge` : ''}`;
      });
      n++;
      console.log(`GATE seed ${seed}, fort ${f.id}: x ${x0.toFixed(1)}…${x1.toFixed(1)}, z ${S.min.z.toFixed(1)}…${S.max.z.toFixed(1)}, leaves to ${S.max.y.toFixed(1)}, edge at ${top.toFixed(1)}; ${own.map((s) => `${s.tag} ${s.box.max.y.toFixed(1)}`).join(', ')}; ${row.join(' | ')}`);
    }
  }
  expect(n).toBe(9);
});
