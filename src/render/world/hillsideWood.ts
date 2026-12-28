import * as T from 'three';
import type { Level } from '../../core/contract';
import { Rng } from '../../core/math';
import type { Heightfield } from '../../core/terrain';
import { onCrag } from './cragHill';

// The high faces as seen from the road, not the playable woods on the
// benches below. Opposite banks have separate streams. The Y floor is
// above the highest playable shelf along each section, not the river.
interface Bank {
  x0:number; x1:number; z0:number; z1:number; low:number; high:number;
  seed:number; step:number;
}
const banks:Bank[]=[
  // High wings of the blossom maze. Not the opening above the bamboo
  // trail: the first view from the clearing stays open down the middle.
  {x0:84,x1:143,z0:-195,z1:-104,low:24,high:76,seed:620,step:2.38},
  {x0:69,x1:129,z0:-104,z1:-55,low:24,high:72,seed:621,step:2.46},
  {x0:20,x1:93,z0:-55,z1:-12,low:37,high:78,seed:622,step:2.55},
  // West camp spur and fort approach. Stop short of the falls; only
  // their existing pine ledges belong on the lip of the sheer drop.
  {x0:-127,x1:-60,z0:-186,z1:-76,low:23,high:77,seed:623,step:2.42},
  {x0:-129,x1:-81,z0:-76,z1:-12,low:52,high:79,seed:624,step:2.65},
  // Outside the pond, keep the falls bare. Over the town and ford only
  // the high shoulders, not the bamboo benches or the walls under them.
  {x0:21,x1:77,z0:-12,z1:60,low:39,high:75,seed:152,step:2.55},
  {x0:-108,x1:-50,z0:-12,z1:60,low:45,high:77,seed:153,step:2.62},
  {x0:47,x1:112,z0:60,z1:141,low:47,high:79,seed:154,step:2.48},
  {x0:-116,x1:-67,z0:60,z1:141,low:46,high:80,seed:155,step:2.5},
  // Beyond the brook the ridge turns sharply at the rear of the court.
  {x0:23,x1:118,z0:141,z1:230,low:47,high:84,seed:156,step:2.48},
  {x0:-119,x1:-65,z0:141,z1:230,low:47,high:89,seed:157,step:2.48},
  // From the thousand gates, the far trail and the three switchbacks.
  {x0:-112,x1:-12,z0:230,z1:315,low:58,high:100,seed:817,step:2.24},
  {x0:-68,x1:-12,z0:315,z1:425,low:66,high:103,seed:818,step:2.18},
  {x0:-64,x1:9,z0:425,z1:532,low:75,high:110,seed:819,step:2.06},
  {x0:85,x1:149,z0:230,z1:312,low:60,high:112,seed:8191,step:2.31},
  {x0:111,x1:149,z0:312,z1:423,low:61,high:119,seed:820,step:2.14},
  // The slope looking downriver from the watch roof.
  {x0:126,x1:147,z0:423,z1:532,low:62,high:114,seed:27384,step:1.92},
  // Over the hunt's bamboo floor and outboard of its two loops.
  {x0:-104,x1:-27,z0:532,z1:686,low:79,high:130,seed:758,step:2.64},
  {x0:107,x1:149,z0:532,z1:696,low:78,high:133,seed:859,step:2.56},
  // The palisade, stables and outer shoulders of the temple pass.
  {x0:-117,x1:-42,z0:686,z1:864,low:93,high:145,seed:860,step:2.68},
  {x0:91,x1:148,z0:696,z1:868,low:94,high:147,seed:861,step:2.62},
  // Beyond the garden walls. Leave the entire saddle behind the boss open.
  {x0:-134,x1:-52,z0:864,z1:975,low:107,high:151,seed:862,step:2.7},
  {x0:64,x1:147,z0:868,z1:975,low:109,high:151,seed:863,step:2.78},
];

const maple=[0xb43220,0xc94425,0xe66d23,0xe19a2d,0x9c2621];
const umber=[0x38523d,0x824229,0x91441c,0x58442e];
const green=[0x375e40,0x547355,0x36584a,0x678044];

const cedar=[0x274345,0x476061,0x364a4b];
const spring=[0x8ea852,0x709453,0x98ba65,0x5f8855,0x9dac56];
const cherry=[0xf8afa9,0xe98e9d,0xf9c7be,0xdf8296,0xffe9e1];

