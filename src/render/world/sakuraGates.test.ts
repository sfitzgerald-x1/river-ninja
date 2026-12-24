import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import type { BarredGate, GameEvents, Solid } from '../../core/contract';
import { EventBus } from '../../core/events';
import { box3, type Box3 } from '../../core/math';
import { Heightfield, terrainFromFn } from '../../core/terrain';
import { makeTestLevel } from '../../core/testLevel';
import { InkWorldRenderer } from './index';
import { gateGeometry, gateLayout } from './sakuraGates';

// Keep the actual world renderer and both motion adapters; Node has no canvas.
vi.mock('./contact', () => ({ contact: () => ({}) }));
vi.mock('./pigment', async (original) => ({
  ...(await original<typeof import('./pigment')>()),
  inkField: () => new T.Texture(),
}));
const world = new InkWorldRenderer();
afterEach(() => {
  world.dispose();
  vi.restoreAllMocks();
});

const terrain = new Heightfield(terrainFromFn(0, -192, 2, 32, 32, () => 6));
const toll: BarredGate = {
  id: 44,
  court: box3(36, 5.5, -150.5, 50.5, 9, -138.5),
  groups: [342],
  bar: [box3(31.8, 3, -146.8, 32.2, 10.5, -143.2)],
};
const palace: BarredGate = {
  id: 1,
  court: box3(-24, 67.5, 790, 33, 71, 822),
  groups: [500],
  bar: [box3(-36, 68, 822, -32, 73, 822.4)],
  look: 'portcullis',
};
const court = box3(-38, 23, 132, -9, 27, 154);
const entry = {
  id: 201,
  groups: [72],
  court,
  shutsBehind: court,
  bar: [box3(-38.65, 23.9, 135.5, -38.15, 28.5, 137.5), box3(-38.65, 23.9, 137.5, -38.15, 28.5, 139.5)],
};
const exit: BarredGate = {
  id: 202,
  groups: [72],
  court: structuredClone(court),
  bar: [box3(-22.25, 24.4, 147.6, -21.75, 29, 151.6)],
};

function fixture() {
  const level = makeTestLevel(),
    solids: Solid[] = [];
  function piece(tag: string, box: Box3) {
    solids.push({ id: solids.length + 1, tag, box, material: 'stone' });
  }
  const road = (z0: number, z1: number, y0: number, y1: number) =>
    piece(y1 > 13 ? 'sakura-gate-rock' : 'sakura-toll-wall', box3(30.5, y0, z0, 33.5, y1, z1));
  road(-149.5, -146.8, 3, 12.4);
  road(-143.2, -140.5, 3, 12.4);
  road(-146.8, -143.2, 10.5, 12.4);
  road(-149.5, -140.5, 12.4, 20.4);
  road(-152.2, -149.5, 3, 20.4);
  road(-140.5, -137.8, 3, 20.4);
  const ford = (x0: number, x1: number, y0: number, y1: number) =>
    piece(y1 > 9 ? 'sakura-gate-rock' : 'sakura-water-wall', box3(x0, y0, -171, x1, y1, -168));
  ford(25.75, 27, 1.5, 8.25);
  ford(32.5, 33.75, 1.5, 8.25);
  ford(27, 32.5, 6.4, 8.25);
  ford(25.75, 33.75, 8.25, 20.4);
  ford(21.8, 25.75, 1.5, 20.4);
  ford(33.75, 36, 1.5, 20.4);
  piece('sakura-water-grate', box3(27, 1.5, -169.7, 32.5, 6.4, -169.3));
  level.terrain = terrain.data;
  level.zones = [];
  level.forts = [];
  level.paths = [];
  level.rivers = [];
  level.decor = [];
  level.solids = solids;
  level.barredGates = [exit, toll, entry, palace];
  return level;
}

