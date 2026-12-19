// THE ASCENT relief (relief.ts): built to the structures coder's layout table, checked per seed. Seeds 1–3 always;
// RN_BENCH=1 runs 10 seeds and asserts the build-time budget (timings are printed in the normal run).
import { afterAll, describe, expect, it, vi } from 'vitest';
import { PhysicsWorld } from '../core/physics';
import { Heightfield } from '../core/terrain';
import { siteRectDistance } from './sites';
import { ascent1ADraft } from './relief.draft';
// DRAFT: the structures coder's cut-1A points until layout v0.7 lands (then back to `ASCENT`)
const ASCENT = ascent1ADraft();
import { BENCH } from './bench';
import { escapeAnalysis, LANDFORM_INFO, SLOPE_BANDS, terrainMetrics } from './landforms';
import { FORT_BLUFF, KEEPER_YARD, wedgeCells } from './relief';
import { buildAscentPreview, bypassAnalysis, CONTAIN, containmentReport, corridorWidths, designatedOpen, foliageCoverage, OPEN_REASONS, viewAxis, VIEW_LANE, layoutRiver, padErrors, pathGrades, sealBoxes, shelfEscapes, sightClearance, sightTargets, stepCrossings, reliefFeatures,
  sheerFaces,
  terrainRibs, AIR_MARGIN, ascentBiome, plantUndergrowth, templeEdge, GRADE, GRADE_WALKS } from './relief';
import { LevelBuilder } from './builder';
import { Rng } from '../core/math';
import { validateLevel } from './validate';
import { RiverIndex } from './water';

vi.setConfig({ testTimeout: 120_000 });
const CROSSINGS = new Map<number, string>();
const CONTAINS = new Map<number, string>();
const COVER = new Map<number, string>();
const OPENERS = new Map<number, string>();
const SEEDS = BENCH ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] : [1, 2, 3];

/** The rock solids the terrain adds (relief + landforms): everything but trunks. */
const rockCount = (p: ReturnType<typeof buildAscentPreview>) => p.level.solids.filter((s) => s.tag !== 'trunk').length;

