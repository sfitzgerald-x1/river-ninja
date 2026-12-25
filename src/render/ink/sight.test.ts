import * as T from 'three';
import { expect, it } from 'vitest';
import type { CharacterView, Decor, Solid } from '../../core/contract';
import { Forms, ghostProp } from '../world/forms';
import { BodyCover } from '../world/bodyCover';
import { GHOST_LAYER, Occluder, pack, sceneSight, Sight } from './sight';

const player={kind:'player',height:1.8,pos:{x:0,y:0,z:6}} as CharacterView;
function fixture() {
  const camera=new T.PerspectiveCamera(),sight=new Sight();
  camera.position.set(0,1.08,0);
  const a=new T.Matrix4().makeTranslation(0,1.08,3),b=new T.Matrix4().makeTranslation(4,1.08,3);
  const mesh=new T.InstancedMesh(new T.BoxGeometry(.1,.1,.1),new T.MeshLambertMaterial(),3);
  sight.instances(mesh,[a,b]);
  mesh.count=0;pack(mesh,a);pack(mesh,b);
  const update=()=>sight.update(camera,1/60,[player]);
  const fade=(slot=0)=>mesh.instanceColor!.getY(slot);
  return {a,b,mesh,camera,sight,update,fade};
}

it('tracks the real crouch/slide chest and excludes things beyond the player',()=>{
  const {camera,sight,mesh}=fixture();
  const low={...player,height:.9};
  camera.position.y=.54;
  const actors=[{...player,kind:'ninja' as const},low];
  const box=new T.Box3(new T.Vector3(-.1,.45,5.6),new T.Vector3(.1,.61,5.7));
  const props=new T.Mesh(new T.BoxGeometry());
  sight.staticBatch(props,[new Occluder(box,0,4),new Occluder(box.clone().translate(new T.Vector3(0,0,2)),4,8)]);
  sight.update(camera,.016,actors);
  const fade=props.geometry.attributes.sightFade;
  expect(fade.getX(0)).toBe(1);expect(fade.getX(4)).toBe(0);
  expect(mesh.layers.isEnabled(GHOST_LAYER)).toBe(false);
  sight.clear();sight.update(camera,.016,[player]);
  expect(fade.getX(0)).toBe(0);
});

it('arms full removal for a stone lantern, not its welded neighbours',()=>{
  const forms=new Forms(true),sight=new Sight(),camera=new T.PerspectiveCamera();
  camera.position.y=1.08;
  const add=(kind:Decor['kind'],x:number,z:number)=>{
    const d={kind,pos:{x,y:0,z},scale:1,yaw:0,seed:1,tag:'forest-lantern-lit'} as Decor;
    forms.markProp(()=>forms.decor(d),d);
  };
  add('stoneLantern',0,2);add('lantern',0,4);add('stoneLantern',4,4);
  const mesh=new T.Mesh(forms.geometry(),new T.MeshBasicMaterial());sight.staticBatch(mesh,forms.props);
  const attr=mesh.geometry.attributes.sightFade;
  const span=(index:number)=>{
    const {start,end}=forms.props[index];
    return new Set(Array.from({length:end-start},(_,i)=>attr.getX(start+i)));
  };
  sight.update(camera,1/60,[player]);
  expect(attr.array.BYTES_PER_ELEMENT).toBe(1);
  expect(span(0)).toEqual(new Set([-1])); // cap, stone, frame and lit pane
  expect(span(1)).toEqual(new Set([1])); // next ghost keeps its 18% floor
  expect(span(2)).toEqual(new Set([0]));
  sight.clear();
  expect(attr.array.every(v=>v===0)).toBe(true);
  mesh.geometry.dispose();mesh.material.dispose();sight.dispose();
});

it('leaves every face of the Fort shrine intact, even on a warning or in a fully open forest',()=>{
  const forms=new Forms(true),sight=new Sight(),cover=new BodyCover(),camera=new T.PerspectiveCamera();
  const d:Decor={id:32201,kind:'stoneLantern',tag:'resume-shrine',pos:{x:29.6,y:5.16725,z:-150.5},yaw:-1.326,scale:1,seed:21};
  forms.markProp(()=>forms.decor(d),d);
  const mesh=new T.Mesh(forms.geometry(),new T.MeshBasicMaterial());
  sight.surfaces=cover.surfaces;
  sight.staticBatch(mesh,forms.props);
  const hero={...player,height:1.7,pos:{x:30.149,y:5.477,z:-149.5}};
  const eye=camera.position.set(30.99755,7.29353,-150.50952);
  camera.lookAt(30.149-.225,6.977,-149.5-.45*Math.sin(Math.PI/3));
  camera.getWorldDirection(cover.surfaces.forward);
  expect(forms.props[0].step(eye,new T.Vector3(30.149,6.497,-149.5).sub(eye),.1,.1)).toBe(1);
  for(let i=0;i<50;i++) {
    if(i===1) cover.snow=c=>c.column(-.35,-2,.42,4,.38);
    cover.update(eye,hero,1/60,i===0);
    sight.update(camera,1/60,[hero]);
    expect(cover.surfaces.mask).toBe(0);
    expect(sight.active).toBe(0);
  }
  expect(cover.strength.value).toBe(1);
  expect(mesh.geometry.attributes.sightFade.array.every(v=>v===0)).toBe(true);
  sight.dispose();mesh.geometry.dispose();mesh.material.dispose();
});