it('wraps all four exposed toll shoulders in textured courses where the King wall narrows', () => {
  const level = fixture();
  level.solids = level.solids.filter(s => s.tag === 'sakura-toll-wall');
  const before = structuredClone(level.solids);
  const geo = gateGeometry(gateLayout(level, terrain).sakura!.openings);
  const mesh = new T.Mesh(geo, new T.MeshBasicMaterial({ side: T.DoubleSide }));
  // The 1.5 m curtain hides the middle of each 3 m pier. Check the
  // first surface from both verges, not stones buried behind the backing.
  for (const sign of [-1, 1]) for (const x of [30.82, 33.18]) {
    const tiles = new Set<number>();
    for (const y of [6.5, 7.3, 8.1, 8.9, 9.7, 10.5, 11.3, 12.1]) {
      const ray = new T.Raycaster(new T.Vector3(x, y, -145 + sign * 5.5), new T.Vector3(0, 0, -sign));
      const hit = ray.intersectObject(mesh)[0];
      expect(hit.distance).toBeLessThan(1);
      expect(hit.distance).toBeGreaterThan(0.92);
      const { x: u, y: v } = hit.uv!;
      expect(u).toBeLessThan(0.75); // not the flat backing sample (0.93, 0.064)
      tiles.add(Math.floor(u * 4) + 3 * Math.floor((1 - v) * 4));
    }
    expect(tiles.size).toBeGreaterThan(3);
  }
  expect(level.solids).toEqual(before);
  geo.dispose();
  mesh.material.dispose();
});

it('bonds both feet and the crown to the King wall on both banks without altering the grate or adding a step', () => {
  const level = fixture();
  level.solids = level.solids.filter(s => s.tag?.startsWith('sakura-water-'));
  for (const s of level.solids) {
    s.box.min.x -= 0.25;
    s.box.max.x -= 0.25;
    s.climbable = false;
    s.slideTop = s.tag === 'sakura-water-wall';
  }
  level.solids.push({id: 25, tag: 'king-wall', material: 'stone', climbable: false, slideTop: true,
    box: box3(25.5, 8.25, -170.25, 33.5, 15.2, -168.75)});
  const before = structuredClone(level.solids);
  const ground = new Heightfield(terrainFromFn(0, -192, 2, 32, 32, () => 3.3));
  const layout = gateLayout(level, ground).sakura!;
  expect(layout.handled.size).toBe(4);
  const geo = gateGeometry(layout.openings);
  const mesh = new T.Mesh(geo, new T.MeshBasicMaterial({side: T.DoubleSide}));
  for (const a of Object.values(geo.attributes)) expect(a.array.every(Number.isFinite)).toBe(true);
  for (const side of [-1, 1]) {
    const reach = (x: number, y: number) => {
      const origin = new T.Vector3(x, y, -169.5 + side * 3);
      const ray = new T.Raycaster(origin, new T.Vector3(0, 0, -side));
      return 3 - ray.intersectObject(mesh)[0].distance;
    };
    for (const x of [26.45, 32.55]) expect(reach(x, 4.16)).toBeGreaterThan(1.55);
    for (const x of [25.45, 33.55]) expect(reach(x, 5.47)).toBeGreaterThan(0.78);
    expect(reach(29.5, 7.57)).toBeGreaterThan(reach(29.5, 8.14) + 0.4);
    expect(reach(29.5, 5.6)).toBeLessThan(0.25); // central iron bar, not a filled arch
  }
  expect(level.solids).toEqual(before);
  geo.dispose();
  mesh.material.dispose();
});

