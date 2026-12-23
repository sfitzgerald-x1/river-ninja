import * as T from 'three';
import { expect, it } from 'vitest';
import type { CharacterView, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { courtFloor } from './courtFloor';
import { washMaterial } from './pigment';
import { SnowTracks } from './snowTracks';
import { Waymarks } from './waymarks';

it('keeps the fortress dry below each ceiling, including stairs, landings and the drawn hall', () => {
  const level = buildJourney(1), physics = new PhysicsWorld(level);
  const field = new T.Texture();
  const terrain = washMaterial(field, level.backdrop, true), props = washMaterial(field, level.backdrop);
  const cover: T.Box3[] = [], forms = new Waymarks(true, cover);
  forms.hallEaves = courtFloor(level, terrain, props);
  const temple = level.solids.find(s => s.tag === 'temple-hall')!;
  forms.solid(temple);
  const map = terrain.uniforms.fortressCeiling.value as T.DataTexture;
  for (const material of [terrain, props]) {
    expect(material.defines.FORTRESS_SNOW).toBe(1);
    expect(material.uniforms.fortressCeiling.value).toBe(map);
    expect(material.fragmentShader).toContain('p.y < texture2D(fortressCeiling,room).r');
  }
  const bounds = terrain.uniforms.fortressBounds.value as T.Vector4;
  const { data, width, height } = map.image;
  function ceiling(x: number, z: number) {
    const u = props.uniforms, c = u.hallCeiling.value as T.Vector3;
    if (['hallEnds', 'hallSides', 'hallPorch', 'hallGilt'].some(key =>
      Math.abs(x-c.x) <= u[key].value.x && Math.abs(z-c.z) <= u[key].value.y)) return c.y;
    const i = Math.floor((x - bounds.x) * bounds.z * width), j = Math.floor((z - bounds.y) * bounds.w * height);
    return i < 0 || j < 0 || i >= width || j >= height ? 0 : T.DataUtils.fromHalfFloat(data![i + width * j]);
  }
  const scene = new T.Scene(), tracks = new SnowTracks(level, scene, undefined, undefined, cover);
  const foot = { x: 0, z: 0, landing: false, side: 1, yaw: 0 };
  scene.userData.snowContacts = new Map([[1, [foot]]]);
  const actor = { id: 1, hp: 1, kind: 'player', grounded: true, animProgress: .5, yaw: 0 } as CharacterView;
  let time = 0, marks = 0;
  function stamp(x: number, y: number, z: number) {
    foot.x = x; foot.z = z;
    actor.pos = { x, y, z };
    for (const anim of ['walk', 'land', 'dodge'] as const) {
      actor.anim = anim; foot.landing = anim === 'land';
      tracks.update(actor.pos, time += 1/60, 1/60, [actor]);
      marks = Math.max(marks, tracks.mesh.geometry.instanceCount);
    }
  }

  // Discover headroom independently of the shader registration list. A new
  // overhead slab must fail here even if its tag isn't known to the renderer.
  const gate = level.solids.find(s => s.tag === 'g0-gatehouse-lintel')!;
  const drawn = level.drawn!.filter(d => d.kind === 'roof');
  expect(drawn.some(d => d.tag === 'palace-hall-roof')).toBe(true);
  const rooms = new Set<string>(), hits: Solid[] = [];
  const wet = new Map<string, number[]>();
  // Don't mistake the drop under a bridge, the riverbed below the solid
  // water gate, or the open forecourt arch for a room with a floor.
  const outside = new Set(['bridge', 'broken-bridge', 'water-gate', 'forecourt-gate-beam']);
  for (const { tag, box: { min, max } } of [...level.solids, ...drawn]) {
    if (min.z < gate.box.min.z || min.z > temple.box.min.z || outside.has(tag ?? '')) continue;
    for (let z = min.z + .125; z < max.z; z += .5) for (let x = min.x + .125; x < max.x; x += .5) {
      const { y } = physics.groundHeight(x, z, min.y - .01);
      if (y + 1.8 > min.y || physics.queryInto(box3(x-.01,y+.01,z-.01,x+.01,min.y-.01,z+.01), hits)) continue;
      const name = tag ?? 'untagged';
      rooms.add(name);
      const top = ceiling(x,z);
      if ((top < y + 1.75 || tracks.snowOnSurface(x, y, z)) && !wet.has(name)) wet.set(name, [x,y,z,top]);
      stamp(x,y,z);
    }
  }
  expect(wet).toEqual(new Map());
  for (const name of ['g0-gatehouse-lintel','lintel','stable-roof','palace-hall-roof','stair-tower','pagoda','temple-hall'])
    expect(rooms.has(name), name).toBe(true);
  if (level.solids.some(s => s.tag === 'pagoda-stair')) {
    expect(rooms.has('pagoda-floor')).toBe(true);
    expect(rooms.has('temple-gatehouse')).toBe(true);
  }
  for (const z of [temple.box.min.z - 2, temple.box.max.z + 2]) {
    for (let x = -3; x <= 3; x += .5) {
      const y = physics.terrainHeight(x,z);
      expect(ceiling(x,z)).toBeGreaterThan(y+1.8);
      expect(tracks.snowOnSurface(x,y,z)).toBe(false);
      stamp(x,y,z);
    }
  }
  expect(marks).toBe(0);
  // The open wall walk, roof tiles and yard must still collect snow.
  const stable = level.solids.find(s => s.tag === 'stable-roof')!;
  expect(ceiling(-36,803)).toBeLessThan(stable.box.max.y);
  expect(ceiling(-8,820)).toBe(0);
  const yard = physics.terrainHeight(-10,804);
  expect(tracks.snowOnSurface(-10,yard,804)).toBe(true);
  stamp(-10,yard,804);
  expect(tracks.mesh.geometry.instanceCount).toBe(3);
  terrain.dispose(); props.dispose(); field.dispose(); map.dispose();
  tracks.mesh.material.uniforms.brush.value.dispose(); tracks.mesh.geometry.dispose(); tracks.mesh.material.dispose();
}, 120_000);
