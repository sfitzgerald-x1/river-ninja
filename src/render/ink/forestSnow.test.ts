import * as T from 'three';
import { expect,it } from 'vitest';
import { forestSnow } from './forestSnow';

it('reuses the seeded half-resolution flake field and resets view tracking across cuts',()=>{
  const snow=forestSnow(), camera=new T.PerspectiveCamera(60,16/9);
  snow.resize(480,270);
  const first=snow.atlas.image.data!;
  expect(first.length).toBe(240*135*4);
  expect([0,1,2].every(c=>first.some((v,i)=>v>0 && i%4===c))).toBe(true);
  snow.resize(480,270);
  expect(snow.atlas.image.data).toBe(first);
  snow.resize(3840,2160);
  expect(snow.atlas.image.width).toBe(960);
  expect(snow.atlas.image.height).toBe(540);
  snow.resize(480,270);
  expect(snow.atlas.image.data!.every((v,i)=>v===first[i])).toBe(true);
  snow.track(camera,1);
  camera.position.x+=1; camera.updateMatrixWorld(); snow.track(camera,1);
  const [a,b,c]=snow.layers.map(l=>l.x);
  expect(a).toBeGreaterThan(b); expect(b).toBeGreaterThan(c);
  camera.position.x+=15; camera.updateMatrixWorld(); snow.track(camera,1);
  expect(snow.layers[0].x).toBe(a);
  snow.track(camera,0);
  camera.position.x+=1; camera.updateMatrixWorld(); snow.track(camera,1);
  expect(snow.layers[0].x).toBe(a);
  snow.atlas.dispose();
});
