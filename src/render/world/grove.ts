import {inBower,morning} from './dawn';
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CharacterView, GameEvents, Level, Solid, Zone } from '../../core/contract';
import type { EventBus } from '../../core/events';
import { Stretches } from './stretches';
import { inSun, SHADOW_LAYER, Stem } from './stems';
import { BodyCover } from './bodyCover';
import { trunkBaseRadius } from '../../world/trunks';
import { chaseSight, pack, type Sight } from '../ink/sight';
import { plantRice, RiceCover } from './paddies';
import { forestReach, Range, surveyView, ViewPlanes } from './range';
import { crestPines, crestStand } from './crest';
import { CaneField, type CaneSpring, leanCane } from './bamboo';
import { WalkingPaths } from './paths';
import { Forest, type Sapling, type readForest } from './nature';
import { groundLimit } from './treeFit';
import { Rng, type Vec3 } from '../../core/math';
import { Heightfield } from '../../core/terrain';
import { createInkMaterial } from '../ink/material';
import { horizonCrown, plantGeometry, scaffoldHeight, type Plant } from './trees';
import { GroundCover, type Pressed } from './groundCover';
import { BRUSH, COVER_FAR, COVER_NEAR, FADE_START, FoliageFade, striking, HORIZON, TREE_FAR, TREE_NEAR } from './foliageFade';
import { fanBrush, onAutumnBank } from './foliage';
import { screenPlant } from './thicket';
import { loopGrove } from './forestLoop';
import { huntFloor } from './forestFloor';
import { frost, snowBand } from './snow';
import { sendUsed } from './sendUsed';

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
    const stem = new Stem(solid,true);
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
// Only decorative understory. Leave stealth, reeds, rice and bamboo alone.
const brush = (kind: Plant) => kind==='scrub' || kind==='fern' || kind==='bush';
const small = (kind: Plant) => kind === 'sasa' || kind === 'scrub' || kind === 'fern' || kind === 'grass' || kind === 'cover' || kind === 'reeds' || kind === 'bush';

