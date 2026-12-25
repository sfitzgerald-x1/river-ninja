import * as T from 'three';
import { Rng } from '../../core/math';

// Both the valley scions and the full maze cherries use the same bark
// strokes and the kit's two-triangle leaf / blossom cutouts.
export function branchBrush(seed:number, cherry:boolean, summer=false, knotsOnly=summer) {
  const rng=new Rng(seed), turn=rng.range(0,Math.PI*2);
  const wood:number[]=[], grain:number[]=[], bark:number[]=[];
  const leaves:number[]=[], stamp:number[]=[], lift:number[]=[], petals:number[]=[];
  const up=new T.Vector3(0,1,0);
  const radial=(a:number)=>new T.Vector3(Math.cos(a),0,Math.sin(a));

  // Sweep a taper along the brush stroke. The first ring is buried inside
  // the parent, and the last in the spray, including at the far pose.
  function stroke(points:T.Vector3[],radius:number,root=false) {
    // Static garden crowns can use the same knot spacing as summer
    // stands without thinning their leaf stamps or advancing the RNG.
    if(!knotsOnly) points=new T.CatmullRomCurve3(points).getPoints((points.length-1)*3);
    const axis=points.at(-1)!.clone().sub(points[0]).normalize();
    const cross=axis.cross(Math.abs(axis.y)>.94 ? radial(turn) : up).normalize();
    for(let j=0;j<points.length;j++) {
      const tangent=root && j===0 ? up :
        points[Math.min(points.length-1,j+1)].clone().sub(points[Math.max(0,j-1)]).normalize();
      const v=tangent.clone().cross(cross).normalize(), u=v.clone().cross(tangent);
      const t=j/(points.length-1), r=radius*(1-.89*t);
      const start=wood.length/3;
      for(let i=0;i<6;i++) {
        const a=i*Math.PI/3;
        const p=points[j].clone().addScaledVector(u,r*Math.cos(a)).addScaledVector(v,r*Math.sin(a));
        wood.push(p.x,p.y,p.z);grain.push(i/6,t);
        const k=start+i, next=start+(i+1)%6;
        if(j) bark.push(k-6,next-6,k,k,next-6,next);
      }
    }
  }

  // Scatter small, independently tilted impressions of the kit cutout in
  // ellipsoidal tufts. Grade each tuft in its own frame, not by the height
  // of the entire tree, so even the lowest spray has a pale sunward ridge.
  function tuft(tip:T.Vector3,a:number,size:number,count:number, flat=1, broken=false) {
    const out=radial(a), side=radial(a+Math.PI/2), bias=rng.range(-.075,.075);
    for(let i=0;i<count;i++) {
      const angle=rng.range(0,6.283), y=rng.range(-1,1), span=Math.sqrt(1-y*y)*Math.cbrt(rng.next());
      const x=span*Math.cos(angle), z=span*Math.sin(angle);
      const center=tip.clone().addScaledVector(out,size*x).addScaledVector(side,size*z*.81);
      center.y+=size*(.79*y+.18*x)*flat;
      // Short, uneven impressions round the player. Keep the real cutout
      // but narrow and skew its sides rather than magnifying round petals.
      const width=broken ? Math.min(.048,size*.74)*rng.range(.6,1) : size*rng.range(.36,.71)*(cherry ? 1 : summer ? 2.16 : 1.19);
      const u=radial(rng.range(0,6.283)).multiplyScalar(width);
      const v=u.clone().cross(up).applyAxisAngle(u.clone().normalize(),rng.range(-1.57,1.57));
      // One broader print in five, after drawing the same random numbers
      // so later branches still grow in their original directions.
      if(summer && i%5) continue;
      // Roll the square too; parallel edges read as long comb marks on
      // a sheared side graft. Keep this independent of the branch RNG.
      const roll=i*2.4, normal=u.clone().cross(v).normalize();
      u.applyAxisAngle(normal,roll);v.applyAxisAngle(normal,roll);
      if(broken) v.multiplyScalar(rng.range(.54,.94));
      const k=leaves.length/3;
      for(let j=0;j<4;j++) {
        const s=j%2,t=j>>1;
        const p=center.clone().addScaledVector(u,s-.5).addScaledVector(v,t-.5);
        if(broken) p.addScaledVector(u,rng.range(-.15,.15));
        leaves.push(p.x,p.y,p.z);stamp.push(s,t);
        lift.push(.51+bias+.55*(p.y-tip.y)/(size*flat)+.11*x);
      }
      petals.push(k,k+1,k+2,k+2,k+1,k+3);
    }
  }

  function geometry(xyz:number[],uv:number[],indices:number[]) {
    const g=new T.BufferGeometry().setIndex(indices);
    g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    g.computeVertexNormals();g.computeBoundingSphere();
    return g;
  }
  function finish() {
    const leaf=geometry(leaves,stamp,petals);
    leaf.setAttribute('sprayLight',new T.Float32BufferAttribute(lift,1));
    return {leaf,branch:geometry(wood,grain,bark)};
  }
  return {rng,turn,up,radial,stroke,tuft,wood,finish};
}

// One graft in the kit's normalized coordinate system. Leave space
// between its limbs for the sky and the neighbouring scions.
export function sprig(seed:number, cherry:boolean, summer=false, knotsOnly=summer) {
  const {rng,turn,up,radial,stroke,tuft,wood,finish}=branchBrush(seed,cherry,summer,knotsOnly);
  const spine=[new T.Vector3(0,.405,0)];
  for(let i=1;i<=6;i++) {
    const knot=radial(turn+.37*i).multiplyScalar(.034*Math.sin(1.38*i)+.009*i);
    knot.y=.405+i*.084;
    spine.push(knot);
  }
  stroke(spine,.0165,true);
  for(let i=0;i<5;i++) {
    const a=turn+i*2.4+rng.range(-.32,.32), dir=radial(a), side=radial(a+1.57);
    const start=spine[1+Math.floor(i*.75)], reach=rng.range(.158,.232)*(1-.082*i);
    const tip=dir.clone().multiplyScalar(reach);
    tip.y=.662+.041*i+rng.range(-.026,.026);
    const elbow=start.clone().lerp(tip,.31).addScaledVector(side,.031).addScaledVector(up,.022);
    const wrist=start.clone().lerp(tip,.71).addScaledVector(side,-.016).addScaledVector(up,-.021);
    stroke([start,elbow,wrist,tip],.009-.0009*i);
    const bud=wrist.clone().addScaledVector(side,rng.range(.065,.098)).addScaledVector(up,.053);
    stroke(summer ? [wrist,bud] : [wrist,wrist.clone().lerp(bud,.47).addScaledVector(dir,.018),bud],.004);
    tuft(tip,a,rng.range(.073,.094),78);
    tuft(bud,a+1.1,rng.range(.045,.063),39);
  }
  tuft(spine[6],turn,.098,105);
  // Bring each scaffold out of the fork in two strokes instead of three
  // straight, overlapping poles. Keep the collar buried in the bole and
  // return to the original branch before reaching any blossom sprays.
  for(let k=0;k<wood.length;k+=3) {
    const t=T.MathUtils.clamp((wood[k+1]-.405)/.151,0,1);
    const bend=.009*Math.sin(t*Math.PI)**2;
    const taper=.55+.45*T.MathUtils.smoothstep(t,0,.41);
    wood[k]=wood[k]*taper+Math.cos(turn)*bend;
    wood[k+2]=wood[k+2]*taper+Math.sin(turn)*bend;
  }
  return finish();
}
