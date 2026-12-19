import * as T from 'three';
import { pack, type Sight } from '../ink/sight';
import { Range, forestReach, surveyView } from './range';
import type { Solid } from '../../core/contract';
import { Forms } from './forms';
import { caneDepth, caneProfile } from './bamboo';

/** Shared conservative bound for both draws; never drop a tree whose bark or
 * brush tips cross a frustum plane. Expanded when Grove attaches a crown. */
export class Stem {
  readonly box: T.Box3;
  readonly bounds: T.Sphere;
  readonly transform: T.Matrix4;
  readonly bamboo: boolean;
  readonly legacyBox: boolean;
  visible = true;
  active = true;
  bark = 0; // pine, maple, cherry, cedar; one instanced wash for all four

  get batch() { return this.bamboo ? (this.legacyBox ? 2 : 1) : this.forked ? 3 : 0; }
  forked=false;

  // Low scions pivot independently in Forest. Rotate the flutes, not the
  // collision envelope: old valley boles continue up through the low fork.
  fork(yaw:number) {
    this.forked=true;
    this.transform.multiply(new T.Matrix4().makeRotationY(yaw));
  }

  constructor(s: Solid,readonly collidable=false) {
    this.box = new T.Box3(new T.Vector3().copy(s.box.min), new T.Vector3().copy(s.box.max));
    this.bounds = this.box.getBoundingSphere(new T.Sphere());
    this.bamboo = s.material === 'bamboo';
    const size = this.box.getSize(new T.Vector3()), p = this.bounds.center;
    // Physics inscribes the cylinder in the shorter footprint dimension.
    // Keep box bounds conservative for culling, but never stretch the bark.
    if (s.shape === 'cylinder') size.x = size.z = Math.min(size.x, size.z);
    this.transform = new T.Matrix4().makeScale(size.x, size.y, size.z).setPosition(p.x, s.box.min.y, p.z);
    // Always draw the actual diameter, never an undersized decorative
    // cluster. Only pre-cylinder maps need a bevelled square footprint.
    this.legacyBox=this.bamboo && s.shape!=='cylinder' && Math.max(size.x,size.z)>.251;
  }
}

// Three's shadow renderer uses shadow.camera.layers when non-default. The
// main camera sees only the detailed stems; the proxy never writes scene depth.
export const SHADOW_LAYER = 30;

