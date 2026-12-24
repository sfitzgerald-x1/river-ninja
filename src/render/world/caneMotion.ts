import * as T from 'three';
import { BODY_SIZE, type CharacterView } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import type { BodyCover } from './bodyCover';
import type { forestScarf } from '../ink/forest';

type Player = Pick<CharacterView, 'pos'|'vel'|'anim'>;
type Scarf = ReturnType<typeof forestScarf.get>;
type Arrival = Pick<CharacterView,'ninjaClass'|'snowAssassin'|'summonedBy'|'shadow'|'strikeAim'|'pos'>;
const wakeRadius=1.5, hold=Math.fround(.8);

function arriving(a:Arrival) {
  return a.ninjaClass==='phantom' && a.snowAssassin && a.strikeAim && !a.shadow && a.summonedBy===undefined;
}

/** Same three simultaneous hunters as the hunt. Camera to current body only:
 * a vanished, interrupted or already landed hunter cannot leave a window. */
export function hunterSight(rays:T.Vector4[],eye:Vec3,actors:readonly CharacterView[]) {
  let count=0;
  for(const a of actors) {
    if(!arriving(a) || a.presence===0) continue;
    const x=a.pos.x-eye.x,z=a.pos.z-eye.z,d=Math.hypot(x,z);
    if(d<.01 || d>17) continue;
    // First fifth of the half-second tell. The leap restarts animProgress,
    // but the body is already clear then. No second clock during a pause.
    const weight=a.anim==='portal'||a.anim==='windup' ? T.MathUtils.smoothstep(a.animProgress,0,.2) : 1;
    rays[count++].set(x/d,z/d,d,weight);
    if(count===rays.length) break;
  }
  return count;
}
const cell=(x:number,z:number)=>Math.floor(x/4)+Math.floor(z/4)*65536;
const maxWidth=1.9, shaft=.116, bow=.12;
const omega=24;

// Work in plan: a capsule projected onto XZ conservatively clears the whole
// column at every height, even during a jump, a roll or a vertical scarf fold.
class Envelope {
  ax=0; az=0; dx=0; dz=0; inv=0; radius=0;
  set(a:Vec3,b:Vec3,r:number) {
    this.ax=a.x; this.az=a.z; this.dx=b.x-a.x; this.dz=b.z-a.z;
    this.inv=1/(this.dx*this.dx+this.dz*this.dz||1); this.radius=r;
  }
  distance(x:number,z:number) {
    x-=this.ax; z-=this.az;
    const t=T.MathUtils.clamp((x*this.dx+z*this.dz)*this.inv,0,1);
    return Math.sqrt((x-this.dx*t)**2+(z-this.dz*t)**2)-this.radius;
  }
}

/** Displaced shaft centre, permissible spray half-width and natural lean
 * per root. Only the small moving neighbourhood needs spring integration.
 * The geometry and both GPU draws share the same instance order. */
export class CaneMotion {
  readonly offset:T.InstancedBufferAttribute;
  readonly powder:T.InstancedBufferAttribute;
  private readonly arrivals:Vec3[]=[];
  private readonly bins=new Map<number,number[]>();
  private readonly active=new Set<number>();
  private readonly velocity:Float32Array;
  private readonly capsules:Envelope[]=[];
  private count=0;
  private readonly last=new T.Vector3();
  private readonly lead=new T.Vector3();
  private following=false;
  private nx=1; private nz=0;

  constructor(readonly roots:Float32Array) {
    const values=new Float32Array(roots.length);
    this.velocity=new Float32Array(roots.length/2);
    this.powder=new T.InstancedBufferAttribute(new Float32Array(roots.length/4),1).setUsage(T.DynamicDrawUsage);
    for(let i=0;i<roots.length;i+=4) {
      const key=cell(roots[i],roots[i+2]), bin=this.bins.get(key);
      if(bin) bin.push(i); else this.bins.set(key,[i]);
      values[i+2]=maxWidth; values[i+3]=1;
    }
    this.offset=new T.InstancedBufferAttribute(values,4).setUsage(T.DynamicDrawUsage);
  }

