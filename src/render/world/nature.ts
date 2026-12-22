import * as T from 'three';
import { pack, type Sight } from '../ink/sight';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { createInkMaterial } from '../ink';
import { inSun, SHADOW_LAYER, type Stem } from './stems';
import type { Backdrop } from '../../core/contract';
import { frost } from './snow';
import { sprig } from './sprig';
import { sakura, sakuraFork } from './sakura';
import { Range, forestReach, surveyView } from './range';
import { FoliageFade, TREE_NEAR } from './foliageFade';
import { crownCut, crownEnd, crownShadow, crownWidth, reduceCrown } from './crown';
import type { Heightfield } from '../../core/terrain';

export interface Sapling {
  kind: 'pine' | 'blossom' | 'maple' | 'summer';
  seed: number;
  stem: Stem;
  matrix: T.Matrix4;
  scenery?: boolean;
  glade?: boolean;
  tag?: string;
}

export function cultivar(kind: Sapling['kind'], seed: number, height: number, tag?: string) {
  const h = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 0;
  if (kind === 'blossom') {
    // The multiplier is divisible by three. Skip low bits so a row of
    // sequential planting seeds won't all grow the same fork.
    if (tag==='sakura-trail' || tag==='sakura-wall') return `${tag}_${1+((h >>> 6)%3)}`;
    return `CherryBlossom_${1 + ((h >>> 6) % 5)}`;
  }
  if (kind === 'summer') {
    if (tag?.split(' ').includes('summer-wood')) return `SummerWood_${1 + ((h >>> 7) % 2)}`;
    return `Summer_${1 + ((h >>> 7) % 6)}`;
  }
  if (kind === 'maple') return `Maple_${1 + ((h >>> 7) % 6)}`;
  // The gate banks are a stand of two pines, not the valley's entire kit.
  // Reuse those near/mid draws, retaining the recorded height, turn and bark.
  if (tag === 'gates-wood') return `Pine_${2 + (h & 1)}`;
  if (height >= 11) return `GiantPine_${1 + h % 3}`;
  if (h % 13 === 0) return `TwistedTree_${1 + h % 3}`;
  if (h % 7 === 0) return `CommonTree_${1 + h % 3}`;
  return `Pine_${1 + h % 5}`;
}

type Part = { geometry: T.BufferGeometry; material: T.Material; reduced?: T.BufferGeometry; shadow?: T.BufferGeometry };
interface ForestKit {
  variants:Map<string,Part[]>;
  mazeCrown?(key:string):void;
  dispose():void;
}

// The normal sight opening clears a ray, leaving petals at the corners
// of the screen. Inside a low crown, retire the entire fork as one unit.
// Use the existing coverage band; the light's proxy stays untouched.
function cherryInk(source:T.MeshLambertMaterial,fade:FoliageFade) {
  const ink=createInkMaterial({color:source.color,side:T.DoubleSide,scale:9,strength:1.24,
    nature:source.alphaTest?'bloom':'bark'});
  ink.map=source.map; ink.alphaTest=source.alphaTest; ink.shadowSide=T.DoubleSide;
  ink.defines={...ink.defines,INK_CROWN_END:crownEnd,INK_CROWN_WIDTH:crownWidth,INK_SAKURA:1};
  fade.bindTree(ink);
  const compile=ink.onBeforeCompile;
  ink.onBeforeCompile=(shader,renderer)=>{
    compile.call(ink,shader,renderer);
    shader.vertexShader='uniform vec4 groveChest;\n'+shader.vertexShader.replace('#include <project_vertex>',`$&
      #ifdef USE_INSTANCING
        if(groveChest.w>0.) {
          vec3 fork=instanceMatrix[3].xyz+${sakuraFork}*instanceMatrix[1].xyz;
          float span=length(instanceMatrix[0].xyz);
          vGroveBand.x*=smoothstep(.26*span,.37*span,distance(cameraPosition,fork));
        }
      #endif`);
  };
  return ink;
}

