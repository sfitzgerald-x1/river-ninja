import { MathUtils, Vector3, type Matrix4, type Vector4 } from 'three';
import type { CharacterView } from '../../core/contract';
import { heights, widths, StaticCover } from '../ink/staticCover';
import { caneFlex } from './bamboo';
import { Range } from './range';
import type { Stem } from './stems';

// Four cross-sections of the current stance, from shoes to hood. Test the
// union, never count the same shoulder twice through overlapping trunks.
const start=14, hold=10;

/** Estimate the unfaded silhouette, even when the actual shot is already
 * open. No GPU readback, raycast allocations or dependence on an enemy. */
export class BodyCover {
  readonly stems=new Range<Stem>(19);
  readonly boughs=new Range<Vector4>(18);
  readonly strength={value:0};
  readonly surfaces=new StaticCover(this.strength);
  snow?:(cover:BodyCover,eye:Vector3)=>void;
  readonly screens=new Range<Matrix4>(20);
  private covered=0;
  private nearTime=0;
  private closeMask=0;
  private visible=0;
  private open=false;
  private phase=0;
  private previous=new Vector3(Infinity,0,0);
  private previousEye=new Vector3(Infinity,0,0);
  private mask=0;
  private distance=0;
  private nx=0;
  private nz=0;
  private foot=0;
  private height=0;
  hits=0;

  reset() {
    this.surfaces.reset();
    this.previousEye.x=Infinity; // the next valid chase frame starts a new shot
    this.phase=this.covered=this.nearTime=this.visible=this.strength.value=this.hits=0;
    this.open=false;
  }

  // Camera-relative cylinder. At fraction t along a body ray, its lateral
  // offset and its height are both scaled by t. Evaluate a bending cane at
  // each band separately; a high fork cannot vote for the feet.
  column(x:number,y:number,z:number,h:number,r:number,bx=0,bz=0) {
    const along=x*this.nx+z*this.nz, side=x*this.nz-z*this.nx;
    if(along+r<=0 || along-r>=this.distance || Math.abs(side)>r+.24+Math.abs(bx)+Math.abs(bz)) return;
    const t=Math.max(.001,along/this.distance);
    for(let row=0;row<4;row++) {
      const dy=t*(this.foot+heights[row]*this.height)-y;
      if(dy<0 || dy>h) continue;
      const bend=bx||bz?caneFlex(h,dy-.6):0;
      const cross=side+bend*(bx*this.nz-bz*this.nx);
      const depth=along+bend*(bx*this.nx+bz*this.nz);
      if(depth+r<=0 || depth-r>=this.distance) continue;
      for(let j=0;j<4;j++) {
        const gap=cross-(2*j-3)*widths[row]*t/3;
        if(Math.abs(gap)>r) continue;
        const entry=depth-Math.sqrt(r*r-gap*gap);
        if(entry>=this.distance || 2*depth-entry<=0) continue;
        const bit=1<<(row*4+j);
        this.mask|=bit;
        if(entry<3 && entry*Math.hypot(1,(this.foot+heights[row]*this.height)/this.distance)<3) this.closeMask|=bit;
      }
    }
  }

  // Dense impressions in a low fork. Intersect the rays with each tuft,
  // not the empty space enclosed by the bounding sphere of an entire tree.
  puff(x:number,y:number,z:number,r:number) {
    const along=x*this.nx+z*this.nz, side=x*this.nz-z*this.nx;
    if(along+r<=0 || along-r>=this.distance || Math.abs(side)>r+.24) return;
    const c=x*x+y*y+z*z-r*r;
    for(let row=0;row<4;row++) {
      const dy=this.foot+heights[row]*this.height;
      for(let j=0;j<4;j++) {
        const bit=1<<(row*4+j);
        if(this.closeMask&bit) continue;
        const dx=(2*j-3)*widths[row]/3;
        const a=this.distance*this.distance+dy*dy+dx*dx;
        const b=along*this.distance+y*dy+side*dx;
        const disc=b*b-a*c;
        if(disc<0) continue;
        const half=Math.sqrt(disc);
        if(b+half<=0 || b-half>=a) continue;
        this.mask|=bit;
        if(b-half<3*Math.sqrt(a)) this.closeMask|=bit;
      }
    }
  }