  // Same bins as the spring solver. Read displaced axes, not the row of
  // planted roots the runner has already pushed out of the way.
  sample(cover:BodyCover,eye:Vec3) {
    const o=this.offset.array,r=this.roots;
    for(let z=Math.floor((eye.z-19)/4);z<=Math.floor((eye.z+19)/4);z++)
      for(let x=Math.floor((eye.x-19)/4);x<=Math.floor((eye.x+19)/4);x++) {
        const bin=this.bins.get(x+z*65536);
        if(bin) for(const i of bin) {
          const seed=r[i+3],h=6.6+5.8*((seed*17.3)%1);
          cover.column(r[i]+o[i]-eye.x,r[i+1]-eye.y,r[i+2]+o[i+1]-eye.z,h,.054+.061*seed);
        }
      }
  }

  private include(p:Vec3) {
    for(let z=Math.floor((p.z-5)/4);z<=Math.floor((p.z+5)/4);z++)
      for(let x=Math.floor((p.x-5)/4);x<=Math.floor((p.x+5)/4);x++) {
        const bin=this.bins.get(x+z*65536);
        if(bin) for(const i of bin) this.active.add(i);
      }
  }

  private add(a:Vec3,b:Vec3,r:number) {
    (this.capsules[this.count++]??=new Envelope()).set(a,b,r);
  }

  private clearance(x:number,z:number) {
    let d=6;
    for(let i=0;i<this.count;i++) d=Math.min(d,this.capsules[i].distance(x,z));
    return d;
  }

