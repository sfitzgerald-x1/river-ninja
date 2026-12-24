import * as T from 'three';
import type { Solid } from '../../../core/contract';
import type { Heightfield } from '../../../core/terrain';
import { CEMETERY_DATA } from '../../../world/journey/cemetery.data';
import { Brush } from './brush';
import { paving,verge } from './paths';
import { sacredTree } from './sacredTree';
import { coping,grave,guardian,lantern } from './stones';

/** Journey doesn't retain placement keys at runtime. Find the three
 * unpaired columns by their authored centres (rounded to millimetres),
 * never by id or by treating the neighbouring live maples as dead wood. */
export function cemeterySolids(solids:readonly Solid[]) {
  if(!solids.some(s=>s.tag==='haka')) return;
  return new Set(solids.filter(({tag,box:{min,max}})=>
    tag==='haka'||tag==='cemetery-lantern'||tag==='jizo'||tag==='cemetery-wall'||
    (tag==='trunk'&&CEMETERY_DATA.trunks.some(([x,z])=>
      Math.abs(x-(min.x+max.x)*.5)<.001 && Math.abs(z-(min.z+max.z)*.5)<.001))));
}

export function cemeteryPiece(p:Brush,{box,tag}:Solid,graveIndex:number) {
  const x=(box.min.x+box.max.x)*.5,z=(box.min.z+box.max.z)*.5;
  switch(tag) {
    case 'haka': return grave(p,box,graveIndex);
    case 'cemetery-lantern': return lantern(p,x,z,box);
    case 'jizo': return guardian(p,x,z,box);
    case 'cemetery-wall': return coping(p,box);
    case 'trunk': return sacredTree(p,box,x,z);
  }
}

export function cemetery(pieces:Set<Solid>,field:Heightfield,tomb?:Set<Solid>) {
  const stone=new Brush(field),detail=new Brush(field),lights:number[]=[];
  let graveIndex=0;
  for(const s of pieces) {
    const {min,max}=s.box,x=(min.x+max.x)*.5,z=(min.z+max.z)*.5;
    cemeteryPiece(stone,s,graveIndex);
    if(s.tag==='haka') {
      // Keep the small blue votive flames on the cups, distinct from
      // the free-moving spirits of the Ronin encounter.
      if(graveIndex%6===0) lights.push(x,field.height(x,z)+.55,z-.31);
      graveIndex++;
    }
    if(s.tag==='cemetery-lantern') lights.push(x,max.y-.525,z);
    if(s.tag!=='cemetery-wall') verge(detail,x,z,s.tag==='trunk'?max.x-min.x:s.tag==='haka'?.79:.57);
  }
  paving(detail);
  const fixed=lights.length;
  if(tomb) for(const {box:{min,max},tag} of tomb) if(tag==='mausoleum-lantern')
    lights.push((min.x+max.x)/2,max.y-.525,(min.z+max.z)/2);
  return {markers:stone.finish(),floor:detail.finish(),lamps:halos(lights,fixed)};
}

// All lamps share one depth-tested, single-pass halo. An additive wash
// over the glowing paper, never a point light, shadow or airborne actor.
function halos(lights:number[],fixed:number) {
  const g=new T.BufferGeometry(),xyz:number[]=[],uv:number[]=[],index:number[]=[];
  for(let i=0;i<lights.length;i+=3) {
    const j=xyz.length/3;
    for(const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
      xyz.push(lights[i],lights[i+1],lights[i+2]);uv.push(u,v,i<fixed?0:1);
    }
    index.push(j,j+1,j+2,j,j+2,j+3);
  }
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('corner',new T.Float32BufferAttribute(uv,3));
  g.setIndex(index);
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`attribute vec3 corner; varying vec2 xy; varying float fade;
      void main(){
        vec4 eye=modelViewMatrix*vec4(position,1.);
        float d=length(eye.xyz);
        xy=corner.xy; fade=1.-smoothstep(36.,55.,d);
        // The camera passes through the cove lanterns. Lose their wash
        // before entering chase range rather than leaving a floating glow.
        if(corner.z>.5) fade*=smoothstep(8.,11.,d);
        eye.xy+=xy*(1.09+.34*corner.z); eye.z+=.32+.12*corner.z;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`varying vec2 xy; varying float fade;
      void main(){
        float a=max(0.,1.-length(xy));
        gl_FragColor=vec4(.095,.62,1.,.89*a*a*a*fade);
      }`,
  });
  return new T.Mesh(g,material);
}
