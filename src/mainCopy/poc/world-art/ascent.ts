import { MathUtils } from 'three';
import type { Decor, DecorKind, Level, Solid } from '../../core/contract';
import { box3, dirFromYawPitch, Rng } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { portalPosts } from '../../render/world/portal';

/** Composition studies only. World owns the shipped route and combat bounds. */
export const ascentViews:Record<string,[number,number,number,number,number,number]>={
  route:[4,1.62,-46,-.36,.057,56], cloth:[4,1.62,-39,-.43,.081,55],
  jump:[.59,3.43,-39,-.7,-.24,59], cache:[-3.62,3.55,-36.31,-1.28,-.36,46],
  bandit:[-3,1.65,-14,.18,.09,65], seal:[-.4,1.65,7,.05,.091,64],
  throat:[.92,1.65,19,-.095,.24,60], bell:[-1.84,1.56,1.21,-.285,.038,59], binding:[.31,1.63,-.65,-.17,.054,60],
  pond:[-10.5,1.69,35,.42,.18,66],
  island:[-19,6.4,44,.88,.062,69], crossing:[.41,1.66,42,.028,.27,71],
  empress:[-5,1.66,114,.26,.105,64], ronin:[2.6,1.68,188,-.14,.063,62],
  toro:[.5,1.42,241,.44,.094,64], torii:[.74,1.62,244,-.037,.27,67], stairs:[4.3,1.65,275,-.18,.305,63],
  temple:[-4.6,1.69,302,.158,.24,62], summit:[-19,22.7,283,.38,-.22,58],
  hall:[-4.7,1.85,333,.36,.103,72], shrine:[-14,1.7,306,-.28,.176,66], trail:[-2.7,1.35,229,.2,.24,63],
};

