// Shimmer guard: finds drawn surfaces of the journey that newly lie in the same plane (z-fighting: they flicker as the
// camera moves; a player reported a wooden platform doing it). No GPU, no browser: the ink world renderer's real scene
// graph is searched for overlapping triangles (coplanar.ts), named after the routines that drew them (shimmerScene.ts),
// and compared with the pairs known so far (shimmer.known.json).
//
// It REPORTS new pairs and FAILS only for kinds marked `"flickers": true` in shimmer.known.json, when they exceed their
// entry. Geometry alone cannot tell: of 337 kinds in the first search 4 flickered visibly (2026-12-22); the others are
// covered, look alike or are too thin. The mark is set by hand, after pictures of a moving camera showed the flicker.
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
import { canBeSeen, findPlaces, gatherFaces, kindOf, LIES_ON, nameRoutines, sumKinds, type DrawnFaces, type Kind } from './shimmerScene';

// (no Node types in this project: the few file calls it needs)
type FS = { readFileSync(p: URL, e: string): string; writeFileSync(p: URL, s: string): void };
const { readFileSync, writeFileSync } = (await import(/* @vite-ignore */ 'node:fs' as string)) as FS;
const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const UPDATE_COMMAND = 'RN_SHIMMER_UPDATE=1 npx vitest run src/perf/shimmer.test.ts';
const KNOWN_FILE = new URL('./shimmer.known.json', import.meta.url);

/** m²: a kind with less than this under 1 mm apart, over the whole journey, is not worth anyone's time. */
const MIN_TIGHT = 0.05;
/** A known kind may grow by this factor plus this many m² before it fails: other work moves things a little. */
const GROWTH = 1.1;
const GROWTH_M2 = 0.1;

