// Performance regression guard (CI-safe: no GPU, no browser). Every level the game ships (the valley; the ascent once
// src/world/ascent exists on this branch) is checked for:
//   1. decor / actor counts (what the renderer must instance, what the sim must step)           — always enforced
//   2. draw calls along the route (main pass + the passes world.update issues itself: pond reflections): the ink world
//      renderer's real scene graph WITH THE SHIPPED FOREST
//      (public/nature/forest.glb served from disk; the test fails if it does not load — never the fallback), culled
//      from a chase camera every 15 m of the route (main pass; characters / VFX / post / shadow excluded) — always
//   3. allocation per fixed sim step (the real player + every enemy class + bosses, the player
//      railed along the route): V8's sampling heap profiler counts what minor GCs collect too     — always enforced
//   4. wall time per sim step (p50 / p99 / max) — a separate route pass, run (and enforced) only under RN_BENCH=1
//      (a loaded machine must not fail a merge on timing; it also saves ≈ 4 s of CI):
//        RN_BENCH=1 npx vitest run src/perf/budget.test.ts --no-file-parallelism
// The real-GPU frame-time check is src/perf/bench.mjs (run before each big visual landing).
import * as T from 'three';
import { describe, expect, it } from 'vitest';
import type { Level } from '../core/contract';
import { prepareNav } from '../mechanics/enemies';
import { InkWorldRenderer } from '../render/world';
import { buildRiverValley, MAIN_ROUTE } from '../world';
import { census } from './census';
import { gameSim, serveShippedAssets, stubCanvas } from './headless';
import { Rail, type RailPoint } from './route';
import { percentile } from './stats';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const BENCH = env.RN_BENCH === '1';

/** Budgets. Raise one only with a GPU bench (src/perf/bench.mjs) showing the frame budget still holds. */
export const BUDGET = {
  /** decor items per level (the ascent's dense-foliage target is ≈ 12 000) */
  decor: 16_000,
  /** grass / fern / shrub / reeds items */
  undergrowth: 12_500,
  /** bamboo canes (bending, walkable) */
  canes: 3_500,
  /** sim actors at load (player + enemies + bosses) */
  actors: 64,
  /** world draw calls in view from the chase camera (main pass, after culling): worst sample on the route */
  drawsMax: 420,
  drawsMean: 260,
  /** world triangles in view from the chase camera, worst sample on the route: counted like the draw calls, main pass after culling,
   *  WITHOUT characters, VFX, post and shadows (the captain, 2026-12-23), so a fight does not change what the world may use. The journey's
   *  dense views are counted in the browser by the same rule (pages/perf.html?census=1, less its character and VFX rows). With everybody
   *  in it, a view over 6 M triangles, or over 12 ms a frame at normal speed, goes to the captain. */
  trisMax: 5_000_000,
  /** bytes allocated per fixed sim step (60 / s), route average. Valley on main 2026-12-18: 1.82 MB/step (107 MB/s,
   *  the whole game's GC churn); the proposed physics + steer fixes measure 0.98 MB/step. Lower this as they land. */
  allocPerStep: 2_100_000,
  /** RN_BENCH only: wall ms per sim step */
  stepP99: 4,
  stepMax: 14,
};

interface Case {
  name: string;
  level: () => Level;
  route: RailPoint[];
}

async function cases(): Promise<Case[]> {
  const out: Case[] = [{ name: 'valley', level: () => buildRiverValley(), route: MAIN_ROUTE }];
  // the ascent joins automatically once src/world/ascent lands on this branch
  const mods = import.meta.glob('../world/ascent/index.ts');
  const load = mods['../world/ascent/index.ts'];
  if (load) {
    const m = (await load()) as { buildAscent: (seed?: number) => Level; ASCENT_ROUTE: RailPoint[] };
    out.push({ name: 'ascent', level: () => m.buildAscent(1), route: m.ASCENT_ROUTE });
  }
  return out;
}

const levelCases = await cases();
const built = new Map<string, Level>();
const levelOf = (c: Case) => {
  if (!built.has(c.name)) built.set(c.name, c.level());
  return built.get(c.name)!;
};

