import * as T from 'three';
import { expect, it } from 'vitest';
import type { LevelPath } from '../../core/contract';
import { trodden } from './trodden';

it('lays deterministic hollow prints with raised lips on the snow line, never a parallel summer road', () => {
  const bounds = new T.Box2(new T.Vector2(-10,-10),new T.Vector2(10,10));
  const road = (x:number): LevelPath => ({id:`path${x}`,width:4,surface:'earth',points:[{x,y:76,z:-9},{x,y:76,z:9}]});
  const cold = road(-5), warm = road(5);
  const map = trodden([warm,cold],[cold.id],bounds), {data,width,height} = map.image;
  const repeat = trodden([cold],[cold.id],bounds);
  expect(map.format).toBe(T.RedFormat);
  expect(map.generateMipmaps).toBe(true);
  let hollows = 0, rims = 0, onEarth = 0;
  for (let i = 0; i < width * height; i++) {
    const v = data![i];
    if (v < 100) hollows++;
    if (v > 138) rims++;
    if (i%width >= width/2 && v !== 128) onEarth++;
  }
  expect(hollows).toBeGreaterThan(1000);
  expect(rims).toBeGreaterThan(100);
  expect(onEarth).toBe(0);
  expect(data!.every((v,i)=>v===repeat.image.data![i])).toBe(true);
  map.dispose(); repeat.dispose();
});
