import * as T from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents, ProjectileView, RainMarkView } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { FireCages } from './fireCage';
import type { FireDeck } from './fireDeck';
import { cutOf } from './huntMarks';
import { Batch, CORE_ALPHA, FlashWindows, sendFirst, Stamp } from './ink';
import { InkVfx } from './index';
import { LowFire } from './lowFire';
import { OffscreenTells } from './offscreen';
import { RainMarks } from './rainMarks';

// What a frame may cost beyond its picture: nothing made anew, no program compiled twice, no draw that paints nothing.

beforeEach(() => {
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>,
    { get: (t, k) => Reflect.get(t, k) ?? (() => {}) });
  vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
});
afterEach(() => vi.unstubAllGlobals());

const M = new T.Matrix4(), INK = new T.Color();
const streams = (b: Batch) => [b.mesh.instanceMatrix, b.mesh.instanceColor!, ...['params', 'clip', 'playerAttack'].map(k => b.mesh.geometry.getAttribute(k))]
  .filter(Boolean) as T.InstancedBufferAttribute[];
const batches = () => {
  const scene = new T.Scene(), stamps = new Batch(scene, 8, 'stamps'), windows = new FlashWindows(2);
  return { stamps, decals: new Batch(scene, 8, 'decals', stamps), windows,
    ribbons: new Batch(scene, 8, 'ribbons', stamps, windows), drops: new Batch(scene, 8, 'drops', stamps, windows) };
};
const passes = (b: Batch) => b.mesh.material as T.ShaderMaterial[];

describe('upload records', () => {
  it('one record per stream serves every frame, with that frame\'s length, whether or not the last one was sent', () => {
    const all = batches();
    for (const kind of ['stamps', 'decals', 'ribbons', 'drops'] as const) {
      const b = all[kind], of = streams(b); expect(of, kind).toHaveLength(4);
      b.add(M, INK, 1, Stamp.Brush); b.flush();
      const first = of.map(a => a.updateRanges[0]);
      for (const [n, sent] of [[3, true], [8, false], [1, true]] as const) {
        if (sent) for (const a of of) a.clearUpdateRanges(); // (as three does after an upload)
        const versions = of.map(a => a.version); b.mesh.count = 0;
        for (let i = 0; i < n; i++) b.add(M, INK, 1, Stamp.Brush);
        b.flush();
        of.forEach((a, i) => {
          expect(a.updateRanges).toHaveLength(1); expect(a.updateRanges[0]).toBe(first[i]);
          expect(a.updateRanges[0]).toEqual({ start: 0, count: n * a.itemSize }); expect(a.version).toBeGreaterThan(versions[i]);
        });
      }
    }
  });
  it('an empty batch sends nothing', () => {
    const { drops } = batches(), of = streams(drops), versions = of.map(a => a.version); drops.flush();
    expect(of.map(a => a.version)).toEqual(versions); expect(drops.mesh.visible).toBe(false);
  });
  it('the low fire keeps its own too, and the grown buffers get theirs', () => {
    const fire = new LowFire(new T.Scene(), 2), camera = new T.PerspectiveCamera();
    const of = () => ['aFoot', 'aShape', 'aRoom'].map(k => fire.mesh.geometry.getAttribute(k) as T.InstancedBufferAttribute);
    const burn = (n: number) => { for (let i = 0; i < n; i++) fire.add(0, 0, -i - 1, i, 0.4, 0.5); fire.flush(camera, 0); return of().map(a => a.updateRanges[0]); };
    const first = burn(1), again = burn(2); again.forEach((r, i) => expect(r).toBe(first[i]));
    const grown = burn(5); expect(grown.map(r => r.count)).toEqual([20, 20, 10]); burn(3).forEach((r, i) => expect(r).toBe(grown[i]));
    expect(of().every(a => a.updateRanges.length === 1)).toBe(true); fire.dispose();
  });
  it('replaces whatever ranges were there', () => {
    const a = new T.BufferAttribute(new Float32Array(12), 3), r = { start: 5, count: 5 }; a.addUpdateRange(2, 4); a.addUpdateRange(8, 1);
    sendFirst(a, r, 6); expect(a.updateRanges).toEqual([{ start: 0, count: 6 }]); expect(a.updateRanges[0]).toBe(r);
  });
});

