// THE VALLEY's HEAD, VARIANT B (`applyValleyHead`, `northFarField`; the lead 2a4d74f8 / 05325640), on the real journey build,
// seeds 1–3:
//  - THE EDGE NEVER THE SKYLINE: from eight eyes (the Temple walk shrine, the forecourt, the hall's steps, the far deck, the
//    two archer towers, rampart 1's east end, the east ward's north end), on 72 bearings each, the terrain's edge (the main
//    grid and the far field together) is never the skyline within the fog's reach (600 m: the backdrop's fog 0.0035 leaves
//    < 12 % of a colour there);
//  - NO WALK TO THE EDGE: no path-reachable standable vertex within 10 m of the level's bounds in leg 4 (z ≥ 560);
//  - THE NEW ROCK OUT OF REACH: every standable vertex the pass raised (but the west terrace's floor) is unreached, and
//    stands ≥ the lip at its distance + 1.5 m over every reached standable vertex within 30 m;
//  - THE CURTAIN's ENDS: nothing standable between 71.8 and 81.5 within 10 m of (−40, 680.5) or (112, 680.5);
//  - THE TOWERS' GROUND ≤ 10° within 3 m; NO WATER north of the east ward's head but the spring's own reach; the spring's
//    fall from the notch into the pool; the far field's first row the main grid's last row; 0 undeclared faces.
import { describe, expect, it } from 'vitest';
import type { TerrainData } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { PhysicsWorld } from '../core/physics';
import { buildJourney } from './ascent/journey';
import { RELIEF_OF } from './ascent/build';
import { inSummitStrip, inTempleSummit, lipReachMirror, lipReachPhaseMirror, reliefFeatures, sheerFaces, VALLEY_HEAD, VALLEY_HEAD_EDITED } from './relief';
import { JOURNEY_STRETCH } from './stretch';

// (the valley head are proven in the OLD coordinates, on the unstretched build: the stretch moves each block rigidly —
// `stretch.test.ts` proves it record by record — and checks the stretched level's own far fields, sight lines and edges)
JOURNEY_STRETCH.on = false;

const EYES: [string, number, number, number][] = [
  ['the Temple walk shrine', 56, 79.7, 847],
  ['the forecourt', 37, 69.7, 731],
  ["the hall's steps", 0, 79.7, 808],
  ['the far deck', 40, 79.7, 820],
  ['archer tower T1', 4, 71.6, 674],
  ['archer tower T2', 52, 71.6, 672],
  ["rampart 1's east end", 51, 75.6, 745.5],
  ["the east ward's north end", 92, 70.6, 795],
];
const FOG_M = 600;

function sampler(main: TerrainData, far: readonly TerrainData[]): { h: (x: number, z: number) => number | null; x0: number; x1: number; z0: number; z1: number } {
  const fields = [main, ...far];
  const hfs = fields.map((f) => new Heightfield(f));
  const ext = (f: TerrainData) => ({ x0: f.originX, z0: f.originZ, x1: f.originX + (f.cols - 1) * f.cellSize, z1: f.originZ + (f.rows - 1) * f.cellSize });
  const E = fields.map(ext);
  return {
    h: (x, z) => {
      for (let k = 0; k < fields.length; k++) if (x >= E[k].x0 && x <= E[k].x1 && z >= E[k].z0 && z <= E[k].z1) return hfs[k].height(x, z);
      return null;
    },
    x0: Math.min(...E.map((e) => e.x0)),
    x1: Math.max(...E.map((e) => e.x1)),
    z0: Math.min(...E.map((e) => e.z0)),
    z1: Math.max(...E.map((e) => e.z1)),
  };
}