/** An accepted kind, as shimmer.known.json lists it. */
interface KnownKind {
  places: number;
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

/** The kinds that are not on the list, or have outgrown their entry; the largest first. Vanished kinds are fine. */
export function newShimmer(kinds: ReadonlyMap<string, Kind>, known: KnownKinds): Failure[] {
  const failures: Failure[] = [];
  for (const [name, now] of kinds) {
    const before: KnownKind | undefined = known[name];
    if (!before || now.tight > before.tight * GROWTH + GROWTH_M2) failures.push({ name, now, before });
  }
  return failures.sort((p, q) => q.now.tight - p.now.tight);
}

/** Only what is known to flicker fails the test; the rest is reported. */
const mustFail = ({ before }: Failure): boolean => before?.flickers === true || env.RN_SHIMMER_STRICT === '1';

/** The failure message, for someone who has never heard of this test. */
function explain(failures: readonly Failure[]): string {
  const lines = failures.map(({ name, now, before }, i) => {
    const [a, b] = name.split(LIES_ON);
    const where = `(${[now.at.x, now.at.y, now.at.z].map((v) => v.toFixed(1)).join(', ')})`;
    const was = before ? `, was ${before.tight.toFixed(2)} m2 in ${placesOf(before)}` : '';
    return [
      `${i + 1}. ${before ? 'GROWN' : 'NEW'}${before?.flickers ? ', KNOWN TO FLICKER' : ''}: ${a}`,
      `   lies on ${b}`,
      `   at x, y, z = ${where}${now.places > 1 ? ' (the largest place)' : ''}: ${now.tight.toFixed(2)} m2 in ${placesOf(now)}${was}`,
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
    'Why it flickers: both surfaces are drawn at the same distance from the camera (less than 1 mm apart), so rounding',
    'decides pixel by pixel which one is in front, and decides differently each time the camera moves.',
    '',
    'How to repair it, best first:',
    '  1. Leave out the hidden face: do not draw the part that is covered anyway.',
    '  2. Give one side a real gap: move or shrink it by 12 mm or more.',
    '  A polygonOffset is not enough, and it cannot work at all between two parts of one merged mesh (one material).',
    '',
    'If the pair is meant to be there, accept it and give the reason in the PR:',
    `  ${UPDATE_COMMAND}`,
  ].join('\n');
}

const placesOf = ({ places }: { places: number }): string => `${places} ${places === 1 ? 'place' : 'places'}`;

/** The list as it should be for `kinds`: sorted, areas to 0.01 m². A kind that flickers keeps its mark, also when it has
 *  vanished, and its area only ever goes down. */
function listOf(kinds: ReadonlyMap<string, Kind>, before: KnownKinds = {}): KnownKinds {
  const flickering = Object.keys(before).filter((name) => before[name].flickers);
  const names = [...new Set([...kinds.keys(), ...flickering])].sort();
  const entries = names.map((name): [string, KnownKind] => {
    const { places, tight } = kinds.get(name) ?? { places: 0, tight: 0 };
    const now = Math.round(tight * 100) / 100;
    if (!before[name]?.flickers) return [name, { places, tight: now }];
    return [name, { places, tight: Math.min(now, before[name].tight), flickers: true }];
  });
  return Object.fromEntries(entries);
}

/** One kind per line, so that a diff shows which ones changed. */
function fileText(list: KnownKinds): string {
  const lines = Object.entries(list).map(([name, { places, tight, flickers }]) => {
    return `  ${JSON.stringify(name)}: { "places": ${places}, "tight": ${tight}${flickers ? ', "flickers": true' : ''} }`;
  });
  return lines.length ? `{\n${lines.join(',\n')}\n}\n` : '{}\n';
}

function changesBetween(before: KnownKinds, after: KnownKinds): string {
  const added = Object.keys(after).filter((name) => !(name in before)).length;
  const removed = Object.keys(before).filter((name) => !(name in after)).length;
  const changed = Object.entries(after).filter(([name, now]) => {
    const old: KnownKind | undefined = before[name];
    return old && (old.places !== now.places || old.tight !== now.tight);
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

describe('shimmer: surfaces in the same plane', () => {
  it('the journey has no more of those that flicker, and reports new ones', async () => {
    const { level, faces } = await drawJourney();
    const total = faces.both.length;
    // vanished kinds pass, so an empty or half-built scene would pass too
    expect(total, 'the journey is far smaller than it was: is part of it no longer gathered?').toBeGreaterThan(1_000_000);

    const physics = new PhysicsWorld(level);
    const places = findPlaces(faces);
    const seen = places.filter((place) => canBeSeen(place, physics));
    const kinds = sumKinds(seen, MIN_TIGHT);
    console.log(
      `[shimmer] ${total} triangles; ${places.length} places in the same plane, ${seen.length} in view, ${kinds.size} kinds listed\n` +
        `    searched ${JSON.stringify(faces.kept)}\n    left out ${JSON.stringify(faces.leftOut)}`,
    );

    const known = JSON.parse(readFileSync(KNOWN_FILE, 'utf8')) as KnownKinds;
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

  it('fails on a new kind and on a grown one, not on a small change or a vanished kind', () => {
    const kind = (tight: number, places = 1): Kind => ({ places, tight, at: { x: 1.04, y: -2.26, z: 300 } });
    const known: KnownKinds = {
      'deck <> stone': { places: 2, tight: 1 },
      'roof <> wall': { places: 1, tight: 1 },
      'gone <> stone': { places: 3, tight: 9 },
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
    expect(message).toContain('1. NEW: plank\n   lies on plank\n   at x, y, z = (1.0, -2.3, 300.0): 4.00 m2 in 1 place');
    expect(message).toContain('2. GROWN: deck\n   lies on stone');
    expect(message).toContain('1.21 m2 in 3 places, was 1.00 m2 in 2 places');
    expect(message).toContain(UPDATE_COMMAND);
    expect(message).not.toContain('roof');

    const accepted = JSON.parse(fileText(listOf(now))) as KnownKinds;
    expect(newShimmer(now, accepted)).toEqual([]);
    expect(changesBetween(known, accepted)).toBe('1 added, 1 removed, 2 changed');
  });

  it('fails only for what is known to flicker, and never lets that grow', () => {
    const kind = (tight: number): Kind => ({ places: 1, tight, at: { x: 0, y: 0, z: 0 } });
    const known: KnownKinds = { 'post <> lintel': { places: 5, tight: 2, flickers: true }, 'deck <> stone': { places: 1, tight: 1 } };
    const now = new Map([
      ['post <> lintel', kind(3)],
      ['deck <> stone', kind(5)],
      ['plank <> plank', kind(4)],
    ]);
    const failing = newShimmer(now, known).filter(({ before }) => before?.flickers);
    expect(failing.map(({ name }) => name)).toEqual(['post <> lintel']);
    // taking in the present state keeps the mark and the smaller area: the test still fails
    const updated = JSON.parse(fileText(listOf(now, known))) as KnownKinds;
    expect(updated['post <> lintel']).toEqual({ places: 1, tight: 2, flickers: true });
    expect(newShimmer(now, updated).map(({ name }) => name)).toEqual(['post <> lintel']);
    // repaired: the entry stays at 0, so it cannot come back unnoticed
    expect(listOf(new Map(), known)).toEqual({ 'post <> lintel': { places: 0, tight: 0, flickers: true } });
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
