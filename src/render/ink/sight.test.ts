import * as T from 'three';
import { expect, it } from 'vitest';
import type { CharacterView, Decor, Solid } from '../../core/contract';
import { Forms, ghostProp } from '../world/forms';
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
  for(const reason of ['overview','missing','survey']) {
    camera.position.z=0;camera.userData.overview=false;update();expect(sight.active).toBe(1);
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