// Follow the folds of the hill rather than rolling a colour per tree.
// Both generations share the drift; the last flowers thin past the pond.
function inBloom(x:number,y:number,z:number) {
  const drift=Math.sin(.15*x+.22*z+.09*y)+.54*Math.sin(.12*z-.23*x-.17*y);
  return drift>-.56+2.1*T.MathUtils.smoothstep(z,4,60);
}

// Stagger whole crowns across 30 m instead of tinting opposite sides of
// one tree differently. Keep the same scatter on touch and desktop.
export function canopy(z:number,draw:number) {
  if(z<-12+(draw-.5)*30)return spring;
  if(z>525+(draw-.5)*30)return cedar;
  if(z<245+(draw-.5)*30)return green;
  return maple;
}

export interface Copse {
  x:number; y:number; z:number; w:number; ink:number; frost:number;
  height:number; pine:boolean; snowy:boolean; hanging?:boolean; sapling?:boolean;
}

// One planting on both sides of the pass instead of layering brush,
// cane and trees at the same root.
export function crownBank(_x:number,z:number) {
  return z>=-195&&z<532;
}

export function plantBanks(level:Level,terrain:Heightfield,blocked:(x:number,y:number,z:number)=>boolean,
  plant:(tree:Copse)=>void,fullCrowns=false) {
  const protectedSpots=level.spawns.enemies.flatMap(e=>[e.pos,...e.patrol??[]]);
  for(const p of level.checkpoints??[])if(p.shrine)protectedSpots.push(p.pos);
  for(const bank of banks) {
    const {x0,x1,z0,z1,low,high,step}=bank,r=new Rng(bank.seed),density=new Rng(7919*bank.seed);
    if(fullCrowns&&crownBank(x0,z0)) {
      const blossom=z0<60,summer=z0<230,watch=z0===423;
      // Leave the waterfall reveal and pond crossing open below the
      // treeline. Only the outer shoulders gain cherry and young shoots.
      const floor=blossom?low:watch?56:summer?(z0>=141&&x0<0?38:34):low-5;
      // The palace faces the lower shoulder of the switchbacks. Follow
      // this bank down to its summer neighbour, not a horizontal line.
      const spur=z0===230&&x0<0;
      // Scatter in surface metres. The bank rises up to three metres
      // per metre across; horizontal spacing alone leaves stripes.
      const roots:Copse[]=[];
      // The two low limbs beside the watch grow out over the drop,
      // not closer to the archer. Check their sites like any other.
      const lip=watch?[[133.1,515.4],[132.45,509.9]]:[];
      const attempts=(z1-z0)*(x1-x0);
      for(let i=0;i<attempts*(blossom?.92:watch?1.95:summer||spur?1.32:1);i++) {
        const [x,z]=lip[i]??[r.range(x0,x1),r.range(z0,z1)],y=terrain.height(x,z);
        const foot=spur?Math.min(floor,38+(z-230)*.64):floor;
        if(y<foot||y>high||onCrag(x,z))continue;
        const slope=terrain.slopeDeg(x,z);
        if(slope<53||slope>77||blocked(x,y,z))continue;
        if(protectedSpots.some(p=>(x-p.x)**2+(z-p.z)**2<12*12))continue;
        const fold=Math.sin(.24*z-.22*x)+.66*Math.sin(.34*x+.13*z);
        // Grow young trees between the mature ones. Each has its own
        // root; never stick a pad of greenery to the foot of a bole.
        const sapling=i>=attempts*.46;
        const pine=!sapling&&!lip[i]&&r.chance(fold<-.7?.27:.08);
        const height=lip[i]?4.7:sapling?r.range(2.6,5.2):r.range(5.9,11.2)*(pine?1.24:1)*(1+.13*fold);
        const w=lip[i]?3.1:height*(pine?.22:sapling?.49:r.range(.34,.45));
        const spacing=blossom?(sapling?.54:.71):sapling&&watch?.49:summer||spur&&z<260?(sapling?.5:.68):.64;
        if(roots.some(t=>(x-t.x)**2+(z-t.z)**2+(y-t.y)**2<(spacing*(w+t.w)+(sapling?.12:.36))**2))continue;
        const bloom=blossom&&inBloom(x,y,z);
        const ink=lip[i]?maple[2-2*i]:r.pick(pine?cedar:bloom?cherry:blossom?spring:summer||z<245+fold*9?green:maple);
        const tree={x,y,z,w,ink,height,pine,snowy:false,frost:0,hanging:!!lip[i],sapling};
        roots.push(tree);plant(tree);
      }
      continue;
    }
    for(let v=z0;v<z1;v+=step*1.33)for(let u=x0;u<x1;u+=step*.76) {
      const x=u+r.range(-.32,.32)*step,z=v+r.range(-.54,.54)*step,y=terrain.height(x,z);
      if(y<low||y>high||onCrag(x,z))continue;
      const slope=terrain.slopeDeg(x,z);
      // Neither the walkable shelf nor a sheer wall. The root itself
      // sits in the steep band, not on a tower, ramp or garden wall.
      if(slope<53||slope>77||blocked(x,y,z))continue;
      if(protectedSpots.some(p=>(x-p.x)**2+(z-p.z)**2<12*12))continue;
      const fold=Math.sin(.36*z-.2*x)+.65*Math.sin(.42*x+.14*z)+.3*Math.sin(.88*z);
      const frost=T.MathUtils.clamp((y-(z>532?119:90))/25,0,1);
      if(fold+r.range(-.4,.45)<-1.33+frost*.75)continue;
      const w=r.range(2.14,3.4)*(1+.08*fold-.18*frost);
      const swale=Math.sin(.15*z-.11*x)+.43*Math.sin(.46*z+.32*x);
      const colors=canopy(z,r.next());
      const bloom=colors===spring&&swale>.57;
      const ink=r.pick(bloom?cherry:swale<-.87&&colors===maple?umber:colors);
      const pine=r.chance(.15),height=pine?w*r.range(2.5,4.2):r.chance(.25)?w*r.range(2.1,3.1):0;
      const snowy=colors===cedar;
      // Spend the snow budget on whole trees. Thin placements rather
      // than changing the shape of any whorl as the camera approaches.
      if(snowy&&!density.chance(fullCrowns?.42:.256))continue;
      if(z<230&&!density.chance(z< -10?.64:.57))continue;
      plant({x,y,z,w,ink,frost,snowy,height:snowy?w*(4.2+fold*.4):height,pine:snowy?swale>-.95:pine});
    }
  }
}

