import * as T from 'three';
import type { Solid } from '../../core/contract';
import { Rng } from '../../core/math';
import { EMPRESS_COURT_BRIDGE, HAMLET_BROOK_BRIDGE, KING_FORT_BRIDGE, SNOW_BROOK_BRIDGE, WOOD_BRIDGES, WOOD_BRIDGE_TAGS as tag, type WoodBridgeSpec } from '../../world/journey/woodBridge';
import { Faces, lamplight } from './firstBridge';

type Point=[number,number,number];
const ink='#2a1c1a', steel='#393337', brass='#c99348', snow='#edf2fa';
const tau=2*Math.PI;

// All joinery is described in (across, up, along). Only the fort runs east.
class Frame extends Faces {
  constructor(private east:boolean) { super(); }
  world([x,y,z]:Point):Point { return this.east?[z,y,x]:[x,y,z]; }
  override quad(a:Point,b:Point,c:Point,d:Point,color:string,k=1) {
    super.quad(this.world(a),this.world(b),this.world(c),this.world(d),color,k);
  }
  // Turn the finials, paper shades and stove-black roof caps about their own post.
  ring(x:number,y:number,z:number,r:number,h:number,top:number,color:string,n=12) {
    const p=(i:number,r:number,h:number):Point=>[x+r*Math.sin(tau*i/n),y+h,z+r*Math.cos(tau*i/n)];
    for(let i=0;i<n;i++) this.quad(p(i,r,0),p(i+1,r,0),p(i+1,top,h),p(i,top,h),color,.94+.16*Math.cos(tau*i/n));
  }
}

function finial(g:Frame,x:number,y:number,z:number,k:number) {
  g.ring(x,y,z,.115*k,.049*k,.067*k,brass,8);
  g.ring(x,y+.049*k,z,.067*k,.06*k,.095*k,steel,8);
  g.ring(x,y+.109*k,z,.095*k,.06*k,.074*k,'#956530',8);
  g.ring(x,y+.169*k,z,.074*k,.095*k,0,brass,8);
}

function corner(g:Frame,paper:Frame,lights:Point[],post:Solid,y:number,red:string,cold:boolean,mid:number) {
  const {min:a,max:b}=post.box, [centre,top,z]=g.world([(a.x+b.x)/2,b.y,(a.z+b.z)/2]);
  const r=(b.x-a.x)/2,lit=post.tag===tag.lamp,h=top-(lit?.72:.25);
  // Offset the eaves away from the lane; even the widest cap stops at the kerb.
  const side=Math.sign(centre-mid);
  let x=centre;
  const band=(radius:number,lo:number,hi:number,color:string)=>g.block(x-radius,x+radius,lo,hi,z-radius,z+radius,color);
  band(r-.012,a.y,h,red);
  band(r,y-.24,y+.1,steel);
  band(r,y+.1,y+.121,brass);
  band(r-.006,h-.147,h-.044,steel);
  band(r,h-.078,h-.053,brass);
  x+=side*.019;
  band(r+.019,h-.044,h,ink);
  band(r+.014,h,h+.022,cold&&!lit?snow:brass);
  if(!lit) { finial(g,x,h+.022,z,.87); return; }
  x=centre+side*(.215-r);
  const shade=['#ec6621','#ffa332','#ffca56','#ffdf77','#ffec93'];
  const radius=(j:number)=>.177-.049*((j-5)/5)**4;
  for(let j=0;j<10;j++) {
    const u=h+.022+j*.042;
    paper.ring(x,u,z,radius(j),.042,radius(j+1),shade[Math.min(j,9-j)]);
    if(j) paper.ring(x,u,z,radius(j)+.002,.005,radius(j)+.002,'#c27432');
  }
  lights.push(g.world([x,h+.23,z]));
  band(.178,h+.442,h+.48,ink);
  band(.212,h+.48,h+.51,steel);
  // Four flared eaves with a small brass button above the ridge.
  for(const s of [-1,1]) {
    const u=h+.51,v=h+.607;
    g.quad([x-.215,u,z+s*.215],[x+.215,u,z+s*.215],[x+.06,v,z+s*.06],[x-.06,v,z+s*.06],cold?snow:ink);
    g.quad([x+s*.215,u,z-.215],[x+s*.215,u,z+.215],[x+s*.06,v,z+.06],[x+s*.06,v,z-.06],cold?snow:steel);
  }
  band(.063,h+.597,h+.61,ink);finial(g,x,h+.61,z,.42);
}