// Strokes appends one connected fan, blade or stem at a time. Fold each
// onto its own centre, not the plant root. This keeps distant leaf tips
// still as the finer brushwork vanishes, even on a slow camera pan.
function brushCentres(g:T.BufferGeometry, near:boolean, fern:boolean) {
  const p=g.attributes.position, index=g.index!;
  const centres=new T.BufferAttribute(new Float32Array(4*p.count),4);
  const centre=new T.Vector3(),v=new T.Vector3();
  for(let i=0;i<index.count;) {
    const first=index.getX(i);
    let end=first;
    do {
      end=Math.max(end,index.getX(i),index.getX(i+1),index.getX(i+2));
      i+=3;
    } while(i<index.count && index.getX(i)<=end);
    centre.set(0,0,0);
    for(let k=first;k<=end;k++) centre.add(v.fromBufferAttribute(p,k));
    centre.multiplyScalar(1/(end-first+1));
    // The distant fern stroke spans the whole frond. At arm's length
    // narrow it to a quill between the individual pairs of pinnae.
    const quill=fern&&!near;
    if(quill) centre.fromBufferAttribute(p,first+1).lerp(v.fromBufferAttribute(p,first+2),.5);
    for(let k=first;k<=end;k++) {
      const rim=quill&&(k===first+1||k===first+2);
      centres.setXYZW(k,centre.x,centre.y,centre.z,near?1:rim?-1:0);
    }
  }
  g.setAttribute('brushDetail',centres);
}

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
      g.attributes.bladeHeight.setX(i*local.count+j,local.getY(j)*m.elements[5]);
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
  private shadow?: T.InstancedMesh;
  private readonly caster = new T.Sphere();
  private tips?: T.Matrix4[];
  private tipCount=0;
  private tipReach=0;
  snow?: Set<T.Matrix4>;
  plateau=false;
  readonly nearRadius:number;
  readonly farRadius:number;
  constructor(readonly kind: Plant, readonly variant: number, horizon:number, readonly slope?: Zone, readonly autumn=false, readonly broad=false, private readonly sun?:T.Vector3) {
    this.nearRadius = brush(kind) ? BRUSH.end+1 : small(kind) ? COVER_NEAR : TREE_NEAR;
    this.farRadius = brush(kind) ? BRUSH.far : small(kind) ? COVER_FAR : variant === 3 ? horizon : TREE_FAR;
  }

  place(p: Vec3, scale: number, yaw: number) {
    const matrix = new T.Matrix4().makeRotationY(yaw);
    matrix.scale(new T.Vector3(scale, scale, scale)).setPosition(p.x, p.y, p.z);
    this.transforms.push(matrix);
    return matrix;
  }

  build(material: T.Material, templates: Map<string, T.BufferGeometry>, terrain: Heightfield,sight?:Sight,strength?:T.IUniform<number>) {
    const clumps = this.transforms, center = new T.Vector3();
    if (this.slope) {
      const p = new T.Vector3();
      for (const m of clumps) center.add(p.setFromMatrixPosition(m));
      center.divideScalar(clumps.length);
      this.transforms = [new T.Matrix4().setPosition(center)];
    }
    const make = (near: boolean) => {
      const name = `${this.broad?'opening':this.kind}-${this.variant}-${near ? 'near' : 'far'}`;
      if (!templates.has(name)) {
        const g=plantGeometry(this.kind,this.variant,near,false,brush(this.kind),this.broad);
        if(this.kind==='bush' && near) {
          // The first five sprays are an exact prefix of the twelve-spray
          // clump. The base already draws that prefix.
          const base=templates.get(`bush-${this.variant}-far`)!;
          g.setIndex(new T.BufferAttribute(g.index!.array.slice(base.index!.count),1));
        }
        if (material.defines?.INK_CANE_DRIFT) {
          const bent = plantGeometry(this.kind, this.variant, near, true, false, this.broad);
          g.setAttribute('loadedTip', bent.attributes.position);
          g.setAttribute('loadedWash', bent.attributes.color);
          // Three only measures `position`, not our shader's loadedTip.
          // Keep the original centre and dry radius for warm instances.
          g.computeBoundingSphere();
          const sphere=g.boundingSphere!, tip=new T.Vector3();
          g.userData.dryRadius=sphere.radius;
          for(let i=0;i<bent.attributes.position.count;i++) {
            tip.fromBufferAttribute(bent.attributes.position,i);
            sphere.radius=Math.max(sphere.radius,tip.distanceTo(sphere.center));
          }
          bent.dispose();
        }
        // A byte per template vertex, not per tree. Branches and leaves
        // share the material; the UV gutter still selects the bark brush.
        const wash=this.kind==='blossom'?1:this.kind==='maple'?2:0;
        g.setAttribute('fanWash',new T.BufferAttribute(new Uint8Array(g.attributes.position.count).fill(wash),1));
        if(brush(this.kind)) brushCentres(g,near,this.kind==='fern');
        if(small(this.kind)) {
          const p=g.attributes.position, height=new Float32Array(p.count);
          for(let j=0;j<p.count;j++) height[j]=p.getY(j);
          g.setAttribute('bladeHeight',new T.BufferAttribute(height,1));
        }
        templates.set(name,g);
      }
      const template = templates.get(name)!;
      const geometry = this.slope ? drape(template, clumps, center, this.slope, terrain) : template;
      const mesh = new T.InstancedMesh(geometry, material, this.transforms.length);
      mesh.name = name;
      if (material.defines?.INK_CANE_DRIFT) {
        mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(this.transforms.length * 3), 3).setUsage(T.DynamicDrawUsage);
      }
      mesh.boundingSphere = new T.Sphere();
      if(!geometry.boundingSphere) geometry.computeBoundingSphere();
      // (the autumn grass stands in the shade of its wood: no shadow of its own)
      mesh.castShadow = !this.plateau && !(this.kind==='cover' && this.variant===2) && (brush(this.kind) ? !near : near);
      mesh.receiveShadow = true;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.count = 0;
      return mesh;
    };
    this.far = make(false); this.near = make(true);
    if(brush(this.kind)) {
      this.tips=new Array(this.transforms.length);
      const sphere=this.near.geometry.boundingSphere!;
      this.tipReach=sphere.center.length()+sphere.radius;
    }
    if(this.kind==='thicket') sight?.instances(this.near,this.transforms,strength);
    // The low sun throws sprays onto the road many metres before the
    // 15 m paint switch. Keep the close silhouette for the entire light
    // footprint, even for trees behind us. Share its geometry and stamp.
    if(this.sun) {
      const shadow=this.shadow=new T.InstancedMesh(this.near.geometry,material,this.transforms.length);
      shadow.name=this.near.name.replace(/-near$/, '-shadow');
      shadow.layers.set(SHADOW_LAYER);
      shadow.instanceMatrix.setUsage(T.DynamicDrawUsage);
      shadow.frustumCulled=false;
      shadow.castShadow=true;
      shadow.count=0;
      this.near.castShadow=false;
      return [this.near,this.far,shadow];
    }
    return [this.near, this.far];
  }

  index(range: Range<Clump>) {
    for(const m of this.transforms) range.add({stand:this,m},m.elements[12],m.elements[14]);
  }

  reset() {
    this.tipCount=this.near.count=this.far.count=0;
    if(this.shadow) this.shadow.count=0;
  }
  stamp(eye:T.Vector3,m:T.Matrix4) {
    const near = this.nearRadius, far = this.farRadius;
    const e=m.elements;
    const d2 = (e[12] - eye.x) ** 2 + (e[13] - eye.y) ** 2 + (e[14] - eye.z) ** 2;
    if(d2 > far * far) return;
    if(this.shadow) {
      const src=this.shadow.geometry.boundingSphere!;
      const bounds=this.caster.copy(src).applyMatrix4(m);
      // A cane's Y column also leans: bound diagonal scale plus shear.
      if(this.kind==='bamboo') bounds.radius+=src.radius*Math.hypot(e[4],e[6]);
      if(inSun(bounds,eye,this.sun!,1)) pack(this.shadow,m);
    }
    const reach=this.broad ? 15 : near;
    const mesh = d2 <= reach * reach ? this.near : this.far;
    // Sight owns green. Blue follows the compacted crown, including when
    // cold and warm bamboo are visible in the same distance band.
    if (this.snow) mesh.instanceColor!.setZ(mesh.count, this.snow.has(m) ? 1 : 0);
    pack(mesh,m);
    // Keep every base: it alone casts the shadow, including from behind the lens.
    if(mesh===this.near && this.tips) {
      this.tips[this.tipCount++]=m;
      pack(this.far,m);
    }
  }
  finish() {
    this.refresh(this.near); this.refresh(this.far);
    if(this.shadow) {
      this.shadow.visible=this.shadow.count>0;
      if(this.shadow.visible) sendUsed(this.shadow.instanceMatrix,this.shadow.count);
    }
  }

  // The near strokes never cast. Recheck the cached candidates on turns too.
  // Each clump has uniform scale and yaw; allow the full ground-cover bend.
  face(view?:ViewPlanes) {
    if(!this.tips) return;
    this.near.count=0;
    for(let i=0;i<this.tipCount;i++) {
      const m=this.tips[i],e=m.elements;
      if(!view || view.classify(e[12],e[13],e[14],this.tipReach*e[5]+.82)>=0) pack(this.near,m);
    }
    // Retain the whole stand's sort centre: changing it can reverse two
    // brushes sharing a depth value. Only the submitted prefix changes.
    this.near.visible=this.near.count>0;
    if(this.near.visible) sendUsed(this.near.instanceMatrix,this.near.count);
  }

  hide() {
    this.near.visible = this.far.visible = false;
    if(this.shadow) this.shadow.visible=false;
  }

  private refresh(mesh: T.InstancedMesh) {
    mesh.visible = mesh.count > 0;
    if (!mesh.visible) return;
    // Bound only the compacted prefix. Three's sphere unions boxed numbers
    // in expandByPoint for each moving crown; use a scalar extent instead.
    const src=mesh.geometry.boundingSphere!, {x,y,z}=src.center;
    const dryRadius=mesh.geometry.userData.dryRadius??src.radius;
    const e=mesh.instanceMatrix.array;
    let x0=0,y0=0,z0=0,radius=-1;
    for(let i=0;i<mesh.count*16;i+=16) {
      const cx=e[i]*x+e[i+4]*y+e[i+8]*z+e[i+12];
      const cy=e[i+1]*x+e[i+5]*y+e[i+9]*z+e[i+13];
      const cz=e[i+2]*x+e[i+6]*y+e[i+10]*z+e[i+14];
      let pad:number;
      if(this.snow && mesh.instanceColor!.getZ(i/16)) {
        // The Y column leans with the cane. Max column length alone can
        // underbound shear. In the lean plane the two squared stretches
        // are the eigenvalues of [w², w*lean; w*lean, height²+lean²].
        const w2=e[i]**2+e[i+2]**2,lean2=e[i+4]**2+e[i+6]**2,h2=e[i+5]**2+lean2;
        pad=src.radius*Math.sqrt(.5*(w2+h2+Math.sqrt((w2-h2)**2+4*w2*lean2)));
      } else {
        pad=dryRadius*Math.sqrt(Math.max(e[i]**2+e[i+1]**2+e[i+2]**2,
          e[i+4]**2+e[i+5]**2+e[i+6]**2,e[i+8]**2+e[i+9]**2+e[i+10]**2));
      }
      const dx=cx-x0,dy=cy-y0,dz=cz-z0,dist=Math.sqrt(dx*dx+dy*dy+dz*dz);
      if(radius<0||dist+radius<=pad) {x0=cx;y0=cy;z0=cz;radius=pad;}
      else if(dist+pad>radius) {
        const grow=(dist+pad-radius)*.5, move=grow/dist;
        x0+=dx*move;y0+=dy*move;z0+=dz*move;radius+=grow;
      }
    }
    const sphere=mesh.boundingSphere!;
    sphere.center.set(x0,y0,z0);
    sphere.radius=radius+(small(this.kind) ? .82 : 0);
    sendUsed(mesh.instanceMatrix,mesh.count);
    if (this.snow) sendUsed(mesh.instanceColor!,mesh.count);
  }
}

