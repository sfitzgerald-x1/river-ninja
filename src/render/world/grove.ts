import * as T from 'three';
import type { Level } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';
import { createInkMaterial } from '../ink/material';
import { plantGeometry, type Plant } from './trees';
import { fanBrush } from './foliage';

export const treeKey = (x: number, z: number) => `${Math.round(x * 100)}:${Math.round(z * 100)}`;

// Keep an immutable source matrix per plant. Compact the two GPU instance lists
// when the camera crosses a metre, never rebuild geometry or allocate per frame.
class Stand {
  private transforms: T.Matrix4[] = [];
  private near!: T.InstancedMesh;
  private far!: T.InstancedMesh;
  constructor(readonly kind: Plant, readonly variant: number) {}

  place(p: Vec3, scale: number, yaw: number) {
    const matrix = new T.Matrix4().makeRotationY(yaw);
    matrix.scale(new T.Vector3(scale, scale, scale)).setPosition(p.x, p.y, p.z);
    this.transforms.push(matrix);
  }

  build(material: T.Material) {
    const make = (near: boolean) => {
      const mesh = new T.InstancedMesh(plantGeometry(this.kind, this.variant, near), material, this.transforms.length);
      mesh.name = `${this.kind}-${this.variant}-${near ? 'near' : 'far'}`;
      mesh.frustumCulled = false; // dynamic bounds; culling is by distance below
      mesh.castShadow = near;
      mesh.receiveShadow = true;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.count = 0;
      return mesh;
    };
    this.near = make(true); this.far = make(false);
    return [this.near, this.far];
  }

  update(eye: T.Vector3) {
    const small = this.kind === 'grass' || this.kind === 'reeds';
    const near = small ? 21 : 42, far = small ? 64 : 190;
    this.near.count = this.far.count = 0;
    for (const m of this.transforms) {
      const e = m.elements;
      const d2 = (e[12] - eye.x) ** 2 + (e[13] - eye.y) ** 2 + (e[14] - eye.z) ** 2;
      if (d2 > far * far) continue;
      const mesh = d2 <= near * near ? this.near : this.far;
      mesh.setMatrixAt(mesh.count++, m);
    }
    this.near.instanceMatrix.needsUpdate = this.far.instanceMatrix.needsUpdate = true;
    this.near.visible = !!this.near.count; this.far.visible = !!this.far.count;
  }
}

export class Grove {
  private stands = new Map<string, Stand>();
  private eye = new T.Vector3(Infinity, Infinity, Infinity);
  readonly meshes: T.InstancedMesh[] = [];

  constructor(level: Level, trunks = new Set<string>()) {
    const plant = (kind: Plant, p: Vec3, scale: number, yaw: number, seed: number) => {
      const rigid = (kind === 'pine' || kind === 'blossom' || kind === 'bamboo') && trunks.has(treeKey(p.x, p.z));
      const variant = rigid ? 3 : kind === 'pine' ? Math.abs(seed) % 3 : 0, key = `${kind}-${variant}`;
      if (!this.stands.has(key)) this.stands.set(key, new Stand(kind, variant));
      this.stands.get(key)!.place(p, scale, yaw);
    };
    for (const d of level.decor) {
      const { kind, pos, scale, yaw, seed } = d;
      if (kind === 'pine' || kind === 'blossom' || kind === 'bamboo' || kind === 'grass' || kind === 'reeds') {
        plant(kind === 'grass' && d.tag === 'bush' ? 'bush' : kind, pos, scale, yaw, seed);
      }
    }
    for (const zone of level.zones) if (zone.kind === 'grass') {
      const { min, max } = zone.box, r = new Rng(zone.id);
      for (let x = min.x; x < max.x; x += .81) for (let z = min.z; z < max.z; z += .82) {
        plant('grass', { x: x + r.range(0, .55), y: min.y, z: z + r.range(0, .55) }, (max.y - min.y) * r.range(1.4, 1.95), r.range(0, 6.28), 0);
      }
    }
    if (!this.stands.size) return;
    const material = createInkMaterial({ color: '#ffffff', vertexColors: true, foliage: true, side: T.DoubleSide, scale: .68, strength: 1.22 });
    const stamp = fanBrush();
    material.map = stamp;
    material.alphaTest = .15;
    material.addEventListener('dispose', () => stamp.dispose());
    material.shadowSide = T.DoubleSide;
    for (const stand of this.stands.values()) this.meshes.push(...stand.build(material));
  }

  update(eye: T.Vector3) {
    if (this.eye.distanceToSquared(eye) < 1) return;
    this.eye.copy(eye);
    for (const stand of this.stands.values()) stand.update(eye);
  }
}