it('unites welded triangles, not their empty boxes; shares the near, far, warning and pause clocks',()=>{
  const camera=new T.PerspectiveCamera(),sight=new Sight(),cover=new BodyCover();
  const eye=camera.position.set(0,1.08,0);
  camera.lookAt(0,1.08,6);camera.getWorldDirection(cover.surfaces.forward);
  sight.surfaces=cover.surfaces;
  const box=new T.Box3(new T.Vector3(-2,-1,1),new T.Vector3(2,3,8));
  // One welded non-indexed span per half, with a broad-phase-only neighbour and a rear face.
  const g=new T.BufferGeometry(),xyz:number[]=[];
  for(const [x,z] of [[-.5,4],[0,4],[1,4],[-.25,7]]) xyz.push(x,0,z,x+.5,0,z,x,3,z,x,3,z,x+.5,0,z,x+.5,3,z);
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  const mesh=new T.Mesh(g,new T.MeshBasicMaterial());
  sight.staticBatch(mesh,[0,6,12,18].map(i=>new Occluder(box,i,i+6,i===0)));
  const frame=(n:number,dt=1/60,warning=false)=>{
    for(let i=0;i<n;i++) {cover.update(eye,player,dt,warning);sight.update(camera,dt,[player]);}
    return [0,6,12,18].map(i=>g.attributes.sightFade.getX(i));
  };
  mesh.visible=false;frame(1);mesh.visible=true; // enter cover in a continuous shot
  expect(frame(23)).toEqual([0,0,0,0]);expect(cover.hits).toBe(16);
  expect(frame(1)[0]).toBeLessThan(0);
  expect(frame(12)).toEqual([-1,1,0,0]);
  eye.x=2.4;
  expect(frame(14)).toEqual([-1,1,0,0]);expect(cover.hits).toBe(0);
  expect(frame(50,0)).toEqual([-1,1,0,0]);
  expect(frame(16)).toEqual([0,0,0,0]);
  eye.set(1.8,1.08,1);frame(1); // avoid a >3 m camera cut
  eye.set(0,1.08,2);
  expect(frame(8)).toEqual([0,0,0,0]);expect(frame(1)[0]).toBeLessThan(0);
  cover.reset();expect(frame(1)).toEqual([-1,1,0,0]);
  eye.x=-2.4;cover.reset();expect(frame(1)).toEqual([0,0,0,0]);
  eye.x=0;expect(frame(1,1/60,true)).toEqual([-1,1,0,0]);
  expect(frame(1)).toEqual([0,0,0,0]);
  sight.dispose();g.dispose();mesh.material.dispose();
});

it('tests indexed, recentered village faces only up to the earlier chest plane on a pitched shot',()=>{
  const camera=new T.PerspectiveCamera(),sight=new Sight(),cover=new BodyCover();
  const eye=camera.position.set(0,6,0);
  camera.lookAt(0,0,6);camera.getWorldDirection(cover.surfaces.forward);
  sight.surfaces=cover.surfaces;
  const g=new T.PlaneGeometry(1,2),mesh=new T.InstancedMesh(g,new T.MeshBasicMaterial(),1);
  mesh.setMatrixAt(0,new T.Matrix4().makeTranslation(0,1,5.99));
  sight.staticBatch(mesh,[new Occluder(new T.Box3(new T.Vector3(-.5,0,5.98),new T.Vector3(.5,2,6)),0,4)]);
  cover.update(eye,player,1/60);
  // The whole plane is in front in plan, but its lower half is behind the chest in camera depth.
  expect(cover.surfaces.mask).toBe(0xff00);
  mesh.count=0;
  cover.update(eye,player,1/60);
  expect(cover.surfaces.mask).toBe(0);
  sight.dispose();mesh.dispose();g.dispose();mesh.material.dispose();
});

