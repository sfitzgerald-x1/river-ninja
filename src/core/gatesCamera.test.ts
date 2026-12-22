import * as T from 'three';
import { expect, it } from 'vitest';
import { Forms } from '../render/world/forms';
import { portalPosts } from '../render/world/portal';
import { tunnelHeadroom } from './camera';
import type { Decor } from './contract';

it("the camera's beam height is the lowest beam the thousand gates are drawn with", () => {
  const gate: Decor = { id: 1, kind: 'torii', tag: 'tunnel', pos: { x: 0, y: 0, z: 0 }, yaw: 0, scale: 1, seed: 1 };
  // World art's own gate, without its posts (they are solids, drawn on their own)
  const forms = new Forms();
  forms.decor(gate, undefined, portalPosts(gate).map((s, i) => ({ ...s, id: i + 2 })));
  const { position, color } = forms.geometry().attributes;
  const bytes = (c: string): string => { const { r, g, b } = new T.Color(c); return [r, g, b].map((v) => Math.round(v * 255)).join(); };
  const hangs = new Set([bytes('#bd9961'), bytes('#f4eadd')]); // the rope and its paper strips
  let lowest = Infinity, rope = Infinity;
  for (let i = 0; i < position.count; i++) {
    if (hangs.has([color.getX(i), color.getY(i), color.getZ(i)].map((v) => Math.round(v * 255)).join())) rope = Math.min(rope, position.getY(i));
    else lowest = Math.min(lowest, position.getY(i));
  }
  expect(rope, 'the rope and its paper strips').toBeLessThan(lowest);
  // under a gate, however high the lens would hang, it is brought down to 0.9 m below that beam
  const limit = 20 - tunnelHeadroom([gate])!.drop(0, 20, 0, 0);
  expect(lowest - limit, `the lowest beam is drawn at ${lowest.toFixed(3)} m: set GATE.beam in core/camera.ts to it`).toBeCloseTo(0.9, 2);
});
