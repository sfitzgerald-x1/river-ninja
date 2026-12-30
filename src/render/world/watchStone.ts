import type { Solid } from '../../core/contract';
import { Rng, smoothstep, wrapAngle } from '../../core/math';
import { type WatchBrush, type Point, sumi, turn } from './watchBrush';

/** 1: quiet limestone and slate. 2: stronger values and mineral accents. */
const STONE_VARIATION=2;
const ash=['#827e78','#807d76','#88847e','#787772','#8c8880','#828079','#7d7a75'];
const granite=['#898780','#7d7a73','#938e85','#87837e','#827f78','#88847b','#86827b','#89877f'];
const warm='#89837b';
const minerals=['#887d79','#77808a','#7c8177'];
// A repair crosses two courses. Give the masons three to eight adjoining
// blocks from one quarry, wrapping the pattern round the back of the drum.
function repairs(cols:number,rows:number,tier:number) {
  const rng=new Rng(4367+73*tier),marks=new Int8Array(rows*cols);
  for(let n=0;n<rows*cols/6;n++) {
    const row=rng.int(0,rows-2),i=rng.int(0,cols-1),batch:number[]=[];
    for(let j=0;j<2;j++) {
      const length=rng.int(j?1:2,4),start=i+(j&&row%2===0?-1:0);
      for(let k=0;k<length;k++) batch.push((row+j)*cols+(start+k+cols)%cols);
    }
    if(batch.some(k=>marks[k])) continue;
    const quarry=rng.pick([-1,-1,1,1,2]);
    for(const k of batch) marks[k]=quarry;
  }
  return marks;
}

/** Sills and the gallery shed long runs of water. Sample them once per
 * half-block on each bed; every detail level uses these same six samples. */
function weather(joints:number[],rows:number,base:number,shelf:number,r:number,gallery:boolean,
  openings:{a:number;y:number}[],lookouts:{a:number;y:number}[]) {
  const trails=openings.map(({a,y})=>({a:a+.4/r,y:y-.78,length:4.8}));
  if(gallery) for(let i=0;i<7;i++) trails.push({a:turn*(i+.36)/7,y:shelf,length:5.7});
  const stride=joints.length,wet=new Float32Array((rows+1)*stride);
  for(let j=0;j<=rows;j++) for(let i=0;i<stride;i++) {
    const a=joints[i],y=base+j*(shelf-base)/rows;
    let rain=.4*(1-smoothstep(0,1.35,shelf-y));
    for(const t of trails) {
      const dy=t.y-y;
      if(dy<0||dy>t.length) continue;
      const width=(STONE_VARIATION>1?1.42:1.2)-.09*dy,d=Math.abs(wrapAngle(a-t.a))*r;
      rain=Math.max(rain,(1-smoothstep(0,width,d))*(1-smoothstep(1.5,t.length,dy)));
    }
    for(const ledge of lookouts) {
      const drop=ledge.y-3-y;
      if(drop<0||drop>3) continue;
      const side=Math.abs(wrapAngle(a-ledge.a))*r;
      rain=Math.max(rain,(1-smoothstep(1.1,3,side))*(1-smoothstep(0,3,drop)));
    }
    wet[j*stride+i]=rain;
  }
  return (row:number,k:number)=>wet[row*stride+k%stride];
}

/** Draw the courses round the actual drums, keeping the shelf at each
 * change of radius. The relief, windows, and vines are all on that skin. */
