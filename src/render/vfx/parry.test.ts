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
  return { frame, blow, flecks, knock, grip, tip, him, yaw, blades, scene, bus, vfx };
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

describe('a star he has evaded (`starEvade`): his own move is the sign, a small spark its accent', () => {
  type Stroke = { type: string; life: number; radius: number; pos: T.Vector3 };
  /** One star thrown along his -z at the bandit at `at`, seen by the camera from (0, 3, -6). */
  const star = (how: NonNullable<CharacterView['starEvade']>['kind'] | undefined, at = v3(2, 0, 4), contact?: T.Vector3) => {
    const r = rig(0), vfx = r.vfx as unknown as { strokes: Stroke[] }; Object.assign(r.him, { ninjaClass: 'bandit', pos: at }); r.blades.clear(); if (contact) r.blades.set(7, { grip: v3(at.x, 1, at.z), tip: v3(at.x, 1.9, at.z), contact } as never);
    r.frame(); r.bus.emit('deflect', { attackerId: 1, targetId: 7, pos: v3(at.x, 1.1, at.z), dir: v3(0, 0, 1), guard: true, kind: 'shuriken' });
    r.frame(undefined, 1, how ? { starEvade: { n: 1, kind: how, fromYaw: 0, t: 0 } } : {}); const live = (t: string) => vfx.strokes.filter(q => q.life && q.type === t);
    return { ...r, flecks: r.flecks(), burst: live('guard').length + live('wave').length, glints: live('flash') };
  };
  it.each(['roll', 'step', 'duck', 'vanish', 'drift', 'parry'] as const)('%s: one glint and a few flecks, on that very frame; no burst, no ring', how => {
    const r = star(how); expect(r.burst).toBe(0); expect(r.glints).toHaveLength(1); expect(r.flecks.length).toBeGreaterThan(5); expect(r.flecks.length).toBeLessThan(20);
  });
  it('past one who gave way everything flies on along the star\'s way: the mean speed has it so, and the star itself is the fastest', () => {
    const r = star('duck'), mean = r.flecks.reduce((a, f) => a.add(f.vel), new T.Vector3()).divideScalar(r.flecks.length); expect(mean.z).toBeGreaterThan(1.5); expect(Math.abs(mean.x)).toBeLessThan(0.5 * mean.z);
  });
  it('the red one\'s parry strikes it off his blade, where they meet, and not on along its way', () => {
    const c = new T.Vector3(2.4, 1.6, 3.5), r = star('parry', undefined, c); expect(r.glints[0].pos.distanceTo(c)).toBeLessThan(1e-6); for (const f of r.flecks) expect(f.pos.distanceTo(c)).toBeLessThan(0.3);
    expect(r.flecks.reduce((a, f) => a + f.vel.z, 0)).toBeLessThan(0);
  });
  it('one who only holds his guard (`guard`), or any other who turns a shuriken on his armour, keeps the burst he has', () => { for (const how of ['guard', undefined] as const) { const r = star(how); expect(r.burst).toBeGreaterThan(0); expect(r.flecks.length).toBeGreaterThan(60); } });
  it('at 33 m the glint still has more than half the size on the screen that it has at 10 m, and nearer than that it grows no further', () => {
    const across = (m: number) => { const r = star('duck', v3(0, 0, -6 + m)), g = r.glints[0]; return { size: g.radius, angle: g.radius / g.pos.distanceTo(new T.Vector3(0, 3, -6)) }; };
    const near = across(5), ten = across(10); expect(near.size).toBeCloseTo(1.15, 5); let was = 1.05; for (const m of [15, 20, 30, 33]) { const part = across(m).angle / ten.angle; expect(part).toBeGreaterThan(0.55); expect(part).toBeLessThan(was); was = part; }
  });
  it('near by a gold glint; from 22 m on a white stroke edged in ink, that stays twice as long: no camp fire looks like that', () => {
    const at = (m: number) => star('duck', v3(0, 0, -6 + m)).glints[0] as unknown as { life: number; power: number; color: T.Color }; const near = at(8), far = at(30);
    expect(near.power).toBe(0); expect(near.color.r - near.color.b).toBeGreaterThan(0.4); expect(far.power).toBe(2); expect(far.color.r - far.color.b).toBeLessThan(0.25); expect(far.life).toBeGreaterThan(1.9 * near.life);
  });
  it('two stars on one frame are two accents; the next frame adds none', () => {
    const r = rig(0); r.him.ninjaClass = 'bandit'; r.frame(); for (const y of [1, 1.3]) r.bus.emit('deflect', { attackerId: 1, targetId: 7, pos: v3(2, y, 4), dir: v3(0, 0, 1), guard: true, kind: 'shuriken' }); const o = { starEvade: { n: 2, kind: 'duck', fromYaw: 0, t: 0 } } as Partial<CharacterView>; r.frame(undefined, 1, o); const n = r.flecks().length; expect(n).toBe(26); r.frame(undefined, 1, o); expect(r.flecks().length).toBe(n);
  });
});
