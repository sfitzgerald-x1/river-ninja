import * as T from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterView, Fort, Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { buildAscent, buildJourney } from '../../world';
import { GHOST_LAYER } from '../ink/sight';
import { stubForestAssets } from './forestTestKit';
import { SwingGate } from './gate';
import { InkWorldRenderer } from './index';
import { SealedRooms, sealedRooms } from './sealedRoom';
import { SHADOW_LAYER } from './stems';

// Node has no canvas: one that takes every stroke and keeps none.
const paper: unknown=new Proxy(()=>paper,{
  get:(_,k)=>k==='getImageData' ? (_x:number,_y:number,w:number,h:number)=>({width:w,height:h,data:new Uint8ClampedArray(4*w*h)}) :
    k===Symbol.toPrimitive ? ()=>0 : paper,
  set:()=>true,
});
vi.mock('./contact',()=>({contact:()=>({})}));
vi.mock('./pigment',async original=>({
  ...await original<typeof import('./pigment')>(),inkField:()=>new T.Texture(),
}));

const FRONT_LAYER=28; // private to post.ts
const world=new InkWorldRenderer();
afterEach(()=>{world.dispose();vi.unstubAllGlobals();vi.restoreAllMocks();});

// A 20 × 20 m hall with metre-thick walls, its paving at 0.
const fort:Fort={id:1,name:'Hall',bossSpawnId:950,bounds:box3(-10,-1,0,10,12,20),courtyard:box3(-9,-.5,1,9,7.5,19),
  entrances:[box3(-3,0,0,3,5,1)],gate:box3(-3,0,0,3,5,1),gateCloseTime:.9};
const roof:Solid={id:2,material:'roof',tag:'gatehouse-roof',box:box3(-10,8,0,10,8.6,20)};

const lacks=(o:T.Object3D)=>!o.layers.isEnabled(0);
/** Everything drawn that has lost layer 0. The sun's proxies never had it. */
function missing(root:T.Object3D) {
  const list:T.Mesh[]=[];
  root.traverse(o=>{if(o instanceof T.Mesh && lacks(o) && !o.layers.isEnabled(SHADOW_LAYER)) list.push(o);});
  return list;
}

describe('which room',()=>{
  for(const [name,build] of [['journey',buildJourney],['ascent',buildAscent]] as const)
    it(`finds the Shogun's hall and nothing else on the ${name}, and only while every condition holds`,()=>{
      const level=build(1), rooms=sealedRooms(level);
      expect(rooms).toHaveLength(1);
      const [{fort:hall,ceiling,court,box}]=rooms;
      expect(level.spawns.enemies.find(e=>e.id===hall.bossSpawnId)).toMatchObject({kind:'shogun',boss:'shogun'});
      expect(box.max.y).toBeLessThan(hall.bounds.max.y);
      const change=(part:Partial<Fort>)=>sealedRooms({solids:level.solids,forts:level.forts.map(f=>f===hall?{...f,...part}:f)});
      expect(change({})).toHaveLength(1);
      expect(change({gate:undefined})).toEqual([]);
      expect(change({wards:[hall.gate!]})).toEqual([]);
      expect(change({seal:[hall.gate!]})).toEqual([]);
      expect(change({entrances:[...hall.entrances,hall.gate!]})).toEqual([]);
      const cut=(x:number)=>sealedRooms({forts:level.forts,solids:level.solids.map(s=>
        s.material==='roof' && s.box.min.y===ceiling ? {...s,box:{min:s.box.min,max:{...s.box.max,x}}} : s)});
      // The slab reaches a metre past the court on to the walls. Flush is enough.
      expect(cut(court.max.x)).toHaveLength(1);
      expect(cut(court.max.x-1)).toEqual([]);
    },120_000);

  it('takes every hall that fits, and no roof below the top of the court',()=>{
    const other={...fort,id:7};
    expect(sealedRooms({forts:[fort,other],solids:[roof]}).map(r=>r.fort.id)).toEqual([1,7]);
    expect(sealedRooms({forts:[fort],solids:[{...roof,box:box3(-10,7,0,10,7.6,20)}]})).toEqual([]);
    expect(sealedRooms({forts:[fort],solids:[{...roof,material:'wood'}]})).toEqual([]);
  });
});

