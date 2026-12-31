import * as T from 'three';
import { pack, type Sight } from '../ink/sight';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { createInkMaterial } from '../ink';
import { loadGlb } from '../loadGlb';
import { inSun, SHADOW_LAYER, type Stem } from './stems';
import type { Backdrop, Solid } from '../../core/contract';
import { fitTree, hardwood, WallGrid } from './treeFit';
import { frost } from './snow';
import { fullLight } from './dawn';
import { sprig } from './sprig';
import { sakura, sakuraFork } from './sakura';
import { planted, Stretches } from './stretches';
import { forestReach, surveyView } from './range';
import { FoliageFade, TREE_NEAR } from './foliageFade';
import { crownCut, crownEnd, crownShadow, crownWidth, reduceCrown, summerCards, thinMaple } from './crown';
import type { Heightfield } from '../../core/terrain';
import { coatBranches, tuckPine } from './treeLeader';
import { landmarkSprig } from './landmarkBark';
import { ForkStand, fanUnit, type Fork } from './forkWood';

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
  if (tag === 'gates-wood' || tag === 'plateau-wood') return `Pine_${2 + (h & 1)}`;
  if (height >= 11) return `GiantPine_${1 + h % 3}`;
  if (h % 13 === 0) return `TwistedTree_${1 + h % 3}`;
  if (h % 7 === 0) return `CommonTree_${1 + h % 3}`;
  return `Pine_${1 + h % 5}`;
}

type Part = { tufts?:T.Vector4[]; geometry: T.BufferGeometry; material: T.Material; reduced?: T.BufferGeometry; shadow?: T.BufferGeometry };
interface ForestKit {
  variants:Map<string,Part[]>;
  mazeCrown?(key:string):void;
  dispose():void;
}

// The root and graft share one opening, not a second distance cut on the petals.
function cherryInk(source:T.MeshLambertMaterial,fade:FoliageFade) {
  const ink=createInkMaterial({color:source.color,side:T.DoubleSide,scale:9,strength:1.24,
    nature:source.alphaTest?'bloom':'bark'});
  ink.map=source.map; ink.alphaTest=source.alphaTest; ink.shadowSide=T.DoubleSide;
  ink.defines={...ink.defines,INK_CROWN_END:crownEnd,INK_CROWN_WIDTH:crownWidth,INK_SAKURA:1};
  fade.bindTree(ink);
  return ink;
}

type Row = { matrix: T.Matrix4; anchor: T.Matrix4; stem: Stem; kind:Sapling['kind'] };
type Batch = { rows: Row[]; near: Tier; mid: Tier; far?: Tier; shadow?: Tier };

