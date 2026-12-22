// A TOP THAT SHEDS HIM IS TOUCHED, NOT STOOD ON (`CLOSURE_OPTS.slideTops` 'touch' in closure.ts): from the first such cap he touches to the next ground he has ONE
// flight's reach, however many caps he touches on the way. Pads 3 × 3 m over a pit nobody lives in, all at one height. No distance is
// written down here: `F` is the widest gap in whole metres the search itself crosses in one flight, and every gap is a part of it.
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { CLOSURE_OPTS, reachClosure, type Closure } from './closure';

type Mode = typeof CLOSURE_OPTS.slideTops;
/** its tag, the low corner of its top (x, z), and whether it sheds him */
interface Pad { tag: string; x: number; z: number; cap: boolean; up?: number }
const W = 3;
/** pads one after the other along z, `gap` m of air before each; a tag 'c…' is a cap. (Corners on the half metre and gaps of whole metres: every
 *  pad has its places at the same spots, so that a gap of g m costs the same share of a flight everywhere) */
const row = (...list: [tag: string, gap: number][]): Pad[] => {
  let z = -W - 0.5;
  return list.map(([tag, gap]) => ({ tag, x: -1.5, z: (z += W + gap), cap: tag.startsWith('c') }));
};
/** the search over these pads, from the first one (or the one named) */
const search = (pads: Pad[], slideTops: Mode, from = pads[0].tag): Closure => {
  const level: Level = {
    ...makeTestLevel(), terrain: terrainFromFn(-80, -80, 4, 61, 121, () => -40), rivers: [], zones: [{ id: 1, kind: 'killVolume', box: box3(-80, -60, -80, 160, -30, 400) }], checkpoints: [], forts: [], decor: [],
    solids: pads.map((p, i) => ({ id: i + 1, box: box3(p.x, 10, p.z, p.x + W, 20 + (p.up ?? 0), p.z + W), material: 'stone' as const, tag: p.tag, ...(p.cap ? { slideTop: true } : {}) })),
  };
  const dom = { x0: -4, z0: -4, x1: Math.ceil(Math.max(...pads.map((p) => p.x)) + W + 2), z1: Math.ceil(Math.max(...pads.map((p) => p.z)) + W + 2) };
  const s = pads.find((p) => p.tag === from)!;
  const was = CLOSURE_OPTS.slideTops;
  CLOSURE_OPTS.slideTops = slideTops;
  try {
    return reachClosure(level, dom, [{ x: s.x + W / 2, y: 20, z: s.z + W / 2 }], [], { exact: true });
  } finally {
    CLOSURE_OPTS.slideTops = was;
  }
};
const at = (cl: Closure, tag: string): number[] => cl.nodes.flatMap((n, i) => (n.solid?.tag === tag ? [i] : []));
const stands = (cl: Closure, tag: string): boolean => at(cl, tag).some((i) => cl.reached[i]);
const touches = (cl: Closure, tag: string): boolean => at(cl, tag).some((i) => cl.touched[i]);
const tagsOf = (list: { solid: { tag?: string } | null }[]) => [...new Set(list.map((n) => n.solid?.tag))].sort();

/** the widest gap (whole m) one flight crosses from pad to pad */
const F = (() => {
  let g = 1;
  while (g < 150 && stands(search(row(['near', 0], ['far', g + 1]), 'touch'), 'far')) g++;
  return g;
})();
const part = (q: number) => Math.round(q * F);

/** one cap halfway over a gap too wide for one flight */
const halfway = row(['near', 0], ['c1', part(0.6)], ['far', part(0.6)]);
/** three caps, every hop 0.85 of a flight */
const three = row(['near', 0], ['c1', part(0.85)], ['c2', part(0.85)], ['c3', part(0.85)], ['far', part(0.85)]);
/** two caps, and from the first to `far` over the second all but the whole of one flight: `far` then leads back to c2 with nothing spent */
const half = Math.floor((F - 1) / 2);
const back = row(['near', 0], ['c1', part(0.6)], ['c2', half], ['far', F - 1 - half]);