export function watchStone(b:WatchBrush,x:number,z:number,drums:Solid[],stairs:Solid[],bays:Solid[]) {
  // Pale limewash behind the lookouts. Seen uphill through a bay the
  // silhouette falls several courses above its floor. Feather the wash
  // over the actual stones rather than hanging a panel behind her.
  const backs=bays.map(({box:{min,max}})=>{
    const dx=(min.x+max.x)/2-x,dz=(min.z+max.z)/2-z,r=Math.hypot(dx,dz);
    return {u:dx/r,v:dz/r,a:Math.atan2(dx,dz),y:max.y+3};
  });
  const washAt=(p:Point,q:Point)=>{
    const dx=(p[0]+q[0])/2-x,dz=(p[2]+q[2])/2-z,y=(p[1]+q[1])/2;
    let wash=0;
    for(const {u,v,y:mid} of backs) {
      const across=(dx*v-dz*u)/5.6, rise=(y-mid)/3.3;
      if(dx*u+dz*v>0) wash=Math.max(wash,1-across*across-rise*rise);
    }
    return wash;
  };
  const rng=new Rng(6583);
  const foot=drums[0].box.min.y;
  const at=(a:number,y:number,r:number):Point=>[x+Math.sin(a)*r,y,z+Math.cos(a)*r];
  const fine=b.near&&!globalThis.matchMedia?.('(pointer: coarse)').matches;
  // Twenty facets keep even the broadest distant shelf within 12 cm.
  const count=b.near?48:20;
  for(const drum of drums) {
    const {min,max}=drum.box,r=(max.x-min.x)/2;
    // At a landing, reveal a distinct stone step (4 cm down, rather
    // than the motor's 2 cm) where the narrower shaft begins.
    const shelf=max.y-(drum===drums[drums.length-1]?0:.02),base=min.y-(min.y===foot?0:.02);
    const openings=windowPlan(x,z,stairs,backs,base,shelf,r,foot);
    // Large foundation blocks, then progressively lighter courses. Reuse a
    // single, irregular spacing around each drum. Shifting it by half a bond
    // closes the stagger exactly, including at the seam behind the waterfall.
    const tier=drums.indexOf(drum),stone=new Rng(9543+991*tier),nib=new Rng(566+tier);
    const cols=Math.round(turn*r/Math.max(1.36,1.84-.2*tier));
    const rows=Math.round((shelf-base)/Math.max(.56,.79-.095*tier)),height=(shelf-base)/rows;
    const joints=Array.from({length:2*cols},(_,i)=>(i+stone.range(-.32,.32))*turn/(2*cols));
    const seam=(i:number)=>joints[i%joints.length];
    // One mineral accent per fifteen stones. Leave its neighbours
    // grey along the bed, across the seam and in both adjacent courses.
    const accents=new Rng(78+tier),warmAt=new Set<number>();
    for(let row=0;row<rows;row++) {
      const start=accents.int(0,cols-1);
      let left=Math.round(cols/15);
      for(let n=0;n<cols&&left;n++) {
        const i=(start+7*n)%cols,previous=i+(row%2?1:-1);
        const has=(j:number,k:number)=>warmAt.has(j*cols+(k+cols)%cols);
        if(has(row,i-1)||has(row,i+1)||has(row-1,i)||has(row-1,previous)) continue;
        warmAt.add(row*cols+i);left--;
      }
    }
    const strong=STONE_VARIATION>1,patches=repairs(cols,rows,tier),paint=new Rng(826+tier);
    const wet=weather(joints,rows,base,shelf,r,tier===drums.length-1,openings,backs);
    const shade=creeper(b,tier,base,r,openings,backs,at,fine,stairs,drums.at(-1)!.box.max.y);
    const under=Array.from({length:rows+1},(_,j)=>joints.map(a=>shade(a,base+height*j)));
    for(let row=0;row<rows;row++) for(let i=0;i<cols;i++) {
      const k=2*i+row%2,low=base+height*row,high=low+height;
      const wash=washAt(at(seam(k+1),low,r),at(seam(k+1),high,r));
      const damp=Math.max(0,1-(low-foot)/3.9),moss=stone.chance(.62*damp);
      const grey=stone.pick(granite),accent=warmAt.has(row*cols+i);
      const batch=patches[row*cols+i],stain=wet(row,k+1);
      const exposed=1-smoothstep(0,.52,wash),mineral=paint.pick(minerals);
      // Keep the quarry variation out of the lookout's pale silhouette.
      // Brown greys stay below the wash shader's amber paper threshold.
      let tint=accent?warm:grey;
      if(exposed>=.55) {
        if(accent&&strong) tint=mineral;
        else if(damp+stain>.58) tint=strong?'#7d8078':'#7d8275';
        else if(batch===2||accent) tint='#897f7a';
        else if(batch<0) tint='#7d8287';
      }
      // Keep mineral flecks out of the highlights. Let the larger repairs
      // carry the contrast, not a bright single block against its course.
      const patch=(batch===2?-.2:batch*.52)*(strong?1.2:1);
      const grain=paint.range(-.59,.59);
      const variation=strong&&accent?Math.min(-.14,grain+patch,patch):grain+patch;
      const value=variation+.35*tier/3-(strong?.63:.34)*damp;
      const light=(1-.52*damp)*(1+1.85*wash);
      const faceLight=light*2**(exposed*value*(strong?1.45:.91));
      const depth=stone.range(.038,.056),chip=stone.chance(.23)?stone.pick([0,2,3,5]):-1;
      b.block(tint,put=>{
        // Recessed ink, a broken lip, then the slightly uneven face. The
        // far wall keeps the same blocks and value without subpixel lines.
        for(let ring=b.near?0:2;ring<=2;ring++) {
          if(ring===1&&!fine) continue;
          for(let j=0;j<6;j++) {
            const top=j>=3,column=top?5-j:j,sign=top?-1:1;
            const a=seam(k+column),y=top?high:low;
            const water=wet(top?row+1:row,k+column);
            const shadow=under[top?row+1:row][(k+column)%joints.length];
            const tone=faceLight*(1-exposed*water*(strong?.69:.42))*(1-exposed*shadow);
            if(!b.near) {
              put(at(a,y,r+.026),tone*(top?1.1:.84));
            } else if(ring===0) {
              put(at(a,y,r+.013),light*(moss&&!top?.64:.14),moss&&!top?'#65713c':'#625d56');
            } else {
              const lip=ring===1,notch=j===chip?.075:0;
              const inset=(lip?nib.range(.009,.037):nib.range(.046,.066))+notch;
              const p=at(a+(1-column)*inset/r,y+sign*inset,r+depth-(lip?.018:nib.range(-.003,.003)));
              const strength=lip?(top?1.62:.46):(top?1.09:.88);
              put(p,tone*strength*nib.range(.91,1.09));
            }
          }
        }
      });
    }
    for(let i=0;i<count;i++) {
      const a=turn*i/count,u=turn*(i+1)/count,y=shelf;
      b.face(rng.pick(ash),.94,at(a,y,r),at(u,y,r),[x,y,z]);
      // The dark shelf can line up exactly with the brim from below.
      const left=at(a,y-.13,r+.064),right=at(u,y,r+.064);
      b.face('#514636',1+8*washAt(left,right),left,at(u,y-.13,r+.064),right,at(a,y,r+.064));
      b.face('#94897c',1,at(a,y,r+.064),at(u,y,r+.064),at(u,y,r),at(a,y,r));
    }
    for(const light of openings)lanternWindow(b,light,r,at);

  }
}

