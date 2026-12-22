import * as T from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { rightFromYaw, v3 } from '../../core/math';
import { InkVfx } from './index';

afterEach(() => vi.unstubAllGlobals());
interface Fleck { pos: T.Vector3; vel: T.Vector3; age: number; life: number }
/** The real InkVfx with the straw-hat ronin at (2, 0, 4), his blade held out in front of him as the characters publish it. */
function rig(yaw = 0.6) {
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400);
  camera.position.set(0, 3, -6); camera.lookAt(2, 1, 4); camera.updateMatrixWorld(true); vfx.attach(bus); vfx.init(scene, camera);
  const grip = new T.Vector3(2 + Math.sin(yaw) * 0.4, 1.2, 4 + Math.cos(yaw) * 0.4), tip = new T.Vector3(2 + Math.sin(yaw) * 1.1, 1.9, 4 + Math.cos(yaw) * 1.1);
  const blades = new Map([[7, { grip, tip, time: 0, weapon: 0 }]]); scene.userData.weaponTips = blades;
  const him = { id: 7, kind: 'ninja', ninjaClass: 'wanderer', pos: v3(2, 0, 4), vel: v3(), yaw, anim: 'idle', height: 1.8, hp: 5, maxHp: 5 } as unknown as CharacterView;
  let t = 1; const flecks = () => (vfx as unknown as { flecks: Fleck[] }).flecks.filter(f => f.life > f.age), knock = () => (vfx as unknown as { strokes: { type: string; life: number; id: number }[] }).strokes.filter(s => s.life && s.type === 'guard').length;
  const frame = (parry?: CharacterView['parry'], steps = 1, o: Partial<CharacterView> = {}) => { t += steps / 60; vfx.update(steps / 60, [{ ...him, ...(parry ? { parry } : {}), ...o } as CharacterView], t); };
  const blow = (targetId = 7) => bus.emit('deflect', { attackerId: 1, targetId, pos: v3(2, 1.1, 4), dir: v3(-Math.sin(yaw), 0, -Math.cos(yaw)), guard: true });
  return { frame, blow, flecks, knock, grip, tip, him, yaw, blades, scene };
}

describe('the straw-hat ronin turns a blow aside', () => {
  for (const steps of [1, 2]) for (const side of ['left', 'right', 'high'] as const) it(`${side}, ${steps} step(s) a frame: sparks off the outer blade, thrown to his ${side}; no knock`, () => {
    const r = rig(); r.frame(); r.blow(); r.frame({ side, seq: 1 }, steps); expect(r.knock()).toBe(0);
    const f = r.flecks(); expect(f.length).toBe(26); const line = new T.Line3(r.grip, r.tip), q = new T.Vector3();
    // (one frame old at most: still on the outer half of the steel)
    for (const s of f) { const k = line.closestPointToPointParameter(s.pos, true); expect(k).toBeGreaterThan(0.4); expect(line.closestPointToPoint(s.pos, true, q).distanceTo(s.pos)).toBeLessThan(0.45); }
    const out = rightFromYaw(r.yaw), mean = f.reduce((a, s) => a.add(s.vel), new T.Vector3()).divideScalar(f.length), across = mean.x * out.x + mean.z * out.z;
    if (side === 'high') { expect(mean.y).toBeGreaterThan(2 * Math.abs(across)); expect(mean.y).toBeGreaterThan(1); } else expect(side === 'right' ? across : -across).toBeGreaterThan(1.5);
  });
  it('they come for 0.08 s and stop; the same parry never sparks twice, the next one does', () => {
    const r = rig(); r.frame(); r.blow(); r.frame({ side: 'left', seq: 4 }); const seen = [r.flecks().length]; for (let i = 0; i < 5; i++) { r.frame({ side: 'left', seq: 4 }); seen.push(r.flecks().length); }
    expect(seen[0]).toBe(26); expect(Math.max(...seen)).toBe(44); for (let i = 0; i < 60; i++) r.frame({ side: 'left', seq: 4 }); expect(r.flecks()).toHaveLength(0);
    r.frame({ side: 'right', seq: 5 }); expect(r.flecks()).toHaveLength(26);
  });
  it('every spark is a flat streak, white in jade: never a solid piece, which the ink pass would outline black', () => {
    const r = rig(), count = (n: string) => (r.scene.getObjectByName(n) as T.InstancedMesh).count; r.frame(); const solid = count('Ink drops'), flat = count('Ink stamps');
    r.frame({ side: 'right', seq: 1 }); expect(count('Ink drops')).toBe(solid); expect(count('Ink stamps')).toBe(flat + 2 * 26);
    // (a particle's slot is used again: an ordinary fleck in a spark's old slot is solid as ever)
    for (let i = 0; i < 60; i++) r.frame(); for (let i = 0; i < 9; i++) r.blow(); r.frame(); expect(count('Ink drops')).toBeGreaterThan(solid + 500);
  });
  it('one count again after his view has dropped it (another ronin with his id) sparks anew', () => { const r = rig(); r.frame({ side: 'left', seq: 1 }); for (let i = 0; i < 60; i++) r.frame(); expect(r.flecks()).toHaveLength(0); r.frame({ side: 'left', seq: 1 }); expect(r.flecks()).toHaveLength(26); });
  it('a blow he only holds on his guard knocks on that same frame, as on anyone else', () => {
    const r = rig(); r.frame(); r.blow(); expect(r.knock()).toBe(0); r.frame(); expect(r.knock()).toBe(1); const n = r.flecks().length; expect(n).toBeGreaterThan(60);
    const other = rig(); other.him.ninjaClass = 'heavy'; other.frame(); other.blow(); expect(other.knock()).toBe(1); other.frame(); expect(other.flecks().length).toBe(n);
  });
  it('without his drawn blade they start in front of his chest; a dead one parries nothing', () => {
    const r = rig(); r.blades.clear(); r.frame({ side: 'left', seq: 1 }); const f = r.flecks(); expect(f).toHaveLength(26); for (const s of f) { expect(s.pos.y).toBeGreaterThan(0.8); expect(Math.hypot(s.pos.x - 2, s.pos.z - 4)).toBeLessThan(1.1); }
    const dead = rig(); dead.frame({ side: 'left', seq: 1 }, 1, { hp: 0 }); expect(dead.flecks()).toHaveLength(0);
  });
});