// The gate looks into two long, concave spring slopes. Carry a second
// generation down their gullies, behind the maze and the moat. The last
// face is the south rim of the moat itself: bare stone under the lip,
// tiny groups in its high cracks and trees on the wooded crest.
export function gateWood(terrain:Heightfield,blocked:(x:number,y:number,z:number,brush?:boolean)=>boolean,
  plant:(site:Copse)=>void) {
  function fill(seed:number,x0:number,x1:number,z0:number,z1:number,rim=false) {
    const r=new Rng(seed),roots:Copse[]=[];
    for(let i=0;i<(x1-x0)*(z1-z0);i++) {
      const x=r.range(x0,x1),z=r.range(z0,z1),y=terrain.height(x,z);
      const fold=Math.sin(.32*x-.09*z)+.66*Math.sin(.33*z+.12*x);
      if(y<(rim?22:15)+fold*1.2||y>51+fold*3)continue;
      const angle=terrain.slopeDeg(x,z);
      if(angle>83||angle<(y>42?38:52)||blocked(x,y,z))continue;
      const crack=rim&&y<33+3*fold;
      if(crack&&fold<-.2)continue;
      const height=crack?r.range(1.2,3.4):rim?r.range(3,7.6):r.range(6.3,12.6)*(x<0&&z> -129?1.38:1);
      const w=height*(crack?.65:.5),spacing=rim?.42:.31+.17*Math.max(0,(y-31)/14);
      if(roots.some(t=>(x-t.x)**2+(z-t.z)**2+(y-t.y)**2<(spacing*(w+t.w))**2))continue;
      const bloom=!crack&&inBloom(x,y,z);
      const ink=r.pick(bloom?cherry:spring);
      const site={x,y,z,height,w,ink,frost:0,snowy:false,pine:false,sapling:!rim||crack||height<5};
      roots.push(site);plant(site);
    }
  }
  fill(1773,71,130,-279,-100);
  fill(1774,-111,-47,-182,-81);
  fill(1775,-47,7,-185,-171,true);
  // The pass behind the maze is lower than the rest of this face.
  // Keep trunks above its bench, with only low brush on the steep cut.
  const r=new Rng(1776);
  for(let i=0;i<1000;i++) {
    const x=r.range(79,116),z=r.range(-164,-110),y=terrain.height(x,z);
    if(y<15||y>=26||terrain.slopeDeg(x,z)<56||blocked(x,y,z,true))continue;
    plant({x,y,z,height:0,w:r.range(1.8,3.2),ink:green[0],frost:0,snowy:false,pine:false});
  }
}

