import * as T from 'three';
import type { Decor, Level } from '../../core/contract';
import { nibPass } from '../ink/nib';
import type { WalkingPaths } from './paths';
import { groundLimit } from './treeFit';
import { sprig } from './sprig';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { readForest } from './nature';

type Kit=Awaited<ReturnType<typeof readForest>>;
interface FirSite {x:number; y:number; z:number; h:number; dx:number; dz:number; ledge:boolean}
import { CRAG_HILL, hillY, onCrag, stones } from './cragHill';
import { crownBank, gateWood, plantBanks, snowSeams, windowBank } from './hillsideWood';
import { Rng } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
import { createInkMaterial } from '../ink/material';

// Read once on load. The meter can force desktop detail on touch with
// ?woods=1; ?woods=0 still gives the unmodified hills on any device.
export function woodsMode(search=globalThis.location?.search,coarse=globalThis.matchMedia?.('(pointer: coarse)').matches,
  visit:()=>Pick<Storage,'getItem'|'setItem'|'removeItem'>=()=>sessionStorage) {
  // New run reloads without query parameters. Keep either explicit choice
  // in this tab, as with ?stats. ?woods=auto restores the device default.
  let override=new URLSearchParams(search).get('woods');
  const key='rn-woods';
  try {
    const store=visit();
    if(override===null)override=store.getItem(key);
    else if(override==='0'||override==='1')store.setItem(key,override);
    else store.removeItem(key);
  } catch { /* Storage denied: the address still works for this load. */ }
  return override==='0'?'off':override==='1'||!coarse?'full':'light';
}

// One loaded brush tip, not a tree image. Overlapping daubs leave a dark,
// connected centre and a broken fringe. The white gutter carries the wood.
function stipple() {
  const r=new Rng(997),pixels=new Uint8Array(256*256*4);
  for(let row=0;row<256;row++) pixels.fill(255,row*1024,row*1024+96);
  // Several separate sprays per fold: an irregular rim of little islands
  // around the central pool, instead of one house-sized pointed leaf.
  for(let j=0;j<1980;j++) {
    const tuft=j%33,angle=tuft*2.4,radius=Math.sqrt(tuft/33);
    const a=j*2.37,d=Math.sqrt(r.next()),span=33-11*radius;
    const x=149+Math.cos(angle)*radius*83+span*Math.cos(a)*d;
    const y=128+Math.sin(angle)*radius*96+span*Math.sin(a)*d;
    const s=r.range(.48,1)*(9-5*d),light=r.range(.55,1)*(.78+.22*Math.cos(angle)),tilt=r.range(-.56,.56);
    for(let v=Math.max(0,Math.floor(y-s));v<=Math.min(255,y+s);v++) for(let u=Math.floor(x-1.6*s);u<=x+1.6*s;u++) {
      const f=((u-x+(v-y)*tilt)**2+.85*(v-y)**2)/(s*s);
      if(f>=1||u>255)continue;
      const i=4*(256*v+u),shade=light*(1-.41*f)*255;
      pixels[i]=pixels[i+1]=pixels[i+2]=shade;pixels[i+3]=255;
    }
  }
  const stamp=new T.DataTexture(pixels,256,256);
  stamp.generateMipmaps=true;stamp.minFilter=T.LinearMipmapLinearFilter;stamp.magFilter=T.LinearFilter;stamp.needsUpdate=true;
  return stamp;
}

// Small leaf prints within a branch tip. Sparse outer flecks and pools
// of several leaves inside; no straight, cut edge on the six-sided fans.
function spray() {
  const pixels=new Uint8Array(256*256*4),r=new Rng(3160);
  for(let i=0;i<146;i++) {
    const a=i*2.4,rad=90*Math.pow(r.next(),.69),x=128+rad*Math.cos(a),y=128+rad*Math.sin(a);
    const tone=r.range(.21,.83);
    for(let j=0;j<31;j++) {
      const d=r.next()*25,px=x+d*Math.cos(j*2.4),py=y+d*Math.sin(j*2.4),s=r.range(1.4,4.3);
      const lean=r.range(-.96,.96),value=255*r.range(.71,1.2)*tone;
      for(let v=Math.floor(py-s);v<=py+s;v++)for(let u=Math.floor(px-2*s);u<=px+2*s;u++) {
        if(((u-px)+(v-py)*lean)**2+1.7*(v-py)**2>s*s)continue;
        const b=(v*256+u)*4;pixels[b]=value;pixels[b+3]=255;
      }
    }
  }
  const map=new T.DataTexture(pixels,256,256);
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;map.generateMipmaps=true;map.needsUpdate=true;
  return map;
}

const pine=[0x254844,0x315541,0x193d3b,0x385543];
const spring=[0xef94a0,0xfdb0af,0xd58593,0xffcfc7];
const maple=[0xb43220,0xc94425,0xe66d23,0xe19a2d,0x9c2621];
const hardwood=[0x547355,0x728e51,0x476d4e,0x8d9c55,0x336052];
const tau=Math.PI*2;