describe('the solid pass of ribbons and drops', () => {
  const draw = (b: Batch, ...alphas: number[]) => { b.mesh.count = 0; for (const a of alphas) b.add(M, INK, a, Stamp.Bead); b.flush(); return passes(b).map(p => p.visible); };
  it('is left out only while no stroke is strong enough to have any; the wash is always drawn', () => {
    const { ribbons, drops } = batches();
    for (const b of [ribbons, drops]) {
      expect(draw(b, 1)).toEqual([true, true]); expect(draw(b, 0.4, CORE_ALPHA - 0.01)).toEqual([false, true]);
      expect(draw(b, 0.1, CORE_ALPHA, 0.1)).toEqual([true, true]);
      expect(draw(b, 0.93, 0.1)).toEqual([true, true]); // (the strongest may come first)
      expect(draw(b, 0.1)).toEqual([false, true]); // (and last frame's does not count)
    }
  });
  it('its limit lies under the shader\'s own: what the shader would keep is never left out', () => {
    const { ribbons, drops } = batches();
    for (const b of [ribbons, drops]) {
      const limit = /if\(a<(\.\d+) \|\| shift\) discard/.exec(passes(b)[0].fragmentShader); expect(limit).not.toBeNull();
      expect(CORE_ALPHA).toBeLessThan(Number(limit![1]));
    }
  });
  it('stays under a flash: it takes the depth that both passes read', () => {
    const { drops, windows } = batches(); windows.count.value = 1; expect(draw(drops, 0.2)).toEqual([true, true]);
    windows.count.value = 0; expect(draw(drops, 0.2)).toEqual([false, true]);
  });
  it('is ready in an empty batch, so that a warm-up draw compiles both programs', () => {
    const { drops, ribbons } = batches();
    draw(drops, 0.2); expect(draw(drops)).toEqual([true, true]);
    draw(ribbons, 0.2); ribbons.empty(); expect(ribbons.mesh.count).toBe(0); expect(passes(ribbons).every(p => p.visible)).toBe(true);
  });
});

describe('the fire cage out of the picture', () => {
  const tell = (radius: number) => ({ ownerId: 8, tellId: 3, kind: 'fireCage', a: v3(3, 1, -20), radius, halfWidth: 0.4, hurtHeight: 2.8, dangerStart: 1, duration: 5, litEvent: true }) as GameEvents['groundTell'];
  it('its bounds hold every foot and every tip at full height, on a slope and after a move', () => {
    for (const radius of [1.5, 5.5]) {
      const scene = new T.Scene(), cages = new FireCages(scene), p = new T.Vector3(); cages.start(tell(radius));
      const mesh = scene.getObjectByName('Fire cage') as T.Mesh;
      for (const to of [undefined, v3(-7, 4, 9)]) {
        if (to) cages.move({ ownerId: 8, tellId: 3, a: to } as GameEvents['groundTellMove']);
        cages.draw(0, x => 0.4 * x);
        const at = mesh.geometry.getAttribute('position'), ball = mesh.geometry.boundingSphere!;
        for (let i = 0; i < at.count; i++) for (const up of [0, 2.8]) expect(ball.distanceToPoint(p.fromBufferAttribute(at, i).setY(at.getY(i) + up))).toBeLessThanOrEqual(1e-4);
      }
      cages.dispose();
    }
  });
  it('is drawn before the camera and round it, not behind it', () => {
    const scene = new T.Scene(), cages = new FireCages(scene), camera = new T.PerspectiveCamera(55, 16 / 9, 0.1, 400), frustum = new T.Frustum();
    cages.start(tell(5.5)); cages.draw(0, () => 1);
    const mesh = scene.getObjectByName('Fire cage') as T.Mesh; expect(mesh.frustumCulled).toBe(true);
    const seen = (z: number, turn: number) => {
      camera.position.set(3, 2, z); camera.rotation.y = turn; camera.updateMatrixWorld(); scene.updateMatrixWorld();
      return frustum.setFromProjectionMatrix(M.clone().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)).intersectsObject(mesh);
    };
    expect(seen(0, 0)).toBe(true); expect(seen(-20, 0)).toBe(true); expect(seen(-20, Math.PI)).toBe(true); expect(seen(0, Math.PI)).toBe(false);
    cages.dispose();
  });
});