// The crags next to the two overlooks are much steeper than the long
// banks. Grow only in the high, inaccessible seams, with a stone socket
// where the trunk emerges over the drop. No trees along the falls.
export function snowSeams(terrain:Heightfield,blocked:(x:number,y:number,z:number)=>boolean,
  plant:(x:number,y:number,z:number,h:number,full:boolean,ledge:boolean)=>void) {
  function scatter(seed:number,x0:number,x1:number,z0:number,z1:number,low:number,high:number,
    gap:number,full:boolean,minH:number,maxH:number) {
    const r=new Rng(seed),roots:T.Vector3[]=[];
    for(let i=0;i<(x1-x0)*(z1-z0)*3;i++) {
      const x=r.range(x0,x1),z=r.range(z0,z1),y=terrain.height(x,z);
      if(y<low||y>high||blocked(x,y,z))continue;
      // Above the north bay, leave the opening over the entire gallery.
      if(z<540&&x>100&&x<116&&y<86)continue;
      const p=new T.Vector3(x,y,z);
      if(roots.some(q=>q.distanceToSquared(p)<gap*gap))continue;
      roots.push(p);
      plant(x,y,z,r.range(minH,maxH),full,terrain.slopeDeg(x,z)>68);
    }
  }
  scatter(845,73.4,76.9,492,529,61,98,6.5,true,6,12);
  scatter(846,70,73.4,490,528,94,108,3.2,false,8,15);
  scatter(847,79,129,528.2,530,66,99,5.2,true,5.7,12.4);
  scatter(849,127,132.5,519.6,532,60,79,3.25,true,5.4,11);
  scatter(848,80,129,530,536,94,107,3.1,false,8,15);
  // The stables: the uphill face behind the yard, the cut-off shelf
  // behind the barn and the continuation past the cave's ice roof.
  scatter(851,49.2,54.8,702,744,81.4,91,2.7,true,3.2,9.7);
  scatter(855,48.5,50.2,702,744,80.4,84,2.8,false,1.7,4.5);
  // Only two pockets on the low seam; keep the open line between them.
  scatter(856,49.05,49.5,707,711,78.7,81,1.9,false,2.7,4.3);
  scatter(857,49.05,49.5,715,719,78.7,81,1.9,false,2.4,4.1);
  scatter(852,-56,-38.5,712,752,86,108,3.8,false,8,16);
  scatter(853,-69,-53,678,709,92,108,4.3,false,8,15);
}

// One submission per bank. Sort its immutable triangles into short
// reaches at load. At draw time only move the two ends of the index
// window; nothing is uploaded or rebuilt. Bounds include complete faces,
// and the shader has already dissolved them before the distance cut.
export type BankMesh=T.Mesh<T.BufferGeometry,T.Material> & { selectWindow?:(camera:T.Camera)=>boolean };
export function windowBank(mesh:BankMesh,reach:number,across=false,early=false) {
  const g=mesh.geometry,index=g.index!,p=g.attributes.position,point=new T.Vector3();
  const strips=new Map<number,{bounds:T.Box3;indices:number[]}>();
  for(let j=0;j<index.count;j+=3) {
    const z=Math.floor((across?p.getX(index.getX(j)):p.getZ(index.getX(j)))/2);
    let strip=strips.get(z);
    if(!strip)strips.set(z,strip={bounds:new T.Box3(),indices:[]});
    for(let k=j;k<j+3;k++) {
      const i=index.getX(k);
      strip.bounds.expandByPoint(point.fromBufferAttribute(p,i));strip.indices.push(i);
    }
  }
  let end=0;
  const windows=[...strips.keys()].sort((a,b)=>a-b).map(z=>{
    const {bounds,indices}=strips.get(z)!,start=end;
    index.array.set(indices,start);end+=indices.length;
    return {bounds,start,end};
  });
  strips.clear();
  const view=new T.Frustum(),matrix=new T.Matrix4();
  const select=(camera:T.Camera)=>{
    view.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    let lo=index.count,hi=0;
    for(const w of windows) {
      if(w.bounds.distanceToPoint(camera.position)>reach||!view.intersectsBox(w.bounds))continue;
      lo=Math.min(lo,w.start);hi=w.end;
    }
    g.setDrawRange(lo,Math.max(0,hi-lo));
    return hi>lo;
  };
  // On touch, a single bank spans the valley and the crosswise ridge.
  // Reject an empty range before Three queues even a zero-triangle draw.
  if(early)mesh.selectWindow=select;
  else mesh.onBeforeRender=(_renderer,_scene,camera)=>select(camera);
}
