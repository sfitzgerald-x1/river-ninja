import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { buildJourney } from '../../world/ascent/journey';
import { CAVE_GROUND_ON } from '../../world/caveGround';
import { SAKURA_MAZE_ON } from '../../world/journey/sakuraMaze';
import { SAKURA_GROUND_ON } from '../../world/sakuraGround';
import { caveCandle, caveRock } from './cave';
import { Forms } from './forms';

function fixture() {
  const flags=[SAKURA_MAZE_ON,SAKURA_GROUND_ON,CAVE_GROUND_ON];
  const was=flags.map(f=>f.on);
  try {
    for(const f of flags) f.on=true;
    const level=buildJourney(1);
    const ground=new Heightfield(level.terrain);
    return {
      pieces:level.solids.filter(s=>s.tag?.startsWith('cave-')),
      deck:level.solids.find(s=>s.tag==='camp-watch-floor')!.box.max.y,
      candle:level.decor.find(d=>d.tag==='cave-candle')!,
      clearing:ground.height(60.5,-76),
    };
  } finally { flags.forEach((f,i)=>f.on=was[i]); }
}
const {pieces,deck,candle,clearing}=fixture();
const material=new T.MeshBasicMaterial();
const rocks=pieces.map(s=>new T.Mesh(caveRock(s,pieces),material));
const flame=new T.Vector3().copy(candle.pos).add(new T.Vector3(0,.07,0));
function line(origin:T.Vector3,target:T.Vector3) {
  const dir=target.clone().sub(origin), far=dir.length();
  return new T.Raycaster(origin,dir.normalize(),0,far).intersectObjects(rocks,false);
}

describe('the crevice behind the lookout',()=>{
  it('shares the wall batch, including the lit wick, and keeps the boulders and support at their exact heights',()=>{
    const batch=new Forms();
    for(const [i,s] of pieces.entries()) {
      const g=rocks[i].geometry;
      expect(g.groups).toHaveLength(0);
      if(s.tag==='cave-boulder'||s.tag==='cave-stone') {
        g.computeBoundingBox();
        expect(g.boundingBox!.max.y).toBeCloseTo(s.box.max.y,4);
      }
      batch.litter(g.clone());
    }
    caveCandle(batch,candle);
    const g=batch.geometry();
    expect(g.attributes.color.count).toBe(g.attributes.position.count);
    expect(g.attributes.position.array.every(Number.isFinite)).toBe(true);
    expect(g.attributes.color.array.some((c,i)=>i%4===3&&c===5)).toBe(true);
    expect(g.index!.count/3).toBeLessThan(4000);
    g.dispose();
  });
  it('reveals the flame above the screen from the lookout but hides it from the clearing',()=>{
    expect(line(new T.Vector3(61,deck+1.65,-68),flame)).toHaveLength(0);
    for(const h of [1.6,3.2]) {
      const hit=line(new T.Vector3(60.5,clearing+h,-76),flame)[0];
      expect(pieces[rocks.indexOf(hit.object as typeof rocks[number])].tag).toBe('cave-boulder');
    }
  });
  it('keeps the mouth open, ceiling at 9 m and the find around the corner',()=>{
    for(const z of [-71.1,-70,-68.9]) {
      expect(line(new T.Vector3(69,8.43,z),new T.Vector3(73,8.43,z))).toHaveLength(0);
      const roof=line(new T.Vector3(70.33,8,z),new T.Vector3(70.33,10,z));
      expect(roof).toHaveLength(1);
      expect(roof[0].point.y).toBeCloseTo(9,4);
    }
    const stone=pieces.find(s=>s.tag==='cave-stone')!.box;
    const find=new T.Vector3(73,stone.max.y+.21,-68.2);
    expect(line(new T.Vector3(71.5,8.2,-70),find)).toHaveLength(0);
    expect(line(new T.Vector3(61,deck+1.65,-68),find).length).toBeGreaterThan(0);
    expect(line(find,new T.Vector3(73,6.6,-68.2))[0].point.y).toBeCloseTo(stone.max.y,4);
  });
});
