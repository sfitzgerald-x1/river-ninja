import * as T from 'three';
import { branchBrush } from './sprig';

// A single low fork and its skirt share one placement. Local +Z faces
// the trail or the middle of a clearing; 0.1 model units ≈ one metre.
export const sakuraFork = .25;

export function sakura(seed:number, wall:boolean,tufts?:T.Vector4[]) {
  const {rng,turn,up,radial,stroke,tuft:paint,finish}=branchBrush(seed,true);
  // Keep the dense centre of each spray above the root carpet. Shared by
  // all trees of the same cultivar; no second geometry or texture lookup.
  function tuft(tip:T.Vector3,a:number,size:number,count:number,flat:number,broken:boolean) {
    if(tip.y>.1) tufts?.push(new T.Vector4(tip.x,tip.y,tip.z,.8*size));
    paint(tip,a,size,count,flat,broken);
  }
  const root=new T.Vector3(0,sakuraFork,0);
  const knot=radial(turn).multiplyScalar(.035); knot.y=.36;
  const peak=radial(turn+1).multiplyScalar(.068); peak.y=.565+(seed%3)*.035;
  stroke([root,knot,peak],.022,true);

  // A higher leader, then an uneven lower fan. Leave the front of a
  // fighting ground open below the arch; the back can weep to eye height.
  const count=wall ? 9 : 7;
  for(let i=0;i<count+5;i++) {
    const low=i<count;
    const a=turn+i*2*Math.PI/(low?count:5)+rng.range(-.16,.16);
    const dir=radial(a), side=radial(a+Math.PI/2);
    const front=!wall && dir.z>.05;
    const length=low ? rng.range(.16,.227)*(wall?1.1:1) : rng.range(.095,.161);
    const tip=dir.clone().multiplyScalar(length);
    tip.y=(low ? front ? .383 : wall ? .282 : .315 : .468)+rng.range(-.022,.045);
    const start=low ? root : knot;
    const elbow=start.clone().lerp(tip,.43).addScaledVector(side,.026).addScaledVector(up,.044);
    stroke([start,elbow,tip],low ? .014 : .009);
    tuft(tip,a,rng.range(.085,.104)*(wall?1.1:1),low?91:73,1,true);
    if(low) {
      const bud=tip.clone().addScaledVector(side,.059).addScaledVector(up,front ? .014 : wall ? -.093 : -.072);
      tuft(bud,a+.82,wall ? .079 : .064,56,.94,true);
    }
  }
  tuft(peak,turn,.114,106,1,true);

  // Root sprays run along the row, not round the trunk like a necklace.
  // Overlap a flattened drift and a smaller tuft, leaving dark wood visible
  // from the trail. Wall trees fill in behind and below those drifts.
  for(const sign of [-1,1]) {
    const foot=new T.Vector3(sign*rng.range(.096,.146),rng.range(.023,.046),rng.range(-.043,.015));
    const a=rng.range(-.24,.24);
    tuft(foot,a,rng.range(.083,.116),83,rng.range(.38,.56),true);
    const eddy=foot.clone().add(new T.Vector3(.055*sign,.034,-.033));
    tuft(eddy,a+.6,rng.range(.052,.081),51,.72,true);
    if(wall) {
      eddy.add(new T.Vector3(-.092*sign,.031,-.033));
      tuft(eddy,a-.6,.104,85,.91,true);
    }
  }
  return finish();
}
