// THE VALLEY's EDGES over legs 1–3 (`applyValleyEdges`, `valleyEdgePeak`; the user's study, World Art's mock; the lead
// e17c3bf9), on the real journey build. By default seed 1; the long form (`JOURNEY_LONG=1`) seeds 1–3:
//  - RAISE ONLY, INSIDE ITS DECLARED FOOTPRINT: against MAIN's ground (the pass off, the far side fields as main ships them),
//    no vertex lower, none changed outside the rim's outer faces (|x| 140 … 150, z −438 … 650);
//  - THE CREST BROKEN: along each edge (the band's highest point per 2 m row) no run stays within 2 m for more than 20 m;
//  - NOTHING NEW WITHIN REACH: the flood from every path reaches no vertex of the band, and every standable vertex the pass
//    raised stands ≥ Phase's lip at its distance + 1.5 m over every reached standable vertex within 38.7 m; no reached
//    standable vertex lies within 10 m of the level's side bounds over legs 1–3;
//  - NO WALKABILITY CLASS CHANGED within reach: the classes (walkable ≤ 50°, steep 50 … 70°, sheer ≥ 70°) of every vertex
//    within 38.7 m of a reached one are as before (the changes elsewhere — the unreachable face — are counted);
//  - THE MASK (`VALLEY_EDGE_MASK`, World Art's crest pines): no vertex in it reached, none in a keep-out or on a path;
//  - THE FAR SIDE FIELDS from z −460: their first column the grid's edge (every 0.25 m, the whole length).
import { describe, expect, it } from 'vitest';
import { Heightfield } from '../core/terrain';
import { PhysicsWorld } from '../core/physics';
import { buildJourney } from './ascent/journey';
import { RELIEF_OF } from './ascent/build';
import { longForm } from './journey/mode';
import { STRETCH_OF } from './stretch';
import { FAR_SIDES, inValleyEdgeMask, lipReachPhaseMirror, VALLEY_EDGES, VALLEY_EDGES_ON, valleyEdgesFootprint } from './relief';

const SEEDS = longForm() ? [1, 2, 3] : [1];
const T = 2_400_000;

