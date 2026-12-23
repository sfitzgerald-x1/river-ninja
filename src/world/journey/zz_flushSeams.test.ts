// PROBE ONLY: where does something he can stand on end level with a top that sheds him? There he can shake on the spot while he holds forward (the Movement Audit, on the
// slot gorge's run-rocks): shed off the one, walked on to it again. Every slide-off top against every neighbour's top and the ground beside it, no more than a step
// (0.4 m) higher or lower, along at least half a metre of edge, with room for him over both. By kind, with places. It judges the shape only: not whether he comes there.
import { expect, it } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { isUnstandableTop } from '../../mechanics/shared/kinematics';
import { buildJourney } from '../ascent/journey';
const f = (v: number) => v.toFixed(1);
it('flush seams beside slide-off tops', { timeout: 3_600_000 }, () => {
  for (const seed of [1, 2, 3]) {
    const L = buildJourney(seed), ph = new PhysicsWorld(L), sheds = L.solids.filter((s) => s.slideTop);
    const free = (x: number, y: number, z: number) => ph.isFree(box3(x - 0.3, y + 0.05, z - 0.3, x + 0.3, y + 1.7, z + 0.3));
    const kinds = new Map<string, { n: number; m: number; at: string[] }>();
    let edges = 0;
    for (const s of sheds) {
      const b = s.box, near = L.solids.filter((q) => q !== s && q.box.max.x > b.min.x - 0.6 && q.box.min.x < b.max.x + 0.6 && q.box.max.z > b.min.z - 0.6 && q.box.min.z < b.max.z + 0.6 && q.box.max.y > b.max.y - 0.41 && q.box.max.y < b.max.y + 0.41);
      for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const len = nx ? b.max.z - b.min.z : b.max.x - b.min.x, n = Math.max(1, Math.round(len / 0.5)), hit = new Map<string, { k: number; first: string; dy: number }>();
        for (let i = 0; i < n; i++) {
          const t = (nx ? b.min.z : b.min.x) + ((i + 0.5) / n) * len, x = nx ? (nx > 0 ? b.max.x : b.min.x) : t, z = nx ? t : nz > 0 ? b.max.z : b.min.z;
          edges++;
          const ox = x + nx * 0.4, oz = z + nz * 0.4, ix = x - nx * 0.3, iz = z - nz * 0.3; // (0.4 m outside, 0.3 m in on the slide-off top)
          const over = (q: Solid) => ox > q.box.min.x && ox < q.box.max.x && oz > q.box.min.z && oz < q.box.max.z;
          const tops = near.filter(over).sort((a, c) => c.box.max.y - a.box.max.y), g = ph.terrainHeight(ox, oz);
          const on = tops[0] && tops[0].box.max.y >= g ? tops[0] : null, y = on ? on.box.max.y : g;
          if (Math.abs(y - b.max.y) > 0.4 || (on && isUnstandableTop(on)) || (!on && ph.terrain.slopeDeg(ox, oz) > 45)) continue;
          if (!free(ox, y, oz) || !free(ix, Math.max(b.max.y, y), iz)) continue;
          const k = `${s.tag ?? s.material} beside ${on ? (on.tag ?? on.material) : 'the ground'}`, h = hit.get(k) ?? { k: 0, first: `(${f(ox)}, ${f(y)}, ${f(oz)})`, dy: b.max.y - y };
          h.k++;
          hit.set(k, h);
        }
        for (const [k, h] of hit) if ((h.k * len) / n >= 0.5) { const q = kinds.get(k) ?? { n: 0, m: 0, at: [] }; q.n++; q.m += (h.k * len) / n; q.at.push(`${h.first} ${h.dy >= 0 ? '+' : ''}${h.dy.toFixed(2)}`); kinds.set(k, q); }
      }
    }
    console.log(`FLUSH seed ${seed}: ${sheds.length} slide-off tops, ${edges} places tried along their edges, ${kinds.size} kinds of seam within a step (the figure after a place: how far the slide-off top stands over it)`);
    for (const [k, q] of [...kinds].sort((a, b) => b[1].m - a[1].m)) console.log(`FLUSH seed ${seed}:   ${k}: ${q.n} edges, ${q.m.toFixed(0)} m; ${q.at.slice(0, 6).join(', ')}`);
    expect([...kinds.keys()].some((k) => k === 'gorge-fill beside run-rock'), 'the control: the gorge’s seam is found').toBe(true);
  }
});
