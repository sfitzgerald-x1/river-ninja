import { makeTestLevel } from '../../core/testLevel';
import { box3, Rng } from '../../core/math';
import type { DecorKind, SolidMaterial } from '../../core/contract';
import { Heightfield, terrainFromFn } from '../../core/terrain';

/** A renderer study, not a second copy of the pilot. The boxes are also
 * used as contact-test fixtures. */
export function journeyStudy(winter=false) {
  const level=makeTestLevel(), y=winter?65:14;
  level.forts=[];level.decor=[];level.solids=[];level.zones=[];level.checkpoints=[];
  level.spawns.enemies=[];level.spawns.player={x:0,y,z:-13};
  level.backdrop.snow={line:47,full:61};
  level.backdrop.fog=.005;
  const leg=winter?4:2;
  level.chunks=[{id:'hamlet',leg,bounds:box3(-96,y-2,-96,96,y+95,96)}];
  // Flat, 18 cm flooded beds. The two grid lines between adjacent plots
  // form a continuous lip and a riser, stepping down toward the mill race.
  const bed=(i:number)=>y+i*.95;
  level.terrain=terrainFromFn(-96,-96,1,193,193,(x,z)=>{
    const edges=Math.max(0,Math.abs(x)-25,Math.abs(z)-35);
    const channel=Math.max(0,Math.min(1,2.7-Math.abs(x-15)));
    if(x>=18&&x<=38&&Math.abs(z-14)<=10) {
      const i=Math.floor((x-18)/7);
      const rim=Math.abs(x-21-7*i)>2 || Math.abs(z-14)>6;
      return bed(i)+(rim?.55:0);
    }
    if(x<=-20&&Math.abs(z+8)<14) return y+Math.min(1,(14-Math.abs(z+8))/4)*(5.15+Math.min(7,(-x-20)*.58));
    return y+edges*(.38+.16*Math.cos(.23*z+.14*x)+.12*Math.sin(.33*x))-.65*channel;
  });
  const terrain=new Heightfield(level.terrain);
  level.terrain.paint=level.terrain.heights.map((h,i)=>{
    const x=i%193-96,z=Math.floor(i/193)-96;
    if(x>=18&&x<=38&&Math.abs(z-14)<=8) return 0; // packed earth bunds
    return h>y+12?2:1;
  });
  level.paths=[{id:'hamlet',surface:'earth',width:3.7,points:[{x:0,y,z:-25},{x:0,y,z:27}]}];
  level.rivers=[{points:[{x:15,y:-33},{x:15,y:33}],widths:[5,5],flow:.6,surfaceY:[y-.22,y-.22]}];
  let id=57000, group=9500;
  const solid=(tag:string,material:SolidMaterial,x:number,z:number,w:number,d:number,base:number,h:number)=>{
    level.solids.push({id:id++,tag,material,group,box:box3(x-w/2,y+base,z-d/2,x+w/2,y+base+h,z+d/2)});
  };
  const prop=(kind:DecorKind,tag:string,x:number,z:number,yaw=0,scale=1,h=terrain.height(x,z))=>
    level.decor.push({kind,tag,yaw,scale,id:id++,seed:id*71,pos:{x,y:h,z}});
  for(let i=0;i<3;i++) {
    const x=21+i*7,h=bed(i)+.18;
    level.rivers.push({points:[{x,y:8},{x,y:20}],widths:[5.6,5.6],surfaceY:[h,h],flow:0});
    prop('reeds','paddy',x,14,0,1,h);
    level.zones.push({kind:'grass',tag:'paddy',id:59000+i,leg,box:box3(x-2,h-.18,8,x+2,h+1,20)});
  }
  function house(tag:string,x:number,z:number,w:number,d:number,h:number,door:number) {
    const swap=!!door,dx=swap?d:w,dz=swap?w:d;
    solid(tag,'wood',x,z,dx,dz,-.13,h+.13);
    if(tag==='bell-tower'||tag==='storehouse') prop('house','village-front',x,z,door*Math.PI/2);
    else solid('porch','wood',x+door*(dx/2+.68),z,1.36,w-.12,0,.28);
    for(let j=0;j<5;j++) {
      const l=w+1.7-.56*j,b=(d+1.6)*(1-j*.217);
      solid('village-roof','roof',x,z,swap?b:l,swap?l:b,h+.38*j,.38);
    }
    group++;
  }
  house('teahouse',-7,2,8,6,3.7,1);house('farm-thatch',7,1,7.5,6,3.65,-1);
  house('lodging',-8,13.5,10,7,5.6,1);house('farm-tile',8,15,8.5,6,3.8,-1);
  house('storehouse',-8,26,11,6,4.2,-1);house('bell-tower',5,25,4.5,4.5,7,0);
  solid('well','stone',3.75,8.4,1.7,1.7,0,2.55);
  solid('waterwheel','wood',13.35,.06,.86,3.8,-.49,3.8);
  solid('village-fence','wood',8.5,-5,7,.17,0,1.12);
  solid('village-fence','wood',-7.1,-4.1,5,.18,0,.94);
  solid('run-plaster','plaster',-4.76,26,.48,11,0,4.2);level.solids.at(-1)!.group=9504;
  solid('run-rock','rock',-20,-8,3,19,-.3,5.45);
  for(const side of [-1,1]) {
    solid('broken-bridge','wood',-17.1,-8+side*7.5,2.8,5,1.45,.47);
    solid('porch','wood',-17.1,-8+side*9.7,2.8,.6,0,1.45);
  }
  for(let i=0;i<7;i++) solid('broken-stair','stone',-17.1,-21.25+.5*i,3,.5,0,(i+1)*.275);
  prop('fence','laundry',-6.2,-5.3,.29);prop('fence','laundry',6.5,6.57,2.7);
  for(const x of [-4.34,4.02]) prop('lantern','village-lamp',x,16,0,1.1,y+2.68);
  const rng=new Rng(84);
  for(let i=0;i<320;i++) {
    const x=rng.range(-72,72),z=rng.range(-61,87);
    if(Math.abs(x)<41&&Math.abs(z)<35||Math.abs(x-15)<3) continue;
    const h=terrain.height(x,z),scale=rng.range(.83,1.67),cedar=i%3===0;
    prop(cedar?'pine':'maple',cedar?'cedar':'summer',x,z,i*2.7,scale);
    level.solids.push({id:id++,tag:'trunk',material:'wood',shape:'cylinder',box:box3(x-.36,h-.65,z-.36,x+.36,h+5.58*scale,z+.36)});
  }
  for(let i=0;i<260;i++) {
    const x=rng.range(-23,23),z=rng.range(-19,32);
    if(Math.abs(x)<2.7||Math.abs(x-15)<2||x>=18&&Math.abs(z-14)<8) continue;
    prop('grass',i%2?'fern':'',x,z,i,.65);
  }
  for(const items of [level.decor,level.solids,level.rivers]) for(const item of items) item.leg=leg;
  return level;
}

export const villageViews=[
  [1,2.1,-13,-.055,.075,63],[-18,21,-16,.65,-.57,58],[1,2.2,6,-.91,.06,66],
  [17.9,2.05,-6,-.73,.088,60],[-14.6,4.15,-19,-.29,-.15,69],[-1,2.44,18,-.033,.13,65],
  [37,6.9,3,-.83,-.24,68],
];
