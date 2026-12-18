import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Level, Zone } from '../../core/contract';
import { Rng, type Vec3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { createInkMaterial } from '../ink/material';
import { horizonCrown, plantGeometry, type Plant } from './trees';
import { fanBrush } from './foliage';

export const treeKey = (x: number, z: number) => `${Math.round(x * 1000)}:${Math.round(z * 1000)}`;

// World rounds decor and both collider faces separately to millimetres. A
// reconstructed centre can differ by half a millimetre on either axis.
export function trunkCenters(level: Level) {
  const centers = new Set<string>();
  for (const { tag, box: { min, max } } of level.solids) {
    if (tag !== 'trunk' || max.y - min.y <= Math.max(max.x - min.x, max.z - min.z)) continue;
    // In integer millimetres, accept either neighbour of a half-mm centre.
    const x = (Math.round(min.x * 1000) + Math.round(max.x * 1000)) / 2;
    const z = (Math.round(min.z * 1000) + Math.round(max.z * 1000)) / 2;
    for (const a of [Math.floor(x), Math.ceil(x)]) for (const b of [Math.floor(z), Math.ceil(z)]) {
      centers.add(`${a}:${b}`);
    }
  }
  return centers;
}

const small = (kind: Plant) => kind === 'grass' || kind === 'cover' || kind === 'reeds';

// Flat clumps (including elevated solids) can still share their template. Cover
// spreads at most (.19 + .49) * 1.3 * 1.2 m. Check every touched bilinear cell.
function sloped(p: Vec3, floor: number, terrain: Heightfield) {
  const { originX, originZ, cellSize } = terrain.data;
  const right = Math.ceil((p.x + 1.2 - originX) / cellSize);
  const bottom = Math.ceil((p.z + 1.2 - originZ) / cellSize);
  for (let row = Math.floor((p.z - 1.2 - originZ) / cellSize); row <= bottom; row++) {
    for (let col = Math.floor((p.x - 1.2 - originX) / cellSize); col <= right; col++) {
      if (Math.abs(Math.max(floor, terrain.vertex(col, row)) - p.y) > 1e-6) return true;
    }
  }
  return false;
}

// Bake one small patch per LOD, retaining the shared instance/culling path for
// the patch as a whole. Sample *after* rotation and scale, even at blade roots.
function drape(template: T.BufferGeometry, transforms: T.Matrix4[], center: T.Vector3, zone: Zone, terrain: Heightfield) {
  const g = mergeGeometries(Array(transforms.length).fill(template));
  const local = template.attributes.position, pos = g.attributes.position, p = new T.Vector3();
  for (let i = 0; i < transforms.length; i++) {
    const m = transforms[i];
    for (let j = 0; j < local.count; j++) {
      p.fromBufferAttribute(local, j).applyMatrix4(m);
      const support = Math.max(zone.box.min.y, terrain.height(p.x, p.z));
      p.y = support + (p.y - m.elements[13]);
      p.sub(center);
      pos.setXYZ(i * local.count + j, p.x, p.y, p.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

// Share templates across spatial buckets. Compact the two GPU instance lists
// when the camera crosses a metre; the main and shadow frusta cull independently.
class Stand {
  private transforms: T.Matrix4[] = [];
  private near!: T.InstancedMesh;
  private far!: T.InstancedMesh;
  constructor(readonly kind: Plant, readonly variant: number, readonly slope?: Zone) {}

  place(p: Vec3, scale: number, yaw: number) {
    const matrix = new T.Matrix4().makeRotationY(yaw);
    matrix.scale(new T.Vector3(scale, scale, scale)).setPosition(p.x, p.y, p.z);
    this.transforms.push(matrix);
  }

  build(material: T.Material, templates: Map<string, T.BufferGeometry>, terrain: Heightfield) {
    const clumps = this.transforms, center = new T.Vector3();
    if (this.slope) {
      const p = new T.Vector3();
      for (const m of clumps) center.add(p.setFromMatrixPosition(m));
      center.divideScalar(clumps.length);
      this.transforms = [new T.Matrix4().setPosition(center)];
    }
    const make = (near: boolean) => {
      const name = `${this.kind}-${this.variant}-${near ? 'near' : 'far'}`;
      if (!templates.has(name)) templates.set(name, plantGeometry(this.kind, this.variant, near));
      const template = templates.get(name)!;
      const geometry = this.slope ? drape(template, clumps, center, this.slope, terrain) : template;
      const mesh = new T.InstancedMesh(geometry, material, this.transforms.length);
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

  update(eye: T.Vector3, distant?: T.InstancedMesh) {
    const near = small(this.kind) ? 21 : 42, far = small(this.kind) ? 64 : distant ? 130 : 190;
    this.near.count = this.far.count = 0;
    for (const m of this.transforms) {
      const e = m.elements;
      const d2 = (e[12] - eye.x) ** 2 + (e[13] - eye.y) ** 2 + (e[14] - eye.z) ** 2;
      if (d2 > far * far) {
        // A solid trunk remains batched out to the camera's far plane.
        if (distant) distant.setMatrixAt(distant.count++, m);
        continue;
      }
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
  private horizon = new Map<Plant, T.InstancedMesh>();
  private eye = new T.Vector3(Infinity, Infinity, Infinity);
  readonly meshes: T.InstancedMesh[] = [];

  constructor(level: Level) {
    const trunks = trunkCenters(level), paired = new Map<Plant, number>();
    const plant = (kind: Plant, p: Vec3, scale: number, yaw: number, seed: number, slope?: Zone) => {
      const rigid = (kind === 'pine' || kind === 'blossom' || kind === 'bamboo') && trunks.has(treeKey(p.x, p.z));
      if (rigid) paired.set(kind, (paired.get(kind) ?? 0) + 1);
      const variant = rigid ? 3 : kind === 'pine' ? Math.abs(seed) % 3 : 0;
      const span = slope ? 8 : small(kind) ? 24 : 60;
      const key = `${kind}-${variant}:${slope?.id}:${Math.floor(p.x / span)}:${Math.floor(p.z / span)}`;
      if (!this.stands.has(key)) this.stands.set(key, new Stand(kind, variant, slope));
      this.stands.get(key)!.place(p, scale, yaw);
    };
    const terrain = new Heightfield(level.terrain);
    const coverZones = level.zones.filter(z => z.kind === 'grass');
    for (const d of level.decor) {
      const { kind, pos, scale, yaw, seed } = d;
      if (kind === 'reeds' && terrain.normal(pos.x, pos.z).y < .66) continue;
      // The draped cover below supersedes decorative tufts in the same volume.
      if (kind === 'grass' && d.tag !== 'bush' && coverZones.some(({ box: { min, max } }) =>
        pos.x >= min.x && pos.x <= max.x && pos.z >= min.z && pos.z <= max.z &&
        pos.y >= min.y - .01 && pos.y < max.y)) continue;
      if (kind === 'pine' || kind === 'blossom' || kind === 'bamboo' || kind === 'grass' || kind === 'reeds') {
        plant(kind === 'grass' && d.tag === 'bush' ? 'bush' : kind, pos, scale, yaw, seed);
      }
    }
    for (const zone of coverZones) {
      const { min, max } = zone.box, r = new Rng(zone.id);
      for (let x = min.x; x < max.x; x += .81) for (let z = min.z; z < max.z; z += .82) {
        const px = x + r.range(0, Math.min(.55, max.x - x));
        const pz = z + r.range(0, Math.min(.55, max.z - z));
        const y = Math.max(min.y, terrain.height(px, pz));
        const cover = Math.min(1.2, max.y - y);
        if (cover <= 0) continue;
        const p = { x: px, y, z: pz };
        const slope = sloped(p, min.y, terrain) ? zone : undefined;
        plant('cover', p, cover * r.range(.91, 1), r.range(0, 6.28), 0, slope);
      }
    }
    if (!this.stands.size) return;
    const materials = new Map<boolean, T.MeshLambertMaterial>(), templates = new Map<string, T.BufferGeometry>();
    for (const stand of this.stands.values()) {
      const blossom = stand.kind === 'blossom';
      if (!materials.has(blossom)) {
        const material = createInkMaterial({ color: '#ffffff', vertexColors: true, foliage: true, side: T.DoubleSide, scale: .68, strength: 1.22 });
        const stamp = fanBrush(blossom);
        material.map = stamp;
        material.alphaTest = .15;
        material.addEventListener('dispose', () => stamp.dispose());
        material.shadowSide = T.DoubleSide;
        materials.set(blossom, material);
      }
      this.meshes.push(...stand.build(materials.get(blossom)!, templates, terrain));
    }
    // One draw per species across all distant stands, not one per spatial bucket.
    for (const [kind, size] of paired) {
      const { map, alphaTest } = materials.get(kind === 'blossom')!;
      const wash = new T.MeshBasicMaterial({ map, alphaTest, vertexColors: true, side: T.DoubleSide });
      const mesh = new T.InstancedMesh(horizonCrown(kind), wash, size);
      // A level-spanning batch surrounds the eye: no per-metre sphere rebuild.
      mesh.frustumCulled = false;
      mesh.name = `${kind}-horizon`;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.count = 0;
      this.horizon.set(kind, mesh);
      this.meshes.push(mesh);
    }
  }

  update(eye: T.Vector3) {
    if (this.eye.distanceToSquared(eye) < 1) return;
    this.eye.copy(eye);
    for (const mesh of this.horizon.values()) mesh.count = 0;
    for (const stand of this.stands.values()) stand.update(eye, stand.variant === 3 ? this.horizon.get(stand.kind) : undefined);
    for (const mesh of this.horizon.values()) {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