type Row = { matrix: T.Matrix4; anchor: T.Matrix4; stem: Stem; kind:Sapling['kind'] };
type Batch = { rows: Row[]; near: Tier; mid: Tier; far?: Tier; shadow?: Tier };

// Each graft's world matrix is baked once at planting. Wood and leaves
// always occupy identical slots; share one buffer and remember its order.
class Tier {
  private readonly slots:T.Matrix4[];
  private readonly range={start:0,count:0};
  private count=0;
  private dirty=false;
  private valid=0;
  constructor(readonly meshes:T.InstancedMesh[], capacity:number) {
    this.slots=new Array(capacity);
    for(const mesh of meshes) mesh.instanceMatrix=meshes[0].instanceMatrix;
  }
  append(matrix:T.Matrix4) {
    const i=this.count++;
    if(this.slots[i]===matrix) return;
    this.slots[i]=matrix;
    this.dirty=true;
    // Only the leaf mesh can have Sight slots. Keep their placement
    // identity in lockstep with the single shared transform upload.
    for(let k=0;k<this.meshes.length;k++) {
      const mesh=this.meshes[k];
      if(k===0 || mesh.userData.sightSlots) {
        mesh.count=i;
        pack(mesh,matrix);
      }
    }
  }
  finish() {
    const n=this.count, buffer=this.meshes[0].instanceMatrix;
    for(let k=0;k<this.meshes.length;k++) {
      this.meshes[k].visible=n>0;
      this.meshes[k].count=n;
    }
    // A queued upload may not have run yet (e.g. disabled shadows).
    // Never rely on stale slots beyond the most recent dirty prefix.
    if(this.dirty || n>this.valid) {
      this.valid=n;
      this.range.count=n*16;
      buffer.clearUpdateRanges();
      buffer.updateRanges.push(this.range);
      buffer.needsUpdate=true;
    }
    this.dirty=false;
    this.count=0;
  }
}

/** One file shares the bark and cutout textures across all variants.
 * Quantization inserts an offset and a scale at the parent node. Bake that once,
 * in float space, so all daughter meshes can use one decor transform. */
