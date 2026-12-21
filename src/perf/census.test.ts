import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { census } from './census';

// The census must count what three's main pass submits (WebGLRenderer.projectObject + renderBufferDirect): layers,
// draw ranges, groups with invisible materials, instance counts.
function view(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  cam.position.set(0, 0, 10);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  return cam;
}
const box = () => new THREE.BoxGeometry(1, 1, 1, 2, 2, 2); // 48 triangles (indexed: 144 elements)

describe('census counts what the main pass submits', () => {
  it("skips objects off the camera's layers (a shadow-only proxy) and honours drawRange", () => {
    const scene = new THREE.Scene();
    const proxy = new THREE.Mesh(box(), new THREE.MeshBasicMaterial());
    proxy.layers.set(1); // not on the camera's layer 0: three never draws it in this pass
    proxy.name = 'proxy';
    const ranged = new THREE.Mesh(box(), new THREE.MeshBasicMaterial());
    ranged.geometry.setDrawRange(0, 3); // one triangle of 48
    ranged.name = 'ranged';
    scene.add(proxy, ranged);
    const c = census(scene, view());
    expect(c.draws).toBe(1);
    expect(c.tris).toBe(1);
    expect(c.rows.map((r) => r.owner)).toEqual(['ranged']);
  });

  it('an object on the camera layer counts even when its parent is on another layer (layers are not inherited)', () => {
    const scene = new THREE.Scene();
    const parent = new THREE.Group();
    parent.layers.set(2);
    parent.name = 'p';
    parent.add(new THREE.Mesh(box(), new THREE.MeshBasicMaterial()));
    scene.add(parent);
    expect(census(scene, view())).toMatchObject({ draws: 1, tris: 48 });
  });

  it('an empty draw range, an invisible material and an InstancedMesh at count 0 submit nothing', () => {
    const scene = new THREE.Scene();
    const empty = new THREE.Mesh(box(), new THREE.MeshBasicMaterial());
    empty.geometry.setDrawRange(144, 30); // starts past the end
    const hidden = new THREE.Mesh(box(), new THREE.MeshBasicMaterial({ visible: false }));
    const none = new THREE.InstancedMesh(box(), new THREE.MeshBasicMaterial(), 10);
    none.count = 0;
    scene.add(empty, hidden, none);
    expect(census(scene, view())).toMatchObject({ draws: 0, tris: 0 });
  });

  it('multi-material: one draw per group with a visible material, each clipped to the draw range; instances multiply', () => {
    const scene = new THREE.Scene();
    const g = box(); // BoxGeometry: 6 groups of 24 elements (8 triangles each)
    g.setDrawRange(0, 60); // groups 0, 1 whole (48), group 2 partly (12 → 4 triangles)
    const mats = [0, 1, 2, 3, 4, 5].map(() => new THREE.MeshBasicMaterial());
    mats[1].visible = false; // its group is skipped
    const multi = new THREE.Mesh(g, mats);
    const inst = new THREE.InstancedMesh(box(), new THREE.MeshBasicMaterial(), 5);
    inst.count = 3;
    inst.frustumCulled = false;
    scene.add(multi, inst);
    const c = census(scene, view());
    // multi: group 0 (8 tris) + group 2 clipped (4 tris) = 2 draws; inst: 1 draw × 48 × 3
    expect(c.draws).toBe(3);
    expect(c.tris).toBe(8 + 4 + 48 * 3);
  });

  it('a plain InstancedBufferGeometry (camera-facing cards) multiplies by its instance count, bounded by its attributes', () => {
    const scene = new THREE.Scene();
    const cards = (instanceCount: number, roots: number) => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
      g.setIndex([0, 1, 2, 0, 2, 3]); // 2 triangles per card
      g.setAttribute('root', new THREE.InstancedBufferAttribute(new Float32Array(roots * 4), 4));
      g.instanceCount = instanceCount;
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
      m.frustumCulled = false;
      return m;
    };
    scene.add(cards(500, 500), cards(Infinity, 300), cards(800, 200), cards(0, 50));
    // 500 + 300 (instanceCount Infinity: the attribute's 300) + 200 (bounded by the attribute) cards; the empty one draws nothing
    expect(census(scene, view())).toMatchObject({ draws: 3, tris: (500 + 300 + 200) * 2 });
  });

  it('instanced attributes bound instances by count × meshPerAttribute, interleaved ones too', () => {
    const scene = new THREE.Scene();
    const quad = () => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
      g.setIndex([0, 1, 2, 0, 2, 3]); // 2 triangles
      return g;
    };
    const mesh = (g: THREE.BufferGeometry) => {
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
      m.frustumCulled = false;
      return m;
    };
    // two entries, each reused by two instances: four instances
    const reused = quad();
    reused.setAttribute('root', new THREE.InstancedBufferAttribute(new Float32Array(2 * 4), 4, false, 2));
    // an interleaved instanced buffer: 3 entries × meshPerAttribute 3 = 9 instances (instanceCount 20 is bounded)
    const inter = quad();
    const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(3 * 4), 4, 3);
    inter.setAttribute('offset', new THREE.InterleavedBufferAttribute(buf, 3, 0));
    inter.instanceCount = 20;
    scene.add(mesh(reused), mesh(inter));
    expect(census(scene, view())).toMatchObject({ draws: 2, tris: (4 + 9) * 2 });
  });
});