describe('a slide-off top in the reach search', () => {
  it('the flight measured here is one the rows can be built from', () => {
    expect(F).toBeGreaterThan(20); // (shorter, and `side` below would be in reach of `far` itself)
    expect(F).toBeLessThan(150);
    expect(CLOSURE_OPTS.slideTops, 'the search’s own answer').toBe('touch');
  });

  it('one cap halfway over a gap wider than one flight: touched and flown on from, it carries him over', () => {
    expect(stands(search(halfway.filter((p) => !p.cap), 'touch'), 'far'), 'without the cap').toBe(false);
    expect(stands(search(halfway, 'none'), 'far')).toBe(false);
    expect(stands(search(halfway, 'touch'), 'far')).toBe(true);
    expect(stands(search(halfway, 'stand'), 'far')).toBe(true);
  });

  it('three caps in a row, each hop 0.85 of a flight: only one who could stand on them comes over', () => {
    expect(stands(search(three, 'stand'), 'far')).toBe(true);
    const cl = search(three, 'touch');
    expect(stands(cl, 'far')).toBe(false);
    // (the second he still comes to, with 0.85 of the flight spent; from there no hop is left, over any line)
    expect(['c1', 'c2', 'c3'].map((t) => touches(cl, t))).toEqual([true, true, false]);
    const c3 = three[3].z;
    expect(cl.hopsOver((n) => n.z < c3)).toEqual([]);
  });

  it('the cap is touched, not reached; the way to the far side leads over it', () => {
    const cl = search(halfway, 'touch');
    expect(touches(cl, 'c1')).toBe(true);
    expect(stands(cl, 'c1')).toBe(false);
    const far = at(cl, 'far').filter((i) => cl.reached[i]);
    expect(far.length).toBeGreaterThan(0);
    for (const i of far) {
      const way = cl.route(i).map((n) => n.solid?.tag);
      expect(way[0]).toBe('near');
      expect(way).toContain('c1');
      expect(way[way.length - 1]).toBe('far');
    }
    // (and the hop over the last gap is the cap's, in both lists; nobody walks on it)
    const z = halfway[2].z;
    expect(tagsOf(cl.hopsOver((n) => n.z < z).map((i) => cl.nodes[i]))).toEqual(['c1']);
    expect(tagsOf(cl.takeOffs((n) => n.z < z))).toEqual(['c1']);
    expect(cl.walkFrom([{ x: 0, y: 20, z: halfway[1].z + W / 2 }])).toEqual([]);
  });

  it('ground past a cap that leads back to the same cap: every way ends', () => {
    // (`side`, beside c2: too far for what is left at c2 on the way out, in reach once he has stood on `far` and come back to c2)
    const side: Pad = { tag: 'side', x: 1.5 + F - 1, z: back[2].z, cap: false };
    const cl = search([...back, side], 'touch');
    expect(stands(cl, 'far')).toBe(true);
    expect(stands(cl, 'side'), 'c2 counts again with less spent').toBe(true);
    expect(stands(search([back[3], side], 'touch', 'far'), 'side'), 'not from `far` itself').toBe(false);
    expect(stands(search([...back.slice(0, 3), side], 'touch'), 'side'), 'nor without `far`').toBe(false);
    cl.nodes.forEach((_, i) => {
      if (!cl.reached[i] && !cl.touched[i]) return;
      // (counted by hand first: over a circle `route` itself would never come back)
      let steps = 0;
      for (let k = i; k >= 0 && steps <= cl.nodes.length; k = cl.parent[k]) steps++;
      expect(steps).toBeLessThanOrEqual(cl.nodes.length);
      expect(cl.route(i)).toHaveLength(steps);
      expect(cl.chain(i)).toHaveLength(Math.min(steps, 60));
    });
  });

  it('caps one above the other are no ladder: from a cap one double jump lifts him, once', () => {
    // (4 m apart and each 4 m higher than the last; the last two rises together are more than one flight has)
    const stair = row(['near', 0], ['c1', 4], ['c2', 4], ['c3', 4], ['far', 4]).map((p, i) => ({ ...p, up: 4 * i }));
    expect(stands(search(stair, 'stand'), 'far')).toBe(true);
    const cl = search(stair, 'touch');
    expect(['c1', 'c2', 'c3'].map((t) => touches(cl, t))).toEqual([true, true, false]);
    expect(stands(cl, 'far')).toBe(false);
  });

  it('without the flag the three modes reach the same places', () => {
    for (const pads of [halfway, three, back]) {
      const plain = pads.map((p) => ({ ...p, cap: false }));
      const [stand, none, touch] = (['stand', 'none', 'touch'] as const).map((m) => search(plain, m));
      expect(stands(stand, 'far')).toBe(true);
      expect(Array.from(none.reached)).toEqual(Array.from(stand.reached));
      expect(Array.from(touch.reached)).toEqual(Array.from(stand.reached));
      expect(touch.touched.some((q) => q === 1)).toBe(false);
    }
  });
});