// Bearings in degrees, from the foot upwards. The mason set the openings
// between landings; the stair changes the available arc on each course.
type Opening=[bearing:number,rise:number,style?:'narrow'|'dark'];
const openingsByRow:Opening[][]=[
  [[356,0],[40,.12,'narrow'],[86,-.09],[127,.05],[181,-.14],[218,.1]],
  [[24,-.09],[67,.05,'dark'],[105,-.14],[146,.1,'narrow']],
  [[52,-.14],[234,.1],[270,0,'narrow']],
  [[121,0],[169,.12,'narrow'],[210,-.09],[252,.05,'dark']],
  [[35,-.09],[78,.05],[140,.1],[186,0],[230,.12,'narrow'],[277,-.09]],
  [[59,.1],[96,0],[130,.12],[176,-.09],[222,.05]],
];
type Light={a:number;y:number;narrow:boolean;unlit:boolean};
function windowPlan(x:number,z:number,stairs:Solid[],backs:{a:number;y:number}[],base:number,top:number,r:number,foot:number) {
  const lights:Light[]=[];
  openingsByRow.forEach((row,index)=>row.forEach(([bearing,rise,style])=>{
    const a=turn*bearing/360,h=.96;
    const y=foot+2.82+4.46*index+rise;
    if(y+h>top-.18||y-h<base+.15)return;
    // Keep the quiet limewash and the broken flight's exposed holds.
    if(backs.some(q=>Math.abs(wrapAngle(q.a-a))*r<3.68&&Math.abs(q.y-y)<3.48))return;
    const nw=wrapAngle(a);
    if(nw> -1.39&&nw<.19&&y>foot+6.7&&y<foot+25.75)return;
    if(stairs.some(({box:{min:l,max:m}})=>{
      const u=(l.x+m.x)/2-x,v=(l.z+m.z)/2-z;
      return Math.abs(wrapAngle(Math.atan2(u,v)-a))*r<2.18 && Math.hypot(u,v)<r+3.2&&y-h< m.y+.58&&y+h>l.y-.96;
    }))return;
    lights.push({a,y,narrow:style==='narrow',unlit:style==='dark'});
  }));
  return lights;
}
function lanternWindow(b:WatchBrush,{a,y,narrow,unlit}:Light,r:number,at:(a:number,y:number,r:number)=>Point) {
  const w=narrow?.48:.59,h=.91;
  const p=(u:number,v:number,d:number)=>at(a+u/r,y+v,r+d);
  const plane=(c:string,l:number,t:number,dx:number,dy:number,d:number)=>b.face(c,1,p(l,t,d),p(l+dx,t,d),p(l+dx,t+dy,d),p(l,t+dy,d));
  const rim=(u:number,v:number,d:number)=>[p(-u,-v,d),p(u,-v,d),p(u,v,d),p(-u,v,d)];
  const outer=rim(w,h,.132),inset=rim(w-.105,h-.126,.132);
  if(b.near)b.prism('#4c4946',rim(w,h,-.05),outer,1,'none');
  for(let i=0;i<4;i++) {const j=(i+1)%4;b.face(i===0?'#a89b88':'#726b68',1,outer[i],outer[j],inset[j],inset[i]);}
  if(b.near){
    const inner=rim(w-.17,h-.19,.09);
    for(let i=0;i<4;i++){
      const j=(i+1)%4;
      b.face(i===0?'#aaa092':i===2?'#423737':'#625044',1,inset[i],inset[j],inner[j],inner[i]);
    }
  }
  if(b.near)plane(sumi,-w+.086,-h+.094,2*w-.172,2*h-.188,.085);
  if(unlit)plane('#554b45',-w+.16,-h+.17,2*w-.32,2*h-.34,.09);
  else b.pane(p(.04,-.38*h,.09),rim(w-.16,h-.17,.09));
  const wood='#392f2c';
  for(const u of narrow||!b.near?[0]:[-.146,.146])plane(wood,u-.025,-h+.132,.05,h*2-.264,.099);
  for(const t of !b.near?[.09]:[-.29,.32])plane(wood,-w+.112,t-.023,2*w-.224,.046,.101);
  plane('#afa492',-w-.074,-h-.04,2*w+.148,.137,.146);
  plane('#403838',-w-.06,-h-.1,2*w+.12,.06,.143);
  if(!b.near)return;
  plane('#aaa08f',-w-.03,h-.04,2*w+.06,.065,.146);
  plane('#42372d',-w-.024,h-.128,2*w+.048,.07,.099);
  for(const u of [-1,1])plane('#a18d71',u*(w-.07)-.02,-h+.1,.04,h*2-.21,.144);
}

