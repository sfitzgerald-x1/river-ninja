// THE SHOGUN's FORTRESS, STEP 1: ITS GROUND (`applyFortressGround`, variant B r3.1, `PLAN-fortress.md` B10; the lead
// 97e8a63b / c35e4ddc), on the real journey build:
//  - THE EAST WARD's WEST SIDE (z 740 … 800: the knife ridge, then the gorge's east ridge's face) has no resting place above
//    the ward's floor, sampled every 0.5 m; the gorge's bay no longer opens into the ward (a flood from the bay over walkable
//    ground never reaches the ward's floor east of x 74);
//  - T3's ground level within 3 m; W1's mound at the ward's 68; the stables' footing and the side gates' sills flat;
//  - the water yard's fight ground: no face (no slope over 45°: no drop) within 10 m of its blades' posts, as the journey
//    coder moves them (≈ (44, 690) and (46, 695): ≥ 10.8 m from the fall's cliff line through the yard, which stays), on the
//    yard's side of the inner east wall (x ≤ 61.5: the wall stands on x 62);
//  - the water gate's line (z 679 … 682): the river's surface and its bed's lowest point, reported.
import { describe, expect, it } from 'vitest';
import { Heightfield } from '../core/terrain';
import { PhysicsWorld } from '../core/physics';
import { buildJourney } from './ascent/journey';
import { RELIEF_OF } from './ascent/build';
import { longForm } from './journey/mode';
import { FORTRESS_GROUND, lipReachPhaseMirror } from './relief';
import { JOURNEY_STRETCH } from './stretch';

// (the fortress's ground are proven in the OLD coordinates, on the unstretched build: the stretch moves each block rigidly —
// `stretch.test.ts` proves it record by record — and checks the stretched level's own far fields, sight lines and edges)
JOURNEY_STRETCH.on = false;

const SEEDS = longForm() ? [1, 2, 3] : [1];

