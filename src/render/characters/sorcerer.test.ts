import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { FIXED_DT, type CharacterView } from '../../core/contract';
import { InkCharacterRenderer } from './index';
import { model, joints } from './model';
import { smoothstep } from '../../core/math';
import type { Rig } from './pose';

const scene = new T.Scene();
const renderer = new InkCharacterRenderer();
const actors = (renderer as unknown as { actors: Map<number, { rig: Rig; root: T.Group }> }).actors;
const mage = (): CharacterView => ({
  id: 81,
  kind: 'ninja',
  ninjaClass: 'sorcerer',
  pos: { x: 0, y: 0, z: 0 },
  vel: { x: 0, y: 0, z: 0 },
  yaw: 0,
  anim: 'idle',
  animTime: 0,
  animProgress: 0,
  comboIndex: 0,
  charge: 0,
  grounded: true,
  wallNormal: null,
  climbDir: null,
  height: 1.7,
  hp: 4,
  maxHp: 4,
  invulnerable: false,
  hitFlash: 0,
  awareness: 'unaware',
  hidden: false,
  aim: null,
  targetId: null,
});
const point = (joint: T.Object3D) => new T.Vector3().setFromMatrixPosition(joint.matrixWorld);
let time = 0;
function settle(v: CharacterView) {
  for (let i = 0; i < 30; i++) {
    v.animTime = (i + 1) * FIXED_DT;
    v.animProgress = (i + 1) / 60;
    renderer.sync([v], FIXED_DT, (time += FIXED_DT));
  }
  return actors.get(v.id)!.rig;
}
beforeAll(async () => {
  const fs = await import('node:' + 'fs/promises');
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async (url) => {
    const bytes: Uint8Array = await fs.readFile('public' + url);
    return new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  });
  renderer.init(scene);
  await renderer.ready;
});
afterAll(() => {
  renderer.dispose();
  vi.restoreAllMocks();
});

