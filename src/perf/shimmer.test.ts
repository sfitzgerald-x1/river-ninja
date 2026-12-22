// Shimmer guard: finds drawn surfaces of the journey that newly lie in the same plane (z-fighting: they flicker as the
// camera moves; a player reported a wooden platform doing it). No GPU, no browser: the ink world renderer's real scene
// graph is searched for overlapping triangles (coplanar.ts), named after the routines that drew them (shimmerScene.ts),
// and compared with the pairs known so far (shimmer.known.json).
//
// It counts two areas per kind, both only where a player can see them: under 1 mm apart (`tight`: flickers from close by)
// and under 15 mm apart (`area`: the part that is not `tight` flickers only from far away). It REPORTS kinds that are new
// or have outgrown their entry in either, and FAILS only for kinds marked `"flickers": true` in shimmer.known.json, when
// their `tight` is above its entry at all.
// Geometry alone cannot tell: of 337 kinds in the first search 4 flickered visibly (2026-12-22); the others are covered,
// look alike or are too thin. The mark is set by hand, after pictures of a moving camera showed the flicker.
//   Fail on every new pair too:  RN_SHIMMER_STRICT=1 npx vitest run src/perf/shimmer.test.ts
//   Take in what is there now:   RN_SHIMMER_UPDATE=1 npx vitest run src/perf/shimmer.test.ts   (say why in the PR)
import * as T from 'three';
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { InkWorldRenderer } from '../render/world';
import { Forms } from '../render/world/forms';
import { Hamlet } from '../render/world/hamlet';
import { buildJourney } from '../world';
import { serveShippedAssets, stubCanvas } from './headless';
import { findPlaces, gatherFaces, kindOf, LIES_ON, nameRoutines, sumKinds, type DrawnFaces, type Kind, type Place, type Sight } from './shimmerScene';

// (no Node types in this project: the few file calls it needs)
type FS = { readFileSync(p: URL, e: string): string; writeFileSync(p: URL, s: string): void };
const { readFileSync, writeFileSync } = (await import(/* @vite-ignore */ 'node:fs' as string)) as FS;
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const UPDATE_COMMAND = 'RN_SHIMMER_UPDATE=1 npx vitest run src/perf/shimmer.test.ts';
const KNOWN_FILE = new URL('./shimmer.known.json', import.meta.url);

/** m²: a kind with less than this under 15 mm apart, over the whole journey, is not worth anyone's time. */
const MIN_AREA = 0.05;
/** Either area of a known kind may grow by this factor plus this many m² before it counts: other work moves things a little.
 *  (Not the `tight` of a kind that flickers: see ROUNDING.) */
const GROWTH = 1.1;
const GROWTH_M2 = 0.1;
/** m²: `tight` of a kind that flickers may be above its entry by this much only. The file rounds to 0.01 m², so an entry can
 *  be half a cent below what was measured; the hair on top is for floating point (0.125 is stored as 0.13, 1.005 as 1). */
const ROUNDING = 0.005 + 1e-9;

/** An accepted kind, as shimmer.known.json lists it. */
interface KnownKind {
  /** those larger than a speck; at least 1 while the kind is there */
  places: number;
  /** m² under 15 mm apart */
  area: number;
  /** m² under 1 mm apart */
  tight: number;
  /** seen flickering in pictures of a moving camera: more of it than `tight` fails the test; 0 once it is repaired */
  flickers?: true;
}
type KnownKinds = Record<string, KnownKind>;

interface Failure {
  name: string;
  now: Kind;
  /** absent when the kind is new */
  before?: KnownKind;
}

const outgrew = (now: number, before: number): boolean => now > before * GROWTH + GROWTH_M2;

/** Is there more of it under 1 mm apart than its entry allows? A kind that flickers has no slack. */
const isTighter = (now: Kind, before: KnownKind): boolean =>
  before.flickers ? now.tight > before.tight + ROUNDING : outgrew(now.tight, before.tight);

/** The kinds to compare with the list: those worth anyone's time, and what is known to flicker however little there is. */
function kindsToJudge(places: readonly Place[], known: KnownKinds): Map<string, Kind> {
  return new Map([...sumKinds(places, 0)].filter(([name, { area }]) => area >= MIN_AREA || known[name]?.flickers));
}

