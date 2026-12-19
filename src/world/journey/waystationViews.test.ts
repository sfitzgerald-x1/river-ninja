// THE WAYSTATION's RIVER FALL (the lead's ruling af554602, the terrain coder's views): leg 3's 9 m fall at z 402 is the
// waystation's setting; from the road's eye (52, 368) and the shelf's east edge (62, 386) the 25 rays to its sheet stay
// clear of every solid and decor of ours (≤ 20 % hidden in all, the terrain's share included).
import { expect, it } from 'vitest';
import { withFalls } from '../water';
import { Heightfield } from '../../core/terrain';
import { composeLeg3 } from './compose';
it("the waystation's two views of the river fall: none of our structures in either corridor; ≤ 20 % hidden in all (seeds 1–3)", () => {
  for (const seed of [1, 2, 3]) {
    const C = composeLeg3(seed);
    const L = C.level;
    const hf = new Heightfield(L.terrain);
    const [s0, s1] = C.structures.applied!.solids;
    const mine = L.solids.filter((q) => q.id >= s0 && q.id < s1);
    const keyOf = (d: { kind: string; pos: { x: number; z: number } }) => `${d.kind}:${d.pos.x.toFixed(2)}:${d.pos.z.toFixed(2)}`;
    const mineKeys = new Set(C.structures.decor.map((d) => keyOf(d as never)));
    const myDecor = L.decor.filter((d) => mineKeys.has(keyOf(d)));
    // the waystation's fall AS THE LEVEL HAS IT (the terrain coder's: straightened by its falls fix 2067f113 — read, not copied)
    const fall = withFalls(L).falls!.find((f) => Math.hypot(f.lip.x - 80, f.lip.z - 402) < 4)!;
    expect(fall, 'the waystation fall at (80, 402)').toBeTruthy();
    for (const [name, ex, ez] of [['view 1', 52, 368], ['view 2', 62, 386]] as [string, number, number][]) {
      const eye = [ex, hf.height(ex, ez) + 1.7, ez];
      let hidden = 0, byTerrain = 0, total = 0;
      const blockers = new Map<string, number>();
      const ax = -fall.dir.z, az = fall.dir.x;
      for (let u = -1; u <= 1 + 1e-9; u += 0.5)
        for (let v = 0; v <= 1 + 1e-9; v += 0.25) {
          const x = fall.lip.x + (fall.foot.x - fall.lip.x) * v + ax * fall.halfWidth * u * 0.9;
          const z = fall.lip.z + (fall.foot.z - fall.lip.z) * v + az * fall.halfWidth * u * 0.9;
          const y = fall.lip.y + (fall.foot.y - fall.lip.y) * v;
          total++;
          const d = Math.hypot(x - eye[0], z - eye[2]);
          let hit: string | null = null;
          for (let s2 = 1; s2 < d - 1.5 && !hit; s2 += 0.25) {
            const t = s2 / d;
            const px = eye[0] + (x - eye[0]) * t, pz = eye[2] + (z - eye[2]) * t, py = eye[1] + (y - eye[1]) * t;
            if (hf.height(px, pz) > py) hit = 'terrain';
            for (const q of mine) if (!hit && px >= q.box.min.x && px <= q.box.max.x && pz >= q.box.min.z && pz <= q.box.max.z && py >= q.box.min.y && py <= q.box.max.y) hit = `${q.tag ?? q.material}#${q.id}`;
            for (const dc of myDecor) {
              if (hit) break;
              const h = dc.kind.toLowerCase().includes('tree') || dc.kind === 'maple' ? 9 * (dc.scale ?? 1) : dc.kind === 'routeMarker' ? 3.5 : 2.5;
              if (Math.hypot(px - dc.pos.x, pz - dc.pos.z) < 0.6 && py >= dc.pos.y && py <= dc.pos.y + h) hit = `${dc.kind}${dc.tag ? '/' + dc.tag : ''}`;
            }
          }
          if (hit) { hidden++; if (hit === 'terrain') byTerrain++; else blockers.set(hit, (blockers.get(hit) ?? 0) + 1); }
        }
      console.log(`FALLS seed ${seed} ${name}: ${hidden}/${total} hidden (terrain ${byTerrain}; ours ${[...blockers].map(([k, n]) => `${k}×${n}`).join(', ') || 'none'})`);
      expect(blockers.size, `seed ${seed} ${name}: ours in the corridor`).toBe(0);
      expect(hidden / total, `seed ${seed} ${name}`).toBeLessThanOrEqual(0.2);
    }
  }
}, 600_000);