describe("the valley's head (journey, variant B)", () => {
  for (const seed of [1, 2, 3])
    it(`seed ${seed}: no edge on the skyline, no walk to the edge, the new rock out of reach`, () => {
      const lv = buildJourney(seed);
      const info = RELIEF_OF.get(lv)!;
      const t = lv.terrain;
      const cs = t.cellSize;
      const N = t.cols * t.rows;
      const hf = new Heightfield(t);
      const W = new PhysicsWorld(lv);
      const far = info.farTerrain ?? [];
      expect(far.length, 'the far field').toBeGreaterThan(0);
      // the seams: each far field's edge row / column is the main grid's, the main's in-between vertices on their average —
      // no step, no crack (the north field's first row over the main's width; the sides' first / last column)
      const [Fn, Fw, Fe] = far;
      const mx0 = t.originX;
      const mx1 = t.originX + (t.cols - 1) * cs;
      const mz0 = t.originZ;
      // (the captain's contract: the two RENDERED surfaces agree along the whole shared segment — sampled every 0.25 m: the
      // main grid's edge and each far field's edge are both linear between their own vertices)
      const hn = new Heightfield(Fn);
      // (the side fields may be switched off — `farSides()` — then only the north seam is checked)
      const hw = Fw ? new Heightfield(Fw) : null;
      const he = Fe ? new Heightfield(Fe) : null;
      const mz1 = Fn.originZ;
      let seamWorst = 0;
      let sAt = '';
      const seam = (a: number, b: number, at: string) => {
        const e = Math.abs(a - b);
        if (e > seamWorst) [seamWorst, sAt] = [e, at];
      };
      for (let x = mx0; x <= mx1 + 1e-9; x += 0.25) seam(hf.height(x, mz1), hn.height(x, mz1), `north (${x}, ${mz1})`);
      // (the side fields: leg 4's length, from their own first row)
      if (hw && he) {
        // (the sides' seams: where a side field is coarser than the grid (4 m on its 2 m), the renderer stitches the grid's
        // in-between edge vertices into the far mesh (World Art's `ground.ts`; Sol's review of #437 — the playable grid is
        // collision and is never averaged for them), so the rendered surfaces agree iff the field's own seam vertices — its
        // posts — sit on the grid's; at the field's own spacing they are compared every 0.25 m as before)
        for (const [F, h, x, nm] of [[Fw, hw, mx0, 'west'], [Fe, he, mx1, 'east']] as const) {
          if (F.cellSize > cs + 1e-9) {
            for (let r = 0; r < F.rows; r++) {
              const z = F.originZ + r * F.cellSize;
              if (z < mz0 - 1e-9 || z > mz1 + 1e-9) continue;
              expect(Math.abs((z - mz0) / cs - Math.round((z - mz0) / cs)), `${nm} post (${x}, ${z}) off the grid's rows`).toBeLessThan(1e-6);
              seam(hf.height(x, z), h.height(x, z), `${nm} post (${x}, ${z})`);
            }
            // (a first row south of the grid's edge: the field's first segment passes through the grid's own edge vertex)
            if (F.originZ < mz0) seam(hf.height(x, mz0), h.height(x, mz0), `${nm} at the grid's south edge (${x}, ${mz0})`);
          } else
            for (let z = Math.max(mz0, F.originZ); z <= mz1 + 1e-9; z += 0.25) seam(hf.height(x, z), h.height(x, z), `${nm} (${x}, ${z})`);
        }
        for (let x = Fn.originX; x <= mx0 + 1e-9; x += 0.25) seam(hw.height(x, mz1), hn.height(x, mz1), `north-west corner (${x}, ${mz1})`);
        for (let x = mx1; x <= Fn.originX + (Fn.cols - 1) * Fn.cellSize + 1e-9; x += 0.25) seam(he.height(x, mz1), hn.height(x, mz1), `north-east corner (${x}, ${mz1})`);
      }
      console.log(`VALLEY HEAD seed ${seed}: the seams, worst gap ${seamWorst.toExponential(2)} m at ${sAt}`);
      expect(seamWorst, `a seam gap at ${sAt}`).toBeLessThan(1e-3);
      // (1) the sight sweep
      const S = sampler(t, far);
      const edgeAt: string[] = [];
      for (const [nm, ex, ey, ez] of EYES) {
        for (let az = 0; az < 360; az += 5) {
          const dx = Math.sin((az * Math.PI) / 180);
          const dz = Math.cos((az * Math.PI) / 180);
          let best = -90;
          let last = -90;
          let dEnd = 0;
          for (let d = 2; d < 2500; d += 2) {
            const y = S.h(ex + dx * d, ez + dz * d);
            if (y === null) {
              dEnd = d - 2;
              break;
            }
            const a = (Math.atan2(y - ey, d) * 180) / Math.PI;
            best = Math.max(best, a);
            last = a;
          }
          if (dEnd <= FOG_M && last >= best - 0.05) edgeAt.push(`${nm} ${az}° (${dEnd} m, ${last.toFixed(1)}°)`);
        }
      }
      // (2) the flood from every path
      const X = (k: number) => t.originX + (k % t.cols) * cs;
      const Z = (k: number) => t.originZ + Math.floor(k / t.cols) * cs;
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
      const nearEdge: string[] = [];
      for (let k = 0; k < N; k++) if (reach[k] && ok[k] && Z(k) >= 560 && (Z(k) >= B.max.z - 10 || X(k) <= B.min.x + 10 || X(k) >= B.max.x - 10)) nearEdge.push(`(${X(k)}, ${Y[k].toFixed(1)}, ${Z(k)})`);
      // (3) the new rock: the vertices the pass changed (its record), standable, outside the terrace
      const V = VALLEY_HEAD;
      const T = V.terrace;
      const inTerrace = (x: number, z: number) => x >= T.x0 && x <= T.x1 && z >= T.z0 && z <= T.z1;
      // (the new ROCK: the vertices the pass RAISED — not the yard, the terrace or the slopes it cut down)
      const edited = [...(VALLEY_HEAD_EDITED.get(t.heights) ?? [])];
      const reached: number[] = [];
      for (let k = 0; k < N; k++) if (reach[k] && ok[k] && Z(k) >= 640) reached.push(k);
      const reachedNew: string[] = [];
      let worst = Infinity;
      let wAt = '';
      for (const k of edited) {
        if (!ok[k] || wet[k] || inTerrace(X(k), Z(k)) || t.heights[k] < 70) continue;
        if (reach[k]) {
          reachedNew.push(`(${X(k)}, ${Y[k].toFixed(1)}, ${Z(k)})`);
          continue;
        }
        for (const j of reached) {
          const d = Math.hypot(X(j) - X(k), Z(j) - Z(k));
          if (d > 30) continue;
          const s = Y[k] - Y[j] - lipReachMirror(d) - 1.5;
          if (s < worst) [worst, wAt] = [s, `(${X(k)}, ${Y[k].toFixed(1)}, ${Z(k)}) over (${X(j)}, ${Y[j].toFixed(1)}, ${Z(j)}) at ${d.toFixed(1)} m`];
        }
      }
      // (4b) THE CURTAIN's TOP OUT OF REACH (the journey coder: its top at 80): every REACHED standable vertex within 38 m of
      // its line (x −40 … 112, z 679 … 682) at most 80 − 1.5 − Phase's lip at its distance
      let curtainWorst = Infinity;
      const curtainBad: string[] = [];
      let cAt = '';
      for (let k = 0; k < N; k++) {
        if (!ok[k] || wet[k] || !reach[k]) continue;
        const x = X(k);
        const z = Z(k);
        const d = Math.hypot(x - Math.max(-40, Math.min(112, x)), z - Math.max(679, Math.min(682, z)));
        if (d > 38) continue;
        const s = 80 - 1.5 - lipReachPhaseMirror(d) - t.heights[k];
        // (inside — north of the line — asserted: this pass's ground; outside — the approach's west and east slopes, ground
        // south of z 660 that this pass may not touch — measured and reported, for the lead's ruling)
        // (inside AND outside — the lead 89b6de65: the approach's slopes cut to the rule too)
        if (s < 0) curtainBad.push(`(${x}, ${t.heights[k].toFixed(1)}, ${z}) ${s.toFixed(1)}`);
        if (s < curtainWorst) [curtainWorst, cAt] = [s, `(${x}, ${t.heights[k].toFixed(2)}, ${z}) at ${d.toFixed(1)} m`];
      }
      // (4c) THE WEST TERRACE out of reach of the court's west wall (x ≈ −22, its posts and wall to 81.1): every terrace vertex
      // stands at least the lip at its distance + 0.8 under every top of that wall within 10 m
      let terraceWorst = Infinity;
      let tAt = '';
      const wallTops = lv.solids.filter((so) => so.box.max.x >= -23.5 && so.box.min.x <= -20.5 && so.box.max.z >= V.terrace.z0 - 10 && so.box.min.z <= V.terrace.z1 + 10 && so.box.max.y > 76);
      for (let k = 0; k < N; k++) {
        if (!inTerrace(X(k), Z(k))) continue;
        for (const w of wallTops) {
          const d = Math.hypot(Math.max(w.box.min.x - X(k), 0, X(k) - w.box.max.x), Math.max(w.box.min.z - Z(k), 0, Z(k) - w.box.max.z));
          if (d > 10) continue;
          const s = w.box.max.y - t.heights[k] - lipReachMirror(d) - 0.8;
          if (s < terraceWorst) [terraceWorst, tAt] = [s, `(${X(k)}, ${t.heights[k].toFixed(2)}, ${Z(k)}) under #${w.id} ${w.tag ?? ''} top ${w.box.max.y.toFixed(2)} at ${d.toFixed(1)} m`];
        }
      }
      // (4d) THE STRIP WEST OF THE SHOGUN's HALL (the lead 67c200d4): every place a body rests (≤ 50°, dry; sampled every 0.5 m)
      // within 10 m of the strip's west edge (x −22, z 835 … 861) or of #371's north end (−21.7, 835), on the west side, at or
      // below 69.8 (the strip's 78 − 8.2); and the pocket north of the terrace (x −30 … −22, z 830 … 864) walks out — a flood
      // with no jump (steps ≤ 50°) from its floor reaches the terrace's 72.5
      const ST = V.strip;
      const stripHigh: string[] = [];
      const newRock = new Set(edited);
      for (let x = ST.x - 10; x < ST.x - 0.01; x += 0.5)
        for (let z = ST.z0 - 10; z <= ST.z1 + 10; z += 0.5) {
          const d = Math.min(Math.hypot(x - ST.x, z - Math.max(ST.z0, Math.min(ST.z1, z))), Math.hypot(x - ST.wallEnd.x, z - ST.wallEnd.z));
          if (d > 10) continue;
          if (hf.slopeDeg(x, z) > 50) continue;
          const w = W.waterAt(x, z);
          if (w && w.depth > 0.05) continue;
          const y = hf.height(x, z);
          // (the west head's new rock — raised, proven unreached above — is no resting place a body comes to)
          const cell = Math.round((z - t.originZ) / cs) * t.cols + Math.round((x - t.originX) / cs);
          if (newRock.has(cell)) continue;
          // (and the summit behind the hall: court-side rock its own `summit` line proves nobody reaches)
          if (inTempleSummit(x, z) || inSummitStrip(x, z)) continue;
          if (y > 69.8) stripHigh.push(`(${x}, ${y.toFixed(2)}, ${z}) at ${d.toFixed(1)} m`);
        }
      const pk: number[] = [];
      for (let k = 0; k < N; k++) if (X(k) >= -30 && X(k) <= -24 && Z(k) >= 832 && Z(k) <= 864 && ok[k]) pk.push(k);
      const pf = new Uint8Array(N);
      const pq = [...pk];
      for (const k of pq) pf[k] = 1;
      let outOfPocket = false;
      for (let i = 0; i < pq.length && !outOfPocket; i++) {
        const a = pq[i];
        if (Math.abs(t.heights[a] - V.terrace.y) < 0.05 && inTerrace(X(a), Z(a))) outOfPocket = true;
        const c = a % t.cols;
        const r = Math.floor(a / t.cols);
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nc = c + dc;
          const nr = r + dr;
          if (nc < 0 || nr < 0 || nc >= t.cols || nr >= t.rows) continue;
          const b = nr * t.cols + nc;
          if (pf[b] || !ok[b] || wet[b]) continue;
          if (Math.abs(t.heights[b] - t.heights[a]) / cs > tan) continue;
          pf[b] = 1;
          pq.push(b);
        }
      }
      // (4) the curtain's ends
      const ends: string[] = [];
      // (the curtain's ends — its line's two ends and the west wall's north end at (−40, 720) —
      // sampled every 0.5 m where a body rests, not only at the vertices: the movement coder's cells at z 718)
      for (const [ex, ez] of [[V.rims.west, 680.5], [V.rims.east, 680.5], [V.rims.west, V.rims.z1]])
        for (let x = ex - 10; x <= ex + 10; x += 0.5)
          for (let z = ez - 10; z <= ez + 10; z += 0.5) {
            if (Math.hypot(x - ex, z - ez) > 10) continue;
            const w = W.waterAt(x, z);
            if (w && w.depth > 0.05) continue;
            const y = hf.height(x, z);
            if (y > 71.8 && y < 81.5 && hf.slopeDeg(x, z) <= 50) ends.push(`(${x}, ${y.toFixed(1)}, ${z})`);
          }
      // (5) the towers' ground
      const towers = [[4, 674], [52, 672], [96, 672]].map(([x, z]) => {
        let m = 0;
        for (let ddx = -3; ddx <= 3; ddx += 0.5) for (let ddz = -3; ddz <= 3; ddz += 0.5) m = Math.max(m, hf.slopeDeg(x + ddx, z + ddz));
        return m;
      });
      // (6) water north of the head; the spring
      const Sp = V.spring;
      let northWet = 0;
      for (let x = V.east.x0; x <= B.max.x; x += 1) for (let z = V.east.z0 + 2; z <= B.max.z; z += 1) if (W.waterAt(x, z) && !(x >= Sp.x0 && x <= Sp.x1 && z <= Sp.z1)) northWet++;
      const spring = (lv.falls ?? []).find((f) => Math.abs(f.lip.z - Sp.lip.z) < 0.5 && Math.abs(f.lip.x - Sp.lip.x) < 0.5);
      const undeclared = sheerFaces(lv, reliefFeatures(info).inFeature).length;
      console.log(`VALLEY HEAD seed ${seed}: edge on the skyline at ${edgeAt.length} bearings${edgeAt.length ? ': ' + edgeAt.slice(0, 12).join('; ') : ''}; reachable standable near the bounds ${nearEdge.length}; reached new rock ${reachedNew.length}; least slack of the new rock ${worst.toFixed(2)} m at ${wAt}; the curtain's ends ${ends.length} ${ends.slice(0, 8).join(' ')}; the curtain's top, inside and out: least slack ${curtainWorst.toFixed(2)} m at ${cAt}; outside short: ${curtainBad.length} ${curtainBad.slice(0, 40).join(' ')}; towers ${towers.map((v) => v.toFixed(1)).join(' / ')}°; the strip's west side above 69.8: ${stripHigh.length} ${stripHigh.slice(0, 6).join(' ')}; the pocket walks out: ${outOfPocket}; the terrace under the court's west wall: least slack ${terraceWorst.toFixed(2)} m at ${tAt}; water north of the head ${northWet}; spring ${spring ? `${spring.drop.toFixed(2)} m` : 'MISSING'}; undeclared ${undeclared}; removed ${info.valleyHead!.removed.map((r) => `#${r.id} ${r.tag}`).join(', ')}; decor removed ${JSON.stringify(info.valleyHead!.decorRemoved)}`);
      expect(edgeAt, 'the edge on the skyline').toEqual([]);
      expect(nearEdge, 'a walk to the edge').toEqual([]);
      expect(reachedNew, 'new rock a player stands on').toEqual([]);
      expect(worst, `the new rock within reach at ${wAt}`).toBeGreaterThanOrEqual(0);
      expect(ends, "standable ground beside the curtain's ends").toEqual([]);
      expect(stripHigh, "a resting place within reach of the strip west of the hall").toEqual([]);
      expect(outOfPocket, 'the pocket walks out to the terrace').toBe(true);
      expect(terraceWorst, `the court's west wall within reach of the terrace at ${tAt}`).toBeGreaterThanOrEqual(0);
      expect(curtainWorst, `the curtain's top within reach from ${cAt}`).toBeGreaterThanOrEqual(0);
      for (const v of towers) expect(v, "a tower's ground").toBeLessThanOrEqual(10);
      expect(northWet, 'water inside the rock').toBe(0);
      expect(spring, 'the spring fall').toBeTruthy();
      expect(undeclared, 'undeclared faces').toBe(0);
    }, 1_800_000);
});
