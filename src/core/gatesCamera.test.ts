import * as T from 'three';
import { expect, it } from 'vitest';
import { Forms } from '../render/world/forms';
import { portalPosts } from '../render/world/portal';
import { tunnelHeadroom } from './camera';
import type { Decor, Solid } from './contract';
import { box3 } from './math';

const gate: Decor = { id: 1, kind: 'torii', tag: 'tunnel', pos: { x: 0, y: 0, z: 0 }, yaw: 0, scale: 1, seed: 1 };
// World art's own gate, without its posts (they are solids, drawn on their own)
const forms = new Forms();
forms.decor(gate, undefined, portalPosts(gate).map((s, i) => ({ ...s, id: i + 2 })));
const { position, color } = forms.geometry().attributes;

it("the camera's beam height is the lowest beam the thousand gates are drawn with", () => {
  const bytes = (c: string): string => { const { r, g, b } = new T.Color(c); return [r, g, b].map((v) => Math.round(v * 255)).join(); };
  const hangs = new Set([bytes('#bd9961'), bytes('#f4eadd')]); // the rope and its paper strips
  let lowest = Infinity, rope = Infinity;
  for (let i = 0; i < position.count; i++) {
    if (hangs.has([color.getX(i), color.getY(i), color.getZ(i)].map((v) => Math.round(v * 255)).join())) rope = Math.min(rope, position.getY(i));
    else lowest = Math.min(lowest, position.getY(i));
  }
  expect(rope, 'the rope and its paper strips').toBeLessThan(lowest);
  // under a gate, however high the lens would hang, it is brought down to 0.9 m below that beam
  const limit = 20 - tunnelHeadroom([gate])!.drop(0, 20, 0);
  expect(lowest - limit, `the lowest beam is drawn at ${lowest.toFixed(3)} m: set GATE.beam in core/camera.ts to it`).toBeCloseTo(0.9, 2);
});

it("the camera's upper beam is the one the thousand gates are drawn with: its middle, its tips and its depth", () => {
  let middle = -Infinity, tips = -Infinity, deep = 0;
  for (let i = 0; i < position.count; i++) {
    const x = Math.abs(position.getX(i)), y = position.getY(i);
    if (x < 0.1) middle = Math.max(middle, y);
    if (x > 3.6) tips = Math.max(tips, y);
    // (nothing else up there is as deep: the red beam under it has 0.215)
    if (y > 4.8) deep = Math.max(deep, Math.abs(position.getZ(i)));
  }
  const room = tunnelHeadroom([gate])!;
  // at a gate, the lowest place for the lens of a player on top is 0.5 m over that beam's top. (The beam is discs of 0.68 m there, each
  // as high as the beam at its centre: in the middle the two beside it reach in too, 0.0005 m higher; at the tips the last one is the
  // highest and just as high as drawn. Both are well within the two decimals)
  const crest = (x: number): number => {
    let low = 0, high = 20;
    for (let n = 0; n < 40; n++) if (room.reach(x, (low + high) / 2, 0, 0) === -1) low = (low + high) / 2; else high = (low + high) / 2;
    return high - 0.5;
  };
  const top = `the upper beam's middle is drawn up to ${middle.toFixed(3)} m: set GATE.top in core/camera.ts to it`;
  expect(middle, top).toBeCloseTo(5.08, 2);
  expect(crest(0), top).toBeCloseTo(middle, 2);
  const sweep = `its tips are drawn ${(tips - middle).toFixed(3)} m higher than its middle: set GATE.tips in core/camera.ts to it`;
  expect(tips, sweep).toBeCloseTo(5.08 + 0.48, 2);
  expect(crest(3.62), sweep).toBeCloseTo(tips, 2);
  // the camera looks past a solid that reaches up to 0.2 m out of the beam along the road, and past none that reaches farther
  const depth = `half its depth is drawn as ${deep.toFixed(3)} m: set GATE.deep in core/camera.ts to it`;
  const slab = (half: number): Solid => ({ id: 1, box: box3(-0.1, 4.9, -half, 0.1, 5.08, half), material: 'wood', tag: 'torii-top' });
  expect(deep, depth).toBeCloseTo(0.345, 2);
  expect(room.covers(slab(deep + 0.195)), depth).toBe(true);
  expect(room.covers(slab(deep + 0.205)), depth).toBe(false);
});