type Clump = {stand:Stand;m:T.Matrix4};
type Crown = {kind:Plant;stem:Stem;matrix:T.Matrix4};

/** No GPU batches per tile. On the Journey even stands that straddle a
 * switchback can use one draw per template (except terrain-draped patches). */
class StandRange extends Range<Clump> {
  readonly groups:Stand[]=[];
  register(stand:Stand) {
    this.groups.push(stand);
    stand.index(this);
  }
  refresh(eye:T.Vector3) {
    this.pick(eye);
    for(let i=0;i<this.groups.length;i++) this.groups[i].reset();
    for(let i=0;i<this.count;i++) {
      const {stand,m}=this.nearby[i];
      stand.stamp(eye,m);
    }
    for(let i=0;i<this.groups.length;i++) this.groups[i].finish();
  }
}
const noActors: readonly CharacterView[] = [];

export class Grove {
  readonly stems: Stem[] = [];
  readonly trees: Sapling[] = [];
  private forest?: Forest;
  private readonly terrain: Heightfield;
  private readonly walls: Solid[];
  readonly canes: CaneSpring[] = [];
  private readonly bambooStands=new StandRange(TREE_FAR);
  private readonly undergrowth=new StandRange(COVER_FAR);
  readonly fade: FoliageFade;
  readonly bodyCover=new BodyCover();
  private shot?:T.PerspectiveCamera;
  private cover?:GroundCover;
  private readonly springs=new CaneField();
  private readonly visibleStems=new Stretches<Stem>(s=>s.transform,(run,s)=>run.include(s));
  private readonly crowns=new Stretches<Crown>(c=>c.matrix,(run,c)=>{ run.moving ||= c.stem.bamboo; });
  private projection = new T.Matrix4();
  private previous = new T.Matrix4();
  private frustum = new ViewPlanes();
  private readonly hiddenClearing?:T.Sphere;
  private readonly sun:T.Vector3;
  private readonly rim: ReturnType<typeof crestPines>;
  private crest?: ReturnType<typeof crestStand>;
  private stands = new Map<string, Stand>();
  private horizon = new Map<Plant, T.InstancedMesh>();
  private readonly horizonMeshes: T.InstancedMesh[] = [];
  private activeStands=new StandRange(TREE_FAR);
  private eye = new T.Vector3(Infinity, Infinity, Infinity);
  readonly meshes: T.InstancedMesh[] = [];

