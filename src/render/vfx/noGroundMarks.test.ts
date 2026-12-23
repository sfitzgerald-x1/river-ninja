import * as T from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents, GroundSampler, NinjaClass } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { InkVfx } from './index';

// The user: "the berserker also uses ground mapped signals of his chargin attack like the ronin did, remove this from all enemies, I
// dont like it aesthetically." A charge is shown by the charger's body; its published ground (`rushLane`, `rushAim`) is never drawn.
afterEach(() => vi.unstubAllGlobals());
function rig() {
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400);
  camera.position.set(0, 3, -6); camera.lookAt(0, 0, 6); camera.updateMatrixWorld(true); vfx.attach(bus); vfx.init(scene, camera); vfx.setGroundSampler((() => ({ y: 0, normal: v3(0, 1, 0) })) as unknown as GroundSampler);
  let t = 0; return { bus, scene, frame: (views: CharacterView[]) => { t += 1 / 60; vfx.update(1 / 60, views, t); } };
}
/** A whole charge as an enemy publishes it: he turns, his line is fixed, he runs, it ends. Per frame: how many pieces are drawn in all, and
 *  how many lie more than 1 m from him; and every mesh shown that is not one of the shared batches. */
function charge(who: Partial<CharacterView>, tells: boolean, called = false) {
  const { bus, scene, frame } = rig(), shown = new Set<string>(), all: number[] = [], away: number[] = [], m = new T.Matrix4(), p = new T.Vector3(), a = v3(1, 0, 2), b = v3(1, 0, 13), id = { ownerId: 7, tellId: 3 };
  if (tells) bus.emit('enemyTelegraph', { enemyId: 7, pos: v3(1, 1, 2), kind: 'rush', duration: 0.75 });
  for (let k = 0; k <= 80; k++) {
    if (tells && k === 30) bus.emit('groundTell', { ...id, kind: 'rushLane', a, b, halfWidth: 0.9, duration: 0.8, dangerStart: 0.25, startTime: 0.5, litEvent: true });
    if (tells && k === 45) bus.emit(called ? 'groundTellCancel' : 'groundTellLit', id); if (tells && !called && k === 70) bus.emit('groundTellEnd', id);
    const windup = k < 45, him = { id: 7, kind: 'ninja', pos: v3(1, 0, 2), vel: v3(), yaw: 0, height: 1.8, hp: 3, maxHp: 3, anim: windup ? 'windup' : k < 70 && !called ? 'rush' : 'idle', animProgress: windup ? k / 45 : 0, ...(tells && windup ? { telegraph: 'rush' } : {}), ...(tells && k < 30 ? { rushAim: { a, b, halfWidth: 0.9 } } : {}), ...who } as unknown as CharacterView;
    frame([him]); let n = 0, far = 0; scene.traverseVisible(o => { const q = o as T.InstancedMesh; if (q.isInstancedMesh) { n += q.count; for (let i = 0; i < q.count; i++) { q.getMatrixAt(i, m); p.setFromMatrixPosition(m); if (Math.hypot(p.x - 1, p.z - 2) > 1) far++; } } else if ((o as T.Mesh).isMesh) shown.add(o.name); });
    all.push(n); away.push(far);
  }
  return { all, away, shown: [...shown].sort() };
}
const CLASSES: NinjaClass[] = ['blade', 'archer', 'phantom', 'heavy', 'bandit', 'wisp', 'berserker', 'wanderer'];

describe('no charge paints the ground, whoever makes it', () => {
  for (const c of CLASSES) for (const called of [false, true]) it(`${c}${called ? ', called off' : ''}: nothing lies away from him, and only the red glint, if any, is on him`, () => {
    const told = charge({ ninjaClass: c }, true, called), quiet = charge({ ninjaClass: c }, false, called); expect(told.away).toEqual(Array(81).fill(0)); expect(told.shown).toEqual(quiet.shown);
    for (let k = 1; k < 44; k++) expect(told.all[k] - quiet.all[k], `frame ${k}`).toBe(c === 'berserker' || c === 'wanderer' ? 0 : 2); // (his glint: two flat stars; the berserker's cleavers and the straw-hat ronin's blade show it instead)
  });
  it('nor the Bandit King as he winds up to rush, and no glint is on him either', () => { const him = { kind: 'shogun', boss: 'banditKing' } as Partial<CharacterView>, told = charge(him, true), quiet = charge(him, false); expect(told.away.slice(0, 45)).toEqual(Array(45).fill(0)); expect(told.all.slice(0, 44)).toEqual(quiet.all.slice(0, 44)); });
});
