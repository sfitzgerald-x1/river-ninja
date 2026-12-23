import { describe, expect, it } from 'vitest';
import type { Level, Solid } from './contract';
import { box3, Rng, type Box3, type Vec3 } from './math';
import { PhysicsWorld } from './physics';
import { Heightfield, terrainFromFn } from './terrain';
import { FLOOR_SLACK, WALK_CELL, WalkAreas, type PackedWalks } from './walkAreas';

// flat ground at 0, searched over x, z −12..12
const FIELD = box3(-12, -2, -12, 12, 12, 12);
type Block = Box3 | [Box3, Partial<Solid>];
function world(blocks: Block[]): PhysicsWorld {
  const solids = blocks.map((b, i): Solid => ({ id: i + 1, material: 'stone', ...(Array.isArray(b) ? { box: b[0], ...b[1] } : { box: b }) }));
  return new PhysicsWorld({ terrain: terrainFromFn(-60, -60, 2, 61, 61, () => 0), solids, zones: [], rivers: [], bounds: box3(-60, -20, -60, 60, 60, 60) } as unknown as Level);
}
const search = (...blocks: Block[]) => new WalkAreas(world(blocks), [FIELD]);
/** Can a body get from one place to the other? Both must be places to stand. */
function joined(w: WalkAreas, a: Vec3, b: Vec3): boolean {
  const from = w.at(a);
  const to = w.at(b);
  expect(from.length, `a place to stand at ${JSON.stringify(a)}`).toBeGreaterThan(0);
  expect(to.length, `a place to stand at ${JSON.stringify(b)}`).toBeGreaterThan(0);
  return from.some((k) => to.includes(k));
}
const at = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const GROUND = at(-8, 0, -8);

describe('what is one area', () => {
  it('stairs lead up to a landing that is too high for a jump', () => {
    const landing = box3(-1, 0, 2.4, 1, 1.8, 5);
    const flight = Array.from({ length: 6 }, (_, i) => box3(-1, 0, i * 0.4, 1, 0.3 * (i + 1), (i + 1) * 0.4));
    expect(joined(search(landing), GROUND, at(0, 1.8, 4))).toBe(false);
    expect(joined(search(landing, ...flight), GROUND, at(0, 1.8, 4))).toBe(true);
  });

  it('a hop of 1.2 m, wherever the block lies on the grid', () => {
    for (let s = 0; s < 0.6; s += 0.05) expect(joined(search(box3(s, 0, s, 2 + s, 1.2, 2 + s)), GROUND, at(1 + s, 1.2, 1 + s)), `shift ${s}`).toBe(true);
  });

  it('a wall parts two rooms, thick or thin; a doorway in it joins them', () => {
    for (const thick of [0.05, 0.5]) {
      const [west, east] = [at(-5, 0, 0), at(5, 0, 0)];
      expect(joined(search(box3(0, 0, -12, thick, 4, 12)), west, east), `${thick} m`).toBe(false);
      expect(joined(search(box3(0, 0, -12, thick, 4, 3), box3(0, 0, 4.2, thick, 4, 12)), west, east), `${thick} m`).toBe(true);
    }
  });

  it('a drop of 5 m joins nothing: two areas; with a face to climb, one', () => {
    const cliff = box3(0, -1, -12, 12, 5, 12);
    expect(joined(search(cliff), GROUND, at(6, 5, 0))).toBe(false);
    expect(joined(search([cliff, { climbable: true }]), GROUND, at(6, 5, 0))).toBe(true);
    // (nobody climbs a cap that sheds him, nor past a roof that reaches out over his head)
    expect(search([cliff, { climbable: true, slideTop: true }]).at(at(6, 5, 0))).toEqual([]);
    expect(joined(search([cliff, { climbable: true }], box3(-2, 3, -12, 0, 3.3, 12)), GROUND, at(6, 5, 0))).toBe(false);
  });

  it('a round trunk that can be climbed joins the ground with its top', () => {
    const trunk = box3(-1, 0, -1, 1, 6, 1);
    expect(joined(search([trunk, { shape: 'cylinder' }]), GROUND, at(0, 6, 0))).toBe(false);
    expect(joined(search([trunk, { shape: 'cylinder', climbable: true }]), GROUND, at(0, 6, 0))).toBe(true);
  });

  it('two floors above each other are two areas', () => {
    expect(joined(search(box3(-4, 3, -4, 4, 3.3, 4)), at(0, 0, 0), at(0, 3.3, 0))).toBe(false);
  });
});

