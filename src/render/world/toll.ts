import * as T from 'three';
import type { Decor, Level, Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { riverSample } from '../../core/physics';
import { Architecture } from './architecture';
import { breachEnd, ruinStone } from './ruin';
import type { Heightfield } from '../../core/terrain';
import type { WalkingPaths } from './paths';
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
export function tollBanks(site:Crossing,field:Heightfield,paths:WalkingPaths) {
  const {river,bridge}=site,r=new Rng(bridge.id+651);
  const grass=new Strokes(false,r);
  function clump(x:number,z:number,scale:number) {
    if(paths.overlaps(x,z,.83) || field.normal(x,z).y<.78) return;
    // A jittered root can land around a bend on the adjacent segment.
    // Check the actual shoreline, leaving room for the leaning blades.
    const bank=riverSample(river,x,z);
    if(!bank || Math.abs(bank.dist-bank.halfWidth)>.8) return;
    const y=field.height(x,z),base=new T.Vector3(x,y-.036,z);
    for(let j=0;j<13;j++) {
      const a=r.range(0,6.28),reach=r.range(.19,.64)*scale;
      const p=new T.Vector3(x+reach*Math.sin(a),y+scale*r.range(.15,.78),z+reach*Math.cos(a));
      // The crossing narrows sharply; even a good root can point over
      // dry ground. Omit that blade without reshuffling later clumps.
      const width=r.range(.029,.064),color=r.pick(['#354632','#6a6937','#5c5336','#939147']);
      const tip=riverSample(river,p.x,p.z);
      if(tip && Math.abs(tip.dist-tip.halfWidth)<1.5) grass.blade(base,p,a,width,color);
    }
    if(r.chance(.54)) {
      const seed=new T.Vector3(x-.2*scale,y+.95*scale,z+.14*scale);
      grass.stem(base,seed,.014,.009,'#755339',3);
      grass.stem(seed,seed.clone().add(new T.Vector3(-.14,.21,.071)),.048,.023,'#f2c579',3);
    }
  }
  for(let i=1;i<river.points.length;i++) {
    const a=river.points[i-1],b=river.points[i], dx=b.x-a.x,dz=b.y-a.y,len=Math.hypot(dx,dz);
    if(len<.01 || Math.hypot(a.x-site.x,a.y-site.z)>len+46) continue;
    for(let s=r.range(0,5.5);s<len;s+=r.range(4.2,8.3)) {
      const t=s/len,x=a.x+t*dx,z=a.y+t*dz;
      if(Math.abs(z-site.z)<3.8 || Math.hypot(x-site.x,z-site.z)>45) continue;
      for(const side of [-1,1]) if(r.chance(.62)) {
        const bank=T.MathUtils.lerp(river.widths[i-1],river.widths[i],t)/2;
        const stems=r.int(2,5);
        for(let j=0;j<stems;j++) {
          const u=side*(bank+r.range(.06,.76)),v=r.range(-.88,.88);
          const px=x+(v*dx-u*dz)/len,pz=z+(v*dz+u*dx)/len;
          if(Math.abs(pz-site.z)>2.4) clump(px,pz,r.range(.69,1.02));
        }
      }
    }
  }
  const g=grass.finish();g.setAttribute('patina',g.getAttribute('color'));
  return g;
}

const ink='#23232b', cedar='#823e28', wood='#83604a', bark='#4e3832';
const red='#c22e19', wine='#721c18', straw='#dda650', cloth='#f4eadd';
const shaft=new T.CylinderGeometry(.5,.5,1,12);
const shard=new T.IcosahedronGeometry(.5);
// Small angular flecks: reserve the rounder twenty-face stone for the
// large exposed fragments at broken corners and along the slope lips.
const fleck=new T.OctahedronGeometry(.5);
const blade=new T.TetrahedronGeometry(.5);
const moss=new T.OctahedronGeometry(.5);
const mp=moss.attributes.position;
for(let j=0;j<mp.count;j++) if(mp.getY(j)===0) mp.setY(j,.29);
const kettle=new T.LatheGeometry([[0,0],[.23,.02],[.38,.17],[.34,.4],[.38,.42],[.38,.47],[.29,.465],[.28,.4],[0,.32]].map(([x,y])=>new T.Vector2(x,y)),12);
const green='#7b8b46';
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
  // Hang the soot-black rice pot from a forked cedar tripod. Retain
  // the ordinary hearth stones, ember light and wind-driven smoke.
  protected ricePot() {
    const yaw=this.yaw;
    for(let i=0;i<3;i++) {
      this.yaw=yaw+i*Math.PI*2/3;
      this.add(shaft,wood,.35,.94,0,.086,2.33,.083,.46);
    }
    this.yaw=yaw;
    this.add(shaft,ink,0,1.32,0,.033,.91,.033);
    for(const y of [1.65,1.71,1.77]) this.add(shaft,straw,0,y,0,.24,.046,.24);
    this.add(kettle,ink,0,.61,0,1,1,1);
    this.add(shaft,'#944625',0,1.017,0,.55,.012,.55);
    for(const side of [-1,1]) this.box(ink,.18*side,1.17,0,.044,.49,.052,side*.84);
  }

  protected tollDecor(d:Decor) {
    if(d.kind==='campfire' && d.tag!=='brazier') {
      this.ricePot();
      return false;
    } else if(d.kind==='banner') {
      this.add(shaft,ink,0,2.76,0,.107,5.52,.107);
      this.box(bark,.79,5.18,0,1.97,.095,.091);
      for(const y of [1.31,4.86,5.28]) this.add(shaft,straw,0,y,0,.15,.091,.15);
      const silk=standard(d.seed);
      this.add(silk,red,0,5.18,0,1,1,1);silk.dispose();
    } else if(d.kind==='house' && d.tag==='bandit-tent') {
      // Cloth only: preserve the existing open A-frame, its ridge, width
      // and entrances. Patch panels and bindings lie along the old slopes.
      // Project the two halves together: the ridge is not an exposed edge.
      const start=this.indices.length;
      for(const side of [-1,1]) {
        for(let i=-3;i<=3;i++) {
          const z=i*.67;
          this.box(i===-3 || i===3 ? wine : i%2 ? '#bb8958' : '#cf9c68',side*1.15,1.25,z,3.51,.102,.67,-side*.811);
          this.box(bark,side*1.15,1.25,z+.32,3.53,.138,.044,-side*.811);
        }
      }
      this.recordRoof(start);
      for(const side of [-1,1]) {
        for(const z of [-2.21,2.21]) this.box(ink,side*1.22,1.32,z,3.83,.141,.18,-side*.811);
        for(const u of [.17,.76,.82]) this.box(u===.76 ? straw : wine,side*(2.3*u+.063),2.5*(1-u)+.062,0,.115,.04,4.68,-side*.811);
      }
      this.box(bark,0,2.53,0,.14,.16,5.37);
      // A lower lean-to along the west fly: lashed to the same ridge,
      // open on both ends. Keep the centre line and shrine spur clear.
      const fly=this.indices.length;
      for(let j=-2;j<=2;j++) {
        this.box(j%2?red:'#dba451',-2.78,1.27,j*.71,4.58,.087,.701,.27);
        this.box(bark,-2.78,1.27,j*.71+.34,4.63,.12,.038,.27);
      }
      this.recordRoof(fly);
      for(const side of [-1,1]) {
        this.box(wood,-4.89,.33,side*1.67,.11,.91,.13,.08);
        this.box(ink,-1.36,.86,side*1.67,.12,1.86,.13,-.05);
      }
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

  // World owns one cap per stretch; cut the embrasures into its visible
  // profile instead of leaving an unbroken rail or drawing a second cap.
  private battlements(s:Solid,w:number,h:number,d:number,r:Rng) {
    if(d>w) this.yaw=Math.PI/2;
    const span=Math.max(w,d),depth=Math.min(w,d);
    const n=Math.round(span/2),pitch=span/n,bed=.17;
    this.box('#77786b',0,bed/2,0,span,bed,depth);
    for(let i=0;i<n;i++) {
      // Leave less than a player's diameter between teeth, including
      // their end half-gaps; the continuous collision still has support.
      const x=pitch*(i+.5)-span/2,width=pitch-r.range(.54,.66),rise=h-bed;
      this.box(r.pick(['#a8a594','#767973','#949481']),x,bed+rise*.42,0,width,rise*.84,depth+.046);
      // At tower height the caps fill the foreground. Seat short courses
      // of chipped slate in place of the single bright limestone slab.
      const cap=ruinStone(s,width+.075,rise*.16,depth+.104,i);
      this.add(cap,'#626962',x,h-rise*.16,0,1,1,1);cap.dispose();
      // A pointed, dark wash runs down from the teeth, over the parapet.
      for(const side of [-1,1]) for(let j=0;j<3;j++) {
        const drop=r.range(.54,1.89);
        this.add(moss,r.pick(['#404840','#535e36','#363e3e']),x+r.range(-.4,.4),.28-drop/2,
          side*(depth/2+.052),r.range(.09,.37),drop,.098,r.range(-.07,.07));
      }
    }
    this.yaw=0;
  }

  private fractures(s:Solid,w:number,h:number,d:number,r:Rng) {
    const {min}=s.box;
    const hall=s.tag==='hall-wall'||s.tag==='hall-pier';
    const stump=s.tag==='fort-tower' && h<6;
    const bank=s.tag==='fort-wall' && min.x>14;
    const lip=breachEnd(s,w,d);
    const tones=['#8b8675','#ac9a7c','#cfbb9b','#646459','#777b68'];
    const grass=(x:number,y:number,z:number)=>{
      for(let j=0;j<5;j++) {
        const a=r.range(-1.12,1.12),len=r.range(.21,.63);
        this.add(blade,r.pick(['#818445','#9c9c55','#515632']),x-Math.sin(a)*len*.24,
          y+.24*len*Math.cos(a),z+r.range(-.08,.08),.078,len,.092,a);
      }
    };
    // Only the margins retain bits of the upper courses. Keep the middle
    // of the authored tread open, particularly on the kick pair.
    if(hall||stump||bank||lip) {
      const turn=bank||(hall&&d>w+.1&&w<1);
      if(turn) this.yaw=Math.PI/2;
      const span=turn?d:w,depth=turn?w:d;
      const n=Math.ceil(Math.min(span,4.6)/.58);
      for(let i=0;i<n;i++) {
        const u=(i+.5)/n;
        const x=lip?lip*(span*.5-3.7*u):span*(u-.5),z=depth/2-.15;
        const rise=(hall?1.02:1.16)*(.14+.86*(lip?u:1-u))*r.range(.69,1.19);
        const side=stump||hall?1:-1;
        if(i%4===2) {grass(x,h,side*z); continue;}
        const size=Math.min(.83,(lip?3.7:span)/n*r.range(.88,1.25));
        const depthJitter=r.range(.36,.54);
        this.box(r.pick(tones),x,h+.16*rise-.05,side*z,size,.67*rise+.12,depthJitter,r.range(-.22,.22));
        if(rise>.27) this.add(shard,r.pick(tones),x-.071,h+rise*.49,side*z+.032,size*1.14,rise,.62,r.range(-.42,.42));
        if(i%3===0) grass(x,h+rise*.63,side*z);
        if(hall && depth>2) this.add(shard,r.pick(tones),x,h+.15*rise,-z,size,rise,.59,r.range(-.52,.52));
      }
      this.yaw=0;
    }
    // The hall's exposed roof line still carries burnt tie beams, peg
    // ends and green growth. One lintel has slid down its jamb.
    if(hall) {
      const turn=d>w && w<1;
      if(turn) this.yaw=Math.PI/2;
      const span=turn?d:w,depth=turn?w:d;
      const z=depth*.5;
      for(const side of [-1,1]) {
        const a=r.range(-.075,.075);
        this.box(bark,0,h-.46,side*z,span-.035,.18,.27,a);
        for(let x=-span/2+.23;x<span/2;x+=.91) {
          this.box(ink,x,h-.59+x*a,side*(z+.031),.21,.24,r.range(.42,.68),a+.07);
          if(r.chance(.55)) grass(x,h-.4+x*a,side*(z+.075));
        }
      }
      this.yaw=0;
      if(min.x===-6.5 && d>2) {
        this.box('#70402b',.19,1.47,d/2+.27,2.99,.26,.32,-.59);
        this.box(ink,.12,1.34,d/2+.305,2.89,.086,.341,-.59);
      }
      if(min.x===0) this.box(wood,-.35,.76,d/2+.49,2.94,.23,.28,-.07);
    }
    // Scatter a low fan below the breaks. Bury the wide end in the wall;
    // outer chips lie almost flush with the ground and don't imply steps.
    if(hall||bank||stump||s.tag==='fallen-section'||(lip && s.tag==='fort-wall')) {
      const foot=6-min.y;
      for(const side of [-1,1]) {
        if((lip && side!==lip)||(bank && side>0)) continue;
        const cx=side*w*.5,cz=stump?d/2:0;
        for(let i=0;i<14;i++) {
          const t=r.next(),reach=(stump||lip?1.94:1.23)*t;
          const x=cx+side*reach,z=cz+r.range(-1,1)*(.67+t*.92);
          const size=(1-t)*.89+.12;
          this.add(t>.34?fleck:shard,r.pick(tones),x,foot+.025,z,size*r.range(.8,1.6),size*r.range(.47,1),size*r.range(.71,1.47),r.range(-.48,.48));
          if(hall && t<.38) this.add(shard,r.pick(tones),cx+side*reach*.48,foot+.61-t,z,
            size*.91,size*1.1,size,r.range(-.68,.68));
          if(i%9===1) grass(x,foot,z);
        }
      }
    }
    if(s.tag==='fort-tower' && !stump) {
      // Broken tile and scattered grit on the lookout floor. Keep the
      // archer's station and approach bare; cluster debris at the rim.
      for(let i=0;i<43;i++) {
        const x=r.range(-.48,.48)*w,z=r.pick([-1,1])*r.range(.29,.48)*d;
        this.add(fleck,r.pick(tones),x,h-.012,z,r.range(.12,.58),r.range(.09,.21),r.range(.13,.58),r.range(-.25,.25));
        if(i%11===0) grass(x,h,z);
      }
    }
  }

  private ruinDetails(s:Solid,w:number,h:number,d:number) {
    // The thin stone cheeks of the inlaid vine belong to the same pier.
    // Only its core carries arrow slits and the captured standard.
    if(s.tag==='gatehouse' && w<.5) return;
    const {min,max}=s.box;
    const r=new Rng(Math.round(min.x*173+min.z*57+max.y*73));
    this.fractures(s,w,h,d,r);
    const spill=s.tag==='rubble'||s.tag==='fallen-section';
    const stump=s.tag==='fort-tower' && h<6;
    if(spill||stump||s.tag==='gatehouse'||s.tag==='hall-wall') {
      // Broken flagstones and grit, clustered at the edges rather than a
      // second landing above the tread. Even the biggest fragments are
      // embedded up to their shoulders in the collapsed masonry.
      for(let i=0;i<(spill?2:1)*(w+d);i++) {
        const x=r.range(-.48,.48)*w,z=r.pick([-1,1])*r.range(spill?.06:.39,.49)*d;
        const size=r.range(.11,spill?.72:.45);
        this.add(fleck,r.pick(['#817669','#c1b39b','#66695f','#53544a',green]),x,h-.022,z,
          size,r.range(.11,.158),size*r.range(.52,1),r.range(-.12,.12));
      }
    }
    // Interlock fallen stones over the vertical lips of the rubble runs.
    // The breast of each step stays visible, not another straight stair.
    const apron=s.tag==='rubble' && w>6 && d<1;
    const collapse=stump||s.tag==='fallen-section';
    if(apron||collapse||(s.tag==='rubble' && w<2)) {
      const sign=apron && max.z<=-120?-1:1;
      const drop=collapse?1.1:.4;
      const span=stump?w-2:w;
      const tones=['#746f68','#b3afa4','#616962','#4a4f44','#a4997e'];
      for(let x=-span/2+.18;x<span/2;x+=r.range(.25,.53)) {
        const size=r.range(.45,.98),tall=r.range(.48,1.05)*drop;
        const u=x+(stump?1:0),sink=r.range(.39,.79);
        this.add(size<.7?fleck:shard,r.pick(tones),u,h-tall*sink,sign*(d/2+r.range(-.15,.08)),
          size,tall,r.range(.38,.8),r.range(-.39,.39));
        if(collapse) {
          // Rubble piles up from the foot, not a row of hanging teeth.
          this.add(shard,r.pick(tones),u,h-drop+.08,d/2+r.range(.04,.22),
            size*1.21,r.range(.42,.94),r.range(.62,1.1),r.range(-.3,.3));
        }
      }
    }
    if(s.tag==='arch-springer') {
      // The two broken starts of a segmental arch. Radial voussoirs
      // spring from the passage jambs, never across the missing centre.
      const sign=max.z<-145?1:-1;
      for(const side of [-1,1]) {
        this.yaw=side*Math.PI/2;
        const wedge=new T.BoxGeometry(.83,.248,.184);
        const p=wedge.attributes.position;
        for(let j=0;j<p.count;j++) p.setY(j,p.getY(j)*(1+side*sign*p.getX(j)/1.49));
        for(let i=0;i<6;i++) {
          const a=.086+i*.176;
          const reach=1.49*(1-Math.cos(a))-.095;
          this.add(wedge,i===0?'#6c6558':r.pick(['#d7c5a4','#b19c7c','#dccbb0']),
            side*sign*(d/2-reach),1.49*Math.sin(a)-.61,w/2+.064,1,1,1,a*side*sign);
        }
        wedge.dispose();
      }
    }
    const tower=s.tag==='fort-tower'||s.tag==='gatehouse';
    if(tower && !stump) {
      // A weather-darkened arrow slit and its two chipped lintels.
      for(let face=0;face<4;face++) {
        this.yaw=face*Math.PI/2;
        const span=face%2?d:w, z=(face%2?w:d)/2+.079;
        if(s.tag==='gatehouse' && face===1 && max.z<-145) {
          // A captured standard lashed flat to the remaining road pier.
          this.box(wood,0,h-.34,z+.06,2.3,.13,.225,.043);
          for(const x of [-.86,.86]) this.box(ink,x,h-.34+x*.043,z-.049,.09,.17,.255);
          const fabric=standard(22);
          this.add(fabric,red,-.7,h-.33,z+.14,.86,.97,.58);fabric.dispose();
        }
        for(const side of [-1,1]) {
          const x=span*.279*side;
          this.box('#23262a',x,h-1.73,z-.04,.21,1.08,.143);
          for(const end of [-1,1]) this.box('#726f62',x,h-1.73+end*.55,z-.036,.62,.16,.231,end*.018);
        }
      }
    }
    if(tower||s.tag==='fort-wall'||s.tag==='fort-parapet'||s.tag==='hall-wall'||s.tag==='fallen-section') {
      for(let face=0;face<4;face++) {
        this.yaw=face*Math.PI/2;
        const span=face%2?d:w,z=(face%2?w:d)/2;
        const broken=span<=2.01||stump||s.tag==='fallen-section';
        const torn=face%2===1 && breachEnd(s,w,d)===(face===1?1:-1);
        // The torn ends have a ragged succession of projecting blocks
        // between the cap and foot, not extra steps on top of a route.
        if(broken) for(let j=.32;j<h-.23;j+=r.range(.48,.79)) {
          const x=span*r.range(-.32,.32),size=r.range(.31,.71);
          this.add(shard,r.pick(['#666e69','#9b9785','#83887b']),x,j,z-(torn?.24:.065),
            Math.min(span,size*1.64),size,torn?.94:.52,r.range(-.42,.42));
        }
        // Moss collects beneath damp joints, not in midair beyond a break.
        if(torn) continue;
        for(let i=0;i<Math.round(span/(broken?1.85:3.6));i++) {
          const x=r.range(-.34,.34)*span, y=h-r.range(.14,Math.min(1.8,h*.55));
          for(let j=0;j<5;j++) {
            const t=r.range(.07,.25),drop=Math.min(y,r.range(.24,1.19));
            const u=T.MathUtils.clamp(x+r.range(-.51,.51),-.41*span,.41*span);
            this.add(moss,j%3?green:'#596347',u,y-drop/2,z-.016,t,drop,.256,r.range(-.14,.14));
          }
        }
      }
    }
    this.yaw=0;
  }

  protected tollSolid(s:Solid,w:number,h:number,d:number,r:Rng) {
    if(s.group===2001) {
      if(s.tag==='bridge') {
        // Recess the dark bed beneath warm planks, never stack them on
        // top of the deck. A shallow ink joint keeps the tread flush.
        const n=Math.ceil(w/.39), step=w/n;
        this.box(bark,0,(h-.009)/2,0,w,h-.009,d-.024);
        for(let i=0;i<n;i++) {
          const x=(i+.5)*step-w/2;
          this.box(r.pick(boards),x,h-.032,0,step-.018,.064,d);
          for(const sign of [-1,1]) this.box(ink,x,h-.002,sign*(d/2-.31),.05,.007,.051);
        }
        for(const sign of [-1,1]) this.box(ink,0,h*.42,sign*(d/2-.026),w-.028,h*.63,.072);
      } else if(s.tag==='beam') {
        const n=Math.ceil(w/2.25), span=w-.16;
        // Let the end posts own both end faces, the handrail the top.
        this.box(bark,0,h*.48,0,span,h*.92,d*.88);
        for(const f of [.12,.52,.87]) this.box(f===.52?wood:cedar,0,h*f,0,span-.024,.17*h,d);
        this.box(ink,0,.971*h,0,span,.058*h,d+.024);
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
    } else if(s.group===101 && s.tag==='merlons') {
      this.battlements(s,w,h,d,r);
    } else if(s.group===101 && s.material==='stone') {
      const g=ruinStone(s,w,h,d);
      this.add(g,'#8c928c',0,0,0,1,1,1);g.dispose();
      this.ruinDetails(s,w,h,d);
    } else if(s.group===101 && s.tag==='palisade') {
      if(d>w) this.yaw=Math.PI/2;
      const span=Math.max(w,d), depth=Math.min(w,d), count=Math.max(1,Math.round(span/.46)), pitch=span/count;
      // Back every joint right out to the shoulders, including the short
      // vault runs. Only the last four centimetres break the skyline.
      const crest=h-.04, band=Math.min(.6,h*.18);
      const bed=crest-band;
      this.box('#302528',0,bed/2+.01,0,span,bed-.02,.86*depth);
      this.box(ink,0,crest-band/2,0,span,band,depth);
      for(let i=0;i<count;i++) {
        const x=(i+.5)*pitch-span/2, tip=band*r.range(.55,1);
        this.add(shaft,r.pick([wood,cedar,bark,'#684633']),x,(h-tip)/2,0,pitch,h-tip,depth);
        this.add(spike,r.pick(['#be8756','#94542d','#d29b60']),x,h-tip/2,0,pitch,tip,depth+.018);
        if(i%4===1) for(const f of [.36,.72]) for(const k of [-1,0,1])
          this.box(k===0?ink:straw,x,h*f+k*.071,0,.16,.06,depth+.094);
      }
      for(const f of [.36,.72]) this.box(ink,0,h*f,0,span-.024,.17,depth+.051);
      // Short tied pennants, below the sharpened tips. No pole or extra
      // height on a vault gap, and no decoration across a gate opening.
      for(let x=-span/2+2.7;x<span/2-1;x+=5.5) for(const side of [-1,1]) {
        const z=side*(depth/2+.052);
        this.box(red,x,h*.525,z,1.08,h*.44,.033);
        this.box(ink,x,h*.565,z,.69,.69,.049,.785);
        for(let i=-1;i<=1;i++) this.box(cloth,x+.144*i,h*.565-.05*i,z,.066,.46,.06,-.33);
      }
      // Mismatched planks nailed over the older split stakes. Keep the
      // braces under the crest, fitting short runs between vault gaps.
      if(span>5) for(const side of [-1,1]) {
        const x=-span/2+Math.min(span-1.42,4.76);
        for(let j=0;j<3;j++) this.box(r.pick(boards),x+r.range(-.25,.25),h*.51+j*.225,
          side*(depth/2+.092+.027*j),2.12,.19,.049,.26-j*.065);
        this.box(bark,x-.27,h*.58,side*(depth/2+.176),.16,1.49,.061,-.27);
      }
    } else if(s.group===101 && (s.tag==='crate'||s.tag==='wall-post'||s.tag==='barricade')) {
      if(d>w) this.yaw=Math.PI/2;
      const span=Math.max(w,d), depth=Math.min(w,d);
      const n=Math.ceil(h/.48), dy=h/n;
      for(let j=0;j<n;j++) this.box(r.pick([wood,bark,'#9d6441']),0,(j+.5)*dy,0,span,dy-.009,depth);
      // End grain owns the contact plane. The dark board backs only
      // the joints, 16 mm behind the planks. Wrap the black stiles over
      // both edges instead of drawing a second skin flush on either side.
      const toe=s.tag==='barricade'?.024:0;
      for(const sign of [-1,1]) {
        this.box(ink,sign*(span/2-.089),(h+toe)/2,0,.146,h-toe,depth+.038);
        for(const end of [-1,1]) this.box(ink,end*(span/2-.061),(h+toe)/2,sign*(depth/2-.056),.15,h-toe,.146);
      }
      for(const f of [.13,.86]) this.box(cedar,0,h*f,0,span+.065,.12,depth+.065);
      if(s.tag==='barricade') for(const side of [-1,1]) {
        const a=Math.atan2(h*.68,span-.27);
        this.box(boards[0],0,h*.5,side*(depth/2+.042),Math.hypot(span-.27,h*.68),.17,.069,a*side);
        for(const end of [-1,1]) this.box(ink,end*(span/2-.18),h*(.5+.31*side*end),side*(depth/2+.078),.073,.073,.027);
      }
    } else return false;
    return true;
  }
}
