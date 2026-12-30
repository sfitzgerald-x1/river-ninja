import type { Solid } from '../../core/contract';
import { GARDEN_PLAN } from '../../world/journey/palace/gardenPlan';
import { WatchBrush, type Point, turn } from './watchBrush';

// Metres from the top of the solid cylinder. The archers are on the
// terraces below it. Keep the first elbows out over the breach (+X,+Z).
type Knot = [x:number, y:number, z:number, radius:number];
// Ash and umber rather than the high-red timber tint of the ramparts.
const bark = ['#393433','#584f43','#463e39','#796b59','#51483f'];

/** One continuous fluted stroke per limb. Carry the seam through the crooks
 * so that bark follows the grain, and bury each fork in its parent stroke. */
function limb(b:WatchBrush,origin:Point,path:Knot[],sides=8) {
  let prev:Point[]=[];
  const angle=b.random.range(0,turn);
  const grain=Array.from({length:sides},(_,j)=>bark[(j*3+Math.floor(j/4))%bark.length]);
  // A fixed transverse vector keeps adjacent rings from rolling over.
  const dx=path[path.length-1][0]-path[0][0],dz=path[path.length-1][2]-path[0][2];
  const a=Math.atan2(dz,dx),u=Math.cos(a),v=Math.sin(a);
  for(const [i,[x,y,z,r]] of path.entries()) {
    const p=path[Math.max(0,i-1)],q=path[Math.min(path.length-1,i+1)];
    const tilt=Math.atan2((q[0]-p[0])*u+(q[2]-p[2])*v,q[1]-p[1]);
    const ring:Point[]=Array.from({length:sides},(_,j)=>{
      const t=turn*(j+(j%3===1?-.38:0))/sides+angle+.11*i+.072*Math.sin(j*3+i);
      const toe=sides===18 && i===0 && j%4===0 ? .058 : 0;
      const w=Math.min(r*(1+.055*Math.sin(8*j+.3*i)+.026*Math.cos(3*j-i))+toe,
        sides===18 && i===0 ? r/1.05+.14 : Infinity);
      const along=w*Math.cos(t)*Math.cos(tilt),across=w*Math.sin(t);
      return [origin[0]+x+along*u-across*v,origin[1]+y-w*Math.cos(t)*Math.sin(tilt),origin[2]+z+along*v+across*u];
    });
    if(i) for(let j=0;j<sides;j++) {
      const k=(j+1)%sides;
      b.face(j%3===0?'#282525':grain[j],b.random.range(.81,1.15),prev[j],ring[j],ring[k],prev[k]);
    }
    prev=ring;
  }
}

// The encounter reserves a box for the needles (tower.crown): 3.6–6.6 m
// above the solid, not a place where the sorcerer can hover or charge.
// Leave air between the two low wings, the back tier and the rising leader.
const pads:Knot[]=[
  [-1.55,4.34,3.54,1.93], [.63,4.48,3.69,1.68], [-3.53,4.56,1.72,1.54],
  [3.78,4.37,-1.83,1.81], [2.96,4.48,-3.51,1.67], [.85,4.32,-3.98,1.47],
  [4.06,5.02,1.02,1.64], [2.47,5.28,2.62,1.88],
  [-3.63,5.22,-.82,1.66], [-2.59,5.52,-2.59,1.91], [-.73,5.26,-2.95,1.64],
  [2.17,5.45,-.74,2.02], [-1.2,5.62,1.04,1.94], [.32,5.91,-.41,2.05],
  [-3.36,4.32,3.59,1.98], [4.18,4.39,-3.78,1.58],
  [-2.18,4.87,.05,1.73], [.52,4.67,-1.82,1.8],
];

