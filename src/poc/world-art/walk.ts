import type { DecorKind, Level, LevelPath } from '../../core/contract';
import { box3, Rng } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';

/** Same valley, vegetation seeds, stones and sun on both passes. Only the
 * Level.paths input changes. The last 12 m are a paved forecourt. */
export function walkStudy(bare: boolean, round=false, stand:string|null=null): Level {
  const level=makeTestLevel(), rng=new Rng(38942), season=stand;
  level.terrain=terrainFromFn(-48,-20,1,97,145,(x,z)=>
    .17*Math.sin(.19*z)+.14*Math.sin(.36*x+.18*z)+.016*z+
    Math.max(0,Math.abs(x)-9)**1.28*(.17+.06*Math.sin(z*.21))+
    // World 1A: a 12 m rise over one 2 m cell at the valley mouth.
    12*Math.min(1,Math.max(0,(Math.abs(x)-6-Math.max(0,z+17)*.54)/2)));
  // Sweep a fault ridge through the actual height samples, not through a
  // stack of flat-topped solids. The uphill end has the steepest break;
  // the shale tongue rolls away toward the path. Physics reads the same grid.
  const {cols,heights,originX,originZ,cellSize}=level.terrain;
  const paint=heights.map(()=>1);
  level.terrain.paint=paint;
  if(round) for(let i=0;i<heights.length;i++) {
    const x=originX+i%cols*cellSize+9,z=originZ+Math.floor(i/cols)*cellSize-74;
    const along=x*.92+z*.39,across=z*.92-x*.39;
    const notch=across+.38*Math.sin(along*1.47);
    const split=1.35*Math.max(0,1-Math.abs(x-z*.47+.96));
    const crest=Math.min(4.82-.34*along-split,7.4-1.32*Math.abs(along)-2.62*Math.abs(notch));
    const spur=Math.min(2.58-.23*x,4.3-1.12*Math.abs(x-1.2)-2.2*Math.abs(z-1.7+.38*x));
    // Taper to a walkable apron behind the tor; keep the paved forecourt flat.
    const apron=.85*(3-z)+1.5*Math.max(0,2-z);
    const fracture=.39*Math.sin(3.7*along+1.2*across)+.26*Math.sin(across*4.8);
    const fang=Math.min(6.12+.34*x,6.77-3.48*Math.abs(x+2)-3.5*Math.abs(z+1));
    const shelf=2.44-1.22*Math.abs(x+2.5)-1.81*Math.abs(z+2.1-.39*x);
    const relief=Math.max(0,Math.min(Math.max(crest+fracture,spur,shelf,fang),apron,3.5*(3-x)));
    heights[i]+=relief;
    if(relief>.18) paint[i]=2;
    else if(Math.abs(along)<5 && Math.abs(across)<3 && fracture<.15) paint[i]=0;
  }
  level.backdrop.fog=.008;
  level.solids=[]; level.zones=[]; level.rivers=[]; level.forts=[]; level.decor=[];
  const terrain=new Heightfield(level.terrain);
  const point=(x:number,z:number)=>({x,y:terrain.height(x,z),z});
  const place=(kind:DecorKind,x:number,z:number,scale:number,tag?:string)=>{
    level.decor.push({id:level.decor.length+1,seed:rng.int(1,100000),pos:point(x,z),kind,scale,tag,yaw:rng.range(0,6.28)});
  };
  const center=(z:number)=>z<58 ? 1.55*Math.sin(z*.18)*Math.sin(Math.PI*z/58) : 0;
  const earth:LevelPath={id:'approach',surface:'earth',main:true,width:3.9,
    points:Array.from({length:37},(_,i)=>point(center(i*2-12),i*2-12))};
  // The same five physical pieces World uses for the closed valley mouth.
  const foot=-.62;
  for(const x of [-5.4,5.4]) {
    level.solids.push({id:x<0?6:7,tag:'gatepost',material:'wood',box:box3(x-.6,foot,-19.3,x+.6,foot+10.6,-16.7)});
  }
  level.solids.push(
    {id:8,tag:'gate-door',material:'wood',box:box3(-4.8,foot,-18.6,4.8,foot+6.5,-17.4)},
    {id:9,tag:'gatehouse',material:'wood',box:box3(-4.8,foot+6.5,-19,4.8,foot+10,-17)},
    {id:10,tag:'gatehouse-roof',material:'roof',box:box3(-6,foot+10,-19.5,6,foot+10.6,-16.5)},
  );
  // Natural bank cover beside a cut face and a climbable tor with its step.
  for (const [id,x,z,w,h,tag] of [
    [85,-5.9,70,round?1.04:1.84,1.16,'outcrop'],[86,-8.4,75,3.57,4.08,'rock'],
    [87,-6.4,75,1.68,1.78,'rock'],[88,-9.6,82,5,2.8,'cut-wall'],
  ] as const) {
    if(round && tag==='rock') continue;
    const y=terrain.height(x,z);
    level.solids.push({id,tag,material:'rock',climbable:h>4,
      shape:round && tag!=='cut-wall' ? 'cylinder' : 'box',
      box:box3(x-w/2,y-.62,z-w/2,x+w/2,y+h,z+w/2)});
  }
  // Seat the two staggered groups on the original grade before lifting
  // the connecting shoulder. Otherwise the whole bank rises with it.
  let fragment=89;
  if(round) for(const [x,z,r,h] of [
    [-6.84,69.1,.79,.51],[-5.01,69.84,.52,.44],[-5.41,70.16,.42,.49],
    [-6.37,69.77,.46,1.34],[-6.69,69.48,.54,1.27],[-5.53,69.31,.59,.64],
    [-6.77,70.07,.43,.91],[-6.18,70.11,.36,.95],[-4.59,69.85,.43,.24],
    [-6.18,69.08,.47,.55],[-5.97,69.61,.47,.93],[-6.98,69.42,.51,.52],
  ]) {
    const y=terrain.height(x,z);
    level.solids.push({id:fragment++,tag:'outcrop',material:'rock',shape:'cylinder',
      box:box3(x-r,y-.62,z-r,x+r,y+h,z+r)});
  }
  // The swept stone shoulder ties the individual faults together below
  // the broken crowns. Keep the same grade under the contact mesh.
  if(round) for(const [x,z,lift] of [
    [-7,70,.68],[-6,70,1.05],[-5,70,.32],[-6,69,.45],[-7,69,.36],
  ]) {
    const i=(z-originZ)/cellSize*cols+(x-originX)/cellSize;
    heights[i]+=lift;paint[i]=2;
  }
  const court:LevelPath={id:'court',surface:'stone',main:true,width:10,points:[point(0,60),point(0,72)]};
  // Short right-angle approach behind the camp. The deck and stone
  // treads are actual solids; neither surface should receive road paint.
  const top=2.28;
  level.solids.push({id:1,tag:'bridge',material:'wood',box:box3(-2,1.48,106.6,2,top,112)});
  for(let i=0;i<4;i++) level.solids.push({id:2+i,tag:'temple-step',material:'stone',
    box:box3(-3,1.3,112+i*.5,3,top+.16*(i+1),112.5+i*.5)});
  if(!bare) level.paths=[earth,court,
    {id:'elbow',surface:'earth',main:true,width:4,points:[point(-8,106),point(0,106),point(0,106.6)]},
    {id:'deck',surface:'boards',width:4,points:[{x:0,y:top,z:106.6},{x:0,y:top,z:112}]},
    {id:'steps',surface:'stairs',width:4,points:[{x:0,y:top+.16,z:112},{x:0,y:top+.64,z:114}]},
  ];
  for(let i=0;i<650;i++) {
    const x=rng.range(-21,21), z=rng.range(-11,97);
    if(Math.abs(x-center(z))<(z>54 && z<87 ? 11 : 2.65)) continue;
    place(Math.abs(x)>13 && i%7===0?'pine':'bamboo',x,z,rng.range(.85,1.52));
  }
  for(let i=0;i<920;i++) {
    const z=rng.range(-9,90), x=rng.range(-11,11);
    place('grass',x,z,rng.range(.34,.82),i%8===0?'fern':undefined);
    if(round && z>67 && z<78 && x< -4 && terrain.normal(x,z).y<.81) level.decor.pop();
  }
  for(const side of [-1,1]) {
    for(let z=-8;z<59;z+=rng.range(.46,1.26)) {
      const size=rng.range(.23,.68);
      place('rock',center(z)+side*(1.89+.4*size+rng.range(-.11,.1)),z,size,'path-edge');
    }
    place('stoneLantern',5.55*side,61,1.25);
    if(season==='winter') continue;
    place(season==='blossom'?'blossom':'maple',7.1*side,66,1.24,season==='summer'?'summer':undefined);
  }
  // Reproduce each stand from gameplay data, including the actual hit volumes.
  if(stand==='winter') {level.backdrop.snow={line:-.2,full:.35};stand='bamboo';}
  if(stand==='summer') stand='maple';
  if(stand==='cedar'||stand==='pine'||stand==='bamboo'||stand==='maple'||stand==='blossom') {
    level.decor=level.decor.filter(d=>d.kind!=='pine' && d.kind!=='bamboo');
    const spacing=stand==='bamboo'?1.5:4.3;
    for(let z=4;z<54;z+=spacing) for(const side of [-1,1]) for(let j=0;j<4;j++) {
      const x=center(z)+side*(3.8+j*spacing+rng.range(-.48,.48));
      const scale=rng.range(.85,1.29),id=90000+level.decor.length;
      place(stand==='cedar'?'pine':stand,x,z+rng.range(-.53,.53),scale,season==='summer'?'summer':stand);
      const pos=level.decor.at(-1)!.pos;
      const bamboo=stand==='bamboo',radius=bamboo?.05+.035*scale:.29*scale;
      const height=bamboo?5.78:stand==='maple'||stand==='blossom'?2.65:5.59;
      level.solids.push({id,tag:'trunk',material:bamboo?'bamboo':'wood',shape:'cylinder',
        box:box3(x-radius,pos.y-.6,pos.z-radius,x+radius,pos.y+height*scale,pos.z+radius)});
    }
  }
  if(season!=='winter') place('blossom',-2.85,78,2.25);
  if(stand) for(const {pos:{x,y,z},scale,kind,id} of level.decor) {
    if(z<60 || (kind!=='maple' && kind!=='blossom')) continue;
    const radius=.32*scale;
    level.solids.push({id:91000+id,tag:'trunk',material:'wood',shape:'cylinder',
      box:box3(x-radius,y-.6,z-radius,x+radius,y+(kind==='maple'?2.65:5.59)*scale,z+radius)});
  }
  place('campfire',1.65,75,1);
  return level;
}
