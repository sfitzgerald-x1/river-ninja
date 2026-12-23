import * as T from 'three';
import type { Level, Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { POND_CROSSING } from '../../world/journey/pondCrossing';

/** Only dress the old shore and stepping stones when the new way is present.
 * Found by the slabs' tag in the level itself: the public page reads the level
 * from a file, and what a build keeps beside it isn't in there. */
export function pondBridge(level: Level) {
  const slab = (s: Solid) => s.tag === POND_CROSSING.tag && s.leg === 2;
  if (!level.solids.some(slab)) return;
  return (s: Solid) => slab(s) || (s.group === POND_CROSSING.group &&
    (s.tag === 'stepping-stone' || s.tag === 'temple-step'));
}

const flags = ['#aaa99f','#b6b4a8','#bcb9aa','#afafa6','#a9aba6','#bbb6ab'];
const edge = ['#989b94','#a9aba1','#a4a59d','#9a9d96'];
const rock = ['#797f7b','#818584','#787a75','#898982','#888983'];

/** Cut granite, in the same static ink batch as the shore. Rings run
 * clockwise seen from below; the last ring is the actual walking plane. */
export function pondStone(s: Solid) {
  const {min:a,max:b}=s.box, w=b.x-a.x, d=b.z-a.z;
  const x=(a.x+b.x)/2, z=(a.z+b.z)/2, top=b.y;
  const rng=new Rng(Math.round(z*1000)+51981), tint=new T.Color();
  const xyz:number[]=[], rgb:number[]=[], indices:number[]=[];
  function vertex(u:number,y:number,v:number) {
    xyz.push(u,y,v); rgb.push(tint.r,tint.g,tint.b);
  }
  function sides(base:number,n:number) {
    for(let i=0;i<n;i++) {
      const j=base+i, k=base+(i+1)%n;
      indices.push(j,k,j+n,k,k+n,j+n);
    }
  }
  function cap(base:number,n:number) {
    for(let i=1;i<n-1;i++) indices.push(base,base+i,base+i+1);
  }
  // Clip all four corners independently, then turn the worn lip down
  // into a continuous bed. Even at the joints there's stone underfoot.
  function block(u:number,v:number,width:number,depth:number,lo:number,hi:number,
                 color:string,cut:number,bevel:number) {
    const start=xyz.length/3;
    const chips=[0,1,2,3].map(()=>cut*rng.range(.58,1.25));
    for(const inset of [0,bevel]) {
      tint.set(color);
      if(!inset) tint.multiplyScalar(.72);
      for(let i=0;i<4;i++) {
        const sx=i<2?-1:1, sz=i===0||i===3?-1:1;
        const X=u+sx*(width/2-inset), Z=v+sz*(depth/2-inset);
        const y=inset?hi:lo, c=chips[i];
        vertex(X-(i%2?0:sx*c),y,Z-(i%2?sz*c:0));
        vertex(X-(i%2?sx*c:0),y,Z-(i%2?0:sz*c));
      }
    }
    sides(start,8); cap(start+8,8);
  }
  if(s.tag==='stepping-stone') {
    // Keep the round stone core visible. A splayed foot beneath the water,
    // a moss tide mark and two spreading shoulders take the load above it.
    const n=14, r=Math.min(w,d)/2, water=top-.35;
    const chips=Array.from({length:n},()=>rng.range(.96,1));
    function ring(y:number,rx:number,rz:number,c:string,rough=0) {
      const start=xyz.length/3;
      tint.set(c);
      for(let i=0;i<n;i++) {
        const t=2*Math.PI*i/n;
        vertex(x+rx*Math.cos(t)*chips[i],y+rough*rng.next(),z-rz*Math.sin(t)*chips[i]);
      }
      if(start) sides(start-n,n);
    }
    ring(a.y,1.22*r,1.2*r,'#414d4b');
    ring(water-.035,r,r,'#525e52');
    ring(water+.026,r,r,'#727d52',.071);
    ring(water+.15,r,r,'#696d68');
    ring(top-.072,1.04,r,'#777977');
    ring(top,1.08,r,'#92958a');
    cap(xyz.length/3-n,n);
  } else {
    const landing=s.tag==='temple-step', border=landing?0:.18, bed=top-.008;
    // Closed, dark joint bed and soffit. The two abutments and the landing
    // extend down to the river bed, unlike the thin middle spans.
    const base=new T.BoxGeometry(w-.012,bed-a.y,d).translate(x,(a.y+bed)/2,z);
    tint.set('#565952');
    const p=base.attributes.position;
    for(let i=0;i<p.count;i++) vertex(p.getX(i),p.getY(i),p.getZ(i));
    for(const i of base.index!.array) indices.push(i);
    base.dispose();
    const courses=Math.ceil((bed-a.y)/.36);
    for(let i=0;i<courses;i++) {
      const h=(bed-a.y)/courses, y=bed-i*h, count=Math.round(d/.87)+i%2;
      // Across the exposed face of the landing, return the same bond
      // around both corners rather than ending the path at a blank box.
      if(landing) {
        const n=6+i%2, width=(w-.25)/n;
        for(let j=0;j<n;j++) block(a.x+.125+(j+.5)*width,a.z+.062,width-.012,.124,
          y-h+.006,y-.004,rng.pick(rock),.014,.003);
      }
      for(const side of [-1,1]) for(let j=0;j<count;j++) {
        const v=a.z+(j+.5)*d/count;
        block(x+side*(w/2-.062),v,.124,d/count-.015,y-h+.006,y-.004,
          y<20.18?'#666f5a':rng.pick(rock),.013,.003);
      }
    }
    const rows=Math.max(1,Math.round(d/.41)), pitch=d/rows, span=w-2*border;
    for(let i=0;i<rows;i++) {
      const v=a.z+pitch*(i+.5), count=Math.round(span/.59)+i%2;
      let left=x-span/2;
      for(let j=0;j<count;j++) {
        const right=x+span*((j+1)/count-.5)+(j===count-1?0:rng.range(-.072,.072));
        const moss=(j===0||j===count-1) && rng.chance(.17);
        block((left+right)/2,v,right-left-.006,pitch-.007,bed,top,
          moss?'#919782':rng.pick(flags),rng.range(.022,.047),.008);
        left=right;
      }
    }
    if(!landing) {
      const n=Math.max(1,Math.round(d/.82));
      for(const side of [-1,1]) for(let j=0;j<n;j++) {
        const v=a.z+(j+.5)*d/n;
        // Small edging stones only. No raised line across either threshold.
        block(x+side*(w-border)/2,v,border,d/n-.009,bed,top+.043,rng.pick(edge),.018,.014);
      }
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(rgb,3));
  g.setIndex(indices);
  return g;
}