describe('the switch',()=>{
  const material=new T.MeshBasicMaterial();
  let gate:SwingGate, rooms:SealedRooms, root:T.Group, camera:T.PerspectiveCamera;
  let inside:T.Mesh, hair:T.Mesh, gap:T.Mesh, far:T.Mesh, proxy:T.Mesh;
  const cube=(x:number,y:number,z:number)=>{
    const mesh=new T.Mesh(new T.BoxGeometry(1,1,1),material);
    mesh.position.set(x,y,z);root.add(mesh);
    return mesh;
  };
  beforeEach(()=>{
    root=new T.Group();camera=new T.PerspectiveCamera();
    camera.position.set(0,2,10);
    gate=new SwingGate(fort.gate!,fort,material);
    root.add(...gate.leaves,gate.impact);
    inside=cube(0,1,10);
    hair=cube(10.5,1,10);     // its face lies on the box's
    gap=cube(10.501,1,10);
    far=cube(40,1,-60);
    proxy=cube(41,1,-60);proxy.layers.set(SHADOW_LAYER);
    rooms=new SealedRooms({forts:[fort],solids:[roof]},new Map([[fort.id,gate]]));
    rooms.list(root);
  });
  const shut=()=>{gate.closed=true;gate.update(0);rooms.update(camera);};

  it('leaves out what lies beyond the room box, and keeps what touches it by a hair',()=>{
    rooms.update(camera);
    expect(missing(root)).toEqual([]);
    shut();
    expect(missing(root)).toEqual([gap,far]);
    for(const mesh of [inside,hair,...gate.leaves,gate.impact]) expect(lacks(mesh)).toBe(false);
  });

  it('judges a turned mesh by its box in the world, and batches by what can be known of them',()=>{
    const turned=cube(10.6,1,10);turned.rotation.y=Math.PI/4; // reaches 10.6-.707
    const at=(x:number)=>new T.Matrix4().makeTranslation(x,1,10);
    const batch=(usage:T.Usage,...xs:number[])=>{
      const mesh=new T.InstancedMesh(new T.BoxGeometry(1,1,1),material,xs.length);
      xs.forEach((x,i)=>mesh.setMatrixAt(i,at(x)));
      mesh.instanceMatrix.setUsage(usage);root.add(mesh);
      return mesh;
    };
    const roving=batch(T.DynamicDrawUsage,40), touching=batch(T.StaticDrawUsage,40,0);
    // On both sides of the hall: the box round the pair holds the room, neither cloud does.
    const around=batch(T.StaticDrawUsage,-40,40);
    const loose=cube(40,1,10);loose.frustumCulled=false;
    rooms.list(root);shut();
    for(const mesh of [turned,roving,touching,loose]) expect(lacks(mesh)).toBe(false);
    expect(lacks(around)).toBe(true);
  });

  it('gives everything back on every frame of both swings',()=>{
    gate.closing(.9,0);
    for(let i=0;i<=70;i++) {
      gate.update(i/60);rooms.update(camera);
      expect(lacks(far),`closing, frame ${i}`).toBe(i>=54);
    }
    gate.closed=true;gate.update(2);rooms.update(camera);
    expect(lacks(far)).toBe(true);
    gate.closed=false;
    for(let i=0;i<=70;i++) {
      gate.update(2+i/60);rooms.update(camera);
      expect(missing(root),`opening, frame ${i}`).toEqual([]);
    }
  });

  it.each([
    ['in a side wall',9.5,2,10],['in the gate',0,2,.5],['over the underside of the roof',0,8.1,10],
    ['under the paving',0,-.1,10],['outside',0,2,-20],
    // Its near plane reaches through whatever is this close.
    ['35 cm from a wall',8.65,2,10],['35 cm from the gate',0,2,1.35],['35 cm under the roof',0,7.65,10],['35 cm over the paving',0,.35,10],
  ] as const)('draws everything with the camera %s',(_,x,y,z)=>{
    shut();
    expect(lacks(far)).toBe(true);
    camera.position.set(x,y,z);rooms.update(camera);
    expect(missing(root)).toEqual([]);
    camera.position.set(0,2,10);rooms.update(camera);
    expect(lacks(far)).toBe(true);
  });

  it('is active again 45 cm from the walls, the roof and the paving',()=>{
    shut();
    for(const [x,y,z] of [[8.55,2,10],[-8.55,2,10],[0,2,1.45],[0,2,18.55],[0,7.55,10],[0,.45,10]]) {
      camera.position.set(x,y,z);rooms.update(camera);
      expect(lacks(far),`${x}, ${y}, ${z}`).toBe(true);
    }
  });

  it('draws everything in the overview, and while Sight still shows through the gate',()=>{
    shut();
    camera.userData.overview=true;rooms.update(camera);
    expect(missing(root)).toEqual([]);
    camera.userData.overview=false;rooms.update(camera);
    expect(lacks(far)).toBe(true);
    gate.leaves[1].layers.enable(GHOST_LAYER);rooms.update(camera);
    expect(missing(root)).toEqual([]);
    gate.leaves[1].layers.disable(GHOST_LAYER);rooms.update(camera);
    expect(lacks(far)).toBe(true);
  });

  it('never touches the layers of Sight, the post and the sun',()=>{
    const mask=proxy.layers.mask;
    gap.layers.enable(FRONT_LAYER);gap.layers.enable(SHADOW_LAYER);
    shut();
    far.layers.enable(GHOST_LAYER);far.layers.enable(FRONT_LAYER);far.layers.enable(SHADOW_LAYER);
    gap.layers.disable(FRONT_LAYER);gap.layers.disable(SHADOW_LAYER);
    camera.position.x=30;rooms.update(camera);
    for(const layer of [0,GHOST_LAYER,FRONT_LAYER,SHADOW_LAYER]) expect(far.layers.isEnabled(layer)).toBe(true);
    expect(gap.layers.mask).toBe(1);
    expect(proxy.layers.mask).toBe(mask);
  });

  it('walks the list on a change only',()=>{
    const on=vi.spyOn(T.Layers.prototype,'enable'), off=vi.spyOn(T.Layers.prototype,'disable');
    const frames=()=>{for(let i=0;i<100;i++) rooms.update(camera);};
    frames();
    expect([on.mock.calls.length,off.mock.calls.length]).toEqual([0,0]);
    shut();frames();
    expect([on.mock.calls.length,off.mock.calls.length]).toEqual([0,2]);
    camera.position.x=30;frames();
    expect([on.mock.calls.length,off.mock.calls.length]).toEqual([2,2]);
  });

  it('keeps latecomers drawn, and forgets everything when disposed',()=>{
    const late=cube(-40,1,0);
    shut();
    expect(lacks(late)).toBe(false);
    rooms.dispose();
    expect(missing(root)).toEqual([]);
    rooms.list(root);rooms.update(camera);
    expect(missing(root)).toEqual([]);
  });
});

