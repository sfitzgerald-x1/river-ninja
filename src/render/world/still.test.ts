import { afterEach, expect, it, vi } from 'vitest';
import * as T from 'three';
import type { GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { InkWorldRenderer } from './index';
import { holdStill } from './still';

// Node has no canvas. Keep the real renderer init and update.
vi.mock('./contact', () => ({contact:()=>({})}));
vi.mock('./pigment', async importOriginal => ({
  ...await importOriginal<typeof import('./pigment')>(), inkField:()=>new T.Texture(),
}));
const world=new InkWorldRenderer();
afterEach(()=>{ world.dispose(); vi.restoreAllMocks(); });

it('keeps the placed world matrix and spends no compose or multiply on later passes',()=>{
  const scene=new T.Scene(),root=new T.Group(),still=new T.Mesh(),mover=new T.Mesh();
  root.position.set(3,0,-2);still.position.set(1,2,3);still.rotation.y=.7;still.scale.setScalar(2);
  scene.add(root.add(still,mover));
  holdStill([still]);
  const placed=new T.Matrix4().multiplyMatrices(root.matrixWorld,new T.Matrix4().compose(still.position,still.quaternion,still.scale));
  expect(still.matrixWorld.equals(placed)).toBe(true);
  const compose=vi.spyOn(still.matrix,'compose'),multiply=vi.spyOn(still.matrixWorld,'multiplyMatrices');
  const moving=vi.spyOn(mover.matrix,'compose');
  still.visible=false;
  for(let i=0;i<3;i++) scene.updateMatrixWorld();
  expect(compose).not.toHaveBeenCalled();expect(multiply).not.toHaveBeenCalled();
  expect(moving).toHaveBeenCalledTimes(3);
  expect(still.matrixWorld.equals(placed)).toBe(true);
});

it('freezes the ground and prop batches but draws every object where its transform says, through a gate swing',()=>{
  const level=makeTestLevel(),scene=new T.Scene(),camera=new T.PerspectiveCamera();
  level.terrain=terrainFromFn(-8,-8,1,17,17,()=>0);
  level.zones=[];level.rivers=[];level.decor=[];level.paths=[];
  level.solids=[{id:1,material:'wood',tag:'crate',box:box3(-1,0,-3,1,2,-1)}];
  level.forts[0].gate=box3(-3,0,150,3,4,151);
  world.init(level,scene,{shadowMap:{}} as T.WebGLRenderer,new EventBus<GameEvents>());
  const meshes=world['root'].children.filter((o):o is T.Mesh=>o instanceof T.Mesh);
  const frozen=meshes.filter(m=>!m.matrixWorldAutoUpdate);
  expect(frozen.some(m=>m.geometry.hasAttribute('loose')),'prop batch').toBe(true);
  expect(frozen.length).toBeGreaterThan(2);
  const gate=world['gates'].get(1)!;
  for(const m of [world['sky']!,...gate.leaves,gate.impact]) expect(frozen).not.toContain(m);
  const shut=gate.leaves[0].rotation.y;
  world.setGateClosing(1,1,0);
  const compose=frozen.map(m=>vi.spyOn(m.matrix,'compose'));
  const local=new T.Matrix4(),expected=new T.Matrix4();
  for(let i=1;i<=6;i++) {
    const time=i*.2;
    camera.position.set(i*9,3,-6*i);camera.updateMatrixWorld();
    world.update(camera,time,.2,[]);
    scene.updateMatrixWorld();
    scene.traverse(o=>{
      if(!o.parent) return;
      local.compose(o.position,o.quaternion,o.scale);
      expected.multiplyMatrices(o.parent.matrixWorld,local);
      expect(o.matrixWorld.equals(expected),`${o.name||o.type} at ${time}`).toBe(true);
    });
  }
  expect(gate.leaves[0].rotation.y).not.toBe(shut);
  for(const spy of compose) expect(spy).not.toHaveBeenCalled();
});
