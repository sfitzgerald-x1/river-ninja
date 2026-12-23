// THE TEMPLE COURT's GROUND (`TEMPLE_COURT_GROUND`, palaceGround.ts): switched off again it leaves nothing behind; on, exactly its own points at
// exactly its heights, what must stay stays, and the rock closes the court in the east. Seed 1; the long form 1 to 3.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { TEMPLE_COURT_GROUND, TEMPLE_COURT_GROUND_ON, templeCourtHeight } from './palaceGround';

const G = TEMPLE_COURT_GROUND;
const SHIPPED = TEMPLE_COURT_GROUND_ON.on;
afterEach(() => void (TEMPLE_COURT_GROUND_ON.on = SHIPPED));
const built = (seed: number, on: boolean): Level => {
  TEMPLE_COURT_GROUND_ON.on = on;
  return buildJourney(seed);
};

describe("the temple court's ground", () => {
  for (const seed of longForm() ? [1, 2, 3] : [1])
    it(`seed ${seed}: only its own points, at its heights; off again, the level as it was`, () => {
      const off = built(seed, false), was = JSON.stringify(off);
      const on = built(seed, true);
      expect(JSON.stringify(built(seed, false)) === was, 'off again after on').toBe(true);
      const [a, t] = [off.terrain, on.terrain];
      const at = (x: number, z: number) => Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize);
      const bad: string[] = [];
      let n = 0;
      t.heights.forEach((h, i) => {
        const [x, z] = [t.originX + (i % t.cols) * t.cellSize, t.originZ + Math.floor(i / t.cols) * t.cellSize];
        const y = templeCourtHeight(x, z, a.heights[i]);
        // (the rock in the east is set to its least height; the gorge's rim, `palaceRim.ts`, runs after it and may raise it further)
        const rock = x === G.rock.x && y === G.rock.least;
        if (rock ? h < y - 1e-6 || h > 100 : Math.abs(h - (y ?? a.heights[i])) > 1e-6) bad.push(`(${x}, ${z}) at ${h.toFixed(2)}, wanted ${rock ? `${y} to 100` : (y ?? a.heights[i]).toFixed(2)}`);
        if (Math.abs(h - a.heights[i]) > 1e-6) n++;
      });
      // the forecourt with its shrine, the terrace strip, the audience hall's ground
      for (const [name, x, z, y] of [['the shrine in the forecourt', -18, 908, 78], ['the forecourt beside the cut', 10, 908, 78], ['the forecourt beside the cut', -10, 908, 78], ['the forecourt at the head of the stair', 0, 916, 78], ['the terrace strip', -30, 880, 72.5], ['the audience hall', -32, 850, 68]] as const)
        if (Math.abs(t.heights[at(x, z)] - y) > 0.05) bad.push(`${name}: (${x}, ${z}) at ${t.heights[at(x, z)].toFixed(2)}`);
      // level at 68: barracks (17..41, 877..885), berserker yard (15.5..41, 857.5..876), pagoda (-25.9..-7.1, 842..858), sorceress duel (-2.5..13.5, 853.5..866.5), west wall (x = -28)
      const hf = new Heightfield(t);
      for (const [name, x0, x1, z0, z1] of [
        ['barracks', 17, 41, 877, 885],
        ['berserker yard', 15.5, 41, 857.5, 876],
        ['pagoda', -25.9, -7.1, 842, 858],
        ['sorceress duel', -2.5, 13.5, 853.5, 866.5],
        ['west wall line', -28, -28, 856, 888],
      ] as const) {
        for (let x = x0; x <= x1 + 1e-6; x += 0.5)
          for (let z = z0; z <= z1 + 1e-6; z += 0.5) {
            const y = hf.height(Math.min(x, x1), Math.min(z, z1));
            if (Math.abs(y - 68) > 1e-4) bad.push(`${name}: (${Math.min(x, x1).toFixed(1)}, ${Math.min(z, z1).toFixed(1)}) at ${y.toFixed(3)}, wanted 68`);
          }
      }
      // the rock in the east, all along the court's north half
      let least = Infinity;
      for (let z = 864; z <= G.rock.z1; z += t.cellSize) least = Math.min(least, t.heights[at(G.rock.x, z)]);
      if (least < G.rock.least) bad.push(`the rock is only ${least.toFixed(1)} high`);
      const left = new Set(on.solids.map((s) => s.id));
      const gone = off.solids.filter((s) => !left.has(s.id));
      console.log(`COURT GROUND seed ${seed}: ${n} points; the rock at least ${least.toFixed(1)}; solids gone: ${gone.map((s) => `${s.tag ?? s.material} ${s.id}`).join(', ') || 'none'}; decor gone ${off.decor.length - on.decor.length}`);
      expect(n).toBeGreaterThan(400);
      expect(bad.slice(0, 20)).toEqual([]);
    }, 600_000);
});