// A blind vault on each water face. The stream meets a dark recess just
// 11 cm inside the solid; the stone ring and its soffit hide the join.
function abutments(g:Frame,rails:Solid[],midX:number,midZ:number,half:number,height:(z:number)=>number,rng:Rng,shallow:boolean) {
  // The mill brook nearly reaches the deck. Give it a thinner sill and
  // a flatter arch so the centre of the mouth clears the waterline.
  const crown=height(midZ)-(shallow?.31:.49);
  const rise=half*(shallow?.39:.52), stone=shallow?.105:.155;
  const arch=(z:number)=>crown-rise*((z-midZ)/half)**2;
  for(const {box:{min:a,max:b}} of rails) {
    const side=a.x<midX?-1:1,x=side<0?a.x:b.x, back=x-side*.11;
    const top=Math.min(height(a.z),height(b.z))-(shallow?.115:.2);
    if(top<=a.y) continue;
    const point=(z:number,y:number,inset=.013):Point=>[x-side*inset,Math.max(a.y,y),z];
    const u=a.z,v=b.z;
    // Each course stops on this particular piece's surveyed bed, including
    // the shadow at the back of the arch. No added surface across the water.
    g.quad([back,a.y,u],[back,a.y,v],[back,top,v],[back,top,u],'#100f15');
    const left=arch(u),right=arch(v);
    const low=Math.max(a.y,Math.min(left,right)+stone);
    const n=Math.max(1,Math.round((top-low)/.31));
    const course=(h:number,j:number)=>top+(Math.max(a.y,h+stone)-top)*j/n;
    for(let j=0;j<n;j++) {
      const color=rng.pick(['#625c56','#726e67','#776f65','#5f5f5e']);
      g.quad(point(u+.006,course(left,j)-.009),point(v-.006,course(right,j)-.009),
        point(v-.006,course(right,j+1)),point(u+.006,course(left,j+1)),color);
    }
    if(Math.max(left,right)+stone<a.y) continue;
    const lip=(z:number)=>point(z,arch(z),-.025);
    const rim=(z:number)=>point(z+.036*(z-midZ)/half,arch(z)+stone,-.025);
    g.quad(lip(u),lip(v),point(v,right,.11),point(u,left,.11),'#332b28');
    g.quad(lip(u+.007),lip(v-.007),rim(v-.007),rim(u+.007),rng.pick(['#aba193','#a2957e','#8c8479']));
  }
}

