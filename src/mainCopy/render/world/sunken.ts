import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { Strokes } from './trees';
import { ruinStone } from './ruin';

type Point=[number,number,number];
const soot='#23232b', cypress='#4e3832', bronze='#b78c57', slate='#526178', frost='#cdd6d9';
const boards=['#a69e97','#c1bbad','#a69e97','#d4d0c7','#c1bbad'];

// The deck fills the collision rectangle. Bracket ends and a battered
// footing project only below it, clear of the stair approaches.
export function shrineStage(s:Solid,w:number,h:number,d:number) {
  const step=s.tag==='ronin-stair', cap=step?.13:Math.min(.54,h*.41),base=h-cap;
  const stone=ruinStone(s,w,base,d,0,true);
  const points:number[]=[],patina:number[]=[],indices:number[]=[],paint=new T.Color();
  const r=new Rng(Math.round(757*w+137*d)),skirt=new Strokes(false,r);
  function quad(color:string,a:Point,b:Point,c:Point,e:Point) {
    const k=points.length/3;
    paint.set(color);
    points.push(...a,...b,...c,...e);
    for(let i=0;i<4;i++) patina.push(paint.r,paint.g,paint.b);
    indices.push(k,k+1,k+2,k,k+2,k+3);
  }
  function panel(face:(u:number,v:number)=>Point) {
    return (color:string,l:number,r:number,b:number,t:number)=>
      quad(color,face(l,b),face(r,b),face(r,t),face(l,t));
  }
  for(const side of [-1,1]) for(const along of [false,true]) {
    const span=along?w:d;
    const face=(u:number,v:number,out=0):Point=>along?
      [side*(u-w/2),v,side*(d/2+out)]:[side*(w/2+out),v,side*(d/2-u)];
    const row=panel(face);
    if(step) {
      row(soot,0,span,base,base+.03);
      row(slate,0,span,base+.03,h-.03);
      row('#aebcc1',0,span,h-.03,h);
      continue;
    }
    const b=base+.08,t=h-.1,corner=.43;
    const approach=s.tag==='ronin-terrace' && side===1 && along===(d>w);
    if(!approach) {
      // No back quad against the masonry. Slope the exposed surface
      // below the walking plane so it doesn't read as a second landing.
      function project(l:number,r:number,low:number,high:number,out:number,c:string,beam=false) {
        const a=face(l,low),b=face(r,low),e=face(l,high),f=face(r,high);
        const L=face(l,low,out),R=face(r,low,out),rise=high-(beam?.045:.085);
        const U=face(l,rise,out),V=face(r,rise,out);
        quad(c,L,R,V,U);quad(beam?cypress:slate,U,V,f,e);
        quad(soot,a,b,R,L);quad(soot,a,L,U,e);quad(soot,R,b,f,V);
      }
      // The arena kit buries the first 60 cm of each box in the pad.
      const blocks=Math.ceil(span/.85),width=span/blocks;
      for(let i=0;i<blocks;i++) {
        const u=i*width,high=Math.min(b-.04,r.range(.86,.98));
        project(u+.014,u+width-.014,.525,high,r.range(.10,.15),r.pick(['#59605c','#444f58','#7a8274']));
        if(!r.chance(.53) && i!==0) continue;
        const root=new T.Vector3(...face(u+.26,.59,.15));
        const size=r.range(.12,.24);
        skirt.pad(root,size,.13,size,'#414849',6);
        skirt.pad(root.clone().setY(.663),size*.94,.089,size*.85,'#475630',6);
        if(r.chance(.6)) skirt.pad(root.clone().setY(.718),size*.74,.049,size*.68,'#c0d0d8',6);
        for(let j=0;j<8;j++) {
          const tip=new T.Vector3(...face(u+r.range(.04,.63),r.range(.66,.885),r.range(.17,.42)));
          skirt.blade(root,tip,j*2.4,r.range(.022,.043),r.pick(['#6d763e','#273926','#495733']));
        }
      }
      const ends=Math.max(2,Math.round(span/1.35));
      for(let i=0;i<ends;i++) {
        const u=.54+i*(span-1.08)/(ends-1);
        project(u-.105,u+.105,t-.24,t-.006,.18,'#693e2c',true);
        project(u-.149,u+.149,t-.295,t-.243,.132,soot,true);
      }
    }
    row(slate,0,span,base,b);
    row(soot,0,span,t,h-.018);
    row(frost,0,span,h-.018,h);
    // Votive lights set into the post, never on the landing itself.
    for(const x of [0,span-corner]) {
      const rail=.14*(t-b);
      row(bronze,x,x+corner,b,b+rail);
      row(cypress,x,x+corner,t-rail,t);
      const cuts=[0,.061,.195,.235,corner-.061,corner];
      for(const [i,c] of [soot,'#94ddff',soot,'#94ddff',soot].entries())
        row(c,x+cuts[i],x+cuts[i+1],b+rail,t-rail);
    }
    const n=Math.ceil((span-2*corner)/1.7),pitch=(span-2*corner)/n;
    for(let i=0;i<n;i++) {
      const start=corner+i*pitch,end=start+pitch,join=b+.68*(t-b);
      row(cypress,start,start+.122,b,t);
      row('#354154',start+.122,end,b,join);
      row('#715144',start+.122,end,join,t);
    }
  }
  const deck=panel((u,v)=>[u-w/2,h,d/2-v]);
  if(step) deck('#aebcc1',0,w,0,d);
  else {
    deck(cypress,0,.16,0,d);deck(cypress,w-.16,w,0,d);
    deck(cypress,.16,w-.16,0,.16);deck(cypress,.16,w-.16,d-.16,d);
    const rows=Math.ceil((d-.32)/.39),pitch=(d-.32)/rows;
    for(let i=0;i<rows;i++) {
      const z=.16+i*pitch;
      deck(soot,.16,w-.16,z,z+.016);
      deck(boards[i%boards.length],.16,w-.16,z+.016,z+pitch);
    }
  }
  const trim=new T.BufferGeometry();
  trim.setAttribute('position',new T.Float32BufferAttribute(points,3));
  trim.setAttribute('patina',new T.Float32BufferAttribute(patina,3));
  trim.setIndex(indices);
  if(step) return [stone,trim];
  const plants=skirt.finish();plants.setAttribute('patina',plants.attributes.color);
  return [stone,trim,plants];
}

