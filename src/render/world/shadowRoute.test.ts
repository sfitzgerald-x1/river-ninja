// THE SUN'S PASS, COUNTED. Along each route the triangles the static world hands to the shadow pass are counted by
// three's own rules (visible, a caster on the light's layers, in the light's frustum, index × instances), once with the
// painted index and once with the one `onBeforeShadow` lends. Characters are not in the scene.
//   npx vitest run src/render/world/shadowRoute.test.ts
import * as T from 'three';
import { afterEach, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { Heightfield } from '../../core/terrain';
import { serveShippedAssets, stubCanvas } from '../../perf/headless';
import { Rail, type RailPoint } from '../../perf/route';
import { buildJourney, buildRiverValley, MAIN_ROUTE } from '../../world';
import { InkWorldRenderer } from './index';

const SIDE = { [T.FrontSide]: T.BackSide, [T.BackSide]: T.FrontSide, [T.DoubleSide]: T.DoubleSide };
const GROUPS = ['forts, roofs, walls', 'trunks', 'other'] as const;

let world: InkWorldRenderer | undefined, unserve: (() => void) | undefined;
afterEach(() => { world?.dispose(); unserve?.(); world = unserve = undefined; });

it.each<[string, () => Level, (level: Level) => readonly RailPoint[]]>([
  ['valley', () => buildRiverValley(), () => MAIN_ROUTE],
  ['journey', () => buildJourney(1), level => level.checkpoints.map(c => c.pos)],
])('%s: the static casters send at least 30%% fewer triangles on the run', async (name, build, route) => {
  stubCanvas();
  unserve = await serveShippedAssets(decodeURIComponent(new URL('../../../public/', import.meta.url).pathname));
  const level = build(), scene = new T.Scene(), field = new Heightfield(level.terrain);
  let target: unknown = null;
  world = new InkWorldRenderer();
  world.init(level, scene, {
    shadowMap: {}, capabilities: { getMaxAnisotropy: () => 1 }, getContext: () => null,
    getRenderTarget: () => target, setRenderTarget: (t: unknown) => void (target = t),
    getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, render() {},
  } as unknown as T.WebGLRenderer);
  await world.ready;
  const lights: T.DirectionalLight[] = [];
  scene.traverse(o => { if (o instanceof T.DirectionalLight && o.castShadow) lights.push(o); });
  expect(lights).toHaveLength(1);
  const [light] = lights, { shadow } = light, camera = new T.PerspectiveCamera(60, 16 / 9, .1, 4000);
  const rail = new Rail(route(level)), none = undefined as never, views: Record<typeof GROUPS[number], [number, number]>[] = [];
  for (let s = 0; s <= rail.length; s += 15) {
    const { x, z, yaw } = rail.sample(s), dx = Math.sin(yaw), dz = Math.cos(yaw), y = field.height(x, z);
    camera.position.set(x - 4.5 * dx, y + 2.2, z - 4.5 * dz);
    camera.lookAt(x + 6 * dx, y + 1.2, z + 6 * dz);
    camera.updateMatrixWorld();
    world.update(camera, s / 9, 1 / 60, []);
    scene.updateMatrixWorld();
    shadow.updateMatrices(light);
    const frustum = shadow.getFrustum(), view = Object.fromEntries(GROUPS.map(g => [g, [0, 0]])) as typeof views[number];
    scene.traverseVisible(o => {
      const mesh = o as T.InstancedMesh;
      if (!mesh.isMesh || !mesh.castShadow || !mesh.layers.test(shadow.camera.layers)) return;
      if (mesh.frustumCulled && !frustum.intersectsObject(mesh)) return;
      const { geometry } = mesh, material = mesh.material as T.Material;
      const depth = { side: material.shadowSide ?? SIDE[material.side] } as T.Material;
      const count = () => {
        const { index, drawRange, attributes } = geometry;
        return Math.max(0, Math.min(index?.count ?? attributes.position.count, drawRange.start + drawRange.count) - drawRange.start) / 3 *
          (mesh.isInstancedMesh ? mesh.count : 1);
      };
      const painted = geometry.index, before = count();
      mesh.onBeforeShadow(none, none, camera, shadow.camera, geometry, depth, none);
      const after = count(), lent = geometry.index !== painted;
      mesh.onAfterShadow(none, none, camera, shadow.camera, geometry, depth, none);
      expect(geometry.index).toBe(painted);
      const sum = view[mesh.name === 'stem-shadow' ? 'trunks' : lent ? 'forts, roofs, walls' : 'other'];
      sum[0] += before; sum[1] += after;
    });
    views.push(view);
  }
  const total = (groups: readonly typeof GROUPS[number][], i: 0 | 1) => views.reduce((n, v) => n + groups.reduce((m, g) => m + v[g][i], 0), 0);
  const line = (label: string, groups: readonly typeof GROUPS[number][]) => {
    const [before, after] = [total(groups, 0), total(groups, 1)];
    console.log(`[shadow] ${name}, ${label}: mean ${(before / views.length).toFixed(0)} -> ${(after / views.length).toFixed(0)} triangles a picture (-${(100 * (1 - after / before)).toFixed(1)}%, ${views.length} views)`);
    return after / before;
  };
  const forts = line(GROUPS[0], [GROUPS[0]]);
  line(GROUPS[1], [GROUPS[1]]);
  line('all of the world', GROUPS);
  expect(forts).toBeLessThanOrEqual(.7);
}, 180_000);
