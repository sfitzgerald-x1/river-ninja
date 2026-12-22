// The rules of the shimmer guard on small hand-made scenes: which overlaps count, how they are summed up by kind and compared
// with the known list, and what the message says. The whole level is checked in shimmerScene.test.ts.
import { describe, expect, it } from 'vitest';
import { Forms } from '../render/world/forms';
import { Hamlet } from '../render/world/hamlet';
import { changesBetween, explain, fileText, flickersMore, kindsToJudge, listOf, MIN_AREA, newShimmer, parseKnown, UPDATE_COMMAND, type KnownKinds } from './shimmerKnown';
import { findPlaces, kindOf, nameRoutines, sumKinds, type DrawnFaces, type Kind, type Sight } from './shimmerScene';

/** A triangle for the hand-made scenes below. */
interface Tri {
  label: string;
  corners: number[];
  twoSided?: boolean;
}

/** A square of `size` m seen from above, its low corner at (x, y, z). Two equal ones overlap in two equal pairs. */
function floor(label: string, x: number, y: number, z: number, size: number): Tri[] {
  const [p, q, r, s] = [[x, y, z], [x, y, z + size], [x + size, y, z + size], [x + size, y, z]];
  return [{ label, corners: [...p, ...q, ...r] }, { label, corners: [...p, ...r, ...s] }];
}

/** Take the triangles in as gatherFaces does: the labels are numbered in the order they come. */
function facesOf(tris: readonly Tri[]): DrawnFaces {
  const labels = [...new Set(tris.map(({ label }) => label))];
  return {
    xyz: Float32Array.from(tris.flatMap(({ corners }) => corners)),
    both: Uint8Array.from(tris, ({ twoSided }) => (twoSided ? 1 : 0)),
    labels,
    labelOf: Uint32Array.from(tris, ({ label }) => labels.indexOf(label)),
    kept: {},
    leftOut: {},
  };
}

/** The search with the triangles in the given order, and in the opposite one. */
const inBothOrders = (tris: readonly Tri[], sight: Sight) => [tris, [...tris].reverse()].map((list) => findPlaces(facesOf(list), sight));

const ALL_IN_VIEW: Sight = { lineOfSight: () => true };

/** Two patches of one kind side by side, 5 cm apart: a visible 0.40 m square from `x` on, then a larger hidden one. */
const visibleByHidden = (x: number): Tri[] =>
  ['stone', 'deck'].flatMap((label) => [...floor(label, x + 0.45, 1, 2.1, 0.45), ...floor(label, x, 1, 2.1, 0.4)]);
/** Sees only the first of the two. */
const leftOfGap = (x: number): Sight => ({ lineOfSight: (from) => from.x < x + 0.425 });

