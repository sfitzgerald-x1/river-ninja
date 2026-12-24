import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Level } from '../../core/contract';
import { bigTrees, bigTrunkRadius, type BigTree } from '../../world/journey/palace/gardenLayouts';
import { GARDEN_BIG as plan } from '../../world/journey/palace/gardenBig';
import { createInkMaterial } from '../ink/material';
import { fanBrush } from './foliage';
import { treeSight, type FoliageFade } from './foliageFade';
import { nearCrown, clearSkirt, gardenHeight, gardenYaw, type GardenForest } from './gardenCrowns';
import { gardenTreeLod, gardenTreeTier } from './gardenTreeLod';

type Tier=ReturnType<typeof gardenTreeTier>;
interface Tree extends BigTree { foot:T.Vector3; tier?:Tier }
interface Part { tree:Tree; tier:Tier; geometry:T.BufferGeometry }

// Only repack when a tree crosses a distance band. The lens opening is
// per fragment, never a change to this tree's index range or shadow.
function batch(name:string,parts:Part[],root:T.Object3D,fade:FoliageFade,map?:T.Texture|null) {
  const ink=createInkMaterial({color:0xffffff,vertexColors:true,side:T.DoubleSide,scale:1.7,strength:.85});
  ink.defines={...ink.defines,GARDEN_TREE:1,WELDED:1};
  const paint=ink.onBeforeCompile;
  ink.onBeforeCompile=(shader,renderer)=>{
    paint.call(ink,shader,renderer);
    shader.uniforms.groveChest=fade.chest;
    shader.uniforms.groveFringe=fade.fringe;
    // inkPos is already world space: each instance was turned and
    // translated before the merge. Use the forest's own lens and depth test.
    shader.fragmentShader=treeSight+'\n'+shader.fragmentShader.replace('#include <alphatest_fragment>',`$&
      if(groveChest.w>0. && treeCoverage(inkPos-cameraPosition)<groveThreshold()) discard;
    `).replace('#include <colorspace_fragment>', 'gl_FragColor.a*=sightNib;\n#include <colorspace_fragment>');
  };
  if(map) {ink.map=map;ink.alphaTest=map instanceof T.DataTexture ? .17 : .33;}
  if(name!=='wood') {
    // Near batches have a separate bole draw. Only the two cheaper bands
    // need to reserve the opaque strip at the left of the fan atlas.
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
        }
        #include <opaque_fragment>
        if(spray) gl_FragColor.a=.24;
      `);
    };
  }
  if(name==='far') ink.addEventListener('dispose',()=>map?.dispose());
  let indices=0;
  const slices=parts.map(({tree,tier,geometry:g})=>{
    g.translate(tree.x,tree.foot.y,tree.z);
    const start=indices;
    indices+=g.index!.count;
    return {tree,tier,start,end:indices};
  });
  const geometry=mergeGeometries(parts.map(p=>p.geometry))!;
  geometry.computeBoundingSphere();
  const mesh=new T.Mesh(geometry,ink);
  mesh.name='Garden '+name;
  mesh.receiveShadow=true;
  mesh.castShadow=name!=='far';
  root.add(mesh);
  const buffer=geometry.index!.setUsage(T.DynamicDrawUsage),source=buffer.array.slice();
  geometry.setDrawRange(0,0);
  return ()=>{
    let n=0;
    for(const {tree,tier,start,end} of slices) if(tree.tier===tier) {
      buffer.array.set(source.subarray(start,end),n);
      n+=end-start;
    }
    geometry.setDrawRange(0,n);
    mesh.visible=n>0;
    if(n) {
      buffer.clearUpdateRanges();buffer.addUpdateRange(0,n);buffer.needsUpdate=true;
    }
  };
}

const tints={summerWood:['#235640','#b6dc61'],summer:['#164533','#88bc44'],red:['#9b120c','#ff5128'],gold:['#cd4b11','#ffcf41'],
  den:['#7a180b','#f66b18'],ginkgo:['#bc6c11','#ffde4d'],cherry:['#e17787','#ffe4d0'],great:['#d34269','#ffd3bd'],
  wall:['#ba3857','#ffa7a9'],trail:['#e68297','#ffeada'],weeping:['#d06f84','#ffdbc9'],pine:['#173e37','#edf5ff'],giantPine:['#15342e','#ebf3ff']};
function leafInk(t:Tree,g:T.BufferGeometry) {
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

export function gardenWoods(level:Level,fade:FoliageFade,root:T.Object3D,kit?:GardenForest) {
  const columns=level.solids.filter(s=>s.tag?.startsWith('garden-tree-'));
  const trees:Tree[]=[];
  for(const t of bigTrees()) {
    const column=columns.find(({tag,box:{min:a,max:b}})=>tag==='garden-tree-'+t.season&&
      Math.abs((a.x+b.x)*.5-t.x)<.01&&Math.abs((a.z+b.z)*.5-t.z)<.01);
    if(column) trees.push({...t,foot:new T.Vector3(t.x,column.box.max.y-plan.trunk,t.z)});
  }
  if(!trees.length) return;
  const groups=new Map<string,Part[]>();
  function add(name:string,tree:Tree,tier:Tier,geometry:T.BufferGeometry) {
    if(!groups.has(name)) groups.set(name,[]);
    groups.get(name)!.push({tree,tier,geometry});
  }
  const counts=new Map<string,number>();
  for(const tree of trees) {
    const {kind,width}=tree,yaw=gardenYaw(tree),variant=(counts.get(kind)??0)%3;
    counts.set(kind,variant+1);
    if(kit) {
      const {wood,leaf}=nearCrown(tree,kit,variant);
      add('wood',tree,'near',wood);
      if(leaf) add(leafInk(tree,leaf),tree,'near',leaf);
    }
    for(const tier of ['mid','far'] as const) {
      const g=gardenTreeLod(kind,variant,tier,width,bigTrunkRadius(tree));
      g.computeBoundingBox();
      g.rotateY(yaw).scale(1,gardenHeight(tree)/g.boundingBox!.max.y,1);
      clearSkirt(tree,g);
      add(tier,tree,tier,g);
    }
  }
  const fan=fanBrush(true);
  const refresh=Array.from(groups,([name,parts])=>{
    const leaf=kit?.variants.get(name)?.find(p=>p.material.alphaTest);
    return batch(name,parts,root,fade,(leaf?.material as T.MeshLambertMaterial|undefined)?.map??fan);
  });
  groups.clear();
  return (eye:T.Vector3)=>{
    let dirty=false;
    for(const tree of trees) {
      const distance=tree.foot.distanceTo(eye);
      const tier=gardenTreeTier(distance);
      const next=!kit&&tier==='near'?'mid':tier;
      if(tree.tier===next) continue;
      if(tree.tier && [gardenTreeTier(distance-1),gardenTreeTier(distance+1)].includes(tree.tier)) continue;
      tree.tier=next;dirty=true;
    }
    if(dirty) for(const draw of refresh) draw();
  };
}
