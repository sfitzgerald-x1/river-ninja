import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { lateRead, oneCopy } from '../render/world/oneCopy';
import { changedBy, exposeShadowVariants, oneOfEachMake, shares, warmUp } from './warmup';

// What the warm-up leaves out here is built in the middle of a fight instead, and nobody sees why it stuttered.
it('a variant draws whoever wears a changed material or is new, and nobody else', () => {
  const scene = new THREE.Scene(), coat = new THREE.MeshBasicMaterial(), stone = new THREE.MeshBasicMaterial(), box = new THREE.BoxGeometry();
  const him = new THREE.Mesh(box, coat), wall = new THREE.Mesh(box, stone), two = new THREE.Mesh<THREE.BufferGeometry, THREE.Material[]>(box, [stone, coat]);
  scene.add(him, wall, two);
  const changed = changedBy(scene);
  expect(changed().size).toBe(0);
  coat.transparent = true;
  expect(changed()).toEqual(new Set([him, two]));
  coat.transparent = false;
  stone.defines = { WET: 1 };
  expect(changed()).toEqual(new Set([wall, two]));
  delete stone.defines;
  const trail = new THREE.Mesh(box, stone);
  him.add(trail);
  wall.material = coat;
  expect(changed()).toEqual(new Set([trail, wall]));
});

it('the shadow step draws the smallest caster of every make', () => {
  const scene = new THREE.Scene(), stone = new THREE.MeshBasicMaterial(), leaf = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const cast = <T extends THREE.Object3D>(o: T) => { o.castShadow = true; scene.add(o); return o; };
  cast(new THREE.Mesh(new THREE.SphereGeometry(1, 32, 32), stone));
  const small = cast(new THREE.Mesh(new THREE.BoxGeometry(), stone)), thin = cast(new THREE.Mesh(new THREE.BoxGeometry(), leaf));
  const empty = cast(new THREE.Mesh(new THREE.PlaneGeometry(), stone)), away = cast(new THREE.Mesh(new THREE.PlaneGeometry(), stone));
  empty.geometry.setDrawRange(0, 0);
  away.layers.set(4); // (both smaller than the box, but one is empty and no camera sees the other)
  const many = cast(new THREE.InstancedMesh(new THREE.BoxGeometry(), stone, 3)), bare = cast(new THREE.Mesh(new THREE.BoxGeometry().deleteAttribute('uv'), stone));
  scene.updateMatrixWorld();
  const given: THREE.Object3D[] = [], undo = exposeShadowVariants([scene], THREE.PCFShadowMap, undefined, undefined, given);
  expect(given.length).toBe(7);
  expect(oneOfEachMake(given)).toEqual(new Set([small, away, thin, many, bare]));
  // on a phone the page has let its numbers go by now: telling the makes apart must not fetch them back
  const told = vi.spyOn(lateRead, 'told');
  oneCopy(scene, { getContext: () => ({ getParameter: () => ({}) }) } as never, true);
  for (const o of given) for (const at of Object.values((o as THREE.Mesh).geometry.attributes)) (at as THREE.BufferAttribute).onUploadCallback();
  expect(oneOfEachMake(given)).toEqual(new Set([small, away, thin, many, bare]));
  expect(told).not.toHaveBeenCalled();
  undo();
});

it('no share is left with all the small things that wear what an earlier one has sent', () => {
  const scene = new THREE.Scene(), shape = new THREE.SphereGeometry(1, 64, 64), stone = new THREE.MeshBasicMaterial();
  for (let i = 0; i < 400; i++) scene.add(new THREE.Mesh(shape, stone));
  const sizes = shares(scene, 4).map((others) => 400 - others.length);
  expect(sizes.reduce((a, b) => a + b)).toBe(400);
  expect(Math.max(...sizes)).toBeLessThan(110);
});

it('everything is drawn once, a variant that only fills an empty shape as well, and a chip that never answers holds nobody up', async () => {
  const scene = new THREE.Scene(), of = (name: string) => { const o = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()); o.name = name; scene.add(o); return o; };
  of('wall'); of('roof');
  const wreath = of('wreath');
  wreath.geometry.setDrawRange(0, 0);
  const pictures: string[] = [], draw = () => { pictures.push(scene.children.filter((o) => o.layers.mask && (o as THREE.Mesh).geometry.drawRange.count).map((o) => o.name).join()); };
  const silent = { fenceSync: () => ({}), flush() {}, getSyncParameter: () => 1, isContextLost: () => false, deleteSync() {}, UNSIGNALED: 1 };
  const chip = { compileAsync: async () => scene, getRenderTarget: () => null, setRenderTarget() {}, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, render() {}, info: { programs: [] }, getContext: () => silent };
  vi.stubGlobal('document', { hidden: false });
  vi.useFakeTimers({ toFake: ['setTimeout', 'performance'] });
  try {
    const done = warmUp(chip as never, scene, new THREE.Camera(), draw, [], [{ name: 'fire', apply: () => wreath.geometry.setDrawRange(0, 3), restore: () => wreath.geometry.setDrawRange(0, 0) }], 8);
    let over = false;
    void done.then(() => (over = true));
    await vi.advanceTimersByTimeAsync(6_500);
    for (let i = 0; i < 50; i++) await new Promise((go) => setImmediate(go)); // (the breaths between the last pictures are no timers)
    expect(over).toBe(true); // (however many pictures: `parts` is 8 here)
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
  expect(pictures.slice(0, 8).join().split(',').filter(Boolean).sort()).toEqual(['roof', 'wall']);
  expect(pictures.slice(8)).toEqual(['wreath']);
});