it('keeps the pass active for a lone vanished lantern and releases smoothly across a turn',()=>{
  const camera=new T.PerspectiveCamera(),sight=new Sight(),mesh=new T.Mesh(new T.BoxGeometry(),new T.MeshBasicMaterial());
  const box=new T.Box3(new T.Vector3(-.5,0,2),new T.Vector3(.5,2.4,3));
  sight.staticBatch(mesh,[new Occluder(box,0,mesh.geometry.attributes.position.count,true)]);
  function turn(x:number) {
    camera.position.set(x,1,0);sight.update(camera,1/60,[player]);
    return mesh.geometry.attributes.sightFade.getX(0);
  }
  expect(turn(0)).toBe(-1);expect(sight.active).toBe(1);
  expect(mesh.layers.isEnabled(GHOST_LAYER)).toBe(true);
  // Both sides of the entry threshold but still inside the exit band.
  for(let i=0;i<20;i++) expect(turn(i%2?1.94:2.02)).toBe(-1);
  let previous=-1;
  for(let i=0;i<15;i++) {
    const value=turn(4);
    expect(value).toBeGreaterThanOrEqual(previous);expect(value-previous).toBeLessThan(.12);
    previous=value;
  }
  expect(previous).toBe(0);expect(sight.active).toBe(0);
  mesh.geometry.dispose();mesh.material.dispose();sight.dispose();
});

it('retains brief grazes, follows placements through compaction and eases out over at least 200ms',()=>{
  const {a,b,mesh,camera,update,fade}=fixture();
  camera.position.x=2;update();expect(fade()).toBe(0);
  camera.position.x=0;update();const graze=fade();expect(graze).toBeGreaterThan(0);
  camera.position.x=2;update();expect(fade()).toBeGreaterThan(0);expect(fade()).toBeLessThan(graze);
  camera.position.x=0;for(let i=0;i<8;i++) update();
  expect(fade()).toBe(1);expect(fade(1)).toBe(0);
  mesh.count=0;pack(mesh,b);pack(mesh,a);pack(mesh,new T.Matrix4().copy(a));
  camera.position.x=.93;update(); // inside the wider exit band
  expect(fade()).toBe(0);expect(fade(1)).toBe(1);expect(fade(2)).toBe(0);
  camera.position.x=2;
  for(let i=0;i<12;i++) {
    const before=fade(1);update();
    expect(before-fade(1)).toBeGreaterThan(0);expect(before-fade(1)).toBeLessThan(.11);
  }
  expect(fade(1)).toBeGreaterThan(0);
  for(let i=0;i<3;i++) update();expect(fade(1)).toBe(0);
});

it('resets the chase layer on overview, missing actor, long survey and level teardown',()=>{
  const {sight,camera,mesh,update}=fixture();
  for(const reason of ['cinematic','overview','missing','survey']) {
    camera.position.z=0;camera.userData.overview=camera.userData.cinematic=false;update();expect(sight.active).toBe(1);
    camera.userData.cinematic=reason==='cinematic';
    camera.userData.overview=reason==='overview';if(reason==='survey') camera.position.z=-72;
    sight.update(camera,.016,reason==='missing'?[]:[player]);expect(sight.active).toBe(0);
    expect(mesh.layers.isEnabled(GHOST_LAYER)).toBe(false);
  }
  const scene=new T.Scene();sight.attach(scene);sight.dispose();expect(sceneSight.has(scene)).toBe(false);
});

it('only opts in decor without a matching solid; a physical surface cannot inherit a welded neighbour’s fade',()=>{
  const tent={kind:'house',tag:'bandit-tent',scale:1,yaw:0,seed:1,pos:{x:0,y:0,z:0}} as Decor;
  const box={min:{x:-1,y:0,z:-1},max:{x:1,y:2,z:1}};
  const painted=new Forms(true);
  painted.markProp(()=>painted.decor(tent),tent);
  const bounds=painted.props[0].bounds;
  const side={box:{min:{x:1.4,y:.5,z:.3},max:{x:1.85,y:1,z:1}}} as Solid;
  painted.markProp(()=>painted.decor(tent),tent,[side]);
  expect(painted.props).toHaveLength(1); // roof on one side only, anchor completely clear
  expect(ghostProp(tent,[{box:{min:{x:-3,y:-1,z:-3},max:{x:3,y:0,z:3}}} as Solid],bounds)).toBe(true);
  for(const tag of ['wall','fort-wall','house','village-roof','cliff','gate','toro','fence','bandit-tent']) {
    expect(ghostProp({...tent,tag},[],bounds)).toBe(tag==='bandit-tent');
    expect(ghostProp(tent,[{box,tag} as Solid],bounds)).toBe(false);
  }
  const forms=new Forms(true),sight=new Sight();
  forms.door(3,4,.25);forms.markProp(()=>forms.door(3,4,.25));forms.door(3,4,.25);
  const g=forms.geometry(),mesh=new T.Mesh(g);sight.staticBatch(mesh,forms.props);
  const camera=new T.PerspectiveCamera();camera.position.z=-4;
  sight.update(camera,.02,[player]);const attr=g.attributes.sightFade,n=attr.count/3;
  expect(attr.getX(0)).toBe(0);expect(attr.getX(n)).toBe(1);expect(attr.getX(2*n)).toBe(0);
});
