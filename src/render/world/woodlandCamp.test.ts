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

it('keeps the gate camp behind the guards and off the road, without moving the fire', () => {
  const site: Decor = { id: 2, leg: 2, kind: 'campfire', scale: .9, seed: 4653,
    yaw: 1.571, pos: { x: -64.3, y: 22.5, z: 128 } };
  const f = new Forms();
  f.decor(site);
  const bare = f.geometry();
  f.decor({ ...site, tag: 'camp-ninja' });
  const camp = f.geometry();
  const p = camp.attributes.position, ring = bare.attributes.position;
  expect(p.array.slice(-ring.array.length)).toEqual(ring.array);
  const props = new Set<string>();
  // Only count triangles that reach the batch (in particular, all three spearheads).
  const indices = camp.index!.array.subarray(0, camp.index!.count - bare.index!.count);
  expect(indices.length / 3).toBeLessThan(6400);
  const spearheads = new Set<number>();
  let nearest = Infinity, north = -Infinity, east = -Infinity;
  for (const i of new Set(indices)) {
    const x = p.getX(i), z = p.getZ(i), h = p.getY(i)-site.pos.y;
    nearest = Math.min(nearest, Math.hypot(x-site.pos.x, z-site.pos.z));
    north = Math.max(north, z);
    east = Math.max(east, x);
    if (h > 2.4 && x < -66.8) props.add('cloth');
    if (h > .4 && h < .65 && z > 125 && x > -66.6) props.add('table');
    if (x > -66 && z < 124 && h > 1.7) spearheads.add(Math.round((z - 123.25) / .29));
    if (h > .36 && h < .49 && x < -67 && z > 124 && z < 126.4) props.add(z > 125.2 ? 'bed1' : 'bed2');
    if (h > .29 && h < .4 && z > 127) props.add('west seat');
    if (h > .29 && h < .4 && x > -65 && z > 125) props.add('south seat');
  }
  // The three sentries are north of z=129 or on the road to the east.
  expect(north).toBeLessThan(128);
  expect(east).toBeLessThan(-64);
  expect(nearest).toBeGreaterThan(1.3);
  expect(spearheads).toEqual(new Set([-1,0,1]));
  expect(props).toEqual(new Set(['cloth','table','bed1','bed2','west seat','south seat']));
  bare.dispose(); camp.dispose();
});
