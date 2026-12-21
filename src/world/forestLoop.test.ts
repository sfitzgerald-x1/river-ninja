// THE FOREST LOOP's GROUND (`applyForestLoop`, the lead's ruling: a LATE line; the journey coder's study r2): on the real
// journey build — the loop's line ≤ 1:8 along it and level across its width, dry; the five fight clearings ≤ 10°; no
// structure on the edited ground; what the edit removed named (none within 20 m of the loop unless listed). Seed 1 by
// default; seeds 1–3 in the long form.
import { describe, expect, it } from 'vitest';
import { Heightfield } from '../core/terrain';
import { PhysicsWorld } from '../core/physics';
import { buildJourney } from './ascent/journey';
import { RELIEF_OF } from './ascent/build';
import { longForm } from './journey/mode';
import { LEG4_LOOP_CLEARINGS, LEG4_LOOP_SHELF, LEG4_ROAD_LOOP, lipReachPhaseMirror } from './relief';
import { FOREST_GROUND_ON } from './forestGround';
// (the retired loop never ships with the forest's ground: the world coder's say-so, via the journey coder)
FOREST_GROUND_ON.on = false;

const SEEDS = longForm() ? [1, 2, 3] : [1];
const CLEARINGS: Record<string, { x0: number; x1: number; z0: number; z1: number }> = {
  C1: { x0: -23, x1: -11, z0: 577, z1: 589 },
  C2: { x0: -2, x1: 10, z0: 594, z1: 606 },
  C3: LEG4_LOOP_CLEARINGS.C3,
  C4: LEG4_LOOP_CLEARINGS.C4,
  C5: LEG4_LOOP_CLEARINGS.C5,
};

