import * as T from 'three';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { Level, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { buildJourney } from '../../world/ascent/journey';
import { drawStables, stableGeometry, stablePieces } from './stables';
import { Village } from './village';

let level: Level, pieces: Set<Solid>;
const plain = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const only = (tag: string) => Array.from(pieces).filter((s) => s.tag === tag);
beforeAll(() => {
  level = buildJourney(1);
  pieces = stablePieces(level.solids)!;
}, 120000);
afterEach(() => {
  vi.restoreAllMocks();
});

it('takes only the stables, not another leg’s roofs or the palace stable posts', () => {
  const barn = only('stable-barn')[0];
  const roof = only('village-roof').find((s) => s.group === barn.group)!;
  const other: Solid[] = [
    { ...roof, leg: 3 },
    { ...roof, group: undefined },
    { ...barn, tag: 'stable-post' },
  ];
  expect(stablePieces(other)).toBeUndefined();
  expect(stablePieces([...other, barn, roof])).toEqual(new Set([barn, roof]));
  expect(only('village-roof')).toHaveLength(15);
  expect(only('porch')).toHaveLength(2);
  expect(only('stable-crates')).toHaveLength(2);
  const bamboo = only('stable-bamboo');
  expect(bamboo).toHaveLength(only('stable-lantern-house').length);
  expect(bamboo.length).toBeLessThanOrEqual(1);
  expect(only('stable-hay').filter(s => !s.slideTop)).toHaveLength(3 - bamboo.length);
  const village = new Village({ ...level, solids: [...pieces], decor: [] }, new T.ShaderMaterial(), [], undefined, pieces);
  expect(village.meshes.map((m) => m.name)).toEqual(['village-shadow']);
  expect(village.smoke).toHaveLength(0);
});

it('keeps each step flat, with clear air over the archer and the exact lookout, porch and rail tops', () => {
  const original = JSON.stringify([...pieces]);
  const [g] = stableGeometry(pieces, plain);
  const mesh = new T.Mesh(g, new T.MeshBasicMaterial({ side: T.DoubleSide }));
  const down = (x: number, z: number, from = 140) =>
    new T.Raycaster(new T.Vector3(x, from, z), new T.Vector3(0, -1, 0)).intersectObject(mesh, false)[0]?.point.y;
  for (const {
    tag,
    box: { min: a, max: b },
    slideTop,
  } of pieces) {
    if ((slideTop && tag !== 'village-roof') || tag === 'stable-long' || tag === 'stable-shed' || tag === 'stable-barn') continue;
    const x = (a.x + b.x) / 2,
      z = (a.z + b.z) / 2;
    if (tag === 'village-roof') {
      // The ridge board overhangs the top course at its centre only.
      for (const u of [a.x + 0.09, b.x - 0.09]) expect(down(u, a.z + 0.33), tag).toBeCloseTo(b.y, 4);
    } else if (tag === 'stable-lookout') {
      for (const u of [a.x + 0.025, x, b.x - 0.025])
        for (const v of [a.z + 0.025, z, b.z - 0.025]) expect(down(u, v)).toBeCloseTo(b.y, 4);
      // Journey can leave the board unoccupied without removing its collision.
      const archer = level.spawns.enemies.find((e) => e.id === 2209);
      if (archer) expect(down(archer.pos.x, archer.pos.z)).toBeCloseTo(archer.pos.y, 4);
    } else if (tag === 'stable-hay' || tag === 'stable-cart') expect(down(x + 0.21, z + 0.25)).toBeCloseTo(b.y, 3);
    // Probe the porch from head height, under the low eaves.
    else expect(down(x, z + 0.011, tag === 'porch' ? b.y + 1.8 : 140), tag).toBeCloseTo(b.y, 4);
  }
  expect(down(2, 708)).toBeUndefined();
  expect(JSON.stringify([...pieces])).toBe(original);
});

it('leaves the top bale visible from the yard in both lowered barn bays', () => {
  const { min, max } = only('stable-barn')[0].box;
  const [yard] = stableGeometry(pieces, plain);
  const mesh = new T.Mesh(yard, new T.MeshBasicMaterial({ side: T.DoubleSide }));
  const bay = (max.z - min.z - 0.24) / 2;
  // Each four-high stack is behind the hanging trim, on opposite sides of the centre post.
  for (const z of [min.z + 0.12 + bay * 0.75, max.z - 0.12 - bay * 0.75]) {
    const eye = new T.Vector3(max.x + 1, max.y - 0.5, z);
    const [hit] = new T.Raycaster(eye, new T.Vector3(-1, 0, 0)).intersectObject(mesh, false);
    // The ray must reach the straw patch, not untextured timber at the corner of the atlas.
    const row = (1 - hit.uv!.y) * 2048;
    expect(row).toBeGreaterThanOrEqual(431);
    expect(row).toBeLessThanOrEqual(731);
  }
});

it('matches the yard and trail cover, including round ricks, to the footprint rather than the study poses', () => {
  const sample: Solid = {
    id: -1,
    material: 'wood',
    tag: 'stable-hay',
    shape: 'cylinder',
    slideTop: true,
    leg: 4,
    box: box3(35.25, 73, 670.75, 36.75, 74.6, 672.25),
  };
  for (const s of [...pieces, sample]) {
    if (!['stable-crates', 'stable-cart', 'stable-hay', 'stable-rail', 'stable-fence', 'stable-trough'].includes(s.tag!)) continue;
    const g = stableGeometry(new Set([s]), plain).at(-1)!;
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    for (const axis of ['x', 'z'] as const) {
      expect(min[axis], s.tag).toBeCloseTo(s.box.min[axis], 1);
      expect(max[axis], s.tag).toBeCloseTo(s.box.max[axis], 1);
    }
    expect(max.y).toBeCloseTo(s.box.max.y, 2);
    if (s.shape === 'cylinder') {
      const p = g.attributes.position;
      const { min: a, max: b } = s.box;
      const x = (a.x + b.x) / 2,
        z = (a.z + b.z) / 2;
      for (let i = 0; i < p.count; i++) expect(Math.hypot(p.getX(i) - x, p.getZ(i) - z)).toBeLessThan((b.x - a.x) / 2 + 0.0001);
    }
  }
});

it('closes all four faces of the Sorceress cover with sloping snow in the existing yard draw', () => {
  const samples: Solid[] = [
    { id: -1, leg: 4, tag: 'stable-bamboo', slideTop: true, material: 'bamboo', box: box3(30, 74.6, 729.5, 32.5, 78.2, 731) },
    { id: -2, leg: 4, tag: 'stable-lantern-house', slideTop: true, material: 'stone', box: box3(18, 74.6, 738, 19.5, 77.6, 741) },
  ];
  for (const sample of samples) {
    const s = only(sample.tag!)[0] ?? sample;
    expect(s.slideTop).toBe(true);
    expect(stablePieces([{ ...s, leg: 2 }])).toBeUndefined();
    const all = stableGeometry(stablePieces([s])!, plain);
    expect(all).toHaveLength(1);
    const [g] = all, mesh = new T.Mesh(g, new T.MeshBasicMaterial({ side: T.DoubleSide }));
    const { min: a, max: b } = s.box;
    g.computeBoundingBox();
    for (const axis of ['x', 'y', 'z'] as const) {
      expect(g.boundingBox!.min[axis]).toBeCloseTo(a[axis], 4);
      expect(g.boundingBox!.max[axis]).toBeCloseTo(b[axis], 4);
    }
    for (const attr of Object.values(g.attributes)) expect(attr.array.every(Number.isFinite)).toBe(true);
    const ray = new T.Raycaster();
    for (const dir of [-1, 1]) {
      const edge = dir === 1 ? a : b;
      for (const drop of [.4, .89, 1.2, 1.75, 2.35]) for (let i = 1; i < 20; i++) {
        ray.ray.origin.set(edge.x - dir, b.y - drop, a.z + (b.z - a.z) * i / 20);
        ray.ray.direction.set(dir, 0, 0);
        expect(ray.intersectObject(mesh)[0]?.distance).toBeLessThan(1.12);
        ray.ray.origin.set(a.x + (b.x - a.x) * i / 20, b.y - drop, edge.z - dir);
        ray.ray.direction.set(0, 0, dir);
        expect(ray.intersectObject(mesh)[0]?.distance).toBeLessThan(1.12);
      }
    }
    ray.ray.direction.set(0, -1, 0);
    ray.ray.origin.set(a.x + .09, b.y + 1, (a.z + b.z) / 2);
    expect(ray.intersectObject(mesh)[0]?.distance).toBeGreaterThan(1.05);
    g.dispose(); mesh.material.dispose();
  }
});

it('keeps the trail heaps in a separate draw and rounds off their non-walkable tops', () => {
  const cover = [...pieces].filter((s) => s.slideTop && (s.tag === 'stable-cart' || s.tag === 'stable-hay'));
  expect(cover.map((s) => s.tag)).toEqual(['stable-cart']);
  const [yard, trail] = stableGeometry(pieces, plain);
  expect(trail.index!.count).toBeGreaterThan(0);
  yard.computeBoundingBox();
  for (const s of cover) {
    const { min, max } = s.box;
    expect(yard.boundingBox!.min.z).toBeGreaterThan(max.z);
    const g = stableGeometry(new Set([s]), plain)[1];
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) < max.y - 0.05) continue;
      expect(p.getX(i)).toBeGreaterThan(min.x + 0.1);
      expect(p.getX(i)).toBeLessThan(max.x - 0.1);
      expect(p.getZ(i)).toBeGreaterThan(min.z + 0.1);
      expect(p.getZ(i)).toBeLessThan(max.z - 0.1);
    }
  }
});

