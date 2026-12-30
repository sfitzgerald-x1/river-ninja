import * as T from 'three';
import type { Level } from '../../core/contract';
import type { Planted } from './sealedRoom';
import { AUTUMN_WIDER as autumn, AUTUMN_WIDER_ON } from '../../world/journey/palace/autumnWider';
import { ARROW_WALK } from '../../world/journey/palace/courtData';

// THE VALLEY BEHIND THE TEMPLE GARDEN's SOUTH WALL. Seen from the garden it was half of every picture's triangles, and hidden by that wall
// nearly everywhere. A mesh that lies wholly south of the lane leaves the picture exactly while the wall hides its whole box from the lens:
// from the tower's top the valley is there again, wherever he can look over.

// The two runs meet at the tunnel but sit on different planes. Never
// project the western pagoda (or a tree) as though it were the wall.
const south={...ARROW_WALK.gardenWall,x1:113.5,behind:820};
const runs=AUTUMN_WIDER_ON.on ? [
  {x0:autumn.west.x0,x1:autumn.x1,z0:autumn.ground.footZ,z1:autumn.z0,behind:autumn.gate.z0},
  {...south,x0:autumn.x1},
] : [south];
type Run=typeof runs[number];
/** m under the wall's solid top: its drawn coping is a little uneven */
const UNDER=.5;

/** The south wall's top, metre by metre from `x0` on. Where a gate opens in it the wall above the opening counts, for behind each
 * opening a closed room or the lane's other wall stands (gardenView.test.ts asks the built level). */
function profile({solids}:Pick<Level,'solids'>,run:Run) {
  const n=Math.ceil(run.x1-run.x0), tops=new Float32Array(n).fill(-Infinity);
  const wall=solids.filter(({shape,box:{min,max}})=>shape!=='cylinder' && min.z<run.z1-.01 && max.z>run.z0+.01 && max.x>run.x0 && min.x<run.x1)
    .sort((a,b)=>a.box.min.y-b.box.min.y);
  for(let i=0;i<n;i++) {
    // Both edges of the metre: no gap between two pieces is taken for wall.
    const rise=(x:number)=>{
      let top=-Infinity;
      for(const {box:{min,max}} of wall) if(min.x<=x && max.x>=x && (top===-Infinity || min.y<=top+.02)) top=Math.max(top,max.y);
        else if(min.x<=x && max.x>=x && min.y<top+5) top=Math.max(top,max.y);
      return top;
    };
    const a=run.x0+i,b=Math.min(a+1,run.x1);
    tops[i]=Math.min(rise(a+.01),rise((a+b)/2),rise(b-.01));
  }
  return {...run,tops};
}

export function wallTops(level:Pick<Level,'solids'>) {
  return runs.map(run=>profile(level,run));
}

/** Does the wall hide this whole box from an eye in the garden? Every line to it crosses the wall's inner face within the lines to its
 * eight corners. */
function behindWall(run:ReturnType<typeof profile>,eye:{x:number;y:number;z:number},{min,max}:T.Box3):boolean {
  if(eye.z<run.z1+4.5 || max.z>run.behind) return false;
  let x0=Infinity,x1=-Infinity,high=-Infinity;
  for(const z of [min.z,max.z]) {
    const t=(eye.z-run.z1)/(eye.z-z);
    for(const x of [min.x,max.x]) { const at=eye.x+(x-eye.x)*t; if(at<x0) x0=at; if(at>x1) x1=at; }
    const y=eye.y+(max.y-eye.y)*t; if(y>high) high=y;
  }
  if(x0<run.x0 || x1>=run.x1) return false;
  const from=Math.floor(x0-run.x0), to=Math.floor(x1-run.x0);
  for(let i=from;i<=to;i++) if(high>run.tops[i]-UNDER) return false;
  return true;
}

export function hides(walls:ReturnType<typeof wallTops>,eye:{x:number;y:number;z:number},box:T.Box3):boolean {
  // A box crossing the step stays visible unless a single wall covers it.
  for(const run of walls) if(behindWall(run,eye,box)) return true;
  return false;
}

