// THE VALLEY ROUND THE TEMPLE GARDEN (`gardenValley.ts`), on the finished journey, seed 1, with `TEMPLE_COURT_GROUND_ON` and without:
//  1. THE KEEP-OUTS: the shaping alone, on a copy of the level without it, moves no vertex in any of them, nor the grid's edge; and on the finished level they stand at their heights;
//  2. THE PLAN: neither the north wall nor the east one is a board parallel to the garden's;
//  3. THE SECTION: rock on both ends of every face; bands with shoulders between them; three ranges, the last over 150 m; plants to look at only;
//  4. NO NEW BLADE (`terrainRibs`), with a control;
//  5. OFF AGAIN AFTER ON: the level is what it was, to the byte.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { Heightfield } from '../core/terrain';
import { buildJourney } from './ascent/journey';
import { applyGardenValley, dressGardenValley, GARDEN_VALLEY, GARDEN_VALLEY_KEEP, GARDEN_VALLEY_LAST, GARDEN_VALLEY_OF, gardenValleyKept, type GardenValleyRecord } from './gardenValley';
import { TEMPLE_COURT_GROUND_ON } from './palaceGround';
import { terrainRibs } from './relief';

const SHIPPED = TEMPLE_COURT_GROUND_ON.on;
let off: Level, on: Level, was: string, again: string, last: GardenValleyRecord, lift: number;
const built = (ground: boolean): Level => {
  TEMPLE_COURT_GROUND_ON.on = ground;
  return buildJourney(1);
};
const at = (l: Level, x: number, z: number) => Math.round((z - l.terrain.originZ) / l.terrain.cellSize) * l.terrain.cols + Math.round((x - l.terrain.originX) / l.terrain.cellSize);
/** a vertex's height, in the palace's own heights */
const h = (l: Level, x: number, z: number) => l.terrain.heights[at(l, x, z)] - lift;
const place = (l: Level, i: number): [number, number] => [l.terrain.originX + (i % l.terrain.cols) * l.terrain.cellSize, l.terrain.originZ + Math.floor(i / l.terrain.cols) * l.terrain.cellSize];
const range = (a: number, b: number) => Array.from({ length: Math.abs(b - a) / 2 + 1 }, (_, k) => a + 2 * k * Math.sign(b - a));
const span = (v: number[]) => Math.max(...v) - Math.min(...v);
/** rock bands along a line of heights: steep runs with a shoulder of two cells or more before each */
function bands(line: number[]): number {
  let n = 0, steep = false, flat = 9;
  for (let k = 1; k < line.length; k++) {
    const d = line[k] - line[k - 1];
    if (d > 4) {
      if (!steep && flat >= 2) n++;
      steep = true;
      flat = 0;
    } else if (d <= 3) (steep = false), flat++;
  }
  return n;
}

beforeAll(() => {
  try {
    off = built(false);
    was = JSON.stringify(off);
    on = built(true);
    last = structuredClone(GARDEN_VALLEY_LAST);
    again = JSON.stringify(built(false));
  } finally {
    TEMPLE_COURT_GROUND_ON.on = SHIPPED;
  }
  lift = Math.round(off.terrain.heights[at(off, -18, 908)] - 78);
}, 900_000);
afterAll(() => void (TEMPLE_COURT_GROUND_ON.on = SHIPPED));