it('copies the existing snow triangles instead of creating a raised slab and frees one shared texture', async () => {
  const g = new T.BufferGeometry();
  const points = [23, 74, 709, 24, 74.18, 711, 25, 74, 710];
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  g.setIndex([0, 1, 2]);
  const texture = new T.Texture<HTMLImageElement>(),
    dispose = vi.spyOn(texture, 'dispose');
  vi.spyOn(T.TextureLoader.prototype, 'loadAsync').mockResolvedValue(texture);
  const yard = drawStables(pieces, g),
    mesh = yard.meshes[0];
  expect(mesh.geometry.drawRange.count).toBeLessThan(mesh.geometry.index!.count);
  await yard.ready;
  expect(mesh.geometry.drawRange.count).toBe(Infinity);
  expect(mesh.geometry.attributes.position.array.slice(-9)).toEqual(new Float32Array(points));
  // The road at x=23 still samples the same cart tracks after moving the barn.
  expect(mesh.geometry.attributes.uv.getX(mesh.geometry.attributes.uv.count - 3)).toBeCloseTo((23 + 6) / 54 * 1536 / 2048);
  expect(yard.meshes.every((m) => m.material === mesh.material)).toBe(true);
  mesh.material.dispose();
  expect(dispose).toHaveBeenCalledOnce();
});