describe("the valley's edges over legs 1–3", () => {
  for (const seed of SEEDS)
    it(`seed ${seed}`, () => {
      const lv = buildJourney(seed);
      // (the baseline is MAIN's ground as main builds it — the crest pass off AND the far side fields as main ships them (from
      // z 60, at 2 m) — so anything the far fields' switch does to the playable grid counts against the footprint too:
      // Sol's review of #437, where 4 m's seam averaging lowered 70 edge vertices by up to 9.46 m outside it)
      VALLEY_EDGES_ON.on = false;
      const sides = { ...FAR_SIDES };
      FAR_SIDES.z0 = 60;
      FAR_SIDES.cell = 2;
      let off: ReturnType<typeof buildJourney>;
      try {
        off = buildJourney(seed);
      } finally {
        VALLEY_EDGES_ON.on = true;
        Object.assign(FAR_SIDES, sides);
      }
      const info = RELIEF_OF.get(lv)!;
      const t = lv.terrain;
      const cs = t.cellSize;
      const N = t.cols * t.rows;
      const X = (k: number) => t.originX + (k % t.cols) * cs;
      const Z = (k: number) => t.originZ + Math.floor(k / t.cols) * cs;
      const hf = new Heightfield(t);
      const hOff = new Heightfield(off.terrain);
      const W = new PhysicsWorld(lv);
      // (on the STRETCHED journey the crest is carried on over the strips to its end moved north by the stretch's total:
      // `stretch.ts`; its footprint and its runs run to that end)
      const E = { ...VALLEY_EDGES, z1: VALLEY_EDGES.z1 + (STRETCH_OF.get(lv)?.total ?? 0) };
      // (1) raise only, inside the footprint
      const fp = valleyEdgesFootprint().map((r) => ({ ...r, z1: E.z1 }));
      let lowered = 0;
      const outside: string[] = [];
      let changed = 0;
      let maxUp = 0;
      for (let k = 0; k < N; k++) {
        const dy = t.heights[k] - off.terrain.heights[k];
        if (Math.abs(dy) <= 1e-9) continue;
        changed++;
        if (dy < 0) lowered++;
        maxUp = Math.max(maxUp, dy);
        if (!fp.some((r) => X(k) >= r.x0 - 1e-6 && X(k) <= r.x1 + 1e-6 && Z(k) >= r.z0 - 1e-6 && Z(k) <= r.z1 + 1e-6)) outside.push(`(${X(k)}, ${Z(k)})`);
      }
      // (2) the crest's runs
      const runs: string[] = [];
      for (const sgn of [-1, 1] as const) {
        const prof: number[] = [];
        for (let z = E.z0; z <= E.z1; z += 2) {
          let m = -1e9;
          for (let x = 138; x <= 150; x += 2) m = Math.max(m, hf.height(sgn * x, z));
          prof.push(m);
        }
        let best = 0;
        let bz = 0;
        for (let i = 0; i < prof.length; i++) {
          let lo = prof[i];
          let hi = prof[i];
          let j = i;
          while (j + 1 < prof.length) {
            lo = Math.min(lo, prof[j + 1]);
            hi = Math.max(hi, prof[j + 1]);
            if (hi - lo > 2) break;
            j++;
          }
          if ((j - i) * 2 > best) [best, bz] = [(j - i) * 2, E.z0 + i * 2];
        }
        runs.push(`${sgn < 0 ? 'west' : 'east'} ${best} m from z ${bz}`);
        if (best > 20) runs.push(`LONG`);
      }
      // (3) the flood from every path
      const tan = Math.tan((50 * Math.PI) / 180);
      const wet = new Uint8Array(N);
      const Y = new Float32Array(N);
      const ok = new Uint8Array(N);
      for (let k = 0; k < N; k++) {
        const w = W.waterAt(X(k), Z(k));
        wet[k] = w && w.depth > 0.05 ? 1 : 0;
        Y[k] = wet[k] ? w!.surfaceY : t.heights[k];
        ok[k] = wet[k] || hf.slopeDeg(X(k), Z(k)) <= 50 ? 1 : 0;
      }
      const reach = new Uint8Array(N);
      const q: number[] = [];
      for (const p of lv.paths ?? [])
        for (let i = 1; i < p.points.length; i++) {
          const a = p.points[i - 1];
          const b = p.points[i];
          const L = Math.hypot(b.x - a.x, b.z - a.z);
          for (let s = 0; s <= L; s += 1) {
            const u = L ? s / L : 0;
            const k = Math.round((a.z + (b.z - a.z) * u - t.originZ) / cs) * t.cols + Math.round((a.x + (b.x - a.x) * u - t.originX) / cs);
            if (k >= 0 && k < N && !reach[k] && Math.abs(Y[k] - (a.y + (b.y - a.y) * u)) <= 1) {
              reach[k] = 1;
              q.push(k);
            }
          }
        }
      for (let i = 0; i < q.length; i++) {
        const a = q[i];
        if (!ok[a]) continue;
        const c = a % t.cols;
        const r = Math.floor(a / t.cols);
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const nc = c + dc;
          const nr = r + dr;
          if (nc < 0 || nr < 0 || nc >= t.cols || nr >= t.rows) continue;
          const b = nr * t.cols + nc;
          if (reach[b]) continue;
          const d = Math.hypot(dc, dr) * cs;
          if (Y[b] > Y[a] && (!ok[b] || (Y[b] - Y[a]) / d > tan)) continue;
          reach[b] = 1;
          q.push(b);
        }
      }
      const B = lv.bounds;
      const reached: number[] = [];
      let farthest = 0;
      const nearSide: string[] = [];
      for (let k = 0; k < N; k++) {
        if (!reach[k] || !ok[k] || Z(k) < E.z0 - 22 || Z(k) > E.z1) continue;
        reached.push(k);
        farthest = Math.max(farthest, Math.abs(X(k)));
        if (X(k) <= B.min.x + 10 || X(k) >= B.max.x - 10) nearSide.push(`(${X(k)}, ${Y[k].toFixed(1)}, ${Z(k)})`);
      }
      const edited = info.valleyEdges?.edited ?? [];
      const reachedBand = edited.filter((k) => reach[k]).map((k) => `(${X(k)}, ${Z(k)})`);
      let worst = Infinity;
      let wAt = '';
      for (const k of edited) {
        if (!ok[k] || wet[k]) continue;
        for (const j of reached) {
          const d = Math.hypot(X(j) - X(k), Z(j) - Z(k));
          if (d > 38.7) continue;
          const sl = Y[k] - Y[j] - lipReachPhaseMirror(d) - 1.5;
          if (sl < worst) [worst, wAt] = [sl, `(${X(k)}, ${Y[k].toFixed(1)}, ${Z(k)}) over (${X(j)}, ${Y[j].toFixed(1)}, ${Z(j)}) at ${d.toFixed(1)} m`];
        }
      }
      // (4) walkability classes: within 38.7 m of a reached vertex none changed; elsewhere counted
      const cls = (h: Heightfield, x: number, z: number) => {
        const sl = h.slopeDeg(x, z);
        return sl <= 50 ? 0 : sl < 70 ? 1 : 2;
      };
      const nearReach = new Uint8Array(N);
      for (const j of reached) {
        const c = j % t.cols;
        const r = Math.floor(j / t.cols);
        const R = Math.ceil(38.7 / cs);
        for (let dr = -R; dr <= R; dr++)
          for (let dc = -R; dc <= R; dc++) {
            const cc = c + dc;
            const rr = r + dr;
            if (cc < 0 || rr < 0 || cc >= t.cols || rr >= t.rows || Math.hypot(dc, dr) * cs > 38.7) continue;
            nearReach[rr * t.cols + cc] = 1;
          }
      }
      const classNear: string[] = [];
      let classFar = 0;
      let classSteeper = 0;
      for (let k = 0; k < N; k++) {
        const x = X(k);
        const z = Z(k);
        if (Math.abs(x) < E.x0 - 4 || z < E.z0 - 4 || z > E.z1 + 4) continue;
        const a = cls(hOff, x, z);
        const b = cls(hf, x, z);
        if (a === b) continue;
        // (the lead's (d): within reach nothing may become walkable, and no sheer face may become a steep-slide band —
        // steeper is the raise's own effect, counted)
        // (a face that crosses the 70° line by a degree, (140, 542): 70.6° → 69.6°, is as sheer as it was)
        if (a === 2 && b === 1 && hOff.slopeDeg(x, z) - hf.slopeDeg(x, z) < 2) continue;
        if (nearReach[k] && (b === 0 || (a === 2 && b === 1))) classNear.push(`(${x}, ${z}) ${a}→${b}`);
        else if (nearReach[k]) classSteeper++;
        else classFar++;
      }
      // (4b) THE FOREST BESIDE THE STRETCH (z 552 … 640, the lead ad16cd91): the reached vertex nearest each side's band, and
      // the classes changed within reach there (counted inside `classNear`)
      const forest: string[] = [];
      for (const sgn of [-1, 1] as const) {
        let nearest = Infinity;
        let nAt = '';
        for (const k of reached) {
          if (Z(k) < 552 || Z(k) > 640) continue;
          const d = E.x0 - sgn * X(k);
          if (d < nearest) [nearest, nAt] = [d, `(${X(k)}, ${Y[k].toFixed(1)}, ${Z(k)})`];
        }
        forest.push(`${sgn < 0 ? 'west' : 'east'}: nearest reached ${nearest} m from the band's foot at ${nAt}`);
      }
      const forestClass = classNear.filter((l) => {
        const m = /\((-?[\d.]+), (-?[\d.]+)\)/.exec(l);
        return m && +m[2] >= 552 && +m[2] <= 640;
      }).length;
      // (5) the mask
      const keep = info.keepOut ?? [];
      const maskBad: string[] = [];
      let maskN = 0;
      for (let k = 0; k < N; k++) {
        if (!inValleyEdgeMask(X(k), Z(k))) continue;
        maskN++;
        if (reach[k]) maskBad.push(`reached (${X(k)}, ${Z(k)})`);
        if (keep.some((r) => X(k) >= r.x0 && X(k) <= r.x1 && Z(k) >= r.z0 && Z(k) <= r.z1)) maskBad.push(`keep-out (${X(k)}, ${Z(k)})`);
      }
      for (const p of lv.paths ?? []) for (const pt of p.points) if (inValleyEdgeMask(pt.x, pt.z)) maskBad.push(`path ${p.id} (${pt.x}, ${pt.z})`);
      // (6) the far side fields' seams, the whole length
      const far = info.farTerrain ?? [];
      const [, Fw, Fe] = far;
      let seam = 0;
      let first = Infinity;
      if (Fw && Fe) {
        first = Fw.originZ;
        const hw = new Heightfield(Fw);
        const he = new Heightfield(Fe);
        const mx0 = t.originX;
        const mx1 = t.originX + (t.cols - 1) * cs;
        // (the posts: at 4 m the renderer stitches the grid's in-between edge vertices into the far mesh — the playable grid is
        // never averaged — so the rendered seam is exact iff every field vertex on the seam sits on the grid's own vertex,
        // and the first segment south of the grid passes through its edge vertex; at the grid's own 2 m, every 0.25 m)
        const mz0 = t.originZ;
        const mz1 = t.originZ + (t.rows - 1) * cs;
        for (const [F, h, x] of [[Fw, hw, mx0], [Fe, he, mx1]] as const) {
          if (F.cellSize > cs + 1e-9) {
            for (let r = 0; r < F.rows; r++) {
              const z = F.originZ + r * F.cellSize;
              if (z < mz0 - 1e-9 || z > mz1 + 1e-9) continue;
              if (Math.abs((z - mz0) / cs - Math.round((z - mz0) / cs)) > 1e-6) seam = Infinity;
              seam = Math.max(seam, Math.abs(hf.height(x, z) - h.height(x, z)));
            }
            if (F.originZ < mz0) seam = Math.max(seam, Math.abs(hf.height(x, mz0) - h.height(x, mz0)));
          } else for (let z = Math.max(mz0, F.originZ); z <= mz1 + 1e-9; z += 0.25) seam = Math.max(seam, Math.abs(hf.height(x, z) - h.height(x, z)));
        }
      }
      console.log(
        `VALLEY EDGES seed ${seed}: ${changed} vertices raised (max ${maxUp.toFixed(2)} m), lowered ${lowered}, outside the footprint ${outside.length}; the crest's longest ≤ 2 m run: ${runs.join(', ')}; ` +
          `farthest reached |x| ${farthest} (legs 1–3); reached within 10 m of the sides ${nearSide.length}; band vertices reached ${reachedBand.length}; least slack of the raised ground ${worst.toFixed(2)} m at ${wAt}; ` +
          `walkability: within reach made walkable or sheer→steep ${classNear.length}${classNear.length ? ': ' + classNear.slice(0, 6).join(' ') : ''}, made steeper ${classSteeper}, beyond reach ${classFar}; the mask ${maskN} vertices, bad ${maskBad.length}${maskBad.length ? ': ' + maskBad.slice(0, 8).join(' ') : ''}; ` +
          `the forest (z 552 … 640): ${forest.join('; ')}, classes made walkable / eased within reach there ${forestClass}; the side fields from z ${first}, seam ${seam.toExponential(2)} m; removed ${(info.valleyEdges?.removed ?? []).map((r) => '#' + r.id).join(' ') || 'none'}, decor ${info.valleyEdges?.decor ?? 0}`,
      );
      expect(changed, 'the pass ran').toBeGreaterThan(0);
      expect(lowered, 'a vertex lowered').toBe(0);
      expect(outside, 'a vertex changed outside the declared footprint').toEqual([]);
      expect(runs.includes('LONG'), `a crest run over 20 m: ${runs.join(', ')}`).toBe(false);
      expect(nearSide, 'reached ground within 10 m of the sides').toEqual([]);
      expect(reachedBand, 'a raised vertex reached').toEqual([]);
      expect(worst, `raised ground within reach at ${wAt}`).toBeGreaterThanOrEqual(0);
      expect(classNear, 'within reach: a vertex made walkable, or a sheer face made a steep-slide band').toEqual([]);
      expect(maskBad, 'the mask').toEqual([]);
      expect(first, 'the side fields from the south bound').toBeLessThanOrEqual(t.originZ);
      expect(seam, 'a side seam gap').toBeLessThan(1e-3);
    }, T);
});
