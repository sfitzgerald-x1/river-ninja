import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';

// A single skin, including the joints. Each stone rises out of the dark
// mortar ring it shares with its neighbours. There is no backing cube or
// second, overlapping coping. Coordinates are local to the authored box.
const granite=['#a99f8d','#87897e','#8c928c','#b4ae9f','#808583','#989a8d'];
const lichen=['#7a804f','#657047','#86865b','#515e3b'];
const lime=['#d5bb8e','#b9946f','#c8a681','#8a7a64','#c9b28c'];
const weathered=['#dad2bd','#bcb7a4','#a79d88','#ddd8cb','#bfb99e'];
const damp=['#626b68','#5e6662','#4a5154','#718170','#83785d'];
const slate=['#60686b','#787d76','#697379','#545d63','#878477','#676f5a'];
const grout='#3d423e';
type Point=[number,number,number];
type Face=(u:number,v:number,out:number)=>Point;

// Derive the break from the width of the north curtain; the shorter
// river-bank fragments and the intact south run have straight joints.
export function breachEnd(s:Solid,w:number,d:number) {
  if((s.tag!=='fort-wall' && s.tag!=='fort-parapet') || d>2 || w<8 || s.box.max.z<=-121) return 0;
  return s.box.min.x<0?1:-1;
}