it('maps both sides of the torii into the straw wash, not its straight western gutter', () => {
  const floor = new T.BufferGeometry();
  floor.setAttribute('position', new T.Float32BufferAttribute([-2,76,683, 0,76,685, 2,76,683], 3));
  floor.setIndex([0,1,2]);
  const [yard] = stableGeometry(new Set([only('stable-barn')[0]]), floor);
  const uv = yard.attributes.uv;
  const row = [0,1,2].map(i => uv.getX(uv.count - 3 + i) * 2048);
  expect(row[0]).toBeGreaterThan(100);
  expect(row[1] - row[0]).toBeCloseTo(row[2] - row[1]);
  floor.dispose(); yard.dispose();
});

it('does not bind an atlas that arrives after leaving the level', async () => {
  const texture = new T.Texture<HTMLImageElement>();
  const dispose = vi.spyOn(texture, 'dispose');
  vi.spyOn(T.TextureLoader.prototype, 'loadAsync').mockResolvedValue(texture);
  const yard = drawStables(pieces, plain);
  const mesh = yard.meshes[0];
  mesh.material.dispose();
  await yard.ready;
  expect(dispose).toHaveBeenCalledOnce();
  expect(mesh.material.map).toBeNull();
  expect(mesh.geometry.drawRange.count).toBeLessThan(mesh.geometry.index!.count);
});
