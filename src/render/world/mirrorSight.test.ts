import * as T from 'three';
import { expect, it, vi } from 'vitest';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { box3 } from '../../core/math';
import { kingWall } from './kingWall';
import { MirrorSight } from './mirrorSight';
import { Pond } from './pond';

const field=(height:(x:number,z:number)=>number)=>new Heightfield(terrainFromFn(-100,-100,2,101,101,height));
const water=new T.Box3(new T.Vector3(-10,1,30),new T.Vector3(10,1,45));
const eye=new T.Vector3(0,5,-36);

it('hides only complete spans, in either direction, never with a slit or a shaped sill',()=>{
  for(const turn of [false,true]) for(const sign of [1,-1]) {
    const orient=(v:T.Vector3)=>new T.Vector3(turn?v.z*sign:v.x,v.y,turn?v.x:v.z*sign);
    const b=new T.Box3().setFromPoints([orient(water.min),orient(water.max)]);
    const ridge=(gap:boolean)=>field((x,z)=>Math.abs(turn?x:z)<1 && (!gap||Math.abs(turn?z:x)>1)?10:0);
    expect(new MirrorSight(ridge(false)).hidden(orient(eye),b)).toBe(true);
    expect(new MirrorSight(ridge(true)).hidden(orient(eye),b)).toBe(false);
    const sill=new T.Box2(new T.Vector2(-2,-2),new T.Vector2(2,2));
    expect(new MirrorSight(ridge(false),[],sill).hidden(orient(eye),b)).toBe(false);
    expect(new MirrorSight(ridge(false)).hidden(orient(new T.Vector3(0,.2,-36)),b)).toBe(false);
  }
});

it('uses only the opaque quad, never the merlons, and never extends a wall over a gate',()=>{
  const terrain=field(()=>0);
  for(const gap of [0,2]) {
    const wall=kingWall((gap?[[-20,-gap],[gap,20]]:[[-20,20]]).map(([a,b],id)=>({
      id,box:box3(a,0,-1,b,10,1),material:'stone' as const,tag:'king-wall',group:901,slideTop:true,
    })),terrain)!;
    const sight=new MirrorSight(terrain,wall.panels);
    expect(sight.hidden(eye,water)).toBe(!gap);
    expect(sight.hidden(new T.Vector3(0,30,-36),water)).toBe(false);
    wall.mesh.geometry.dispose();wall.mesh.material.dispose();
  }
});

it('includes both elevations of a pool cut by a sloping stream',()=>{
  const terrain=field(()=>0);
  const sight=new MirrorSight(terrain,[{alongX:true,plane:0,left:-30,right:30,foot:2,top:6}]);
  expect(sight.hidden(eye,water)).toBe(true);
  const under=water.clone(), over=water.clone();
  under.min.y=-5;over.max.y=12;
  expect(sight.hidden(eye,under)).toBe(false);
  expect(sight.hidden(eye,over)).toBe(false);
});

it('draws the actual reflection on the very first visible frame, reuses only an identical view',()=>{
  const terrain=field((x,z)=>Math.abs(z)<2?10:0), sight=new MirrorSight(terrain);
  const pond=new Pond({points:[{x:-4,y:35},{x:4,y:35}],surfaceY:[1,1],widths:[6,6],flow:0} as ConstructorParameters<typeof Pond>[0],new T.Texture());
  const render=vi.fn(),renderer={getRenderTarget:()=>null,setRenderTarget:vi.fn(),render} as unknown as T.WebGLRenderer;
  const camera=new T.PerspectiveCamera(60,16/9,.1,100);
  for(const [index,y] of [5,30,30,5,30].entries()) {
    camera.position.set(0,y,-36);camera.lookAt(0,1,35);camera.updateMatrixWorld();
    pond.update(renderer,camera,index,sight);
    expect(pond.mesh.visible).toBe(y===30);
    expect(render).toHaveBeenCalledTimes([0,1,1,1,2][index]);
  }
  pond.dispose();
});
