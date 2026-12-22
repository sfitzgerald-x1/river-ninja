// THE JOURNEY — leg 2's pilot (the lead's go, 17:38; the beats as the user ordered them, 18:13: the forest with its set
// piece → the village → the platforming → the boss). Built on the draft `ascentJourneyDraft()` (legs 3–4 moved north 216
// m and up 6 m); every rule the ascent's relief holds, plus leg 2's own: the road's length and crossings, the pond's
// waterfall from its hanging valley, the paddies, the washed-out gap and its pool, the court's line.
import { describe, expect, it, vi } from 'vitest';
import { PhysicsWorld } from '../core/physics';
import { Heightfield } from '../core/terrain';
import { MAX_WALK_SLOPE_DEG } from '../core/contract';
import {
  AIR_MARGIN,
  FORTRESS_GROUND,
  buildAscentPreview,
  bypassAnalysis,
  CONTAIN,
  containmentReport,
  fallView,
  gorgePlaySpace,
  hillView,
  TEMPLE_SUMMIT,
  TEMPLE_SUMMIT_ON,
  standableTop,
  inTempleSummit,
  inSummitStrip,
  journeyOf,
  legBudgetProblems,
  padErrors,
  pathGrades,
  reliefFeatures,
  sealBoxes,
  sealGaps,
  inGorgeRidge,
  courtSideReach,
  sheetHidden,
  A3_GATE,
  A3_EXIT_SEAL,
  sheerFaces,
  shelfEscapes,
  sightClearance,
  LEG3_SLOT,
  LEG4_JOURNEY,
  LEG4_LAKE,
  lakeDistance,
  templeGorgeFaces,
  lipReachPhaseMirror,
  slotPitFloor,
  SWITCHBACKS,
  terrainRibs,
} from './relief';
import { ascentJourneyDraft, LEG2_ROAD } from './relief.draft';
import { validateLevel } from './validate';
import { boundaryZoneProblems, lipProblems, shallowEdgeProblems, validateWater, waterEdgeProblems, waterRunProblems, withFalls } from './water';

vi.setConfig({ testTimeout: 600_000 });
const L = ascentJourneyDraft();
const J = journeyOf(L)!;