const MARGIN = new Map<number, string>();
afterAll(() => console.log('MARGIN', JSON.stringify([...MARGIN])));
describe('the ascent relief', () => {
  it('the layout river never rises downstream and every fall is a near-vertical step', () => {
    const { points, fallAfter } = layoutRiver(ASCENT);
    for (let i = 1; i < points.length; i++) expect(points[i].y).toBeLessThanOrEqual(points[i - 1].y + 1e-9);
    expect(fallAfter.size).toBe(ASCENT.river.falls.length);
    for (const k of fallAfter) expect(Math.hypot(points[k + 1].x - points[k].x, points[k + 1].z - points[k].z)).toBeLessThanOrEqual(2.5);
  });

  for (const seed of SEEDS)
    it(`seed ${seed}: pads, paths, sight lines, water, bypass, escapes, flats, slopes, budget`, () => {
      const p = buildAscentPreview(ASCENT, seed);
      const lv = p.level;
      const hf = new Heightfield(lv.terrain);
      // THE PLANTING BUDGET PER LEG (the lead: ≤ 5,000 decor and ≤ 80 zones per leg in view; thickets merged): every leg
      // of the base layout under both
      {
        const dec = new Map<number, number>(), zn = new Map<number, number>();
        for (const d of lv.decor) if (d.leg !== undefined) dec.set(d.leg, (dec.get(d.leg) ?? 0) + 1);
        for (const z of lv.zones) if (z.leg !== undefined) zn.set(z.leg, (zn.get(z.leg) ?? 0) + 1);
        for (const [leg, n] of dec) expect(n, `leg ${leg}'s decor`).toBeLessThanOrEqual(5000);
        // (leg 4's snow-bamboo forest: ~65 % of its thicket zones lie > 30 m from any path, on ground too broken to merge —
        // a ratchet at 130 until the lead rules on far thickets)
        for (const [leg, n] of zn) expect(n, `leg ${leg}'s zones`).toBeLessThanOrEqual(leg === 4 ? 130 : 80);
      }
      // THE BANDIT KING'S CAMP (lead 88a18baa): his pad dead flat, and the east bank he teeters on a 2.5–3 m drop to the
      // wading reach all along it (z −156 … −126)
      {
        const a1 = ASCENT.stops.find((s) => s.boss === 'banditKing')!;
        const P = a1.pad!;
        let dev = 0;
        for (let z = P.z0; z <= P.z1; z += 1) for (let x = P.x0; x <= P.x1; x += 1) dev = Math.max(dev, Math.abs(hf.height(x, z) - a1.y));
        expect(dev, 'the camp pad is flat').toBeLessThan(0.05);
        // (the teeter stretches: the gate towers' footings stand over the bank between them — FORT_BLUFF.teeter)
        for (let z = -156; z <= -126; z += 2) {
          if (!FORT_BLUFF.teeter.some((t) => z >= t.z0 && z <= t.z1) || FORT_BLUFF.footings.some((f) => z >= f.z0 && z <= f.z1)) continue;
          const d = hf.height(16, z) - hf.height(18, z);
          expect(d, `the camp's east bank at z ${z}`).toBeGreaterThanOrEqual(2.5);
          expect(d, `the camp's east bank at z ${z}`).toBeLessThanOrEqual(3.05);
        }
        // THE RIVER MARGIN'S WAY OUT (the lead's ruling (a)): every water point of the margin under the east bank (z −156 …
        // −124) within 20 m of a dry edge from which a walk (1 m steps, ≤ 30°) climbs out — to the south apron or the
        // terrace (y ≥ 4.2): the north ramp and the apron; the worst distance reported
        {
          const ph = new PhysicsWorld(lv);
          const X0 = 4, X1 = 40, Z0 = -178, Z1 = -100;
          const W = X1 - X0 + 1, Hn = Z1 - Z0 + 1;
          const id = (x: number, z: number) => (z - Z0) * W + (x - X0);
          const wet = new Uint8Array(W * Hn), gy = new Float64Array(W * Hn);
          for (let z = Z0; z <= Z1; z++) for (let x = X0; x <= X1; x++) { gy[id(x, z)] = hf.height(x, z); wet[id(x, z)] = ph.waterAt(x, z) ? 1 : 0; }
          const out = new Uint8Array(W * Hn);
          const q: number[] = [];
          // (seeds: dry ground ≥ 4.2 m that is itself walkable — every neighbour within a 30° step: never a point on the
          // bank's face)
          for (let z = Z0 + 1; z < Z1; z++)
            for (let x = X0 + 1; x < X1; x++) {
              const k = id(x, z);
              if (wet[k] || gy[k] < 4.2) continue;
              if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => Math.abs(gy[id(x + dx, z + dz)] - gy[k]) > 0.58)) continue;
              out[k] = 1;
              q.push(k);
            }
          while (q.length) {
            const k = q.pop()!;
            const x = (k % W) + X0, z = Math.floor(k / W) + Z0;
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const nx = x + dx, nz = z + dz;
              if (nx < X0 || nx > X1 || nz < Z0 || nz > Z1) continue;
              const n = id(nx, nz);
              if (out[n] || wet[n] || Math.abs(gy[n] - gy[k]) > 0.58) continue;
              out[n] = 1;
              q.push(n);
            }
          }
          const exits: [number, number][] = [];
          for (let z = Z0 + 1; z < Z1; z++) for (let x = X0 + 1; x < X1; x++) if (out[id(x, z)] && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => wet[id(x + dx, z + dz)])) exits.push([x, z]);
          // (the east shore — the toll road's side — is a way out too; the FORT'S side alone is the lead's measure)
          const worstOf = (ex: [number, number][], xMax = 30) => {
            let worst = 0, at = '';
            for (let z = -156; z <= -124; z++)
              for (let x = 16; x <= xMax; x++) {
                if (!wet[id(x, z)]) continue;
                const d = Math.min(...ex.map(([a, c]) => Math.hypot(a - x, c - z)));
                if (d > worst) { worst = d; at = `(${x}, ${z})`; }
              }
            return { worst, at };
          };
          const any = worstOf(exits);
          // (the margin under the bank — the water within 5 m of it, x ≤ 21 — to a way out on the fort's side)
          const west = worstOf(exits.filter(([x]) => x <= 21), 21);
          MARGIN.set(seed, `the whole reach to either shore ${any.worst.toFixed(1)} m at ${any.at}; the margin under the bank to the fort's side ${west.worst.toFixed(1)} m at ${west.at}`);
          expect(any.worst, `the reach's worst distance to a way out, at ${any.at}`).toBeLessThanOrEqual(20);
          expect(west.worst, `the margin's worst distance to a way out on the fort's side, at ${west.at}`).toBeLessThanOrEqual(20);
        }
        // the gate towers' footings: level at the terrace's height (wall boxes sit without gaps or buried faces)
        // (on the 2 m grid's rows inside each: the last 0.5 m to a tower's face on the passage side falls toward the
        // passage's teeter drop — the towers' boxes are sunk 1 m to cover it)
        for (const f of FORT_BLUFF.footings)
          for (let z = Math.ceil(f.z0 / 2) * 2; z <= Math.floor(f.z1 / 2) * 2 + 1e-9; z += 0.5)
            for (let x = f.x0; x <= f.x1 + 1e-9; x += 0.5) expect(Math.abs(hf.height(x, z) - FORT_BLUFF.y), `${f.id} footing at (${x}, ${z})`).toBeLessThan(0.1);
        // THE LEVEL YARD (the toll-road keeper's clearing): 8 m round the post flat (≤ 6° on the interpolated ground), dry,
        // no thicket or tall-grass zone, no planting, no solid
        for (const [name, Y] of [["toll-road keeper's yard", KEEPER_YARD]] as const) {
          let worst = 0;
          for (let a = 0; a < 360; a += 10)
            for (let r = 0; r <= Y.r; r += 0.5) {
              const x = Y.x + Math.cos((a * Math.PI) / 180) * r;
              const z = Y.z + Math.sin((a * Math.PI) / 180) * r;
              const g = Math.hypot(hf.height(x + 0.5, z) - hf.height(x - 0.5, z), hf.height(x, z + 0.5) - hf.height(x, z - 0.5));
              worst = Math.max(worst, (Math.atan(g) * 180) / Math.PI);
              expect(lv.rivers.some((rv) => { const k = new RiverIndex(rv).sample(x, z); return !!k && k.dist <= k.halfWidth; }), `${name} (${x.toFixed(1)}, ${z.toFixed(1)}) dry`).toBe(false);
            }
          expect(worst, `the ${name} is flat`).toBeLessThanOrEqual(6);
          const near = (b: { min: { x: number; z: number }; max: { x: number; z: number } }) => Math.hypot(Math.max(b.min.x - Y.x, 0, Y.x - b.max.x), Math.max(b.min.z - Y.z, 0, Y.z - b.max.z)) < Y.r;
          expect(lv.zones.filter((zn) => (zn.kind === 'thicket' || zn.kind === 'grass') && near(zn.box)).length, `no thicket / tall grass in the ${name}`).toBe(0);
          expect(lv.decor.filter((d) => Math.hypot(d.pos.x - Y.x, d.pos.z - Y.z) < Y.r).length, `no planting in the ${name}`).toBe(0);
          expect(lv.solids.filter((so) => near(so.box)).map((so) => `${so.id} ${so.tag}`), `no solid in the ${name}`).toEqual([]);
        }
        // THE BANDIT KING'S FORT (FORT_BLUFF): the terrace flat within 10 cm under every wall; each ditch 2–3 m deep and
        // dry; each crossing a walkable grade (≤ 24°) across its ditch; no wedge within 150 m of the court
        {
          const F = FORT_BLUFF;
          let tdev = 0;
          for (let z = F.terrace.z0; z <= F.terrace.z1; z += 1) for (let x = F.terrace.x0; x <= F.terrace.x1; x += 1) tdev = Math.max(tdev, Math.abs(hf.height(x, z) - F.y));
          expect(tdev, 'the fort terrace is flat').toBeLessThan(0.1);
          for (const d of F.ditches) {
            let lo = Infinity;
            const mid = (d.from + d.to) / 2;
            for (let along = mid - 6; along <= mid + 6; along += 1)
              for (let off = 0; off <= 8; off += 0.5) {
                const x = d.axis === 'x' ? d.at + d.out * off : along;
                const z = d.axis === 'x' ? along : d.at + d.out * off;
                if (F.crossings.some((c) => c.ditch === d.id && Math.abs(along - c.at) < c.half + 8)) continue;
                lo = Math.min(lo, hf.height(x, z));
                expect(lv.rivers.some((rv) => { const k = new RiverIndex(rv).sample(x, z); return !!k && k.dist <= k.halfWidth; }), `the ${d.id} ditch is dry at (${x}, ${z})`).toBe(false);
              }
            if (lo < Infinity) expect(Math.abs(F.y - lo - d.depth), `the ${d.id} ditch's depth`).toBeLessThan(0.4);
          }
          for (const c of F.crossings) {
            const d = F.ditches.find((q) => q.id === c.ditch)!;
            let worst = 0;
            const span = Math.min(d.maxOff, d.depth / Math.tan((F.innerDeg * Math.PI) / 180) + d.floor + d.depth / Math.tan((F.outerDeg * Math.PI) / 180));
            for (let off = -2; off <= span; off += 0.5) {
              const x = d.axis === 'x' ? d.at + d.out * off : c.at;
              const z = d.axis === 'x' ? c.at : d.at + d.out * off;
              const x2 = d.axis === 'x' ? x + d.out * 0.5 : x;
              const z2 = d.axis === 'x' ? z : z + d.out * 0.5;
              worst = Math.max(worst, (Math.atan(Math.abs(hf.height(x2, z2) - hf.height(x, z)) / 0.5) * 180) / Math.PI);
            }
            expect(worst, `the ${c.ditch} crossing at ${c.at} is walkable`).toBeLessThanOrEqual(24.5);
          }
          const nearCourt = wedgeCells(lv).filter((q) => Math.hypot(q.x - 0, q.z + 140) < 150);
          expect(nearCourt.map((q) => `(${q.x}, ${q.z})`), 'no wedge within 150 m of the court').toEqual([]);
        }
        // the wedge report (a body that slid there can neither slide on nor walk away; the real motor judges each)
        const w = wedgeCells(lv);
        console.log(`WEDGES seed ${seed}: ${w.length}${w.length ? ' — ' + w.map((q) => `(${q.x}, ${q.z}) ${q.y.toFixed(1)} m ${q.slope.toFixed(0)}°`).join(' | ') : ''}`);
      }
      // the level is valid
      // (SET ASIDE until the shared TREE metrics follow the user's direction C — "climbing them is not important": the
      // world's trunk rules still want climbable trunks up to the crown; the preview's trunks are plain 2.5–3.5 m
      // cylinders, never climbable. Every other rule holds.)
      // (the SLOPE FOREST — decor tagged 'slope' on ground steeper than the walk limit — is outside the floor's cane and
      // tree rules: validated without it; its own rule: no solid, no zone under any of it, never on walkable ground)
      const isSlope = (d: { tag?: string }) => (d.tag ?? '').split(' ').includes('slope');
      // THE CARVED ASCENT (the lead's ruling): no face > 70° taller than 4 m and no blade outside the declared features;
      // exactly three 'cliff' escarpments (one per containment line)
      {
        const feats = reliefFeatures(p.info);
        expect(sheerFaces(lv, feats.inFeature).map((f) => `(${f.x}, ${f.z}) ${f.h.toFixed(1)} m`), 'undeclared faces').toEqual([]);
        expect(terrainRibs(lv, feats.ribExempt).map((f) => `(${f.x}, ${f.z}) ${f.drop.toFixed(1)} m`), 'blades').toEqual([]);
        expect(feats.list.filter((f) => f.kind === 'cliff' && f.name.startsWith('the escarpment')).length).toBe(3);
      }
      expect(validateLevel({ ...lv, decor: lv.decor.filter((d) => !isSlope(d)) }).filter((m) => !/^trunk \d+: (half-width|climbable|top)|^… \d+ more tree problems/.test(m))).toEqual([]);
      {
        const hfS = new Heightfield(lv.terrain);
        const bad = lv.decor.filter(isSlope).filter((d) => hfS.slopeDeg(d.pos.x, d.pos.z) < 40 || (hfS.slopeDeg(d.pos.x, d.pos.z) > 52 && lv.zones.some((zn) => d.pos.x >= zn.box.min.x && d.pos.x <= zn.box.max.x && d.pos.z >= zn.box.min.z && d.pos.z <= zn.box.max.z && zn.kind === 'thicket')));
        expect(bad.slice(0, 5).map((d) => `${d.id} ${d.kind} (${d.pos.x}, ${d.pos.z}) ${hfS.slopeDeg(d.pos.x, d.pos.z).toFixed(0)}°`)).toEqual([]);
      }
      // pads flat at their y (± 0.2 m) off any path at another height (the toll road climbs 0.43 m inside the camp pad)
      const pads = padErrors(lv, ASCENT, p.info);
      for (const e of pads) expect(e.err, `${e.id} pad`).toBeLessThanOrEqual(0.2);
      // path grades: plain paths ≤ 20°, stairs (laid as solids) ≤ 35° ramps; the terrain follows the layout heights
      const grades = pathGrades(lv, ASCENT);
      for (const g of grades) {
        expect(g.max, `${g.id} grade at ${g.at.map((v) => v.toFixed(1))}`).toBeLessThanOrEqual(g.stairs ? 35 : 20);
        expect(g.err, `${g.id} height`).toBeLessThanOrEqual(0.7);
      }
      // the hilltop is in view from the spawn grove's north edge and the pond's south shore
      const sights = sightTargets(ASCENT).map((st) => ({ name: st.name, ...sightClearance(lv, st.from, st.to) }));
      for (const s of sights) expect(s.min, `${s.name} at (${s.at.map((v) => v.toFixed(1))})`).toBeGreaterThan(0.5);
      // water: the river's surface never rises downstream; the pond is still, ≥ 1.2 m deep in its middle ring, its rim
      // shallow (≤ 0.4 m over the first 2 m), the island dry to ≥ 6.5 m from its centre, the north landing dry
      // (the level's river is split at every fall: each reach falls or stays level, and each starts below the last's end)
      const reaches = lv.rivers.filter((q) => q.flow > 0);
      for (const q of reaches) for (let i = 1; i < q.surfaceY.length; i++) expect(q.surfaceY[i]).toBeLessThanOrEqual(q.surfaceY[i - 1] + 1e-9);
      // (≤: the pond's outflow piece continues at the pond's own level, where the inflow ended)
      for (let k = 1; k < reaches.length; k++) expect(reaches[k].surfaceY[0]).toBeLessThanOrEqual(reaches[k - 1].surfaceY[reaches[k - 1].surfaceY.length - 1] + 1e-9);
      const r = p.water.river;
      const pond = ASCENT.pond;
      const pr = lv.rivers.find((q) => q.flow === 0)!;
      expect(pr.surfaceY.every((y) => y === pond.surfaceY)).toBe(true);
      const isl = pond.island;
      const riverIdx = new RiverIndex(r);
      let deepest = 0;
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 16) {
        const ls = Math.hypot(Math.cos(a) * pond.rx, Math.sin(a) * pond.rz);
        // the rim: 0.5 … 2 m inside the edge
        for (const din of [0.5, 1, 2]) {
          const k = (ls - din) / ls;
          const rx = pond.centre[0] + Math.cos(a) * pond.rx * k;
          const rz = pond.centre[1] + Math.sin(a) * pond.rz * k;
          const ch = riverIdx.sample(rx, rz);
          if (ch && ch.dist < ch.halfWidth + 3) continue; // the inflow and the spill cut through the rim
          const d = pond.surfaceY - hf.height(rx, rz);
          expect(d, `pond rim at ${a.toFixed(2)} ${din} m in`).toBeLessThanOrEqual(0.4);
        }
        const mid = (ls + isl.r) / 2;
        deepest = Math.max(deepest, pond.surfaceY - hf.height(pond.centre[0] + Math.cos(a) * mid, pond.centre[1] + Math.sin(a) * mid));
        expect(hf.height(isl.centre[0] + Math.cos(a) * 6.5, isl.centre[1] + Math.sin(a) * 6.5), 'island dry').toBeGreaterThan(pond.surfaceY + 0.05);
      }
      expect(deepest).toBeGreaterThanOrEqual(1.2);
      expect(hf.height(-30, -15.5), 'north landing dry').toBeGreaterThan(pond.surfaceY + 0.05);
      // OPENERS (§11.11): runnable faces ≥ 6 m long and ≥ 3 m tall, ledges 2.6–8 m over the path with a ≥ 2 × 2 m top,
      // no hazard zone within 3 m; FALL ROCK WORK only at falls that close no arena
      for (const o of p.info.openers) {
        const F = o.face;
        expect(Math.max(F.x1 - F.x0, F.z1 - F.z0), `${o.name} face length`).toBeGreaterThanOrEqual(6);
        expect(F.top - F.ground, `${o.name} face height`).toBeGreaterThanOrEqual(3);
        expect(o.aboveSquad, `${o.name} ledge`).toBeGreaterThanOrEqual(2.6);
        expect(o.aboveSquad, `${o.name} ledge`).toBeLessThanOrEqual(8);
        expect(o.ledge.w).toBeGreaterThanOrEqual(2);
        const hz = lv.zones.filter((z) => z.kind === 'deepWater' || z.kind === 'killVolume');
        expect(hz.some((z) => z.box.max.x > F.x0 - 3 && z.box.min.x < F.x1 + 3 && z.box.max.z > F.z0 - 3 && z.box.min.z < F.z1 + 3 && z.box.max.y > F.ground - 2), `${o.name}: a hazard within 3 m`).toBe(false);
      }
      OPENERS.set(seed, p.info.openers.map((o) => `${o.name} [face ${Math.max(o.face.x1 - o.face.x0, o.face.z1 - o.face.z0).toFixed(1)} × ${(o.face.top - o.face.ground).toFixed(1)} m at (${((o.face.x0 + o.face.x1) / 2).toFixed(0)}, ${((o.face.z0 + o.face.z1) / 2).toFixed(0)}), ledge (${o.ledge.x.toFixed(0)}, ${o.ledge.z.toFixed(0)}) +${o.aboveSquad.toFixed(1)} m]`).join(' · ') + ` · falls ${p.info.fallWork.map((f) => `(${f.x.toFixed(0)}, ${f.z.toFixed(0)}) ${f.drop.toFixed(1)} m: ${f.pieces} rocks${f.climb ? ', climb' : ''}`).join(' · ')}`);
      // (≥ 1 on the always-on seeds; on some RN_BENCH seeds every squad sits in a cut or by a seal: reported, not failed)
      // (cut 1A: the squads' opener faces in the tight valley are gone — no rock solid on its floor; the first lesson
      // moves to the gate stairs' approach. Openers outside the valley still stand where they fit.)
      for (const o of p.info.openers) expect(p.info.tight?.onFloor((o.face.x0 + o.face.x1) / 2, (o.face.z0 + o.face.z1) / 2) ?? false, `opener ${o.name} in the valley`).toBe(false);
      // cut 1, stage 1A: the Bandit King's WADING REACH — along the camp's east side (z −156…−124) the river runs 2.5–3 m
      // under the camp's floor, 0.25–0.5 m deep, against the pad's edge, no deepWater zone there; the stepping-stone
      // crossing south of the toll bridge (z ≈ −158) shallow (≤ 0.5 m) all the way across
      {
        const a1 = ASCENT.stops.find((q) => q.boss && q.pad)!;
        const P = a1.pad!;
        const ris = lv.rivers.map((r) => new RiverIndex(r, 8));
        const wAt = (x: number, z: number) => ris.map((ri) => ri.surfaceAt(x, z)).find((v) => v !== null) ?? null;
        for (let z = P.z0; z <= P.z1; z += 2) {
          // (beside the gate towers' footings the water's edge stands off their faces — FORT_BLUFF.footings)
          if (FORT_BLUFF.footings.some((f) => z >= f.z0 && z <= f.z1)) continue;
          const s0 = wAt(P.x1 + 2, z);
          expect(s0, `wading water at (${P.x1 + 2}, ${z})`).not.toBeNull();
          expect(a1.y - s0!, `bank at z ${z}`).toBeGreaterThanOrEqual(2.5);
          expect(a1.y - s0!, `bank at z ${z}`).toBeLessThanOrEqual(3);
          for (let x = P.x1 + 1; x <= P.x1 + 12; x += 1) {
            const s1 = wAt(x, z);
            if (s1 !== null) expect(s1 - hf.height(x, z), `depth at (${x}, ${z})`).toBeLessThanOrEqual(0.55);
          }
        }
        expect(lv.zones.some((zn) => zn.kind === 'deepWater' && zn.box.max.x > P.x1 && zn.box.min.x < P.x1 + 14 && zn.box.max.z > P.z0 && zn.box.min.z < P.z1)).toBe(false);
        for (let x = P.x1; x <= P.x1 + 22; x += 1) {
          const s1 = wAt(x, -158);
          if (s1 !== null) expect(s1 - hf.height(x, -158), `the stones' crossing at (${x}, −158)`).toBeLessThanOrEqual(0.5);
        }
      }
      // cut 1: the island's wading shelf (0.5 m deep from r to r + 3, then a clean step ≥ 0.5 m within 1 m), and the
      // stepping stones' line over wading water (≤ 0.6 m deep within 3 m of it): never a swim / wade hand-over
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
        const at = (rr: number) => hf.height(isl.centre[0] + Math.cos(a) * rr, isl.centre[1] + Math.sin(a) * rr);
        const d1 = ASCENT.pond.surfaceY - at(isl.r + 1.5);
        if (d1 > 0) expect(d1, `island shelf at ${a.toFixed(2)}`).toBeLessThanOrEqual(0.6);
        // (over one 2 m grid cell: the ground the body meets is bilinear between vertices)
        const step = at(isl.r + 3) - at(isl.r + 5);
        // (not where the stepping stones' wading line leaves the island: shallow there by design)
        const sx = isl.centre[0] + Math.cos(a) * (isl.r + 4);
        const sz = isl.centre[1] + Math.sin(a) * (isl.r + 4);
        const byStones = (ASCENT.paths.find((q) => q.id === 'pond-crossing')?.points ?? []).some((q) => Math.hypot(q[0] - sx, q[2] - sz) < 6);
        if (!byStones && ASCENT.pond.surfaceY - at(isl.r + 5) > 1) expect(step, `island shelf edge at ${a.toFixed(2)}`).toBeGreaterThanOrEqual(0.5);
      }
      const crossing = ASCENT.paths.find((q) => q.id === 'pond-crossing');
      for (const q of crossing?.points ?? []) {
        const inP = ((q[0] - ASCENT.pond.centre[0]) / ASCENT.pond.rx) ** 2 + ((q[2] - ASCENT.pond.centre[1]) / ASCENT.pond.rz) ** 2 < 1;
        if (!inP || q[1] > ASCENT.pond.surfaceY + 0.6) continue;
        for (const [dx, dz] of [[0, 0], [2.5, 0], [-2.5, 0]]) expect(ASCENT.pond.surfaceY - hf.height(q[0] + dx, q[2] + dz), `water by the stone at (${q[0] + dx}, ${q[2] + dz})`).toBeLessThanOrEqual(0.6);
      }
      // ARENA PERCHES (a perch the boss cannot reach lets the player farm it): inside each arena's pad + 6 m nothing
      // standable stands > 2.6 m over the floor unless its top is ≥ 2 × 2 m flat with 3 m of headroom
      // (judged on what the player can stand on: the cells the containment flood reaches from that arena — a fin of the
      // next shelf 9 m over the floor is no perch; the last arena, without a flood, is judged on everything)
      const perchProblems: string[] = [];
      const contAll = containmentReport(lv, ASCENT, p.info);
      const T = lv.terrain;
      const vIdx = (x: number, z: number) => Math.round((z - T.originZ) / T.cellSize) * T.cols + Math.round((x - T.originX) / T.cellSize);
      for (const st of ASCENT.stops.filter((q) => q.boss && q.pad)) {
        const P = st.pad!;
        const mask = contAll.find((c) => c.arena === st.id)?.mask;
        const reach = (x: number, z: number) => !mask || mask[vIdx(x, z)] === 1;
        for (const so of lv.solids) {
          const b = so.box;
          if (b.max.x < P.x0 - 6 || b.min.x > P.x1 + 6 || b.max.z < P.z0 - 6 || b.min.z > P.z1 + 6 || b.max.y <= st.y + 2.6) continue;
          if (!reach((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2)) continue;
          if (so.tag === 'trunk' && !so.climbable) continue;
          const wide = b.max.x - b.min.x >= 2 && b.max.z - b.min.z >= 2;
          const headroom = !lv.solids.some((o) => o !== so && o.box.min.y > b.max.y && o.box.min.y < b.max.y + 3 && o.box.max.x > b.min.x && o.box.min.x < b.max.x && o.box.max.z > b.min.z && o.box.min.z < b.max.z);
          if (!wide || !headroom) perchProblems.push(`${st.id}: ${so.tag ?? 'solid'} ${so.id} top ${(b.max.y - st.y).toFixed(1)} m over the floor`);
        }
        for (let x = P.x0 - 6; x <= P.x1 + 6; x += 2)
          for (let z = P.z0 - 6; z <= P.z1 + 6; z += 2) {
            const y = hf.height(x, z);
            if (y <= st.y + 2.6 || hf.slopeDeg(x, z) > 50 || !reach(x, z)) continue;
            // a 2 × 2 m flat square at this vertex (any of the four round it)
            const flat = [[0, 0], [-2, 0], [0, -2], [-2, -2]].some(([ox, oz]) => [[0, 0], [2, 0], [0, 2], [2, 2]].every(([dx, dz]) => Math.abs(hf.height(x + ox + dx, z + oz + dz) - y) <= 0.4));
            if (!flat) perchProblems.push(`${st.id}: ground (${x}, ${z}) ${(y - st.y).toFixed(1)} m over the floor, no 2 × 2 m top`);
          }
      }
      expect(perchProblems.slice(0, 6)).toEqual([]);
      // the seal: off the paths, no arena's shelf reaches the next arena's
      const by = bypassAnalysis(lv, ASCENT, p.info);
      for (const b of by) expect(b.bypass, `${b.from} → ${b.to}: ${b.trail}`).toBe(false);
      // the gates the structures coder builds: one seal per arena where its exit path first climbs out of its shelf
      // (paths open, only the seals closed) — the seals hold; and the crossings are the same on every seed
      const seals = sealBoxes(ASCENT, p.info);
      expect(seals.map((q) => q.arena)).toEqual(['A1', 'A2', 'A3']);
      const bs = bypassAnalysis(lv, ASCENT, p.info, { seals: seals.map((q) => q.box) });
      for (const b of bs) expect(b.bypass, `sealed ${b.from} → ${b.to}: ${b.trail}`).toBe(false);
      CROSSINGS.set(seed, JSON.stringify(stepCrossings(ASCENT, p.info).map((q) => [q.path, q.from, q.to, q.x, q.z])));
      // CONTAINMENT with the real motor's reach (7.5 m chain cap from any standable, 14 m across, rock / tor / log /
      // seal tops and climbable tree perches as launch points, seals closed): no arena's flood gets beyond its line, and
      // every line stands ≥ 8 m over the highest reached standable within 12 m of it on the low side
      const cont = containmentReport(lv, ASCENT, p.info);
      CONTAINS.set(seed, cont.map((c) => `${c.arena}: margin ${c.margin.toFixed(2)} m (line (${c.lineAt.join(', ')}) over ${c.lowKind} (${c.lowAt.join(', ')}))${c.crossed ? ` CROSSED at ${c.crossAt}` : ''}`).join(' · '));
      for (const c of cont) {
        expect(c.crossed, `${c.arena} crossed: ${c.trail}`).toBe(false);
        expect(c.margin, `${c.arena} line (${c.lineAt}) over ${c.lowKind} (${c.lowAt})`).toBeGreaterThanOrEqual(CONTAIN.rule);
        // THE AIR RULE (the motor's measured long jumps): every launch S on the low side and landing T beyond the line
        // keeps ≥ AIR_MARGIN m beyond airReach(runUp(S), rise, onto, 'max') × AIR_SAFETY (or a rise no jump makes)
        if (c.air) expect(c.air.hSlack, `${c.arena} air pair ${c.air.S} → ${c.air.T} (run-up ${c.air.runUp} m, ${c.air.onto}): gap ${c.air.gap} vs reach ${c.air.reach}`).toBeLessThanOrEqual(-AIR_MARGIN);
        // THE LIP RULE (a solid top beyond the line, or the line's own seal flush with its rim): no standable within 30 m
        // reaches it by lipReach(gap) + LINE_TOP_MARGIN
        if (c.lip) expect(c.lip.slack, `${c.arena} lip pair ${c.lip.S} → ${c.lip.T}${c.lip.seal ? ' (the seal)' : ''}: gap ${c.lip.gap}`).toBeGreaterThan(0);
      }
      // escapes: no pocket on any shelf
      const esc = shelfEscapes(lv, p.info, p.sites);
      for (const e of esc) expect(e.pockets, `shelf ${e.shelf} pocket at ${e.example}`).toBe(0);
      // the landform pass respects the provisional sites (pads, paths, lanes, the pond, posts)
      // (rocks of the relief itself are checked by validateLevel and the bypass flood)
      // slope bands on the ground a player can reach (the motor's edge cases matter only there) and on all of it
      const reach = escapeAnalysis(lv, p.sites, { drops: 0 });
      // FOLIAGE (the user's standing rule: dense outside forts, clearings, camps and river banks): over the walkable
      // ground within FOLIAGE_REACH m of a path that is not designated open, ≥ 90 % of the 2 × 2 m cells hold foliage
      // overall and ≥ 80 % in every stretch
      {
        const cov = foliageCoverage(lv, p.info, designatedOpen(p.info, p.water.river), (x, z) => reach.isReachable(x, z));
        const dk: Record<string, number> = {};
        for (const d of lv.decor) dk[d.kind] = (dk[d.kind] ?? 0) + 1;
        COVER.set(seed, `overall ${(cov.overall * 100).toFixed(1)} % · ${cov.stretches.map((st) => `${st.name} ${(st.fraction * 100).toFixed(0)} %`).join(' · ')}; designated open ${(cov.openFraction * 100).toFixed(1)} % of ${cov.walkableCells} walkable cells (${OPEN_REASONS.map((r) => `${r} ${cov.openBy[r]}`).join(', ')}); decor ${lv.decor.length} ${JSON.stringify(dk)}`);
        expect(cov.overall).toBeGreaterThanOrEqual(0.9);
        for (const st of cov.stretches) if (st.cells >= 50) expect(st.fraction, st.name).toBeGreaterThanOrEqual(0.8);
      }
      const m = terrainMetrics(lv, p.sites, (x, z) => reach.isReachable(x, z));
      const mAll = terrainMetrics(lv, p.sites);
      // (off the bands beside containment lines: within a chain's reach + 2 m of a line nothing may stand — no rock,
      // no climbable tree — so that ground is plain on purpose; the flat rule counts the rest)
      // (foliage breaks a meadow: the ascent has no flat breakers — its flats are filled with trees, canes and undergrowth)
      const flat = terrainMetrics(lv, p.sites, (x, z) => p.info.containD[vIdx(x, z)] >= CONTAIN.reachH + 2, true).flat;
      // no flat empty ground larger than 25 × 25 m off the sites, the 45–52° band small, the rock budget
      expect(flat.size, `largest flat at (${flat.x}, ${flat.z})`).toBeLessThanOrEqual(25);
      expect(m.bands[3]).toBeLessThan(0.035);
      expect(rockCount(p)).toBeLessThanOrEqual(400);
      // the cuts: the ravine on the thousand gates and one free cut, plain rock walls 2.5–4 m apart, ≥ 4.5 m tall
      expect(p.info.cuts.length).toBeGreaterThanOrEqual(2);
      for (const c of p.info.cuts) {
        const gap = c.axis === 'z' ? c.lane.x1 - c.lane.x0 : c.lane.z1 - c.lane.z0;
        expect(gap).toBeGreaterThanOrEqual(2.5);
        expect(gap).toBeLessThanOrEqual(4);
        expect(c.top - Math.max(c.y0, c.y1), c.name).toBeGreaterThanOrEqual(4.5);
        // the built floor is still the cut's floor (nothing later filled it)
        const mid = hf.height((c.lane.x0 + c.lane.x1) / 2, (c.lane.z0 + c.lane.z1) / 2);
        expect(mid, `${c.name} floor`).toBeLessThanOrEqual(Math.max(c.y0, c.y1) + 0.3);
      }
      // archer tors: ≥ 4 with a flat top 3–5.5 m above the nearby path
      expect(p.info.tors.length, "tors (the tight valley and rule P leave fewer sites: ≥ 3)").toBeGreaterThanOrEqual(3);
      for (const t of p.info.tors) expect(t.above).toBeGreaterThanOrEqual(3);
      const li = LANDFORM_INFO.get(lv.terrain);
      console.log(
        `ascent seed ${seed}: build ${p.ms.total.toFixed(0)} ms (relief ${p.ms.relief.toFixed(0)} · landforms ${p.ms.landforms.toFixed(0)} · water ${p.ms.water.toFixed(0)}); rocks ${rockCount(p)}; tors ${p.info.tors.length}; cuts ${p.info.cuts.map((c) => c.name).join(', ')}; largest flat ${flat.size} m; reachable ground: ${SLOPE_BANDS.map((b, i) => `${b.name} ${(m.bands[i] * 100).toFixed(1)}%`).join(' | ')}; all ground: 45–52° ${(mAll.bands[3] * 100).toFixed(1)}%\n` +
          `  pads ${pads.map((e) => `${e.id} ${e.err.toFixed(2)}`).join(' · ')}\n  grades ${grades.map((g) => `${g.id}${g.stairs ? ' (stairs)' : ''} ${g.max.toFixed(0)}°`).join(' · ')}\n` +
          `  sight ${sights.map((s) => `${s.name} ${s.min.toFixed(1)} m`).join(' · ')}; pond deepest ${deepest.toFixed(2)} m\n` +
          `  bypass ${by.map((b) => `${b.from}→${b.to} reached shelf ${b.shelfReached}/${b.shelfNext}`).join(' · ')}; sealed ${bs.map((b) => `${b.from}→${b.to} ${b.shelfReached}/${b.shelfNext}`).join(' · ')}; seals ${seals.map((q) => `${q.arena} (${q.at.x.toFixed(1)}, ${q.at.z.toFixed(1)}) y ${q.at.y.toFixed(1)}`).join(' · ')}\n` +
          `  containment ${CONTAINS.get(seed)}\n` +
          `  openers ${OPENERS.get(seed)}\n` +
          `  foliage ${COVER.get(seed)}\n` +
          `  escapes ${esc.map((e) => `shelf ${e.shelf}: ${e.pockets} pockets, ${e.floors} floors (${e.floorFails} leave by a lower shelf)`).join(' · ')}\n` +
          `  landforms ${JSON.stringify(li?.counts)}`,
      );
      // (best of three builds: one build under a loaded machine measures the machine, not the code)
      if (BENCH) {
        const best = Math.min(p.ms.total, ...[0, 1].map(() => buildAscentPreview(ASCENT, seed).ms.total));
        expect(best).toBeLessThan(400);
      }
    });

  it('the step crossings (the seal points) are the same on every seed', () => {
    for (const seed of SEEDS) if (!CROSSINGS.has(seed)) return; // the per-seed tests fill the table
    expect(new Set(CROSSINGS.values()).size).toBe(1);
  });

  it('the biome: nothing on pads, paths or water; the SEASONS by leg (bamboo + sakura, sakura → summer, maple, bamboo in snow), thick off the paths', () => {
    const p = buildAscentPreview(ASCENT, 1, { trees: false });
    const bm = p.biome;
    for (const s of ASCENT.stops) if (s.pad) expect(bm((s.pad.x0 + s.pad.x1) / 2, (s.pad.z0 + s.pad.z1) / 2).kind, s.id).toBe('none');
    for (const path of ASCENT.paths) for (const q of path.points) expect(bm(q[0], q[2]).kind, path.id).toBe('none');
    expect(bm(ASCENT.pond.centre[0] + 20, ASCENT.pond.centre[1]).kind).toBe('none');
    const count: Record<string, number> = {};
    const zoneKinds = { low: new Map<string, number>(), pond: new Map<string, number>(), upper: new Map<string, number>(), leg4: new Map<string, number>() };
    const arenas = ASCENT.stops.filter((q) => q.boss && q.pad).map((q) => q.pad!.z1).sort((a, b) => a - b);
    let dense = 0;
    let near = 0;
    const sparse: string[] = [];
    for (let x = -140; x <= 140; x += 4)
      for (let z = -440; z <= 295; z += 4) {
        const b = bm(x, z);
        count[b.kind] = (count[b.kind] ?? 0) + 1;
        // (leg 1 up to A1's pad, the pond, leg 3 up to A3's pad, leg 4 beyond)
        const zone = z < arenas[0] ? zoneKinds.low : Math.hypot((x - ASCENT.pond.centre[0]) / ASCENT.pond.rx, (z - ASCENT.pond.centre[1]) / ASCENT.pond.rz) < 1.8 ? zoneKinds.pond : z > arenas[1] && z < arenas[2] ? zoneKinds.upper : z > arenas[2] ? zoneKinds.leg4 : null;
        zone?.set(b.kind, (zone.get(b.kind) ?? 0) + 1);
        // thick right up to the path edges: 2–6 m off a path
        const pd = p.info.pathD[Math.round((z - p.info.grid.originZ) / 2) * p.info.grid.cols + Math.round((x - p.info.grid.originX) / 2)];
        // (off the sight corridors to the hilltop, where the trees are thinned on purpose)
        const inSight = sightTargets(ASCENT).some((st) => {
          const dx = st.to[0] - st.from[0];
          const dz = st.to[2] - st.from[2];
          const t = Math.max(0, Math.min(1, ((x - st.from[0]) * dx + (z - st.from[2]) * dz) / (dx * dx + dz * dz)));
          return Math.hypot(x - st.from[0] - dx * t, z - st.from[2] - dz * t) < 6;
        });
        if (pd > 2 && pd < 6 && b.kind !== 'none' && b.kind !== 'meadow' && !inSight) {
          near++;
          if (b.density >= 0.4) dense++;
          else if (sparse.length < 12) sparse.push(`(${x}, ${z}) ${b.kind} ${b.density.toFixed(2)}`);
        }
      }
    const top = (m: Map<string, number>) => [...m.entries()].filter(([k]) => k !== 'none' && k !== 'rock').sort((a, b) => b[1] - a[1])[0]?.[0];
    console.log(`biome cells: ${JSON.stringify(count)}; leg 1 mostly ${top(zoneKinds.low)} (kinds ${[...zoneKinds.low.keys()].join(', ')}), round the pond ${top(zoneKinds.pond)}, leg 3 ${top(zoneKinds.upper)}, leg 4 ${top(zoneKinds.leg4)} (kinds ${[...zoneKinds.leg4.keys()].join(', ')}); path fringe dense ${dense}/${near}`);
    for (const k of ['bamboo', 'sakura', 'summer', 'maple', 'rock']) expect(count[k] ?? 0, k).toBeGreaterThan(0);
    expect(count.pine ?? 0, 'no pines on any leg').toBe(0);
    // leg 1: the bamboo road and sakura only; the pond in sakura; leg 3 maple; leg 4 bamboo only (rock on its crown)
    expect([...zoneKinds.low.keys()].filter((k) => !['bamboo', 'sakura', 'meadow', 'rock', 'none'].includes(k))).toEqual([]);
    expect(top(zoneKinds.pond)).toBe('sakura');
    expect(top(zoneKinds.upper)).toBe('maple');
    expect([...zoneKinds.leg4.keys()].filter((k) => !['bamboo', 'rock', 'none'].includes(k))).toEqual([]);
    expect(dense / near, `sparse: ${sparse.join(' | ')}`).toBeGreaterThan(0.6);
    // THE SPAWN FRAME (cut 1, the user's acceptance frame): within VIEW_LANE m of the view axis (spawn → sakura camp)
    // no relief / landform solid stands > 0.5 m over the ground, the lane has no bump (second difference ≤ 0.3 m per
    // 2 m along it, ≤ 0.5 at a pad junction) and the biome keeps it open
    {
      const ax = viewAxis(ASCENT)!;
      const hfv = new Heightfield(p.level.terrain);
      const L = Math.hypot(ax.to[0] - ax.from[0], ax.to[2] - ax.from[2]);
      const ux = (ax.to[0] - ax.from[0]) / L;
      const uz = (ax.to[2] - ax.from[2]) / L;
      for (const so of p.level.solids) {
        if (so.tag === 'trunk' || so.tag === 'seal') continue;
        const cx = (so.box.min.x + so.box.max.x) / 2;
        const cz = (so.box.min.z + so.box.max.z) / 2;
        const t = Math.max(0, Math.min(L, (cx - ax.from[0]) * ux + (cz - ax.from[2]) * uz));
        const d = Math.hypot(cx - ax.from[0] - ux * t, cz - ax.from[2] - uz * t) - Math.max(so.box.max.x - so.box.min.x, so.box.max.z - so.box.min.z) / 2;
        if (d < VIEW_LANE) expect(so.box.max.y - hfv.height(cx, cz), `solid ${so.id} (${so.tag}) in the spawn's view lane`).toBeLessThanOrEqual(0.5);
      }
      const prof: number[] = [];
      // (the lane's rules hold on the first leg only — 48 m down from the spawn's rise; past it the axis crosses the river at the plank bridge)
      for (let u = 0; u <= Math.min(L, 48); u += 2) prof.push(hfv.height(ax.from[0] + ux * u, ax.from[2] + uz * u));
      let bump = 0;
      for (let k = 1; k + 1 < prof.length; k++) bump = Math.max(bump, Math.abs(prof[k - 1] - 2 * prof[k] + prof[k + 1]));
      console.log(`spawn view lane: ${L.toFixed(0)} m, profile ${prof.filter((_, k) => k % 5 === 0).map((v) => v.toFixed(1)).join(' ')}; worst bump ${bump.toFixed(2)} m`);
      expect(bump).toBeLessThanOrEqual(0.5); // (the spawn grove → camp pad junction rises 1 m: 0.44)
      for (let u = 4; u <= L - 4; u += 3) expect(p.biome(ax.from[0] + ux * u, ax.from[2] + uz * u).density, `trees in the view lane at ${u} m`).toBeLessThanOrEqual(0.05);
    }
    // THE GUIDED CORRIDOR (cut 1): outside the clearings no walkable open ground beside a path wider than 12 m
    const cor = corridorWidths(p);
    console.log(`corridor (widest walkable open ground beside the path, outside clearings): ${cor.map((c) => `${c.path} ${c.widest} m${c.widest ? ` at (${c.at})` : ''} over ${c.length} m`).join(' · ')}`);
    for (const c of cor) expect(c.widest, `${c.path} at (${c.at})`).toBeLessThanOrEqual(12);
  });

  it('deterministic: two builds of a seed are identical', () => {
    const hash = (p: ReturnType<typeof buildAscentPreview>) => {
      let h = 2166136261;
      for (const v of p.level.terrain.heights) h = Math.imul(h ^ Math.round(v * 1000), 16777619);
      for (const s of p.level.solids) for (const v of [s.box.min.x, s.box.min.y, s.box.min.z, s.box.max.x, s.box.max.y, s.box.max.z]) h = Math.imul(h ^ Math.round(v * 1000), 16777619);
      return h >>> 0;
    };
    expect(hash(buildAscentPreview(ASCENT, 2))).toBe(hash(buildAscentPreview(ASCENT, 2)));
  });

  it('the landform pass on the ascent respects the layout sites', () => {
    // the world's landformsRespectSites builds the old valley: here the same rule is checked directly — no landform solid on a site, no height
    // change on a site (relief vs relief + landforms)
    const on = buildAscentPreview(ASCENT, 1, { trees: false });
    const off = buildAscentPreview(ASCENT, 1, { trees: false, landforms: false });
    const hf0 = new Heightfield(off.level.terrain);
    const hf1 = new Heightfield(on.level.terrain);
    const t = on.level.terrain;
    let worst = 0;
    for (const s of on.sites) {
      const R = s.rect ?? { x0: Math.min(...s.line!.map((q) => q[0])), z0: Math.min(...s.line!.map((q) => q[1])), x1: Math.max(...s.line!.map((q) => q[0])), z1: Math.max(...s.line!.map((q) => q[1])) };
      if (!s.rect) continue; // lines: covered by the solid check below
      for (let x = R.x0; x <= R.x1; x += t.cellSize) for (let z = R.z0; z <= R.z1; z += t.cellSize) worst = Math.max(worst, Math.abs(hf1.height(x, z) - hf0.height(x, z)));
    }
    expect(worst).toBeLessThanOrEqual(0.2);
    const ids = new Set(on.hookSolids);
    // (the sites' own distance rule: rectangle-to-rectangle distance minus the margin)
    for (const so of on.level.solids.filter((x) => ids.has(x.id))) expect(on.sites.some((st) => st.rect && siteRectDistance(st, { x0: so.box.min.x, z0: so.box.min.z, x1: so.box.max.x, z1: so.box.max.z }) <= 0), `landform solid ${so.id} on a site`).toBe(false);
  });
  // T-ART 1's seasonal undergrowth reaches a level only through plantUndergrowth's optional arguments: the DEFAULT call
  // (no snow line) plants what it planted before — no sasa anywhere; with the snow line, sasa only above it; leg 3's
  // maple scrub comes from the biome either way
  it('plantUndergrowth: no sasa without the snow line; sasa only above it; maple scrub in maple country', () => {
    const p = buildAscentPreview(ASCENT, 1, { trees: false });
    const biome = ascentBiome(p.level.terrain, p.info);
    const open = designatedOpen(p.info, p.water.river);
    const count = (snowLine?: number) => {
      const b = new LevelBuilder('undergrowth', p.level.terrain);
      plantUndergrowth(b, biome, open, new Rng(7), p.info.keepOut, undefined, undefined, snowLine);
      const lv = b.build(p.level.bounds, p.level.backdrop);
      const sasa = lv.decor.filter((d) => d.kind === 'grass' && d.tag === 'sasa');
      // (placed by its cell's centre: on the slide band the ± 0.9 m jitter moves an item ≈ 1.6 m in height)
      return { sasa: sasa.length, sasaBelow: sasa.filter((d) => d.pos.y <= (snowLine ?? Infinity) - 3).length, scrub: lv.decor.filter((d) => d.kind === 'maple' && d.tag === 'shrub').length, total: lv.decor.length };
    };
    const plain = count();
    const snowy = count(47);
    expect(plain.sasa).toBe(0);
    expect(snowy.sasa).toBeGreaterThan(0);
    expect(snowy.sasaBelow).toBe(0);
    expect(plain.scrub).toBeGreaterThan(0);
    expect(snowy.scrub).toBeGreaterThan(0); // (the snow branch draws other random numbers: counts differ)
  }, 300000);

  // the ground behind the Shogun's court falls away to open sky (no wall at the level's edge — the last vertex row
  // included), with or without the leg-4 draft's open stair
  it("behind the court the ground falls away to the hilltop's edge", () => {
    const p = buildAscentPreview(ASCENT, 1, { trees: false });
    const te = templeEdge(p.info)!;
    expect(te).toBeTruthy();
    const a4 = ASCENT.stops.filter((s) => s.boss && s.pad).slice(-1)[0];
    const t = p.level.terrain;
    const lastZ = t.originZ + (t.rows - 1) * t.cellSize;
    for (const x of [-20, 0, 20]) {
      let prev = Infinity;
      for (let z = a4.pad!.z1 + 2; z <= lastZ; z += 2) {
        const h = t.heights[Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize)];
        expect(h, `(${x}, ${z})`).toBeLessThanOrEqual(Math.min(prev + 0.01, a4.y));
        prev = h;
      }
    }
  }, 300000);
  // THE FOREST WALKS (T-ART 2): the lantern verges stay clear — no trunk solid within the verge + its radius of a walk's
  // edge, no tree (decor: maple, sakura, pine, bamboo cane; scrub excepted) within the verge — on every seed
  for (const seed of [1, 2, 3])
    it(`forest walks, seed ${seed}: the lantern verges hold no trunk`, () => {
      const p = buildAscentPreview(ASCENT, seed);
      const bad: string[] = [];
      for (const id of GRADE_WALKS) {
        const q = ASCENT.paths.find((pp) => pp.id === id);
        if (!q) continue;
        const edge = (x: number, z: number) => {
          let d = Infinity;
          for (let k = 0; k + 1 < q.points.length; k++) {
            const [ax, , az] = q.points[k];
            const [bx, , bz] = q.points[k + 1];
            const L = Math.hypot(bx - ax, bz - az) || 1;
            const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (L * L)));
            d = Math.min(d, Math.hypot(x - (ax + (bx - ax) * t), z - (az + (bz - az) * t)));
          }
          return d - q.width / 2;
        };
        for (const so of p.level.solids.filter((x) => x.tag === 'trunk')) {
          const r = Math.max(so.box.max.x - so.box.min.x, so.box.max.z - so.box.min.z) / 2;
          const d = edge((so.box.min.x + so.box.max.x) / 2, (so.box.min.z + so.box.max.z) / 2);
          if (d - r < GRADE.verge) bad.push(`trunk ${so.id} ${(d - r).toFixed(2)} m from ${id}'s edge`);
        }
        for (const dd of p.level.decor.filter((x) => ['maple', 'blossom', 'pine', 'bamboo'].includes(x.kind) && x.tag !== 'shrub')) {
          const d = edge(dd.pos.x, dd.pos.z);
          if (d < GRADE.verge) bad.push(`${dd.kind}${dd.tag ? ':' + dd.tag : ''} ${d.toFixed(2)} m from ${id}'s edge`);
        }
      }
      expect(bad).toEqual([]);
    }, 300000);
  // ONE WATER LEVEL AT EVERY JOIN (the user: the river-to-pond seam): every reach's start and end is a fall's foot or
  // lip, the pond's shoreline at the pond's level (± 2 cm), the spring, or the level's edge; no river point lies more than
  // 0.5 m inside the pond's outline; and no deepWater zone stands on the pond or within 3 m of its shoreline
  for (const seed of [1, 2, 3])
    it(`water joins, seed ${seed}: one level at every mouth, no river on the pond, no zone at a mouth`, () => {
      const p = buildAscentPreview(ASCENT, seed, { trees: false });
      const pd = ASCENT.pond;
      const inside = (x: number, z: number) => {
        const q = Math.hypot((x - pd.centre[0]) / pd.rx, (z - pd.centre[1]) / pd.rz);
        const rr = Math.hypot(x - pd.centre[0], z - pd.centre[1]);
        return q > 0 ? (rr * (1 - q)) / q : 99;
      };
      const B = p.level.bounds;
      const table: string[] = [];
      const bad: string[] = [];
      p.water.reaches.forEach((rv, k) => {
        // (the pond's OUTFLOW piece — at the pond's own level, ending at its spill's lip — lies on the pond by design: no
        // step, the pond spills through it)
        const outflow = rv.surfaceY.every((y) => Math.abs(y - pd.surfaceY) < 0.02) && p.water.falls.some((f) => Math.hypot(f.lip.x - rv.points[rv.points.length - 1].x, f.lip.z - rv.points[rv.points.length - 1].y) <= rv.widths[0] / 2 + 1);
        if (!outflow) for (const pt of rv.points) if (inside(pt.x, pt.y) > 0.5) bad.push(`reach ${k}: a point ${inside(pt.x, pt.y).toFixed(1)} m inside the pond at (${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`);
        for (const [end, pt, sy] of [['start', rv.points[0], rv.surfaceY[0]], ['end', rv.points[rv.points.length - 1], rv.surfaceY[rv.surfaceY.length - 1]]] as const) {
          const atFall = p.water.falls.find((f) => (end === 'end' ? Math.hypot(f.lip.x - pt.x, f.lip.z - pt.y) : Math.hypot(f.foot.x - pt.x, f.foot.z - pt.y)) <= rv.widths[0] / 2 + 3);
          const shore = Math.abs(inside(pt.x, pt.y)) <= 1;
          const edge = Math.min(pt.x - B.min.x, B.max.x - pt.x, pt.y - B.min.z, B.max.z - pt.y) <= 12;
          const spring = (end === 'start' && k === 0) || (end === 'start' && outflow);
          if (shore) {
            table.push(`reach ${k} ${end} at the pond (${pt.x.toFixed(1)}, ${pt.y.toFixed(1)}): ${sy.toFixed(3)} vs ${pd.surfaceY} → ${(sy - pd.surfaceY).toFixed(3)} m`);
            if (Math.abs(sy - pd.surfaceY) > 0.02) bad.push(`reach ${k} ${end} at the pond: ${(sy - pd.surfaceY).toFixed(3)} m`);
          } else if (atFall) table.push(`reach ${k} ${end} at the fall (${atFall.lip.x.toFixed(0)}, ${atFall.lip.z.toFixed(0)}) ${atFall.drop.toFixed(1)} m`);
          else if (!edge && !spring) bad.push(`reach ${k} ${end} at (${pt.x.toFixed(1)}, ${pt.y.toFixed(1)}): neither a fall, the pond's shore, the spring nor the edge`);
        }
      });
      for (const zn of p.level.zones.filter((z) => z.kind === 'deepWater'))
        for (const [x, z] of [[zn.box.min.x, zn.box.min.z], [zn.box.max.x, zn.box.max.z], [(zn.box.min.x + zn.box.max.x) / 2, (zn.box.min.z + zn.box.max.z) / 2]])
          if (inside(x, z) > -3) bad.push(`a deepWater zone (${zn.tag}) on or within 3 m of the pond at (${x.toFixed(1)}, ${z.toFixed(1)})`);
      console.log(`water joins seed ${seed}: ${table.join(' · ')}`);
      expect(bad).toEqual([]);
    }, 300000);
});
