import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CharacterView, Level, Solid, Zone } from '../../core/contract';
import { Stem } from './stems';
import { CaneSpring, leanCane } from './bamboo';
import { WalkingPaths } from './paths';
import { Forest, type Sapling, type readForest } from './nature';
import { Rng, type Vec3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { createInkMaterial } from '../ink/material';
import { horizonCrown, plantGeometry, type Plant } from './trees';
import { fanBrush } from './foliage';
import { screenPlant } from './thicket';
import { frost, snowBand } from './snow';

export const treeKey = (x: number, z: number) => `${Math.round(x * 1000)}:${Math.round(z * 1000)}`;

// World rounds decor and both collider faces separately to millimetres. A
// reconstructed centre can differ by half a millimetre on either axis.
export function upright({ material, tag, box: { min, max } }: Solid) {
  return material !== 'vine' && tag === 'trunk' && max.y - min.y > Math.max(max.x - min.x, max.z - min.z);
}

function trunkCenters(level: Level, stems: Stem[]) {
  const centers = new Map<string, Stem>();
  for (const solid of level.solids) {
    if (!upright(solid)) continue;
    const { min, max } = solid.box;
    const stem = new Stem(solid);
    stems.push(stem);
    // In integer millimetres, accept either neighbour of a half-mm centre.
    const x = (Math.round(min.x * 1000) + Math.round(max.x * 1000)) / 2;
    const z = (Math.round(min.z * 1000) + Math.round(max.z * 1000)) / 2;
    for (const a of [Math.floor(x), Math.ceil(x)]) for (const b of [Math.floor(z), Math.ceil(z)]) {
      centers.set(`${a}:${b}`, stem);
    }
  }
  return centers;
}

const maple = (kind: Plant): kind is 'maple' | 'summer' => kind==='maple' || kind==='summer';
const small = (kind: Plant) => kind === 'sasa' || kind === 'scrub' || kind === 'fern' || kind === 'grass' || kind === 'cover' || kind === 'reeds' || kind === 'bush';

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
    return matrix;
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
      if (!templates.has(name)) {
        const g=plantGeometry(this.kind,this.variant,near);
        // A byte per template vertex, not per tree. Branches and leaves
        // share the material; the UV gutter still selects the bark brush.
        const wash=this.kind==='blossom'?1:this.kind==='maple'?2:0;
        g.setAttribute('fanWash',new T.BufferAttribute(new Uint8Array(g.attributes.position.count).fill(wash),1));
        templates.set(name,g);
      }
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

  update(eye: T.Vector3) {
    const near = small(this.kind) ? 21 : 42, far = small(this.kind) ? 64 : this.variant === 3 ? horizonDistance : 190;
    this.near.count = this.far.count = 0;
    for (let i=0; i<this.transforms.length; i++) {
      const m = this.transforms[i], e = m.elements;
      const d2 = (e[12] - eye.x) ** 2 + (e[13] - eye.y) ** 2 + (e[14] - eye.z) ** 2;
      if (d2 > far * far) continue;
      const mesh = d2 <= near * near ? this.near : this.far;
      mesh.setMatrixAt(mesh.count++, m);
    }
    this.refresh(this.near); this.refresh(this.far);
  }

  hide() { this.near.visible = this.far.visible = false; }

  private refresh(mesh: T.InstancedMesh) {
    mesh.visible = mesh.count > 0;
    if (!mesh.visible) return;
    mesh.computeBoundingSphere();
    mesh.instanceMatrix.needsUpdate = true;
  }
}

const horizonDistance = 130;
const noActors: readonly CharacterView[] = [];

export class Grove {
  readonly stems: Stem[] = [];
  readonly trees: Sapling[] = [];
  private forest?: Forest;
  private readonly terrain: Heightfield;
  readonly canes: CaneSpring[] = [];
  private readonly bambooStands: Stand[] = [];
  private crowns: { kind: Plant; stem: Stem; matrix: T.Matrix4 }[] = [];
  private projection = new T.Matrix4();
  private previous = new T.Matrix4();
  private frustum = new T.Frustum();
  private stands = new Map<string, Stand>();
  private horizon = new Map<Plant, T.InstancedMesh>();
  private readonly horizonMeshes: T.InstancedMesh[] = [];
  private activeStands: Stand[] = [];
  private eye = new T.Vector3(Infinity, Infinity, Infinity);
  readonly meshes: T.InstancedMesh[] = [];

