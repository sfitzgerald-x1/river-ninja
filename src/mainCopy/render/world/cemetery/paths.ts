import { CatmullRomCurve3,Vector3 } from 'three';
import { CEMETERY_DATA } from '../../../world/journey/cemetery.data';
import { Brush,moss,maple,tau } from './brush';

// The study's six connected trails: the stair entrance, two openings off
// the court lane, and the smaller passages between the west and south rows.
const trails=[
  [[20.15,481.48],[19.9,485.1],[17.72,488.6],[19.4,492.5],[20.72,496],[19.15,499.7],[18.85,502.48],[21.29,505.11],[21.28,508.8],[18.32,513.2],[18.97,517.55],[17.27,520.47]],
  [[25.95,500.4],[23.78,501.7],[21.67,503.58],[17.9,503.1],[15.62,505.4],[13.14,506.1],[10.24,504.36],[9.19,499.5],[9.6,495.4],[6.38,492.63],[1.1,490.64],[-4.54,491.7],[-8.17,494.29],[-11.93,493.76]],
  [[25.93,510.1],[21.6,508.75],[14.66,510.04],[9.82,512.5],[5.37,511.64],[1.72,513.1],[-.28,515.63],[-3.28,517.86],[-9.36,519.1]],
  [[9.94,504.22],[6.1,502.47],[3.26,499.31],[-.67,498.87],[-3.08,495.41],[-3.66,491.43],[-5.71,488.5]],
  [[3.72,499.73],[3.22,505.1],[1.59,508.45],[1.6,512.95]],
  [[25.93,488.16],[20.83,489.44],[17.98,488.66],[14.41,489.06],[9.55,491.8],[6.52,492.7]],
];

export function paving(p:Brush) {
  const r=p.random,points:Vector3[]=[];
  for(const path of trails) {
    const line=new CatmullRomCurve3(path.map(([x,z])=>new Vector3(x,0,z)));
    const count=Math.round(line.getLength()/.81);
    for(let i=0;i<=count;i++) {
      const pt=line.getPointAt(i/count),t=line.getTangentAt(i/count);
      if(points.some(other=>other.distanceToSquared(pt)<.69**2)) continue;
      const {x,z}=pt,yaw=Math.atan2(t.x,t.z)+r.range(-.07,.07);
      const w=r.range(1.15,1.55),d=r.range(.55,.744);
      if(x+Math.abs(Math.cos(yaw))*w*.5+Math.abs(Math.sin(yaw))*d*.5>26.44) continue;
      points.push(pt);
      p.block(x,z,w,d,-.19,r.range(.046,.065),r.pick(['#aba698','#a29684','#958e86','#887f78','#817f7c']),yaw,true);
      if(r.chance(.52) && x<25.35 && z>482.15) {
        const s=r.pick([.87,-.84]);
        p.tuft(x+t.z*s,z-t.x*s,.23,r.pick(moss));
      }
    }
  }
  // Coppiced maple on the clearings left by the seeded rocks and trees.
  // The old western grove is now small clumps, below the marker tops;
  // keep their centres off the open trails and out of the fixed stones.
  for(const [x,z] of [[-4.9,487.65],[-3.6,494],[-4.4,501.7],[3.1,496.9],[5.3,493.4],
    [5.3,497.3],[9.2,490.6],[11,497.6],[6.6,503.5],[18.7,501.4],[21,488],[22.6,513]]) {
    for(let j=0;j<9;j++) {
      const X=x+r.range(-1.4,1.4),Z=z+r.range(-1.7,1.7);
      if(Z<487 || points.some(pt=>(pt.x-X)**2+(pt.z-Z)**2<1.04) ||
          CEMETERY_DATA.haka.some(([a,b])=>Math.abs(a-X)<.9 && Math.abs(b-Z)<.85)) continue;
      const foot=new Vector3(X,p.field.height(X,Z)-.17,Z),h=r.range(.43,.91);
      p.tuft(X,Z,h,r.pick(moss),.16);
      for(let i=0;i<6;i++) {
        const a=tau*i/6;
        const tip=foot.clone().addScaledVector(new Vector3(.41*Math.cos(a),r.range(.72,1.23),.41*Math.sin(a)),h);
        p.stem(foot,tip,.039,.014,'#3c2524',3);
        p.spray(tip,h*r.range(.32,.64),r.pick(maple));
      }
    }
  }
  // Uncollided courses below step height read as worn, buried sills.
  for(const [x,z,,rise,w,d] of CEMETERY_DATA.walls) if(rise<=.4)
    p.block(x,z,w-.015,d-.015,-.18,.074,r.pick(moss),0,true);
}

/** Reclaim the ground cleared around each individual solid. Scatter stays
 * close to the moved feet, not the uncorrected positions on the sketch. */
export function verge(p:Brush,x:number,z:number,radius:number) {
  const r=p.random;
  const margin=Math.min(x+13.5,26.45-x,z-481,522-z);
  p.tuft(x,z,Math.min(radius*1.5,margin/1.15),'#555649',.135);
  for(let j=0;j<3;j++) {
    const a=r.range(0,tau),s=r.range(.81,1.55)*radius;
    const X=x+s*Math.cos(a),Z=z+s*Math.sin(a);
    if(X>25.8||X< -12.8||Z<481.69||Z>521.3) continue;
    p.tuft(X,Z,r.range(.24,.58),r.pick(moss),r.range(.08,.16));
    if(j===0) for(let i=0;i<5;i++) {
      const dx=r.range(-.24,.24),dz=r.range(-.24,.24);
      const base=new Vector3(X+dx,p.field.height(X+dx,Z+dz)-.071,Z+dz);
      const tip=base.clone().add(new Vector3(dx,r.range(.19,.48),dz));
      p.stem(base,tip,.028,.006,'#544231',3);
      if(i<2 && X<25.5 && Z>482 && Z<521) p.spray(tip,r.range(.11,.24),r.pick(maple));
    }
    for(let i=0;i<7;i++) p.leaf(X+r.range(-.45,.45),Z+r.range(-.45,.45),r.range(.057,.17));
  }
}