class Stand {
  constructor(private terrain:Heightfield,private light=false) {}
  private xyz:number[]=[];
  private color:number[]=[];
  private uv:number[]=[];
  private tris:number[]=[];
  private tint=new T.Color();
  private wash:number[]=[];
  private sunlight=0;
  private pt(x:number,y:number,z:number,light:number,u=.04,v=.04) {
    this.xyz.push(x,y,z);this.uv.push(u,v);this.wash.push(this.sunlight);
    this.color.push(this.tint.r*light,this.tint.g*light,this.tint.b*light);
  }
  // Three-sided timber, the root buried on the low side of the bank.
  private stem(x:number,y:number,z:number,dx:number,h:number,dz:number,w:number,col=0x3e392f) {
    const b=this.xyz.length/3;this.tint.setHex(col);
    const foot=Math.min(y,groundLimit(this.terrain,x-w,x+w,z-w,z+w,false)-.12);
    for(let i=0;i<3;i++) {
      const a=i*tau/3,c=w*Math.cos(a),s=w*Math.sin(a),k=b+i*2,n=b+(i+1)%3*2;
      this.pt(x+c,foot,z+s,.4);this.pt(x+dx+c*.22,y+h,z+dz+s*.22,1);
      this.tris.push(k,k+1,n,n,k+1,n+1);
    }
  }
  // A tapered sweep through the elbow of a limb. The first ring lives
  // inside the leader and the last is buried in its own crown.
  private sweep(start:T.Vector3,elbow:T.Vector3,end:T.Vector3,radius:number,collar=.17) {
    const up=new T.Vector3(0,1,0),axis=end.clone().sub(start).normalize();
    const u=axis.clone().cross(Math.abs(axis.y)>.95?new T.Vector3(1,0,0):up).normalize();
    const v=u.clone().cross(axis),p=new T.Vector3();
    this.tint.setHex(0x382321);this.sunlight=1;
    for(const [j,knot] of [start,elbow,end].entries()) {
      const base=this.xyz.length/3,w=radius*[1,.76,collar][j];
      for(let i=0;i<3;i++) {
        const a=i*tau/3,k=base+i,n=base+(i+1)%3;
        p.copy(knot).addScaledVector(u,w*Math.cos(a)).addScaledVector(v,w*Math.sin(a));
        this.pt(p.x,p.y,p.z,.56+.27*j);
        if(j)this.tris.push(k-3,n-3,k,k,n-3,n);
      }
    }
  }
  // A single short twig, from inside the fork into the leaf mass. No
  // second stroke back down the same trunk for each of its three tips.
  private twig(start:T.Vector3,tip:T.Vector3,w:number) {
    this.sunlight=1;this.tint.setHex(0x382321);
    const k=this.xyz.length/3,angle=Math.atan2(tip.z-start.z,tip.x-start.x);
    this.pt(tip.x,tip.y,tip.z,1);
    for(let i=0;i<3;i++) {
      const a=i*tau/3,r=w*Math.cos(a);
      this.pt(start.x+r*Math.sin(angle),start.y+w*Math.sin(a),start.z-r*Math.cos(angle),.76);
      this.tris.push(k,k+i+1,k+(i+1)%3+1);
    }
  }
  // Overlapping, bowed sprays wrap each branch tip. Every spray rolls
  // independently; light is measured from the centre of the whole tuft.
  private tuft(r:Rng,tip:T.Vector3,size:number,flat:number,ink:number,lit:number,count:number) {
    this.tint.setHex(ink);
    const spin=r.next()*tau;
    for(let i=0;i<count;i++) {
      const a=spin+2.4*i,c=Math.cos(a),s=Math.sin(a),tilt=(i%3-1)*.96+r.range(-.32,.32);
      const rise=Math.sin(tilt),out=Math.cos(tilt),base=this.xyz.length/3;
      const offset=i===0?0:r.range(.12,.44),roll=r.next()*tau;
      for(let j=-1;j<6;j++) {
        const angle=roll+j*tau/6,span=j<0?0:r.range(.8,1.23);
        const u=span*Math.cos(angle),v=span*Math.sin(angle);
        const x=offset+out*u-(j<0?.38:0)*rise,y=rise*u+(j<0?.38:0)*out;
        this.sunlight=Math.round(T.MathUtils.clamp(116+lit+107*y+19*(s*x+c*v)+r.range(-14,14),4,255));
        this.pt(tip.x+size*(c*x-s*v),tip.y+flat*size*y,tip.z+size*(s*x+c*v),1,
          .58+.42*(j<0?0:Math.cos(angle)),.5+.5*(j<0?0:Math.sin(angle)));
        if(j>=0)this.tris.push(base,base+j+1,base+(j+1)%6+1);
      }
    }
  }
  // Graft the valley's own fork and leaf clusters onto the slope bole.
  // Bake both into the bank in tree space so there's no new draw or LOD.
  private forks?:ReturnType<typeof sprig>[];
  private graft(r:Rng,bend:T.Vector3,h:number,w:number,ink:number,hanging:boolean) {
    const forks=this.forks??=Array.from({length:6},(_,i)=>sprig(268+i,false,true));
    const {leaf,branch}=r.pick(forks),a=r.next()*tau;
    const c=w*Math.cos(a)*(hanging?4.85:6.05),s=w*Math.sin(a)*(hanging?4.85:6.05);
    for(const g of [branch,leaf]) {
      const {position:p,uv,sprayLight}=g.attributes;
      this.tint.setHex(g===leaf?ink:0x382321);
      for(let j=0;j<p.count;j+=g===leaf?1:2) {
        // Keep three samples per six-sided ring and three sprays in four.
        if(g===leaf&&j%16>=12)continue;
        const rise=p.getY(j)-.405,dx=p.getX(j)*c-p.getZ(j)*s,dz=p.getZ(j)*c+p.getX(j)*s;
        const b=this.xyz.length/3;
        if(g===leaf) {
          this.sunlight=Math.round(T.MathUtils.clamp(255*(sprayLight.getX(j)+.39*(rise-.38)),4,255));
          if(j%4===0)this.tris.push(b,b+1,b+2,b+2,b+1,b+3);
        } else {
          this.sunlight=1;
          if(uv.getY(j)>0) {
            const n=j%6===4?b-2:b+1;
            this.tris.push(b-3,n-3,b,b,n-3,n);
          }
        }
        // Turn the two wind-bent crowns out from the cliff, preserving
        // depth even as seen from beneath the watch gallery.
        this.pt(bend.x+(hanging?.22*dx-rise*h*1.54:dx),bend.y+(hanging?.93*dx+rise*h*.38:rise*h*1.62),bend.z+dz,1,
          g===leaf?.16+.84*uv.getX(j):.04,g===leaf?uv.getY(j):.04);
      }
    }
    this.sunlight=0;
  }
  tree(r:Rng,x:number,y:number,z:number,h:number,w:number,ink:number,cedar:boolean,hanging=false,sapling=false) {
    const down=this.terrain.normal(x,z),spin=tau*r.next();
    const lean=h*(cedar?.09:hanging?.55:r.range(.16,.33));
    const root=new T.Vector3(x-down.x,y-2,z-down.z);
    // The uphill end of even a leaning trunk cuts into the rock, rather
    // than ending at a sample of the smoothed height field.
    root.y=Math.min(root.y,groundLimit(this.terrain,root.x-.55,root.x+.55,root.z-.55,root.z+.55,false)-.65);
    const bend=new T.Vector3(x+down.x*lean*.74,y+h*(hanging?.05:r.range(.23,.38)),z+down.z*lean*.74);
    bend.z+=Math.sin(spin+.9)*w*.29;
    if(sapling) {
      const fork=bend.clone().add(new T.Vector3(down.x*.6,h*.33,down.z*.6));
      this.sweep(root,bend,fork,h*.04,.36);
      for(let i=0;i<4;i++) {
        const a=spin+i*2.4,tip=fork.clone();
        if(i<3) {
          tip.add(new T.Vector3(w*.56*Math.cos(a),h*r.range(-.13,.03),w*.56*Math.sin(a)));
          this.twig(fork,tip,h*.024);
        } else tip.y+=.17*h;
        this.tuft(r,tip,w*.72,.86,ink,i*14-21,3);
      }
      this.sunlight=0;
      return;
    }
    if(!cedar) {
      if(z>500&&z<530&&x>126&&y<80)this.ledge(x,y,z,down.x,down.z,w*.41);
      const elbow=root.clone().lerp(bend,.5).add(new T.Vector3(.25,0,.29*Math.cos(spin)));
      this.sweep(root,elbow,bend,h*(hanging?.061:.037),.76);
      // Splayed roots grip the near rock either side of the bole. Carry
      // the taper through the face, even across a crease in the wall.
      if(z>470&&x>110)for(const sign of [-1,1]) {
        const end=new T.Vector3(x-down.z*sign*1.12,y-.5,z+down.x*sign*1.12);
        end.y=Math.min(end.y,this.terrain.height(end.x,end.z)-.65);
        const start=elbow.clone().lerp(bend,.36);
        this.sweep(start,start.clone().lerp(end,.54).addScaledVector(new T.Vector3(down.x,0,down.z),.48),end,.023*h);
      }
      this.graft(r,bend,h,w,ink,hanging);
      return;
    }
    const top=new T.Vector3(x+down.x*lean+.26*w*Math.cos(spin),y+h*.9,z+down.z*lean+.26*w*Math.sin(spin));
    this.sweep(root,bend,top,h*.032);
    w*=1.48;
    for(let j=0;j<10;j++) {
      const t=j/10,a=spin+2.4*j+r.range(-.31,.31),dir=new T.Vector3(Math.cos(a),0,Math.sin(a));
      const start=bend.clone().lerp(top,t);
      const tip=start.clone().addScaledVector(dir,w*.54*(1-.7*t));
      tip.y=y+h*(.3+.67*t+r.range(-.066,.066));
      const wrist=start.clone().lerp(tip,.52);wrist.y-=.043*h;
      this.sweep(start,wrist,tip,h*.009*(1-.45*t));
      this.tuft(r,tip,w*.79*(1-.63*t),.73,0x214359,55*t-26,3);
    }
    this.tuft(r,top,w*.31,1.9,0x214359,32,4);
    this.sunlight=0;
  }
  // Low, shaded sprays grow from the same fissure as the young tree.
  // They ground the first line of trunks against the pale morning haze.
  brushwood(r:Rng,x:number,y:number,z:number,w:number) {
    const n=this.terrain.normal(x,z),size=w*.94;
    const tip=new T.Vector3(x+n.x*size*.46,y+size*.16,z+n.z*size*.46);
    this.tuft(r,tip,size,1.17,0x405839,-77,6);
    this.sunlight=0;
  }
  // Alternate four-sided caps with cheaper two-sided folds. Both carry
  // the same brush impression; neither is a flat camera-facing card.
  private fold=false;
  private dab(x:number,y:number,z:number,a:number,w:number,h:number,rise:number,light:number,brush=false) {
    const b=this.xyz.length/3,c=Math.cos(a),s=Math.sin(a);
    light*=1+.22*s-.11*c;
    this.fold=brush||!this.fold;
    if(this.fold)this.tris.push(b,b+1,b+2,b+2,b+3,b);
    else this.pt(x,y+.77*h,z,light,.58,.5);
    for(let i=0;i<4;i++) {
      const p=i<2?-1:1,q=i===1||i===2?1:-1;
      const lift=this.fold&&i%2===0?.62*h:0;
      this.pt(x+p*c*w-q*s*w*.82,y+p*rise+q*h*.44+lift,z+p*s*w+q*c*w*.82,light*(q<0?.53:1.56),p<0?.16:1,q<0?0:1);
      if(!this.fold)this.tris.push(b,b+1+i,b+1+(i+1)%4);
    }
  }
  // The slope is too steep to see these stands from underneath. A dark,
  // closed core holds the shadow between sprays, even viewed end-on.
  private mass(r:Rng,x:number,y:number,z:number,w:number,h:number,col:number,light:number) {
    this.tint.setHex(col);
    const base=this.xyz.length/3,turn=r.range(0,tau);
    this.pt(x,y-h,z,light*.34);
    this.pt(x+.08*w,y+h,z,light*1.26);
    const sides=this.light?4:6;
    for(let j=0;j<sides;j++) {
      const a=turn+j*tau/sides,span=w*r.range(.85,1.12);
      this.pt(x+Math.cos(a)*span,y+r.range(-.25,.25)*h,z+Math.sin(a)*span,light*r.range(.58,.88));
      const i=base+2+j,k=base+2+(j+1)%sides;
      this.tris.push(base,i,k,base+1,k,i);
    }
  }
  // Let foliage on the lower shoulder grow into the feet of taller trees.
  // The dark part is one volume per clump; smaller ink folds catch light
  // only around the outside. No separate material, shadow or collision.
  copse(r:Rng,x:number,y:number,z:number,w:number,col:number,frost:number) {
    const h=w*r.range(.65,.9),cy=y+.54*h,turn=r.next()*tau;
    this.mass(r,x,cy+.32*h,z,w*.76,h*.58,col,.66);
    const count=this.light?5:9;
    for(let j=0;j<count;j++) {
      const a=turn+j*2.4,t=j/count,d=w*(.82-.58*t),span=r.range(.45,.73)*w;
      this.tint.setHex(t>.68&&r.next()<frost?0xc4d0cf:col);
      this.dab(x+Math.cos(a)*d,cy+h*(t-.14),z+Math.sin(a)*d,a,span,.75*h,-.24*h,.65+1.27*t,this.light);
    }
  }
  // Near shelves get a whole tree; on the skyline three connected
  // crests and one common foot stand for a clump. Each form has a
  // closed shadow core, even from the side or directly underneath.
  broadleaf(r:Rng,x:number,y:number,z:number,w:number,ink:number,far:boolean) {
    const h=w*r.range(1.27,1.84),dx=r.range(-.17,.17)*w,dz=r.range(-.2,.2)*w;
    const cx=x+dx,cy=y+h,cz=z+dz;
    this.stem(x,y-.6,z,dx,h+.6,dz,w*.081,0x312622);
    this.mass(r,cx,cy,cz,w*.97,w*.94,ink,.74);
    const start=tau*r.next();
    for(let i=0;i<3;i++) {
      const a=start+i*2.1,d=(far?.78:.49)*w;
      this.mass(r,cx+d*Math.cos(a),cy+r.range(.06,far?.66:.38)*w,cz+d*Math.sin(a),
        w*.69,w*r.range(.54,.87),ink,r.range(.85,1.33));
    }
    this.tint.setHex(ink);
    const count=far?10:15;
    for(let j=0;j<count;j++) {
      const a=start+j*2.4,t=j/count,d=w*(1.08-.54*t),span=w*r.range(.47,.75);
      this.dab(cx+Math.cos(a)*d,cy+w*(t-.29),cz+Math.sin(a)*d,a,span,.81*w,-.25*w,.69+1.24*t);
    }
  }
  // A wind-bent leader splits into three or four tapered limbs. These
  // begin inside the bole, not on the ground like the main stem.
  winterFork(r:Rng,x:number,y:number,z:number,h:number) {
    const dx=r.range(-.16,.16)*h,dz=r.range(-.12,.12)*h,a=r.range(0,tau);
    this.stem(x,y-1,z,dx,h+1,dz,.029*h,0x2e3438);
    for(let k=0;k<(this.light?3:5);k++) {
      const t=.38+k*.107,u=a+2.4*k,span=h*(.44-.32*t),b=this.xyz.length/3;
      const cx=x+dx*t,cz=z+dz*t,cy=y+(1+h)*t-1;
      for(let i=0;i<3;i++) {
        const angle=tau*i/3;
        this.pt(cx+.019*h*Math.cos(angle),cy,cz+.019*h*Math.sin(angle),.75);
        this.tris.push(b+i,b+(i+1)%3,b+3);
      }
      this.pt(cx+span*Math.cos(u),cy+span*1.45,cz+span*Math.sin(u),1.7);
    }
  }
  // Snow settles in several ragged clumps per bough. The underside is
  // still dark wood and needles, not the back of a solid white skirt.
  silver(r:Rng,x:number,y:number,z:number,h:number) {
    const n=this.terrain.normal(x,z),spin=r.next()*tau;
    const root=new T.Vector3(x-n.x,y-1.2,z-n.z);
    const top=new T.Vector3(x+n.x*h*.13,y+h,z+n.z*h*.13);
    this.sweep(root,root.clone().lerp(top,.47),top,.025*h);
    for(let j=0;j<9;j++) {
      const t=j/9,a=spin+2.4*j+r.range(-.3,.3),d=h*(.19-.15*t);
      const start=root.clone().lerp(top,.4+.59*t);
      const tip=start.clone().add(new T.Vector3(Math.cos(a)*d,-.047*h,Math.sin(a)*d));
      this.twig(start,tip,h*.015);
      this.tuft(r,tip,d*1.11,.68,0x93b7cd,20*t,2);
    }
    this.tuft(r,top,h*.071,1.93,0x93b7cd,32,3);
    this.sunlight=0;
  }
  // A broken seam of slate, embedded in the cliff along its whole back
  // edge. The shallow snow lip carries a family of different-aged pines.
  shelf(r:Rng,x:number,y:number,z:number,h:number,nx:number,nz:number) {
    const a=Math.atan2(nz,nx),dx=Math.cos(a),dz=Math.sin(a);
    const span=r.range(2.7,4.3),depth=r.range(.84,1.5),cant=r.range(-.56,.56);
    const point=(u:number,v:number)=>new T.Vector3(x+dx*v-dz*u,y+cant*u/span,z+dz*v+dx*u);
    const chip=new Rng(Math.round(71*x+127*z));
    this.sunlight=3;this.tint.setHex(0xffffff);
    // Two draws at each of sixteen cuts preserve the old trees' seed.
    for(let j=0;j<16;j++) {
      const u=(j/7.5-1)*span,k=this.xyz.length/3;
      const lip=depth*(1-1.66*(u/span)**2)*r.range(.61,1.39);
      const end=point(u,-1.4),jut=point(u,lip),strata=point(u+chip.range(-.25,.25),lip*.76),heel=point(u,-1.8);
      const edge=r.range(-.39,.26)+.16*Math.sin(u*1.8);
      this.pt(end.x,end.y+.29,end.z,1);
      this.pt(jut.x,jut.y+edge,jut.z,.88);
      this.pt(strata.x,strata.y+edge-chip.range(.31,1.08),strata.z,.23);
      this.pt(heel.x,heel.y-chip.range(1.1,2.6),heel.z,0);
      if(j)for(const i of [0,1,2])this.tris.push(k+i-4,k+i-3,k+i,k+i,k+i-3,k+i+1);
    }
    this.sunlight=0;
    for(const sign of [-1,1]) {
      const p=point(span*sign*r.range(.39,.7),depth*.44);
      this.silver(r,p.x,p.y,p.z,h*r.range(.3,.72));
      const bush=point(span*sign*.29,depth*.79);
      this.tuft(r,bush,.85,.88,0x93b7cd,4,6);this.sunlight=0;
    }
  }
  // Small splinter of stone tied into a near-vertical wall. The pine's
  // socket is behind the tip; the underside runs back under the wall.
  ledge(x:number,y:number,z:number,dx:number,dz:number,w:number) {
    const a=Math.atan2(dz,dx),b=this.xyz.length/3;
    this.tint.setHex(0x535861);this.sunlight=1;
    this.pt(x+dx*.29,y+.12,z+dz*.29,2.3);
    this.pt(x-dx*1.55,y-w*2.2,z-dz*1.55,.48);
    for(let i=0;i<7;i++) {
      const t=a+i*tau/7,r=w*(1+.23*Math.sin(i*7.1+x)),k=b+2+i,next=b+2+(i+1)%7;
      this.pt(x+Math.cos(t)*r-dx*.32,y-.32*r*(1+Math.sin(2*t)),z+Math.sin(t)*r-dz*.32,.74+.3*Math.sin(t));
      this.tris.push(b,k,next,b+1,next,k);
    }
    this.sunlight=0;
  }
  // Preserve the complete Quaternius branch and needle geometry at the
  // close overlooks. The same kit and texture are shared with the road.
  model(site:FirSite,kit:Kit) {
    const {x,y,z,h,dx,dz,ledge}=site,r=new Rng(Math.round(x*773+z*34917));
    const parts=kit.variants.get(r.pick(['Pine_5','Pine_2','Pine_5','Pine_4']))!;
    const spin=r.next()*tau,c=Math.cos(spin)*h,s=Math.sin(spin)*h;
    const lean=ledge?1.24:.48;
    const start=new T.Vector3(x-dx,y-1,z-dz),foot=new T.Vector3(x+dx*.36,y+.18,z+dz*.36);
    this.sweep(start,foot,new T.Vector3(x+dx*(.36+lean*.51),y+.51*h,z+dz*(.36+lean*.51)),.03*h,.51);
    for(const {geometry,material} of parts) {
      const leaf=material.alphaTest>0,{position:p,uv}=geometry.attributes;
      this.tint.setHex(leaf?0x354954:0x362b26);this.sunlight=leaf?2:1;
      const base=this.xyz.length/3;
      for(let j=0;j<p.count;j++) {
        const t=p.getY(j),u=p.getX(j),v=p.getZ(j);
        this.pt(foot.x+u*c-v*s+dx*lean*t,y+t*h*(.74+.26*t),foot.z+v*c+u*s+dz*lean*t,.7+.44*t,
          leaf?uv.getX(j):.04,leaf?uv.getY(j):.04);
      }
      for(const i of geometry.index!.array)this.tris.push(base+i);
    }
    this.sunlight=0;
  }
  // Deep, closed whorls on the near slope. Each needle skirt has its own
  // underside, irregular drooping tips and a separate overhanging snow cap.
  fir(r:Rng,x:number,y:number,z:number,h:number) {
    const dx=r.range(-.06,.06)*h,dz=r.range(-.06,.06)*h,width=r.range(.23,.32)*h;
    this.stem(x,y-.7,z,dx,h+.5,dz,.026*h);
    const green=r.pick(pine),spin=r.next()*tau;
    // Both hunting trails look straight up into the lower whorls.
    // Separate the spokes there: the sky must show between boughs,
    // rather than one dark disc from the trunk to the tips.
    const overhead=z>557&&z<699&&y<112&&(x>95||x< -52);
    for(let j=0;j<4;j++) {
      const n=12-2*j,t=.22+j*.173,w=width*(1-.21*j),a=spin+j*2.4;
      const cx=x+dx*t,cy=y+h*t,cz=z+dz*t,b=this.xyz.length/3;
      this.tint.setHex(green);
      this.pt(cx,cy+(overhead?-.036:.06)*h,cz,.34);
      this.tint.setHex(0xf1f8ff);
      this.pt(cx+dx*.29,cy+h*(j===3?.31:.34),cz+dz*.29,1.46);
      for(let k=0;k<n;k++) {
        const angle=a+(k+r.range(-.22,.22))*tau/n;
        const span=k%2 ? w*(overhead?r.range(.11,.26):r.range(.39,.73)) : w*r.range(.81,1.26);
        const px=Math.cos(angle)*span,pz=Math.sin(angle)*span;
        const py=cy-.34*span+r.range(-.032,.032)*h;
        this.tint.setHex(green);
        this.pt(cx+px,py,cz+pz,k%2?.51:1.14);
        this.tint.setHex(0xe2eff9);
        this.pt(cx+.94*px,py+h*r.range(.026,.094),cz+.94*pz,k%2?.38:1.06);
        // Broken brush edge over the solid whorl, not an uninterrupted
        // white cone. Keep the spine UV in the opaque gutter.
        if(!(k%2)) {
          const tip=this.xyz.length/3;
          this.pt(cx+px*1.2,py-.039*h,cz+pz*1.2,.76,.9,.74);
          this.pt(cx+px*.79-pz*.46,py+.13*h,cz+pz*.79+px*.46,1.17,.18,.13);
          this.tris.push(b+3+3*k,tip,tip+1);
        }
        const i=b+2+3*k+k%2,l=k+1===n?b+2:i+(k%2?2:4);
        this.tris.push(b,i,l,b+1,l+1,i+1,i,i+1,l,l,i+1,l+1);
      }
    }
  }
  evergreen(r:Rng,x:number,y:number,z:number,h:number,snow=false) {
    const dx=r.range(-.13,.13)*h,dz=r.range(-.08,.08)*h,w=h*r.range(.18,.29);
    this.stem(x,y-1.3,z,dx,h+1,dz,.024*h);
    this.tint.setHex(r.pick(pine));
    const start=r.range(.2,.4);
    const needles=snow?this.tint.getHex():0;
    for(let j=0;j<5;j++) {
      const t=start+(.96-start)*j/4,span=w*(1.21-t)*r.range(.85,1.2),roll=r.next()*tau;
      const boughs=this.light?3:4;
      for(let k=0;k<boughs;k++) {
        const a=roll+k*tau/boughs,d=span*r.range(.31,.68);
        if(snow)this.tint.setHex(k%3!==0||j===4?0xeff6fc:needles);
        this.dab(x+dx*t+Math.cos(a)*d,y+h*(t+r.range(-.025,.025)),z+dz*t+Math.sin(a)*d,a,span*.79,h*(j<4?.164:.12),-span*(snow?.32:.17),.64+t,this.light);
      }
    }
  }
  cloud(r:Rng,x:number,y:number,z:number,h:number,colors:number[],wood=true) {
    const dx=r.range(-.14,.14)*h,dz=r.range(-.14,.14)*h,w=h*r.range(.32,.49);
    if(wood)this.stem(x,y-1.2,z,dx,.86*h+1.2,dz,.032*h);
    this.tint.setHex(r.pick(colors));
    const count=wood?23:10;
    for(let j=0;j<count;j++) {
      const a=2.4*j+x,t=j/count,d=w*(1.05-t)*r.range(.63,1.08),s=w*r.range(.36,.61);
      this.dab(x+dx+Math.cos(a)*d,y+h*(.45+.44*t+r.range(-.09,.09)),z+dz+Math.sin(a)*d,a,s,h*r.range(.15,.24),r.range(-.34,.33)*s,.68+1.5*t,!wood);
    }
  }
  cane(r:Rng,x:number,y:number,z:number,h:number) {
    const dx=r.range(-.12,.12)*h,dz=r.range(-.12,.12)*h;
    this.stem(x,y-.5,z,dx,h+.5,dz,.105,0x748347);
    this.tint.setHex(r.pick(hardwood));
    for(let j=0;j<7;j++) {
      const a=2.4*j+z,t=.45+j*.088,d=h*.068;
      this.dab(x+dx*t+Math.cos(a)*d,y+h*t,z+dz*t+Math.sin(a)*d,a,d*1.65,h*.08,-d,.74+t*.82);
    }
  }
  mesh(ink:T.Material) {
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(this.xyz,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2));g.setAttribute('color',new T.Float32BufferAttribute(this.color,3));
    g.setAttribute('fanWash',new T.BufferAttribute(new Uint8Array(this.wash),1));g.setIndex(this.tris);g.computeVertexNormals();
    // The mesh has copies of its own, and a bank may live on, held by the ink's functions: let its lists go.
    this.xyz=[];this.color=[];this.uv=[];this.tris=[];this.wash=[];this.forks=undefined;
    const m=new T.Mesh(g,ink);m.name='Mountain grove';return m;
  }
}