/** Fractured memorial stone. The foot, arrises and waist wear differently;
 * a chipped outer lip still covers every corner of the rectangular perch.
 * No underside: the west stone and its plinth share a buried foundation. */
export function stele(w:number,h:number,d:number) {
  const points:number[]=[],patina:number[]=[],indices:number[]=[];
  // Height, outward relief, lean, bedding tilt. The four corners of
  // every ring enclose the collider; the crown alone is an exact fit.
  const rings=[[0,.19,0,0],[.25,.195,-.015,.04],[.36,.12,-.065,.04],
    [.44,.19,-.02,.047],[.54,.11,-.065,.046],[.65,.085,-.06,.04],
    [.72,.148,.045,.026],[.84,.11,.072,.045],[.93,.066,.035,.033],
    // Keep even the high end of the last tilted band 5 cm below the perch.
    [.971,.031,.013,.009],[1,0,0,0]];
  const across=[-.5,-.38,-.19,.08,.32,.5],stride=across.length;
  for(let side=0;side<4;side++) {
    const base=points.length/3,sign=side<2?1:-1,swap=side%2===1;
    for(const [j,[height,relief,lean,tilt]] of rings.entries()) {
      for(const [k,u] of across.entries()) {
        const phi=(side*(stride-1)+k)%(4*(stride-1));
        const x=sign*(swap?.5:u),z=sign*(swap?-u:.5);
        const chip=.83+.23*Math.sin(1.4*phi+.7*j)+.18*Math.cos(phi*3.4-j);
        const taper=Math.abs(u)===.5?.76:1;
        const bulge=(axis:number,cant:number)=>T.MathUtils.clamp(relief*chip*taper+2*axis*cant,0,.198);
        const y=height+tilt*(x-z+.21*Math.sin(phi));
        points.push((w+2*bulge(x,lean))*x,h*y,(d+2*bulge(z,-lean))*z);
        patina.push(.5+.62*x+.33*z,.5+u,y);
        if(!j||!k) continue;
        const i=points.length/3-1;
        indices.push(i-stride-1,i-stride,i-1,i-1,i-stride,i);
      }
    }
    const cap=base+stride*(rings.length-1),centre=points.length/3;
    points.push(0,h,0);patina.push(.5,.5,1);
    for(let k=0;k<stride-1;k++) indices.push(centre,cap+k,cap+k+1);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(patina,3));
  g.setIndex(indices);
  return g;
}