describe('the journey: leg 2', () => {
  it('the road: ≈ 400 m from the pond stairs to the court, crossing the river twice (the ford, the bridge to the court)', () => {
    const ids = ['pond-stairs', 'pond-crossing', ...LEG2_ROAD.map((p) => p.id)];
    let len = 0;
    for (const id of ids) {
      const p = L.paths.find((q) => q.id === id)!;
      for (let k = 0; k + 1 < p.points.length; k++) len += Math.hypot(p.points[k + 1][0] - p.points[k][0], p.points[k + 1][2] - p.points[k][2]);
    }
    console.log(`JOURNEY road from the pond stairs to the court: ${len.toFixed(0)} m`);
    expect(len).toBeGreaterThanOrEqual(380);
    const a2 = L.stops.find((s) => s.id === 'A2')!;
    expect(a2.y).toBe(30);
    expect(a2.pad!.z0).toBeGreaterThanOrEqual(210);
  });

  for (const seed of [1, 2, 3])
    it(`seed ${seed}: carved, contained, water a runner can use, the set pieces in place`, () => {
      const p = buildAscentPreview(L, seed);
      const lv = p.level;
      const hf = new Heightfield(lv.terrain);
      const W = new PhysicsWorld(lv);
      const feats = reliefFeatures(p.info);
      // the perf worker's per-leg budget (LEG_BUDGET)
      expect(legBudgetProblems(lv), 'the per-leg budget').toEqual([]);
      // (no test-only exemption — the lead's rule: a test may not exempt what the validator would report; the summit's
      // faces are declared where the validator reads them, `reliefFeatures` once `applyTempleSummit` has run)
      expect(sheerFaces(lv, feats.inFeature).map((f) => `(${f.x}, ${f.z}) ${f.h.toFixed(1)} m`), 'undeclared faces').toEqual([]);
      expect(terrainRibs(lv, feats.ribExempt).map((f) => `(${f.x}, ${f.z}) ${f.drop.toFixed(1)} m`), 'blades').toEqual([]);
      const isSlope = (d: { tag?: string }) => (d.tag ?? '').split(' ').includes('slope');
      // (the paddies' markers stand ON the water — World Art's convention: the structures coder's validator exempts them)
      expect(
        validateLevel({ ...lv, decor: lv.decor.filter((d) => !isSlope(d) && d.tag !== 'paddy') }).filter((m) => !/^trunk \d+: (half-width|climbable|top)|^… \d+ more tree problems/.test(m)),
      ).toEqual([]);
      for (const e of padErrors(lv, L, p.info)) expect(e.err, `${e.id} pad`).toBeLessThanOrEqual(0.2);
      for (const g of pathGrades(lv, L)) {
        expect(g.max, `${g.id} grade at ${g.at.map((v) => v.toFixed(1))}`).toBeLessThanOrEqual(g.stairs ? 35 : 20);
        expect(g.err, `${g.id} height`).toBeLessThanOrEqual(0.7);
      }
      // CONTAINMENT: the three lines (A2's now behind the court at y 30) and the opening's valley — no crossing, the
      // margin, the air and lip rules
      for (const b of bypassAnalysis(lv, L, p.info)) expect(b.bypass, `${b.from} → ${b.to}: ${b.trail}`).toBe(false);
      const seals = sealBoxes(L, p.info);
      expect(seals.map((q) => q.arena)).toEqual(['A1', 'A2', 'A3']);
      for (const b of bypassAnalysis(lv, L, p.info, { seals: seals.map((q) => q.box) })) expect(b.bypass, `sealed ${b.from} → ${b.to}: ${b.trail}`).toBe(false);
      // every shut seal closes its cut: no walk round its ends at body scale (the 2 m flood cannot see a sub-cell gap)
      expect(sealGaps(lv, L, p.info), 'a walk round a shut seal').toEqual([]);
      // A3's entrance gate swings clear: the ground under both leaves' 90° sweep (+ 0.2 m) stands at or under the floor
      {
        const a3 = L.stops.find((q) => q.id === 'A3')!;
        const hfG = new Heightfield(lv.terrain);
        const zH = a3.pad!.z0 + A3_GATE.hingeDz;
        let worst = -Infinity;
        for (const hx of [A3_GATE.x0, A3_GATE.x1])
          for (let r = 0; r <= A3_GATE.leaf + 0.2; r += 0.25)
            for (let a = 0; a <= Math.PI / 2 + 1e-9; a += Math.PI / 24) {
              const x = hx + (hx === A3_GATE.x0 ? 1 : -1) * r * Math.cos(a);
              const z = zH + r * Math.sin(a);
              worst = Math.max(worst, hfG.height(x, z) - a3.y);
            }
        expect(worst, 'the ground over A3\'s floor under its gate leaves').toBeLessThanOrEqual(0.005);
      }
      // THE RONIN's EXIT RIM (the lead, after the movement coder's proof at seal 3): the cheek west of the seal's west post,
      // 0.7 m off it (a body's radius + 0.35), stands ≥ the pocket in front of the seal + 6.5 (the kit) + 1.5 m, along the
      // seal's whole depth; and the seal stands where the rim assumes
      {
        const S = A3_EXIT_SEAL;
        const sb = sealBoxes(L, p.info, lv.terrain).find((q) => q.arena === 'A3')!;
        expect(Math.abs(sb.box.min.z - S.z0) < 1.5 && Math.abs(sb.box.max.z - S.z1) < 1.5 && sb.box.min.x <= S.x0 + 1 && sb.box.max.x >= S.x1 - 1, `seal 3 at x ${sb.box.min.x.toFixed(1)}…${sb.box.max.x.toFixed(1)} z ${sb.box.min.z.toFixed(1)}…${sb.box.max.z.toFixed(1)}`).toBe(true);
        const hfR = new Heightfield(lv.terrain);
        let low = Infinity;
        for (let z = S.z0; z <= S.z1 + 1e-6; z += 0.25) low = Math.min(low, hfR.height(S.x0 - 0.7, z));
        console.log(`JOURNEY seed ${seed} the Ronin's exit rim: ${low.toFixed(2)} (slack ${(low - S.pocketY - 6.5).toFixed(2)} m)`);
        expect(low - S.pocketY - 6.5, "the Ronin's exit rim's slack over the pocket").toBeGreaterThanOrEqual(1.5);
        // and the pocket's own west face in front of the seal (x 34 … 36, z 536 … 538: the movement coder's (35, 537.5) at
        // 60.05): every point there under the pocket + 8 is FACE, not floor — steeper than the walk limit, the cheek above it
        // at 66 – 67 — so no body rests on it and nothing tops out there (waived by name, with its slope)
        {
          let faceLow = Infinity;
          for (let x = 34; x <= 36 + 1e-6; x += 0.25)
            for (let z = 536; z <= 538 + 1e-6; z += 0.25) {
              const h = hfR.height(x, z);
              if (h <= S.pocketY + 0.5 || h >= S.pocketY + 8) continue;
              const sl = hfR.slopeDeg(x, z);
              faceLow = Math.min(faceLow, sl);
              expect(sl, `the pocket's west face at (${x}, ${z}) ${h.toFixed(2)}: a face, not a ledge`).toBeGreaterThan(MAX_WALK_SLOPE_DEG);
            }
          console.log(`JOURNEY seed ${seed} the pocket's west face (x 34 … 36, z 536 … 538) under the pocket + 8: WAIVED as face, its least slope ${faceLow.toFixed(1)}°`);
        }
      }
      for (const c of containmentReport(lv, L, p.info)) {
        console.log(`JOURNEY seed ${seed} ${c.arena}: margin ${c.margin.toFixed(2)} · air ${c.air ? c.air.hSlack : '—'} · lip ${c.lip ? c.lip.slack : '—'}`);
        expect(c.crossed, `${c.arena} crossed: ${c.trail}`).toBe(false);
        expect(c.margin, `${c.arena} line (${c.lineAt}) over ${c.lowKind} (${c.lowAt})`).toBeGreaterThanOrEqual(CONTAIN.rule);
        if (c.air) expect(c.air.hSlack, `${c.arena} air pair ${c.air.S} → ${c.air.T}`).toBeLessThanOrEqual(-AIR_MARGIN);
        if (c.lip) expect(c.lip.slack, `${c.arena} lip pair ${c.lip.S} → ${c.lip.T}`).toBeGreaterThan(0);
      }
      // LEG 3's SLOT GORGE (the lead's ruling 09:28): the faces straight, down to the pit's floor, tops ≥ the entry deck + 8;
      // the rim beside and round them ≥ the deck + 8.2; the pit dry, its floor never within the lip reach of the far deck;
      // the way back walkable to the entry deck; the slot's far end as a launch (4.5 m over the deck) reaches nothing
      // beyond A3's line (≥ 30 m) and no rim top (the movement coder's grab limit: the airtime's ground + 6.65 m)
      {
        const S = LEG3_SLOT;
        const faces = lv.solids.filter((q) => q.tag === 'runnable' && q.material === 'stone' && q.box.min.x > S.x - 4 && q.box.max.x < S.x + 4 && q.box.min.z >= S.deck.z0 - 0.1);
        expect(faces.length, 'the slot gorge\'s two faces').toBe(2);
        for (const f of faces) {
          expect(f.box.max.y).toBeGreaterThanOrEqual(S.deck.y + 8);
          expect(f.box.min.y).toBeLessThanOrEqual(S.pit.deepY);
          expect(f.box.max.z).toBeLessThanOrEqual(S.far.lip + 1.01);
        }
        // THE TEMPLE UNDER A MOUNTAIN (the lead b505901c, the smallest version): the summit behind the hall built, and
        // (1) NOT ONE CELL changed south of it — the hall's pad, the forecourt, the gorge, the far deck and its walk, the
        // garden, its road, the lake, the lantern row, the Temple shrine: every vertex with z ≤ 852, and the court's pad —
        // against the same build with the summit off (build both); (2) nobody reaches it (the `summit` line, with Phase);
        // (3) it reads over the hall's roof (87.2, x −19 … 19, z 835 … 861) from the village's middle terrace and the lake's
        // camera in the garden: ≤ 20 % of 7 rays to its front hidden by ground or roof; (4) no decor added
        {
          const T = TEMPLE_SUMMIT.summit;
          TEMPLE_SUMMIT_ON.on = false;
          let off;
          try {
            off = buildAscentPreview(L, seed).level;
          } finally {
            TEMPLE_SUMMIT_ON.on = true;
          }
          const t = lv.terrain;
          let changed = 0;
          let at = '';
          for (let r = 0; r < t.rows; r++)
            for (let c = 0; c < t.cols; c++) {
              const x = t.originX + c * t.cellSize;
              const z = t.originZ + r * t.cellSize;
              const P4 = LEG4_JOURNEY.a4.pad;
              const pad = x >= P4.x0 && x <= P4.x1 && z >= P4.z0 && z <= P4.z1;
              if ((z <= 852 || pad) && Math.abs(t.heights[r * t.cols + c] - off.terrain.heights[r * t.cols + c]) > 1e-9) {
                changed++;
                if (!at) at = `(${x}, ${z}) ${off.terrain.heights[r * t.cols + c].toFixed(2)} → ${t.heights[r * t.cols + c].toFixed(2)}`;
              }
            }
          console.log(`JOURNEY seed ${seed} the summit: ${changed} cells changed south of it (first ${at || '—'}); decor ${off.decor.length} → ${lv.decor.length}`);
          expect(changed, `cells changed south of the summit, first at ${at}`).toBe(0);
          expect(lv.decor.length, 'no decor added').toBeLessThanOrEqual(off.decor.length);
          // (the shoulders: every summit vertex under the crest is FACE — steeper than the walk limit; every walkable one (the
          // crest) stands ≥ Phase's lip(d) + 1.5 m over every standing place within 30 m: ground off the summit at or under
          // the walk limit, and every standable solid top)
          {
            let leastSlope = Infinity;
            let atS = '';
            const stand: [number, number, number][] = [];
            // (the valley head's new rock — variant B — is no standing place: `valleyHead.test` proves no reached vertex on it)
            const vhEdited = new Set(p.info.valleyHead?.edited ?? []);
            for (let r = 0; r < t.rows; r++)
              for (let c = 0; c < t.cols; c++) {
                const x = t.originX + c * t.cellSize;
                const z = t.originZ + r * t.cellSize;
                if (x < T.x0 - 32 || x > T.x1 + 32 || z < 852 - 32) continue;
                const h = t.heights[r * t.cols + c];
                if (inTempleSummit(x, z)) {
                  if (h < T.crest - 0.5) {
                    const sl = hf.slopeDeg(x, z);
                    if (sl < leastSlope) [leastSlope, atS] = [sl, `(${x}, ${z}) ${h.toFixed(1)}`];
                  }
                } else if (hf.slopeDeg(x, z) <= MAX_WALK_SLOPE_DEG && !vhEdited.has(r * t.cols + c)) stand.push([x, h, z]);
              }
            for (const so of lv.solids) if (standableTop(so.box) && so.box.max.x > T.x0 - 32 && so.box.min.x < T.x1 + 32 && so.box.max.z > 852 - 32) stand.push([(so.box.min.x + so.box.max.x) / 2, so.box.max.y, (so.box.min.z + so.box.max.z) / 2]);
            let leastSlack = Infinity;
            let atK = '';
            for (let r = 0; r < t.rows; r++)
              for (let c = 0; c < t.cols; c++) {
                const x = t.originX + c * t.cellSize;
                const z = t.originZ + r * t.cellSize;
                if (!inTempleSummit(x, z) || hf.slopeDeg(x, z) > MAX_WALK_SLOPE_DEG) continue;
                const h = t.heights[r * t.cols + c];
                for (const [sx, sy, sz] of stand) {
                  const d = Math.hypot(sx - x, sz - z);
                  if (d > 30) continue;
                  const k = h - sy - (lipReachPhaseMirror(d) + 1.5);
                  if (k < leastSlack) [leastSlack, atK] = [k, `(${x}, ${h.toFixed(1)}, ${z}) over (${sx.toFixed(1)}, ${sy.toFixed(1)}, ${sz.toFixed(1)}) at ${d.toFixed(1)} m`];
                }
              }
            console.log(`JOURNEY seed ${seed} the summit's shoulders: least slope under the crest ${leastSlope.toFixed(1)}° at ${atS}; least lip slack of its walkable ground ${leastSlack.toFixed(2)} m at ${atK}`);
            expect(leastSlope, `a walkable summit slope at ${atS}`).toBeGreaterThan(MAX_WALK_SLOPE_DEG);
            expect(leastSlack, `the summit's walkable ground within reach at ${atK}`).toBeGreaterThanOrEqual(0);
          }
          const sm = containmentReport(lv, L, p.info).find((c) => c.arena === 'summit')!;
          expect(sm, 'the summit line').toBeTruthy();
          expect(sm.crossed, `the summit reached: ${sm.trail}`).toBe(false);
          for (const [nm, eye] of [["the village's middle terrace", [hillView(L)!.eye.x, hillView(L)!.eye.y, hillView(L)!.eye.z]], ["the lake's camera", [5, 70.4, 735]]] as [string, number[]][]) {
            let hid = 0;
            for (let k = 0; k < 7; k++) {
              const tx = -30 + (60 * (k + 0.5)) / 7;
              const ty = T.crest - 1;
              const tz = 866;
              const d = Math.hypot(tx - eye[0], tz - eye[2]);
              for (let s2 = 1; s2 < d - 1.5; s2 += 0.5) {
                const u = s2 / d;
                const x = eye[0] + (tx - eye[0]) * u;
                const z = eye[2] + (tz - eye[2]) * u;
                const y = eye[1] + (ty - eye[1]) * u;
                if (z >= 864) break; // (at the summit's front face: what stands there is the summit itself)
                if (hf.height(x, z) > y || (Math.abs(x) <= 19 && z >= 835 && z <= 861 && y <= 87.2)) {
                  hid++;
                  break;
                }
              }
            }
            console.log(`JOURNEY seed ${seed} the summit from ${nm}: ${hid} / 7 hidden`);
            expect(hid / 7, `the summit hidden from ${nm}`).toBeLessThanOrEqual(0.2);
          }
        }
        // LEG 4's FROZEN LAKE (the journey structures coder's `LEG4.lake`, the lead's ruling): the ice flat at the garden −
        // 0.3 (± 0.05) from 1 m inside its outline (outside the island + 1.5 m), dry ground (no water); the shore walked
        // without a step (no 0.5 m stretch across the outline ± 3 m steeper than 35°); the island's square top flat at the
        // ice + 1.3 (± 0.15), every side walked up at ≤ 30° in every 0.5 m across its 4 m bank; paint 5 on the ice only
        {
          const K = LEG4_LAKE;
          const iceY = LEG4_JOURNEY.garden.y - K.under;
          const I = K.island;
          const xs = K.outline.map((q) => q[0]);
          const zs = K.outline.map((q) => q[1]);
          let iceWorst = 0;
          let shoreWorst = 0;
          for (let x = Math.min(...xs) - 3; x <= Math.max(...xs) + 3; x += 0.5)
            for (let z = Math.min(...zs) - 3; z <= Math.max(...zs) + 3; z += 0.5) {
              const sd = lakeDistance(x, z);
              // (the island's square and its bank all round)
              const nearIsland = x > I.x0 - I.bank - 1e-6 && x < I.x1 + I.bank + 1e-6 && z > I.z0 - I.bank - 1e-6 && z < I.z1 + I.bank + 1e-6;
              if (sd >= 1 && !nearIsland) {
                iceWorst = Math.max(iceWorst, Math.abs(hf.height(x, z) - iceY));
                expect(W.waterAt(x, z), `the ice is ground at (${x}, ${z})`).toBeNull();
              }
              if (Math.abs(sd) <= 3 && !nearIsland)
                for (const [dx, dz] of [[0.5, 0], [0, 0.5]]) shoreWorst = Math.max(shoreWorst, (Math.atan(Math.abs(hf.height(x + dx, z + dz) - hf.height(x, z)) / 0.5) * 180) / Math.PI);
            }
          let topWorst = 0;
          for (let x = I.x0; x <= I.x1 + 1e-9; x += 0.5) for (let z = I.z0; z <= I.z1 + 1e-9; z += 0.5) topWorst = Math.max(topWorst, Math.abs(hf.height(x, z) - (iceY + I.top)));
          // (every side: lines across its bank, from 1 m out on the ice to its edge, every 0.5 m along it)
          let southWorst = 0;
          const across = (x0: number, z0: number, dx: number, dz: number) => {
            for (let s = 0; s < I.bank + 1; s += 0.5) southWorst = Math.max(southWorst, (Math.atan(Math.abs(hf.height(x0 + dx * (s + 0.5), z0 + dz * (s + 0.5)) - hf.height(x0 + dx * s, z0 + dz * s)) / 0.5) * 180) / Math.PI);
          };
          for (let x = I.x0; x <= I.x1 + 1e-9; x += 0.5) {
            across(x, I.z0 - I.bank - 1, 0, 1);
            across(x, I.z1 + I.bank + 1, 0, -1);
          }
          for (let z = I.z0; z <= I.z1 + 1e-9; z += 0.5) {
            across(I.x0 - I.bank - 1, z, 1, 0);
            across(I.x1 + I.bank + 1, z, -1, 0);
          }
          const t = lv.terrain;
          let paintBad = 0;
          let paintIce = 0;
          for (let r = 0; r < t.rows; r++)
            for (let c = 0; c < t.cols; c++) {
              const x = t.originX + c * t.cellSize;
              const z = t.originZ + r * t.cellSize;
              const i = r * t.cols + c;
              // (the island's footprint + 1 m carries no ice paint: the journey coder's rule)
              const onIsland = Math.max(I.x0 - x, x - I.x1, I.z0 - z, z - I.z1, 0) <= I.bank + 1 + 1e-6;
              const ice = lakeDistance(x, z) >= 1 && !onIsland && Math.abs(t.heights[i] - iceY) < 0.01;
              if (t.paint![i] === K.paint) {
                paintIce++;
                if (!ice) paintBad++;
              }
            }
          console.log(`JOURNEY seed ${seed} the frozen lake: ice ± ${iceWorst.toFixed(3)} m, shore ≤ ${shoreWorst.toFixed(1)}°, island top ± ${topWorst.toFixed(3)} m, its sides ≤ ${southWorst.toFixed(1)}°, ${paintIce} ice vertices painted`);
          expect(iceWorst, 'the ice flat').toBeLessThanOrEqual(0.05);
          expect(shoreWorst, 'the shore walked').toBeLessThanOrEqual(35);
          expect(topWorst, "the island's top flat").toBeLessThanOrEqual(0.15);
          expect(southWorst, "the island's sides walked").toBeLessThanOrEqual(30);
          expect(paintBad, 'paint 5 off the ice').toBe(0);
          expect(paintIce).toBeGreaterThan(150);
        }
        // LEG 4 (PLAN-leg4.md): the fight grounds level (≤ 10°) and dry; the temple hill's tops flat at Y; every other
        // vertex within 38.7 m of them (Phase's level air reach onto a solid × 1.05 + 2 m) under 70.5 — the gorge's own
        // ground excepted (its line, `slot4`, judges it)
        {
          const J = LEG4_JOURNEY;
          const G = J.gorge;
          for (const [nm, r] of [['the bamboo clearing', J.clearing], ['the far bend clearing', J.clearing2], ["the village's middle terrace", { x0: 17, x1: 29, z0: 653, z1: 665 }], ['the landing', J.landing]] as const) {
            for (let x = r.x0 + 0.5; x <= r.x1 - 0.5; x += 1)
              for (let z = r.z0 + 0.5; z <= r.z1 - 0.5; z += 1) {
                expect(hf.slopeDeg(x, z), `${nm} level at (${x}, ${z})`).toBeLessThanOrEqual(10);
                expect(W.waterAt(x, z), `${nm} dry at (${x}, ${z})`).toBeNull();
              }
          }
          // the watchtower's deck out of every mantle from the ground within its reach (roofs: the journey coder's, ≤ roofMax)
          {
            const T = J.village.tower;
            let worst = Infinity;
            let at = '';
            for (let x = T.x0 - T.reach; x <= T.x1 + T.reach; x += 1)
              for (let z = T.z0 - T.reach; z <= T.z1 + T.reach; z += 1) {
                if (x >= T.x0 && x <= T.x1 && z >= T.z0 && z <= T.z1) continue;
                const d = Math.hypot(Math.max(T.x0 - x, 0, x - T.x1), Math.max(T.z0 - z, 0, z - T.z1));
                if (d > T.reach) continue;
                const slack = T.top - hf.height(x, z) - (lipReachPhaseMirror(d) + 0.8);
                if (slack < worst) [worst, at] = [slack, `(${x}, ${z}) ${hf.height(x, z).toFixed(2)} at ${d.toFixed(1)} m`];
              }
            console.log(`JOURNEY seed ${seed} watchtower: lip slack ${worst.toFixed(2)} m at ${at}`);
            expect(worst, `the watchtower's top within Phase's lip of ground at ${at}`).toBeGreaterThan(0);
            expect(hf.height((T.x0 + T.x1) / 2, (T.z0 + T.z1) / 2), 'the watchtower on the lower terrace').toBeCloseTo(J.village.east.y, 1);
          }
          for (const r of [J.village.shrine]) for (let x = r.x0 + 0.5; x <= r.x1 - 0.5; x += 1) for (let z = r.z0 + 0.5; z <= r.z1 - 0.5; z += 1) expect(hf.height(x, z), 'the village shrine level').toBeCloseTo(r.y, 1);
          // the first view of the temple hill from the village's middle terrace: the court's edge and the temple on it in
          // sight (rays to a 7 × 3 grid against terrain and solids; nothing taller than undergrowth planted in the wedge)
          {
            const hv = hillView(L)!;
            let hidden = 0;
            let rays = 0;
            for (let k = 0; k < 7; k++)
              for (const y of [J.Y + 0.3, J.Y + 4, J.Y + 8]) {
                // (the court's edge and the temple standing on it: under the edge the forecourt and the garden, 10 m
                // under the court and 3 m over the eye, hide the face itself — as a hill's foot does)
                const x = hv.a[0] + ((hv.b[0] - hv.a[0]) * (k + 0.5)) / 7;
                rays++;
                if (!W.lineOfSight({ x: hv.eye.x, y: hv.eye.y, z: hv.eye.z }, { x, y, z: J.a4.pad.z0 + 0.5 })) hidden++;
              }
            expect(hidden / rays, 'the hill hidden from the village').toBeLessThanOrEqual(0.2);
            // and the 6.9 m river fall at z 704 beside the village (the approved plan), from the same eye: ≤ 25 % of the
            // sheet hidden (the lead 515cb539: 20 % is a knife edge — 5 / 25 on seeds 1–2, 6 / 25 on seed 3)
            // leg 3's 9 m fall at z 402 is the waystation's setting (the lead af554602; it faces downstream — the hairpins
            // see only its back): in view from the road's first sight of it on arrival, just south of the shelf, and from
            // the waystation's east edge — ≤ 20 % of the sheet hidden from each
            {
              const f402 = (lv.falls ?? []).find((q) => Math.abs(q.lip.z - 402) < 3)!;
              const hfW = new Heightfield(lv.terrain);
              for (const [name, x, z] of [['the road south of the waystation (first sight)', 52, 368], ["the waystation's east edge", 62, 386]] as [string, number, number][]) {
                const sh = sheetHidden(lv, [x, hfW.height(x, z) + 1.7, z], f402);
                console.log(`JOURNEY seed ${seed} the fall at z 402 from ${name}: ${sh.hidden} / ${sh.total} hidden`);
                expect(sh.hidden / sh.total, `the z 402 fall hidden from ${name}`).toBeLessThanOrEqual(0.2);
              }
            }
            {
              const f704 = (lv.falls ?? []).find((q) => Math.abs(q.lip.z - 704) < 3)!;
              const sh = sheetHidden(lv, [hv.eye.x, hv.eye.y, hv.eye.z], f704);
              console.log(`JOURNEY seed ${seed} the fall at z 704 from the village: ${sh.hidden} / ${sh.total} hidden`);
              expect(sh.hidden / sh.total, 'the z 704 fall hidden from the village').toBeLessThanOrEqual(0.25);
            }
            const tall = lv.decor.filter((d) => hv.inCone(d.pos.x, d.pos.z) && !['grass', 'reeds'].includes(d.kind) && !(d.kind === 'rock' && d.scale < 0.6) && !/shrub|fern/.test(d.tag ?? ''));
            expect(tall.length, 'tall decor in the hill view').toBe(0);
          }
          // THE GORGE (step 4): the Phase margin of its before side against the court and annex at the same height; the
          // faces end at the far deck; the pit dry and level; the far deck out of every mantle from the pit and the bay
          {
            const dRect = (r: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
            const need = 34.99 * 1.05 + 2; // Phase's level air reach onto a solid × AIR_SAFETY + AIR_MARGIN
            const before: [number, number][] = [];
            for (let x = G.entry.x0; x <= G.entry.x1; x += 0.5) for (let z = G.stair.z1 - 4; z <= G.entry.z1; z += 0.5) before.push([x, z]);
            for (const f of templeGorgeFaces()) before.push([f.box.min.x, f.box.min.z], [f.box.max.x, f.box.min.z]);
            let m = Infinity;
            for (const [x, z] of before) for (const t of [J.a4.pad, ...J.a4.annex]) m = Math.min(m, dRect(t, x, z));
            console.log(`JOURNEY seed ${seed} slot4 Phase margin: ${(m - need).toFixed(2)} m (${m.toFixed(2)} m against ${need.toFixed(2)})`);
            expect(m - need, "the gorge's before side within Phase reach of the court").toBeGreaterThanOrEqual(1);
            const faces = lv.solids.filter((so) => so.tag === 'runnable' && so.box.min.x >= G.faces.west.x0 - 0.01 && so.box.max.x <= G.faces.east.x1 + 0.01 && so.box.min.z >= G.stair.z0);
            expect(faces.length, 'the two gorge faces').toBe(2);
            for (const f of faces) {
              expect(f.box.max.z, 'a face ends at the far deck').toBeLessThanOrEqual(G.far.z0 + 0.01);
              expect(f.box.min.y).toBeLessThanOrEqual(G.pit.y);
              expect(f.box.max.y).toBeGreaterThanOrEqual(G.entry.y + 8);
            }
            for (let z = G.pit.z0 + 2; z <= G.pit.z1 - 2; z += 2) {
              expect(hf.height(G.x, z), `the pit at z ${z}`).toBeCloseTo(G.pit.y, 1);
              expect(W.waterAt(G.x, z), `the pit dry at z ${z}`).toBeNull();
            }
            expect(G.far.y - G.pit.y).toBeGreaterThan(6.69 + 0.8);
            expect(hf.height(G.x, G.far.z0 + 1), 'the far deck').toBeCloseTo(G.far.y, 1);
            // nothing standable beside the faces' tops: all ground within 14 m of them 7.5 m or more under the tops —
            // except the ridges (the lead 5099ba4c: court-side ground at and over the tops, judged by `courtSideReach`)
            // and the grid cells their sheer flanks share with the ground beside them
            let hi = -Infinity;
            const nearRidge = (x: number, z: number) => [-2, 0, 2].some((dx) => [-2, 0, 2].some((dz) => inGorgeRidge(x + dx, z + dz)));
            // (and the valley head's new rock — variant B's east ward head from z 800, court-side like the ridges and proven
            // unreached by `valleyHead.test` — with the cells its face shares)
            const vhE = new Set(p.info.valleyHead?.edited ?? []);
            const T0 = lv.terrain;
            const onVH = (x: number, z: number) => {
              const c = Math.floor((x - T0.originX) / T0.cellSize);
              const r = Math.floor((z - T0.originZ) / T0.cellSize);
              return [[0, 0], [1, 0], [0, 1], [1, 1]].some(([dc, dr]) => vhE.has((r + dr) * T0.cols + c + dc));
            };
            // (and the fortress's east-ward rock — a knife ridge with no resting place anywhere on it, `fortressGround.test` —
            // with the cells its faces share)
            const FR = FORTRESS_GROUND.rock;
            const onFR = (x: number, z: number) => !!p.info.fortressGround && x >= FR.x0 - 2 && x <= FR.x1 + 2 && z >= FR.z0 - 2 && z <= FR.z1 + 2;
            for (let x = G.faces.west.x0 - 14; x <= G.faces.east.x1 + 14; x += 1)
              for (let z = G.faces.west.z0 - 14; z <= G.far.z0; z += 1) if (!nearRidge(x, z) && !onVH(x, z) && !onFR(x, z) && !(x > G.faces.west.x0 && x < G.faces.east.x1)) hi = Math.max(hi, hf.height(x, z));
            expect(G.top - hi, 'ground beside the gorge faces').toBeGreaterThan(7.49);
          }
          const tops = [J.a4.pad, ...J.a4.annex, G.far, G.farExt];
          for (const t of tops) for (let x = t.x0 + 1; x <= t.x1 - 1; x += 2) for (let z = t.z0 + 1; z <= t.z1 - 1; z += 2) expect(hf.height(x, z), `the hill's top at (${x}, ${z})`).toBeCloseTo(J.Y, 1);
          const gz = [G.stair, G.entry, G.pit, G.bay, { x0: G.ramp.x0, x1: G.ramp.x1, z0: G.ramp.zFoot, z1: G.ramp.zTop }, G.faces.west, G.faces.east];
          const inR = (r: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number, m = 0) => x >= r.x0 - m && x <= r.x1 + m && z >= r.z0 - m && z <= r.z1 + m;
          const dist = (r: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
          const joined = { x0: J.a4.pad.x1, x1: G.farExt.x1, z0: G.far.z0, z1: G.farExt.z1 };
          let worst = -Infinity;
          const vhE2 = new Set(p.info.valleyHead?.edited ?? []);
          const T2 = lv.terrain;
          const onVH2 = (x: number, z: number) => [-2.1, 0, 2.1].some((dx) => [-2.1, 0, 2.1].some((dz) => vhE2.has(Math.round((z + dz - T2.originZ) / T2.cellSize) * T2.cols + Math.round((x + dx - T2.originX) / T2.cellSize))));
          for (let x = -64; x <= 100; x += 2)
            for (let z = G.stair.z0 - 40; z <= J.boundsZ1 - 2; z += 2) {
              if ([...tops, joined].some((t) => inR(t, x, z, 2.1)) || gz.some((g) => inR(g, x, z, 2.1)) || [0, 2.1, -2.1].some((dx) => [0, 2.1, -2.1].some((dz) => inGorgeRidge(x + dx, z + dz)))) continue;
              if (Math.min(...tops.map((t) => dist(t, x, z))) > 38.7) continue;
              // (the summit behind the hall and its strips, and the vertex row beside them, are court-side: the `summit`
              // line judges them)
              if ([0, 2.1, -2.1].some((dx) => [0, 2.1, -2.1].some((dz) => inTempleSummit(x + dx, z + dz) || inSummitStrip(x + dx, z + dz)))) continue;
              // (and the valley head's new rock, variant B: court-side, judged by the same `summit` line)
              if (onVH2(x, z)) continue;
              worst = Math.max(worst, hf.height(x, z));
            }
          expect(worst, 'the ground round the temple hill').toBeLessThan(70.5);
          // the gorge's ridges and the hill's tops are court-side ground nobody reaches (the lead 5099ba4c): ≥ Phase's
          // lip(d) + 0.8 over every standing place before the gorge within 38.7 m, every solid top counted
          // THE GORGE's PLAY SPACE UNTOUCHED BY THE RIDGE (the lead, after the journey coder's blocker on f5a464a1): every
          // vertex in the slot (face to face), on the decks, in the pit, the bay and the ramp is d56e786d's, to the
          // millimetre — 237 cells, FNV-1a 0x2756c361 on every seed; and across both run lines, finely sampled, the
          // entry deck stands at its 78 and the pit at its 70
          {
            const t = lv.terrain;
            const rects = [{ x0: G.faces.west.x0, x1: G.faces.east.x1, z0: G.entry.z0, z1: G.pit.z1 }, G.entry, G.pit, G.bay, { x0: G.ramp.x0, x1: G.ramp.x1, z0: G.ramp.zFoot, z1: G.ramp.zTop }, G.far];
            let h = 0x811c9dc5 >>> 0;
            let n = 0;
            for (let j = 0; j < t.rows; j++)
              for (let i = 0; i < t.cols; i++) {
                const x = t.originX + i * t.cellSize;
                const z = t.originZ + j * t.cellSize;
                if (!rects.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1)) continue;
                const v = Math.round(t.heights[j * t.cols + i] * 1000);
                for (let b = 0; b < 4; b++) {
                  h ^= (v >>> (8 * b)) & 0xff;
                  h = Math.imul(h, 0x01000193) >>> 0;
                }
                n++;
              }
            expect(`${n} 0x${h.toString(16)}`, "the gorge's play space against d56e786d").toBe('237 0x2756c361');
            for (let x = G.faces.west.x1 + 0.05; x <= G.faces.east.x0 - 0.05; x += 0.1) {
              for (let z = G.entry.z0 + 0.25; z <= G.entry.z1 - 1; z += 0.5) expect(hf.height(x, z), `the entry deck at (${x.toFixed(2)}, ${z})`).toBeLessThanOrEqual(G.entry.y + 0.05);
              for (let z = G.pit.z0 + 2; z <= G.pit.z1 - 2; z += 0.5) expect(hf.height(x, z), `the pit at (${x.toFixed(2)}, ${z})`).toBeLessThanOrEqual(G.pit.y + 0.3);
            }
          }
          const csr = courtSideReach(lv, L);
          console.log(`JOURNEY seed ${seed} court-side reach: ${csr.length ? csr.slice(0, 14).map((q) => `(${q.court}) ← ${q.from} ${q.d} m slack ${q.slack}`).join(' ; ') : 'clean'}`);
          expect(csr, 'court-side ground within reach').toEqual([]);
        }
        // THE GORGES' PLAY SPACE BARE (both legs): no decor and no landform rock on the decks, in the pits, bays, on the
        // ramps or within 1.5 m of a face — a faller and a wall-runner see bare stone and floor (a faller stalled on one)
        {
          const ps = gorgePlaySpace(L);
          expect(ps.some((r) => r.name.startsWith("leg 4's"))).toBe(true);
          const keepTags = ['stepping-stone', 'seal', 'runnable', 'grab', 'bridge'];
          for (const r of ps) {
            const d = lv.decor.find((d0) => d0.pos.x >= r.x0 && d0.pos.x <= r.x1 && d0.pos.z >= r.z0 && d0.pos.z <= r.z1);
            expect(d ? `${d.kind} ${d.id} at (${d.pos.x.toFixed(1)}, ${d.pos.z.toFixed(1)})` : '', `decor in ${r.name}`).toBe('');
            const so = lv.solids.find((s0) => s0.material === 'rock' && !keepTags.includes(s0.tag ?? '') && s0.box.max.x > r.x0 && s0.box.min.x < r.x1 && s0.box.max.z > r.z0 && s0.box.min.z < r.z1);
            expect(so ? `rock ${so.id}` : '', `landform rock in ${r.name}`).toBe('');
          }
        }
        const grab = S.deck.y + 6.65 + 0.8;
        for (let z = S.deck.lip + 2; z <= S.far.lip; z += 2) {
          const pz = slotPitFloor(z);
          expect(hf.height(S.x, z), `the pit's floor at z ${z}`).toBeCloseTo(pz, 1);
          expect(W.waterAt(S.x, z), `the pit dry at z ${z}`).toBeNull();
          // (the west side from the west face on: before it the floor opens into the way back's bay)
          for (const sx of [...(z >= S.faces.west.z0 + 2 ? [S.x - S.width / 2 - S.faces.thick - 1] : []), S.x + S.width / 2 + S.faces.thick + 1]) expect(hf.height(sx, z), `the rim beside the slot at (${sx}, ${z})`).toBeGreaterThanOrEqual(grab);
          // (the far deck's lip, out of reach from the floor: the motor's lip table, launch → distance)
          const d = S.far.lip - z;
          const lipTab = [[0, 6.39], [2, 6.7], [5, 6.7], [10, 5.89], [15, 5.81], [20, 3.93], [25, -0.65]];
          let reach = -1;
          for (let k = 0; k + 1 < lipTab.length; k++) if (d >= lipTab[k][0] && d <= lipTab[k + 1][0]) reach = Math.max(lipTab[k][1], lipTab[k + 1][1]);
          if (d > 25) reach = -1;
          expect(S.far.y - pz, `the far deck's lip from the pit floor at z ${z} (${d} m)`).toBeGreaterThan(reach);
        }
        // the way back: a walkable vertex flood from the deep pit reaches the entry deck and never the far deck
        const t = lv.terrain;
        const C = t.cols;
        const cs = t.cellSize;
        const lim = Math.tan((50 * Math.PI) / 180) * cs;
        const vi = (x: number, z: number) => Math.round((z - t.originZ) / cs) * C + Math.round((x - t.originX) / cs);
        const seen = new Uint8Array(t.heights.length);
        const q0 = [vi(S.x, S.far.lip - 2)];
        seen[q0[0]] = 1;
        while (q0.length) {
          const i = q0.pop()!;
          const c = i % C;
          for (const j of [i - 1, i + 1, i - C, i + C]) {
            if (j < 0 || j >= seen.length || seen[j] || Math.abs((j % C) - c) > 1) continue;
            if (t.heights[j] - t.heights[i] > lim) continue;
            const z = t.originZ + Math.floor(j / C) * cs;
            if (z < 400 || z > 500) continue;
            seen[j] = 1;
            q0.push(j);
          }
        }
        expect(seen[vi(S.x, S.deck.z0 + 2)], 'the pit\'s way back to the entry deck').toBe(1);
        expect(seen[vi(S.x, S.far.lip + 4)], 'the pit walks up to the far deck').toBe(0);
        // the far end as a launch: nothing beyond A3's line within 30 m
        const a3 = L.stops.find((s0) => s0.boss && s0.pad && s0.id === 'A3')!;
        const ga3 = p.info.shelfIndex((a3.pad!.x0 + a3.pad!.x1) / 2, (a3.pad!.z0 + a3.pad!.z1) / 2);
        let nearBeyond = Infinity;
        for (let x = S.x - 40; x <= S.x + 40; x += 2) for (let z = S.far.lip - 40; z <= S.far.lip + 40; z += 2) if (p.info.shelfIndex(x, z) > ga3) nearBeyond = Math.min(nearBeyond, Math.hypot(x - S.x, z - S.far.lip));
        expect(nearBeyond, "the slot's far end to anything beyond A3's line").toBeGreaterThan(30);
        expect(containmentReport(lv, L, p.info).map((c) => c.arena)).toContain('slot');
        // the lesson slot's dip (the journey coder's): its floor three rows wide at 49, its walk-out to the bench, the rim
        // held back over it and still ≥ its faces' 54.9 tops + 8
        const Ls = S.lesson;
        for (let x = Ls.x0; x <= Ls.x1; x += 2) for (let z = Ls.z0; z <= Ls.z1; z += 2) expect(hf.height(x, z), `the lesson dip at (${x}, ${z})`).toBeCloseTo(Ls.floor, 1);
        expect(hf.height(Ls.ramp.x1, (Ls.z0 + Ls.z1) / 2), 'the lesson dip\'s walk-out').toBeCloseTo(Ls.bench.y, 1);
        expect(hf.slopeDeg((Ls.ramp.x0 + Ls.ramp.x1) / 2, (Ls.z0 + Ls.z1) / 2), 'the walk-out\'s slope').toBeLessThanOrEqual(35);
        for (let x = Ls.bench.x0 + 1; x < Ls.bench.x1; x += 2) expect(hf.height(x, Ls.rimZ0 + 0.5), `the rim behind the lesson at x ${x}`).toBeGreaterThanOrEqual(54.9 + 8);
      }
      // THE FORD: wherever its road line is wet, the paved bed lies ≤ 0.3 m under the surface (declared 0.25)
      {
        const fp = L.paths.find((q) => q.id === 'ford')!.points;
        let worst = 0;
        for (let k = 0; k + 1 < fp.length; k++)
          for (let u = 0; u <= 1; u += 0.05) {
            const x = fp[k][0] + (fp[k + 1][0] - fp[k][0]) * u;
            const z = fp[k][2] + (fp[k + 1][2] - fp[k][2]) * u;
            const w = W.waterAt(x, z);
            if (w !== null) worst = Math.max(worst, w.surfaceY - hf.height(x, z));
          }
        expect(worst, 'the ford\'s depth on its road line').toBeLessThanOrEqual(0.3);
      }
      // LEG 3's SWITCHBACKS: no walker gets from one stretch to the next shorter than by its hairpin (a vertex flood on the
      // final ground, steps ≤ tan 50° × 2 m, from the middle stretch with both hairpins closed: the lower and the upper
      // stretch are ≥ 60 m of walking away — the road by either hairpin is ≈ 61–65 m — or out of reach)
      {
        const t = lv.terrain;
        const C = t.cols;
        const cs = t.cellSize;
        const lim = Math.tan((50 * Math.PI) / 180) * cs;
        const vi = (x: number, z: number) => Math.round((z - t.originZ) / cs) * C + Math.round((x - t.originX) / cs);
        const S = SWITCHBACKS.stretches.map((id) => L.paths.find((q) => q.id === id)!);
        const zAt = (k: number, x: number) => {
          const pts = S[k].points;
          let best = pts[0][2];
          let bd = Infinity;
          for (const q of pts) if (Math.abs(q[0] - x) < bd) (bd = Math.abs(q[0] - x)), (best = q[2]);
          return best;
        };
        const closed = (x: number, z: number) =>
          (x < SWITCHBACKS.westHairpinX && z > zAt(0, x) + 1 && z < zAt(1, x) - 1) || (x > SWITCHBACKS.eastHairpinX && z > zAt(1, x) + 1 && z < zAt(2, x) - 1);
        const seen = new Uint8Array(t.heights.length);
        const dist = new Float32Array(t.heights.length).fill(Infinity);
        const start = vi(36, 414);
        const q = [start];
        seen[start] = 1;
        dist[start] = 0;
        while (q.length) {
          const i = q.shift()!;
          const c = i % C;
          for (const j of [i - 1, i + 1, i - C, i + C]) {
            if (j < 0 || j >= seen.length || seen[j] || Math.abs((j % C) - c) > 1) continue;
            const x = t.originX + (j % C) * cs;
            const z = t.originZ + Math.floor(j / C) * cs;
            if (z < 380 || z > 460 || closed(x, z)) continue;
            if (Math.abs(t.heights[j] - t.heights[i]) > lim) continue;
            seen[j] = 1;
            dist[j] = dist[i] + cs;
            q.push(j);
          }
        }
        expect(dist[vi(36, 401)], 'the middle switchback walks down to the first shorter than by its hairpin').toBeGreaterThanOrEqual(60);
        expect(dist[vi(36, 427)], 'the middle switchback walks up to the third shorter than by its hairpin').toBeGreaterThanOrEqual(60);
        // the bands' climb offered: a runnable slab on each band, its face ≥ 2.5 m over its foot (a ground entry's face)
        const slabs = lv.solids.filter((q) => q.tag === 'runnable' && q.box.min.x >= 20 && q.box.max.x <= 50 && q.box.min.z >= 400 && q.box.max.z <= 425);
        expect(slabs.length, 'the switchbacks\' runnable slabs').toBe(2);
        for (const q of slabs) expect(q.box.max.y - hf.height((q.box.min.x + q.box.max.x) / 2, q.box.min.z - 0.1)).toBeGreaterThanOrEqual(2.5);
      }
      const a2 = L.stops.find((s) => s.id === 'A2')!;
      const a2c = containmentReport(lv, L, p.info).find((c) => c.arena === 'A2')!;
      expect(a2c.lineAt[1], "A2's line behind its court").toBeGreaterThan(a2.pad!.z1);
      for (const e of shelfEscapes(lv, p.info, p.sites)) expect(e.pockets, `shelf ${e.shelf} pocket at ${e.example}`).toBe(0);
      // WATER: valid, smooth to run on, no zone on playable water
      const falls = withFalls(lv).falls ?? [];
      expect(validateWater(lv, falls)).toEqual([]);
      // THE CURTAIN ON THE ROCK (the user's levitating waterfall): every fall's face on its lip line, no air under the
      // stream's last metres
      // THE USER's FALL SEEN FROM THE SPUR SHRINE's STEPS (his frame; World Art's three eye points, FOV 37): at least 80 %
      // of its sheet in view from each (terrain only) — the plunge cut keeps the bank out of the line
      {
        const fu = falls.find((q) => Math.hypot(q.lip.x + 44, q.lip.z - 182) < 3)!;
        expect(fu, "the user's fall at (−44, 28, 182)").toBeTruthy();
        for (const eye of [[-28.9, 28.58, 177.5], [-29.1, 28.71, 177.7], [-31.2, 29.5, 175.1]] as [number, number, number][]) {
          const sh = sheetHidden(lv, eye, fu);
          console.log(`JOURNEY seed ${seed} the user's fall from the steps (${eye.join(', ')}): ${sh.hidden} of ${sh.total} rays hidden`);
          expect(sh.hidden / sh.total, `the user's fall hidden from (${eye})`).toBeLessThanOrEqual(0.2);
        }
      }
      for (const r of lipProblems(lv, falls)) {
        console.log(`JOURNEY seed ${seed} ${r.fall}: face ≤ ${r.face.worst} m (tol ${r.face.tol}) · air ${r.air} m`);
        expect(r.problems).toEqual([]);
      }
      const run = waterRunProblems(lv, (x, z) => W.waterAt(x, z), (x, z) => W.terrain.height(x, z), falls);
      for (const s of run) console.log(`JOURNEY seed ${seed} water: ${s.slice(0, 300)}`);
      expect(run.filter((s) => /kerb|ambiguous|standing up out of/.test(s))).toEqual([]);
      // (bars: the residuals named in waterRun.test — the pond's inflow mouth, the spill, A1's wading shelf)
      expect(Number(run.find((s) => /bar\(s\)/.test(s))?.match(/: (\d+) bar/)?.[1] ?? 0)).toBeLessThanOrEqual(3);
      expect(boundaryZoneProblems(lv, (x, z) => W.waterAt(x, z))).toEqual([]);
      const edge = waterEdgeProblems(lv, falls);
      console.log(`JOURNEY seed ${seed} water edges: ${edge.walls.length} wall vertices, ${edge.deepEdges} edge vertices deeper than 0.3 m`);
      expect(edge.walls.filter(Boolean)).toEqual([]);
      // the low banks' edge water ≤ 0.3 m (the washed-out gap's pool is declared deep to its edge: a miss lands in it)
      {
        const [gfx, gfz] = J.gap.from;
        const [gtx, gtz] = J.gap.to;
        const gapPool = (x: number, z: number) => {
          const dx = gtx - gfx, dz = gtz - gfz;
          const t = Math.max(0, Math.min(1, ((x - gfx) * dx + (z - gfz) * dz) / (dx * dx + dz * dz)));
          return Math.hypot(x - (gfx + dx * t), z - (gfz + dz * t)) < 8;
        };
        expect(shallowEdgeProblems(lv, falls, gapPool)).toEqual([]);
      }
      // THE POND'S WATERFALL: a side stream from its hanging valley — ≥ 9 m, as wide as the old sheet (10 m), its foot in
      // a channel at the pond's level; in view from the road's first sight of the pond (the pond stairs' top)
      const lip = J.sideStream.points[J.sideStream.fallAt];
      const pf = falls.find((f) => Math.hypot(f.lip.x - lip[0], f.lip.z - lip[2]) < 3)!;
      expect(pf, "the pond's waterfall").toBeTruthy();
      expect(pf.lip.y - pf.foot.y).toBeGreaterThanOrEqual(12);
      expect(2 * (pf as { halfWidth?: number }).halfWidth!).toBeGreaterThanOrEqual(14);
      expect(pf.foot.y).toBeCloseTo(L.pond.surfaceY, 2);
      // FROM THE FIRST SIGHT (the pond stairs' top, eye height; the lead): the sheet covers ≥ 12 % of a 60° frame's height
      // and ≥ 5 % of its width (91.5°), and ≤ 20 % of it is hidden (rays to a 9 × 7 grid on the sheet, against the
      // terrain and every solid)
      const fv = fallView(L)!;
      const dir = (p: { x: number; y: number; z: number }) => {
        const v = { x: p.x - fv.eye.x, y: p.y - fv.eye.y, z: p.z - fv.eye.z };
        const n = Math.hypot(v.x, v.y, v.z);
        return { x: v.x / n, y: v.y / n, z: v.z / n };
      };
      const ang = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => (Math.acos(Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z)) * 180) / Math.PI;
      const vert = ang(dir(fv.lip), dir({ ...fv.lip, y: fv.foot.y }));
      const L1 = { x: fv.lip.x + fv.across.x * fv.hw, y: fv.lip.y, z: fv.lip.z + fv.across.z * fv.hw };
      const L2 = { x: fv.lip.x - fv.across.x * fv.hw, y: fv.lip.y, z: fv.lip.z - fv.across.z * fv.hw };
      const hz = ang(dir({ ...L1, y: fv.eye.y }), dir({ ...L2, y: fv.eye.y }));
      let hidden = 0;
      let total = 0;
      for (let u = 0.06; u < 1; u += 0.11)
        for (let w = -0.85; w <= 0.86; w += 0.283) {
          // (on the sheet as drawn: from the lip down to the foot — World Art's waterfall ribbon)
          const P = { x: fv.lip.x + (fv.foot.x - fv.lip.x) * u + fv.across.x * fv.hw * w, y: fv.lip.y - (fv.lip.y - fv.foot.y) * u, z: fv.lip.z + (fv.foot.z - fv.lip.z) * u + fv.across.z * fv.hw * w };
          total++;
          const D = Math.hypot(P.x - fv.eye.x, P.z - fv.eye.z);
          let blocked = false;
          for (let s = 1; s < D - 1.5 && !blocked; s += 0.5) {
            const t = s / D;
            const x = fv.eye.x + (P.x - fv.eye.x) * t;
            const y = fv.eye.y + (P.y - fv.eye.y) * t;
            const z = fv.eye.z + (P.z - fv.eye.z) * t;
            if (hf.height(x, z) > y) blocked = true;
            else if (lv.solids.some((so) => x >= so.box.min.x && x <= so.box.max.x && z >= so.box.min.z && z <= so.box.max.z && y >= so.box.min.y && y <= so.box.max.y)) blocked = true;
          }
          if (blocked) hidden++;
        }
      console.log(`JOURNEY seed ${seed} the fall from the first sight: ${((vert / 60) * 100).toFixed(1)} % of the frame's height, ${((hz / 91.5) * 100).toFixed(1)} % of its width, ${((hidden / total) * 100).toFixed(0)} % hidden`);
      expect(vert / 60).toBeGreaterThanOrEqual(0.12);
      expect(hz / 91.5).toBeGreaterThanOrEqual(0.05);
      expect(hidden / total).toBeLessThanOrEqual(0.2);
      void sightClearance;
      // THE PADDIES: four still terraces, 0.15 m of water, banks ≤ 1.2 m, each a 'grass' zone tagged 'paddy' and one
      // 'reeds' marker on its water
      const still = lv.rivers.filter((r) => r.flow === 0 && r.points.length === 2);
      expect(still.length).toBe(4);
      for (const q of J.paddies) {
        const cx = (q.rect.x0 + q.rect.x1) / 2;
        const cz = (q.rect.z0 + q.rect.z1) / 2;
        const w = W.waterAt(cx, cz);
        expect(w?.surfaceY, `paddy at (${cx}, ${cz})`).toBeCloseTo(q.surfaceY, 2);
        expect(w!.depth).toBeLessThanOrEqual(0.2);
        const rows = lv.zones.filter((z) => z.kind === 'grass' && z.tag === 'paddy' && z.box.min.x >= q.rect.x0 && z.box.max.x <= q.rect.x1);
        expect(rows.length).toBeGreaterThanOrEqual(8);
        const covered = rows.reduce((a, z) => a + (z.box.max.z - z.box.min.z), 0) / (q.rect.z1 - q.rect.z0);
        expect(covered).toBeGreaterThanOrEqual(0.55);
        expect(covered).toBeLessThanOrEqual(0.7);
        expect(lv.decor.some((d) => d.kind === 'reeds' && d.tag === 'paddy' && Math.abs(d.pos.x - cx) < 0.1 && Math.abs(d.pos.y - q.surfaceY) < 0.01)).toBe(true);
      }
      const tiers = [...J.paddies].sort((a, b) => b.surfaceY - a.surfaceY).map((q) => q.surfaceY);
      for (let k = 1; k < tiers.length; k++) expect(tiers[k - 1] + 0.3 - (tiers[k] - 0.15)).toBeLessThanOrEqual(1.2);
      // THE WASHED-OUT GAP: water ≥ 1.4 m deep under the whole gap; the bench ends dry; the way back up a ramp ≤ 25°
      const [fx, fz] = J.gap.from;
      const [gx, gz] = J.gap.to;
      for (let t = 0.1; t <= 0.9; t += 0.1) {
        const x = fx + (gx - fx) * t;
        const z = fz + (gz - fz) * t;
        const w = W.waterAt(x, z);
        expect(w, `water under the gap at (${x.toFixed(1)}, ${z.toFixed(1)})`).not.toBeNull();
        expect(w!.depth, `the pool's depth at (${x.toFixed(1)}, ${z.toFixed(1)})`).toBeGreaterThanOrEqual(1.4);
      }
      // (the sprint lane's last 1.5 m: dry bench)
      const [l0x, l0z] = J.gap.lane[0];
      const [l1x, l1z] = J.gap.lane[1];
      const ll = Math.hypot(l1x - l0x, l1z - l0z);
      expect(W.waterAt(l1x - ((l1x - l0x) / ll) * 1.5, l1z - ((l1z - l0z) / ll) * 1.5), 'the near bench end dry').toBeNull();
      expect(hf.height(J.gap.lane[0][0], J.gap.lane[0][1])).toBeCloseTo(J.gap.road, 0);
    });
});
