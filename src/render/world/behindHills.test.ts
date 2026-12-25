import * as T from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { BehindHills } from './behindHills';

/** Hills of up to 60 m, steep ones among them, and pits between them. */
const hill = (x: number, z: number) => 34 * Math.sin(x / 47) * Math.cos(z / 61) + 18 * Math.sin((x + 2 * z) / 23) + (Math.hypot(x - 40, z + 30) < 20 ? 25 : 0);
const data = terrainFromFn(-400, -400, 2, 401, 401, hill), ground = new Heightfield(data);

const house = (x: number, z: number, w: number, h: number) => {
  const g = new T.BoxGeometry(w, h, w);
  g.translate(x, ground.height(x, z) + h / 2, z);
  return new T.Mesh(g);
};
/** Is any point of the house in view, as the ground really runs? (every metre of its surface's height, 25 cm along the line) */
function seen(eye: T.Vector3, mesh: T.Mesh): boolean {
  const { min, max } = mesh.geometry.boundingBox!;
  for (let a = 0; a <= 8; a++) for (let b = 0; b <= 8; b++) for (const y of [max.y, (min.y + max.y) / 2]) {
    const x = min.x + ((max.x - min.x) * a) / 8, z = min.z + ((max.z - min.z) * b) / 8, n = Math.ceil(Math.hypot(x - eye.x, z - eye.z) * 2);
    let free = true;
    for (let j = 1; j < n && free; j++) { const t = j / n; free = ground.height(eye.x + (x - eye.x) * t, eye.z + (z - eye.z) * t) <= eye.y + (y - eye.y) * t; }
    if (free) return true;
  }
  return false;
}

