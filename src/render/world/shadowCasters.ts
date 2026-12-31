import * as T from 'three';
import type { Vec3 } from '../../core/math';

/** A face counts as sunlit only when it is turned at least this far to the sun (the cosine, .6°). Whatever stands
 *  edge-on stays a caster: rounding on the graphics chip may turn it either way. */
const EDGE = .01;
/** The light has to shine along the very direction the index was made for. */
const PARALLEL = 1-1e-8;

export interface CasterOptions {
  /** indices at the tail to keep as they are: the blades of the finds, wiped there when taken */
  tail?:number;
  /** [first, end) vertices that move after the build: a swinging paper may turn round */
  moving?:readonly (readonly [number,number])[];
  /** cosine from which a face counts as lit */
  least?:number;
}

/**
 * The triangles of a fixed mesh that can draw into the sun's shadow map: all but the sunlit ones.
 *
 * Three casts a single-sided material with its BACK faces. Our sun is parallel and stands still, so a face turned to
 * it is thrown away by the chip on every picture, after its vertices were transformed. Leaving it out of the index
 * changes no texel of the map, unlike a coarser outline. A closed solid loses half of its triangles: each box face has
 * its opposite, each roof skin its reversed soffit.
 *
 * The painted index is not touched. Its order is relied upon: StaticCover and FindStones keep ranges of it.
 * Undefined if nothing can be left out.
 */
export function casterIndex(g:T.BufferGeometry,sun:Vec3,{tail=0,moving=[],least=EDGE}:CasterOptions={}):T.BufferAttribute|undefined {
  const index=g.index, p=g.attributes.position;
  if(!index) return;
  const from=index.array, out=from.slice(), body=from.length-tail;
  const s=new T.Vector3().copy(sun).normalize();
  const a=new T.Vector3(), b=new T.Vector3(), c=new T.Vector3();
  const moves=(v:number)=>moving.some(([first,end])=>v>=first && v<end);
  let n=0;
  for(let i=0;i<body;i+=3) {
    const u=from[i], v=from[i+1], w=from[i+2];
    a.fromBufferAttribute(p,u);
    b.fromBufferAttribute(p,v).sub(a);
    c.fromBufferAttribute(p,w).sub(a);
    b.cross(c);
    if(b.dot(s)>least*b.length() && !moves(u) && !moves(v) && !moves(w)) continue;
    out[n++]=u; out[n++]=v; out[n++]=w;
  }
  if(n===body) return;
  out.set(from.subarray(body),n);
  return new T.BufferAttribute(out.slice(0,n+tail),1);
}

/**
 * Lend the mesh its caster index for the sun's depth draw only: no second mesh, draw or copy of the vertices.
 * Three keeps one vertex array object per program, so painted and depth draws each keep their own index bound.
 * Any other light, or a material that casts with its front too, gets the full mesh.
 */
export function castWith(mesh:T.Mesh,casters:T.BufferAttribute|undefined,sun:Vec3) {
  if(!casters) return;
  const {x,y,z}=new T.Vector3().copy(sun).normalize();
  mesh.userData.casters=casters;
  let painted:T.BufferAttribute|null=null;
  mesh.onBeforeShadow=(_renderer,_scene,_camera,light,geometry,depth)=>{
    const e=light.matrixWorld.elements; // a camera looks down its own -Z: +Z points to the sun
    if(depth.side!==T.BackSide || !(light as T.OrthographicCamera).isOrthographicCamera ||
      e[8]*x+e[9]*y+e[10]*z<PARALLEL) return;
    painted=geometry.index;
    geometry.index=casters;
  };
  mesh.onAfterShadow=(_renderer,_scene,_camera,_light,geometry)=>{
    if(!painted) return;
    geometry.index=painted;
    painted=null;
  };
}