// Stem coordinates in the unrolled wall. The shoulders of the tower are
// natural root beds. Turn the vine in broad sweeps, not a curtain on every ledge.
type Shoot=[number,number,number,number,number,number];
const gardens:Shoot[][]=[
  [[2.55,0,2.35,5,-.6,1.1],[2.52,.42,2.96,4.1,.65,.78],[3.96,.04,3.81,5,.41,.67]],
  [[3.81,0,4.01,8.96,-.58,1.28],[3.89,4.8,3.58,8.89,-.32,.67],[2.36,0,2.62,6.6,-.6,.78],[2.41,.12,2.07,3,.36,.54]],
  [[4.01,0,3.46,8.98,-1.27,1.55],[3.78,1.77,4.12,5.9,.48,.98],[3.53,4.4,3.34,7.68,.29,.81],[2.5,0,2.92,8.95,.68,1.01],[2.77,3.4,2.55,6.64,-.34,.58]],
  [[3.47,0,3.97,4.13,.47,1.08],[2.19,4.12,2.33,.83,.39,.66],[2.31,4.11,2.38,2.14,.21,.54],[3.7,4.13,3.54,1.22,-.31,.61],[2.92,0,2.73,4.12,-.48,.86]],
];
const colours=['#62233a','#912d3a','#b1332d','#822336','#b74b2c','#e8883d','#8a793b','#49573b'];
function creeper(b:WatchBrush,tier:number,base:number,r:number,lights:Light[],backs:{a:number;y:number}[],at:(a:number,y:number,r:number)=>Point,fine:boolean,stairs:Solid[],ceiling:number){
  const open=(a:number,y:number,pad:number)=>!lights.some(q=>Math.abs(wrapAngle(a-q.a))*r<(q.narrow?.58:.69)+pad&&Math.abs(y-q.y)<1.04+pad)
    &&!backs.some(q=>Math.abs(wrapAngle(a-q.a))*r<3.21+pad&&Math.abs(y-q.y)<2.65+pad);
  // Turn the highest tips under the gallery soffit, including the
  // last leaf's whole outline, not just the centre of its cluster.
  const pt=(u:number,v:number,d:number)=>{
    const y=base+v,headroom=ceiling-y;
    return at(u/r,headroom<.38?ceiling-.1-.28*Math.exp((headroom-.38)/.28):y,r+d);
  };
  const shade:{a:number;y:number}[]=[];
  b.finish=29;
  // The wall steps in by half a metre; the old vine lies across the
  // exposed ledge, then curls back up the next drum.
  if(tier) for(const a of tier===1?[3.81,2.35]:tier===2?[4.01,2.5]:[3.46,2.92]) {
    const joint=pt(a*r,0,.64);
    b.beam('#38232c',pt(a*r,-.32,.63),joint,.15);
    b.beam('#462c27',joint,pt(a*r,.096,.11),.146);
  }
  for(const [j,[start,lo,end,hi,sweep,width]] of gardens[tier].entries()){
    const seed=tier*971+j*71+3189,twig=new Rng(seed),buds=new Rng(seed+72);
    const steps=Math.ceil(Math.hypot((end-start)*r,hi-lo)/.54);
    const trace=(t:number)=>start*r+(end-start)*r*t+(sweep+.16*Math.sin(15*t+j))*Math.sin(t*Math.PI);
    let px=start*r,py=lo;
    for(let i=0;i<=steps;i++) {
      const t=i/steps,v=lo+(hi-lo)*t;
      let u=trace(t);
      for(const q of lights) {
        const dx=wrapAngle(u/r-q.a)*r,dy=Math.abs(base+v-q.y);
        if(Math.abs(dx)<.98&&dy<1.64)u+=(trace(Math.max(0,Math.min(1,(q.y-base-lo)/(hi-lo))))<q.a*r?-.99:.99)*(1-smoothstep(1.15,1.64,dy))-dx*(1-smoothstep(1.15,1.64,dy));
      }
      const weight=width*(1-.55*t),p=pt(u,v,.142);
      if(i&&open(u/r,v+base,-.04)&&open(px/r,py+base,-.04)) {
        const a=pt(px,py,.142),h=.103*weight;
        if(b.near)b.beam('#402626',a,p,h*1.9,.103*weight);
        else b.face('#4b362f',1,pt(px-h,py,.078),pt(px+h,py,.078),pt(u+h,v,.078),pt(u-h,v,.078));
      }
      px=u;py=v;
      const side=i%2?1:-1,span=weight*twig.range(.4,1.58)*side,hang=twig.range(-.28,.67);
      const tint=twig.pick([0,1,1,2,2,3,4,4,6,7]);
      if(b.near&&open((u+span)/r,base+v+hang,.07)&&open(u/r,base+v,.01))b.beam('#55362d',p,pt(u+span,v+hang,.18),.058,.049);
      const size=.22+.17*weight;
      for(let k=0;k<4;k++) {
        const a=.18+.29*k,xx=u+span*a+buds.range(-.15,.15),yy=v+hang*a+buds.range(-.21,.21),rad=size*buds.range(.76,1.22)*(1-.36*a);
        const value=buds.range(.74,1.22),phase=buds.range(-1,1);
        const c=k===3||k===1?colours[tint]:colours[buds.int(0,4)];
        if(!open(xx/r,base+yy,1.36*rad+.14)||(!k&&weight<.5&&i%3!==1))continue;
        shade.push({a:xx/r,y:base+yy-.16});
        const seedling=6413*i+3*k+seed;
        const [x,y,z]=pt(xx,yy,.18);
        if(b.near&&stairs.some(({box:{min,max}})=>{
          const dx=x-(min.x+max.x)/2,dz=z-(min.z+max.z)/2,dy=y-max.y-1;
          return dx*dx+dy*dy+dz*dz<9;
        }))sprig(b,fine,pt,xx,yy,rad,phase,c,value,seedling);
        else cluster(b,fine,pt,xx,yy,rad,phase,c,value,seedling);
      }
    }
  }
  b.finish=21;
  return (a:number,y:number)=>{
    let ink=0;
    for(const q of shade) {
      if(Math.abs(y-q.y)>1.03)continue;
      const dx=wrapAngle(a-q.a)*r,dy=y-q.y;
      ink=Math.max(ink,.7*(1-dx*dx-dy*dy));
    }
    return ink;
  };
}