  constructor(level: Level, paths = new WalkingPaths(level.paths), gladeTree?: Vec3, fire?: Vec3) {
    const trunks = trunkCenters(level, this.stems), paired = new Map<Plant, number>();
    const spawn=level.spawns.player;
    const sight=fire && new T.Vector2(fire.x-spawn.x,fire.z-spawn.z);
    const reach=sight?.length()??0;
    sight?.normalize();
    const plant = (kind: Plant, p: Vec3, scale: number, yaw: number, seed: number, slope?: Zone, hillside = false) => {
      // Include the outer blades, not just the root. Cull after drawing
      // placement randomness so nearby cover keeps its original seed.
      if (small(kind)) {
        const radius = kind==='scrub' ? 2.7 : kind==='bush' ? 1.8 : kind==='fern' ? 1.03 : kind==='cover' ? .96 : .75;
        if (paths.overlaps(p.x, p.z, scale*radius)) return;
      }
      let rigid = (kind === 'pine' || kind === 'cedar' || maple(kind) || kind === 'blossom' || kind === 'bamboo') && trunks.get(treeKey(p.x, p.z));
      // An upright cedar is obstacle-sized. Never invent one from decor.
      if(kind==='cedar' && (!rigid || rigid.bamboo)) return;
      if (kind === 'bamboo' && !rigid) {
        // Part only decorative canes by a few stalk widths in the sight
        // line from the overlook to the hearth. Keep every collidable bole,
        // and never move a clump onto the walked strip.
        if(sight && reach>100 && !hillside) {
          const x=p.x-spawn.x,z=p.z-spawn.z;
          const along=x*sight.x+z*sight.y,side=x*sight.y-z*sight.x;
          const gap=.38+.69*along/reach-Math.abs(side);
          if(along>0 && along<reach && gap>0) {
            const shift=(side<0?-1:1)*(gap+.13*Math.abs(Math.sin(seed)));
            const px=p.x+shift*sight.y,pz=p.z-shift*sight.x;
            if(!paths.overlaps(px,pz,.2)) p={x:px,y:terrain.height(px,pz),z:pz};
          }
        }
        // Decor-only on the ascent. Give each authored cane one render stem
        // using World's dimensions. Never add anything to the physics level.
        const radius = .05 + .035*scale;
        rigid = new Stem({id:seed, tag:'trunk', material:'bamboo', shape:'cylinder', box:{
          min:{x:p.x-radius,y:p.y-.6,z:p.z-radius},
          max:{x:p.x+radius,y:p.y+.85*6.8*scale,z:p.z+radius},
        }});
        this.stems.push(rigid);
      }
      if (rigid) paired.set(kind, (paired.get(kind) ?? 0) + 1);
      const variant = rigid ? 3 : kind === 'pine' ? Math.abs(seed) % 3 : 0;
      const span = slope ? 8 : small(kind) ? 24 : 60;
      const key = `${kind}-${variant}:${slope?.id}:${Math.floor(p.x / span)}:${Math.floor(p.z / span)}`;
      if (!this.stands.has(key)) this.stands.set(key, new Stand(kind, variant, slope));
      const matrix = this.stands.get(key)!.place(p, scale, yaw);
      if (kind === 'bamboo' && rigid) {
        // Scale the crown independently of trunk radius.
        const top = rigid.box.max.y-p.y;
        const height = T.MathUtils.clamp(top/.85,6,12);
        const breadth = .81+.33*Math.abs(Math.sin(seed*17.41));
        matrix.makeRotationY(yaw).scale(new T.Vector3(breadth,height/8,breadth));
        // Shear above the first branch instead of tipping the trunk out of
        // collision at player height. Each crown has a distinct 2–8° rake.
        const rake = Math.tan((5 + 3*Math.sin(seed*2.31))*Math.PI/180)*height/8;
        const dx=rake*Math.cos(yaw), dz=-rake*Math.sin(yaw);
        matrix.elements[4]=dx; matrix.elements[6]=dz;
        matrix.setPosition(p.x-4.1*dx,p.y,p.z-4.1*dz);
        if (hillside && !trunks.has(treeKey(p.x,p.z))) {
          const normal=terrain.normal(p.x,p.z), lean=.056*height;
          leanCane(rigid,matrix,normal.x*lean,normal.z*lean);
        } else if (rigid.bamboo) this.canes.push(new CaneSpring(rigid, matrix));
      }
      if (rigid) {
        if(kind==='cedar') rigid.bark=3;
        this.crowns.push({ kind, stem: rigid, matrix });
      }
      if (kind === 'pine' || maple(kind) || kind === 'blossom') {
        const radius = .344 * scale;
        // The test range also has non-colliding trees. Their render-only stems
        // are activated with the kit, not during the procedural fallback.
        const stem = rigid || new Stem({ id: seed, tag: 'trunk', material: 'wood', box: {
          min: { x:p.x-radius, y:p.y-.6, z:p.z-radius }, max:{ x:p.x+radius, y:p.y+5.59*scale, z:p.z+radius },
        } });
        stem.bark=maple(kind)?1:kind==='blossom'?2:0;
        if(maple(kind)||(kind==='blossom' && scale<1.65)) stem.fork(yaw);
        if (!rigid) { stem.active = false; this.stems.push(stem); }
        this.trees.push({ kind, seed, stem, matrix, scenery: !rigid, glade: p===gladeTree });
      }
    };
    const terrain = this.terrain = new Heightfield(level.terrain);
    const coverZones = level.zones.filter(z => z.kind === 'grass');
    for (const d of level.decor) {
      const { kind, pos, scale, yaw, seed } = d;
      if (screenPlant(level,d)) {
        plant('thicket',pos,scale,yaw,seed);
        continue;
      }
      if (kind === 'reeds' && terrain.normal(pos.x, pos.z).y < .66) continue;
      // The draped cover below supersedes decorative tufts in the same volume.
      if (kind === 'grass' && d.tag !== 'bush' && d.tag !== 'shrub' && coverZones.some(({ box: { min, max } }) =>
        pos.x >= min.x && pos.x <= max.x && pos.z >= min.z && pos.z <= max.z &&
        pos.y >= min.y - .01 && pos.y < max.y)) continue;
      if (kind === 'pine' || kind === 'maple' || kind === 'blossom' || kind === 'bamboo' || kind === 'grass' || kind === 'reeds') {
        let plantKind:Plant=kind;
        if(kind==='maple' && d.tag==='shrub') plantKind='scrub';
        else if(kind==='maple' && d.tag?.split(' ').includes('summer')) plantKind='summer';
        else if(kind==='pine' && (d.tag==='cedar'||d.tag==='cryptomeria')) plantKind='cedar';
        else if(kind==='grass') {
          if(d.tag==='bush'||d.tag==='shrub') plantKind='bush';
          else if(d.tag==='fern'||d.tag==='sasa') plantKind=d.tag;
        }
        plant(plantKind, pos, scale, yaw, seed, undefined, kind==='bamboo' && !!d.tag?.split(' ').includes('slope'));
      }
    }
    // Thickets describe stealth, not extra stems. Leave walkways exactly
    // where World placed them; the authored trees supply all overhead cover.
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
    // Fallback pines and cedars share a brush with grass, but not its shader
    // in a snow level. One owner per stamp; the whole grove retires together.
    const winter=!!snowBand(level.backdrop);
    const surface=(kind:Plant)=>kind==='bamboo' ? 'bamboo' :
      winter && (kind==='pine'||kind==='cedar'||kind==='sasa') ? 'needles' :
      kind==='blossom'||maple(kind) ? 'blossom' : 'green';
    const materials = new Map<ReturnType<typeof surface>, T.MeshLambertMaterial>(), templates = new Map<string, T.BufferGeometry>();
    let green:T.Texture|undefined;
    this.activeStands = Array.from(this.stands.values());
    for (const stand of this.activeStands) {
      if (stand.kind === 'bamboo') this.bambooStands.push(stand);
      const key = surface(stand.kind);
      if (!materials.has(key)) {
        const material = createInkMaterial({ color: '#ffffff', vertexColors: true, foliage: true, side: T.DoubleSide, scale: .68, strength: 1.22 });
        if(key==='bamboo') material.defines={...material.defines,INK_CANE_TIPS:1};
        if(key==='bamboo'||key==='needles') frost(material,level.backdrop);
        if(key!=='blossom' && green) material.map=green;
        else {
          const stamp=fanBrush(key==='blossom');
          if(key!=='blossom') green=stamp;
          material.map=stamp;
          material.addEventListener('dispose', () => stamp.dispose());
        }
        material.alphaTest = .15;
        material.shadowSide = T.DoubleSide;
        materials.set(key, material);
      }
      this.meshes.push(...stand.build(materials.get(key)!, templates, terrain));
    }
    // One draw per species across all distant stands, not one per spatial bucket.
    for (const [kind, size] of paired) {
      const key=surface(kind);
      const { map, alphaTest } = materials.get(key)!;
      const wash = new T.MeshBasicMaterial({ map, alphaTest, vertexColors: true, side: T.DoubleSide });
      if(key==='bamboo'||key==='needles') frost(wash,level.backdrop);
      const mesh = new T.InstancedMesh(horizonCrown(kind), wash, size);
      mesh.geometry.computeBoundingSphere();
      mesh.frustumCulled = false; // CPU culling uses the combined bark + fan sphere.
      mesh.name = `${kind}-horizon`;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.count = 0;
      this.horizon.set(kind, mesh);
      this.horizonMeshes.push(mesh);
      this.meshes.push(mesh);
    }
    const sphere = new T.Sphere();
    for (const { stem, kind, matrix } of this.crowns) {
      const g = this.horizon.get(kind)!.geometry;
      stem.bounds.union(sphere.copy(g.boundingSphere!).applyMatrix4(matrix));
    }
  }

