import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';

// Placement ids, elevation and the order of the level's solids vary. Keep
// the authored boxes: in particular a raised island must lift its road too.
export function stoneCrossing(walls:readonly Solid[]) {
  const pieces=walls.filter(s=>s.leg===4 && s.group===9640 && s.material==='stone');
  const decks=pieces.filter(s=>s.tag==='bridge-span').sort((a,b)=>a.box.min.x-b.box.min.x);
  const pillar=pieces.find(s=>s.tag==='bridge-pillar');
  if(decks.length!==3 || !pillar) return;
  const [west,island,east]=decks;
  // Optional slip faces have no walkable top; orient each towards its
  // own gap rather than assuming any ordering of the four new solids.
  const faces=new Map<Solid,-1|0|1>([[west,1],[island,0],[east,-1],[pillar,0]]);
  for(const s of pieces) if(s.tag==='bridge-crumble') {
    if(decks.some(d=>Math.abs(d.box.max.x-s.box.min.x)<.002)) faces.set(s,1);
    else if(decks.some(d=>Math.abs(d.box.min.x-s.box.max.x)<.002)) faces.set(s,-1);
  }
  return {west,island,east,pillar,faces};
}

const ash=['#495361','#5d6870','#6a7070','#525863','#757b7b'];
const crown=['#84919c','#9fa6a6','#737f89','#a0acae'];
const joint='#24303d';

/** A single, static patina mesh, local to the centre of the box at its foot.
 * Direction points towards the break; the free-standing road has two breaks. */