export async function readForest(signal?: AbortSignal, backdrop?: Backdrop, winterBloom=false, fade=new FoliageFade()):Promise<ForestKit> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Relative production builds share this chunk under dist/assets/ between
  // game.html and pages/*.html. Their document-relative roots differ.
  const base = import.meta.env.BASE_URL;
  const root = base === './' ? new URL(/* @vite-ignore */ '../nature/', import.meta.url).href : `${base}nature/`;
  // A superseding level must not join the old loader's stalled URL request.
  const response = await fetch(`${root}forest.glb`, { signal });
  if (!response.ok) throw new Error(`Forest request failed: ${response.status}`);
  const { scene } = await loader.parseAsync(await response.arrayBuffer(), root);
  scene.updateMatrixWorld();
  const variants = new Map<string, Part[]>();
  const images = new Set<T.Texture>();
  const surfaces = new Map<T.MeshStandardMaterial, T.Material>();
  for (const node of scene.children) {
    const parts: Part[] = [];
    variants.set(node.name, parts);
    node.traverse(m => {
      if (!(m instanceof T.Mesh)) return;
      const source: T.MeshStandardMaterial = m.material;
      const map = source.map!;
      images.add(map);
      let material = surfaces.get(source);
      if (!material) {
        const leaf = source.name.startsWith('Leaves'), pink = source.name.includes('Cherry');
        const ink = createInkMaterial({ color: !leaf ? '#484242' : pink ? '#f9b5aa' : '#425255',
          side: T.DoubleSide, scale: 9, strength: 1.24, nature: leaf ? pink ? 'bloom' : 'needle' : 'bark' });
        if(leaf && (!pink || winterBloom) && backdrop) frost(ink,backdrop);
        ink.map = map;
        ink.alphaTest = leaf ? .33 : 0;
        ink.shadowSide = T.DoubleSide;
        material = ink;
        surfaces.set(source, material);
      }
      const g: T.BufferGeometry = m.geometry;
      const p = g.getAttribute('position');
      const xyz = new T.BufferAttribute(new Float32Array(p.count * 3), 3);
      for (let i=0; i<p.count; i++) xyz.setXYZ(i,p.getX(i),p.getY(i),p.getZ(i));
      g.setAttribute('position',xyz);
      g.applyMatrix4(m.matrixWorld);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      parts.push({ geometry: g, material });
    });
  }
  // Keep the kit's actual bark and cutout textures; replant the stamps on
  // tapered limbs instead of superimposing three full trunks per fork.
  const seasonal = new Set<T.Material>();
  for (const summer of [false,true]) for (let i = 0; i < 6; i++) {
    const source = `${i < 3 ? 'CommonTree' : 'TwistedTree'}_${i % 3 + 1}`;
    variants.set(`${summer?'Summer':'Maple'}_${i + 1}`, variants.get(source)!.map(part => {
      if (!(part.material instanceof T.MeshLambertMaterial) || !part.material.alphaTest) return part;
      const material = createInkMaterial({ color: summer ? '#6e963d' : i % 2 ? '#ed4420' : '#ffae2f',
        side: T.DoubleSide, scale: 9, strength: 1.24, nature: summer?'summer':'maple' });
      material.map = part.material.map;
      material.alphaTest = part.material.alphaTest;
      material.shadowSide = T.DoubleSide;
      seasonal.add(material);
      return { geometry: part.geometry, material };
    }));
  }
  // The old green wood borrows autumn's branches and reduced geometry.
  // Dense maze grafts use the same bark wash but own their lighter meshes.
  const bark=new Map<T.Material,T.MeshLambertMaterial>();
  for(const [key,parts] of variants) if(/^(CherryBlossom|Maple|Summer)_/.test(key)) {
    const cherry=key.startsWith('Cherry');
    if(key.startsWith('Summer_')) {
      const autumn=variants.get(key.replace('Summer','Maple'))!;
      for(let i=0;i<parts.length;i++) {
        const {material}=parts[i];
        if(material.alphaTest) {
          material.defines={...material.defines,INK_CROWN_END:crownEnd,INK_CROWN_WIDTH:crownWidth};
          parts[i]={...autumn[i],material};
        } else parts[i]=autumn[i];
      }
      continue;
    }
    const graft=sprig((cherry?731:267)+Number(key.at(-1)),cherry);
    for(let i=0;i<parts.length;i++) {
      const {material}=parts[i];
      if(!(material instanceof T.MeshLambertMaterial)) continue;
      if(cherry) parts[i].geometry.dispose();
      const geometry=material.alphaTest ? graft.leaf : graft.branch;
      let ink=material;
      if(!material.alphaTest) {
        if(!bark.has(material)) {
          const branch=createInkMaterial({color:material.color,side:T.DoubleSide,scale:9,strength:1.24,nature:'bark'});
          branch.map=material.map; branch.shadowSide=T.DoubleSide;
          bark.set(material,branch);seasonal.add(branch);
        }
        ink=bark.get(material)!;
      }
      ink.defines={...ink.defines,INK_CROWN_END:crownEnd,INK_CROWN_WIDTH:crownWidth};
      const reduced=reduceCrown(geometry,!!material.alphaTest);
      const shadow=crownShadow(reduced);
      parts[i]={geometry,material:ink,reduced,shadow};
    }
  }
  // A few small trees end below head height. Join those boles to their
  // lifted forks with a slim, tapered leader in the existing bark wash.
  // Bury both ends, especially on the very short grafts. A full-width
  // cylinder here makes a black collar where the three leaders diverge.
  const leader=new T.CylinderGeometry(.145,.214,1,8).translate(0,.5,0);
  leader.computeBoundingSphere();
  // Leaders stay with the hardwoods to forestReach rather than handing off
  // to a pine card. Share the bark texture, not the pine distance uniform.
  const source = variants.get('CommonTree_1')![0].material as T.MeshLambertMaterial;
  const leaderInk = createInkMaterial({color:source.color,side:T.DoubleSide,scale:9,strength:1.24,nature:'bark'});
  leaderInk.map=source.map; leaderInk.shadowSide=T.DoubleSide;
  seasonal.add(leaderInk);
  variants.set('Leader',[{geometry:leader,material:leaderInk}]);
  // The unmodified kit (including CommonTree/TwistedTree) is used by pine
  // placements. Only the grafted seasons and their leaders outlive that LOD.
  for (const material of surfaces.values()) fade.bindTree(material, material.defines?.INK_CROWN_END ? forestReach : fade.horizon);
  for (const material of seasonal) fade.bindTree(material);
  for (const m of surfaces.keys()) m.dispose();
  // Only a planted tree requests a maze shape. The two light greens share
  // the original summer washes, never the old maples' geometry or keys.
  let cherryInks:T.Material[]|undefined;
  return { variants, mazeCrown(key:string) {
    const summer=key.startsWith('SummerWood_'), n=Number(key.at(-1));
    const inks=summer ? variants.get(`Summer_${n}`)!.map(p=>p.material) :
      cherryInks??=variants.get('CherryBlossom_1')!.map(({material})=>{
        const ink=cherryInk(material as T.MeshLambertMaterial,fade);
        seasonal.add(ink);
        return ink;
      });
    const {leaf,branch}=summer ? sprig(267+n,false,true) : sakura(791+n,key.startsWith('sakura-wall'));
    variants.set(key,inks.map(material=>{
      const geometry=material.alphaTest ? leaf : branch;
      const reduced=reduceCrown(geometry,!!material.alphaTest,{summer,fullCherry:!summer});
      const shadow=crownShadow(reduced);
      return {material,geometry,reduced,shadow};
    }));
  }, dispose() {
    for (const [name, parts] of variants) {
      if (name.startsWith('Summer_')) continue; // borrowed from Maple_
      for (const part of parts) {
        part.geometry.dispose();
        part.reduced?.dispose();
        part.shadow?.dispose();
      }
    }
    for (const m of seasonal) m.dispose();
    for (const m of surfaces.values()) m.dispose();
    for (const map of images) {
      map.dispose();
      if (typeof ImageBitmap !== 'undefined' && map.image instanceof ImageBitmap) map.image.close();
    }
  } };
}