  update(hero:Player|undefined, scarf:Scarf, dt:number, actors?:readonly Arrival[], eye?:Vec3) {
    this.count=0;
    if(hero) {
      const {pos,vel,anim}=hero, speed=Math.hypot(vel.x,vel.z);
      const radius=BODY_SIZE.player.radius+(anim==='dodge'?.58:.38);
      const step=this.last.distanceToSquared(pos);
      // A Phase step is a cut. Clear the destination now, not an invented
      // path through every intervening thicket. A held Phase still has mass.
      const sweep=this.following && step<2.5**2;
      this.add(sweep?this.last:pos,pos,radius);
      this.include(pos);
      if(sweep && step>1) this.include(this.last);
      if(speed>.25) {
        this.nx=vel.z/speed; this.nz=-vel.x/speed;
        this.lead.copy(pos).addScaledVector(vel,Math.min(.078,1.4/speed));
        this.add(pos,this.lead,radius);
      }
      this.last.copy(pos);
    }
    this.following=!!hero;
    if(scarf) {
      const p=scarf.points;
      // The visible spline rounds its control polygon. Its half width and
      // a further 12 cm are protected, including the launch imprint of Phase.
      for(let j=0;j<p.length;j++) {
        this.add(p[Math.max(0,j-1)],p[j],scarf.halfWidth+.12);
        if(j%8===0 || j===p.length-1) this.include(p[j]);
      }
    }
    // The tell opens on the burst, before the body finishes fading in.
    // Follow actual feet through the leap, never the predicted landing.
    this.arrivals.length=0;
    if(actors) for(const a of actors) {
      if(!arriving(a)) continue;
      this.arrivals.push(a.pos); this.include(a.pos);
    }
    const bodyCount=this.count;
    const t=T.MathUtils.clamp(dt,0,.1), decay=Math.exp(-omega*t);
    const out=this.offset.array, v=this.velocity;
    let first=Infinity, last=-1, shedFirst=Infinity, shedLast=-1;
    for(const i of this.active) {
      const x=this.roots[i], z=this.roots[i+2], j=i/2;
      this.count=bodyCount;
      let nearest:Vec3|undefined, best=wakeRadius*wakeRadius;
      for(const p of this.arrivals) {
        const dd=(x-p.x)**2+(z-p.z)**2;
        // Preserve the dark stand behind the body: it silhouettes white cloth.
        if(dd>=wakeRadius*wakeRadius || (eye && (x-p.x)*(p.x-eye.x)+(z-p.z)*(p.z-eye.z)>0)) continue;
        // Include all overlapping arrivals in the same clearance solve.
        this.add(p,p,1.1);
        if(dd<best) { best=dd; nearest=p; }
      }
      const slot=i/4, age=this.powder.getX(slot);
      // One spill per disturbance, then slowly reveal the remaining snow.
      const nextAge=Math.fround(nearest?Math.min(hold,(age>hold?0:age)+t):
        age===0 || age+t>=1.6?0:age+t);
      if(nextAge!==age) {
        this.powder.setX(slot,nextAge);
        shedFirst=Math.min(shedFirst,slot);shedLast=Math.max(shedLast,slot);
      }
      const d=this.clearance(x,z);
      // The entire shaft fits in this envelope: 11.5 cm radius, plus
      // 12 cm of additional bow. Fold sprays around their attached node.
      const pressure=Math.max(0,shaft+bow+.16-d);
      let ax=0,az=0;
      if(pressure) {
        let nx=this.nx,nz=this.nz;
        // Split across the view, not down its axis in front of the chest.
        if(nearest && eye) {
          const rx=nearest.z-eye.z,rz=eye.x-nearest.x,len=Math.hypot(rx,rz);
          if(len>.001) { nx=rx/len;nz=rz/len; }
        }
        const centre=nearest??hero?.pos;
        let dot=centre ? (x-centre.x)*nx+(z-centre.z)*nz : 0;
        if(Math.abs(dot)<.1) dot=out[i]*nx+out[i+1]*nz;
        const side=dot ? Math.sign(dot) : this.roots[i+3]<.5 ? -1 : 1;
        ax=nx*side; az=nz*side;
      }
      // Exact critical response. Clamp residual velocity when unloaded so
      // neither axis can overshoot rest and flutter back through the scarf.
      let dx=out[i], dz=out[i+1];
      for(let k=0;k<2;k++) {
        const a=out[i+k], target=(k?az:ax)*pressure;
        const speed=pressure?v[j+k]:T.MathUtils.clamp(v[j+k],Math.min(0,-omega*a),Math.max(0,-omega*a));
        const b=(speed+omega*(a-target))*t;
        const next=Math.fround(target+(a-target+b)*decay);
        v[j+k]=(speed-omega*b)*decay;
        if(k) dz=next; else dx=next;
      }
      if(!pressure && dx*dx+dz*dz<1e-7) dx=dz=v[j]=v[j+1]=0;
      // Never wait for a spring to catch up. March to the first free point
      // on the stable travel side. A folded scarf can cross the ray twice;
      // retest the union rather than pushing against only its nearest point.
      let room=this.clearance(x+dx,z+dz);
      if(room<shaft+bow) {
        if(!pressure) { dx=dz=0; room=d; }
        else {
          do {
            const push=Math.max(.04,shaft+bow+.01-room);
            dx=Math.fround(dx+push*ax); dz=Math.fround(dz+push*az);
            room=this.clearance(x+dx,z+dz);
          } while(room<shaft+bow);
        }
        v[j]=v[j+1]=0;
      }
      // Up to 1.10 m of natural lean at the tip. Reserve room before
      // restoring the spray, even when only its outside leaves approach.
      const lean=T.MathUtils.smoothstep(room,maxWidth+bow,maxWidth+bow+1.1);
      const width=Math.fround(Math.min(maxWidth,room-bow-1.1*lean));
      if(!dx && !dz && lean===1 && !nextAge) this.active.delete(i);
      // Compare at attribute precision. Unchanged rest widths (notably 1.9)
      // otherwise dirty the whole interval even while the scene is paused.
      if(out[i]===dx && out[i+1]===dz && out[i+2]===width && out[i+3]===Math.fround(lean)) continue;
      this.offset.setXYZW(i/4,dx,dz,width,lean);
      first=Math.min(first,i); last=Math.max(last,i);
    }
    if(shedLast>=shedFirst) {
      const range=this.powder.updateRanges[0];
      if(range) {
        shedLast=Math.max(shedLast,range.start+range.count-1);shedFirst=Math.min(shedFirst,range.start);
      }
      this.powder.clearUpdateRanges();this.powder.addUpdateRange(shedFirst,shedLast-shedFirst+1);
      this.powder.needsUpdate=true;
    }
    if(last>=first) {
      // One contiguous update. Retain dirty data until the next draw, even
      // if the entire forest was culled while the previous stems settled.
      const range=this.offset.updateRanges[0];
      if(range) {last=Math.max(last,range.start+range.count-4);first=Math.min(first,range.start);}
      this.offset.clearUpdateRanges(); this.offset.addUpdateRange(first,last+4-first);
      this.offset.needsUpdate=true;
    }
  }
}
