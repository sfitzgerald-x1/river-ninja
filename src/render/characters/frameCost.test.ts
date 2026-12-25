import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FIXED_DT, type CharacterView, type ProjectileView } from '../../core/contract';
import { InkCharacterRenderer } from './index';

beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async (url) => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
});
afterAll(() => vi.restoreAllMocks());

function view(id: number, overrides: Partial<CharacterView> = {}): CharacterView {
  return {
    id, kind: 'ninja', ninjaClass: 'bandit', pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0,
    anim: 'idle', animTime: 0, animProgress: 0, comboIndex: 0, charge: 0, grounded: true,
    wallNormal: null, climbDir: null, height: 1.7, hp: 5, maxHp: 5, invulnerable: false,
    hitFlash: 0, awareness: 'unaware', hidden: false, aim: null, targetId: null, ...overrides,
  };
}

it('samples a lamp once per sync for a whole camp, and again after it moves', async () => {
  const renderer = new InkCharacterRenderer(), scene = new T.Scene();
  const lamp = new T.PointLight(0xff8034, 8, 5);
  lamp.name = 'hearth-light';
  lamp.position.set(1, 0.7, 0);
  scene.add(lamp);
  renderer.init(scene);
  await renderer.ready;
  const camp = [1, 2, 3, 4].map((id) => view(id, { pos: { x: 0, y: 0, z: id * 0.2 } }));
  const sample = vi.spyOn(lamp, 'getWorldPosition');
  const lit = () => camp.map(({ id }) => renderer['actors'].get(id)!.hearth!);
  renderer.sync(camp, FIXED_DT, 1);
  expect(sample).toHaveBeenCalledTimes(1);
  for (const h of lit()) expect(h.x).toBe(1);
  expect(new Set(lit().map((h) => h.w)).size).toBe(4);
  lamp.position.x = 2;
  // A paused redraw must see the move too.
  renderer.sync(camp, 0, 1);
  expect(sample).toHaveBeenCalledTimes(2);
  for (const h of lit()) expect(h.x).toBe(2);
  renderer.dispose();
});

it('does not recompose costume batches, which still follow the actor', async () => {
  const renderer = new InkCharacterRenderer(), scene = new T.Scene();
  renderer.init(scene);
  await renderer.ready;
  const v = view(1, { awareness: 'alert' });
  renderer.sync([v], FIXED_DT, 0);
  const { root } = renderer['actors'].get(1)!;
  const batches = root.children.filter((o) => !o.matrixAutoUpdate);
  expect(batches).toHaveLength(4); // costume, its hull, skin, its hull
  const compose = batches.map((o) => vi.spyOn(o.matrix, 'compose'));
  for (let i = 1; i <= 3; i++) {
    renderer.sync([{ ...v, pos: { x: i, y: 0, z: 2 * i }, yaw: i * 0.4 }], FIXED_DT, i * FIXED_DT);
    scene.updateMatrixWorld();
    for (const o of batches) {
      const local = new T.Matrix4().compose(o.position, o.quaternion, o.scale);
      expect(o.matrixWorld.equals(local.premultiply(root.matrixWorld))).toBe(true);
    }
  }
  for (const spy of compose) expect(spy).not.toHaveBeenCalled();
  renderer.dispose();
});

it('walks the projectile pool only when one is gone', async () => {
  const renderer = new InkCharacterRenderer(), scene = new T.Scene();
  renderer.init(scene);
  await renderer.ready;
  const star = (id: number) => ({
    id, kind: 'shuriken', owner: 'player', pos: { x: id, y: 1, z: 0 }, vel: { x: 0, y: 0, z: 9 }, spin: 0, stuck: false,
  }) as ProjectileView;
  const pool = renderer['stars'], entries = pool[Symbol.iterator].bind(pool);
  let walks = 0;
  pool[Symbol.iterator] = () => {
    walks++;
    return entries();
  };
  renderer.syncProjectiles([star(1), star(2)], FIXED_DT, 0);
  renderer.syncProjectiles([star(1), star(2)], FIXED_DT, 1);
  expect(walks).toBe(0);
  // Same number in flight, but not the same ones.
  renderer.syncProjectiles([star(2), star(3)], FIXED_DT, 2);
  expect([...pool.keys()]).toEqual([2, 3]);
  expect(scene.children).toHaveLength(2);
  renderer.syncProjectiles([], FIXED_DT, 3);
  expect(pool.size).toBe(0);
  expect(scene.children).toHaveLength(0);
  expect(walks).toBe(2);
  renderer.dispose();
});
