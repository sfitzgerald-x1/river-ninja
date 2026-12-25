import * as T from 'three';
import type { Heightfield } from '../../core/terrain';
import { rakedGravel, type RakedGravel } from '../../world/journey/palace/gardenLayouts';
import type { P2 } from '../../world/journey/palace/gardenPlan';

// One outline for the curb, the bed and its footprints. Resolve the layout
// lazily: the rest of the valley has neither these stones nor this texture.
export function gravelBed({outline,rocks}:RakedGravel) {
  const x=outline.map(v=>v[0]),z=outline.map(v=>v[1]);
  const left=Math.min(...x),right=Math.max(...x),near=Math.min(...z),far=Math.max(...z);
  const sides=outline.slice(1).map(([u,v],i)=>{
    const a=x[i],b=z[i],dx=u-a,dz=v-b;
    return {a,b,dx,dz,scale:1/(dx*dx+dz*dz||1)};
  });
  // Ordinary queries include the margin; a whole foot must fit inside it.
  function contains(u:number,v:number,r=0,inset=false) {
    if(u<left-r || u>right+r || v<near-r || v>far+r) return false;
    let inside=false;
    for(const {a,b,dx,dz,scale} of sides) {
      if((b>v)!==(b+dz>v) && u<a+dx*(v-b)/dz) inside=!inside;
      if(r>0) {
        const t=Math.max(0,Math.min(1,((u-a)*dx+(v-b)*dz)*scale));
        if((u-a-t*dx)**2+(v-b-t*dz)**2<r*r) return !inset;
      }
    }
    return inside;
  }

  function wash() {
    const n=512, data=new Uint8Array(n*n*2), w=right-left+1,h=far-near+1;
    const bounds=new T.Vector4(left-.5,near-.5,w,h);
    // A compact smooth union of footprints makes one island per group,
    // not a bullseye around every rock. No phase tied to valley coordinates.
    const groups=new Map<number,{x:number;z:number;r:number}[]>();
    for(const s of rocks) {
      if(!groups.has(s.group)) groups.set(s.group,[]);
      groups.get(s.group)!.push({x:(s.x0+s.x1)*.5,z:(s.z0+s.z1)*.5,r:.26*(s.x1-s.x0+s.z1-s.z0)});
    }
    const islands=[...groups.values()];
    // Rasterise a narrow band of distances on either side of the kerb;
    // the scan pairs below give their sign even on a gently scalloped edge.
    const dist=new Float32Array(n*n).fill(.25),cuts:number[]=[];
    for(const {a,b,dx,dz,scale} of sides) {
      const x0=Math.max(0,Math.floor(n*(a+Math.min(0,dx)-.5-bounds.x)/w));
      const x1=Math.min(n,Math.ceil(n*(a+Math.max(0,dx)+.5-bounds.x)/w));
      const y0=Math.max(0,Math.floor(n*(b+Math.min(0,dz)-.5-bounds.y)/h));
      const y1=Math.min(n,Math.ceil(n*(b+Math.max(0,dz)+.5-bounds.y)/h));
      for(let j=y0;j<y1;j++) for(let i=x0;i<x1;i++) {
        const u=bounds.x+(i+.5)*w/n-a,v=bounds.y+(j+.5)*h/n-b;
        const t=Math.max(0,Math.min(1,(u*dx+v*dz)*scale));
        dist[j*n+i]=Math.min(dist[j*n+i],(u-t*dx)**2+(v-t*dz)**2);
      }
    }
    for(let j=0;j<n;j++) {
      const v=bounds.y+(j+.5)*h/n;
      cuts.length=0;
      for(const {a,b,dx,dz} of sides) if((b>v)!==(b+dz>v)) cuts.push(a+dx*(v-b)/dz);
      cuts.sort((a,b)=>a-b);
      let crossing=0;
      for(let i=0;i<n;i++) {
        const u=bounds.x+(i+.5)*w/n,k=j*n+i;
        while(crossing<cuts.length && cuts[crossing]<u) crossing++;
        const inset=Math.sqrt(dist[k])*(crossing%2?1:-1);
        data[2*k]=Math.round(255*(.5+.48*inset));
        if(inset<-.15) continue;
        let closest=10;
        for(const group of islands) {
          let d=20;
          for(const s of group) {
            const a=u-s.x,b=v-s.z,dd=a*a+b*b;
            if(dd>36) continue;
            const gap=Math.sqrt(dd)-s.r;
            const seam=Math.max(0,1-Math.abs(d-gap)/1.6);
            d=Math.min(d,gap)-.4*seam*seam;
          }
          closest=Math.min(closest,d);
        }
        const along=u-left,across=v-near;
        // The inner quarter of R, beyond the saturated edge band, carries
        // the ragged moss islands. Keep the teeth off the moss itself.
        if(closest<.96) {
          const fringe=.12*Math.sin(6*along+across)+.09*Math.sin(8*across-4*along)+.06*Math.sin(16*along+11*across);
          const moss=1-T.MathUtils.smoothstep(closest+fringe,.18,.48);
          data[2*k]+=Math.round(65*moss);
        }
        const straight=along+.145*across+.088*Math.sin(.72*across)+.03*Math.sin(1.52*across+along*.33);
        const rings=1-T.MathUtils.smoothstep(closest,1.87,2.18);
        const wave=furrow(straight,.236)*(1-rings)+furrow(closest,.246)*rings;
        data[2*k+1]=Math.round(255*(.5+.40*wave));
      }
    }
    const map=new T.DataTexture(data,n,n,T.RGFormat);
    map.name='Winter gravel · rake and inset';
    map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;
    map.generateMipmaps=true;map.needsUpdate=true;
    return {rakeBounds:{value:bounds},rakeBed:{value:map}};
  }
  return {contains,wash,outline};
}