// Close to a tread, let the leaves hang in pairs along a thin stalk.
function sprig(b:WatchBrush,fine:boolean,pt:(x:number,y:number,d:number)=>Point,
  x:number,y:number,r:number,phase:number,c:string,value:number,seed:number) {
  const rng=new Rng(seed),count=fine?7:4;
  const stem=(t:number)=>pt(x+.4*r*phase*t,y+r*t,.142);
  b.face('#522d29',1,stem(-.76),pt(x-.3*r*phase+.022,y-r*.76,.15),
    pt(x+.4*r*phase+.025,y+r,.15),stem(1));
  for(let i=0;i<count;i++) {
    const t=.91-1.41*i/count,side=i%2?1:-1;
    const s=r*rng.range(.32,.59),lean=side*rng.range(.27,.94);
    const u=x+r*(.4*phase*t+side*rng.range(.06,.23)),v=y+t*r;
    const d=.154+.03*(i%3);
    const leaf=(j:number,k:number,h=0)=>pt(u+s*(j+lean*k),v+s*(lean*j-k),d+h);
    const root=leaf(0,0);
    b.face('#582b29',1,stem(t),stem(t-.08),root);
    b.blade(i%3?c:colours[rng.int(0,4)],value*rng.range(.89,1.2),leaf(0,.65,.054),
      [root,leaf(-.46,-.06),leaf(-.78,.29),leaf(-.79,.68),leaf(-.43,.84,.018),
        leaf(-.25,1.22),leaf(.07,1.64,.022),leaf(.41,.92),leaf(.79,.64),leaf(.68,.11),leaf(.34,-.09)]);
  }
}

