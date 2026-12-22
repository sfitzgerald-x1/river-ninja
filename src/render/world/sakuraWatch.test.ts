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
  it('draws all seven kinds as finite batched timber with no extra material groups',()=>{
    expect(new Set(camp.map(s=>s.tag)).size).toBe(7);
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

  it('keeps each sharpened tip exactly at its solid and the steps and deck at foot height',()=>{
    for(const {s,m} of pieces) {
      const {min:a,max:b}=s.box;
      if(s.tag==='camp-watch-palisade') {
        m.geometry.computeBoundingBox();
        expect(m.geometry.boundingBox!.max.y).toBeCloseTo(b.y,4);
      }
      if(s.tag!=='camp-watch-floor' && s.tag!=='camp-watch-stair') continue;
      for(const t of [.19,.46,.77]) {
        const origin=new T.Vector3(a.x+(b.x-a.x)*.41,b.y+.2,a.z+(b.z-a.z)*t);
        const hits=new T.Raycaster(origin,new T.Vector3(0,-1,0),0,.24).intersectObject(m);
        expect(hits).toHaveLength(1);
        expect(hits[0].distance).toBeCloseTo(.2,4);
      }
    }
  });

  it('leaves all four sides clear for the archer, stair approach and view east',()=>{
    const meshes=pieces.map(p=>p.m);
    for(const [x,z] of [[-1,0],[1,0],[0,1],[0,-1],[-.45,-1]]) {
      const dir=new T.Vector3(x,0,z).normalize();
      const ray=new T.Raycaster(archer.clone().addScaledVector(dir,2.5),dir.negate(),0,2.5);
      expect(ray.intersectObjects(meshes)).toHaveLength(0);
    }
  });
});
