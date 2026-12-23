// THE TEMPLE COURT's GROUND (`TEMPLE_COURT_GROUND`, palaceGround.ts): off by default, and off again it leaves nothing behind; on, exactly its own points at
// exactly its heights, what must stay stays, and the rock closes the court in the east. Seed 1; the long form 1 to 3.
import { afterEach, describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { buildJourney } from './ascent/journey';
import { longForm } from './journey/mode';
import { TEMPLE_COURT_GROUND, TEMPLE_COURT_GROUND_ON, templeCourtHeight } from './palaceGround';

const G = TEMPLE_COURT_GROUND;
afterEach(() => void (TEMPLE_COURT_GROUND_ON.on = false));
const built = (seed: number, on: boolean): Level => {
  TEMPLE_COURT_GROUND_ON.on = on;
  return buildJourney(seed);
};

describe("the temple court's ground", () => {
  it('is off by default', () => expect(TEMPLE_COURT_GROUND_ON.on).toBe(false));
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
