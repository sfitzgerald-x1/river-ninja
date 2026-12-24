import { Vector3 as V } from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';
import { ruinStone } from './ruin';
import { Strokes } from './trees';

const {stair,floor}=GARDEN_PLAN.ruin;
const grass=['#91a343','#768635','#687935','#434f26','#a2a747'];
const lichen=['#5e6c39','#727c38','#798746','#485b31'];
const granite=['#6e7069','#858477','#4b5351','#838679'];

/** Court stairs are nested boxes. Forms has already clipped each tread to
 * the next riser; keep that footprint rather than drawing through the flight. */
export function summerRuin(s:Solid,w:number,h:number,d:number,gardenFloor:number) {
  const {min,max}=s.box,deck=s.tag==='summer-ruin-floor';
  const wall=s.tag==='summer-ruin',rubble=s.tag==='summer-ruin-rubble';
  // The two stepping blocks beside the pagoda use the same catchable
  // stone as the ruin. Wooden beam ends belong to their own structures.
  const ledge=s.tag==='garden-ledge' && s.material==='stone';
  if(!deck && !wall && !rubble && !ledge && (s.tag!=='court-stair' || s.material!=='stone' ||
    Math.abs(min.z-stair.z0)>.001 || Math.abs(max.z-stair.z1)>.001 || Math.abs(max.x-stair.x1)>.001)) return;
  const r=new Rng(Math.round(271*min.z+743*min.x)),green=new Strokes(false,r);
  function tuft(x:number,z:number,size:number) {
    green.pad(new V(x,h-.008,z),size*.54,.036,size*.94,r.pick(lichen),6);
    for(let j=0;j<8;j++) {
      const base=new V(x,h-.023,z+r.range(-.57,.57)*size),a=r.range(0,6.28);
      const end=new V(x+size*.78*Math.cos(a),h+r.range(.23,.87)*size,base.z+size*.65*Math.sin(a));
      green.blade(base,end,a,.033,r.pick(grass));
    }
  }
  const stone=ruinStone(s,w,h,d,0,false,(x,_,z)=>{
    if(deck && r.chance(.52)) tuft(x,z,r.range(.12,.29));
  });
  if(wall) {
    // Roots fold over the coping and follow the stone down either side.
    // The 1 m north/south slices change width abruptly. Stay on each
    // slice's own cheek, never span a gap in the collision ring.
    const across=w>2.8;
    const reach=across?w:d;
    for(const side of [-1,1]) {
      const face=(u:number,y:number,t:number)=>across?new V(u,y,side*(d/2+t)):new V(side*(w/2+t),y,u);
      const vines=Math.floor(reach/1.8)+(r.chance(.58)?1:0);
      for(let j=0;j<vines;j++) {
        const u=reach*((j+.5)/vines-.5);
        const n=r.int(4,13);
        let a=face(u,h-.019,-.24);
        for(let k=0;k<=n;k++) {
          const b=face(u+.09*Math.sin(k*.92+j),h+.017-k*.245,k?.078:.017);
          green.stem(a,b,.034-k*.0017,.028-k*.0017,'#473521',3);
          if(k>0) for(const sign of [-1,1]) {
            const tip=face(u+sign*r.range(.09,.26),b.y-r.range(.08,.27),.107);
            green.ivy(b,tip,across?1.57:0,r.range(.055,.125),r.pick(grass));
          }
          if(k<3) green.pad(b,across?.22:.063,.092,across?.063:.22,r.pick(lichen),5);
          a=b;
        }
      }
    }
    for(let j=0;j<Math.ceil(w*.85);j++) {
      const x=r.range(-.42,.42)*w,z=r.range(-.36,.36)*d;
      green.pad(new V(x,h-.026,z),.29,.089,.25,r.pick(lichen),6);
      if(r.chance(.5)) tuft(x,z,.21);
    }
  } else if(rubble || ledge) {
    // Pale, unobstructed lips on the catch stones. Only loose scree to
    // the sides of the ramp, with reeds between the smaller fragments.
    if(rubble) for(const sign of [-1,1]) {
      const x=sign*(w/2-.13);
      const size=r.range(.12,.28);
      green.pad(new V(x,h-.06,0),size,.117,.16,r.pick(granite),6);
      if(r.chance(.44)) tuft(x,0,.18);
    }
    else if(h>.8 && min.x>GARDEN_PLAN.ruin.stair.x0) tuft(-.32,0,.25);
  } else if(deck) {
    // Break up the sawn edge facing the breach, without a parapet, a
    // hanging lintel below the soffit or a new foothold in the opening.
    if(min.x===floor.x0 && max.y-min.y<.5) {
      const x=-w/2;
      if(r.chance(.62)) tuft(x+.061,r.range(-.24,.24),.32);
      for(let j=0;j<4;j++) {
        const p=new V(x+.016,h-.042,r.range(-.43,.43));
        green.pad(p,r.range(.07,.14),r.range(.032,.087),r.range(.1,.23),r.pick(lichen),6);
      }
      if(r.chance(.34)) {
        let a=new V(x+.24,h-.026,.23);
        for(const b of [new V(x+.07,h+.021,.11),new V(x-.081,h-.042,.05),new V(x-.095,h*.56,-.04),new V(x+.02,.025,-.26)]) {
          green.stem(a,b,.038,.026,'#59422e',4);
          a=b;
        }
      }
    }
  } else {
    // Fragments have slid down the stair cheek. Half-bury each piece in
    // the garden, never on the stairs themselves or in the central lane.
    if(r.chance(.63)) tuft(0,-d/2+.14,.17);
    const ground=gardenFloor-min.y-.04;
    if(min.x>stair.x0+1.6 && r.chance(.58)) for(let i=0;i<5;i++) {
      const size=r.range(.12,.4),p=new V(r.range(-.25,.25),ground,d/2+r.range(.04,.49));
      green.pad(p,size,size*.62,size*.85,r.pick(granite),6);
      if(i%2) green.pad(p.add(new V(.05,size*.47,0)),size*.58,.05,size*.64,r.pick(lichen),5);
    }
  }
  return {stone,growth:green.finish()};
}
