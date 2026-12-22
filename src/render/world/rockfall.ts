import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';

// The shrine screen shares the gate builders' group, not their masonry.
export const shrineScreen = (s:Solid) => s.group===901 && s.tag==='rock' &&
  s.material==='rock' && s.shape==='cylinder';

/** One flake of the fall. Keep the collision disc, but rake the fractures
 * across it. Only a knife edge rises above the contact plane: both sides
 * fold straight back down to the stone, never a second landing surface.
 * The shoulders and the foot use the forest bank's continuous split wash. */
export function rockfall(radius:number,h:number,seed:number) {
  const rng=new Rng(seed),phase=rng.range(0,Math.PI*2);
  const xyz:number[]=[], patina:number[]=[], index:number[]=[];
  const beds=Math.max(5,Math.ceil(radius*4.5)),rows=9;
  const cuts=[0,.045,.29,.56,.81,.956],count=beds*cuts.length;
  // Give the two broad slabs the highest teeth. Use the same triangles
  // and keep their folded edge inside the original disc.
  const shear=Math.min(.46,.56/radius),tilt=rng.range(.3,.78)+Math.max(0,radius-1.94)*3.2;
  const push=(a:number,r:number,y:number,value:number)=>{
    const x=r*Math.cos(a),z=r*Math.sin(a);
    xyz.push(x,y,z);
    patina.push(.5+.34*(x+.32*z)/radius,value,Math.min(1,y/h));
  };
  for(let i=0;i<beds;i++) {
    const pressure=rng.range(.2,.64), split=rng.range(.02,.085);
    const breakAt=rng.range(.32,.68), dip=rng.range(.09,.25);
    for(const t of cuts) {
      const a=phase+2*Math.PI*(i+t)/beds;
      const shoulder=h*(.5+.12*Math.cos(a+.7)+dip*(t-.5));
      const lip=h*(1-dip*(1-.64*t));
      const cut=t===0,depth=cut?split:.008+.036*t;
      const shade=cut?.025:t===.045?.78:pressure;
      // A slanting, interrupted seam; avoid a regular saw-tooth rim.
      const peak=Math.max(0,.46+.59*Math.sin(2*a+phase)+.25*Math.sin(5*a));
      const crest=tilt*peak*(cut?.04:1-.86*Math.abs(t-breakAt));
      push(a-shear,radius-depth,0,.06);
      push(a-.81*shear,radius-depth,h*.22,.13);
      push(a-.5*shear,radius-depth,shoulder,shade*.64);
      push(a-.57*shear,radius-.058,shoulder+.047*h,shade*.24);
      push(a-.35*shear,radius-depth,shoulder+.09*h,shade);
      push(a,radius-depth,lip,shade*.68);
      push(a,radius-.006,h-.042,shade);
      // Narrow both sides toward a low tooth. A constant-width bevel
      // would leave almost horizontal triangles where the seam dies out.
      push(a,radius-.034,h+crest,cut?.06:.72);
      push(a,radius-.034-Math.min(.05,(crest+.012)*.54),h-.012,shade*.82);
    }
  }
  const top=count*rows;
  push(0,0,h,.44);push(0,0,0,.08);
  for(let i=0;i<top;i+=rows) {
    const next=(i+rows)%top;
    for(let j=1;j<rows;j++) index.push(i+j-1,i+j,next+j-1,next+j-1,i+j,next+j);
    index.push(i+rows-1,top,next+rows-1,i,next,top+1);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(patina,3));
  return g.setIndex(index);
}