// Bound the underside of each cultivar once, not millions of transformed
// vertices per level. Assign whole triangles to their lowest 5% height band.
function canopyProfile(parts:Part[]) {
  const bands=new Map<number,{floor:number;radius:number;lever:number}>();
  for(const {geometry} of parts) {
    const {position:p,crownTarget:far}=geometry.attributes, index=geometry.index;
    // Include the expanded outer cards. The linear morph stays inside
    // the same bounds at every distance between the two poses.
    const poses=far ? [p,far] : [p];
    for(let i=0;i<(index?.count??p.count);i+=3) {
      let floor=Infinity, radius2=0, lever=0;
      for(const pose of poses) for(let j=i;j<i+3;j++) {
        const k=index?.getX(j)??j, y=pose.getY(k);
        floor=Math.min(floor,y);
        radius2=Math.max(radius2,pose.getX(k)**2+pose.getZ(k)**2);
        lever=Math.max(lever,Math.abs(y-.405));
      }
      const id=Math.floor(floor*20);
      const band=bands.get(id)??{floor,radius:0,lever:0};
      band.floor=Math.min(floor,band.floor);
      band.radius=Math.max(band.radius,Math.sqrt(radius2));
      band.lever=Math.max(band.lever,lever);
      bands.set(id,band);
    }
  }
  return [...bands.values()];
}

