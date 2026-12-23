import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from 'three';
import { Rng } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
import { BANDIT_MOAT } from '../../world/banditMoat';
import type { WalkingPaths } from './paths';
import { Strokes } from './trees';

/** The south mouth only. Water and ground are already in the level. The
 * stones and blades go into the same detail cell as the existing reeds. */
export function moatShingle(field:Heightfield, paths:WalkingPaths) {
  const water=BANDIT_MOAT.water, r=new Rng(37613);
  const grass=new Strokes(false,r);
  const points:number[]=[], tint:number[]=[], index:number[]=[];
  function point(x:number,z:number,h:number,color:Color,light:number) {
    points.push(x,field.height(x,z)+h,z);
    tint.push(color.r*light,color.g*light,color.b*light);
  }
  function stone(x:number,z:number,radius:number,wall:boolean) {
    // Local relief: even the downhill cheek will follow the bank. Lie flat
    // across a walking surface, and swell only against the steep wall.
    const relief=wall ? Math.min(.48,radius*.71) : Math.min(.19,radius*.45);
    const w=radius*r.range(.75,1.16), d=radius*r.range(.56,.92);
    const slate=new Color(r.pick(['#58615c','#3f494b','#77796b','#484d4c']));
    const moss=wall && radius>.29 && r.chance(.78) ? new Color(r.pick(['#616938','#515f36','#727549'])) : slate;
    // A worn crown breaking into dark wet facets. Carry the moss down
    // just a few facets rather than placing a green disc on every stone.
    const top=points.length/3, phase=r.range(0,6.28), n=wall?7:5;
    point(x,z,relief,moss,1.34);
    for(let i=0;i<n;i++) {
      const a=phase+i*2*Math.PI/n, size=r.range(.75,1.13);
      const u=w*size*Math.cos(a), v=d*size*Math.sin(a), shoulder=r.range(.44,.86);
      const coat=Math.cos(a-phase)>.1 && r.chance(.85) ? moss : slate;
      point(x+u*shoulder,z+v*shoulder,relief*r.range(.43,.91),coat,r.range(.63,1.34));
      point(x+u,z+v,-.09,slate,.27);
      const j=top+1+i*2,k=top+1+(i+1)%n*2;
      index.push(top,k,j,j,k,k+1,j,k+1,j+1);
    }
  }
  function tuft(x:number,z:number,reed:boolean) {
    const base=field.height(x,z), root=new Vector3(x,base-.075,z);
    const height=r.range(.27,.52)*(reed?1.47:1);
    for(let j=0;j<10;j++) {
      const a=r.range(0,Math.PI*2), span=r.range(.21,.99)*height;
      const tip=new Vector3(x+span*Math.cos(a),base+height-.54*span,z+span*Math.sin(a));
      grass.blade(root,tip,a,r.range(.024,.061),r.pick(['#667636','#879347','#4e632e','#b6ab65']));
    }
    if(reed && r.chance(.59)) {
      const tip=new Vector3(x+r.range(-.14,.14),base+height,z+r.range(-.13,.13));
      grass.stem(root,tip,.017,.013,'#766539',3);
      grass.stem(tip,tip.clone().addScaledVector(tip.clone().sub(root),.19),.036,.025,'#583721',4);
    }
  }
  // Broken courses under the tower. Leave the top, the teeter ledge and
  // the approach to the gate bare. Short tufts spring from the gaps.
  for(const [x,z] of [[16.8,-153.6],[16.9,-156.3],[17.2,-159.4],[18.1,-161.1],[16.1,-162.8],[12.6,-162.9]]) {
    for(let i=0;i<17;i++) {
      const a=x+r.range(-.87,.87), b=z+r.range(-1.28,1.28), y=field.height(a,b);
      if(y<water-.22 || y>5.87 || paths.overlaps(a,b,.68)) continue;
      if(i<9) stone(a,b,r.range(.26,.83),field.normal(a,b).y<.81);
      else tuft(a,b,false);
    }
  }
  // Find the actual waterline, not the edge of a wide water triangle.
  // Each stroke runs from submerged gravel to dry ground; skipped stretches
  // leave the middle of the bay and both ways out in clear view.
  function shoal(x:number,z:number,dx:number,dz:number,count:number) {
    let lo=0, hi=1;
    if(field.height(x,z)>=water || field.height(x+dx,z+dz)<=water) return;
    for(let i=0;i<9;i++) {
      const t=(lo+hi)/2;
      if(field.height(x+t*dx,z+t*dz)<water) lo=t; else hi=t;
    }
    x+=lo*dx; z+=lo*dz;
    for(let i=0;i<count;i++) {
      const a=x+r.range(-1.19,1.19), b=z+r.range(-1.08,1.08), h=field.height(a,b)-water;
      if(h<-.26 || h>.31 || paths.overlaps(a,b,.65)) continue;
      if(i%3===1 || (count>15 && i%3===2)) tuft(a,b,true);
      else stone(a,b,i%4===0?r.range(.32,.57):r.range(.085,.28),false);
    }
  }
  for(const x of [11.7,14,16,18.3,21.6,25.5]) shoal(x,-167,0,-10,21);
  for(const z of [-153.9,-157.9,-161.3]) shoal(21,z,-5,0,15);
  for(const [x,z] of [[23,-158],[28,-162],[30,-167],[31,-173]]) shoal(x,z,7,0,10);
  const stones=new BufferGeometry().setIndex(index);
  stones.setAttribute('position',new Float32BufferAttribute(points,3));
  stones.setAttribute('color',new Float32BufferAttribute(tint,3));
  return {stones,blades:grass.finish()};
}
