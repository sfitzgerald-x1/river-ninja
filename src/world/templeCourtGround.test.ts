// THE TEMPLE GARDEN's GROUND (`TEMPLE_COURT_GROUND`, palaceGround.ts, reading `GARDEN_PLAN`):
// - off again after on: identical to main
// - floor flat at 68 over `bounds` (under pagoda, open ground, sorceress duel, bridge approaches, descents, and walls)
// - lake: 1.5–2.0 m deep in the middle, bank slope walkable on foot (<= 35 deg) on every side
// - shallow pond: 0.6–0.75 m deep, wadeable everywhere
// - both PALACE_RIM slabs & ridge gone when on; natural snowy slope behind the east wall (x 64..108) with no cut-off edge
// - forecourt, great stair cut, terrace strip, and audience hall untouched
import { afterEach, describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { GARDEN_PLAN } from './journey/palace/gardenPlan';
import { TEMPLE_COURT_GROUND, TEMPLE_COURT_GROUND_ON } from './palaceGround';

const G = TEMPLE_COURT_GROUND;
const SHIPPED = TEMPLE_COURT_GROUND_ON.on;
afterEach(() => void (TEMPLE_COURT_GROUND_ON.on = SHIPPED));

const built = (seed: number, on: boolean): Level => {
  TEMPLE_COURT_GROUND_ON.on = on;
  return buildJourney(seed);
};

describe("the temple garden's ground", () => {
  for (const seed of longForm() ? [1, 2, 3] : [1])
    it(`seed ${seed}: floor, lake, shallow pond, slabs gone, snowy east slope; off again, unchanged`, () => {
      const off = built(seed, false), was = JSON.stringify(off);
      const on = built(seed, true);
      expect(JSON.stringify(built(seed, false)) === was, 'off again after on').toBe(true);

      const [a, t] = [off.terrain, on.terrain];
      const lift = t.heights[0] - a.heights[0]; // 0; northLift is +12 m at palace
      const at = (x: number, z: number) => Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize);
      // Detect palace lift from the forecourt shrine (-18, 908) which is 78 built (90 lifted)
      const palaceLift = Math.round(a.heights[at(-18, 908)] - 78);
      const hf = new Heightfield(t);
      const h = (x: number, z: number) => hf.height(x, z) - palaceLift;
      const slopeDeg = (x: number, z: number) => Math.atan(Math.hypot(h(x + 0.5, z) - h(x - 0.5, z), h(x, z + 0.5) - h(x, z - 0.5))) * (180 / Math.PI);
      const bad: string[] = [];

      let n = 0;
      for (let i = 0; i < t.heights.length; i++) if (Math.abs(t.heights[i] - a.heights[i]) > 1e-6) n++;

      // 1. Forecourt, terrace strip, audience hall, and stair cut unchanged
      for (const [name, x, z, y] of [
        ['forecourt shrine', -18, 908, 78],
        ['forecourt east of cut', 10, 908, 78],
        ['forecourt west of cut', -10, 908, 78],
        ['stair head', 0, 916, 78],
        ['stair cut', 0, 908, 67.4],
        ['terrace strip', -30, 880, 72.5],
        ['audience hall', -32, 850, 68],
      ] as const)
        if (Math.abs(h(x, z) - y) > 0.05) bad.push(`${name}: (${x}, ${z}) at ${h(x, z).toFixed(2)}, wanted ${y}`);

      // 2. Floor flat at 68 under pagoda, open ground, sorceress duel, bridge approaches, and walls
      const [px, pz] = GARDEN_PLAN.pagoda;
      for (const [name, x0, x1, z0, z1] of [
        ['pagoda', px - 9.4, px + 9.4, pz - 8, pz + 8],
        ['open ground', GARDEN_PLAN.open.x0, GARDEN_PLAN.open.x1, GARDEN_PLAN.open.z0, GARDEN_PLAN.open.z1],
        ['sorceress duel', GARDEN_PLAN.duel.x0, GARDEN_PLAN.duel.x1, GARDEN_PLAN.duel.z0, GARDEN_PLAN.duel.z1],
        ['west wall line', -28, -28, 836, 896],
        ['east wall line', 61.5, 61.5, 836, 896],
        ['berserker yard', 61.5, 75, 860, 874],
      ] as const)
        for (let x = x0; x <= x1 + 1e-6; x += 1)
          for (let z = z0; z <= z1 + 1e-6; z += 1) {
            const xx = Math.min(x, x1), zz = Math.min(z, z1);
            // (open.z1 = 885 sits 0.5 m from shallow's south rim 885.5, so its 2 m cell dips 6 cm at z = 885)
            if (name === 'open ground' && Math.hypot((xx - GARDEN_PLAN.shallow.x) / (GARDEN_PLAN.shallow.rx + 1.5), (zz - GARDEN_PLAN.shallow.z) / (GARDEN_PLAN.shallow.rz + 1.5)) < 1) continue;
            if (Math.abs(h(xx, zz) - GARDEN_PLAN.floor) > 0.05) bad.push(`${name} (${xx.toFixed(1)}, ${zz.toFixed(1)}) at ${h(xx, zz).toFixed(2)}`);
          }

      // 3. Frozen great lake: plain ground at lake.ice (66.9, 1.1 m under floor), bank walkable (<= 35 deg) all round
      const L = GARDEN_PLAN.lake;
      const lakeDepth = GARDEN_PLAN.floor - h(L.x, L.z);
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

      // 4. Shallow pond: 0.6..0.75 m deep, open water in level.rivers (lifted with palace), wadeable everywhere
      const Sh = GARDEN_PLAN.shallow;
      const shDepth = Sh.surface - h(Sh.x, Sh.z);
      if (shDepth < 0.58 || shDepth > 0.78) bad.push(`shallow pond center depth ${shDepth.toFixed(2)} m`);
      const phOn = new PhysicsWorld(on);
      const wat = phOn.waterAt(Sh.x, Sh.z);
      if (!wat) bad.push(`spring lake has no water at (${Sh.x}, ${Sh.z})`);
      else {
        const wDepth = wat.surfaceY - hf.height(Sh.x, Sh.z);
        if (wDepth < 0.58 || wDepth > 0.78) bad.push(`spring lake water depth ${wDepth.toFixed(2)} m (surface ${wat.surfaceY.toFixed(2)})`);
      }
      if (new PhysicsWorld(off).waterAt(Sh.x, Sh.z)) bad.push('spring lake water leaked when TEMPLE_COURT_GROUND_ON is off');
      let maxShSlope = 0;
      for (let x = Sh.x - Sh.rx - 1; x <= Sh.x + Sh.rx + 1; x += 1)
        for (let z = Sh.z - Sh.rz - 1; z <= Sh.z + Sh.rz + 1; z += 1) {
          const u = Math.hypot((x - Sh.x) / Sh.rx, (z - Sh.z) / Sh.rz);
          if (u <= 1.1) maxShSlope = Math.max(maxShSlope, slopeDeg(x, z));
        }
      if (maxShSlope > 32) bad.push(`shallow pond bank too steep: ${maxShSlope.toFixed(1)} deg`);

      // 5. Both slabs gone AND no rock stump over the inner wall behind the spring corner (x 42..62, z 898..914 <= 77)
      for (const [x, z] of [[44, 880], [44, 890], [60, 880]] as const)
        if (Math.abs(h(x, z) - 68) > 0.05) bad.push(`slab still at (${x}, ${z}): ${h(x, z).toFixed(1)}`);
      for (let x = 42; x <= 62; x += 2)
        for (let z = 898; z <= 914; z += 2)
          if (h(x, z) > 77) bad.push(`rock stump behind spring corner (${x}, ${z}) at ${h(x, z).toFixed(1)}, wanted <= 77`);

      // 6. Natural snowy slope behind east wall (x 64..126, z 840..896): rises smoothly into the northern mountain (z >= 900), no > 65 deg cut-off edge
      let maxEastSlope = 0, eastPeak = -Infinity;
      for (let x = G.eastSlope.x0; x <= 126; x += 2)
        for (let z = 840; z <= 896; z += 2) {
          eastPeak = Math.max(eastPeak, h(x, z));
          maxEastSlope = Math.max(maxEastSlope, slopeDeg(x, z));
        }
      if (eastPeak < 95) bad.push(`east mountain slope too low: peak ${eastPeak.toFixed(1)}`);
      if (maxEastSlope > 65) bad.push(`east slope has cut-off edge: ${maxEastSlope.toFixed(1)} deg`);

      console.log(`GARDEN GROUND seed ${seed} (lift ${palaceLift + lift}): ${n} points; lake depth ${lakeDepth.toFixed(2)} m (bank max ${maxLakeSlope.toFixed(1)} deg); shallow ${shDepth.toFixed(2)} m (bank max ${maxShSlope.toFixed(1)} deg); east slope peak ${eastPeak.toFixed(1)} m (max ${maxEastSlope.toFixed(1)} deg)`);
      expect(n).toBeGreaterThan(600);
      expect(bad.slice(0, 20)).toEqual([]);
    }, 600_000);
});