describe('what was searched', () => {
  it('boxes that overlap are one ground, boxes far apart are not, and between them nothing is known', () => {
    const w = new WalkAreas(world([]), [box3(-30, -2, -5, -10, 5, 5), box3(-15, -2, -5, 5, 5, 5), box3(30, -2, -5, 40, 5, 5)]);
    expect(joined(w, at(-25, 0, 0), at(0, 0, 0))).toBe(true);
    expect(joined(w, at(0, 0, 0), at(35, 0, 0))).toBe(false);
    expect([at(-25, 0, 0), at(0, 40, 0), at(35, 0, 0), at(15, 0, 0), at(0, 0, 9)].map((p) => w.covers(p))).toEqual([true, true, true, false, false]);
    expect(w.at(at(15, 0, 0))).toEqual([]);
    expect(w.inside(box3(-28, -0.5, -4, 3, 0.5, 4))).toEqual(w.at(at(0, 0, 0)));
  });
});

describe('packed', () => {
  /** Rolling ground with a scarp at x ≈ −10; stairs, a block, a floor above the ground, a face to climb, and a bar. */
  function hills(): PhysicsWorld {
    const terrain = terrainFromFn(-60, -60, 2, 61, 61, (x, z) => 1.5 * Math.sin(x / 4) + 0.3 * Math.cos(z / 3) + (x < -9 ? 4 : 0));
    const flight = Array.from({ length: 6 }, (_, i) => box3(-1, -3, i * 0.4, 1, 0.3 * (i + 1), (i + 1) * 0.4));
    const boxes: Block[] = [...flight, box3(-1, -3, 2.4, 1, 1.8, 5), box3(4, -3, -9, 6, 2.7, -7), box3(-6, 4, -8, 1, 4.3, -2), [box3(3, -3, 4, 9, 7, 9), { climbable: true }]];
    const solids = boxes.map((b, i): Solid => ({ id: i + 1, material: 'stone', ...(Array.isArray(b) ? { box: b[0], ...b[1] } : { box: b }) }));
    const ph = new PhysicsWorld({ terrain, solids, zones: [], rivers: [], bounds: box3(-60, -20, -60, 60, 60, 60) } as unknown as Level);
    ph.setDynamicSolids([{ id: 900, material: 'wood', box: box3(-8, -3, 4, -4, 3, 4.5), slideTop: true }]);
    return ph;
  }

  it('answers as the searched one does, at every place found, between the cells, above, below and outside', () => {
    const ph = hills();
    // (the first two overlap, so their grid has corners that nobody searched; the third is far off)
    const one = new WalkAreas(ph, [FIELD, box3(8, -4, 8, 18, 12, 18), box3(30, -4, -5, 40, 6, 5)]);
    const data = JSON.parse(JSON.stringify(one.pack())) as PackedWalks;
    const two = WalkAreas.unpack(data, new Heightfield(JSON.parse(JSON.stringify(ph.terrain.data)) as Level['terrain']));
    expect(two.count).toBe(one.count);
    expect(two['grids']).toEqual(one['grids']); // (every height bit for bit)
    expect(two.pack()).toEqual(data);

    const wrong: string[] = [];
    let [places, stacked, empty, unsearched] = [0, 0, 0, 0];
    const ask = (p: Vec3) => {
      const b = box3(p.x - 0.7, p.y - 0.3, p.z - 0.7, p.x + 0.7, p.y + 0.3, p.z + 0.7);
      const say = (w: WalkAreas) => JSON.stringify([w.at(p), w.covers(p), w.inside(b)]);
      if (say(one) !== say(two)) wrong.push(`${JSON.stringify(p)}: ${say(one)}, unpacked ${say(two)}`);
    };
    expect(one['grids']).toHaveLength(2);
    for (const g of one['grids'])
      for (let c = 0; c < g.nx * g.nz; c++) {
        const x = g.x0 + ((c % g.nx) + 0.5) * WALK_CELL;
        const z = g.z0 + (Math.floor(c / g.nx) + 0.5) * WALK_CELL;
        const ys = [...g.y.slice(g.start[c], g.start[c + 1])];
        places += ys.length;
        if (ys.length > 1) stacked++;
        if (!g.on[c]) unsearched++;
        else if (!ys.length) empty++;
        for (const y of ys.length ? ys : [0])
          for (const dy of [0, FLOOR_SLACK / 2, FLOOR_SLACK + 0.1, -FLOOR_SLACK - 0.1]) {
            ask({ x, y: y + dy, z });
            ask({ x: x + WALK_CELL / 2, y: y + dy, z: z + WALK_CELL / 2 });
          }
      }
    for (const p of [at(-12.5, 0, 0), at(-40, 0, 0), at(24, 0, 0), at(35, 0, 5.4), at(0, 40, 0), at(0, -40, 0), at(16, 0, -5)]) ask(p);
    expect(wrong).toEqual([]);
    for (const b of [FIELD, box3(-60, -20, -60, 60, 60, 60), box3(50, 0, 50, 55, 5, 55)]) expect(two.inside(b)).toEqual(one.inside(b));
    // (the world has what the row is about)
    for (const n of [places, stacked, empty, unsearched]) expect(n).toBeGreaterThan(0);
  });
});

