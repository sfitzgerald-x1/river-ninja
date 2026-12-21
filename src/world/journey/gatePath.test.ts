// THE PATH CENTRED ON THE PALACE's BACK GATE (the user's pick): leg 3's drawn paving and its earth bed run on the centre line
// of seal 2's opening through the gate's depth (z 249.9 … 254.5), with ≥ 0.9 m of paving clear of each gate post; the route,
// the torii and the grade are the route's own (unchanged). On the composed leg and the finished level, seed 1.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { buildJourney } from '../ascent/journey';
import { composeLeg3 } from './compose';
import { GATE_PATH_Z } from './leg3';

const T = { timeout: 300_000 };
const centreAt = (pts: { x: number; z: number }[], z: number): number => {
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1],
      b = pts[k];
    if ((z - a.z) * (z - b.z) <= 0 && a.z !== b.z) return a.x + ((b.x - a.x) * (z - a.z)) / (b.z - a.z);
  }
  return NaN;
};

describe("leg 3's path on the back gate's centre line", () => {
  for (const [name, build] of [
    ['the composed leg', () => composeLeg3(1)],
    ['the finished level', () => ({ level: buildJourney(1) as Level, ctx: composeLeg3(1).ctx })],
  ] as const)
    it(`${name}, seed 1: the paving and its earth bed centred (± 0.1 m) at z 249.9 / 251.4 / 253 / 254.5, ≥ 0.9 m clear of each post`, T, () => {
      const { level, ctx } = build();
      const gate = ctx.seals.find((b) => b.min.z < GATE_PATH_Z.z1 && b.max.z > GATE_PATH_Z.z0 && b.min.x < 1 && b.max.x > -11)!;
      const cx = (gate.min.x + gate.max.x) / 2;
      // the gate's posts (seal 2's), either side of its centre: the opening between their inner faces
      const posts = level.solids.filter((q) => q.tag === 'seal-post' && q.box.max.z > GATE_PATH_Z.z0 && q.box.min.z < GATE_PATH_Z.z1 && q.box.min.x >= gate.min.x - 0.01 && q.box.max.x <= gate.max.x + 0.01);
      const westFace = Math.max(...posts.filter((q) => q.box.max.x < cx).map((q) => q.box.max.x));
      const eastFace = Math.min(...posts.filter((q) => q.box.min.x > cx).map((q) => q.box.min.x));
      // (the composed preview builds no arena: its posts exist on the finished level only, where the clearance is measured)
      const withPosts = name === 'the finished level';
      if (withPosts) expect(posts).toHaveLength(2);
      const paving = level.paths!.find((p) => p.id === 'thousand-gates-paving')!;
      const earth = level.paths!.filter((p) => p.id === 'thousand-gates');
      const rows: string[] = [];
      for (const p of [paving, earth[0]])
        for (const z of [249.9, 251.4, 253, 254.5]) {
          const x = centreAt(p.points, z);
          const clear = Math.min(x - p.width / 2 - westFace, eastFace - (x + p.width / 2));
          rows.push(`${p.id} z ${z}: centre x ${x.toFixed(2)} (gate ${cx.toFixed(2)})${withPosts ? `, clear of the posts ${clear.toFixed(2)} m` : ''}`);
          expect(Math.abs(x - cx)).toBeLessThanOrEqual(0.1);
          if (withPosts) expect(clear).toBeGreaterThanOrEqual(0.9);
        }
      console.log(`GATE PATH ${name}: seal 2 x ${gate.min.x.toFixed(3)} … ${gate.max.x.toFixed(3)}${withPosts ? `, the opening between its posts x ${westFace.toFixed(3)} … ${eastFace.toFixed(3)}` : ''} (centre ${cx.toFixed(2)}); 'thousand-gates' drawn ${earth.length}×\n  ${rows.join('\n  ')}`);
      if (name === 'the composed leg') expect(earth).toHaveLength(1);
    });
});