export function ruinStone(s:Solid,w:number,h:number,d:number,tooth=0,shrine=false,
  gardenJoint?:(x:number,y:number,z:number)=>void) {
  // Do not reshuffle the courses when an upstream solid is added.
  const {min,max}=s.box, r=new Rng(Math.round(419*min.x+257*min.z+113*max.y)+tooth*127);
  // The shrine's backing stone is sheer. shrineStage owns the entire
  // walking plane and adds the projecting footing away from the stairs.
  const cap=s.tag==='merlons';
  const rubble=s.tag==='rubble', fallen=s.tag==='fallen-section';
  const hall=s.tag?.startsWith('hall-'), flags=s.tag==='fort-tower';
  const fractured=!!gardenJoint||rubble||fallen||hall||s.tag==='gatehouse'||s.tag==='arch-springer'||
    (s.tag==='fort-tower' && h<6) || s.tag==='fort-wall';
  const xyz:number[]=[],rgb:number[]=[],indices:number[]=[];
  const paint=new T.Color();
  function point(p:Point,color:string,tone=1) {
    paint.set(color).multiplyScalar(tone);
    xyz.push(...p);rgb.push(paint.r,paint.g,paint.b);
    return xyz.length/3-1;
  }
  const crest=shrine?h:h-.031,coarse=fallen||rubble;
  const courses=Math.max(1,Math.round(crest/(shrine?.52:hall?.8:.95)));
  // All four walls turn the corner on the same course boundaries.
  const levels=Array.from({length:courses},(_,i)=>i+1===courses?crest:crest*(i+1+r.range(-.17,.17))/courses);
  function panel(face:Face,width:number,height:number,top=false) {
    const rowDepth=shrine ? 1.26 : coarse||flags ? .64 : 1.02;
    const rows=!top ? courses : cap ? 2 : Math.max(1,Math.round(height/rowDepth));
    let y=0;
    for(let row=0;row<rows;row++) {
      const end=top?height*(row+1)/rows:levels[row];
      const pitch=cap ? .49 : hall||(top&&flags) ? .93 : coarse ? 1.25 : 1.67;
      const n=Math.max(1,Math.round(width/pitch+r.range(-.41,.41)));
      let x=0;
      for(let j=0;j<n;j++) {
        const right=j+1===n?width:width*(j+1+r.range(-.31,.31))/n;
        const a=right-x,b=end-y;
        const edge=j===0||j===n-1||row===rows-1;
        const broken=cap || shrine || fractured && (edge || coarse || r.chance(.14));
        const nick=Math.min(a,b)*r.range(shrine?.006:.04,shrine?.059:broken?.25:.085);
        const inset=Math.min(.034,a*.07,b*.07);
        const moss=Math.sin(x*1.5+end*.6+min.z)+Math.cos(y*.83+min.x)+r.range(-.55,.55);
        const patina=moss>(gardenJoint?.76:top?1.04:1.34);
        if(top && gardenJoint && j>0) gardenJoint(...face(x,y+.5*b,.031));
        const wet=!top && h>2 && min.y+y<r.range(6.36,7.93) && r.chance(.8);
        const bleached=!top && y>height-1.65 && r.chance(.84);
        const color=shrine ? r.pick(top?weathered:patina?lichen:row===rows-1?granite:damp) :
          r.pick(cap?slate:wet?damp:patina?lichen:hall?lime:bleached?weathered:granite);
        const depth=shrine ? 0 : top ? .031 : cap ? .013 : r.range(.018,broken?.083:.048);
        const light=top ? (flags?r.range(.48,1.06):1.03) : .53+.64*end/height;
        // Clip a different arris on every block. Keep the ring's outer
        // edges straight so even staggered courses meet without pinholes.
        const k=xyz.length/3;
        for(const [u,v] of [[x,y],[right,y],[right,end],[x,end]]) point(face(u,v,0),grout);
        for(let i=0;i<4;i++) {
          const sx=i===0||i===3?1:-1,sy=i<2?1:-1;
          const cut=r.range(inset,nick+inset);
          const u=sx===1?x:right,v=sy===1?y:end;
          const along=r.chance(.5);
          const lift=top ? (coarse?r.range(.008,.065):depth) : depth*r.range(.6,1.12);
          // On a flat deck the four grout strips must own disjoint areas.
          // Clip along 45° corner bisectors: a one-sided nick can invert a
          // thin triangle and overpaint the neighbouring flagstone.
          const chipped=shrine || (gardenJoint && broken);
          point(face(u+sx*(along||chipped?cut:inset),v+sy*(!along||chipped?cut:inset),lift),color,
            light*r.range(.78,1.16)*(sy>0?.79:1));
          const next=k+(i+1)%4;
          indices.push(k+i,next,k+4+i, next,next+4,k+4+i);
        }
        indices.push(k+4,k+5,k+6,k+4,k+6,k+7);
        x=right;
      }
      y=end;
    }
  }
  for(const side of [-1,1]) {
    panel((u,y,t)=>[side*(u-w/2),y,side*(d/2+t)],w,crest);
    panel((u,y,t)=>[side*(w/2+t),y,side*(d/2-u)],d,crest);
  }
  if(!shrine) panel((u,v,t)=>[u-w/2,crest+t,d/2-v],w,d,true);
  const bottom=xyz.length/3;
  for(const [x,z] of [[-1,-1],[1,-1],[1,1],[-1,1]]) point([x*w/2,0,z*d/2],grout);
  indices.push(bottom,bottom+1,bottom+2,bottom,bottom+2,bottom+3);
  // Tear the two ends overlooking the north spill and the exposed faces
  // of the fallen tower. Use a common profile through the corners. The
  // walk and the broken stair landings still reach the full footprint.
  const lip=breachEnd(s,w,d), spring=s.tag==='arch-springer';
  // The south pier's west face is partitioned around an inlaid vine.
  // Keep all three stones flush at their shared edges; independently
  // tapering each piece would open daylight beside the climbing line.
  if(lip||coarse||spring||hall||(s.tag==='gatehouse'&&max.z>-145)) {
    for(let i=0;i<xyz.length;i+=3) {
      const x=xyz[i],y=xyz[i+1],z=xyz[i+2];
      const weight=Math.min(1,Math.max(0,(crest-y)*2.9));
      // Affine along each horizontal edge: staggered bond has T joints.
      // A curved displacement here would open slits between courses.
      const notch=weight*(Math.sin(4.13*y+min.z)+.35*Math.sin(7.9*y+min.x));
      if(lip) {
        xyz[i]-=lip*(.5+lip*x/w)*(.16*weight+.32*notch);
      } else if(hall) {
        xyz[i]+=notch*x/w*.24;
        xyz[i+2]+=notch*z/d*.14;
      } else if(spring) {
        // The soffit rises to the fracture. Carry the radial stones back
        // through the passage rather than leaving a square beam below.
        const along=.5+(max.z<-145?z:-z)/d;
        xyz[i+1]+=Math.max(0,1-y/crest)*(.55*along-.14);
      } else if(coarse) {
        xyz[i+2]+=.054*notch;
        xyz[i]+=.038*notch;
      } else {
        // Confine the taper to the foot and keep the slit surrounds and
        // the inner climbable vine attached to the upper courses.
        const taper=Math.min(1,Math.max(0,(crest-y-2.45)*2));
        xyz[i]-=x/w*taper*(.077*weight+.14*notch);
        xyz[i+2]-=z/d*taper*(.05*weight+.12*notch);
      }
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(rgb,3));
  g.setIndex(indices);
  return g;
}