/** The kinds that are not on the list, or have outgrown their entry in either area; the largest first. Vanished kinds
 *  are fine. */
export function newShimmer(kinds: ReadonlyMap<string, Kind>, known: KnownKinds): Failure[] {
  const failures: Failure[] = [];
  for (const [name, now] of kinds) {
    const before: KnownKind | undefined = known[name];
    if (!before || isTighter(now, before) || outgrew(now.area, before.area)) failures.push({ name, now, before });
  }
  return failures.sort((p, q) => q.now.tight - p.now.tight || q.now.area - p.now.area);
}

/** Is it a kind known to flicker, with more of it under 1 mm apart? (More between 1 and 15 mm was not what flickered.) */
const flickersMore = ({ now, before }: Failure): boolean => before?.flickers === true && isTighter(now, before);

/** Only more of what is known to flicker fails the test; the rest is reported. */
const mustFail = (failure: Failure): boolean => flickersMore(failure) || env.RN_SHIMMER_STRICT === '1';

/** The failure message, for someone who has never heard of this test. */
function explain(failures: readonly Failure[]): string {
  const lines = failures.map(({ name, now, before }, i) => {
    const [a, b] = name.split(LIES_ON);
    const where = `(${[now.at.x, now.at.y, now.at.z].map((v) => v.toFixed(1)).join(', ')})`;
    const was = before ? `, was ${areasOf(before)}` : '';
    return [
      `${i + 1}. ${before ? 'GROWN' : 'NEW'}${before?.flickers ? ', KNOWN TO FLICKER' : ''}: ${a}`,
      `   lies on ${b}`,
      `   at x, y, z = ${where}${now.places > 1 ? ' (the largest place)' : ''}: ${areasOf(now)}${was}`,
    ].join('\n');
  });
  return [
    `Surfaces that newly lie in the same plane on the journey: ${failures.length}. They may flicker in the game.`,
    '',
    ...lines,
    '',
    'Reading the names: "forms:solid(dock)>landing>box" is a box drawn by landing(), called by solid() for the solid',
    'tagged "dock", in the mesh "forms". The routines are in src/render/world (forms.ts, architecture.ts, toll.ts,',
    'waymarks.ts, hamlet.ts). Both names can be the same: two parts of one kind then lie on each other.',
    '',
    'Why it flickers: both surfaces are drawn at (almost) the same distance from the camera, so rounding decides pixel by',
    'pixel which one is in front, and decides differently each time the camera moves. Under 1 mm apart it flickers from',
    'close by, between 1 and 15 mm only from far away (about 40 m for 1 mm, 100 m for 6 mm).',
    '',
    'How to repair it, best first:',
    '  1. Leave out the hidden face: do not draw the part that is covered anyway.',
    '  2. Give one side a real gap of 12 mm or more. (12 mm ended the flicker of the platform that led to this test. A gap',
    '     under 15 mm is still counted here: take it in as below once it is repaired.)',
    '  A polygonOffset is not enough, and it cannot work at all between two parts of one merged mesh (one material).',
    '',
    'If the pair is meant to be there, accept it and give the reason in the PR:',
    `  ${UPDATE_COMMAND}`,
  ].join('\n');
}

const areasOf = ({ tight, area, places }: Pick<KnownKind, 'tight' | 'area' | 'places'>): string =>
  `${tight.toFixed(2)} m2 under 1 mm and ${area.toFixed(2)} m2 under 15 mm apart, in ${places} ${places === 1 ? 'place' : 'places'}`;

/** Read the list. Entries written before `area` was counted have none: they get 0, so the kind is reported once. */
function parseKnown(text: string): KnownKinds {
  const entries = JSON.parse(text) as Record<string, Omit<KnownKind, 'area'> & { area?: number }>;
  return Object.fromEntries(Object.entries(entries).map(([name, entry]) => [name, { ...entry, area: entry.area ?? 0 }]));
}

const toCents = (m2: number): number => Math.round(m2 * 100) / 100;

/** The list as it should be for `kinds`: sorted, areas to 0.01 m². A kind that flickers keeps its mark, also when it has
 *  vanished, and its `tight` only ever goes down; `area` and `places` do not make it fail and take the present value. */
