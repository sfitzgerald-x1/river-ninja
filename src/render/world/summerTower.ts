import type { Solid } from '../../core/contract';
import { WatchBrush, type Point } from './watchBrush';
import { summerStone } from './summerStone';
import { summerTree } from './summerTree';
import { growth } from './summerGrowth';
import { fallenGrowth, fallenPart, fallenStone, fallenTag } from './summerFallen';

// A broad warm lip, rooted deep in the mortar: only the upper face
// carries the highlight. No posts or brackets below the hold.
function foothold(b:WatchBrush,s:Solid) {
  const {min:a,max:d}=s.box,w=d.x-a.x,l=d.z-a.z,x=(a.x+d.x)/2,z=(a.z+d.z)/2;
  const ring=(y:number,q:number):Point[]=>[[-1,-.74],[-1,.68],[-.81,1],[.67,1],[1,.76],[1,-.86],[.7,-1],[-.74,-1]].map(([u,v])=>[x+u*w*q*.5,y,z+v*l*q*.5]);
  const lip=ring(d.y-.068,1.07);
  b.prism('#737469',ring(a.y-.032,.9),lip,1,'base');
  b.prism('#c5b386',lip,ring(d.y,.99),1,'top');
}

// Follow the local tangent at each narrow collision stone instead of
// drawing the axis-aligned corners all the way around the parapet.
function merlon(b:WatchBrush,s:Solid,top:Solid) {
  const {min,max}=s.box,x=(min.x+max.x)/2,z=(min.z+max.z)/2;
  const a=Math.atan2(x-(top.box.max.x+top.box.min.x)/2,z-(top.box.max.z+top.box.min.z)/2);
  // Bias the coping outwards to leave the inner 12 m unobstructed.
  const p=(u:number,y:number):Point=>[x+Math.cos(a)*u+.041*Math.sin(a),y,z-Math.sin(a)*u+.041*Math.cos(a)];
  const edge=Math.sin(x*9+z*17),lip=max.y+.032*edge;
  const c=edge>.5?'#8e8c81':'#939485';
  b.beam(c,p(-.105,(min.y+lip)/2),p(.105,(min.y+lip)/2),.19,lip-min.y);
  b.beam('#aca99a',p(-.103,lip-.019),p(.103,lip-.019),.21,.053);
}

// A cap of moss on the surviving left parapet. Anchor only to real stones;
// trailing leaves may spill below the parapet, never across the climb.
function crownIvy(b:WatchBrush,drum:Solid,walls:readonly Solid[],goal:number) {
  const {min,max}=drum.box,r=(max.x-min.x)/2,x=min.x+r,z=min.z+r;
  let root=0,high=0;
  for(const s of walls) if(s.tag==='summer-tower-battlement') {
    const {min:a,max:c}=s.box,angle=Math.atan2((a.x+c.x)/2-x,(a.z+c.z)/2-z);
    if(Math.abs(angle-goal)<Math.abs(root-goal)) {root=angle;high=c.y;}
  }
  if(Math.abs(root-goal)>.25) return;
  const wall=(u:number,y:number,d:number):Point=>{
    const a=root+u/r;
    return [x+(r+d-.055)*Math.sin(a),high+y-2,z+(r+d-.055)*Math.cos(a)];
  };
  growth(b,wall,0,2.2,1.56);
  for(let i=0;i<11;i++) {
    const u=b.random.range(-.68,.68),y=2+b.random.range(.012,.05);
    b.face('#788d43',1,wall(u-.18,y,-.14),wall(u-.13,y,.09),wall(u+.19,y,.12),wall(u+.17,y,-.11));
  }
}

/** All coordinates come from the lifted cylinders and their actual grip
 * stones. Leave the other garden ledges to the pagoda and door painters. */
export function summerTower(s:Solid,walls:readonly Solid[],ground:number) {
  const drums=walls.filter(q=>q.tag==='summer-tower').sort((a,b)=>a.box.max.y-b.box.max.y);
  if(drums.length!==3) return;
  const b=new WatchBrush(true);
  switch(s.tag) {
    case 'summer-tower': {
      const breaks=walls.filter(q=>q.tag===fallenTag && q.box.max.y>s.box.min.y && q.box.max.y<s.box.max.y && fallenPart(q).kind==='landing');
      summerStone(b,s,drums.indexOf(s),ground,breaks);
      if(s===drums[2]) {
        crownIvy(b,s,walls,-2.36);
        crownIvy(b,s,walls,-1.17);
      }
      break;
    }
    case fallenTag: {
      fallenStone(b,s);
      fallenGrowth(b,s);
      break;
    }
    case 'summer-tower-tree':summerTree(b,s);break;
    case 'summer-tower-battlement':merlon(b,s,drums[2]);break;
    case 'garden-ledge': {
      const {min,max}=s.box,{min:a,max:d}=drums[0].box;
      if(s.material!=='stone'||min.x<a.x-1||max.x>d.x+1||min.z<a.z-1||max.z>d.z+1) return;
      foothold(b,s);break;
    }
    default:return;
  }
  return b.geometry();
}