describe('BehindHills', () => {
  it('never hides a house that can be seen, wherever he walks, runs or is put', () => {
    const rng = new Rng(3), hills = new BehindHills(data), houses = Array.from({ length: 40 }, () => house((rng.next() - 0.5) * 700, (rng.next() - 0.5) * 700, 8 + rng.next() * 50, 4 + rng.next() * 25));
    for (const h of houses) hills.add(h);
    let hidden = 0, asked = 0;
    const eye = new T.Vector3();
    for (let walk = 0; walk < 30; walk++) {
      const x0 = (rng.next() - 0.5) * 700, z0 = (rng.next() - 0.5) * 700, way = rng.next() * 6.28, up = [2, 2, 8, 30][walk % 4];
      for (let k = 0; k < 40; k++) {
        const x = x0 + Math.sin(way) * k * 0.7, z = z0 + Math.cos(way) * k * 0.7;
        eye.set(x, ground.height(x, z) + up, z);
        hills.update(eye);
        if (k % 8 !== 7) continue;
        for (const h of houses) {
          asked++;
          if (h.visible) continue;
          hidden++;
          expect(seen(eye, h), `walk ${walk}, step ${k}`).toBe(false);
        }
      }
    }
    expect(hidden / asked, 'and it does hide').toBeGreaterThan(0.2);
  });

  it('draws whatever is near, whatever hides it: its shadow may fall into the picture', () => {
    const hills = new BehindHills(terrainFromFn(-400, -400, 2, 401, 401, (x) => (Math.abs(x) < 30 ? 100 : 0)));
    const near = new T.Mesh(new T.BoxGeometry(10, 5, 10).translate(90, 2.5, 0)), far = new T.Mesh(new T.BoxGeometry(10, 5, 10).translate(300, 2.5, 0));
    hills.add(near);
    hills.add(far);
    const eye = new T.Vector3(-60, 2, 0);
    hills.update(eye);
    expect([near.visible, far.visible]).toEqual([true, false]);
    // the view from above shows all of it, and the answer is asked anew afterwards
    hills.update(eye, true);
    expect(far.visible).toBe(true);
    hills.update(eye);
    expect(far.visible).toBe(false);
    // put somewhere else in one step: drawn at once
    hills.update(new T.Vector3(150, 2, 0));
    expect(far.visible).toBe(true);
  });

  it('screens a whole row of distant roofs on a cut, but leaves the roof visible through the notch', () => {
    const ground = terrainFromFn(-140, -400, 2, 141, 401, (x,z) => Math.abs(z)<30 && Math.abs(x)>8 ? 30 : 0);
    const hills = new BehindHills(ground);
    const row = [-90,-70,70,90,0].map(x => new T.Mesh(new T.BoxGeometry(24,9,60).translate(x,5,310)));
    for (const m of row) hills.add(m);
    hills.budget = 360; // less than two complete top rays
    const eye = new T.Vector3(0,4,-310);
    hills.update(eye);
    expect(row.map(m=>m.visible)).toEqual([false,false,false,false,true]);
    expect(hills.spent).toBeLessThanOrEqual(hills.budget);
    hills.update(eye.setY(100));
    expect(row.every(m=>m.visible)).toBe(true);
  });

  it('lets two ridges hide opposite halves of a roof, but never joins them across a gap', () => {
    for (const overlap of [12, -6]) {
      const ground = terrainFromFn(-140, -400, 2, 141, 401, (x, z) =>
        (Math.abs(z + 80) < 18 && x > -overlap) || (Math.abs(z - 80) < 18 && x < overlap) ? 30 : 0);
      const hills = new BehindHills(ground), roof = new T.Mesh(new T.BoxGeometry(120, 10, 40).translate(0, 5, 310));
      hills.add(roof);
      hills.budget = 300; // not enough for even one regular line of sight
      hills.update(new T.Vector3(0, 4, -310));
      expect(roof.visible).toBe(overlap < 0);
      expect(hills.spent).toBeLessThanOrEqual(hills.budget);
    }
  });

  /** `n` halls of 60 m behind a wall: many times what one picture may ask. */
  const halls = (n: number) => {
    const hills = new BehindHills(terrainFromFn(-400, -400, 2, 401, 401, (x) => (Math.abs(x) < 30 ? 200 : 0)));
    const row = Array.from({ length: n }, (_, i) => new T.Mesh(new T.BoxGeometry(60, 5, 60).translate(300, 2.5, -300 + i * 9)));
    for (const m of row) hills.add(m);
    return { hills, row };
  };

  it('looks at no more places in a picture than it may, draws those not through, and gets round to everybody', () => {
    const { hills, row } = halls(50), eye = new T.Vector3(-60, 2, 0), left = () => row.filter((m) => m.visible).length;
    hills.budget = 1500;
    hills.update(eye);
    expect(left()).toBeGreaterThan(20);
    let pictures = 1, before = left();
    for (; left() && pictures < 200; pictures++) {
      expect(hills.spent).toBeGreaterThan(0);
      expect(hills.spent).toBeLessThanOrEqual(hills.budget);
      hills.update(eye);
      expect(left()).toBeLessThanOrEqual(before);
      before = left();
    }
    expect(left()).toBe(0);
    // and then there is nothing left to ask
    hills.update(eye);
    expect(hills.spent).toBe(0);
    // jumps, runs, turns back: never more
    const rng = new Rng(5);
    for (let k = 0; k < 400; k++) {
      eye.set(-60 - rng.next() * 200, 2 + rng.next() * 40, (rng.next() - 0.5) * 300);
      hills.update(eye);
      expect(hills.spent).toBeLessThanOrEqual(hills.budget);
    }
  });

  it('a budget too small for one line of sight hides nothing', () => {
    const { hills, row } = halls(3);
    hills.budget = 20;
    for (let k = 0; k < 50; k++) hills.update(new T.Vector3(-60, 2, 0));
    expect(row.every((m) => m.visible)).toBe(true);
  });

  // (World Art 2's case: more pieces out of date in one picture than are asked in one)
  it.each([32, 47, 62])('put where he sees them all, he sees all %i in the very first picture', (n) => {
    const { hills, row } = halls(n);
    // from every place in the round at which the turn can stand
    for (let turn = 0; turn < 9; turn++) {
      for (let k = 0; k < 3 + turn; k++) hills.update(new T.Vector3(-60 - 2 * (k % 2 ? turn : 0), 2, 0));
      for (let k = 0; k < 60; k++) hills.update(new T.Vector3(-60, 2, 0));
      expect(row.filter((m) => m.visible).length).toBe(0);
      hills.update(new T.Vector3(60, 2, 0));
      expect(row.filter((m) => !m.visible).length, `turn ${turn}`).toBe(0);
    }
  });

  it('draws everything while the lens is in or under the ground, which hides nothing from below', () => {
    const { hills, row } = halls(20), settle = (x: number, y: number) => {
      for (let k = 0; k < 80; k++) hills.update(new T.Vector3(x, y, 0));
      return row.filter((m) => !m.visible).length;
    };
    expect(settle(-60, 2)).toBe(20);
    // the very next picture, a few centimetres deeper, or deep in the hill
    hills.update(new T.Vector3(-60, 0.2, 0));
    expect(row.every((m) => m.visible)).toBe(true);
    for (const [x, y] of [[-60, -25], [-60, 0.1], [0, 150]]) expect(settle(x, y), `${x}, ${y}`).toBe(0);
    // so close to a cliff (its foot is at -30) that its face may be cut away before the lens; two metres off it hides them again
    expect(settle(-30.3, 2)).toBe(0);
    expect(settle(-32.2, 2)).toBe(20);
    expect(settle(-60, 2)).toBe(20);
  });

  it('hides nothing by ground that is not there, or that is drawn in a shape of its own', () => {
    const wall = (x: number) => (Math.abs(x) < 30 ? 200 : 0), eye = new T.Vector3(-60, 2, 0);
    const hidden = (hills: BehindHills, z: number) => {
      const m = new T.Mesh(new T.BoxGeometry(6, 5, 6).translate(300, 2.5, z));
      hills.add(m);
      hills.update(eye.setZ(z));
      return !m.visible;
    };
    const data = terrainFromFn(-400, -400, 2, 401, 401, wall);
    expect(hidden(new BehindHills(data), 0)).toBe(true);
    // the wall runs to the rim of the map: the last cells of it count for nothing
    expect(hidden(new BehindHills(data), 399)).toBe(false);
    expect(hidden(new BehindHills(data, [new T.Box2(new T.Vector2(-40, -10), new T.Vector2(40, 10))]), 0)).toBe(false);
    expect(hidden(new BehindHills(data, [new T.Box2(new T.Vector2(-40, 60), new T.Vector2(40, 90))]), 0)).toBe(true);
  });

  it('counts the coarser shape the furrows take with distance', () => {
    const hills = new BehindHills(terrainFromFn(-400, -400, 2, 401, 401, (x) => (Math.abs(x) < 30 ? 60 : 0)));
    const g = new T.BoxGeometry(6, 5, 6).translate(300, 2.5, 0), m = new T.Mesh(g);
    g.setAttribute('coarse', new T.Float32BufferAttribute([300, 4000, 0, 0], 4));
    hills.add(m);
    hills.update(new T.Vector3(-60, 2, 0));
    expect(m.visible).toBe(true);
  });
});