describe.each(levelCases)('perf budget: $name', (c) => {
  it('decor and actor counts', () => {
    const level = levelOf(c);
    const kinds: Record<string, number> = {};
    for (const d of level.decor) kinds[d.kind] = (kinds[d.kind] ?? 0) + 1;
    const under = (kinds.grass ?? 0) + (kinds.reeds ?? 0);
    const canes = kinds.bamboo ?? 0;
    const actors = level.spawns.enemies.length + 1;
    console.log(`[perf] ${c.name}: ${level.decor.length} decor (undergrowth ${under}, canes ${canes}), ${level.solids.length} solids, ${actors} actors`);
    expect(level.decor.length).toBeLessThanOrEqual(BUDGET.decor);
    expect(under).toBeLessThanOrEqual(BUDGET.undergrowth);
    expect(canes).toBeLessThanOrEqual(BUDGET.canes);
    expect(actors).toBeLessThanOrEqual(BUDGET.actors);
  }, 60_000);

  it('world draw calls along the route (shipped forest)', async () => {
    stubCanvas();
    const level = levelOf(c);
    const scene = new T.Scene();
    // A renderer stand-in: no GL, but every render pass the world issues during update (a pond's mirror scene into its
    // own target) is culled and COUNTED here as the extra pass it really is.
    let target: unknown = null;
    let extra = 0;
    let extraPasses = 0;
    const fake = {
      shadowMap: { enabled: false, type: 0 },
      capabilities: { getMaxAnisotropy: () => 1 },
      getContext: () => null,
      getRenderTarget: () => target,
      setRenderTarget: (t: unknown) => void (target = t),
      getActiveCubeFace: () => 0,
      getActiveMipmapLevel: () => 0,
      render: (sc: T.Object3D, camera: T.Camera) => {
        extraPasses++;
        extra += countDraws(sc, camera);
      },
    } as unknown as T.WebGLRenderer;
    const world = new InkWorldRenderer();
    const unserve = await serveShippedAssets(decodeURIComponent(new URL('../../public/', import.meta.url).pathname));
    let trees = 0;
    try {
      world.init(level, scene, fake);
      // the forest kit streams in: wait for the shipped one (InkWorldRenderer.ready once it lands; the field until then)
      const w = world as unknown as { ready?: Promise<void>; forest?: { meshes: T.Object3D[] }; grove?: { trees: unknown[] } };
      await w.ready;
      for (let t = 0; !w.forest && (w.grove?.trees.length ?? 0) > 0 && t < 400; t++) await new Promise((r) => setTimeout(r, 50));
      trees = w.grove?.trees.length ?? 0;
      if (trees) expect(w.forest?.meshes.length ?? 0, 'the shipped forest (public/nature/forest.glb) did not load: this guard must not measure the fallback').toBeGreaterThan(0);
    } finally {
      unserve();
    }
    const cam = new T.PerspectiveCamera(60, 16 / 9, 0.1, 4000);
    const rail = new Rail(c.route);
    const draws: number[] = [];
    const extras: number[] = [];
    let t = 0;
    let worst = { n: 0, at: '' };
    let most = { tris: 0, at: '' };
    for (let s = 0; s <= rail.length; s += 15) {
      const p = rail.sample(s);
      const y = level.terrain.heights.length ? terrainY(level, p.x, p.z) : 0;
      // the chase camera: 4.5 m behind, 2.2 m up, looking 6 m ahead at chest height
      cam.position.set(p.x - Math.sin(p.yaw) * 4.5, y + 2.2, p.z - Math.cos(p.yaw) * 4.5);
      cam.lookAt(p.x + Math.sin(p.yaw) * 6, y + 1.2, p.z + Math.cos(p.yaw) * 6);
      cam.updateMatrixWorld();
      t += 0.25;
      extra = 0;
      world.update(cam, t, 1 / 60, []);
      const n = countDraws(scene, cam) + extra;
      draws.push(n);
      extras.push(extra);
      const at = `s=${s.toFixed(0)} m (${p.x.toFixed(0)}, ${p.z.toFixed(0)})`;
      if (n > worst.n) worst = { n, at };
      const { tris } = census(scene, cam);
      if (tris > most.tris) most = { tris, at };
    }
    world.dispose?.();
    const mean = draws.reduce((a, b) => a + b, 0) / draws.length;
    const extraMean = extras.reduce((a, b) => a + b, 0) / extras.length;
    console.log(
      `[perf] ${c.name}: world draws along the route (shipped forest, ${trees} trees; main pass + pond reflections) mean ${mean.toFixed(0)}, max ${worst.n} at ${worst.at} (${draws.length} views; reflection passes ${extraPasses}, their draws mean ${extraMean.toFixed(1)}, max ${Math.max(0, ...extras)})`,
    );
    console.log(`[perf] ${c.name}: world triangles along the route (main pass): max ${(most.tris / 1e6).toFixed(2)} M at ${most.at}`);
    expect(worst.n).toBeLessThanOrEqual(BUDGET.drawsMax);
    expect(most.tris).toBeGreaterThan(0);
    expect(most.tris).toBeLessThanOrEqual(BUDGET.trisMax);
    expect(mean).toBeLessThanOrEqual(BUDGET.drawsMean);
  }, 120_000);

  it.runIf(BENCH)('sim step: wall time along the route (RN_BENCH=1)', () => {
    const g = gameSim(levelOf(c), c.route, 12);
    prepareNav(g.sim.physics); // the game builds nav at load
    for (let i = 0; i < 60; i++) g.step(); // JIT warm-up
    const times: number[] = [];
    while (g.s < g.rail.length) {
      const t0 = performance.now();
      g.step();
      times.push(performance.now() - t0);
    }
    const sorted = Float64Array.from(times).sort();
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    const p99 = percentile(sorted, 0.99);
    const max = sorted[sorted.length - 1];
    console.log(`[perf] ${c.name}: ${times.length} sim steps, ${g.sim.actors.length} actors — step mean ${mean.toFixed(2)} ms, p50 ${percentile(sorted, 0.5).toFixed(2)}, p99 ${p99.toFixed(2)}, max ${max.toFixed(1)} ms`);
    expect(p99).toBeLessThanOrEqual(BUDGET.stepP99);
    expect(max).toBeLessThanOrEqual(BUDGET.stepMax);
  }, 180_000);

  it('sim step: allocation along the route', async () => {
    const g = gameSim(levelOf(c), c.route, 24);
    prepareNav(g.sim.physics);
    for (let i = 0; i < 60; i++) g.step();
    const heap = await heapSampler();
    if (!heap) return; // no node:inspector (a browser runner): nothing to measure
    await heap.start();
    let steps = 0;
    while (g.s < g.rail.length) {
      g.step();
      steps++;
    }
    const alloc = await heap.stop();
    const perStep = alloc.bytes / steps;
    console.log(
      `[perf] ${c.name}: alloc ${(perStep / 1024).toFixed(1)} KiB per sim step over ${steps} steps (${((perStep * 60) / 1048576).toFixed(1)} MB/s at 60 Hz); top allocators per step:\n` +
        alloc.top.slice(0, 14).map(([k, v]) => `    ${(v / steps / 1024).toFixed(1).padStart(7)} KiB  ${k}`).join('\n'),
    );
    expect(perStep).toBeLessThanOrEqual(BUDGET.allocPerStep);
  }, 180_000);
});

