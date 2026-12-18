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
  readonly stalks: T.Matrix4[];
  visible = true;
  active = true;

  constructor(s: Solid) {
    this.box = new T.Box3(new T.Vector3().copy(s.box.min), new T.Vector3().copy(s.box.max));
    this.bounds = this.box.getBoundingSphere(new T.Sphere());
    this.bamboo = s.material === 'bamboo';
    const size = this.box.getSize(new T.Vector3()), p = this.bounds.center;
    // Physics inscribes the cylinder in the shorter footprint dimension.
    // Keep box bounds conservative for culling, but never stretch the bark.
    if (s.shape === 'cylinder') size.x = size.z = Math.min(size.x, size.z);
    this.transform = new T.Matrix4().makeScale(size.x, size.y, size.z).setPosition(p.x, s.box.min.y, p.z);
    this.stalks = [this.transform];
    if (this.bamboo && Math.max(size.x,size.z) > .25) {
      const diameter = Math.min(size.x, size.z);
      const width = Math.min(.25, diameter);
      this.stalks = [new T.Matrix4().makeScale(width,size.y,width).setPosition(p.x,s.box.min.y,p.z)];
      // Older levels had one large box per grove cluster. Keep the middle
      // cane and two outliers there only, not a wall of perimeter poles.
      if (diameter >= .65) for (const side of [-1,1]) {
        const a = s.id * 2.4 + side * 1.43, reach = .5 * (diameter - .15);
        this.stalks.push(new T.Matrix4().makeScale(.15,size.y*(.76+side*.085),.15)
          .setPosition(p.x+Math.cos(a)*reach,s.box.min.y,p.z+Math.sin(a)*reach));
      }
    }
  }
}

// Three's shadow renderer uses shadow.camera.layers when non-default. The
// main camera sees only the detailed stems; the proxy never writes scene depth.
export const SHADOW_LAYER = 30;

// A bark sleeve grafts the artist's crooked forks to the climbable envelope.
// Flutes rotate up the bole. Through the perch its radius stays in [.91, 1]
// times the supplied half width; only the leader above the perch bends freely.
export function bole() {
  const xyz: number[] = [], tint: number[] = [], indices: number[] = [];
  const n = 24;
  const rings = [0,.085,.14,.2,.27,.35,.46,.57,.68,.79,.88,.95,1,1.035,1.065,1.1,1.14];
  for (const [j,y] of rings.entries()) {
    const t = Math.min(1,y), tip = (y-t)/.14;
    for (let i=0; i<n; i++) {
      const a = 2*Math.PI*i/n + .28*Math.sin(t*5);
      const groove = Math.sin(6*a+5*t) * .5 + Math.cos(9*a-11*t) * .5;
      const ridge = .019*groove + .018*Math.sin(a + 9*t);
      const radius = Math.min(1,.99 - .038*t + ridge) * (1 - .98*tip);
      const x = radius*Math.cos(a) + tip*.18, z = radius*Math.sin(a) + tip*tip*.15;
      xyz.push(x*.5, y, z*.5);
      const normal = a + .12*Math.sin(6*a+5*t);
      tint.push(Math.round(127.5*(1+Math.cos(normal))), Math.round(127.5*(1+Math.sin(normal))), 72, 6);
      const k = j*n+i, next = j*n+(i+1)%n;
      if (j) indices.push(k-n,k,next-n,next-n,k,next);
      if (j===rings.length-1 && i>0 && i<n-1) indices.push(j*n,next,k,0,i,i+1);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('color',new T.Uint8BufferAttribute(tint,4,true));
  return geometry.setIndex(indices);
}

function caneTemplate() {
  const forms = new Forms(), width = .2, half = width / 2;
  forms.solid({ id: 73, material: 'bamboo', tag: 'trunk',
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
      const capacity = batch.reduce((n, stem) => n + stem.stalks.length, 0);
      const geometry = bamboo ? caneTemplate() : bole();
      for (const near of [true, false]) {
        const mesh = new T.InstancedMesh(geometry, material, capacity);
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
      const proxy = new T.InstancedMesh(caster, new T.MeshBasicMaterial(), capacity);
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
      if (!stem.active) continue;
      const near = stem.box.distanceToPoint(eye) <= 28;
      if (stem.visible) {
        const target = this.bark[Number(stem.bamboo) * 2 + Number(!near)];
        for (const stalk of stem.stalks) target.setMatrixAt(target.count++, stalk);
      }
      // Enclose the 68 m sun square, including texel snapping, in a cylinder.
      // Do not use the view frustum for shadows; light can enter from behind.
      const v = this.offset.subVectors(stem.bounds.center, eye), along = v.dot(this.direction);
      if (Math.abs(along) <= 105 + stem.bounds.radius && v.lengthSq() - along * along <= (49 + stem.bounds.radius) ** 2) {
        const proxy = this.proxies[Number(stem.bamboo)];
        for (const stalk of stem.stalks) proxy.setMatrixAt(proxy.count++, stalk);
      }
    }
    for (const mesh of this.meshes) {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
