// THE BAMBOO VALLEY IS DRAWN (the captain, 2026-12-23). A join of `index.ts` settled for one side alone once lost every line that draws the
// stables, and neither a conflict marker nor a test showed it. So, on the built journey:
//  - the assembly calls each of the valley's own drawings, and the meshes with names of their own are in the scene;
//  - every bridge, crag and loose piece between the maze and the fortress has something drawn at its top.
import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world';
import { stubForestAssets } from './forestTestKit';
import { InkWorldRenderer } from './index';

const calls = vi.hoisted(() => new Map<string, number>());
const counted = vi.hoisted(() => async (load: () => Promise<unknown>, ...names: string[]) => {
  const real = await load() as Record<string, (...a: unknown[]) => unknown>, out = { ...real };
  for (const n of names) {
    if (typeof real[n] !== 'function') throw new Error(`${n} is gone`);
    out[n] = (...a) => { calls.set(n, (calls.get(n) ?? 0) + 1); return real[n](...a); };
  }
  return out;
});
// Node has no canvas: one that takes every stroke and keeps none.
const paper: unknown = new Proxy(() => paper, {
  get: (_, k) => k === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(4 * w * h) }) : k === Symbol.toPrimitive ? () => 0 : paper,
  set: () => true,
});
vi.mock('./contact', () => ({ contact: () => ({}) }));
vi.mock('./pigment', async (load) => ({ ...await load<typeof import('./pigment')>(), inkField: () => new T.Texture() }));
vi.mock('./stables', (load) => counted(load, 'stablePieces', 'drawStables'));
vi.mock('./collapsedBridge', (load) => counted(load, 'stoneCrossing'));
vi.mock('./trodden', (load) => counted(load, 'trodden'));
vi.mock('./snowBanks', (load) => counted(load, 'snowBanks'));
vi.mock('./snowCrag', (load) => counted(load, 'isCrag'));
vi.mock('./scarpShade', (load) => counted(load, 'scarpShade'));
vi.mock('./forestReeds', (load) => counted(load, 'forestReeds'));
vi.mock('./forestCanes', (load) => counted(load, 'forestCanes'));

const DRAWINGS = ['stablePieces', 'drawStables', 'stoneCrossing', 'trodden', 'snowBanks', 'isCrag', 'scarpShade', 'forestReeds', 'forestCanes'];
const MESHES = ['Fortress stables', 'Stable trail cover', 'Snow furrows', 'Snow tracks', 'Cane shafts', 'Cane sprays'];
const PIECES = ['bridge', 'wood-bridge-deck', 'bridge-span', 'bridge-pillar', 'climb-face', 'snow-crag', 'stable-barn', 'stable-long', 'stable-shed',
  'stable-fence', 'stable-trough', 'stable-cart', 'stable-hay', 'stable-crates'];

const world = new InkWorldRenderer();
afterEach(() => { world.dispose(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('draws the valley: its own drawings are called, its meshes are there, and no bridge, crag or yard piece is missing', { timeout: 180_000 }, async () => {
  const level = buildJourney(1), scene = new T.Scene(), field = new Heightfield(level.terrain);
  await stubForestAssets();
  vi.stubGlobal('Path2D', class {});
  vi.stubGlobal('document', { createElement: () => ({ width: 1, height: 1, getContext: () => paper }) });
  vi.spyOn(T.TextureLoader.prototype, 'load').mockImplementation((_url, onLoad) => {
    const t = new T.Texture<HTMLImageElement>();
    onLoad?.(t);
    return t;
  });
  world.init(level, scene, { shadowMap: {} } as T.WebGLRenderer);
  await world.ready;
  expect(DRAWINGS.filter((n) => !calls.get(n)), 'drawings nobody calls').toEqual([]);
  expect(MESHES.filter((n) => !scene.getObjectByName(n)), 'meshes that are not in the scene').toEqual([]);

  const mid = (b: { min: T.Vector3Like; max: T.Vector3Like }) => ({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2 });
  // (an old plank deck under a new arch keeps its id and is sunk under the river bed, `woodBridge.ts`: nobody sees it)
  const buried = (s: { box: { min: T.Vector3Like; max: T.Vector3Like } }) => s.box.max.y < field.height(mid(s.box).x, mid(s.box).z);
  const pieces = level.solids.filter((s) => PIECES.includes(s.tag ?? '') && mid(s.box).z > 545 && mid(s.box).z < 748 && !buried(s));
  expect(PIECES.filter((t) => !pieces.some((s) => s.tag === t)), 'pieces the level no longer has').toEqual([]);
  const missing = new Set(pieces), v = new T.Vector3(), M = 0.4;
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!(o instanceof T.Mesh) || o instanceof T.InstancedMesh || !o.geometry.attributes.position) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count && missing.size; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
      if (v.z < 540 || v.z > 755) continue;
      for (const s of missing) {
        const { min, max } = s.box;
        if (v.x < min.x - M || v.x > max.x + M || v.z < min.z - M || v.z > max.z + M || Math.abs(v.y - max.y) > M) continue;
        if (v.y > field.height(v.x, v.z) + 0.15) missing.delete(s); // (the snow itself is no drawing of a piece)
      }
    }
  });
  expect([...missing].map((s) => `${s.tag} #${s.id} at ${mid(s.box).x.toFixed(1)}, ${mid(s.box).z.toFixed(1)}`), 'pieces with nothing drawn at their top').toEqual([]);
});