describe('the forest loop', () => {
  for (const seed of SEEDS)
    it(`seed ${seed}: graded, level, dry; the clearings ≤ 10°`, () => {
      const lv = buildJourney(seed);
      const info = RELIEF_OF.get(lv)!;
      const hf = new Heightfield(lv.terrain);
      const W = new PhysicsWorld(lv);
      const P = LEG4_ROAD_LOOP.points;
      let worstGrade = 0;
      let gAt = '';
      let worstCross = 0;
      let cAt = '';
      const wet: string[] = [];
      for (let k = 1; k < P.length; k++) {
        const [ax, , az] = P[k - 1];
        const [bx, , bz] = P[k];
        const L = Math.hypot(bx - ax, bz - az);
        const ux = (bx - ax) / L;
        const uz = (bz - az) / L;
        for (let s = 0; s + 0.5 <= L; s += 0.5) {
          const x = ax + ux * s;
          const z = az + uz * s;
          const g = Math.abs(hf.height(x + ux * 0.5, z + uz * 0.5) - hf.height(x, z)) / 0.5;
          if (g > worstGrade) [worstGrade, gAt] = [g, `(${x.toFixed(1)}, ${z.toFixed(1)})`];
          for (const o of [-1.5, 1.5]) {
            const c = Math.abs(hf.height(x - uz * o, z + ux * o) - hf.height(x, z)) / 1.5;
            if (c > worstCross) [worstCross, cAt] = [c, `(${x.toFixed(1)}, ${z.toFixed(1)})`];
          }
          if (W.waterAt(x, z)) wet.push(`(${x.toFixed(1)}, ${z.toFixed(1)})`);
        }
      }
      const clear: Record<string, number> = {};
      for (const [k, R] of Object.entries(CLEARINGS)) {
        let m = 0;
        // (C4's west edge is the walker's floor's west edge: since ce9d510a the west foot's face rises 0.7 m beyond it, the
        // lead's 3575d74d — its slope is read from a metre inside that edge)
        for (let x = R.x0 + (k === 'C4' ? 1 : 0); x <= R.x1; x += 0.5) for (let z = R.z0; z <= R.z1; z += 0.5) m = Math.max(m, hf.slopeDeg(x, z));
        clear[k] = m;
      }
      // THE BENCH's SHELF (the lead 0abd0f28): level (≤ 4.3°) at the bench's height, no step to the bench; its back (west) a
      // sheer face (≥ 70°: the cell from its edge to the hill); every standable cell above it within 10 m out of the shelf's
      // reach (Phase's lip at the distance + 0.8)
      const SH = LEG4_LOOP_SHELF;
      let shelfSlope = 0;
      let shelfOff = 0;
      // (its floor: one grid cell in from its faces — the cells that hold a face slope by their nature)
      for (let x = SH.x0 + 2; x <= SH.x1 - 2; x += 0.5)
        for (let z = SH.z0 + 2; z <= SH.z1 - 2; z += 0.5) {
          shelfSlope = Math.max(shelfSlope, hf.slopeDeg(x, z));
          shelfOff = Math.max(shelfOff, Math.abs(hf.height(x, z) - SH.y));
        }
      let faceMin = 90;
      let fAt = '';
      const cs = lv.terrain.cellSize;
      // (its west face along x0, its south face along z0: each one grid cell from the shelf's edge to the hill)
      for (let z = SH.z0; z <= SH.z1 - cs + 1e-9; z += cs) {
        const top = hf.height(SH.x0 - cs, z);
        const deg = (Math.atan2(top - SH.y, cs) * 180) / Math.PI;
        if (deg < faceMin) [faceMin, fAt] = [deg, `west, z ${z} (top ${top.toFixed(1)})`];
      }
      for (let x = SH.x0; x <= SH.x1 - cs + 1e-9; x += cs) {
        const top = hf.height(x, SH.z0 - cs);
        const deg = (Math.atan2(top - SH.y, cs) * 180) / Math.PI;
        if (deg < faceMin) [faceMin, fAt] = [deg, `south, x ${x} (top ${top.toFixed(1)})`];
      }
      // (every standable cell beyond those faces within 10 m that a body cannot already WALK to from the paths: out of the
      // shelf's reach — a cut that opens nothing new; the hillside a walker reaches anyway is not the shelf's gift)
      const t = lv.terrain;
      const N = t.cols * t.rows;
      const Xk = (k: number) => t.originX + (k % t.cols) * t.cellSize;
      const Zk = (k: number) => t.originZ + Math.floor(k / t.cols) * t.cellSize;
      const okW = new Uint8Array(N);
      for (let k = 0; k < N; k++) okW[k] = hf.slopeDeg(Xk(k), Zk(k)) <= 50 ? 1 : 0;
      const walk = new Uint8Array(N);
      const q: number[] = [];
      for (const p of lv.paths ?? [])
        for (const pt of p.points) {
          const k = Math.round((pt.z - t.originZ) / t.cellSize) * t.cols + Math.round((pt.x - t.originX) / t.cellSize);
          if (k >= 0 && k < N && !walk[k]) { walk[k] = 1; q.push(k); }
        }
      const tan = Math.tan((50 * Math.PI) / 180);
      for (let i = 0; i < q.length; i++) {
        const a = q[i];
        if (!okW[a]) continue;
        const c = a % t.cols;
        const r = Math.floor(a / t.cols);
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nc = c + dc;
          const nr = r + dr;
          if (nc < 0 || nr < 0 || nc >= t.cols || nr >= t.rows) continue;
          const b = nr * t.cols + nc;
          if (walk[b] || (t.heights[b] - t.heights[a]) / t.cellSize > tan) continue;
          walk[b] = 1;
          q.push(b);
        }
      }
      const walked = (x: number, z: number) => walk[Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize)] === 1;
      let slackAbove = Infinity;
      let sAt = '';
      for (let x = SH.x0 - 10; x <= SH.x1; x += 0.5)
        for (let z = SH.z0 - 10; z <= SH.z1; z += 0.5) {
          if (x >= SH.x0 && z >= SH.z0) continue;
          if (hf.slopeDeg(x, z) > 50) continue;
          const d = Math.max(0.5, Math.hypot(Math.max(SH.x0 - x, 0), Math.max(SH.z0 - z, 0)));
          if (d > 10) continue;
          const sl = hf.height(x, z) - SH.y - lipReachPhaseMirror(d) - 0.8;
          if (hf.height(x, z) - SH.y < 0.35) continue; // (ground at the shelf's own level or below: walked onto, not reached)
          if (walked(x, z)) continue;
          if (sl < slackAbove) [slackAbove, sAt] = [sl, `(${x}, ${hf.height(x, z).toFixed(1)}, ${z}) at ${d.toFixed(1)} m`];
        }
      // (the north-east edge joins the road and the bench: no step over 0.3 m along it)
      let joinStep = 0;
      let jAt = '';
      // (the join with the bench along the shelf's north edge: where the bench's clearing meets it, x from C4's west edge — the
      // shelf's north-west corner beyond the bench is the west foot's face since ce9d510a, the lead's 3575d74d)
      for (let x = Math.max(SH.x0 + 1, CLEARINGS.C4.x0); x <= SH.x1; x += 0.5) { const st = Math.abs(hf.height(x, SH.z1 + 0.5) - SH.y); if (st > joinStep) [joinStep, jAt] = [st, `(${x}, ${SH.z1 + 0.5})`]; }
      for (let z = SH.z1 - 4; z <= SH.z1; z += 0.5) { const st = Math.abs(hf.height(SH.x1 + 0.5, z) - SH.y); if (st > joinStep) [joinStep, jAt] = [st, `(${SH.x1 + 0.5}, ${z})`]; }
      console.log(`FOREST LOOP seed ${seed}: the shelf x ${SH.x0}…${SH.x1}, z ${SH.z0}…${SH.z1} at ${SH.y}: ≤ ${shelfSlope.toFixed(1)}°, off level ≤ ${shelfOff.toFixed(2)} m; its back face ≥ ${faceMin.toFixed(1)}° (least at ${fAt}); standable beyond its faces within 10 m: least slack ${slackAbove.toFixed(2)} m at ${sAt}; the step onto it from the road and the bench ≤ ${joinStep.toFixed(2)} m at ${jAt}`);
      expect(shelfSlope, 'the shelf level').toBeLessThanOrEqual(4.3);
      expect(shelfOff, 'the shelf at the bench height').toBeLessThanOrEqual(0.3);
      expect(faceMin, `the shelf's back face at ${fAt}`).toBeGreaterThanOrEqual(70);
      expect(slackAbove, `standable ground above the shelf within reach at ${sAt}`).toBeGreaterThanOrEqual(0);
      expect(joinStep, `a step onto the shelf at ${jAt}`).toBeLessThanOrEqual(0.3);
      const FL = info.forestLoop!;
      const loopD = (x: number, z: number) => {
        let m = Infinity;
        for (let k = 1; k < P.length; k++) {
          const [ax, , az] = P[k - 1];
          const [bx, , bz] = P[k];
          const ex = bx - ax;
          const ez = bz - az;
          const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
          m = Math.min(m, Math.hypot(ax + ex * u - x, az + ez * u - z));
        }
        return m;
      };
      const removedNear = FL.removed.filter((r) => loopD(r.at[0], r.at[2]) < 20).map((r) => `#${r.id} ${r.tag} (${r.at.map((v) => v.toFixed(1)).join(', ')}) ${loopD(r.at[0], r.at[2]).toFixed(1)} m`);
      console.log(`FOREST LOOP seed ${seed}: ${FL.edited.length} vertices graded; grade ≤ 1:${(1 / worstGrade).toFixed(1)} at ${gAt}; across ≤ ${(Math.atan(worstCross) * 180 / Math.PI).toFixed(1)}° at ${cAt}; wet ${wet.length} ${wet.slice(0, 6).join(' ')}; clearings ${Object.entries(clear).map(([k, v]) => `${k} ${v.toFixed(1)}°`).join(', ')}; removed ${FL.removed.length} solids (within 20 m of the loop: ${removedNear.join('; ') || 'none'}), ${FL.decor} decor; structures on it ${FL.structures.length} [${FL.structures.map((id) => { const so = lv.solids.find((q) => q.id === id); return `#${id} ${so?.material}/${so?.tag} (${so ? ((so.box.min.x + so.box.max.x) / 2).toFixed(1) + ', ' + ((so.box.min.z + so.box.max.z) / 2).toFixed(1) : ''})`; }).join('; ')}]`);
      expect(worstGrade, `the loop's grade at ${gAt}`).toBeLessThanOrEqual(1 / 8 + 0.01);
      expect(Math.atan(worstCross) * 180 / Math.PI, `across the loop at ${cAt}`).toBeLessThanOrEqual(10);
      expect(wet, 'water on the loop').toEqual([]);
      // (C3 … C5 are this pass's; C1, C2 are the road's own ground as on main — the journey coder's fight-grade check judges
      // them — reported here)
      for (const k of ['C3', 'C4', 'C5']) expect(clear[k], `clearing ${k}`).toBeLessThanOrEqual(10);
      // (the only structures on the edited ground: the ditch's four run faces, their north ends at the loop's crossing — they
      // stay, grounded: \`lateEdits.test\`)
      const tags = FL.structures.map((id) => lv.solids.find((q) => q.id === id)?.tag);
      expect(tags.filter((t) => t !== 'runnable'), 'a structure on the loop\'s edited ground').toEqual([]);
    }, 1_800_000);
});
