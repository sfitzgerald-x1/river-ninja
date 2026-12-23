import * as T from 'three';
import type { LevelPath } from '../../core/contract';
import { Rng } from '../../core/math';
import { trail } from './paths';

/** Terrain shader frame. The last two metres of paving can bend away from
 * the deck axis: follow the same sampled flagstone stroke as WalkingPaths. */
export function bridgeBorders(deck: LevelPath, paving?: LevelPath) {
  const [a,b] = deck.points, span = Math.hypot(b.x-a.x,b.z-a.z);
  const dx = (b.x-a.x)/span, dz = (b.z-a.z)/span;
  const knots = paving ? trail(paving) : [];
  function offset(end: number) {
    const u = end < 0 ? -2 : span + 2;
    let nearest = Infinity, side = 0;
    for (const p of knots) {
      const along = (p.x-a.x)*dx + (p.z-a.z)*dz;
      if (Math.abs(along-u) >= nearest) continue;
      nearest = Math.abs(along-u);
      side = (p.x-a.x)*dz - (p.z-a.z)*dx;
    }
    return side;
  }
  return {
    bridgeY: {value: (a.y+b.y)/2},
    bridgeAxis: {value: new T.Vector4((a.x+b.x)/2,(a.z+b.z)/2,dx,dz)},
    bridgeEdges: {value: new T.Vector4(span/2,deck.width/2,offset(-1),offset(1))},
  };
}

const bone='#c9c5b5', ash='#93948b', iron='#342c31', rust='#8f2819', lacquer='#db3921';
const cinnabar='#ed4922', copper='#a76229', gilt='#faa848';
const rock=['#959894','#838685','#979894','#aca998','#95938c','#787e80','#acafa6'];
const granite=['#aaa99d','#d6ceba','#bdbba9','#ddd4be','#bdbba9','#d6ceba','#aaa99d'];
const block=new T.BoxGeometry();
const pebble=new T.IcosahedronGeometry(.5,0);
type Add = (g:T.BufferGeometry,c:string,x:number,y:number,z:number,w:number,h:number,d:number)=>void;
type Box = (c:string,x:number,y:number,z:number,w:number,h:number,d:number)=>void;

/** Two rows of the cobble bed become a single breadth of cut granite.
 * All bands and joints tile the top plane; no decal or raised trim. */
function threshold(box:Box, width:number, tip:number, depth:number) {
  for(const end of [-1,1]) {
    const strip=(color:string, start:number, size:number)=>
      box(color,0,-.034,end*(tip-start-size/2),width,.068,size);
    strip('#514f48',0,.032);
    strip(bone,.032,.031);
    strip('#484440',.063,.014);
    const length=depth-.154, z=end*(tip-depth/2), pitch=width/granite.length;
    for(let i=0;i<granite.length;i++) {
      const x=i*pitch-width/2;
      box(granite[i],x+pitch/2,-.034,z,pitch-.014,.068,length);
      box('#484440',x+.0035,-.034,z,.007,.068,length);
      box('#484440',x+pitch-.0035,-.034,z,.007,.068,length);
    }
    strip('#484440',depth-.077,.014);
    strip(bone,depth-.063,.031);
    strip('#514f48',depth-.032,.032);
  }
}

/** Local +Z follows the grade; the top is at zero until Forms shears
 * the entire kit. All geometry is baked into the existing static cell. */
export function stoneCrossing(width:number,span:number,add:Add,sill=false) {
  const r=new Rng(87493), half=width/2, tip=span/2, shell=width+.71;
  const box:Box=(...args)=>add(block,...args);
  // A shallow segmental arch. Chord ends share heights across neighbouring
  // stones. Recess the dark core slightly, so the keystone projects.
  const reach=tip-.62, depth=(z:number)=>.234+.277*(z/reach)**2;
  const wedge=block.clone(), vertices=wedge.getAttribute('position');
  function archStone(color:string,x:number,z:number,w:number,d:number,top:number,base:number) {
    const unit=block.attributes.position;
    for(let i=0;i<unit.count;i++) {
      vertices.setY(i,unit.getY(i)>0 ? top : base-depth(z+unit.getZ(i)*d));
    }
    add(wedge,color,x,0,z,w,1,d);
  }
  for(let i=0,n=23;i<n;i++) {
    const dz=reach*2/n, z=dz*(i-(n-1)/2), key=i===11;
    archStone('#37393b',0,z,shell-.05,dz,-.035,.021);
    for(const side of [-1,1]) archStone(key?bone:r.pick(rock),side*(shell/2-.089),z,
      key ? .255 : .204,dz-.014,-.068,key ? -.04 : 0);
  }
  wedge.dispose();
  for(const side of [-1,1]) {
    const z=side*(tip+reach)/2;
    box('#373735',0,-.8,z,shell-.052,1.47,tip-reach-.034);
    for(let row=0;row<4;row++) for(let j=0,n=5+row%2;j<n;j++) {
      const w=shell/n;
      box(r.pick(rock),(j+.5-n/2)*w,-.252-row*.36,z,w-.011,.349,tip-reach-r.range(.002,.018));
    }
  }
  box('#353736',0,-.048,0,shell,.08,span);
  const band=sill ? .6 : 2*span/37;
  cobbles(add,r,width-.36,span,band);
  threshold(box,width,tip,band);
  if(sill) {
    // A second course pitches down into the bank. Carry the mortar bed
    // well below the low corner where the river has cut the soil away.
    threshold(box,width,tip+1,1);
    for(const end of [-1,1]) box('#494742',0,-.21,end*(tip+.5),width-.018,.31,1);
  }
  for(const s of [-1,1]) {
    // Break the flat edge at the thresholds, but run the raised outer
    // kerb and the drip line to the ends, behind the dark posts.
    box(iron,s*(half+.208),-.105,0,.38,.042,span);
    for(let i=0,n=13;i<n;i++) {
      const z=(i+.5-n/2)*span/n, shade=i%3===0?'#a7aba3':bone;
      if(i===0 || i===n-1) {
        const rest=span/n-band-.006, end=Math.sign(z);
        box(shade,s*(half+.1885),-.041,end*(tip-band/2),.377,.082,band);
        box(shade,s*(half+.101),-.041,end*(tip-band-rest/2),.552,.082,rest);
      } else box(shade,s*(half+.101),-.041,z,.552,.082,span/n-.012);
      box(ash,s*(half+.22),.042,z,.343,.09,span/n-.008);
    }
    railing(box,add,s*(half+.21),tip-.24);
  }
}