describe('Sorcerer', () => {
  it('raises the open right palm for the fan and the left crook for the ring, without doubling altitude', () => {
    const v: CharacterView = {
      ...mage(),
      anim: 'levitate',
      grounded: false,
      castPhase: 'charge',
      castPattern: 'fan',
      castT: 0.9,
      pos: { x: 18, y: 2.5, z: -36 },
      yaw: 1.45,
    };
    const rig = settle(v);
    const palm = scene.userData.sorcererPalms.get(v.id);
    const expected = new T.Vector3(0, 0.032, 0.067)
      .applyMatrix4(rig.parts.sword.matrixWorld)
      .applyAxisAngle(new T.Vector3(0, 1, 0), v.yaw)
      .add(v.pos);
    expect(palm.distanceTo(expected)).toBeLessThan(0.0001);
    expect(point(rig.parts.sword).y - point(rig.parts.offhand).y).toBeGreaterThan(0.18);
    expect(point(rig.parts.hood).y).toBeLessThan(1.85);
    renderer.sync([v], 0, time);
    expect(palm.distanceTo(expected)).toBeLessThan(0.0001);
    v.castPattern = 'ring';
    settle(v);
    expect(point(rig.parts.offhand).y - point(rig.parts.sword).y).toBeGreaterThan(0.22);
    expect(point(rig.parts.bow).distanceTo(point(rig.parts.offhand))).toBeLessThan(0.0001);
  });
  it('banks away, reels further on a hard hit, then falls from flight without resurrecting', () => {
    const v = mage();
    v.anim = 'levitate';
    v.grounded = false;
    v.pos.y = 6.3;
    const rig = settle(v),
      hood = rig.parts.hood;
    const atRest = point(hood);
    v.vel.z = -5;
    settle(v);
    const retreat = point(hood);
    expect(retreat.z).toBeLessThan(atRest.z - 0.06);
    v.anim = 'hurt';
    settle(v);
    const hit = point(hood);
    expect(hit.distanceTo(retreat)).toBeGreaterThan(0.25);
    v.anim = 'stagger';
    settle(v);
    expect(point(hood).distanceTo(retreat)).toBeGreaterThan(hit.distanceTo(retreat) + 0.12);
    v.anim = 'dead';
    v.hp = 0;
    settle(v);
    expect(point(hood).y).toBeLessThan(point(rig.parts.hips).y);
    expect(actors.get(v.id)!.root.position.y).toBe(6.3);
    v.pos.y = 0;
    v.grounded = true;
    renderer.sync([v], FIXED_DT, (time += FIXED_DT));
    expect(point(hood).y).toBeLessThan(0.4);
  });
  it('keeps the shaft clear of the torn skirt through stride, rise, release and shuriken hits', () => {
    const v = mage(),
      rig = settle(v);
    const { position, swatch } = (actors.get(v.id)!.root.children[0] as T.Mesh).geometry.attributes;
    const hem = joints.indexOf('topString'),
      corners = [];
    for (let i = 0; i < position.count; i++) if (swatch.getX(i) === hem) corners.push(i);
    const { hips, topString, bow } = rig.parts;
    const p = new T.Vector3(),
      q = new T.Vector3(),
      local = new T.Vector3(),
      inv = new T.Matrix4();
    let clearance = Infinity,
      low = Infinity,
      wave = 0;
    for (const anim of ['walk', 'levitate', 'cast', 'hurt', 'stagger'] as const) {
      v.anim = anim;
      v.grounded = anim === 'walk';
      v.vel.z = anim === 'walk' ? 1.8 : 0;
      v.castPattern = 'ring';
      v.castT = 1;
      v.castPhase = anim === 'levitate' ? 'charge' : anim === 'cast' ? 'release' : undefined;
      for (let i = 1; i <= 30; i++) {
        v.animProgress = i / 30;
        v.animTime = i * FIXED_DT;
        renderer.sync([v], FIXED_DT, (time += FIXED_DT));
        expect(point(bow).distanceTo(point(rig.parts.offhand))).toBeLessThan(0.0001);
        inv.copy(bow.matrixWorld).invert();
        const lift = rig.sorcerer!.lift;
        for (const index of corners) {
          // Mirror the vertex shader's two socket blend at the panel edges.
          local.fromBufferAttribute(position, index);
          const t = smoothstep(0.08, 0.69, -local.y);
          const wind = Math.sin((time + (v.id % 17)) * 4.4 + local.x * 7 + local.z * 5);
          const spread = 1 + t * lift * (0.23 + 0.081 * wind);
          local.y += t * lift * (0.018 + 0.044 * wind - 0.144 * local.z * spread);
          local.x *= spread;
          local.z = local.z * spread - t * lift * 0.09;
          p.copy(local).applyMatrix4(hips.matrixWorld).lerp(q.copy(local).applyMatrix4(topString.matrixWorld), t);
          if (anim === 'walk') low = Math.min(low, p.y);
          if (anim === 'levitate') wave = Math.max(wave, Math.abs(p.x));
          p.applyMatrix4(inv);
          if (p.y >= -1.13 && p.y <= 0) clearance = Math.min(clearance, Math.hypot(p.x, p.z));
        }
      }
    }
    expect(low).toBeGreaterThan(0);
    expect(low).toBeLessThan(0.14);
    expect(wave).toBeGreaterThan(0.45);
    expect(clearance).toBeGreaterThan(0.065); // shaft radius + crooked centreline + ink
  });
  it('retires effect sockets on hiding, death and despawn; no orphan staff on execution', () => {
    const v = mage(),
      rig = settle(v);
    const palms = scene.userData.sorcererPalms;
    v.hidden = true;
    renderer.sync([v], 0, time);
    expect(palms.size).toBe(0);
    v.hidden = false;
    v.hp = 0;
    v.anim = 'assassinated';
    settle(v);
    expect(palms.size).toBe(0);
    expect(rig.parts.bow.matrixWorld.determinant()).toBe(0);
    v.anim = 'dead';
    settle(v);
    expect(palms.size).toBe(0);
    settle(mage());
    expect(palms.size).toBe(1);
    renderer.sync([], 0, time);
    expect(palms.size).toBe(0);
  });
  it('shares one socket mesh for the two passes without a skinned body or separate props', () => {
    const v = mage();
    renderer.sync([v, { ...v, id: 82 }], FIXED_DT, (time += FIXED_DT));
    const a = actors.get(81)!.root.children as T.Mesh[],
      b = actors.get(82)!.root.children as T.Mesh[];
    expect(a).toHaveLength(2);
    expect(a[0].geometry).toBe(a[1].geometry);
    expect(b[0].geometry).toBe(a[0].geometry);
    expect(a.some((x) => x instanceof T.SkinnedMesh)).toBe(false);
    const red = model('ninja', 'blade');
    expect(a[0].geometry.index!.count).toBeLessThan(red.index!.count + 8328 * 3);
    red.dispose();
  });
});