describe("the fortress's ground (step 1)", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const lv = buildJourney(seed);
      const hf = new Heightfield(lv.terrain);
      const W = new PhysicsWorld(lv);
      const F = FORTRESS_GROUND;
      const dry = (x: number, z: number) => {
        const w = W.waterAt(x, z);
        return !(w && w.depth > 0.05);
      };
      const rests = (x: number, z: number) => dry(x, z) && hf.slopeDeg(x, z) <= 50;
      // (1) the ward's west side: no resting place above 70.5 in the band x 66.5 … 74, z 740 … 800
      const side: string[] = [];
      let gentlest = 90;
      let gAt = '';
      let crests = 0;
      for (let x = 66.5; x <= 74; x += 0.5)
        for (let z = 740; z <= 800; z += 0.5) {
          const y = hf.height(x, z);
          if (y <= 70.5) continue;
          const s = hf.slopeDeg(x, z);
          if (x <= 72 && z <= 778 && Math.abs(x - 68) >= 1 && s < gentlest) [gentlest, gAt] = [s, `(${x}, ${y.toFixed(2)}, ${z})`];
          // (a resting place above 80 is the gorge's east ridge's crest — court-side rock, ≥ 9 m over the ward's floor (≤ 71): out
          // of its reach by any lip + 1.5 m; the rule here: nothing to rest on between the floor and that)
          if (rests(x, z)) {
            if (y >= 80) crests++;
            else side.push(`(${x}, ${y.toFixed(2)}, ${z}) ${s.toFixed(0)}°`);
          }
        }
      // (1b) the knife ridge's crest (its resting band, ≥ 80) out of reach: ≥ Phase's lip at the distance + 1.5 m over every
      // resting place before it within 38.7 m — the gorge's ramp, its bay, its stair and entry deck, the ward's floor
      let crestSlack = Infinity;
      let cAt = '';
      const RK = F.rock;
      const crestPts: [number, number, number][] = [];
      for (let x = RK.x0; x <= RK.x1; x += 0.25) for (let z = RK.z0; z <= RK.z1; z += 0.5) if (hf.height(x, z) >= 80 && rests(x, z)) crestPts.push([x, hf.height(x, z), z]);
      for (let x = 40; x <= 110; x += 1)
        for (let z = 720; z <= 800; z += 1) {
          if (x >= RK.x0 - 0.5 && x <= RK.x1 + 0.5 && z >= RK.z0 - 0.5 && z <= RK.z1 + 0.5) continue;
          if (!rests(x, z)) continue;
          const y = hf.height(x, z);
          if (y >= 80) continue; // (court-side: the ridges' crests)
          for (const [cx, cy, cz] of crestPts) {
            const d = Math.hypot(cx - x, cz - z);
            if (d > 38.7 || cy < y) continue;
            const sl = cy - y - lipReachPhaseMirror(d) - 1.5;
            if (sl < crestSlack) [crestSlack, cAt] = [sl, `crest (${cx}, ${cy.toFixed(2)}, ${cz}) from (${x}, ${y.toFixed(2)}, ${z}) at ${d.toFixed(1)} m`];
          }
        }
      // (2) the bay no longer opens into the ward: flood on 0.5 m samples, steps ≤ 50° and ≤ 0.6 m, from the bay's middle
      const key = (x: number, z: number) => `${x},${z}`;
      const seen = new Set<string>();
      const q: [number, number][] = [[61.5, 773]];
      seen.add(key(61.5, 773));
      let reachedWard = '';
      for (let i = 0; i < q.length && !reachedWard; i++) {
        const [x, z] = q[i];
        if (x >= 74 && z >= 742 && z <= 800) reachedWard = `(${x}, ${hf.height(x, z).toFixed(2)}, ${z})`;
        for (const [dx, dz] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) {
          const nx = x + dx;
          const nz = z + dz;
          if (nx < 50 || nx > 90 || nz < 760 || nz > 800 || seen.has(key(nx, nz))) continue;
          if (!rests(nx, nz) || Math.abs(hf.height(nx, nz) - hf.height(x, z)) > 0.6) continue;
          seen.add(key(nx, nz));
          q.push([nx, nz]);
        }
      }
      // (3) T3's ground, W1's mound, the footings
      const spread = (x0: number, x1: number, z0: number, z1: number) => {
        let lo = Infinity;
        let hi = -Infinity;
        for (let x = x0; x <= x1 + 1e-6; x += 0.5) for (let z = z0; z <= z1 + 1e-6; z += 0.5) {
          const y = hf.height(x, z);
          lo = Math.min(lo, y);
          hi = Math.max(hi, y);
        }
        return { lo, hi };
      };
      const t3 = spread(F.t3.x - 3, F.t3.x + 3, F.t3.z - 3, F.t3.z + 3);
      const mound = spread(F.w1Mound.x0 + 2, F.w1Mound.x1 - 2, F.w1Mound.z0 + 2, F.w1Mound.z1 - 2);
      const st = spread(F.stables.x0, F.stables.x1, F.stables.z0, F.stables.z1);
      const sills = F.sills.map((r) => spread(r.x0, r.x1, r.z0, r.z1));
      const mouths = F.gateMouths.map((r) => spread(r.x0, r.x1, r.z0, r.z1));
      // (the mouths' edges: the steepest ground within 2 m outside each — no step a body cannot walk)
      let mouthEdge = 0;
      let meAt = '';
      // (the flat's edge and its whole blend ring, to 2 m past the ring)
      for (const r of F.gateMouths)
        for (let x = r.ring.x0 - 2; x <= r.ring.x1 + 2; x += 0.5)
          for (let z = r.ring.z0 - 2; z <= r.ring.z1 + 2; z += 0.5) {
            if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) continue;
            if (!dry(x, z)) continue;
            const sl = hf.slopeDeg(x, z);
            if (sl > mouthEdge) [mouthEdge, meAt] = [sl, `(${x}, ${hf.height(x, z).toFixed(2)}, ${z})`];
          }
      // (6) THE OPENINGS CLEAR: no natural solid (rock, trunk column) in any opening of the shell or within 1 m of it
      const natural = (so: (typeof lv.solids)[number]) => so.tag === 'trunk' || (so.material === 'rock' && (so.tag === undefined || so.tag === 'rock'));
      const inOpening = lv.solids.filter((so) => natural(so) && F.openings.some((r) => so.box.max.x >= r.x0 - 1 && so.box.min.x <= r.x1 + 1 && so.box.max.z >= r.z0 - 1 && so.box.min.z <= r.z1 + 1)).map((so) => `#${so.id}`);
      const removedO = RELIEF_OF.get(lv)?.fortressGround?.openings ?? [];
      // (4) the water yard's fight ground
      let yardSlope = 0;
      let yAt = '';
      for (const [px, pz] of [[44, 690], [46, 695]])
        for (let x = px - 10; x <= Math.min(px + 10, 61.5); x += 0.5)
          for (let z = pz - 10; z <= pz + 10; z += 0.5) {
            if (Math.hypot(x - px, z - pz) > 10 || !dry(x, z)) continue;
            const s = hf.slopeDeg(x, z);
            if (s > yardSlope) [yardSlope, yAt] = [s, `(${x}, ${hf.height(x, z).toFixed(2)}, ${z})`];
          }
      // (5) the water gate's line: the surface and the bed's lowest point
      let bed = Infinity;
      let surf = 0;
      let bAt = '';
      let wx0 = Infinity;
      let wx1 = -Infinity;
      for (let x = 60; x <= 90; x += 0.25)
        for (let z = 679; z <= 682; z += 0.25) {
          const w = W.waterAt(x, z);
          if (!w || w.depth <= 0.01) continue;
          wx0 = Math.min(wx0, x);
          wx1 = Math.max(wx1, x);
          const b = w.surfaceY - w.depth;
          if (b < bed) [bed, surf, bAt] = [b, w.surfaceY, `(${x}, ${z})`];
        }
      console.log(
        `FORTRESS seed ${seed}: the ward's west side — resting places 70.5 … 80: ${side.length} ${side.slice(0, 6).join(' ')} (the ridge's crest ≥ 80: ${crests}); the knife ridge's gentlest ≥ 1 m off its crest line ${gentlest.toFixed(1)}° at ${gAt}; ` +
          `the crest's least slack ${crestSlack.toFixed(2)} m (${cAt}); the bay's flood into the ward: ${reachedWard || 'none'}; T3 ${t3.lo.toFixed(2)} … ${t3.hi.toFixed(2)}; W1's mound ≤ ${mound.hi.toFixed(2)}; ` +
          `the stables ${st.lo.toFixed(2)} … ${st.hi.toFixed(2)}; the sills ${sills.map((s) => `${s.lo.toFixed(2)} … ${s.hi.toFixed(2)}`).join(' / ')}; the gate mouths ${mouths.map((s) => `${s.lo.toFixed(2)} … ${s.hi.toFixed(2)}`).join(' / ')}, steepest over the blend ring and 2 m past it ${mouthEdge.toFixed(1)}° at ${meAt}; natural solids in the openings: ${inOpening.length}; removed from them: ${removedO.map((r) => `#${r.id} (${r.opening})`).join(', ') || 'none'}; ` +
          `the water yard's steepest within 10 m of its posts ${yardSlope.toFixed(1)}° at ${yAt}; the water gate's line: water x ${wx0} … ${wx1}, surface ${surf.toFixed(2)}, bed's lowest ${bed.toFixed(2)} at ${bAt}`,
      );
      expect(side, "a resting place on the east ward's west side").toEqual([]);
      expect(reachedWard, "the gorge's bay opens into the east ward").toBe('');
      expect(crestSlack, "the knife ridge's crest within reach").toBeGreaterThanOrEqual(0);
      expect(t3.hi - t3.lo, "T3's ground level").toBeLessThanOrEqual(0.1);
      expect(mound.hi, "W1's mound").toBeLessThanOrEqual(68.15);
      expect(st.hi - st.lo, "the stables' footing flat").toBeLessThanOrEqual(0.1);
      for (const s of sills) {
        expect(s.hi - s.lo, 'a sill flat').toBeLessThanOrEqual(0.1);
        expect(Math.abs(s.lo - 65), "a sill at the landing's 65").toBeLessThanOrEqual(0.15);
      }
      for (const s of mouths) expect(s.hi - s.lo, 'a gate mouth flat').toBeLessThanOrEqual(0.1);
      expect(mouthEdge, "a gate mouth's edge a step").toBeLessThanOrEqual(45);
      expect(inOpening, 'a natural solid in an opening').toEqual([]);
      expect(yardSlope, "the water yard's fight ground: a face (over 45°) within 10 m of a post").toBeLessThanOrEqual(45);
    }, 1_800_000);
});
