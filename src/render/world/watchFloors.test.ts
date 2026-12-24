import { MeshBasicMaterial, type BufferGeometry } from 'three';
import { expect, it } from 'vitest';
import { WATCH_V2, watchV2Pieces } from '../../world/journey/watchV2';
import { watchTower } from './watchTower';

type Pt=[number,number];
// Separating axes of both triangles. A common edge (or a plank end
// touching the sill) is legal. Even a sliver of shared area isn't.
function separated(a:Pt[],b:Pt[]) {
  return a.some(([x,z],i)=>{
    const [u,v]=a[(i+1)%3],dx=u-x,dz=v-z;
    return b.every(([p,q])=>dx*(q-z)-dz*(p-x)>=-1e-6*Math.hypot(dx,dz));
  });
}

function floors(g:BufferGeometry,y:number) {
  const p=g.attributes.position,index=g.index!,out:{y:number;points:Pt[]}[]=[];
  for(let i=0;i<index.count;i+=3) {
    const a=index.getX(i),h=p.getY(a);
    if(Math.abs(h-y)>.031) continue;
    const b=index.getX(i+1),c=index.getX(i+2);
    if(h!==p.getY(b)||h!==p.getY(c)) continue;
    const points:Pt[]=[a,b,c].map(j=>[p.getX(j),p.getZ(j)]);
    const [[x,z],[u,v],[r,s]]=points;
    if((u-x)*(s-z)-(v-z)*(r-x)<-1e-7) out.push({y:h,points});
  }
  return out;
}

const solids=watchV2Pieces().map((p,i)=>({...p,id:WATCH_V2.firstId-i,group:WATCH_V2.group}));
const material=new MeshBasicMaterial();
const {near,far}=watchTower(solids)!.mesh(material);
const levels=new Set(solids.filter(s=>['watch-landing','watch-bay','watch-gallery'].includes(s.tag!)).map(s=>s.box.max.y));
for(const mesh of [near,far]) for(const y of levels) {
  it(`${mesh.name}: one floor within 3 cm at ${y} m, including the lookout and threshold`,()=>{
    const tops=floors(mesh.geometry,y);
    expect(tops.length).toBeGreaterThan(1);
    for(const [i,a] of tops.entries()) for(let j=0;j<i;j++) {
      const b=tops[j];
      if(Math.abs(a.y-b.y)>.03001||separated(a.points,b.points)||separated(b.points,a.points)) continue;
      throw Error(`overlapping floors ${JSON.stringify([a,b])}`);
    }
  });
}
