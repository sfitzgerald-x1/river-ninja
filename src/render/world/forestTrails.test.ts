import { expect, it } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world';
import { FOREST_DESIGN } from '../../world/journey/forestHunt.design';
import { huntFloor, plantFloor } from './forestFloor';
import { WalkingPaths, trail } from './paths';

// The user, on the hunters' forest: "I dont like the bamboo in the way of the
// path". Judge the planted canes against each trail's own line and width, not
// the mask they were planted with, and the lean as the shader draws it.
const shader=Object.values(import.meta.glob('./forestCanes.ts',{query:'?raw',import:'default',eager:true}))[0] as string;
const [,a,b,reach]=shader.match(/vec2 lean=\(fract\(vec2\(([\d.]+),([\d.]+)\)\*r\)-\.5\)\*([\d.]+)\*bend\.w;/)!.map(Number);
const [,thin,thick]=shader.match(/mix\((\.\d+),(\.\d+),r\)\*\(1\.-max\(t,0\.\)/)!.map(Number);
const fract=(v:number)=>v-Math.floor(v);

for(const seed of [1,2,3]) it(`seed ${seed}: no cane on a trail or leaning over it, and the trails join`,()=>{
  const level=buildJourney(seed), hunt=huntFloor(level)!;
  const paths=new WalkingPaths(level.paths,level.solids,hunt);
  const {roots,area}=plantFloor(level,hunt,new Heightfield(level.terrain),paths);
  const hunts='plots' in hunt?hunt.plots:[hunt];
  expect(Math.abs(roots.length/4-area)).toBeLessThanOrEqual(.5*hunts.length);
  const trails=[...new Set(hunt.trails)].map(id=>level.paths!.find(p=>p.id===id)!);
  const lines=trails.map(p=>({id:p.id,half:p.width/2,points:trail({...p,surface:'earth'})}));
  // The motor uses the actual straight segments, not the pigment spline.
  const segments=trails.flatMap(({id,points})=>{
    const clear=hunts.find(h=>h.trails.includes(id))!.trailHalf??2.5;
    return points.slice(1).map((b,i)=>({a:points[i],b,clear}));
  });
  const over:string[]=[];
  for(let i=0;i<roots.length;i+=4) {
    const x=roots[i],z=roots[i+2],r=roots[i+3];
    for(const {a,b,clear} of segments) {
      const dx=b.x-a.x,dz=b.z-a.z;
      const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz||1)));
      if((x-a.x-t*dx)**2+(z-a.z-t*dz)**2<=clear**2) throw Error(`root inside clear way at ${x},${z}`);
    }
    const u=(fract(a*r)-.5)*reach, v=(fract(b*r)-.5)*reach, radius=thin+(thick-thin)*r;
    for(const {id,half,points} of lines) for(const q of points) {
      if(Math.hypot(q.x-x,q.z-z)>half+1.6) continue;
      // The shaft at rest is straight from root to tip: its nearest point.
      const t=Math.min(1,Math.max(0,((q.x-x)*u+(q.z-z)*v)/(u*u+v*v||1)));
      if(Math.hypot(x+u*t-q.x,z+v*t-q.z)<half+radius) { over.push(`${id}: cane at ${x.toFixed(1)}, ${z.toFixed(1)}`); break; }
    }
  }
  expect(over).toEqual([]);

  // One worn patch across every junction: the pressure on each branch's line
  // never falls to the tread line's own (.862), let alone to snow.
  const map=paths.texture(level.terrain,level.solids,level.rivers,roots)!, {width,height,data}=map.image, t=level.terrain;
  const at=(x:number,z:number)=>data![4*(Math.floor((x-t.originX)*width/((t.cols-1)*t.cellSize))+
    width*Math.floor((z-t.originZ)*height/((t.rows-1)*t.cellSize)))+2];
  const decks=level.solids.filter(s=>s.tag==='bridge'||s.tag==='bridge-span').map(s=>s.box);
  let junctions=0;
  const cut:string[]=[];
  for(const {pos,radius} of hunt.clearings!) {
    const branches=lines.filter(({points})=>[points[0],points.at(-1)!].some(p=>Math.hypot(p.x-pos.x,p.z-pos.z)<.01));
    if(branches.length<2) continue;
    junctions++;
    for(const {id,points} of branches) for(const {x,z} of points) {
      if(Math.hypot(x-pos.x,z-pos.z)>radius) continue;
      if(decks.some(({min,max})=>x>min.x-.4 && x<max.x+.4 && z>min.z-.4 && z<max.z+.4)) continue;
      if(at(x,z)<=.862*255) cut.push(`${id} at ${x.toFixed(1)}, ${z.toFixed(1)}: ${at(x,z)}`);
    }
  }
  // (every place of the design that two trails or more end at)
  const ends=FOREST_DESIGN.trails.filter(p=>!p.gap).flatMap(p=>[p.a,p.b]);
  expect(junctions).toBe(FOREST_DESIGN.nodes.filter(n=>n.kind!=='glade' && ends.filter(id=>id===n.id).length>1).length);
  expect(cut).toEqual([]);
  // The way to each bridge is worn right up to its planks.
  const bridges=lines.filter(p=>trails.some(q=>q.id===p.id && q.surface==='boards'));
  expect(bridges).toHaveLength(FOREST_DESIGN.trails.filter(p=>p.bridge && !p.gap).length);
  const bare=bridges.flatMap(p=>p.points).filter(({x,z})=>at(x,z)<240 && !decks.some(({min,max})=>x>min.x-.6 && x<max.x+.6 && z>min.z-.6 && z<max.z+.6));
  expect(bare.map(p=>`${p.x.toFixed(1)}, ${p.z.toFixed(1)}`)).toEqual([]);
  // So is the way to each rim of the gorge, and nothing is worn between them.
  for(const g of FOREST_DESIGN.trails.filter(p=>p.gap)) {
    const [p,q]=g.pts.map(([x,z])=>({x,z}));
    const planks=(x:number,z:number)=>decks.some(({min,max})=>x>min.x-.6 && x<max.x+.6 && z>min.z-.6 && z<max.z+.6);
    for(const e of [p,q]) {
      const way=lines.filter(l=>[l.points[0],l.points.at(-1)!].some(o=>Math.hypot(o.x-e.x,o.z-e.z)<.01)).flatMap(l=>l.points).filter(o=>Math.hypot(o.x-e.x,o.z-e.z)<3);
      expect(way.length,`a trail ends at ${e.x}, ${e.z}`).toBeGreaterThan(2);
      expect(way.filter(({x,z})=>!planks(x,z) && at(x,z)<240).map(({x,z})=>`${x.toFixed(1)}, ${z.toFixed(1)}: ${at(x,z)}`)).toEqual([]);
    }
    const over:string[]=[];
    for(let x=Math.min(p.x,q.x)+3;x<Math.max(p.x,q.x)-3;x+=.5) for(let z=p.z-3;z<=p.z+3;z+=.5) if(at(x,z)>0) over.push(`${x}, ${z}`);
    expect(over).toEqual([]);
  }
  // The climb is in plain view from the first bridge: no cane stands between its far end and the opening's mouth (its whole
  // width), or on the slope between the rock walls.
  const node=(id:string)=>FOREST_DESIGN.nodes.find(n=>n.id===id)!, eye=node('B1E'), foot=node('E1'), top=node('E2');
  const near=(x:number,z:number,p:{x:number;z:number},q:{x:number;z:number})=>{
    const dx=q.x-p.x,dz=q.z-p.z,u=Math.min(1,Math.max(0,((x-p.x)*dx+(z-p.z)*dz)/(dx*dx+dz*dz)));
    return Math.hypot(x-p.x-u*dx,z-p.z-u*dz);
  };
  const blocked:string[]=[];
  for(let i=0;i<roots.length;i+=4) {
    const x=roots[i],z=roots[i+2];
    if(near(x,z,foot,top)<4.5 || [-3,0,3].some(o=>near(x,z,eye,{x:foot.x+o,z:foot.z})<1.2)) blocked.push(`${x.toFixed(1)}, ${z.toFixed(1)}`);
  }
  expect(blocked).toEqual([]);
  map.dispose();
},120_000);
