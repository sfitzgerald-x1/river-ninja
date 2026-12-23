import * as T from 'three';
import { expect, it } from 'vitest';
import { BANDIT_MOAT, BANDIT_MOAT_ON } from '../../world/banditMoat';
import { BANDIT_MOAT_CULVERT } from '../../world/banditMoatWater';
import { buildJourney } from '../../world/ascent/journey';
import { moatCulvert } from './moatCulvert';

const TIMEOUT=600_000;
/** The owners' limits, in metres. */
const REACH=.3, VEIL=.05, TRIANGLES=1500, EPS=1e-5;
const levelWith=(on:boolean)=>{
  const was=BANDIT_MOAT_ON.on;
  BANDIT_MOAT_ON.on=on;
  try { return buildJourney(1); } finally { BANDIT_MOAT_ON.on=was; }
};

it('draws nothing without the moat',()=>{
  expect(moatCulvert(levelWith(false))).toBeNull();
},TIMEOUT);

it('keeps both mouths flat on their fronts, off the causeway and cheap',()=>{
  const level=levelWith(true), solids=level.solids.length, zones=level.zones.length;
  const mesh=moatCulvert(level)!;
  expect(mesh).not.toBeNull();
  expect([level.solids.length,level.zones.length]).toEqual([solids,zones]);
  const g=mesh.geometry as T.BufferGeometry, p=g.getAttribute('position'), index=g.getIndex()!;
  const {mouths,top,width,height}=BANDIT_MOAT_CULVERT, [c0,c1]=BANDIT_MOAT.north.causeway;
  const middle=(c0+c1)/2, mouthOf=(x:number)=>mouths[x<middle?0:1];
  let out=-Infinity, over=-Infinity, past=-Infinity;
  const gap=[Infinity,Infinity], bad:string[]=[];
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i), m=mouthOf(x), front=BANDIT_MOAT.fronts[mouths.indexOf(m)];
    const o=(x-m.x)*m.face, side=Math.max(front[1]-z,z-front[3]), clear=m.face<0?c0-x:x-c1;
    out=Math.max(out,o); over=Math.max(over,y-top); past=Math.max(past,side);
    gap[m.face<0?0:1]=Math.min(gap[m.face<0?0:1],clear);
    if(o>REACH+EPS || y-top>REACH+EPS || side>REACH+EPS || clear<=0)
      bad.push(`(${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}): ${o.toFixed(3)} out, ${(y-top).toFixed(3)} over the top, ${side.toFixed(3)} past the front's side, ${clear.toFixed(3)} from the causeway`);
  }
  const triangles=index.count/3;
  // Look straight at the middle of each opening, from the water, over its whole height.
  const paint=new T.MeshBasicMaterial(); // front faces only: a wrong winding is a miss
  mesh.material=paint;
  const dark:number[]=[];
  for(const m of mouths) for(let k=1;k<=18;k++) {
    const y=BANDIT_MOAT.water+height*k/19;
    const ray=new T.Raycaster(new T.Vector3(m.x+2*m.face,y,m.z),new T.Vector3(-m.face,0,0),0,3);
    const hit=ray.intersectObject(mesh)[0];
    if(!hit) { bad.push(`no opening at (${m.x}, ${y.toFixed(2)}, ${m.z})`); continue; }
    const depth=(hit.point.x-m.x)*m.face;
    // (its last few centimetres lie under the key stone)
    if(y<BANDIT_MOAT.water+height-.08) dark.push(depth);
  }
  console.log(`moat culvert: ${out.toFixed(3)} m out of the face at most, ${over.toFixed(3)} m over the top, ${past.toFixed(3)} m past a front's side; `+
    `${gap[0].toFixed(3)} m from x ${c0}, ${gap[1].toFixed(3)} m from x ${c1}; the dark ${Math.max(...dark).toFixed(3)} m out; ${triangles} triangles`);
  expect(bad.slice(0,8)).toEqual([]);
  expect(Math.min(...dark)).toBeGreaterThan(0);
  expect(Math.max(...dark)).toBeLessThanOrEqual(VEIL+EPS);
  expect(triangles).toBeLessThan(TRIANGLES);
  expect(width).toBeGreaterThan(0);
  paint.dispose(); g.dispose();
},TIMEOUT);
