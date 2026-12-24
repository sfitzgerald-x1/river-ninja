import type { River, Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { riverSampleInto } from '../../core/physics';
import type { Heightfield } from '../../core/terrain';

const step=.4, tau=2*Math.PI;
export type Point={x:number;z:number};
const sq=(x:number,z:number)=>x*x+z*z;

/** Bake a swim lane once. A centre may enter a cell only when both it and
 * its eight neighbours are wet: even a turning 60 cm fish clears the edge.
 * Test the bed, not just the water strip (islands, and ice paint on land). */
export function swimLane(r:River,terrain:Heightfield,solids:readonly Solid[]) {
  const y=r.surfaceY[0],d=terrain.data;
  let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
  for(let i=0;i<r.points.length;i++) {
    const {x,y:z}=r.points[i],w=r.widths[i]/2;
    x0=Math.min(x0,x-w); z0=Math.min(z0,z-w); x1=Math.max(x1,x+w); z1=Math.max(z1,z+w);
  }
  const cols=Math.ceil((x1-x0)/step)+1, rows=Math.ceil((z1-z0)/step)+1;
  const wet=new Uint8Array(cols*rows),safe=new Uint8Array(wet.length);
  const sample={dist:0,halfWidth:0,surfaceY:0,along:0};
  for(let j=0;j<rows;j++) for(let i=0;i<cols;i++) {
    const x=x0+i*step,z=z0+j*step;
    if(terrain.height(x,z)>y-.16) continue;
    const v=Math.round((z-d.originZ)/d.cellSize)*d.cols+Math.round((x-d.originX)/d.cellSize);
    if(d.paint?.[v]===5) continue;
    const hit=riverSampleInto(r,x,z,sample);
    if(hit && hit.dist<hit.halfWidth-.12) wet[j*cols+i]=1;
  }
  const bridges=new Map<number,{left:number;right:number;near:number;far:number}>();
  for(const {box:{min,max},tag,group} of solids) {
    if(max.x<x0||min.x>x1||max.z<z0||min.z>z1||max.y<y-.24||min.y>y+4) continue;
    if((tag==='bridge'||tag==='pond-slab')&&group!==undefined) {
      const span=bridges.get(group)??{left:min.x,right:max.x,near:min.z,far:max.z};
      span.left=Math.min(span.left,min.x); span.right=Math.max(span.right,max.x);
      span.near=Math.min(span.near,min.z); span.far=Math.max(span.far,max.z);
      bridges.set(group,span);
    }
    if(min.y>y+.08) continue;
    // Round outwards so a post narrower than a cell cannot be missed.
    const i=Math.max(0,Math.floor((min.x-x0)/step)),end=Math.min(cols,Math.ceil((max.x-x0)/step)+1);
    for(let j=Math.max(0,Math.floor((min.z-z0)/step));j<rows && j<=Math.ceil((max.z-z0)/step);j++)
      wet.fill(0,j*cols+i,j*cols+end);
  }
  for(let j=1;j<rows-1;j++) for(let i=1;i<cols-1;i++) {
    const k=j*cols+i;
    if(wet[k]&&wet[k-1]&&wet[k+1]&&wet[k-cols]&&wet[k-cols-1]&&wet[k-cols+1]&&wet[k+cols]&&wet[k+cols-1]&&wet[k+cols+1]) safe[k]=1;
  }
  function open(x:number,z:number) {
    const i=Math.round((x-x0)/step),j=Math.round((z-z0)/step);
    return i>0&&i<cols-1&&safe[j*cols+i]===1;
  }
  const homes:Point[]=[];
  function seed(x:number,z:number,spacing:number,room:number) {
    if(!open(x,z)||homes.some(p=>sq(x-p.x,z-p.z)<spacing*spacing)) return;
    for(let i=0;i<8;i++) if(!open(x+room*Math.cos(i*tau/8),z+room*Math.sin(i*tau/8))) return;
    homes.push({x,z});
  }
  // Favour the first places a walker can look straight down. Elsewhere
  // distribute small families around the water's own centreline.
  for(const b of bridges.values()) {
    const x=(b.left+b.right)/2,z=(b.near+b.far)/2;
    for(const side of [-1,1]) {
      if(b.right-b.left<b.far-b.near) seed(x+side*((b.right-b.left)/2+2.17),z,6,1.15);
      else seed(x,z+side*((b.far-b.near)/2+2.17),6,1.15);
    }
  }
  for(const p of r.points) seed(p.x,p.y,12,1.4);
  for(let j=2;j<rows;j+=5) for(let i=2;i<cols;i+=5) seed(x0+i*step,z0+j*step,13,1.25);
  if(!homes.length) for(let k=0;k<safe.length&&!homes.length;k++) if(safe[k]) seed(x0+(k%cols)*step,z0+Math.floor(k/cols)*step,1,.46);
  return {open,homes,x0,z0,x1,z1,y};
}

type Lane=ReturnType<typeof swimLane>;
export class Shoal {
  readonly fish;
  private clock=0;
  private dart=0;
  private away=0;
  private quiet=0;
  constructor(readonly lane:Lane, readonly home:Point, rng:Rng) {
    const n=rng.int(5,8),start=rng.range(0,tau);
    this.fish=Array.from({length:n},(_,i)=>{
      const a=start+tau*i/n,r=rng.range(.58,1.38);
      let x=home.x+Math.cos(a)*r,z=home.z+Math.sin(a)*r*.81;
      if(!lane.open(x,z)) { x=home.x+.28*Math.cos(a); z=home.z+.28*Math.sin(a); }
      return {x,z,angle:a+1.2,offset:a,spread:0,radius:r, speed:rng.range(.19,.34), size:i===0?.6:rng.range(.29,.57),
        pigment:[0,2,1,3,0,2,1,0][i]+rng.next()*.95,phase:rng.range(0,tau),
        ring:1,rx:x,rz:z,nextRise:rng.range(1,19)+i};
    });
  }
  near(x:number,z:number,r:number) { return sq(x-this.home.x,z-this.home.z)<r*r; }
  scare(x:number,z:number,r:number) {
    if(this.quiet>0 || !this.near(x,z,r+3)) return;
    if(!this.fish.some(f=>sq(x-f.x,z-f.z)<r*r)) return;
    this.away=Math.atan2(this.home.z-z,this.home.x-x);
    // Fan to the side each fish is already on rather than crossing tails.
    for(const f of this.fish) {
      const side=Math.cos(this.away)*(f.z-z)-Math.sin(this.away)*(f.x-x);
      f.spread=.78*Math.max(-1,Math.min(1,side));
    }
    this.dart=1; this.quiet=1.25;
  }
  get rush() { return this.dart; }
  swim(dt:number) {
    const p=this.home,can=this.lane.open;
    this.clock+=dt; this.quiet-=dt;
    const rush=this.dart=Math.max(0,this.dart-dt*.83);
    if(rush>0) {
      const speed=5*dt*rush;
      for(const turn of [0,.85,-.85,1.55,-1.55]) {
        const a=this.away+turn,x=p.x+speed*Math.cos(a),z=p.z+speed*Math.sin(a);
        if(can(x,z)&&can(x+.6*Math.cos(a),z+.6*Math.sin(a))) { p.x=x;p.z=z;this.away=a;break; }
      }
    }
    for(const f of this.fish) {
      const orbit=f.offset+this.clock*.26+.17*Math.sin(f.offset+this.clock*.72);
      const dx=p.x+f.radius*Math.cos(orbit)-f.x,dz=p.z+.82*f.radius*Math.sin(orbit)-f.z;
      const a=rush>.22 ? this.away+f.spread : Math.atan2(dz,dx);
      const turn=(rush>.22?17:2.3)*dt;
      f.angle+=Math.max(-turn,Math.min(turn,Math.atan2(Math.sin(a-f.angle),Math.cos(a-f.angle))));
      const speed=dt*(f.speed+(.18*Math.min(2,sq(dx,dz)))+rush*(4.1+f.radius));
      let vx=Math.cos(f.angle),vz=Math.sin(f.angle);
      if(!can(f.x+vx*.29,f.z+vz*.29)) {
        for(const t of [1,-1,1.9,-1.9,Math.PI]) {
          const u=Math.cos(f.angle+t),v=Math.sin(f.angle+t);
          if(can(f.x+u*.29,f.z+v*.29)) { f.angle+=t; vx=u;vz=v;break; }
        }
      }
      if(can(f.x+vx*speed,f.z+vz*speed)) { f.x+=vx*speed; f.z+=vz*speed; }
      f.phase+=dt*(4.7+f.radius+19*rush);
      f.ring=Math.min(1,f.ring+dt*.83);
      if(this.clock>f.nextRise) {
        f.nextRise+=14+f.radius*6;
        if(!rush) { f.rx=f.x+vx*f.size*.39; f.rz=f.z+vz*f.size*.39; f.ring=0; }
      }
    }
  }
}
