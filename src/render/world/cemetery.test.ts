import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { EventBus } from '../../core/events';
import type { GameEvents } from '../../core/contract';
import { shrineFog, shrineWeight } from './cemetery/fog';
import { buildJourney } from '../../world/ascent/journey';
import { cemetery, cemeteryPiece, cemeterySolids } from './cemetery';
import { Brush } from './cemetery/brush';

const material=new T.MeshBasicMaterial({side:T.DoubleSide});
const down=new T.Vector3(0,-1,0);

describe('The Hollow Ronin — full-field memorials',()=>{
  it('does not match ordinary trunks on levels without the cemetery',()=>{
    const box={min:{x:20,y:52,z:500.25},max:{x:21.5,y:53.8,z:501.75}};
    expect(cemeterySolids([{id:1,tag:'trunk',material:'wood',box}])).toBeUndefined();
  });
  it('fades in at the last stairs and out past the rear pass and above the valley',()=>{
    const at=(z:number,x=41,y=55)=>shrineWeight({x,y,z});
    expect([at(454),at(500,6),at(501),at(544),at(500,84),at(500,6,72)]).toEqual([0,1,1,0,0,0]);
    expect(at(470)).toBeGreaterThan(at(461));
    expect(at(470)).toBeLessThan(at(480));
    expect(at(532)).toBeLessThan(at(524));
  });
  it('clears every court and gate texel before the first attack; keeps the graves misty',()=>{
    const level=buildJourney(1), terrain=new Heightfield(level.terrain), field=new T.Texture();
    const events=new EventBus<GameEvents>();
    expect(shrineFog({...level,solids:[]},terrain,field)).toBeUndefined();
    const fog=shrineFog(level,terrain,field,events)!;
    const {mesh}=fog, {bed,peace}=mesh.material.uniforms;
    expect(mesh.renderOrder).toBeLessThan(0); // before lamps, wards and every warning batch
    expect(mesh.material).toMatchObject({transparent:true,depthWrite:false,depthTest:true});
    // Bound rasterized layers, not just triangles: the shells cover the viewport.
    expect(mesh.geometry.instanceCount).toBeLessThanOrEqual(6);
    expect(mesh.geometry.instanceCount*mesh.geometry.index!.count/3).toBeLessThan(14000);
    const taps=mesh.geometry.getAttribute('radii');
    expect(taps.itemSize).toBe(2);
    expect(taps.count).toBe(mesh.geometry.instanceCount);
    expect([...taps.array]).toEqual([43,37,32,28,24.5,21.5,18.8,16.2,13.9,11.8,9.8,8].map(Math.fround));
    const court=level.forts[2], eye={x:42,y:55,z:499};
    const engaged={fortId:court.id,enemyId:court.bossSpawnId,name:court.name};
    const data:Uint8Array=bed.value.image.data;
    const index=(x:number,z:number)=>4*((x+40)/2+64*(z-450)/2);
    // Include the linear filter's support outside the seal, and the stair landing.
    for(let x=28;x<=64;x+=2) for(let z=488;z<=524;z+=2) expect(data[index(x,z)+1]).toBe(0);
    for(let x=38;x<=44;x+=2) for(let z=478;z<490;z+=2) expect(data[index(x,z)+1]).toBe(0);
    expect(data[index(10,500)+1]).toEqual(255);
    expect(data[index(46,508)+2]).toEqual(255);
    events.emit('bossEngaged',{...engaged,fortId:1});fog.update(eye,0,0);
    expect(peace.value).toBe(1);
    for(const end of ['bossDisengaged','bossDefeated'] as const) {
      events.emit('bossEngaged',engaged);fog.update(eye,1,0);
      expect(peace.value).toBe(0);
      events.emit(end,engaged);fog.update(eye,2,.1);
      expect(peace.value).toBeGreaterThan(0);expect(peace.value).toBeLessThan(1);
    }
    fog.off();events.emit('bossEngaged',engaged);fog.update({...eye,z:19},10,4);
    expect(peace.value).toBe(1);expect(mesh.visible).toBe(false);
    bed.value.dispose();mesh.geometry.dispose();mesh.material.dispose();field.dispose();
  },30000);
  for(const seed of [1,2,3,42]) it(`seats every visible foot and top on Journey ${seed}`,()=>{
    const level=buildJourney(seed),field=new Heightfield(level.terrain);
    const pieces=cemeterySolids(level.solids)!;
    const count=(tag:string)=>Array.from(pieces).filter(s=>s.tag===tag).length;
    expect(['haka','cemetery-lantern','jizo','trunk'].map(count)).toEqual([79,17,14,3]);
    expect(count('cemetery-wall')).toBe(level.solids.filter(s=>s.tag==='cemetery-wall').length);
    const brush=new Brush(field);
    let grave=0,probes=0,worst=-Infinity;
    for(const s of pieces) {
      cemeteryPiece(brush,s,grave);
      if(s.tag==='haka') grave++;
      const geometry=brush.finish(),mesh=new T.Mesh(geometry,material);
      const {min,max}=s.box,w=max.x-min.x,d=max.z-min.z;
      const x=(min.x+max.x)/2,z=(min.z+max.z)/2;
      // Trace the actual cap, then the lowest surface of the foot. On a
      // trunk, include the column top under the non-colliding crown.
      const samples=[[x,z]];
      if(s.tag==='cemetery-wall') {
        for(let j=.5;j<Math.max(w,d);j++) samples.push([w>d?min.x+j:x,d>w?min.z+j:z]);
      } else if(s.tag==='haka') {
        for(const a of [-.46,.46]) for(const b of [-.46,.46]) samples.push([x+a*w,z+b*d]);
      }
      for(const [u,v] of samples) {
        const ray=new T.Raycaster(new T.Vector3(u,max.y+15,v),down);
        const hits=ray.intersectObject(mesh);
        const cap=hits.find(hit=>Math.abs(hit.point.y-max.y)<.001);
        expect(cap,`${s.tag} ${s.id} at (${u}, ${v}) lacks its solid top`).toBeDefined();
        const gap=hits.at(-1)!.point.y-field.height(u,v);
        expect(gap,`${s.tag} ${s.id} at (${u}, ${v}) foot`).toBeLessThan(-.05);
        worst=Math.max(worst,gap);
        probes++;
      }
      geometry.dispose();
    }
    const {markers,floor,lamps}=cemetery(pieces,field);
    const triangles=(markers.index!.count+floor.index!.count+lamps.geometry.index!.count)/3;
    // No more geometry than the approved full-field visual study.
    expect(triangles).toBeLessThanOrEqual(66293);
    for(const g of [markers,floor]) {
      g.computeBoundingBox();
      expect(g.boundingBox!.max.x).toBeLessThanOrEqual(26.45);
      expect(g.boundingBox!.min.x).toBeGreaterThanOrEqual(-13.5);
      expect(g.boundingBox!.max.z).toBeLessThanOrEqual(522);
      expect(g.boundingBox!.min.z).toBeGreaterThanOrEqual(481);
      g.dispose();
    }
    lamps.geometry.dispose();lamps.material.dispose();
    console.log(`Journey ${seed}: ${pieces.size} solids, ${probes} top/foot rays, least burial ${(-worst).toFixed(3)} m, ${triangles} triangles`);
  },60000);
});
