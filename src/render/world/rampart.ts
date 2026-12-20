import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';

const slate = ['#76838b','#515f66','#657179','#677073','#505963','#777a71','#56656c'];
const leaves = ['#697646','#758158','#526550','#8a884e','#3a5649'];

/** Two-sided relief on the actual sealed box. The dark heart reaches the
 * collider everywhere. No stairs, projecting cap course or separate props. */
export function rampart({box:{min,max}}:Solid) {
  const r=new Rng(Math.round(min.x*100)^0x63e7), c=new T.Color();
  const positions:number[]=[], colors:number[]=[], indices:number[]=[];
  const length=max.x-min.x, top=max.y, foot=min.y-.13;
  function point(x:number,y:number,z:number,tint:string,value=1) {
    c.set(tint).multiplyScalar(value);
    colors.push(c.r,c.g,c.b);
    return positions.push(x,y,z)/3-1;
  }
  function quad(a:number,b:number,c:number,d:number) { indices.push(a,b,c,a,c,d); }
  const batter=(y:number)=>.019*(top-y)/(top-foot);
  const courses=9, rise=(top-foot)/courses;
  for(const side of [-1,1]) {
    const z=side>0?max.z:min.z;
    // Pack the base a little tighter to the viewer than the crown.
    const face=(u:number,y:number,d:number,ink:string,value=1)=>
      point(side>0?min.x+u:max.x-u,y,z+side*(d+batter(y)),ink,value);
    const heart=(u:number,y:number)=>face(u,y,0,'#242d34');
    quad(heart(0,foot),heart(length,foot),heart(length,top),heart(0,top));
    const wear=new Rng(Math.round(min.x*100)+side);
    // Carry the joint up/down across neighbouring blocks; the slot behind
    // each bevel is ink, not a hole. No regular ladder of horizontal lines.
    function bed(u:number,k:number) {
      if(k===0 || k===courses) return k===0?foot:top;
      return foot+rise*k+.093*Math.sin(1.17*u+3.8*k)+.141*Math.sin(.57*u+2.4*k);
    }
    // Tapered stacks of headers suggest old buttress stubs. They are bonded
    // INTO the field, never terminate on a horizontal projecting surface.
    const ribs:number[]=[];
    for(let u=r.range(1.7,3.8);u<length-1.3;u+=r.range(4.5,7.2)) ribs.push(u);
    for(let k=0;k<courses;k++) {
      const joints=[0];
      for(const x of ribs) {
        const half=.77-.043*k;
        joints.push(x-half+r.range(-.11,.11),x+half+r.range(-.11,.11));
      }
      joints.push(length);
      for(let j=1;j<joints.length;j++) {
        const rib=j%2===0, right=joints[j];
        for(let a=joints[j-1],b;a<right;a=b) {
          b=rib?right:Math.min(right,a+r.range(.72,2.25));
          if(right-b<.62) b=right;
          const w=b-a, mid=(a+b)/2, tint=rib?'#46525b':r.pick(slate);
          // Shallow enough that even the bevels cannot catch a line
          // of powder like the white ledge cues on climbable cliffs.
          const relief=r.range(.009,.014)+(rib ? .009*(1-k/courses) : 0);
          const moss=r.next()<.14+.21*Math.max(0,Math.cos(.82*mid))+.24*(k===0?1:0);
          // Cleave the corners independently, then draw the thick wet edge,
          // flat mineral planes and a few tapering fractures in the same mesh.
          const poly=[ [a+.01,r.range(.06,.29)], [a+w*r.range(.04,.2),.012],
            [b-w*r.range(.04,.18),.01],[b-.012,r.range(.06,.27)],
            [b-.012,r.range(.72,.95)], [b-w*r.range(.04,.17),.99],
            [a+w*r.range(.04,.19),.99], [a+.01,r.range(.69,.93)] ];
          const hub=face(mid,bed(mid,k)+.42*rise,relief+.006,tint,r.range(.68,1.25));
          const rim=poly.map(([u,t])=>{
            const y=T.MathUtils.lerp(bed(u,k),bed(u,k+1),t);
            const v=T.MathUtils.lerp(u,mid,r.range(.03,.11));
            const inner=T.MathUtils.lerp(y,bed(mid,k)+rise*.5,r.range(.105,.19));
            const lichen=moss && t>.6;
            return [face(u,y,.003,lichen?'#465642':'#283138'),
              face(v,inner,relief,lichen?r.pick(leaves):tint,(.49+.72*t)*r.range(.76,1.2))];
          });
          rim.forEach(([outer,inner],i)=>{
            const [next,lip]=rim[(i+1)%rim.length];
            quad(outer,next,lip,inner);
            indices.push(hub,inner,lip);
          });
          if(r.next()<.48){
            const dir=r.pick([-1,1]), y=bed(mid,k)+rise*wear.range(.33,.62);
            const cut=(x:number,h:number)=>face(mid+dir*x*w,y+h,relief+.008,'#2b3439');
            const tail=cut(wear.range(-.31,-.06),wear.range(-.29,-.09));
            const nick=cut(wear.range(-.1,.06),0), lip=cut(.015,.021);
            indices.push(tail,nick,lip,lip,nick,cut(wear.range(.09,.29),wear.range(.07,.29)));
          }
        }
      }
    }
    // Short, scattered sprigs only: never the long hanging lines that mark
    // climb routes elsewhere. Dark midribs and occasional caps of frost.
    for(let a=.52;a<length-.45;a+=r.range(.9,2.45)) {
      const y=bed(a,r.pick([2,5,7,8,9,9]));
      for(let j=0;j<3;j++) {
        let u=a+r.range(-.16,.16), h=y-.02;
        const stem=(d:number,offset=.036)=>face(u+d,h,offset,'#243430');
        let stalk=stem(-.015,-.01), edge=stem(.015,-.01);
        const n=r.int(4,10);
        for(let i=0;i<n;i++) {
          const dir=i%2===0?1:-1, size=r.range(.112,.23);
          u=T.MathUtils.clamp(u+r.range(-.045,.045),.25,length-.25); h-=r.range(.057,.114);
          const left=stem(-.013), right=stem(.013);
          quad(stalk,left,right,edge);
          stalk=left;edge=right;
          const leaf=r.pick(leaves), frost=i<2 && r.next()<.57;
          const blade=(x:number,drop:number,v:number,ink=leaf)=>face(u+dir*size*x,h-drop*size,.048,ink,v);
          const tip=blade(.97,.84,.8), rib=face(u+dir*size*.51,h-.25*size,.066,leaf,.77);
          quad(left,blade(.19,.59,.46),tip,rib);
          quad(right,rib,tip,blade(.85,-.11,1.26,frost?'#d2dee7':leaf));
        }
      }
    }
  }
  // Close the exposed ends all the way down. Darken the lower edge of
  // each return instead of projecting quoins into the walk-round.
  for(const x of [min.x,max.x]) for(let k=0;k<courses;k++) {
    const end=(t:number,z:number)=>{
      const y=foot+(k+t)*rise;
      return point(x,y,z+(z===min.z?-1:1)*batter(y),slate[k%slate.length],.3+.6*t);
    };
    quad(end(0,min.z),end(0,max.z),end(1,max.z),end(1,min.z));
  }
  // Continuous crown, broken only ABOVE the sealed line. White drifts wrap
  // the battered lip in short streaks rather than an inviting coping slab.
  let last:number[]|undefined;
  for(let u=0;;u=Math.min(length,u+r.range(.13,.55))) {
    const x=min.x+u, h=top+.096+.084*Math.sin(u*2.6)+r.range(0,.112);
    const edge=(z:number)=>point(x,top-r.range(.02,.22),z,'#566067');
    const ridge=[edge(min.z-.033),point(x,h,min.z,'#bfcfda'),point(x,h+.03,max.z,'#e4ebf1'),edge(max.z+.033)];
    if(last) for(let i=0;i<3;i++) quad(last[i],last[i+1],ridge[i+1],ridge[i]);
    if(!last || u===length) quad(ridge[0],ridge[1],ridge[2],ridge[3]);
    last=ridge;
    if(u===length)break;
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setIndex(indices);
  return g;
}
