// THE STEPPED CLIFF ABOVE THE WAYSTATION's TOP SWITCHBACK (`switchbackCliff.ts`), on the built journey, seed 1 (the long form: 1 to 3): off again after on, the
// level as it was; on, only its own vertices; the strip level at 51; both ledges out of reach over it; the retaining walls, the lesson's place, the
// ravine and the ambush's two blades as they were; its faces declared, and no blade.
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { RELIEF_OF } from './ascent/build';
import { buildJourney } from './ascent/journey';
import { LEG3 } from './journey/leg3';
import { longForm } from './journey/mode';
import { reliefFeatures, sheerFaces, terrainRibs } from './relief';
import { SWITCHBACK_CLIFF as S, SWITCHBACK_CLIFF_FACES as FACES, SWITCHBACK_CLIFF_LAST as LAST, SWITCHBACK_CLIFF_ON } from './switchbackCliff';

const SEEDS = longForm() ? [1, 2, 3] : [1];
const build = (seed: number, on: boolean): Level => {
  const was = SWITCHBACK_CLIFF_ON.on;
  SWITCHBACK_CLIFF_ON.on = on;
  try { return buildJourney(seed); } finally { SWITCHBACK_CLIFF_ON.on = was; }
};
type Rect = { x0: number; x1: number; z0: number; z1: number };
const inside = (r: Rect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
/** the grid's vertices in a rect, edges included */
const vertices = ({ x0, x1, z0, z1 }: Rect): [number, number][] => {
  const out: [number, number][] = [];
  for (let z = z0; z <= z1; z += 2) for (let x = x0; x <= x1; x += 2) out.push([x, z]);
  return out;
};
/** what it must not touch */
const KEPT: Record<string, Rect> = {
  'the lower retaining wall': { x0: 24, x1: 44, z0: 406, z1: 408 },
  'the upper retaining wall': { x0: 26, x1: 46, z0: 420, z1: 422 },
  "the lesson's place": { x0: 24, x1: 32, z0: 432, z1: 436 },
  'the ravine': { x0: -24, x1: 18, z0: 424, z1: 482 },
};

describe('the stepped cliff above the waystation switchback', () => {
  it('is on by default', () => expect(SWITCHBACK_CLIFF_ON.on).toBe(true));
  it.each(SEEDS)('seed %i', (seed) => {
    const off = build(seed, false);
    expect(LAST.cells, 'switched off: no edit').toBe(0);
    const on = build(seed, true);
    const { cells, cleared } = LAST;
    const again = build(seed, false);
    // (field by field, so that a failure names the field and does not print the level)
    const fields = [...new Set([...Object.keys(off), ...Object.keys(again)])] as (keyof Level)[];
    expect(fields.filter((k) => JSON.stringify(again[k]) !== JSON.stringify(off[k])), 'fields that differ, off again after on').toEqual([]);

    const t = on.terrain, [a, b] = [new Heightfield(off.terrain), new Heightfield(t)];
    expect(t.heights.length, 'the same grid').toBe(off.terrain.heights.length);
    const last = S.rises.rows[S.rises.rows.length - 1][0];
    const own = (x: number, z: number) => inside({ ...S.strip, z1: last }, x, z) || (x === S.corner[0] && z === S.corner[1]);
    const stray: string[] = [];
    let moved = 0;
    for (let i = 0; i < t.heights.length; i++) {
      if (t.heights[i] === off.terrain.heights[i]) continue;
      moved++;
      const [x, z] = [t.originX + (i % t.cols) * t.cellSize, t.originZ + Math.floor(i / t.cols) * t.cellSize];
      if (!own(x, z)) stray.push(`(${x}, ${z})`);
    }
    expect(stray, 'vertices moved outside the edit').toEqual([]);
    expect(moved, 'vertices moved').toBe(cells);
    expect(cells, 'vertices moved').toBeGreaterThan(100);

    // THE STRIP (all of it but the two vertices of the buttress's toe), and the way onto it from the road
    const toe = (x: number, z: number) => inside(S.buttress, x, z);
    const strip = vertices(S.strip).filter(([x, z]) => !toe(x, z));
    expect(strip).toHaveLength(17 * 3);
    for (const [x, z] of strip) expect(Math.abs(b.height(x, z) - 51), `the strip at (${x}, ${z})`).toBeLessThanOrEqual(0.011);
    for (let x: number = S.strip.x0; x <= 58; x += 1) for (let z = 428; z <= 436; z += 0.5) expect(Math.abs(b.height(x, z) - 51), `from the road to the strip at (${x}, ${z})`).toBeLessThan(0.3);

    // THE LEDGES
    for (const l of S.ledges) {
      const ys = vertices(l).map(([x, z]) => b.height(x, z));
      expect(Math.min(...ys), 'the ledge, lowest').toBeGreaterThanOrEqual(60.2);
      expect(Math.min(...ys) - S.strip.y, 'the ledge over the strip').toBeGreaterThanOrEqual(9.0);
      expect(Math.max(...ys), 'the ledge below the rises').toBeLessThanOrEqual(65.5);
      if (t.paint) for (const [x, z] of vertices(l)) if (x < 64) expect(t.paint[Math.round((z - t.originZ) / t.cellSize) * t.cols + Math.round((x - t.originX) / t.cellSize)], `earth on the ledge at (${x}, ${z})`).toBe(0);
    }
    for (const [x, z] of vertices(S.buttress)) {
      expect(b.height(x, z), `the buttress at (${x}, ${z})`).toBeGreaterThanOrEqual(64.2);
      expect(b.height(x, z), `the buttress at (${x}, ${z})`).toBeLessThanOrEqual(66.2);
    }
    for (const [z] of S.rises.rows) for (let x: number = S.rises.x0; x <= S.rises.x1; x += 2) {
      expect(b.height(x, z), `the rises at (${x}, ${z})`).toBeGreaterThanOrEqual(65.0);
      expect(b.height(x, z), `the rises at (${x}, ${z})`).toBeLessThanOrEqual(69.0);
    }

    // WHAT STAYS
    for (const [name, r] of Object.entries(KEPT)) for (const [x, z] of vertices(r)) expect(b.height(x, z), `${name} at (${x}, ${z})`).toBe(a.height(x, z));
    const blades = (l: Level) => l.spawns.enemies.filter((e) => (LEG3.K3.ids as readonly number[]).includes(e.id));
    expect(blades(off), "the ambush's two blades").toHaveLength(2);
    expect(blades(on), "the ambush's two blades").toEqual(blades(off));
    for (const [x, z] of LEG3.K3.hides) expect(b.height(x, z), `the ground under the blade at (${x}, ${z})`).toBe(a.height(x, z));
    const runnable = (l: Level) => l.solids.filter((s) => s.tag === 'runnable' && s.box.min.z >= 404 && s.box.max.z <= 425);
    expect(runnable(off).length, "leg 3's runnable faces").toBeGreaterThan(0);
    expect(runnable(on), "leg 3's runnable faces").toEqual(runnable(off));
    expect(cleared!.structures, 'built pieces on its cells').toEqual([]);

    // ITS FACES. (the slot gorge's rim block is a declared cliff over this place already, and exempt from the blade rule: so both are read bare as well)
    const undeclared = (l: Level) => sheerFaces(l, reliefFeatures(RELIEF_OF.get(l)!).inFeature);
    const key = (f: { x: number; z: number }) => `(${f.x}, ${f.z})`;
    expect(RELIEF_OF.get(on)!.declared?.filter((q) => q === FACES), 'declared once').toHaveLength(1);
    expect((RELIEF_OF.get(off)!.declared ?? []).includes(FACES), 'declared with the edit off').toBe(false);
    expect(undeclared(on).map(key), 'undeclared faces').toEqual([]);
    const facesWere = new Set(sheerFaces(off, () => false).map(key));
    expect(sheerFaces(on, () => false).filter((f) => !facesWere.has(key(f)) && !inside(FACES.rect, f.x, f.z)).map(key), 'new faces outside its own rect').toEqual([]);
    const ribsWere = new Set(terrainRibs(off, () => false).map(key));
    const ribs = terrainRibs(on, () => false).filter((q) => !ribsWere.has(key(q)));
    console.log(`SWITCHBACK CLIFF seed ${seed}: ${cells} vertices; ${cleared!.solids.length} trees and rocks and ${cleared!.decor} plants gone; new blades ${ribs.length}`);
    expect(ribs.map((q) => `${key(q)} ${q.drop.toFixed(1)} m`), 'new blades, no exemption').toEqual([]);
  }, 600_000);
});
