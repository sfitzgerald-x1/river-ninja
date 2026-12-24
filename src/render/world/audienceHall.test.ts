import * as T from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { Heightfield } from '../../core/terrain';
import { parsePrebuilt, prebuiltJson } from '../../game/prebuiltLevel';
import { buildJourney } from '../../world/ascent/journey';
import { HALL_FIRST, HALL_FIRST_ON, hallIsFirst } from '../../world/journey/palace/hallIsFirst';
import { NORTH_LIFT, NORTH_LIFT_OF } from '../../world/northLift';
import { RoofMask } from '../vfx/snow';
import { audienceHall } from './audienceHall';
import { ground } from './ground';

afterEach(() => { vi.restoreAllMocks(); });

it.each([[false, false], [false, true], [true, false], [true, true]])('dresses the hall in one draw without changing the level (hall first: %s, north lift: %s)', async (first, lift) => {
  const prevFirst = HALL_FIRST_ON.on, previous = NORTH_LIFT.on;
  let level: ReturnType<typeof buildJourney>;
  try {
    HALL_FIRST_ON.on = first;
    NORTH_LIFT.on = lift;
    level = buildJourney(1);
  } finally {
    HALL_FIRST_ON.on = prevFirst;
    NORTH_LIFT.on = previous;
  }
  expect(hallIsFirst(level)).toBe(first);
  const field = new Heightfield(level.terrain);
  const dy = lift ? NORTH_LIFT.dy : 0;
  expect(NORTH_LIFT_OF.get(level)?.dy ?? 0).toBe(dy);
  const snapshot = () => JSON.stringify([level.solids, level.drawn, level.barredGates, level.spawns]);
  const before = snapshot();
  const atlas = new T.Texture<HTMLImageElement>();
  const dispose = vi.spyOn(atlas, 'dispose');
  const load = vi.spyOn(T.TextureLoader.prototype, 'load').mockImplementation((_url, onLoad) => {
    onLoad?.(atlas);
    return atlas;
  });
  const snow = ground(level.terrain, new T.MeshBasicMaterial(), level.solids);
  const pos = snow.geometry.attributes.position;
  const oldY = Float32Array.from({ length: pos.count }, (_, i) => pos.getY(i));
  expect(audienceHall({ ...level, drawn: [] }, field, snow.geometry)).toBeUndefined();
  expect(load).not.toHaveBeenCalled();
  const { mesh, ready, cover } = audienceHall(level, field, snow.geometry)!;
  await ready;
  expect(snapshot() === before).toBe(true);
  expect(load).toHaveBeenCalledTimes(1);
  expect(mesh.children).toHaveLength(0);
  expect(mesh.castShadow).toBe(false);
  expect(mesh.material).toBeInstanceOf(T.MeshBasicMaterial);
  expect(mesh.material.visible).toBe(true);
  expect(mesh.material.transparent).toBe(false);
  expect(mesh.material.map).toBe(atlas);
  const g = mesh.geometry;
  expect(g.groups).toHaveLength(0);
  expect(g.index!.count).toBeGreaterThan(0);
  expect(g.attributes.uv.array.every(Number.isFinite)).toBe(true);
  const roof = level.drawn!.find(d => d.tag === 'palace-hall-roof')!.box;
  const end = first ? HALL_FIRST.hall[3] : roof.max.z;
  // Through a hoop and bare paper on each wall, the front facet must
  // stand clear of the next layer rather than flicker down the middle.
  for (const side of [-1, 1]) for (const y of [73.05, 73.22]) {
    const origin = new T.Vector3((side < 0 ? roof.min.x : roof.max.x) - side, y + dy, 838.69);
    const hits = new T.Raycaster(origin, new T.Vector3(side, 0, 0)).intersectObject(mesh);
    expect(hits[0].distance).toBeCloseTo(1 - .203 - (y === 73.05 ? .045 : .033), 2);
    expect(hits[1].distance - hits[0].distance).toBeGreaterThan(.01);
  }
  // Only snow under the drawing is recessed; not the physics or the open court.
  let recessed = 0;
  for (let i = 0; i < pos.count; ++i) {
    if (oldY[i] === pos.getY(i)) continue;
    const x = pos.getX(i), z = pos.getZ(i);
    expect(x >= roof.min.x && x <= roof.max.x && z >= roof.min.z && z < end).toBe(true);
    expect(oldY[i] - pos.getY(i)).toBeCloseTo(.05, 4);
    expect(field.height(x, z)).toBeCloseTo(oldY[i], 4);
    ++recessed;
  }
  expect(recessed).toBeGreaterThan(0);
  snow.geometry.dispose(); snow.material.dispose();
  const supports = [...level.solids.map(s => s.box), roof]
    .filter(b => b.max.x >= -42 && b.min.x <= -28 && b.max.z >= 832 && b.min.z <= 871)
    .map(b => new T.Box3(new T.Vector3().copy(b.min), new T.Vector3().copy(b.max)));
  const p = new T.Vector3(), { position, uv } = g.attributes;
  const edge = level.solids.find(s => s.tag === 'hall-edge')!.box;
  let reach = 0, error = 0, boards = 0, ash = 0;
  for (let i = 0; i < position.count; ++i) {
    p.fromBufferAttribute(position, i);
    const ground = field.height(p.x, p.z);
    // The two floor rectangles in the atlas: cedar inside and ash outside.
    const cedar = uv.getX(i) < .5 && uv.getY(i) > .235;
    if (cedar || (uv.getX(i) > .5 && uv.getY(i) > .31 && uv.getY(i) < .59)) {
      const support = cedar && p.x > edge.min.x && p.z >= Math.floor(edge.min.z) ? 68 + dy : ground;
      error = Math.max(error, Math.abs(p.y - support - .012));
      if (cedar) ++boards; else ++ash;
    }
    let gap = Math.abs(p.y - ground);
    for (const b of supports) gap = Math.min(gap, b.distanceToPoint(p));
    reach = Math.max(reach, gap);
  }
  expect(boards).toBeGreaterThan(0);
  if (first) expect(ash).toBe(0);
  else expect(ash).toBeGreaterThan(0);
  expect(error).toBeLessThan(1e-4);
  expect(reach).toBeLessThanOrEqual(.25);

  // One continuous cedar surface through the join, including the first half quad.
  // The drawbridge approach outside must still show the snowy strip.
  const floor = new T.Raycaster(undefined, new T.Vector3(0, -1, 0), 0, .3);
  for (const x of [-30.01, -29.99, -29.5, -29.01]) {
    for (const z of [836.51, 844, cover.max.z - .26]) {
      floor.ray.origin.set(x, 68.1 + dy, z);
      expect(floor.intersectObject(mesh)[0]?.point.y).toBeCloseTo(68.012 + dy, 4);
    }
  }
  floor.ray.origin.set(-29.5, 68.1 + dy, 855);
  expect(floor.intersectObject(mesh)).toHaveLength(0);

  // Shoot down just behind the nose of each stair, not under the next
  // (overlapping) solid. Cover both the cedar flight and the burnt steps.
  const ray = new T.Raycaster(undefined, new T.Vector3(0, -1, 0), 0, .1);
  const stairs = [[-35.15, 835]];
  if (!first) stairs.push([-34, 864.15]);
  for (const [x, z] of stairs) {
    const tread = level.solids.find(s => s.tag === 'walk-stair' && s.box.min.x <= x && s.box.max.x >= x &&
      s.box.min.z <= z && s.box.max.z >= z)!;
    ray.ray.origin.set(x, tread.box.max.y + .05, z);
    expect(ray.intersectObject(mesh)[0].point.y - tread.box.max.y).toBeCloseTo(.012, 4);
  }

  // Use the authored garrison rather than framing the artwork around any
  // one arrangement of the two reds and their heavy.
  const ids = [3020, 3021];
  const actors = level.spawns.enemies.filter(s => ids.includes(s.id));
  expect(actors.map(s => s.id).sort()).toEqual(ids);
  const tri = new T.Triangle(), index = g.index!;
  for (const { id, pos: { x, y, z } } of actors) {
    const lane = new T.Box3(new T.Vector3(x - 1.1, y + .14, z - 1.1), new T.Vector3(x + 1.1, y + 3.1, z + 1.1));
    let hits = 0;
    for (let i = 0; i < index.count; i += 3) {
      tri.setFromAttributeAndIndices(position, index.getX(i), index.getX(i + 1), index.getX(i + 2));
      if (lane.intersectsTriangle(tri)) ++hits;
    }
    expect(hits, `actor ${id}`).toBe(0);
  }

  // The sunset must be the first surface facing the player at the far end.
  const toward = new T.Vector3(0, 0, first ? 1 : -1);
  const wall = new T.Raycaster(new T.Vector3(-35, 73 + dy, 842), toward).intersectObject(mesh)[0];
  expect(wall.point.z).toBeCloseTo(first ? end - .09 : roof.min.z + .09, 3);
  if (first) {
    // Check the whole opening, not just the middle ray. Ignore the 12 mm
    // tread and floor skins at the sills. Gate leaves are a separate mesh.
    for (const door of [HALL_FIRST.wayIn, HALL_FIRST.wayOut]) {
      const clear = new T.Box3(new T.Vector3(door.x[0], door.y[0] + dy + .02, door.z[0]),
        new T.Vector3(door.x[1], door.y[1] + dy, door.z[1] + .25));
      let blocked = 0;
      for (let i = 0; i < index.count; i += 3) {
        tri.setFromAttributeAndIndices(position, index.getX(i), index.getX(i + 1), index.getX(i + 2));
        if (clear.intersectsTriangle(tri)) ++blocked;
      }
      expect(blocked).toBe(0);
    }
    g.computeBoundingBox();
    expect(g.boundingBox!.max.z).toBeLessThan(HALL_FIRST.stairHall[1]);
    for (const x of [-40.95, -35, -29.05]) {
      const ceiling = new T.Raycaster(new T.Vector3(x, 80.35 + dy, end - .02), new T.Vector3(0, 1, 0));
      expect(ceiling.intersectObject(mesh)[0].point.y).toBeLessThan(82 + dy);
    }
  } else {
    // The upper edge of the silk beside the burnt doorway must move with
    // the northern plateau. A buried screen can pass the support check.
    const silkTop = new T.Vector3(-39.08 + 1.05, 71.5 + 7.05 + dy, 865.86);
    let nearest = Infinity;
    for (let i = 0; i < position.count; ++i) nearest = Math.min(nearest, p.fromBufferAttribute(position, i).distanceTo(silkTop));
    expect(nearest).toBeLessThan(.0001);
  }
  const mask = new RoofMask();
  mask.setCover([cover]);
  mask.build(undefined, -35, 70 + dy, 842);
  for (let x = roof.min.x; x <= roof.max.x; x += .5) {
    for (let z = roof.min.z; z <= end; z += .5) expect(mask.covered(x, 80 + dy, z)).toBe(1);
  }
  expect(mask.covered(-35, 70 + dy, end + 1)).toBe(0);
  expect(mask.covered(-35, roof.max.y + 1, 842)).toBe(0);
  mask.dispose();
  // The public build parses a fresh object without the builder's WeakMap.
  // Compare all vertices too: a roof or a stair may still set an extreme
  // even if a painting between them has slipped under the floor.
  const shipped = parsePrebuilt(prebuiltJson(level));
  expect(NORTH_LIFT_OF.has(shipped)).toBe(false);
  const base = ground(shipped.terrain, new T.MeshBasicMaterial(), shipped.solids);
  load.mockImplementationOnce((_url, onLoad) => {
    const copy = new T.Texture<HTMLImageElement>();
    onLoad?.(copy);
    return copy;
  });
  const parsed = audienceHall(shipped, new Heightfield(shipped.terrain), base.geometry)!;
  await parsed.ready;
  const back = parsed.mesh.geometry;
  g.computeBoundingBox(); back.computeBoundingBox();
  expect(back.boundingBox!.min.y).toBe(g.boundingBox!.min.y);
  expect(back.boundingBox!.max.y).toBe(g.boundingBox!.max.y);
  expect(back.attributes.position.count).toBe(position.count);
  expect(position.array.every((v, i) => v === back.attributes.position.array[i])).toBe(true);
  back.dispose(); parsed.mesh.material.dispose();
  base.geometry.dispose(); base.material.dispose();
  g.dispose(); mesh.material.dispose();
  expect(dispose).toHaveBeenCalledTimes(1);
}, 60_000);