// The ink runs out before the CPU stops submitting the stand.
export const hillsideEnd=138;
export const hillsideCull=hillsideEnd+1;

// Only steep slide faces can take a bole below the upper shoulder.
// The three dense stands share a seed; the lighter stretches each have
// their own so editing a pass can't move trees elsewhere in the valley.
interface Reach {
  lo:number; hi:number; left:number; right:number; foot:number; crest:number;
  season:'cherry'|'bamboo'|'autumn'|'pine'|'snow';
  seed?:number; spacing?:number; maxSlope?:number;
}
const reaches:Reach[]=[
  {lo:-266,hi:-163,left:-83,right:46,foot:16,crest:45,season:'cherry'},
  {lo:-443,hi:-321,left:5,right:112,foot:23,crest:45,season:'bamboo'},
  {lo:264,hi:386,left:-67,right:0,foot:60,crest:87,season:'autumn'},
  // Sakura's outer wall, then the high bank beyond its last clearing.
  {lo:-213,hi:-67,left:72,right:137,foot:21,crest:53,season:'cherry',seed:9168,spacing:3.5},
  {lo:-75,hi:-31,left:15,right:88,foot:34,crest:62,season:'cherry',seed:8683,spacing:3.7},
  // Bandit fort and pond.
  {lo:-181,hi:-65,left:-141,right:-65,foot:26,crest:58,season:'cherry',seed:2538,spacing:4.25},
  {lo:-69,hi:43,left:-134,right:-36,foot:39,crest:66,season:'pine',seed:3457,spacing:4.2},
  {lo:-42,hi:70,left:11,right:86,foot:39,crest:65,season:'pine',seed:3588,spacing:4.2},
  // Pines flank the break in the lip behind the waterfall.
  {lo:-92,hi:-28,left:-119,right:-76,foot:48,crest:54,season:'pine',seed:3137,spacing:2.3},
  // Bamboo defile and approach to the cliffs.
  {lo:-330,hi:-206,left:68,right:125,foot:21,crest:48,season:'bamboo',seed:1190,spacing:4.15},
  {lo:-330,hi:-261,left:-12,right:46,foot:20,crest:47,season:'bamboo',seed:8730,spacing:4.65},
  {lo:25,hi:159,left:-114,right:-30,foot:39,crest:62,season:'bamboo',seed:7453,spacing:4.2},
  {lo:58,hi:165,left:63,right:122,foot:40,crest:65,season:'bamboo',seed:2212,spacing:4.5},
  // Far bank and the autumn pass.
  {lo:258,hi:530,left:107,right:150,foot:65,crest:91,season:'autumn',seed:4336,spacing:3.85},
  {lo:375,hi:438,left:-62,right:7,foot:66,crest:91,season:'autumn',seed:1608,spacing:3.75},
  {lo:428,hi:510,left:-50,right:33,foot:75,crest:99,season:'pine',seed:9158,spacing:3.8},
  {lo:508,hi:558,left:-53,right:106,foot:75,crest:95,season:'pine',seed:4741,spacing:4.3},
  // The upper far bank is a much steeper face. Follow the creases
  // above the maple trail; leave the rim broken against the sky.
  {lo:287,hi:383,left:125,right:149,foot:91,crest:117,season:'autumn',seed:2350,spacing:2.05,maxSlope:78},
  // Lantern court.
  {lo:153,hi:279,left:-108,right:-38,foot:46,crest:72,season:'pine',seed:4337,spacing:4.1},
  {lo:144,hi:232,left:-8,right:97,foot:47,crest:73,season:'pine',seed:4487,spacing:4.3},
  {lo:200,hi:275,left:69,right:131,foot:47,crest:74,season:'autumn',seed:7933,spacing:4.3},
  // Snow forest, temple and castle.
  {lo:541,hi:701,left:-106,right:-46,foot:94,crest:114,season:'snow',seed:5743,spacing:3.9},
  {lo:548,hi:725,left:106,right:149,foot:94,crest:118,season:'snow',seed:8801,spacing:3.7},
  {lo:693,hi:802,left:-99,right:-27,foot:98,crest:120,season:'snow',seed:3861,spacing:3.9},
  {lo:716,hi:900,left:89,right:149,foot:100,crest:126,season:'snow',seed:6139,spacing:3.6},
  {lo:788,hi:945,left:-119,right:-47,foot:104,crest:126,season:'snow',seed:6491,spacing:3.8},
  {lo:879,hi:966,left:20,right:102,foot:108,crest:128,season:'snow',seed:3315,spacing:3.8},
  {lo:944,hi:988,left:-114,right:19,foot:109,crest:130,season:'snow',seed:5842,spacing:3.8},
];

