import * as T from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Level } from '../../core/contract';
import { PhysicsWorld } from '../../core/physics';
import { TEMPLE_COURT_GROUND_ON } from '../../world/palaceGround';
import { buildJourney } from '../../world/ascent/journey';
import { palaceLift } from '../../world/journey/palace/graph';
import { HALL_FIRST_ON } from '../../world/journey/palace/hallIsFirst';
import { TEMPLE_COURT_ON } from '../../world/journey/palace/templeCourt';
import { GardenView, hides, wallTops } from './gardenView';

describe('the valley behind the garden’s south wall',()=>{
  let L:Level,F=0,tops:Float32Array;
  beforeAll(()=>{
    const was=[TEMPLE_COURT_ON.on,TEMPLE_COURT_GROUND_ON.on,HALL_FIRST_ON.on];
    [TEMPLE_COURT_ON.on,TEMPLE_COURT_GROUND_ON.on,HALL_FIRST_ON.on]=[true,true,true];
    try { L=buildJourney(1); } finally { [TEMPLE_COURT_ON.on,TEMPLE_COURT_GROUND_ON.on,HALL_FIRST_ON.on]=was; }
    F=68+palaceLift(L); tops=wallTops(L);
  },600_000);

  it('hides nothing that a line of sight reaches, through no gate and no grille either',()=>{
    const ph=new PhysicsWorld(L),bad:string[]=[]; let hidden=0,shown=0;
    const eyes=[[32,840],[31,866],[54,838],[15.5,842],[77,840],[90,845.5],[65,875],[10,850],[-30,870],[5,884],[104,880],[-50,890]];
    for(const [x,z] of eyes) for(const h of [1.2,3,6,9,14]) for(let tx=-150;tx<=190;tx+=17) for(const tz of [819,800,760,700]) {
      const y=Math.max(ph.terrainHeight(tx,tz),F-40);
      for(const up of [.5,6,14]) {
        const box=new T.Box3(new T.Vector3(tx,y,tz),new T.Vector3(tx+.01,y+up,tz+.01)),eye={x,y:F+h,z};
        if(!hides(tops,eye,box)) { shown++; continue; }
        hidden++;
        if(!ph.raycast(eye,{x:tx,y:y+up,z:tz})) bad.push(`(${x}, ${h}, ${z}) sees (${tx}, ${(y+up-F).toFixed(1)}, ${tz})`);
      }
    }
    expect(bad.slice(0,12)).toEqual([]);
    // THE CONTROLS: the wall does hide most of it, and from high up some of it is seen
    expect(hidden).toBeGreaterThan(shown);
    expect(shown).toBeGreaterThan(50);
  },600_000);

  it('takes a mesh out and gives it back, never one that reaches the lane, and none while a hall has the picture',()=>{
    const root=new T.Group(),mesh=(x:number,y:number,z:number,tall=4)=>{ const m=new T.Mesh(new T.BoxGeometry(6,tall,6)); m.position.set(x,y,z); root.add(m); return m; };
    const low=mesh(60,F+2,790),peak=mesh(60,F+90,700,60),lane=mesh(60,F+2,822),view=new GardenView(L),camera=new T.PerspectiveCamera();
    view.list(root);
    const on=()=>[low,peak,lane].map(m=>m.layers.isEnabled(0));
    camera.position.set(31,F+3,866); view.update(camera); expect(on()).toEqual([false,true,true]);
    camera.userData.overview=true; view.update(camera); expect(on()).toEqual([true,true,true]);
    camera.userData.overview=false; view.update(camera); expect(on()).toEqual([false,true,true]);
    camera.position.set(28,F+3,800); view.update(camera); expect(on()).toEqual([true,true,true]);
    camera.position.set(31,F+3,866); view.update(camera); low.layers.enable(0); view.update(camera,true); expect(on()).toEqual([true,true,true]);
    view.update(camera); expect(on()).toEqual([false,true,true]);
    view.dispose(); expect(on()).toEqual([true,true,true]);
  });
});