describe('the valley round the temple garden, seed 1', () => {
  it('5. off again after on: byte for byte what it was', () => {
    expect(again === was).toBe(true);
    expect(GARDEN_VALLEY_OF.has(off), 'without the switch it never ran').toBe(false);
  });

  it('1. nothing moves in the keep-outs, nor on the edge the far fields join', () => {
    const copy: Level = { ...off, terrain: { ...off.terrain, heights: [...off.terrain.heights], paint: off.terrain.paint && [...off.terrain.paint] }, decor: [...off.decor] };
    const changed = applyGardenValley(copy);
    dressGardenValley(copy);
    expect(changed.length).toBeGreaterThan(5000);
    const { originX, originZ, cols, rows, cellSize } = off.terrain;
    const [x1, z1] = [originX + (cols - 1) * cellSize, originZ + (rows - 1) * cellSize];
    const moved: string[] = [];
    let kept = 0;
    for (let i = 0; i < off.terrain.heights.length; i++) {
      const [x, z] = place(off, i), edge = x <= originX || x >= x1 || z >= z1;
      if (!edge && !gardenValleyKept(x, z)) continue;
      kept++;
      if (copy.terrain.heights[i] !== off.terrain.heights[i] || copy.terrain.paint?.[i] !== off.terrain.paint?.[i]) moved.push(`(${x}, ${z})`);
    }
    expect(kept).toBeGreaterThan(5000);
    expect(moved.slice(0, 10)).toEqual([]);
    expect(copy.solids, 'no solid added or taken').toBe(off.solids);

    // (the list itself holds what was asked for)
    for (const [x, z] of [[-58, 860], [113, 899], [0, 832], [112, 874], [120, 886], [-66, 866], [-57, 880], [48, 822], [60, 832], [-34, 898], [24, 976], [0, 908], [84, 800], [82, 900], [88, 906]]) expect(gardenValleyKept(x, z), `(${x}, ${z})`).toBe(true);

    // (and on the finished level)
    const wrong: string[] = [];
    const level = (name: string, xs: number[], zs: number[], y: number) => { for (const x of xs) for (const z of zs) if (Math.abs(h(on, x, z) - y) > 0.05) wrong.push(`${name} (${x}, ${z}) at ${h(on, x, z).toFixed(2)}`); };
    level("the garden's floor", range(88, 110), range(836, 856), 68);
    level("spring's room", range(112, 120), range(874, 886), 68);
    level("winter's room", range(-66, -58), range(866, 880), 68);
    level("summer's room", range(48, 60), range(822, 832), 68);
    level('the forecourt', [-18, -10, 10, 18], [908, 916, 930], 78);
    level("the stair's cut", range(-6, 6), range(904, 912), 67.4);
    for (const q of GARDEN_VALLEY_KEEP.rounds)
      for (const x of range(2 * Math.ceil((q.x - q.r) / 2), 2 * Math.floor((q.x + q.r) / 2)))
        for (const z of range(2 * Math.ceil((q.z - q.r) / 2), 2 * Math.floor((q.z + q.r) / 2)))
          if (Math.hypot(x - q.x, z - q.z) <= q.r && h(on, x, z) !== h(off, x, z)) wrong.push(`${q.name} (${x}, ${z})`);
    expect(wrong.slice(0, 10)).toEqual([]);
    const outsideGarden = (c: (typeof on.checkpoints)[number]) =>
      !(c.pos.x >= -58 && c.pos.x <= 113 && c.pos.z >= 832 && c.pos.z <= 899) && Math.hypot(c.pos.x - 56, c.pos.z - 947) > 5;
    const cps = (l: typeof on) => l.checkpoints.filter(outsideGarden);
    const cpDiff = cps(on).flatMap((c, i) => {
      const o = cps(off)[i];
      return !o || c.id !== o.id || Math.hypot(c.pos.x - o.pos.x, c.pos.y - o.pos.y, c.pos.z - o.pos.z) > 1e-3
        ? [`#${c.id} (${c.pos.x.toFixed(1)},${c.pos.y.toFixed(1)},${c.pos.z.toFixed(1)}) vs #${o?.id} (${o?.pos.x.toFixed(1)},${o?.pos.y.toFixed(1)},${o?.pos.z.toFixed(1)})`]
        : [];
    });
    expect(cpDiff, 'every checkpoint outside the retired temple walk (cp 21) stands where it stood').toEqual([]);
  });

  it('2. the plan swings: spurs and gorges, no board', () => {
    const free = (x: number, z: number) => !gardenValleyKept(x, z);
    for (const z of range(906, 930)) expect(span(range(26, 146).filter((x) => free(x, z)).map((x) => h(on, x, z))), `the north wall along z ${z}`).toBeGreaterThan(12);
    for (const x of range(118, 140)) expect(span(range(838, 960).filter((z) => free(x, z)).map((z) => h(on, x, z))), `the east wall along x ${x}`).toBeGreaterThan(12);
    // (the foot, where the ground first stands 20 m over the garden: no 40 m of it run straight beside the wall)
    const north = range(62, 112).map((x) => range(900, 960).find((z) => h(on, x, z) >= 88) ?? 960);
    const east = range(838, 898).map((z) => range(114, 146).find((x) => h(on, x, z) >= 88) ?? 146);
    for (const [name, foot] of [['north', north], ['east', east]] as const)
      for (let k = 0; k + 20 < foot.length; k++) expect(span(foot.slice(k, k + 21)), `40 m of the ${name} foot from its vertex ${k}`).toBeGreaterThanOrEqual(6);
    // (the waterfall comes out of a cleft: rock over its spring on both sides)
    for (const x of [80, 90]) expect(h(on, x, 902), `beside the fall at x ${x}`).toBeGreaterThan(h(on, 86, 902) + 5);
  });

  it('3. bands and shoulders, rock on both ends of every face, three ranges, plants to look at', () => {
    const mine = new Set(GARDEN_VALLEY_OF.get(on)!.changed), t = on.terrain, paint = t.paint!;
    const bare: string[] = [];
    let faces = 0;
    for (const i of mine)
      for (const j of [i + 1, i - 1, i + t.cols, i - t.cols]) {
        if (Math.abs(t.heights[i] - t.heights[j]) <= GARDEN_VALLEY.face) continue;
        faces++;
        if (paint[i] !== 2) bare.push(`(${place(on, i)})`);
      }
    expect(faces).toBeGreaterThan(1000);
    expect(bare.slice(0, 10)).toEqual([]);
    expect([...mine].filter((i) => paint[i] === 0).length, 'snow on the shoulders').toBeGreaterThan(1000);

    const stepped = range(64, 140).filter((x) => bands(range(900, 980).map((z) => h(on, x, z))) >= 2).length;
    expect(stepped, 'columns of the north wall with two bands or more, of 39').toBeGreaterThan(30);

    const { foreground, midground, distant } = last.bands;
    for (const b of [foreground, midground, distant]) expect(b.vertices).toBeGreaterThan(300);
    expect(foreground.max).toBeGreaterThan(105);
    expect(midground.max).toBeGreaterThan(foreground.max);
    expect(distant.max).toBeGreaterThan(midground.max);
    for (const side of ['north', 'east', 'west'] as const) expect(last.ridges[side], `the ${side} massif`).toBeGreaterThanOrEqual(150);

    const plants = on.decor.filter((d) => d.tag === 'garden-valley'), hf = new Heightfield(t);
    // (two pines without room for a crown are left out, and the pieces after it clear a few more: 67 of 72 stand)
    expect(plants.length).toBeLessThanOrEqual(last.pines + last.boulders);
    expect(plants.length).toBeGreaterThanOrEqual(65);
    expect(plants.length).toBeLessThanOrEqual(80);
    const off0 = plants.filter((d) => (d.kind !== 'pine' && d.kind !== 'rock') || d.pos.y - lift < 94.5 || Math.abs(hf.height(d.pos.x, d.pos.z) - d.pos.y) > 0.5 || gardenValleyKept(d.pos.x, d.pos.z));
    expect(off0).toEqual([]);
    const others = new Set(on.decor.filter((d) => d.tag !== 'garden-valley').map((d) => d.id));
    expect(plants.filter((d) => others.has(d.id)).length, "a plant with another's number").toBe(0);
  });

  it('4. no new blade', () => {
    expect(last.blades).toBe(0);
    const mine = new Set(GARDEN_VALLEY_OF.get(on)!.changed), old = new Set(terrainRibs(off, () => false).map((q) => `${q.x},${q.z}`));
    const area = GARDEN_VALLEY.area;
    const found = (l: Level) => terrainRibs(l, (x, z) => z < area.z0 - 2 || (!mine.has(at(l, x, z)) && old.has(`${x},${z}`)) || (!mine.has(at(l, x, z)) && gardenValleyKept(x, z))).map((q) => `(${q.x}, ${q.z}) ${q.drop.toFixed(1)} m`);
    expect(found(on)).toEqual([]);
    // (the control: one vertex pulled up is found)
    const heights = [...on.terrain.heights];
    heights[at(on, 100, 940)] += 30;
    expect(found({ ...on, terrain: { ...on.terrain, heights } }).length).toBeGreaterThan(0);
  });
});