// The comb cuts a narrow dark hollow and pushes a pale lip ahead of it.
function furrow(m:number,pitch:number) {
  const phase=2*Math.PI*m/pitch;
  return Math.sin(phase)*(.76+.42*Math.cos(phase));
}
let bed:ReturnType<typeof gravelBed>|undefined;
export const winterGravel=()=>bed??=gravelBed(rakedGravel());
export const gravelAt=(x:number,z:number,r=0)=>winterGravel().contains(x,z,r);

/** Low blue-grey coping, buried into the terrain and worn along its crest.
 * Mitre both ends at the shared point; only a hairline of earth between. */
export function gravelCurb(ground:Heightfield,outline:readonly P2[]=winterGravel().outline) {
  const positions:number[]=[],colors:number[]=[],indices:number[]=[],t=new T.Color();
  const count=outline.length-1;
  const normals=outline.map((_,i)=>{
    const [x,z]=outline[(i+count-1)%count],[u,v]=outline[(i+1)%count];
    const scale=.134/Math.hypot(u-x,v-z);
    return [(z-v)*scale,(u-x)*scale];
  });
  for(let k=0;k<count;k++) {
    const [x,z]=outline[k],[u,v]=outline[k+1],length=Math.hypot(u-x,v-z);
    const pieces=Math.max(1,Math.round(length/.62));
    for(let j=0;j<pieces;j++) {
      const first=positions.length/3;
      const tone=.8+.14*Math.sin(21*k+4*j),crown=.114+.015*Math.cos(37*k+6*j);
      const cut=crown-.034;
      const section=[[-1,-.12],[-1,cut],[-.76,crown],[.76,crown],[1,cut],[1,-.12]];
      for(const s of [j/pieces+.007/length,(j+1)/pieces-.007/length]) {
        const dx=T.MathUtils.lerp(normals[k][0],normals[k+1][0],s),dz=T.MathUtils.lerp(normals[k][1],normals[k+1][1],s);
        for(const [offset,rise] of section) {
          const a=x+(u-x)*s+dx*offset,b=z+(v-z)*s+dz*offset;
          positions.push(a,ground.height(a,b)+rise,b);
          t.set(rise===crown?'#93989a':'#494958').multiplyScalar(tone);colors.push(t.r,t.g,t.b);
        }
      }
      for(let i=first;i<first+5;i++) indices.push(i,i+1,i+6,i+1,i+7,i+6);
      for(let i=1;i<5;i++) indices.push(first,first+i+1,first+i,first+6,first+6+i,first+7+i);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setIndex(indices);g.computeVertexNormals();return g;
}