describe('in the world renderer',()=>{
  /** The bare hall and one crate in another batch cell. */
  function small() {
    const level=makeTestLevel();
    level.terrain=terrainFromFn(-80,-80,2,81,81,()=>0);
    level.zones=[];level.rivers=[];level.decor=[];level.paths=[];
    level.forts=[fort];
    level.solids=[roof,
      {id:3,material:'stone',tag:'wall',box:box3(-10,-.5,1,-9,8,19)},{id:4,material:'stone',tag:'wall',box:box3(9,-.5,1,10,8,19)},
      {id:5,material:'stone',tag:'wall',box:box3(-10,-.5,19,10,8,20)},
      {id:6,material:'wood',tag:'crate',box:box3(-70,0,-70,-68,2,-68)}];
    return level;
  }

  it('switches in the update in which the gate moves, and starts afresh with a new level',async()=>{
    const level=small(), scene=new T.Scene(), gl={shadowMap:{}} as T.WebGLRenderer;
    const camera=new T.PerspectiveCamera();
    camera.position.set(0,2,10);
    world.init(level,scene,gl);
    await world.ready;
    let time=0;
    const frame=()=>{world.update(camera,time+=1/60,1/60);return missing(scene);};
    expect(frame()).toEqual([]);
    world.setGateClosing(1,.9,time);
    for(let i=1;i<54;i++) expect(frame(),`closing, frame ${i}`).toEqual([]);
    world.setGateClosed(1,true);
    const out=frame(), room=sealedRooms(level)[0].box;
    // The crate's batch is out. The ground and the hall's own batch stay.
    expect(out.some(m=>new T.Box3().setFromObject(m).containsPoint(new T.Vector3(-69,1,-69)))).toBe(true);
    for(const mesh of out) expect(new T.Box3().setFromObject(mesh).intersectsBox(room)).toBe(false);
    world.setGateClosed(1,false);
    expect(frame()).toEqual([]);

    // Once more, this time with a new level while the rule is active.
    for(let i=0;i<60;i++) frame();
    world.setGateClosed(1,true);
    const old=frame();
    expect(old.length).toBeGreaterThan(0);
    world.init(level,scene,gl);
    await world.ready;
    expect(old.filter(lacks)).toEqual([]);
    expect(frame()).toEqual([]);
    world.setGateClosed(1,true);
    const fresh=frame();
    expect(fresh.length).toBeGreaterThan(0);
    expect(old.filter(lacks)).toEqual([]);
    world.dispose();
    expect(fresh.filter(lacks)).toEqual([]);
  });

  it('has the valley back on the very frame in which Sight opens the shut gate',async()=>{
    const level=small(), scene=new T.Scene(), camera=new T.PerspectiveCamera();
    world.init(level,scene,{shadowMap:{}} as T.WebGLRenderer);
    await world.ready;
    camera.position.set(1.5,2,5);
    const player={id:1,kind:'player',pos:{x:1.5,y:0,z:9},vel:{x:0,y:0,z:0},yaw:0,height:1.7,hp:5,awareness:'alert'} as unknown as CharacterView;
    let time=0;
    const frame=()=>{world.update(camera,time+=1/60,1/60,[player]);return missing(scene);};
    world.setGateClosed(1,true);
    for(let i=0;i<30;i++) frame();
    expect(frame().length).toBeGreaterThan(0);
    // He is beyond the leaf now, the lens still inside: it fades from this frame on.
    player.pos.z=-3;
    const now=frame();
    let ghosts=0;
    scene.traverse(o=>{if(o instanceof T.Mesh && o.layers.isEnabled(GHOST_LAYER)) ghosts++;});
    expect(ghosts).toBeGreaterThan(0);
    expect(now).toEqual([]);
  });

  it('leaves the forest out of the real hall, and nothing that can stand in it',async()=>{
    const level:Level=buildJourney(1), scene=new T.Scene();
    await stubForestAssets();
    vi.stubGlobal('Path2D',class {});
    vi.stubGlobal('document',{createElement:()=>({width:1,height:1,getContext:()=>paper})});
    vi.spyOn(T.TextureLoader.prototype,'load').mockImplementation((_url,done)=>{
      const texture=new T.Texture<HTMLImageElement>();
      done?.(texture);
      return texture;
    });
    // The ponds draw their reflections during update.
    const gl={shadowMap:{},getRenderTarget:()=>null,setRenderTarget(){},render(){}} as unknown as T.WebGLRenderer;
    world.init(level,scene,gl);
    await world.ready;
    const [{fort:hall,box,court,floor}]=sealedRooms(level), camera=new T.PerspectiveCamera(60,16/9,.1,4000);
    const middle=new T.Vector3((court.min.x+court.max.x)/2,floor+2,(court.min.z+court.max.z)/2);
    const matrix=new T.Matrix4(), ball=new T.Sphere();
    let time=0;
    // What this lens leaves out with the doors still open: the garden behind its own south wall (gardenView.ts), nothing of the hall's.
    const look=(dx:number,dz:number)=>{
      camera.position.copy(middle);
      camera.lookAt(middle.x+dx,middle.y,middle.z+dz);
      camera.updateMatrixWorld();
      world.update(camera,time+=1/60,1/60,[]);
      scene.updateMatrixWorld();
    };
    look(-1,0);
    const open=new Set(missing(scene));
    let more=0;
    world.setGateClosed(hall.id,true);
    for(const [dx,dz] of [[0,-1],[1,0],[0,1],[-1,0]]) {
      look(dx,dz);
      const out=missing(scene);
      more+=out.filter(m=>!open.has(m)).length;
      expect(out.some(m=>/_\d-(near|mid|far)$/.test(m.name)),'a tier of the forest').toBe(true);
      for(const mesh of out) {
        const g:T.BufferGeometry=mesh.geometry;
        if(g instanceof T.InstancedBufferGeometry) continue; // `position` is one blade
        if(!(mesh instanceof T.InstancedMesh)) {
          expect(new T.Box3().setFromObject(mesh).intersectsBox(box),mesh.name).toBe(false);
          continue;
        }
        // What this camera filled in must agree with the planting lists.
        if(!g.boundingSphere) g.computeBoundingSphere();
        for(let i=0;i<mesh.count;i++) {
          mesh.getMatrixAt(i,matrix);
          expect(ball.copy(g.boundingSphere!).applyMatrix4(matrix).intersectsBox(box),`${mesh.name} ${i}`).toBe(false);
        }
      }
      const gone=new Set<T.Object3D>(out);
      for(const name of ['Shogun court','Brazier glow and embers','hearth-ink','Snow tracks','Wet wash'])
        for(const o of scene.getObjectsByProperty('name',name)) expect(gone.has(o),name).toBe(false);
      scene.traverse(o=>{
        if(o instanceof T.Light) expect(lacks(o)).toBe(false);
        // The sky dome, wherever it follows the camera.
        if(o instanceof T.Mesh && o.geometry instanceof T.SphereGeometry && o.geometry.parameters.radius===2000) expect(lacks(o)).toBe(false);
      });
    }
    expect(more,'left out only because the doors are shut').toBeGreaterThan(0);
    world.setGateClosed(hall.id,false);
    look(-1,0);
    expect(missing(scene).filter(m=>!open.has(m)).map(m=>m.name)).toEqual([]);
  },180_000);
});
