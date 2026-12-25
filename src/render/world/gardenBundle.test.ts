import { afterEach, expect, it, vi } from 'vitest';
import * as T from 'three';
import { makeTestLevel } from '../../core/testLevel';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { InkWorldRenderer } from './index';

const loads=vi.hoisted(()=>({count:0}));
vi.mock('./gardenBundle',async importOriginal=>{ loads.count++; return importOriginal(); });
// Node has no canvas (as in ready.test.ts).
vi.mock('./contact',()=>({contact:()=>({})}));
vi.mock('./pigment',async importOriginal=>({
  ...await importOriginal<typeof import('./pigment')>(), inkField:()=>new T.Texture(),
}));

const world=new InkWorldRenderer(), gl={shadowMap:{}} as T.WebGLRenderer;
afterEach(()=>world.dispose());
function plain(court:boolean) {
  const level=makeTestLevel();
  level.terrain=terrainFromFn(-8,-8,1,17,17,()=>0);
  level.zones=[];level.forts=[];level.rivers=[];level.decor=[];level.paths=[];
  level.solids=court ? [{id:1,tag:'temple-gatehouse',material:'stone',box:box3(-1,0,-1,1,2,1)}] : [];
  return level;
}

it('builds a level without the court at once, and never asks for the garden',async()=>{
  const scene=new T.Scene();
  world.init(plain(false),scene,gl);
  expect(world['root'].parent).toBe(scene);
  expect(world['root'].children.length).toBeGreaterThan(0);
  expect(world.gardenSeasons()).toBeUndefined();
  await world.ready;
  expect(loads.count).toBe(0);
});

it('drops a garden that arrives after its level has gone',async()=>{
  const scene=new T.Scene();
  world.init(plain(true),scene,gl);
  const {ready}=world;
  world.dispose();
  await expect(ready).rejects.toMatchObject({name:'AbortError'});
  await expect(world.ready).resolves.toBeUndefined();
  expect(scene.children).toHaveLength(0);
});

it('builds the court within ready, holding its place in the scene and the cover list the VFX keep',async()=>{
  const scene=new T.Scene(), later=new T.Group();
  world.init(plain(true),scene,gl);
  const {ready}=world, cover=world.weatherCover(), play=vi.fn();
  scene.add(later);
  world['cue']('gate 1',()=>play('closing'));
  world['cue']('gate 1',()=>play('shut'));
  world.update(new T.PerspectiveCamera(),0,1/60,[]);
  expect(world['root'].children).toHaveLength(0);
  await ready;
  expect(world.ready).toBe(ready);
  expect(world.gardenSeasons()).toBeDefined();
  expect(world['root'].children.length).toBeGreaterThan(0);
  expect(scene.children).toEqual([world['root'],later]);
  expect(world.weatherCover()).toBe(cover);
  expect(play.mock.calls).toEqual([['shut']]);
  expect(loads.count).toBe(1);
});

it('keeps the bundle, and each file it names, out of what every visit downloads',()=>{
  const src=import.meta.glob(['/src/**/*.ts','!/src/**/*.test.ts'],{query:'?raw',import:'default',eager:true}) as Record<string,string>;
  // Imports at the top of a file. Types are free, and so are late imports.
  const named=(file:string)=>[...src[file].matchAll(/^(?:import|export)\s+(?!type\b)(?:([\w*\s{},$]+?)\s*from\s*)?'(\.[^']+)'/gm)]
    .filter(([,what=''])=>{
      const list=/^\{([^}]*)\}$/.exec(what.trim())?.[1].split(',').map(n=>n.trim()).filter(Boolean);
      return !list?.length || list.some(n=>!n.startsWith('type '));
    }).flatMap(([,,to])=>{
      const path=new URL(to,`file://${file}`).pathname;
      return [path,`${path}.ts`,`${path}/index.ts`].find(f=>f in src) ?? [];
    });
  const way=new Map([['/src/game/main.ts','main']]);
  for(const [file,path] of way) for(const next of named(file)) if(!way.has(next)) way.set(next,`${path} > ${next}`);
  expect(way.has('/src/render/world/index.ts')).toBe(true);
  const garden=['/src/render/world/gardenBundle.ts',...named('/src/render/world/gardenBundle.ts')];
  expect(garden.length).toBeGreaterThan(20);
  expect(garden.flatMap(f=>way.get(f)??[])).toEqual([]);
});