  update(eye:Vector3,player:CharacterView|undefined,dt:number,warning=false,
    crowns?:{sample:(cover:BodyCover,eye:Vector3)=>void}) {
    if(!player || player.hp<=0 || player.anim==='dead' || player.phased) return this.reset();
    const p=player.pos,dx=p.x-eye.x,dz=p.z-eye.z,d=Math.hypot(dx,dz);
    const cut=this.previous.distanceToSquared(p)>9 || this.previousEye.distanceToSquared(eye)>9;
    // A paused shot holds its streak and tell override. A cut can land on
    // a frozen frame, though: sample the destination before drawing it.
    if(dt<=0 && !cut) return;
    if(d<.01 || d>16) return this.reset();
    if(cut) this.reset();
    this.previous.copy(p);
    this.previousEye.copy(eye);
    this.nx=dx/d;this.nz=dz/d;this.distance=d;
    this.foot=p.y-eye.y;this.height=player.height;
    this.surfaces.sample(eye,dx,this.foot,dz,this.height,d,Math.min(dt,.05));
    this.mask=this.surfaces.mask;
    this.closeMask=this.surfaces.near;
    this.stems.pick(eye);
    for(let i=0;i<this.stems.count;i++) {
      const s=this.stems.nearby[i];
      if(!s.active) continue;
      const m=s.transform.elements;
      this.column(m[12]-eye.x,m[13]-eye.y,m[14]-eye.z,m[5],
        .5*Math.min(s.box.max.x-s.box.min.x,s.box.max.z-s.box.min.z),s.bamboo?m[4]:0,s.bamboo?m[6]:0);
    }
    this.screens.pick(eye);
    for(let i=0;i<this.screens.count;i++) {
      // The authored crescent's opaque pads sit behind the planting axis.
      const m=this.screens.nearby[i].elements;
      this.column(m[12]-.136*m[8]-eye.x,m[13]-eye.y,m[14]-.136*m[10]-eye.z,1.18*m[5],.36*m[5]);
    }
    if(this.boughs.nearby.length) {
      this.boughs.pick(eye);
      const low=Math.min(eye.y,p.y),high=Math.max(eye.y,p.y+this.height);
      for(let i=0;i<this.boughs.count;i++) {
        const bud=this.boughs.nearby[i];
        if(bud.y-bud.w>high || bud.y+bud.w<low) continue;
        this.puff(bud.x-eye.x,bud.y-eye.y,bud.z-eye.z,bud.w);
      }
    }
    crowns?.sample(this,eye);
    this.snow?.(this,eye);
    this.hits=count(this.mask);
    // No transition between unrelated views. Seed the latch as well as
    // the fade, so the next frame cannot close a freshly cleared shot.
    if(cut && this.hits>=start) {
      this.open=true;
      this.phase=1;
    }
    // A dropped frame is not evidence of sustained cover. Once open the
    // timer belongs to the shot, not an individual trunk or instance slot.
    dt=MathUtils.clamp(dt,0,.05);
    this.covered=this.hits>=start?this.covered+dt:0;
    this.visible=this.hits<hold?this.visible+dt:0;
    this.nearTime=count(this.closeMask)>=start?this.nearTime+dt:0;
    if(this.covered>=.4-1e-6 || this.nearTime>=.15-1e-6) this.open=true;
    // Bridge a brief gap between trunks, not a persistent half-screen.
    else if(this.visible>=.25-1e-6) this.open=false;
    this.phase=MathUtils.clamp(this.phase+dt/(this.open ? .18 : -.24),0,1);
    // Bypass, don't latch: a tell must be readable from its first frame.
    this.strength.value=warning?1:MathUtils.smoothstep(this.phase,0,1);
  }
}

function count(mask:number) {
  let n=0;
  for(;mask;mask&=mask-1) n++;
  return n;
}