// Only the loose slope marks within a wooded reach. Never filter the floor's
// canes, physical trunks, stealth thickets, undergrowth or garden plants.
export function looseSlope(d:Decor) {
  if(d.tag!=='slope'||(d.kind!=='bamboo'&&d.kind!=='maple'))return false;
  const {x,y,z}=d.pos;
  return reaches.some(b=>z>b.lo&&z<b.hi&&x>b.left&&x<b.right&&y>=b.foot&&y<=b.crest+19);
}

export function mountainside(level:Level,terrain:Heightfield,paths:WalkingPaths,light=false,covered=new Set<Decor>(),
  dressBanks:((kit:Kit)=>void)[]=[],rockGrain?:T.Texture) {
  if(!level.paths?.some(p=>p.id==='sakura-maze'))return [];
  // The cave roof is walkable ice over a steep drop. Its solid is not
  // climbable, so a slope test alone plants the stables' firs on the ice.
  const keep=level.solids.filter(s=>s.tag!=='trunk'&&(s.climbable||s.runSide||s.runLineId||
    s.tag==='king-wall'||s.tag==='winter-cave-ridge')).map(s=>s.box);
  for(const zone of level.zones) if(zone.kind==='climb')keep.push(zone.box);
  const stands=new Map<string,Stand>();
  function stand(x:number,z:number) {
    // Offset the grid so that the narrow banks mostly occupy one tile across.
    // Share the last six metres at the eastern map edge with the bank below.
    const key=`${Math.min(1,Math.floor((x+4)/74))} ${Math.floor((z+20)/72)}`;
    let s=stands.get(key);if(!s)stands.set(key,s=new Stand(terrain));
    return s;
  }
  const clear=(x:number,y:number,z:number)=>!keep.some(({min,max})=>
    x>min.x-7&&x<max.x+7&&z>min.z-7&&z<max.z+7&&y<max.y+5)
    && !level.forts.some(({bounds:{min,max}})=>x>min.x-9&&x<max.x+9&&z>min.z-9&&z<max.z+9);
  // Authored trunks, including trees on the high shoulders, own their
  // footing. Index only once, not once per planting candidate.
  const trunks=new Map<number,Level['solids']>();
  const key=(x:number,z:number)=>Math.floor(x/4)+65536*Math.floor(z/4);
  for(const s of level.solids) if(s.tag==='trunk') {
    const {min,max}=s.box;
    for(let i=Math.floor((min.x-2)/4);i<=Math.floor((max.x+2)/4);i++)
      for(let j=Math.floor((min.z-2)/4);j<=Math.floor((max.z+2)/4);j++) {
        const k=i+j*65536,bin=trunks.get(k);
        if(bin)bin.push(s);else trunks.set(k,[s]);
      }
  }
  const occupied=(x:number,z:number)=>trunks.get(key(x,z))?.some(({box:{min,max}})=>
    x>=min.x-2&&x<=max.x+2&&z>=min.z-2&&z<=max.z+2);
  const nearPath=paths.localMask(9);
  // These benches rise well above the road. Leave a jump's headroom
  // above them even on a slide face. Low brush is still fine there.
  const aboveShelf=(x:number,y:number,z:number)=>{
    if(z>278&&z<392&&x<0)return y>=66; // west switchback
    if(z>-160&&z<-110&&x>78)return y>=26; // outer cherry wall
    if(z>-192&&z<-160&&x<-40)return y>=19; // west camp spur
    return true;
  };
  // The original three banks share a random stream. If an existing
  // trunk wins a spot, consume that tuft offstage so later trees don't move.
  const omitted=new Stand(terrain);
  const original=new Rng(60609),sin=Math.sin;
  if(!light)for(const {lo,hi,left,right,foot,crest,season,seed,spacing=2.9,maxSlope=season==='snow'?80:73} of reaches) {
    if(season==='snow'||seed&&crownBank(left,lo)&&crownBank(right,hi-1))continue;
    const r=seed?new Rng(seed):original;
    for(let row=lo;row<hi;row+=spacing)for(let col=left;col<right;col+=spacing) {
      const x=col+r.range(-1.22,1.22),z=row+r.range(-1.22,1.22),y=terrain.height(x,z);
      if(y<foot||y>crest+19)continue;
      const slope=terrain.slopeDeg(x,z);
      // No lower benches. Leave room for a complete crown outside of
      // paths, climb faces, running walls and the top of the fort.
      if(slope>maxSlope||(slope<52&&y<crest-7)||nearPath(x,z)||!clear(x,y,z))continue;
      const ridge=y>crest-6 && slope<59;
      if(ridge&&slope<12&&r.chance(.82))continue;
      const run=.19*z+.085*x+.7*sin(.21*x),fold=sin(run)+.56*sin(.127*x-.086*z)+.38*sin(.38*z+.24*x);
      const fringe=Math.max(0,1-Math.min(x-left,right-x,z-lo,hi-z)/14);
      if(fold+r.range(-.55,.55)<(ridge?.22:-1.19)+fringe*2.45)continue;
      const s=occupied(x,z)||onCrag(x,z)||!aboveShelf(x,y,z)||crownBank(x,z)?omitted:stand(x,z);
      const h=(ridge?6.9:7.4)*r.range(.74,1.27)*(1+.16*fold)*(1-.48*fringe);
      const red=season==='autumn',sakura=season==='cherry';
      if(season==='pine'&&r.chance(.74)) {
        s.evergreen(r,x,y,z,h*1.15);
        continue;
      }
      const swale=sin(.143*z-.12*x)+.53*sin(.29*z+.2*x);
      if(!red&&!ridge&&swale<-.72&&slope<=65) {
        for(let j=0;j<(seed?3:5);j++) {
          const u=x+r.range(-1,1),v=z+r.range(-1,1),alt=terrain.height(u,v);
          // A stand may straddle the lip. Pull stray shoots back to
          // the tested centre rather than spilling onto a lower shelf.
          const angle=terrain.slopeDeg(u,v),height=h*r.range(.81,1.45);
          if(alt<foot||angle<52||angle>65||nearPath(u,v)||occupied(u,v)||!aboveShelf(u,alt,v)||!clear(u,alt,v))s.cane(r,x,y,z,height);
          else s.cane(r,u,alt,v,height);
        }
      } else if(r.chance(ridge?.72:red?.15:.31)) s.evergreen(r,x,y,z,h*1.14);
      else s.cloud(r,x,y,z,h,red&&swale>-.85?maple:sakura&&swale>.92&&!ridge?spring:hardwood);
      if(!ridge&&!seed) s.cloud(r,x,y,z,h*.51,hardwood,false);
    }
  }
  // A second, independent planting fills the holes without disturbing
  // existing landmarks or their tile bounds. Preserve standalone slope
  // marks on phones except in cells now covered by a crown.
  const banks=new Map<boolean,Stand>(),cells=new Set<number>();
  const blocked=(x:number,y:number,z:number,brush=false)=>nearPath(x,z)||!!occupied(x,z)||(!brush&&!aboveShelf(x,y,z))||!clear(x,y,z);
  // Sample whole trees, not individual faces. Keep the desktop random
  // streams independent and the touch silhouettes fixed at every range.
  const touch=new Rng(40731);
  const models=new Map<Stand,FirSite[]>();
  function snowTree(s:Stand,x:number,y:number,z:number,h:number,full:boolean,ledge=false) {
    const {x:dx,z:dz}=terrain.normal(x,z);
    const r=new Rng(Math.round(x*773+z*34917));
    if(full&&(z<540||z>700)) {
      if(ledge&&z<540&&x<126)s.shelf(r,x,y,z,h,dx,dz);
      s.silver(r,x,y,z,h);
    } else if(full) {
      let list=models.get(s);if(!list)models.set(s,list=[]);
      list.push({x,y,z,h,dx,dz,ledge});
    } else s.silver(r,x,y,z,h);
  }
  plantBanks(level,terrain,blocked,({x,y,z,w,ink,frost,height,pine,snowy,hanging,sapling})=>{
    if(light&&!touch.chance(snowy?.63:.52))return;
    const east=x>0;
    let s=banks.get(east);
    if(!s)banks.set(east,s=new Stand(terrain));
    const r=new Rng(Math.round(x*773+z*34917));
    if(!light&&crownBank(x,z)) {
      s.tree(r,x,y,z,height,w,ink,pine,hanging,sapling);
      return;
    }
    cells.add(key(x,z));
    if(snowy) {
      // Dwarf trees on the near lip. The bare forks need no floating
      // tuft at their roots when silhouetted against the sky.
      const lip=z>557&&z<699&&y<99&&(x>95||x< -52);
      if(!light&&pine) {
        const near=x<0&&z>651&&z<690&&x> -76&&y<113;
        snowTree(s,x,y,z,lip?Math.min(height,6.2+(y-78)*.29):height,near);
      } else if(pine)s.fir(r,x,y,z,lip?Math.min(height,6.2+(y-78)*.29):height);
      else {
        s.winterFork(r,x,y,z,height*.85);
        if(light&&!lip)s.copse(r,x,y-.6,z,w*.83,ink,1);
      }
      return;
    }
    if(light) {
      // At the watch, the near shoulder lies just above the roof. Large
      // individual crowns there, joined three-crest groups above the lip.
      const far=y>(z<230?56:96);
      if(pine)s.evergreen(r,x,y,z,height*1.15,frost>.61);
      else s.broadleaf(r,x,y,z,w*(far?1.12:1.26),ink,far);
      return;
    }
    if(z<230) {
      if(pine)s.evergreen(r,x,y,z,height);
      else s.broadleaf(r,x,y,z,w,ink,y>55);
      return;
    }
    s.copse(r,x+(east?-.48:.48),y-.8,z,w,ink,frost);
    if(pine)s.evergreen(r,x,y,z,height,frost>.61);
    else if(height)s.copse(r,x,y+w*.3,z,w*.88,ink,frost);
  },!light);
  const headland=new Stand(terrain);
  if(!light) {
    const guard=level.spawns.enemies.flatMap(e=>[e.pos,...e.patrol??[]]);
    for(const p of level.checkpoints??[])if(p.shrine)guard.push(p.pos);
    gateWood(terrain,(x,y,z,brush)=>blocked(x,y,z,brush)||guard.some(p=>(x-p.x)**2+(z-p.z)**2<144),
      ({x,y,z,height,w,ink,sapling})=>{
        const bank=banks.get(x>70);
        if(!bank)return;
        const r=new Rng(Math.round(x*773+z*34917));
        if(height)bank.tree(r,x,y,z,height,w,ink,false,false,sapling);
        if(y<38)bank.brushwood(r,x,y,z,w);
      });
    const buried=stones(level,terrain);
    snowSeams(terrain,(x,y,z)=>blocked(x,y,z)||guard.some(p=>(x-p.x)**2+(y-p.y)**2+(z-p.z)**2<100),
      (x,y,z,h,full,ledge)=>{
        // As with the existing Watch trees, anchor to the *drawn* crag,
        // not to the old plateau (sometimes 18 m above its new slope).
        if(onCrag(x,z)) {
          y=hillY(x,z,y,buried(x,z));
          if(blocked(x,y,z)||guard.some(p=>(x-p.x)**2+(y-p.y)**2+(z-p.z)**2<100))return;
        }
        const bank=z<540?headland:banks.get(x>0);
        if(bank)snowTree(bank,x,y,z,h,full,ledge);
      });
  }
  // Three pockets on the lip above the lantern road. The wall beneath
  // them is intentionally bare and the trail's archers keep their view.
  const eastBank=banks.get(true);
  if(eastBank)for(const [x,z,h] of [[116,659,4.4],[114.1,664,3.6],[115.7,671,5.6]]) {
    const y=terrain.height(x,z),r=new Rng(31*z);
    if(y<77||terrain.slopeDeg(x,z)<53||paths.overlaps(x,z,6)||!clear(x,y,z)||occupied(x,z))continue;
    if(!light) {snowTree(eastBank,x,y,z,h,true);continue;}
    eastBank.fir(r,x,y,z,h);
    for(const offset of [-1.1,1.3]) {
      const v=z+offset;
      eastBank.fir(r,x,terrain.height(x,v),v,1.65);
    }
  }
  // From the stables the west escarpment is seen in profile. The crest
  // is a high, cut-off shelf. The lower trees root in the rock above the
  // bamboo, not on the yard floor or in its four lines of sight.
  const westBank=banks.get(false);
  if(light&&westBank) {
    const r=new Rng(718054);
    const fir=(x:number,z:number,h:number,low:number)=>{
      const y=terrain.height(x,z);
      if(y<low||blocked(x,y,z)||(light&&!touch.chance(.65)))return;
      westBank.fir(r,x,y,z,h);
    };
    for(let row=0;row<3;row++)for(let z=713+row;z<750;z+=3.9) {
      fir(-40.5-row*3.1+r.range(-.55,.55),z+r.range(-.91,.91),r.range(8,14),102);
    }
    for(let z=714;z<746;z+=2.65) {
      fir(-38.65+r.range(-.13,.07),z+r.range(-.7,.7),r.range(7.8,13.5),83);
    }
    // The opposite wing rises behind the cave. Stagger the rows up the
    // slope so successive skirts cover the gaps when seen from the turn.
    for(let row=0;row<5;row++)for(let z=669;z<711;z+=3.8) {
      const x=-57-row*3.4+r.range(-1,1);
      fir(x,z+row%2*1.8+r.range(-.86,.86),r.range(12,17),90);
    }
  }
  // On the lower bank, tie the isolated marks together with low, soft
  // brush. No boles or collision on the fringe below the timber line.
  for(const d of level.decor) {
    // Tiny orange maple sprays, not trees. Their forks start below the
    // snow skin of the reshaped Watch crag, leaving just the tips in air.
    if(d.kind==='maple'&&d.tag==='shrub'&&d.pos.y>CRAG_HILL.from&&onCrag(d.pos.x,d.pos.z))covered.add(d);
    // Only the decorative high fronds on the sheer south bank of the
    // moat. No cover zones or brush beside the player's route.
    if(!light&&d.kind==='grass'&&(d.tag==='shrub'||d.tag==='fern')&&d.pos.x> -47&&d.pos.x<7&&
      d.pos.z> -185&&d.pos.z< -171&&d.pos.y>17)covered.add(d);
    if(d.tag!=='slope')continue;
    const {x,z}=d.pos,y=terrain.height(x,z);
    if(light&&(d.kind==='bamboo'||d.kind==='maple'||d.kind==='blossom')&&cells.has(key(x,z)))covered.add(d);
    if(light)continue;
    if(!reaches.some(b=>!b.seed&&z>b.lo&&z<b.hi&&x>b.left&&x<b.right&&y>b.foot-8&&y<b.foot+9))continue;
    if(crownBank(x,z)||terrain.slopeDeg(x,z)<54||paths.overlaps(x,z,5)||!clear(x,y,z))continue;
    stand(x,z).cloud(original,x,y-.45,z,original.range(1.6,3.6),hardwood,false);
  }
  if(!stands.size&&!banks.size)return [];
  const ink=createInkMaterial({color:0xffffff,vertexColors:true,side:T.DoubleSide,foliage:true,scale:.52});
  const stamp=ink.map=stipple();ink.alphaTest=.38;
  const leaves=spray(),needles={value:stamp as T.Texture};
  ink.addEventListener('dispose',()=>{stamp.dispose();leaves.dispose();});
  const brush=ink.onBeforeCompile,inkPass=nibPass(ink);
  ink.onBeforeCompile=(shader,renderer)=>{
    brush.call(ink,shader,renderer);
    shader.uniforms.inkPass=inkPass;
    shader.uniforms.leafPrint={value:leaves};
    shader.uniforms.needlePrint=needles;
    shader.uniforms.slateGrain={value:rockGrain??stamp};
    shader.fragmentShader='uniform bool inkPass; uniform sampler2D leafPrint, needlePrint, slateGrain;\n'+shader.fragmentShader.replace('#include <alphatest_fragment>',`
      float leafLight=0.;
      bool kitPine=vFanWash>1.5&&vFanWash<2.5;
      if(kitPine)diffuseColor.a=texture2D(needlePrint,vMapUv).a;
      if(vFanWash>3.5) {
        // Select the print by range. Derivatives across grazing facets
        // would average a whole cluster into one opaque pointed streak.
        vec2 uv=vec2((vMapUv.x-.16)/.84,vMapUv.y);
        float lod=clamp(log2(length(vViewPosition)*.115),0.,3.8);
        vec4 mark=textureLod(leafPrint,uv,lod);
        diffuseColor.a=mark.a;
        leafLight=mark.r/max(.05,mark.a);
      }
      float valleyDistance=length(vViewPosition);
      // Keep the near brush opaque. Dissolve into the paper over 34 m,
      // finishing before the stand drops out of the submission list.
      if(valleyDistance>104.) {
        float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
        if(grain<smoothstep(104.,${hillsideEnd}.,valleyDistance))discard;
      }
      #include <alphatest_fragment>`).replace('#include <opaque_fragment>',`
      float wash=smoothstep(12.,130.,valleyDistance);
      float air=smoothstep(15.,76.,valleyDistance);
      // Layer the same dry pigment from dark tips to the celadon mist in
      // hollows. No transparent shells or eye-facing quads over the valley.
      vec3 grey=mix(vec3(.29,.37,.41),vec3(.46,.56,.65),smoothstep(515.,565.,inkPos.z));
      // Blend the floor height through each pass, never across a hard
      // latitude that can cut a single canopy in two.
      float basin=inkPos.y-4.-19.*smoothstep(-42.,22.,inkPos.z)
        -19.*smoothstep(222.,277.,inkPos.z)-34.*smoothstep(510.,575.,inkPos.z);
      float bank=texture2D(inkMap,inkPos.xz*.014).r;
      float mist=(1.-smoothstep(12.,44.,basin+bank*10.))*(.10+.13*bank);
      if(vFanWash>.5) {
        if(kitPine) {
          float up=normalize(cross(dFdx(inkPos),dFdy(inkPos))).y;
          float dust=texture2D(inkMap,inkPos.xz*.15+inkPos.y*.08).r;
          outgoingLight=mix(vec3(.014,.044,.052),vec3(.84,.91,1.),smoothstep(.04,.65,up+.54*(dust-.5)));
        } else if(vFanWash>2.5&&vFanWash<3.5) {
          // Continue the Watch cliff's wind, fractures and snow line
          // across the shelf, using the same field as pigment.ts.
          vec3 p=inkPos;
          vec2 wind=texture2D(slateGrain,vec2(p.x*.027+p.z*.019,p.y*.025-p.z*.006)).rg;
          vec2 face=vec2(p.x+p.z,p.y);
          vec2 f=texture2D(slateGrain,face*.104).rg;
          float grain=f.r-.5, pool=.62*grain+.38*(texture2D(slateGrain,face*.187).g-.5);
          float drift=.39*p.y+.093*p.x-.079*p.z+.58*pool+.22*grain+1.84*wind.r;
          float fault=.31*p.x+.22*p.z-.09*p.y+.42*f.g+.76*wind.g;
          float seam=fract(drift+.34*abs(fract(fault)-.5)+.47*floor(fault));
          float tooth=texture2D(slateGrain,face*.51).r-.5;
          float snow=smoothstep(.54,.76,vColor.r+.6*pool+.25*(wind.g-.5)+.18*seam+.44*tooth);
          vec3 slate=vec3(.72,.85,1.04)*(.042+.15*pool+.06*smoothstep(.01,.095,seam)+.09*tooth);
          outgoingLight=mix(slate,vec3(.82,.9,.96),snow)*(.96+.35*grain);
        } else if(vFanWash>3.5) {
          // Same pigments as the valley scions. Carry the top-light
          // around each branch instead of shading separate facets.
          vec3 grain=texture2D(inkMap,inkPos.xz*.18+inkPos.y*vec2(.14,.07)).rgb;
          float sun=smoothstep(.12,1.,vFanWash/255.+.54*(grain.r-.5)+1.15*(leafLight-.5));
          vec3 dusk=vec3(.009,.035,.024),light=vec3(.21,.43,.055)*(vColor.g*2.+.76);
          if(vColor.r>.58&&vColor.b>.22) {
            // Preserve the tree's own pigment from rose to paper white.
            float petal=smoothstep(.2,.84,vColor.g);
            dusk=mix(vec3(.23,.023,.059),vec3(.52,.19,.24),petal);
            light=mix(vec3(1.,.48,.58),vec3(1.,.96,.93),petal);
          } else if(inkPos.z<60.&&vColor.g>vColor.r) {
            light=mix(light,vec3(.39,.59,.11),1.-smoothstep(-12.,60.,inkPos.z));
            float gate=(1.-smoothstep(-115.,-95.,inkPos.z))*(1.-smoothstep(33.,50.,inkPos.y));
            light=mix(light,vec3(.16,.48,.05),gate);
            sun*=1.-.25*gate;
          } else if(vColor.b>vColor.g&&vColor.r>.2) {
            dusk=vec3(.018,.045,.052);light=vec3(.91,.94,1.);
            sun=smoothstep(.11,.96,sun);
            float watch=1.-smoothstep(536.,560.,inkPos.z);
            dusk=mix(dusk,vec3(.003,.039,.027),watch);
            sun=mix(sun,smoothstep(.21,.98,sun),watch);
          } else if(vColor.r>vColor.g*1.6) {
            float gold=smoothstep(.04,.26,vColor.g+grain.r*.23-.12+.27*(leafLight-.5));
            dusk=mix(vec3(.115,.004,.003),vec3(.24,.021,.003),gold);
            light=mix(vec3(1.,.06,.009),vec3(1.,.42,.045),gold);
          } else if(vColor.b>vColor.g) {
            dusk=vec3(.007,.021,.02);light=vec3(.085,.18,.121);
          }
          outgoingLight=mix(dusk,light,sun)*(.86+.27*grain.r);
        }
        float shade=(1.-smoothstep(-115.,-95.,inkPos.z))*(1.-smoothstep(32.,54.,inkPos.y));
        outgoingLight=mix(outgoingLight,grey,(.44-.33*shade)*smoothstep(52.,132.,valleyDistance));
      } else outgoingLight=mix(outgoingLight,grey,.04+.25*wash+.16*air+mist);
      outgoingLight+=vec3(.22,.24,.26)*smoothstep(535.,560.,inkPos.z)*smoothstep(.38,.8,vColor.r);
      #include <opaque_fragment>
      if(inkPass) {
        // High reserves pressure byte 53 for a different surface.
        float id=floor(mix(.34,.13,air)*255.+.5);
        gl_FragColor.a=(id==53.?52.:id)/255.;
      }
    `);
  };
  const meshes=Array.from(stands.values(),s=>s.mesh(ink));
  const groves=[...banks.values()];
  if(!light)groves.push(headland);
  for(const s of groves) {
    const bank=s.mesh(ink),across=s===headland;
    windowBank(bank,hillsideCull,across);meshes.push(bank);
    const sites=models.get(s);
    if(sites)dressBanks.push(kit=>{
      // Still in the existing load barrier. Grow into the same submission
      // as the bank, with the same ink shader and distance window.
      const part=kit.variants.get('Pine_1')!.find(p=>p.material.alphaTest>0)!;
      needles.value=(part.material as T.MeshLambertMaterial).map!;
      const full=new Stand(terrain);
      for(const site of sites)full.model(site,kit);
      const original=bank.geometry,added=full.mesh(ink).geometry;
      bank.geometry=mergeGeometries([original,added]);
      bank.geometry.boundingBox=original.boundingBox;bank.geometry.computeBoundingBox();
      windowBank(bank,hillsideCull,across);
      original.dispose();added.dispose();
    });
  }
  stands.clear();banks.clear();
  return meshes;
}