  constructor(level: Level, paths = new WalkingPaths(level.paths), gladeTree?: Vec3, fire?: Vec3, rice=plantRice(level).cover, private readonly occlusion?:Sight, events?:EventBus<GameEvents>) {
    this.sun=new T.Vector3().copy(level.backdrop.sunDir).normalize();
    this.rim=crestPines(level);
    const trunks = trunkCenters(level, this.stems), paired = new Map<Plant, number>();
    const spawn=level.spawns.player;
    const sight=fire && new T.Vector2(fire.x-spawn.x,fire.z-spawn.z);
    const reach=sight?.length()??0;
    sight?.normalize();
    // The shipped Journey tags mountain solids, but has no chunks. Match
    // InkWorldRenderer's layout check without changing spatial batching.
    const journey = !!level.chunks?.length || level.solids.some(s => s.leg === 4);
    this.fade = new FoliageFade(journey ? HORIZON.journey : HORIZON.ascent,this.bodyCover.strength);
    // The clearing stays secret even after the white leaves his post. Use
    // the authored disk containing the stone, not a seed or a tree count.
    const stone=level.solids.find(s=>s.leg===1 && s.tag==='find-stone');
    if(stone) {
      const {min,max}=stone.box;
      const clearing=level.growths?.find(g=>g.trails.includes('sakura-hidden'))?.clearings?.find(({pos,radius})=>
        ((min.x+max.x)/2-pos.x)**2+((min.z+max.z)/2-pos.z)**2<=radius**2);
      if(clearing) this.hiddenClearing=new T.Sphere(new T.Vector3().copy(clearing.pos),clearing.radius+1);
    }
    const terrain = this.terrain = new Heightfield(level.terrain);
    this.walls=level.solids.filter(s=>s.tag!=='trunk' && s.material!=='vine');
    const winter=!!snowBand(level.backdrop);
    const watch=level.solids.some(s=>s.tag==='watch-gallery');
    const plant = (kind: Plant, p: Vec3, scale: number, yaw: number, seed: number, zone?: Zone, hillside = false, snow = false, tag?: string) => {
      // Include the outer blades, not just the root. Cull after drawing
      // placement randomness so nearby cover keeps its original seed.
      // A dry path through a paddy still grants concealment. Its fallback
      // must survive the decorative path clearance, just like the rice.
      const bund=zone?.tag==='paddy';
      if (small(kind) && !bund) {
        const radius = kind==='scrub' ? 2.7 : kind==='bush' ? 1.8 : kind==='fern' ? 1.03 : kind==='cover' ? (tag==='autumn' ? .96*1.6 : .96) : .75;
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
      const autumn=watch && kind==='scrub' && onAutumnBank(p);
      // One stand for all the wild autumn grass: a draw each for near and far, not one per square.
      const gold = tag==='autumn' && kind==='cover';
      const variant = rigid ? 3 : bund ? 1 : gold ? 2 : kind === 'pine' ? Math.abs(seed) % 3 : 0;
      const slope = zone && sloped(p, zone.box.min.y, terrain) ? zone : undefined;
      // Consolidate neighbouring stands of the same low brush. The GPU
      // still gets only the instances in range, not the entire 48 m tile.
      const span = slope ? 8 : brush(kind) ? 48 : small(kind) ? 24 : 60;
      const broad = kind==='bamboo' && morning() && inBower(p.x,p.z);
      const plateau = tag==='plateau-wood';
      const group = `${broad?'opening':autumn?'autumn':kind}-${variant}${plateau?'-plateau':''}`;
      const key = (level.chunks?.length || gold) && !slope ? group :
        `${group}:${slope?.id}:${Math.floor(p.x / span)}:${Math.floor(p.z / span)}`;
      if (!this.stands.has(key)) {
        const sun=morning() && !small(kind) && kind!=='thicket' ? this.sun : undefined;
        this.stands.set(key, new Stand(kind, variant, this.fade.horizon, slope, autumn, broad, sun));
      }
      const stand=this.stands.get(key)!;
      stand.plateau=plateau;
      const matrix = stand.place(p, scale, yaw);
      if(kind==='thicket') this.bodyCover.screens.add(matrix,p.x,p.z);
      if (kind === 'bamboo' && rigid) {
        rigid.frost = snow;
        if (snow) (stand.snow ??= new Set()).add(matrix);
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
        } else if (rigid.bamboo) {
          this.canes.push(this.springs.add(rigid,matrix,p.x,p.z));
        }
        if(rigid.bamboo) this.fade.screens.plant(rigid.transform,matrix,snow);
      }
      if (rigid) {
        if(kind==='cedar') {
          rigid.bark=3; rigid.grow(seed,p.y,yaw,scale);
          rigid.leader=Math.max(0,p.y+9.6*scale-rigid.top);
        }
        this.crowns.add({ kind, stem: rigid, matrix },p.x,p.z);
      }
      if (kind === 'pine' || maple(kind) || kind === 'blossom') {
        const radius = trunkBaseRadius(kind==='summer' ? 'maple' : kind,scale,seed)!;
        // The test range also has non-colliding trees. Their render-only stems
        // are activated with the kit, not during the procedural fallback.
        const stem = rigid || new Stem({ id: seed, tag: 'trunk', material: 'wood', box: {
          min: { x:p.x-radius, y:Math.min(p.y-.6,groundLimit(terrain,p.x-radius,p.x+radius,p.z-radius,p.z+radius,false)-.08), z:p.z-radius }, max:{ x:p.x+radius, y:p.y+5.59*scale, z:p.z+radius },
        } });
        stem.bark=maple(kind)?1:kind==='blossom'?2:0;
        if(maple(kind)||(kind==='blossom' && scale<1.65)) stem.fork(yaw);
        stem.grow(seed,p.y,yaw,scale,tag);
        if (!rigid) {
          stem.active = false; this.stems.push(stem);
          // The streamed pine kit needs horizon cards even without colliders.
          if(journey || kind==='pine') {
            paired.set(kind,(paired.get(kind)??0)+1);
            this.crowns.add({kind,stem,matrix},p.x,p.z);
          }
        }
        // Stand and the horizon fans share the fallback matrix. Seat their
        // lowest joint inside the bent tip. Forest applies the same elbow to
        // a ground anchor itself; don't translate the streamed graft twice.
        let anchor=matrix;
        if (rigid && stem.profile && (stem.forked || kind==='blossom')) {
          anchor=matrix.clone();
          matrix.setPosition(p.x+stem.elbow.x,stem.top-.08-scaffoldHeight*scale,p.z+stem.elbow.z);
        }
        this.trees.push({ kind, seed, stem, matrix:anchor, scenery: !rigid, glade: p===gladeTree, tag });
      }
    };
    const loop=!huntFloor(level) && level.solids.some(s=>s.tag==='forest-palisade');
    if(loop) loopGrove(level,terrain,paths,(kind,p,scale,yaw,seed)=>plant(kind,p,scale,yaw,seed,undefined,false,winter && kind==='bamboo'));
    const coverZones = level.zones.filter(z => z.kind === 'grass');
    for (const d of level.decor) {
      const { kind, pos, scale, yaw, seed } = d;
      if(loop && kind==='bamboo' && d.tag==='cane forest' && d.leg===4 && pos.x<0 && pos.z>590) {
        const r=new Rng(seed^0x9edc345);
        plant(kind,pos,scale*r.range(.95,1.56),r.range(0,Math.PI*2),seed,undefined,false,winter);
        continue;
      }
      if (screenPlant(level,d)) {
        plant('thicket',pos,scale,yaw,seed);
        continue;
      }
      if (d.tag==='paddy') continue;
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
          // Tall grass gone rusty (the paddies' stroke, sprawling): its scale is its height in metres.
          else if(d.tag==='autumn') plantKind='cover';
        }
        let root = pos;
        const slope = !!d.tag?.split(' ').includes('slope');
        if (slope && (kind==='bamboo'||kind==='pine'||kind==='maple'||kind==='blossom') && !trunks.has(treeKey(pos.x,pos.z))) {
          // Later terrain passes can move the hillside under the decor.
          const {x,z}=pos, y=terrain.height(x,z), angle=terrain.slopeDeg(x,z);
          root={x,y,z};
          // A vertical cut on the downhill side reads as a pointed tip, even
          // with the bottom ring below grade. Bed the joint in leaves. Taper
          // off the canes from 62° to 65°; on rock only the brush survives.
          if (angle>50) plant('bush',{x,y:y-.09,z},.76+.25*Math.sin(seed),yaw,seed);
          if (kind==='bamboo') {
            const r=.05+.035*scale;
            // The foot reaches .60 m below the centre. Reserve .07 m for
            // the difference between the heightfield and the drawn triangles.
            if (angle>63.5+1.5*Math.sin(seed*1.73) || groundLimit(terrain,x-r,x+r,z-r,z+r,false)<y-.53) continue;
          }
        }
        plant(plantKind, root, scale, yaw, seed, undefined, kind==='bamboo' && slope,
          winter && kind==='bamboo' && d.leg===4, d.tag);
      }
    }
    // Thickets describe stealth, not extra stems. Leave walkways exactly
    // where World placed them; the authored trees supply all overhead cover.
    for (const zone of coverZones) {
      const { min, max } = zone.box, r = new Rng(zone.id);
      const grass=(x:number,z:number)=>{
        const y = Math.max(min.y, terrain.height(x,z));
        const cover = Math.min(1.2, max.y - y);
        if (cover <= 0) return;
        plant('cover', {x,y,z}, cover * r.range(.91, 1), r.range(0, 6.28), 0, zone);
      };
      if(zone.tag==='paddy') (rice.get(zone) ?? new RiceCover(zone)).gaps(grass);
      else for (let x = min.x; x < max.x; x += .81) for (let z = min.z; z < max.z; z += .82) {
        grass(x + r.range(0, Math.min(.55, max.x - x)), z + r.range(0, Math.min(.55, max.z - z)));
      }
    }
    for(const stem of this.stems) {
      const m=stem.transform.elements;
      this.visibleStems.add(stem,m[12],m[14]);
      this.bodyCover.stems.add(stem,m[12],m[14]);
    }
    if (!this.stands.size) return;
    // Fallback pines and cedars share a brush with grass, but not its shader
    // in a snow level. One owner per stamp; the whole grove retires together.
    const surface=(kind:Plant)=>kind==='bamboo'||kind==='thicket' ? kind :
      small(kind) ? winter&&kind==='sasa' ? 'frostedCover' : 'cover' :
      winter && (kind==='pine'||kind==='cedar') ? 'needles' :
      kind==='blossom'||maple(kind) ? 'blossom' : 'green';
    const materials = new Map<string, T.MeshLambertMaterial>(), templates = new Map<string, T.BufferGeometry>();
    const loadedCanes = this.stems.some(stem => stem.frost);
    const stamps=new Map<string,T.DataTexture>();
    let brushDepth:T.MeshDepthMaterial|undefined;
    for (const stand of this.stands.values()) {
      const key = surface(stand.kind);
      // All low brush keeps its pressure bend, never a sight cut; autumn maple shrubs keep their stamp.
      const { autumn } = stand;
      const materialKey = `${autumn ? 'autumn' : key}:${stand.farRadius}`;
      if (!materials.has(materialKey)) {
        const material = createInkMaterial({ color: '#ffffff', vertexColors: true, foliage: true, side: T.DoubleSide, scale: .68, strength: 1.22 });
        if(key==='bamboo') {
          material.defines={...material.defines,INK_CANE_TIPS:1};
          if (loadedCanes) material.defines.INK_CANE_DRIFT = 1;
        }
        if(key==='cover'||key==='frostedCover') {
          if(!this.cover) {
            const cover=this.cover=new GroundCover(terrain,events);
            material.addEventListener('dispose',()=>cover.dispose());
          }
          this.cover.bind(material);
        }
        if(key==='bamboo'||key==='needles'||key==='frostedCover') frost(material,level.backdrop);
        // One texture per stamp, whatever the draw distance.
        const dab=autumn ? 'autumn' : key==='blossom' ? key : 'green', printed=stamps.get(dab);
        if(printed) material.map=printed;
        else {
          const stamp=fanBrush(key==='blossom',autumn,stamps.get('green')?.image.data as Uint8Array|undefined);
          stamps.set(dab,stamp);
          material.map=stamp;
          material.addEventListener('dispose', () => stamp.dispose());
        }
        material.alphaTest = .15;
        material.shadowSide = T.DoubleSide;
        if(key==='green'||key==='blossom'||key==='needles'||key==='bamboo') this.fade.bindTree(material,stand.farRadius);
        else this.fade.bind(material, stand.farRadius,false,brush(stand.kind));
        materials.set(materialKey, material);
      }
      const meshes=stand.build(materials.get(materialKey)!, templates, terrain,occlusion,this.bodyCover.strength);
      if(key==='bamboo') this.fade.screens.setSprays(meshes[0].geometry);
      this.meshes.push(...meshes);
      if(brush(stand.kind)) {
        // One program and eye uniform for all base casters. The shadow map
        // supplies the same alpha stamp as the colour pass.
        if(!brushDepth) {
          brushDepth=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking});
          this.fade.bind(brushDepth,BRUSH.far,false,true);
        }
        meshes[1].customDepthMaterial=brushDepth;
        meshes[1].onBeforeShadow=this.fade.beforeBrushShadow;
      }
      (stand.kind==='bamboo'?this.bambooStands:small(stand.kind)?this.undergrowth:this.activeStands).register(stand);
    }
    // One draw per species across all distant stands, not one per spatial bucket.
    for (const [kind, size] of paired) {
      const key=surface(kind);
      const { map, alphaTest } = (materials.get(`${key}:${this.fade.horizon}`) ?? materials.get(`${key}:${TREE_FAR}`))!;
      const wash = new T.MeshBasicMaterial({ map, alphaTest, vertexColors: true, side: T.DoubleSide });
      if(key==='bamboo'||key==='needles') frost(wash,level.backdrop);
      this.fade.bind(wash, this.fade.horizon, true);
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
    for (const { stem, kind, matrix } of this.crowns.nearby) {
      const g = this.horizon.get(kind)!.geometry;
      stem.bounds.union(sphere.copy(g.boundingSphere!).applyMatrix4(matrix));
    }
  }

  install(kit: Awaited<ReturnType<typeof readForest>>) {
    this.forest = new Forest(this.trees, kit, this.terrain,this.occlusion,this.sun,this.walls,this.fade);
    this.crest=crestStand(this.rim,kit);
    for (const [key, stand] of this.stands) {
      if (stand.kind === 'pine' || maple(stand.kind) || stand.kind === 'blossom') {
        stand.hide(); this.stands.delete(key);
      }
    }
    this.activeStands=new StandRange(TREE_FAR);
    for (const stand of this.stands.values()) if(!small(stand.kind)&&stand.kind!=='bamboo') this.activeStands.register(stand);
    this.eye.set(Infinity, Infinity, Infinity);
    return this.forest.meshes;
  }

  get crestMesh() { return this.crest?.mesh; }

  reflect(visitor:Parameters<Forest['reflect']>[0]) { this.forest?.reflect(visitor); }

  update(view: T.Vector3 | T.PerspectiveCamera, dt = 0, actors = noActors, simDt = dt, pressed?:Pressed) {
    const camera = view instanceof T.PerspectiveCamera ? view : undefined;
    const eye = view instanceof T.PerspectiveCamera ? view.position : view;
    const horizonDistance=this.fade.horizon;
    this.cover?.update(eye,dt,actors,pressed);
    const bending = this.springs.update(eye,actors,dt,simDt);
    const survey=surveyView(eye,camera?.userData.overview);
    // Track the runner even on frames which reuse the last visibility list.
    const chest=this.fade.chest.value;
    chest.w=0;
    let player:CharacterView|undefined;
    if(!survey && camera && chaseSight(camera)) for(let i=0;i<actors.length;i++) {
      const actor=actors[i];
      if(actor.kind!=='player') continue;
      const p=actor.pos;
      chest.set(p.x,p.y+actor.height*.60,p.z,1); // same target as Sight
      if((chest.x-eye.x)**2+(chest.y-eye.y)**2+(chest.z-eye.z)**2>256) chest.w=0;
      else player=actor;
      break;
    }
    // A position-only view needs all near strokes, even at the same eye.
    const changedView=!!camera!==!!this.shot;
    if(camera!==this.shot) { this.bodyCover.reset(); this.shot=camera; }
    let warning=false;
    if(player) for(let i=0;i<actors.length;i++) {
      const a=actors[i];
      // A phantom's portal warns on the very frame presence is still zero.
      // Preserve that warning without treating a portal as a physical cane target.
      if(striking(a,player)) { warning=true; break; }
      if(!(a.telegraph || a.signHidden) || a.hp<=0 || a.feint || a.shadow || a.kind==='player') continue;
      if(a.targetId===player.id) { warning=true; break; }
      // Wisps publish no target. Their longest lane is 11.5 m, plus a
      // 1.5 m cut. Never treat a battle tell aimed at another actor as ours.
      if(a.targetId===null && (a.pos.x-player.pos.x)**2+(a.pos.z-player.pos.z)**2<=13**2) {
        warning=true; break;
      }
    }
    if(camera && player) camera.getWorldDirection(this.bodyCover.surfaces.forward);
    this.bodyCover.update(eye,player,dt,warning,this.fade.cherries);
    if(chest.w && camera) this.fade.screens.update(camera,actors,dt,chest,this.bodyCover.strength.value);
    else {
      this.fade.screens.resetStrikes();
      this.fade.cherries.count.value=0;
    }
    const moved = survey!==this.fade.survey.value || this.eye.distanceToSquared(eye) >= 1;
    this.fade.survey.value=survey;
    // A motionless camera can still see a runner or a recovering stalk.
    if (bending && !moved) {
      this.bambooStands.refresh(this.eye);
    }
    if (camera) {
      camera.updateWorldMatrix(true, false);
      this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      const reuse=!changedView && !moved && !bending && this.previous.equals(this.projection);
      if(!reuse) {
        this.previous.copy(this.projection);
        this.frustum.setFromProjectionMatrix(this.projection);
      }
      if(chest.w) {
        const clearing=this.hiddenClearing;
        const visible=clearing && this.frustum.intersectsSphere(clearing) ? clearing : undefined;
        this.fade.cherries.update(eye,chest,this.fade.screens,visible);
        this.fade.updateFringe(eye,actors,visible);
      }
      if(reuse) return false;
    } else if (!changedView && !moved && !bending) return false;
    if (moved) {
      this.eye.copy(eye);
      this.undergrowth.refresh(eye);
      this.bambooStands.refresh(eye);
      this.activeStands.refresh(eye);
    }
    const cover=this.undergrowth.groups;
    for(let i=0;i<cover.length;i++) cover[i].face(camera?this.frustum:undefined);
    this.selectView(!!camera,survey);
    this.forest?.update(this.eye, horizonDistance, survey);
    this.crest?.update(eye,camera?this.frustum:undefined,survey);
    this.selectCards(horizonDistance,survey);
    return true;
  }

  private selectView(camera:boolean,survey:boolean) {
    const runs=this.visibleStems.select(this.eye,survey);
    for(let j=0;j<runs.count;j++) {
      const run=runs.nearby[j],rows=run.rows;
      const side=camera?this.frustum.classify(run.x,run.y,run.z,run.view):1;
      if(side) {
        for(let i=run.start;i<run.end;i++) rows[i].visible=side>0;
      } else {
        this.visibleStems.singles+=run.end-run.start;
        for(let i=run.start;i<run.end;i++) rows[i].visible=this.frustum.intersectsSphere(rows[i].bounds);
      }
    }
  }

  private selectCards(horizonDistance:number,survey:boolean) {
    for (let i=0; i<this.horizonMeshes.length; i++) this.horizonMeshes[i].count = 0;
    const cardStartSq = (FADE_START*horizonDistance) ** 2;
    const runs=this.crowns.select(this.eye,survey),start=FADE_START*horizonDistance;
    for(let j=0;j<runs.count;j++) {
      const run=runs.nearby[j],r=run.radius;
      const flat=Math.sqrt((run.x-this.eye.x)**2+(run.z-this.eye.z)**2);
      const d=Math.sqrt(flat*flat+(run.y-this.eye.y)**2);
      // Springs shift the crown origin as the cane bends.
      if(!run.moving && (d+r<start || (!survey && flat-r>forestReach))) continue;
      const whole=!run.moving && d-r>start && (survey || flat+r<forestReach);
      if(!whole) this.crowns.singles+=run.end-run.start;
      for(let i=run.start;i<run.end;i++) {
        const {kind,matrix,stem}=run.rows[i];
        if (!stem.visible) continue;
        // Once installed, deciduous grafts thin in place all the way to fog.
        if (this.forest && (kind==='blossom' || maple(kind))) continue;
        // On ascent the unbacked fallback continues to TREE_FAR without a card.
        if (!stem.active && horizonDistance !== HORIZON.journey) continue;
        // Overlap only the fade band. Complementary Bayer masks keep a single
        // opaque silhouette at every pixel, even on a turn between snapshots.
        if(!whole) {
          const e = matrix.elements;
          const d2 = (e[12] - this.eye.x) ** 2 + (e[13] - this.eye.y) ** 2 + (e[14] - this.eye.z) ** 2;
          if (d2 <= cardStartSq || (!survey && (e[12]-this.eye.x)**2+(e[14]-this.eye.z)**2>forestReach**2)) continue;
        }
        const mesh = this.horizon.get(kind)!;
        mesh.setMatrixAt(mesh.count++, matrix);
      }
    }
    for (let i=0; i<this.horizonMeshes.length; i++) {
      const mesh = this.horizonMeshes[i];
      mesh.visible = mesh.count > 0;
      if (mesh.visible) sendUsed(mesh.instanceMatrix,mesh.count);
    }
  }
}