describe('symmetry', () => {
  // (the area numbers alone would hide a one-way link, since whoever is flooded first names the other: the same field turned
  // round is flooded from its other end, so there such a link would show)
  it('on a random field of blocks, joined one way is joined the other way, from whichever end the search starts', () => {
    const rng = new Rng(7);
    const blocks: [Box3, Partial<Solid>][] = Array.from({ length: 34 }, () => {
      const [x, z, w, d] = [rng.range(-6, 5), rng.range(-6, 5), rng.range(0.3, 2.5), rng.range(0.3, 2.5)];
      return [box3(x, 0, z, x + w, rng.range(0.2, 5), z + d), { climbable: rng.chance(0.15) }];
    });
    const turned = blocks.map(([b, o]): [Box3, Partial<Solid>] => [box3(-b.max.x, b.min.y, -b.max.z, -b.min.x, b.max.y, -b.min.z), o]);
    const area = box3(-6, -2, -6, 6, 12, 6);
    const ph = world(blocks);
    const one = new WalkAreas(ph, [area]);
    const two = new WalkAreas(world(turned), [area]);
    const places: { one: number[]; two: number[] }[] = [];
    const n = Math.round(12 / WALK_CELL);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        // (a little off the cell's centre, so that no other centre lies exactly at the end of the slack)
        const p = { x: -6 + (i + 0.5) * WALK_CELL + 0.05, y: 0, z: -6 + (j + 0.5) * WALK_CELL + 0.07 };
        p.y = ph.groundHeight(p.x, p.z).y;
        places.push({ one: one.at(p), two: two.at({ x: -p.x, y: p.y, z: -p.z }) });
      }
    const meet = (a: number[], b: number[]) => a.some((k) => b.includes(k));
    let pairs = 0;
    let together = 0;
    let wrong = 0;
    for (const a of places)
      for (const b of places) {
        if (!a.one.length || !b.one.length) continue;
        pairs++;
        const there = meet(a.one, b.one);
        if (there) together++;
        if (there !== meet(b.one, a.one) || there !== meet(b.two, a.two)) wrong++;
      }
    expect(wrong).toBe(0);
    expect(together).toBeGreaterThan(0);
    expect(together).toBeLessThan(pairs); // (the field has places that are cut off)
  });
});