export function ascent():Level {
  const r=new Rng(38027), smooth=MathUtils.smoothstep;
  const road=(z:number)=>z>243 ? 0 : 1.7*Math.sin(z*.123)*Math.sin((z-60)*.086);
  const terrain=terrainFromFn(-96,-60,1,193,451,(x,z)=>{
    const rim=Math.abs(x)+4*Math.sin(z*.1+x*.13);
    const tiers=10*smooth(z,85,105)+14*smooth(z,152,181)+12*smooth(z,224,270);
    const pass=5.4*MathUtils.clamp((z-281)/15,0,1);
    const water=Math.hypot(x-MathUtils.clamp(x,-8,8),z-60);
    const isle=Math.hypot(x-1,z-60)+.64*Math.sin(x*1.2+.42*z);
    const bank=smooth(water,16,22), lake=(1-bank)*(-2.5+2.96*(1-smooth(isle,5,9)));
    const ridges=33+20*Math.sin(.136*z+.045*x)+10*Math.cos(.21*x+.032*z)+5*Math.sin(x*.55-z*.2);
    const grade=1.5*Math.sin(z*.22-x*.3)+.62*Math.cos(z*.47+x*.6);
    const forest=smooth(rim, z>221 && z<275?6:24,38)*bank*smooth(Math.abs(x),5,10);
    const cliffs=smooth(rim,32,65)*(1-smooth(z,250,317)*.85);
    // A split ridge encloses the gates; its irregular toes stop short of the path.
    const spur=23*(1-smooth(Math.abs(z-257),6,21))*(1-smooth(Math.abs(rim-14),1,8))*smooth(Math.abs(x),6,10);
    // The outer shoulders span |x| = 9..26. Start the bank inside that
    // footprint, then keep the steep approach continuous to both map edges.
    const bankRise = smooth(Math.abs(x),12,21)*smooth(z,25,28)*(1-smooth(z,29,36));
    const divide = bankRise*(21+3*Math.cos(x*.37)+2*Math.sin(x*.84));
    return tiers+pass+lake+forest*grade+cliffs*ridges+spur*(.84+grade*.127)+divide;
  });
  const field=new Heightfield(terrain);
  terrain.paint=terrain.heights.map((_,i)=>{
    const x=terrain.originX+i%terrain.cols, z=terrain.originZ+Math.floor(i/terrain.cols);
    if(Math.abs(x-road(z))<2.2 && Math.abs(z-60)>18) return 4;
    if([0,128,201,317].some(k=>Math.hypot(x,z-k)<13.5)) return 0;
    return Math.abs(x)>35?2:1;
  });
  const level:Level={name:'Mountain pass · placement study',terrain,
    bounds:{min:{x:-96,y:-9,z:-60},max:{x:96,y:157,z:390}},
    backdrop:{paper:'#f7f3ea',ink:'#181821',wash:'#5a798e',accent:'#e35826',sunDir:dirFromYawPitch(.57,.422),fog:.0094,seed:917},
    solids:[],decor:[],zones:[],forts:[],checkpoints:[],spawns:{player:{x:0,y:0,z:-22},playerYaw:0,enemies:[]},
    rivers:[{points:[{x:-8,y:60},{x:8,y:60}],widths:[43,43],surfaceY:[-.54,-.54],flow:0}]};
  let id=10, lampId=10000; // preserve the authored rock and bell seeds
  function solid(tag:string,x:number,z:number,w:number,h:number,d:number,material:Solid['material']='stone',y=field.height(x,z)) {
    const s:Solid={id:tag==='toro'||tag==='toro-eave'||tag==='toro-cap'?lampId++:id++,tag,material,box:{min:{x:x-w/2,y,z:z-d/2},max:{x:x+w/2,y:y+h,z:z+d/2}}};
    level.solids.push(s); return s;
  }
  function put(kind:DecorKind,x:number,z:number,scale=1,tag?:string,yaw=0,seed=r.int(1,96012)) {
    const y=field.height(x,z)+(tag==='brazier'?.14+.885*scale:0);
    const d: Decor = {kind,pos:{x,y,z},yaw,scale,seed,id:id++,tag};
    level.decor.push(d);
    for (const post of portalPosts(d, field)) level.solids.push({id:id++, ...post});
    if(kind==='blossom'||kind==='maple'||kind==='pine') {
      const width=.688*scale;
      const trunk=solid('trunk',x,z,width,5.59*scale+.56,width,'wood',y-.56);
      trunk.climbable=true; trunk.shape='cylinder';
    }
  }
  for(const side of [-1,1]) {
    for(const z of [-9,0,9]) solid('palisade',side*14,z,.51,r.range(2.52,3.35),9,'wood');
    solid('palisade',side*8.7,13.5,11,3.32,.62,'wood');
    put('house',side*11,-5,1,'bandit-tent',Math.PI/2);
    for(const z of [4,10]) {
      put('campfire',side*(z===4?10:5),z,1.38);
      put('banner',side*(z===4?12:3.6),z+2,1.52);
    }
    for(let i=0;i<6;i++) solid('crate',side*(10+i%3),8.55,1,1,1,'wood',Math.floor(i/3));
    solid('beam',side*1.54,46,.17,1.07,17,'wood',.14);
    for(const z of [36.8,55.6]) put('stoneLantern',side*2,z,.81);
    for(let i=0;i<52;i++) {
      const a=r.range(-1.76,1.5), radius=r.range(19.62,20.58);
      const x=side*(8+Math.cos(a)*radius), z=60+Math.sin(a)*radius;
      if(Math.abs(x)>4) put('reeds',x,z,r.range(.71,1.41));
    }
    for(const x of [4.6,8.6]) put('stoneLantern',side*x,137,1.34);
    for(const z of [120,128,136]) {
      put('banner',side*13,z,1.56,'dragon');
      solid('temple-wall',side*15,z,.6,1.15,8);
    }
    for(let j=0;j<10;j++) {
      const z=189+2.62*j;
      for(const k of [0,1]) solid('grave',side*(9.1+k*2.4+r.range(-.76,.76)),z+r.range(-.5,.5),r.range(.59,1.08),r.range(1,2.15),.58);
      if(j%3===0) put('stoneLantern',side*7,z,1,'ronin');
    }
    for(const z of [197,209,217]) put('mist',side*6,z,1.18,'ronin');
    for(const z of [245,253,261,269,275,294.6,313,326]) {
      // Keep the approach to the outer gateposts clear of the eave collider.
      const x=side*(z<275?3.75:5.86);
      put('stoneLantern',x,z,z<275?1:1.16,z<275?'toro':undefined);
      if(z<275) {
        const y=field.height(x,z);
        solid('toro',x,z,.44,2.5,.44,'stone',y-.5).shape='cylinder';
        solid('toro-eave',x,z,1.34,.074,1.34,'stone',y+2).shape='cylinder';
        solid('toro-cap',x,z,.14,.076,.14,'stone',y+2.074).shape='cylinder';
      }
    }
    for(const z of [302,316,330]) solid('temple-wall',side*22,z,.79,2.7,14);
    solid('temple-wall',side*14,296,16.2,3.46,.88);
    solid('temple-wall',side*20,330,4,3,.78);
    solid('temple-screen',side*17.74,343,.52,8.6,24,'wood');
    solid('temple-screen',side*13.5,331,9,8.6,.48,'wood');
    for(const z of [331.6,342.5,353.5]) {
      solid('temple-pillar',side*8.3,z,1.09,8.6,1.09,'wood').shape='cylinder';
      if(side===1) solid('temple-beam',0,z,35,.36,.52,'wood',45.76);
    }
    for(const z of [336,350]) put('campfire',side*12,z,1.04,'brazier');
    for(const z of [126,136]) solid('crimson-pillar',side*10.6,z,1.04,z===126?3.35:4.4,1.04,'stone').shape='cylinder';
    solid('shrine',side*17,317,7.17,4.13,5,'wood');
    put('pagoda',side*26,341,1.39);
    for(const z of [277,291,307,324]) put('maple',side*(z<295?10:16.9),z,1.45,undefined,r.range(-3.1,3.1));
  }
  solid('bridge',0,46,3.2,.4,18,'wood',-.26);
  put('blossom',1,60,2.39,undefined,.34,310);
  for(let i=0;i<8;i++) solid('rock',Math.sin(i*.69)*1.08,66.1+i*1.83,1.66,1.13,1.28,'rock',-1.23);
  solid('crimson-pavilion',0,144,23,6.86,11,'wood');
  solid('ronin-shrine',0,218,12.5,5.38,6.91,'wood');
  put('torii',0,211,1.64,'ronin');
  for(let j=0;j<8;j++) put('torii',0,247+j*4,1.24);
  for(let i=0;i<30;i++) solid('temple-step',0,281.25+i*.5,10,.18*(i+1),.5,'stone',36);
  put('pagoda',0,298.2,1.48,'temple-gate');
  solid('temple-floor',0,343,36,.28,24,'wood',41.26);
  solid('temple-hall',0,343,36,.52,24,'roof',50);
  solid('temple-screen',0,355,36,8.6,.52,'wood');
  for(const side of [-1,1]) {
    for(const z of [30,112,172,234,258,287]) {
      const x=side*(z===258?18:29);
      solid('rock',x,z,r.range(7,12),r.range(9,19),12,'rock',field.height(x,z)-8);
    }
    for(let i=0;i<515;i++) {
      const z=r.range(-27,366), x=side*r.range(z>226&&z<273?6:19,56);
      if((Math.abs(z-60)<23 && Math.abs(x)<30) || (z>287 && Math.abs(x)<26)) continue;
      put(i%6?'pine':'maple',x,z,r.range(.57,1.81),undefined,r.range(-3.14,3.14));
    }
    for(let i=0;i<1700;i++) {
      const z=r.range(-20,352), x=side*r.range(2.9,31)+road(z);
      if([0,128,201,317].some(k=>Math.hypot(x,z-k)<(k===317?20:13)) || (z>274&&z<300&&Math.abs(x)<7)) continue;
      if(field.height(x,z)<-.59 || (Math.abs(z-60)<6 && Math.abs(x)<2.8) ||
         (Math.abs(x)<20 && z>327 && z<358)) continue;
      put(i%6?'grass':'rock',x,z,r.range(.42,1.49),i%7===1?'fern':i%5===1?'shrub':undefined,r.range(-3.14,3.14));
    }
  }
  // Permanent shoulders tie the high panel into the outer outcrops.
  // Only the six-metre opening between the jambs clears on defeat.
  for (const side of [-1,1]) {
    solid('rock',side*6,28,6,side < 0 ? 9.6 : 10.4,4.6,'rock',-1);
    solid('rock',side*17.5,28,17,side < 0 ? 13 : 11,6.8,'rock',-2);
  }
  // Two exits, one shrine. The POC drives the same GateController as the game.
  const gate = box3(-3.2,0,-13.8,3.2,3.32,-13.2);
  const shrine = { x:-3.46, y:0, z:5.3 };
  put('stoneLantern',shrine.x,shrine.z,1,'shrine-bell',Math.PI-.23);
  level.forts.push({ id:1, name:'Bandit camp', bossSpawnId:900, shrine, gate, entrances:[gate],
    bounds:box3(-14,0,-14,14,8,14), courtyard:box3(-13,0,-13,13,8,13),
    seal:[box3(-3.2,0,13.2,3.2,4.5,13.8), box3(-3,0,27.7,3,8,28.3)] });

  // Append only: existing rock shapes depend on IDs, and adding grounded
  // decor anywhere here would shift the shared torii brush sequence.
  // The cord is tied beside the jump, below it.
  const wall=solid('wall',3.6,-34,7.2,5.1,2,'stone');
  const ledge=solid('platform',-6,-35,4,2.4,4,'stone');
  const start={x:7.4,y:0,z:-35.45}, end={x:-5.72,y:2.4,z:-35.4};
  level.routes=[{id:1,kind:'cache',start,end,par:3.2,moves:[
    {move:'wallRun',solidId:wall.id,at:{x:.32,y:2.1,z:-35.45}},
    {move:'gap',mode:'jump',at:{x:-4.15,y:2.4,z:-35.45}},
    {move:'ledge',solidId:ledge.id,at:end},
  ]}];
  level.pickups=[{id:1,kind:'pip',pos:end}];
  function mark(tag:string,x:number,y:number,z:number,yaw:number,scale=1) {
    level.decor.push({kind:'routeMarker',tag,id:id++,pos:{x,y,z},yaw,scale,seed:id*17});
  }
  for(const x of [6.14,3.75,1.36]) mark('banner',x,1.8-x*.205,-35,Math.PI,1.14);
  mark('flags',-2,2.12,-34.87,-Math.PI/2,4);
  mark('chalk',-4,2.4,-35.5,Math.PI/2);
  mark('chalk',-5.35,2.4,-37,Math.PI,.94);
  return level;
}
