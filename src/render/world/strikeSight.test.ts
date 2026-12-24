import { expect, it } from 'vitest';
import * as T from 'three';
import type { CharacterView } from '../../core/contract';
import { bodySight, sightFragment } from '../ink/sight';
import { winterTree } from './cemetery/winterTree';
import { treeSight } from './foliageFade';
import { LooseCover } from './looseCover';

const eye=new T.Vector3(0,1,6);
const player={id:41,kind:'player',pos:{x:0,y:0,z:0},height:1.7,hp:1} as CharacterView;
const attacker:CharacterView={...player,id:1,kind:'ninja',awareness:'alert',targetId:41,
  pos:{x:1,y:0,z:-4},anim:'windup',attackPhase:'startup',telegraph:'slash'};

// Loose props use the low warning circle alone. The extra 2–3 m lens feather
// for vegetation, including its depth cutoff, is probed in caneSight.mjs.
function aperture() {
  const cover=new LooseCover();
  cover.update(eye,[player,attacker],.1,{on:true,at:player.pos});
  return (x:number,y:number,z:number)=>cover.openAt({x,y,z});
}

it.each([
  ['behind',0,1,-.01,0], ['beside',2.2,1,.1,0], ['at player depth',0,1,0,0],
  ['loose prop beside the lens',.4,1,5,0], ['behind the eye',0,1,6.1,0],
  ['leaning giant: root',-1.5,1,2,0], ['leaning giant: high fork',0,4,2,0],
  ['crossing the chest',0,1,3,1], ['crossing the feet',0,.5,3,1],
] as const)('%s: use surface depth and projected body, not placement bounds',(_,x,y,z,expected)=>{
  expect(aperture()(x,y,z)).toBe(expected);
});

it('feathers inside both limits, with no residual opening past the runner',()=>{
  const open=aperture();
  for(const at of [(n:number)=>open(.6+n*.005,1,3),(n:number)=>open(0,1,.15-n*.002)]) {
    let previous=1;
    for(let n=0;n<=100;n++) {
      const value=at(n);
      expect(value).toBeLessThanOrEqual(previous);
      expect(previous-value).toBeLessThan(.03);
      previous=value;
    }
    expect(previous).toBe(0);
  }
});

it('never gives a graveyard attacker a second opening, even on an active strike',()=>{
  const field=new T.Texture(),tree=winterTree({x:0,y:0,z:-2},field);
  const shader={...T.ShaderLib.lambert,uniforms:{...T.ShaderLib.lambert.uniforms}} as T.WebGLProgramParametersWithUniforms;
  tree.mesh.material.onBeforeCompile(shader,{} as T.WebGLRenderer);
  expect(shader.fragmentShader).toContain(treeSight);
  expect(treeSight).toContain(bodySight);
  expect(sightFragment).toContain(bodySight);
  expect(shader.uniforms.fighters).toBeUndefined();
  const chest=shader.uniforms.groveChest.value;
  for(const attackPhase of ['startup','active','recovery'] as const) {
    const ninja={...attacker,attackPhase};
    tree.update([ninja,player]);
    expect(chest.toArray()).toEqual([0,.6*player.height,0,player.height]);
    tree.update([ninja]);
    expect(chest.w).toBe(0);
  }
  field.dispose();tree.mesh.geometry.dispose();tree.mesh.material.dispose();
});
