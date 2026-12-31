import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Level } from '../../core/contract';
import { bigTrees, bigTrunkRadius, type BigTree } from '../../world/journey/palace/gardenLayouts';
import { GARDEN_BIG as plan } from '../../world/journey/palace/gardenBig';
import { createInkMaterial } from '../ink/material';
import { fanBrush } from './foliage';
import type { FoliageFade } from './foliageFade';
import type { BodyCover } from './bodyCover';
import type { GardenShake } from './gardenShake';
import { Stem } from './stems';
import { nearCrown, clearSkirt, extraBole, gardenHeight, gardenYaw, type GardenForest } from './gardenCrowns';
import { gardenTreeLod } from './gardenTreeLod';
import { bindingSprays } from './cherryBinding';
import { packed } from './packed';
import { stillRead } from './oneCopy';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';

function treeInk(name:string,fade:FoliageFade,map:T.Texture) {
  const ink=createInkMaterial({color:0xffffff,vertexColors:true,side:T.DoubleSide,scale:1.7,strength:.85});
  ink.defines={...ink.defines,GARDEN_TREE:1};
  ink.map=map;ink.alphaTest=map instanceof T.DataTexture ? .17 : .33;
  // The fork shares its draw with solid bark. Only the part above the
  // bole can brush the lens like a twig, including the offline stand.
  if(name==='wood'||name==='mid'||name==='far') ink.defines.INK_BARK=1;
  if(name==='wood'||name==='mid') ink.defines.GARDEN_FORK=1;
  fade.bindTree(ink);
  if(name!=='wood') {
    // The offline and distant silhouettes share one atlas with their boles.
    if(name==='mid'||name==='far') ink.defines.GARDEN_MIXED=1;
    // The fan brush is rose-tinted. Use its opacity, not its red wash, for
    // snow. A whole spray takes one light wash instead of a black contour
    // per leaf.
    const compile=ink.onBeforeCompile;
    ink.onBeforeCompile=(shader,renderer)=>{
      compile.call(ink,shader,renderer);
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>', `
        #ifdef GARDEN_MIXED
          bool spray=vMapUv.x>.15;
        #else
          bool spray=true;
        #endif
        if(spray) {
          float pigment=texture2D(inkMap,inkPos.xz*.5+inkPos.y*.17).r;
          vec3 wash=vColor.rgb*(.94+.35*pigment);
          outgoingLight=mix(outgoingLight,wash,.82);
          ${shader.uniforms.newLook ? `
          // Summer is the only yellow-green spray; leave blue pines,
          // red and gold maples and pink cherries at their painted values.
          if(newLook && vColor.g>vColor.r && vColor.r>vColor.b) {
            outgoingLight=.63*outgoingLight+.10*outgoingLight.g;
          }` : ''}
        }
        #include <opaque_fragment>
        if(spray) gl_FragColor.a=.24;
      `);
    };
  }
  return ink;
}

const tints={summerWood:['#235640','#b6dc61'],summer:['#164533','#88bc44'],red:['#9b120c','#ff5128'],gold:['#cd4b11','#ffcf41'],
  den:['#7a180b','#f66b18'],ginkgo:['#bc6c11','#ffde4d'],cherry:['#e17787','#ffe4d0'],great:['#d34269','#ffd3bd'],
  wall:['#ba3857','#ffa7a9'],trail:['#e68297','#ffeada'],weeping:['#d06f84','#ffdbc9'],pine:['#173e37','#edf5ff'],giantPine:['#15342e','#ebf3ff']};
function leafInk(t:BigTree,g:T.BufferGeometry) {
  const [low,high]=tints[t.kind as keyof typeof tints];
  const frame=t.kind==='summerWood'&&Math.abs(t.x-plan.terrace.floor.x1)<2&&Math.abs(t.z-plan.terrace.floor.z1)<4;
  const a=new T.Color(frame?'#598841':low),b=new T.Color(frame?'#cfed72':high),c=new T.Color();
  const {position:p,sprayLight:light,normal}=g.attributes;
  const colors=new T.Float32BufferAttribute(new Float32Array(3*p.count),3);
  const top=gardenHeight(t);
  for(let j=0;j<p.count;j++) {
    // Conifers shelter their lower branches. Keep the exposed leader
    // snowy too, even if the particular card at the tip faces downward.
    const snow=T.MathUtils.smoothstep(p.getY(j)/top,.69,.93);
    const value=light?light.getX(j):Math.max(snow,.83*T.MathUtils.smoothstep(normal.getY(j)+.21*Math.cos(p.getY(j)*2),.1,.49));
    c.copy(a).lerp(b,T.MathUtils.clamp(value,0,1));
    colors.setXYZ(j,c.r,c.g,c.b);
  }
  g.deleteAttribute('sprayLight');g.setAttribute('color',colors);
  if(t.kind==='pine') return 'Pine_1';
  if(t.kind==='giantPine') return 'GiantPine_1';
  return t.season==='spring'?'CherryBlossom_1':'Maple_1';
}

/** What follows him once the garden is planted. */
export type GardenStep=(eye:T.Vector3)=>void;

// These two live as long as the garden. They are made out here because a function keeps everything alive that the
// functions beside it use: made in the planting, they held all its crowns from before the merge (56 MB).
const releaseWith=(ink:T.Material,map:T.Texture)=>ink.addEventListener('dispose',()=>map.dispose());
// Only the distant valley uses the skyline batch. Measure from the
// perimeter, not the bole: even opposite corners are 180 m apart.
function skyline(stands:readonly T.Mesh[],{x0,z0,x1,z1}:typeof plan.bounds):GardenStep {
  let outside=false;
  return ({x,z})=>{
    const distant=Math.max(x0-x,x-x1,z0-z,z-z1)>110;
    if(distant===outside) return;
    outside=distant;
    for(const mesh of stands) mesh.visible=(mesh.name==='Garden far')===outside;
  };
}
/** `yield` after each tree and each stand: it is planted behind the loading screen, which must go on answering. */
export function* gardenWoods(level:Level,fade:FoliageFade,root:T.Object3D,kit?:GardenForest,cover?:BodyCover,shake?:GardenShake):Generator<void,GardenStep|undefined,void> {
  const crowns=new Map<T.BufferGeometry,{x:number;y:number;z:number}>();
  const columns=level.solids.filter(s=>s.tag?.startsWith('garden-tree-'));
  // Never exchange a tree for a differently painted fan within the court.
  // Instead let the view and shadow frusta independently cull static stands.
  const groups=new Map<string,Map<string,T.BufferGeometry[]>>();
  const counts=new Map<string,number>();
  const at=(x:number,y:number,z:number)=>{
    const cell=`${Math.floor(x/24)},${Math.floor(z/24)}`;
    return (name:string,g:T.BufferGeometry,bole:number=plan.trunk)=>{
      if(name==='wood'||name==='mid') {
        // Store signed height before translation: the ground varies and
        // the great cherries carry their crowns above the high walk.
        const p=g.attributes.position,height=new Float32Array(p.count);
        for(let i=0;i<p.count;i++) height[i]=p.getY(i)-bole;
        g.setAttribute('forkHeight',new T.BufferAttribute(height,1));
      }
      if(!groups.has(name)) groups.set(name,new Map());
      const stands=groups.get(name)!,key=name==='far'||!kit?'all':cell;
      if(!stands.has(key)) stands.set(key,[]);
      if(shake && name!=='far') crowns.set(g,{x,y,z});
      stands.get(key)!.push(g.translate(x,y,z));
    };
  };
  for(const tree of bigTrees()) {
    const {x,z,kind,width}=tree;
    const column=columns.find(({tag,box:{min:a,max:b}})=>tag==='garden-tree-'+tree.season&&
      Math.abs((a.x+b.x)*.5-x)<.01&&Math.abs((a.z+b.z)*.5-z)<.01);
    if(!column) continue;
    // These trees have no decor twins in Grove. Vote once, not per LOD.
    if(cover) {
      const stem=new Stem(column);
      if(kind==='great'&&kit) stem.transform.elements[5]+=extraBole;
      cover.stems.add(stem,x,z);
    }
    const add=at(x,column.box.max.y-plan.trunk,z);
    const variant=(counts.get(kind)??0)%3;
    counts.set(kind,variant+1);
    if(kit) {
      const {wood,leaf,sprays}=nearCrown(tree,kit,variant);
      if(cover) for(const p of sprays) {
        p.x+=x; p.y+=column.box.max.y-plan.trunk; p.z+=z;
        cover.boughs.add(p,p.x,p.z);
      }
      add('wood',wood,plan.trunk+(kind==='great'?extraBole:0));
      if(leaf) add(leafInk(tree,leaf),leaf);
    }
    for(const tier of ['mid','far'] as const) {
      if(kit&&tier==='mid') continue;
      const g=gardenTreeLod(kind,variant,tier,width,bigTrunkRadius(tree));
      g.computeBoundingBox();
      g.rotateY(gardenYaw(tree)).scale(1,gardenHeight(tree)/g.boundingBox!.max.y,1);
      clearSkirt(tree,g);
      add(tier,g);
    }
    yield;
  }
  // Only the spring gate's wood is special. Its blossoms share the stand,
  // material, lighting and player lens of the neighbouring cherries.
  for(const {tag,box:{min,max}} of level.solids) {
    if(tag!=='spring-door-tree') continue;
    const x=(min.x+max.x)/2,z=(min.z+max.z)/2,side=Math.sign(z-GARDEN_PLAN.berserkerGate.z);
    const tree:BigTree={x,z,season:'spring',kind:'cherry',width:7.2,scale:1,seed:side+33,yaw:0};
    const leaf=bindingSprays(side),name=leafInk(tree,leaf);
    const add=at(x,max.y-GARDEN_PLAN.doors.trunks.high,z);
    if(kit) add(name,leaf);
    else {
      const uv=leaf.attributes.uv;
      for(let i=0;i<uv.count;i++) uv.setX(i,.2+.8*uv.getX(i));
      add('mid',leaf);
    }
  }
  if(!groups.size) return;
  const fan=fanBrush(true),stands:T.Mesh[]=[];
  let owned=false;
  for(const [name,cells] of groups) {
    const leaf=kit?.variants.get(name)?.find(p=>p.material.alphaTest);
    const map=(leaf?.material as T.MeshLambertMaterial|undefined)?.map??fan;
    const ink=treeInk(name,fade,map);
    // The first to use the fan releases it: the planting may stop before the last does.
    if(map===fan && !owned) { owned=true; releaseWith(ink,fan); }
    for(const parts of cells.values()) {
      const g=parts.length===1?parts[0]:mergeGeometries(parts)!;
      let start=0,shaken=false;
      if(shake) for(const part of parts) {
        const base=crowns.get(part),end=start+part.attributes.position.count;
        if(base) { shake.add(base,start,end,g,1,name==='wood'); shaken=true; }
        start=end;
      }
      g.computeBoundingSphere();
      // (a shaken crown moves by its positions alone: those stay floats)
      const {normal,uv,color}=g.attributes;
      g.setAttribute('normal',packed(normal.array,3,Int8Array));
      if(!uv.normalized) g.setAttribute('uv',packed(uv.array,2,Uint16Array)); // (the winter pines' come small already)
      g.setAttribute('color',packed(color.array,3,Uint16Array));
      if(shaken) {
        // GardenShake moves the crown, and looks up how freely each point swings.
        (g.attributes.position as T.BufferAttribute).setUsage(T.DynamicDrawUsage);
        stillRead(g.attributes.uv,...(g.attributes.forkHeight?[g.attributes.forkHeight]:[]));
      }
      const mesh=new T.Mesh(g,ink);
      mesh.name='Garden '+name;
      mesh.receiveShadow=true;
      mesh.visible=mesh.castShadow=name!=='far';
      stands.push(mesh);
      root.add(mesh);
      yield;
    }
  }
  return skyline(stands,plan.bounds);
}
