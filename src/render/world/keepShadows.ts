import * as T from 'three';
import type { CharacterView, Solid } from '../../core/contract';

// Soft ink contacts, not lights. One transparent batch, with just its tail
// rewritten for feet. Don't reveal a hidden, vanishing or airborne fighter.
export function keepShadows(parts:Solid[],floor:number) {
  const ink:number[]=[], uv:number[]=[], index:number[]=[];
  function mark(x:number,z:number,w:number,d:number,strength:number) {
    const n=ink.length/3;
    for(const [u,v] of [[-1,-1],[-1,1],[1,1],[1,-1]]) {
      ink.push(x+u*w,floor+.023,z+v*d);
      uv.push(u,v,strength);
    }
    index.push(n,n+1,n+2,n,n+2,n+3);
  }
  for(const {box:{min:a,max:b},tag} of parts) {
    if(a.y>floor+.01 || b.y<=floor || !['maze-table','maze-crate','maze-pillar','maze-rack','maze-shelf','maze-tower'].includes(tag!))continue;
    mark((a.x+b.x)/2,(a.z+b.z)/2,(b.x-a.x)/2+.98,(b.z-a.z)/2+.87,.86);
  }
  const fixed=ink.length/12, limit=16;
  for(let i=0;i<limit;i++)mark(0,0,.73,.49,.83);
  const g=new T.BufferGeometry(), positions=new T.Float32BufferAttribute(ink,3).setUsage(T.DynamicDrawUsage);
  g.setAttribute('position',positions);
  g.setAttribute('wash',new T.Float32BufferAttribute(uv,3));
  g.setIndex(index);g.setDrawRange(0,fixed*6);
  const mesh=new T.Mesh(g,new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`attribute vec3 wash; varying vec3 v;
      void main(){v=wash; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 v;
      void main(){gl_FragColor=vec4(.002,.002,.008,v.z*pow(max(0.,1.-dot(v.xy,v.xy)),2.));}`,
  }));
  mesh.frustumCulled=false;
  const rooms=parts.filter(s=>s.tag==='maze-ceiling');
  function update(eye:T.Vector3, actors?:readonly CharacterView[]) {
    mesh.visible=rooms.some(({box:{min:a,max:b}})=>eye.x>a.x-9 && eye.x<b.x+9 && eye.z>a.z-9 && eye.z<b.z+9 && eye.y>floor-4 && eye.y<a.y+1);
    if(!mesh.visible)return;
    let used=0;
    for(const v of actors??[]) {
      const {x,y,z}=v.pos;
      if(!v.grounded || v.hidden || v.shadow || v.hp<=0 || (v.presence??1)<1 || Math.abs(y-floor)>.04 ||
         !rooms.some(({box:{min:a,max:b}})=>x>a.x && x<b.x && z>a.z && z<b.z))continue;
      const n=(fixed+used)*4;
      for(let i=n;i<n+4;i++)positions.setXYZ(i,x+ink[3*i],floor+.024,z+ink[3*i+2]);
      if(++used===limit)break;
    }
    g.setDrawRange(0,(fixed+used)*6);
    if(used) {
      positions.clearUpdateRanges();positions.addUpdateRange(fixed*12,used*12);positions.needsUpdate=true;
    }
  }
  return {mesh,update};
}
