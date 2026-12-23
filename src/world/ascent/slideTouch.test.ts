// A TOP THAT SHEDS HIM IS TOUCHED, NOT STOOD ON (`CLOSURE_OPTS.slideTops` 'touch' in closure.ts): from the ground he takes off from to the next ground he has
// ONE flight, in length and in height, however many caps he touches on the way. Pads 3 × 3 m over a pit nobody lives in, at one height where a row
// says nothing else. No distance is written down here: `F` is the widest gap in whole metres the search itself crosses in one flight, and the gaps
// are parts of it, or come from the exported tables. (A gap of g m counts g + 0.5 m: he takes off from a place up to 1 m inside the edge, less half a cell.)
import { describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { airAcross, CLOSURE_OPTS, REACH, reachClosure, type Closure } from './closure';

type Mode = typeof CLOSURE_OPTS.slideTops;
/** its tag, the low corner of its top (x, z), whether it sheds him, how much higher than the first it is, and its width along x and depth along z where they are not W */
interface Pad { tag: string; x: number; z: number; cap: boolean; up?: number; wide?: number; deep?: number }
const W = 3;
/** pads one after the other along z, `gap` m of air before each; a tag 'c…' is a cap. (Corners on the half metre and gaps of whole metres: every
 *  pad has its places at the same spots, so that a gap of g m costs the same length everywhere) */
const row = (...list: [tag: string, gap: number][]): Pad[] => {
  let z = -W - 0.5;
  return list.map(([tag, gap]) => ({ tag, x: -1.5, z: (z += W + gap), cap: tag.startsWith('c') }));
};
/** the search over these pads, from the first one (or the one named) */
const search = (pads: Pad[], slideTops: Mode, from = pads[0].tag): Closure => {
  const level: Level = {
    ...makeTestLevel(), terrain: terrainFromFn(-80, -80, 4, 61, 121, () => -40), rivers: [], zones: [{ id: 1, kind: 'killVolume', box: box3(-80, -60, -80, 160, -30, 400) }], checkpoints: [], forts: [], decor: [],
    solids: pads.map((p, i) => ({ id: i + 1, box: box3(p.x, 10 + Math.min(0, p.up ?? 0), p.z, p.x + (p.wide ?? W), 20 + (p.up ?? 0), p.z + (p.deep ?? W)), material: 'stone' as const, tag: p.tag, ...(p.cap ? { slideTop: true } : {}) })),
  };
  const dom = { x0: -4, z0: -4, x1: Math.ceil(Math.max(...pads.map((p) => p.x + (p.wide ?? W))) + 2), z1: Math.ceil(Math.max(...pads.map((p) => p.z)) + W + 2) };
  const s = pads.find((p) => p.tag === from)!;
  const was = CLOSURE_OPTS.slideTops;
  CLOSURE_OPTS.slideTops = slideTops;
  try {
    return reachClosure(level, dom, [{ x: s.x + (s.wide ?? W) / 2, y: 20, z: s.z + (s.deep ?? W) / 2 }], [], { exact: true });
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

/** what the gaps of a way over one cap or two may come to for the whole to be one flight (each gap counts half a metre more) */
const WHOLE = F - 1;
const half = Math.floor(WHOLE / 2);
/** one cap halfway over a gap too wide for one flight: too wide by no more than the cap itself, along which he slides for nothing */
const halfway = row(['near', 0], ['c1', half], ['far', WHOLE - half]);
/** three caps, every hop 0.45 of a flight: two of them are one flight, three are not */
const three = row(['near', 0], ['c1', part(0.45)], ['c2', part(0.45)], ['c3', part(0.45)], ['far', part(0.45)]);
/** two caps, and over both to `far` all but the whole of one flight; `far` then leads back to c2 with little spent. c2 is so wide along x that what lies
 *  off its other end is out of reach of `far` itself */
const last = part(0.2);
const first = Math.floor((WHOLE - last) / 2);
const back = row(['near', 0], ['c1', first], ['c2', WHOLE - last - first], ['far', last]).map((p) => (p.tag === 'c2' ? { ...p, wide: W + last + 1 } : p));
/** (`side`, off that end of c2: too far for what is left at c2 on the way out, in reach once he has stood on `far` and come back to c2) */
const side: Pad = { tag: 'side', x: back[2].x + back[2].wide! + F - last, z: back[2].z, cap: false };
/** caps one above the other: two rises are less than one flight has, three are more */
const RISE = Math.floor(REACH.up / 2);
const stair = row(['near', 0], ['c1', 4], ['c2', 4], ['c3', 4], ['far', 4]).map((p, i) => ({ ...p, up: RISE * i }));
/** one cap between two long hops, and between two short ones */
const long = row(['near', 0], ['c1', part(0.9)], ['far', part(0.9)]);
const short = row(['near', 0], ['c1', part(0.45)], ['far', part(0.45)]);
/** a cap a little up and close by, then a long drop: together just within the flight for a landing that far below the take-off */
const DROP = 4 * RISE, HOP = 2;
const FALL = Math.floor(airAcross(REACH.runMin, -DROP, 'solid')) - 1 - HOP;
const drop = row(['near', 0], ['c1', HOP], ['far', FALL]).map((p, i) => ({ ...p, up: [0, RISE, -DROP][i] }));
/** a cap, and a ledge as much higher again: each rise is a jump, both together are over the up limit */
const STEP = Math.ceil(REACH.up) / 2;
const ledge = row(['near', 0], ['c1', part(0.1)], ['far', part(0.1)]).map((p, i) => ({ ...p, up: STEP * i }));
/** a cap 0.6 m square, too narrow for a run-up of its own (one place in its middle), 3.2 m of flight from `near`; `far` is then within one flight from a
 *  sprint over the cap, just too far without it, and too far for a jump from standing */
const NARROW: Pad = { tag: 'c1', x: 0.2, z: 2.2, cap: true, wide: 0.6, deep: 0.6 };
const narrow: Pad[] = [{ tag: 'near', x: -1.5, z: -W - 0.5, cap: false }, NARROW, { tag: 'far', x: -1.5, z: 2.5 + F - 2, cap: false }];

describe('a slide-off top in the reach search', () => {
  it('the flight measured here is one the rows can be built from', () => {
    expect(F).toBeGreaterThan(20); // (shorter, and rounding the parts to whole metres would change what they test)
    expect(F).toBeLessThan(150);
    expect(CLOSURE_OPTS.slideTops, 'the search’s own answer').toBe('touch');
  });

  it('one cap halfway over a gap wider than one flight: touched and flown on from, it carries him over', () => {
    expect(stands(search(halfway.filter((p) => !p.cap), 'touch'), 'far'), 'without the cap').toBe(false);
    expect(stands(search(halfway, 'none'), 'far')).toBe(false);
    expect(stands(search(halfway, 'touch'), 'far')).toBe(true);
    expect(stands(search(halfway, 'stand'), 'far')).toBe(true);
  });

  it('three caps in a row, each hop 0.45 of a flight: only one who could stand on them comes over', () => {
    expect(stands(search(three, 'stand'), 'far')).toBe(true);
    const cl = search(three, 'touch');
    expect(stands(cl, 'far')).toBe(false);
    // (the second he still comes to, with 0.9 of the flight spent; from there no hop is left, over any line)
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

  it('caps one above the other are no ladder: all his height is measured from the take-off', () => {
    expect(2 * RISE).toBeLessThanOrEqual(REACH.up);
    expect(3 * RISE).toBeGreaterThan(REACH.up);
    expect(stands(search(stair, 'stand'), 'far')).toBe(true);
    const cl = search(stair, 'touch');
    expect(['c1', 'c2', 'c3'].map((t) => touches(cl, t))).toEqual([true, true, false]);
    expect(stands(cl, 'far')).toBe(false);
  });

  it('the flight that brings him to the cap counts: two hops of 0.9 are not one flight, two of 0.45 are', () => {
    const cl = search(long, 'touch');
    expect(touches(cl, 'c1')).toBe(true);
    expect(stands(cl, 'far')).toBe(false);
    expect(stands(search(long, 'stand'), 'far')).toBe(true);
    expect(stands(search(short, 'touch'), 'far')).toBe(true);
  });

  it('a short hop up and a long drop: more than one flight in shares, one legal flight as a whole', () => {
    const own = airAcross(REACH.runMin, -DROP - RISE, 'solid');
    expect(RISE / REACH.up + (FALL + 0.5) / own, 'the two shares').toBeGreaterThan(1);
    expect(stands(search(drop.filter((p) => !p.cap), 'touch'), 'far'), 'without the cap').toBe(false);
    expect(stands(search(drop, 'touch'), 'far')).toBe(true);
    // (and it is the whole that is measured: a metre more is too far, though the hop from the cap is still legal on its own)
    const more = drop.map((p) => (p.tag === 'far' ? { ...p, z: p.z + 1 } : p));
    expect(stands(search(more, 'touch'), 'far')).toBe(false);
    expect(stands(search(more, 'stand'), 'far')).toBe(true);
  });

  it('two rises that are together over the up limit: not from the take-off, but from ground at the cap’s height', () => {
    expect(STEP).toBeLessThanOrEqual(REACH.airRise);
    expect(2 * STEP).toBeGreaterThan(REACH.up);
    const cl = search(ledge, 'touch');
    expect(touches(cl, 'c1')).toBe(true);
    expect(stands(cl, 'far')).toBe(false);
    const ground = ledge.slice(1).map((p) => ({ ...p, cap: false }));
    expect(stands(search(ground, 'touch'), 'far')).toBe(true);
  });

  it('over a cap too narrow for a run-up he keeps the one he came with', () => {
    expect(F - 2.5, 'the hop from the cap is too far from standing').toBeGreaterThan(airAcross(0, 0, 'solid'));
    expect(stands(search([narrow[0], narrow[2]], 'touch'), 'far'), 'without the cap').toBe(false);
    expect(stands(search([{ ...NARROW, cap: false }, narrow[2]], 'touch'), 'far'), 'from standing on such a piece').toBe(false);
    const cl = search(narrow, 'touch');
    expect(touches(cl, 'c1')).toBe(true);
    expect(stands(cl, 'far')).toBe(true);
  });

  it('on every level here: what `none` reaches `touch` reaches, and what `touch` reaches `stand` reaches', () => {
    for (const pads of [halfway, three, back, [...back, side], stair, long, short, drop, ledge]) {
      const [none, touch, stand] = (['none', 'touch', 'stand'] as const).map((m) => {
        const cl = search(pads, m);
        return new Set(cl.nodes.flatMap((n, i) => (cl.reached[i] ? [`${n.solid?.tag} ${n.x} ${n.y} ${n.z}`] : [])));
      });
      expect(none.size).toBeGreaterThan(0);
      expect([...none].filter((q) => !touch.has(q))).toEqual([]);
      expect([...touch].filter((q) => !stand.has(q))).toEqual([]);
    }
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