/** Whoever refills its batches while the camera moves is asked for its planting lists: the instances are only what the last camera needed. */
function plantings({grove,stems,village}:Planted) {
  const boxes=new Map<T.Object3D,T.Box3>(), ball=new T.Sphere(), one=new T.Box3();
  const add=(mesh:T.Object3D,s:T.Sphere)=>{
    let box=boxes.get(mesh); if(!box) boxes.set(mesh,box=new T.Box3());
    // A metre for bending canes, brushed cover and the turning wheel.
    box.union(s.getBoundingBox(one).expandByScalar(1));
  };
  if(grove) {
    for(const range of [grove['bambooStands'],grove['undergrowth'],grove['activeStands']]) for(const stand of range.groups)
      for(const mesh of [stand['near'],stand['far']]) for(const m of stand['transforms']) add(mesh,ball.copy(mesh.geometry.boundingSphere!).applyMatrix4(m));
    for(const {rows,near:full,mid,far} of grove['forest']?.['batches']??[]) for(const tier of [full,mid,far])
      tier?.meshes.forEach((mesh,i)=>{ for(const {matrix} of rows) add(mesh,ball.copy(full.meshes[i].geometry.boundingSphere!).applyMatrix4(matrix)); });
    // Joined wood refills independently of the petal batches. Test both
    // tiers against the entire planting, not just the last camera's slots.
    // Stem.bounds encloses the root, the elbow and every attached spray.
    for(const stand of grove['forest']?.['forks']??[]) for(const {tree} of stand['data'])
      for(const mesh of stand.meshes) add(mesh,tree.stem.bounds);
    for(const mesh of [...grove['horizonMeshes'],...stems?.meshes??[]]) for(const stem of grove.stems) add(mesh,stem.bounds);
  }
  if(village) for(const column of village['range']['columns'].values()) for(const cell of column.values()) for(const {key,bound} of cell) {
    const mesh=village['batches'].get(key);
    if(mesh) add(mesh,bound);
  }
  return boxes;
}

/** The box of a mesh that never moves; nothing where that can't be known. */
function still(mesh:T.Mesh):T.Box3|undefined {
  const g:T.BufferGeometry=mesh.geometry, box=new T.Box3();
  if(!mesh.frustumCulled) return;
  if(g instanceof T.InstancedBufferGeometry) {
    if(g.boundingBox) box.copy(g.boundingBox);
    else if(g.boundingSphere) g.boundingSphere.getBoundingBox(box);
  } else {
    if(!g.boundingBox) g.computeBoundingBox();
    box.copy(g.boundingBox!);
  }
  if(box.isEmpty()) return;
  if(!(mesh instanceof T.InstancedMesh)) return box.applyMatrix4(mesh.matrixWorld);
  if(mesh.instanceMatrix.usage!==T.StaticDrawUsage) return;
  const all=new T.Box3(), one=new T.Box3(), m=new T.Matrix4();
  for(let i=0;i<mesh.count;i++) { mesh.getMatrixAt(i,m); all.union(one.copy(box).applyMatrix4(m.premultiply(mesh.matrixWorld))); }
  return all.isEmpty()?undefined:all;
}

/** Only layer 0 changes hands, as in the closed halls (sealedRoom.ts). */
export class GardenView {
  private readonly tops:ReturnType<typeof wallTops>;
  private far:{mesh:T.Mesh;box:T.Box3;out:boolean}[]=[];
  constructor(level:Pick<Level,'solids'>) { this.tops=wallTops(level); }

  /** Once, when everything has loaded. Whatever comes later stays drawn. */
  list(root:T.Object3D,planted:Planted={}) {
    this.show();
    root.updateWorldMatrix(true,true);
    const boxes=plantings(planted), grown=new Set<T.Object3D>(boxes.keys());
    this.far=[];
    root.traverse(o=>{
      if(!(o instanceof T.Mesh) || !o.layers.isEnabled(0) || o===planted.sky) return;
      const box=grown.has(o)?boxes.get(o):still(o);
      if(box && box.max.z<=south.behind) this.far.push({mesh:o,box,out:false});
    });
  }

  /** `inHall`: a closed hall has the picture, and gives every layer back when he leaves it. */
  update(camera:T.Camera,inHall=false) {
    if(inHall) { for(const f of this.far) f.out=false; return; }
    const all=!!camera.userData.overview;
    for(const f of this.far) {
      const out=!all && hides(this.tops,camera.position,f.box);
      if(out===f.out) continue;
      f.out=out;
      if(out) f.mesh.layers.disable(0); else f.mesh.layers.enable(0);
    }
  }

  private show() { for(const f of this.far) if(f.out) { f.mesh.layers.enable(0); f.out=false; } }
  dispose() { this.show(); this.far=[]; }
}
