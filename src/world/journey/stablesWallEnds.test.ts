// NOBODY GETS ROUND THE FORTRESS WALL (the captain, 2026-12-23: the wall ends at a hill on either side, and whoever stood up there came down behind it, past all
// four gatekeepers). The reach closure on the finished level, with every ability, gate 20 shut:
//  - from the road, the yard, the Stables shrine, the lookout and the maze, from every shrine and exit back to the Hollow Ronin's fort, AND set down on the heights
//    at the valley's west edge (he gets up there from the yard), it reaches no place behind the wall and none on the hills beside its two ends. The high ground of
//    the west runs on to the south past the Ronin's fort and is one with the hill at the wall's end: whoever got up onto it there would come round the wall;
//  - THE CONTROL: with the gate open it does get behind the wall.
// Not in the closure: a bounce off an enemy, and whoever starts south of z 330 (the arena audit's and the movement audit's own searches).
import { describe, expect, it } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { CLOSURE_OPTS, reachClosure } from '../ascent/closure';
import { buildJourney } from '../ascent/journey';
import { longForm } from './mode';

const SEEDS = longForm() ? [1, 2, 3] : [1];
/** the road, the yard, the shrine, the lookout, three places in the maze; the western heights */
const STARTS: [number, number][] = [[12, 697], [24, 722], [-6, 688], [54, 658.2], [22, 563], [0, 600], [-40, 630], [-65.5, 638.5]];

describe('the fortress wall has no way round it', () => {
  it.each(SEEDS)('seed %i: gate 20 shut, nobody gets behind the wall or onto the hills beside its ends', { timeout: 1_800_000 }, (seed) => {
    const L = buildJourney(seed), hf = new Heightfield(L.terrain);
    const gate = L.barredGates!.find((g) => g.id === 20)!;
    const wall = L.solids.filter((s) => s.tag === 'curtain' || s.tag === 'g0-gatehouse' || s.tag === 'water-gate').map((s) => s.box);
    const x0 = Math.min(...wall.map((b) => b.min.x)), x1 = Math.max(...wall.map((b) => b.max.x)), z0 = Math.min(...wall.map((b) => b.min.z)), z1 = Math.max(...wall.map((b) => b.max.z));
    const top = Math.max(...wall.map((b) => b.max.y));
    const dom = { x0: -140, z0: 330, x1: 150, z1: 800 };
    const back = L.checkpoints.filter((c) => c.pos.z > 335 && c.pos.z < 700).map((c) => ({ ...c.pos }));
    expect(back.length).toBeGreaterThan(4);
    const starts = [...STARTS.map(([x, z]) => ({ x, z, y: hf.height(x, z) })), ...back];
    const look = (doors: typeof gate.bar) => {
      // (with Phase everywhere: he may go back south with it)
      const was = CLOSURE_OPTS.phase, wasSlide = CLOSURE_OPTS.slideTops;
      CLOSURE_OPTS.phase = 'always';
      // Do not stand on shedding tops (specifically winter-find-wall #-3402 & rock-face-cap #5797/#5830: flown by Movement Audit on bf5ea0d9d, shuriken704EastCap.test.ts / sh860_run.txt, 0/3,000 with Berserk + Phase + fire + roll + wall runs, 4.66 m margin under cap #5797, control 5/500). Move to slideTops:'touch' once 'touch' lands on main.
      CLOSURE_OPTS.slideTops = 'none';
      let cl: ReturnType<typeof reachClosure>;
      try { cl = reachClosure(L, dom, starts, [...doors]); } finally { CLOSURE_OPTS.phase = was; CLOSURE_OPTS.slideTops = wasSlide; }
      const got = cl.nodes.map((n, i) => ({ ...n, i })).filter((n) => cl.reached[n.i]);
      /** the hills beside the wall's ends: as high as its top or nearly, up to 50 m before it */
      const hill = (n: { x: number; y: number; z: number }) => (n.x < x0 + 3 || n.x > x1 - 3) && n.z > z0 - 50 && n.z <= z1 && n.y > top - 5;
      return { cl, got, behind: got.filter((n) => n.z > z1 + 0.5), hills: got.filter(hill), places: cl.nodes.filter(hill) };
    };
    const shut = look(gate.bar);
    const way = (n?: { i: number }) => (n ? `\n${shut.cl.chain(n.i).join('\n')}` : '');
    for (const side of [-1, 1]) expect(shut.places.filter((n) => Math.sign(n.x - (x0 + x1) / 2) === side).length, side < 0 ? 'the west hill' : 'the east hill').toBeGreaterThan(50);
    expect(shut.got.some((n) => n.x < -60 && n.z < 645 && n.y > 95), 'the western heights are one of the starts').toBe(true);
    console.log(`WALL ENDS seed ${seed}: the wall x ${x0} … ${x1}, top ${top}; ${shut.got.length} places reached, ${shut.behind.length} behind it, ${shut.hills.length} of ${shut.places.length} on the hills beside its ends; the highest within 50 m of it ${Math.max(...shut.got.filter((n) => n.z > z0 - 50).map((n) => n.y)).toFixed(1)}`);
    expect(shut.behind.length, `behind the wall${way(shut.behind[0])}`).toBe(0);
    expect(shut.hills.length, `on a hill beside the wall's end${way(shut.hills[0])}`).toBe(0);
    if (seed === 1) expect(look([]).behind.length, 'the control: the gate open').toBeGreaterThan(100);
  });
});