// Bilinear terrain reaches its maximum at a corner of a clipped grid cell.
function uphill(field:Heightfield,x:number,z:number,r:number) {
  const {originX,originZ,cellSize}=field.data;
  let high=-Infinity;
  for(let i=Math.floor((x-r-originX)/cellSize);i<=Math.ceil((x+r-originX)/cellSize);i++) {
    const u=T.MathUtils.clamp(originX+i*cellSize,x-r,x+r);
    for(let j=Math.floor((z-r-originZ)/cellSize);j<=Math.ceil((z+r-originZ)/cellSize);j++) {
      const v=T.MathUtils.clamp(originZ+j*cellSize,z-r,z+r);
      high=Math.max(high,field.height(u,v));
    }
  }
  return high;
}

export class Forest {
  readonly meshes: T.InstancedMesh[] = [];
  private batches: Batch[] = [];
  private tiers:Tier[]=[];
  private entries=new Range<{row:Row;batch:Batch}>(forestReach);
  constructor(trees: Sapling[], kit: ForestKit, terrain?:Heightfield,sight?:Sight,private readonly sun?:T.Vector3) {
    const groups = new Map<string, Row[]>();
    const profiles=new Map<string,ReturnType<typeof canopyProfile>>();
    const leaders:Row[]=[];
    for (const { kind, matrix, seed, stem, glade, tag } of trees) {
      const height = 8.6 * matrix.getMaxScaleOnAxis();
      const key = cultivar(kind, seed, height, tag);
      if (!groups.has(key)) {
        groups.set(key, []);
        if(!kit.variants.has(key) && (key.startsWith('sakura-') || key.startsWith('SummerWood_'))) kit.mazeCrown?.(key);
      }
      if(key.startsWith('sakura-')) {
        // Seat the graft just inside the fluted fork. Limit shear so a
        // twisted trunk doesn't throw the entire leader out of the row.
        const scale=matrix.elements[5], rise=(stem.top-matrix.elements[13]-.08)/sakuraFork;
        const m=matrix.clone().scale(new T.Vector3(10,rise/scale,10));
        m.elements[4]=stem.elbow.x*.35/sakuraFork; m.elements[6]=stem.elbow.z*.35/sakuraFork;
        m.elements[12]+=.65*stem.elbow.x; m.elements[14]+=.65*stem.elbow.z;
        groups.get(key)!.push({matrix:m,anchor:matrix,stem,kind});
        continue;
      }
      if(stem.forked) {
        // Pivot at the graft ring, preserving the anchor for culling and
        // reflections. Two unequal low grafts share the leader's draws.
        const cherry=kind==='blossom', scale=matrix.elements[5];
        const x=matrix.elements[12]+stem.elbow.x,root=matrix.elements[13],z=matrix.elements[14]+stem.elbow.z;
        const profile=profiles.get(key)??canopyProfile(kit.variants.get(key)!);
        profiles.set(key,profile);
        const top=stem.top;
        let join=top;
        for(const side of [0,-1,1]) {
          const rise=side ? (cherry?4.9:5.3)+.47*side : cherry?8:9.1;
          const spread=(cherry?10.7:11.8)*(side ? .68 : 1);
          const lift=(stem.profile===3 ? 2.15 : 2.34)+.16*Math.sin(seed*2.41)+side*.19;
          const lean=side*(cherry?3.95:3.37);
          // Keep 2.24 m of clearance. Once the spread is nearly halved,
          // allow a longer leader rather than squeezing the cutouts into
          // vertical streaks. Sheer cliffs can still force a smaller tree.
          const collar=stem.profile ? Math.max(top-root-.10,lift*scale) : lift*scale;
          let width=1, pivot=collar;
          if(terrain) for(;;width*=.75) {
            pivot=collar;
            for(const band of profile) {
              const r=width*scale*(spread*band.radius+Math.abs(lean)*band.lever);
              const high=Math.max(0,uphill(terrain,x,z,r)-root);
              pivot=Math.max(pivot,high+2.24+(.405-band.floor)*rise*scale);
            }
            if(root+pivot<=top+.54 || width<.1 || (width<=.57 && root+pivot<=top+1.65)) break;
          }
          const graft=new T.Matrix4().makeRotationY(side*2.17).scale(new T.Vector3(spread*width,rise,spread*width));
          graft.elements[4]+=lean*width;
          graft.setPosition(-.405*lean*width,pivot/scale-.405*rise,0);
          const world=matrix.clone().multiply(graft);
          world.elements[12]+=stem.elbow.x;world.elements[14]+=stem.elbow.z;
          if(root+pivot>top) join=Math.max(join,root+pivot+.13);
          groups.get(key)!.push({matrix:world,anchor:matrix,stem,kind});
        }
        if(join>top && kit.variants.has('Leader')) {
          const diameter=Math.min(stem.box.max.x-stem.box.min.x,stem.box.max.z-stem.box.min.z);
          const leader=new T.Matrix4().makeScale(diameter,join-top+.08,diameter).setPosition(x,top-.08,z);
          leaders.push({matrix:leader,anchor:matrix,stem,kind});
        }
        continue;
      }
      // Pin the great cherries' scaffolds to the visible fork, not to the
      // short base solid or the much taller model's natural cut.
      if (kind==='blossom' && height>=8.6*1.65) {
        const parts=kit.variants.get(key)!;
        let cut=Infinity;
        for (const {geometry} of parts) {
          const p=geometry.attributes.position;
          for(let i=0;i<p.count;i++) cut=Math.min(cut,p.getY(i));
        }
        const scale=matrix.elements[5], x=matrix.elements[12], z=matrix.elements[14];
        // A high fan, trailing limbs and a fourth spray folded down toward
        // the camp. Shear begins at the joint; all four still share draws.
        const limbs=glade ? [
          [0,13.6,12.4,12.8,-1,1],
          [-1.97,10.8,8.6,9.6,-3.2,-2.9],
          [2.32,11,7.2,10.2,4.5,2.6],
          [.87,8.3,5.4,8.6,2.5,-3.7],
        ] : [
          [0,13.4,(height+matrix.elements[13]-stem.top+.39)/(scale*(1-cut)),13.4,0,0],
          [1.93,9.2,5.8,8.4,4.18,0],
          [-1.93,9.2,6.5,8.4,-4.68,0],
        ];
        for(const [turn,width,rise,depth,dx,dz] of limbs) {
          const m=matrix.clone().multiply(new T.Matrix4().makeRotationY(turn));
          m.scale(new T.Vector3(width,rise,depth));
          m.elements[4]=dx*scale; m.elements[6]=dz*scale;
          m.setPosition(x-cut*dx*scale,stem.top-.39-cut*rise*scale,z-cut*dz*scale);
          groups.get(key)!.push({matrix:m,anchor:matrix,stem,kind});
        }
        continue;
      }
      // The pine kit is cut at ~30%: pulling it down to the new collision
      // height would put bare branches at chest height. Only the higher-cut
      // common and twisted hardwoods need the extended graft here.
      const pine=stem.profile!==0 && (key.startsWith('Pine_') || key.startsWith('GiantPine_'));
      const reach = !pine && (stem.top - matrix.elements[13]) / height < .55 ? 1.28 : 1;
      const transform = matrix.clone().scale(new T.Vector3(8.6, 8.6 * reach, 8.6));
      transform.elements[13] -= height * (reach - 1);
      groups.get(key)!.push({ matrix: transform, anchor: matrix, stem, kind });
    }
    if(leaders.length) groups.set('Leader',leaders);
    // Three already isolates alpha-tested leaves. Keep mapped bark off its shared
    // opaque depth material so warm-up can't inherit an untextured caster's program.
    const barkDepth = new Map<T.Material, T.MeshDepthMaterial>();
    for (const [key, rows] of groups) {
      const parts = kit.variants.get(key)!;
      // Grafts use two visible tiers plus a light-only batch instead of
      // sending the whole 63 m caster disc through both full-detail passes.
      const separate=parts.every(p=>p.shadow && p.reduced);
      const batch = (tier:'near'|'mid'|'far'|'shadow') => new Tier(parts.map(({ geometry, material, reduced, shadow }) => {
        const shape=tier==='shadow' ? shadow! : tier==='far' ? reduced! : geometry;
        const mesh = new T.InstancedMesh(shape, material, rows.length);
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
        mesh.name = `${key}-${tier}`;
        // The coverage shader opens the whole tree, even without a solid.
        // Never also put those leaves in Sight's translucent pass.
        if(tier==='near' && material.alphaTest && !material.defines?.INK_TREE_DOOR)
          sight?.instances(mesh,rows.filter(row=>!row.stem.collidable).map(row=>row.matrix));
        mesh.visible = false; mesh.count = 0;
        mesh.receiveShadow = tier==='near' || (separate && tier==='far');
        mesh.castShadow = separate ? tier==='shadow' : tier==='near';
        if(tier==='shadow') mesh.layers.set(SHADOW_LAYER);
        if (mesh.castShadow && !material.alphaTest) {
          let depth = barkDepth.get(material);
          if (!depth) {
            // WebGLShadowMap copies the source map and shadow side before drawing.
            depth = new T.MeshDepthMaterial();
            barkDepth.set(material, depth);
            material.addEventListener('dispose', depth.dispose.bind(depth));
          }
          mesh.customDepthMaterial = depth;
        }
        mesh.frustumCulled = false;
        this.meshes.push(mesh);
        return mesh;
      }),rows.length);
      const near=batch('near');
      const group={rows,near,mid:separate?near:batch('mid'),far:parts.every(p=>p.reduced)?batch('far'):undefined,
        shadow:separate?batch('shadow'):undefined};
      this.batches.push(group);
      this.tiers.push(near);
      if(!separate) this.tiers.push(group.mid);
      if(group.far) this.tiers.push(group.far);
      if(group.shadow) this.tiers.push(group.shadow);
      for(const row of rows) this.entries.add({row,batch:group},row.anchor.elements[12],row.anchor.elements[14]);
      for (const { stem, matrix } of rows) for (const { geometry } of parts) {
        stem.bounds.union(geometry.boundingSphere!.clone().applyMatrix4(matrix));
      }
    }
  }

