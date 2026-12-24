import { CatmullRomCurve3, Vector3, Vector4 } from 'three';
import type { BigTree } from '../../world/journey/palace/gardenLayouts';
import { branchBrush } from './sprig';

// Hand-set scaffolds. Knots are world X,Z with heights relative to the
// garden floor. The two long limbs come back OVER the western walk and
// weep on its seal side. Nothing new stands in the fighting ground.
type Knot=[x:number,y:number,z:number];
interface Scaffold { x:number; z:number; reach:number; arms:Knot[][] }
const limbs:Scaffold[]=[
  {x:50.5,z:872.9,reach:10,arms:[
    [[50.3,5.1,872.6],[48.6,7.75,871.9],[46.2,6.65,870.1],[44.6,4.43,869.4],[42.7,4.08,867.7]],
    [[50.4,4.4,873.7],[49.1,7.82,874.2],[47.8,7.55,874.6],[45.7,4.54,873.95],[43.5,3.58,873.38]],
  ]},
  {x:43.6,z:890.1,reach:11,arms:[
    [[44.4,4.1,888.1],[44.1,5.35,885.7],[44.6,4.73,883.7],[44.3,3.88,881.5],[43.8,3.32,880.3]],
    [[43.45,4.2,888.2],[42.3,5.45,885.2],[41.7,5.6,883.3],[40.3,5.13,881.7],[39.7,4.08,880.05]],
  ]},
  {x:57.6,z:881.4,reach:4,arms:[
    [[57,4.72,881.6],[56.3,6.9,881.1],[54.1,7.38,881.1],[52,6.4,880.8],[50.5,5.62,880.9]],
    [[58.2,4.9,881.8],[59.2,6.15,881.5],[59.4,7.55,880.3],[61.2,7.95,880.32],[62.5,7.28,879.69]],
  ]},
  {x:63.6,z:881.2,reach:3,arms:[
    [[63.3,5,881],[64,6.8,881],[64.8,7.7,880.9],[65.1,8.34,880.05],[65.2,7.12,879.49]],
  ]},
  {x:79.5,z:881.5,reach:4,arms:[
    [[79,4.6,881.6],[78.4,6.4,881.1],[77.7,7.5,880.3],[76.6,7.97,879.99],[75.4,7.6,879.55]],
  ]},
  {x:66.2,z:864.9,reach:10,arms:[
    [[66.4,5.5,865.7],[65.8,7.35,868.6],[65.9,8.18,870.7],[65.2,8.25,872.3],[64.7,7.46,874.16]],
  ]},
  {x:70.3,z:878.5,reach:6,arms:[
    [[70.7,9.1,877.6],[69.9,10.98,876.1],[68.3,11.31,874.7],[66.5,11.62,874.2],[64.7,10.95,874.5]],
    [[70,8.9,879],[69.6,11.2,879.4],[67.5,11.39,879.2],[66.2,11.41,879.6],[64.6,11.33,879.9]],
  ]},
];
// Record only the dense centre of each spray over the walk. The air
// between neighbouring sprays must not count towards the body trigger.
export function boughBrush(seed:number,sprays:Vector4[]) {
  const brush=branchBrush(seed,true);
  return {...brush,tuft:(tip:Vector3,a:number,size:number,count:number,flat:number)=>{
    // Same footprint as the maze cherries. `flat` compresses the vertical
    // scatter, not the width of the stamps across a horizontal sightline.
    sprays.push(new Vector4(tip.x,tip.y,tip.z,.8*size));
    brush.tuft(tip,a,size,count,flat);
  }};
}

export function hangingCherry(t:BigTree,root:number,sprays:Vector4[]) {
  if(t.season!=='spring') return;
  const graft=limbs.find(p=>p.x===t.x&&p.z===t.z);
  if(!graft) return;
  const {stroke,tuft,rng,finish}=boughBrush(t.seed+118,sprays);
  for(const arm of graft.arms) {
    const spine=[new Vector3(0,root-.09,0),...arm.map(([x,y,z])=>new Vector3(x-t.x,y,z-t.z))];
    stroke(spine,graft.reach>5?.245:.175,true);
    const curve=new CatmullRomCurve3(spine);
    // Alternate side forks; finish with two progressively smaller, hanging
    // clusters. Leave windows between clumps, not one opaque pink arch.
    for(let j=0;j<9;j++) {
      const k=.45+.066*j,base=curve.getPoint(k),tangent=curve.getTangent(k);
      const side=new Vector3(-tangent.z,0,tangent.x).normalize().multiplyScalar(j%2?1:-1);
      const bud=base.clone().addScaledVector(side,rng.range(.38,1.04));
      bud.y+=rng.range(-.18,.52);
      const elbow=base.clone().lerp(bud,.51);elbow.y+=.22;
      const tip=bud.clone().addScaledVector(side,.37);tip.y-=rng.range(.27,.58);
      stroke([base,elbow,bud,tip],.049);
      const a=Math.atan2(side.z,side.x),size=rng.range(.91,1.33)*(j===8?.83:1);
      tuft(bud,a,size,69,.77);tuft(tip,a+.61,size*.64,44,.86);
    }
  }
  return finish();
}