it('routes village, toll and palace once each in one level; only the toll seal stands above the keeper', async () => {
  const level = fixture(),
    before = structuredClone([level.solids, level.barredGates]);
  const gates = gateLayout(level, terrain);
  expect(gates.unclaimed).toEqual([]);
  expect(gates.village).toEqual({ entry, exit });
  expect(gates.court).toEqual([toll, palace]);
  expect(gates.sakura?.handled.size).toBe(13);
  const map = new T.Texture<HTMLImageElement>(),
    release = vi.fn();
  map.addEventListener('dispose', release);
  const load = vi.spyOn(T.TextureLoader.prototype, 'loadAsync').mockResolvedValue(map);
  const bus = new EventBus<GameEvents>(),
    scene = new T.Scene(),
    gl = { shadowMap: {} } as T.WebGLRenderer;
  world.init(level, scene, gl, bus, () => 8);
  await world.ready;
  const one = (name: string) => {
    const objects = scene.getObjectsByProperty('name', name);
    expect(objects).toHaveLength(1);
    return objects[0] as T.Mesh;
  };
  const stone = one('Sakura masonry'),
    bars = one('Court bars'),
    village = one('Village gates');
  expect(load).toHaveBeenCalledOnce();
  expect((stone.material as T.MeshBasicMaterial).map).toBe(map);
  const { anchor, part, clock, fit } = bars.geometry.attributes;
  const seals: number[] = [];
  for (let i = 0; i < anchor.count; i++) {
    expect([32, -34]).toContain(anchor.getX(i));
    if (part.getW(i) !== 7) continue;
    seals.push(anchor.getX(i));
    if (anchor.getX(i) === 32) {
      expect(anchor.getY(i)).toBeCloseTo(5.92);
      expect(part.getY(i)).toBeCloseTo((10.5 - 5.92) * 0.696);
      expect(fit.getX(i)).toBeCloseTo(2.17 * 0.88);
    } else {
      expect(anchor.getY(i)).toBe(68);
      expect(part.getY(i)).toBeCloseTo(5 * 0.46);
      expect(fit.getX(i)).toBeCloseTo(2.17);
    }
  }
  expect(seals).toEqual([32, 32, -34, -34]);
  const timber = village.geometry.attributes,
    villageSeals: number[] = [];
  for (let i = 0; i < timber.hinge.count; i++) if (timber.part.getW(i) === 2) villageSeals.push(timber.hinge.getX(i));
  expect(villageSeals).toEqual([-38.4, -38.4, -22, -22].map(Math.fround));
  const lift = { gateId: toll.id, pos: toll.bar[0].min, liftIn: 1.2 };
  bus.emit('barredGate', lift);
  for (let i = 0; i < anchor.count; i++) expect(clock.getY(i)).toBeCloseTo(anchor.getX(i) === 32 ? 1.2 : 0);
  bus.emit('barredGate', { ...lift, restored: true });
  for (let i = 0; i < anchor.count; i++) expect(clock.getY(i)).toBe(anchor.getX(i) === 32 ? -1 : 0);
  expect([level.solids, level.barredGates]).toEqual(before);
  world.init({ ...level, solids: [], barredGates: undefined }, scene, gl);
  await world.ready;
  expect(load).toHaveBeenCalledOnce();
  expect(release).toHaveBeenCalledOnce();
  for (const name of ['Sakura masonry', 'Court bars', 'Village gates']) expect(scene.getObjectByName(name)).toBeUndefined();
  bus.emit('barredGate', { ...lift, gateId: palace.id });
  expect(clock.getY(clock.count - 1)).toBe(0);
});

it('rejects an orphan default record rather than guessing a palace grille', () => {
  const orphan = { ...toll, id: 903, bar: [box3(12, 3, -146.8, 12.4, 10.5, -143.2)] };
  const gates = gateLayout({ solids: [], barredGates: [orphan] }, terrain);
  expect(gates.unclaimed).toEqual([orphan]);
  expect(gates.court).toEqual([]);
  expect(gates.sakura).toBeUndefined();
  expect(gates.village).toBeUndefined();
});

it('seats both fixed posts in the reveals, keeping the lifted toll clear and the rock wings in the static draw', () => {
  const layout = gateLayout(fixture(), terrain).sakura!;
  const geo = gateGeometry(layout.openings);
  expect(geo.groups).toHaveLength(0);
  expect(geo.index!.count / 3).toBeLessThan(20000);
  for (const a of Object.values(geo.attributes)) expect(a.array.every(Number.isFinite)).toBe(true);
  geo.computeBoundingBox();
  expect(geo.boundingBox!.max.y).toBeCloseTo(20.4);
  expect(geo.boundingBox!.min.x).toBeCloseTo(21.8);
  expect(geo.boundingBox!.max.x).toBeCloseTo(36);
  const mesh = new T.Mesh(geo, new T.MeshBasicMaterial({ side: T.DoubleSide }));
  const hit = (x: number, y: number, z: number) =>
    new T.Raycaster(new T.Vector3(x, y, z), new T.Vector3(0, 0, 1), 0, 2).intersectObject(mesh);
  for (const x of [27, 27.08, 32.42, 32.5]) expect(hit(x, 4, -170.8).length).toBeGreaterThan(0);
  // Exposed sliver of cliff between the right pier and the buttress.
  expect(hit(25.36, 7.58, -172).length).toBeGreaterThan(0);
  expect(hit(25.63, 5.38, -172).length).toBeGreaterThan(0);
  const through = new T.Raycaster(new T.Vector3(35, 7, -145), new T.Vector3(-1, 0, 0), 0, 6);
  expect(through.intersectObject(mesh)).toHaveLength(0);
  geo.dispose();
  mesh.material.dispose();
});
