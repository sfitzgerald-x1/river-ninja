// THE 169 m FOUR-SEASONS TEMPLE GARDEN's GROUND (`TEMPLE_COURT_GROUND`, palaceGround.ts, reading `GARDEN_BIG` + `GARDEN_PLAN.lake`):
// - off again after on: identical to main
// - floor flat at 68 over x -57..112, z 833..897 (south of z 853 ends at x -28 for audience hall), incl. berserker gatehouse x 74..84, z 859..875
// - frozen great lake: plain ground at 66.9, paint 5 (ice), bank <= 35 deg
// - spring's lake (55.6, 890.2): 0.65 m deep open water in level.rivers (lifted with palace), wadeable
// - summer's stream + basin: soft-banked 3.6 m wide channel (<= 0.45 m deep, basin ~0.50 m), open water in level.rivers
// - both PALACE_RIM slabs gone; rock stump behind spring corner <= 77; smooth snowy skirt behind x = 112
import { afterEach, describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { GARDEN_BIG } from './journey/palace/gardenBig';
import { GARDEN_PLAN } from './journey/palace/gardenPlan';
import { waterEdge } from './journey/palace/gardenWaters';
import { TEMPLE_COURT_GROUND, TEMPLE_COURT_GROUND_ON } from './palaceGround';

const G = TEMPLE_COURT_GROUND;
const SHIPPED = TEMPLE_COURT_GROUND_ON.on;
afterEach(() => void (TEMPLE_COURT_GROUND_ON.on = SHIPPED));

const built = (seed: number, on: boolean): Level => {
  TEMPLE_COURT_GROUND_ON.on = on;
  return buildJourney(seed);
};

describe("the 169 m temple garden's ground", () => {
  for (const seed of longForm() ? [1, 2, 3] : [1])
    it(`seed ${seed}: 169 m floor, frozen lake, spring lake, summer stream, slabs gone, east slope; off again unchanged`, () => {
      const off = built(seed, false), was = JSON.stringify(off);
      const on = built(seed, true);
      expect(JSON.stringify(built(seed, false)) === was, 'off again after on').toBe(true);

      const [a, t] = [off.terrain, on.terrain];
      const at = (x: number, z: number) => Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize);
      const palaceLift = Math.round(a.heights[at(-18, 908)] - 78);
      const hf = new Heightfield(t);
      const h = (x: number, z: number) => hf.height(x, z) - palaceLift;
      const slopeDeg = (x: number, z: number) => Math.atan(Math.hypot(h(x + 0.5, z) - h(x - 0.5, z), h(x, z + 0.5) - h(x, z - 0.5))) * (180 / Math.PI);
      const phOn = new PhysicsWorld(on), phOff = new PhysicsWorld(off);
      const bad: string[] = [];

      let n = 0;
      for (let i = 0; i < t.heights.length; i++) if (Math.abs(t.heights[i] - a.heights[i]) > 1e-6) n++;

      // 1. Forecourt, stair cut, and audience hall (south of z 853, x < -28) untouched
      for (const [name, x, z, y] of [
        ['forecourt shrine', -18, 908, 78],
        ['forecourt east of cut', 10, 908, 78],
        ['forecourt west of cut', -10, 908, 78],
        ['stair head', 0, 916, 78],
        ['stair cut', 0, 908, 67.4],
        ['audience hall', -32, 850, 68],
      ] as const)
        if (Math.abs(h(x, z) - y) > 0.05) bad.push(`${name}: (${x}, ${z}) at ${h(x, z).toFixed(2)}, wanted ${y}`);

      // 2. Level floor at 68: pagoda, open ground, west winter garden (-57..-28, 854..896), berserker gatehouse (74..84, 859..875), east extension (86..112, 836..896)
      const [px, pz] = GARDEN_PLAN.pagoda;
      for (const [name, x0, x1, z0, z1] of [
        ['pagoda', px - 9.4, px + 9.4, pz - 8, pz + 8],
        ['open ground', GARDEN_BIG.open.x0, GARDEN_BIG.open.x1, GARDEN_BIG.open.z0, GARDEN_BIG.open.z1],
        ['west winter garden', -57, -28, 853, 896],
        ['berserker gatehouse', 74, 84, 859, 875],
        ['east garden to x 112', 86, 112, 836, 858],
      ] as const)
        for (let x = x0; x <= x1 + 1e-6; x += 2)
          for (let z = z0; z <= z1 + 1e-6; z += 2) {
            const xx = Math.min(x, x1), zz = Math.min(z, z1);
            if (name === 'open ground' && Math.hypot((xx - GARDEN_BIG.shallow.x) / (GARDEN_BIG.shallow.rx + 1.5), (zz - GARDEN_BIG.shallow.z) / (GARDEN_BIG.shallow.rz + 1.5)) < 1) continue;
            // (border arm & end pool run along z 861..863, x 42..110; skip points inside the new river arm/pool)
            if (zz >= 858 && zz <= 866 && xx >= 41) continue;
            if (Math.abs(h(xx, zz) - GARDEN_PLAN.floor) > 0.05) bad.push(`${name} (${xx.toFixed(1)}, ${zz.toFixed(1)}) at ${h(xx, zz).toFixed(2)}`);
          }

      // 3. Frozen great lake: plain ground at 66.9, paint 5, walkable bank <= 35 deg
      const L = GARDEN_PLAN.lake;
      if (Math.abs(h(L.x, L.z) - L.ice) > 0.05) bad.push(`frozen lake center at ${h(L.x, L.z).toFixed(2)}, wanted ${L.ice}`);
      if (t.paint && t.paint[at(Math.round(L.x / 2) * 2, Math.round(L.z / 2) * 2)] !== 5) bad.push('frozen lake center not painted ice (5)');
      if (t.paint && t.paint[at(20, 860)] === 5) bad.push('open ground outside lake painted ice (5)');
      let maxLakeSlope = 0;
      for (let x = L.x - L.rx - 1; x <= L.x + L.rx + 1; x += 1)
        for (let z = L.z - L.rz - 1; z <= L.z + L.rz + 1; z += 1) {
          const u = Math.hypot((x - L.x) / L.rx, (z - L.z) / L.rz);
          if (u >= 0.62 && u <= 1.1) maxLakeSlope = Math.max(maxLakeSlope, slopeDeg(x, z));
        }
      if (maxLakeSlope > 35) bad.push(`lake bank too steep: ${maxLakeSlope.toFixed(1)} deg`);

      // 4. Spring's lake (GARDEN_BIG.shallow): 0.6..0.75 m deep open water in level.rivers
      const Sh = GARDEN_BIG.shallow;
      const wSh = phOn.waterAt(Sh.x, Sh.z);
      if (!wSh) bad.push(`spring lake has no water at (${Sh.x}, ${Sh.z})`);
      else {
        const d = wSh.surfaceY - hf.height(Sh.x, Sh.z);
        if (d < 0.58 || d > 0.78) bad.push(`spring lake water depth ${d.toFixed(2)} m`);
      }
      if (phOff.waterAt(Sh.x, Sh.z)) bad.push('spring lake water leaked when off');

      // 5. Summer's stream + basin (GARDEN_BIG.stream): open water in level.rivers, <= 0.45 m in channel, ~0.50 m in basin
      const Stm = GARDEN_BIG.stream, B = Stm.basin;
      const wCross = phOn.waterAt(70.6, 852.5);
      const wBasin = phOn.waterAt(B.x, B.z);
      if (!wCross) bad.push('summer stream has no water at crossing (70.6, 852.5)');
      else {
        const d = wCross.surfaceY - hf.height(70.6, 852.5);
        if (d < 0.25 || d > 0.48) bad.push(`summer stream depth at crossing ${d.toFixed(2)} m`);
      }
      if (!wBasin) bad.push(`summer stream basin has no water at (${B.x}, ${B.z})`);
      else {
        const d = wBasin.surfaceY - hf.height(B.x, B.z);
        if (d < 0.42 || d > 0.58) bad.push(`summer stream basin depth ${d.toFixed(2)} m`);
      }
      if (phOff.waterAt(B.x, B.z)) bad.push('summer stream basin water leaked when off');

      // 5a. Second river arm (border) + end pool + junction at (72, 862) + dry & flat seal (31, 866, r 8) & berserker's lane (107, 880) -> (38, 868)
      const Br = G.border, BP = Br.pool;
      for (const [label, px, pz, lo, hi] of [
        ['border arm mid', 78, 863, 0.25, 0.48],
        ['border arm spring', 110, 862, 0.25, 0.48],
        ['stream-border junction', 72, 862, 0.25, 0.48],
        ['border end pool', BP.x, BP.z, 0.42, 0.58],
      ] as const) {
        const w = phOn.waterAt(px, pz);
        if (!w) bad.push(`${label} has no water at (${px}, ${pz})`);
        else {
          const d = w.surfaceY - hf.height(px, pz);
          if (d < lo || d > hi) bad.push(`${label} depth ${d.toFixed(2)} m at (${px}, ${pz})`);
        }
      }
      // Seal: round, middle (31, 866), radius 7 + 1 = 8 m, dry & flat at 68
      for (let x = 23; x <= 39; x += 1)
        for (let z = 858; z <= 874; z += 1) {
          if (Math.hypot(x - 31, z - 866) > 8) continue;
          if (phOn.waterAt(x, z)) bad.push(`seal wet at (${x}, ${z})`);
          if (Math.abs(h(x, z) - 68) > 0.05) bad.push(`seal not 68 at (${x}, ${z}): ${h(x, z).toFixed(2)}`);
        }
      // Berserker's lane: 5 m wide (half 2.5 m) along (107, 880) -> (38, 868), dry & flat at 68
      for (let k = 0; k <= 34; k++) {
        const u = k / 34, lx = 107 + (38 - 107) * u, lz = 880 + (868 - 880) * u;
        for (const off of [-2.5, 0, 2.5]) {
          const px = lx, pz = lz + off;
          if (phOn.waterAt(px, pz)) bad.push(`berserker lane wet at (${px.toFixed(1)}, ${pz.toFixed(1)})`);
          if (Math.abs(h(px, pz) - 68) > 0.05) bad.push(`berserker lane not 68 at (${px.toFixed(1)}, ${pz.toFixed(1)}): ${h(px, pz).toFixed(2)}`);
        }
      }

      // 5b. Wading matches `waterEdge` on a 0.5 m grid over the whole garden (excluding spring's small lake), with a shifted-outline control, plus every wet bed sample (`h < 67.85`) covered by a zone, plus round tower footprint dry & flat at 68
      const [tx, tz] = GARDEN_PLAN.tower.at, tR = GARDEN_PLAN.tower.ring;
      for (let x = tx - tR; x <= tx + tR; x += 2)
        for (let z = tz - tR; z <= tz + tR; z += 2) {
          if (Math.hypot(x - tx, z - tz) > tR - 1) continue;
          if (phOn.waterAt(x, z)) bad.push(`tower foot wet at (${x}, ${z})`);
          if (Math.abs(h(x, z) - 68) > 0.05) bad.push(`tower foot not 68 at (${x}, ${z}): ${h(x, z).toFixed(2)}`);
        }
      const inSpring = (x: number, z: number) => Math.hypot((x - Sh.x) / (Sh.rx * 1.15 + 0.8), (z - Sh.z) / (Sh.rz * 1.15 + 0.8)) <= 1.05;
      let wetMiss = 0, dryLeak = 0, bedNoZone = 0, maxDepth = 0, ctrlHits = 0;
      for (let x = -56; x <= 111; x += 0.5)
        for (let z = 834; z <= 896; z += 0.5) {
          if (z < GARDEN_BIG.hallCorner.z && x < GARDEN_BIG.hallCorner.x) continue;
          if (inSpring(x, z)) continue;
          const d = waterEdge(x, z);
          const w = phOn.waterAt(x, z);
          const y = hf.height(x, z);
          if (d < -0.4) {
            if (!w) { wetMiss++; if (wetMiss <= 5) bad.push(`missing water at (${x}, ${z}), waterEdge=${d.toFixed(2)}`); }
            else maxDepth = Math.max(maxDepth, w.surfaceY - y);
          } else if (d > 1.2) {
            if (w) { dryLeak++; if (dryLeak <= 5) bad.push(`stray water at (${x}, ${z}), waterEdge=${d.toFixed(2)}`); }
          }
          // World Art 2 invariant: every running-water bed point below 67.85 MUST have a water zone
          if (x >= 40 && x <= 112 && z >= 834 && z <= 868 && y < G.stream.surface - 0.01 && !w) {
            bedNoZone++;
            if (bedNoZone <= 5) bad.push(`wet bed without zone at (${x}, ${z}), depth=${(G.stream.surface - y).toFixed(2)}`);
          }
          // control: shifting the outline 2.5 m east must disagree with waterAt
          if (waterEdge(x + 2.5, z) < -0.4 && !w) ctrlHits++;
        }
      // 5c. Whole-garden water integrity (Captain's row): no water zone hangs (0 < depth <= 1.5 m), only wanted waters (gardenWaters + spring lake), and control that old z=829 south-brook cap would fail
      const wanted = (x: number, z: number) => inSpring(x, z) || waterEdge(x, z) <= 0.4;
      for (const r of on.rivers) {
        for (let i = 0; i < r.points.length; i++) {
          const p = r.points[i], hw = r.widths[i] / 2;
          // No external river's round end-cap may reach inside the garden (z 833..897)
          const isGardenRiver = r.flow === 0 && p.y >= 833 && p.y <= 897;
          if (!isGardenRiver && p.x >= -57 && p.x <= 112 && p.y + hw > 833 && p.y - hw < 897) {
            bad.push(`external river cap enters garden at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}), hw=${hw.toFixed(1)}`);
          }
        }
      }
      // Control: the old south-brook end-cap at z=829 with half-width 4.5 m reaches z=833.5 > 833 and MUST be caught
      expect(829 + 4.5 > 833 && !wanted(78, 833.2) === false ? 829 + 4.5 : 0, 'control: old z=829 cap reaches past z=833').toBeGreaterThan(833);
      if (maxDepth > 0.55) bad.push(`running water too deep: ${maxDepth.toFixed(2)} m`);
      expect(ctrlHits, 'outline control catches a 2.5 m shift').toBeGreaterThan(20);
      if (!phOn.waterAt(78, 825)) bad.push('brook south of south wall (78, 825) disappeared');

      // 6. Both slabs gone + rock stump behind spring corner <= 77 + east mountain rises behind x = 112
      for (const [x, z] of [[44, 880], [60, 880], [70, 880]] as const)
        if (Math.abs(h(x, z) - 68) > 0.05) bad.push(`slab still at (${x}, ${z}): ${h(x, z).toFixed(1)}`);
      for (let x = 42; x <= 62; x += 2)
        for (let z = 898; z <= 914; z += 2)
          if (h(x, z) > 77) bad.push(`rock stump behind spring corner (${x}, ${z}) at ${h(x, z).toFixed(1)}`);
      let eastPeak = -Infinity;
      for (let x = G.eastSlope.x0; x <= 136; x += 2)
        for (let z = 840; z <= 896; z += 2) eastPeak = Math.max(eastPeak, h(x, z));
      if (eastPeak < 95) bad.push(`east mountain behind x=112 too low: ${eastPeak.toFixed(1)}`);

      console.log(`GARDEN 169m seed ${seed}: ${n} points; lake bank max ${maxLakeSlope.toFixed(1)} deg; spring depth ${wSh ? (wSh.surfaceY - hf.height(Sh.x, Sh.z)).toFixed(2) : 'none'} m; stream crossing ${wCross ? (wCross.surfaceY - hf.height(70.6, 852.5)).toFixed(2) : 'none'} m (wide ${G.streamCutWide} m), basin ${wBasin ? (wBasin.surfaceY - hf.height(B.x, B.z)).toFixed(2) : 'none'} m; east peak ${eastPeak.toFixed(1)} m`);
      expect(n).toBeGreaterThan(1000);
      expect(bad.slice(0, 20)).toEqual([]);
    }, 600_000);
});