describe('shimmer: surfaces in the same plane', () => {
  it('finds a new kind and a grown one, not a small change or a vanished kind', () => {
    const kind = (tight: number, places = 1): Kind => ({ places, area: tight + 0.5, tight, at: { x: 1.04, y: -2.26, z: 300 } });
    const known: KnownKinds = {
      'deck <> stone': { places: 2, area: 1.5, tight: 1 },
      'roof <> wall': { places: 1, area: 1.5, tight: 1 },
      'gone <> stone': { places: 3, area: 9.5, tight: 9 },
    };
    const now = new Map([
      ['roof <> wall', kind(1.19)], // allowed: 1 × 1.1 + 0.1
      ['deck <> stone', kind(1.21, 3)],
      ['plank <> plank', kind(4)],
    ]);
    const failures = newShimmer(now, known);
    expect(failures.map(({ name, before }) => [name, before?.tight])).toEqual([
      ['plank <> plank', undefined],
      ['deck <> stone', 1],
    ]);

    const message = explain(failures);
    expect(message).toContain('1. NEW: plank\n   lies on plank\n   at x, y, z = (1.0, -2.3, 300.0): 4.00 m2 under 1 mm and ');
    expect(message).toContain('4.00 m2 under 1 mm and 4.50 m2 under 15 mm apart, in 1 place');
    expect(message).toContain('2. GROWN: deck\n   lies on stone');
    expect(message).toContain(
      '1.21 m2 under 1 mm and 1.71 m2 under 15 mm apart, in 3 places, was 1.00 m2 under 1 mm and 1.50 m2 under 15 mm apart, in 2 places',
    );
    expect(message).toContain(UPDATE_COMMAND);
    expect(message).not.toContain('roof');

    const accepted = parseKnown(fileText(listOf(now)));
    expect(newShimmer(now, accepted)).toEqual([]);
    expect(changesBetween(known, accepted)).toBe('1 added, 1 removed, 2 changed');
  });

  it('fails only for what is known to flicker, and never lets that grow', () => {
    const kind = (tight: number, area = tight): Kind => ({ places: 1, area, tight, at: { x: 0, y: 0, z: 0 } });
    const known: KnownKinds = {
      'post <> lintel': { places: 5, area: 2, tight: 2, flickers: true },
      'deck <> stone': { places: 1, area: 1, tight: 1 },
    };
    const now = new Map([
      ['post <> lintel', kind(3)],
      ['deck <> stone', kind(5)],
      ['plank <> plank', kind(4)],
    ]);
    const failing = newShimmer(now, known).filter(flickersMore);
    expect(failing.map(({ name }) => name)).toEqual(['post <> lintel']);
    // taking in the present state keeps the mark and the smaller `tight`: the test still fails
    const updated = parseKnown(fileText(listOf(now, known)));
    expect(updated['post <> lintel']).toEqual({ places: 1, area: 3, tight: 2, flickers: true });
    expect(newShimmer(now, updated).filter(flickersMore).map(({ name }) => name)).toEqual(['post <> lintel']);
    // repaired: the entry stays at 0, so it cannot come back unnoticed
    expect(listOf(new Map(), known)).toEqual({ 'post <> lintel': { places: 0, area: 0, tight: 0, flickers: true } });

    // more of it between 1 and 15 mm only: reported, not failed, and taken in by an update
    const wider = new Map([['post <> lintel', kind(2, 6)]]);
    const found = newShimmer(wider, known);
    expect(found.map(({ name }) => name)).toEqual(['post <> lintel']);
    expect(found.filter(flickersMore)).toEqual([]);
    expect(newShimmer(wider, listOf(wider, known))).toEqual([]);
  });

  it('fails for any growth of what is known to flicker, and lets the rest grow a little', () => {
    const kind = (tight: number): Kind => ({ places: 1, area: tight, tight, at: { x: 0, y: 0, z: 0 } });
    const entry = (tight: number, flickers?: true): KnownKinds => ({ 'deck <> stone': { places: 1, area: tight, tight, flickers } });
    const found = (now: number, known: KnownKinds) => newShimmer(new Map([['deck <> stone', kind(now)]]), known);
    expect(found(0.09, entry(0, true)).filter(flickersMore)).toHaveLength(1);
    expect(found(0.34, entry(0.32, true)).filter(flickersMore)).toHaveLength(1);
    expect(found(0.33, entry(0.32, true)).filter(flickersMore)).toHaveLength(1);
    expect(found(0.32, entry(0.32, true))).toEqual([]);
    expect(found(0.41, entry(0.32))).toEqual([]);
  });

  it('fails when a repaired kind returns with a 0.3 m square, or with less than is worth listing', () => {
    const known = (flickers?: true): KnownKinds => ({ 'deck <> stone': { places: 0, area: 0, tight: 0, flickers } });
    for (const size of [0.3, 0.15])
      for (const { places } of inBothOrders([...floor('stone', 2, 1, 2, size), ...floor('deck', 2, 1, 2, size)], ALL_IN_VIEW)) {
        const failing = newShimmer(kindsToJudge(places, known(true)), known(true)).filter(flickersMore);
        expect(failing.map(({ name }) => name)).toEqual(['deck <> stone']);
        expect(failing[0].now.tight).toBeCloseTo(size * size, 6);
        // not marked: neither failed nor reported
        expect(newShimmer(kindsToJudge(places, known()), known())).toEqual([]);
      }
  });

  it('does not fail straight after an update because the file rounds', () => {
    // [measured, entry before, entry after]: rounded up, rounded down, and an older entry that is just below
    const cases = [
      [0.125, 1, 0.13],
      [0.005, 1, 0.01],
      [0.004, 1, 0],
      [1.005, 2, 1],
      [0.125, 0.12, 0.12],
      [0.005, 0, 0],
    ];
    for (const [tight, before, after] of cases) {
      const now = new Map([['deck <> stone', { places: 1, area: tight, tight, at: { x: 0, y: 0, z: 0 } }]]);
      const updated = parseKnown(fileText(listOf(now, { 'deck <> stone': { places: 1, area: before, tight: before, flickers: true } })));
      expect(updated['deck <> stone'].tight).toBe(after);
      expect(newShimmer(now, updated)).toEqual([]);
    }
  });

  it('reports a new pair 5 mm apart, and one that grows, without failing', () => {
    const { places } = findPlaces(facesOf([...floor('deck', 2, 1, 2, 1), ...floor('stone', 2, 1.005, 2, 1)]), ALL_IN_VIEW);
    const now = sumKinds(places, MIN_AREA);
    const found = newShimmer(now, {});
    expect(found.map(({ name }) => name)).toEqual(['deck <> stone']);
    expect(found.filter(flickersMore)).toEqual([]);
    expect(explain(found)).toContain('0.00 m2 under 1 mm and 1.00 m2 under 15 mm apart, in 1 place');
    expect(newShimmer(now, listOf(now))).toEqual([]);
    expect(newShimmer(now, { 'deck <> stone': { places: 1, area: 0.5, tight: 0 } })).toHaveLength(1);
  });

  it('reads an entry written before `area` was counted as 0', () => {
    expect(parseKnown('{ "deck <> stone": { "places": 2, "tight": 1 } }')).toEqual({ 'deck <> stone': { places: 2, area: 0, tight: 1 } });
  });

  it('counts only the part of a block that is in view, in whatever order the triangles come', () => {
    const hidden = [...floor('stone', 9, 1, 2, 4), ...floor('deck', 9, 1, 2, 4)];
    const visible = [...floor('stone', 2, 1, 2, 1), ...floor('deck', 2, 1, 2, 1)];
    const results = inBothOrders([...hidden, ...visible], { lineOfSight: (from) => from.x < 8 });
    const [first, second] = results.map(({ places }) => places.map(({ a, b, at, normal }) => ({ a, b, at, normal })));
    expect(second).toEqual(first);
    for (const { places, overlaps, overlapsInView } of results) {
      expect({ overlaps, overlapsInView }).toEqual({ overlaps: 4, overlapsInView: 2 }); // (each square's halves overlap in pairs)
      expect(places).toHaveLength(1);
      expect([places[0].a, places[0].b]).toEqual(['deck', 'stone']);
      expect(places[0].area).toBeCloseTo(1, 6);
      expect(places[0].tight).toBeCloseTo(1, 6);
      expect(places[0].at.x).toBeLessThan(3);
    }
  });

  it('keeps a visible patch beside a larger hidden one within the same square metre', () => {
    for (const { places, overlaps, overlapsInView } of inBothOrders(visibleByHidden(2.05), leftOfGap(2.05))) {
      expect({ overlaps, overlapsInView }).toEqual({ overlaps: 4, overlapsInView: 2 });
      expect(places).toHaveLength(1);
      expect(places[0].area).toBeCloseTo(0.16, 6);
      expect(places[0].tight).toBeCloseTo(0.16, 6);
      expect(places[0].at.x).toBeLessThan(2.45);
    }
  });

  it('finds the same areas wherever the edge of a metre or of a block runs', () => {
    for (const edge of [3, 16])
      for (const before of [0.425, 0.2]) {
        // the edge lies between the two patches, then in the middle of the visible one
        const x = edge - before;
        for (const { places } of inBothOrders(visibleByHidden(x), leftOfGap(x))) {
          const kind = sumKinds(places, MIN_AREA).get('deck <> stone')!;
          expect(kind.area).toBeCloseTo(0.16, 6);
          expect(kind.tight).toBeCloseTo(0.16, 6);
          expect(kind.places).toBe(edge === 16 && before === 0.2 ? 2 : 1); // (only a block's edge parts the halves)
        }
      }
  });

  it('fails when a repaired kind returns beside a larger hidden patch', () => {
    const repaired: KnownKinds = { 'deck <> stone': { places: 0, area: 0, tight: 0, flickers: true } };
    for (const { places } of inBothOrders(visibleByHidden(2.05), leftOfGap(2.05))) {
      const failing = newShimmer(sumKinds(places, MIN_AREA), repaired).filter(flickersMore);
      expect(failing.map(({ name }) => name)).toEqual(['deck <> stone']);
    }
  });

  it("counts the area of a sliver that a block's edge splits off, but not as a place", () => {
    const sliver = floor('deck', 16, 1, 2, 0.08);
    const tris = [...floor('stone', 15.6, 1, 2, 0.48), ...floor('deck', 15.6, 1, 2, 0.4), ...sliver];
    for (const { places } of inBothOrders(tris, ALL_IN_VIEW)) {
      expect(places).toHaveLength(2);
      const kind = sumKinds(places, MIN_AREA).get('deck <> stone')!;
      expect(kind.area).toBeCloseTo(0.16 + 0.0064, 6);
      expect(kind.tight).toBeCloseTo(0.16 + 0.0064, 6);
      expect(kind.places).toBe(1);
    }
    // a kind of slivers only still has a place
    const { places } = findPlaces(facesOf([...sliver, ...floor('stone', 16, 1, 2, 0.08)]), ALL_IN_VIEW);
    expect(sumKinds(places, 0).get('deck <> stone')?.places).toBe(1);
  });

  it('counts a large overlap whole when only its middle is covered, and not when all of it is', () => {
    const tris = [...floor('stone', 2, 1, 2, 6), ...floor('deck', 2, 1, 2, 6)];
    // a 1 m cover over the middle of each half
    const covers = [[4, 6], [6, 4]];
    const aroundCovers: Sight = { lineOfSight: (from) => !covers.some(([x, z]) => Math.abs(from.x - x) < 0.5 && Math.abs(from.z - z) < 0.5) };
    for (const { places, overlaps, overlapsInView } of inBothOrders(tris, aroundCovers)) {
      expect({ overlaps, overlapsInView }).toEqual({ overlaps: 2, overlapsInView: 2 });
      expect(places).toHaveLength(1);
      expect(places[0].area).toBeCloseTo(36, 5);
      expect(places[0].tight).toBeCloseTo(36, 5);
      expect(places[0].at.x).toBeCloseTo(4, 5); // still the middle
      expect(places[0].at.z).toBeCloseTo(6, 5);
    }
    for (const { places, overlaps } of inBothOrders(tris, { lineOfSight: () => false })) {
      expect(overlaps).toBe(2);
      expect(places).toEqual([]);
    }
  });

  it('finds a large overlap of which only a strip along one edge is in view', () => {
    const tris = [...floor('stone', 2, 1, 2, 6), ...floor('deck', 2, 1, 2, 6)];
    // the whole edge: its corners, pulled in a little, are in view, also the one where the other half ends
    for (const { places } of inBothOrders(tris, { lineOfSight: (from) => from.x < 2.2 })) {
      expect(places).toHaveLength(1);
      expect(places[0].area).toBeCloseTo(36, 5);
    }
    // the edge without its corners: only the grid finds it, on the one half that lies there
    for (const { places } of inBothOrders(tris, { lineOfSight: (from) => from.x < 2.5 && from.z > 3 && from.z < 7 })) {
      expect(places).toHaveLength(1);
      expect(places[0].area).toBeCloseTo(18, 5);
    }
  });

  it('tries only so many points on a huge overlap, and only the middle of a small one', () => {
    const pointsTried = (size: number): number => {
      const tried = new Set<string>();
      const nothing: Sight = { lineOfSight: (from) => (tried.add(`${from.x},${from.z}`), false) };
      findPlaces(facesOf([...floor('stone', 2, 1, 2, size), ...floor('deck', 2, 1, 2, size)]), nothing);
      return tried.size;
    };
    // per half: the middle, three corners and at most 60 of the grid
    expect(pointsTried(60)).toBeLessThanOrEqual(2 * 64);
    expect(pointsTried(60)).toBeGreaterThan(2 * 34);
    expect(pointsTried(0.3)).toBe(2);
  });

  it('measures two surfaces 10 mm apart on the same one, whichever is listed first', () => {
    const [stone] = floor('stone', 2, 1, 2, 3);
    const [smaller] = floor('deck', 2.2, 1.01, 2.4, 1);
    const [equal] = floor('deck', 2, 1.01, 2, 3);
    for (const deck of [smaller, equal]) {
      const [first, second] = inBothOrders([stone, deck], ALL_IN_VIEW).map(({ places }) => places);
      expect(first).toHaveLength(1);
      expect(second).toEqual(first);
      expect(first[0].tight).toBe(0);
      expect(first[0].at.y).toBeCloseTo(deck === smaller ? 1.01 : 1, 6); // on the smaller one, else on the one with the lower corners
      // nor does it matter which corner a triangle starts with
      const turned = { ...deck, corners: [...deck.corners.slice(3), ...deck.corners.slice(0, 3)] };
      for (const { places } of inBothOrders([stone, turned], ALL_IN_VIEW)) {
        expect(places[0].area).toBeCloseTo(first[0].area, 6);
        for (const axis of ['x', 'y', 'z'] as const) expect(places[0].at[axis]).toBeCloseTo(first[0].at[axis], 6);
      }
    }
  });

  it('picks the same position among equal overlaps, in whatever order they come', () => {
    // two squares in one block, then two in different blocks: a tie within a place, and one between two places
    for (const far of [6, 38]) {
      const tris = [2, far].flatMap((x) => [...floor('deck', x, 1, 2, 1), ...floor('stone', x, 1, 2, 1)]);
      for (const { places } of inBothOrders(tris, ALL_IN_VIEW)) {
        const { at } = sumKinds(places, MIN_AREA).get('deck <> stone')!;
        expect(at.x).toBeCloseTo(2 + 1 / 3, 6); // the half with the smaller x
        expect(at.z).toBeCloseTo(2 + 2 / 3, 6);
      }
    }
  });

  it('gives two-sided walls the same side, whichever of them comes first', () => {
    const [p, q, r] = [[2.5, 0, 2], [2.5, 1, 2], [2.5, 1, 3]];
    const front = { label: 'wall', corners: [...p, ...q, ...r], twoSided: true };
    const back = { label: 'board', corners: [...p, ...r, ...q], twoSided: true };
    for (const { places } of inBothOrders([front, back], ALL_IN_VIEW)) expect(places.map(({ normal }) => normal.x)).toEqual([1]);
  });

  it('names the triangles after their routines, and puts the originals back', () => {
    const originals = [Forms.prototype.solid, Forms.prototype.geometry, Hamlet.prototype.pattern];
    const current = () => [Forms.prototype.solid, Forms.prototype.geometry, Hamlet.prototype.pattern];
    const undo = nameRoutines();
    try {
      expect(current()).not.toContain(originals[0]);
      const { index, userData } = new Hamlet().pattern('laundry');
      const marks = userData.drawnBy as { from: number; to: number; routine: string }[];
      expect(marks).toContainEqual({ from: 0, to: index!.count, routine: 'pattern>washing' });
      expect(marks.map(({ routine }) => routine)).toContain('pattern>washing>box');
    } finally {
      undo();
    }
    current().forEach((routine, i) => expect(routine).toBe(originals[i]));
    expect(kindOf({ a: 'terrain', b: 'MeshBasicMaterial#12' })).toBe('MeshBasicMaterial <> terrain');
  });
});