// A bark sleeve grafts the artist's crooked forks to the climbable envelope.
// Flutes rotate up the bole. Through the perch its radius stays in [.91, 1]
// times the supplied half width; only the leader above the perch bends freely.
export function bole(forked=false) {
  const xyz: number[] = [], tint: number[] = [], indices: number[] = [];
  const n = 24;
  const rings = [0,.085,.14,.2,.27,.35,.46,.57,.68,.79,.88,.95,1];
  if (!forked) rings.push(1.035,1.065,1.1,1.14);
  for (const [j,y] of rings.entries()) {
    const t = Math.min(1,y), tip = (y-t)/.14;
    for (let i=0; i<n; i++) {
      const a = 2*Math.PI*i/n + .28*Math.sin(t*5);
      const groove = Math.sin(6*a+5*t) * .5 + Math.cos(9*a-11*t) * .5;
      const ridge = .019*groove + .018*Math.sin(a + 9*t);
      // Flute the flare *inside* the cylinder, including on sloping ground.
      const roots=(1-T.MathUtils.smoothstep(t,.19,.52))*(.034+.048*Math.max(0,Math.sin(6*a+2*t))**4);
      const bow=.036*Math.sin(a+.49)*Math.sin(7.5*t-.7);
      const profile=forked ? T.MathUtils.clamp(.963-.02*t+.009*groove+bow+roots,.917,1) : Math.min(1,.99-.038*t+ridge);
      const radius=profile*(1-.98*tip);
      const x=radius*Math.cos(a)+tip*.18;
      const z=radius*Math.sin(a)+tip*tip*.15;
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

function caneTemplate(legacyBox: boolean) {
  const forms = new Forms(), width = .2, half = width / 2;
  forms.solid({ id: 73, material: 'bamboo', tag: 'trunk',
    box: { min: { x: -half, y: 0, z: -half }, max: { x: half, y: 6, z: half } } });
  const geometry = forms.geometry().scale(1 / width, 1 / 6, 1 / width);
  caneProfile(geometry);
  if (legacyBox) {
    const p=geometry.attributes.position;
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i), z=p.getZ(i), k=.5/Math.max(Math.abs(x),Math.abs(z));
      const edge=Math.abs(Math.abs(x)-Math.abs(z))<.001 ? .974 : 1;
      p.setXYZ(i,x*k*edge,p.getY(i),z*k*edge);
    }
  }
  return geometry;
}

export class StemBatches {
  private readonly range=new Range<Stem>(forestReach);
  readonly meshes: T.InstancedMesh[] = [];
  private readonly bark: T.InstancedMesh[] = [];
  private readonly proxies: T.InstancedMesh[] = [];
  private readonly direction: T.Vector3;

  constructor(stems: Stem[], material: T.Material, sun: T.Vector3,sight?:Sight) {
    for(const stem of stems) this.range.add(stem,stem.transform.elements[12],stem.transform.elements[14]);
    this.direction = sun.clone().normalize();
    for (const slot of [0,1,2,3]) {
      const bamboo=slot===1||slot===2;
      const capacity=stems.filter(s => s.batch===slot).length;
      if (!capacity) continue;
      const geometry = bamboo ? caneTemplate(slot===2) : bole(slot===3);
      for (const near of [true, false]) {
        const mesh = new T.InstancedMesh(geometry, material, capacity);
        mesh.name = `${bamboo ? 'canes' : slot===3 ? 'hardwood' : 'bark'}-${near ? 'near' : 'far'}`;
        if(!bamboo) mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(T.DynamicDrawUsage);
        if(near&&bamboo) sight?.instances(mesh,stems.filter(s=>s.batch===slot&&!s.collidable).map(s=>s.transform));
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.renderOrder = -1;
        this.bark[slot * 2 + Number(!near)] = mesh;
        this.meshes.push(mesh);
      }
      // Use one silhouette per species at every distance. Even a distant clump
      // can cast across the player's feet when the sun is low.
      const caster = bamboo ? geometry : new T.CylinderGeometry(.47, .5, 1, 8).translate(0, .5, 0);
      const proxy = new T.InstancedMesh(caster, new T.MeshBasicMaterial(), capacity);
      proxy.name = bamboo ? 'canes-shadow' : 'stem-shadow';
      if (bamboo) proxy.customDepthMaterial = caneDepth();
      proxy.layers.set(SHADOW_LAYER);
      proxy.castShadow = true;
      this.proxies[slot] = proxy;
      this.meshes.push(proxy);
    }
    for (const mesh of this.meshes) {
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.frustumCulled = false; // already compacted against the view or the sun below
      mesh.count = 0;
    }
  }

  update(eye: T.Vector3, overview?: boolean) {
    const survey=surveyView(eye,overview);
    this.range.pick(eye,survey);
    const meshes = this.meshes, stems = this.range.nearby, sun = this.direction;
    const ex = eye.x, ey = eye.y, ez = eye.z;
    for (let i=0; i<meshes.length; i++) meshes[i].count = 0;
    for (let i=0; i<this.range.count; i++) {
      const stem = stems[i];
      if (!stem.active) continue;
      const m=stem.transform.elements;
      if(!survey && (m[12]-ex)**2+(m[14]-ez)**2>forestReach**2) continue;
      const slot = stem.batch;
      if (stem.visible) {
        // Squared distance to the box, not its centre. Stay scalar here:
        // Three's shared vector call sites box numbers in the full game.
        const min = stem.box.min, max = stem.box.max;
        const dx = Math.max(0, min.x-ex, ex-max.x);
        const dy = Math.max(0, min.y-ey, ey-max.y);
        const dz = Math.max(0, min.z-ez, ez-max.z);
        const near = dx*dx + dy*dy + dz*dz <= 28*28;
        const target = this.bark[slot * 2 + (near ? 0 : 1)];
        target.instanceColor?.setX(target.count,stem.bark);
        pack(target,stem.transform);
      }
      // Enclose the 68 m sun square, including texel snapping, in a cylinder.
      // Do not use the view frustum for shadows; light can enter from behind.
      const c = stem.bounds.center, r = stem.bounds.radius;
      const x = c.x-ex, y = c.y-ey, z = c.z-ez;
      const along = x*sun.x + y*sun.y + z*sun.z;
      if (Math.abs(along) <= 105+r && x*x + y*y + z*z - along*along <= (49+r)*(49+r)) {
        const proxy = this.proxies[slot];
        proxy.setMatrixAt(proxy.count++, stem.transform);
      }
    }
    for (let i=0; i<meshes.length; i++) {
      const mesh = meshes[i];
      mesh.visible = mesh.count > 0;
      if (mesh.visible) {
        mesh.instanceMatrix.needsUpdate = true;
        if(mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
      }
    }
  }
}
