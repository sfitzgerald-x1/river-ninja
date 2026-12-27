import * as T from 'three';
import { expect, it, vi } from 'vitest';
import type { Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { makeTestLevel } from '../../core/testLevel';
import { terrainFromFn } from '../../core/terrain';
import { forgeMouth } from './forge';
import { InkWorldRenderer } from './index';
import { stableGeometry } from './stables';

vi.mock('./contact', () => ({ contact: () => ({}) }));
vi.mock('./atlas', () => ({ loadAtlas: async () => new T.Texture() }));
vi.mock('./pigment', async original => ({
  ...await original<typeof import('./pigment')>(), inkField: () => new T.Texture(),
}));

const shed: Solid = { id: 1, leg: 4, material: 'wood', tag: 'stable-shed', box: box3(39, 64, 723, 45, 67.57, 729) };
const mouth = forgeMouth(shed);

it('looks through the full opening to solid firebrick, even after the atlas loads', () => {
  const [g] = stableGeometry(new Set([shed]), new T.BufferGeometry());
  const material = new T.MeshBasicMaterial({ side: T.DoubleSide });
  const yard = new T.Mesh(g, material);
  g.setDrawRange(0, Infinity); // include every decal, as in drawStables.ready
  const ray = new T.Raycaster();
  for (const y of [.36, .73, 1.04]) for (const z of [-.82, 0, .82]) {
    ray.set(mouth.clone().add(new T.Vector3(-2, y, z)), new T.Vector3(1, 0, 0));
    const depth = ray.intersectObject(yard)[0].point.x - mouth.x;
    expect(depth).toBeGreaterThan(.9);
    expect(depth).toBeLessThan(1.2);
  }
  for (const side of [-1, 1]) {
    ray.set(mouth.clone().add(new T.Vector3(.35, .54, 0)), new T.Vector3(0, 0, side));
    expect(ray.intersectObject(yard)[0].distance).toBeCloseTo(1.03, 1);
  }
  g.dispose(); material.dispose();
});

it('loads two local draws with depth-separated strokes and coals, culls and reuses them, then releases them', async () => {
  const world = new InkWorldRenderer(), level = makeTestLevel(), scene = new T.Scene();
  level.terrain = terrainFromFn(32, 718, 1, 21, 21, () => 64.17);
  level.zones = []; level.forts = []; level.rivers = []; level.decor = []; level.paths = []; level.solids = [shed];
  const camera = new T.PerspectiveCamera();
  const view = (distance: number, time: number) => {
    camera.position.copy(mouth); camera.position.x -= distance;
    camera.lookAt(mouth); camera.updateMatrixWorld();
    world.update(camera, time, 1 / 60, []);
  };
  const disposed = new Set<T.BufferGeometry>();
  try {
    world.init(level, scene, { shadowMap: {} } as T.WebGLRenderer);
    await world.ready;
    const detail = scene.getObjectsByProperty('isMesh', true).filter(m => m.name.startsWith('Forge ·')) as T.Mesh<T.BufferGeometry, T.ShaderMaterial>[];
    expect(detail).toHaveLength(2);
    expect(scene.getObjectsByProperty('isPointLight', true)).toHaveLength(0);
    view(90, 1);
    for (const { geometry, visible, material } of detail) {
      geometry.addEventListener('dispose', () => disposed.add(geometry));
      expect(visible).toBe(false);
      expect(!material.transparent || material.forceSinglePass).toBe(true);
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox!;
      expect(min.x).toBeGreaterThan(mouth.x);
      expect(max.x).toBeLessThan(mouth.x + 1.02);
      expect(max.x - min.x).toBeGreaterThan(.4);
      expect(Math.max(max.z - mouth.z, mouth.z - min.z)).toBeLessThan(1.03);
      // The centre tongues must rise over the heap even at world z ≈ 725.
      const stroke = geometry.getAttribute('stroke');
      if (material.transparent) {
        const roots = new Set<number>();
        for (let i = 0; i < stroke.count; i++) {
          if (stroke.getZ(i) < 0 || stroke.getZ(i) >= 10 || stroke.getY(i) !== 1) continue;
          expect(stroke.getW(i)).toBeGreaterThan(.36);
          expect(stroke.getW(i)).toBeLessThan(.7);
          roots.add(geometry.attributes.position.getX(i));
        }
        expect(roots.size).toBeGreaterThanOrEqual(3);
      }
    }
    view(4, 2);
    for (const mesh of detail) {
      expect(mesh.visible).toBe(true);
      expect(mesh.material.uniforms.time.value).toBe(2);
      expect(scene.getObjectByName(mesh.name)).toBe(mesh);
    }
  } finally { world.dispose(); }
  expect(disposed.size).toBe(2);
});