export function summerTree(b:WatchBrush,s:Solid) {
  const {min,max}=s.box,r=(max.x-min.x)/2;
  const o:Point=[min.x+r,max.y,min.z+r];
  // Match the column all the way up the climb. Above the battlement
  // the same ridges turn into a twisting leader, with no cut end at y=0.
  limb(b,o,[[0,min.y-max.y-.05,0,r*1.05],[.015,-7.9,0,r],[0,-6.2,.036,r*.98],[-.04,-4.3,.01,r*.97],
    [0,-2.4,-.04,r*.97],[.04,-1.3,.015,r*.95],[.04,-.5,.06,r*.9],[.08,.26,.08,r*.84],
    [.36,1.1,.17,.62],[.68,1.89,.08,.49],[.73,2.6,-.22,.42],[.5,3.53,-.54,.33],
    [-.05,4.12,-.38,.26],[-.23,5.04,-.26,.18],[.32,5.91,-.41,.08]],18);
  const fork=(...knots:Knot[])=>limb(b,o,knots);
  fork([.06,.12,.09,.53],[.17,1.03,.86,.46],[.06,1.64,1.49,.37],[-.46,2.38,1.98,.32],[-1.39,3.01,2.32,.245],[-1.76,3.61,2.7,.18],[-1.55,4.34,3.54,.09]);
  fork([-.43,2.36,1.94,.245],[.3,2.92,2.8,.17],[.65,3.34,3,.14],[.63,4.48,3.69,.07]);
  fork([-1.38,3.02,2.32,.22],[-2.87,3.48,1.97,.13],[-3.53,4.56,1.72,.065]);
  fork([.35,.9,.08,.43],[1.15,1.61,-.29,.36],[1.62,2.21,-1.03,.31],[2.45,2.65,-1.72,.24],[3.31,3.04,-1.8,.18],[3.78,4.37,-1.83,.08]);
  fork([2.41,2.64,-1.72,.19],[2.47,3.25,-2.79,.14],[2.96,4.48,-3.51,.07]);
  fork([1.62,2.2,-1,.21],[1.24,2.91,-2.58,.16],[.94,3.09,-3.27,.11],[.85,4.32,-3.98,.065]);
  fork([.71,2.48,-.13,.29],[1.61,3.12,.51,.235],[2.39,3.38,1.18,.18],[3.57,4.09,1.03,.125],[4.06,5.02,1.02,.06]);
  fork([2.31,3.4,1.12,.16],[2.08,4.39,1.87,.105],[2.47,5.28,2.62,.07]);
  fork([.57,3.23,-.46,.26],[-.72,3.66,-1.05,.215],[-1.96,4.01,-1.05,.17],[-3.12,4.42,-1.01,.12],[-3.63,5.22,-.82,.055]);
  fork([-1.92,4,-1.06,.16],[-2.46,4.72,-1.79,.12],[-2.59,5.52,-2.59,.066]);
  fork([-.64,3.65,-1,.17],[-.83,4.17,-2.4,.12],[-.73,5.26,-2.95,.07]);
  fork([.5,3.45,-.54,.22],[1.65,4.35,-.7,.14],[2.17,5.45,-.74,.055]);
  fork([-.05,4.1,-.38,.2],[-.96,4.74,.14,.135],[-1.2,5.62,1.04,.06]);
  fork([-2.86,3.48,1.97,.13],[-3.06,3.76,2.92,.085],[-3.36,4.32,3.59,.05]);
  fork([3.29,3.04,-1.8,.14],[3.55,3.54,-3.01,.09],[4.18,4.39,-3.78,.06]);
  for(const pad of pads) cloud(b,o,pad,10);
}

/** Irregular domes: dark skirt, turned rim, then a lighter crest. */
export function cloud(b:WatchBrush,o:Point,[x,y,z,w]:Knot,n:number) {
  const d=w*.86,h=Math.min(.68,w*.53),a=b.random.range(0,turn);
  const p=(t:number,r:number,k:number):Point=>[o[0]+x+w*r*Math.cos(t),o[1]+y+h*k,o[2]+z+d*r*Math.sin(t)];
  const ring=(r:number,k:number)=>Array.from({length:n},(_,j)=>p(a+j*turn/n,r*b.random.range(.85,1.05),k+b.random.range(-.16,.14)));
  const skirt=ring(.61,-.62),rim=ring(1,-.1),sun=ring(.68,.57);
  const c=b.random.pick(['#4c693b','#426038','#506e3d','#41623b']);
  for(let j=0;j<n;j++) {
    const k=(j+1)%n;
    b.face('#324831',1,skirt[j],skirt[k],p(0,0,-.88));
    b.face(c,.66,skirt[j],rim[j],rim[k],skirt[k]);
    b.face(c,b.random.range(.91,1.19),rim[j],sun[j],sun[k],rim[k]);
    b.face('#749043',b.random.range(.91,1.24),sun[j],p(a,.1,.99),sun[k]);
  }
}

/** Small knots of needles share the garden's near-only detail batch. */
export function summerNeedles(s:Solid) {
  const {min,max}=s.box,b=new WatchBrush(true);
  const o:Point=[(min.x+max.x)/2,max.y,(min.z+max.z)/2];
  const {crown:{rect},trunk:{at:[cx,cz]}}=GARDEN_PLAN.tower;
  for(const [x,y,z,w] of pads) for(let j=0;j<9;j++) {
    const a=turn*j/9+b.random.range(-.15,.15);
    const u=Math.cos(a),v=Math.sin(a),d=b.random.range(.78,.94)*w;
    const px=x+d*u,pz=z+d*.86*v,py=y+b.random.range(-.31,.24);
    // Shorten only the outermost tips, rather than cutting a straight
    // edge at the flight box. The longest tip reaches 1.3 times size.
    const room=Math.min(cx+px-rect.x0,rect.x1-cx-px,cz+pz-rect.z0,rect.z1-cz-pz);
    const size=Math.min(b.random.range(.39,.65),(room-.03)/1.3);
    cloud(b,o,[px,py,pz,size],5);
    // Broken brush tips catch light on the edge of each scallop.
    const tip=(r:number,h:number,t:number):Point=>[o[0]+px+size*(r*u-t*v),o[1]+py+h,o[2]+pz+size*(r*v+t*u)];
    for(const side of [-1,1]) {
      const h=b.random.range(-.12,.08);
      b.face(side===1?'#89a34f':'#53753a',1,tip(.28,h,-.18),tip(.7,h+.16,.34*side),tip(1.18,h+.035,.54*side),tip(.62,h-.05,.04));
    }
  }
  return b.geometry();
}