export function masonry(s:Solid, direction:-1|0|1) {
  const {min:a,max:b}=s.box,w=b.x-a.x,h=b.y-a.y,d=b.z-a.z;
  const pier=s.tag==='bridge-pillar',random=new Rng(pier?117:516+direction);
  const xyz:number[]=[],rgb:number[]=[],indices:number[]=[],bare:number[]=[];
  const tint=new T.Color();
  // Split off each corner independently. Inset the lower ring, not the
  // walking face, and break up the dark seam under the snow on the rim.
  function stone(x0:number,x1:number,z0:number,z1:number,bottom:number,top:number,
                 color:string,chip:number,fall=0) {
    const base=xyz.length/3;
    const cut=()=>Math.min(x1-x0,z1-z0)*chip*random.range(.37,1);
    const ring=[[x0+cut(),z0],[x1-cut(),z0],[x1,z0+cut()],[x1,z1-cut()],
                [x1-cut(),z1],[x0+cut(),z1],[x0,z1-cut()],[x0,z0+cut()]];
    tint.set(color);
    for(let k=0;k<8;k++) {
      const [x,z]=ring[k],f=random.range(.84,1.07);
      const inset=random.range(.015,.14)*chip;
      xyz.push(x+(x0+x1-2*x)*inset,bottom+random.range(-fall,0),z+(z0+z1-2*z)*inset,x,top,z);
      rgb.push(tint.r*.54,tint.g*.54,tint.b*.54,tint.r*f,tint.g*f,tint.b*f);
      bare.push(0,0);
      const i=base+2*k,j=base+2*((k+1)%8);
      indices.push(i,i+1,j,j,i+1,j+1);
      if(k>0 && k<7) indices.push(base,i,j,base+1,j+1,i+1);
    }
  }
  if(s.tag==='bridge-crumble') {
    // Stitch each hanging tooth into the dark bed, below the snow line.
    // Its upper facet plunges outwards; no horizontal face suggests a grip.
    const count=Math.ceil(d/.46),step=d/count;
    for(let i=0;i<count;i++) {
      const start=xyz.length,z=i*step-d/2,reach=random.range(.55,1)*w;
      const back=-direction*(w/2+.13),front=direction*(reach-w/2);
      stone(Math.min(back,front),Math.max(back,front),z+.012,z+step-.012,0,h,random.pick(ash),.33);
      const fall=random.range(.56,.92)*h;
      for(let j=start;j<xyz.length;j+=6) {
        const t=(xyz[j+3]-back)/(front-back);
        xyz[j+4]-=fall*t;
        xyz[j]+=(front-xyz[j])*.15;
      }
    }
    bare.fill(1);
  } else if(pier) {
    // One continuous shaft. The joints stagger in both directions; the
    // lowest course ends under the bed, not at the visible water line.
    // Fill even the deepest vertical joint: keep the unbroken shaft
    // within 3 cm of the pillar box along the swim line.
    stone(-w*.48,w*.48,-d*.48,d*.48,0,h,joint,0);
    const rows=Math.ceil(h/.72),step=h/rows;
    for(let i=0;i<rows;i++) {
      const lo=i*step,hi=(i+1)*step-.019;
      const split=random.range(-.21,.21),r=w*.5,t=d*.5;
      for(const side of [-1,1]) {
        const left=side<0?-r:split+.012,right=side<0?split-.012:r;
        const color=i<rows*.35?'#394754':random.pick(ash);
        if(i%2) stone(left,right,-t,t,lo,hi,color,.22);
        else stone(-r,r,left*d/w,right*d/w,lo,hi,color,.22);
      }
    }
  } else {
    const l=w/2,r=d/2;
    // A dark bed shows between the snowy pavers where the surface has
    // sheared away. Keep it within 9 cm of each lip, level to within 2 mm.
    stone(-l+(direction<=0?.086:0),l-(direction>=0?.086:0),-r+.018,r-.018,h-.17,h-.002,'#43505b',.002);
    bare.fill(1);
    const rows=Math.max(3,Math.round(w/.88)),step=w/rows;
    for(let i=0;i<rows;i++) {
      const x=i*step-l;
      const broken=(!i && direction<=0) || (i===rows-1 && direction>=0);
      const count=broken?7:4+i%2;
      let z=-r;
      for(let j=0;j<count;j++) {
        const next=j===count-1?r:-r+d*(j+1+random.range(-.21,.21))/count;
        const chip=broken?.43:.14;
        const lost=broken && ((j+direction+3)%3===0 || (!direction && j===count-1));
        const inset=lost?step*.64:broken?random.range(.006,.085):.008;
        const x0=x+(i===0?inset:.008),x1=x+step-(i===rows-1?inset:.008);
        const start=xyz.length;
        stone(x0,x1,z+.006,next-.006,broken?-.09:.015,h-.052,random.pick(ash),chip,broken?.52:.045);
        if(broken) {
          // Hang one corner of a fractured course below the road. The
          // upper pavers remain horizontal even if the island is raised.
          const drop=lost?.16:random.range(.25,.88);
          for(let k=start;k<xyz.length;k+=6) {
            const out=i===0?-1:1;
            xyz[k+1]-=drop*Math.max(0,1-(l-out*xyz[k])/step);
            xyz[k]-=out*random.range(.02,.24);
          }
        }
        const edge=!direction && (!j || j===count-1)?random.range(.03,.31):.006;
        stone(x0,x1,z+(!j?edge:.006),next-(j===count-1?edge:.006),h-.065,h,random.pick(crown),chip);
        z=next;
      }
    }
    // Jagged ink seams taper back from the missing teeth. Use the bare
    // basalt bit for these faces so the same snow that fills the middle
    // doesn't turn the fractured edge back into a solid white rectangle.
    for(const side of direction?[direction]:[-1,1]) {
      for(const offset of [-.57,.34]) {
        let z=offset*r, last=xyz.length/3;
        const length=random.range(1.24,2.27);
        for(let i=0;i<=8;i++) {
          const width=.064*(1-i/9),x=side*(l-.093-length*i/8);
          if(i) z+=random.range(-.18,.16)+(i%2?.15:-.16);
          z=T.MathUtils.clamp(z,-r+.1,r-.1);
          xyz.push(x,h+.003,z-width,x,h+.003,z+width);
          rgb.push(.015,.02,.029,.021,.033,.047);bare.push(1,1);
          if(i) {
            const k=last;
            if(side>0) indices.push(k,k+2,k+1,k+1,k+2,k+3);
            else indices.push(k,k+1,k+2,k+1,k+3,k+2);
            last+=2;
          }
        }
      }
      // The arch tore away at the shoulders. Its remaining wedges never
      // project past the jump line or above the deck.
      for(const flank of [-1,1]) {
        const x=side*(l-.69),z=flank*(r-.6),base=xyz.length;
        stone(x-.58,x+.58,z-.39,z+.39,-.92,-.02,random.pick(ash),.26,.26);
        for(let k=base;k<xyz.length;k+=3) xyz[k+1]-=.48*(xyz[k]-x)*side+.26;
      }
    }
    if(direction) {
      // The taper under each bank follows the rising intrados of a lost
      // arch. End the last wedge *behind* the crumbled face, never in air.
      const n=10;
      for(let i=0;i<n;i++) {
        const low=i/n,high=(i+1)/n;
        const reach=(t:number)=>.47+.41*(1-Math.sqrt(t));
        const far=w*reach(high),near=w*reach(low),base=xyz.length,start=indices.length;
        stone(-l,-l+far,-r+.13,r-.13,-high*w*.75,-low*w*.75+.012,random.pick(ash),.045);
        // Extend the upper stones towards the chasm, keeping a continuous curve.
        for(let j=base;j<xyz.length;j+=3) {
          if(xyz[j+1]>-high*w*.75+.02) xyz[j]=(xyz[j]+l)*near/far-l;
          if(direction<0) xyz[j]=-xyz[j];
        }
        if(direction<0) {
          // Mirroring reverses the winding of this course.
          for(let j=start;j<indices.length;j+=3) [indices[j],indices[j+1]]=[indices[j+1],indices[j]];
        }
      }
      // Shattered parapet stubs are outside the entire four-metre run.
      // The last stone on each side peels down the face, not onto the road.
      for(const side of [-1,1]) for(let i=0;i<3;i++) {
        const x=direction*(-l+.63+i*.94),z=side*(r+.15),base=xyz.length;
        stone(x-.44,x+.44,z-.15,z+.15,h-.56,h+.26-i*.09,random.pick(ash),.27,.12);
        if(i===2) for(let k=base;k<xyz.length;k+=3) xyz[k+1]-=.09+.65*(.44+direction*(xyz[k]-x));
      }
    } else {
      // A stepped capital supporting the surviving road on all four sides.
      for(let i=0;i<4;i++) {
        const k=1-i*.145;
        stone(-(l-.19)*k,(l-.19)*k,-(r-.15)*k,(r-.15)*k,-.28*(i+1),.05-.28*i,
          i===0?'#394450':random.pick(ash),.16,.045);
      }
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(rgb,3));
  if(!pier) g.setAttribute('rim',new T.Uint8BufferAttribute(bare,1));
  g.setIndex(indices);
  return g;
}