function crossing(spec:WoodBridgeSpec,deck:Solid[],posts:Solid[],piers:Solid[],rails:Solid[]) {
  const east=spec.axis==='x', fort=spec===KING_FORT_BRIDGE, cold=spec===SNOW_BROOK_BRIDGE, court=spec===EMPRESS_COURT_BRIDGE;
  const g=new Frame(east),paper=new Frame(east),lights:Point[]=[],rng=new Rng(spec.group);
  const along=spec.axis,across=east?'z':'x';
  const first=deck[0].box, last=deck[deck.length-1].box;
  const start=first.min[along], end=last.max[along], length=end-start;
  const l=first.min[across], r=first.max[across], base=first.max.y;
  const red=fort?'#633521':court?'#bc3520':cold?'#783124':'#983e24';
  const wood=fort?'#74462c':court?'#a34c33':cold?'#843b28':'#995535';
  // Connect tread centres, not their sharp steps. End half-treads are flat;
  // the maximum visual deviation is half a riser, on either side of a joint.
  function height(z:number) {
    const t=Math.max(0,Math.min(deck.length-1,(z-start)*deck.length/length-.5));
    const i=Math.floor(t),a=deck[i].box.max.y;
    return a+(deck[Math.ceil(t)].box.max.y-a)*(t-i);
  }
  const count=Math.round(length/(fort?.365:.28)),pitch=length/count;
  const shallow=spec===HAMLET_BROOK_BRIDGE;
  const depth=fort?base-first.min.y:shallow?.19:.32, rail=spec.rail!;
  // The fort's east landing continues past the lamps. Fit both the beams
  // and the braced bays to the actual post centres, not the deck ends.
  const centres=posts.map(({box})=>(box.min[along]+box.max[along])/2);
  const railStart=Math.min(...centres),railEnd=Math.max(...centres);
  for(let i=0;i<count;i++) {
    const u=start+i*pitch,v=start+(i+1)*pitch,y=height(u),h=height(v),k=rng.range(.78,1.21);
    const strip=(a:number,b:number,c:number,d:number,tone:string,tint:number,dy=0)=>{
      g.quad([a,height(c)+dy,c],[a,height(d)+dy,d],[b,height(d)+dy,d],[b,height(c)+dy,c],tone,tint);
    };
    // Flush planks with dark joints, a planed leading edge and tapered grain.
    g.rail((l+r)/2,u,v,y-.022,h-.022,r-l,depth-.022,ink);
    strip(l,r,u,u+.014,ink,1);strip(l,r,u+.014,u+.033,wood,1.56*k);strip(l,r,u+.033,v,wood,k);
    for(let j=0;j<10;j++) {
      const a=rng.range(l+.12,r-.62),b=Math.min(r-.06,a+rng.range(.25,1.23));
      const p=rng.range(u+.044,v-.023),slope=(h-height(u+.033))/(v-u-.033);
      const grain=(x:number,d:number):Point=>[x,h+.003+(p+d-v)*slope,p+d];
      g.quad(grain(a,0),grain(a+.12,.009),grain(b,.005),grain(b-.12,0),wood,k*rng.range(.49,.89));
    }
    for(const side of [-1,1]) {
      const edge=side<0?l:r, x=edge+side*rail.width/2;
      const pin=edge-side*.14;
      strip(pin-.023,pin+.023,u+pitch*.44,u+pitch*.58,ink,1,.005);
      const from=Math.max(u,railStart),to=Math.min(v,railEnd);
      if(from>=to) continue;
      const beam=(width:number,top:number,thick:number,color:string,out=0)=>
        g.rail(x+side*out,from,to,height(from)+top,height(to)+top,width,thick,color);
      beam(rail.width,.106,depth+.106,red);
      beam(rail.width+.016,-.139,.044,ink,.008);
      if(!fort) beam(.082,.304,.067,red);
      beam(fort?.15:.164,rail.height,.116,fort?steel:red);
      if(!fort) beam(.17,rail.height-.099,.017,court?brass:ink);
      if(cold) {
        beam(.176,rail.height+.034,.038,snow);
        const w=rng.range(.12,.25);
        for(let j=0;j<4;j++) {
          const p=u+j*pitch/4;
          strip(edge,edge-side*(w+rng.range(-.07,.06)),p,p+pitch/4,snow,rng.range(.82,1.08),.014);
        }
      }
    }
  }
  // Seal both cut ends of the deck. The King's men still have the full
  // original clearance below: its four stone shoes occupy the existing piles.
  for(const z of [start,end]) g.quad([l,base-depth,z],[l,base,z],[r,base,z],[r,base-depth,z],wood,.7);
  function pier(x:number,z:number,half:number,lo:number,hi:number) {
    const n=Math.max(1,Math.round((hi-lo)/.36));
    g.block(x-half+.03,x+half-.03,lo,hi,z-half+.03,z+half-.03,steel);
    for(let i=0;i<n;i++) {
      const w=half+(i===n-1?.049:0);
      g.block(x-w,x+w,lo+i*(hi-lo)/n,lo+(i+1)*(hi-lo)/n-.01,z-w,z+w,rng.pick(['#817f79','#98938a','#737575']));
    }
  }
  for(const {box:{min:a,max:b}} of piers) pier((a.z+b.z)/2,(a.x+b.x)/2,(b.z-a.z)/2,a.y,b.y);
  if(!fort) {
    for(const {box:{min:a,max:b}} of deck) {
      const top=Math.min(height(a.z),height(b.z))-(shallow?.115:.2);
      if(top>a.y) g.block(a.x,b.x,a.y,top,a.z,b.z,'#343237');
    }
    abutments(g,rails,(l+r)/2,(start+end)/2,length*.265,height,rng,shallow);
  }
  const bays=fort?6:court?8:4,span=(railEnd-railStart)/bays;
  for(const side of [-1,1]) {
    const x=side<0?l-rail.width/2:r+rail.width/2;
    for(let i=0;i<bays;i++) {
      const z=railStart+i*span;
      if(i>0) {
        const h=height(z),w=fort?.06:.093;
        g.block(x-w,x+w,h-.14,h+.671,z-w,z+w,red);
        g.block(x-w-.01,x+w+.01,h+.58,h+.681,z-w-.012,z+w+.012,steel);
        g.block(x-w-.015,x+w+.015,h+.663,h+.689,z-w-.016,z+w+.016,cold?snow:brass);
        if(!fort) finial(g,x,h+.689,z,.28);
      }
      if(fort) {
        for(let j=0;j<7;j++) {
          const u=z+j*span/7;
          g.block(x-.052,x+.052,base+.067,base+.54,u,u+span/7-.009,j%2?wood:red);
        }
        for(const face of [-1,1]) {
          const X=x+face*.064;
          for(const dir of [-1,1]) {
            const u=z+span/2-dir*(span/2-.08), v=z+span/2+dir*(span/2-.08);
            g.quad([X,base+.098,u],[X,base+.183,u],[X,base+.536,v],[X,base+.451,v],steel);
          }
          g.block(X-.01,X+.01,base+.266,base+.366,z+span/2-.05,z+span/2+.05,brass);
        }
      } else for(const fraction of [.25,.75]) {
        const u=z+fraction*span,y=height(u);
        g.block(x-.041,x+.041,y+.065,y+.56,u-.043,u+.043,red);
      }
    }
  }
  for(const s of posts) corner(g,paper,lights,s,base,red,cold,(l+r)/2);
  const timber=new T.Mesh(g.finish(),new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}));
  timber.castShadow=timber.receiveShadow=true;
  const lamps=new T.Mesh(paper.finish(),new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}));
  return {group:spec.group,lamps,meshes:[timber,lamps,lamplight(lights)]};
}

