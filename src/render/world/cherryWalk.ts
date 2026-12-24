import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute } from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import type { Forms } from './forms';
import { cherryLamp } from './cherryLamp';
import type { Box3 } from '../../core/math';
import { GARDEN_PLAN as plan } from '../../world/journey/palace/gardenPlan';
import { SCENE_PARTS } from '../../world/journey/palace/gardenScenes';

/** The walk is built from authored collision boxes, including saved levels
 * raised to a new altitude. Each entry owns exactly one generic solid. */
export interface Member { kind:'deck'|'rail'|'step'|'pier'|'ledge'; box:Box3; lamp?:number; rim?:boolean }
export function cherryWalk(walls:readonly Solid[]) {
  const tag=SCENE_PARTS.path;
  if(!walls.some(s=>s.tag===tag.deck)) return;
  const parts=new Map<Solid,Member>();
  for(const s of walls) {
    const kind=s.tag===tag.deck?'deck':s.tag===tag.rail?'rail':s.tag===tag.pier?'pier':null;
    if(kind) parts.set(s,{kind,box:s.box});
  }
  // Other buildings have ledges too. Take only the wooden grips touching
  // the side of a walk pier, not a house sill or the summer stonework.
  const piers=[...parts.values()].filter(m=>m.kind==='pier');
  for(const s of walls) if(s.tag==='garden-ledge'&&s.material==='wood') {
    const {min:a,max:b}=s.box;
    if(piers.some(({box:{min:p,max:q}})=>a.y>=p.y&&b.y<q.y&&a.x<=q.x+.01&&b.x>=p.x-.01&&a.z<=q.z+.01&&b.z>=p.z-.01))
      parts.set(s,{kind:'ledge',box:s.box});
  }
  // The three earthbound stairs have nested boxes; trim at the next
  // nose. The upper flights overlap by 10 cm but stay open underneath:
  // their undersides, not the ground, set the headroom in the lane.
  for(const {rect:r,rises,to} of plan.tiers.stairs) {
    const flight=walls.filter(({tag,material,box:{min:a,max:b}})=>tag==='court-stair'&&material==='wood'&&
      Math.abs(a.z-r.z0)<.01&&Math.abs(b.z-r.z1)<.01&&a.x>=r.x0-.01&&b.x<=r.x1+.01)
      .sort((a,b)=>a.box.max.y-b.box.max.y);
    flight.forEach((s,i)=>{
      const {min,max}=s.box,next=flight[i+1]?.box;
      const box=to==='high'||!next?s.box:rises==='+x'?{min,max:{...max,x:next.min.x}}:{min:{...min,x:next.max.x},max};
      parts.set(s,{kind:'step',box});
    });
  }
  // Four short bars around the living cherry. Mark them by position,
  // not by build order; none carries a lantern into the branches.
  const hole=plan.tiers.hole;
  const bars:Member[]=[];
  for(const m of parts.values()) if(m.kind==='rail') {
    const {min:a,max:b}=m.box,x=(a.x+b.x)/2,z=(a.z+b.z)/2;
    if(x>=hole.x0-.2&&x<=hole.x1+.2&&z>=hole.z0-.2&&z<=hole.z1+.2) {
      m.rim=true;
      continue;
    }
    if(Math.max(b.x-a.x,b.z-a.z)<2.4) continue;
    if(plan.tiers.stairs.some(({rect:r})=>x>r.x0-1&&x<r.x1+1&&z>r.z0-1&&z<r.z1+1)) continue;
    bars.push(m);
  }
  const count=Math.min(bars.length,16);
  for(let i=0;i<count;i++) bars[Math.floor((i+.5)*bars.length/count)].lamp=i%2?1:-1;
  return parts;
}

const unit=new BoxGeometry(),grain=['#976649','#a27254','#af7d59','#a37354','#b07d56'];
const beam='#57382e',end='#39272a',cap='#89472f';

/** One small indexed drawing per solid, baked straight into the cell's ink
 * geometry. Local +u follows travel, v goes across it. No tick or lights. */
