import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { buildJourney } from '../../world/ascent/journey';
import { SAKURA_MAZE_ON } from '../../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../../world/sakuraGround';
import { sakuraWatch } from './sakuraWatch';

function campFixture() {
  const was=[SAKURA_MAZE_ON.on,SAKURA_GROUND_ON.on];
  try {
    SAKURA_MAZE_ON.on=SAKURA_GROUND_ON.on=true;
    return buildJourney(1).solids.filter(s=>s.tag?.startsWith('camp-watch-'));
  } finally {
    [SAKURA_MAZE_ON.on,SAKURA_GROUND_ON.on]=was;
  }
}
const camp=campFixture();
const material=new T.MeshBasicMaterial();
const pieces=camp.map(s=>({s,m:new T.Mesh(sakuraWatch(s),material)}));
const deck=camp.find(s=>s.tag==='camp-watch-floor')!.box;
const archer=new T.Vector3((deck.min.x+deck.max.x)/2,deck.max.y+1.24,(deck.min.z+deck.max.z)/2);

describe('the bandits’ wooden lookout',()=>{
  it('draws each kind as finite batched timber with no extra material groups',()=>{
    const steps=camp.filter(s=>s.tag==='camp-watch-steps');
    expect([0,9]).toContain(steps.length);
    expect(new Set(camp.map(s=>s.tag)).size).toBe(steps.length?11:10);
    let triangles=0;
    for(const {s,m} of pieces) {
      expect(s.group).toBe(901);
      const g=m.geometry;
      expect(g.groups).toHaveLength(0);
      expect(g.attributes.patina.count).toBe(g.attributes.position.count);
      for(const a of Object.values(g.attributes)) expect(a.array.every(Number.isFinite)).toBe(true);
      expect(g.index!.count).toBeGreaterThan(0);
      triangles+=g.index!.count/3;
    }
    expect(triangles).toBeLessThan(12000);
  });

  it('seats the straight fence tips on continuous rows of runnable timber',()=>{
    const runs=pieces.filter(p=>p.s.tag==='camp-watch-run');
    const caps=pieces.filter(p=>p.s.tag==='camp-watch-cap');
    expect(runs).toHaveLength(8);
    expect(caps).toHaveLength(runs.length);
    for(const run of runs) {
      const {min:a,max:b}=run.s.box;
      const cap=caps.find(p=>p.s.box.min.x===a.x && p.s.box.min.z===a.z)!;
      const alongX=b.x-a.x>b.z-a.z;
      for(const {s,m} of [run,cap]) {
        const bounds=new T.Box3().setFromObject(m);
        for(const axis of ['x','z'] as const) {
          expect(bounds.min[axis]).toBeGreaterThanOrEqual(a[axis]-.15);
          expect(bounds.max[axis]).toBeLessThanOrEqual(b[axis]+.15);
        }
        expect(bounds.min.y).toBeCloseTo(s.box.min.y,4);
        expect(bounds.max.y).toBeCloseTo(s.box.max.y,4);
      }
      // Trace both faces just under the points, including the panel joins.
      const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(),0,.31);
      for(const sign of [-1,1]) for(let i=0;i<=40;i++) {
        ray.ray.direction.set(alongX?0:sign,0,alongX?sign:0);
        ray.ray.origin.set(a.x+(b.x-a.x)*(alongX?i/40:.5),b.y-.05,a.z+(b.z-a.z)*(alongX?.5:i/40))
          .addScaledVector(ray.ray.direction,-.31);
        expect(ray.intersectObject(run.m).length).toBeGreaterThan(0);
      }
    }
  });

  it('keeps each sharpened tip exactly at its solid and the steps and deck at foot height',()=>{
    for(const {s,m} of pieces) {
      const {min:a,max:b}=s.box;
      if(s.tag==='camp-watch-palisade') {
        m.geometry.computeBoundingBox();
        expect(m.geometry.boundingBox!.max.y).toBeCloseTo(b.y,4);
      }
      if(s.tag!=='camp-watch-floor' && s.tag!=='camp-watch-stair' && s.tag!=='camp-watch-steps') continue;
      for(const t of [.19,.46,.77]) {
        const origin=new T.Vector3(a.x+(b.x-a.x)*.41,b.y+.2,a.z+(b.z-a.z)*t);
        const hits=new T.Raycaster(origin,new T.Vector3(0,-1,0),0,.24).intersectObject(m);
        expect(hits).toHaveLength(1);
        expect(hits[0].distance).toBeCloseTo(.2,4);
      }
    }
  });

  it('keeps the lookout flat to the corners, with the beams above the archer',()=>{
    const roofs=pieces.filter(({s})=>s.tag==='camp-watch-roof');
    expect(roofs.length).toBeGreaterThan(0);
    for(const {s,m} of roofs) {
      const {min:a,max:b}=s.box;
      const bounds=new T.Box3().setFromObject(m);
      for(const axis of ['x','y','z'] as const) {
        expect(bounds.min[axis]).toBeCloseTo(a[axis],4);
        expect(bounds.max[axis]).toBeCloseTo(b[axis],4);
      }
      expect(bounds.min.y-deck.max.y).toBeCloseTo(2,4);
      // Sweep across the planks at both ends and through the butt joints.
      const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0),0,.23);
      for(const z of [a.z+.002,(a.z+b.z)/2+.003,b.z-.002]) {
        for(let i=0;i<=100;i++) {
          ray.ray.origin.set(a.x+.002+(b.x-a.x-.004)*i/100,b.y+.2,z);
          const hits=ray.intersectObject(m);
          expect(hits[0]?.distance).toBeCloseTo(.2,4);
        }
      }
    }
  });

  it('fills both halves of the turn to the seam without a lip or a rail',()=>{
    const solids=camp.filter(s=>s.tag==='camp-watch-steps');
    // Exercise the return even on the original, single-flight level.
    const turn=solids.length?solids.slice(-2):[ [62.26,-66.5,-65.2],[62.5,-68.5,-66.5] ].map(([x,z,end],i)=>({
      ...camp[0],tag:'camp-watch-steps',id:100+i,box:{min:{x,y:6,z},max:{x:63.9,y:12.035,z:end}},
    }));
    const ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0),0,.23);
    for(const s of solids.length?solids:turn) {
      const {min:a,max:b}=s.box, m=new T.Mesh(sakuraWatch(s),material);
      const bounds=new T.Box3().setFromObject(m);
      for(const axis of ['x','y','z'] as const) {
        expect(bounds.min[axis]).toBeGreaterThanOrEqual(a[axis]-.00001);
        expect(bounds.max[axis]).toBeLessThanOrEqual(b[axis]+.00001);
      }
      for(const z of [a.z+.001,b.z-.001]) for(let i=0;i<=50;i++) {
        ray.ray.origin.set(a.x+.001+(b.x-a.x-.002)*i/50,b.y+.2,z);
        expect(ray.intersectObject(m)[0]?.distance).toBeCloseTo(.2,4);
      }
      m.geometry.dispose();
    }
  });

  it('leaves the shooting bay open up to the new stair and the approach unobstructed',()=>{
    const meshes=pieces.map(p=>p.m);
    for(const [x,z] of [[-1,0],[1,0],[0,1],[0,-1],[-.45,-1]]) {
      const dir=new T.Vector3(x,0,z).normalize();
      // Start beyond the east return (2.9 m from the deck centre), not
      // inside it where the front-face ray would miss the outer boards.
      const distance=x===1?3.1:2.5;
      const ray=new T.Raycaster(archer.clone().addScaledVector(dir,distance),dir.negate(),0,distance);
      // Only the solid return on the east face closes the old sight line.
      const hits=ray.intersectObjects(meshes);
      if(x===1 && camp.some(s=>s.tag==='camp-watch-steps')) {
        expect(hits.length).toBeGreaterThan(0);
        for(const hit of hits) expect(hit.point.x).toBeGreaterThanOrEqual(deck.max.x);
      } else expect(hits).toHaveLength(0);
    }
  });

  it('draws every camp-watch-* solid built by the tower',()=>{
    expect(camp.some(s=>s.tag==='camp-watch-beam')).toBe(true);
    for(const {s,m} of pieces) expect(m.geometry.attributes.position.count,`${s.tag}#${s.id}`).toBeGreaterThan(0);
  });
});
