import { expect, it } from 'vitest';
import { MathUtils } from 'three';
import { terrainFromFn } from '../../core/terrain';
import type { Hunt, LevelPath } from '../../core/contract';
import { crook, WalkingPaths } from './paths';

// The user, on a fork in the bamboo valley: "path could be a bit smoother
// here". The notch between two branches was a hard V.
it('two edges meet in a round crook, never inside the plain union',()=>{
  expect(crook(1,-5,2.4)).toBe(1);
  expect(crook(-3,-3,2.4)).toBe(-3);
  expect(crook(-.5,-.5,2.4)).toBeGreaterThan(0);
  for(let a=-3;a<3;a+=.25) for(let b=-3;b<3;b+=.25) expect(crook(a,b,2.4)).toBeGreaterThanOrEqual(Math.max(a,b));
});

const p=(x:number,z:number)=>({x,y:0,z});
function fork(branches:number) {
  const terrain=terrainFromFn(-25,-25,1,51,51,()=>0);
  const paths:LevelPath[]=[[p(0,-20),p(0,0)],[p(0,0),p(-9,18)],[p(0,0),p(9,18)]].slice(0,branches)
    .map((points,i)=>({id:`t${i}`,points,width:3.5,surface:'earth'}));
  const hunt={id:1,bounds:[p(-24,-24),p(24,-24),p(24,24),p(-24,24)],trails:paths.map(q=>q.id)} as Hunt;
  const map=new WalkingPaths(paths,[],hunt).texture(terrain)!, {width,height,data}=map.image;
  return (x:number,z:number)=>data![4*(Math.floor((x+25)*width/50)+width*Math.floor((z+25)*height/50))+2];
}

it('fills the notch of a fork and leaves the rest of the branches alone',()=>{
  const at=fork(3);
  // The branches' inner edges cross about 3.9 m up the middle.
  let worn=0; for(let z=0;z<14;z+=.1) if(at(0,z)>127) worn=z;
  expect(worn).toBeGreaterThan(4.6);
  expect(worn).toBeLessThan(7.5);
  // Nine metres out the two are apart again, as wide as they were drawn.
  expect(at(0,12)).toBe(0);
  const width=(z:number)=>{let n=0;for(let x=0;x<20;x+=.05) if(at(x,z)>127) n+=.05;return n;};
  expect(width(13)).toBeLessThan(4.6);
});

it('matches a full stroke search at every texel of a curved four-way fork',()=>{
  const terrain=terrainFromFn(-9,-9,1,19,19,()=>0);
  const paths:LevelPath[]=[[p(-3,2),p(-6,8)],[p(2,4),p(6,7)],[p(5,-2),p(8,-6)],[p(-2,-4),p(-7,-7)]]
    .map((arm,i)=>({id:`t${i}`,points:[p(0,0),...arm],width:2.2+.4*i,surface:'earth'}));
  const brush=new WalkingPaths(paths,[],{trails:paths.map(q=>q.id)});
  const tiled=brush.texture(terrain)!;
  brush['forks'].length=0;
  const plain=brush.texture(terrain)!;
  const arms=paths.map(path=>brush['strokes'].filter(s=>s.path.id===path.id));
  const {width,height,data}=plain.image, smooth=MathUtils.smoothstep;
  for(let j=0;j<height;j++) for(let i=0;i<width;i++) {
    const x=(i+.5)/6-9, z=(j+.5)/6-9, k=4*(i+j*width)+2;
    const [a,b]=arms.map(arm=>arm.reduce((best,s)=>s.inset(x,z)>best.inset(x,z)?s:best))
      .map(s=>({inset:s.inset(x,z),radius:s.radius})).sort((a,b)=>b.inset-a.inset);
    const w=2.4*(1-smooth(Math.hypot(x,z),6,9)), q=crook(a.inset,b.inset,w);
    if(!w || q<=a.inset+1e-6) continue;
    const feather=Math.min(.34,a.radius*.24);
    const amount=smooth(q,-feather,feather)*(186+69*smooth(q/a.radius,.35,.93));
    data![k]=Math.max(data![k],Math.round(amount));
  }
  expect(tiled.image.data!.findIndex((v,i)=>v!==data![i])).toBe(-1);
  tiled.dispose(); plain.dispose();
});

it('does nothing where only two ends meet: a bend is no fork',()=>{
  const at=fork(2);
  expect(at(3.2,3)).toBe(0);
});
