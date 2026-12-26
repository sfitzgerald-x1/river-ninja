import * as T from 'three';
import { expect, it } from 'vitest';
import type { CharacterView, Solid } from '../../core/contract';
import { box3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { buildJourney } from '../../world/ascent/journey';
import { courtFloor } from './courtFloor';
import * as gardenArt from './gardenBundle';
import { washMaterial } from './pigment';
import { SnowTracks } from './snowTracks';
import { Waymarks } from './waymarks';

it('keeps the fortress dry below each ceiling, including stairs, landings and the drawn hall', () => {
  const level = buildJourney(1), physics = new PhysicsWorld(level);
  const field = new T.Texture();
  const terrain = washMaterial(field, level.backdrop, true), props = washMaterial(field, level.backdrop);
  const cover: T.Box3[] = [], forms = new Waymarks(true, cover);
  const court = courtFloor(level, terrain, props)!;
  forms.hallEaves = court;
  const temple = level.solids.find(s => s.tag === 'temple-hall')!;
  const gate = level.solids.find(s => s.tag === 'g0-gatehouse-lintel')!;
  forms.solid(temple);
  forms.solid(gate);
  forms.decor(level.decor.find(d => d.tag === 'temple-gate' && d.pos.z > gate.box.max.z)!);
  court.projectSnow!(cover);
  const map = terrain.uniforms.fortressCeiling.value as T.DataTexture;
  for (const material of [terrain, props]) {
    expect(material.defines.FORTRESS_SNOW).toBe(1);
    expect(material.uniforms.fortressCeiling.value).toBe(map);
    expect(material.fragmentShader).toContain('p.y*roof.g < roof.r');
  }
  const bounds = terrain.uniforms.fortressBounds.value as T.Vector4;
  const { data, width, height } = map.image;
  expect(map.magFilter).toBe(T.LinearFilter);
  // Reproduce the shader's filtered pair: weighted underside, covered fraction.
  function sample(x: number, z: number) {
    const u = (x-bounds.x)*bounds.z*width-.5, v = (z-bounds.y)*bounds.w*height-.5;
    let top = 0, amount = 0;
    for (let j = Math.floor(v); j <= v+1; j++) for (let i = Math.floor(u); i <= u+1; i++) {
      if (i < 0 || j < 0 || i >= width || j >= height) continue;
      const k = 2*(i + width*j), weight = (1-Math.abs(i-u))*(1-Math.abs(j-v));
      top += weight*T.DataUtils.fromHalfFloat(data![k]);
      amount += weight*T.DataUtils.fromHalfFloat(data![k+1]);
    }
    return { top: amount ? top/amount : 0, amount };
  }
  function ceiling(x: number, z: number) {
    const u = props.uniforms, c = u.hallCeiling.value as T.Vector3;
    if (['hallEnds', 'hallSides', 'hallPorch', 'hallGilt'].some(key =>
      Math.abs(x-c.x) <= u[key].value.x && Math.abs(z-c.z) <= u[key].value.y)) return c.y;
    return sample(x,z).top;
  }
  const scene = new T.Scene(), seasons = gardenArt.gardenSeasons(level);
  // As the game builds them (index.ts): in the temple's garden snow lies only on winter's share of the ground.
  const tracks = new SnowTracks(level, scene, undefined, undefined, cover, undefined, seasons, seasons && gardenArt);
  const winter = (x: number, z: number) => gardenArt.gardenWeight(seasons, x, z, 3) >= .45;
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
  // The sanmon's roof is decor, not the narrow stone lintel. Both sides of
  // the open gate and the front gate's projecting lip shelter the approach.
  for (const [x,z] of [[28,787],[28,791.5],[26,747],[26,753.5]]) {
    const { top, amount } = sample(x,z);
    expect(amount).toBeCloseTo(1);
    expect(top).toBeGreaterThan(physics.groundHeight(x,z,gate.box.min.y).y+1.8);
    const tiles = cover.filter(b => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z);
    expect(tiles.length).toBeGreaterThan(0);
    expect(top).toBeLessThan(Math.max(...tiles.map(b => b.max.y)));
  }
  for (const z of [784.5,785.7,792.8,794]) expect(sample(28,z).amount).toBe(0);
  for (const z of [786,792.5]) expect(sample(28,z).amount).toBeCloseTo(.5);
  const drawn = level.drawn!.filter(d => d.kind === 'roof');
  expect(drawn.some(d => d.tag === 'palace-hall-roof')).toBe(true);
  const rooms = new Set<string>(), hits: Solid[] = [];
  const wet = new Map<string, number[]>();
  // Don't mistake the drop under a bridge, the riverbed below the solid
  // water gate, or the open forecourt arch for a room with a floor.
  const outside = new Set(['bridge', 'broken-bridge', 'garden-bridge', 'water-gate', 'forecourt-gate-beam']);
  for (const { tag, box: { min, max } } of [...level.solids, ...drawn]) {
    if (min.z < gate.box.min.z || min.z > temple.box.min.z || outside.has(tag ?? '')) continue;
    for (let z = min.z + .125; z < max.z; z += .5) for (let x = min.x + .125; x < max.x; x += .5) {
      const { y } = physics.groundHeight(x, z, min.y - .01);
      if (y + 1.8 > min.y || physics.queryInto(box3(x-.01,y+.01,z-.01,x+.01,min.y-.01,z+.01), hits)) continue;
      const name = tag ?? 'untagged';
      rooms.add(name);
      const top = ceiling(x,z);
      if (((top < y + 1.75 && winter(x, z)) || tracks.snowOnSurface(x, y, z)) && !wet.has(name)) wet.set(name, [x,y,z,top]);
      stamp(x,y,z);
    }
  }
  expect(wet).toEqual(new Map());
  for (const name of ['g0-gatehouse-lintel','lintel','stable-roof','palace-hall-roof','pagoda','temple-hall'])
    expect(rooms.has(name), name).toBe(true);
  // (the stair tower went when the temple's garden came; the rooms behind its gates came with it)
  for (const name of seasons ? ['garden-door-house','garden-door-niche'] : ['stair-tower']) expect(rooms.has(name), name).toBe(true);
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
