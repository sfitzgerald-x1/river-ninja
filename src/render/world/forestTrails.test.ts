import { expect, it } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world';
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
  expect(roots.length/4).toBe(Math.round(area));
  const trails=hunt.trails.map(id=>level.paths!.find(p=>p.id===id)!);
  const lines=trails.map(p=>({id:p.id,half:p.width/2,points:trail({...p,surface:'earth'})}));
  // The motor takes the shortest straight segment distance, independently
  // of the curved snow stroke and the individual path’s pigment width.
  const segments=trails.flatMap(({points})=>points.slice(1).map((b,i)=>({a:points[i],b})));
  const clear=hunt.trailHalf??2.5;
  const over:string[]=[];
  for(let i=0;i<roots.length;i+=4) {
    const x=roots[i],z=roots[i+2],r=roots[i+3];
    for(const {a,b} of segments) {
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
  const decks=level.solids.filter(s=>s.tag==='bridge').map(s=>s.box);
  let junctions=0;
  const cut:string[]=[];
  for(const {pos,radius} of hunt.clearings!) {
    const branches=lines.filter(({points})=>[points[0],points.at(-1)!].some(p=>Math.hypot(p.x-pos.x,p.z-pos.z)<.01));
    if(branches.length<2) continue;
    junctions++;
    for(const {id,points} of branches) for(const {x,z} of points) {
      if(Math.hypot(x-pos.x,z-pos.z)>radius) continue;
      if(decks.some(({min,max})=>x>min.x-.4 && x<max.x+.4 && z>min.z-.4 && z<max.z+.4)) continue;
      if(at(x,z)<240) cut.push(`${id} at ${x.toFixed(1)}, ${z.toFixed(1)}: ${at(x,z)}`);
    }
  }
  // At least the interior knots of the continuous lit route, even in the
  // valley's first pass before the side trails and hunters arrive.
  expect(junctions).toBeGreaterThanOrEqual(15);
  expect(cut).toEqual([]);
  // The way to the bridge is worn right up to its planks.
  const bridges=lines.filter(p=>trails.some(q=>q.id===p.id && q.surface==='boards'));
  expect(bridges).toHaveLength(2);
  for(const bridge of bridges) {
    const bare=bridge.points.filter(({x,z})=>at(x,z)<240 && !decks.some(({min,max})=>x>min.x-.6 && x<max.x+.6 && z>min.z && z<max.z));
    expect(bare).toEqual([]);
  }
  map.dispose();
},120_000);
