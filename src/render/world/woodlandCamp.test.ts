import { expect, it } from 'vitest';
import type { Decor } from '../../core/contract';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { Forms } from './forms';

const ground = new Heightfield(terrainFromFn(-44, 2, 1, 14, 14, (x,z) => 14 + .15*x + .09*z));
const x = -37.4, z = 8.4, pos = {x, y: ground.height(x,z), z};
function draw(yaw: number, tag?: string) {
  const site: Decor = { id: 1, leg: 2, kind: 'campfire', pos, scale: .9, yaw, seed: 573, tag };
  const f = new Forms();
  f.decor(site, ground);
  return f.geometry();
}

it.each([0, -1.04, Math.PI])('leaves the approach clear at yaw %s and keeps the seats and bedding ankle to knee high', yaw => {
  const bare = draw(yaw), g = draw(yaw, 'camp-bandit');
  const fire = bare.attributes.position;
  try {
    const p = g.attributes.position;
    // The original stone ring and logs are unchanged, down to yaw and random seed.
    expect(p.array.slice(-fire.array.length)).toEqual(fire.array);
    expect(g.groups).toHaveLength(0);
    expect(g.index!.count/3 - bare.index!.count/3).toBeLessThan(3200);
    const pieces = new Set<string>();
    let top = 0, front = -Infinity, min = Infinity, max = 0, high = 0;
    for (let i=0; i<p.count-fire.count; i++) {
      const dx = p.getX(i)-x, dz = p.getZ(i)-z;
      const side = dx*Math.cos(yaw)-dz*Math.sin(yaw), ahead = dx*Math.sin(yaw)+dz*Math.cos(yaw);
      const r = Math.hypot(dx,dz), h = p.getY(i)-ground.height(p.getX(i),p.getZ(i));
      if (r < .9) { top = Math.max(top,h); continue; }
      min = Math.min(r,min); max = Math.max(r,max);
      front = Math.max(front,ahead); high = Math.max(high,h);
      if (h > .29) pieces.add(side < -1 ? 'bed' : side > 1 ? 'sacks' : 'seat');
    }
    expect(top).toBeGreaterThan(1.2);
    expect(top).toBeLessThan(1.6);
    expect(front).toBeLessThan(0);
    expect(min).toBeGreaterThanOrEqual(1.3);
    expect(max).toBeLessThanOrEqual(2.3);
    expect(high).toBeLessThanOrEqual(.4);
    expect(pieces).toEqual(new Set(['bed','seat','sacks']));
  } finally {
    bare.dispose(); g.dispose();
  }
});