export function drawWalk(f:Forms,{kind,box:{min:a,max:b},lamp,rim}:Member) {
  const x=(a.x+b.x)/2,z=(a.z+b.z)/2,w=b.x-a.x,d=b.z-a.z,h=b.y-a.y;
  // Continue the same plank direction through all four pieces round the bole.
  const hole=plan.tiers.hole;
  const surround=kind==='deck'&&a.x<=hole.x1&&b.x>=hole.x0&&a.z<=hole.z1&&b.z>=hole.z0;
  const along=kind==='step'||surround||w>d,L=along?w:d,W=along?d:w;
  const r=new Rng(Math.round(73*a.x+97*b.z+179*b.y));
  const points:number[]=[],tints:number[]=[],tri:number[]=[],c=new Color();
  const vertex=(u:number,y:number,v:number,light:number)=>{
    points.push(x+(along?u:-v),b.y+y,z+(along?v:u));
    tints.push(c.r*light,c.g*light,c.b*light);
  };
  function timber(color:string,u:number,y:number,v:number,length:number,height:number,width:number,shear=0,slope=0) {
    const base=points.length/3,p=unit.attributes.position;
    c.set(color);
    for(let j=0;j<p.count;j++) vertex(u+p.getX(j)*length,y+p.getY(j)*height+p.getX(j)*slope,v+p.getZ(j)*width+p.getX(j)*shear,p.getY(j)>0?1:.71);
    for(const i of unit.index!.array) tri.push(base+i);
  }
  if(kind==='pier') {
    // Two full-depth baulks socket into one foundation stone. The recessed
    // infill closes their seam: no false gap to dash between or toe holds.
    const foot=Math.min(h-.32,1.06),rise=h-foot;
    timber('#777573',0,-h+foot/2,0,L,foot,W);
    timber('#a49b86',0,-rise-.055,0,L+.025,.106,W+.025);
    timber(end,0,-rise/2,0,L*.62,rise,W-.126);
    for(const side of [-1,1]) {
      const u=side*L*.293;
      timber('#6c4233',u,-rise/2,0,L*.414,rise,W);
      for(const v of [-1,1]) timber('#9d6947',u+.147*side,-rise/2,v*W/2,.061,rise-.12,.014);
    }
    for(const y of [-.13,-rise+.125]) timber(end,0,y,0,L+.03,.166,W+.032);
    // Mortised knee braces on each face; no invented footholds outside
    // the paired posts, nor a beam hanging into the ground lane.
    for(const face of [-1,1]) for(const side of [-1,1])
      timber('#865333',side*L*.222,-.55,face*(W/2+.04),L*.46,.17,.106,0,side*.76);
  } else if(kind==='ledge') {
    // The full, pale top is standable. Set the joists INSIDE the .30 m
    // solid to leave all the headroom Garrison gives the player below.
    for(const side of [-1,1]) {
      timber(beam,side*(L*.5-.212),-(h+.092)/2,0,.225,h-.092,W);
      timber('#c28e5f',0,-.047,side*W*.25,L,.094,W*.5-.01);
      timber('#edc47b',0,-.029,side*W*.5,L-.02,.036,.016);
    }
  } else if(rim) {
    // A mitred octagon over the rectangular collision rim. The two long
    // sides own the four diagonal joints. Their inner tips reach 14 cm
    // into the square at most. Keep these in the ordinary wood batch.
    const R=(hole.x1-hole.x0+plan.tiers.rail.thick)/2,cut=.236,run=R-cut;
    const inward=Math.sign(along?hole.z0+hole.z1-2*z:2*x-hole.x0-hole.x1);
    for(const [tint,y,thick,wide] of [[cap,-.049,.098,.193],[beam,-h*.55,.07,.105],[end,-h+.04,.08,.178]] as const) {
      timber(tint,0,y,0,run*2,thick,wide);
      if(along) for(const s of [-1,1]) timber(tint,s*(R-cut/2),y,inward*cut/2,cut,thick,wide*1.4,s*inward*cut);
    }
    for(const s of [-1,1]) {
      timber(beam,s*run,-h/2,0,.152,h,.158);
      timber('#c89052',s*run,-.135,0,.168,.046,.174);
      // Petals drift up against the foot, leaving the outer lanes bare.
      for(let i=0;i<22;i++) {
        const u=s*(run-r.range(-.04,.52)),v=-inward*(.115+r.next()**2*.09);
        const k=points.length/3,t=r.range(.022,.057),y=-h+r.range(.016,.027);
        c.set(r.pick(['#ffb0be','#ffe3d4','#f38b97']));
        vertex(u-t,y,v,.84);vertex(u,y,v+t*.7,1);vertex(u+t,y+.004,v,1);vertex(u,y,v-t*.61,.9);
        tri.push(k,k+1,k+2,k,k+2,k+3);
      }
    }
  } else if(kind==='rail') {
    // A thumb of iron on each end, and daylight between the two rails.
    const n=lamp?2:Math.max(1,Math.ceil(L/1.64)),post=Math.min(.132,L*.4);
    for(let i=0;i<=n;i++) {
      const u=(L-post)*(i/n-.5);
      timber(beam,u,-(h+.064)/2,0,post,h-.064,.13);
      timber(end,u,-h+.06,0,post+.018,.09,.15);
    }
    timber(cap,0,-.044,0,L,.088,W);
    if(lamp) {
      // Peg the lantern to the central upright, in the opening below
      // the cap. Split the middle bar so it never cuts the paper shade.
      const u=lamp*.266,half=.196;
      timber(beam,(-L/2+u-half)/2,-h*.57,0,L/2+u-half,.064,.086);
      timber(beam,(L/2+u+half)/2,-h*.57,0,L/2-u-half,.064,.086);
      cherryLamp(f,x,a.y,z,along?lamp:0,along?0:lamp);
    } else timber(beam,0,-h*.57,0,L,.064,.086);
  } else {
    const step=kind==='step',n=step?1:Math.max(1,Math.round(L/.425)),pitch=L/n;
    // Top-facing patches use the same weathered ink as the rest of the
    // timber, not hundreds of tiny cubes for peg heads and edge scuffs.
    function mark(tint:string,u:number,v:number,du:number,dv:number) {
      const k=points.length/3;
      c.set(tint);
      vertex(u-du,.003,v-dv,.93); vertex(u-du,.003,v+dv,1);
      vertex(u+du,.003,v+dv,1); vertex(u+du,.003,v-dv,.93);
      tri.push(k,k+1,k+2,k,k+2,k+3);
    }
    // Inset a dark joint behind each pair of board ends and between the
    // treads. The continuous underside also closes the view through seams.
    timber(step?'#704737':end,0,-(h+.068)/2,0,L,h-.068,W-.009);
    for(let i=0;i<n;i++) {
      const u=(i+.5)*pitch-L/2;
      timber(r.pick(grain),u,-.036,0,pitch-.014,.072,W);
      for(const side of [-1,1]) {
        const v=side*(W/2-.21);
        mark('#493432',u,v,.021,.021);
        const wear=step?.34:.19;
        mark('#dca770',u+side*(pitch/2-.019),r.range(-.5+wear,.5-wear)*W,.009,W*r.range(.06,wear));
      }
      // Short, tapered grain strokes. Petal windrows settle against the
      // rails, so even a hard turn still reads as a clear running line.
      for(let j=0;j<3;j++) {
        const m=u+r.range(-.3,.3)*pitch,v=r.range(-.27,.27)*W,k=points.length/3;
        c.set(j?'#795037':'#dab481');
        vertex(m,.002,v-.18*W,1);vertex(m-.01,.002,v+.21*W,1);vertex(m+.012,.002,v,.83);
        tri.push(k,k+1,k+2);
      }
      for(let j=0;j<(step?3:surround?14:7);j++) {
        const m=u+r.range(-.32,.32)*pitch,v=(r.chance(.5)?1:-1)*(.5*W-.075-r.next()**3*(W*.48-.1));
        const k=points.length/3,angle=r.next()*6.28,t=r.range(.021,.049),du=Math.cos(angle)*t,dv=Math.sin(angle)*t;
        c.set(r.pick(['#f79aaf','#ffccce','#ffe1d4']));
        vertex(m-du,.009,v-dv,.86); vertex(m-.56*dv,.006,v+.56*du,1);
        vertex(m+du,.013,v+dv,1);vertex(m+.62*dv,.006,v-.62*du,.87);
        tri.push(k,k+1,k+2,k,k+2,k+3);
      }
    }
    for(const side of [-1,1]) {
      const v=side*(W/2-.051);
      timber(beam,0,-.154,v,L,.152,.119);
      if(!step) timber('#68402e',0,-h-.063,v-side*.14,L,.154,.163);
    }
    if(!step) for(let i=0;i<Math.floor(L/1.7);i++) {
      const u=L*((i+.5)/Math.floor(L/1.7)-.5);
      timber(beam,u,-h-.049,0,.17,.136,W-.08);
    }
  }
  const g=new BufferGeometry().setIndex(tri);
  g.setAttribute('position',new Float32BufferAttribute(points,3));
  g.setAttribute('color',new Float32BufferAttribute(tints,3));
  f.litter(g,true);
}
