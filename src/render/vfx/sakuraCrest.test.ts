import { expect, it, vi } from 'vitest';
import * as T from 'three';
import { SakuraCrest, type SakuraFrame } from './sakuraCrest';

function setup() {
  const scene = new T.Scene(), camera = new T.Camera();
  camera.position.set(0, 2, 9);
  const player = { x: 0, y: 0, z: 5 };
  const crest = new SakuraCrest(scene);
  const mesh = scene.children[0] as T.InstancedMesh<T.BufferGeometry, T.MeshBasicMaterial>;
  const wave: SakuraFrame = {
    age: 2, height: 2.8, width: 12, depth: 1.5, yaw: 0,
    arc: { x: 0, z: 0, lead: 2 },
    strips: [-4, 0, 4].map(x => ({ x, y: 0, z: 2 * (x / 6) ** 2, broken: -1 })),
  };
  const draw = (frame: SakuraFrame | null) => crest.update(camera, player, frame);
  return { scene, camera, crest, mesh, wave, draw };
}

it('switches from folded petals to maple leaves in the same batch and back', () => {
  const { mesh, wave, draw, scene } = setup();
  draw(wave);
  const pink = mesh.instanceColor!.array.slice(), petal = mesh.geometry;
  draw({ ...wave, autumn:true });
  expect(mesh.geometry).not.toBe(petal);
  expect(mesh.instanceColor!.array.slice(0,3)).not.toEqual(pink.slice(0,3));
  expect(mesh.geometry.index!.count).toBeLessThan(petal.index!.count);
  draw(wave);
  expect(mesh.instanceColor!.array).toEqual(pink);
  expect(scene.children).toHaveLength(1);
});

it('cups both sides and splits the tip into two lobes', () => {
  const { mesh } = setup();
  const pos = mesh.geometry.getAttribute('position');
  const rim = pos.count - 9;
  expect(pos.getZ(rim)).toBeGreaterThan(pos.getZ(rim + 4) + .06);
  expect(pos.getZ(rim + 8)).toBeCloseTo(pos.getZ(rim));
  for (const j of [2, 6]) expect(pos.getY(rim + j)).toBeGreaterThan(pos.getY(rim + 4) + .14);
  expect(mesh.geometry.index!.count).toBe(264);
});

it.each([.5, 2.8])('bounds the dense layers at %s m on a rotated sloping curve', height => {
  const { mesh, wave, draw, camera } = setup();
  // Keep the sight corridor outside the rotated wave so spray cannot replace a culled blade.
  camera.position.set(0, 3, 5);
  draw({ ...wave, height, yaw: Math.PI / 2,
    strips: wave.strips.map(s => ({ x: s.z, y: 1 + s.x / 6, z: -s.x, broken: -1 })) });
  const pos = mesh.geometry.getAttribute('position'), mat = new T.Matrix4(), v = new T.Vector3();
  let top = -Infinity, reach = 0;
  const bins = new Set<number>();
  // 21 sheets and 18 curled plumes precede the loose spray and litter.
  for (let i = 0; i < 21 * 82 + 18 * 18; i++) {
    mesh.getMatrixAt(i, mat);
    const x = -mat.elements[14];
    bins.add(Math.floor(x));
    const floor = 1 + wave.strips[Math.floor((x + 6) / 4)].x / 6;
    for (let j = 0; j < pos.count; j++) {
      v.fromBufferAttribute(pos, j).applyMatrix4(mat);
      top = Math.max(top, v.y - floor);
      reach = Math.max(reach, Math.abs(v.x - 2 * (x / 6) ** 2));
    }
  }
  expect(bins.size).toBe(12);
  expect(top).toBeLessThanOrEqual(height + .00001);
  expect(top).toBeGreaterThan(height - .05);
  expect(reach).toBeLessThanOrEqual(.75001);
  expect(reach).toBeGreaterThan(.65);
});

it('settles broken ends independently and leaves a low carpet', () => {
  const { mesh, wave, draw } = setup();
  const bounds = (center: number) => {
    draw({ ...wave, strips: wave.strips.map(s => ({ ...s, broken: s.x ? .6 : center })) });
    const m = new T.Matrix4(), box = new T.Box3();
    let middle = 0, edge = 0;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      const high = box.copy(mesh.geometry.boundingBox!).applyMatrix4(m).max.y;
      if (Math.abs(m.elements[12]) > 3) edge = Math.max(edge, high);
      else middle = Math.max(middle, high);
    }
    return { middle, edge };
  };
  const partial = bounds(-1);
  expect(partial.edge).toBeLessThan(.2);
  expect(partial.middle).toBeGreaterThan(2.7);
  expect(bounds(0).middle).toBeGreaterThan(1);
  expect(bounds(.6).middle).toBeLessThan(.2);
  expect(mesh.count).toBeGreaterThan(900);
});

it('cuts only the sight corridor and reuses the pool across casts', () => {
  const { camera, mesh, wave, draw } = setup();
  expect(mesh.visible).toBe(false);
  draw(wave);
  const pool = mesh.instanceMatrix, full = mesh.count;
  expect(full).toBe(2666);
  camera.position.z = -6;
  draw(wave);
  expect(mesh.count).toBeLessThan(full - 50);
  expect(mesh.count).toBeGreaterThan(.8 * full);
  draw(null);
  expect(mesh.visible).toBe(false);
  expect(mesh.count).toBe(0);
  camera.position.z = 9;
  draw(wave);
  expect(mesh.instanceMatrix).toBe(pool);
  expect(mesh.count).toBe(full);
  draw({ ...wave, strips: [] });
  expect(mesh.visible).toBe(false);
});

it('releases instance buffers, geometry and material and detaches from scene', () => {
  const { scene, mesh, crest, draw, wave } = setup();
  draw(wave);
  const released = vi.fn();
  mesh.addEventListener('dispose', released);
  mesh.geometry.addEventListener('dispose', released);
  mesh.material.addEventListener('dispose', released);
  crest.dispose();
  expect(released).toHaveBeenCalledTimes(3);
  expect(scene.children).toHaveLength(0);
});