// Same rosettes at every distance. Thin out the shaded interior first,
// keeping the spread of the outer tips within a few centimetres.
function cluster(b:WatchBrush,fine:boolean,pt:(x:number,y:number,d:number)=>Point,
  x:number,y:number,r:number,phase:number,c:string,value:number,seed:number) {
  const rng=new Rng(seed),count=fine?10:b.near?5:3;
  for(let f=0;f<count;f++) {
    const angle=phase*2+turn*f/count;
    const size=Math.min(fine?.19:.213,r*rng.range(.46,.69)*(fine?1:b.near?1.30:1.44));
    const u=Math.sin(angle)*size,v=Math.cos(angle)*size;
    const spread=r*rng.range(.99,1.37)/size-(fine?1.19:b.near?1.04:.96);
    const depth=.121+.043*(f%3)+phase*.016;
    const pick=(j:number,k:number,d=0)=>pt(x+u*(spread+k)+v*j,y+v*(spread+k)-u*j,depth+d);
    const tone=f%3===1?colours[rng.int(0,4)]:f===9&&v>0?colours[5]:c;
    const heel=pick(0,-.98,-.024),tip=pick(0,1.36,.028);
    const right=pick(fine?1.02:1.11,.36),left=pick(fine?-.92:-1.04,.47);
    if(!b.near){
      b.face(tone,value*.78,heel,right,pick(.43,.18),tip);
      b.face(tone,value*1.21,heel,tip,left);
      continue;
    }
    const rim=fine?[heel,pick(.78,-.51),right,pick(.42,.24,.017),tip,pick(-.39,.23,.021),left,pick(-.72,-.57)]
      :[heel,right,pick(.43,.21,.017),tip,pick(-.4,.22,.021),left];
    b.blade(tone,value*(.83+.14*(f%3)),pick(0,-.14,.055),rim);
  }
}

/** Short pendant shoots root in the gallery fascia, outside the stair. */
export function hangingIvy(b:WatchBrush,gallery:Solid) {
  const {min,max}=gallery.box,x=(min.x+max.x)/2,z=(min.z+max.z)/2,r=max.x-x;
  const fine=b.near&&!globalThis.matchMedia?.('(pointer: coarse)').matches;
  const pt=(u:number,y:number,d:number):Point=>[x+(r+d)*Math.sin(u/r),max.y+y,z+(r+d)*Math.cos(u/r)];
  const rng=new Rng(3157);
  for(const [a,n] of [[2.66,6],[2.71,11],[2.74,8],[2.81,4],[1.97,7],[2.01,4]]) {
    let p=pt(a*r,-.12,-.08);
    for(let i=0;i<n;i++) {
      const t=i/n,u=a*r+.12*Math.sin(6*t+a*11),y=-.56-.268*i;
      const q=pt(u,y,.12);
      if(b.near)b.beam('#482730',p,q,.065-.035*t);
      cluster(b,fine,pt,u+(i%2?.13:-.13),y,.32-.19*t,rng.range(-1,1),colours[rng.int(0,4)],1.12,i+n*208);
      p=q;
    }
  }
}
