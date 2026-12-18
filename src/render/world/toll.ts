import * as T from 'three';
import type { Decor, Level, Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { riverSample } from '../../core/physics';
import { Architecture } from './architecture';
import type { Heightfield } from '../../core/terrain';
import { trail, type WalkingPaths } from './paths';
import { Strokes } from './trees';

/** The ascent's toll crossing runs west from the road. Group 2001 owns
 * its deck, rails and four piles; 101 owns the camp, NOT its moving gates. */
export function tollCrossing(level: Level) {
  const bridge=level.solids.find(s=>s.group===2001 && s.tag==='bridge');
  if(!bridge) return;
  const {min,max}=bridge.box, x=(min.x+max.x)/2, z=(min.z+max.z)/2;
  const river=level.rivers.find(r=>{
    const h=riverSample(r,x,z);
    return h && h.dist<h.halfWidth && h.surfaceY<=min.y;
  });
  if(!river) return;
  const piers=level.solids.filter(s=>s.group===bridge.group && s.tag==='pillar');
  const camp=(d:Decor)=>d.pos.x<min.x && d.pos.x>min.x-28 && Math.abs(d.pos.z-z)<20;
  return {bridge,river,piers,x,z,camp};
}
export type Crossing=NonNullable<ReturnType<typeof tollCrossing>>;

/** Break the waterline with spaced clumps, rather than running a fence
 * of foliage along it. Each foot is sampled against the actual slope. */
export function tollBanks(site:Crossing,level:Level,field:Heightfield,paths:WalkingPaths) {
  const {river,bridge}=site,r=new Rng(bridge.id+651);
  const grass=new Strokes(false,r), chips:{x:number;z:number;size:number}[]=[];
  function clump(x:number,z:number,scale:number) {
    if(paths.overlaps(x,z,.83) || field.normal(x,z).y<.78) return;
    const y=field.height(x,z),base=new T.Vector3(x,y-.036,z);
    for(let j=0;j<13;j++) {
      const a=r.range(0,6.28),reach=r.range(.19,.64)*scale;
      const p=new T.Vector3(x+reach*Math.sin(a),y+scale*r.range(.15,.78),z+reach*Math.cos(a));
      grass.blade(base,p,a,r.range(.029,.064),r.pick(['#354632','#6a6937','#5c5336','#939147']));
    }
    if(r.chance(.24)) {
      const seed=new T.Vector3(x-.2*scale,y+.95*scale,z+.14*scale);
      grass.stem(base,seed,.014,.009,'#755339',3);
      grass.stem(seed,seed.clone().add(new T.Vector3(-.14,.21,.071)),.048,.023,'#f2c579',3);
    }
    if(r.chance(.62)) chips.push({x,z,size:r.range(.19,.63)});
  }
  for(let i=1;i<river.points.length;i++) {
    const a=river.points[i-1],b=river.points[i], dx=b.x-a.x,dz=b.y-a.y,len=Math.hypot(dx,dz);
    if(len<.01 || Math.hypot(a.x-site.x,a.y-site.z)>len+46) continue;
    for(let s=r.range(0,2.6);s<len;s+=r.range(1.6,4.1)) {
      const t=s/len,x=a.x+t*dx,z=a.y+t*dz;
      if(Math.abs(z-site.z)<3.8 || Math.hypot(x-site.x,z-site.z)>45) continue;
      for(const side of [-1,1]) if(r.chance(.74)) {
        const bank=T.MathUtils.lerp(river.widths[i-1],river.widths[i],t)/2;
        for(let j=0;j<6;j++) {
          const u=side*(bank+r.range(.05,1.54)),v=r.range(-1.35,1.35);
          const px=x+(v*dx-u*dz)/len,pz=z+(v*dz+u*dx)/len;
          if(Math.abs(pz-site.z)>2.4) clump(px,pz,r.range(.46,.95));
        }
      }
    }
  }
  const road=level.paths?.find(p=>p.id==='toll-road');
  if(road) {
    const knots=trail(road);
    for(let j=2;j<knots.length;j+=r.int(3,7)) {
      const a=knots[j],t=a.clone().sub(knots[j-1]).normalize();
      if(a.x<bridge.box.max.x+3.6) continue;
      for(const side of [-1,1]) for(let k=0;k<3;k++) {
        const u=side*(road.width/2+r.range(.92,2.91)),v=r.range(-1.1,1.1);
        clump(a.x+u*t.z+v*t.x,a.z-u*t.x+v*t.z,r.range(.31,.61));
      }
    }
  }
  const g=grass.finish();g.setAttribute('patina',g.getAttribute('color'));
  return {grass:g,chips};
}

const ink='#23232b', cedar='#823e28', wood='#83604a', bark='#4e3832';
const red='#c22e19', wine='#721c18', straw='#dda650', cloth='#f4eadd';
const shaft=new T.CylinderGeometry(.5,.5,1,12);
// A hewn chisel point instead of a cone: the triangular faces stand
// proud of the crest rail, so the cuts read even on a nearly flush top.
const spike=new T.BufferGeometry();
spike.setAttribute('position',new T.Float32BufferAttribute([
  -.5,-.5,.5, .5,-.5,.5, 0,.5,.5, -.5,-.5,-.5, .5,-.5,-.5, 0,.5,-.5,
],3));
spike.setIndex([0,1,2, 5,4,3, 0,2,5, 0,5,3, 2,1,4, 2,4,5, 0,3,4, 0,4,1]);
export const boards=['#c09669','#a7704e','#ad8261','#d3ab79'];

/** A torn fork, a crooked selvage and a circular three-cut crest. Work
 * in the cloth's own coordinates so the device also follows the folds. */
function standard(seed:number) {
  const xyz:number[]=[], rgb:number[]=[], index:number[]=[];
  const c=new T.Color();
  function point(u:number,v:number,side:number,offset:number) {
    const t=v/3.85;
    // Taut at the crossbar and painted disc; let the fork twist freely.
    const billow=.09*Math.sin(4*v+seed)*t+.13*Math.sin(7*u-v*2)*t*t;
    xyz.push(u+.14*t*t, -v-.2*t*Math.sin(3*u),billow+side*offset);
    rgb.push(c.r,c.g,c.b);
  }
  for(const side of [-1,1]) {
    function strip(color:string,n:number,offset:number,curve:(i:number,j:number)=>number[]) {
      c.set(color);
      for(let i=0;i<=n;i++) {
        const k=xyz.length/3;
        for(let j=0;j<2;j++) {
          const [u,v]=curve(i/n,j); point(u,v,side,offset);
        }
        if(i) {
          if(side===1) index.push(k,k-1,k-2,k+1,k-1,k);
          if(side===-1 || !offset) index.push(k-2,k-1,k,k,k-1,k+1);
        }
      }
    }
    // Use the same sampled folds for the hems and the body. Wind frays
    // each tongue separately instead of uniformly trimming the bottom.
    if(side===1) for(let j=0;j<14;j++) {
      strip(j===0||j===13 ? wine : j===1||j===12 ? straw : red,22,0,(t,b)=>{
        const u=(j+b)/14;
        return [.04+1.51*u,3.85*t-(.68*(1-Math.abs(2*u-1))+.22*Math.sin(27*u+seed)**2)*t**12];
      });
    }
    strip(ink,40,.048,(t,j)=>{
      const a=t*2*Math.PI, r=.47*j;
      return [.8+r*Math.cos(a),1.26+r*Math.sin(a)];
    });
    strip(cloth,40,.063,(t,j)=>{
      const a=t*5.95+.19, r=.455+.093*j+.024*Math.cos(a*3);
      return [.8+r*Math.cos(a),1.26+r*Math.sin(a)];
    });
    for(const k of [-1,0,1]) strip(cloth,5,.083,(t,j)=>[.74+.18*k+.22*(t-.5)+(1-j)*.14*(1-t*t),1.26+.11*k-(t-.5)*.61]);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  g.setAttribute('patina',new T.Float32BufferAttribute(rgb,3));
  g.setIndex(index);return g;
}

/** These details are welded at build time. The base class supplies the
 * same box, slope and winter conventions as the other architecture. */
export abstract class TollKit extends Architecture {
  protected tollDecor(d:Decor) {
    if(d.kind==='banner') {
      this.add(shaft,ink,0,2.76,0,.107,5.52,.107);
      this.box(bark,.79,5.18,0,1.97,.095,.091);
      for(const y of [1.31,4.86,5.28]) this.add(shaft,straw,0,y,0,.15,.091,.15);
      const silk=standard(d.seed);
      this.add(silk,red,0,5.18,0,1,1,1);silk.dispose();
    } else if(d.kind==='house' && d.tag==='bandit-tent') {
      // Cloth only: preserve the existing open A-frame, its ridge, width
      // and entrances. Patch panels and bindings lie along the old slopes.
      for(const side of [-1,1]) {
        for(let i=-3;i<=3;i++) {
          const z=i*.67;
          this.box(i===-3 || i===3 ? wine : i%2 ? '#9c7254' : '#a37a5c',side*1.15,1.25,z,3.51,.102,.67,-side*.811);
          this.box(bark,side*1.15,1.25,z+.32,3.53,.138,.044,-side*.811);
        }
        for(const z of [-2.21,2.21]) this.box(ink,side*1.22,1.32,z,3.83,.141,.18,-side*.811);
        for(const u of [.17,.76,.82]) this.box(u===.76 ? straw : wine,side*(2.3*u+.063),2.5*(1-u)+.062,0,.115,.04,4.68,-side*.811);
      }
      this.box(bark,0,2.53,0,.14,.16,5.37);
    } else if(d.kind==='torii') {
      // A second set of bindings, clear of the lintel and the route.
      for(const s of [-1,1]) {
        for(const y of [.85,2.89,3.06,3.19]) this.add(shaft,y===3.06 ? straw : ink,s*2.09,y,0,.497,.088,.497);
        for(let j=0;j<3;j++) {
          const a=s*(.32+.27*j), half=.55-.115*j;
          this.box(j===1?straw:red,s*2.28+half*Math.sin(a),3.06-half*Math.cos(a),0,.11,half*2,.036,a);
        }
      }
      return false;
    } else return false;
    return true;
  }

  protected tollSolid(s:Solid,w:number,h:number,d:number,r:Rng) {
    if(s.group===2001) {
      if(s.tag==='bridge') {
        // Recess the dark bed beneath warm planks, never stack them on
        // top of the deck. A shallow ink joint keeps the tread flush.
        const n=Math.ceil(w/.39), step=w/n;
        this.box(bark,0,(h-.009)/2,0,w,h-.009,d);
        for(let i=0;i<n;i++) {
          const x=(i+.5)*step-w/2;
          this.box(r.pick(boards),x,h-.032,0,step-.018,.064,d);
          for(const sign of [-1,1]) this.box(ink,x,h-.002,sign*(d/2-.31),.05,.007,.051);
        }
        for(const sign of [-1,1]) this.box(ink,0,h*.42,sign*(d/2-.034),w,h*.63,.072);
      } else if(s.tag==='beam') {
        const n=Math.ceil(w/2.25), span=w-.16;
        this.box(bark,0,h*.5,0,w,h,d*.88);
        for(const f of [.12,.52,.87]) this.box(f===.52?wood:cedar,0,h*f,0,w,.17*h,d);
        this.box(ink,0,.971*h,0,w,.058*h,d+.024);
        for(let j=0;j<=n;j++) {
          const x=span*(j/n-.5);
          this.box(ink,x,h*.5,0,.16,h,d+.05);
          for(const f of [.18,.77,.84]) this.box(straw,x,h*f,0,.168,.045*h,d+.065);
          if(j<n) this.box(cedar,x+span/(2*n),h*.48,0,Math.hypot(span/n-.17,.61*h),.094,d+.014,(j%2?1:-1)*Math.atan2(.61*h,span/n-.17));
        }
      } else if(s.tag==='pillar' && s.shape==='cylinder') {
        const dia=Math.min(w,d);
        this.add(shaft,bark,0,h/2,0,dia,h,dia);
        for(const f of [.78,.83,.88]) this.add(shaft,f===.83?ink:wood,0,h*f,0,dia+.038,.046*h,dia+.038);
      } else return false;
    } else if(s.group===101 && s.tag==='palisade') {
      if(d>w) this.yaw=Math.PI/2;
      const span=Math.max(w,d), depth=Math.min(w,d), count=Math.max(1,Math.round(span/.46)), pitch=span/count;
      // Back every joint right out to the shoulders, including the short
      // vault runs. Only the last four centimetres break the skyline.
      const crest=h-.04, band=Math.min(.43,h*.15);
      this.box('#302528',0,crest/2,0,span,crest,.86*depth);
      this.box(bark,0,crest-band/2,0,span,band,depth);
      for(let i=0;i<count;i++) {
        const x=(i+.5)*pitch-span/2, tip=band*r.range(.66,1);
        this.add(shaft,r.pick([wood,cedar,bark,'#684633']),x,(h-tip)/2,0,pitch,h-tip,depth);
        this.add(spike,r.pick(['#be8756','#94542d','#d29b60']),x,h-tip/2,0,pitch,tip,depth+.018);
        if(i%4===1) for(const f of [.36,.72]) for(const k of [-1,0,1])
          this.box(k===0?ink:straw,x,h*f+k*.071,0,.16,.06,depth+.094);
      }
      for(const f of [.36,.72]) this.box(ink,0,h*f,0,span,.17,depth+.051);
      // Short tied pennants, below the sharpened tips. No pole or extra
      // height on a vault gap, and no decoration across a gate opening.
      for(let x=-span/2+2.7;x<span/2-1;x+=5.5) for(const side of [-1,1]) {
        const z=side*(depth/2+.052);
        this.box(red,x,h*.525,z,1.08,h*.44,.033);
        this.box(ink,x,h*.565,z,.69,.69,.049,.785);
        for(let i=-1;i<=1;i++) this.box(cloth,x+.144*i,h*.565-.05*i,z,.066,.46,.06,-.33);
      }
    } else if(s.group===101 && (s.tag==='crate'||s.tag==='wall-post')) {
      if(d>w) this.yaw=Math.PI/2;
      const span=Math.max(w,d), depth=Math.min(w,d);
      const n=Math.ceil(h/.48), dy=h/n;
      for(let j=0;j<n;j++) this.box(r.pick([wood,bark,'#9d6441']),0,(j+.5)*dy,0,span,dy-.009,depth);
      for(const sign of [-1,1]) {
        this.box(ink,sign*(span/2-.073),h/2,0,.146,h,depth+.038);
        for(const end of [-1,1]) this.box(ink,end*(span/2-.061),h/2,sign*(depth/2-.073),.15,h,.146);
      }
      for(const f of [.13,.86]) this.box(cedar,0,h*f,0,span+.065,.12,depth+.065);
    } else return false;
    return true;
  }
}