function listOf(kinds: ReadonlyMap<string, Kind>, before: KnownKinds = {}): KnownKinds {
  const flickering = Object.keys(before).filter((name) => before[name].flickers);
  const names = [...new Set([...kinds.keys(), ...flickering])].sort();
  const entries = names.map((name): [string, KnownKind] => {
    const now = kinds.get(name) ?? { places: 0, area: 0, tight: 0 };
    const entry = { places: now.places, area: toCents(now.area), tight: toCents(now.tight) };
    if (!before[name]?.flickers) return [name, entry];
    return [name, { ...entry, tight: Math.min(entry.tight, before[name].tight), flickers: true }];
  });
  return Object.fromEntries(entries);
}

/** One kind per line, so that a diff shows which ones changed. */
function fileText(list: KnownKinds): string {
  const lines = Object.entries(list).map(([name, { places, area, tight, flickers }]) => {
    const mark = flickers ? ', "flickers": true' : '';
    return `  ${JSON.stringify(name)}: { "places": ${places}, "area": ${area}, "tight": ${tight}${mark} }`;
  });
  return lines.length ? `{\n${lines.join(',\n')}\n}\n` : '{}\n';
}

function changesBetween(before: KnownKinds, after: KnownKinds): string {
  const added = Object.keys(after).filter((name) => !(name in before)).length;
  const removed = Object.keys(before).filter((name) => !(name in after)).length;
  const changed = Object.entries(after).filter(([name, now]) => {
    const old: KnownKind | undefined = before[name];
    return old && (old.places !== now.places || old.area !== now.area || old.tight !== now.tight);
  }).length;
  return `${added} added, ${removed} removed, ${changed} changed`;
}

/** What InkWorldRenderer.init asks of the WebGL renderer, without a GPU. */
function fakeRenderer(): T.WebGLRenderer {
  return {
    shadowMap: { enabled: false, type: 0 },
    capabilities: { getMaxAnisotropy: () => 1 },
    getContext: () => null,
    getRenderTarget: () => null,
    setRenderTarget: () => undefined,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    render: () => undefined,
  } as unknown as T.WebGLRenderer;
}

/** Build the journey as the game draws it and take its triangles. The world is gone again before the search starts. */
async function drawJourney(): Promise<{ level: Level; faces: DrawnFaces }> {
  stubCanvas();
  const level = buildJourney(1);
  const scene = new T.Scene();
  const world = new InkWorldRenderer();
  const unserve = await serveShippedAssets(decodeURIComponent(new URL('../../public/', import.meta.url).pathname));
  const unname = nameRoutines();
  try {
    world.init(level, scene, fakeRenderer());
    // (it rejects when the forest does not arrive within 15 s, on a loaded machine: trees are left out here anyway)
    await world.ready.catch(() => undefined);
    return { level, faces: gatherFaces(world, scene) };
  } finally {
    unname();
    unserve();
    world.dispose();
  }
}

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
  it('the journey has no more of those that flicker, and reports new ones', async () => {
    const { level, faces } = await drawJourney();
    const total = faces.both.length;
    // vanished kinds pass, so an empty or half-built scene would pass too
    expect(total, 'the journey is far smaller than it was: is part of it no longer gathered?').toBeGreaterThan(1_000_000);

    const physics = new PhysicsWorld(level);
    const { places, overlaps, overlapsInView } = findPlaces(faces, physics);
    const known = parseKnown(readFileSync(KNOWN_FILE, 'utf8'));
    const kinds = kindsToJudge(places, known);
    console.log(
      `[shimmer] ${total} triangles; ${overlaps} overlaps in the same plane, ${overlapsInView} in view: ` +
        `${places.length} places (with the smallest), ${kinds.size} kinds listed\n` +
        `    searched ${JSON.stringify(faces.kept)}\n    left out ${JSON.stringify(faces.leftOut)}`,
    );

    if (env.RN_SHIMMER_UPDATE === '1') {
      const list = listOf(kinds, known);
      writeFileSync(KNOWN_FILE, fileText(list));
      console.log(`[shimmer] shimmer.known.json rewritten: ${changesBetween(known, list)}`);
      return;
    }
    const found = newShimmer(kinds, known);
    const reported = found.filter((failure) => !mustFail(failure));
    const failures = found.filter(mustFail);
    if (reported.length) console.warn(`[shimmer] REPORT ONLY, the test does not fail for these.\n${explain(reported)}`);
    if (failures.length) throw new Error(explain(failures));
  }, 180_000);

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