/** The public level contains solids, not build records. Claim the old buried
 * pieces only with a complete replacement, leaving earlier levels alone. */
export function timberBridges(solids:readonly Solid[]) {
  const parts=new Set<Solid>(),spans:ReturnType<typeof crossing>[]=[];
  if(!solids.some(s=>s.tag===tag.lamp)) return {parts,spans};
  for(const spec of WOOD_BRIDGES) {
    const group=solids.filter(s=>s.group===spec.group),old=solids.find(spec.match);
    const deck=group.filter(s=>s.tag===tag.deck).sort((a,b)=>a.box.min[spec.axis]-b.box.min[spec.axis]);
    const posts=group.filter(s=>s.tag===tag.lamp||s.tag===tag.post);
    const rails=group.filter(s=>s.tag===tag.rail);
    if(!old||!spec.posts||!spec.rail||posts.length!==4||posts.filter(s=>s.tag===tag.lamp).length!==spec.posts.lampCorners.length) continue;
    const length=old.box.max[spec.axis]-old.box.min[spec.axis]-2*spec.posts.side;
    if(rails.length!==2*(spec.rise?Math.round(length/spec.tread):1)) continue;
    if(!spec.rise) deck.push(old);
    if(!deck.length || deck[0].box.min[spec.axis]!==old.box.min[spec.axis] || deck.at(-1)!.box.max[spec.axis]!==old.box.max[spec.axis] ||
       deck.some((s,i)=>i>0 && s.box.min[spec.axis]!==deck[i-1].box.max[spec.axis])) continue;
    const piers=spec===KING_FORT_BRIDGE?solids.filter(s=>s.group===old.group&&s.tag==='pillar'):[];
    const buried=spec.oldRails?solids.filter(spec.oldRails):[];
    for(const s of [old,...deck,...posts,...rails,...piers,...buried]) parts.add(s);
    spans.push(crossing(spec,deck,posts,piers,rails));
  }
  return {parts,spans};
}