/** Draw calls of one pass: visible renderables of `root` inside `camera`'s frustum (empty instance batches skipped). */
function countDraws(root: T.Object3D, camera: T.Camera): number {
  root.updateMatrixWorld();
  const frustum = new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  let n = 0;
  root.traverseVisible((o) => {
    const r = o as T.Mesh & { isInstancedMesh?: boolean; count?: number; isPoints?: boolean; isLine?: boolean };
    if (!(r.isMesh || r.isPoints || r.isLine)) return;
    if (r.isInstancedMesh && !r.count) return;
    if (r.frustumCulled && !frustum.intersectsObject(r)) return;
    n += Array.isArray(r.material) ? Math.max(1, r.geometry.groups.length) : 1;
  });
  return n;
}

function terrainY(level: Level, x: number, z: number): number {
  const t = level.terrain;
  const c = Math.max(0, Math.min(t.cols - 1, Math.round((x - t.originX) / t.cellSize)));
  const r = Math.max(0, Math.min(t.rows - 1, Math.round((z - t.originZ) / t.cellSize)));
  return t.heights[r * t.cols + c];
}

/** V8's sampling heap profiler through node:inspector, counting objects minor / major GCs already collected. */
async function heapSampler(): Promise<{ start(): Promise<void>; stop(): Promise<{ bytes: number; top: [string, number][] }> } | null> {
  let Session: new () => { connect(): void; post(m: string, p?: object): Promise<unknown>; disconnect(): void };
  try {
    ({ Session } = (await import(/* @vite-ignore */ 'node:inspector/promises' as string)) as { Session: typeof Session });
  } catch {
    return null;
  }
  const s = new Session();
  s.connect();
  return {
    async start() {
      await s.post('HeapProfiler.enable');
      await s.post('HeapProfiler.startSampling', { samplingInterval: 2048, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    },
    async stop() {
      const { profile } = (await s.post('HeapProfiler.stopSampling')) as { profile: { head: HeapNode } };
      s.disconnect();
      let bytes = 0;
      const by = new Map<string, number>();
      const walk = (n: HeapNode) => {
        bytes += n.selfSize;
        if (n.selfSize) {
          const f = n.callFrame;
          const k = `${f.functionName || '(anon)'}@${f.url.replace(/^.*\/src\//, '').replace(/\?.*$/, '')}:${f.lineNumber + 1}`;
          by.set(k, (by.get(k) ?? 0) + n.selfSize);
        }
        for (const ch of n.children) walk(ch);
      };
      walk(profile.head);
      return { bytes, top: [...by].sort((a, b) => b[1] - a[1]) };
    },
  };
}
interface HeapNode {
  selfSize: number;
  callFrame: { functionName: string; url: string; lineNumber: number };
  children: HeapNode[];
}
