import * as T from 'three';
import type { Level } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { createInkMaterial } from '../ink/material';
import { plantGeometry, type Plant } from './trees';
import { fanBrush } from './foliage';

export const treeKey = (x: number, z: number) => `${Math.round(x * 100)}:${Math.round(z * 100)}`;

const small = (kind: Plant) => kind === 'grass' || kind === 'cover' || kind === 'reeds';

// Share templates across spatial buckets. Compact the two GPU instance lists
// when the camera crosses a metre; the main and shadow frusta cull independently.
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

  build(material: T.Material, templates: Map<string, T.BufferGeometry>) {
    const make = (near: boolean) => {
      const name = `${this.kind}-${this.variant}-${near ? 'near' : 'far'}`;
      if (!templates.has(name)) templates.set(name, plantGeometry(this.kind, this.variant, near));
      const mesh = new T.InstancedMesh(templates.get(name)!, material, this.transforms.length);
      mesh.name = name;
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
    const near = small(this.kind) ? 21 : 42, far = small(this.kind) ? 64 : 190;
    this.near.count = this.far.count = 0;
    for (const m of this.transforms) {
      const e = m.elements;
      const d2 = (e[12] - eye.x) ** 2 + (e[13] - eye.y) ** 2 + (e[14] - eye.z) ** 2;
      if (d2 > far * far) continue;
      const mesh = d2 <= near * near ? this.near : this.far;
      mesh.setMatrixAt(mesh.count++, m);
    }
    this.refresh(this.near); this.refresh(this.far);
  }

  private refresh(mesh: T.InstancedMesh) {
    mesh.visible = mesh.count > 0;
    if (!mesh.visible) return;
    mesh.computeBoundingSphere();
    mesh.instanceMatrix.needsUpdate = true;
  }
}

export class Grove {
  private stands = new Map<string, Stand>();
  private eye = new T.Vector3(Infinity, Infinity, Infinity);
  readonly meshes: T.InstancedMesh[] = [];

  constructor(level: Level, trunks = new Set<string>()) {
    const plant = (kind: Plant, p: Vec3, scale: number, yaw: number, seed: number) => {
      const rigid = (kind === 'pine' || kind === 'blossom' || kind === 'bamboo') && trunks.has(treeKey(p.x, p.z));
      const variant = rigid ? 3 : kind === 'pine' ? Math.abs(seed) % 3 : 0;
      const span = small(kind) ? 16 : 40;
      const key = `${kind}-${variant}:${Math.floor(p.x / span)}:${Math.floor(p.z / span)}`;
      if (!this.stands.has(key)) this.stands.set(key, new Stand(kind, variant));
      this.stands.get(key)!.place(p, scale, yaw);
    };
    for (const d of level.decor) {
      const { kind, pos, scale, yaw, seed } = d;
      if (kind === 'pine' || kind === 'blossom' || kind === 'bamboo' || kind === 'grass' || kind === 'reeds') {
        plant(kind === 'grass' && d.tag === 'bush' ? 'bush' : kind, pos, scale, yaw, seed);
      }
    }
    const terrain = new Heightfield(level.terrain);
    for (const zone of level.zones) if (zone.kind === 'grass') {
      const { min, max } = zone.box, r = new Rng(zone.id);
      for (let x = min.x; x < max.x; x += .81) for (let z = min.z; z < max.z; z += .82) {
        const px = x + r.range(0, Math.min(.55, max.x - x));
        const pz = z + r.range(0, Math.min(.55, max.z - z));
        const y = Math.max(min.y, terrain.height(px, pz));
        const cover = Math.min(1.2, max.y - y);
        if (cover > 0) plant('cover', { x: px, y, z: pz }, cover * r.range(.91, 1), r.range(0, 6.28), 0);
      }
    }
    if (!this.stands.size) return;
    const material = createInkMaterial({ color: '#ffffff', vertexColors: true, foliage: true, side: T.DoubleSide, scale: .68, strength: 1.22 });
    const stamp = fanBrush();
    material.map = stamp;
    material.alphaTest = .15;
    material.addEventListener('dispose', () => stamp.dispose());
    material.shadowSide = T.DoubleSide;
    const templates = new Map<string, T.BufferGeometry>();
    for (const stand of this.stands.values()) this.meshes.push(...stand.build(material, templates));
  }

  update(eye: T.Vector3) {
    if (this.eye.distanceToSquared(eye) < 1) return;
    this.eye.copy(eye);
    for (const stand of this.stands.values()) stand.update(eye);
  }
}
