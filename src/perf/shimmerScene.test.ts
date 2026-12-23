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
//   Fail on every new pair too:  RN_SHIMMER_STRICT=1 npx vitest run src/perf/shimmerScene.test.ts
//   Take in what is there now:   RN_SHIMMER_UPDATE=1 npx vitest run src/perf/shimmerScene.test.ts   (say why in the PR)
import * as T from 'three';
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { PhysicsWorld } from '../core/physics';
import { InkWorldRenderer } from '../render/world';
import { buildJourney } from '../world';
import { serveShippedAssets, stubCanvas } from './headless';
import { changesBetween, env, explain, fileText, KNOWN_FILE, kindsToJudge, listOf, mustFail, newShimmer, parseKnown } from './shimmerKnown';
import { findPlaces, gatherFaces, nameRoutines, type DrawnFaces } from './shimmerScene';

// (no Node types in this project: the few file calls it needs)
type FS = { readFileSync(p: URL, e: string): string; writeFileSync(p: URL, s: string): void };
const { readFileSync, writeFileSync } = (await import(/* @vite-ignore */ 'node:fs' as string)) as FS;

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
});
