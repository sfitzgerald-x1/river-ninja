import { expect, it } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { CLOSURE_OPTS, reachClosure } from './closure';
// THE CALIBRATION (the lead, the captain): two 30 m walls that meet corner to corner (the palace, 65a3d877, at (61.5, 788.6)). 6 cm of overlap, a bare
// touch and a 0.5 m gap hold; a real 1.0 m gap lets him through. On flat ground, and with the walls' feet HIGHER than the take-off, on a rise of 2.5 m
// (the way the first fix still let through); and walls that hang 2.5 m over flat ground are passed under.
const level = (gap: number, foot: number, rise: number): Level => {
  const s = (id: number, b: Solid['box']): Solid => ({ id, box: b, material: 'stone', tag: 'wall' }) as Solid;
  return { terrain: terrainFromFn(-40, -40, 1, 81, 81, (x) => (x < 4 ? rise : 0)), zones: [], rivers: [], decor: [], forts: [], checkpoints: [], spawns: { player: { x: 8.5, y: 0, z: -4.5 }, playerYaw: 0, enemies: [] },
    solids: [s(1, box3(-40, foot, -0.8, -gap, 30, 0)), s(2, box3(0, foot, 0, 1, 30, 40))] } as unknown as Level;
};
const CASES: [string, number, number, number, boolean][] = [];
for (const [where, foot, rise] of [['flat', -1, 0], ['feet above the take-off', 2, 2.5]] as const) for (const [gap, through] of [[-0.06, false], [0, false], [0.5, false], [1, true]] as const) CASES.push([where, gap, foot, rise, through]);
CASES.push(['hanging 2.5 m over the ground', 0, 2.5, 0, true]);
for (const [where, gap, foot, rise, through] of CASES) it(`${where}, ${gap} m between them: ${through ? 'through' : 'closed'}`, () => {
  CLOSURE_OPTS.phase = 'never';
  const cl = reachClosure(level(gap, foot, rise), { x0: -20, z0: -20, x1: 20, z1: 20 }, [{ x: 8.5, y: 0, z: -4.5 }], [], { exact: true });
  CLOSURE_OPTS.phase = 'auto';
  expect(cl.nodes.some((n, i) => cl.reached[i] && n.x > 2 && n.z > 1), 'he moves at all').toBe(true);
  const got = cl.nodes.findIndex((n, i) => cl.reached[i] && n.x < -1 && n.z > 1);
  if (got >= 0 && !through) { const w: string[] = []; for (let k = got; k >= 0; k = cl.parent[k]) { const n = cl.nodes[k]; w.unshift(`(${n.x.toFixed(2)}, ${n.y.toFixed(2)}, ${n.z.toFixed(2)})${n.solid ? ` on ${n.solid.id}` : ''}`); } console.log(`CORNER ${where} ${gap}: ${w.slice(-6).join(' -> ')} || ${cl.chain(got).slice(-4).join(' -> ')}`); }
  expect(got >= 0).toBe(through);
});

// THE BARRED HALL (the Shogun's, 65a3d877): an 8.6 m hall with a slab over it, a doorway 10 m wide under a lintel, its bar 1 m before it, as high as the lintel's
// underside. Open he walks in and flies in; barred nobody comes in, not off the bar's top, not from a rock higher than the roof
const hall = (rock: boolean): Level => {
  let id = 1;
  const s = (tag: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Solid => ({ id: id++, box: box3(x0, y0, z0, x1, y1, z1), material: 'stone', tag }) as Solid;
  return { terrain: terrainFromFn(-60, -60, 1, 121, 121, () => 0), zones: [], rivers: [], decor: [], forts: [], checkpoints: [], spawns: { player: { x: 0, y: 0, z: -15 }, playerYaw: 0, enemies: [] },
    solids: [s('wall', -19, -1, 0, -5, 8.6, 1), s('wall', 5, -1, 0, 19, 8.6, 1), s('beam', -5, 6, 0, 5, 8.6, 1), s('wall', -19, -1, 25, 19, 8.6, 26), s('wall', -19, -1, 1, -18, 8.6, 25), s('wall', 18, -1, 1, 19, 8.6, 25), s('roof', -19, 8.6, 0, 19, 9.2, 26), ...(rock ? [s('rock', 6, -1, -26, 12, 9.5, -20)] : [])] } as unknown as Level;
};
for (const rock of [false, true]) for (const barred of [false, true]) it(`a hall from ${rock ? 'a rock over its roof' : 'the ground'}, ${barred ? 'barred: closed' : 'open: in'}`, () => {
  CLOSURE_OPTS.phase = 'always';
  (globalThis as { BARS_SLIDE?: boolean }).BARS_SLIDE = true;
  const cl = reachClosure(hall(rock), { x0: -40, z0: -40, x1: 40, z1: 40 }, [rock ? { x: 9.5, y: 9.5, z: -22.5 } : { x: 0.5, y: 0, z: -15.5 }], barred ? [box3(-5, 0, -1, 5, 6, 0)] : [], { exact: true });
  CLOSURE_OPTS.phase = 'auto';
  const got = cl.nodes.findIndex((n, i) => cl.reached[i] && n.y < 5 && Math.abs(n.x) < 17 && n.z > 1.5 && n.z < 24.5);
  if (got >= 0 && barred) console.log(`CORNER hall ${rock}: ${cl.chain(got).slice(-4).join(' -> ')}`);
  expect(got >= 0).toBe(!barred);
});

// A ROUND POST STATED AS A LONG BOX (gate 1 of the palace, 65a3d877): an opening 2.4 m wide between two high walls, a post in it stated 2.4 x 0.6 m. Round it is
// 0.6 m thick and leaves 0.9 m on either side: he gets through. As a real box it fills the opening
for (const round of [true, false]) it(`a post stated 2.4 m wide in a 2.4 m opening, ${round ? 'round: through' : 'square: closed'}`, () => {
  let id = 1;
  const s = (x0: number, z0: number, x1: number, z1: number, o: object = {}): Solid => ({ id: id++, box: box3(x0, -1, z0, x1, 20, z1), material: 'stone', tag: 'wall', ...o }) as Solid;
  const L = { terrain: terrainFromFn(-60, -60, 1, 121, 121, () => 0), zones: [], rivers: [], decor: [], forts: [], checkpoints: [], spawns: { player: { x: 0, y: 0, z: -8 }, playerYaw: 0, enemies: [] },
    solids: [s(-60, 0, -1.2, 0.6), s(1.2, 0, 60, 0.6), s(-1.2, 0, 1.2, 0.6, round ? { shape: 'cylinder' } : {})] } as unknown as Level;
  CLOSURE_OPTS.phase = 'never';
  const cl = reachClosure(L, { x0: -30, z0: -30, x1: 30, z1: 30 }, [{ x: 0.5, y: 0, z: -8.5 }], [], { exact: true });
  CLOSURE_OPTS.phase = 'auto';
  expect(cl.nodes.some((n, i) => cl.reached[i] && n.z > 2)).toBe(round);
});
