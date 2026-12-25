import { EntranceWind } from './entranceWind';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as T from 'three';
import type { CharacterView, GameEvents, Level, Solid } from '../../core/contract';
import { ThirdPersonCamera } from '../../core/camera';
import { EventBus } from '../../core/events';
import { box3, v3, type Vec3 } from '../../core/math';
import { heartWellPieces } from '../../world/journey/heartWell';
import { PhysicsWorld } from '../../core/physics';
import { Sim } from '../../core/sim';
import { FIXED_DT, type Actor } from '../../core/contract';
import { terrainFromFn } from '../../core/terrain';
import { DISENGAGE_HOLD, InkVfx } from './index';
import { BurstMask } from './cover';
import { BladeCover } from './bladeCover';
import { PALETTE as P } from '../../core/palette';
import { Stamp } from './ink';
import { gardenContact } from './snow';

const pos = v3(3, 2, 1);
const up = v3(0, 1, 0);
const windup = (kind: 'ninja' | 'shogun' = 'ninja') => ({
  id: 2, kind, anim: 'windup', animProgress: 0, pos, hp: 4, height: kind === 'ninja' ? 1.7 : 2.9,
} as CharacterView);
/** The enemies' flames that burn on this frame (lowFire.ts): where each stands. */
const flamesOf = (vfx: InkVfx) => { const { mesh } = (vfx as unknown as { lowFire: { mesh: T.Mesh<T.InstancedBufferGeometry> } }).lowFire, a = mesh.geometry.getAttribute('aFoot'); return Array.from({ length: mesh.visible ? mesh.geometry.instanceCount : 0 }, (_, k) => ({ x: a.getX(k), y: a.getY(k), z: a.getZ(k) })); };
function harness() {
  // Build real Three batches in Node. Only the initial texture-painting surface needs a shim.
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) }, {
    get(target, key) { return Reflect.get(target, key) ?? (() => {}); },
  }) as unknown as CanvasRenderingContext2D;
  vi.stubGlobal('Path2D', class {});
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), scene = new T.Scene(), camera = new T.PerspectiveCamera();
  vfx.attach(bus); vfx.init(scene, camera);
  const ribbons = scene.getObjectByName('Ink ribbons') as T.InstancedMesh;
  const stamps = scene.getObjectByName('Ink stamps') as T.InstancedMesh;
  const drops = scene.getObjectByName('Ink drops') as T.InstancedMesh;
  return { bus, scene, vfx, ribbons, stamps, drops, ctx, camera };
}
afterEach(() => vi.unstubAllGlobals());

describe('seasonal entrance wind on a frozen sim clock', () => {
  it('draws full garden batches in the existing warm pass and reuses every mesh across two takes', () => {
    const { scene, camera, vfx, bus } = harness(), [tips] = vfx.warmVariants();
    const slide = () => scene.getObjectByName('slide entrance wind');
    tips.apply(); expect(slide()).toBeUndefined(); tips.restore();
    const solids = [83.5,87,90.5].map(y => ({ tag:'summer-tower', box:{min:v3(-6,80,-6),max:v3(6,y,6)} } as Solid));
    vfx.setLevel({ backdrop: {} as Level['backdrop'], solids });
    vfx.setGardenSeasons({ texture: new T.DataTexture(), bounds: new T.Vector4() });
    camera.userData.cinematic = true;
    tips.apply();
    const rack = slide()!.parent!, meshes = [...rack.children] as T.Mesh<T.InstancedBufferGeometry, T.Material>[];
    const arcs = meshes.filter(m => m.material instanceof T.MeshBasicMaterial);
    expect(arcs).toHaveLength(3);
    for (const m of arcs) expect([m.material.side, m.material.transparent, m.geometry.index!.count]).toEqual([T.DoubleSide, true, 1440]);
    expect(meshes.filter(m => !arcs.includes(m)).map(m => m.geometry.instanceCount)).toEqual([540,2600,480,480]);
    const released = vi.fn();
    for (const m of meshes) m.material.addEventListener('dispose', released);
    tips.restore(); tips.restore(); expect(slide()).toBeUndefined();
    for (let take = 0; take < 2; take++) {
      bus.emit('bossEntrance', { id:'garden-ronin', keeperId:3080, camPos:pos, lookAt:v3(), duration:3.2 });
      bus.emit('bossEntranceCue', { id:'garden-samurai', cue:'swipe', pos });
      bus.emit('bossEntranceCue', { id:'garden-sorceress', cue:'wave', pos, seconds:1.5 });
      for (let i=0; i<2; i++) bus.emit('bossEntranceCue', { id:'garden-ronin', cue:'swipe', pos });
      vfx.update(.01, [3080,3115].map(id => ({ ...windup(), id, yaw:0, winterEntranceS: take ? 0 : .5 })), 0);
      for (const m of meshes) expect(m.parent).toBe(scene);
      if (take) expect((slide() as T.Mesh).geometry.getAttribute('origin').getW(1)).toBe(10);
      vfx.update(2, [], 0);
      for (const m of meshes) expect(m.parent).toBe(rack);
    }
    expect(released).not.toHaveBeenCalled();
    vfx.dispose(); expect(released).toHaveBeenCalledTimes(7);
  });
  it('takes the lifted tower rims top first, outside every combat batch, and stops on skip', () => {
    const { scene, camera, vfx, bus, stamps, ribbons, drops } = harness();
    camera.userData.cinematic = true;
    const solids = [83.5,87,90.5].map((y,id) => ({ id, tag:'summer-tower', material:'stone', box:{min:v3(-6,80,-6),max:v3(6,y,6)} } as Solid));
    vfx.setLevel({ backdrop: {} as Level['backdrop'], solids });
    const id = 'garden-samurai';
    bus.emit('bossEntranceCue',{id,cue:'swipe',pos});
    vfx.update(.25,[],0);
    const wind = scene.getObjectByName(id+' entrance wind') as T.Mesh<T.InstancedBufferGeometry,T.ShaderMaterial>;
    const origin = wind.geometry.getAttribute('origin');
    expect(wind.geometry.instanceCount).toBe(540);
    for (let i=0; i<3; i++) {
      expect(origin.getY(i*180)).toBeCloseTo(90.54-i*3.5);
      expect(origin.getW(i*180)).toBeCloseTo(.12*i);
    }
    expect(wind.material.uniforms.age.value).toBe(.25);
    expect([stamps.count,ribbons.count,drops.count]).toEqual([0,0,0]);
    bus.emit('bossEntranceCue',{id,cue:'skipped',pos});
    expect(wind.parent).toBeNull();
  });
  it('snow follows both sliders independently and never comes back from a skipped pose', () => {
    const { scene,camera,vfx,bus } = harness(); camera.userData.cinematic = true;
    const actors = [3080,3115].map((id,i) => ({...windup(),id,yaw:Math.PI/2,pos:v3(-50,80,872+i*2),winterEntranceS:.1}));
    const sprays = () => scene.children.filter(c => c.name === 'slide entrance wind');
    vfx.update(.02,actors,0); expect(sprays()).toHaveLength(2);
    for (const [i,m] of sprays().entries()) {
      const g = (m as T.Mesh).geometry;
      expect(g.getAttribute('origin').getZ(0)).toBeCloseTo(actors[i].pos.z-.32);
      expect(g.getAttribute('pigment').getZ(0)).toBeGreaterThan(.8);
    }
    bus.emit('bossEntranceCue',{id:'garden-ronin',cue:'skipped',pos});
    expect(sprays()).toHaveLength(0); vfx.update(.02,actors,0); expect(sprays()).toHaveLength(0);
  });
  it('the second crossing blade cuts higher; both leave the warning batches untouched', () => {
    const { scene,camera,vfx,bus,stamps,ribbons,drops } = harness(); camera.userData.cinematic = true;
    const id = 'garden-ronin';
    const cut = () => {
      const before = scene.children.length;
      bus.emit('bossEntranceCue',{id,cue:'swipe',pos,seconds:.35});
      const blade = scene.children[before] as T.Mesh<T.BufferGeometry>;
      blade.geometry.computeBoundingBox();
      return blade;
    };
    const low = cut(), high = cut();
    vfx.update(.14,[],0);
    expect(high.geometry.boundingBox!.max.y + high.position.y).toBeGreaterThan(low.geometry.boundingBox!.max.y + low.position.y);
    for (const blade of [low,high]) expect(blade.geometry.drawRange.count).toBe(blade.geometry.index!.count);
    expect([stamps.count,ribbons.count,drops.count]).toEqual([0,0,0]);
    bus.emit('bossEntranceCue',{id,cue:'skipped',pos});
    expect([low.parent,high.parent]).toEqual([null,null]);
  });
  it('requires an explicit cinematic flag to start or keep a wave', () => {
    const { scene, camera, vfx, bus } = harness();
    const wave = () => scene.getObjectByName('garden-sorceress entrance wind');
    const cue = () => bus.emit('bossEntranceCue', { id: 'garden-sorceress', cue: 'wave', pos });
    cue(); expect(wave()).toBeUndefined();
    camera.userData.cinematic = true;
    cue(); expect(wave()).toBeDefined();
    camera.userData.cinematic = undefined;
    vfx.update(0, [], 0); expect(wave()).toBeUndefined();
  });
  it('binds the second cut to the other ronin when both are in the timing window', () => {
    const { scene, camera, vfx, bus } = harness();
    camera.userData.cinematic = true;
    const cut = () => {
      const n = scene.children.length;
      bus.emit('bossEntranceCue', { id: 'garden-ronin', cue: 'swipe', pos });
      return scene.children[n];
    };
    const a = { ...windup(), id: 3080, yaw: 1, winterEntranceS: .4 };
    const b = { ...windup(), id: 3115, yaw: -1, winterEntranceS: .4 };
    const low = cut(); vfx.update(.1, [a], 0);
    a.winterEntranceS = .5;
    const high = cut(); vfx.update(.01, [a, b], 0);
    expect([low.rotation.y, high.rotation.y]).toEqual([1, -1]);
    a.pos = v3(pos.x + 1, pos.y, pos.z); b.pos = v3(pos.x - 1, pos.y, pos.z);
    vfx.update(.01, [b, a], 0);
    expect([low.position.x, high.position.x]).toEqual([a.pos.x, b.pos.x]);
  });
  it('ages snow out once even while the last slide pose is held', () => {
    const { scene, camera, vfx, bus } = harness();
    camera.userData.cinematic = true;
    bus.emit('bossEntranceCue', { id: 'garden-ronin', cue: 'slide', pos });
    const actors = [{ ...windup(), yaw: 0, winterEntranceS: .95 }];
    const snow = () => scene.getObjectByName('slide entrance wind');
    vfx.update(1/60, actors, 0); expect(snow()).toBeDefined();
    for (let i = 0; i < 36; i++) vfx.update(1/60, actors, 0);
    expect(snow()).toBeUndefined();
    vfx.update(1/60, actors, 0); expect(snow()).toBeUndefined();
  });
  it('autumn rolls without warnings, expires on frame time or ends at control return', () => {
    const { scene,camera,vfx,bus,stamps,ribbons } = harness();
    const id = 'garden-sorceress', wave = () => scene.getObjectByName(id+' entrance wind');
    for (const early of [false,true]) {
      camera.userData.cinematic = true;
      bus.emit('bossEntranceCue',{id,cue:'wave',pos,seconds:1.4});
      vfx.update(.7,[],0); expect(wave()).toBeDefined();
      expect([stamps.count,ribbons.count,vfx.offscreen.shown]).toEqual([0,0,0]);
      camera.userData.cinematic = !early;
      vfx.update(early ? 0 : .71,[],0); expect(wave()).toBeUndefined();
    }
  });
});

it('garden warp sinks seated, rises standing and skips without combat cues on a stopped sim clock', () => {
  const { bus, vfx, stamps, ribbons, drops, scene, ctx } = harness();
  const warp = { actorId: 2, from: v3(1, 0, -8), to: v3(-1, 0, -9), duration: 0.6, entrance: 'seatedShogun' } as const;
  const eye = vi.spyOn(vfx as unknown as { portalCue(): void }, 'portalCue');
  const frame = (dt: number) => {
    vfx.update(dt, [], 10);
    vfx.drawScreen(ctx, 800, 600, 10, () => ({ visible: true, x: 400, y: 300, depth: 8 }));
    expect(eye).not.toHaveBeenCalled();
    expect((scene.getObjectByName('Ink decals') as T.InstancedMesh).count + ribbons.count + drops.count).toBe(0);
    const m = new T.Matrix4();
    if (stamps.count) stamps.getMatrixAt(0, m);
    return m.elements;
  };
  frame(0);
  bus.emit('teleport', { ...warp, phase: 'vanish' });
  const low = frame(0.2);
  expect(low[12]).toBe(1); expect(low[0]).toBeGreaterThan(low[5]);
  expect(frame(0)[13]).toBe(low[13]);
  expect(frame(0.2)[13]).toBeLessThan(low[13]);
  bus.emit('teleport', { ...warp, phase: 'appear' });
  const rising = frame(0.2), high = frame(0.2);
  expect(high[12]).toBe(-1); expect(high[13]).toBeGreaterThan(rising[13]); expect(high[5]).toBeGreaterThan(high[0]);
  frame(0.21); expect(stamps.count).toBe(0);
  bus.emit('teleport', { ...warp, phase: 'vanish' }); frame(0.1);
  bus.emit('teleportCancelled', { actorId: 2, pos: warp.from, reason: 'skip' });
  frame(0); expect(stamps.count).toBe(0);
});

describe('blade warnings behind solid cover', () => {
  const y = 77.6;
  const well = heartWellPieces([108, 514], Math.PI, y).solids.map((s, id) => ({ ...s, id }));
  function watch(solids: Solid[] = well) {
    const { vfx, bus, camera } = harness();
    const terrain = terrainFromFn(90, 500, 1, 40, 40, () => y);
    const physics = new PhysicsWorld({ terrain, solids, zones: [], rivers: [] } as unknown as Level);
    vfx.setPhysics(physics);
    const player = { ...windup(), id: 1, kind: 'player', pos: v3(111, y, 516), vel: v3(), anim: 'idle' } as CharacterView;
    const actors: CharacterView[] = [player];
    const warn = (kind: NonNullable<CharacterView['telegraph']>, x = 113) => {
      const a: CharacterView = { ...windup(), id: 2155 + actors.length, ninjaClass: 'wanderer', telegraph: kind, pos: v3(x, y, 519.5) };
      actors.push(a);
      bus.emit('enemyTelegraph', { enemyId: a.id, kind, pos: a.pos, duration: .9 });
      return a;
    };
    camera.aspect = 16/9; camera.updateProjectionMatrix(); camera.position.set(106, y + 3.6, 512);
    const frame = () => {
      camera.lookAt(113, y + 1, 519.5); camera.updateMatrixWorld();
      vfx.update(FIXED_DT, actors, 0);
      vfx.offscreen.layout(1920, 1080, camera, player);
      return vfx.offscreen.marks.slice(0, vfx.offscreen.shown);
    };
    return { warn, frame, camera, physics };
  }
  it('the Watch well: full ink on the first rush frame, gone on the first clear frame or cancellation', () => {
    const { warn, frame, camera, physics } = watch(), a = warn('rush');
    const queries = vi.spyOn(physics, 'queryInto');
    expect(frame()).toMatchObject([{ over: true, alpha: 1, color: P.enemyRed }]);
    expect(queries).toHaveBeenCalledTimes(1);
    camera.position.x = 112; expect(frame()).toHaveLength(0);
    camera.position.x = 106; expect(frame()).toHaveLength(1);
    a.telegraph = undefined; a.anim = 'idle'; expect(frame()).toHaveLength(0);
  });
  it('ordinary 3: the trimmed eave no longer covers the rush outside the collision drum', () => {
    const { warn, frame, camera } = watch(), a = warn('rush', 112.657);
    a.pos.z = 519.719; a.height = 1.85;
    camera.position.set(107.641, 80.735, 509.871);
    a.signHidden = true;
    expect(frame()).toHaveLength(0);
    a.signHidden = false;
    camera.position.set(108.210, 80.745, 510.988);
    expect(frame()).toHaveLength(0);
    camera.position.set(109.020, 80.792, 512.777);
    expect(frame()).toHaveLength(0);
  });
  it('decent 9 at 0.70 s: the drum flags the sword but the ronin is in view unless a timber hides him', () => {
    const post: Solid = { id: 3, material: 'wood', box: box3(109.24,y,513.825,110.24,y+4,514.175) };
    const { warn, frame, camera, physics } = watch([...well]);
    const a = warn('rush', 112.626);
    a.pos.z = 519.022; a.height = 1.85; a.signHidden = true;
    camera.position.set(108.552, 80.776, 511.937);
    expect(frame()).toHaveLength(0);
    physics.addSolid(post);
    expect(frame()).toMatchObject([{ over: true, alpha: 1 }]);
  });
  it('uses the well marker’s yaw, tile slopes and cut corners rather than the camera drum', () => {
    const cover = new BladeCover();
    const sight = (yaw: number, x: number, z: number, h: number, rise = 0) => {
      const { mark, solids } = heartWellPieces([0,0], yaw, 0);
      const physics = new PhysicsWorld({ terrain: terrainFromFn(-5,-5,1,12,12,()=>0),
        solids: [{ ...solids[1], id: 1 }], decor: [mark], zones: [], rivers: [] } as unknown as Level);
      const a = { ...windup(), pos: v3(x,h-1,z), height: 2 };
      return cover.covered(physics, v3(x,h+rise,rise ? z+.01 : -3), a, { ...a, pos: v3(x,h-1,z+2) }, false);
    };
    expect(sight(0, 1, 3, 3.25)).toBe(false); // above the low eave
    expect(sight(Math.PI/2, 1, 3, 3.25)).toBe(true); // across the pitch
    expect(sight(0, -1, 3, 2.62)).toBe(true); // through tiles
    expect(sight(0, .93, .94, 2, 2)).toBe(false); // diagonal cut inside the drum
    expect(sight(0, .93, .45, 2, 2)).toBe(true);
  });
  it('a narrow post hides the middle only; a wider one hides him, still with one grid visit', () => {
    const post = (width: number): Solid => ({ id: 9, material: 'wood', box: box3(112-width,y,513.99,112+width,y+5,514.01) });
    for (const width of [.04, .3]) {
      const { warn, frame, camera, physics } = watch([post(width)]);
      camera.position.x = 112;
      warn('slash', 112);
      const calls = vi.spyOn(physics, 'queryInto');
      expect(frame()).toHaveLength(width < .1 ? 0 : 1);
      expect(calls).toHaveBeenCalledTimes(1);
    }
  });
  it('signHidden keeps the ronin’s warning unless a wall stops the blow', () => {
    const wall: Solid = { id: 3, material: 'stone', box: box3(108,y,517,116,y+4,517.5) };
    for (const solids of [[], [wall]]) {
      const { warn, frame, physics } = watch(solids);
      warn('rush').signHidden = true;
      const calls = vi.spyOn(physics, 'queryInto');
      expect(frame()).toHaveLength(solids.length ? 0 : 1);
      expect(calls).toHaveBeenCalledTimes(1);
    }
  });
  it('leaves the open field untouched for every blade warning', () => {
    const { warn, frame } = watch([]);
    for (const k of ['rush','slash','sweep','slam','thrust','leap'] as const) warn(k);
    expect(frame()).toHaveLength(0);
  });
  it('gives two covered attackers separate places and their own light and heavy colours', () => {
    const { warn, frame } = watch();
    warn('slash'); warn('sweep', 113.04);
    const marks = frame();
    expect(marks).toMatchObject([{ over: true, count: 1, color: P.enemyRed }, { over: true, count: 1, color: P.gold }]);
    const [a, b] = marks;
    expect(Math.hypot(a.x-b.x, a.y-b.y)).toBeGreaterThan(30);
  });
  it('does not announce a blow through a wall, or treat soft cover as a wall', () => {
    const wall: Solid = { id: 3, material: 'stone', box: box3(108,y,517,116,y+4,517.5) };
    const blocked = watch([...well, wall]); blocked.warn('rush'); expect(blocked.frame()).toHaveLength(0);
    const soft = watch(well.map(s => ({ ...s, material: 'bamboo' })));
    soft.warn('slash'); expect(soft.frame()).toHaveLength(0);
  });
});

describe('seasonal entrance wind on a frozen sim clock', () => {
  function garden() {
    const h = harness();
    h.vfx.setLevel({ backdrop: {} as Level['backdrop'], solids: [{ tag:'summer-tower', box:{min:v3(-6,80,-6),max:v3(6,85,6)} } as Solid] });
    return h;
  }
  it('without a garden cue even a cinematic pose draws no wind after warm-up', () => {
    const { vfx, scene, camera } = garden(), [tips] = vfx.warmVariants();
    tips.apply(); const rack = scene.getObjectByName('slide entrance wind')!.parent!; tips.restore();
    camera.userData.cinematic = true;
    vfx.update(.1, [{...windup(), winterEntranceS:.2} as CharacterView], 0);
    expect(rack.parent).toBeNull(); expect(rack.children).toHaveLength(7);
    expect(scene.getObjectByName('slide entrance wind')).toBeUndefined();
  });
  it('the journey prepares no wind and keeps none when leaving the garden', () => {
    const { vfx, scene, bus } = harness(), [tips] = vfx.warmVariants();
    const load = (tag: string) => vfx.setLevel({ backdrop: {} as Level['backdrop'], solids: [{ tag, box:{min:v3(),max:v3(1,1,1)} } as Solid] });
    const prepare = vi.spyOn(EntranceWind, 'prepare');
    try {
      load('bridge'); tips.apply(); tips.restore(); expect(prepare).not.toHaveBeenCalled();
      load('summer-tower'); tips.apply(); tips.restore(); expect(prepare).toHaveBeenCalledTimes(1);
      const rack = prepare.mock.results[0].value.group as T.Group;
      load('bridge'); tips.apply(); tips.restore(); expect(prepare).toHaveBeenCalledTimes(1);
      expect(rack.children).toHaveLength(0); expect(vfx).not.toHaveProperty('wind', expect.anything());
      bus.emit('bossEntranceCue',{id:'garden-sorceress',cue:'wave',pos});
      expect(scene.getObjectByName('garden-sorceress entrance wind')).toBeUndefined();
    } finally { prepare.mockRestore(); }
  });
  it('draws full garden batches in the existing warm pass and reuses every mesh across two takes', () => {
    const { scene, camera, vfx, bus } = harness(), [tips] = vfx.warmVariants();
    const slide = () => scene.getObjectByName('slide entrance wind');
    tips.apply(); expect(slide()).toBeUndefined(); tips.restore();
    const solids = [83.5,87,90.5].map(y => ({ tag:'summer-tower', box:{min:v3(-6,80,-6),max:v3(6,y,6)} } as Solid));
    vfx.setLevel({ backdrop: {} as Level['backdrop'], solids });
    camera.userData.cinematic = true;
    tips.apply();
    const rack = slide()!.parent!, meshes = [...rack.children] as T.Mesh<T.InstancedBufferGeometry, T.Material>[];
    const arcs = meshes.filter(m => m.material instanceof T.MeshBasicMaterial);
    expect(arcs).toHaveLength(3);
    for (const m of arcs) expect([m.material.side, m.material.transparent, m.geometry.index!.count]).toEqual([T.DoubleSide, true, 1440]);
    expect(meshes.filter(m => !arcs.includes(m)).map(m => m.geometry.instanceCount)).toEqual([540,2600,480,480]);
    const released = vi.fn();
    for (const m of meshes) m.material.addEventListener('dispose', released);
    tips.restore(); tips.restore(); expect(slide()).toBeUndefined();
    for (let take = 0; take < 2; take++) {
      bus.emit('bossEntrance', { id:'garden-ronin', keeperId:3080, camPos:pos, lookAt:v3(), duration:3.2 });
      bus.emit('bossEntranceCue', { id:'garden-samurai', cue:'swipe', pos });
      bus.emit('bossEntranceCue', { id:'garden-sorceress', cue:'wave', pos, seconds:1.5 });
      for (let i=0; i<2; i++) bus.emit('bossEntranceCue', { id:'garden-ronin', cue:'swipe', pos });
      bus.emit('bossEntranceCue', { id:'garden-ronin', cue:'slide', pos });
      vfx.update(.01, [3080,3115].map(id => ({ ...windup(), id, yaw:0, winterEntranceS: take ? 0 : .5 })), 0);
      for (const m of meshes) expect(m.parent).toBe(scene);
      if (take) expect((slide() as T.Mesh).geometry.getAttribute('origin').getW(1)).toBe(10);
      vfx.update(2, [], 0);
      for (const m of meshes) expect(m.parent).toBe(rack);
    }
    expect(released).not.toHaveBeenCalled();
    vfx.dispose(); expect(released).toHaveBeenCalledTimes(7);
  });
  it('takes the lifted tower rims top first, outside every combat batch, and stops on skip', () => {
    const { scene, camera, vfx, bus, stamps, ribbons, drops } = harness();
    camera.userData.cinematic = true;
    const solids = [83.5,87,90.5].map((y,id) => ({ id, tag:'summer-tower', material:'stone', box:{min:v3(-6,80,-6),max:v3(6,y,6)} } as Solid));
    vfx.setLevel({ backdrop: {} as Level['backdrop'], solids });
    const id = 'garden-samurai';
    bus.emit('bossEntranceCue',{id,cue:'swipe',pos});
    vfx.update(.25,[],0);
    const wind = scene.getObjectByName(id+' entrance wind') as T.Mesh<T.InstancedBufferGeometry,T.ShaderMaterial>;
    const origin = wind.geometry.getAttribute('origin');
    expect(wind.geometry.instanceCount).toBe(540);
    for (let i=0; i<3; i++) {
      expect(origin.getY(i*180)).toBeCloseTo(90.54-i*3.5);
      expect(origin.getW(i*180)).toBeCloseTo(.12*i);
    }
    expect(wind.material.uniforms.age.value).toBe(.25);
    expect([stamps.count,ribbons.count,drops.count]).toEqual([0,0,0]);
    bus.emit('bossEntranceCue',{id,cue:'skipped',pos});
    expect(wind.parent).toBeNull();
  });
  it('snow follows both sliders independently and never comes back from a skipped pose', () => {
    const { scene,camera,vfx,bus } = garden(); camera.userData.cinematic = true;
    bus.emit('bossEntranceCue',{id:'garden-ronin',cue:'slide',pos});
    const actors = [3080,3115].map((id,i) => ({...windup(),id,yaw:Math.PI/2,pos:v3(-50,80,872+i*2),winterEntranceS:.1}));
    const sprays = () => scene.children.filter(c => c.name === 'slide entrance wind');
    vfx.update(.02,actors,0); expect(sprays()).toHaveLength(2);
    for (const [i,m] of sprays().entries()) {
      const g = (m as T.Mesh).geometry;
      expect(g.getAttribute('origin').getZ(0)).toBeCloseTo(actors[i].pos.z-.32);
      expect(g.getAttribute('pigment').getZ(0)).toBeGreaterThan(.8);
    }
    bus.emit('bossEntranceCue',{id:'garden-ronin',cue:'skipped',pos});
    expect(sprays()).toHaveLength(0); vfx.update(.02,actors,0); expect(sprays()).toHaveLength(0);
  });
  it('the second crossing blade cuts higher; both leave the warning batches untouched', () => {
    const { scene,camera,vfx,bus,stamps,ribbons,drops } = garden(); camera.userData.cinematic = true;
    const id = 'garden-ronin';
    const cut = () => {
      const before = scene.children.length;
      bus.emit('bossEntranceCue',{id,cue:'swipe',pos,seconds:.35});
      const blade = scene.children[before] as T.Mesh<T.BufferGeometry>;
      blade.geometry.computeBoundingBox();
      return blade;
    };
    const low = cut(), high = cut();
    vfx.update(.14,[],0);
    expect(high.geometry.boundingBox!.max.y + high.position.y).toBeGreaterThan(low.geometry.boundingBox!.max.y + low.position.y);
    for (const blade of [low,high]) expect(blade.geometry.drawRange.count).toBe(blade.geometry.index!.count);
    expect([stamps.count,ribbons.count,drops.count]).toEqual([0,0,0]);
    bus.emit('bossEntranceCue',{id,cue:'skipped',pos});
    expect([low.parent,high.parent]).toEqual([null,null]);
  });
  it('requires an explicit cinematic flag to start or keep a wave', () => {
    const { scene, camera, vfx, bus } = garden();
    const wave = () => scene.getObjectByName('garden-sorceress entrance wind');
    const cue = () => bus.emit('bossEntranceCue', { id: 'garden-sorceress', cue: 'wave', pos });
    cue(); expect(wave()).toBeUndefined();
    camera.userData.cinematic = true;
    cue(); expect(wave()).toBeDefined();
    camera.userData.cinematic = undefined;
    vfx.update(0, [], 0); expect(wave()).toBeUndefined();
  });
  it('binds the second cut to the other ronin when both are in the timing window', () => {
    const { scene, camera, vfx, bus } = garden();
    camera.userData.cinematic = true;
    const cut = () => {
      const n = scene.children.length;
      bus.emit('bossEntranceCue', { id: 'garden-ronin', cue: 'swipe', pos });
      return scene.children[n];
    };
    const a = { ...windup(), id: 3080, yaw: 1, winterEntranceS: .4 };
    const b = { ...windup(), id: 3115, yaw: -1, winterEntranceS: .4 };
    const low = cut(); vfx.update(.1, [a], 0);
    a.winterEntranceS = .5;
    const high = cut(); vfx.update(.01, [a, b], 0);
    expect([low.rotation.y, high.rotation.y]).toEqual([1, -1]);
    a.pos = v3(pos.x + 1, pos.y, pos.z); b.pos = v3(pos.x - 1, pos.y, pos.z);
    vfx.update(.01, [b, a], 0);
    expect([low.position.x, high.position.x]).toEqual([a.pos.x, b.pos.x]);
  });
  it('ages snow out once even while the last slide pose is held', () => {
    const { scene, camera, vfx, bus } = garden();
    camera.userData.cinematic = true;
    bus.emit('bossEntranceCue', { id: 'garden-ronin', cue: 'slide', pos });
    const actors = [{ ...windup(), yaw: 0, winterEntranceS: .95 }];
    const snow = () => scene.getObjectByName('slide entrance wind');
    vfx.update(1/60, actors, 0); expect(snow()).toBeDefined();
    for (let i = 0; i < 36; i++) vfx.update(1/60, actors, 0);
    expect(snow()).toBeUndefined();
    vfx.update(1/60, actors, 0); expect(snow()).toBeUndefined();
  });
  it('autumn rolls without warnings, expires on frame time or ends at control return', () => {
    const { scene,camera,vfx,bus,stamps,ribbons } = garden();
    const id = 'garden-sorceress', wave = () => scene.getObjectByName(id+' entrance wind');
    for (const early of [false,true]) {
      camera.userData.cinematic = true;
      bus.emit('bossEntranceCue',{id,cue:'wave',pos,seconds:1.4});
      vfx.update(.7,[],0); expect(wave()).toBeDefined();
      expect([stamps.count,ribbons.count,vfx.offscreen.shown]).toEqual([0,0,0]);
      camera.userData.cinematic = !early;
      vfx.update(early ? 0 : .71,[],0); expect(wave()).toBeUndefined();
    }
  });
});

const runner = (anim: CharacterView['anim'], speed: number, grounded = true) => ({
  kind: 'player', id: 1, pos: v3(0, 0, -6.5), anim, vel: v3(0, 0, -speed), height: 1.7, hp: 5, grounded,
} as CharacterView);

describe('garden weather', () => {
  it('moves snow and pollen through a frozen fight, holds on pause, and falls back to sim time', () => {
    const { scene, vfx } = harness();
    vfx.setSnowIntensity(1); vfx.setPollenIntensity(1);
    const times = () => ['Ink snow', 'Ink pollen'].map(name =>
      (scene.getObjectByName(name) as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material.uniforms.time.value);
    for (const visualTime of [10, 10.27, 10.27]) {
      vfx.setWeatherTime(visualTime); vfx.update(0, [], 4);
      expect(times()).toEqual([visualTime, visualTime]);
    }
    vfx.update(0, [], 4); expect(times()).toEqual([4, 4]);
  });
  it('samples texel centres, blends both axes and leaves the rest of the valley alone', () => {
    const data = new Uint8Array(16);
    data[0] = data[5] = data[10] = data[15] = 255;
    const field = { texture: new T.DataTexture(data, 2, 2), bounds: new T.Vector4(20, 40, .5, .5) };
    expect(gardenContact(field, 21.4, 40.6)).toBe(1);
    expect(gardenContact(field, 20.6, 41.4)).toBe(2);
    expect(gardenContact(field, 21.4, 41.4)).toBe(3);
    expect(gardenContact(field, 21, 41)).toBeUndefined();
    expect(gardenContact(field, 19, 41)).toBeUndefined();
  });
  it('borrows the field for both draws, restores the stock shaders and never disposes the map', () => {
    const { scene, vfx } = harness(), texture = new T.DataTexture(new Uint8Array(16), 2, 2);
    const dispose = vi.spyOn(texture, 'dispose');
    const fields = ['Ink snow', 'Ink pollen'].map(name => (scene.getObjectByName(name) as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material);
    const before = fields.map(m => ({ ...m.defines }));
    vfx.setGardenSeasons({ texture, bounds: new T.Vector4(-20, -20, .025, .025) });
    vfx.setSnowIntensity(1); vfx.update(.01, [], .01);
    expect(scene.getObjectByName('Ink pollen')?.visible).toBe(true);
    for (const m of fields) expect(m.uniforms.gardenMap.value).toBe(texture);
    vfx.setGardenSeasons(); vfx.update(.01, [], .02);
    expect(scene.getObjectByName('Ink pollen')?.visible).toBe(false);
    expect(fields.map(m => m.defines)).toEqual(before);
    vfx.dispose(); expect(dispose).not.toHaveBeenCalled();
  });
  it('stirs two leaves or petals per running step, snow only where it lies, never on summer grass', () => {
    const { bus, vfx } = harness(), p = runner('run', 6), data = new Uint8Array(16);
    vfx.setGardenSeasons({ texture: new T.DataTexture(data, 2, 2), bounds: new T.Vector4(-20, -20, .025, .025) });
    vfx.update(.01, [p], .01);
    const pool = vfx as unknown as { head: number; flecks: { tile: Stamp; litter: boolean }[] };
    const step = (channel: number, snow = false) => {
      vfx.setWeatherCover([], () => snow);
      data.fill(0); for (let i = channel; i < 16; i += 4) data[i] = 255;
      const head = pool.head;
      bus.emit('footstep', { id: p.id, pos: p.pos, surface: 'terrain', run: true });
      return pool.flecks.slice(head, pool.head).map(f => f.litter ? 'litter' : f.tile);
    };
    const grass = step(0);
    expect(grass).not.toContain('litter');
    expect(step(1)).toEqual(['litter', 'litter', ...grass]);
    expect(step(2)).toEqual(['litter', 'litter', ...grass]);
    expect(step(3)).toEqual(grass);
    expect(step(3, true)).toEqual([Stamp.Mist, Stamp.Mist, ...grass]);
  });
});

describe('sorcerer warp', () => {
  it('shows the destination before arrival, without a portal, and clears on cancellation or completion', () => {
    const { bus, vfx, stamps } = harness();
    const from = v3(-4, 2, -25), to = v3(4, 2, -25);
    const caster = { ...windup(), ninjaClass: 'sorcerer', pos: from, presence: 0 } as CharacterView;
    const warp = { actorId: caster.id, from, to, duration: .175 };
    const frame = (t: number) => vfx.update(.01, [caster], t);
    const positions = () => Array.from({ length: stamps.count }, (_, i) => {
      const matrix = new T.Matrix4(); stamps.getMatrixAt(i, matrix); return matrix.elements[12];
    });
    frame(1);
    bus.emit('teleport', { ...warp, phase: 'vanish' }); frame(1.09);
    expect(positions().some(x => x < -2)).toBe(true);
    expect(positions().some(x => x > 2)).toBe(true);
    bus.emit('teleportCancelled', { actorId: caster.id, pos: from, reason: 'hit' }); frame(1.1);
    expect(stamps.count).toBe(0);
    bus.emit('teleport', { ...warp, phase: 'vanish' }); frame(1.27);
    bus.emit('teleport', { ...warp, phase: 'appear' }); frame(1.39);
    expect(stamps.count).toBeGreaterThan(0);
    expect(positions().every(x => x > 2)).toBe(true);
    frame(1.46); expect(stamps.count).toBe(0);
  });
});

describe('sorcerer fire cage', () => {
  const key = { ownerId: 8, tellId: 3 };
  const tell: GameEvents['groundTell'] = { ...key, kind: 'fireCage', a: v3(), radius: 5.5, halfWidth: .4, hurtHeight: 2.8, dangerStart: 1.2, duration: 5.7, litEvent: true };
  const rings = (scene: T.Scene) => scene.children.filter(m => m.name === 'Fire cage' && m.visible) as T.Mesh<T.BufferGeometry, T.ShaderMaterial>[];
  it('moves the low rim over terrain without re-seeding, lights only on the event, and freezes there until end', () => {
    const { bus, scene, vfx } = harness();
    vfx.setGroundSampler(x => ({ y: x * .1, normal: v3(0, 1, 0) }));
    bus.emit('groundTell', tell); vfx.update(.01, [], .01);
    const [ring] = rings(scene), u = ring.material.uniforms, p = ring.geometry.getAttribute('position');
    expect(u.height.value).toBeLessThan(.6);
    const start = p.getX(0);
    bus.emit('groundTellMove', { ...key, a: v3(2, 0, 1) }); vfx.update(.1, [], .11);
    expect(p.getX(0) - start).toBeCloseTo(2);
    let min = Infinity, max = 0, err = 0;
    for (let i = 0; i < p.count; i++) {
      const r = Math.hypot(p.getX(i) - 2, p.getZ(i) - 1);
      min = Math.min(min, r); max = Math.max(max, r); err = Math.max(err, Math.abs(p.getY(i) - .1 * p.getX(i)));
    }
    expect(min).toBeGreaterThanOrEqual(5.1); expect(max).toBeLessThanOrEqual(5.9); expect(err).toBeLessThan(.00001);
    vfx.update(2, [], 2.11); expect(u.lit.value).toBe(0);
    bus.emit('groundTellLit', key); bus.emit('groundTellMove', { ...key, a: v3(9, 0, 0) }); vfx.update(.01, [], 2.12);
    expect(u.lit.value).toBe(1); expect(u.height.value).toBe(2.8); expect(p.getX(0)).toBeCloseTo(2);
    bus.emit('groundTellEnd', key); expect(rings(scene)).toHaveLength(0);
  });
  it('isolates owners with equal tell ids and clears on cancel, death and reset', () => {
    const { bus, scene, vfx } = harness();
    bus.emit('groundTell', tell); bus.emit('groundTell', { ...tell, ownerId: 9 }); vfx.update(.01, [], .01);
    expect(rings(scene)).toHaveLength(2);
    bus.emit('groundTellCancel', key); bus.emit('groundTellLit', { ...key, ownerId: 9 }); vfx.update(.01, [], .02);
    expect(rings(scene)).toHaveLength(1); expect(rings(scene)[0].material.uniforms.lit.value).toBe(1);
    bus.emit('hit', { targetId: 9, attackerId: 1, killed: true, damage: 5, kind: 'swipe', heavy: false, pos: v3(), dir: v3(1, 0, 0) });
    expect(rings(scene)).toHaveLength(0);
    bus.emit('groundTell', tell); vfx.update(.01, [], .03); expect(rings(scene)).toHaveLength(1);
    bus.emit('runStart', { at: 0 }); expect(rings(scene)).toHaveLength(0);
  });
});

describe('combat variety', () => {
  it('gives only a casting balcony keeper the crimson and silver glow', () => {
    const { vfx, stamps } = harness();
    const keeper: CharacterView = { ...windup(), ninjaClass: 'sorceress', castPattern: 'lights', stage: 'perch' };
    let t = 0;
    function colors(v: CharacterView) {
      vfx.update(.016, [v], t += .016);
      const c = new T.Color(), result: number[] = [];
      for (let i = 0; i < stamps.count; i++) { stamps.getColorAt(i, c); result.push(c.getHex()); }
      return result.filter(k => k === 0xcf0831 || k === 0xe1f4ff);
    }
    expect(colors(keeper)).toEqual([0xcf0831, 0xe1f4ff]);
    for (const v of [{ ...keeper, stage: 'duel' as const }, { ...keeper, stage: 'descent' as const }, { ...keeper, castPattern: undefined },
      { ...keeper, ninjaClass: 'archer' as const }, { ...keeper, hp: 0 }, { ...keeper, presence: 0 }]) expect(colors(v)).toEqual([]);
  });
  it('falls with the level snow line at the player’s height, and costs nothing below it', () => {
    const { vfx, scene } = harness(), flakes = () => (scene.getObjectByName('Ink snow') as T.Mesh<T.InstancedBufferGeometry>);
    const at = (y: number) => ({ ...runner('idle', 0), pos: v3(0, y, -6) } as CharacterView);
    vfx.update(0.016, [at(20)], 0.1); expect(flakes().visible).toBe(false); // no level
    vfx.setLevel({ backdrop: { snow: { line: 10, full: 30 } } as Level['backdrop'] });
    const motes = () => (scene.getObjectByName('Ink pollen') as T.Mesh<T.InstancedBufferGeometry>);
    expect(motes().visible).toBe(false); // no level, no pollen either
    vfx.update(0.016, [at(5)], 0.2); expect(flakes().visible).toBe(false);
    expect(motes().geometry.instanceCount).toBe(270); // quiet valley pollen below the snow line
    vfx.update(0.016, [at(20)], 0.3); expect(flakes().geometry.instanceCount).toBe(1000);
    vfx.update(0.016, [at(60)], 0.4); expect(flakes().geometry.instanceCount).toBe(2000);
    expect(motes().visible).toBe(false); // no pollen in full snow
    // Death keeps the weather: the dead player's view at the same height, same snow.
    vfx.update(0.016, [{ ...at(20), hp: 0, anim: 'dead' } as CharacterView], 0.45); expect(flakes().geometry.instanceCount).toBe(1000);
    vfx.setSnowIntensity(0.3); vfx.update(0.016, [at(5)], 0.5); expect(flakes().geometry.instanceCount).toBe(600);
    vfx.dispose(); expect(scene.getObjectByName('Ink snow')).toBeUndefined();
  });
  // The forest snow hand-over (World Art's bamboo forest has its own one-pass snow): the stock flakes fade by
  // (1 − forestWeight). World Art's sampler is picked up when its module is in the build; until then it is injected here.
  it('hands the falling snow to the forest: the stock flakes fade by (1 − weight), unchanged outside it; pollen keeps the altitude snow', () => {
    const { vfx, scene } = harness(), flakes = () => (scene.getObjectByName('Ink snow') as T.Mesh<T.InstancedBufferGeometry>);
    const motes = () => (scene.getObjectByName('Ink pollen') as T.Mesh<T.InstancedBufferGeometry>);
    const at = (y: number, z = -6) => ({ ...runner('idle', 0), pos: v3(0, y, z) } as CharacterView);
    vfx.setLevel({ backdrop: { snow: { line: 10, full: 30 } } as Level['backdrop'] });
    vfx.setForestWeight(undefined);
    vfx.update(0.016, [at(60)], 0.1); expect(flakes().geometry.instanceCount).toBe(2000); // no forest: as before
    vfx.update(0.016, [at(20)], 0.15); const pollenAt20 = motes().visible ? motes().geometry.instanceCount : 0;
    // A forest: full inside z < -20, half by z < -10, none elsewhere.
    const seen: { z?: number; camera: boolean }[] = [];
    vfx.setForestWeight((sc, p, camera) => { seen.push({ z: p?.z, camera: !!camera && sc === scene }); return p && p.z < -20 ? 1 : p && p.z < -10 ? 0.5 : 0; });
    vfx.update(0.016, [at(60)], 0.2); expect(flakes().geometry.instanceCount).toBe(2000); // outside the forest: unchanged
    vfx.update(0.016, [at(60, -15)], 0.3); expect(flakes().geometry.instanceCount).toBe(1000); // half handed over
    vfx.update(0.016, [at(60, -25)], 0.4); expect(flakes().visible).toBe(false); // all its own: no stock flake falls twice
    expect(seen.at(-1)).toEqual({ z: -25, camera: true }); // sampled with this scene, this frame's player and camera
    vfx.update(0.016, [at(20, -25)], 0.5); expect(flakes().visible).toBe(false);
    expect(motes().visible ? motes().geometry.instanceCount : 0).toBe(pollenAt20); // pollen follows the altitude snow, not the forest
    vfx.update(0.016, [at(5, -25)], 0.6); expect(seen.at(-1)?.z).not.toBe(5); // below the snow line: no flakes, the forest not asked
    vfx.setForestWeight(() => NaN); vfx.update(0.016, [at(60, -25)], 0.7); expect(flakes().geometry.instanceCount).toBe(2000); // broken: ignored
  });
  // With World Art's module in the build (it lands with the forest), its real per-scene registry drives the default.
  const forestModule = Object.values(import.meta.glob('../ink/forest.ts', { eager: true }))[0] as { forestWeather?: WeakMap<T.Scene, { weight: number; sample: (p: Vec3 | undefined, camera: T.Camera) => number }> } | undefined;
  it.skipIf(!forestModule?.forestWeather)('with World Art\'s forest module: its registered per-scene sampler is the default, and setForestWeight() restores it', () => {
    const forestWeather = forestModule!.forestWeather!;
    const { vfx, scene } = harness(), flakes = () => (scene.getObjectByName('Ink snow') as T.Mesh<T.InstancedBufferGeometry>);
    const at = (y: number, z = -6) => ({ ...runner('idle', 0), pos: v3(0, y, z) } as CharacterView);
    vfx.setLevel({ backdrop: { snow: { line: 10, full: 30 } } as Level['backdrop'] });
    vfx.update(0.016, [at(60)], 0.1); expect(flakes().geometry.instanceCount).toBe(2000); // none registered
    forestWeather.set(scene, { weight: 0, sample: p => p && p.z < -20 ? 1 : p && p.z < -10 ? 0.5 : 0 });
    vfx.update(0.016, [at(60, -15)], 0.2); expect(flakes().geometry.instanceCount).toBe(1000);
    vfx.setForestWeight(() => 0); vfx.update(0.016, [at(60, -25)], 0.3); expect(flakes().geometry.instanceCount).toBe(2000); // overridden
    vfx.setForestWeight(); vfx.update(0.016, [at(60, -25)], 0.4); expect(flakes().visible).toBe(false); // restored
    forestWeather.delete(scene);
  });
  it('a barred gate lifting raises ink dust along its bar (a live lift); a restored one raises none', () => {
    const run = (mode: 'none' | 'live' | 'restored') => {
      const { bus, vfx, drops, stamps } = harness();
      const bar = { min: v3(-3, 0, -10.2), max: v3(3, 3, -9.8) };
      vfx.setLevel({ backdrop: {} as Level['backdrop'], barredGates: [{ id: 3, bar: [bar], court: { min: v3(-6, -0.5, -20), max: v3(6, 3, -10.5) }, groups: [1] }] });
      vfx.update(0.016, [], 0);
      if (mode !== 'none') bus.emit('barredGate', { gateId: 3, pos: v3(0, 1.5, -10), liftIn: 1.2, ...(mode === 'restored' ? { restored: true } : {}) });
      vfx.update(0.016, [], 0.016);
      return drops.count + stamps.count;
    };
    const none = run('none');
    expect(run('live')).toBeGreaterThan(none + 10);
    expect(run('restored')).toBe(none);
  });
  it('warmVariants (the load-time GPU warm-up, perf): the enemy tip trails join the scene for one warm draw and leave; the Shogun\'s trail is made for good and draws nothing without his blade', () => {
    const { vfx, scene } = harness();
    expect(scene.getObjectByName('Enemy tip trails')).toBeUndefined(); // (joins only on the first hostile cut)
    const [tips] = vfx.warmVariants();
    tips.apply();
    expect(scene.getObjectByName('Enemy tip trails')).toBeDefined(); // in the scene for the warm draw
    expect(scene.getObjectByName('Shogun tip trail')).toBeDefined();
    tips.restore();
    expect(scene.getObjectByName('Enemy tip trails')).toBeUndefined(); // gone again: scene children as before
    const shogun = scene.getObjectByName('Shogun tip trail') as T.Mesh;
    expect(shogun).toBeDefined(); // kept (a disposed one would release its program)
    tips.restore(); // (restore twice: harmless)
    vfx.update(0.016, [], 0.1);
    expect(shogun.visible).toBe(false); // no master blade: it draws nothing, as before
  });
  const empress = (anim: CharacterView['anim'], animProgress: number) => ({
    id: 2, kind: 'shogun', boss: 'dragonEmpress', anim, animProgress, telegraph: 'fire', pos: v3(0, 2.5, -10), yaw: Math.PI, hp: 9, height: 2.1,
  } as CharacterView);
  it('her fan\'s release cue, from her REAL view at release (no castPattern, her telegraph already cleared): a steady target marker at his spot through the bolts\' whole flight, gone once the last lands; her line\'s cue still counts down; her bolts drawn every frame', () => {
    const emberC = new T.Color('#ff8121'), c = new T.Color(), m = new T.Matrix4(), sc = new T.Vector3(), at = new T.Vector3();
    /** The largest ember glint within 0.1 m of `p` this frame (0: none). */
    const glintAt = (stamps: T.InstancedMesh, p: T.Vector3) => {
      let best = 0;
      for (let i = 0; i < stamps.count; i++) {
        c.fromBufferAttribute(stamps.instanceColor!, i);
        if (Math.abs(c.r - emberC.r) + Math.abs(c.g - emberC.g) + Math.abs(c.b - emberC.b) > 0.02) continue;
        stamps.getMatrixAt(i, m); at.setFromMatrixPosition(m);
        if (at.distanceTo(p) > 0.1) continue;
        sc.setFromMatrixColumn(m, 0); best = Math.max(best, sc.length());
      }
      return best;
    };
    // Her view as her mechanics publish it on the release tick: casting, no telegraph, no castPattern.
    const real = () => ({ ...empress('cast', 0.5), telegraph: undefined, castPattern: undefined } as CharacterView);
    const P = v3(0, 0, -4), mark = new T.Vector3(0, 0.35, -4);
    const live = harness(), none = harness(), her = real();
    live.vfx.update(0, [her], 0); none.vfx.update(0, [her], 0);
    const shots = [-0.4, 0, 0.4].map((dx, i) => ({ id: 70 + i, pos: v3(dx, 1.5, -9.5), vel: v3(dx * 0.2, -0.3, 9), owner: 'enemy' as const, spin: 0, stuck: false, kind: 'fireBolt' as const }));
    for (const shot of shots) live.bus.emit('throw', { ownerId: 2, projectileId: shot.id, pos: shot.pos, vel: shot.vel, kind: 'fireBolt' });
    live.bus.emit('enemyTelegraph', { enemyId: 2, pos: P, kind: 'fire', duration: 0.633 });
    const sizes: number[] = [];
    for (let k = 1; k <= 60; k++) {
      const flying = k <= 44 ? shots : []; // landed at 0.73 s (past the stand-still 0.633 s)
      for (const shot of shots) shot.pos = v3(shot.pos.x, 1.5 - 0.3 * k / 60, -9.5 + 9 * k / 60);
      live.vfx.update(1 / 60, [her], k / 60, flying); none.vfx.update(1 / 60, [her], k / 60, []);
      const g = glintAt(live.stamps, mark);
      if (k <= 44) {
        sizes.push(g);
        expect(g, `marker at frame ${k}`).toBeGreaterThan(0); // there all through the flight, past 0.633 s
        expect(live.stamps.count + live.drops.count, `bolts at frame ${k}`).toBeGreaterThan(none.stamps.count + none.drops.count + 3);
      } else if (k >= 47) expect(g, `frame ${k}`).toBe(0); // the last bolt landed: gone
    }
    const lo = Math.min(...sizes), hi = Math.max(...sizes);
    expect((hi - lo) / lo).toBeLessThan(0.15); // steady: it never grows toward the stand-still time
    // Her line's cue (an honest time, its lighting; no bolts thrown): her tell, counting down as before.
    const line = harness(), herLine = { ...empress('cast', 0.5), castPattern: 'line' } as CharacterView;
    line.vfx.update(0, [herLine], 0);
    line.bus.emit('enemyTelegraph', { enemyId: 2, pos: v3(0, 0, -4), kind: 'fire', duration: 0.633 });
    const anyGlint = () => { let b = 0; for (let i = 0; i < line.stamps.count; i++) { c.fromBufferAttribute(line.stamps.instanceColor!, i);
      if (Math.abs(c.r - emberC.r) + Math.abs(c.g - emberC.g) + Math.abs(c.b - emberC.b) > 0.02) continue; line.stamps.getMatrixAt(i, m); b = Math.max(b, sc.setFromMatrixColumn(m, 0).length()); } return b; };
    line.vfx.update(0.05, [herLine], 0.05); const early = anyGlint();
    for (let k = 1; k <= 10; k++) line.vfx.update(0.05, [herLine], 0.05 + k * 0.05);
    expect(anyGlint()).toBeGreaterThan(early * 1.5);
  });
  it('her fan marker stays bound to its volley through her phase-two recast: a charge cue (her view still saying fan) never moves or clears it; a second volley gets its own', () => {
    const emberC = new T.Color('#ff8121'), c = new T.Color(), m = new T.Matrix4(), at = new T.Vector3();
    const glintAt = (stamps: T.InstancedMesh, p: T.Vector3) => {
      for (let i = 0; i < stamps.count; i++) {
        c.fromBufferAttribute(stamps.instanceColor!, i);
        if (Math.abs(c.r - emberC.r) + Math.abs(c.g - emberC.g) + Math.abs(c.b - emberC.b) > 0.02) continue;
        stamps.getMatrixAt(i, m); at.setFromMatrixPosition(m);
        if (at.distanceTo(p) <= 0.1) return true;
      }
      return false;
    };
    const { bus, vfx, stamps } = harness();
    const her = { ...empress('cast', 0.5), telegraph: undefined } as CharacterView;
    vfx.update(0, [her], 0);
    const volley = (first: number, z: number) => Array.from({ length: 5 }, (_, i) => ({ id: first + i, pos: v3(i - 2, 1.5, -9.5), vel: v3(0, 0, 9), owner: 'enemy' as const, spin: 0, stuck: false, kind: 'fireBolt' as const, z }));
    const one = volley(80, -4), two = volley(90, -6);
    for (const b of one) bus.emit('throw', { ownerId: 2, projectileId: b.id, pos: b.pos, vel: b.vel, kind: 'fireBolt' });
    bus.emit('enemyTelegraph', { enemyId: 2, pos: v3(0, 0, -4), kind: 'fire', duration: 0.63 });
    const markOne = new T.Vector3(0, 0.35, -4), markTwo = new T.Vector3(0, 0.35, -6), atHer = new T.Vector3(0, 0.35, -10);
    for (let k = 1; k <= 50; k++) {
      if (k === 12) {
        // Her phase-two recast: its charge cue at her, her previous view still saying 'fan' (no bolts thrown this tick).
        her.castPattern = 'fan'; her.castPhase = 'release'; her.telegraph = 'fire';
        vfx.update(0, [her], k / 60 - 1e-4);
        bus.emit('enemyTelegraph', { enemyId: 2, pos: v3(0, 0, -10), kind: 'fire', duration: 0.9 });
      }
      if (k === 30) { // its release: the second volley, its own cue at its own spot
        for (const b of two) bus.emit('throw', { ownerId: 2, projectileId: b.id, pos: b.pos, vel: b.vel, kind: 'fireBolt' });
        bus.emit('enemyTelegraph', { enemyId: 2, pos: v3(0, 0, -6), kind: 'fire', duration: 0.5 });
      }
      const flying = [...(k <= 40 ? one : []), ...(k >= 30 && k <= 48 ? two : [])];
      vfx.update(1 / 60, [her], k / 60, flying);
      if (k <= 40) expect(glintAt(stamps, markOne), `volley one's marker at frame ${k}`).toBe(true); // pinned at its spot
      expect(glintAt(stamps, atHer), `no marker at her, frame ${k}`).toBe(false); // never moved to her
      if (k >= 31 && k <= 48) expect(glintAt(stamps, markTwo), `volley two's marker at frame ${k}`).toBe(true);
      if (k >= 43) expect(glintAt(stamps, markOne), `frame ${k}`).toBe(false); // its own bolts landed: gone
    }
  });
  it('draws the dragon for the Empress’s bolts, the gold comet for the Shogun’s and the ink-and-red one for the player’s; unknown bolts keep the comet', () => {
    const player = runner('idle', 0), shogun = { ...windup('shogun'), id: 3, boss: 'shogun', anim: 'idle' } as CharacterView;
    const actors = [player, { ...empress('idle', 0), telegraph: undefined }, shogun];
    const count = (ownerId: number | null, id: number) => {
      const { bus, vfx, stamps } = harness(); vfx.update(0, actors, 0);
      const shot = { id, pos: v3(0, 1.5, -9), vel: v3(6, 0, 0), owner: ownerId === 1 ? 'player' as const : 'enemy' as const, spin: 0, stuck: false, kind: 'fireBolt' as const };
      if (ownerId !== null) bus.emit('throw', { ownerId, projectileId: id, pos: shot.pos, vel: shot.vel, kind: 'fireBolt' });
      vfx.update(0.016, actors, 0.016 * id, [shot]);
      return stamps.count;
    };
    const dragon = count(2, 11), shogunBolt = count(3, 12), playerBolt = count(1, 13), unknown = count(null, 14);
    expect(shogunBolt).toBe(13); // his black comet: six ink-and-gold segments and a pale gold head
    expect(playerBolt).toBe(16 + 15); // his own ink-and-red comet (7 segments, a red spill, an ember head) plus the 15-fleck launch spray
    expect(dragon).not.toBe(unknown);
    // A readable head on a small budget: well under the first pass's 109 stamps per bolt.
    expect(dragon).toBeGreaterThan(unknown); expect(dragon).toBeLessThanOrEqual(40);
  });
  it('follows her live rise and charge, ignores release telegraphs, and regrows a chained cast with no new event', () => {
    const { bus, vfx, stamps } = harness();
    bus.emit('bossEngaged', { enemyId: 2, boss: 'dragonEmpress', name: 'The Dragon Empress', fortId: 2 });
    const m = new T.Matrix4(), top = () => {
      let y = -Infinity;
      for (let i = 0; i < stamps.count; i++) { stamps.getMatrixAt(i, m); y = Math.max(y, m.elements[13]); }
      return y;
    };
    const view = (anim: CharacterView['anim'], animProgress: number, charge: number, fire = true) =>
      ({ ...empress(anim, animProgress), charge, telegraph: fire ? 'fire' : undefined } as CharacterView);
    let time = 0;
    const frame = (v: CharacterView) => { time += 0.05; vfx.update(0.05, [v], time); return top(); };
    bus.emit('enemyTelegraph', { enemyId: 2, pos: v3(0, 0, -10), kind: 'fire', duration: 1.6 });
    const risen = frame(view('levitate', 1, 0));
    let full = 0;
    for (let c = 0.1; c <= 1; c += 0.1) full = frame(view('levitate', 0, c));
    expect(full - risen).toBeGreaterThan(0.6);
    // The ring release emits its own 'fire' telegraph (the ring's 1.6 s close), then the cast pose.
    bus.emit('enemyTelegraph', { enemyId: 2, pos: v3(0, 0, -10), kind: 'fire', duration: 1.6 });
    frame(view('cast', 0.5, 0, false)); expect(stamps.count).toBe(0);
    // Phase 2 chains a 0.4 s charge with no rise and no new event: it must reach full size by release.
    const first = frame(view('levitate', 0.1, 0.1));
    let chained = 0;
    for (let c = 0.25; c <= 1.001; c += 0.25) chained = frame(view('levitate', c, c));
    expect(first).toBeLessThan(full - 0.4);
    expect(chained).toBeCloseTo(full, 0);
  });
  // (It asked for her painted charge mark, 70 strokes and more on the water. The user wants no paint on the ground; her charge shows in her hand.)
  it('her charge paints nothing under her, not on a river either: it shows in her hand', () => {
    const { bus, vfx, scene } = harness();
    vfx.setGroundSampler(() => ({ y: 0, normal: up }));
    vfx.setLevel({ backdrop: {} as Level['backdrop'], rivers: [{ points: [{ x: -20, y: -10 }, { x: 20, y: -10 }], widths: [8, 8], surfaceY: [0.15, 0.15], flow: 1 }] });
    bus.emit('bossEngaged', { enemyId: 2, boss: 'dragonEmpress', name: 'The Dragon Empress', fortId: 2 });
    vfx.update(0.05, [{ ...empress('levitate', 0), charge: 1 } as CharacterView], 1);
    expect((scene.getObjectByName('Ink decals') as T.InstancedMesh).count).toBe(0); expect((scene.getObjectByName('Ink stamps') as T.InstancedMesh).count).toBeGreaterThan(20);
  });
  it('latches the arch side for the whole cast, so turning never flips a grown dragon across her', () => {
    const { bus, vfx, stamps } = harness();
    bus.emit('bossEngaged', { enemyId: 2, boss: 'dragonEmpress', name: 'The Dragon Empress', fortId: 2 });
    const m = new T.Matrix4(), head = () => {
      // The highest stamp belongs to the arched head end.
      let y = -Infinity, x = 0;
      for (let i = 0; i < stamps.count; i++) { stamps.getMatrixAt(i, m); if (m.elements[13] > y) { y = m.elements[13]; x = m.elements[12]; } }
      return x;
    };
    const view = (yaw: number) => ({ ...empress('levitate', 0), charge: 1, yaw } as CharacterView);
    vfx.update(0.05, [view(Math.PI)], 1); const before = head();
    // Her palm swings to the other side of her on screen.
    vfx.update(0.05, [view(Math.PI + 0.2)], 1.05); vfx.update(0.05, [view(0)], 1.1);
    expect(Math.abs(head() - before)).toBeLessThan(1);
    // A new cast may choose the other side.
    vfx.update(0.05, [{ ...view(0), telegraph: undefined }], 1.15); vfx.update(0.05, [view(0)], 1.2);
    expect(Math.sign(head())).not.toBe(Math.sign(before));
  });
  it('grows the casting dragon continuously through the rise → charge switch, then resets for the next cast', () => {
    const { bus, vfx, stamps } = harness();
    bus.emit('bossEngaged', { enemyId: 2, boss: 'dragonEmpress', name: 'The Dragon Empress', fortId: 2 });
    bus.emit('enemyTelegraph', { enemyId: 2, pos: v3(0, 0, -10), kind: 'fire', duration: 1.6 });
    const m = new T.Matrix4(), top = () => {
      let y = -Infinity;
      for (let i = 0; i < stamps.count; i++) { stamps.getMatrixAt(i, m); y = Math.max(y, m.elements[13]); }
      return y;
    };
    const heights: number[] = [];
    // Rise: the live wind-up runs to ~1 in 0.4 s; charge restarts it at 0 for 1.2 s.
    for (let time = 0.05; time < 1.6; time += 0.05) {
      const rising = time < 0.4;
      vfx.update(0.05, [empress(rising ? 'windup' : 'windup', rising ? time / 0.4 : (time - 0.4) / 1.2)], time);
      heights.push(top());
    }
    for (let i = 1; i < heights.length; i++) expect(heights[i]).toBeGreaterThan(heights[i - 1] - 0.25);
    expect(heights.at(-1)! - heights[0]).toBeGreaterThan(0.8);
    // After release the next cast without a fresh event starts small again.
    vfx.update(0.05, [{ ...empress('idle', 0), telegraph: undefined }], 1.65);
    vfx.update(0.05, [empress('windup', 0.05)], 1.7);
    expect(top()).toBeLessThan(heights[0] + 0.3);
  });
  const point = v3(0, 1, -6), dir = v3(1, 0, 0);
  const hit = { attackerId: 1, targetId: 2, heavy: true, kind: 'heavy', damage: 22, killed: false, pos: point, dir } as const;
  it('paints a forward thrust, trailing retreat, thin 220° fan and opposing vertical strokes', () => {
    const { bus, vfx, ribbons, stamps } = harness();
    const params = ribbons.geometry.getAttribute('params'), m = new T.Matrix4();
    for (const style of ['thrust', 'back', 'wide', undefined, 'launcher', 'heavy'] as const) {
      bus.emit('playerRespawn', { pos: point });
      bus.emit('swipe', { ownerId: 1, pos: point, dir, planeNormal: up, style, comboIndex: 1, air: false,
        arc: style === 'wide' ? 220 * Math.PI / 180 : 1.6, radius: 2.7 });
      vfx.update(0.1, [], 0.1);
      if (style === 'thrust' || style === 'back') {
        stamps.getMatrixAt(0, m);
        expect(Math.sign(m.elements[12])).toBe(style === 'back' ? -1 : 1);
        expect(ribbons.count > 0).toBe(style === 'back');
      } else if (style === 'wide') {
        expect(Math.abs(params.getZ(0))).toBeCloseTo(220 * Math.PI / 180);
        expect(Math.abs(params.getW(0))).toBeLessThan(0.4);
      } else if (style) {
        ribbons.getMatrixAt(0, m);
        expect(Math.sign(m.elements[5] * params.getZ(0))).toBe(style === 'launcher' ? 1 : -1);
        if (style === 'heavy') expect(params.getW(0)).toBeLessThan(-0.7);
      } else expect(params.getW(0)).toBeCloseTo(-0.4);
    }
  });
  describe('ink hit mark', () => {
    // The mark's strokes sit exactly in line with an impact (the camera looks down −z from the
    // origin), unlike the spray flying off it.
    const marks = (stamps: T.InstancedMesh, ...hits: { x: number; y: number }[]) => {
      const params = stamps.geometry.getAttribute('params'), m = new T.Matrix4(), axis = new T.Vector3(), out: { len: number; dir: T.Vector3; at: T.Vector3 }[] = [];
      for (let i = 0; i < stamps.count; i++) {
        if (params.getY(i) !== Stamp.Brush) continue;
        stamps.getMatrixAt(i, m); axis.setFromMatrixColumn(m, 0);
        const at = new T.Vector3().setFromMatrixPosition(m);
        if (!hits.some(h => Math.abs(h.x - at.x) < 1e-4 && Math.abs(h.y - at.y) < 1e-4)) continue;
        out.push({ len: axis.length(), dir: axis.clone().normalize(), at });
      }
      return out;
    };
    const ordinary = { ...hit, kind: 'swipe', heavy: false, killed: false, dir: v3(1, 0, 0) } as const;
    it('cuts across the line of the blow and dries out on simulation time', () => {
      const { vfx, bus, stamps } = harness(); const a = windup(); a.pos = point;
      vfx.update(0, [a], 0); bus.emit('hit', ordinary); vfx.update(0.1, [a], 0.1);
      const [stroke] = marks(stamps, ordinary.pos);
      expect(stroke.len).toBeGreaterThan(0.8); expect(Math.abs(stroke.dir.y)).toBeGreaterThan(0.8);
      // Hit-stop: real time passes, the simulation clock does not. The mark holds.
      vfx.update(0.2, [a], 0.1); expect(marks(stamps, ordinary.pos)[0].len).toBeCloseTo(stroke.len, 5);
      vfx.update(0.3, [a], 0.4); expect(marks(stamps, ordinary.pos)).toHaveLength(0);
    });
    it('spans at most a third of the shorter screen side on a close-up hit', () => {
      const { vfx, bus, stamps, camera } = harness(); const a = windup(); a.pos = v3(0, 0, -1.6);
      vfx.update(0, [a], 0); bus.emit('hit', { ...ordinary, pos: v3(0, 1, -1.6), killed: true }); vfx.update(0.2, [a], 0.2);
      const zoom = Math.max(camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]);
      const all = marks(stamps, v3(0, 1, -1.6)); expect(all.length).toBeGreaterThan(0);
      for (const { len, at } of all) expect(len * zoom / (2 * -at.z)).toBeLessThanOrEqual(1 / 3 + 1e-6);
    });
    it('coalesces a flurry into one mark per spot', () => {
      const { vfx, bus, stamps } = harness(); const a = windup(); a.pos = point;
      vfx.update(0, [a], 0);
      for (let i = 0; i < 5; i++) {
        bus.emit('hit', { ...ordinary, targetId: 10 + i, pos: v3(0.2 * i, 1, -6) });
        vfx.update(0.02, [a], 0.02 * (i + 1));
      }
      // One ink stroke and its red core.
      expect(marks(stamps, ...[0, 1, 2, 3, 4].map(i => v3(0.2 * i, 1, -6)))).toHaveLength(2);
    });
    it('leaves heavy, launcher, heavy-flagged and heavy-attacker hits to their own marks', () => {
      for (const e of [{ kind: 'heavy' }, { kind: 'launcher' }, { kind: 'enemySlash', heavy: true }, { kind: 'enemySlash', attackerId: 2 }] as const) {
        const { vfx, bus, stamps } = harness(); const a = windup(); a.pos = point; a.ninjaClass = 'heavy';
        vfx.update(0, [a], 0); bus.emit('hit', { ...ordinary, targetId: 1, ...e }); vfx.update(0.1, [a], 0.1);
        // Their own marks may also draw brushes at the impact: check the ink-mark strokes themselves.
        const live = (vfx as unknown as { strokes: { type: string; life: number }[] }).strokes.filter(s => s.life && s.type === 'inkHit');
        expect(live).toHaveLength(0); expect(stamps.count).toBeGreaterThan(0);
      }
    });
    it('projects with the camera turned just before the update, not last frame’s view', () => {
      const shot = (refresh: boolean) => {
        const { vfx, bus, stamps, camera } = harness(); const a = windup(); a.pos = v3(0, 0, -6);
        vfx.update(0, [a], 0);
        // As stage.applyCamera does: a new quaternion, no matrix refresh.
        camera.quaternion.setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI / 4);
        if (refresh) camera.updateMatrixWorld();
        bus.emit('hit', { ...ordinary, pos: v3(-3, 1, -5), dir: v3(1, 0.4, -0.6) }); vfx.update(0.05, [a], 0.05);
        const m = new T.Matrix4(), params = stamps.geometry.getAttribute('params');
        return Array.from({ length: stamps.count }, (_, i) => { stamps.getMatrixAt(i, m); return params.getY(i) === Stamp.Brush ? m.elements.slice(0, 3) : []; }).flat();
      };
      const fresh = shot(true), stale = shot(false);
      expect(stale.length).toBe(fresh.length);
      stale.forEach((v, i) => expect(v).toBeCloseTo(fresh[i], 6));
    });
    it('projects a blow aimed into the screen off-centre at its impact point', () => {
      const { vfx, bus, stamps } = harness(); const a = windup(); a.pos = v3(0, 0.5, -6);
      vfx.update(0, [a], 0);
      // Straight away from the camera, high in the view: no camera-axis component, but on screen it
      // runs down towards the centre, so the brush cuts across horizontally.
      bus.emit('hit', { ...ordinary, pos: v3(0, 2, -6), dir: v3(0, 0, -1) }); vfx.update(0.1, [a], 0.1);
      expect(Math.abs(marks(stamps, v3(0, 2, -6))[0].dir.x)).toBeGreaterThan(0.9);
      // Pointing straight at the eye keeps a stable diagonal, never NaN.
      bus.emit('hit', { ...ordinary, targetId: 3, pos: v3(0, 0, -6), dir: v3(0, 0, 1) }); vfx.update(0.1, [a], 0.2);
      const centre = marks(stamps, v3(0, 0, -6)); expect(centre.length).toBeGreaterThan(0);
      for (const { dir } of centre) expect(dir.toArray().every(Number.isFinite)).toBe(true);
    });
  });
  it.each(['heavy', 'banditKing', 'blade'] as const)('splits the gold seal only against armour: %s', armour => {
    const { vfx, bus, stamps } = harness(); const a = windup(); a.pos = point;
    if (armour === 'banditKing') a.boss = armour; else a.ninjaClass = armour;
    bus.emit('hit', hit); vfx.update(0.08, [a], 0.08);
    const params = stamps.geometry.getAttribute('params');
    const broken = () => Array.from({ length: stamps.count }, (_, i) => params.getY(i)).includes(Stamp.Rift);
    expect(broken()).toBe(armour !== 'blade'); vfx.update(0.3, [a], 0.38); expect(broken()).toBe(false);
  });
  it('emits upward spray once per launch and only small extra splats per juggle', () => {
    const { vfx, bus, drops } = harness(); const a = windup(); a.pos = point; a.anim = 'launched';
    vfx.update(0.05, [a], 0.05); const n = drops.count;
    expect(n).toBe(61); const m = new T.Matrix4(); let above = 0;
    for (let i = 0; i < n; i++) { drops.getMatrixAt(i, m); if (m.elements[13] > 1.36) above++; }
    expect(above).toBeGreaterThan(n * 0.85);
    vfx.update(0, [a], 0.05); expect(drops.count).toBe(n);
    bus.emit('hit', { ...hit, kind: 'swipe' }); vfx.update(0.01, [a], 0.06); expect(drops.count - n).toBe(23);
  });
  it('a wisp tell (wispRise / wispStrike) takes no fire-tell slot: live fire-line warnings stay untouched, the pool full', () => {
    const { bus, vfx } = harness();
    type Slot = { remaining: number; owner: number; flatEnds: boolean; start(e: GameEvents['groundTell'], s?: undefined, flat?: boolean): void };
    const pool = (vfx as unknown as { warnings: Slot[] }).warnings;
    const line = (i: number) => ({ ownerId: 2 + i, kind: 'fireLine', a: point, b: v3(8, 0, -6 - i), halfWidth: 1.1, duration: 1 + i } as const);
    for (let i = 0; i < pool.length; i++) bus.emit('groundTell', line(i));
    // The slot a tell would be given (least time left) holds a Shogun master's flat-ended line.
    const next = pool.reduce((m, w) => (w.remaining < m.remaining ? w : m));
    next.start(line(next.owner - 2), undefined, true);
    vfx.update(0.1, [], 0.1);
    expect(next.flatEnds).toBe(true);
    const state = () => pool.map(w => ({ remaining: w.remaining, owner: w.owner, flatEnds: w.flatEnds }));
    const before = state();
    expect(new Set(before.map(w => w.owner)).size).toBe(pool.length);
    bus.emit('groundTell', { ownerId: 9, kind: 'wispRise', a: point, radius: 1.2, duration: 0.8 });
    bus.emit('groundTell', { ownerId: 9, kind: 'wispStrike', a: point, radius: 2.2, halfAngleDeg: 40, yaw: 0, duration: 0.5 } as GameEvents['groundTell']);
    expect(state()).toEqual(before);
  });
  it('her lane on its slope: small flames along the whole of it, then fire on the same ground; frozen in hit stop, gone on simulation time', () => {
    const { bus, vfx, stamps } = harness(); const sample = vi.fn((x: number) => ({ y: x * 0.2, normal: up })); vfx.setGroundSampler(sample);
    bus.emit('groundTell', { ownerId: 2, kind: 'fireLine', a: v3(0, 0, -6), b: v3(8, 0, -6), halfWidth: 1.1, duration: 1, dangerStart: 0.8 });
    const count = sample.mock.calls.length, off = (x: number, z: number) => Math.hypot(x - T.MathUtils.clamp(x, 0, 8), z + 6), m = new T.Matrix4(), params = stamps.geometry.getAttribute('params'); vfx.update(0, [], 0);
    let small = 0, from = 99, to = -99; for (let i = 0; i < stamps.count; i++) { if (params.getY(i) !== Stamp.Bead) continue; stamps.getMatrixAt(i, m); const [x, y, z] = [m.elements[12], m.elements[13], m.elements[14]]; small++; from = Math.min(from, x); to = Math.max(to, x); expect(off(x, z)).toBeLessThan(1.13); expect(y - 0.2 * x).toBeGreaterThan(-0.3); expect(y - 0.2 * x).toBeLessThan(1.4); }
    expect(small).toBeGreaterThan(100); expect(from).toBeLessThan(-0.7); expect(to).toBeGreaterThan(8.7); expect(flamesOf(vfx)).toHaveLength(0);
    // (in two frames: a lane published without a start time counts whole frames, and one of 0.85 s would be past its end)
    vfx.update(0.79, [], 0.79); expect(flamesOf(vfx)).toHaveLength(0); vfx.update(0.06, [], 0.85); const lit = flamesOf(vfx); expect(lit.length).toBeGreaterThan(50); for (const f of lit) { expect(off(f.x, f.z)).toBeLessThan(1.1); expect(Math.abs(f.y - 0.2 * f.x)).toBeLessThan(0.3); }
    vfx.update(0.5, [], 0.85); expect(flamesOf(vfx)).toHaveLength(lit.length); vfx.update(0.21, [], 1.06); expect(flamesOf(vfx)).toHaveLength(0); expect(stamps.count).toBe(0); expect(sample).toHaveBeenCalledTimes(count);
  });
  it('her ring burns across its 1.6 m band as it closes from 8 to 4 m halfway through the cast, without resampling the ground', () => {
    const { vfx, stamps, bus } = harness(); const sample = vi.fn(() => ({ y: 0, normal: up })); vfx.setGroundSampler(sample);
    bus.emit('groundTell', { ownerId: 2, kind: 'fireRing', radius: 8, halfWidth: 0.8, a: v3(0, 0, -6), duration: 1.6, dangerStart: 0 }); const calls = sample.mock.calls.length;
    for (const [dt, time, r] of [[0, 0, 8], [0.8, 0.8, 4], [0.16, 0.8, 4], [0.72, 1.52, 0.4]]) {
      vfx.update(dt, [], time); const at = flamesOf(vfx).map(f => Math.hypot(f.x, f.z + 6)); expect(at.length, `r ${r}`).toBeGreaterThan(15);
      expect(Math.max(...at)).toBeLessThan(r + 0.8); expect(Math.max(...at)).toBeGreaterThan(r + 0.35); if (r > 0.8) { expect(Math.min(...at)).toBeGreaterThan(r - 0.8); expect(Math.min(...at)).toBeLessThan(r - 0.5); }
    }
    expect(sample).toHaveBeenCalledTimes(calls); vfx.update(0.1, [], 1.62); expect(flamesOf(vfx)).toHaveLength(0); expect(stamps.count).toBe(0);
  });
  it('a battle starts over: one swipe of ink over each post, none elsewhere, gone in 0.6 s, and nothing laid on the ground', () => {
    const { vfx, bus, stamps, scene } = harness(), m = new T.Matrix4(), posts = [v3(-9, 0, -20), v3(0, 0, -20), v3(9, 0, -20)], near = () => { const n = [0, 0, 0, 0]; for (let i = 0; i < stamps.count; i++) { stamps.getMatrixAt(i, m); const e = m.elements, off = posts.map(q => Math.hypot(e[12] - q.x, e[13] - q.y - 1, e[14] - q.z)), least = Math.min(...off); n[least < 4 ? off.indexOf(least) : 3]++; } return n; };
    vfx.update(0, [], 1); expect(near()).toEqual([0, 0, 0, 0]); bus.emit('battleReset', { groupId: 7, posts } as GameEvents['battleReset']); let seen = 0;
    for (let t = 1.02; t < 1.55; t += 0.05) { vfx.update(0.05, [], t); const n = near(); expect(n[3]).toBe(0); expect(n[0]).toBeGreaterThan(1); expect(n[1]).toBe(n[0]); expect(n[2]).toBe(n[0]); expect((scene.getObjectByName('Ink decals') as T.InstancedMesh).count).toBe(0); seen++; } expect(seen).toBeGreaterThan(9);
    vfx.update(0.1, [], 1.75); vfx.update(0.1, [], 1.85); expect(near()).toEqual([0, 0, 0, 0]);
  });
  it('a ring does not burn behind a wall until it has closed inside it, from the mechanics’ reach', () => {
    const { vfx, bus } = harness(), reach = Array.from({ length: 96 }, (_, i) => (i < 12 ? 3 : 8)); // (a wall 3 m out across its first eighth, 0°–45°, +X towards +Z)
    bus.emit('groundTell', { ownerId: 2, kind: 'fireRing', radius: 8, halfWidth: 0.8, a: point, duration: 1.6, dangerStart: 0, reach });
    const within = (lo: number, hi: number) => flamesOf(vfx).filter(f => { const a = ((Math.atan2(f.z - point.z, f.x - point.x) + 2 * Math.PI) % (2 * Math.PI)) * 180 / Math.PI; return a > lo && a < hi; });
    vfx.update(0, [], 0); expect(within(2, 43)).toHaveLength(0); expect(within(50, 360).length).toBeGreaterThan(100);
    vfx.update(0.8, [], 0.8); expect(within(2, 43)).toHaveLength(0); vfx.update(0.4, [], 1.2); expect(within(2, 43).length).toBeGreaterThan(3); // (4 m: still behind it; 2 m: inside)
  });
  it('her ring, her line and 24 patches at once: not one flame is missing, of the ring, the line or any patch, nor one small flame of a warning', () => {
    const frame = (patches: number, warning: boolean) => {
      const { vfx, bus, stamps } = harness(), start = warning ? { dangerStart: 1, startTime: 0 } : { dangerStart: 0, startTime: 0 }, m = new T.Matrix4(), params = stamps.geometry.getAttribute('params'); vfx.update(0, [], 0);
      for (let i = 0; i < patches; i++) bus.emit('fireZone', { id: 50 + i, ownerId: 2, faction: 'enemy', pos: v3(-12 + 3.5 * (i % 8), 0, -30 + 3.5 * Math.floor(i / 8)), radius: 1.7, duration: 9, dangerStart: 0, hurtHeight: 0.6 });
      bus.emit('groundTell', { ownerId: 2, kind: 'fireRing', a: point, radius: 8, halfWidth: 1.1, duration: 2.6, hurtHeight: 0.6, ...start }); bus.emit('groundTell', { ownerId: 3, kind: 'fireLine', a: v3(0, 0, -4), b: v3(26, 0, -4), halfWidth: 1.7, duration: 1.5, hurtHeight: 0.6, ...start });
      vfx.update(0.05, [], 0.05); const small: string[] = []; for (let i = 0; i < stamps.count; i++) if (params.getY(i) === Stamp.Bead) { stamps.getMatrixAt(i, m); small.push([12, 13, 14].map(k => m.elements[k].toFixed(3)).join()); }
      return { flames: flamesOf(vfx).map(f => [f.x, f.y, f.z].map(n => n.toFixed(3)).join()), small };
    };
    const alone = frame(0, false).flames, all = frame(24, false).flames, there = new Set(all); expect(alone.length).toBeGreaterThan(600); expect(all.length).toBeGreaterThan(1500); expect(alone.filter(f => !there.has(f))).toHaveLength(0);
    for (let i = 0; i < 24; i++) { const x = -12 + 3.5 * (i % 8), z = -30 + 3.5 * Math.floor(i / 8); expect(all.filter(f => { const [a, , b] = f.split(',').map(Number); return Math.hypot(a - x, b - z) < 1.75; }).length, `patch ${i}`).toBeGreaterThan(30); }
    const warned = frame(0, true).small, beads = new Set(frame(24, true).small); expect(warned.length).toBeGreaterThan(300); expect(warned.filter(f => !beads.has(f))).toHaveLength(0);
  });
  describe('fire ring reach', () => {
    const ring = (reach: number[], time = 0) => {
      const { vfx, stamps, bus } = harness();
      vfx.update(0, [], 0);
      bus.emit('groundTell', { ownerId: 2, kind: 'fireRing', radius: 8, halfWidth: 0.8, a: point, duration: 1.6, dangerStart: 0, reach, startTime: 0 });
      vfx.update(0.016, [], time);
      return { vfx, stamps };
    };
    const burnt = (reach: number[], time = 0) => flamesOf(ring(reach, time).vfx).map(f => ((Math.atan2(f.z - point.z, f.x - point.x) + 2 * Math.PI) % (2 * Math.PI)) * 180 / Math.PI);
    it('leaves out only the arc between the rays around one blocked ray', () => {
      const all = burnt(Array.from({ length: 96 }, (_, i) => (i === 2 ? 3 : 8))); // (96 rays, ray 2 blocked: nothing strictly between 3.75° and 11.25°)
      expect(all.filter(a => a > 3.9 && a < 11.1)).toHaveLength(0); expect(all.filter(a => a > 0.2 && a < 3.8)).not.toHaveLength(0); expect(all.filter(a => a > 11.2 && a < 15)).not.toHaveLength(0);
    });
    it('keeps the last edge burning at the 47-ray seam when only ray 1 is blocked', () => {
      const all = burnt(Array.from({ length: 47 }, (_, i) => (i === 1 ? 3 : 8))); // (rays 0–2, 0°–15.3°, bracket the blocked arcs)
      expect(all.filter(a => a > 352)).not.toHaveLength(0); expect(all.filter(a => a > 0.2 && a < 15.1)).toHaveLength(0);
    });
    // Emulates the stamp shader's clip on a 9 × 9 grid over every quad (brushes, tilted bands and
    // camera-facing flames alike): no surviving fragment may fall inside a dark sector. Same maths
    // as ink.ts (signed distances to the two rays), with a stand-in for its one-pixel margin.
    const survives = (clip: T.BufferAttribute, i: number, x: number, z: number, margin = 1e-4) => {
      const start = clip.getZ(i), span = clip.getW(i);
      if (!(span > 0)) return true;
      const rx = x - clip.getX(i), rz = z - clip.getY(i), end = start + span;
      const fromStart = Math.cos(start) * rz - Math.sin(start) * rx, toEnd = Math.cos(end) * rz - Math.sin(end) * rx;
      return span <= Math.PI ? fromStart >= margin && toEnd <= -margin : !(toEnd > -margin && fromStart < margin);
    };
    it('discards a fragment lying exactly on a boundary ray', () => {
      const { vfx, stamps, bus } = harness(); vfx.update(0, [], 0);
      // 160 rays, ray 2 blocked: the live run on its far side starts exactly on ray 3 (6.75°).
      bus.emit('groundTell', { ownerId: 2, kind: 'fireRing', radius: 3.2, halfWidth: 0.8, a: point, duration: 1.6, startTime: 0,
        reach: Array.from({ length: 160 }, (_, i) => (i === 2 ? 0.5 : 3.2)) });
      vfx.update(0.016, [], 0.016);
      const clip = stamps.geometry.getAttribute('clip') as T.BufferAttribute;
      let bounded = 0;
      for (let i = 0; i < stamps.count; i++) {
        if (!(clip.getW(i) > 0)) continue;
        bounded++;
        for (const angle of [clip.getZ(i), clip.getZ(i) + clip.getW(i)]) for (const r of [2.4, 3.2, 4]) {
          expect(survives(clip, i, point.x + r * Math.cos(angle), point.z + r * Math.sin(angle))).toBe(false);
        }
        // Just inside both rays, it draws.
        const mid = clip.getZ(i) + clip.getW(i) / 2;
        expect(survives(clip, i, point.x + 3.2 * Math.cos(mid), point.z + 3.2 * Math.sin(mid))).toBe(true);
      }
      expect(bounded).toBeGreaterThan(0);
    });
    it('clips nothing on a ring or a lane that no wall touches', () => {
      for (const tell of [
        { ownerId: 2, kind: 'fireRing', radius: 0.8 / 0.5, halfWidth: 0.8, a: point, duration: 1.6 },
        { ownerId: 2, kind: 'fireRing', radius: 8, halfWidth: 0.8, a: point, duration: 1.6, reach: Array.from({ length: 96 }, () => 8) },
        { ownerId: 2, kind: 'fireLine', a: point, b: v3(8, 0, -6), halfWidth: 1.1, duration: 1 },
      ] as const) {
        const { vfx, stamps, bus } = harness(); bus.emit('groundTell', tell); vfx.update(0, [], 0);
        const clip = stamps.geometry.getAttribute('clip');
        expect(stamps.count).toBeGreaterThan(0); for (let i = 0; i < stamps.count; i++) expect(clip.getW(i)).toBe(0);
      }
    });
    it('burns all round on its first frame when every ray reaches exactly the radius', () => {
      const round = (reach?: number[]) => { const { vfx, bus } = harness(); vfx.update(0, [], 0); bus.emit('groundTell', { ownerId: 2, kind: 'fireRing', radius: 3.2, halfWidth: 0.8, a: point, duration: 1.6, dangerStart: 0, startTime: 0, reach }); vfx.update(0.016, [], 0); return flamesOf(vfx); };
      // (It asked for as many flames as without rays. But she hurts nobody past the reach she publishes, `d <= lim` in empress.ts: the half of
      // the band outside it is safe, and stays clean.)
      const f = round(Array.from({ length: 96 }, () => 3.2)), way = (q: { x: number; z: number }) => Math.floor(((Math.atan2(q.z - point.z, q.x - point.x) + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 12));
      expect(round().length).toBeGreaterThan(50); expect(new Set(f.map(way)).size).toBe(24); for (const q of f) expect(Math.hypot(q.x - point.x, q.z - point.z)).toBeLessThanOrEqual(3.2);
    });
    it('lights a blocked arc as the ring reaches it, at most a step or so before (never a hit without a flame, the captain\'s rule on #587), and no sooner', () => {
      // Radius 8 closing over 1.6 s: 4 m at exactly 0.8 s. Wall at 4 m everywhere.
      const wall = Array.from({ length: 96 }, () => 4);
      expect(burnt(wall, 0.8).length).toBeGreaterThan(20);
      expect(burnt(wall, 0.8 - 0.018).length).toBeGreaterThan(20); expect(burnt(wall, 0.8 - 0.022)).toHaveLength(0); // r = 4.09 and 4.11 m: it turns over 0.1 m early
    });
  });
  it('a lit ring is flames on scorched, lit stone: no stroke, no band and no outline drawn', () => {
    const { vfx, stamps, bus } = harness(); bus.emit('groundTell', { ownerId: 2, kind: 'fireRing', radius: 8, halfWidth: 0.8, a: point, duration: 1.6, dangerStart: 0 }); vfx.update(0, [], 0);
    expect(flamesOf(vfx).length).toBeGreaterThan(200); const params = stamps.geometry.getAttribute('params'); expect(stamps.count).toBeGreaterThan(20); for (let i = 0; i < stamps.count; i++) expect(params.getY(i)).toBe(Stamp.Mist);
  });
  it.each([1, 3, 6])('ages only %i ticks of a 100 ms render gap after the ring is released', ticks => {
    const { bus, vfx, stamps } = harness(), slots = (vfx as unknown as { warnings: { owner: number; remaining: number }[] }).warnings;
    const time = 7.1, startTime = time - ticks / 60;
    vfx.update(0, [], 7);
    const tell = { ownerId: 2, kind: 'fireRing', radius: 8, halfWidth: 0.8, a: point, duration: 1.6, dangerStart: 0, startTime } as const;
    bus.emit('groundTell', tell);
    const radius = () => { expect(flamesOf(vfx).length).toBeGreaterThan(0); return 8 * slots.find(w => w.owner === 2)!.remaining / tell.duration; };
    vfx.update(0.1, [], time);
    expect(radius()).toBeCloseTo(8 * (1 - ticks / 60 / tell.duration), 2);
    vfx.update(0.3, [], time); // hit-stop
    expect(radius()).toBeCloseTo(8 * (1 - ticks / 60 / tell.duration), 2);
    const end = startTime + tell.duration;
    vfx.update(1.5, [], end - 1 / 60); expect(radius()).toBeCloseTo(5 / 60, 2);
    vfx.update(1 / 60, [], end); expect(flamesOf(vfx).length).toBeGreaterThan(0); // its closing tick still hurts: still painted
    vfx.update(1 / 60, [], end + 1 / 60); expect(flamesOf(vfx)).toHaveLength(0); expect(stamps.count).toBe(0); // damage over: gone
  });
  it('a fire lane released between renders stays visible until its own ignition time', () => {
    const { bus, vfx, stamps } = harness(); vfx.update(0, [], 7);
    const tell = { ownerId: 2, kind: 'fireLine', startTime: 7.08, duration: 0.5, a: point, b: v3(8, 0, -6), halfWidth: 1.4 } as const;
    bus.emit('groundTell', tell); vfx.update(0.1, [], 7.1);
    vfx.update(0.44, [], 7.54); expect(stamps.count).toBeGreaterThan(0);
    vfx.update(0.04, [], 7.58); expect(stamps.count).toBe(0);
    // A reused slot must forget its deadline when the next caster has no clock.
    bus.emit('groundTell', { ownerId: 2, kind: 'fireLine', duration: 0.5, a: point, b: v3(8, 0, -6), halfWidth: 1.4 });
    vfx.update(0.1, [], 7.68); expect(stamps.count).toBeGreaterThan(0);
    vfx.update(0.4, [], 8.08); expect(stamps.count).toBe(0);
  });
  it('lays the light of a lane on its slope, not level', () => {
    const { bus, vfx, stamps } = harness(), normal = new T.Vector3(0, 1, -0.6).normalize(); vfx.setGroundSampler((_x, z) => ({ y: z * 0.6, normal }));
    bus.emit('groundTell', { kind: 'fireLine', ownerId: 2, a: v3(0, -3.6, -6), b: v3(8, -3.6, -6), halfWidth: 1, duration: 1 }); vfx.update(0, [], 0);
    const m = new T.Matrix4(), axis = new T.Vector3(); let along = 0, level = 0;
    for (let i = 0; i < stamps.count; i++) { stamps.getMatrixAt(i, m); axis.setFromMatrixColumn(m, 2).normalize(); if (Math.abs(axis.dot(normal)) > 0.999) along++; if (Math.abs(axis.y) > 0.999) level++; }
    expect(along).toBeGreaterThan(20); expect(level).toBe(0);
  });
  it.each(['fireRing', 'fireLine'] as const)('released %s survives stagger but stops on death, disengage or reset', kind => {
    const { vfx, stamps, bus } = harness(); const a = windup('shogun');
    const start = () => bus.emit('groundTell', { ownerId: 2, kind, radius: 3, a: point, b: v3(4, 1, -6), halfWidth: 0.8, duration: 1 });
    start(); vfx.update(0.1, [a], 0.1); a.anim = 'stagger'; vfx.update(0.15, [a], 0.25); expect(stamps.count).toBeGreaterThan(0);
    a.hp = 0; vfx.update(0, [a], 0.25); expect(stamps.count).toBe(0);
    // (A clear on an event waits for the frame carrying its step to be drawn: gone from the next.)
    start(); bus.emit('bossDisengaged', { enemyId: 2, fortId: 1 }); vfx.update(0, [], 0.25); vfx.update(0, [], 0.25); expect(stamps.count).toBe(0);
    start(); bus.emit('playerRespawn', { pos: point }); vfx.update(0, [], 0.25); expect(stamps.count).toBe(0);
  });
});

describe('arena signals', () => {
  it('hides an open bow warning for the entire Butcher entrance without consuming it', () => {
    const { vfx, camera, ctx, bus } = harness();
    const player = runner('idle', 0, true), archer = windup();
    archer.ninjaClass = 'archer'; archer.anim = 'bowDraw'; archer.telegraph = 'shoot'; archer.pos = v3(-2, 0, 12);
    bus.emit('enemyTelegraph', { enemyId: archer.id, kind: 'shoot', pos: archer.pos, duration: 1 });
    vfx.update(.2, [player, archer], .2);
    const stroke = vi.fn(); ctx.stroke = stroke;
    const draw = () => vfx.drawScreen(ctx, 1280, 720, .2, () => ({ visible: false, x: 0, y: 0 }));
    draw(); expect(stroke).toHaveBeenCalled(); stroke.mockClear();
    camera.userData.cinematic = true;
    for (let frame = 0; frame < 216; frame++) draw();
    expect(stroke).not.toHaveBeenCalled();
    camera.userData.cinematic = false;
    draw(); expect(stroke).toHaveBeenCalled();
  });
  it('starts the shared warning and HUD canvas at full alpha after a faded scene', () => {
    const { vfx, ctx } = harness();
    ctx.globalAlpha = .000003;
    vfx.drawScreen(ctx, 1440, 810, 0, vi.fn());
    expect(ctx.globalAlpha).toBe(1);
  });
  it.each([0, 1, 2])('keeps three identical warnings, then resolves only Ronin exit %i', real => {
    const { vfx, bus, stamps, drops, ctx } = harness();
    const a = windup('shogun'); a.pos = v3(real - 1, 0, -6); a.telegraph = 'slash';
    bus.emit('bossEngaged', { enemyId: 2, boss: 'hollowRonin', name: 'Ronin', fortId: 3 });
    for (const portalId of [1, 0, 2, 1]) bus.emit('teleport', { actorId: 2, portalId, phase: 'appear',
      from: pos, to: v3(portalId - 1, 0, -6), duration: 0.6 });
    bus.emit('enemyTelegraph', { enemyId: 2, kind: 'slash', pos: a.pos, duration: 0.5 });
    const translate = vi.fn(), scale = vi.fn(); ctx.translate = translate; ctx.scale = scale;
    vfx.update(0.2, [a], 0.2); vfx.drawScreen(ctx, 960, 540, 0.2, vi.fn());
    expect(stamps.count).toBe(3 * 20); // no extra actor-anchored windup stamp
    expect(new Set(translate.mock.calls.map(([x]) => x)).size).toBe(3);
    const sizes = scale.mock.calls.map(([size]) => size).filter(size => size > 1);
    expect(sizes).toHaveLength(3); expect(new Set(sizes).size).toBe(1);
    for (let i = 0; i < 3; i++) if (i !== real) bus.emit('teleportCancelled', { actorId: 2, portalId: i, pos, reason: 'feint' });
    a.anim = 'portal'; a.telegraph = undefined;
    vfx.update(0, [a], 0.2); expect(stamps.count).toBe(20); expect(drops.count).toBe(0);
    const m = new T.Matrix4(); stamps.getMatrixAt(0, m); expect(m.elements[12]).toBe(real - 1);
    vfx.update(0.01, [a], 0.61); expect(drops.count).toBe(30);
  });
  it('rejects both late fakes until the next cast, without affecting the same exits on another actor', () => {
    const { vfx, bus, stamps } = harness();
    bus.emit('bossEngaged', { enemyId: 2, boss: 'hollowRonin', name: 'Ronin', fortId: 3 });
    const open = (actorId: number, portalId: number) => bus.emit('teleport', { actorId, portalId,
      phase: 'appear', from: pos, to: v3(portalId - 1, 0, -6), duration: 0.6 });
    for (const portalId of [1, 2]) bus.emit('teleportCancelled', { actorId: 2, portalId, pos, reason: 'feint' });
    for (const id of [0, 1, 2]) open(2, id);
    vfx.update(0.1, [], 0.1); expect(stamps.count).toBe(20);
    const m = new T.Matrix4(); stamps.getMatrixAt(0, m); expect(m.elements[12]).toBe(-1);
    const other = windup('shogun'); other.id = 3; vfx.update(0, [other], 0.1);
    open(3, 1); vfx.update(0, [], 0.1); expect(stamps.count).toBe(39);
    vfx.update(1, [], 1.1);
    bus.emit('teleport', { actorId: 2, phase: 'vanish', from: pos, to: pos, duration: 0.1 });
    for (const id of [0, 1, 2]) open(2, id);
    vfx.update(0.1, [], 1.2); expect(stamps.count).toBe(60);
  });
  it.each(['runStart', 'bossDisengaged'] as const)('clears early cancellations at %s including an omitted exit zero', reset => {
    const { vfx, bus, stamps } = harness();
    const engage = () => bus.emit('bossEngaged', { enemyId: 2, boss: 'hollowRonin', name: 'Ronin', fortId: 3 });
    const open = () => bus.emit('teleport', { actorId: 2, portalId: 0, phase: 'appear', from: pos, to: v3(0, 0, -5), duration: 0.6 });
    engage(); bus.emit('teleportCancelled', { actorId: 2, pos, reason: 'feint' }); open();
    vfx.update(0.1, [], 0.1); expect(stamps.count).toBe(0);
    // (A disengage ends the fight once it has held: let it, before engaging again.)
    const later = reset === 'runStart' ? 0 : DISENGAGE_HOLD + 0.05;
    if (reset === 'runStart') bus.emit('runStart', { at: 0 });
    else { bus.emit('bossDisengaged', { enemyId: 2, fortId: 3 }); vfx.update(later, [], 0.1 + later); }
    engage(); open(); vfx.update(0.1, [], 0.2 + later); expect(stamps.count).toBe(20);
  });
  it('keeps both in-frame warnings above the phase plaque without shifting their bearing', () => {
    const { vfx, bus, ctx, camera } = harness();
    const boss = windup('shogun'), translate = vi.fn(), fill = vi.fn(); ctx.translate = translate; ctx.fillText = fill;
    bus.emit('bossEngaged', { enemyId: 2, boss: 'hollowRonin', name: 'Ronin', fortId: 3 });
    const to = v3(0, -1.05 - 0.8 * 6 / camera.projectionMatrix.elements[5], -6);
    bus.emit('teleport', { actorId: 2, phase: 'appear', from: pos, to, duration: 0.6 });
    vfx.update(0.3, [boss], 0.3); vfx.drawScreen(ctx, 960, 540, 0.3, vi.fn());
    expect(translate.mock.calls[0][0]).toBe(480);
    expect(translate.mock.calls[0][1] + 16).toBeLessThanOrEqual(540 - 160);
    boss.exposed = true; vfx.update(0.4, [boss], 0.7);
    vfx.drawScreen(ctx, 960, 540, 0.7, () => ({ visible: true, x: 493, y: 516 }));
    expect(fill.mock.calls[0].slice(0, 2)).toEqual(['Strike now', 493]);
    expect(fill.mock.calls[0][2] + 10).toBeLessThanOrEqual(540 - 160);
  });
  it('maps omitted portal IDs to zero, without cancelling other slots or actors', () => {
    const { vfx, bus, stamps } = harness();
    bus.emit('bossEngaged', { enemyId: 2, boss: 'hollowRonin', name: 'Ronin', fortId: 3 });
    const other = windup('shogun'); other.id = 3; vfx.update(0, [other], 0);
    for (const [actorId, portalId] of [[2, 0], [2, 1], [3, 0]]) bus.emit('teleport', {
      actorId, portalId, phase: 'appear', from: pos, to: v3(0, 0, -5), duration: 0.6 });
    bus.emit('teleportCancelled', { actorId: 2, pos, reason: 'interrupted' });
    vfx.update(0.1, [], 0.1); expect(stamps.count).toBe(39);
    // A disengage that holds ends his portal (id 1); the other actor's stays. Measured once the hold has passed,
    // against a control with only the other actor's portal, both long enough to outlast the hold.
    const long = (h: ReturnType<typeof harness>, ids: [number, number][]) => {
      h.bus.emit('bossEngaged', { enemyId: 2, boss: 'hollowRonin', name: 'Ronin', fortId: 3 });
      h.vfx.update(0, [other], 0);
      for (const [actorId, portalId] of ids) h.bus.emit('teleport', { actorId, portalId, phase: 'appear', from: pos, to: v3(0, 0, -5), duration: 3 });
    };
    const held = harness(), control = harness();
    long(held, [[2, 1], [3, 0]]); long(control, [[3, 0]]);
    held.vfx.update(0.1, [], 0.1); control.vfx.update(0.1, [], 0.1);
    held.bus.emit('bossDisengaged', { enemyId: 2, fortId: 3 });
    held.vfx.update(0.1, [], 0.2); expect(held.stamps.count).toBeGreaterThan(control.stamps.count); // held: still his
    const at = 0.2 + DISENGAGE_HOLD;
    held.vfx.update(DISENGAGE_HOLD, [], at); control.vfx.update(DISENGAGE_HOLD + 0.1, [], at);
    expect(held.stamps.count).toBe(control.stamps.count);
  });
  it('expands the unlock ring at the bell, not the moving player', () => {
    const { vfx, bus, ribbons } = harness(), m = new T.Matrix4();
    const player = runner('idle', 0);
    bus.emit('abilityUnlocked', { id: 'phase', pos });
    // The ensō brushes itself round the bell (its arc grows), staying there while the player moves off.
    const params = ribbons.geometry.getAttribute('params');
    function arc(dt: number) {
      vfx.update(dt, [player], dt); expect(ribbons.count).toBe(2);
      ribbons.getMatrixAt(0, m); expect(m.elements[12]).toBe(pos.x); expect(m.elements[14]).toBe(pos.z);
      return Math.abs(params.getZ(0));
    }
    const start = arc(0.06); player.pos.x = 10; expect(arc(0.2)).toBeGreaterThan(start);
    vfx.update(1, [player], 1.2); expect(ribbons.count).toBe(0);
  });
  it.each(['sprintAttack', 'slideAttack'] as const)('follows the incoming %s with the correct blade height and trail', anim => {
    const { vfx, bus, ribbons, stamps } = harness(), m = new T.Matrix4(), player = runner('run', 9);
    vfx.update(0, [player], 0);
    const low = anim === 'slideAttack';
    bus.emit('swipe', { ownerId: 1, pos: v3(0, low ? 0.45 : 0.85, -6.5), dir: v3(1, 0, 0), planeNormal: up,
      radius: 2.4, arc: low ? 3.49 : 1.75, comboIndex: 0, air: false });
    const next = runner(anim, 10); next.pos.x = 0.65;
    vfx.update(0.08, [next], 0.08); ribbons.getMatrixAt(0, m);
    expect(m.elements[12]).toBeCloseTo(0.65); expect(m.elements[13]).toBeCloseTo(low ? 0.21 : 0.85);
    if (!low) { stamps.getMatrixAt(0, m); expect(m.elements[0]).toBeGreaterThan(1.4); }
  });
  it('samples the slope once for the skid and moving slide crescent together', () => {
    const { vfx, bus, ribbons } = harness(), player = runner('slideAttack', 9), m = new T.Matrix4();
    const sample = vi.fn(() => ({ y: 0, normal: v3(-0.6, 0.8, 0) }));
    vfx.setGroundSampler(sample);
    bus.emit('swipe', { ownerId: 1, pos: player.pos, dir: v3(1, 0, 0), planeNormal: up,
      radius: 2.4, arc: 3.49, comboIndex: 0, air: false });
    for (let i = 0; i < 6; i++) {
      player.pos.x = i * 0.2; player.pos.y = i * 0.15;
      vfx.update(0.016, [player], 0.016 * i); ribbons.getMatrixAt(0, m);
      expect(m.elements[12]).toBeCloseTo(player.pos.x - 0.6 * 0.21);
      expect(m.elements[13]).toBeCloseTo(player.pos.y + 0.8 * 0.21);
    }
    expect(sample).toHaveBeenCalledOnce();
  });
  it('kicks forward dust on a shove and waits for an actual knockdown on a low cut', () => {
    function hit(kind: 'sprintSlash' | 'legSweep', anim: CharacterView['anim']) {
      const { vfx, bus, drops, ribbons } = harness(), a = windup();
      a.pos = v3(0, 0, -4); vfx.update(0, [a], 0);
      bus.emit('hit', { targetId: 2, attackerId: 1, kind, pos: a.pos, dir: v3(1, 0, 0), heavy: false, killed: false, damage: 1 });
      vfx.update(0.02, [{...a, anim}], 0.02); vfx.update(0.01, [{...a, anim}], 0.03);
      return { drops: drops.count, rings: ribbons.count };
    }
    const heavy = hit('legSweep', 'stagger'); expect(heavy.rings).toBe(0);
    expect(hit('sprintSlash', 'hurt').drops).toBeGreaterThan(heavy.drops);
    const down = hit('legSweep', 'knockdown'); expect(down.rings).toBe(1); expect(down.drops).toBeGreaterThan(heavy.drops);
  });
});

describe('four-boss signals', () => {
  it('her ring broken out of its windup never lights: its warning fades out, harmless (no fire colours, no flash)', () => {
    const run = (broken: boolean) => {
      const { bus, vfx, stamps } = harness();
      const her = windup('shogun'); her.id = 2; her.boss = 'dragonEmpress'; her.anim = 'levitate'; her.pos = v3(0, 0, -12);
      const warm = () => flamesOf(vfx).length;
      vfx.update(0, [her], 0);
      bus.emit('groundTell', { ownerId: 2, kind: 'fireRing', a: v3(0, 0, -6), radius: 8, halfWidth: 0.8, duration: 2.3, startTime: 0, dangerStart: 0.7, hurtHeight: 0.6 });
      vfx.update(0.3, [her], 0.3);
      expect(stamps.count).toBeGreaterThan(20); expect(warm()).toBe(0); // its warning
      if (broken) her.anim = 'stagger';
      vfx.update(0.1, [her], 0.4);
      vfx.update(0.35, [her], 0.75); // past its dangerStart
      return { warm: warm(), count: stamps.count };
    };
    expect(run(false).warm).toBeGreaterThan(20); // a clean cast lights
    const dropped = run(true);
    expect(dropped.warm).toBe(0); expect(dropped.count).toBe(0); // broken: faded out, never lit
  });
  it('an announced ring (litEvent) lights on its groundTellLit, never on the clock: past dangerStart it is still the warning; another id changes nothing', () => {
    const run = (mode: 'none' | 'lit' | 'other' | 'clock') => {
      const { bus, vfx } = harness();
      const her = windup('shogun'); her.id = 2; her.boss = 'dragonEmpress'; her.anim = 'levitate'; her.pos = v3(0, 0, -12);
      const warm = () => flamesOf(vfx).length;
      vfx.update(0, [her], 0);
      bus.emit('groundTell', { ownerId: 2, kind: 'fireRing', a: v3(0, 0, -6), radius: 8, halfWidth: 0.8, duration: 2.3, startTime: 0,
        dangerStart: 0.7, hurtHeight: 0.6, tellId: 5, ...(mode === 'clock' ? {} : { litEvent: true }) });
      vfx.update(0.4, [her], 0.4);
      vfx.update(0.35, [her], 0.75); // past its dangerStart on the clock
      const before = warm();
      if (mode === 'lit') bus.emit('groundTellLit', { ownerId: 2, tellId: 5 });
      if (mode === 'other') bus.emit('groundTellLit', { ownerId: 2, tellId: 6 });
      vfx.update(1 / 60, [her], 0.75 + 1 / 60);
      return { before, after: warm() };
    };
    expect(run('clock').before).toBeGreaterThan(20); // without litEvent: the clock, as before
    const lit = run('lit');
    expect(lit.before).toBe(0); // announced: still the warning past dangerStart, until its event
    expect(lit.after).toBeGreaterThan(20); // lit on its event
    expect(run('other').after).toBe(0); // another tell's event changes nothing
    expect(run('none').after).toBe(0);
  });
  it('groundTellCancel is authoritative whenever it arrives: before, on or after ignition the ring fades out harmless; another id changes nothing', () => {
    type Case = 'none' | 'cancel' | 'other' | 'late' | 'ignition' | 'staggerWithId';
    const run = (mode: Case) => {
      const { bus, vfx, stamps } = harness();
      const her = windup('shogun'); her.id = 2; her.boss = 'dragonEmpress'; her.anim = 'levitate'; her.pos = v3(0, 0, -12);
      const warm = () => flamesOf(vfx).length;
      vfx.update(0, [her], 0);
      bus.emit('groundTell', { ownerId: 2, kind: 'fireRing', a: v3(0, 0, -6), radius: 8, halfWidth: 0.8, duration: 2.3, startTime: 0,
        dangerStart: 0.7, hurtHeight: 0.6, tellId: 5 });
      vfx.update(0.4, [her], 0.4);
      expect(warm()).toBe(0); // its warning
      if (mode === 'cancel') bus.emit('groundTellCancel', { ownerId: 2, tellId: 5 });
      if (mode === 'other') bus.emit('groundTellCancel', { ownerId: 2, tellId: 6 });
      if (mode === 'staggerWithId') her.anim = 'stagger'; // a tell with an id waits for its cancel; a stagger alone is not one
      if (mode === 'ignition') {
        vfx.update(0.3, [her], 0.7); // its ignition tick: it may already have lit this frame
        bus.emit('groundTellCancel', { ownerId: 2, tellId: 5 }); vfx.update(1 / 60, [her], 0.7 + 1 / 60);
        expect(warm()).toBe(0); // from the next frame on: nothing lit
      }
      vfx.update(0.35, [her], 0.75); // past its dangerStart
      if (mode === 'late') { expect(warm()).toBeGreaterThan(20); bus.emit('groundTellCancel', { ownerId: 2, tellId: 5 }); vfx.update(0.05, [her], 0.8); }
      return { warm: warm(), count: stamps.count };
    };
    expect(run('none').warm).toBeGreaterThan(20);
    const cancelled = run('cancel');
    expect(cancelled.warm).toBe(0); expect(cancelled.count).toBe(0); // faded out, never lit
    expect(run('other').warm).toBeGreaterThan(20);
    expect(run('late').warm).toBe(0); // lit, then cancelled: no further lit rendering
    expect(run('ignition').warm).toBe(0);
    expect(run('staggerWithId').warm).toBeGreaterThan(20);
  });
  it('an enemy\'s patch: small flames first, then it burns no higher than it hurts, then a harmless grey scorch, then nothing', () => {
    const { bus, vfx, stamps, ribbons, scene } = harness(), decals = scene.getObjectByName('Ink decals') as T.InstancedMesh, shape = () => { const { mesh } = (vfx as unknown as { lowFire: { mesh: T.Mesh<T.InstancedBufferGeometry> } }).lowFire; return mesh.geometry.getAttribute('aShape'); };
    vfx.update(0, [], 0); bus.emit('fireZone', { id: 6, pos: v3(0, 0, -6), duration: 3, radius: 1.5, faction: 'enemy', dangerStart: 0.5, hurtHeight: 0.6, ownerId: 9 });
    vfx.update(0.2, [], 0.2); expect(flamesOf(vfx)).toHaveLength(0); expect(stamps.count).toBeGreaterThan(15); expect(ribbons.count).toBe(0); // (no rim drawn round it)
    for (let k = 0; k < 6; k++) vfx.update(0.1, [], 0.4 + 0.1 * k); const lit = flamesOf(vfx); expect(lit.length).toBeGreaterThan(20); lit.forEach((f, k) => { expect(Math.hypot(f.x, f.z + 6)).toBeLessThan(1.5); expect(f.y + shape().getY(k)).toBeLessThan(0.7); });
    bus.emit('fireZoneEnd', { id: 6 }); vfx.update(0.1, [], 1.1); expect(flamesOf(vfx)).toHaveLength(0); expect(ribbons.count).toBe(0); expect(decals.count).toBeGreaterThan(0);
    for (let k = 0; k < 14; k++) vfx.update(0.1, [], 1.2 + 0.1 * k); expect(decals.count + stamps.count).toBe(0);
  });
  it('uses authoritative fire snapshots over events and clears on arena reset', () => {
    const { bus, vfx } = harness();
    const zone = { id: 5, pos: v3(1, 0, -5), duration: 4, radius: 2, faction: 'enemy' as const, age: 1 };
    bus.emit('fireZone', { ...zone, ownerId: 9 });
    vfx.update(0.01, [], 1, [], [zone]); expect(flamesOf(vfx).length).toBeGreaterThan(20);
    vfx.update(0.01, [], 1, [], []); expect(flamesOf(vfx)).toHaveLength(0);
    vfx.update(0.01, [], 2, [], [zone]); expect(flamesOf(vfx).length).toBeGreaterThan(20);
    bus.emit('fireZoneEnd', { id: 5 });
    vfx.update(0.01, [], 2); expect(flamesOf(vfx)).toHaveLength(0);
    bus.emit('fireZone', { ...zone, ownerId: 9 }); bus.emit('runStart', { at: 0 });
    vfx.update(0.01, [], 0); expect(flamesOf(vfx)).toHaveLength(0);
  });
  it('shows the opening only while the Ronin or Shogun is exposed, including frozen frames', () => {
    const { bus, vfx, ribbons, ctx } = harness();
    const boss = windup('shogun'); boss.pos = v3(0, 0, -5);
    const fill = vi.fn(); ctx.fillText = fill;
    for (const id of ['hollowRonin', 'shogun'] as const) {
      bus.emit('bossEngaged', { enemyId: boss.id, boss: id, name: id, fortId: 1 });
      for (const exposed of [false, true, true, false]) {
        fill.mockClear(); boss.exposed = exposed; vfx.update(0.02, [boss], 1);
        vfx.drawScreen(ctx, 960, 560, 1, () => ({ visible: true, x: 480, y: 190 }));
        // The Ronin's opening adds a floor ring (a dark brush ring, ice and frost countdown, and the opening's frost flash).
        expect(ribbons.count).toBe(exposed ? 5 : 0); expect(fill).toHaveBeenCalledTimes(Number(exposed));
      }
    }
  });
  it.each([[0, 8], [-1, 8], [1, 8], [-10, -4], [10, -4]])('tracks exposed bosses at x=%i z=%i independently of portal lifetime', (x, z) => {
    const { vfx, bus, ctx, camera } = harness();
    const boss = windup('shogun'); boss.pos = v3(x, 0, z); boss.exposed = true;
    const fill = vi.fn(), rotate = vi.fn(), scale = vi.fn();
    ctx.fillText = fill; ctx.rotate = rotate; ctx.scale = scale;
    camera.position.y = boss.height / 2; camera.updateMatrixWorld();
    bus.emit('bossEngaged', { enemyId: boss.id, boss: 'hollowRonin', name: 'Ronin', fortId: 3 });
    const draw = () => {
      fill.mockClear(); rotate.mockClear(); scale.mockClear();
      vfx.drawScreen(ctx, 320, 568, 3, () => ({ visible: false, x: NaN, y: NaN }));
    };
    vfx.update(0, [boss], 1); draw();
    const first = scale.mock.calls[0];
    expect(first).toBeDefined();
    vfx.update(2, [boss], 1); draw(); // hit stop: wall time isn't exposure time
    expect(scale.mock.calls[0]).toEqual(first);
    expect(fill).toHaveBeenCalledOnce();
    const [text, px, py, width] = fill.mock.calls[0], angle = rotate.mock.calls[0][0];
    expect(text).toBe('Strike now'); expect(ctx.fillStyle).toBe('#b6f4ff');
    expect(px - width / 2).toBeGreaterThan(0); expect(px + width / 2).toBeLessThan(320);
    expect(py).toBeGreaterThan(14); expect(py).toBeLessThan(560);
    if (x) expect(Math.sign(Math.cos(angle))).toBe(Math.sign(x));
    if (z > 0) expect(Math.sin(angle)).toBeGreaterThan(0);
    boss.exposed = false; vfx.update(0, [boss], 1); draw();
    expect(fill).not.toHaveBeenCalled(); expect(rotate).not.toHaveBeenCalled();
    boss.exposed = true; vfx.update(0, [boss], 1); draw(); expect(fill).toHaveBeenCalledOnce();
    // A disengage ends his fight once it has held (a flap at a doorway does not): while held the marker stays; after
    // the hold the ENCOUNTER's cleanup removes it, though he is still exposed.
    bus.emit('bossDisengaged', { enemyId: boss.id, fortId: 3 });
    vfx.update(0, [boss], 1 + DISENGAGE_HOLD / 2); draw(); expect(fill).toHaveBeenCalledOnce();
    vfx.update(0, [boss], 1 + DISENGAGE_HOLD + 0.01); draw();
    expect(boss.exposed).toBe(true);
    expect(fill).not.toHaveBeenCalled(); expect(rotate).not.toHaveBeenCalled();
  });
  it('clamps the full strike label at the viewport edge and treats projector overscan as off-screen', () => {
    const { vfx, bus, ctx } = harness();
    const boss = windup('shogun'); boss.pos = v3(11, 0, -3); boss.exposed = true;
    const fill = vi.fn(), rotate = vi.fn(); ctx.fillText = fill; ctx.rotate = rotate;
    bus.emit('bossEngaged', { enemyId: boss.id, boss: 'shogun', name: 'Shogun', fortId: 4 });
    vfx.update(0, [boss], 0);
    for (const x of [1, 959, 970]) {
      fill.mockClear(); rotate.mockClear();
      vfx.drawScreen(ctx, 960, 540, 0, () => ({ visible: true, x, y: 2 }));
      const [, px, py, width] = fill.mock.calls[0];
      expect(px - width / 2).toBeGreaterThan(0); expect(px + width / 2).toBeLessThan(960);
      expect(py).toBeGreaterThan(14); expect(rotate.mock.calls.length > 0).toBe(x > 960);
    }
  });
  it('paints airborne fire and cleavers from snapshots, never stuck or missing ones', () => {
    const { vfx, ribbons, stamps } = harness();
    const fire = { id: 5, pos: v3(0, 1, -4), vel: v3(1), owner: 'enemy' as const, spin: 0, stuck: false, kind: 'fireBolt' as const };
    const axe = { ...fire, id: 6, kind: 'cleaver' as const };
    vfx.update(0.02, [], 1, [fire, axe]); expect(stamps.count).toBeGreaterThan(12); expect(ribbons.count).toBe(5); // the blade + 3 tumbling ghosts
    axe.stuck = true; vfx.update(0.02, [], 1, [axe]); expect(stamps.count + ribbons.count).toBe(0);
  });
  describe('the Shogun’s borrowed powers', () => {
    const live = (vfx: InkVfx) => (vfx as unknown as { strokes: { type: string; life: number }[] }).strokes.filter(s => s.life).map(s => s.type);
    const flecks = (vfx: InkVfx) => (vfx as unknown as { flecks: { life: number; age: number; color: T.Color; vel: T.Vector3; gravity: number }[] }).flecks.filter(f => f.life > f.age);
    const master = () => ({ ...windup('shogun'), id: 4, boss: 'shogun', anim: 'idle', pos: v3(0, 0, -6), height: 2.5, yaw: 0 } as CharacterView);
    it('streams red ink up off him while enraged, never across his sword, and bursts when the rage is spent', () => {
      const { vfx, bus, scene, stamps } = harness(), m = master();
      bus.emit('bossEngaged', { enemyId: 4, boss: 'shogun', name: 'The Shogun', fortId: 4 });
      vfx.update(1 / 60, [m], 1); const calm = stamps.count;
      m.enragedT = 6;
      vfx.update(1 / 60, [m], 1.02);
      expect(stamps.count - calm).toBeGreaterThan(14); // the flares and the rising stream
      // His blade raised across his body in a windup: no rage stroke within reach of it.
      const blade = { id: 4, time: 1.04, grip: new T.Vector3(0.3, 1.5, -5.6), tip: new T.Vector3(-0.9, 2.6, -5.2), inkTip: new T.Vector3(-0.9, 2.6, -5.2) };
      scene.userData.masterBlade = blade;
      const m4 = new T.Matrix4(), at = new T.Vector3(), sc = new T.Vector3(), q = new T.Quaternion();
      const gx = blade.tip.x - blade.grip.x, gy = blade.tip.y - blade.grip.y, gz = blade.tip.z - blade.grip.z, len2 = gx * gx + gy * gy + gz * gz;
      for (let t = 1.04; t < 3; t += 0.05) {
        blade.time = t; m.attackPhase = 'startup';
        vfx.update(0.05, [m], t);
        for (let i = 0; i < stamps.count; i++) {
          stamps.getMatrixAt(i, m4); m4.decompose(at, q, sc);
          const k = Math.max(0, Math.min(1, ((at.x - blade.grip.x) * gx + (at.y - blade.grip.y) * gy + (at.z - blade.grip.z) * gz) / len2));
          const d = Math.hypot(at.x - blade.grip.x - gx * k, at.y - blade.grip.y - gy * k, at.z - blade.grip.z - gz * k);
          expect(d + 1e-6).toBeGreaterThan(0.35 + Math.max(sc.x, sc.y) * 0.5 - 0.02);
        }
      }
      expect(live(vfx)).not.toContain('flash');
      m.enragedT = undefined; vfx.update(1 / 60, [m], 3.02);
      expect(live(vfx)).toContain('flash');
    });
    it('lays the fan’s five rays on the floor along the published aim, out to the published reach, up a slope', () => {
      const { vfx, bus, scene } = harness(), m = master();
      const decals = scene.getObjectByName('Ink decals') as T.InstancedMesh;
      // A 13 % slope rising along +X, and he floats 2.5 m up.
      vfx.setGroundSampler((x, _z) => ({ y: 0.13 * x, normal: { x: -0.13 / Math.hypot(1, 0.13), y: 1 / Math.hypot(1, 0.13), z: 0 } }));
      m.pos = v3(0, 2.5, 0);
      bus.emit('bossEngaged', { enemyId: 4, boss: 'shogun', name: 'The Shogun', fortId: 4 });
      vfx.update(1 / 60, [m], 1); const base = decals.count;
      m.castPattern = 'fan'; m.castPhase = 'charge'; m.castT = 1; m.castAim = Math.PI / 2; m.castReach = [11.3, 11.3, 11.3, 11.3, 11.3]; // aimed along +X (uphill)
      vfx.update(1 / 60, [m], 1.02);
      const m4 = new T.Matrix4(), at = new T.Vector3(), sc = new T.Vector3(), q = new T.Quaternion();
      let far = 0;
      for (let i = base; i < decals.count; i++) {
        decals.getMatrixAt(i, m4); m4.decompose(at, q, sc);
        expect(at.y).toBeGreaterThan(0.13 * at.x); expect(at.y).toBeLessThan(0.13 * at.x + 0.12); // on the floor, not under it
        expect(Math.abs(Math.atan2(at.z, at.x))).toBeLessThan(Math.PI / 6 + 0.05); // within the 60° fan around the aim
        far = Math.max(far, Math.hypot(at.x, at.z) + sc.x / 2);
      }
      expect(far).toBeGreaterThan(11); expect(far).toBeLessThan(12.6);
      // A pillar blocks the middle bolt at 4 m: that ray stops there; the others still reach.
      m.castReach = [11.3, 11.3, 4, 11.3, 11.3]; vfx.update(1 / 60, [m], 1.03);
      let middle = 0;
      for (let i = base; i < decals.count; i++) {
        decals.getMatrixAt(i, m4); m4.decompose(at, q, sc);
        if (Math.abs(at.z) < 0.25) middle = Math.max(middle, Math.hypot(at.x, at.z) + sc.x / 2);
      }
      expect(middle).toBeGreaterThan(3.5); expect(middle).toBeLessThan(4.3);
      // Without a published reach: only a short direction tell.
      m.castReach = undefined; vfx.update(1 / 60, [m], 1.04);
      for (let i = base; i < decals.count; i++) { decals.getMatrixAt(i, m4); m4.decompose(at, q, sc); expect(Math.hypot(at.x, at.z)).toBeLessThan(3); }
      m.castPattern = 'line'; vfx.update(1 / 60, [m], 1.06); expect(decals.count).toBe(base);
    });
    it('dissolves a struck echo that vanishes on the same tick, and only then', () => {
      const { vfx, bus } = harness(), m = master();
      const echo = { ...master(), id: 9, kind: 'ninja', boss: undefined, summonedBy: 4, pos: v3(2, 0, -6), height: 1.8 } as CharacterView;
      const plain = { ...echo, id: 10, summonedBy: undefined } as CharacterView;
      vfx.update(1 / 60, [m, echo, plain], 1);
      const crushes = () => live(vfx).filter(t => t === 'crush').length;
      bus.emit('hit', { attackerId: 1, targetId: 10, pos: v3(2, 1, -6), dir: v3(0, 0, -1), damage: 1, kind: 'swipe' } as GameEvents['hit']);
      bus.emit('teleport', { actorId: 10, phase: 'vanish', from: v3(2, 0, -6), to: v3(4, 0, -6), duration: 0.2 });
      expect(crushes()).toBe(0); // not an echo
      bus.emit('teleport', { actorId: 9, phase: 'vanish', from: v3(2, 0, -6), to: v3(4, 0, -6), duration: 0.2 });
      expect(crushes()).toBe(0); // an echo, but not struck
      bus.emit('hit', { attackerId: 1, targetId: 9, pos: v3(2, 1, -6), dir: v3(0, 0, -1), damage: 1, kind: 'swipe' } as GameEvents['hit']);
      bus.emit('teleport', { actorId: 9, phase: 'vanish', from: v3(2, 0, -6), to: v3(4, 0, -6), duration: 0.2 });
      expect(crushes()).toBe(1);
      expect(flecks(vfx).some(f => f.gravity < 0)).toBe(true);
    });
  });
  // His line published the armed way (a warning phase, its light announced): what his break may keep for one frame.
  const armedLine = (bus: EventBus<GameEvents>, ownerId: number, startTime: number) => bus.emit('groundTell', {
    ownerId, kind: 'fireLine', a: v3(0, 0, -6), b: v3(8, 0, -6), halfWidth: 1, duration: 1.3, dangerStart: 1.1, startTime, tellId: 21, litEvent: true,
  });
  it('two steps in one frame — his lit line hurts the player in step 1, the player cracks him in step 2: the line drawn on that frame, gone from the next', () => {
    // The same frames with and without his line: the difference is the line (the hit's burst and his break's shards stay).
    const run = (withLine: boolean) => {
      const { vfx, stamps, bus } = harness();
      const master = windup('shogun');
      bus.emit('bossEngaged', { enemyId: master.id, boss: 'shogun', name: 'The Shogun', fortId: 4 });
      vfx.update(0, [master], 0); if (withLine) armedLine(bus, master.id, 0);
      vfx.update(1 / 30, [master], 1.0667);
      // step 1 (t 1.1): it lights and hurts him; step 2: his armour breaks (the view after both steps)
      if (withLine) bus.emit('groundTellLit', { ownerId: master.id, tellId: 21 });
      bus.emit('hit', { attackerId: master.id, targetId: 1, pos: v3(4, 0.5, -6), damage: 1, kind: 'enemyFire', dir: v3(0, 0, 1), killed: false, heavy: false } as never);
      master.armourCracked = true; master.anim = 'stagger';
      vfx.update(1 / 30, [master], 1.1); const hitFrame = stamps.count;
      vfx.update(1 / 30, [master], 1.1333); return { hitFrame, next: stamps.count };
    };
    const line = run(true), none = run(false);
    expect(line.hitFrame - none.hitFrame, 'his line on the hit\'s frame').toBeGreaterThan(20);
    expect(line.next, 'gone from the next frame').toBe(none.next);
  });
  it('his armed line cracked still in its telegraph (it never hurt) is gone before the first cracked frame (his rule)', () => {
    const { vfx, stamps, bus } = harness();
    const master = windup('shogun');
    bus.emit('bossEngaged', { enemyId: master.id, boss: 'shogun', name: 'The Shogun', fortId: 4 });
    vfx.update(0, [master], 0); armedLine(bus, master.id, 0);
    vfx.update(0.5, [master], 0.5); expect(stamps.count).toBeGreaterThan(0);
    master.armourCracked = true; master.anim = 'stagger';
    vfx.update(1 / 60, [master], 0.5167); expect(stamps.count).toBe(0);
  });
  it('cancels only the breaking Shogun’s warnings before drawing the first cracked frame', () => {
    const { vfx, stamps, bus } = harness();
    const master = windup('shogun');
    bus.emit('bossEngaged', { enemyId: master.id, boss: 'shogun', name: 'The Shogun', fortId: 4 });
    const line = (ownerId: number) => bus.emit('groundTell', {
      ownerId, kind: 'fireLine', a: v3(0, 0, -6), b: v3(8, 0, -6), halfWidth: 1, duration: 1.6,
    });
    line(master.id); vfx.update(0, [master], 1);
    expect(stamps.count).toBeGreaterThan(0);
    master.armourCracked = true; master.anim = 'stagger';
    vfx.update(0.016, [master], 1.016);
    expect(stamps.count).toBe(0);
    // A later stage-two tell is not suppressed. Another caster's lane survives the next break.
    line(master.id); vfx.update(0.016, [master], 1.032);
    expect(stamps.count).toBeGreaterThan(0);
    master.armourCracked = false; vfx.update(0.016, [master], 1.048);
    line(99); master.armourCracked = true; vfx.update(0.016, [master], 1.064);
    expect(stamps.count).toBeGreaterThan(0);
    bus.emit('bossDisengaged', { enemyId: 99, fortId: 1 }); vfx.update(0, [master], 1.064); vfx.update(0, [master], 1.064); // (its frame, then gone)
    expect(stamps.count).toBe(0);
  });
  it('disengaging mid-shatter clears the shockwave, flash, shards and pending roar', () => {
    const { vfx, bus, ribbons, stamps, drops } = harness();
    const master = { ...windup('shogun'), armourCracked: true, anim: 'stagger', yaw: 0 } as CharacterView;
    bus.emit('bossEngaged', { enemyId: master.id, boss: 'shogun', name: 'The Shogun', fortId: 4 });
    vfx.update(0, [master], 1); vfx.update(0.016, [master], 1.22);
    expect(ribbons.count).toBeGreaterThan(0);
    bus.emit('bossDisengaged', { enemyId: master.id, fortId: 4 });
    // (A disengage ends the fight once it has held: a flap at a doorway does not.)
    master.armourCracked = false; master.anim = 'idle'; vfx.update(0.016, [master], 1.24 + DISENGAGE_HOLD);
    expect(ribbons.count + stamps.count + drops.count).toBe(0);
    bus.emit('bossEngaged', { enemyId: master.id, boss: 'shogun', name: 'The Shogun', fortId: 4 });
    master.anim = 'alerted'; vfx.update(0.016, [master], 3.5);
    expect(ribbons.count).toBe(0);
  });
  it('shatters the Shogun’s armour once when it cracks: shards, an ink burst, a flash and a ground ring, then his roar', () => {
    const { vfx, bus } = harness();
    const live = () => (vfx as unknown as { strokes: { type: string; life: number }[] }).strokes.filter(s => s.life).map(s => s.type);
    const flecks = () => (vfx as unknown as { flecks: { life: number; age: number; color: T.Color }[] }).flecks.filter(f => f.life > f.age);
    const master = { ...windup('shogun'), id: 4, boss: 'shogun', anim: 'idle', pos: v3(0, 0, -6), height: 2.5 } as CharacterView;
    bus.emit('bossEngaged', { enemyId: 4, boss: 'shogun', name: 'The Shogun', fortId: 4 });
    vfx.update(1 / 60, [master], 10);
    expect(live()).not.toContain('shatter');
    master.armourCracked = true; master.anim = 'stagger';
    vfx.update(1 / 60, [master], 10.02);
    expect(live()).not.toContain('shatter'); // the plates come off 0.2 s into the kneel
    vfx.update(0.2, [master], 10.22);
    expect(live()).toContain('shatter'); expect(live()).toContain('flash');
    expect(flecks().length).toBeGreaterThan(60);
    expect(flecks().some(f => f.color.getHexString() === 'e2b24c')).toBe(true); // gold-leaf plates
    for (let t = 10.27; t < 12.52; t += 0.05) {
      vfx.update(0.05, [master], t);
      expect(live()).not.toContain('roar');
      if (t > 12) expect(vfx.shakeOffset().length()).toBe(0);
    }
    master.anim = 'alerted'; vfx.update(0.016, [master], 12.52);
    expect(live()).toContain('roar'); expect(vfx.shakeOffset().length()).toBeGreaterThan(0);
    // Still roaring: no repeat. A stage-2 death restarts at stage 1; the next break shatters again.
    for (let t = 12.57; t < 14; t += 0.05) vfx.update(0.05, [master], t);
    expect(live()).not.toContain('shatter'); expect(live()).not.toContain('roar');
    master.anim = 'idle'; master.armourCracked = false; vfx.update(0.05, [master], 14.1);
    master.armourCracked = true; vfx.update(0.05, [master], 14.2); vfx.update(0.2, [master], 14.4);
    expect(live()).toContain('shatter');
  });
  describe('Bandit King', () => {
    const king = (anim: CharacterView['anim'], z: number) => ({ ...windup('shogun'), boss: 'banditKing', anim, pos: v3(0, 0, z) } as CharacterView);
    const engage = (bus: EventBus<GameEvents>) => bus.emit('bossEngaged', { enemyId: 2, boss: 'banditKing', name: 'The Bandit King', fortId: 1 });
    const strokesOf = (vfx: InkVfx) => (vfx as unknown as { strokes: { type: string; life: number; age: number; id: number; pos: T.Vector3 }[] }).strokes;
    const leap = (bus: EventBus<GameEvents>, vfx: InkVfx, radius = 2.6) => {
      vfx.update(0, [king('idle', -8)], 0);
      // His leap's landing ring; let its tell run out before he lands.
      bus.emit('dropStart', { ownerId: 2, from: v3(0, 0, -8), to: v3(0, 0, -6), duration: 0.6, radius });
      vfx.update(0.7, [king('idle', -8)], 0.7);
      bus.emit('land', { id: 2, pos: v3(0, 0, -6), impact: 14 });
    };
    /** Every point the ribbon shader can paint for each live ribbon: its swollen wave edge included. */
    const painted = (ribbons: T.InstancedMesh) => {
      const params = ribbons.geometry.getAttribute('params'), m = new T.Matrix4(), out: T.Vector3[] = [];
      for (let i = 0; i < ribbons.count; i++) {
        ribbons.getMatrixAt(i, m);
        const start = params.getY(i), arc = params.getZ(i), width = Math.abs(params.getW(i));
        for (let k = 0; k <= 64; k++) for (const y of [-0.5, 0.5]) {
          const u = k / 64, load = Math.sin(u * Math.PI);
          const wave = Math.sin(u * 22 + width) + 0.44 * Math.sin(u * 58);
          const r = 1 - (0.5 - y) * width + load * width * wave * 0.038, angle = start + arc * u;
          out.push(new T.Vector3(r * Math.cos(angle), r * Math.sin(angle), 0).applyMatrix4(m));
        }
      }
      return out;
    };
    /** Does the XZ segment centre → p cross the box? (slab test) */
    const blocked = (c: T.Vector3Like, p: T.Vector3Like, b: { min: T.Vector3Like; max: T.Vector3Like }) => {
      let lo = 0, hi = 1;
      for (const [o, d, min, max] of [[c.x, p.x - c.x, b.min.x, b.max.x], [c.z, p.z - c.z, b.min.z, b.max.z]]) {
        if (Math.abs(d) < 1e-12) { if (o < min || o > max) return false; continue; }
        const t1 = (min - o) / d, t2 = (max - o) / d;
        lo = Math.max(lo, Math.min(t1, t2)); hi = Math.min(hi, Math.max(t1, t2));
      }
      return lo <= hi;
    };
    it('lands his leap with an ink shock ring racing out to the landing ring, on simulation time', () => {
      const { bus, vfx, ribbons } = harness(); engage(bus); leap(bus, vfx);
      const centre = v3(0, 0, -6);
      const reach = () => Math.max(...painted(ribbons).map(p => Math.hypot(p.x - centre.x, p.z - centre.z)));
      const slam = () => strokesOf(vfx).find(s => s.life && s.type === 'slam')!;
      vfx.update(0.05, [king('idle', -6)], 0.75); const early = slam().age;
      vfx.update(0.2, [king('idle', -6)], 0.75); expect(slam().age).toBe(early); // hit-stop: the shock holds
      vfx.update(0.4, [king('idle', -6)], 1.15);
      // The RENDERED edge (the shader's swollen wave) reaches out near the 2.6 m ring, never past it.
      expect(reach()).toBeGreaterThan(2.3); expect(reach()).toBeLessThanOrEqual(2.6);
      // An ordinary landing (impact 10, no slam) draws no shock ring.
      const other = harness(); engage(other.bus); other.vfx.update(0, [king('idle', -6)], 0);
      other.bus.emit('land', { id: 2, pos: v3(0, 0, -6), impact: 10 }); other.vfx.update(0.05, [king('idle', -6)], 0.05);
      expect(strokesOf(other.vfx).some(s => s.life && s.type === 'slam')).toBe(false);
    });
    it('slams only on the Bandit King’s own leap, consuming that leap’s radius once', () => {
      const slams = (vfx: InkVfx) => strokesOf(vfx).filter(s => s.life && s.type === 'slam').length;
      // A hard landing with no King leap behind it: no slam.
      const a = harness(); engage(a.bus); a.vfx.update(0, [king('idle', -6)], 0);
      a.bus.emit('land', { id: 2, pos: v3(0, 0, -6), impact: 14 }); a.vfx.update(0.05, [king('idle', -6)], 0.05);
      expect(slams(a.vfx)).toBe(0);
      // The Empress's descent from her levitation (a shogun-kind boss, impact ≈ 16.7), even after a drop of her own.
      const b = harness(); const empress = { ...windup('shogun'), id: 3, boss: 'dragonEmpress', anim: 'idle', pos: v3(0, 0, -6) } as CharacterView;
      b.bus.emit('bossEngaged', { enemyId: 3, boss: 'dragonEmpress', name: 'The Dragon Empress', fortId: 2 });
      b.vfx.update(0, [empress], 0);
      b.bus.emit('dropStart', { ownerId: 3, from: v3(0, 2.5, -6), to: v3(0, 0, -6), duration: 0.3, radius: 3 });
      b.vfx.update(0.4, [empress], 0.4);
      b.bus.emit('land', { id: 3, pos: v3(0, 0, -6), impact: 16.7 }); b.vfx.update(0.05, [empress], 0.45);
      expect(slams(b.vfx)).toBe(0);
      // His leap slams once; a second hard landing without a new leap does not.
      const c = harness(); engage(c.bus); leap(c.bus, c.vfx);
      c.vfx.update(0.05, [king('idle', -6)], 0.75); expect(slams(c.vfx)).toBe(1);
      c.vfx.update(0.6, [king('idle', -6)], 1.4); expect(slams(c.vfx)).toBe(0);
      c.bus.emit('land', { id: 2, pos: v3(0, 0, -6), impact: 14 }); c.vfx.update(0.05, [king('idle', -6)], 1.45);
      expect(slams(c.vfx)).toBe(0);
    });
    type Box = { min: Vec3; max: Vec3 };
    /** Lands a 3 m slam at (0, 0, −6) among `boxes` (on `ground`, if given) and checks every painted point over
     * its life: ring ribbons at the shader's swollen edge, crack decal corners and dust puff corners all stay
     * within 3 m and in clear line of the centre. Returns the farthest painted distance and the puffs drawn. */
    const slamAmong = (boxes: Box[], ground?: (x: number, z: number, nearY: number) => { y: number; normal: Vec3 }, seed?: number) => {
      const { bus, vfx, ribbons, stamps, scene } = harness(); engage(bus);
      if (ground) vfx.setGroundSampler(ground);
      vfx.setLevel({ backdrop: {}, solids: boxes.map((box, id) => ({ id, box, material: 'stone' })) } as unknown as Level);
      leap(bus, vfx, 3);
      // The slam's seed turns its cracks and dust round; pin it to sweep them across the cover.
      if (seed !== undefined) (strokesOf(vfx).find(s => s.life && s.type === 'slam') as unknown as { arc: number }).arc = seed;
      const centre = v3(0, 0, -6), decals = scene.getObjectByName('Ink decals') as T.InstancedMesh;
      const m = new T.Matrix4(), params = stamps.geometry.getAttribute('params');
      let farthest = 0, puffs = 0;
      for (const [dt, time] of [[0.05, 0.75], [0.1, 0.85], [0.1, 0.95], [0.15, 1.1], [0.1, 1.2]]) {
        vfx.update(dt, [king('idle', -6)], time);
        const points = painted(ribbons);
        const corners = (mesh: T.InstancedMesh, i: number) => {
          mesh.getMatrixAt(i, m);
          for (const [x, y] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) points.push(new T.Vector3(x, y, 0).applyMatrix4(m));
        };
        for (let i = 0; i < decals.count; i++) corners(decals, i);
        for (let i = 0; i < stamps.count; i++) if (params.getY(i) === Stamp.Mist) { corners(stamps, i); puffs++; }
        for (const p of points) {
          const d = Math.hypot(p.x - centre.x, p.z - centre.z);
          farthest = Math.max(farthest, d);
          expect(d).toBeLessThanOrEqual(3);
          for (const box of boxes) expect(blocked(centre, p, box)).toBe(false);
        }
      }
      return { farthest, puffs };
    };
    it('keeps the slam’s painted ink out of cover and inside its 3 m outer radius', () => {
      // A 0.4 m pillar 1.2 m east of where he lands, and a wall 2 m north of it, both in the body band.
      const { farthest } = slamAmong([{ min: v3(1.2, 0, -6.2), max: v3(1.6, 3, -5.8) }, { min: v3(-4, 0, -9), max: v3(4, 3.2, -8) }]);
      // The open sides still carry it out near the full 3 m.
      expect(farthest).toBeGreaterThan(2.7);
    });
    it('keeps it out of cover on a 25 % slope, where the ring’s plane is tilted', () => {
      // Ground rising 25 % to the east; pillars uphill, downhill and on both diagonals.
      const n = { x: -0.25, y: 1, z: 0 }, k = Math.hypot(n.x, n.y);
      const ramp = (x: number) => ({ y: 0.25 * x, normal: { x: n.x / k, y: n.y / k, z: 0 } });
      const pillar = (x: number, z: number) => ({ min: v3(x - 0.2, 0.25 * x - 1, z - 0.2), max: v3(x + 0.2, 0.25 * x + 3, z + 0.2) });
      for (let seed = 0; seed < 6; seed++) {
        const { farthest } = slamAmong([pillar(1.4, -6), pillar(-1.4, -6), pillar(1.3, -7.3), pillar(-1.3, -4.7), pillar(1.6, -4.4)], ramp, seed * 0.37);
        expect(farthest).toBeGreaterThan(2.6);
      }
    });
    it('keeps every dust puff’s footprint, not just its centre, out of a sandbag’s shadow', () => {
      // A1 sandbags (0.8 × 0.4 m, 0.6 m tall) ringed 1.9 m round where he lands, so puffs head into some of them.
      const bags: Box[] = [];
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4, x = 1.9 * Math.cos(a), z = -6 + 1.9 * Math.sin(a);
        bags.push({ min: v3(x - 0.4, 0, z - 0.2), max: v3(x + 0.4, 0.6, z + 0.2) });
      }
      let puffs = 0;
      for (let seed = 0; seed < 8; seed++) puffs += slamAmong(bags, undefined, seed * 0.13).puffs;
      expect(puffs).toBeGreaterThan(0); // the gaps between them still carry dust
    });
    it('on the real ascent arena (A1), shades only what the palisade covers and draws every clear direction', async () => {
      const { buildAscent } = await import('../../world/ascent');
      const level = buildAscent(1);
      const { bus, vfx, ribbons, stamps, scene } = harness(); engage(bus);
      vfx.setLevel(level);
      // A legal landing 2.4 m from the south palisade (z −156 … −155.5), with crates further off.
      const at = v3(5, 6, -153.1), view = (y: number) => ({ ...king('idle', 0), pos: v3(at.x, y, at.z) } as CharacterView);
      vfx.update(0, [view(6)], 0);
      bus.emit('dropStart', { ownerId: 2, from: v3(at.x, 6, at.z + 2), to: at, duration: 0.6, radius: 3 });
      vfx.update(0.7, [view(6)], 0.7);
      bus.emit('land', { id: 2, pos: at, impact: 14 });
      const cy = at.y + 0.05;
      const cover = level.solids.map(s => s.box).concat(level.forts.flatMap(f => [...(f.gate ? [f.gate] : []), ...(f.seal ?? [])]))
        .filter(b => b.max.y > cy + 0.3 && b.min.y < cy + 1.8 && b.max.x > at.x - 4 && b.min.x < at.x + 4 && b.max.z > at.z - 4 && b.min.z < at.z + 4);
      expect(cover.length).toBeGreaterThan(0);
      const decals = scene.getObjectByName('Ink decals') as T.InstancedMesh, params = stamps.geometry.getAttribute('params');
      const ring = ribbons.geometry.getAttribute('params'), m = new T.Matrix4();
      let checked = 0;
      for (const [dt, time] of [[0.05, 0.75], [0.1, 0.85], [0.1, 0.95], [0.15, 1.1], [0.1, 1.2]]) {
        vfx.update(dt, [view(6)], time);
        // Shadows: no painted ink behind cover, none past 3 m.
        const points = painted(ribbons);
        const corners = (mesh: T.InstancedMesh, i: number) => {
          mesh.getMatrixAt(i, m);
          for (const [x, y] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) points.push(new T.Vector3(x, y, 0).applyMatrix4(m));
        };
        for (let i = 0; i < decals.count; i++) corners(decals, i);
        for (let i = 0; i < stamps.count; i++) if (params.getY(i) === Stamp.Mist) corners(stamps, i);
        let edge = 0;
        for (const p of points) {
          const d = Math.hypot(p.x - at.x, p.z - at.z); edge = Math.max(edge, d);
          expect(d).toBeLessThanOrEqual(3);
          for (const box of cover) expect(blocked(at, p, box)).toBe(false);
        }
        // Coverage: of the directions with a clear line out to the ring's edge, the ring covers at least 95 %.
        // Ring angle θ runs along X·cosθ − Z·sinθ (its basis is X and up × X).
        const spans: [number, number][] = [];
        for (let i = 0; i < ribbons.count; i++) if (Math.abs(Math.abs(ring.getW(i)) - 0.34) < 1e-3) spans.push([ring.getY(i), ring.getZ(i)]);
        let clear = 0, drawn = 0;
        for (let k = 0; k < 720; k++) {
          const phi = (k + 0.5) * Math.PI / 360, p = { x: at.x + (edge - 0.02) * Math.cos(phi), y: at.y, z: at.z + (edge - 0.02) * Math.sin(phi) };
          if (cover.some(box => blocked(at, p, box))) continue;
          clear++;
          const theta = (((-phi) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
          if (spans.some(([start, arc]) => ((((theta - start) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) <= arc)) drawn++;
        }
        if (edge > 1.5) { expect(drawn / clear).toBeGreaterThanOrEqual(0.95); checked++; }
        console.log('A1', time, 'edge', edge.toFixed(2), 'clear', (clear / 2).toFixed(1) + '°', 'drawn', (drawn / 2).toFixed(1) + '°');
      }
      expect(checked).toBeGreaterThan(2);
    }, 30000);
    it('scuffs the ground every 1.1 m of a charge and bursts off the wall he hits', () => {
      const { bus, vfx, stamps, drops } = harness(); engage(bus);
      vfx.update(0, [king('idle', -14)], 0);
      for (let i = 1; i <= 20; i++) vfx.update(1 / 60, [king('rush', -14 + i * 0.28)], i / 60); // 5.6 m
      expect(strokesOf(vfx).filter(s => s.life && s.type === 'skid')).toHaveLength(5);
      const before = stamps.count + drops.count;
      bus.emit('wallContact', { id: 2, pos: v3(0, 1.2, -8), normal: v3(0, 0, -1) });
      vfx.update(1 / 60, [king('rush', -8.4)], 21 / 60);
      // 44 splinters, 16 plaster chips and 7 dust puffs, against 14 shards for anyone else.
      expect(stamps.count + drops.count - before).toBeGreaterThan(50);
    });
    it('places charge scuffs by distance at low frame rates, and only for the King', () => {
      const { bus, vfx } = harness(); engage(bus);
      vfx.update(0, [king('idle', -14)], 0);
      // 17 m/s at 10 FPS: 1.7 m per render, five renders.
      for (let i = 1; i <= 5; i++) vfx.update(0.1, [king('rush', -14 + i * 1.7)], i / 10);
      const marks = strokesOf(vfx).filter(s => s.life && s.type === 'skid').map(s => s.pos.z).sort((p, q) => p - q);
      expect(marks).toHaveLength(7); // 8.5 m / 1.1 m
      marks.forEach((z, k) => expect(z).toBeCloseTo(-14 + 1.1 * (k + 1), 5));
      // The Shogun charges with the same 'rush' anim: no scuffs for him.
      const other = harness();
      const shogun = (z: number) => ({ ...windup('shogun'), boss: 'shogun', anim: 'rush', pos: v3(0, 0, z) } as CharacterView);
      other.bus.emit('bossEngaged', { enemyId: 2, boss: 'shogun', name: 'Shogun', fortId: 1 });
      other.vfx.update(0, [shogun(-14)], 0);
      for (let i = 1; i <= 5; i++) other.vfx.update(0.1, [shogun(-14 + i * 1.7)], i / 10);
      expect(strokesOf(other.vfx).some(s => s.life && s.type === 'skid')).toBe(false);
    });
    // HIS ANNOUNCED LANDING: a 'landing' groundTell, lit on the landing tick by its event, ended by groundTellEnd. dropStart still
    // fires on the same tick: never held twice. (`rings`: the records held, each drawn as the streak behind his body alone.)
    const landing = { ownerId: 2, kind: 'landing', a: v3(0, 0, -6), radius: 3.5, duration: 0.8, dangerStart: 0.6, startTime: 0, tellId: 5, litEvent: true } as GameEvents['groundTell'];
    const announce = (bus: EventBus<GameEvents>, vfx: InkVfx) => {
      vfx.update(0, [king('idle', -8)], 0);
      bus.emit('groundTell', landing);
      bus.emit('dropStart', { ownerId: 2, from: v3(0, 0, -8), to: v3(0, 0, -6), duration: 0.6, radius: 3.0 });
    };
    const rings = (vfx: InkVfx) => (strokesOf(vfx) as unknown as { type: string; life: number; id: number; litAt: number }[]).filter(k => k.life && k.type === 'dive' && k.id === 2);
    const slams = (vfx: InkVfx) => strokesOf(vfx).filter(k => k.life && k.type === 'slam' && k.id === 2).length;
    /** The furthest any ribbon paints from the landing point. */
    const reach = (ribbons: T.InstancedMesh) => Math.max(0, ...painted(ribbons).map(q => Math.hypot(q.x, q.z + 6)));
    const impact = (bus: EventBus<GameEvents>, end = true) => {
      bus.emit('groundTellLit', { ownerId: 2, tellId: 5 });
      bus.emit('land', { id: 2, pos: v3(0, 0, -6), impact: 14 });
      if (end) bus.emit('groundTellEnd', { ownerId: 2, tellId: 5 });
    };
    it('announced landing: held once (dropStart adds none) past its clock, no ring on the ground, one shock on the landing frame, gone after groundTellEnd', () => {
      const { bus, vfx, ribbons } = harness(); engage(bus);
      announce(bus, vfx);
      expect(rings(vfx)).toHaveLength(1);
      vfx.update(0.3, [king('idle', -7)], 0.3);
      vfx.update(0.6, [king('idle', -6.5)], 0.9); // past its warning and its duration on the clock: still held, not lit
      expect(ribbons.count, 'nothing marks the ground he comes down on').toBe(0);
      expect(rings(vfx)).toHaveLength(1); expect(rings(vfx)[0].litAt).toBeNaN();
      impact(bus); // the landing tick: lit, the damage, its end
      vfx.update(1 / 60, [king('dropLand', -6)], 0.9167);
      expect(rings(vfx)).toHaveLength(1); expect(rings(vfx)[0].litAt).toBeGreaterThan(0);
      expect(reach(ribbons)).toBeLessThan(2.5); // (no ring at his 3.5 m: only his ink shock, starting under him)
      expect(slams(vfx)).toBe(1); // laid once, at the lit event (land lays none)
      vfx.update(1 / 60, [king('dropLand', -6)], 0.9333);
      expect(rings(vfx)).toHaveLength(0); // gone from the next frame
    });
    it('announced landing, two steps in one frame: lit and hurting in step 1, the King defeated in step 2: drawn on that frame, gone from the next', () => {
      const { bus, vfx } = harness(); engage(bus);
      announce(bus, vfx); vfx.update(0.6, [king('idle', -7)], 0.6);
      impact(bus, false); // step 1: lit, the damage
      bus.emit('hit', { attackerId: 1, targetId: 2, pos: v3(0, 1, -6), damage: 99, kind: 'sword', dir: v3(0, 0, -1), killed: true, heavy: false } as never); // step 2
      bus.emit('bossDefeated', { enemyId: 2, fortId: 1, boss: 'banditKing' });
      vfx.update(1 / 30, [king('dropLand', -6)], 0.6333); expect(rings(vfx), 'the landing frame').toHaveLength(1);
      vfx.update(1 / 30, [king('dropLand', -6)], 0.6667); expect(rings(vfx)).toHaveLength(0);
    });
    it('announced landing, LETHAL: playerDied on the landing tick, its ring still drawn on that frame, gone from the next', () => {
      const { bus, vfx } = harness(); engage(bus);
      announce(bus, vfx); vfx.update(0.6, [king('idle', -7)], 0.6);
      bus.emit('groundTellLit', { ownerId: 2, tellId: 5 });
      bus.emit('playerDied', {} as GameEvents['playerDied']);
      bus.emit('hit', { attackerId: 2, targetId: 1, pos: v3(1, 0.5, -6), damage: 1, kind: 'enemyMelee', dir: v3(0, 0, 1), killed: true, heavy: true } as never);
      bus.emit('land', { id: 2, pos: v3(0, 0, -6), impact: 14 });
      bus.emit('groundTellEnd', { ownerId: 2, tellId: 5 });
      vfx.update(1 / 30, [king('dropLand', -6)], 0.6333); expect(rings(vfx), 'the landing frame').toHaveLength(1);
      vfx.update(1 / 30, [king('dropLand', -6)], 0.6667); expect(rings(vfx)).toHaveLength(0);
    });
    it('a REPLACED King\'s first leap: the old tell cancelled (id 1), the new one (id 2) drawn once, lit on its own id, gone after its end; a late event for the old id changes nothing', () => {
      const { bus, vfx } = harness(); engage(bus);
      vfx.update(0, [king('idle', -8)], 0);
      bus.emit('groundTell', { ...landing, tellId: 1 } as GameEvents['groundTell']);
      vfx.update(0.2, [king('idle', -7)], 0.2);
      bus.emit('groundTellCancel', { ownerId: 2, tellId: 1 }); // the old King retired mid-leap
      vfx.update(1 / 60, [king('idle', -7)], 0.2167); expect(rings(vfx)).toHaveLength(0);
      // the replacement (same owner id) leaps: its tell continues the sequence
      bus.emit('groundTell', { ...landing, tellId: 2, startTime: 1 } as GameEvents['groundTell']);
      bus.emit('dropStart', { ownerId: 2, from: v3(0, 0, -8), to: v3(0, 0, -6), duration: 0.6, radius: 3.0 });
      vfx.update(0.3, [king('idle', -7)], 1.3); expect(rings(vfx)).toHaveLength(1);
      bus.emit('groundTellLit', { ownerId: 2, tellId: 1 }); bus.emit('groundTellEnd', { ownerId: 2, tellId: 1 }); // stale: ignored
      vfx.update(1 / 60, [king('idle', -7)], 1.3167); expect(rings(vfx)).toHaveLength(1); expect(rings(vfx)[0].litAt).toBeNaN();
      bus.emit('groundTellLit', { ownerId: 2, tellId: 2 }); bus.emit('land', { id: 2, pos: v3(0, 0, -6), impact: 14 });
      bus.emit('groundTellEnd', { ownerId: 2, tellId: 2 });
      vfx.update(1 / 60, [king('dropLand', -6)], 1.6); expect(rings(vfx)).toHaveLength(1); expect(rings(vfx)[0].litAt).toBeGreaterThan(0);
      expect(slams(vfx)).toBe(1);
      vfx.update(1 / 60, [king('dropLand', -6)], 1.6167); expect(rings(vfx)).toHaveLength(0);
    });
    it('a takeoff under hit-stop (dangerStart 0.5917 s, under 0.6): its warning fills over the published span, lit on the event, drawn once, gone after its end', () => {
      const { bus, vfx } = harness(); engage(bus);
      vfx.update(0, [king('idle', -8)], 0);
      bus.emit('groundTell', { ...landing, dangerStart: 0.5917, duration: 0.7417 } as GameEvents['groundTell']);
      bus.emit('dropStart', { ownerId: 2, from: v3(0, 0, -8), to: v3(0, 0, -6), duration: 0.6, radius: 3.0 });
      const warn = (vfx as unknown as { strokes: { life: number; type: string; id: number; power: number }[] }).strokes.find(k => k.life && k.type === 'dive' && k.id === 2)!;
      expect(warn.power).toBeCloseTo(0.5917, 6); // its fill runs over the span it published, not an assumed 0.6
      vfx.update(0.59, [king('idle', -7)], 0.59); expect(rings(vfx)).toHaveLength(1); expect(rings(vfx)[0].litAt).toBeNaN();
      impact(bus); // lit at 0.5917, the damage, its end
      vfx.update(1 / 60, [king('dropLand', -6)], 0.6067); expect(rings(vfx)).toHaveLength(1); expect(rings(vfx)[0].litAt).toBeGreaterThan(0);
      expect(slams(vfx)).toBe(1);
      vfx.update(1 / 60, [king('dropLand', -6)], 0.6233); expect(rings(vfx)).toHaveLength(0);
    });
    it.each(['before', 'after'] as const)('a cancel ON the death step (%s playerDied, as his emitter now sends it): no ring, no shock, and the deferred death cleanup runs once', order => {
      const { bus, vfx } = harness(); engage(bus);
      announce(bus, vfx); vfx.update(0.3, [king('idle', -7)], 0.3);
      // one step: the player dies (a hit from elsewhere), and the King calls his pending landing off on that tick
      if (order === 'before') bus.emit('groundTellCancel', { ownerId: 2, tellId: 5 });
      bus.emit('playerDied', {} as GameEvents['playerDied']);
      if (order === 'after') bus.emit('groundTellCancel', { ownerId: 2, tellId: 5 });
      bus.emit('hit', { attackerId: 7, targetId: 1, pos: v3(1, 0.5, -6), damage: 1, kind: 'enemyMelee', dir: v3(0, 0, 1), killed: true, heavy: false } as never);
      vfx.update(1 / 60, [king('idle', -7)], 0.3167); expect(rings(vfx)).toHaveLength(0); expect(slams(vfx)).toBe(0);
      vfx.update(1 / 60, [king('idle', -7)], 0.3333); expect(rings(vfx)).toHaveLength(0); expect(slams(vfx)).toBe(0); // its deferred cleanup ran
      // the cleanup ran once: a fresh landing afterwards (the respawned fight) is drawn and stays drawn
      engage(bus);
      bus.emit('groundTell', { ...landing, tellId: 6, startTime: 0.35 } as GameEvents['groundTell']);
      vfx.update(1 / 60, [king('idle', -7)], 0.35); expect(rings(vfx)).toHaveLength(1);
      vfx.update(1 / 60, [king('idle', -7)], 0.3667); vfx.update(1 / 60, [king('idle', -7)], 0.3833);
      expect(rings(vfx)).toHaveLength(1); expect(rings(vfx)[0].litAt).toBeNaN();
    });
    it('announced landing cancelled in its warning: gone at once, never lit, no shock', () => {
      const { bus, vfx } = harness(); engage(bus);
      announce(bus, vfx); vfx.update(0.3, [king('idle', -7)], 0.3);
      bus.emit('groundTellCancel', { ownerId: 2, tellId: 5 });
      vfx.update(1 / 60, [king('hurt', -7)], 0.3167);
      expect(rings(vfx)).toHaveLength(0); expect(slams(vfx)).toBe(0);
    });
    it('clears his slam, scuffs, wall flash and debris when he is defeated, and nobody else’s', () => {
      const { bus, vfx } = harness(); engage(bus); leap(bus, vfx);
      vfx.update(0.05, [king('idle', -6)], 0.75);
      for (let i = 1; i <= 6; i++) vfx.update(1 / 60, [king('rush', -6 + i * 0.3)], 0.75 + i / 60);
      bus.emit('wallContact', { id: 2, pos: v3(0, 1.2, -4), normal: v3(0, 0, -1) });
      bus.emit('wallContact', { id: 1, pos: v3(3, 1.2, -4), normal: v3(-1, 0, 0) }); // the player's own
      vfx.update(1 / 60, [king('rush', -4.2)], 0.9);
      const flecks = (vfx as unknown as { flecks: { life: number; owner: number }[] }).flecks;
      const strokes = strokesOf(vfx);
      expect(strokes.some(s => s.life && s.type === 'slam')).toBe(true);
      expect(strokes.some(s => s.life && s.type === 'skid')).toBe(true);
      expect(flecks.filter(f => f.life && f.owner === 2).length).toBeGreaterThan(60);
      const theirs = flecks.filter(f => f.life && f.owner === -1).length;
      bus.emit('bossDefeated', { enemyId: 2, fortId: 1, boss: 'banditKing' });
      vfx.update(0.001, [], 0.901); vfx.update(0.001, [], 0.902); // (its frame drawn, then gone)
      expect(strokes.some(s => s.life && s.id === 2 && ['slam', 'skid', 'flash'].includes(s.type))).toBe(false);
      expect(flecks.some(f => f.life && f.owner === 2)).toBe(false);
      expect(flecks.filter(f => f.life && f.owner === -1).length).toBe(theirs);
    });
    it('draws no frozen cleaver on the results screen, and again after the next run starts', () => {
      const { bus, vfx, ribbons, stamps } = harness();
      const axe = { id: 6, pos: v3(0, 1, -4), vel: v3(1), owner: 'enemy' as const, spin: 0, stuck: false, kind: 'cleaver' as const };
      vfx.update(0.02, [], 1, [axe]); expect(ribbons.count).toBe(5);
      bus.emit('runEnd', { result: 'dead', rank: null } as unknown as GameEvents['runEnd']);
      for (let i = 0; i < 3; i++) { vfx.update(0.02, [], 1.02 + i * 0.02, [axe]); expect(ribbons.count + stamps.count).toBe(0); }
      bus.emit('runStart', {} as GameEvents['runStart']);
      vfx.update(0.02, [], 1.2, [axe]); expect(ribbons.count).toBe(5);
    });
    it('flares red-ink bristles once he is enraged (phase 3), until the fight ends', () => {
      const { bus, vfx, stamps } = harness(); engage(bus);
      const params = stamps.geometry.getAttribute('params');
      const bristles = () => Array.from({ length: stamps.count }, (_, i) => params.getY(i)).filter(t => t === Stamp.Brush).length;
      vfx.update(0.016, [king('idle', -8)], 0.1); expect(bristles()).toBe(0);
      bus.emit('bossPhase', { enemyId: 2, fortId: 1, phase: 2, boss: 'banditKing' });
      vfx.update(0.016, [king('idle', -8)], 0.2); expect(bristles()).toBe(0);
      bus.emit('bossPhase', { enemyId: 2, fortId: 1, phase: 3, boss: 'banditKing' });
      vfx.update(0.016, [king('idle', -8)], 0.3); expect(bristles()).toBeGreaterThan(15);
      bus.emit('bossDefeated', { enemyId: 2, fortId: 1, boss: 'banditKing' });
      vfx.update(0.016, [king('idle', -8)], 0.4); // (its frame drawn)
      vfx.update(0.016, [king('idle', -8)], 0.416); expect(bristles()).toBe(0);
    });
  });
  it('projects a charging boss’s dust on both sides of a head-on approach', () => {
    const { bus, vfx, stamps } = harness();
    const king = windup('shogun'); king.boss = 'banditKing'; king.pos = v3(0, 0, -6);
    bus.emit('bossEngaged', { enemyId: king.id, boss: king.boss, name: 'The Bandit King', fortId: 1 });
    king.pos.z = -8; vfx.update(1 / 60, [king], 0.9);
    king.anim = 'rush'; king.pos.z = -6;
    vfx.update(1 / 60, [king], 1);
    const dust: number[] = [], transform = new T.Matrix4();
    for (let i = 0; i < stamps.count; i++) if (stamps.geometry.getAttribute('params').getY(i) === Stamp.Mist) {
      stamps.getMatrixAt(i, transform); dust.push(transform.elements[12]);
    }
    expect(Math.min(...dust)).toBeLessThan(-0.48); expect(Math.max(...dust)).toBeGreaterThan(0.48);
  });
  it('sustains Berserk spray from live snapshots, freezes with simulation time and stops on the first inactive frame', () => {
    const { vfx, stamps, ribbons, bus } = harness(), player = runner('idle', 0);
    player.berserk = true;
    vfx.update(0.01, [player], 0); expect(stamps.count).toBeGreaterThan(60); expect(ribbons.count).toBe(6);
    const first = new T.Matrix4(), second = new T.Matrix4(); stamps.getMatrixAt(7, first);
    vfx.update(0.8, [player], 0); stamps.getMatrixAt(7, second); expect(second.equals(first)).toBe(true);
    player.pos.x = 2; vfx.update(0.01, [player], 4.98); stamps.getMatrixAt(7, second);
    expect(second.elements[12] - first.elements[12]).toBeGreaterThan(1);
    // The first inactive frame: the spray stops at once, and only the end burst (two rings, no spray) marks it.
    player.berserk = false; vfx.update(0.02, [player], 5); expect(stamps.count).toBe(0); expect(ribbons.count).toBe(2);
    vfx.update(0.4, [player], 5.4); expect(stamps.count + ribbons.count).toBe(0);
    player.berserk = true; vfx.update(0.01, [player], 6); bus.emit('playerRespawn', { pos });
    expect(stamps.count + ribbons.count).toBe(0);
  });
  it('draws the Phase veil, breaks once at the new position, never repeats on reset', () => {
    const { vfx, bus, stamps, drops, ribbons } = harness(), player = runner('idle', 0);
    player.phased = true; vfx.update(0.01, [player], 0.2);
    expect(stamps.count).toBeGreaterThan(40); expect(drops.count + ribbons.count).toBe(0);
    player.pos.x = 2; player.phased = false; vfx.update(0.01, [player], 0.21);
    expect(ribbons.count).toBe(1); expect(drops.count).toBeGreaterThan(20);
    const m = new T.Matrix4(); ribbons.getMatrixAt(0, m); expect(m.elements[12]).toBeCloseTo(2);
    vfx.update(1, [player], 1.21); expect(stamps.count + ribbons.count + drops.count).toBe(0);
    player.phased = true; vfx.update(0.01, [player], 2); bus.emit('runStart', { at: 0 });
    player.phased = false; vfx.update(0.01, [player], 0); expect(ribbons.count + drops.count).toBe(0);
  });
  it('bursts player Fire at impact, even if the bolt never reached a snapshot, not at cast or on boss impact', () => {
    const { vfx, bus, ribbons } = harness(), player = runner('idle', 0);
    vfx.update(0, [player], 0);
    const impact = { pos: v3(1, 1, -6), projectileId: 7, onEntity: true, normal: up };
    const bolt = { pos: player.pos, ownerId: 1, projectileId: 7, vel: up, kind: 'fireBolt' as const };
    bus.emit('abilityUsed', { ownerId: 1, id: 'fire', pos: player.pos, dir: up });
    vfx.update(0.1, [player], 0.1); expect(ribbons.count).toBe(0);
    bus.emit('throw', bolt); bus.emit('projectileImpact', impact);
    vfx.update(0.05, [player], 0.15); expect(ribbons.count).toBe(3);
    const m = new T.Matrix4(), axis = new T.Vector3(); ribbons.getMatrixAt(0, m);
    expect(m.elements[12]).toBeCloseTo(1); expect(axis.setFromMatrixColumn(m, 0).length()).toBeLessThan(2);
    // Near the end its rendered edge (the shader's swell included) reaches out to, never past, 3.5 m.
    vfx.update(0.32, [player], 0.47); ribbons.getMatrixAt(0, m);
    const edge = axis.setFromMatrixColumn(m, 0).length() * (1 + 0.18 * 1.44 * 0.038);
    expect(edge).toBeGreaterThan(3.3); expect(edge).toBeLessThanOrEqual(3.5);
    bus.emit('throw', { ...bolt, ownerId: 2 }); bus.emit('projectileImpact', impact);
    vfx.update(0.1, [player], 0.57); expect(ribbons.count).toBe(0);
  });
  it('routes a player step through the ink swipe, not an enemy portal warning', () => {
    const { bus, vfx, ribbons, stamps } = harness();
    const player = runner('idle', 0);
    bus.emit('abilityUsed', { id: 'phase', ownerId: 1, pos: player.pos, dir: up });
    bus.emit('teleport', { actorId: 1, phase: 'appear', from: pos, to: player.pos, duration: 0.3 });
    vfx.update(0.12, [player], 0.12); expect(ribbons.count).toBe(1);
    const tile = stamps.geometry.getAttribute('params');
    for (let i = 0; i < stamps.count; i++) expect(tile.getY(i)).not.toBe(Stamp.Star);
  });
});

describe('motion ink', () => {
  it('fades in only above run, protects the middle and near shoulder, then fades to clear', () => {
    const { vfx, camera, ctx } = harness();
    camera.aspect = 16 / 9; camera.updateProjectionMatrix();
    camera.position.y = 1.7 * 0.78; camera.updateMatrixWorld();
    const extents: number[] = [], alphas: number[] = [];
    let center = 0, angle = 0;
    ctx.translate = x => { center = x; };
    ctx.rotate = radians => { angle = radians; };
    ctx.drawImage = (...args: unknown[]) => {
      const half = (Math.abs(Number(args[7]) * Math.cos(angle)) + Math.abs(Number(args[8]) * Math.sin(angle))) / 2;
      extents.push(center - half, center + half); alphas.push(ctx.globalAlpha);
    };
    function frame(t: number, speed: number, x = 0) {
      extents.length = alphas.length = 0;
      const player = runner('run', speed); player.pos.x = x;
      vfx.update(0.05, [player], t); vfx.drawScreen(ctx, 1280, 720, t, vi.fn());
      return Math.max(0, ...alphas);
    }
    expect(frame(0.05, 8.5)).toBe(0);
    const start = frame(0.1, 12.5), full = frame(0.45, 12.5);
    expect(start).toBeGreaterThan(0); expect(full).toBeGreaterThan(start);
    expect(extents.some(x => x < 640)).toBe(true); expect(extents.some(x => x > 640)).toBe(true);
    // Tangent projection of the scarf guard at 6.5 m, not just stroke centres.
    const radius = 360 * camera.projectionMatrix.elements[5] * 3.55 / Math.sqrt(6.5 ** 2 - 3.55 ** 2);
    expect(extents.every(x => Math.abs(640 - x) > radius)).toBe(true);
    expect(frame(0.5, 12.5, 3)).toBeGreaterThan(0);
    expect(extents.every(x => x < 640)).toBe(true);
    const coast = frame(0.6, 0);
    expect(coast).toBeGreaterThan(0); expect(coast).toBeLessThan(full);
    expect(frame(1.3, 0)).toBe(0);
  });

  it('suppresses all peripheral paint during the close 2.95 m rightward sprint', () => {
    const { vfx, camera, ctx } = harness(), rig = new ThirdPersonCamera();
    const player = runner('sprint', 12.5); player.vel = v3(-12.5, 0, 0);
    rig.distance = 2.95; rig.pitch = -0.42; rig.snap(player.pos, 0);
    camera.aspect = 16 / 9; camera.fov = rig.fov; camera.updateProjectionMatrix();
    const draw = vi.fn(); ctx.drawImage = draw;
    for (let frame = 1; frame <= 60; frame++) {
      player.pos.x -= 12.5 / 60; rig.follow(player.pos, 1 / 60, null);
      camera.position.copy(rig.position); camera.lookAt(new T.Vector3().copy(rig.target)); camera.updateMatrixWorld();
      vfx.update(1 / 60, [player], frame / 60); vfx.drawScreen(ctx, 1280, 720, frame / 60, vi.fn());
    }
    expect(draw).not.toHaveBeenCalled();
  });

  it('kicks once on sprint entry, less on each footfall, and not on airborne acceleration', () => {
    const { vfx, bus, drops } = harness();
    const player = runner('sprint', 12.5);
    vfx.update(0.02, [player], 0.02);
    const start = drops.count;
    vfx.update(0.02, [player], 0.04); expect(drops.count).toBe(start);
    bus.emit('footstep', { id: 1, pos: player.pos, run: true, surface: 'terrain' });
    vfx.update(0.02, [player], 0.06);
    expect(drops.count).toBeGreaterThan(start); expect(drops.count).toBeLessThan(2 * start);
    const m = new T.Matrix4();
    for (let i = 0; i < drops.count; i++) {
      drops.getMatrixAt(i, m); expect(m.elements[14]).toBeGreaterThan(player.pos.z);
    }
    bus.emit('playerRespawn', { pos });
    vfx.update(0.02, [runner('fall', 12.5, false)], 0.08); expect(drops.count).toBe(0);
  });

  it.each(['skid', 'idle', 'run'] as const)('leaves one skid along incoming travel on braking to %s', anim => {
    const { vfx, scene } = harness();
    const decals = scene.getObjectByName('Ink decals') as T.InstancedMesh;
    vfx.update(0.02, [runner('sprint', 12.5)], 0.02);
    const cut = runner(anim, anim === 'idle' ? 0 : anim === 'run' ? -12.5 : 11.8);
    vfx.update(0.02, [cut], 0.04); expect(decals.count).toBe(3);
    const m = new T.Matrix4(); decals.getMatrixAt(0, m);
    expect(m.elements[2]).toBeLessThan(-1);
    vfx.update(0.02, [cut], 0.06); expect(decals.count).toBe(3);
    vfx.update(0.6, [], 0.66); expect(decals.count).toBe(0);
  });

  it.each([false, true])('launches a rearward dodge fan at the right height (air: %s)', air => {
    const { bus, vfx, drops } = harness();
    bus.emit('dodge', { id: 1, pos, dir: v3(1, 0, 0), air });
    vfx.update(0, [], 0); // launch only, before the moving afterimage
    expect(drops.count).toBeGreaterThan(0);
    const m = new T.Matrix4();
    for (let i = 0; i < drops.count; i++) {
      drops.getMatrixAt(i, m);
      expect(m.elements[12]).toBeLessThan(pos.x);
      expect(m.elements[13] - pos.y > 0.4).toBe(air);
    }
  });

  it('casts a larger ring for faster falls and for forward momentum', () => {
    function radius(impact: number, speed: number) {
      const { vfx, bus, ribbons } = harness();
      vfx.update(0.02, [runner('fall', speed, false)], 0.02);
      bus.emit('land', { id: 1, pos, impact }); vfx.update(0.12, [], 0.14);
      const m = new T.Matrix4(); ribbons.getMatrixAt(0, m);
      return m.elements[0];
    }
    const short = radius(6, 0);
    expect(radius(6, 12.5)).toBeGreaterThan(short); expect(radius(16, 0)).toBeGreaterThan(short * 2);
  });

  it('keeps one entry splash whether the first skim step is batched with entry or not', () => {
    function entry(batched: boolean, anim: CharacterView['anim']) {
      const { vfx, bus, drops, ribbons } = harness();
      const player = runner(anim, 12);
      vfx.update(0, [runner('fall', 12, false)], 0);
      bus.emit('splash', { pos, size: 1 });
      if (!batched) vfx.update(1 / 60, [player], 1 / 60);
      bus.emit('footstep', { id: 1, pos, run: true, surface: 'water' });
      bus.emit('splash', { pos: v3(pos.x, 0, pos.z), size: 0.65 });
      vfx.update((batched ? 2 : 1) / 60, [player], 2 / 60);
      return { rings: ribbons.count, drops: drops.count };
    }
    const single = entry(false, 'waterSkim');
    expect(single.rings).toBe(2); expect(entry(true, 'waterSkim')).toEqual(single);
    expect(entry(true, 'swim').rings).toBe(4);
  });

  it('spaces paired wake strokes by travel, not frames or duplicate water events', () => {
    const { vfx, bus, scene, drops, ribbons } = harness();
    const decals = scene.getObjectByName('Ink decals') as T.InstancedMesh;
    const skim = runner('waterSkim', 12);
    vfx.update(0.08, [skim], 0.08); expect(decals.count).toBe(8);
    const count = drops.count;
    bus.emit('footstep', { id: 1, pos, run: true, surface: 'water' });
    bus.emit('splash', { pos, size: 1 }); vfx.update(0, [skim], 0.08);
    expect(drops.count).toBe(count); expect(ribbons.count).toBe(0);
    bus.emit('splash', { pos, size: 1 }); vfx.update(0, [skim], 0.08);
    expect(ribbons.count).toBeGreaterThan(0);
    bus.emit('playerRespawn', { pos });
    for (let i = 1; i <= 4; i++) vfx.update(0.02, [skim], 0.02 * i);
    expect(decals.count).toBe(8); expect(drops.count).toBe(count);
    vfx.update(0.5, [runner('swim', 3, false)], 0.58);
    expect(decals.count + drops.count).toBe(0);
  });
});

describe('player entrance and heavy samurai', () => {
  describe('a safety return (playerReturned)', () => {
    const seals = (stamps: T.InstancedMesh) => {
      const params = stamps.geometry.getAttribute('params'); let n = 0;
      for (let i = 0; i < stamps.count; i++) if (params.getY(i) === Stamp.Seal) n++;
      return n;
    };
    const run = (reason: 'water' | 'hazard' | 'unstuck') => {
      const { bus, vfx, stamps, drops } = harness();
      const at = v3(0, 0, -6);
      vfx.update(0, [], 0);
      bus.emit('playerReturned', { pos: at, reason });
      at.x = 20; // the swipe stays at the event position
      vfx.update(0.1, [], 0.1);
      const m = new T.Matrix4(), params = stamps.geometry.getAttribute('params'), xs: number[] = [];
      for (let i = 0; i < stamps.count; i++) { stamps.getMatrixAt(i, m); xs.push(Math.round(m.elements[12] * 100) / 100, params.getY(i)); }
      const one = seals(stamps);
      vfx.update(0.4, [], 0.5); // past its 0.45 s swipe: only flecks
      expect(seals(stamps)).toBe(0);
      vfx.update(0.8, [], 1.3);
      return { xs, one, left: stamps.count + drops.count };
    };
    it('draws one short ink swipe at its position, then clears (water, hazard and unstuck alike)', () => {
      const water = run('water');
      expect(water.one).toBe(1); expect(water.left).toBe(0);
      for (let i = 0; i < water.xs.length; i += 2) if (water.xs[i + 1] === Stamp.Seal || water.xs[i + 1] === Stamp.Rise) expect(Math.abs(water.xs[i])).toBeLessThan(0.6);
      expect(run('hazard')).toEqual(water); expect(run('unstuck')).toEqual(water);
    });
    it('a death ends it at once: no swipe, no splash or flecks of it through the death beat; the respawn draws its own', () => {
      const { bus, vfx, stamps, drops } = harness();
      const him = runner('idle', 0); him.pos = v3(5, 0, -6);
      vfx.update(0, [him], 0);
      bus.emit('playerReturned', { pos: v3(0, 0, -6), reason: 'hazard' });
      vfx.update(0.1, [him], 0.1);
      expect(seals(stamps)).toBe(1); expect(drops.count).toBeGreaterThan(5);
      bus.emit('playerDied', {} as GameEvents['playerDied']);
      vfx.update(0.02, [], 0.12);
      expect(seals(stamps)).toBe(0); expect(stamps.count + drops.count).toBe(0);
      // The respawn's own entrance still plays.
      bus.emit('playerSpawn', { pos: v3(0, 0, -6), yaw: 0, duration: 0.85, reason: 'respawn' });
      vfx.update(0.1, [], 0.22);
      expect(seals(stamps)).toBe(1);
    });
    it('splashes ink where he stood when he was moved, and reuses its pool however often it fires', () => {
      const { bus, vfx, drops, stamps } = harness();
      const near = (x: number) => { const m = new T.Matrix4(); let n = 0; for (let i = 0; i < drops.count; i++) { drops.getMatrixAt(i, m); if (Math.abs(m.elements[12] - x) < 1.5) n++; } return n; };
      const him = runner('idle', 0); him.pos = v3(5, 0, -6);
      vfx.update(0, [him], 0);
      bus.emit('playerReturned', { pos: v3(0, 0, -6), reason: 'unstuck' });
      vfx.update(0.05, [him], 0.05);
      expect(near(5)).toBeGreaterThan(5);
      // Returned onto the spot he already stands on: no splash — exactly the drops of the same return with no view of him.
      const returnDrops = (views: CharacterView[]) => {
        const h = harness(); h.vfx.update(0, views, 0);
        h.bus.emit('playerReturned', { pos: v3(0.3, 0, -6), reason: 'water' }); h.vfx.update(0.05, views, 0.05);
        return h.drops.count;
      };
      const here = runner('idle', 0); here.pos = v3(0, 0, -6);
      expect(returnDrops([here])).toBe(returnDrops([]));
      const strokes = (vfx as unknown as { strokes: unknown[] }).strokes, size = strokes.length;
      for (let i = 0; i < 20; i++) { bus.emit('playerReturned', { pos: v3(0, 0, -6), reason: 'hazard' }); vfx.update(0.02, [him], 0.07 + i * 0.02); }
      expect(strokes.length).toBe(size); // the stroke pool, not new objects
      expect(seals(stamps)).toBe(1); // one swipe on screen: each return replaces the last
    });
  });
  it.each(['start', 'respawn'] as const)('splits a heroic upstroke on %s; no phantom cue, only flecks after the snap', reason => {
    const { bus, vfx, ctx, stamps, drops } = harness();
    const at = v3(0, 0, -6);
    if (reason === 'respawn') bus.emit('playerRespawn', { pos: at });
    bus.emit('playerSpawn', { pos: at, yaw: Math.PI, duration: 0.85, reason });
    at.x = 20; // the swipe stays at the event position
    vfx.update(0, [], 0); vfx.update(0.05, [], 0.24);
    const m = new T.Matrix4(), params = stamps.geometry.getAttribute('params');
    expect(params.getY(1)).toBe(Stamp.Seal); expect(params.getY(2)).toBe(Stamp.Rise);
    stamps.getMatrixAt(2, m); expect(Math.abs(m.elements[12])).toBeLessThan(0.2);
    expect(m.elements[5]).toBeGreaterThan(3);
    const translate = vi.fn(); ctx.translate = translate;
    vfx.drawScreen(ctx, 1120, 660, 0.24, vi.fn()); expect(translate).not.toHaveBeenCalled();
    vfx.update(0.02, [], 0.53);
    stamps.getMatrixAt(2, m); expect(m.elements[12]).toBeLessThan(-0.6);
    stamps.getMatrixAt(4, m); expect(m.elements[12]).toBeGreaterThan(0.6);
    vfx.update(0.5, [], 0.53); expect(stamps.count).toBeGreaterThan(0);
    vfx.update(0.01, [], 0.86); expect(drops.count).toBeGreaterThan(30);
    for (let i = 0; i < stamps.count; i++) expect(params.getY(i)).toBe(Stamp.Brush);
    vfx.update(0.8, [], 1.66); expect(stamps.count + drops.count).toBe(0);
  });

  it.each(['slash', 'sweep', 'slam', 'thrust'] as const)('widens the heavy %s and cancels when interrupted', kind => {
    const { bus, vfx, stamps } = harness();
    const actor = windup(), m = new T.Matrix4(); actor.pos = v3(0, 0, -10); actor.telegraph = kind;
    bus.emit('enemyTelegraph', { enemyId: 2, pos: actor.pos, kind, duration: 1 });
    vfx.update(0, [actor], 0); vfx.update(0.1, [actor], 0.75);
    stamps.getMatrixAt(0, m); const ordinary = m.elements[0];
    // A heavy starts a new attack, not a continuation of the blade's tell.
    actor.ninjaClass = 'heavy';
    bus.emit('enemyTelegraph', { enemyId: 2, pos: actor.pos, kind, duration: 1 });
    vfx.update(0.1, [actor], 1.5);
    expect(stamps.count).toBe(5);
    stamps.getMatrixAt(0, m); expect(m.elements[0]).toBeGreaterThan(ordinary * 1.3);
    actor.anim = 'hurt'; actor.telegraph = undefined;
    vfx.update(0, [actor], 1.5); expect(stamps.count).toBe(0);
  });

  it('reserves the impact splash for the heavy attacker, not an ordinary heavy flag', () => {
    const { bus, vfx, stamps } = harness();
    const actor = windup();
    for (const ninjaClass of ['blade', 'heavy'] as const) {
      actor.ninjaClass = ninjaClass; vfx.update(0, [actor], 0);
      bus.emit('hit', { attackerId: 2, targetId: 1, pos: v3(0, 1, -5), damage: 2, heavy: true, killed: false, kind: 'enemySlash', dir: up });
      vfx.update(0.06, [actor], 0.06);
      const tiles = stamps.geometry.getAttribute('params');
      expect(Array.from({ length: stamps.count }, (_, i) => tiles.getY(i)).includes(Stamp.Spill)).toBe(ninjaClass === 'heavy');
      bus.emit('playerRespawn', { pos });
    }
  });
});

describe('phantoms and archers', () => {
  const from = v3(-2, 0, -4), to = v3(2, 0, -5);
  it('anchors the slash at the phase endpoint, freezes the tell with simulation time and bursts on exit', () => {
    const { vfx, bus, stamps, ribbons, drops } = harness();
    const m = new T.Matrix4();
    for (const phase of ['vanish', 'appear'] as const) {
      bus.emit('playerRespawn', { pos });
      bus.emit('teleport', { actorId: 2, phase, from, to, duration: 0.5 });
      vfx.update(0.2, [], 0.2);
      stamps.getMatrixAt(1, m);
      const point = phase === 'appear' ? to : from;
      expect(m.elements[12]).toBeCloseTo(point.x); expect(m.elements[14]).toBeCloseTo(point.z);
      vfx.update(0.6, [], 0.2); expect(ribbons.count).toBe(2);
      vfx.update(0.01, [], 0.51); expect(ribbons.count).toBe(0); expect(drops.count).toBeGreaterThan(20);
      vfx.update(0.6, [], 1.11); expect(drops.count + stamps.count).toBe(0);
    }
  });

  it.each(['appear', 'vanish'] as const)('cancels only the specified %s without a false exit burst', phase => {
    const { bus, vfx, ribbons, drops, ctx } = harness();
    const translate = vi.fn(); ctx.translate = translate;
    for (const actorId of [2, 3]) bus.emit('teleport', { actorId, phase, from, to, duration: 0.5 });
    vfx.update(0.06, [], 0.06); expect(ribbons.count).toBe(4);
    bus.emit('teleportCancelled', { actorId: 2, pos: from, reason: 'interrupted' });
    vfx.update(0, [], 0.06); expect(ribbons.count).toBe(2);
    bus.emit('teleportCancelled', { actorId: 3, pos: from, reason: 'noAppearPoint' });
    vfx.drawScreen(ctx, 1280, 720, 0.06, vi.fn()); expect(translate).not.toHaveBeenCalled();
    vfx.update(0.39, [], 0.45); expect(ribbons.count + drops.count).toBe(0);
    vfx.update(0.07, [], 0.52); expect(drops.count).toBe(0);
  });

  it.each([-1, 1])('points behind the camera without mirroring side %s, then clears on kill', side => {
    const { vfx, bus, ctx } = harness();
    const translate = vi.fn(); ctx.translate = translate;
    bus.emit('teleport', { actorId: 2, phase: 'appear', from, to: v3(side, 0, 8), duration: 0.5 });
    vfx.update(0.1, [], 0.1); vfx.drawScreen(ctx, 1280, 720, 0.1, vi.fn());
    const [x, y] = translate.mock.calls[0];
    expect(Math.sign(x - 640)).toBe(side); expect(y).toBeGreaterThan(480); expect(y).toBeLessThan(720 - 160);
    translate.mockClear();
    bus.emit('hit', { attackerId: 1, targetId: 2, pos, kind: 'swipe', dir: up, heavy: false, killed: true, damage: 1 });
    vfx.drawScreen(ctx, 1280, 720, 0.1, vi.fn()); expect(translate).not.toHaveBeenCalled();
  });

  it('turns a directly rearward threat down even with a little elevation', () => {
    const { vfx, bus, ctx } = harness();
    const translate = vi.fn(), rotate = vi.fn(); ctx.translate = translate; ctx.rotate = rotate;
    bus.emit('teleport', { actorId: 2, phase: 'appear', from, to: v3(0, 0, 8), duration: 0.5 });
    vfx.update(0.1, [], 0.1); vfx.drawScreen(ctx, 1120, 660, 0.1, vi.fn());
    const [x, y] = translate.mock.calls[0];
    expect(x).toBe(560); expect(y).toBeGreaterThan(425); expect(y).toBeLessThan(500);
    expect(rotate.mock.calls[0][0]).toBeCloseTo(Math.PI / 2);
  });

  it.each([-0.01, 0, 0.01])('keeps signed elevation at camera-space z=%s and reserves the HUD', z => {
    const { vfx, bus, ctx } = harness();
    const translate = vi.fn(), rotate = vi.fn(); ctx.translate = translate; ctx.rotate = rotate;
    for (const y of [3, -3, 0]) {
      translate.mockClear(); rotate.mockClear();
      bus.emit('teleport', { actorId: 2, phase: 'appear', from, to: v3(0, y - 1.05, z), duration: 0.5 });
      vfx.update(0, [], 0); vfx.drawScreen(ctx, 1120, 660, 0, vi.fn());
      const [px, py] = translate.mock.calls[0];
      expect(px).toBe(560);
      if (y > 0) expect(py).toBe(27);
      else { expect(py).toBeGreaterThan(425); expect(py).toBeLessThan(500); }
      expect(rotate.mock.calls[0][0]).toBeCloseTo(y > 0 ? -Math.PI / 2 : Math.PI / 2);
    }
  });

  it.each([0.18, 0.4, 0.85, 1.5, 3])('caps portal paint and burst at %s m without losing the eye', depth => {
    const { vfx, bus, camera, stamps, drops, ctx } = harness();
    camera.aspect = 1120 / 660; camera.updateProjectionMatrix();
    const translate = vi.fn(); ctx.translate = translate;
    bus.emit('teleport', { actorId: 2, phase: 'appear', from, to: v3(0, -1.05, -depth), duration: 0.5 });
    const m = new T.Matrix4(), zoom = camera.projectionMatrix.elements[5];
    for (let frame = 1; frame <= 41; frame++) {
      vfx.update(1 / 60, [], frame / 60);
      if (frame === 26) {
        vfx.drawScreen(ctx, 1120, 660, frame / 60, vi.fn());
        expect(translate).toHaveBeenCalledWith(560, 330); // projected glint, not an edge flick
        if (depth < 0.65) expect(stamps.count + drops.count).toBe(0);
        else {
          expect(stamps.count).toBeGreaterThanOrEqual(6);
          if (depth <= 1.5) expect(stamps.geometry.getAttribute('params').getX(2)).toBeLessThan(0.16);
        }
      }
      for (const mesh of [stamps, drops]) {
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, m);
          const z = -m.elements[14];
          const fraction = Math.max(Math.hypot(m.elements[0], m.elements[1]), Math.hypot(m.elements[4], m.elements[5])) * zoom / (2 * z);
          const seam = mesh === stamps && frame < 30 && i < 6;
          expect(z).toBeGreaterThanOrEqual(0.65);
          expect(fraction).toBeLessThanOrEqual(seam ? 0.62 : 0.13);
        }
      }
    }
  });

  it('prioritises an arrival even with 80 live awareness marks', () => {
    const { vfx, bus, stamps, ctx } = harness();
    for (let enemyId = 10; enemyId < 90; enemyId++) bus.emit('awareness', { enemyId, pos, level: 'alert' });
    bus.emit('teleport', { actorId: 2, phase: 'appear', from, to, duration: 0.5 });
    vfx.update(0.1, [], 0.1);
    const project = vi.fn(() => ({ x: 0, y: 0, visible: false }));
    vfx.drawScreen(ctx, 1120, 660, 0.1, project);
    expect(project).toHaveBeenCalledTimes(79); expect(stamps.count).toBeGreaterThanOrEqual(6);
  });

  it('attaches a drawn bow glint to the archer until release', () => {
    const { vfx, bus, stamps } = harness();
    const actor = windup(); actor.ninjaClass = 'archer'; actor.anim = 'bowDraw';
    bus.emit('enemyTelegraph', { enemyId: 2, pos, kind: 'throw', duration: 0.9 });
    vfx.update(0.1, [actor], 0.1); expect(stamps.count).toBe(3);
    actor.anim = 'bowRelease'; vfx.update(0, [actor], 0.1); expect(stamps.count).toBe(0);
  });

  it('expires an event-only arrow without snapshots', () => {
    const { vfx, bus, stamps } = harness();
    bus.emit('throw', { kind: 'arrow', projectileId: 32, ownerId: 3, pos: from, vel: v3(24, 0, -19) });
    vfx.update(0.1, [], 0.1); expect(stamps.count).toBe(1);
    vfx.update(0.1, [], 2.1); expect(stamps.count).toBe(0);
  });

  it.each(['stick', 'cut', 'despawn', 'embedded'])('tracks the actual falling arrow and removes its trail on %s', end => {
    const { bus, vfx, stamps, drops } = harness();
    const arrow = { kind: 'arrow', owner: 'enemy', pos: to, vel: v3(24, -7, -19), id: 31, spin: 0, stuck: false } as const;
    bus.emit('throw', { kind: 'arrow', projectileId: 31, ownerId: 3, pos: from, vel: v3(24, 0, -19) });
    vfx.update(0.01, [], 0, [arrow]); vfx.update(0.01, [], 2.1, [arrow]); expect(stamps.count).toBe(1);
    const m = new T.Matrix4(); stamps.getMatrixAt(0, m);
    expect(m.elements[13] + m.elements[1] / 2).toBeCloseTo(to.y);
    expect(m.elements[12] + m.elements[0] / 2).toBeCloseTo(to.x);
    if (end === 'cut') bus.emit('deflect', { attackerId: 1, targetId: 31, pos: to });
    if (end === 'stick') bus.emit('projectileImpact', { projectileId: 31, normal: up, pos: to, onEntity: false });
    vfx.update(0.02, [], 2.12, end === 'embedded' ? [{ ...arrow, vel: v3(0, -0.001, 0), stuck: true }] : []);
    const tiles = stamps.geometry.getAttribute('params');
    const types = Array.from({ length: stamps.count }, (_, i) => tiles.getY(i));
    if (end === 'cut') { expect(types).toContain(Stamp.Star); expect(types).toContain(Stamp.Brush); }
    if (end === 'stick') { expect(types).toContain(Stamp.Mist); expect(types).not.toContain(Stamp.Star); }
    if (end === 'despawn' || end === 'embedded') expect(stamps.count + drops.count).toBe(0);
    vfx.update(0.7, [], 2.82, []); expect(stamps.count + drops.count).toBe(0);
  });
});

describe('dive and combo timing', () => {
  it('anchors the ring on the predicted slope and the tail on the moving diver, then lands at the corrected position', () => {
    const { bus, vfx, ribbons, stamps } = harness(), m = new T.Matrix4();
    const player = runner('dropAttack', 0, false); player.pos.y = 6;
    const predicted = v3(1, 0, -6), normal = v3(0, 0.8, 0.6);
    vfx.setGroundSampler(() => ({ y: 0, normal }));
    bus.emit('dropStart', { ownerId: 1, from: player.pos, to: predicted, radius: 2.4, duration: 0.4 });
    predicted.x = 80; player.pos.y = 4; vfx.update(0.1, [player], 0.1);
    expect(ribbons.count).toBe(3); ribbons.getMatrixAt(0, m);
    expect(m.elements[12]).toBe(1);
    expect(new T.Vector3().setFromMatrixColumn(m, 0).length()).toBeCloseTo(2.4);
    expect(new T.Vector3().setFromMatrixColumn(m, 2).normalize().dot(normal)).toBeCloseTo(1);
    stamps.getMatrixAt(0, m); const firstY = m.elements[13];
    player.pos.y = 1; vfx.update(0.5, [player], 0.1); // simulation frozen
    expect(ribbons.count).toBe(3); stamps.getMatrixAt(0, m); expect(m.elements[13]).toBeLessThan(firstY);
    bus.emit('dropImpact', { ownerId: 1, pos: v3(2, 0, -6), radius: 2.4, height: 6, hit: true });
    vfx.update(0.04, [player], 0.14); expect(ribbons.count).toBe(4);
    ribbons.getMatrixAt(0, m); expect(m.elements[12]).toBe(2);
    vfx.update(0.7, [], 0.84); expect(ribbons.count + stamps.count).toBe(0);
  });

  it('scales the shock front and spray with height, keeping a miss smaller and dry', () => {
    const { bus, vfx, ribbons, drops } = harness(), m = new T.Matrix4();
    function land(height: number, hit: boolean) {
      bus.emit('playerRespawn', { pos });
      bus.emit('dropImpact', { ownerId: 1, pos: v3(0, 0, -6), radius: 2.4, height, hit });
      vfx.update(0.1, [], 0.1); ribbons.getMatrixAt(0, m);
      return { lift: m.elements[9], width: m.elements[0] ** 2 + m.elements[2] ** 2, spray: drops.count, fronts: ribbons.count };
    }
    const high = land(10, true), low = land(2.5, true), miss = land(10, false);
    expect(high.lift).toBeGreaterThan(low.lift); expect(high.spray).toBeGreaterThan(low.spray);
    expect(miss.width).toBeLessThan(high.width); expect(miss.fronts).toBeLessThan(high.fronts);
    expect(miss.spray).toBeLessThan(high.spray);
  });

  it('holds the glint on the owner through hit-stop, expires on sim time and consumes on a timed swipe', () => {
    const { bus, vfx, stamps, ribbons } = harness(), m = new T.Matrix4();
    const player = runner('swipe', 0), open = () => bus.emit('swipeWindow', { ownerId: 1, duration: 0.12 });
    open(); vfx.update(0.03, [player], 0.03); expect(stamps.count).toBe(4);
    player.pos.x = 2; vfx.update(0.4, [player], 0.03); stamps.getMatrixAt(0, m);
    expect(stamps.count).toBe(4); expect(m.elements[12]).toBeCloseTo(2.54);
    vfx.update(0.1, [player], 0.13); expect(stamps.count).toBe(0);
    open(); bus.emit('swipe', { ownerId: 1, pos, dir: v3(0, 0, -1), planeNormal: up, arc: 3, radius: 2, comboIndex: 1, air: false, timed: true });
    vfx.update(0.02, [player], 0.15);
    const tiles = stamps.geometry.getAttribute('params');
    for (let i = 0; i < stamps.count; i++) expect(tiles.getY(i)).not.toBe(Stamp.Star);
    const edge = new T.Color(); ribbons.getColorAt(1, edge); expect(edge.r).toBeGreaterThan(edge.b);
  });
});

describe('InkVfx', () => {
  it('aligns ribbons to the attack plane and reverses consecutive sweeps', () => {
    const { bus, vfx, ribbons } = harness();
    for (let comboIndex = 0; comboIndex < 2; comboIndex++) {
      bus.emit('swipe', { ownerId: 1, pos, dir: up, planeNormal: v3(0, 0, 1), radius: 2, arc: 3, comboIndex, air: true });
    }
    vfx.update(0.11, [], 0.11);
    const matrix = new T.Matrix4(); ribbons.getMatrixAt(0, matrix);
    expect(new T.Vector3().setFromMatrixPosition(matrix)).toMatchObject(pos);
    expect(new T.Vector3().setFromMatrixColumn(matrix, 2).normalize().z).toBeCloseTo(1, 12);
    const args = ribbons.geometry.getAttribute('params');
    expect(args.getZ(0)).toBe(3); expect(args.getZ(ribbons.count / 2)).toBe(-3);
    vfx.update(1, [], 1.11); expect(ribbons.count).toBe(0);
  });

  it('keeps one wet core per swipe through active frames and a fading tail during recovery', () => {
    const { bus, vfx, ribbons } = harness();
    for (const [comboIndex, air] of [[0, false], [2, false], [0, true]] as const) {
      bus.emit('swipe', { ownerId: 1, pos, dir: v3(0, 0, 1), planeNormal: up, radius: 2, arc: 3, comboIndex, air });
    }
    const args = ribbons.geometry.getAttribute('params');
    const cores = () => Array.from({ length: ribbons.count }, (_, i) => i).filter(i => args.getW(i) < 0);
    vfx.update(0.14, [], 0.14);
    const [first, third, air] = cores();
    expect(cores()).toHaveLength(3);
    expect(args.getX(first)).toBe(1);
    expect(Math.abs(args.getW(third))).toBeGreaterThan(Math.abs(args.getW(first)));
    expect(Math.abs(args.getW(air))).toBeGreaterThan(Math.abs(args.getW(first)));
    vfx.update(0.11, [], 0.25);
    expect(cores()).toEqual([first, third, air]);
    expect(args.getX(first)).toBeGreaterThan(0); expect(args.getX(first)).toBeLessThan(1);
    vfx.update(0.15, [], 0.4); expect(ribbons.count).toBe(0);
  });

  it('sweeps a closed cross section and casts ballistic drops independent of the camera', () => {
    const { bus, vfx, ribbons, drops, camera } = harness();
    const p = ribbons.geometry.getAttribute('position');
    const points = new T.Box3();
    for (let i = 0; i < p.count; i++) {
      if (p.getX(i) === 0.5) points.expandByPoint(new T.Vector3().fromBufferAttribute(p, i));
    }
    expect(points.max.z - points.min.z).toBeGreaterThan(0.5);
    // First/last rows are coincident: no open seam. Caps converge to single points.
    const row = (ribbons.geometry as T.PlaneGeometry).parameters.widthSegments + 1;
    for (let i = 0; i < row; i++) {
      const end = p.count - row + i;
      expect(p.getY(i)).toBeCloseTo(p.getY(end), 6);
      expect(p.getZ(i)).toBeCloseTo(p.getZ(end), 6);
    }
    for (let i = 0; i < p.count; i += row) {
      for (const j of [i, i + row - 1]) expect(Math.hypot(p.getY(j), p.getZ(j))).toBeLessThan(1e-6);
    }
    expect(drops.geometry.type).toBe('SphereGeometry');
    for (const mesh of [drops, ribbons]) {
      expect(mesh.material).toMatchObject([{ transparent: false, depthWrite: true }, { transparent: true, depthWrite: false }]);
    }
    bus.emit('chargeRelease', { pos, ownerId: 1, radius: 2, charge: 1 });
    // The initial dirt burst precedes the wave. Follow the last droplet off the crest.
    vfx.update(0.14, [], 0.14);
    expect(drops.count).toBeGreaterThan(86);
    const m = new T.Matrix4(), frozen = new T.Matrix4();
    drops.getMatrixAt(drops.count - 1, m); const y0 = m.elements[13];
    camera.rotation.set(0.25, 1.1, -0.25); vfx.update(0, [], 0.14);
    drops.getMatrixAt(drops.count - 1, frozen); expect(frozen.equals(m)).toBe(true);
    vfx.update(0.04, [], 0.18); drops.getMatrixAt(drops.count - 1, m); const y1 = m.elements[13];
    vfx.update(0.04, [], 0.22); drops.getMatrixAt(drops.count - 1, m);
    expect(m.elements[13] - 2 * y1 + y0).toBeCloseTo(-18 * 0.04 ** 2);
  });

  it('removes an eliminated actor’s mark, tell and charge even when its next view is missing', () => {
    const { bus, vfx, ribbons, stamps, ctx } = harness();
    bus.emit('awareness', { enemyId: 2, pos, level: 'alert' });
    bus.emit('enemyTelegraph', { enemyId: 2, pos, kind: 'slash', duration: 1.3 });
    bus.emit('chargeStart', { ownerId: 2, pos });
    bus.emit('hit', { attackerId: 1, targetId: 2, pos, damage: 3, kind: 'swipe', dir: up, killed: true, heavy: true });
    vfx.update(0.01, [], 0.01);
    const project = vi.fn(); vfx.drawScreen(ctx, 640, 480, 0.01, project);
    expect(project).not.toHaveBeenCalled(); expect(ribbons.count).toBe(0);
    vfx.update(0.61, [], 0.62); expect(stamps.count).toBe(0);
  });

  it('follows a moving charge, cancels an interrupted one, and resets without leaking resources', () => {
    const { bus, vfx, scene, ribbons, stamps } = harness();
    const owner = { id: 1, pos, hp: 5, anim: 'chargeWindup', charge: 0.61 } as CharacterView;
    bus.emit('chargeStart', { ownerId: 1, pos: v3() });
    vfx.update(0.21, [owner], 0.21);
    const m = new T.Matrix4(); ribbons.getMatrixAt(0, m); expect(m.elements[12]).toBe(pos.x);
    owner.anim = 'hurt'; vfx.update(0.02, [owner], 0.23); expect(ribbons.count).toBe(0);
    bus.emit('shake', { trauma: 5 }); vfx.update(0.01, [], 0.24);
    expect(vfx.shakeOffset().x).not.toBe(0); bus.emit('playerRespawn', { pos });
    expect(vfx.shakeOffset()).toMatchObject(v3()); expect(stamps.count).toBe(0);
    vfx.init(scene, new T.PerspectiveCamera()); expect(scene.children).toHaveLength(9); // four ink batches, cut marks, snow, pollen, low fire and the cage
    expect(scene.getObjectByName('Fire cage')?.visible).toBe(false);
    vfx.dispose(); expect(scene.children).toHaveLength(0);
  });

  it('keeps the release origin and lays rings and earlier decals tangent to a slope', () => {
    const { bus, vfx, scene, ribbons, stamps } = harness();
    const decals = scene.getObjectByName('Ink decals') as T.InstancedMesh;
    expect(decals.renderOrder).toBeLessThan(ribbons.renderOrder);
    expect(ribbons.renderOrder).toBeLessThan(stamps.renderOrder);
    const n = new T.Vector3(-0.6, 0.8, 0);
    const sample = vi.fn(() => ({ y: 1.75, normal: n }));
    vfx.setGroundSampler(sample);
    vfx.update(0, [{ id: 2, grounded: true, pos: v3(0, 0, 0) } as CharacterView], 0);
    bus.emit('chargeRelease', { ownerId: 2, pos, radius: 3, charge: 1 });
    bus.emit('hit', { targetId: 2, attackerId: 1, pos, damage: 1, dir: up, heavy: false, killed: false, kind: 'swipe' });
    expect(sample).toHaveBeenCalledWith(pos.x, pos.z, pos.y);
    const m = new T.Matrix4();
    for (const time of [0.05, 0.1]) {
      vfx.update(0.05, [], time);
      for (const batch of [decals, ribbons]) {
        batch.getMatrixAt(0, m);
        const origin = new T.Vector3(pos.x, batch === decals ? 1.75 : pos.y, pos.z);
        const delta = new T.Vector3().setFromMatrixPosition(m).sub(origin);
        expect(delta.normalize().dot(n)).toBeCloseTo(1);
        for (let i = 0; i < 2; i++) expect(new T.Vector3().setFromMatrixColumn(m, i).dot(n)).toBeCloseTo(0);
      }
    }
    expect(sample).toHaveBeenCalledTimes(2);
    bus.emit('playerRespawn', { pos }); expect(decals.count).toBe(0);
  });

  it('runs projectile travel and warnings on the simulation clock at half speed and hit-stop', () => {
    const { bus, vfx, stamps } = harness();
    const actors = [windup()];
    vfx.update(0, actors, 20);
    bus.emit('throw', { ownerId: 1, pos, vel: v3(10, 0, 0), projectileId: 3 });
    bus.emit('enemyTelegraph', { enemyId: 2, pos, kind: 'slash', duration: 0.3 });
    const m = new T.Matrix4();
    for (const dt of [0.4, 0.6]) {
      vfx.update(dt, actors, 20.2);
      expect(stamps.count).toBe(3);
      stamps.getMatrixAt(0, m);
      expect(m.elements[12] + m.elements[0] / 2).toBeCloseTo(pos.x + 2);
    }
    vfx.update(0.22, actors, 20.31); expect(stamps.count).toBe(3); // the frame its strike is due: held (the Lead's hold)
    vfx.update(0.09, actors, 20.40); expect(stamps.count).toBe(3); // this frame carries a tick past its duration: still held
    vfx.update(0.05, actors, 20.45); expect(stamps.count).toBe(1); // past the fallback
    vfx.update(0.54, actors, 20.85); expect(stamps.count).toBe(0);
  });

  it('snaps the blade seal at one quarter, holds through a light hit and through the frame its strike lands, then yields', () => {
    const { bus, vfx, stamps } = harness();
    const a = windup(); a.pos = v3(0, 0, -7); a.telegraph = 'slash'; a.animProgress = 0.249;
    const tiles = () => Array.from({ length: stamps.count }, (_, i) => stamps.geometry.getAttribute('params').getY(i));
    bus.emit('enemyTelegraph', { enemyId: a.id, pos: a.pos, kind: 'slash', duration: 0.42 });
    vfx.update(0.2, [a], 0.2); // sim clock ahead of the render pose
    expect(tiles()).toEqual([Stamp.Star, Stamp.Star]);
    a.animProgress = 0.25;
    vfx.update(0, [a], 0.2);
    const locked = [Stamp.Seal, Stamp.Seal, Stamp.Star, Stamp.Star];
    expect(tiles()).toEqual(locked);
    const snap = new T.Matrix4(), held = new T.Matrix4(); stamps.getMatrixAt(0, snap);
    bus.emit('hit', { attackerId: 1, targetId: a.id, pos: a.pos, damage: 1, kind: 'swipe', dir: up, killed: false, heavy: false });
    vfx.update(0.61, [a], 0.2); stamps.getMatrixAt(tiles().indexOf(Stamp.Seal), held);
    // The light hit's own ink mark (Mist bloom, Brush strokes) also holds through hit-stop.
    // Everything else is exactly the locked seal and its glints.
    expect(held.equals(snap)).toBe(true);
    expect(tiles().filter(t => t !== Stamp.Mist && t !== Stamp.Brush)).toEqual(locked);
    expect(tiles().filter(t => t === Stamp.Brush).length).toBeGreaterThan(0);
    a.animProgress = 1;
    vfx.update(0.3, [a], 0.5); stamps.getMatrixAt(0, held);
    const diameter = (m: T.Matrix4) => new T.Vector3().setFromMatrixColumn(m, 0).length();
    expect(diameter(held)).toBeLessThan(diameter(snap));
    expect(tiles()).toEqual(locked); // nominal duration elapsed, but still winding up
    a.anim = 'attack'; a.telegraph = undefined;
    bus.emit('swipe', { ownerId: a.id, pos: a.pos, dir: v3(0, 0, 1), planeNormal: up, radius: 1.6, arc: 2, comboIndex: 0 } as GameEvents['swipe']); // its hurting tick
    vfx.update(0, [a], 0.5); expect(tiles()).toEqual(locked); // the frame its strike lands: the seal held through it
    vfx.update(1 / 60, [a], 0.5167); expect(tiles()).toEqual([]);
  });

  it('uses explicit commitment over progress and never seals other squad members’ attacks', () => {
    const { bus, vfx, stamps } = harness();
    const classes: CharacterView['ninjaClass'][] = ['blade', 'blade', 'phantom', 'heavy', 'archer', 'blade', undefined];
    const actors = classes.map((kind, i) => {
      const a = windup(i === 6 ? 'shogun' : 'ninja');
      a.id += i; a.pos = v3(i, 0, -8); a.ninjaClass = kind;
      a.animProgress = i === 0 ? 0.08 : 0.85; a.telegraphCommitted = i !== 1;
      a.telegraph = i === 5 ? 'throw' : 'slash';
      bus.emit('enemyTelegraph', { enemyId: a.id, pos: a.pos, kind: a.telegraph, duration: 1 });
      return a;
    });
    vfx.update(0, actors, 0);
    const params = stamps.geometry.getAttribute('params');
    const seals = () => Array.from({ length: stamps.count }, (_, i) => i).filter(i => params.getY(i) === Stamp.Seal);
    expect(seals()).toEqual([0, 1]);
    actors[0].anim = 'hurt'; actors[0].telegraph = undefined;
    vfx.update(0, actors, 0); expect(seals()).toEqual([]);
  });

  it.each(['ninja', 'shogun'] as const)('keeps a protected %s warning through a light hit until the strike, through its frame', kind => {
    const { bus, vfx, stamps } = harness();
    const actor = windup(kind);
    if (kind === 'ninja') actor.telegraph = 'slash';
    bus.emit('enemyTelegraph', { enemyId: 2, pos, kind: actor.telegraph ?? 'slam', duration: 1 });
    vfx.update(0.1, [actor], 0.1); expect(stamps.count).toBe(2);
    bus.emit('hit', { attackerId: 1, targetId: 2, pos, damage: 1, kind: 'swipe', dir: up, killed: false, heavy: false });
    // Let the impact flash expire during hit-stop without advancing the attack.
    vfx.update(0.61, [actor], 0.1); expect(stamps.count).toBe(2);
    vfx.update(0.2, [actor], 0.3); expect(stamps.count).toBe(2);
    actor.telegraph = undefined; actor.anim = 'attack';
    bus.emit('swipe', { ownerId: 2, pos, dir: up, planeNormal: up, radius: 1.6, arc: 2, comboIndex: 0 } as GameEvents['swipe']); // its strike
    vfx.update(0.01, [actor], 0.31); expect(stamps.count).toBe(2); // the frame its strike lands
    vfx.update(0.01, [actor], 0.32); expect(stamps.count).toBe(0);
  });

  it.each(['interrupted', 'shuriken-interrupted', 'killed'] as const)('immediately clears the %s ninja’s tell amid hit particles', outcome => {
    const { bus, vfx, stamps } = harness();
    const actor = windup(); actor.telegraph = 'slash'; actor.animProgress = 0.24;
    bus.emit('enemyTelegraph', { enemyId: 2, pos, kind: 'slash', duration: 1 });
    vfx.update(0.1, [actor], 0.1); expect(stamps.count).toBe(2);
    const killed = outcome === 'killed';
    const kind = outcome === 'shuriken-interrupted' ? 'shuriken' : 'swipe';
    bus.emit('hit', { attackerId: 1, targetId: 2, pos, damage: killed ? 4 : 1, kind, dir: up, killed, heavy: false });
    // Projectiles resolve after actors: the action clears before the cached windup pose.
    // A lethal event must win even before the last view updates.
    if (!killed) actor.telegraph = undefined;
    if (outcome === 'interrupted') actor.anim = 'hurt';
    vfx.update(0, [actor], 0.1);
    const args = stamps.geometry.getAttribute('params');
    for (let i = 0; i < stamps.count; i++) expect([Stamp.Star, Stamp.Seal]).not.toContain(args.getY(i));
  });

  it.each([1, 2])('clears a slash hit before its first render at %i sim step(s) per frame', steps => {
    const { bus, vfx, stamps } = harness();
    const actor = windup(), impact = 63 / 60;
    vfx.update(0, [{ ...actor, anim: 'idle' }], (63 - steps) / 60);
    // Slash starts on tick 63 or 62. No view reaches the renderer before tick 63's
    // projectile clears the action, leaving only the cached windup pose.
    bus.emit('enemyTelegraph', { enemyId: actor.id, pos, kind: 'slash', duration: 0.42 });
    bus.emit('hit', { attackerId: 1, targetId: actor.id, pos, damage: 1, kind: 'shuriken', dir: up, killed: false, heavy: false });
    const args = stamps.geometry.getAttribute('params');
    for (const dt of [steps / 60, 0]) {
      vfx.update(dt, [actor], impact);
      for (let i = 0; i < stamps.count; i++) expect([Stamp.Star, Stamp.Seal]).not.toContain(args.getY(i));
    }
  });

  it.each([false, true])('keeps a protected slash hit before its first render (committed: %s) and an unrelated legacy tell', locked => {
    const { bus, vfx, stamps } = harness();
    const actor = windup(), other = windup(); other.id = 3;
    actor.telegraph = 'slash'; actor.animProgress = locked ? 0.35 : 0.04; actor.telegraphCommitted = locked;
    for (const foe of [actor, other]) bus.emit('enemyTelegraph', { enemyId: foe.id, pos, kind: 'slash', duration: 0.42 });
    bus.emit('hit', { attackerId: 1, targetId: actor.id, pos, damage: 1, kind: 'shuriken', dir: up, killed: false, heavy: false });
    vfx.update(0.61, [actor, other], 0.1);
    expect(stamps.count).toBe(locked ? 6 : 4); // two glints, plus the seal only after commitment
  });

  it('keeps legacy animation-only warnings when reusing a blade tell slot', () => {
    const { bus, vfx, stamps } = harness();
    const actor = windup(); actor.telegraph = 'slash';
    const tell = { enemyId: actor.id, pos, kind: 'slash' as const, duration: 1 };
    bus.emit('enemyTelegraph', tell); vfx.update(0, [actor], 0);
    actor.telegraph = undefined;
    // Cycle through the 80 pooled strokes and reuse the first one for a new warning.
    for (let i = 0; i < 80; i++) bus.emit('enemyTelegraph', tell);
    vfx.update(0, [actor], 0); expect(stamps.count).toBe(2);
  });

  it('honours the explicit throw telegraph outside the windup pose', () => {
    const { bus, vfx, stamps } = harness();
    const actor = windup(); actor.telegraph = 'throw'; actor.anim = 'throw';
    bus.emit('enemyTelegraph', { enemyId: 2, pos, kind: 'throw', duration: 1 });
    vfx.update(0.1, [actor], 0.1); expect(stamps.count).toBe(2);
    actor.telegraph = undefined;
    vfx.update(0, [actor], 0.1); expect(stamps.count).toBe(0);
  });

  it.each(['hurt', 'stagger', 'despawn'] as const)('drops both warning stamps on %s even in hit-stop', state => {
    const { bus, vfx, stamps } = harness();
    const actor = windup(state === 'stagger' ? 'shogun' : 'ninja');
    bus.emit('enemyTelegraph', { enemyId: 2, pos, kind: 'slash', duration: 1 });
    vfx.update(0.1, [actor], 0.1); expect(stamps.count).toBe(2);
    if (state !== 'despawn') actor.anim = state;
    vfx.update(0, state === 'despawn' ? [] : [actor], 0.1); expect(stamps.count).toBe(0);
    actor.anim = 'windup';
    vfx.update(0.01, [actor], 0.11); expect(stamps.count).toBe(0);
  });

  it('preserves active charges and warnings across cosmetic bursts until release', () => {
    const { bus, vfx, ribbons, stamps, ctx } = harness();
    const owner = { id: 1, pos, anim: 'chargeWindup', hp: 5, charge: 0.5 } as CharacterView;
    bus.emit('chargeStart', { pos, ownerId: 1 });
    bus.emit('enemyTelegraph', { enemyId: 2, pos, kind: 'slash', duration: 1 });
    bus.emit('awareness', { enemyId: 2, pos, level: 'alert' });
    for (let i = 0; i < 150; i++) bus.emit('land', { id: i, pos, impact: 25 });
    const actors = [owner, windup()];
    vfx.update(0.6, actors, 0.6);
    const project = vi.fn(() => ({ visible: false, x: 0, y: 0 }));
    vfx.drawScreen(ctx, 640, 480, 0.6, project);
    expect(project).toHaveBeenCalledOnce(); expect(ribbons.count).toBe(2); expect(stamps.count).toBe(4);
    bus.emit('chargeRelease', { ownerId: 1, pos, radius: 3, charge: 1 });
    vfx.update(0.6, actors, 1.2); expect(ribbons.count).toBe(0);
  });

  it('caps burst workloads and removes only the impacted trail', () => {
    const { bus, vfx, scene, stamps } = harness();
    for (let i = 0; i < 150; i++) bus.emit('land', { id: i, pos, impact: 25 });
    vfx.update(0.01, [], 0.01); expect(scene.children).toHaveLength(9);
    expect(stamps.count).toBeLessThanOrEqual(stamps.instanceMatrix.count);
    bus.emit('playerRespawn', { pos });
    for (let i = 1; i <= 2; i++) bus.emit('throw', { ownerId: 1, pos, vel: up, projectileId: i });
    bus.emit('projectileImpact', { projectileId: 2, pos, normal: up, onEntity: true });
    vfx.update(0.61, [], 0.62); expect(stamps.count).toBe(1);
  });
});
describe('ground sampler reuse', () => {
  it('copies every sample before the next call: a sampler that reuses ONE result object', async () => {
    const { FireTell } = await import('./fireTell');
    // One shared, mutated result: the height is 0.1·x and the normal tilts with x, like a ramp.
    const shared = { y: 0, normal: { x: 0, y: 1, z: 0 } };
    const sample = (x: number) => { shared.y = 0.1 * x; shared.normal = { x: -0.1 * x, y: 1, z: 0 }; return shared; };
    const tell = new FireTell();
    tell.start({ ownerId: 2, kind: 'fireRing', a: v3(5, 0.5, 0), radius: 3, duration: 1 }, sample);
    const profiles = (tell as unknown as { profiles: Float32Array | number[] }).profiles;
    // Every ray's first profile point is the CENTRE's sample (x = 5 → y 0.5, normal x −0.5), not the last spoke's.
    for (let i = 0; i < 48; i++) {
      const j = i * 17 * 4; // sixteen radial steps out to the band's edge, plus the centre
      expect(profiles[j]).toBeCloseTo(0.5, 6);
      expect(profiles[j + 1]).toBeCloseTo(-0.5, 6);
    }
  });
});
describe('enemy weapon trails', () => {
  const centre = new T.Vector3(0, 1, -5);
  const enemy = (id: number, ninjaClass: CharacterView['ninjaClass'] = 'blade') =>
    ({ ...windup(), id, ninjaClass, anim: 'attack', pos: v3(0, 0, -5) } as CharacterView);
  const swipe = (ownerId: number, radius = 2): GameEvents['swipe'] => ({
    ownerId, pos: centre, dir: v3(0, 0, 1), planeNormal: v3(-0.6, 0.8, 0), radius, arc: 2, comboIndex: 0, air: false,
  });
  const trails = (scene: T.Scene) => scene.getObjectByName('Enemy tip trails') as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  function vertex(mesh: T.Mesh, i: number) {
    return new T.Vector3().fromBufferAttribute(mesh.geometry.getAttribute('position'), i);
  }
  it.each(['wanderer', 'heavy', 'blade'] as const)('keeps the %s flash ahead of a heavy without changing its strokes or world depth test', ninjaClass => {
    const { vfx, stamps, ribbons, drops, bus } = harness(), control = harness();
    const foe = enemy(2, ninjaClass), hero = runner('heavyAttack', 0);
    foe.anim = 'windup'; foe.telegraph = 'slash'; foe.animProgress = 0.1;
    const views = [hero, foe];
    bus.emit('enemyTelegraph', { enemyId: 2, kind: 'slash', pos: foe.pos, duration: 0.51 });
    for (const b of [bus, control.bus]) b.emit('swipe', { ...swipe(hero.id), style: 'heavy' });
    const [core, wash] = ribbons.material as T.ShaderMaterial[];
    expect(core.depthWrite).toBe(true); expect(wash.depthWrite).toBe(false);
    expect((stamps.material as T.Material).depthTest).toBe(true);
    expect(stamps.renderOrder).toBeGreaterThan(Math.max(ribbons.renderOrder, drops.renderOrder));
    for (let tick = 1; tick <= 30; tick++) {
      for (const fx of [vfx, control.vfx]) fx.update(1 / 60, views, tick / 60);
      expect(ribbons.count).toBe(control.ribbons.count);
      const n = ribbons.count * 16;
      expect(ribbons.instanceMatrix.array.slice(0, n)).toEqual(control.ribbons.instanceMatrix.array.slice(0, n));
      if (tick !== 3) continue;
      expect(ribbons.count).toBeGreaterThan(0); expect(drops.count).toBeGreaterThan(0);
      for (const mesh of [ribbons, drops]) {
        expect(mesh.geometry.getAttribute('playerAttack').getX(0)).toBe(1);
        for (const mat of mesh.material as T.ShaderMaterial[]) expect(mat.uniforms.flashCount.value).toBe(ninjaClass === 'heavy' ? 5 : 2);
      }
      const last = stamps.geometry.getAttribute('params').getY(stamps.count - 1);
      expect(last).toBe(ninjaClass === 'heavy' ? Stamp.Brush : Stamp.Star);
    }
    expect(ribbons.count).toBe(0);
    foe.anim = 'hurt'; foe.telegraph = undefined;
    vfx.update(1 / 60, views, 0.52);
    expect(core.uniforms.flashCount.value).toBe(0);
  });
  it.each([false, true])('reclaims a full early batch for all 80 knight stamps (heavy: %s)', attacking => {
    const { vfx, bus, stamps, scene } = harness();
    const foes = Array.from({ length: 16 }, (_, i) => ({ ...enemy(i+2, 'heavy'), anim: 'windup', telegraph: 'slash' } as CharacterView));
    for (const foe of foes) bus.emit('enemyTelegraph', { enemyId: foe.id, kind: 'slash', pos: foe.pos, duration: .51 });
    if (attacking) bus.emit('swipe', { ...swipe(1), style: 'heavy' });
    const capacity = stamps.instanceMatrix.count;
    vi.spyOn(vfx['enemySwipes']!, 'end').mockImplementation(() => { stamps.count = capacity; });
    vfx.update(.05, [runner('heavyAttack', 0), ...foes], .05);
    const params = stamps.geometry.getAttribute('params');
    expect(stamps.count).toBe(capacity);
    for (let i = capacity - 80; i < capacity; i++) expect(params.getX(i)).toBeGreaterThan(0);
    expect(scene.getObjectByName('Ink stamps')).toBe(stamps);
  });
  it.each([0, 24])('keeps a sorcerer ring, perfect dodge and sixteen knight warnings under full decoration load with %i deck rain marks', rain => {
    const { vfx, bus, stamps, scene } = harness();
    const foes = Array.from({ length: 16 }, (_, i) => ({ ...enemy(i+2, 'heavy'), anim: 'windup', telegraph: 'slash' } as CharacterView));
    const caster = enemy(20, 'sorcerer');
    const views = [runner('idle', 0), ...foes, caster];
    const y = rain ? 26 : 0;
    if (rain) {
      const terrain = terrainFromFn(-24, -24, 1, 49, 49, () => 0);
      const solids = [{ box: { min: v3(-16,y-.3,-22), max: v3(16,y,10) }, id: 1, material: 'wood' }];
      vfx.setPhysics(new PhysicsWorld({ terrain, solids, zones: [], rivers: [] } as unknown as Level));
      caster.rainMarks = Array.from({ length: rain }, (_, i) => ({ x: 3*(i%6)-8, y, deckY:y, z: 3*Math.floor(i/6)-10, radius: 1.2, of: 1, left: .5 }));
    }
    vfx.update(0, views, 0);
    bus.emit('groundTell', { ownerId: 20, kind: 'fireRing', a: v3(0,y,-6), deckY: rain ? y : undefined, radius: 8, halfWidth: 1.1, duration: 2, dangerStart: 1.5 });
    const ring = vfx['warnings'].find(w => w.remaining)!;
    const draw = ring.draw.bind(ring);
    let written = 0;
    vi.spyOn(ring, 'draw').mockImplementation((...args) => {
      // Of the old 8,720 places leave only the last 405 before the ring's cutoff.
      const start = stamps.count = 8720 - args[3].held - 405;
      draw(...args); written = stamps.count - start;
      stamps.count = 8720; // the remaining old slots have filled by the dodge
    });
    bus.emit('perfectDodge', { id: 1, pos: v3(0,0,-1) });
    for (const foe of foes) bus.emit('enemyTelegraph', { enemyId: foe.id, kind: 'slash', pos: foe.pos, duration: .51 });
    vfx.update(.05, views, .05);
    if (rain) {
      const discs = scene.getObjectByName('Deck rain discs') as T.Mesh<T.InstancedBufferGeometry>;
      expect(discs.visible).toBe(true); expect(discs.geometry.instanceCount).toBe(24);
      expect(scene.getObjectByName('Rain embers')!.visible).toBe(false);
    }
    expect(written).toBe(405);
    const params = stamps.geometry.getAttribute('params');
    expect([params.getY(8720), params.getY(8721)]).toEqual([Stamp.Star, Stamp.Star]);
    expect(stamps.count).toBeGreaterThanOrEqual(8720 + 2 + 80);
    for (let i = stamps.count - 80; i < stamps.count; i++) expect(params.getX(i)).toBeGreaterThan(0);
  });
  it('tests priority against opaque depth captured before either player ink pass', () => {
    const { vfx, bus, ribbons, camera, scene } = harness();
    const foe = { ...enemy(2), anim: 'windup', telegraph: 'slash' } as CharacterView;
    bus.emit('enemyTelegraph', { enemyId: 2, kind: 'slash', pos: foe.pos, duration: .51 });
    bus.emit('swipe', { ...swipe(1), style: 'heavy' });
    vfx.update(.05, [runner('heavyAttack', 0), foe], .05);
    const [core, wash] = ribbons.material as T.ShaderMaterial[];
    const src = new T.WebGLRenderTarget(32, 16, { depthTexture: new T.DepthTexture(32, 16) });
    const copy = vi.fn(), restore = vi.fn();
    const renderer = { getRenderTarget: () => src, initRenderTarget: vi.fn(), copyTextureToTexture: copy, setRenderTarget: restore };
    core.onBeforeRender(renderer as unknown as T.WebGLRenderer, scene, camera, ribbons.geometry, ribbons, null!);
    expect(copy).toHaveBeenCalledOnce();
    expect(copy).toHaveBeenCalledWith(src.depthTexture, wash.uniforms.opaqueDepth.value);
    expect(restore).toHaveBeenCalledWith(src);
    for (const pass of [core, wash]) expect(pass.fragmentShader).toContain('if (depth > cover) continue;');
  });
  it('does not give another attack’s pigment away or keep windows for a flash behind the camera', () => {
    const { vfx, ribbons, bus, camera } = harness();
    const hero = runner('heavyAttack', 0), foe = { ...enemy(2), anim: 'windup', telegraph: 'slash' } as CharacterView;
    const views = [hero, foe];
    bus.emit('enemyTelegraph', { enemyId: 2, kind: 'slash', pos: foe.pos, duration: 0.51 });
    bus.emit('swipe', { ...swipe(1), style: 'heavy' });
    bus.emit('swipe', swipe(99)); // not the player, not in this frame's roster
    vfx.update(0.05, views, 0.05);
    const flags = ribbons.geometry.getAttribute('playerAttack'), uniforms = (ribbons.material as T.ShaderMaterial[])[0].uniforms;
    expect(flags.getX(0)).toBe(1); expect(flags.getX(ribbons.count - 1)).toBe(0);
    expect(uniforms.flashCount.value).toBe(2);
    camera.rotation.y = Math.PI;
    vfx.update(0, views, 0.05);
    expect(uniforms.flashCount.value).toBe(0);
  });
  it('routes every non-master weapon away from filled ribbons even on the very first frame; clips every corner to the event reach', () => {
    const { bus, vfx, scene, ribbons } = harness();
    const actors = [enemy(2), enemy(3, 'bandit'), enemy(4, 'archer'), enemy(5, 'phantom'), enemy(6, 'heavy'),
      ...(['banditKing', 'dragonEmpress', 'hollowRonin'] as const).map((boss, i) => ({ ...enemy(7 + i), kind: 'shogun' as const, boss }))];
    const reach = [2, 1.6, 1.9, 2, 3.2, 1.9, 2.8, 2.6];
    actors.forEach((a, i) => bus.emit('swipe', swipe(a.id, reach[i])));
    vfx.update(0, actors, 1);
    const mesh = trails(scene), g = mesh.geometry;
    expect(ribbons.count).toBe(0); expect(mesh.visible).toBe(true); expect(mesh.material.depthWrite).toBe(false);
    expect(g.drawRange.count).toBe(8 * 9 * 6);
    for (let i = 0; i < g.drawRange.count; i++) {
      const p = vertex(mesh, g.index!.getX(i));
      expect(p.distanceTo(centre)).toBeLessThanOrEqual(reach[Math.floor(i / 54)]);
    }
    // The jab goes straight out. The blade follows the actual tilted plane, not a horizontal circle.
    const jab = 2 * 36 + 4;
    expect(vertex(mesh, jab + 1).add(vertex(mesh, jab)).x).toBeCloseTo(0);
    // An unarmed jab masks only the knuckle, not its entire straight-line trail.
    expect(g.getAttribute('grip').getZ(jab)).toBeCloseTo(g.getAttribute('tip').getZ(jab));
    const mid = vertex(mesh, 20).lerp(vertex(mesh, 21), 0.5).sub(centre);
    expect(mid.dot(swipe(2).planeNormal)).toBeCloseTo(0); expect(Math.abs(mid.y)).toBeGreaterThan(0.1);
    vfx.update(0.09, actors, 1.09); expect(g.drawRange.count).toBe(8 * 8 * 6); // spark gone
    vfx.update(0.1, actors, 1.19); expect(mesh.visible).toBe(true); // tapering tail
    vfx.update(0.08, actors, 1.27); expect(mesh.visible).toBe(false);
  });
  it('copies borrowed points by enemy id, freezes through hit-stop, clamps outliers, and never switches to a phantom arc on socket loss', () => {
    const { bus, vfx, scene, ribbons } = harness();
    const a = enemy(3), b = enemy(4, 'heavy');
    const socket = { time: 1, weapon: 0, tip: new T.Vector3(-0.8, 1, -4), grip: centre.clone() };
    const sockets = new Map([[a.id, socket]]); scene.userData.weaponTips = sockets;
    vfx.update(0, [a, b], 1);
    socket.time = 1.03; socket.tip.set(0.4, 1, -4.2);
    bus.emit('swipe', swipe(a.id)); bus.emit('swipe', swipe(b.id));
    vfx.update(0.03, [b, a], 1.03);
    const mesh = trails(scene), g = mesh.geometry;
    expect(g.drawRange.count).toBe(12 + 54);
    const average = (i: number) => vertex(mesh, i).lerp(vertex(mesh, i + 1), 0.5);
    expect(average(4).distanceTo(socket.tip)).toBeLessThan(1e-5);
    expect(average(6).distanceTo(new T.Vector3(-0.8, 1, -4))).toBeLessThan(1e-5);
    vfx.update(0.4, [a, b], 1.03); expect(g.drawRange.count).toBe(12 + 54);
    socket.tip.z = -2.6; socket.time = 1.05;
    vfx.update(0.02, [a, b], 1.05);
    expect(vertex(mesh, 4).distanceTo(centre)).toBeCloseTo(2, 3);
    vfx.update(0.01, [a, b], 1.06); expect(g.drawRange.count).toBe(18 + 54); // hold the actual path
    vfx.update(0.01, [a], 1.07); expect(g.drawRange.count).toBe(18); expect(ribbons.count).toBe(0);
    vfx.update(0.13, [a], 1.20); expect(mesh.visible).toBe(false); // no stale resurrection
  });
  it('keeps the last trail across 100 ms, holds one missed socket and resumes without allocating a new upload range', () => {
    const { bus, vfx, scene } = harness(), actor = enemy(2);
    const socket = { time: 1, weapon: 0, tip: new T.Vector3(-0.9, 1, -4), grip: centre.clone() };
    const sockets = new Map([[actor.id, socket]]); scene.userData.weaponTips = sockets;
    vfx.update(0, [actor], 1);
    bus.emit('swipe', swipe(actor.id));
    socket.time = 1.1; socket.tip.x = 0.45;
    vfx.update(0.1, [actor], 1.1);
    const mesh = trails(scene), g = mesh.geometry;
    const data = (g.getAttribute('position') as T.InterleavedBufferAttribute).data;
    const dirty = data.updateRanges[0];
    expect(g.drawRange.count).toBe(6); // real segment, no remaining spark
    expect(vertex(mesh, 2).x).toBeCloseTo(-0.9);
    data.clearUpdateRanges(); sockets.clear(); socket.grip.x = 0.1;
    vfx.update(0.016, [actor], 1.116);
    expect(g.drawRange.count).toBe(6); expect(g.getAttribute('grip').getX(0)).toBe(0);
    socket.time = 1.132; socket.tip.x = 0.9; sockets.set(actor.id, socket);
    vfx.update(0.016, [actor], 1.132);
    expect(g.drawRange.count).toBe(12); expect(vertex(mesh, 0).x).toBeCloseTo(0.9);
    expect(data.updateRanges[0]).toBe(dirty); expect(dirty.count).toBe(8 * data.stride);
  });
  it('keeps the real tail but omits a one-tick snap back to guard', () => {
    const { bus, vfx, scene } = harness(), a = enemy(4, 'heavy');
    const socket = { time: 1, weapon: 0, tip: new T.Vector3(-0.8, 1, -4), grip: centre.clone() };
    scene.userData.weaponTips = new Map([[a.id, socket]]);
    vfx.update(0, [a], 1);
    socket.time = 1.02; socket.tip.x = -1.4;
    bus.emit('swipe', swipe(a.id, 3.2)); vfx.update(0.02, [a], 1.02);
    socket.time = 1.03; socket.tip.x = 1.4; vfx.update(0.01, [a], 1.03);
    const mesh = trails(scene);
    expect(mesh.geometry.drawRange.count).toBe(12); // spark and original segment only
    for (let i = 4; i < 8; i++) expect(vertex(mesh, i).x).toBeLessThan(-0.7);
  });
  it.each(['hollowRonin', 'dragonEmpress'] as const)('carries the %s accent along the contact direction, not the returning wrist', (boss) => {
    const { bus, vfx, scene } = harness();
    const actor = { ...enemy(2), kind: 'shogun' as const, boss };
    const claw = boss === 'dragonEmpress';
    vfx.attach(bus, () => 1.1); // impact on the last tick of a 100 ms catch-up
    const socket = { time: 1, weapon: 0, tip: new T.Vector3(-0.8, 1, -5), grip: centre.clone() };
    scene.userData.weaponTips = new Map([[actor.id, socket]]);
    vfx.update(0, [actor], 1);
    socket.time = 1.1; socket.tip.x = 0.45;
    if (claw) socket.weapon = 1;
    bus.emit('swipe', { ...swipe(actor.id, 2.6), comboIndex: 1 });
    vfx.update(0, [actor], 1.1);
    const mesh = trails(scene), g = mesh.geometry;
    // Same-hand travel goes right. A fresh offhand must use the signed
    // event tangent (left) and must not span the old claw's socket.
    const sign = claw ? -1 : 1;
    const mid = (i: number) => vertex(mesh, i).lerp(vertex(mesh, i + 1), 0.5);
    const head = mid(2);
    expect(g.drawRange.count).toBe(claw ? 6 : 12);
    expect((head.x - mid(0).x) * sign).toBeGreaterThan(1);
    expect(g.getAttribute('brush').getX(2)).toBe(7);
    vfx.update(0.1, [actor], 1.1); // hit-stop
    expect(mid(2)).toEqual(head);
    socket.time = 1.2; socket.tip.x -= sign * 0.7;
    vfx.update(0.1, [actor], 1.2);
    expect((mid(2).x - head.x) * sign).toBeGreaterThan(0.25);
    expect(vertex(mesh, 4).lerp(vertex(mesh, 5), 0.5).distanceTo(socket.tip)).toBeLessThan(1e-5);
    for (let i = 0; i < 4; i++) expect(vertex(mesh, i).distanceTo(centre)).toBeLessThan(2.6);
    const count = g.drawRange.count;
    vfx.update(0.016, [actor], 1.216); // one missing socket
    expect(g.drawRange.count).toBe(count);
    vfx.update(0.07, [actor], 1.286);
    expect(g.drawRange.count).toBe(count - 6); // only the accent expires
  });
  it('never draws a bridge between alternating claws or transfers a live stroke to the new hand', () => {
    const { bus, vfx, scene } = harness();
    const actor = { ...enemy(2), kind: 'shogun' as const, boss: 'dragonEmpress' as const };
    const socket = { time: 1, weapon: 0, tip: new T.Vector3(-0.75, 1, -4), grip: centre.clone() };
    scene.userData.weaponTips = new Map([[actor.id, socket]]);
    vfx.update(0, [actor], 1);
    bus.emit('swipe', swipe(actor.id)); vfx.update(0, [actor], 1);
    socket.weapon = 1; socket.time = 1.016; socket.tip.x += 1.517;
    bus.emit('swipe', swipe(actor.id)); vfx.update(0.016, [actor], 1.016);
    const mesh = trails(scene);
    expect(mesh.geometry.drawRange.count).toBe(6); // new claw's spark alone
    expect(mesh.geometry.getAttribute('brush').getX(0)).toBe(5); // ink-edged claw flash
    socket.time = 1.032; socket.tip.x = 1.1; vfx.update(0.016, [actor], 1.032);
    expect(mesh.geometry.drawRange.count).toBe(12);
    for (let i = 4; i < 8; i++) expect(vertex(mesh, i).x).toBeGreaterThan(0.7);
  });
  it('does not bind a fresh offhand cut to a stale main-hand pose if the contact sample is missing', () => {
    const { bus, vfx, scene } = harness();
    const a = { ...enemy(2), kind: 'shogun' as const, boss: 'dragonEmpress' as const };
    const socket = { time: 1, weapon: 0, tip: new T.Vector3(-0.75, 1, -4), grip: centre.clone() };
    scene.userData.weaponTips = new Map([[a.id, socket]]);
    vfx.update(0, [a], 1);
    bus.emit('swipe', { ...swipe(a.id), comboIndex: 1 }); vfx.update(0.016, [a], 1.016);
    const mesh = trails(scene);
    expect(mesh.geometry.drawRange.count).toBe(54); // thin event trail, not the old claw
    socket.weapon = 1; socket.time = 1.032; socket.tip.x = 0.767;
    vfx.update(0.016, [a], 1.032);
    expect(mesh.geometry.drawRange.count).toBe(6); // re-anchor the spark on the actual claw
    expect(vertex(mesh, 0).x).toBeGreaterThan(0);
  });
  it('starts at the event clock on a catch-up frame; resets on defeat, run end and disposal', () => {
    const { bus, vfx, scene } = harness(), a = enemy(4);
    vfx.attach(bus, () => 0.7); vfx.update(0, [a], 0);
    expect(trails(scene)).toBeUndefined();
    bus.emit('swipe', swipe(a.id)); vfx.update(0.7, [a], 0.7);
    const mesh = trails(scene);
    expect(mesh.visible).toBe(true);
    a.hp = 0; vfx.update(0.01, [a], 0.71); expect(mesh.visible).toBe(false);
    a.hp = 1; bus.emit('swipe', swipe(a.id)); vfx.update(0.01, [a], 0.72); expect(mesh.visible).toBe(true);
    bus.emit('runEnd', { result: { time: 1, kills: 0, bosses: 0, completed: false, at: 0 }, rank: null });
    expect(mesh.visible).toBe(false);
    vfx.dispose(); expect(mesh.parent).toBe(null);
  });
});
describe('Hollow Ronin', () => {
  const cold = '2b3a50', black = '0d0e12';
  const engage = (bus: EventBus<GameEvents>) => bus.emit('bossEngaged', { enemyId: 2, boss: 'hollowRonin', name: 'The Hollow Ronin', fortId: 3 });
  const view = (id: number, extra: Partial<CharacterView>) => ({ ...windup('shogun'), id, anim: 'idle', pos: v3(0, 0, -5), ...extra } as CharacterView);
  /** Body colour of the thin enemy trail or the player/master ribbon. */
  const cutColour = (ownerId: number, views: CharacterView[], ronin = true) => {
    const { bus, vfx, ribbons, scene } = harness(); if (ronin) engage(bus);
    vfx.update(0, views, 0);
    bus.emit('swipe', { ownerId, pos: v3(0, 1, -5), dir: v3(0, 0, 1), planeNormal: v3(0, 1, 0), radius: 2.6, arc: 2, comboIndex: 0 } as GameEvents['swipe']);
    vfx.update(0.05, views, 0.05);
    const c = new T.Color(), trails = scene.getObjectByName('Enemy tip trails') as T.Mesh;
    if (trails?.visible) c.fromBufferAttribute(trails.geometry.getAttribute('body'), 0);
    else ribbons.getColorAt(0, c);
    return c.getHexString();
  };
  it('cuts in cold blue-grey ink for him and his phantoms; black for the player, the Shogun and other phantoms', () => {
    const player = { ...view(1, {}), kind: 'ninja' } as CharacterView;
    const ronin = view(2, { boss: 'hollowRonin' }), phantom = { ...view(7, {}), kind: 'ninja', ninjaClass: 'phantom' } as CharacterView;
    expect(cutColour(2, [ronin])).toBe(cold);
    expect(cutColour(7, [ronin, phantom])).toBe(cold);
    expect(cutColour(1, [player, ronin])).toBe(black);
    expect(cutColour(7, [phantom], false)).toBe(black); // a phantom away from his fight
    expect(cutColour(2, [view(2, { boss: 'shogun' })], false)).toBe(black);
  });
  it('lays his opening ring on the sloped floor, drains it from the published time left, and holds it steady without', () => {
    const { bus, vfx, ribbons } = harness(); engage(bus);
    const k = Math.hypot(0.25, 1), normal = { x: -0.25 / k, y: 1 / k, z: 0 };
    vfx.setGroundSampler(() => ({ y: 1.5, normal }));
    const ronin = (left?: number) => view(2, { boss: 'hollowRonin', exposed: true, pos: v3(0, 1.5, -5), ...(left === undefined ? {} : { exposedLeft: left }) } as Partial<CharacterView>);
    const params = ribbons.geometry.getAttribute('params'), m = new T.Matrix4();
    const rings = (radius: number) => {
      const out: { y: number; arc: number; n: T.Vector3 }[] = [];
      for (let i = 0; i < ribbons.count; i++) {
        ribbons.getMatrixAt(i, m);
        if (Math.abs(new T.Vector3().setFromMatrixColumn(m, 0).length() - radius) < 1e-3)
          out.push({ y: m.elements[13], arc: Math.abs(params.getZ(i)), n: new T.Vector3().setFromMatrixColumn(m, 2).normalize() });
      }
      return out;
    };
    // Opening: the full countdown (ice, 1.24 m), on the floor height and the floor's own normal, plus the frost flash.
    vfx.update(0.02, [ronin(1.1)], 1);
    const ice = rings(1.24)[0];
    expect(ice.y).toBeCloseTo(1.5, 5); expect(ice.arc).toBeCloseTo(2 * Math.PI, 5);
    expect(ice.n.dot(new T.Vector3(normal.x, normal.y, normal.z))).toBeCloseTo(1, 5);
    expect(rings(1.3).length).toBe(3); // the dark brush ring, the frost hairline and the flash, just starting out from 1.3 m
    // Half the published window left: half the arc, whatever wall-clock time says. The flash is gone after 0.35 s.
    vfx.update(0.5, [ronin(0.55)], 1.5); expect(rings(1.24)[0].arc).toBeCloseTo(Math.PI, 5);
    expect(ribbons.count).toBe(4);
    // A recovery extends it: the arc never overflows, it measures against the longer stretch.
    vfx.update(0.02, [ronin(1.4)], 1.52); expect(rings(1.24)[0].arc).toBeCloseTo(2 * Math.PI, 5);
    vfx.update(0.02, [ronin(0.7)], 1.54); expect(rings(1.24)[0].arc).toBeCloseTo(Math.PI, 5);
    // No published time left: a steady full ring, never a guessed countdown, however long it stays open.
    const steady = harness(); engage(steady.bus); steady.vfx.setGroundSampler(() => ({ y: 1.5, normal }));
    for (const time of [1, 1.5, 2.5]) {
      steady.vfx.update(0.5, [ronin()], time);
      for (let i = 0; i < steady.ribbons.count; i++) {
        steady.ribbons.getMatrixAt(i, m);
        if (Math.abs(new T.Vector3().setFromMatrixColumn(m, 0).length() - 1.24) < 1e-3)
          expect(Math.abs(steady.ribbons.geometry.getAttribute('params').getZ(i))).toBeCloseTo(2 * Math.PI, 5);
      }
    }
  });
  it('takes spirit ink for phantoms of HIS squad only, read from the level’s spawns', () => {
    const level = { backdrop: {}, spawns: { enemies: [
      { id: 2, kind: 'shogun', boss: 'hollowRonin', groupId: 30, pos: v3(0, 0, -5), yaw: 0 },
      { id: 7, kind: 'ninja', ninjaClass: 'phantom', groupId: 30, pos: v3(2, 0, -5), yaw: 0 },
      { id: 8, kind: 'ninja', ninjaClass: 'phantom', groupId: 31, pos: v3(4, 0, -5), yaw: 0 },
    ] } } as unknown as Level;
    const phantom = (id: number) => ({ ...view(id, {}), kind: 'ninja', ninjaClass: 'phantom' } as CharacterView);
    for (const [id, colour] of [[7, 'b8e6f2'], [8, '0d0e12']] as const) {
      const { bus, vfx } = harness(); vfx.setLevel(level); engage(bus); // his fight is on for both
      vfx.update(0, [view(2, { boss: 'hollowRonin' }), phantom(id)], 0);
      bus.emit('teleport', { actorId: id, phase: 'appear', from: v3(0, 0, -5), to: v3(2, 0, -6), duration: 0.4 });
      const s = (vfx as unknown as { strokes: { type: string; life: number; color: T.Color }[] }).strokes.find(x => x.life && x.type === 'appear')!;
      expect(s.color.getHexString()).toBe(colour);
    }
  });
  it('paints each boss’s portal in its own palette: slate for the Ronin, lacquer and gold for the Shogun', () => {
    const count = (boss: 'hollowRonin' | 'shogun' | undefined) => {
      const { bus, vfx, stamps } = harness();
      if (boss) bus.emit('bossEngaged', { enemyId: 2, boss, name: boss, fortId: 1 });
      vfx.update(0, [view(2, boss ? { boss } : {})], 0);
      bus.emit('teleport', { actorId: 2, phase: 'vanish', from: v3(0, 0, -6), to: v3(3, 0, -6), duration: 0.3 });
      vfx.update(0.1, [view(2, boss ? { boss } : {})], 0.1);
      return stamps.count;
    };
    expect(count('hollowRonin')).toBe(20); // slate wash and rift, a narrow frost seam, 12 strands, 4 wisps
    expect(count('shogun')).toBe(16); // lacquer wash and rift, a gold seam and stroke, 8 ink strands, 4 gold flecks
    expect(count(undefined)).toBe(19); // any other shogun-kind teleporter: the steel and blue spectral, unchanged
  });
  it('unravels him in spirit ink right at the portal the mechanics opened', () => {
    const { bus, vfx, stamps } = harness(); engage(bus);
    const to = v3(3, 0, -7);
    bus.emit('teleport', { actorId: 2, phase: 'vanish', from: to, to: v3(-3, 0, -7), duration: 0.3 });
    vfx.update(0.1, [view(2, { boss: 'hollowRonin', pos: to })], 0.1);
    const m = new T.Matrix4();
    expect(stamps.count).toBeGreaterThan(15);
    for (let i = 0; i < stamps.count; i++) {
      stamps.getMatrixAt(i, m);
      expect(Math.hypot(m.elements[12] - to.x, m.elements[14] - to.z)).toBeLessThan(1.5);
    }
  });
  it('blinks his phantoms in his cold ink, and other phantoms in the usual black and red', () => {
    for (const ronin of [true, false]) {
      const { bus, vfx } = harness(); if (ronin) engage(bus);
      const phantom = { ...view(7, {}), kind: 'ninja', ninjaClass: 'phantom' } as CharacterView;
      vfx.update(0, [phantom], 0);
      bus.emit('teleport', { actorId: 7, phase: 'appear', from: v3(0, 0, -5), to: v3(2, 0, -6), duration: 0.4 });
      const s = (vfx as unknown as { strokes: { type: string; life: number; color: T.Color }[] }).strokes.find(x => x.life && x.type === 'appear')!;
      expect(s.color.getHexString()).toBe(ronin ? 'b8e6f2' : '0d0e12');
    }
  });
});
describe('Dragon Empress release', () => {
  it('ties a fan of bolts to her palm with one flick whose painted ends sit on the palm and the origin, even obliquely', () => {
    const { bus, vfx, stamps, camera } = harness();
    // An oblique view: above, to her side and behind, so the palm → origin segment is strongly foreshortened.
    camera.position.set(2.6, 2.8, -2.2); camera.lookAt(0, 1.4, -6); camera.updateProjectionMatrix();
    const empress = { ...windup('shogun'), boss: 'dragonEmpress', anim: 'cast', pos: v3(0, 0, -6), yaw: Math.PI } as CharacterView;
    bus.emit('bossEngaged', { enemyId: 2, boss: 'dragonEmpress', name: 'The Dragon Empress', fortId: 2 });
    vfx.update(0, [empress], 0);
    const origin = v3(0, 1.3, -6);
    for (let i = 0; i < 5; i++) bus.emit('throw', { ownerId: 2, projectileId: 40 + i, kind: 'fireBolt', pos: origin, vel: v3(Math.sin(i - 2), 0, 8) });
    vfx.update(0.1, [empress], 0.1);
    const strokes = (vfx as unknown as { strokes: { type: string; life: number }[] }).strokes;
    expect(strokes.filter(s => s.life && s.type === 'handoff')).toHaveLength(1);
    // Her palm for yaw π: local (−0.407, 1.549, 0.368) → world (0.407, 1.549, −6.368).
    const screen = (v: T.Vector3) => { const p = v.clone().project(camera); return new T.Vector2(p.x * camera.aspect, p.y); };
    const a = screen(new T.Vector3(0.407, 1.549, -6.368)), b = screen(new T.Vector3(origin.x, origin.y, origin.z)), along = b.clone().sub(a), span = along.length();
    const m = new T.Matrix4(), params = stamps.geometry.getAttribute('params');
    const flicks: { u0: number; u1: number; off: number }[] = [];
    for (let i = 0; i < stamps.count; i++) {
      if (params.getY(i) !== Stamp.Brush) continue;
      stamps.getMatrixAt(i, m);
      const ends = [-0.5, 0.5].map(x => screen(new T.Vector3(x, 0, 0).applyMatrix4(m)));
      const u = ends.map(e => e.clone().sub(a).dot(along) / (span * span));
      const off = Math.max(...ends.map(e => Math.abs(e.clone().sub(a).cross(along)) / span));
      if (off < 0.01 * span) flicks.push({ u0: Math.min(...u), u1: Math.max(...u), off });
    }
    expect(flicks).toHaveLength(3); // scarlet, orange and the ember core
    for (const f of flicks) { expect(f.u0).toBeGreaterThanOrEqual(-1e-4); expect(f.u1).toBeLessThanOrEqual(1 + 1e-4); }
    // The scarlet stroke spans exactly palm → origin on screen.
    const full = flicks.find(f => f.u1 - f.u0 > 0.99)!;
    expect(full.u0).toBeCloseTo(0, 3); expect(full.u1).toBeCloseTo(1, 3);
  });
});
describe('the Shogun (final master)', () => {
  const engage = (bus: EventBus<GameEvents>) => bus.emit('bossEngaged', { enemyId: 2, boss: 'shogun', name: 'The Shogun', fortId: 4 });
  const master = (extra: Partial<CharacterView> = {}) => ({ ...windup('shogun'), boss: 'shogun', anim: 'idle', pos: v3(0, 0, -5), height: 1.9, ...extra } as CharacterView);
  const swipe = { ownerId: 2, pos: v3(0, 1, -5), dir: v3(0, 0, 1), planeNormal: up, radius: 2.6, arc: 2.44, comboIndex: 0, air: false };
  function rigged() {
    const h = harness(), { scene, vfx, bus } = h;
    const blade = scene.userData.masterBlade = {
      id: 2, time: 0, grip: new T.Vector3(0, 1, -4.5), tip: new T.Vector3(0, 1, -3.4), inkTip: new T.Vector3(0, 1, -3),
    };
    const view = master({ anim: 'attack', height: 2.5 });
    vfx.attach(bus, () => blade.time);
    const frame = (t: number) => { blade.time = t; vfx.update(1 / 60, [view], t); };
    frame(0);
    const mesh = scene.getObjectByName('Shogun tip trail') as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
    return { ...h, blade, frame, mesh, view };
  }
  it('draws the displayed tip path, not a filled arc, and freezes its contact spark through hit-stop', () => {
    const { frame, blade, mesh, bus, ribbons, camera } = rigged();
    expect(mesh.visible).toBe(false);
    const start = blade.inkTip.clone();
    blade.inkTip.x = 0.5; frame(1 / 30);
    blade.inkTip.x = 1; blade.time = 2 / 30;
    bus.emit('swipe', swipe); frame(blade.time);
    expect(ribbons.count).toBe(0); expect(mesh.visible).toBe(true);
    expect(mesh.material.transparent).toBe(true); expect(mesh.material.depthWrite).toBe(false);
    const { geometry, material: { uniforms } } = mesh;
    const point = (i: number) => new T.Vector3().fromBufferAttribute(geometry.attributes.position, i);
    const midpoint = (i: number) => point(i).lerp(point(i + 1), 0.5);
    expect(geometry.drawRange.count).toBe(18); // a spark + two segments
    expect(midpoint(4).distanceTo(blade.inkTip)).toBeLessThan(1e-5);
    expect(midpoint(8).distanceTo(start)).toBeLessThan(1e-5); // borrowed vector has since moved
    expect(point(4).distanceTo(point(5))).toBeLessThan(point(6).distanceTo(point(7)));
    expect(uniforms.strength.value).toBeLessThan(0.75);
    const contact = point(0).lerp(point(3), 0.5);
    expect(contact.distanceTo(blade.inkTip)).toBeLessThan(1e-5);
    camera.position.x = 1; frame(blade.time); // even the blade exclusion must track the live camera
    expect(uniforms.grip.value.x).toBe(-1); expect(uniforms.tip.value.x).toBe(-1);
    expect(uniforms.spark.value).toBe(1); expect(geometry.drawRange.count).toBe(18);
    blade.inkTip.x = 1.2; frame(0.1);
    expect(point(0).lerp(point(3), 0.5).distanceTo(contact)).toBeLessThan(1e-5);
    expect(uniforms.spark.value).toBeLessThan(1); frame(0.15);
    expect(uniforms.spark.value).toBe(0); expect(uniforms.strength.value).toBeGreaterThan(0);
    frame(0.24); expect(mesh.visible).toBe(false);
  });
  it.each([1.8, 2.6])('bounds the entire trail and spark to the emitted %s m even when the rig moves', radius => {
    const { frame, blade, mesh, bus } = rigged();
    const centre = new T.Vector3().copy(swipe.pos);
    bus.emit('swipe', { ...swipe, radius });
    for (let i = 0; i < 10; i++) {
      blade.inkTip.set(i * 0.25, 1 + i * 0.06, -5 + radius + 0.06); frame(i / 60);
      const g = mesh.geometry, p = new T.Vector3();
      expect(mesh.visible).toBe(true);
      for (let k = 0; k < g.drawRange.count; k++) {
        const d = p.fromBufferAttribute(g.attributes.position, g.index!.getX(k)).distanceTo(centre);
        expect(d).toBeLessThanOrEqual(radius);
        if (k < 6) expect(d).toBeCloseTo(radius, 3);
      }
    }
  });
  it('breaks history on a teleport and drops a stale socket without substituting an arc', () => {
    const { frame, blade, mesh, bus, ribbons, vfx, view } = rigged();
    blade.inkTip.x = -3; bus.emit('swipe', swipe); frame(0.02);
    expect(mesh.geometry.drawRange.count).toBe(6); // spark only; no streak from the last position
    vfx.update(0.02, [view], 0.04); // Characters did not publish this frame
    expect(mesh.visible).toBe(false); expect(ribbons.count).toBe(0);
    frame(0.06); expect(mesh.visible).toBe(false);
  });
  it('identifies a cut on the first snapshot and clears it on a kill before the next pose', () => {
    const { mesh, bus, vfx, frame, ribbons } = rigged();
    vfx.attach(bus); // clear cached views like a level change
    bus.emit('swipe', swipe); frame(0.02);
    expect(mesh.visible).toBe(true); expect(ribbons.count).toBe(0);
    bus.emit('hit', { attackerId: 1, targetId: 2, pos, damage: 1, kind: 'swipe', dir: up, killed: true, heavy: false });
    expect(mesh.visible).toBe(false); frame(0.04); expect(mesh.visible).toBe(false);
  });
  it('leaves another owner’s swipe alone and releases the master mesh on disposal', () => {
    const { frame, mesh, bus, ribbons, vfx, scene } = rigged();
    bus.emit('swipe', swipe); bus.emit('swipe', { ...swipe, ownerId: 1 }); frame(0.02);
    expect(mesh.visible).toBe(true); expect(ribbons.count).toBe(4);
    bus.emit('bossDefeated', { enemyId: 2, fortId: 4 }); frame(0.04); frame(0.06); // (its frame drawn, then gone)
    expect(mesh.visible).toBe(false); expect(ribbons.count).toBe(4);
    vfx.dispose(); expect(scene.children).toHaveLength(0);
  });
  it('keeps a thin, translucent black and gold edge for hosts without a blade socket', () => {
    const { bus, vfx, ribbons } = harness(); engage(bus);
    vfx.update(0, [master()], 0);
    bus.emit('swipe', { ownerId: 2, pos: v3(0, 1, -5), dir: v3(0, 0, 1), planeNormal: v3(0, 1, 0), radius: 2.6, arc: 2.44, comboIndex: 0 } as GameEvents['swipe']);
    vfx.update(0.05, [master()], 0.05);
    const params = ribbons.geometry.getAttribute('params'), c = new T.Color(), m = new T.Matrix4();
    expect(ribbons.count).toBe(2);
    expect(params.getX(0)).toBeLessThan(0.5); expect(params.getX(1)).toBeLessThan(0.5);
    expect(params.getW(0)).toBeGreaterThan(0); expect(params.getW(0)).toBeLessThan(0.05);
    ribbons.getColorAt(0, c); expect(c.getHexString()).toBe('0d0e12'); // the body: black ink
    const gold: { width: number; radius: number }[] = [];
    for (let i = 0; i < ribbons.count; i++) {
      ribbons.getColorAt(i, c); ribbons.getMatrixAt(i, m);
      if (c.getHexString() === 'e2b24c') gold.push({ width: Math.abs(params.getW(i)), radius: new T.Vector3().setFromMatrixColumn(m, 0).length() });
    }
    expect(gold).toHaveLength(1);
    expect(gold[0].width).toBeLessThan(0.05); // a hairline, not the player's timed gold band
    expect(gold[0].radius).toBeGreaterThan(2.6 * 0.9); expect(gold[0].radius).toBeLessThan(2.6 * 1.2); // on his cut's reach
  });
  it('casts fire with a hot gold-to-vermilion core in front of his chest that builds toward release', () => {
    const core = (power: number) => {
      const { bus, vfx, stamps, ribbons, camera } = harness(); engage(bus);
      vfx.update(0.05, [master({ anim: 'windup', telegraph: 'fire', animProgress: power, pos: v3(0, 2, -5) })], 0.05);
      const c = new T.Color(), m = new T.Matrix4(), colours = new Set<string>();
      let hot = 0, nearest = Infinity, floorPaint = 0;
      for (let i = 0; i < stamps.count; i++) {
        stamps.getColorAt(i, c); stamps.getMatrixAt(i, m); colours.add(c.getHexString());
        const hex = c.getHexString(), p = new T.Vector3().setFromMatrixPosition(m);
        if (p.y < 1) floorPaint++;
        if (hex === 'ff3d12' || hex === 'ffc23d') {
          hot = Math.max(hot, new T.Vector3().setFromMatrixColumn(m, 0).length());
          nearest = Math.min(nearest, p.distanceTo(camera.position));
        }
      }
      for (let i = 0; i < ribbons.count; i++) { ribbons.getColorAt(i, c); colours.add(c.getHexString()); }
      return { hot, nearest, floorPaint, colours };
    };
    const early = core(0.15), late = core(1);
    expect(early.colours.has('ff3d12')).toBe(true); expect(early.colours.has('ffc23d')).toBe(true); // vermilion and its gold heart, early
    expect(early.hot).toBeGreaterThan(0.6); // already plain early in the charge
    expect(late.hot).toBeGreaterThan(early.hot * 1.5); // and swelling toward release
    // Held in front of his body: nearer the camera than his chest (y 2 + 0.58 × 1.9 at z −5) by its 0.45 m offset.
    expect(late.nearest).toBeLessThan(Math.hypot(5, 2 + 0.58 * 1.9) - 0.3);
    expect(late.floorPaint).toBe(0); // no ground warning: there is no damage there
    expect(late.colours.has('d21e0a')).toBe(false); // not the common scarlet wreath
  });
  it('marks each phase change with one short ensō round him, gone within a second and with his fight', () => {
    const { bus, vfx, ribbons } = harness(); engage(bus);
    const flourish = (vfx: InkVfx) => (vfx as unknown as { strokes: { type: string; life: number }[] }).strokes.filter(s => s.life && s.type === 'flourish').length;
    vfx.update(0, [master()], 0);
    bus.emit('bossPhase', { enemyId: 2, fortId: 4, phase: 1, boss: 'shogun' }); expect(flourish(vfx)).toBe(0);
    bus.emit('bossPhase', { enemyId: 2, fortId: 4, phase: 2, boss: 'shogun' });
    vfx.update(0.3, [master()], 0.3); expect(flourish(vfx)).toBe(1);
    const m = new T.Matrix4();
    for (let i = 0; i < ribbons.count; i++) { ribbons.getMatrixAt(i, m); expect(new T.Vector3().setFromMatrixColumn(m, 0).length()).toBeLessThan(1.8); }
    vfx.update(0.7, [master()], 1.0); expect(flourish(vfx)).toBe(0);
    bus.emit('bossPhase', { enemyId: 2, fortId: 4, phase: 3, boss: 'shogun' }); vfx.update(0.1, [master()], 1.1); expect(flourish(vfx)).toBe(1);
    // It stays round him if he moves, and on the floor even if he rises.
    vfx.update(0.1, [master({ pos: v3(3, 2, -5) })], 1.2);
    for (let i = 0; i < ribbons.count; i++) {
      ribbons.getMatrixAt(i, m);
      expect(Math.hypot(m.elements[12] - 3, m.elements[14] + 5)).toBeLessThan(1e-3); expect(m.elements[13]).toBeLessThan(0.2);
    }
    bus.emit('bossDefeated', { enemyId: 2, fortId: 4, boss: 'shogun' });
    vfx.update(0.01, [master({ pos: v3(3, 2, -5) })], 1.21); vfx.update(0.01, [master({ pos: v3(3, 2, -5) })], 1.22); // (its frame, then gone)
    expect(flourish(vfx)).toBe(0);
  });
  it('rings his shadow-step opening in lacquer and gold on the floor, drained from the published time left', () => {
    const { bus, vfx, ribbons } = harness(); engage(bus);
    vfx.setGroundSampler(() => ({ y: 0.4, normal: { x: 0, y: 1, z: 0 } }));
    const open = (left?: number) => master({ exposed: true, pos: v3(0, 0.4, -5), ...(left === undefined ? {} : { exposedLeft: left }) } as Partial<CharacterView>);
    const params = ribbons.geometry.getAttribute('params'), m = new T.Matrix4(), c = new T.Color();
    const gold = () => {
      for (let i = 0; i < ribbons.count; i++) {
        ribbons.getMatrixAt(i, m); ribbons.getColorAt(i, c);
        if (Math.abs(new T.Vector3().setFromMatrixColumn(m, 0).length() - 1.24) < 1e-3) return { arc: Math.abs(params.getZ(i)), colour: c.getHexString(), y: m.elements[13] };
      }
      return undefined;
    };
    vfx.update(0.02, [open(0.7)], 1); expect(gold()!.colour).toBe('ffc94a'); expect(gold()!.y).toBeCloseTo(0.4, 5);
    // A broad, opaque band of bright leaf: readable at chase distance, at the same radius and timing.
    for (let i = 0; i < ribbons.count; i++) {
      ribbons.getMatrixAt(i, m);
      if (Math.abs(new T.Vector3().setFromMatrixColumn(m, 0).length() - 1.24) < 1e-3) {
        expect(Math.abs(params.getW(i))).toBeGreaterThanOrEqual(0.2); expect(params.getX(i)).toBe(1);
      }
    }
    expect(gold()!.arc).toBeCloseTo(2 * Math.PI, 5);
    vfx.update(0.35, [open(0.35)], 1.35); expect(gold()!.arc).toBeCloseTo(Math.PI, 5);
    const steady = harness(); engage(steady.bus); steady.vfx.setGroundSampler(() => ({ y: 0.4, normal: { x: 0, y: 1, z: 0 } }));
    steady.vfx.update(0.02, [open()], 1); steady.vfx.update(1, [open()], 2);
    for (let i = 0; i < steady.ribbons.count; i++) {
      steady.ribbons.getMatrixAt(i, m);
      if (Math.abs(new T.Vector3().setFromMatrixColumn(m, 0).length() - 1.24) < 1e-3)
        expect(Math.abs(steady.ribbons.geometry.getAttribute('params').getZ(i))).toBeCloseTo(2 * Math.PI, 5);
    }
  });
});
describe('player abilities', () => {
  // A small world with a terrain RIDGE to the east (1.4–2.0 m out, 2.5 m high) and a LOW WALL to the north
  // (0.5 m high, 1.6 m out): combat's own hit query (sphere + clearPath with physics line of sight) is the judge.
  const world = () => {
    const terrain = terrainFromFn(-8, -8, 0.25, 65, 65, (x, z) => (x >= 1.4 && x <= 2.0 && Math.abs(z) < 1.2 ? 2.5 : 0));
    const lowWall = { id: 1, box: { min: { x: -1.5, y: 0, z: -1.8 }, max: { x: 1.0, y: 0.5, z: -1.6 } }, material: 'stone' } as Solid;
    const level = { backdrop: {}, terrain, solids: [lowWall], zones: [], rivers: [], decor: [], forts: [], spawns: { enemies: [] } } as unknown as Level;
    return { level, physics: new PhysicsWorld(level) };
  };
  const burst = (at: Vec3, normal: Vec3, physics?: PhysicsWorld, level?: Level) => {
    const { bus, vfx, ribbons, stamps } = harness(), player = runner('idle', 0);
    if (level) vfx.setLevel(level);
    if (physics) vfx.setPhysics(physics);
    vfx.update(0, [player], 0);
    bus.emit('throw', { pos: player.pos, ownerId: 1, projectileId: 7, vel: up, kind: 'fireBolt' });
    bus.emit('projectileImpact', { pos: at, projectileId: 7, onEntity: false, normal });
    const covers = (vfx as unknown as { burstCovers: { bits: Uint32Array; sectors: number; width: number }[] }).burstCovers;
    return { bus, vfx, ribbons, stamps, player, covers };
  };
  it('keeps each overlapping burst’s own mask: a second, open-ground impact does not repaint the first', () => {
    const { physics, level } = world();
    const { bus, vfx, ribbons, player, covers } = burst({ x: 0, y: 0.3, z: 0 }, { x: 0, y: 1, z: 0 }, physics, level);
    // A few frames in, the first burst has judged out past the ridge.
    for (let f = 1; f <= 20; f++) vfx.update(1 / 160, [player], f / 160);
    const first = covers[0] as unknown as { next: number; rays: Uint32Array; bits: Uint32Array };
    const judged = first.next, known = (1 << judged) - 1, before = Array.from(first.rays, r => r & known);
    expect(Math.min(...Array.from(first.bits))).toBeLessThan((1 << (judged - 1)) - 1); // clipped by the ridge
    // A second bolt lands in the open 0.05 s later, while the first is still burning.
    bus.emit('throw', { pos: player.pos, ownerId: 1, projectileId: 8, vel: up, kind: 'fireBolt' });
    bus.emit('projectileImpact', { pos: { x: -5, y: 0.3, z: 5 }, projectileId: 8, onEntity: false, normal: { x: 0, y: 1, z: 0 } });
    vfx.update(0.05, [player], 0.1);
    expect(Array.from(first.rays, r => r & known)).toEqual(before); // its judged samples are untouched
    // The first burst's rings are still arcs (clipped), the second's whole.
    const params = ribbons.geometry.getAttribute('params'), m = new T.Matrix4(), arcs = { first: [] as number[], second: [] as number[] };
    for (let i = 0; i < ribbons.count; i++) {
      ribbons.getMatrixAt(i, m);
      (Math.hypot(m.elements[12], m.elements[14]) < 1 ? arcs.first : arcs.second).push(Math.abs(params.getZ(i)));
    }
    expect(arcs.first.length).toBeGreaterThan(0); expect(Math.max(...arcs.first)).toBeLessThan(2 * Math.PI - 1e-3);
    expect(arcs.second.every(a => Math.abs(a - 2 * Math.PI) < 1e-6)).toBe(true);
  });
  it('shares one per-frame budget round-robin: a catch-up frame never spikes, and three bursts all show at once', () => {
    const { physics, level } = world();
    const { bus, vfx, ribbons, stamps, player, covers } = burst({ x: 0, y: 0.3, z: 0 }, { x: 0, y: 1, z: 0 }, physics, level);
    for (const [id, x] of [[8, -4], [9, 4]] as const) {
      bus.emit('throw', { pos: player.pos, ownerId: 1, projectileId: id, vel: up, kind: 'fireBolt' });
      bus.emit('projectileImpact', { pos: { x, y: 0.3, z: 4 }, projectileId: id, onEntity: false, normal: { x: 0, y: 1, z: 0 } });
    }
    // A view from above and behind all three, so their flames and flash are in front of the camera.
    const camera = (vfx as unknown as { camera: T.PerspectiveCamera }).camera;
    camera.position.set(0, 9, 14); camera.lookAt(0, 0, 2); camera.updateMatrixWorld();
    const checks = vi.spyOn(vfx as unknown as { bodyHit: () => boolean }, 'bodyHit');
    const budget = 10 * 2 * 96 + 3; // ten radial steps of one mask, plus each burst's centre
    const slotOf = (m: T.Matrix4) => (Math.hypot(m.elements[12], m.elements[14]) < 1 ? 0 : m.elements[12] < 0 ? 1 : 2);
    const shown = [Infinity, Infinity, Infinity], m = new T.Matrix4();
    // A 100 ms catch-up frame first, then 60 Hz.
    let now = 0.1; vfx.update(0.1, [player], now);
    for (;;) {
      expect(checks.mock.calls.length).toBeLessThanOrEqual(budget);
      const judged = covers.slice(0, 3).map(c => Math.min(28, (c as unknown as { next: number }).next - 1));
      for (let i = 0; i < ribbons.count; i++) {
        ribbons.getMatrixAt(i, m);
        const slot = slotOf(m);
        // Nothing drawn outside judged cells.
        const width = Math.abs(ribbons.geometry.getAttribute('params').getW(i));
        expect(new T.Vector3().setFromMatrixColumn(m, 0).length() * (1 + width * 1.44 * 0.038)).toBeLessThanOrEqual(judged[slot] * 0.125 + 1e-6);
        shown[slot] = Math.min(shown[slot], now);
      }
      // Its flames and flash count as showing too (they fill in from the centre first).
      const centres = [[0, 0], [-4, 4], [4, 4]];
      for (let i = 0; i < stamps.count; i++) {
        stamps.getMatrixAt(i, m);
        const d = centres.map(([x, z]) => Math.hypot(m.elements[12] - x, m.elements[14] - z)), near = d.indexOf(Math.min(...d));
        if (d[near] < 3.6 && m.elements[13] > 0) shown[near] = Math.min(shown[near], now);
      }
      if (now > 0.3) break;
      checks.mockClear(); now += 1 / 60; vfx.update(1 / 60, [player], now);
    }
    // Every burst is on screen within ~100 ms of landing (the round-robin keeps them all moving).
    for (const at of shown) expect(at).toBeLessThanOrEqual(0.1 + 1 / 60 + 1e-9);
  });
  it('draws the burst whole where there is no physics or level (study pages)', () => {
    const { covers } = burst({ x: 0, y: 0.3, z: -6 }, { x: 0, y: 1, z: 0 });
    expect(Math.min(...covers[0].bits)).toBe((1 << 28) - 1); // every cell open
  });
});
describe('Berserk activation', () => {
  const press = (bus: EventBus<GameEvents>, at: CharacterView) =>
    bus.emit('abilityUsed', { ownerId: 1, id: 'berserk', pos: at.pos, dir: { x: 0, y: 0, z: 1 } });
  const decalsOf = (scene: T.Scene) => scene.getObjectByName('Ink decals') as T.InstancedMesh;
  const screenHit = (vfx: InkVfx, ctx: CanvasRenderingContext2D) => {
    const fill = vi.fn(); ctx.fillRect = fill;
    vfx.drawScreen(ctx, 960, 540, 0, () => ({ visible: true, x: 0, y: 0 }));
    return fill.mock.calls.length > 0;
  };
  it('runs gather then eruption as explicit phases on its own sim-time age: nothing erupts before +0.15 s', () => {
    const { bus, vfx, stamps, scene, ctx } = harness(), player = runner('idle', 0);
    vfx.update(0, [player], 0);
    const quiet = stamps.count;
    press(bus, player);
    for (const age of [0, 0.149]) {
      vfx.update(age ? age : 0, [player], age);
      expect(decalsOf(scene).count, `age ${age}`).toBe(0);    // no floor shards before the peak
      expect(stamps.count, `age ${age}`).toBe(quiet);         // no spray before the peak
      expect(vfx.shakeOffset().length(), `age ${age}`).toBe(0);
      expect(screenHit(vfx, ctx), `age ${age}`).toBe(false);
    }
    // Just after the peak: the spray, the floor shards, the screen hit and the kick, all at once.
    vfx.update(0.002, [player], 0.151);
    expect(decalsOf(scene).count).toBe(10);
    expect(stamps.count - quiet).toBeGreaterThan(50);
    expect(screenHit(vfx, ctx)).toBe(true);
    expect(vfx.shakeOffset().length()).toBeGreaterThan(0.005);
    // +0.35 s: the floor is scattered fragments, never a ring.
    vfx.update(0.2, [player], 0.351);
    const { ribbons } = { ribbons: scene.getObjectByName('Ink ribbons') as T.InstancedMesh };
    const params = ribbons.geometry.getAttribute('params'), m = new T.Matrix4(), n = new T.Vector3();
    let floor = 0;
    for (let i = 0; i < ribbons.count; i++) {
      ribbons.getMatrixAt(i, m); n.setFromMatrixColumn(m, 2).normalize();
      if (Math.abs(n.y) < 0.9) continue; // the floor's own plane
      floor++;
      expect(Math.abs(params.getZ(i))).toBeLessThan(0.6);
    }
    expect(floor).toBeGreaterThanOrEqual(10);
    // The screen hit lasts a quarter second and the kick 0.4 s after the peak; all of it is gone by +0.65 s.
    vfx.update(0.05, [player], 0.401); expect(screenHit(vfx, ctx)).toBe(false);
    vfx.update(0.15, [player], 0.551); expect(vfx.shakeOffset().length()).toBe(0);
    vfx.update(0.1, [player], 0.651); expect(decalsOf(scene).count).toBe(0);
  });
  it('ages from the event’s own sim time: fired on the last tick of a six-tick catch-up frame, it peaks at stamp + 0.150 s', () => {
    const { bus, vfx, scene } = harness(), player = runner('idle', 0);
    let clock = 0;
    vfx.attach(bus, () => clock);
    vfx.update(0, [player], 0);
    // One render interval of six 60 Hz ticks; Berserk fires on the last, stamped with that tick's end time.
    for (let tick = 1; tick <= 6; tick++) {
      clock = tick / 60;
      if (tick === 6) press(bus, player);
    }
    const stamp = clock;
    vfx.update(0.1, [player], stamp);
    expect(decalsOf(scene).count).toBe(0);
    // Then 60 Hz renders: still gathering on tick 8 after the stamp, erupting on tick 9 (stamp + 0.150 s).
    for (let tick = 1; tick <= 9; tick++) {
      vfx.update(1 / 60, [player], stamp + tick / 60);
      expect(decalsOf(scene).count, `tick ${tick}`).toBe(tick < 9 ? 0 : 10);
    }
  });
  it('erupts on the brace tick with the real Sim clock and the game’s event time (tick 9, not tick 10)', () => {
    const terrain = terrainFromFn(-8, -8, 1, 17, 17, () => 0);
    const level = { backdrop: {}, terrain, solids: [], zones: [], rivers: [], decor: [], forts: [], spawns: { enemies: [] } } as unknown as Level;
    const sim = new Sim(level), { vfx, scene } = harness(), player = runner('idle', 0);
    let fire = false;
    sim.add({ id: 1, faction: 'player', update: (ctx: { events: EventBus<GameEvents> }) => {
      if (fire) { fire = false; ctx.events.emit('abilityUsed', { ownerId: 1, id: 'berserk', pos: player.pos, dir: { x: 0, y: 0, z: 1 } }); }
    } } as unknown as Actor);
    const stepDt = FIXED_DT;
    vfx.attach(sim.events, () => sim.time + stepDt); // exactly as src/game/main.ts
    // A long run first, so the summed clock carries the game's rounding.
    for (let i = 0; i < 1237; i++) sim.step(undefined, stepDt);
    vfx.update(0, [player], sim.time);
    // A six-tick catch-up frame; Berserk fires on its last tick.
    for (let tick = 1; tick <= 6; tick++) { fire = tick === 6; sim.step(undefined, stepDt); }
    vfx.update(6 * stepDt, [player], sim.time);
    expect(decalsOf(scene).count).toBe(0);
    for (let tick = 1; tick <= 10; tick++) {
      sim.step(undefined, stepDt);
      vfx.update(stepDt, [player], sim.time);
      expect(decalsOf(scene).count, `tick ${tick}`).toBe(tick < 9 ? 0 : 10);
    }
  });
  it('holds every element on one clock through hit-stop: spray, rings, screen hit and kick all freeze together', () => {
    const { bus, vfx, stamps, ribbons, ctx } = harness(), player = runner('idle', 0);
    vfx.update(0, [player], 0); press(bus, player);
    vfx.update(0.16, [player], 0.16);
    const snap = () => {
      const m = new T.Matrix4(); let sum = 0;
      for (let i = 0; i < stamps.count; i++) { stamps.getMatrixAt(i, m); sum += m.elements[12] + m.elements[13] * 3 + m.elements[0]; }
      return [stamps.count, ribbons.count, +sum.toFixed(6), +vfx.shakeOffset().length().toFixed(6), screenHit(vfx, ctx)];
    };
    const frozen = snap();
    expect(frozen[3]).toBeGreaterThan(0);
    for (let i = 0; i < 12; i++) vfx.update(1 / 60, [player], 0.16); // a fifth of a second of hit-stop
    expect(snap()).toEqual(frozen);
    vfx.update(1 / 60, [player], 0.16 + 1 / 60); expect(snap()).not.toEqual(frozen);
  });
  it('keeps chest-height ink off the nearest foe: no spray or rim over his direction on screen', () => {
    const { bus, vfx, stamps, ribbons } = harness(), player = runner('idle', 0);
    const foe = { kind: 'ninja', id: 2, pos: v3(0.7, 0, -10.5), anim: 'idle', vel: v3(0, 0, 0), height: 1.7, hp: 5, grounded: true } as CharacterView;
    vfx.update(0, [player, foe], 0); press(bus, player);
    const body = v3(0, 1.7 * 0.52, -6.5 - 0.3), gap = Math.atan2(foe.pos.y + 1.7 * 0.75 - body.y, foe.pos.x - body.x);
    const m = new T.Matrix4(), wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
    const params = ribbons.geometry.getAttribute('params'), n = new T.Vector3();
    let rims = 0;
    for (const t of [0.17, 0.22, 0.3, 0.4]) {
      vfx.update(t - 0.1, [player, foe], t); // berserk view off: only the activation's own ink is drawn
      for (let i = 0; i < stamps.count; i++) {
        stamps.getMatrixAt(i, m);
        const dx = m.elements[12] - body.x, dy = m.elements[13] - body.y;
        if (dx * dx + dy * dy < 0.04) continue;
        expect(Math.abs(wrap(Math.atan2(dy, dx) - gap)), `t ${t} stamp ${i}`).toBeGreaterThan(0.45);
      }
      // The rim (in the screen's plane) opens on him.
      for (let i = 0; i < ribbons.count; i++) {
        ribbons.getMatrixAt(i, m); n.setFromMatrixColumn(m, 2).normalize();
        if (n.z < 0.9) continue;
        rims++;
        expect(Math.abs(params.getZ(i))).toBeLessThanOrEqual(2 * Math.PI - 0.99);
      }
    }
    expect(rims).toBeGreaterThanOrEqual(3);
  });
});

describe('scaled master swipe reach', () => {
  const swell = 1.44 * 0.038;
  /** The farthest any ribbon of one swipe reaches over its whole life (instance radius × the shader's width swell). */
  const reach = (height: number, boss: CharacterView['boss'], e: Partial<GameEvents['swipe']>) => {
    const { bus, vfx, ribbons } = harness();
    const master = { kind: 'shogun', id: 9, boss, pos: v3(0, 0, -8), anim: 'attack', vel: v3(0, 0, 0), height, hp: 40, grounded: true } as CharacterView;
    vfx.update(0, [master], 0);
    bus.emit('swipe', { ownerId: 9, pos: v3(0, 1.2, -8), dir: v3(0, 0, 1), planeNormal: v3(0, 1, 0), comboIndex: 0, air: false,
      arc: 2.2, radius: 2.6, ...e } as GameEvents['swipe']);
    const params = ribbons.geometry.getAttribute('params'), m = new T.Matrix4(), col = new T.Vector3();
    let far = 0;
    for (let t = 1; t <= 40; t++) {
      vfx.update(1 / 60, [master], t / 60);
      for (let i = 0; i < ribbons.count; i++) {
        ribbons.getMatrixAt(i, m);
        far = Math.max(far, col.setFromMatrixColumn(m, 0).length() * (1 + Math.abs(params.getW(i)) * swell));
      }
    }
    return far;
  };
  const cuts: Partial<GameEvents['swipe']>[] = [
    {}, { comboIndex: 1 }, { comboIndex: 2 }, { air: true }, { style: 'wide' }, { style: 'heavy' }, { style: 'launcher' },
  ];
  /** The farthest ribbon VERTEX of one swipe in 3D from its centre over its whole life: the ribbon shader's own
   *  placement (ink.ts) of the 73 × 11 sweep vertices, through each instance's matrix. */
  const reach3d = (height: number, boss: CharacterView['boss'], e: Partial<GameEvents['swipe']>) => {
    const { bus, vfx, ribbons } = harness();
    const master = { kind: 'shogun', id: 9, boss, pos: v3(0, 0, -8), anim: 'attack', vel: v3(0, 0, 0), height, hp: 40, grounded: true } as CharacterView;
    vfx.update(0, [master], 0);
    const centre = new T.Vector3(0, 1.2, -8);
    bus.emit('swipe', { ownerId: 9, pos: centre.clone(), dir: v3(0, 0, 1), planeNormal: v3(0, 1, 0), comboIndex: 0, air: false,
      arc: 2.2, radius: 2.6, ...e } as GameEvents['swipe']);
    const params = ribbons.geometry.getAttribute('params'), m = new T.Matrix4(), p = new T.Vector3();
    let far = 0;
    for (let t = 1; t <= 40; t++) {
      vfx.update(1 / 60, [master], t / 60);
      for (let k = 0; k < ribbons.count; k++) {
        ribbons.getMatrixAt(k, m);
        const w = params.getW(k), width = Math.abs(w), wet = w < 0, start = params.getY(k), sweep = params.getZ(k);
        for (let i = 0; i <= 72; i++) {
          const u = i / 72, pressure = Math.pow(Math.sin(Math.PI * u), 0.61), load = Math.sin(u * Math.PI);
          const wave = Math.sin(u * 22 + width) + 0.44 * Math.sin(u * 58), curl = wet ? load * (load * 0.33 - 0.13) : 0;
          const angle = start + sweep * u;
          for (let j = 0; j <= 10; j++) {
            const theta = j / 10 * Math.PI * 2, yv = 0.5 * Math.cos(theta);
            const py = pressure * yv, pz = pressure * (0.24 * Math.sin(theta) - 0.61 * yv);
            const r = 1 - (0.5 - py) * width + load * width * wave * 0.038;
            p.set(r * Math.cos(angle), r * Math.sin(angle), pz + curl + load * wave * 0.029).applyMatrix4(m);
            far = Math.max(far, p.distanceTo(centre));
          }
        }
      }
    }
    return far;
  };
  it('keeps every ribbon vertex of the 2.5 m master’s swipes within the emitted radius in 3D (the live anti-air at 1.8 m)', () => {
    for (const radius of [1.8, 2.6]) for (const cut of cuts) {
      const far = reach3d(2.5, 'shogun', { ...cut, radius });
      expect(far, `${radius} ${JSON.stringify(cut)}`).toBeLessThanOrEqual(radius);
      expect(far, `${radius} ${JSON.stringify(cut)}`).toBeGreaterThan(radius * 0.97);
    }
  });
  it('keeps the 2.5 m master’s ink inside his published 2.6 m wedge and 1.8 m anti-air sphere, every cut', () => {
    for (const radius of [2.6, 1.8]) for (const cut of cuts) {
      const far = reach(2.5, 'shogun', { ...cut, radius });
      expect(far, `${radius} ${JSON.stringify(cut)}`).toBeLessThanOrEqual(radius + 1e-6);
      expect(far, `${radius} ${JSON.stringify(cut)}`).toBeGreaterThan(radius * 0.97); // and still reaches it
    }
  });
});

describe('abilities v2', () => {
  const fireAt = (o: Partial<GameEvents['projectileImpact']>) => {
    const { bus, vfx, ribbons, stamps } = harness(), player = runner('idle', 0);
    vfx.update(0, [player], 0);
    bus.emit('throw', { ownerId: 1, projectileId: 77, pos: v3(0, 1, -6), vel: v3(0, 0, -20), kind: 'fireBolt' });
    bus.emit('projectileImpact', { projectileId: 77, pos: v3(0, 0.5, -10), normal: v3(0, 1, 0), onEntity: false, ...o });
    return { vfx, ribbons, stamps, player };
  };
  it('draws a charged burst to its published radius and only to the per-sector reach (cover stops the flame)', () => {
    // 96 rays from +X toward +Z; a wall 2 m east (rays within ±8° of +X), open to 5 m elsewhere.
    const reach = Array.from({ length: 96 }, (_, i) => { const a = i * 360 / 96; return a <= 8 || a >= 352 ? 2 : 5; });
    const { vfx, ribbons } = fireAt({ level: 3, radius: 5, reach });
    const m = new T.Matrix4(), col = new T.Vector3(), params = ribbons.geometry.getAttribute('params');
    let wide = 0;
    for (let f = 1; f <= 30; f++) {
      vfx.update(1 / 60, [runner('idle', 0)], f / 60);
      for (let i = 0; i < ribbons.count; i++) {
        ribbons.getMatrixAt(i, m); const r = col.setFromMatrixColumn(m, 0).length();
        if (r <= 2.05) continue;
        wide = Math.max(wide, r);
        // A ring past the wall never spans due east (plane angle 0).
        const start = params.getY(i), sweep = params.getZ(i), rel = ((0 - start) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
        expect(sweep < 2 * Math.PI - 1e-6 && rel < sweep, `ring r ${r.toFixed(2)} spans east`).toBe(false);
      }
    }
    expect(wide).toBeGreaterThan(4); // it does reach well past the 3.5 m of a plain burst elsewhere
  });
  it('is heavier at level 3 than a plain burst: more flame and a darker outer ring', () => {
    const count = (level?: 1 | 2 | 3) => {
      const { vfx, ribbons, stamps } = fireAt(level ? { level, radius: 3.5, reach: Array(96).fill(3.5) } : {});
      vfx.update(1 / 60, [runner('idle', 0)], 1 / 60); vfx.update(4 / 60, [runner('idle', 0)], 5 / 60);
      return { stamps: stamps.count, ribbons: ribbons.count };
    };
    const one = count(1), three = count(3);
    expect(three.stamps).toBeGreaterThan(one.stamps); expect(three.ribbons).toBeGreaterThan(one.ribbons);
  });
  it('draws ink from a kill into the player on an ink spill, and nothing when it granted nothing', () => {
    const { bus, vfx, stamps } = harness(), player = runner('idle', 0);
    vfx.update(0, [player], 0);
    const strokes = () => (vfx as unknown as { strokes: { life: number; type: string }[] }).strokes.filter(s => s.life && s.type === 'siphon').length;
    bus.emit('inkSpill', { pos: v3(0, 0, -6.5), tier: 0, fire: 0, phase: 0, berserk: 0 }); expect(strokes()).toBe(0);
    bus.emit('inkSpill', { pos: v3(4, 0, -6.5), tier: 1, fire: 1.5, phase: 0, berserk: 0.5 }); expect(strokes()).toBe(1);
    vfx.update(0.2, [player], 0.2);
    const m = new T.Matrix4(); let between = 0;
    for (let i = 0; i < stamps.count; i++) { stamps.getMatrixAt(i, m); const x = m.elements[12]; if (x > 0.3 && x < 3.7) between++; }
    expect(between).toBeGreaterThanOrEqual(3);
  });
  it('lands the screen’s finish accent on a finisher', () => {
    const { bus, vfx } = harness(); vfx.update(0, [runner('idle', 0)], 0);
    bus.emit('finisher', { attackerId: 1, targetId: 5, pos: v3(0, 1, -8) });
    expect((vfx as unknown as { finish: number }).finish).toBe(1);
  });
});

describe('abilities v2 review fixes', () => {
  const fire = (o: Partial<GameEvents['projectileImpact']>, views: CharacterView[] = [runner('idle', 0)]) => {
    const { bus, vfx, ribbons, stamps } = harness();
    vfx.update(0, views, 0);
    bus.emit('throw', { ownerId: 1, projectileId: 77, pos: v3(0, 1, -6), vel: v3(0, 0, -20), kind: 'fireBolt' });
    bus.emit('projectileImpact', { projectileId: 77, pos: v3(0, 0.5, -10), normal: v3(0, 1, 0), onEntity: false, ...o });
    return { vfx, ribbons, stamps, views };
  };
  const live = (vfx: InkVfx) => (vfx as unknown as { flecks: { life: number }[] }).flecks.filter(f => f.life).length;
  it('keeps a charged burst inside its footprint: no free spray, every mark within the published reach', () => {
    // The bolt's own launch flecks (at the throw, 4 m away) are not the burst's: count only what the impact adds.
    const bare = fire({}).vfx, launch = live(bare) - 29; // a plain impact adds its legacy 23 + 6 flecks
    const { vfx, ribbons, stamps, views } = fire({ level: 3, radius: 5, reach: Array(32).fill(0.5) });
    expect(live(vfx)).toBe(launch);
    const m = new T.Matrix4(), col = new T.Vector3();
    for (let f = 1; f <= 30; f++) {
      vfx.update(1 / 60, views, f / 60);
      for (let i = 0; i < ribbons.count; i++) { ribbons.getMatrixAt(i, m); expect(col.setFromMatrixColumn(m, 0).length()).toBeLessThanOrEqual(0.5); }
      for (let i = 0; i < stamps.count; i++) {
        stamps.getMatrixAt(i, m);
        if (m.elements[14] > -8) continue; // the bolt's launch puffs at the throw
        expect(Math.hypot(m.elements[12], m.elements[14] + 10)).toBeLessThanOrEqual(0.5);
      }
    }
  });
  it('carries the published radius through the fallback when no reach comes with it', () => {
    const { vfx, ribbons, views } = fire({ level: 2, radius: 5 });
    const m = new T.Matrix4(), col = new T.Vector3();
    let far = 0;
    for (let f = 1; f <= 30; f++) {
      vfx.update(1 / 60, views, f / 60);
      for (let i = 0; i < ribbons.count; i++) { ribbons.getMatrixAt(i, m); far = Math.max(far, col.setFromMatrixColumn(m, 0).length()); }
    }
    expect(far).toBeGreaterThan(4); expect(far).toBeLessThanOrEqual(5);
  });
  it('draws a sector to the farther of its rays where they differ by more than a metre, else the nearer', () => {
    const mask = new BurstMask();
    const reach = Array(32).fill(5); reach[0] = 0.5; reach[8] = 4.4; // ray 0 thin cover; ray 8 within a metre
    mask.fromReach(v3(0, 0, 0), 5, reach);
    // Plane sector k spans world angles −(k+1)·w..−k·w; world angle +a (toward +Z) is plane sector at −a.
    const sectorAt = (deg: number) => Math.floor(((-deg * Math.PI / 180) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) / mask.width);
    expect(mask.clear(sectorAt(5), 0, 4.9)).toBe(true);   // between rays 0 (0.5) and 1 (5): the farther
    expect(mask.clear(sectorAt(85), 0, 4.5)).toBe(false);  // between rays 7 (5) and 8 (4.4): the nearer
    expect(mask.clear(sectorAt(85), 0, 4.2)).toBe(true);  // whole cells (5/28 m) within 4.4
  });
  it('fades a level-3 flame where it would cover a live enemy tell behind the burst', () => {
    const foe = { kind: 'ninja', id: 5, pos: v3(0, 0, -15.5), anim: 'windup', vel: v3(0, 0, 0), height: 1.7, hp: 3, grounded: true,
      telegraph: 'slash', telegraphCommitted: true } as CharacterView;
    const views = [runner('idle', 0), foe];
    const { vfx, stamps } = fire({ level: 3, radius: 5, reach: Array(32).fill(5) }, views);
    vfx.update(8 / 60, views, 8 / 60);
    const cam = (vfx as unknown as { camera: T.PerspectiveCamera }).camera, m = new T.Matrix4(), params = stamps.geometry.getAttribute('params');
    const tell = v3(0, 0.6 * 1.7, -15.5) as unknown as T.Vector3, t = new T.Vector3(tell.x, tell.y, tell.z).project(cam);
    let covering = 0;
    for (let i = 0; i < stamps.count; i++) {
      stamps.getMatrixAt(i, m);
      const p = new T.Vector3(m.elements[12], m.elements[13], m.elements[14]);
      if (Math.hypot(p.x, p.z + 10) > 5.2 || p.z < -14.5) continue; // the burst's own marks, in front of the foe
      const s = p.clone().project(cam);
      if (Math.hypot(s.x - t.x, s.y - t.y) < 0.08 && s.z < t.z) { covering++; expect(params.getX(i)).toBeLessThanOrEqual(0.3); }
    }
    expect(covering).toBeGreaterThan(0); // the case does arise: and every such flame is faded
  });
});

describe('the heavy’s armour', () => {
  const heavyView = { kind: 'ninja', ninjaClass: 'heavy', id: 7, pos: v3(0, 0, -8), anim: 'idle', vel: v3(0, 0, 0), height: 1.9, hp: 30, grounded: true } as CharacterView;
  const live = (vfx: InkVfx) => (vfx as unknown as { flecks: { life: number; size: number; color: T.Color; vel: T.Vector3; tile: Stamp }[] }).flecks.filter(f => f.life);
  /** The ricocheting blade itself: one 0.16 m shard. */
  const blade = (f: { tile: Stamp; size: number }) => f.tile === Stamp.Shard && f.size === 0.16;
  const strokes = (vfx: InkVfx, type: string) => (vfx as unknown as { strokes: { life: number; type: string }[] }).strokes.filter(s => s.life && s.type === type).length;
  const hitAt = (armoured?: 'heavy' | 'light') => {
    const { bus, vfx } = harness(); vfx.update(0, [heavyView], 0);
    bus.emit('hit', { attackerId: 1, targetId: 7, pos: v3(0, 1.2, -8), damage: 1, kind: 'swipe', dir: v3(0, 0, -1), killed: false, heavy: false, armoured });
    return { vfx, n: live(vfx).length, spill: strokes(vfx, 'spill'), mark: strokes(vfx, 'inkHit') };
  };
  it('lands a small dull spark through armour, heavy smaller than light, and keeps a clean hit’s full ink burst', () => {
    const clean = hitAt(), light = hitAt('light'), heavy = hitAt('heavy');
    expect(clean.mark).toBe(1); expect(clean.spill).toBe(1);
    expect(light.mark + light.spill + heavy.mark + heavy.spill).toBe(0);
    expect(heavy.n).toBeLessThan(light.n); expect(light.n).toBeLessThan(clean.n / 2.5);
    // Dull: steel and a little ink, no target-red bloom of a clean hit.
    const reds = (vfx: InkVfx) => live(vfx).filter(f => f.color.getHexString() === new T.Color(P.enemyRed).getHexString()).length;
    expect(reds(heavy.vfx)).toBeLessThanOrEqual(5); expect(reds(clean.vfx)).toBeGreaterThan(50);
  });
  it('clangs a guarded blow: a big burst, sparks and a streak thrown back toward the attacker, and a thrown weapon ricochets', () => {
    const { bus, vfx, stamps } = harness(); vfx.update(0, [heavyView], 0);
    bus.emit('deflect', { attackerId: 1, targetId: 7, pos: v3(0, 1.2, -8), dir: v3(0, 0, -1), guard: true });
    expect(strokes(vfx, 'guard')).toBe(1);
    const fl = live(vfx);
    expect(fl.length).toBeGreaterThanOrEqual(60);
    // Flung back along the recoil (+z, toward the attacker), on average.
    expect(fl.reduce((a, f) => a + f.vel.z, 0) / fl.length).toBeGreaterThan(1);
    vfx.update(1 / 60, [heavyView], 1 / 60);
    const m = new T.Matrix4(), params = stamps.geometry.getAttribute('params');
    let spill = 0;
    for (let i = 0; i < stamps.count; i++) { stamps.getMatrixAt(i, m); if (params.getY(i) === Stamp.Spill) spill++; }
    expect(spill).toBeGreaterThanOrEqual(1);
    // The clang sits on his armour toward the attacker, not inside him (melee contact is body-centred).
    const guardAt = (vfx as unknown as { strokes: { life: number; type: string; pos: T.Vector3 }[] }).strokes.find(s => s.life && s.type === 'guard')!.pos;
    expect(guardAt.z - heavyView.pos.z).toBeGreaterThan(0.45); expect(Math.abs(guardAt.x)).toBeLessThan(1e-9);
  });
  it('touches no projectile trail on a guard deflect: a sword clang leaves a passing shuriken, its own impact retires it', () => {
    for (const kind of [undefined, 'swipe', 'shuriken'] as const) {
      const t = harness(); t.vfx.update(0, [heavyView], 0);
      t.bus.emit('throw', { ownerId: 3, projectileId: 900, pos: v3(0, 1.2, -7), vel: v3(0, 0, -22), kind: 'shuriken' });
      t.vfx.update(1 / 60, [heavyView], 1 / 60);
      t.bus.emit('deflect', { attackerId: 1, targetId: 7, pos: v3(0, 1.2, -8), dir: v3(0, 0, -1), guard: true, kind } as GameEvents['deflect']);
      t.vfx.update(0, [heavyView], 1 / 60); // (the frame says whether a shuriken was evaded)
      expect(strokes(t.vfx, 'trail'), `kind ${kind}`).toBe(1);
      // A kind-less or sword clang has no ricochet blade.
      expect(live(t.vfx).some(blade), `kind ${kind}`).toBe(kind === 'shuriken');
      t.bus.emit('projectileImpact', { projectileId: 900, pos: v3(0, 1.2, -7.6), normal: v3(0, 0, 1), onEntity: true });
      expect(strokes(t.vfx, 'trail')).toBe(0);
    }
  });
  it('ricochets by what met the guard (#246’s kind): a Fire bolt splashes flame back, a sword only clangs', () => {
    const guarded = (kind?: string) => {
      const { bus, vfx } = harness(); vfx.update(0, [heavyView], 0);
      bus.emit('deflect', { attackerId: 1, targetId: 7, pos: v3(0, 1.2, -8), dir: v3(0, 0, -1), guard: true, kind } as GameEvents['deflect']);
      vfx.update(0, [heavyView], 0); return live(vfx);
    };
    const embers = (f: ReturnType<typeof guarded>) => f.filter(p => p.color.getHexString() === 'ff8121').length;
    expect(embers(guarded('fire'))).toBe(14);
    expect(embers(guarded('swipe'))).toBe(0);
    const sword = guarded('swipe').length, bare = guarded().length;
    expect(sword).toBe(bare); // no blade ricochet for a sword
    expect(guarded('shuriken').some(blade)).toBe(true); expect(guarded('swipe').some(blade)).toBe(false);
  });
  it('fits six Fire guard deflects in one frame in the fleck pool, overwriting nothing fresh', () => {
    const { bus, vfx } = harness(); vfx.update(0, [heavyView], 0);
    for (let i = 0; i < 6; i++) {
      bus.emit('deflect', { attackerId: 1, targetId: 7, pos: v3(i * 0.3, 1.2, -8), dir: v3(0, 0, -1), guard: true, kind: 'fire' } as GameEvents['deflect']);
    }
    const flecks = (vfx as unknown as { flecks: unknown[] }).flecks;
    expect(live(vfx).length).toBe(6 * 106);
    expect(live(vfx).length).toBeLessThanOrEqual(flecks.length);
  });
  it('leaves i-frame and invulnerability deflects as they were (no guard clang)', () => {
    const { bus, vfx } = harness(); vfx.update(0, [heavyView], 0);
    bus.emit('deflect', { attackerId: 1, targetId: 7, pos: v3(0, 1.2, -8) });
    expect(strokes(vfx, 'guard')).toBe(0); expect(strokes(vfx, 'flash')).toBe(1);
    expect(live(vfx).length).toBe(32); // the old gold and paper sparks
  });
});

describe('the two-stage Shogun’s tells', () => {
  const engage = (bus: EventBus<GameEvents>) => bus.emit('bossEngaged', { enemyId: 2, boss: 'shogun', name: 'The Shogun', fortId: 4 });
  const master = (extra: Partial<CharacterView> = {}) => ({ ...windup('shogun'), boss: 'shogun', anim: 'idle', pos: v3(0, 0, -5), height: 2.5, ...extra } as CharacterView);
  const positions = (mesh: T.InstancedMesh) => {
    const m = new T.Matrix4(), out: T.Vector3[] = [];
    for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m); out.push(new T.Vector3().setFromMatrixPosition(m)); }
    return out;
  };
  it('ends his clipped fire line at its two end planes: no painted pixel of any stamp lies past either end; the Empress keeps her caps', () => {
    const line = { kind: 'fireLine', a: v3(0, 0, -6), b: v3(8, 0, -6), halfWidth: 1.1, duration: 1 } as const;
    const his = harness(); engage(his.bus);
    his.bus.emit('groundTell', { ...line, ownerId: 2 });
    const clip = his.stamps.geometry.getAttribute('clip') as T.InstancedBufferAttribute;
    const m = new T.Matrix4(), c = new T.Vector3(), xa = new T.Vector3(), ya = new T.Vector3();
    let past = 0;
    for (const [dt, time] of [[0.2, 0.2], [0.4, 0.6], [0.3, 0.9]]) {
      his.vfx.update(dt, [master()], time);
      expect(his.stamps.count).toBeGreaterThan(10);
      for (let i = 0; i < his.stamps.count; i++) {
        his.stamps.getMatrixAt(i, m); c.setFromMatrixPosition(m); xa.setFromMatrixColumn(m, 0); ya.setFromMatrixColumn(m, 1);
        const [cx, cz, start, span] = [clip.getX(i), clip.getY(i), clip.getZ(i), clip.getW(i)];
        for (const [sx, sy] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
          const x = c.x + xa.x * sx + ya.x * sy, z = c.z + xa.z * sx + ya.z * sy;
          if (x <= 8 + 1e-6 && x >= -1e-6) continue; // between the end planes (the line runs along +X from x = 0 to 8)
          past++;
          // A painted corner past an end: its stamp must be clipped so that corner is discarded (the shader's test).
          expect(span).toBeGreaterThan(0);
          const rx = x - cx, rz = z - cz;
          const fromStart = Math.cos(start) * rz - Math.sin(start) * rx, toEnd = Math.cos(start + span) * rz - Math.sin(start + span) * rx;
          expect(fromStart >= 0 && toEnd <= 0).toBe(false);
        }
      }
    }
    expect(past).toBeGreaterThan(0); // the stamps' quads do reach past the ends: the clip is what stops the paint
    const hers = harness();
    hers.bus.emit('bossEngaged', { enemyId: 3, boss: 'dragonEmpress', name: 'The Dragon Empress', fortId: 2 });
    hers.bus.emit('groundTell', { ...line, ownerId: 3 }); hers.vfx.update(0.5, [], 0.5);
    // her lane burns its caps too (it asked for a stroke exactly on the outline, at 9.1; now small flames stand just inside it)
    const far = Math.max(...positions(hers.stamps).map(p => p.x)); expect(far).toBeGreaterThan(8.9); expect(far).toBeLessThanOrEqual(9.1);
  });

  it('marks where each of his bolts will strike while it flies, closing as it arrives, and clears when it is gone', () => {
    const { bus, vfx, scene } = harness();
    const terrain = terrainFromFn(-20, -30, 0.5, 81, 81, () => 0);
    const pillar = { id: 1, box: { min: { x: -1, y: 0, z: 4 }, max: { x: 1, y: 4, z: 5 } }, material: 'stone' } as Solid;
    const level = { backdrop: {}, terrain, solids: [pillar], zones: [], rivers: [], decor: [], forts: [], spawns: { enemies: [] } } as unknown as Level;
    vfx.setLevel(level); vfx.setPhysics(new PhysicsWorld(level));
    engage(bus); const him = master({ pos: v3(0, 2, -5) }); vfx.update(0, [him], 0);
    const decals = scene.getObjectByName('Ink decals') as T.InstancedMesh;
    // A bolt down to the floor 6 m ahead, and one into the pillar's face.
    const down = { id: 41, kind: 'fireBolt', owner: 'enemy', pos: v3(0, 3, -5), vel: v3(0, -8.5, 14.7), spin: 0, stuck: false, lifeLeft: 1 } as const;
    const wall = { id: 42, kind: 'fireBolt', owner: 'enemy', pos: v3(0, 2, -5), vel: v3(0, 0, 17), spin: 0, stuck: false, lifeLeft: 1 } as const;
    for (const s of [down, wall]) bus.emit('throw', { ownerId: 2, projectileId: s.id, pos: s.pos, vel: s.vel, kind: 'fireBolt' });
    vfx.update(1 / 60, [him], 1 / 60, [down, wall]);
    const at = positions(decals);
    const floor = at.filter(p => Math.abs(p.y) < 0.2 && Math.hypot(p.x, p.z - (-5 + 14.7 * 3 / 8.5)) < 1.3);
    const face = at.filter(p => Math.abs(p.z - 4) < 0.2 && Math.hypot(p.x, p.y - 2) < 1.3);
    expect(floor.length).toBeGreaterThan(10); expect(face.length).toBeGreaterThan(10);
    // Closing: the ring is tighter as the bolt nears its mark.
    const ring = (pts: T.Vector3[], c: T.Vector3) => Math.max(...pts.map(p => p.distanceTo(c)));
    const mark = new T.Vector3(0, 0, -5 + 14.7 * 3 / 8.5), early = ring(floor, mark);
    const near = { ...down, pos: v3(0, 0.6, mark.z - 0.6 * 14.7 / 8.5) };
    vfx.update(1 / 60, [him], 2 / 60, [near, wall]);
    const later = positions(decals).filter(p => Math.abs(p.y) < 0.2 && p.distanceTo(mark) < 1.3);
    expect(ring(later, mark)).toBeLessThan(early - 0.2);
    const past = { ...down, pos: v3(0, -0.5, mark.z + 0.5 * 14.7 / 8.5) }; // through its mark (deflected or missed)
    vfx.update(1 / 60, [him], 2.5 / 60, [past, wall]);
    expect(positions(decals).filter(p => Math.abs(p.y) < 0.2 && p.distanceTo(mark) < 1.3).length).toBe(0);
    vfx.update(1 / 60, [him], 3 / 60, []); // both landed
    expect(positions(decals).filter(p => p.distanceTo(mark) < 1.3 || Math.abs(p.z - 4) < 0.2).length).toBe(0);
  });
  const boltWorld = (wallAt: number) => {
    const h = harness();
    const terrain = terrainFromFn(-20, -30, 0.5, 81, 81, () => 0);
    const wall = { id: 1, box: { min: { x: -3, y: 0, z: -5 + wallAt }, max: { x: 3, y: 5, z: -4 + wallAt } }, material: 'stone' } as Solid;
    const level = { backdrop: {}, terrain, solids: [wall], zones: [], rivers: [], decor: [], forts: [], spawns: { enemies: [] } } as unknown as Level;
    h.vfx.setLevel(level); h.vfx.setPhysics(new PhysicsWorld(level));
    engage(h.bus);
    const him = master({ pos: v3(0, 0, -5) }); h.vfx.update(0, [him], 0);
    return { ...h, him, decals: () => h.scene.getObjectByName('Ink decals') as T.InstancedMesh };
  };
  it('marks only what a bolt reaches within its published life (Sol: a led shot marked a wall 0.689 s away with 0.666 s left)', () => {
    for (const [wallAt, lifeLeft, marked] of [[17 * 0.689, 0.666, false], [15.6, 0.61, false], [8, 0.61, true], [8, undefined, false]] as const) {
      const { bus, vfx, him, decals } = boltWorld(wallAt);
      const shot = { id: 61, kind: 'fireBolt', owner: 'enemy', pos: v3(0, 1.6, -5), vel: v3(0, 0, 17), spin: 0, stuck: false, ...(lifeLeft === undefined ? {} : { lifeLeft }) } as const;
      bus.emit('throw', { ownerId: 2, projectileId: 61, pos: shot.pos, vel: shot.vel, kind: 'fireBolt' });
      vfx.update(1 / 60, [him], 1 / 60, [shot]);
      const onWall = positions(decals()).filter(p => Math.abs(p.z - (-5 + wallAt)) < 0.2 && Math.hypot(p.x, p.y - 1.6) < 1.3);
      expect(onWall.length > 10).toBe(marked);
    }
  });
  it('drops a cached ring when the bolt can no longer reach it in time (Sol: slowed 8 %, 0.749 s away with 0.719 s left)', () => {
    const wallAt = 8;
    const { bus, vfx, him, decals } = boltWorld(wallAt);
    const onWall = () => positions(decals()).filter(p => Math.abs(p.z - (-5 + wallAt)) < 0.2 && Math.hypot(p.x, p.y - 1.6) < 1.3).length;
    const shot = { id: 81, kind: 'fireBolt' as const, owner: 'enemy' as const, pos: v3(0, 1.6, -5), vel: v3(0, 0, 17), spin: 0, stuck: false, lifeLeft: 1 };
    bus.emit('throw', { ownerId: 2, projectileId: 81, pos: shot.pos, vel: shot.vel, kind: 'fireBolt' });
    vfx.update(1 / 60, [him], 1 / 60, [shot]); expect(onWall()).toBeGreaterThan(10);
    // Slowed by 8 % (under the re-aim threshold: no new raycast) with less life than it now needs.
    const remaining = 0.749 * 17 * 0.92;
    const slowed = { ...shot, pos: v3(0, 1.6, -5 + wallAt - remaining), vel: v3(0, 0, 17 * 0.92), lifeLeft: 0.719 };
    vfx.update(1 / 60, [him], 2 / 60, [slowed]); expect(onWall()).toBe(0);
    // Its life published again with room to spare: the ring is back (same cached mark).
    vfx.update(1 / 60, [him], 3 / 60, [{ ...slowed, lifeLeft: 0.9 }]); expect(onWall()).toBeGreaterThan(10);
    // Its life no longer published: no ring.
    const { lifeLeft: _, ...unknown } = slowed;
    vfx.update(1 / 60, [him], 4 / 60, [unknown]); expect(onWall()).toBe(0);
  });
  it('moves its mark when a live bolt is re-aimed under the same id', () => {
    const { bus, vfx, him, decals } = boltWorld(30);
    const shot = { id: 71, kind: 'fireBolt' as const, owner: 'enemy' as const, pos: v3(0, 3, -5), vel: v3(0, -8.5, 14.7), spin: 0, stuck: false, lifeLeft: 1.5 };
    bus.emit('throw', { ownerId: 2, projectileId: 71, pos: shot.pos, vel: shot.vel, kind: 'fireBolt' });
    vfx.update(1 / 60, [him], 1 / 60, [shot]);
    const first = new T.Vector3(0, 0, -5 + 14.7 * 3 / 8.5);
    const near = (pts: T.Vector3[], c: T.Vector3) => pts.filter(p => Math.abs(p.y) < 0.2 && p.distanceTo(c) < 1.3).length;
    expect(near(positions(decals()), first)).toBeGreaterThan(10);
    // Redirected (a deflection): now down and to his right, from where it is.
    const redirected = { ...shot, pos: v3(0, 2.8, -4.7), vel: v3(8, -8.5, 12), lifeLeft: 1.48 };
    vfx.update(1 / 60, [him], 2 / 60, [redirected]);
    const t = 2.8 / 8.5, second = new T.Vector3(8 * t, 0, -4.7 + 12 * t);
    expect(first.distanceTo(second)).toBeGreaterThan(2);
    expect(near(positions(decals()), first)).toBe(0);
    expect(near(positions(decals()), second)).toBeGreaterThan(10);
  });
  it('holds a glint along his katana through the heavy cut’s tell, and none without it', () => {
    const { bus, vfx, scene, stamps } = harness(); engage(bus);
    const blade = scene.userData.masterBlade = { id: 2, time: 0, grip: new T.Vector3(0.4, 1.4, -4.6), tip: new T.Vector3(0.4, 2.6, -4.2), inkTip: new T.Vector3(0.4, 2.8, -4.1) };
    const near = (p: T.Vector3) => p.distanceTo(blade.tip) < 0.05;
    vfx.update(1 / 60, [master({ anim: 'windup' })], 0);
    expect(positions(stamps).filter(near).length).toBe(0);
    for (let i = 1; i <= 27; i++) { // the 0.45 s tell
      blade.time = i / 60;
      vfx.update(1 / 60, [master({ anim: 'windup', heavyCut: true })], i / 60);
      expect(positions(stamps).filter(near).length).toBe(2); // gold under paper, every frame of the tell
    }
    blade.time = 0.5; vfx.update(1 / 60, [master({ anim: 'attack' })], 0.5);
    expect(positions(stamps).filter(near).length).toBe(0);
  });
});

describe('the Empress\'s meteor', () => {
  // In front of the harness camera (at the origin, looking down −Z).
  const meteor = { ownerId: 7, kind: 'meteor' as const, a: v3(1, 0, -10), box: { min: v3(-1.5, 0, -11.5), max: v3(3.5, 0, -8.5) },
    from: v3(-4, 6, -16), duration: 1, startTime: 0 };
  const params = (s: T.InstancedMesh) => s.geometry.getAttribute('params');
  const count = (s: T.InstancedMesh, tile: number) => { let n = 0; for (let i = 0; i < s.count; i++) if (params(s).getY(i) === tile) n++; return n; };
  it('groundTellCancel calls the meteor off whenever it arrives: before the blast no flash or embers; after it, nothing more drawn', () => {
    const blast = (cancelAt: number | null) => {
      const { bus, vfx, stamps } = harness();
      vfx.update(0, [], 0);
      bus.emit('groundTell', { ...meteor, tellId: 3 });
      vfx.update(0.5, [], 0.5);
      if (cancelAt !== null && cancelAt < 1) bus.emit('groundTellCancel', { ownerId: 7, tellId: 3 });
      vfx.update(0.52, [], 1.02);
      if (cancelAt !== null && cancelAt >= 1) { bus.emit('groundTellCancel', { ownerId: 7, tellId: 3 }); vfx.update(0.02, [], 1.04); }
      return count(stamps, Stamp.Star);
    };
    expect(blast(null)).toBeGreaterThanOrEqual(1);
    expect(blast(0.5)).toBe(0);
    expect(blast(1.02)).toBe(0);
  });
  it('draws its own mark and the dragon\'s dive (not a fire tell), then the blast\'s embers and impact, then nothing', () => {
    const { bus, vfx, stamps } = harness();
    vfx.update(0, [], 0);
    bus.emit('groundTell', meteor);
    vfx.update(0.5, [], 0.5);
    expect(count(stamps, Stamp.Stroke)).toBeGreaterThan(20); // the mark's border, seep and accent
    // The dragon: brush body segments well beyond the mark's own dry-brush teeth (one per border segment).
    expect(count(stamps, Stamp.Brush)).toBeGreaterThan(30);
    vfx.update(0.52, [], 1.02); // the blast has landed
    expect(count(stamps, Stamp.Star)).toBeGreaterThanOrEqual(1); // the flash
    expect(count(stamps, Stamp.Bead)).toBeGreaterThan(10); // embers flying
    vfx.update(1, [], 2.2);
    expect(count(stamps, Stamp.Stroke) + count(stamps, Stamp.Star)).toBe(0);
  });
  it('burns its struck top for burnFor seconds after the blast, then nothing (it emits no fire zone)', () => {
    const { bus, vfx, stamps } = harness();
    const zones = vi.fn(); bus.on('fireZone', zones);
    vfx.update(0, [], 0);
    bus.emit('groundTell', { ...meteor, burnFor: 2 });
    vfx.update(1.5, [], 1.5); // the impact has played; it burns
    expect(count(stamps, Stamp.Rise)).toBeGreaterThan(10);
    vfx.update(1.4, [], 2.9); expect(count(stamps, Stamp.Rise)).toBeGreaterThan(10);
    vfx.update(0.2, [], 3.1); expect(count(stamps, Stamp.Rise) + count(stamps, Stamp.Stroke)).toBe(0);
    expect(zones).not.toHaveBeenCalled();
  });
  it('the reviewer\'s repro: a lit announced burn is held at full strength until its owner\'s groundTellEnd (never faded on the clock while it can hurt), drawn on that frame, gone after', () => {
    const { bus, vfx, stamps } = harness();
    const maxWash = () => { let a = 0; for (let i = 0; i < stamps.count; i++) if (params(stamps).getY(i) === Stamp.Stroke) a = Math.max(a, params(stamps).getX(i)); return a; };
    vfx.update(0, [], 0);
    bus.emit('groundTell', { ...meteor, burnFor: 2.5, tellId: 4, litEvent: true, dangerStart: 1 });
    vfx.update(0.5, [], 0.5);
    vfx.update(0.5, [], 1.0); bus.emit('groundTellLit', { ownerId: 7, tellId: 4 }); // the blast
    for (const t of [2.0, 3.0, 3.4833]) { vfx.update(0.1, [], t); expect(count(stamps, Stamp.Rise), `at ${t}`).toBeGreaterThan(10); }
    // Past its nominal burnFor (lit + 2.5): a hit-stop delayed its last burning step; it still burns, at full strength.
    vfx.update(1 / 60, [], 3.5183); expect(count(stamps, Stamp.Rise)).toBeGreaterThan(10); expect(maxWash()).toBeGreaterThan(0.4);
    // Its end, on the step it last burned: drawn on that frame, at full strength; gone on the next.
    bus.emit('groundTellEnd', { ownerId: 7, tellId: 4 });
    vfx.update(1 / 60, [], 3.535); expect(count(stamps, Stamp.Rise)).toBeGreaterThan(10); expect(maxWash()).toBeGreaterThan(0.4);
    vfx.update(1 / 60, [], 3.5517); expect(count(stamps, Stamp.Rise) + count(stamps, Stamp.Stroke)).toBe(0);
  });
  // THE REAL EVENT ORDER of a lethal step (the reviewer's repro): playerDied → hit → groundTellEnd / groundTellLit, one step.
  const lethal = (bus: EventBus<GameEvents>, then: () => void) => {
    bus.emit('playerDied', {} as GameEvents['playerDied']);
    bus.emit('hit', { attackerId: 7, targetId: 1, pos: v3(1, 0.5, -10), damage: 1, kind: 'enemyFire', dir: v3(0, 0, 1), killed: true, heavy: false } as never);
    then();
  };
  it('a LETHAL last burn tick is still drawn on its own frame (death cleanup waits for it), then nothing', () => {
    const { bus, vfx, stamps } = harness();
    bus.emit('bossEngaged', { enemyId: 7, fortId: 2, name: 'The Dragon Empress' });
    vfx.update(0, [], 0);
    bus.emit('groundTell', { ...meteor, burnFor: 2.5, tellId: 5, litEvent: true, dangerStart: 1 });
    vfx.update(0.5, [], 0.5); vfx.update(0.5, [], 1.0); bus.emit('groundTellLit', { ownerId: 7, tellId: 5 });
    vfx.update(0.1, [], 3.3); expect(count(stamps, Stamp.Rise)).toBeGreaterThan(10);
    lethal(bus, () => bus.emit('groundTellEnd', { ownerId: 7, tellId: 5 }));
    vfx.update(1 / 60, [], 3.3183); expect(count(stamps, Stamp.Rise), 'the damage frame').toBeGreaterThan(10);
    vfx.update(1 / 60, [], 3.335); expect(count(stamps, Stamp.Rise) + count(stamps, Stamp.Stroke)).toBe(0);
  });
  it('a LETHAL first impact is still drawn on its own frame: its flash and embers', () => {
    const { bus, vfx, stamps } = harness();
    bus.emit('bossEngaged', { enemyId: 7, fortId: 2, name: 'The Dragon Empress' });
    vfx.update(0, [], 0);
    bus.emit('groundTell', { ...meteor, burnFor: 2.5, tellId: 6, litEvent: true, dangerStart: 1 });
    vfx.update(0.5, [], 0.5);
    lethal(bus, () => bus.emit('groundTellLit', { ownerId: 7, tellId: 6 }));
    vfx.update(0.02, [], 0.52); expect(count(stamps, Stamp.Star), 'the blast\'s flash on the damage frame').toBeGreaterThanOrEqual(1);
  });
  // MULTI-STEP FRAMES (the loop batches fixed steps, src/core/loop.ts): a hit in step 1 and a disengage, defeat or death in
  // step 2, all before one render. The hit's frame is drawn in full; the cleanup runs from the next frame.
  const burning = (tellId: number) => {
    const h = harness();
    h.bus.emit('bossEngaged', { enemyId: 7, fortId: 2, name: 'The Dragon Empress' });
    h.vfx.update(0, [], 0);
    h.bus.emit('groundTell', { ...meteor, burnFor: 2.5, tellId, litEvent: true, dangerStart: 1 });
    h.vfx.update(0.5, [], 0.5); h.vfx.update(0.5, [], 1.0); h.bus.emit('groundTellLit', { ownerId: 7, tellId });
    h.vfx.update(0.1, [], 3.3); expect(count(h.stamps, Stamp.Rise)).toBeGreaterThan(10);
    return h;
  };
  const hitHim = (bus: EventBus<GameEvents>, killed: boolean) =>
    bus.emit('hit', { attackerId: 7, targetId: 1, pos: v3(1, 0.5, -10), damage: 1, kind: 'enemyFire', dir: v3(0, 0, 1), killed, heavy: false } as never);
  it.each(['disengage', 'defeat', 'her death'] as const)('two steps in one frame — the lethal last burn tick in step 1, %s in step 2: its frame drawn, then gone', end => {
    const { bus, vfx, stamps } = burning(9);
    // step 1: his death, the hit, the burn's end
    bus.emit('playerDied', {} as GameEvents['playerDied']); hitHim(bus, true);
    bus.emit('groundTellEnd', { ownerId: 7, tellId: 9 });
    // step 2
    if (end === 'disengage') bus.emit('bossDisengaged', { enemyId: 7, fortId: 2 });
    else if (end === 'defeat') bus.emit('bossDefeated', { enemyId: 7, fortId: 2, boss: 'dragonEmpress' });
    else bus.emit('hit', { attackerId: 1, targetId: 7, pos: v3(0, 1, -12), damage: 9, kind: 'sword', dir: v3(0, 0, -1), killed: true, heavy: false } as never);
    vfx.update(1 / 30, [], 3.3333); expect(count(stamps, Stamp.Rise), 'the damage frame').toBeGreaterThan(10);
    vfx.update(1 / 30, [], 3.3667); expect(count(stamps, Stamp.Rise) + count(stamps, Stamp.Stroke)).toBe(0);
  });
  it('two steps in one frame — a surviving burn hit in step 1, her disengage in step 2: the burn is drawn on that frame, gone from the next', () => {
    const { bus, vfx, stamps } = burning(10);
    hitHim(bus, false); // step 1
    bus.emit('bossDisengaged', { enemyId: 7, fortId: 2 }); // step 2 (the mechanics purge her fire here)
    vfx.update(1 / 30, [], 3.3333); expect(count(stamps, Stamp.Rise), 'the hit\'s frame').toBeGreaterThan(10);
    vfx.update(1 / 30, [], 3.3667); expect(count(stamps, Stamp.Rise)).toBe(0);
  });
  it('two steps in one frame — a lit ring hits him in step 1, she is killed in step 2: the ring drawn on that frame, gone from the next', () => {
    const { bus, vfx } = harness();
    bus.emit('bossEngaged', { enemyId: 7, fortId: 2, name: 'The Dragon Empress' });
    vfx.update(0, [], 0);
    bus.emit('groundTell', { ownerId: 7, kind: 'fireRing', a: v3(0, 0, -10), radius: 8, halfWidth: 1.1, duration: 2.3, startTime: 0, dangerStart: 0.7, tellId: 11, litEvent: true });
    vfx.update(0.5, [], 0.5); bus.emit('groundTellLit', { ownerId: 7, tellId: 11 }); vfx.update(0.5, [], 1.0);
    hitHim(bus, false); // step 1
    bus.emit('hit', { attackerId: 1, targetId: 7, pos: v3(0, 1, -12), damage: 9, kind: 'sword', dir: v3(0, 0, -1), killed: true, heavy: false } as never); // step 2
    bus.emit('bossDefeated', { enemyId: 7, fortId: 2, boss: 'dragonEmpress' });
    vfx.update(1 / 30, [], 1.0333); expect(flamesOf(vfx).length, 'the hit\'s frame').toBeGreaterThan(20);
    vfx.update(1 / 30, [], 1.0667); expect(flamesOf(vfx)).toHaveLength(0);
  });
  it('a cleanup queued in the NEXT frame\'s steps waits for that frame too (a death between two renders, then a disengage before the next)', () => {
    const { bus, vfx, stamps } = burning(12);
    bus.emit('playerDied', {} as GameEvents['playerDied']); hitHim(bus, true); // frame A's steps
    vfx.update(1 / 30, [], 3.3333); expect(count(stamps, Stamp.Rise)).toBeGreaterThan(10); // frame A: drawn
    vfx.update(1 / 30, [], 3.3667); expect(count(stamps, Stamp.Rise)).toBe(0); // frame B: gone
  });
  it('a LETHAL ring close is still drawn on its own frame (death cleanup waits for it), then nothing', () => {
    const { bus, vfx } = harness();
    bus.emit('bossEngaged', { enemyId: 7, fortId: 2, name: 'The Dragon Empress' });
    vfx.update(0, [], 0);
    bus.emit('groundTell', { ownerId: 7, kind: 'fireRing', a: v3(0, 0, -10), radius: 8, halfWidth: 1.1, duration: 2.3, startTime: 0, dangerStart: 0.7, tellId: 8, litEvent: true });
    vfx.update(0.5, [], 0.5); bus.emit('groundTellLit', { ownerId: 7, tellId: 8 });
    vfx.update(0.2, [], 0.7); vfx.update(1.5, [], 2.2); expect(flamesOf(vfx).length).toBeGreaterThan(10);
    lethal(bus, () => bus.emit('groundTellEnd', { ownerId: 7, tellId: 8 })); // its closing step
    vfx.update(0.1, [], 2.3); expect(flamesOf(vfx).length, 'the closing ring on the damage frame').toBeGreaterThan(10);
    vfx.update(1 / 60, [], 2.3167); expect(flamesOf(vfx)).toHaveLength(0);
  });
  it('is cancelled at once by her disengage (no flash or burn at the old impact time, despite the fight\'s hold)', () => {
    const { bus, vfx, stamps } = harness();
    const her = windup('shogun'); her.id = 7; her.boss = 'dragonEmpress';
    bus.emit('bossEngaged', { enemyId: 7, fortId: 2, name: 'The Dragon Empress', boss: 'dragonEmpress' });
    vfx.update(0, [her], 0); bus.emit('groundTell', { ...meteor, burnFor: 2 }); vfx.update(0.5, [her], 0.5);
    expect(count(stamps, Stamp.Stroke)).toBeGreaterThan(20);
    bus.emit('bossDisengaged', { enemyId: 7, fortId: 2 });
    vfx.update(0.02, [her], 0.52); vfx.update(0.02, [her], 0.54); expect(count(stamps, Stamp.Stroke)).toBe(0); // the mark and the dive gone (after its own frame)
    vfx.update(0.53, [her], 1.05); vfx.update(0.45, [her], 1.5);
    expect(count(stamps, Stamp.Star) + count(stamps, Stamp.Rise)).toBe(0); // no flash, no burn
  });
  it('is cancelled by her defeat, or her death, before it lands', () => {
    for (const end of ['defeat', 'death'] as const) {
      const { bus, vfx, stamps } = harness();
      const her = windup('shogun'); her.id = 7; her.boss = 'dragonEmpress';
      bus.emit('bossEngaged', { enemyId: 7, fortId: 2, name: 'The Dragon Empress', boss: 'dragonEmpress' });
      vfx.update(0, [her], 0); bus.emit('groundTell', meteor); vfx.update(0.3, [her], 0.3);
      expect(count(stamps, Stamp.Stroke)).toBeGreaterThan(20);
      if (end === 'defeat') bus.emit('bossDefeated', { enemyId: 7, fortId: 2, boss: 'dragonEmpress' }); else her.hp = 0;
      vfx.update(0.02, [her], 0.32); vfx.update(0.8, [her], 1.12);
      expect(count(stamps, Stamp.Stroke) + count(stamps, Stamp.Star)).toBe(0);
    }
  });
});

describe('the Hollow Ronin’s marked cuts', () => {
  it('draws a numeral chip only where the camera sees its floor mark: none floating on a wall or platform side in front', () => {
    // Flat ground; the camera 10 m south of the mark, 2 m up, looking at it. A 4 m wall stands between them (or not).
    const run = (wall: boolean) => {
      const { vfx, bus, camera } = harness();
      const terrain = terrainFromFn(-16, -16, 0.5, 65, 65, () => 0);
      const solids = wall ? [{ id: 1, box: { min: { x: -4, y: 0, z: 4 }, max: { x: 4, y: 4, z: 5 } }, material: 'wood' } as Solid] : [];
      const level = { backdrop: {}, terrain, solids, zones: [], rivers: [], decor: [], forts: [], spawns: { enemies: [] } } as unknown as Level;
      vfx.setPhysics(new PhysicsWorld(level));
      camera.position.set(0, 2, 10); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
      vfx.update(1 / 60, [], 0.9);
      bus.emit('groundTell', { ownerId: 7, kind: 'cutWedge', a: v3(0, 0, 0), radius: 2.6, duration: 0.6, startTime: 1, yaw: Math.PI, halfAngleDeg: 60, portalId: 0, index: 2 });
      vfx.update(1 / 60, [], 1.3);
      let bars = 0;
      const c = new Proxy({}, { get: (_t, k) => (k === 'stroke' ? () => { bars++; } : String(k).startsWith('create') ? () => ({ addColorStop() {} }) : () => {}), set: () => true }) as unknown as CanvasRenderingContext2D;
      vfx.drawScreen(c, 1280, 720, 1.3, () => ({ x: 640, y: 360, visible: true }));
      return bars;
    };
    expect(run(false)).toBe(2); // in plain sight: 二
    expect(run(true)).toBe(0); // behind the wall: no chip on the wall's face
  });
  const R = 2.6, HALF = 60;
  const cut = (ownerId: number, x: number, o: { index?: number; portalId?: number; startTime?: number; yaw?: number } = {}) => ({
    ownerId, kind: 'cutWedge' as const, a: v3(x, 0, 0), radius: R, halfAngleDeg: HALF, yaw: o.yaw ?? 0, duration: 0.6,
    startTime: o.startTime ?? 1, index: o.index, portalId: o.portalId });
  /** The floor stamps drawn this frame, grouped by the mark they belong to (marks sit 20 m apart along +X). */
  function marks(decals: T.InstancedMesh, base: number) {
    const m4 = new T.Matrix4(), at = new T.Vector3(), sc = new T.Vector3(), q = new T.Quaternion();
    const by = new Map<number, { x: number; z: number; y: number }[]>();
    for (let i = base; i < decals.count; i++) {
      decals.getMatrixAt(i, m4); m4.decompose(at, q, sc);
      const k = Math.round(at.x / 20) * 20;
      if (!by.has(k)) by.set(k, []);
      by.get(k)!.push({ x: at.x - k, z: at.z, y: at.y });
    }
    return by;
  }
  it('draws each cut as a wedge on the floor along its yaw, with its place in the string past the rim', () => {
    const { vfx, bus, scene } = harness();
    const decals = scene.getObjectByName('Ink cut marks') as T.InstancedMesh;
    vfx.update(1 / 60, [], 0.9); const base = decals.count;
    bus.emit('groundTell', cut(7, 0, { index: 1 })); bus.emit('groundTell', cut(7, 20, { index: 2 }));
    bus.emit('groundTell', cut(7, 40, { index: 3 })); bus.emit('groundTell', cut(7, 60)); // a single cut: no numeral
    vfx.update(1 / 60, [], 1.4);
    const by = marks(decals, base - 0);
    const counts: number[] = [];
    for (const k of [0, 20, 40, 60]) {
      const pts = by.get(k)!;
      expect(pts.length).toBeGreaterThan(30);
      for (const p of pts) {
        const d = Math.hypot(p.x, p.z);
        expect(Math.abs(p.y - 0.05)).toBeLessThan(1e-3); // laid on the floor
        if (d > 0.3) expect(Math.abs(Math.atan2(p.x, p.z))).toBeLessThan((HALF * Math.PI) / 180 + 0.02); // inside the wedge round yaw 0 (+Z)
        expect(d).toBeLessThan(R + 0.01); // no further than the blade reaches
      }
      counts.push(pts.length);
    }
    expect(new Set(counts).size).toBe(1); // the same wedge for each
    // 一 二 三: each cut's place in its string, drawn on screen at its floor mark; a single cut has none.
    const c = new Proxy({}, { get: () => () => {}, set: () => true }) as unknown as CanvasRenderingContext2D;
    const seen: number[] = [];
    const bars = vfx.cutMarks.drawScreen(c, 1.4, p => { seen.push(Math.round(p.x / 20) * 20); return { x: 0, y: 0, visible: true }; });
    expect(bars).toBe(1 + 2 + 3);
    expect(seen.sort((a, b) => a - b)).toEqual([0, 20, 40]); // one numeral per string mark, at its own mark
    expect(vfx.cutMarks.drawScreen(c, 1.4, () => ({ x: 0, y: 0, visible: false }))).toBe(0); // off screen: nothing
  });
  it('takes the event exactly as the Ronin emits it (no b, no halfWidth) into a live mark, never into the fire tells', () => {
    const { vfx, bus, scene } = harness();
    const decals = scene.getObjectByName('Ink cut marks') as T.InstancedMesh;
    vfx.update(1 / 60, [], 0.9); const base = decals.count;
    // ronin.ts emitMark: { ownerId, kind, a, radius, duration, startTime, yaw, halfAngleDeg, portalId, index? }
    bus.emit('groundTell', { ownerId: 7, kind: 'cutWedge', a: v3(0, 0, 0), radius: 2.6, duration: 0.6, startTime: 1, yaw: 0.4, halfAngleDeg: 60, portalId: 0, index: 2 });
    expect(vfx.cutMarks.count).toBe(1); // a slot is live at once
    vfx.update(1 / 60, [], 1.3);
    expect(decals.count - base).toBeGreaterThan(30); // and the wedge is drawn
    // The fire-tell slots stay idle (before, a 'cutWedge' went there and was dropped for want of `b` / `halfWidth`).
    expect((vfx as unknown as { warnings: { remaining: number }[] }).warnings.every(w => !w.remaining)).toBe(true);
  });
  for (const top of [0.8, 1.2, 1.6]) it(`across a terrace edge (${top} m): the wedge lies on the surface the player stands on, not the floor under it`, () => {
    // The game's own VFX sampler (main.ts vfxGroundSampler): physics groundHeight from just above nearY.
    const terrain = terrainFromFn(-8, -8, 0.25, 65, 65, () => 0);
    const terrace = { id: 1, box: { min: { x: -3, y: 0, z: 1.5 }, max: { x: 3, y: top, z: 5 } }, material: 'stone' } as Solid;
    const level = { backdrop: {}, terrain, solids: [terrace], zones: [], rivers: [], decor: [], forts: [], spawns: { enemies: [] } } as unknown as Level;
    const physics = new PhysicsWorld(level);
    const sample = (x: number, z: number, nearY: number) => ({ y: physics.groundHeight(x, z, nearY + 0.5).y, normal: { x: 0, y: 1, z: 0 } });
    const onTop = (x: number, z: number) => Math.abs(x) <= 3 && z >= 1.5 && z <= 5;
    for (const [from, yaw] of [[v3(0, 0, 0), 0], [v3(0, top, 3.4), Math.PI]] as const) {
      // Up: he cuts from the floor at a player 2 m away on the terrace. Down: from the terrace top at one on the floor.
      const { vfx, bus, scene } = harness();
      vfx.setGroundSampler(sample);
      const decals = scene.getObjectByName('Ink cut marks') as T.InstancedMesh;
      vfx.update(1 / 60, [], 0.9); const base = decals.count;
      bus.emit('groundTell', { ownerId: 7, kind: 'cutWedge', a: from, radius: 2.6, duration: 0.6, startTime: 1, yaw, halfAngleDeg: 60, portalId: 0, index: 1 });
      vfx.update(1 / 60, [], 1.4);
      const m4 = new T.Matrix4(), at = new T.Vector3(), sc = new T.Vector3(), q = new T.Quaternion();
      let nearPlayer = 0;
      const player = from.y === 0 ? { x: 0, z: 2 } : { x: 0, z: 1.0 };
      for (let i = base; i < decals.count; i++) {
        decals.getMatrixAt(i, m4); m4.decompose(at, q, sc);
        // Every stamp lies on the surface at its own centre: the terrace top over the terrace, the floor off it.
        expect(at.y).toBeCloseTo((onTop(at.x, at.z) ? top : 0) + 0.05, 3);
        if (Math.hypot(at.x - player.x, at.z - player.z) < 0.7) nearPlayer++;
      }
      expect(nearPlayer).toBeGreaterThan(3); // and the player's own footing is marked
    }
  });
  it('on the Ronin’s layout-2 court (terraces, stairs, rocks): the player’s own footing is marked wherever he stands', () => {
    // The Lead's layout 2 (arena3.ts design coordinates as world x/z; heights over the court floor at y 46).
    const F = 46, R = (x0: number, z0: number, x1: number, z1: number, h: number, id: number) =>
      ({ id, box: { min: { x: x0, y: F, z: z0 }, max: { x: x1, y: F + h, z: z1 } }, material: 'stone' }) as Solid;
    const solids = [R(33, 138.5, 37, 145.5, 1.2, 1), R(33.5, 145.5, 36.5, 146.1, 0.8, 2), R(33.5, 146.1, 36.5, 146.7, 0.4, 3),
      R(55.2, 138.5, 59, 144.5, 1.6, 4), R(55.7, 144.5, 58.5, 145.1, 1.2, 5), R(55.7, 145.1, 58.5, 145.7, 0.8, 6), R(55.7, 145.7, 58.5, 146.3, 0.4, 7),
      R(47, 119.6, 54, 121.2, 0.8, 8), R(34.3, 125.8, 35.7, 127.2, 2.4, 9), R(57, 119.8, 58.6, 121.2, 2.4, 10), R(44, 147.0, 48, 147.8, 2.0, 11)];
    const terrain = terrainFromFn(20, 100, 0.5, 100, 120, () => F);
    const level = { backdrop: {}, terrain, solids, zones: [], rivers: [], decor: [], forts: [], spawns: { enemies: [] } } as unknown as Level;
    const physics = new PhysicsWorld(level);
    const sample = (x: number, z: number, nearY: number) => ({ y: physics.groundHeight(x, z, nearY + 0.5).y, normal: { x: 0, y: 1, z: 0 } });
    const cases: [string, Vec3, Vec3][] = [
      // Each player stands 2.0–2.2 m from the cut, inside its 2.6 m reach.
      ['floor → NW terrace top (1.2 m)', v3(38.6, F, 142), v3(36.4, F + 1.2, 142)],
      ['floor → NE terrace top (1.6 m)', v3(53.6, F, 141.5), v3(55.6, F + 1.6, 141.5)],
      ['NE terrace top → floor below its edge', v3(56.4, F + 1.6, 141.5), v3(54.2, F, 141.5)],
      ['floor → a stair step (0.8 m)', v3(35, F, 148.0), v3(35, F + 0.8, 145.8)],
      ['floor → a rock top (2.4 m)', v3(35, F, 129), v3(35, F + 2.4, 126.8)],
      ['floor → the south terrace (0.8 m)', v3(50.5, F, 123.0), v3(50.5, F + 0.8, 120.8)],
    ];
    for (const [name, from, player] of cases) {
      const { vfx, bus, scene } = harness();
      vfx.setGroundSampler(sample);
      const decals = scene.getObjectByName('Ink cut marks') as T.InstancedMesh;
      vfx.update(1 / 60, [], 0.9); const base = decals.count;
      const yaw = Math.atan2(player.x - from.x, player.z - from.z);
      bus.emit('groundTell', { ownerId: 7, kind: 'cutWedge', a: from, radius: 2.6, duration: 0.6, startTime: 1, yaw, halfAngleDeg: 60, portalId: 0, index: 1 });
      vfx.update(1 / 60, [], 1.4);
      const m4 = new T.Matrix4(), at = new T.Vector3(), sc = new T.Vector3(), q = new T.Quaternion();
      let footing = 0;
      for (let i = base; i < decals.count; i++) {
        decals.getMatrixAt(i, m4); m4.decompose(at, q, sc);
        if (Math.hypot(at.x - player.x, at.z - player.z) < 0.6 && Math.abs(at.y - (player.y + 0.05)) < 1e-3) footing++;
      }
      expect(footing, name).toBeGreaterThanOrEqual(2);
    }
  });
  it('lives from its cast tick until the cut lands, then lifts off', () => {
    const { vfx, bus, scene } = harness();
    const decals = scene.getObjectByName('Ink cut marks') as T.InstancedMesh;
    vfx.update(1 / 60, [], 0.9); const base = decals.count;
    bus.emit('groundTell', cut(7, 0, { startTime: 1 }));
    vfx.update(1 / 60, [], 0.95); expect(decals.count).toBe(base); // not yet cast
    vfx.update(1 / 60, [], 1.3); expect(decals.count).toBeGreaterThan(base);
    vfx.update(1 / 60, [], 1.65); expect(decals.count).toBeGreaterThan(base); // lifting off
    vfx.update(1 / 60, [], 1.8); expect(decals.count).toBe(base); expect(vfx.cutMarks.count).toBe(0);
  });
  it('clears a cancelled portal’s own mark at once, for any reason, and never another portal’s', () => {
    const { vfx, bus, scene } = harness();
    const decals = scene.getObjectByName('Ink cut marks') as T.InstancedMesh;
    vfx.update(1 / 60, [], 0.9); const base = decals.count;
    for (const id of [0, 1, 2]) bus.emit('groundTell', cut(7, id * 20, { portalId: id }));
    bus.emit('groundTell', cut(8, 60)); // someone else's
    vfx.update(1 / 60, [], 1.2); expect([...marks(decals, base).keys()].sort((a, b) => a - b)).toEqual([0, 20, 40, 60]);
    bus.emit('teleportCancelled', { actorId: 7, pos: v3(20, 0, 0), reason: 'feint', portalId: 1 });
    bus.emit('teleportCancelled', { actorId: 7, pos: v3(40, 0, 0), reason: 'feint', portalId: 2 });
    vfx.update(1 / 60, [], 1.22); expect([...marks(decals, base).keys()].sort((a, b) => a - b)).toEqual([0, 60]);
    bus.emit('teleportCancelled', { actorId: 7, pos: v3(0, 0, 0), reason: 'hit' }); // no portalId: his single portal (0)
    vfx.update(1 / 60, [], 1.24); expect([...marks(decals, base).keys()]).toEqual([60]);
    // A 'blocked' fake (not a 'feint') ends only its own portal's mark: the real one stays.
    for (const id of [0, 1, 2]) bus.emit('groundTell', cut(7, id * 20, { portalId: id, startTime: 1.3 }));
    bus.emit('teleportCancelled', { actorId: 7, pos: v3(20, 0, 0), reason: 'blocked', portalId: 1 });
    vfx.update(1 / 60, [], 1.5); expect([...marks(decals, base).keys()].sort((a, b) => a - b)).toEqual([0, 40, 60]);
  });
});

describe('a boss flapping at a doorway', () => {
  const ring = { ownerId: 7, kind: 'fireRing' as const, radius: 8, halfWidth: 0.8, a: v3(0, 0, 0), duration: 1.6 };
  const engage = { enemyId: 7, fortId: 2, name: 'The Dragon Empress', boss: 'dragonEmpress' as const };
  it('keeps her fire ring through engage/disengage flaps; a disengage that holds 1 s ends it; a defeat after its own frame', () => {
    const { bus, vfx, stamps } = harness();
    bus.emit('bossEngaged', engage); vfx.update(1 / 60, [], 0.1);
    bus.emit('groundTell', { ...ring, startTime: 0.1 });
    let time = 0.1;
    for (let k = 0; k < 2; k++) {
      bus.emit('bossDisengaged', { enemyId: 7, fortId: 2 }); time += 0.5; vfx.update(0.5, [], time);
      expect(stamps.count).toBeGreaterThan(0); // her ring is still closing
      bus.emit('bossEngaged', engage); time += 0.2; vfx.update(0.2, [], time);
      expect(stamps.count).toBeGreaterThan(0);
    }
    // A real disengage: the ring stays until the hold passes, then goes.
    bus.emit('groundTell', { ...ring, startTime: time, duration: 3 });
    bus.emit('bossDisengaged', { enemyId: 7, fortId: 2 });
    time += 0.5; vfx.update(0.5, [], time); expect(stamps.count).toBeGreaterThan(0);
    time += 0.6; vfx.update(0.6, [], time); expect(stamps.count).toBe(0);
    // A defeat ends it at once.
    bus.emit('bossEngaged', engage); bus.emit('groundTell', { ...ring, startTime: time, duration: 3 });
    time += 0.1; vfx.update(0.1, [], time); expect(stamps.count).toBeGreaterThan(0);
    bus.emit('bossDefeated', { enemyId: 7, fortId: 2, boss: 'dragonEmpress' });
    time += 0.02; vfx.update(0.02, [], time); // (the frame carrying it drawn)
    time += 0.02; vfx.update(0.02, [], time); expect(stamps.count).toBe(0);
  });
  it.each(['playerDied', 'playerRespawn', 'runStart', 'runEnd'] as const)('%s ends her encounter at once, held or not: no ring through the death beat', event => {
    const payload = event === 'runStart' ? { at: 0 } : event === 'runEnd' ? { result: {}, rank: null } : { pos: v3(0, 0, 0) };
    for (const held of [false, true]) {
      const { bus, vfx, stamps } = harness();
      bus.emit('bossEngaged', engage); vfx.update(1 / 60, [], 0.1);
      bus.emit('groundTell', { ...ring, startTime: 0.1, duration: 3 });
      vfx.update(0.1, [], 0.2); expect(stamps.count).toBeGreaterThan(0);
      if (held) bus.emit('bossDisengaged', { enemyId: 7, fortId: 2 });
      bus.emit(event, payload as never);
      // A death's own frame is still drawn (the step that killed him: its hit, its fire), then nothing; the rest at once.
      if (event === 'playerDied') { vfx.update(0.02, [], 0.22); expect(stamps.count).toBeGreaterThan(0); }
      vfx.update(0.02, [], 0.24); expect(stamps.count).toBe(0);
      // Engaging again is a fresh fight; her old ring does not come back.
      bus.emit('bossEngaged', engage); vfx.update(0.02, [], 0.26); expect(stamps.count).toBe(0);
    }
  });
  it('a 1 s hold holds through 60 ticks and ends on the 61st (stamped at its step\'s end, measured on committed sim time)', () => {
    const { bus, vfx, stamps } = harness();
    // The game: events in step k see `sim.time + stepDt` (the step's end); a render then sees the committed `sim.time`.
    const dt = 1 / 60;
    let tick = 0;
    vfx.attach(bus, () => (tick + 1) * dt);
    const render = () => vfx.update(dt, [], tick * dt);
    bus.emit('bossEngaged', engage); bus.emit('groundTell', { ...ring, startTime: 0, duration: 5 });
    bus.emit('bossDisengaged', { enemyId: 7, fortId: 2 }); // in tick 1 (stamped 1/60)
    tick = 1; render();
    for (; tick <= 60; tick++) { render(); expect(stamps.count).toBeGreaterThan(0); } // held through tick 60
    render(); expect(tick).toBe(61); expect(stamps.count).toBe(0); // ends on tick 61
    // A pause between: renders with no tick do not count.
    const h = harness(); let t2 = 0;
    h.vfx.attach(h.bus, () => (t2 + 1) * dt);
    h.bus.emit('bossEngaged', engage); h.bus.emit('groundTell', { ...ring, startTime: 0, duration: 5 });
    h.bus.emit('bossDisengaged', { enemyId: 7, fortId: 2 });
    t2 = 30; for (let k = 0; k < 120; k++) h.vfx.update(0, [], t2 * dt);
    expect(h.stamps.count).toBeGreaterThan(0);
  });
  it('a King re-engaging inside the hold starts over: his rage aura goes, his held tell stays', () => {
    const kingView = (): CharacterView => { const k = windup('shogun'); k.id = 2; k.boss = 'banditKing'; k.pos = v3(0, 0, -8); k.anim = 'idle'; return k; };
    const kingEngage = { enemyId: 2, fortId: 1, name: 'The Bandit King', boss: 'banditKing' as const };
    const tell = { ownerId: 2, kind: 'fireRing' as const, radius: 8, halfWidth: 0.8, a: v3(0, 0, 0), duration: 5, startTime: 0 };
    const bristles = (h: ReturnType<typeof harness>) => {
      const params = h.stamps.geometry.getAttribute('params');
      return Array.from({ length: h.stamps.count }, (_, i) => params.getY(i)).filter(x => x === Stamp.Brush).length;
    };
    // The control: his held tell alone.
    const control = harness();
    control.bus.emit('bossEngaged', kingEngage); control.bus.emit('groundTell', tell);
    control.vfx.update(0.016, [kingView()], 0.5);
    // Enraged (phase 3), then a flap inside the hold.
    const h = harness();
    h.bus.emit('bossEngaged', kingEngage); h.bus.emit('groundTell', tell);
    h.bus.emit('bossPhase', { enemyId: 2, fortId: 1, phase: 3, boss: 'banditKing' });
    h.vfx.update(0.016, [kingView()], 0.3); expect(bristles(h)).toBeGreaterThan(bristles(control) + 15);
    h.bus.emit('bossDisengaged', { enemyId: 2, fortId: 1 });
    h.bus.emit('bossEngaged', kingEngage);
    h.vfx.update(0.016, [kingView()], 0.5);
    expect(bristles(h)).toBe(bristles(control)); // no rage bristles
    expect(h.stamps.count).toBe(control.stamps.count); // his held tell, unchanged
    expect(h.stamps.count).toBeGreaterThan(0);
  });
  it('a re-engage after the hold ran out (before the next render) does not cancel it: the old fight ends', () => {
    const { bus, vfx, stamps } = harness();
    let sim = 1;
    vfx.attach(bus, () => sim);
    bus.emit('bossEngaged', engage); vfx.update(0, [], 1);
    bus.emit('groundTell', { ...ring, startTime: 1, duration: 5 });
    vfx.update(0, [], 1); expect(stamps.count).toBeGreaterThan(0);
    bus.emit('bossDisengaged', { enemyId: 7, fortId: 2 });
    sim = 1 + DISENGAGE_HOLD + 0.05; // the deadline passes inside a step, with no render between
    bus.emit('bossEngaged', engage);
    vfx.update(0, [], sim); vfx.update(0, [], sim + 1 / 60); expect(stamps.count).toBe(0); // her old ring is gone (after its frame), not kept by the late re-engage
  });
});

describe('the wisps\' tells through the bus', () => {
  const strike = { ownerId: 41, kind: 'wispStrike' as const, a: v3(0, 0, -3), b: v3(0, 0, -10), halfWidth: 0.35, radius: 1.5,
    halfAngleDeg: 20, duration: 1.27, dangerStart: 1.0, startTime: 0, tellId: 3 };
  it('draws a rise and a charge in the cut-mark batch, cancels on groundTellCancel, and takes no fire-tell slot', () => {
    const { bus, vfx, scene } = harness();
    const marks = scene.getObjectByName('Ink cut marks') as T.InstancedMesh;
    const pool = (vfx as unknown as { warnings: { remaining: number }[] }).warnings;
    vfx.update(0, [], 0);
    bus.emit('groundTell', { ownerId: 52, kind: 'wispRise', a: v3(3, 0, -8), radius: 1, duration: 1.2, startTime: 0 });
    bus.emit('groundTell', strike);
    vfx.update(0.3, [], 0.3);
    expect(marks.count).toBeGreaterThan(40);
    expect(pool.every(w => w.remaining === 0)).toBe(true);
    expect(vfx.wispTells.lit(41, 1.05)).toBe(true);
    bus.emit('groundTellCancel', { ownerId: 41, tellId: 3 });
    expect(vfx.wispTells.lit(41, 1.05)).toBe(false);
  });
});

describe('the door line\'s push (gateNudge)', () => {
  const nudge = { fortId: 3, actorId: 1, dir: v3(0, 0, 1), minClear: 0.4 };
  const brushes = (decals: T.InstancedMesh) => {
    const params = decals.geometry.getAttribute('params'); let n = 0;
    for (let i = 0; i < decals.count; i++) if (params.getY(i) === Stamp.Brush) n++;
    return n;
  };
  it('in the game\'s order (emitted after sim.step advanced the clock: one tick ahead of the frame) it shows on every pushed frame', () => {
    const { bus, vfx, scene } = harness();
    let sim = 1; vfx.attach(bus, () => sim + 1 / 60); // main.ts's event clock: sim.time + stepDt, read after the step
    const decals = scene.getObjectByName('Ink decals') as T.InstancedMesh;
    const him = runner('idle', 0); him.pos = v3(0, 0, -6);
    vfx.update(0, [him], sim);
    let shown = 0;
    for (let k = 0; k < 13; k++) {
      sim += 1 / 60; bus.emit('gateNudge', nudge); // gates.step() after the sim step
      vfx.update(1 / 60, [him], sim);
      if (brushes(decals) > 4) shown++;
    }
    expect(shown).toBe(13);
  });
  it('a death clears it: nothing waits to reappear after the respawn', () => {
    const { bus, vfx } = harness();
    const him = runner('idle', 0); him.pos = v3(0, 0, -6);
    vfx.update(0, [him], 1);
    bus.emit('gateNudge', nudge); vfx.update(1 / 60, [him], 1 + 1 / 60);
    expect(vfx.gateNudge.active(1 + 1 / 60)).toBe(1);
    bus.emit('playerDied', {} as GameEvents['playerDied']);
    expect(vfx.gateNudge.active(1 + 1 / 60)).toBe(0);
  });
});

// The boss coder's announced tells (rn/boss-shogun-tells 4e963f23): each lights only on its groundTellLit (emitted on its
// hurting tick before the damage), is drawn on that frame, and is gone after its groundTellEnd (same tick); a cancel
// never lights it. Replayed in the emitters' own order.
describe('the announced boss tells (the Shogun\'s line, the Ronin\'s marks, the wisps\' charge)', () => {
  /** The flames drawn on the last frame: how many, and the tallest (m). */
  const low = (vfx: InkVfx) => { const f = (vfx as unknown as { lowFire: { mesh: T.Mesh<T.InstancedBufferGeometry>; shape: Float32Array } }).lowFire, count = f.mesh.visible ? f.mesh.geometry.instanceCount : 0; return { count, tall: Math.max(0, ...Array.from({ length: count }, (_, i) => f.shape[4 * i + 1])) }; };
  type Priv = { warnings: { remaining: number; owner: number; litAt(t: number): boolean; warningAt(t: number): boolean }[]; cutMarks: { count: number; litCount: number }; wispTells: { count: number; lit(o: number, t: number): boolean } };
  const priv = (vfx: InkVfx) => vfx as unknown as Priv;
  const line = { ownerId: 3, kind: 'fireLine', a: v3(-4, 0, -8), b: v3(4, 0, -8), halfWidth: 1, duration: 1.3, dangerStart: 1.1, startTime: 0, tellId: 1, litEvent: true } as GameEvents['groundTell'];
  const mark = (tellId: number, portalId: number, x: number) => ({ ownerId: 2, kind: 'cutWedge', a: v3(x, 0, -7), radius: 2.6, yaw: Math.PI, halfAngleDeg: 60,
    duration: 0.8, dangerStart: 0.6, startTime: 0, tellId, portalId, litEvent: true }) as GameEvents['groundTell'];
  const strike = { ownerId: 41, kind: 'wispStrike', a: v3(0, 0, -3), b: v3(0, 0, -9), halfWidth: 0.35, radius: 1.5, halfAngleDeg: 20,
    duration: 1.2, dangerStart: 1.0, startTime: 0, tellId: 3, litEvent: true } as GameEvents['groundTell'];
  const lit = (bus: EventBus<GameEvents>, ownerId: number, tellId: number, end = true) => {
    bus.emit('groundTellLit', { ownerId, tellId });
    bus.emit('hit', { attackerId: ownerId, targetId: 1, pos: v3(0, 0.5, -8), damage: 1, kind: 'enemyFire', dir: v3(0, 0, 1), killed: false, heavy: false } as never);
    if (end) bus.emit('groundTellEnd', { ownerId, tellId });
  };
  const lines = (vfx: InkVfx) => priv(vfx).warnings.filter(w => w.remaining && w.owner === 3);

  it('the Shogun\'s line: one tell, held past its dangerStart until its lit event, lit on its hurting frame, gone after its end', () => {
    const { bus, vfx } = harness();
    vfx.update(0, [], 0); bus.emit('groundTell', line);
    vfx.update(0.5, [], 0.5); expect(lines(vfx)).toHaveLength(1);
    vfx.update(0.65, [], 1.15); // past dangerStart on the clock: still its warning
    expect(lines(vfx)).toHaveLength(1); expect(lines(vfx)[0].litAt(1.15)).toBe(false);
    lit(bus, 3, 1); // its light tick: lit, the damage, its end
    vfx.update(1 / 60, [], 1.1667); expect(lines(vfx), 'the hurting frame').toHaveLength(1); expect(lines(vfx)[0].litAt(1.1667)).toBe(true);
    // (It asked for nothing at all from the next frame. A strike of one step would then be seen for one frame: its flames sink for 0.22 s, no
    // longer lit, lower and lower, and are gone.)
    const tallest = () => low(vfx).tall, full = tallest(); expect(full).toBeGreaterThan(0.3);
    vfx.update(1 / 60, [], 1.1833); for (const w of lines(vfx)) { expect(w.litAt(1.1833)).toBe(false); expect(w.warningAt(1.1833)).toBe(false); }
    vfx.update(0.15, [], 1.3333); expect(tallest()).toBeLessThan(0.75 * full); vfx.update(0.08, [], 1.4133); expect(tallest()).toBe(0); expect(lines(vfx)).toHaveLength(0);
  });
  it('the Shogun\'s line cancelled in its warning never lights', () => {
    const { bus, vfx } = harness();
    vfx.update(0, [], 0); bus.emit('groundTell', line); vfx.update(0.5, [], 0.5);
    bus.emit('groundTellCancel', { ownerId: 3, tellId: 1 });
    for (const t of [0.6, 1.1, 1.2]) { vfx.update(0.1, [], t); for (const w of lines(vfx)) expect(w.litAt(t)).toBe(false); }
  });
  it('the Ronin\'s marks: three held past dangerStart; at his cut the decoys go at once, the real mark lit on its hurting frame, gone after its end', () => {
    const { bus, vfx } = harness();
    vfx.update(0, [], 0);
    bus.emit('groundTell', mark(1, 0, 0)); bus.emit('groundTell', mark(2, 1, -4)); bus.emit('groundTell', mark(3, 2, 4));
    vfx.update(0.7, [], 0.7); expect(priv(vfx).cutMarks.count).toBe(3); expect(priv(vfx).cutMarks.litCount).toBe(0); // past 0.6 on the clock
    vfx.update(0.3, [], 1.0); expect(priv(vfx).cutMarks.count, 'held past its duration: no clock lift-off').toBe(3);
    // his cut: the decoys cancelled, the real one lit before the damage and ended after it
    bus.emit('groundTellCancel', { ownerId: 2, tellId: 2 }); bus.emit('groundTellCancel', { ownerId: 2, tellId: 3 });
    lit(bus, 2, 1);
    vfx.update(1 / 60, [], 1.0167); expect(priv(vfx).cutMarks.count).toBe(1); expect(priv(vfx).cutMarks.litCount, 'the hurting frame').toBe(1);
    vfx.update(1 / 60, [], 1.0333); expect(priv(vfx).cutMarks.count).toBe(0);
  });
  it('the wisp\'s charge: held past dangerStart, lit only on its event, drawn on its hurting frame, gone after its end; a cancel never lights it', () => {
    const { bus, vfx } = harness();
    vfx.update(0, [], 0); bus.emit('groundTell', strike);
    vfx.update(1.05, [], 1.05); expect(priv(vfx).wispTells.count).toBe(1); expect(priv(vfx).wispTells.lit(41, 1.05)).toBe(false);
    lit(bus, 41, 3);
    vfx.update(1 / 60, [], 1.0667); expect(priv(vfx).wispTells.lit(41, 1.0667), 'the hurting frame').toBe(true);
    vfx.update(1 / 60, [], 1.0833); expect(priv(vfx).wispTells.count).toBe(0);
    // another, cancelled in its windup
    bus.emit('groundTell', { ...strike, tellId: 4, startTime: 2 } as GameEvents['groundTell']); vfx.update(0.5, [], 2.5);
    bus.emit('groundTellCancel', { ownerId: 41, tellId: 4 });
    for (const t of [2.6, 3.05, 3.2]) { vfx.update(0.1, [], t); expect(priv(vfx).wispTells.lit(41, t)).toBe(false); }
  });
  // Sol on #464, the boss coder's 4ce8e176: a wisp BLOCKED short of b (6.28 m in the repro), whose cut can hurt nowhere,
  // CANCELS its tell at the plant (its dangerStart tick): never lit, never ended, no cut. The paint side: no lit wedge on
  // any frame, and no stale warning once its fade is done.
  it.each([1, 2])('a BLOCKED wisp (stopped 6.28 m short), its tell cancelled at the plant, %i step(s) per frame: never lit, no stale warning', per => {
    const { bus, vfx, scene } = harness();
    const marks = scene.getObjectByName('Ink cut marks') as T.InstancedMesh;
    const far = { ...(strike as object), a: v3(0, 0, -3), b: v3(0, 0, -12) } as unknown as GameEvents['groundTell']; // a 9 m lane
    const blockedAt = v3(0, 0, -12 + 6.28); // where the wisp stopped
    vfx.update(0, [], 0); bus.emit('groundTell', far);
    const wisp = { id: 41, kind: 'ninja', anim: 'rush', animProgress: 0, pos: v3(0, 0, -3), hp: 1, height: 1.7, yaw: Math.PI } as unknown as CharacterView;
    let tick = 0;
    for (tick = 1; tick <= 50; tick++) {
      const t = tick / 60;
      wisp.pos.z = Math.max(blockedAt.z, -3 - t * 6); // its dash, stopped short
      if (tick % per === 0) vfx.update(per / 60, [wisp], t);
    }
    expect(priv(vfx).wispTells.count, 'its warning up through the windup').toBe(1);
    // ITS PLANT (dangerStart 1.0 s, tick 60): cancelled there — no lit, no end, no hit
    for (tick = 51; tick <= 60 + Math.ceil(60 * 1.0); tick++) {
      const t = tick / 60;
      if (tick === 60) bus.emit('groundTellCancel', { ownerId: 41, tellId: 3 });
      if (tick % per !== 0) continue;
      vfx.update(per / 60, [wisp], t);
      expect(priv(vfx).wispTells.lit(41, t), `tick ${tick}`).toBe(false);
    }
    expect(priv(vfx).wispTells.count, 'no stale warning after its fade').toBe(0);
    expect(marks.count, 'nothing of it left in the cut-mark batch').toBe(0);
  });
  // Sol on #464 (its last round): a blocked wisp's tell is CANCELLED at the plant (no lit, no swipe, no hit), but its red
  // rush cue stayed up 483 ms (its harmless 'attack' pose until it recovers). A cancel that leaves its owner no tell that
  // can strike drops that owner's telegraph cue on that frame.
  const cueOf = (vfx: InkVfx, id: number) => (vfx as unknown as { strokes: { type: string; life: number; id: number }[] }).strokes.filter(k => k.life && k.type === 'tell' && k.id === id).length;
  const charge = (per: number, ending: 'blocked' | 'lands') => {
    const { bus, vfx } = harness();
    let tick = 0; vfx.attach(bus, () => tick / 60);
    const wisp = { id: 41, kind: 'ninja', anim: 'windup', animProgress: 0, pos: v3(0, 0, -3), hp: 1, height: 1.7, telegraph: 'rush', yaw: Math.PI } as unknown as CharacterView;
    vfx.update(0, [wisp], 0);
    bus.emit('groundTell', strike); // its charge (dangerStart 1.0 s: its plant at tick 60)
    bus.emit('enemyTelegraph', { enemyId: 41, pos: v3(0, 0, -9), kind: 'rush', duration: 1.0 }); // as wisp.ts publishes it
    const seen: Record<number, number> = {};
    for (tick = 1; tick <= 110; tick++) {
      const anim = tick < 30 ? 'windup' : tick < 56 ? 'rush' : tick < 90 ? 'attack' : 'recover';
      (wisp as { anim: string }).anim = anim; (wisp as { telegraph?: string }).telegraph = tick < 30 ? 'rush' : undefined;
      if (tick === 60) {
        if (ending === 'blocked') bus.emit('groundTellCancel', { ownerId: 41, tellId: 3 }); // stopped 5.70 m short: its cut can hurt nowhere
        else {
          bus.emit('groundTellLit', { ownerId: 41, tellId: 3 });
          bus.emit('hit', { attackerId: 41, targetId: 1, pos: v3(0, 0.5, -9), damage: 1, kind: 'enemyRush', dir: v3(0, 0, 1), killed: false, heavy: false } as never);
          bus.emit('groundTellEnd', { ownerId: 41, tellId: 3 });
        }
      }
      if (tick % per !== 0 && tick !== 60) continue; // (the event's frame is always rendered)
      vfx.update(per / 60, [wisp], tick / 60);
      seen[tick] = cueOf(vfx, 41);
    }
    return seen;
  };
  it.each([1, 2])('a BLOCKED wisp\'s rush cue goes with its cancelled tell, %i step(s) per frame: up through its dash, gone from the cancel\'s frame', per => {
    const seen = charge(per, 'blocked');
    for (const t of Object.keys(seen).map(Number).filter(t => t < 60)) expect(seen[t], `tick ${t}`).toBe(1);
    for (const t of Object.keys(seen).map(Number).filter(t => t >= 60)) expect(seen[t], `tick ${t} (its 'attack' pose until it recovers)`).toBe(0);
  });
  it.each([1, 2])('a wisp charge that LANDS keeps its rush cue through its contact, %i step(s) per frame: drawn on the contact frame, gone after', per => {
    const seen = charge(per, 'lands');
    for (const t of Object.keys(seen).map(Number).filter(t => t <= 60)) expect(seen[t], `tick ${t}`).toBe(1);
    expect(seen[60 + per]).toBe(0);
  });
  it('the Ronin\'s feint: his decoys cancelled at his cut, his real mark still to strike — his cue stays until his strike', () => {
    const { bus, vfx } = harness();
    const ronin = windup('shogun'); ronin.telegraph = 'slash';
    vfx.update(0, [ronin], 0);
    bus.emit('groundTell', mark(1, 0, 0)); bus.emit('groundTell', mark(2, 1, -4)); bus.emit('groundTell', mark(3, 2, 4));
    bus.emit('enemyTelegraph', { enemyId: 2, pos: v3(0, 0, -7), kind: 'slash', duration: 0.6 });
    vfx.update(0.4, [ronin], 0.4); expect(cueOf(vfx, 2)).toBe(1);
    bus.emit('groundTellCancel', { ownerId: 2, tellId: 2 }); bus.emit('groundTellCancel', { ownerId: 2, tellId: 3 });
    vfx.update(1 / 60, [ronin], 0.4167); expect(cueOf(vfx, 2), 'his real mark still to cut').toBe(1);
    lit(bus, 2, 1); bus.emit('swipe', { ownerId: 2, pos: v3(0, 1, -7), dir: v3(0, 0, 1), planeNormal: v3(0, 1, 0), radius: 2.6, arc: 2, comboIndex: 0 } as GameEvents['swipe']);
    ronin.anim = 'attack'; ronin.telegraph = undefined;
    vfx.update(1 / 60, [ronin], 0.4333); expect(cueOf(vfx, 2), 'his strike\'s frame').toBe(1);
    vfx.update(1 / 60, [ronin], 0.45); expect(cueOf(vfx, 2)).toBe(0);
  });
  it('two steps in one frame — each lit and hurting in step 1, its caster killed in step 2: all three drawn on that frame, gone from the next', () => {
    const { bus, vfx } = harness();
    const dead = (id: number) => { const a = windup('shogun'); a.id = id; a.hp = 0; return a; };
    vfx.update(0, [], 0);
    bus.emit('groundTell', { ...line, startTime: 0 } as GameEvents['groundTell']); bus.emit('groundTell', mark(1, 0, 0)); bus.emit('groundTell', strike);
    vfx.update(1.0, [], 1.0);
    lit(bus, 3, 1, true); lit(bus, 2, 1, true); lit(bus, 41, 3, true); // step 1
    for (const id of [3, 2, 41]) bus.emit('hit', { attackerId: 1, targetId: id, pos: v3(0, 1, -8), damage: 99, kind: 'sword', dir: v3(0, 0, -1), killed: true, heavy: false } as never); // step 2
    const views = [dead(3), dead(2), dead(41)];
    vfx.update(1 / 30, views, 1.0333);
    expect(lines(vfx), 'the line').toHaveLength(1); expect(priv(vfx).cutMarks.litCount, 'the mark').toBe(1); expect(priv(vfx).wispTells.lit(41, 1.0333), 'the wisp').toBe(true);
    vfx.update(1 / 30, views, 1.0667);
    expect(lines(vfx)).toHaveLength(0); expect(priv(vfx).cutMarks.count).toBe(0); expect(priv(vfx).wispTells.count).toBe(0);
  });
  it.each([['death', 'before'], ['death', 'after'], ['defeat', 'before']] as const)('pending tells settled ON the fight\'s end tick (%s, cancels %s its event): nothing lights, no stale mark or strike, the cleanup runs once', (end, order) => {
    const { bus, vfx } = harness();
    bus.emit('bossEngaged', { enemyId: 2, boss: 'hollowRonin', name: 'The Hollow Ronin', fortId: 3 });
    vfx.update(0, [], 0);
    bus.emit('groundTell', line); bus.emit('groundTell', mark(1, 0, 0)); bus.emit('groundTell', mark(2, 1, -4)); bus.emit('groundTell', strike);
    vfx.update(0.5, [], 0.5);
    expect(priv(vfx).cutMarks.count).toBe(2); expect(priv(vfx).wispTells.count).toBe(1); expect(lines(vfx)).toHaveLength(1);
    const cancels = () => { for (const [o, t] of [[3, 1], [2, 1], [2, 2], [41, 3]]) bus.emit('groundTellCancel', { ownerId: o, tellId: t }); };
    const fightEnd = () => end === 'death' ? bus.emit('playerDied', {} as GameEvents['playerDied']) : bus.emit('bossDefeated', { enemyId: 2, fortId: 3, boss: 'hollowRonin' });
    if (order === 'before') { cancels(); fightEnd(); } else { fightEnd(); cancels(); }
    vfx.update(1 / 60, [], 0.5167);
    expect(priv(vfx).cutMarks.count, 'his marks gone at once').toBe(0);
    for (const t of [0.5167, 1.05, 1.2]) { expect(priv(vfx).wispTells.lit(41, t)).toBe(false); for (const w of lines(vfx)) expect(w.litAt(t)).toBe(false); }
    for (let t = 0.55; t <= 1.6; t += 0.05) vfx.update(0.05, [], t); // past every tell's duration and fade
    expect(priv(vfx).cutMarks.count).toBe(0); expect(priv(vfx).wispTells.count).toBe(0); expect(lines(vfx)).toHaveLength(0);
    // the cleanup ran once: a fresh fight's mark afterwards is drawn and stays
    bus.emit('bossEngaged', { enemyId: 2, boss: 'hollowRonin', name: 'The Hollow Ronin', fortId: 3 });
    bus.emit('groundTell', { ...mark(9, 0, 0), startTime: 1.6 } as GameEvents['groundTell']);
    vfx.update(1 / 60, [], 1.6167); vfx.update(1 / 60, [], 1.6333); expect(priv(vfx).cutMarks.count).toBe(1);
  });
  it('a LETHAL hurting tick (playerDied before the hit, the end after): all three drawn on that frame, gone from the next', () => {
    const { bus, vfx } = harness();
    bus.emit('bossEngaged', { enemyId: 2, boss: 'hollowRonin', name: 'The Hollow Ronin', fortId: 3 });
    vfx.update(0, [], 0);
    bus.emit('groundTell', line); bus.emit('groundTell', mark(1, 0, 0)); bus.emit('groundTell', strike);
    vfx.update(1.0, [], 1.0);
    for (const [o, t] of [[3, 1], [2, 1], [41, 3]]) {
      bus.emit('groundTellLit', { ownerId: o, tellId: t });
      bus.emit('playerDied', {} as GameEvents['playerDied']);
      bus.emit('hit', { attackerId: o, targetId: 1, pos: v3(0, 0.5, -8), damage: 1, kind: 'enemyFire', dir: v3(0, 0, 1), killed: true, heavy: false } as never);
      bus.emit('groundTellEnd', { ownerId: o, tellId: t });
    }
    vfx.update(1 / 60, [], 1.0167);
    expect(lines(vfx)).toHaveLength(1); expect(priv(vfx).cutMarks.litCount).toBe(1); expect(priv(vfx).wispTells.lit(41, 1.0167)).toBe(true);
    vfx.update(1 / 60, [], 1.0333); expect(priv(vfx).cutMarks.count).toBe(0); expect(priv(vfx).wispTells.count).toBe(0);
    // (this line is another's than the boss's: its flames may sink, no longer lit, for 0.22 s)
    for (const w of lines(vfx)) expect(w.litAt(1.0333)).toBe(false); vfx.update(0.25, [], 1.2833); expect(lines(vfx)).toHaveLength(0);
  });
  it('a boss’s own fire line is gone from the frame after his death blow: nothing of it glows on under the death beat', () => {
    const { bus, vfx } = harness(); bus.emit('bossEngaged', { enemyId: 3, boss: 'shogun', name: 'The Shogun', fortId: 3 }); vfx.update(0, [], 0); bus.emit('groundTell', line); vfx.update(1.1, [], 1.1);
    bus.emit('groundTellLit', { ownerId: 3, tellId: 1 }); bus.emit('playerDied', {} as GameEvents['playerDied']); bus.emit('groundTellEnd', { ownerId: 3, tellId: 1 });
    vfx.update(1 / 60, [], 1.1167); expect(low(vfx).count).toBeGreaterThan(20); vfx.update(1 / 60, [], 1.1333); expect(lines(vfx)).toHaveLength(0); expect(low(vfx).count).toBe(0);
  });
});

// The Lead's hold for an ordinary enemyTelegraph (no lit or end event; its duration ends on the tick the strike
// resolves): measured before it, the cue was gone on the frame the strike lands (the view leaves its windup that tick).
describe('an ordinary telegraph cue is drawn through the frame its strike lands', () => {
  const run = (kind: 'slash' | 'leap', per: number, endAnim = 'attack', endTick = 48) => {
    const { bus, vfx } = harness();
    const dt = 1 / 60; let tick = 0;
    vfx.attach(bus, () => (tick + 1) * dt);
    const live = () => (vfx as unknown as { strokes: { type: string; life: number }[] }).strokes.filter(s => s.life && s.type === 'tell').length;
    const view = { id: 2, kind: 'ninja', anim: 'windup', animProgress: 0, pos: v3(0, 0, -6), hp: 4, height: 1.7, telegraph: kind, yaw: 0 } as unknown as CharacterView;
    vfx.update(0, [view], 0);
    bus.emit('enemyTelegraph', { enemyId: 2, pos: v3(0, 1, -6), kind, duration: 0.8 });
    const seen: Record<number, number> = {};
    for (tick = 1; tick <= 54; tick++) {
      const over = tick >= endTick;
      if (tick === endTick && endAnim === 'attack') bus.emit('swipe', { ownerId: 2, pos: v3(0, 1, -6), dir: v3(0, 0, 1), planeNormal: v3(0, 1, 0), radius: 1.6, arc: 2, comboIndex: 0 } as GameEvents['swipe']); // its hurting tick
      (view as { anim: string }).anim = over ? endAnim : 'windup';
      (view as { telegraph?: string }).telegraph = over ? undefined : kind;
      (view as { animProgress: number }).animProgress = over ? 0.1 : Math.min(1, tick / 48);
      if (tick % per !== 0 && tick !== endTick) continue;
      vfx.update(per * dt, [view], tick * dt);
      seen[tick] = live();
    }
    return seen;
  };
  it.each([['slash', 1], ['slash', 2], ['leap', 1], ['leap', 2]] as const)('%s, %i sim step(s) per frame: drawn on the strike frame, gone from the next', (kind, per) => {
    const seen = run(kind, per);
    expect(seen[46]).toBe(1);
    expect(seen[48], 'the frame its strike lands').toBe(1);
    expect(seen[48 + per]).toBe(0);
  });
  it('a strike landing a frame AFTER its published end (mixed steps; its swipe on the hurting tick): drawn until the frame carrying the swipe, gone from the next', () => {
    const { bus, vfx } = harness();
    const dt = 1 / 60; let tick = 0;
    vfx.attach(bus, () => (tick + 1) * dt);
    const live = () => (vfx as unknown as { strokes: { type: string; life: number }[] }).strokes.filter(k => k.life && k.type === 'tell').length;
    const view = { id: 2, kind: 'ninja', ninjaClass: 'phantom', anim: 'windup', animProgress: 0, pos: v3(0, 0, -6), hp: 4, height: 1.7, telegraph: 'leap', yaw: 0 } as unknown as CharacterView;
    vfx.update(0, [view], 0);
    bus.emit('enemyTelegraph', { enemyId: 2, pos: v3(0, 1, -6), kind: 'leap', duration: 0.8 }); // stamped 1/60: ends at 0.8167 (tick 49)
    // the reviewer's case: the hit 0.8158 s after the tell opened, one tick past its end — tick 50, its swipe in that step
    const strikeTick = 50, frames = [44, 46, 47, 49, 51, 52]; // renders of 1 and 2 steps: the strike's tick falls inside the 49 → 51 frame
    const seen: Record<number, number> = {};
    for (tick = 1; tick <= 52; tick++) {
      const struck = tick >= strikeTick;
      if (tick === strikeTick) bus.emit('swipe', { ownerId: 2, pos: v3(0, 1, -6), dir: v3(0, 0, 1), planeNormal: v3(0, 1, 0), radius: 1.6, arc: 2, comboIndex: 0 } as GameEvents['swipe']);
      (view as { anim: string }).anim = struck ? 'attack' : 'windup';
      (view as { telegraph?: string }).telegraph = struck ? undefined : 'leap';
      if (!frames.includes(tick)) continue;
      const prev = frames[frames.indexOf(tick) - 1] ?? 0;
      vfx.update((tick - prev) * dt, [view], tick * dt);
      seen[tick] = live();
    }
    expect(seen[49], 'past its published end, not yet struck').toBe(1);
    expect(seen[51], 'the frame carrying its swipe').toBe(1);
    expect(seen[52]).toBe(0);
  });
  it('with no swipe and its view still winding up, the fallback holds it one frame past its duration, then drops it', () => {
    const { bus, vfx } = harness();
    const dt = 1 / 60; let tick = 0;
    vfx.attach(bus, () => (tick + 1) * dt);
    const live = () => (vfx as unknown as { strokes: { type: string; life: number }[] }).strokes.filter(k => k.life && k.type === 'tell').length;
    const view = { id: 2, kind: 'ninja', anim: 'windup', animProgress: 0.5, pos: v3(0, 0, -6), hp: 4, height: 1.7, telegraph: 'leap', yaw: 0 } as unknown as CharacterView;
    vfx.update(0, [view], 0);
    bus.emit('enemyTelegraph', { enemyId: 2, pos: v3(0, 1, -6), kind: 'leap', duration: 0.8 });
    const seen: Record<number, number> = {};
    for (tick = 1; tick <= 54; tick++) { vfx.update(dt, [view], tick * dt); seen[tick] = live(); }
    expect(seen[49]).toBe(1); expect(seen[50]).toBe(1); // its end, and one frame past it
    expect(seen[53]).toBe(0);
  });
  // Sol on #464: the Ronin's dash makes contact AFTER its windup ends (its cue went missing 50 ms before the hit). A
  // travel strike (rush, leap) holds its cue until its contact (hit / deflect) or the dash ending without contact.
  const dash = (per: number, ending: 'contact' | 'miss' | 'stagger') => {
    const { bus, vfx } = harness();
    const dt = 1 / 60; let tick = 0;
    vfx.attach(bus, () => (tick + 1) * dt);
    const live = () => (vfx as unknown as { strokes: { type: string; life: number }[] }).strokes.filter(k => k.life && k.type === 'tell').length;
    const ronin = { id: 2, kind: 'shogun', boss: 'hollowRonin', anim: 'windup', animProgress: 0, pos: v3(0, 0, -7), hp: 40, height: 2, telegraph: 'rush', yaw: 0 } as unknown as CharacterView;
    vfx.update(0, [ronin], 0);
    bus.emit('enemyTelegraph', { enemyId: 2, pos: v3(0, 1, -7), kind: 'rush', duration: 0.6 }); // stamped 1/60: windup ends at tick 37
    const windupEnd = 37, contact = 40; // the repro: the cue went missing at 0.617 s, the hit at 0.667 s
    const seen: Record<number, number> = {};
    for (tick = 1; tick <= 46; tick++) {
      const dashing = tick >= windupEnd;
      (ronin as { anim: string }).anim = !dashing ? 'windup' : ending === 'stagger' && tick >= contact ? 'stagger' : ending === 'miss' && tick >= contact ? 'recover' : 'rush';
      (ronin as { telegraph?: string }).telegraph = dashing ? undefined : 'rush';
      ronin.pos.z = dashing ? -7 + Math.min(tick - windupEnd, 3) * 2 : -7;
      if (tick === contact && ending === 'contact') bus.emit('hit', { attackerId: 2, targetId: 1, pos: v3(0, 1, -1), damage: 3, kind: 'enemyRush', dir: v3(0, 0, 1), killed: false, heavy: true } as never);
      if (tick % per !== 0 && tick !== contact) continue; // render every `per` steps (the contact's frame always)
      vfx.update(per * dt, [ronin], tick * dt);
      seen[tick] = live();
    }
    return seen;
  };
  it.each([1, 2])('the Ronin\'s dash (Sol\'s repro), %i step(s) per frame: its cue through the dash, drawn on the frame of its contact, gone from the next', per => {
    const seen = dash(per, 'contact');
    for (const t of Object.keys(seen).map(Number).filter(t => t <= 40)) expect(seen[t], `tick ${t}`).toBe(1);
    expect(seen[40 + per]).toBe(0);
  });
  it.each([1, 2])('a dash that MISSES (it ends into recover), %i step(s) per frame: held through the dash, gone when it ends', per => {
    const seen = dash(per, 'miss');
    expect(seen[38 - (38 % per === 0 ? 0 : 1)] ?? seen[38]).toBe(1);
    expect(seen[40]).toBe(0);
  });
  it.each([1, 2])('a dash broken by a STAGGER, %i step(s) per frame: gone at once, never held', per => {
    const seen = dash(per, 'stagger');
    expect(seen[40]).toBe(0);
  });
  it.each(['throw event', 'windup end'] as const)('a release (throw, shoot, fire) resolves on its %s: drawn on that frame, gone from the next (the projectile carries the danger)', how => {
    const { bus, vfx } = harness();
    const live = () => (vfx as unknown as { strokes: { type: string; life: number }[] }).strokes.filter(k => k.life && k.type === 'tell').length;
    const archer = { id: 2, kind: 'ninja', ninjaClass: 'archer', anim: 'bowDraw', animProgress: 0, pos: v3(0, 0, -9), hp: 4, height: 1.7, telegraph: 'shoot', yaw: 0 } as unknown as CharacterView;
    vfx.update(0, [archer], 0);
    bus.emit('enemyTelegraph', { enemyId: 2, pos: v3(0, 1, -9), kind: 'shoot', duration: 0.5 });
    vfx.update(0.3, [archer], 0.3); expect(live()).toBe(1);
    if (how === 'throw event') bus.emit('throw', { ownerId: 2, projectileId: 77, pos: v3(0, 1.4, -9), vel: v3(0, 0, 30), kind: 'arrow' } as never);
    else { (archer as { anim: string }).anim = 'bowRelease'; (archer as { telegraph?: string }).telegraph = undefined; }
    vfx.update(0.2, [archer], 0.5); expect(live(), 'the release frame').toBe(1);
    vfx.update(1 / 60, [archer], 0.5167); expect(live()).toBe(0);
  });
  it('a windup broken early (a stagger) or abandoned (idle) is not held: gone at once', () => {
    expect(run('slash', 1, 'stagger', 30)[30]).toBe(0);
    expect(run('leap', 1, 'idle', 30)[30]).toBe(0);
  });
});

// The hunt's warnings through the dense canes (the Mechanics Lead's fairness rule): through the bus, a hunter's arrival
// and its chain line are tracked from their events and drawn on the 2D overlay, above every scene pass.
describe('the hunt\'s warnings over the canes, through the bus', () => {
  const phantom = (id: number, telegraph?: string) => ({ ...windup(), id, ninjaClass: 'phantom', telegraph, pos: v3(2, 0, 3) } as CharacterView);
  const start = (bus: EventBus<GameEvents>) => bus.emit('hunt', { huntId: 1, state: 'started', awake: 3 } as GameEvents['hunt']);
  it('an arrival: drawn on the overlay from its appear, withdrawn on teleportCancelled', () => {
    const { bus, vfx } = harness();
    start(bus); vfx.update(0, [phantom(5)], 0);
    bus.emit('teleport', { actorId: 5, phase: 'appear', from: v3(9, 0, 9), to: v3(2, 0, 3), duration: 0.5 });
    vfx.update(1 / 60, [phantom(5, 'leap')], 1 / 60);
    expect(vfx.huntMarks.arriving).toBe(1);
    const pts: number[] = [];
    const c = new Proxy({ globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, {
      get(t, k) { if (k === 'moveTo' || k === 'lineTo') return (x: number, y: number) => pts.push(x, y); return Reflect.get(t, k) ?? (() => {}); },
      set(t, k, val) { return Reflect.set(t, k, val); },
    }) as unknown as CanvasRenderingContext2D;
    vfx.drawScreen(c, 960, 540, 1 / 60, p => ({ x: p.x, y: p.z, visible: true }));
    let ring = 0; for (let i = 0; i < pts.length; i += 2) if (Math.abs(Math.hypot(pts[i] - 2, pts[i + 1] - 3) - 0.6) < 1e-6) ring++;
    expect(ring, 'its spot drawn on the overlay').toBeGreaterThan(20);
    bus.emit('teleportCancelled', { actorId: 5, pos: v3(2, 0, 3), reason: 'hit' } as GameEvents['teleportCancelled']);
    expect(vfx.huntMarks.arriving).toBe(0);
  });
  it('an arrival\'s screen cue (its eye, or its edge arrow off screen) lasts its WHOLE 0.8 s warning, past its portal\'s 0.5 s', () => {
    const { bus, vfx } = harness();
    let sim = 0; vfx.attach(bus, () => sim);
    start(bus); vfx.update(0, [phantom(5)], 0);
    bus.emit('teleport', { actorId: 5, phase: 'appear', from: v3(9, 0, 9), to: v3(2, 0, 3), duration: 0.5 });
    const cue = vi.spyOn(vfx as unknown as { portalCue: (...a: unknown[]) => void }, 'portalCue');
    const c = new Proxy({ globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, {
      get(t, k) { return Reflect.get(t, k) ?? (() => {}); }, set(t, k, val) { return Reflect.set(t, k, val); },
    }) as unknown as CanvasRenderingContext2D;
    const project = () => ({ x: 0, y: 0, visible: true });
    const cued: number[] = [];
    for (let k = 1; k <= 47; k++) { // its 0.8 s: the portal's stroke ends at 0.5 s
      sim = k / 60; vfx.update(1 / 60, [phantom(5, 'leap')], sim);
      cue.mockClear(); vfx.drawScreen(c, 960, 540, sim, project); cued.push(cue.mock.calls.length);
    }
    expect(cued.every(n => n >= 1), 'cued on every frame of its warning').toBe(true);
    bus.emit('swipe', { ownerId: 5, pos: v3(4, 1, 5), dir: v3(0, 0, 1), planeNormal: v3(0, 1, 0), radius: 2, arc: 2, comboIndex: 0 } as GameEvents['swipe']);
    sim = 48 / 60; vfx.update(1 / 60, [phantom(5)], sim);
    cue.mockClear(); vfx.drawScreen(c, 960, 540, sim, project); expect(cue.mock.calls.length, 'its strike\'s frame').toBe(1);
    sim = 49 / 60; vfx.update(1 / 60, [phantom(5)], sim);
    cue.mockClear(); vfx.drawScreen(c, 960, 540, sim, project); expect(cue.mock.calls.length).toBe(0);
  });
  it('#478: a hunter\'s cut from its view\'s `strikeAim` reaches the overlay through drawScreen — a strike opened on foot, at presence 0', () => {
    const { bus, vfx } = harness();
    start(bus);
    const aimed = { ...phantom(5, 'leap'), presence: 0, strikeAim: { pos: v3(8, 0, 3), yaw: Math.PI / 2 } } as CharacterView;
    vfx.update(1 / 60, [aimed], 1 / 60);
    const pts: number[] = [];
    const c = new Proxy({ globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, {
      get(t, k) { if (k === 'moveTo' || k === 'lineTo') return (x: number, y: number) => pts.push(x, y); return Reflect.get(t, k) ?? (() => {}); },
      set(t, k, val) { return Reflect.set(t, k, val); },
    }) as unknown as CanvasRenderingContext2D;
    vfx.drawScreen(c, 960, 540, 1 / 60, p => ({ x: p.x, y: p.z, visible: true }));
    let ahead = 0; for (let i = 0; i < pts.length; i += 2) if (pts[i] > 10.4) ahead++; // its outer arc, 2 m + its pad ahead of x 8
    expect(ahead).toBeGreaterThan(5);
    vfx.update(1 / 60, [phantom(5)], 2 / 60); pts.length = 0; // the field cleared (the step after its cut)
    vfx.drawScreen(c, 960, 540, 2 / 60, p => ({ x: p.x, y: p.z, visible: true }));
    let still = 0; for (let i = 0; i < pts.length; i += 2) if (pts[i] > 10.4) still++;
    expect(still).toBe(0);
  });
  // The Lead's rule: on every step of a strike's warning, a cut he could still get into (the distance from his feet to its
  // padded area ≤ 12.5 m/s × the time left + 13 m, his 6 m step into his 7 m Rush) has its outline in the camera's frame, or the cut's own fan at
  // the screen's edge. Judged by brute force here (sampled area, three's own projection), not by huntMarks' geometry.
  it('PROPERTY: no reachable cut goes unwarned, over random cameras, positions, cuts and times; none out of frame and reach gets a fan', () => {
    const { bus, vfx, camera } = harness();
    let sim = 0; vfx.attach(bus, () => sim); start(bus);
    camera.fov = 60; camera.aspect = 16 / 9; camera.near = 0.1; camera.far = 4000; camera.updateProjectionMatrix();
    const W = 960, H = 540, PAD = Math.SQRT2 * 0.35, v = new T.Vector3();
    const project = (p: { x: number; y: number; z: number }) => { v.set(p.x, p.y, p.z).project(camera); return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H, visible: v.z > -1 && v.z < 1 && Math.abs(v.x) <= 1.2 && Math.abs(v.y) <= 1.2 }; };
    const cue = vi.spyOn(vfx as unknown as { portalCue: (...a: unknown[]) => void }, 'portalCue');
    const c = new Proxy({ globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, {
      get(t, k) { return Reflect.get(t, k) ?? (() => {}); }, set(t, k, val) { return Reflect.set(t, k, val); },
    }) as unknown as CanvasRenderingContext2D;
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const n = { frame: 0, fan: 0, none: 0 };
    for (let k = 0; k < 1500; k++) {
      const yaw = rnd() * 2 * Math.PI, away = rnd() * 36, dir = rnd() * 2 * Math.PI, face = rnd() * 2 * Math.PI, age = rnd() * 0.8, committed = rnd() < 0.4;
      const cut = { x: away * Math.sin(dir), z: away * Math.cos(dir) };
      camera.position.set(-6.5 * Math.sin(yaw), 2.8, -6.5 * Math.cos(yaw)); camera.lookAt(0, 1.4, 0); camera.updateMatrixWorld(true);
      const him = { ...runner('idle', 0), pos: v3(0, 0, 0) } as CharacterView;
      const hunter = { ...phantom(5, 'leap'), telegraphCommitted: committed, pos: v3(cut.x, 0, cut.z), strikeAim: { pos: v3(cut.x, 0, cut.z), yaw: face } } as CharacterView;
      sim = k * 10; vfx.update(1 / 60, [him, hunter], sim);
      bus.emit('enemyTelegraph', { enemyId: 5, pos: hunter.pos, kind: 'leap', duration: 0.8 });
      sim += age; vfx.update(1 / 60, [him, hunter], sim);
      let gap = Infinity, inFrame = false; // brute force: its area sampled, and that area's rim grown by the pad
      for (let r = 0; r <= 2.0001; r += 0.05) for (let a = -60; a <= 60; a += 1.5) {
        const b = face + a * Math.PI / 180, x = cut.x + r * Math.sin(b), z = cut.z + r * Math.cos(b);
        gap = Math.min(gap, Math.hypot(x, z) - PAD);
        const s = project({ x, y: 0.03, z }); if (s.visible && s.x >= 0 && s.x <= W && s.y >= 0 && s.y <= H) inFrame = true;
      }
      cue.mockClear(); vfx.drawScreen(c, W, H, sim, project);
      const fans = cue.mock.calls.filter(a => a[5] === 'cut' || a[5] === 'cutRed'), limit = 12.5 * (0.8 - age) + 13;
      if (gap <= limit - 0.1) expect(inFrame || fans.length === 1, `case ${k}: ${gap.toFixed(2)} m off, ${(0.8 - age).toFixed(2)} s left`).toBe(true);
      if (gap > limit + 0.1) expect(fans.length, `case ${k}: out of his reach`).toBe(0);
      if (fans.length) { expect(fans[0][5]).toBe(committed ? 'cutRed' : 'cut'); n.fan++; } else if (inFrame) n.frame++; else n.none++;
    }
    expect(Math.min(n.frame, n.fan, n.none), JSON.stringify(n)).toBeGreaterThan(50); // (every case met)
  });
  it('the hunt\'s dropped chain (#479 groundTell \'chain\'): should one still be sent, nothing draws it, and it never takes a fire tell', () => {
    const { bus, vfx } = harness(); start(bus); vfx.update(0, [phantom(5)], 0);
    bus.emit('groundTell', { ownerId: 5, kind: 'chain', a: v3(0, 0, 0), b: v3(6, 0, 0), halfWidth: 0.3, hurtHeight: 0.7,
      duration: 1.05, dangerStart: 0.8, tellId: 1, litEvent: true, startTime: 0 } as GameEvents['groundTell']);
    bus.emit('groundTellLit', { ownerId: 5, tellId: 1 });
    expect((vfx as unknown as { warnings: { remaining: number }[] }).warnings.every(w => !w.remaining)).toBe(true);
  });
});