// Each graft's world matrix is baked once at planting. Where wood and
// leaves occupy identical slots, share one buffer and remember its order.
class Tier {
  private readonly slots:T.Matrix4[];
  private readonly range={start:0,count:0};
  private count=0;
  private dirty=false;
  private valid=0;
  private readonly original?:T.InstancedMesh;
  private remaining=0;
  constructor(readonly meshes:T.InstancedMesh[], capacity:number,private readonly keep?:Set<T.Matrix4>) {
    this.slots=new Array(capacity);
    // Keep the original wood for reflections, shadows, the campfire cherry
    // and the den, but don't draw it on top of the joined colour surface.
    if(keep) {
      this.original=meshes.find(m=>!(m.material as T.Material).alphaTest);
      meshes.sort((a,b)=>Number(a===this.original)-Number(b===this.original));
      if(!keep.size)this.keep=undefined;
    }
    for(const mesh of meshes) if(mesh!==this.original) mesh.instanceMatrix=meshes[0].instanceMatrix;
  }
  append(matrix:T.Matrix4) {
    const i=this.count++;
    if(this.keep?.has(matrix))this.original!.setMatrixAt(this.remaining++,matrix);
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
    if(this.original) {
      this.original.count=this.remaining;
      this.original.visible=this.remaining>0;
      if(this.remaining)this.original.instanceMatrix.needsUpdate=true;
      this.remaining=0;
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
  const { scene } = await loader.parseAsync(await loadGlb(`${root}forest.glb`, signal), root);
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
      thinMaple(geometry,reduced,!!material.alphaTest);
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
  for (const material of surfaces.values()) {
    if(!material.alphaTest) coatBranches(material,false);
    fade.bindTree(material, material.defines?.INK_CROWN_END ? forestReach : fade.horizon);
  }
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
    const tufts:T.Vector4[]=[];
    const {leaf,branch}=summer ? sprig(267+n,false,true) : sakura(791+n,key.startsWith('sakura-wall'),tufts);
    variants.set(key,inks.map(material=>{
      const geometry=material.alphaTest ? leaf : branch;
      const reduced=reduceCrown(geometry,!!material.alphaTest,{summer,fullCherry:!summer});
      const shadow=crownShadow(reduced);
      // The maze cherries are whole trees with their own low skirts.
      if(summer) thinMaple(geometry,reduced,!!material.alphaTest,summerCards);
      return {material,geometry,reduced,shadow,tufts};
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

export class Forest {
  readonly meshes: T.InstancedMesh[] = [];
  private batches: Batch[] = [];
  private forks:ForkStand[]=[];
  private tiers:Tier[]=[];
  private entries=new Stretches<{row:Row;batch:Batch}>(e=>e.row.anchor,(run,{row})=>{
    run.include(row.stem);
    run.pine ||= row.kind==='pine';
    run.onlyPines &&= row.kind==='pine';
    const a=row.matrix.elements;
    const span=Math.max(1,(a[0]*a[0]+a[1]*a[1]+a[2]*a[2])/(crownWidth*crownWidth));
    const offset=Math.hypot(a[12]-run.x,a[13]-run.y,a[14]-run.z);
    run.detail=Math.max(run.detail,offset+Math.sqrt(crownCut*span)+.002);
  });
  constructor(trees: Sapling[], kit: ForestKit, terrain?:Heightfield,sight?:Sight,private readonly sun?:T.Vector3,walls:Solid[]=[],fade?:FoliageFade) {
    const groups = new Map<string, Row[]>();
    const grid=new WallGrid(walls);
    // Summer and autumn share the same geometry, not just the same size.
    const profiles=new Map<string,ReturnType<typeof hardwood>>();
    const leaders:Row[]=[];
    const landmarks=new Set<Stem>();
    const forks=new Map<string,Fork[]>();
    for (const tree of trees) {
      const { kind, matrix, seed, stem, glade, tag }=tree;
      stem.active=true;
      stem.joined=false;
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
        fade?.cherries.plant(stem,m,kit.variants.get(key)?.[0]?.tufts);
        if(fade && kit.variants.get(key)?.some(p=>!p.material.alphaTest && p.geometry.hasAttribute('crownTarget'))) {
          // Keep the exact translation CherryScreens compares with openCherry.
          const pose=matrix.clone().scale(new T.Vector3().setScalar(10*fanUnit)).copyPosition(m);
          stem.joined=true;
          if(!forks.has(key))forks.set(key,[]);
          forks.get(key)!.push({stem,pose,anchor:matrix,low:false});
        }
        groups.get(key)!.push({matrix:m,anchor:matrix,stem,kind});
        continue;
      }
      if(stem.forked) {
        const shape=key.replace(/^Summer_/, 'Maple_');
        let profile=profiles.get(shape)??hardwood(kit.variants.get(key)!,kind==='blossom');
        profiles.set(shape,profile);
        let pose=fitTree(tree,profile,terrain,grid);
        if(!pose && !tree.scenery) {
          profile=profiles.get(shape+'-low')??hardwood(kit.variants.get(key)!,kind==='blossom',true);
          profiles.set(shape+'-low',profile);
          pose=fitTree(tree,profile,terrain,grid);
        }
        if(!pose) { stem.active=false; continue; }
        // Fan the den's lower tiers farther than the leader. Scale about
        // the fitted socket, never the bole, Y axis or shared cultivar.
        const den=tag==='den-maple' && kind==='maple';
        if(den) landmarks.add(stem);
        const joined=!!fade && !den && kit.variants.get(key)!.some(p=>!p.material.alphaTest && p.geometry.hasAttribute('crownTarget'));
        if(joined) {
          stem.joined=true;
          if(!forks.has(key)) forks.set(key,[]);
          forks.get(key)!.push({stem,anchor:matrix,pose,low:profile.lowFork});
        }
        for(const limb of profile.limbs) {
          const graft=pose.clone();
          if(den) {
            const width=limb===profile.limbs[0]?1.41:1.54;
            graft.scale(new T.Vector3(width,1,width));
          }
          groups.get(key)!.push({matrix:graft.multiply(limb),anchor:matrix,stem,kind});
        }
        const top=stem.top, [x,pivot,z]=pose.elements.slice(12,15);
        if(tree.scenery) {
          // Only decorative stems may lean from the soil. The detailed
          // bole includes the elbow; the straight shadow proxy does not.
          const dx=x-matrix.elements[12],dz=z-matrix.elements[14];
          for(const model of [stem.transform,stem.silhouette]) {
            const m=model.elements, detailed=model===stem.transform;
            m[4]=(dx-(detailed?stem.elbow.x:0))/(1-stem.soil);
            m[6]=(dz-(detailed?stem.elbow.z:0))/(1-stem.soil);
            m[12]=matrix.elements[12]-stem.soil*m[4];
            m[14]=matrix.elements[14]-stem.soil*m[6];
          }
          stem.bounds.expandByPoint(new T.Vector3(x,top,z));
        }
        if(!joined && pivot>top && kit.variants.has('Leader')) {
          const diameter=Math.min(stem.box.max.x-stem.box.min.x,stem.box.max.z-stem.box.min.z);
          const leader=new T.Matrix4().makeScale(diameter,pivot-top+.09,diameter).setPosition(x,top-.05,z);
          if(!tree.scenery) {
            const px=matrix.elements[12]+stem.elbow.x,pz=matrix.elements[14]+stem.elbow.z;
            leader.elements[4]=x-px; leader.elements[6]=z-pz;
            leader.setPosition(px,top-.05,pz);
          }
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
        // The named clearing gets one broader crown, not copies of a tree.
        // Keep each tier's Y and socket, retaining opposing east/west forks.
        // The west bough bends north of the fire; the upper fan opens the
        // same sky gap. All three still use the kit's shared geometry/draws.
        const leaderRise=(height+matrix.elements[13]-stem.top+.39)/(scale*(1-cut));
        const limbs=tag==='campfire-cherry' ? [
          [-2.79,20.1,leaderRise,20.1,2.2,2.04],
          [1.93,13.8,5.8,12.6,6.27,0],
          [-1.93,13.8,6.5,12.6,-5,4],
        ] : glade ? [
          [0,13.6,12.4,12.8,-1,1],
          [-1.97,10.8,8.6,9.6,-3.2,-2.9],
          [2.32,11,7.2,10.2,4.5,2.6],
          [.87,8.3,5.4,8.6,2.5,-3.7],
        ] : [
          [0,13.4,leaderRise,13.4,0,0],
          [1.93,9.2,5.8,8.4,4.18,0],
          [-1.93,9.2,6.5,8.4,-4.68,0],
        ];
        const wood=parts.find(p=>!p.material.alphaTest && p.geometry.hasAttribute('crownTarget'));
        const pose=new T.Matrix4().makeScale(3.3,3.3,3.3).setPosition(x,stem.top-.39,z);
        const grafts:T.Matrix4[]=[];
        for(const [turn,width,rise,depth,dx,dz] of limbs) {
          const m=matrix.clone().multiply(new T.Matrix4().makeRotationY(turn));
          m.scale(new T.Vector3(width,rise,depth));
          m.elements[4]=dx*scale; m.elements[6]=dz*scale;
          m.setPosition(x-cut*dx*scale,stem.top-.39-cut*rise*scale,z-cut*dz*scale);
          groups.get(key)!.push({matrix:m,anchor:matrix,stem,kind});
          grafts.push(pose.clone().invert().multiply(m));
        }
        if(tag==='campfire-cherry') landmarks.add(stem);
        if(tag==='great-tree' && fade && wood) {
          stem.joined=true;
          const stand=new ForkStand([{stem,anchor:matrix,pose,low:false}],grafts,wood.geometry,fade,'great');
          this.forks.push(stand);this.meshes.push(...stand.meshes);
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
      // Pine placements also use the common and twisted cultivars. All
      // three have a narrowed model socket; none is a forked sapling.
      stem.leader=Math.max(0,transform.elements[13]+.88*transform.elements[5]-stem.top);
      groups.get(key)!.push({ matrix: transform, anchor: matrix, stem, kind });
    }
    if(leaders.length) groups.set('Leader',leaders);
    // Three already isolates alpha-tested leaves. Keep mapped bark off its shared
    // opaque depth material so warm-up can't inherit an untextured caster's program.
    const barkDepth = new Map<T.Material, T.MeshDepthMaterial>();
    for (const [key, rows] of groups) {
      if (!rows.length) continue;
      // Leave the original mesh to the distant rim (it has no planted
      // bole) and to the garden, which fits its wood in local metres.
      const source = kit.variants.get(key)!;
      const parts=rows[0].kind==='pine' ? source.map(part=>{
        if(part.material.alphaTest) return part;
        const geometry=tuckPine(part.geometry.clone());
        part.geometry.addEventListener('dispose',()=>geometry.dispose());
        return {...part,geometry};
      }) : source;
      // Grafts use two visible tiers plus a light-only batch instead of
      // sending the whole 63 m caster disc through both full-detail passes.
      const separate=parts.every(p=>p.shadow && p.reduced);
      // Pine kits (including their twig and leader meshes) have no reduced
      // proxy. Give the light its own list but keep the two paint tiers.
      const lightOnly=separate || (fullLight() && !!this.sun);
      const stems=forks.get(key);
      if(stems) {
        const wood=parts.find(p=>!p.material.alphaTest)!;
        const fan=key.startsWith('sakura-')?(key.startsWith('sakura-wall')?'wall':'trail'):undefined;
        const limbs=fan?[]:profiles.get(key.replace(/^Summer_/, 'Maple_'))!.limbs;
        const joined=new ForkStand(stems,limbs,wood.geometry,fade!,fan);
        this.forks.push(joined);this.meshes.push(...joined.meshes);
      }
      const keep=rows.some(r=>r.stem.joined)?new Set(rows.filter(r=>!r.stem.joined).map(r=>r.matrix)):undefined;
      // Only the two hand-grown trees retain the original colour sprig.
      // Never recolour a shared kit, a shadow or an ordinary joined tree.
      const oldWood=separate && fade && key!=='Leader' && rows.some(r=>landmarks.has(r.stem)) &&
        rows.every(r=>r.stem.joined || landmarks.has(r.stem)) ? parts.find(p=>!p.material.alphaTest) : undefined;
      const graft=oldWood && rows.find(row=>landmarks.has(row.stem));
      const collar=graft && new T.Vector3().setFromMatrixPosition(graft.anchor);
      if(collar && graft.kind==='blossom') collar.y=graft.stem.top;
      const painted=oldWood && graft ? landmarkSprig(oldWood.geometry,graft.kind==='blossom',fade!,collar) : undefined;
      const batch = (tier:'near'|'mid'|'far'|'shadow') => new Tier(parts.map(({ geometry, material, reduced, shadow }) => {
        let shape=tier==='shadow' ? shadow ?? geometry : tier==='far' ? reduced! : geometry;
        if(painted && !material.alphaTest && tier!=='shadow') {
          material=painted.ink;
          shape=tier==='far' ? painted.far.setIndex(reduced!.index) : painted.geometry;
        }
        const mesh = new T.InstancedMesh(shape, material, rows.length);
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
        mesh.name = `${key}-${tier}`;
        // The coverage shader opens the whole tree, even without a solid.
        // Never also put those leaves in Sight's translucent pass.
        if(tier==='near' && material.alphaTest && !material.defines?.INK_TREE_DOOR)
          sight?.instances(mesh,rows.filter(row=>!row.stem.collidable).map(row=>row.matrix));
        mesh.visible = false; mesh.count = 0;
        mesh.receiveShadow = tier==='near' || (separate && tier==='far');
        mesh.castShadow = lightOnly ? tier==='shadow' : tier==='near';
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
      }),rows.length,tier==='shadow'?undefined:keep);
      const near=batch('near');
      const group={rows,near,mid:separate?near:batch('mid'),far:parts.every(p=>p.reduced)?batch('far'):undefined,
        shadow:lightOnly?batch('shadow'):undefined};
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
    planted();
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
    const runs=this.entries.select(eye,survey);
    for(let j=0;j<runs.count;j++) {
      const run=runs.nearby[j],r=run.radius;
      const flat=Math.sqrt((run.x-eye.x)**2+(run.z-eye.z)**2);
      if(!survey && flat-r>forestReach) continue;
      const d=Math.sqrt(flat*flat+(run.y-eye.y)**2);
      if(run.onlyPines && d-r>Math.abs(horizon)) continue;
      if((survey || flat+r<forestReach) && (!run.pine || d+r<Math.abs(horizon)) &&
         d-r>TREE_NEAR && d>run.shadow && d>run.detail) {
        for(let i=run.start;i<run.end;i++) {
          const {row,batch}=run.rows[i];
          if(row.stem.visible) (batch.far??batch.mid).append(row.matrix);
        }
        continue;
      }
      this.entries.singles+=run.end-run.start;
      for(let i=run.start;i<run.end;i++) {
        const {row,batch:{near,mid,far,shadow}}=run.rows[i];
        const {matrix,anchor,stem,kind}=row,e=anchor.elements;
        if(!survey && (e[12]-eye.x)**2+(e[14]-eye.z)**2>forestReach**2) continue;
        const d = (e[12]-eye.x)**2 + (e[13]-eye.y)**2 + (e[14]-eye.z)**2;
        if(kind==='pine' && d>horizon*horizon) continue;
        // Pines and leaders use the identical, non-casting mid draw instead of near.
        const casts=!stem.plateau && d<=TREE_NEAR*TREE_NEAR;
        // A low sun can carry the shadow of a tree behind the camera into
        // the shot. Only submit its proxy; paint follows the view frustum.
        if(shadow && !stem.plateau && (this.sun ? inSun(stem.bounds,eye,this.sun,1) : casts)) shadow.append(matrix);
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
    }
    for(let i=0;i<this.tiers.length;i++) this.tiers[i].finish();
    for(const stand of this.forks)stand.update(eye,survey);
  }
}