// A reusable eight-corner template. Bevel down into the mortar bed,
// never above the prescribed walking plane.
function cobbles(add:Add,r:Rng,path:number,span:number,band:number) {
  const coords=new T.BufferAttribute(new Float32Array(16*3),3), idx:number[]=[];
  for(let i=0;i<8;i++) {
    const j=(i+1)%8;
    idx.push(i*2,j*2,i*2+1,i*2+1,j*2,j*2+1);
    if(i>0 && i<7) idx.push(1,i*2+1,j*2+1);
  }
  const g=new T.BufferGeometry().setAttribute('position',coords).setIndex(idx);
  const rows=37, pitch=(span-2*band)/(rows-4);
  for(let i=0;i<rows;i++) {
    // Consume the complete seed sequence even under the new sills, so the
    // exposed stones and moss match the approved study exactly.
    const visible=i>=2 && i<rows-2, z=pitch*(i+.5-rows/2), n=r.pick([7,7,8,8,9]);
    let x=-path/2;
    for(let j=0;j<n;j++) {
      const nx=j===n-1?path/2:(j+1-n/2)*path/n+r.range(-.068,.068);
      const cx=(nx+x)/2, d=pitch-r.range(.004,.013);
      const shade=Math.abs(cx)>.91 && r.chance(.24)?'#798260':r.pick(rock);
      const w=nx-x-r.range(.005,.012), cut=r.range(.026,.065), bevel=r.range(.005,.013);
      for(let k=0;k<4;k++) {
        const chip=cut*r.range(.65,1.22), sx=k<2?-1:1, sz=k===0||k===3?-1:1;
        for(const face of [0,1]) {
          const u=cx+sx*(w/2-face*bevel), v=z+sz*(d/2-face*bevel);
          const c=chip*(face ? .82 : 1), y=face?0:-.009, index=4*k+face;
          coords.setXYZ(index,u-(k%2?0:sx*c),y,v-(k%2?sz*c:0));
          coords.setXYZ(index+2,u-(k%2?sx*c:0),y,v-(k%2?0:sz*c));
        }
      }
      if(visible) add(g,shade,0,0,0,1,1,1);
      if(Math.abs(cx)>.72 && r.chance(.38)) {
        const count=r.int(2,6);
        for(let k=0;k<count;k++) {
          const px=cx+r.range(-.078,.078), w=r.range(.042,.11), d=r.range(.011,.041);
          if(visible) add(pebble,'#7b8b46',px,-.002,z+pitch*.495,w,.009,d);
        }
      }
      x=nx;
    }
  }
  g.dispose();
}

/** Square posts centred 1.61 m from the road axis. The collision
 * line follows the red handrail; the bronze finials are ornamental. */
function railing(box:Box,add:Add,x:number,extent:number) {
  // Keep the same ~1.6 m rhythm on the longer far-bank crossing.
  const bays=Math.max(5,Math.round(2*extent/1.6)), step=2*extent/bays;
  box(rust,x,.182,0,.155,.15,2*extent+.145);
  box(lacquer,x,.257,0,.172,.055,2*extent+.145);
  box(lacquer,x,.555,0,.106,.084,2*extent+.11);
  box(rust,x,.807,0,.16,.081,2*extent+.245);
  box(cinnabar,x,.88,0,.19,.106,2*extent+.256);
  for(let j=0;j<bays;j++) for(const k of [-1,0,1]) {
    const z=-extent+(j+.5)*step+k*.39;
    box(lacquer,x,.525,z,.078,.506,.071);
    box(cinnabar,x,.726,z,.099,.067,.156);
    box(rust,x,.306,z,.103,.048,.14);
  }
  for(let j=0;j<=bays;j++) {
    const z=j*step-extent, end=!j||j===bays, w=end ? .267 : .196;
    box('#2a2122',x,.554,z,w,1.033,w);
    box(iron,x,.162,z,w+.048,.221,w+.046);
    for(const y of [.281,.97]) box(copper,x,y,z,w+.028,.035,w+.028);
    for(const f of [-1,1]) add(pebble,gilt,x,.674,z+f*w*.5,.072,.073,.029);
    box('#6a3921',x,1.046,z,w+.044,.086,w+.044);
    box(gilt,x,1.09,z,w+.035,.016,w+.035);
    const scale=end?1:.72;
    add(finial,copper,x,1.098,z,scale,scale,scale);
    add(collar,gilt,x,1.098,z,scale,scale,scale);
  }
}

const turn=(profile:number[][])=>new T.LatheGeometry(profile.map(([r,h])=>new T.Vector2(r,h)),10);
const finial=turn([[.118,0],[.106,.047],[.06,.069],[.111,.132],[.118,.177],[.088,.227],[.03,.273],[0,.335]]);
const collar=turn([[.114,.037],[.111,.054],[.097,.056]]);
