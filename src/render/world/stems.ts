import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Forms } from './forms';

/** Shared conservative bound for both draws; never drop a tree whose bark or
 * brush tips cross a frustum plane. Expanded when Grove attaches a crown. */
export class Stem {
  readonly box: T.Box3;
  readonly bounds: T.Sphere;
  readonly transform: T.Matrix4;
  readonly bamboo: boolean;
  visible = true;

  constructor(s: Solid) {
    this.box = new T.Box3(new T.Vector3().copy(s.box.min), new T.Vector3().copy(s.box.max));
    this.bounds = this.box.getBoundingSphere(new T.Sphere());
    this.bamboo = s.material === 'bamboo';
    const size = this.box.getSize(new T.Vector3()), p = this.bounds.center;
    this.transform = new T.Matrix4().makeScale(size.x, size.y, size.z).setPosition(p.x, s.box.min.y, p.z);
  }
}

// Three's shadow renderer uses shadow.camera.layers when non-default. The
// main camera sees only the detailed stems; the proxy never writes scene depth.
export const SHADOW_LAYER = 30;

function template(bamboo: boolean, width: number) {
  const forms = new Forms(), half = width / 2;
  forms.solid({ id: 73, material: bamboo ? 'bamboo' : 'wood', tag: 'trunk',
    box: { min: { x: -half, y: 0, z: -half }, max: { x: half, y: 6, z: half } } });
  return forms.geometry().scale(1 / width, 1 / 6, 1 / width);
}

export class StemBatches {
  readonly meshes: T.InstancedMesh[] = [];
  private readonly bark: T.InstancedMesh[] = [];
  private readonly proxies: T.InstancedMesh[] = [];
  private readonly direction: T.Vector3;
  private readonly offset = new T.Vector3();

  constructor(private stems: Stem[], material: T.Material, sun: T.Vector3) {
    this.direction = sun.clone().normalize();
    for (const bamboo of [false, true]) {
      const batch = stems.filter(s => s.bamboo === bamboo);
      if (!batch.length) continue;
      // Use the broadest cross-section so scaling a trunk back to its own
      // collider cannot amplify the 40 mm bevel, even on a custom level.
      const width = batch.reduce((w, s) => Math.max(w, s.transform.elements[0], s.transform.elements[10]), .8);
      const geometry = template(bamboo, width);
      for (const near of [true, false]) {
        const mesh = new T.InstancedMesh(geometry, material, batch.length);
        mesh.name = `${bamboo ? 'canes' : 'bark'}-${near ? 'near' : 'far'}`;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.renderOrder = -1;
        this.bark[Number(bamboo) * 2 + Number(!near)] = mesh;
        this.meshes.push(mesh);
      }
      // Use one silhouette per species at every distance. Even a distant clump
      // can cast across the player's feet when the sun is low.
      const caster = bamboo ? geometry : new T.CylinderGeometry(.47, .5, 1, 8).translate(0, .5, 0);
      const proxy = new T.InstancedMesh(caster, new T.MeshBasicMaterial(), batch.length);
      proxy.name = bamboo ? 'canes-shadow' : 'stem-shadow';
      proxy.layers.set(SHADOW_LAYER);
      proxy.castShadow = true;
      this.proxies[Number(bamboo)] = proxy;
      this.meshes.push(proxy);
    }
    for (const mesh of this.meshes) {
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.frustumCulled = false; // already compacted against the view or the sun below
      mesh.count = 0;
    }
  }

  update(eye: T.Vector3) {
    for (const mesh of this.meshes) mesh.count = 0;
    for (const stem of this.stems) {
      const near = stem.box.distanceToPoint(eye) <= 28;
      if (stem.visible) {
        const target = this.bark[Number(stem.bamboo) * 2 + Number(!near)];
        target.setMatrixAt(target.count++, stem.transform);
      }
      // Enclose the 68 m sun square, including texel snapping, in a cylinder.
      // Do not use the view frustum for shadows; light can enter from behind.
      const v = this.offset.subVectors(stem.bounds.center, eye), along = v.dot(this.direction);
      if (Math.abs(along) <= 105 + stem.bounds.radius && v.lengthSq() - along * along <= (49 + stem.bounds.radius) ** 2) {
        const proxy = this.proxies[Number(stem.bamboo)];
        proxy.setMatrixAt(proxy.count++, stem.transform);
      }
    }
    for (const mesh of this.meshes) {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