  // The reflected frustum can see the island crown even when the main
  // camera cuts it off. Borrow the same grafts and maps, not the culled list.
  reflect(visitor:(mesh:T.InstancedMesh, transforms:T.Matrix4[])=>void) {
    for(const {near,rows} of this.batches) {
      const transforms=rows.map(r=>r.matrix);
      for(const mesh of near.meshes) visitor(mesh,transforms);
    }
  }

  update(eye: T.Vector3, horizon: number, survey=surveyView(eye)) {
    this.entries.pick(eye,survey);
    for (let i=0;i<this.entries.count;i++) {
        const {row,batch:{near,mid,far,shadow}}=this.entries.nearby[i];
        const {matrix,anchor,stem,kind}=row,e=anchor.elements;
        if(!survey && (e[12]-eye.x)**2+(e[14]-eye.z)**2>forestReach**2) continue;
        const d = (e[12]-eye.x)**2 + (e[13]-eye.y)**2 + (e[14]-eye.z)**2;
        if(kind==='pine' && d>horizon*horizon) continue;
        const casts=d<=TREE_NEAR*TREE_NEAR;
        // A low sun can carry the shadow of a tree behind the camera into
        // the shot. Only submit its proxy; paint follows the view frustum.
        if(shadow && (this.sun ? inSun(stem.bounds,eye,this.sun,1) : casts)) shadow.append(matrix);
        if(!stem.visible && (shadow || !casts)) continue;
        let meshes=casts ? near : mid;
        if(far && (shadow || !casts)) {
          // Use the individual graft's origin and scale, as in the shader.
          const a=matrix.elements;
          const span=Math.max(1,(a[0]*a[0]+a[1]*a[1]+a[2]*a[2])/(crownWidth*crownWidth));
          const r=(a[12]-eye.x)**2+(a[13]-eye.y)**2+(a[14]-eye.z)**2;
          if(r>crownCut*span) meshes=far;
        }
        meshes.append(matrix);
    }
    for(let i=0;i<this.tiers.length;i++) this.tiers[i].finish();
  }
}
