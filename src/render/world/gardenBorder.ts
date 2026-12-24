import { BufferGeometry, Color, Float32BufferAttribute, Vector3 as V } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Fall, Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { gardenBole } from './gardenSpecimens';
import { Strokes } from './trees';

/** The garden's living tree profile on its side. Keep the flutes and twist,
 * opening up the top of the section into a broad, old mossy tread. */
export function fallenBole(top:number) {
  const {from:[x,z],to:[u,v],wide}=plan.border.trunk;
  const length=Math.hypot(u-x,v-z),a=Math.atan2(u-x,v-z);
  const bole=gardenBole(372,wide/2,2.2,new V(),false),{position:p,color:c}=bole.attributes;
  bole.computeBoundingBox();
  const height=bole.boundingBox!.max.y;
  const rng=new Rng(782),brush=new Strokes(true,rng);
  const moss=new Color(),bark=new Color();
  for(let i=0;i<p.count;i++) {
    const t=p.getY(i)/height,angle=Math.atan2(p.getZ(i),p.getX(i));
    const side=Math.cos(angle),up=Math.sin(angle);
    const r=(.493-.047*t+.014*Math.sin(20*angle+7*t))*wide;
    const h=up>.37?-.018-.052*side*side:-.19+.313*up;
    p.setXYZ(i,side*r,h,t*length);
    if(up>.12&&rng.next()+up>.77) {
      moss.set(rng.pick(['#4f732e','#80a43e','#6a8b3e']));
      bark.fromBufferAttribute(c,i).lerp(moss,.49+up*.46);c.setXYZ(i,bark.r,bark.g,bark.b);
    }
  }
  // Rotating the section onto Z exchanged up and depth. Reverse winding.
  const ix=bole.index!;
  for(let j=0;j<ix.count;j+=3) {
    const a=ix.getX(j);ix.setX(j,ix.getX(j+1));ix.setX(j+1,a);
  }
  for(const end of [0,length]) {
    const sign=end?1:-1,point=(k:number)=>new V(0,-.251,end+sign*k);
    for(const [i,colour] of ['#3a271f','#876141','#69452e','#9e7045','#533826'].entries()) {
      const rad=.245-i*.048;
      brush.stem(point(-.2),point(.007*i-.47*rad),rad,rad,colour,12);
    }
  }
  for(let i=0;i<150;i++) {
    const q=rng.range(.08,length-.08),side=rng.pick([-1,1]);
    const toe=new V(side*rng.range(.19,.38),-.059,q),r=rng.range(.025,.074);
    brush.stem(toe,toe.clone().setY(r*.56),r,r*.79,rng.pick(['#52752f','#869d43','#99af45']),5);
    if(i%3===0) for(const k of [-1,1]) brush.blade(toe,toe.clone().add(new V(side*.091,.145,k*.052)),k,.026,'#84a74a');
  }
  const layer=brush.finish();layer.deleteAttribute('uv');
  const g=mergeGeometries([bole,layer])!;
  bole.dispose();layer.dispose();
  return g.rotateY(a).translate(x,top,z);
}

// A rock face split into basalt ribs. The crest and both shoulders close
// the top; one seam on the western face supplies the head of the stream.
export function springRock({box:{min,max}}:Solid) {
  const xyz:number[]=[],rgb:number[]=[],indices:number[]=[],r=new Rng(481);
  const span=max.z-min.z,depth=max.x-min.x,high=max.y-min.y;
  const vertex=(x:number,y:number,z:number,tint:string,t:number)=>{
    const c=new Color(tint);xyz.push(x,y,z);rgb.push(c.r*t,c.g*t,c.b*t);
  };
  const cols=Math.max(3,Math.round(span/.38));
  for(let j=0;j<cols;j++) {
    const x=j/cols,width=span/cols,face=high>3&&j>0&&j<cols-1;
    const offset=face?.045:r.range(-.096,.063);
    const bevel=face?.06:Math.min(.18,width*.41);
    const edge=min.z+x*span,top=max.y-r.range(-.044,.068),base=xyz.length/3;
    const stone=r.pick(['#585a54','#777568','#545c59','#686659']);
    const levels=[min.y,min.y+high*r.range(.37,.67),top-r.range(.17,.35),top];
    for(let k=0;k<4;k++) {
      const y=levels[k],d=k===3?bevel:0,over=k===3?.018:-.025;
      for(const [i,[dx,dz]] of [[offset+d,over],[offset+d,width-over],[depth-d,width-over],[depth-d,over]].entries()) {
        const m=k===3||k===2&&r.next()<.66;
        const dzEdge=(j===0&&!(i===1||i===2)?1:j===cols-1&&(i===1||i===2)?-1:0);
        vertex(min.x+dx+(i<2?r.range(-.025,.025):0),y+(k===0?0:r.range(-.052,.03)),edge+dz+dzEdge*(d+r.range(-.055,.06)),m?r.pick(['#6c8a43','#87a344','#4f7239']):stone,r.range(.65,1.23));
        if(k) {
          const p=base+4*k+i,q=base+4*k+(i+1)%4;
          indices.push(p-4,q-4,p,p,q-4,q);
        }
      }
    }
    indices.push(base+12,base+13,base+14,base+14,base+15,base+12);
  }
  const g=new BufferGeometry();g.setAttribute('position',new Float32BufferAttribute(xyz,3));
  g.setAttribute('color',new Float32BufferAttribute(rgb,3));g.setIndex(indices);
  const tufts=new Strokes(true,r);
  for(let i=0;i<Math.ceil(span*7);i++) {
    const z=r.range(min.z+.085,max.z-.085),y=max.y-r.range(.015,.089);
    const x=min.x+r.range(.08,.21),start=new V(x,y,z);
    if(high>3&&Math.abs(z-(min.z+max.z)*.5)<1.03) continue;
    for(let k=0;k<6;k++) {
      const a=r.range(0,6.28);
      tufts.blade(start,start.clone().add(new V(.12*Math.cos(a),r.range(.06,.144),.14*Math.sin(a))),a,.033,r.pick(['#587f2e','#9eaf42','#768e36']));
    }
  }
  const tips=tufts.finish();tips.deleteAttribute('uv');tips.deleteAttribute('normal');
  const rock=mergeGeometries([g,tips])!;
  tips.dispose();g.dispose();return rock;
}

/** Use the Journey's own animated fall and mist, not a new water material.
 * The small lateral skew follows the brook and prevents a 2 m cliff shelf. */
export function borderFall({box:{min,max}}:Solid):Fall {
  const x=min.x,z=(min.z+max.z)/2,drop=plan.border.cascade.high+plan.floor-plan.border.surface;
  return {lip:{x:x+.065,y:max.y-.04,z},foot:{x:x-.12,y:max.y-drop,z:z+.025},dir:{x:-1,z:0},halfWidth:1.01,drop:drop-.04,leg:4};
}