it('more rain on a deck gets more room but the same material, so its program is never let go of in the fight', () => {
  const solid = { box: { min: v3(-50, 0, -50), max: v3(50, 4, 50) } };
  const deck = { y: 4, nearby: [solid], supports: () => true, height: () => 4 } as unknown as NonNullable<FireDeck>;
  const views = (n: number) => [{ rainMarks: Array.from({ length: n }, (_, i): RainMarkView => ({ x: i, y: 4, z: 0, radius: 1.2, left: 2, of: 2, deckY: 4 })) } as unknown as CharacterView];
  const scene = new T.Scene(), fx = new RainMarks(scene), discs = () => scene.getObjectByName('Deck rain discs') as T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  fx.update(views(3), undefined, () => deck);
  const small = discs(), { material } = small, bounds = material.uniforms.bounds.value, gone = vi.fn(); material.addEventListener('dispose', gone);
  fx.update(views(40), undefined, () => deck);
  expect(discs()).not.toBe(small); expect(discs().material).toBe(material); expect(gone).not.toHaveBeenCalled();
  expect(material.uniforms.bounds.value).not.toBe(bounds); expect(material.uniforms.bounds.value.image.height).toBe(40);
  fx.dispose(); expect(gone).toHaveBeenCalledTimes(1); expect(discs()).toBeUndefined();
});

it('a cut is read into the record it is given, else into one of its own', () => {
  const v = (x: number) => ({ yaw: 2, strikeAim: { pos: v3(x, 1, 3), yaw: 0.5 } }) as unknown as CharacterView, own = { x: 0, y: 0, z: 0, yaw: 0 };
  expect(cutOf(v(4), own)).toBe(own); expect(own).toEqual({ x: 4, y: 1, z: 3, yaw: 0.5 });
  const a = cutOf(v(5)), b = cutOf(v(6)); expect(a).not.toBe(b); expect(a!.x).toBe(5); expect(own.x).toBe(4);
  expect(cutOf(undefined, own)).toBeNull();
});

it('a volley is put in order, nearest first, equals as they were thrown', () => {
  const tells = new OffscreenTells(), camera = new T.PerspectiveCamera(), player = { id: 1, kind: 'player', pos: v3(), hp: 5, height: 1.75 } as CharacterView;
  const ball = (id: number, z: number) => ({ id, pos: v3(0, 0.875, z), vel: v3(0, 0, -1) }) as ProjectileView;
  const flying = [5, 2, 9, 2, 7, 5, 1].map((z, id) => ball(id, z)), balls = (tells as unknown as { balls: Map<number, unknown> }).balls;
  const want = [...flying].sort((a, b) => a.pos.z - b.pos.z).map(q => q.id);
  balls.set(4, { ids: [], flying, marks: [] }); tells.layout(960, 540, camera, player);
  expect(flying.map(q => q.id)).toEqual(want);
});

it('the sign on a drawn bow is one record, filled in again each frame, and one for each archer', () => {
  const vfx = new InkVfx(), scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400); camera.position.set(0, 2, 6); camera.updateMatrixWorld(true);
  vfx.attach(new EventBus<GameEvents>()); vfx.init(scene, camera);
  const player = { id: 1, kind: 'player', pos: v3(), vel: v3(), yaw: 0, anim: 'idle', height: 1.7, hp: 5, maxHp: 5, grounded: true } as CharacterView;
  const her = (id: number, x: number) => ({ id, kind: 'ninja', ninjaClass: 'archer', pos: v3(x, 0, -30), vel: v3(), yaw: 0, aim: v3(0, 0.1, 0.995), anim: 'bowDraw', animProgress: 0.3, telegraph: 'shoot', height: 1.7, hp: 2, maxHp: 2, grounded: true }) as unknown as CharacterView;
  let t = 0; const signs = (...who: CharacterView[]) => { t += 1 / 60; vfx.update(1 / 60, [player, ...who], t, []); return [...(vfx as unknown as { farSigns: { x: number }[] }).farSigns]; };
  const [a, b] = signs(her(5, 1), her(6, 4)); expect(b).not.toBe(a); expect(b.x - a.x).toBeCloseTo(3);
  const x = a.x, next = signs(her(5, 2)); expect(next).toHaveLength(1); expect(next[0]).toBe(a); expect(a.x - x).toBeCloseTo(1);
  expect(signs()).toHaveLength(0);
});