  install(kit: Awaited<ReturnType<typeof readForest>>) {
    this.forest = new Forest(this.trees, kit, this.terrain);
    for (const { stem } of this.trees) stem.active = true;
    for (const [key, stand] of this.stands) {
      if (stand.kind === 'pine' || maple(stand.kind) || stand.kind === 'blossom') {
        stand.hide(); this.stands.delete(key);
      }
    }
    this.activeStands = Array.from(this.stands.values());
    this.eye.set(Infinity, Infinity, Infinity);
    return this.forest.meshes;
  }

  reflect(visitor:Parameters<Forest['reflect']>[0]) { this.forest?.reflect(visitor); }

  update(view: T.Vector3 | T.PerspectiveCamera, dt = 0, actors = noActors, simDt = dt) {
    let bending = false;
    if (dt > 0) for (let i=0; i<this.canes.length; i++) {
      if (this.canes[i].update(actors,dt,simDt)) bending = true;
    }
    const camera = view instanceof T.PerspectiveCamera ? view : undefined;
    const eye = view instanceof T.PerspectiveCamera ? view.position : view;
    const moved = this.eye.distanceToSquared(eye) >= 1;
    // A motionless camera can still see a runner or a recovering stalk.
    if (bending && !moved) {
      for (let i=0; i<this.bambooStands.length; i++) this.bambooStands[i].update(this.eye);
    }
    if (camera) {
      camera.updateWorldMatrix(true, false);
      this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      if (!moved && !bending && this.previous.equals(this.projection)) return false;
      this.previous.copy(this.projection);
      this.frustum.setFromProjectionMatrix(this.projection);
    } else if (!moved && !bending) return false;
    if (moved) {
      this.eye.copy(eye);
      for (let i=0; i<this.activeStands.length; i++) this.activeStands[i].update(eye);
    }
    for (const stem of this.stems) stem.visible = !camera || this.frustum.intersectsSphere(stem.bounds);
    this.forest?.update(this.eye, horizonDistance);
    for (let i=0; i<this.horizonMeshes.length; i++) this.horizonMeshes[i].count = 0;
    for (const { kind, matrix, stem } of this.crowns) {
      if (!stem.visible) continue;
      // Once installed, deciduous grafts thin in place all the way to fog.
      if (this.forest && (kind==='blossom' || maple(kind))) continue;
      // Match the distance snapshot used to partition stands, even on turns.
      const e = matrix.elements;
      const d2 = (e[12] - this.eye.x) ** 2 + (e[13] - this.eye.y) ** 2 + (e[14] - this.eye.z) ** 2;
      if (d2 <= horizonDistance ** 2) continue;
      const mesh = this.horizon.get(kind)!;
      mesh.setMatrixAt(mesh.count++, matrix);
    }
    for (let i=0; i<this.horizonMeshes.length; i++) {
      const mesh = this.horizonMeshes[i];
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    }
    return true;
  }
}
