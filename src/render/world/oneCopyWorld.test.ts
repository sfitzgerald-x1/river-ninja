import * as T from 'three';
import '../fastShapes'; // (as the game has them: they read shapes too)
import { afterAll, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { serveShippedAssets, stubCanvas } from '../../perf/headless';
import { buildJourney } from '../../world';
import { GARDEN_BIG } from '../../world/journey/palace/gardenBig';
import { InkWorldRenderer } from './index';
import { lateRead } from './oneCopy';
import { fakeChip, isGone } from './oneCopy.testkit';

afterAll(() => vi.unstubAllGlobals());

// On a phone the page's copy of a shape is gone once the shape is sent (oneCopy.ts). A late read brings it back at the price of a
// pause, so nobody may do it unawares: build the whole journey, send all of it, then make everything in it move that can.
it('reads no shape of the whole journey again once it is sent, wherever he goes and whatever happens there', async () => {
  stubCanvas();
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const level = buildJourney(1), scene = new T.Scene(), events = new EventBus<GameEvents>(), chip = fakeChip(), world = new InkWorldRenderer();
  let time = 0;
  const renderer = Object.assign(chip.renderer, {
    shadowMap: { enabled: false, type: 0 }, capabilities: { getMaxAnisotropy: () => 1 }, getRenderTarget: () => null, setRenderTarget() {},
    getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, initTexture() {}, render() {},
  });
  const unserve = await serveShippedAssets(decodeURIComponent(new URL('../../../public/', import.meta.url).pathname));
  try {
    world.init(level, scene, renderer, events, () => time);
    await world.ready;
  } finally { unserve(); }
  const mirrors = world.warmExtras().map((m) => m.scene);
  for (const s of [scene, ...mirrors]) chip.sendAll(s);

  const shapes = new Set<T.BufferAttribute | T.InterleavedBuffer>();
  for (const s of [scene, ...mirrors]) s.traverse((o) => {
    if (o instanceof T.Mesh) for (const at of Object.values((o.geometry as T.BufferGeometry).attributes)) shapes.add(at instanceof T.InterleavedBufferAttribute ? at.data : at as T.BufferAttribute);
  });
  expect([...shapes].filter(isGone).length).toBeGreaterThan(500);
  const late = new Set<string>();
  lateRead.told = (bytes) => {
    const from = Error().stack!.split('\n').filter((l) => /src\/render\/(?!world\/oneCopy)/.test(l)).slice(0, 3).map((l) => l.replace(/^.*\/src\/render\//, '').replace(/\)$/, ''));
    late.add(`${bytes} bytes: ${from.join(' < ')}`);
  };

  const camera = new T.PerspectiveCamera(60, 2, 0.1, 4000), hero = {
    id: 1, kind: 'player', pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 9 }, yaw: 0, anim: 'run', height: 1.7, hp: 5, maxHp: 5, grounded: true, presence: 1,
  } as unknown as CharacterView, foe = { ...hero, id: 2, kind: 'ninja', pos: { x: 0, y: 0, z: 0 } } as CharacterView;
  const stand = (x: number, y: number, z: number, yaw = 0, steps = 2) => {
    Object.assign(hero.pos, { x, y, z }); Object.assign(foe.pos, { x: x + 1.2, y, z: z + 1.5 });
    camera.position.set(x - 4.5 * Math.sin(yaw), y + 2.2, z - 4.5 * Math.cos(yaw)); camera.lookAt(x, y + 1.2, z); camera.updateMatrixWorld();
    for (let i = 0; i < steps; i++) world.update(camera, time += 1 / 30, 1 / 30, [hero, foe], []);
  };
  const say = <K extends keyof GameEvents>(kind: K, e: Partial<GameEvents[K]>) => events.emit(kind, e as GameEvents[K]);

  // along every path of the journey, both ways
  for (const { points } of level.paths ?? []) for (let i = 1; i < points.length; i += 2) {
    const a = points[i - 1], b = points[i], yaw = Math.atan2(b.x - a.x, b.z - a.z);
    stand(b.x, b.y, b.z, yaw); stand(b.x, b.y, b.z, yaw + Math.PI, 1);
  }
  // behind a prop of every batch that opens a view of him
  const covers = new Map<T.Mesh, T.Vector3>();
  for (const { mesh, row } of (world as unknown as { sight: { surfaces: { pieces: { mesh: T.Mesh; row: { bounds: T.Box3 } }[] } } }).sight.surfaces.pieces)
    if (!covers.has(mesh)) covers.set(mesh, row.bounds.getCenter(new T.Vector3()));
  for (const { x, y, z } of covers.values()) for (const yaw of [0, Math.PI / 2]) stand(x + 2 * Math.sin(yaw), y - 1.2, z + 2 * Math.cos(yaw), yaw);
  expect(covers.size).toBeGreaterThan(10);
  // every find and pickup taken, every gate alarmed, shut, lifted and swung
  for (const f of level.finds ?? []) { stand(f.pos.x, f.pos.y, f.pos.z); say('findTaken', f); stand(f.pos.x, f.pos.y, f.pos.z); }
  for (const p of level.pickups ?? []) { stand(p.pos.x, p.pos.y, p.pos.z); say('pickup', { id: p.id, pos: p.pos }); stand(p.pos.x, p.pos.y, p.pos.z); }
  for (const { groupId, alarm } of level.spawns.enemies) for (const { min, max } of alarm?.gates ?? []) {
    const gate = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
    for (const d of level.decor) if (d.kind === 'torii' && Math.hypot(d.pos.x - gate.x, d.pos.z - gate.z) < 6) say('gateAlarm', { groupId, gate: d.pos });
    say('gateAlarm', { groupId, gate });
    stand(gate.x, min.y, gate.z, 0, 6);
  }
  for (const { id, bar } of level.barredGates ?? []) {
    const { min } = bar[0], pos = { ...min };
    say('barredGateShut', { gateId: id, pos, state: 'shutting', shutIn: 0.1 }); stand(min.x, min.y, min.z, 0, 5);
    say('barredGateShut', { gateId: id, pos, state: 'shut' }); say('gateHeal', { gateId: id, pos, amount: 1 });
    say('barredGate', { gateId: id, pos, liftIn: 0.1 }); stand(min.x, min.y, min.z, 0, 5);
  }
  for (const { id, courtyard: { min, max } } of level.forts) {
    const x = (min.x + max.x) / 2, z = (min.z + max.z) / 2;
    world.setGateClosing(id, 0.1, time); stand(x, min.y, z, 0, 5);
    world.setGateClosed(id, false); world.setSealOpen(id); stand(x, min.y, z, 0, 5);
    say('ambush', { groupId: id, pos: { x, y: min.y, z }, duration: 0.3 }); stand(x, min.y, z, 0, 4);
  }
  // the temple's garden: every gate, shutter and lamp, and somebody in every plant of it
  for (const state of ['waiting', true, 'closing', false] as const) {
    for (const group of [1, 2, 3, 4] as const) world.setGardenDoorOpen(group, state);
    for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) world.setGardenSeal(season, 1);
    world.setGardenShutterOpen(state === 'waiting' ? true : state); world.setMapleHallOpen(state === true); world.setPagodaLit(state === true);
    stand(GARDEN_BIG.bounds.x0 + 20, 120, GARDEN_BIG.bounds.z0 + 20, 0, 5);
  }
  const { x0, x1, z0, z1 } = GARDEN_BIG.bounds;
  let hides = 0;
  for (let x = x0; x <= x1; x += 4.5) for (let z = z0; z <= z1; z += 4.5) {
    const at = { x, y: 0, z };
    say('hidingSign', { hideId: `${hides++}`, sign: hides % 2 ? 'wood' : 'bamboo', at, exit: { x: x + 3, y: 0, z }, seconds: 0.3, count: 3 });
  }
  const moved = [...shapes].filter((a) => a.usage === T.DynamicDrawUsage).map((a) => [a, a.version] as const);
  stand((x0 + x1) / 2, 120, (z0 + z1) / 2, 0, 40);
  expect(moved.filter(([a, was]) => a.version > was).length, 'the shake reached the garden’s plants').toBeGreaterThan(5);
  // and a death, the end, and the whole valley from above
  say('playerDied', { pos: hero.pos }); say('playerRespawn', { pos: hero.pos }); say('worldReset', { shut: (level.barredGates ?? []).map((g) => g.id), refilled: (level.pickups ?? []).map((p) => p.id) });
  camera.userData.overview = true; stand(0, 200, 300, 0, 3); camera.userData.overview = false;
  world.endRun(true); stand(0, 100, 300, 1, 3);
  expect([...late], 'mark these with setUsage(DynamicDrawUsage) or stillRead').toEqual([]);
}, 240_000);
