import * as T from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterView, Crossing, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { CRASH, FLARE_OUT, GHOST_EVERY, SHEET_OVER, SHEET_PAST } from './crossing';
import { InkVfx } from './index';

afterEach(() => vi.unstubAllGlobals());
/** Going west along −x, as the gorge has it. */
const gorge = (o: Partial<Crossing> = {}): Crossing => ({ id: 3, power: 'phase', lipY: 75, near: { min: v3(94, 74.5, 689), max: v3(100, 78, 693) }, landing: { min: v3(70, 74.5, 689), max: v3(80, 78, 693) },
  rise: [v3(95, 75, 691), v3(91, 77.2, 691), v3(86.1, 78.8, 691)], step: { from: v3(86.1, 78.8, 691), to: v3(80, 78.8, 691) }, curtain: { min: v3(83.15, 61.6, 674.5), max: v3(83.45, 86, 707.5) }, ...o });
function rig(crossings: Crossing[] = [gorge()], decor: unknown[] = []) {
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400);
  vfx.attach(bus); vfx.init(scene, camera); vfx.setLevel({ backdrop: {}, crossings, decor } as never);
  let t = 5; const me = { id: 1, kind: 'player', pos: v3(95, 75, 691), vel: v3(), yaw: 0, anim: 'idle', height: 1.7, hp: 5, maxHp: 5, grounded: true } as unknown as CharacterView & { crossingReady?: number };
  const frame = (steps = 1) => { t += steps / 60; camera.position.set(me.pos.x + 5, me.pos.y + 2.4, me.pos.z); vfx.update(steps / 60, [me], t); };
  const trail = () => scene.getObjectByName('Crossing trail') as T.Mesh<T.InstancedBufferGeometry> | undefined;
  /** The marks drawn this frame: kind (0 wisp, 1 streak, 2 hoop, 3 star, 4 ghost), place, flare. */
  const marks = () => { const m = trail(); if (!m?.visible) return []; const at = m.geometry.getAttribute('at'), look = m.geometry.getAttribute('look');
    return Array.from({ length: m.geometry.instanceCount }, (_, i) => ({ kind: look.getX(i), x: at.getX(i), y: at.getY(i), z: at.getZ(i), flare: look.getZ(i) })); };
  const kinds = (k: number) => marks().filter(m => m.kind === k);
  return { bus, scene, me, frame, trail, marks, kinds, camera, vfx };
}

describe('a crossing that needs Phase', () => {
  it.each([['east', 6], ['west', -30]])('its water stands over the whole curtain and past every edge of it, seen from the %s bank', (_, dx) => {
    const { scene, frame, me } = rig(), k = gorge().curtain!; me.pos.x += dx; frame(); scene.updateMatrixWorld(true);
    const sheet = scene.getObjectByName('Crossing sheet') as T.Mesh, box = new T.Box3().setFromObject(sheet);
    expect(box.min.z).toBeLessThanOrEqual(k.min.z - SHEET_PAST + 1e-4); expect(box.max.z).toBeGreaterThanOrEqual(k.max.z + SHEET_PAST - 1e-4);
    expect(box.min.y).toBeLessThanOrEqual(k.min.y + 1e-4); expect(box.max.y).toBeGreaterThan(k.max.y + SHEET_OVER);
    expect(box.min.x).toBeCloseTo(dx > 0 ? k.max.x : k.min.x, 4); // (on the face toward him)
    const { H, W } = (sheet.material as T.ShaderMaterial).uniforms; expect(H.value).toBeCloseTo(24.4, 6); expect(W.value).toBeCloseTo(16.5, 6);
  });
  it('paints the half of the bridge across from him, where it really is, and the nearest real lantern there; from the other bank, the other half', () => {
    const lamp = (x: number, z: number, kind = 'stoneLantern') => ({ kind, pos: v3(x, 75, z) }), { scene, me, frame } = rig(undefined, [lamp(68, 696), lamp(60, 690), lamp(74, 691, 'torii'), lamp(103, 688)]);
    const far = () => (scene.getObjectByName('Crossing far bank') as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material.uniforms, at = () => far().lamp.value.toArray().map((n: number) => +n.toFixed(3));
    frame(); expect(far().ahead.value.x).toBeCloseTo(-1, 6); expect(far().reach.value).toBeCloseTo(3.3, 6); expect(far().deep.value).toBeCloseTo(11.8, 6); expect(far().half_.value).toBeCloseTo(2, 6); // (the west half: x 80 back to its rim, 71.5)
    expect(far().lit.value).toBe(1); expect(Math.abs(at()[1])).toBe(5); expect([at()[0], at()[2]]).toEqual([15.3, 1.25]);
    me.pos = v3(70, 75, 691); frame(); expect(far().ahead.value.x).toBeCloseTo(1, 6); expect(far().reach.value).toBeCloseTo(10.7, 6); expect([at()[0], at()[2]]).toEqual([19.7, 1.25]); expect(Math.abs(at()[1])).toBe(3);
  });
  it('shows no lantern where none stands', () => {
    const { scene, frame } = rig(undefined, [{ kind: 'stoneLantern', pos: v3(20, 75, 691) }, { kind: 'stoneLantern', pos: v3(96, 75, 691) }]); frame(); // (too far off; on his own side)
    expect((scene.getObjectByName('Crossing far bank') as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material.uniforms.lit.value).toBe(0);
  });
  it('its rocks and foam write their depth too: the water\'s straight edge is not drawn through them', () => {
    const { scene, frame } = rig(); frame(); const foot: T.Mesh[] = []; scene.getObjectByName('Crossing spray')!.traverse(o => { if (o instanceof T.Mesh && o.renderOrder === 4.43) foot.push(o); });
    expect(foot).toHaveLength(2); for (const m of foot) { expect((m.material as T.Material).depthWrite).toBe(true); expect((m.geometry as T.InstancedBufferGeometry).instanceCount).toBeGreaterThan(30); }
  });
  it('its solid sheet writes its depth, which the ink pass traces: the far bank is not outlined through it', () => {
    const { scene, frame } = rig(); frame(); expect(((scene.getObjectByName('Crossing sheet') as T.Mesh).material as T.Material).depthWrite).toBe(true);
  });
  it('the trail is as large as its record at the edge, and larger from the bank', () => {
    const { me, frame, trail, kinds } = rig(), hoop = () => { frame(); const i = Array.from({ length: trail()!.geometry.instanceCount }, (_, n) => n).find(n => trail()!.geometry.getAttribute('look').getX(n) === 2)!; return trail()!.geometry.getAttribute('at').getW(i); };
    me.pos = v3(94.5, 75, 691); const edge = hoop(); me.pos = v3(104, 75, 691); const bank = hoop(); expect(kinds(2)).toHaveLength(1); expect(edge).toBeCloseTo(0.85, 4); expect(bank).toBeGreaterThan(edge * 1.3);
  });
  it('a player short of the dividing plane sees the trail, in the air and on the ground; on it or past it, nothing', () => {
    const { me, frame, marks } = rig();
    for (const [x, y] of [[99, 75], [95, 75], [88, 78], [83.31, 79]]) { me.pos = v3(x, y, 691); frame(); expect(marks().length, `x ${x}`).toBeGreaterThan(20); }
    for (const [x, y] of [[83.3, 79], [82, 79], [75, 75], [60, 75]]) { me.pos = v3(x, y, 691); frame(); expect(marks(), `x ${x}`).toHaveLength(0); }
  });
  it('the trail keeps to its record: wisps on the rise, streaks and the hoop on the step', () => {
    const { frame, kinds } = rig(); const c = gorge();
    for (let i = 0; i < 90; i++) { frame();
      for (const m of kinds(0)) { const u = (95 - m.x) / 8.9, want = u < 4 / 8.9 ? 75 + 2.2 * (95 - m.x) / 4 : 77.2 + 1.6 * (91 - m.x) / 4.9; expect(m.x).toBeGreaterThan(86); expect(m.x).toBeLessThan(95.1); expect(Math.abs(m.y - 0.95 - want)).toBeLessThan(0.2); }
      for (const m of kinds(1)) { expect(m.x).toBeLessThanOrEqual(c.step.from.x + 1e-4); expect(m.x).toBeGreaterThanOrEqual(c.step.to.x - 1e-4); expect(m.y).toBeCloseTo(79.75, 4); }
      expect(kinds(2)[0].x).toBeCloseTo(86.1, 4); }
  });
  it.each([1, 2])('flares in full on the very frame the simulation says so, at %i step(s) a frame, and is gone %f s after', steps => {
    const { me, frame, kinds, marks } = rig(), lit = () => Math.max(...marks().map(m => m.flare));
    me.pos = v3(88, 78.5, 691); me.vel = v3(-12, 4, 0); for (let i = 0; i < 20; i++) { frame(steps); expect(lit()).toBe(0); } // (never from how he moves)
    me.crossingReady = 8; frame(steps); expect(lit()).toBe(0); // (another crossing's)
    me.crossingReady = 3; frame(steps); expect(lit()).toBe(1); expect(kinds(3)).toHaveLength(1);
    delete me.crossingReady; for (let i = 0; i < Math.ceil(FLARE_OUT * 60 / steps) + 1; i++) frame(steps); expect(lit()).toBe(0); expect(kinds(3)).toHaveLength(0);
  });
  it('the ghost jumps at stage 2 alone, from the first moment and again every 3 s, and goes with the hint', () => {
    const { bus, frame, kinds } = rig(); frame(); expect(kinds(4)).toHaveLength(0);
    bus.emit('hint', { id: 3, stage: 1 }); frame(); expect(kinds(4)).toHaveLength(0); bus.emit('hint', { id: 9, stage: 2 }); frame(); expect(kinds(4)).toHaveLength(0);
    bus.emit('hint', { id: 3, stage: 2 }); frame(2); expect(kinds(4).length).toBeGreaterThan(0);
    const seen: boolean[] = [], far: number[] = []; for (let i = 0; i < GHOST_EVERY * 120; i++) { frame(); const g = kinds(4); seen.push(g.length > 0); if (g.length) far.push(Math.min(...g.map(m => m.x))); }
    expect(Math.min(...far)).toBeLessThan(80); // (it lands on the far lip)
    expect(seen.filter((s, i) => i > 0 && s && !seen[i - 1]).length).toBe(2); // (two more jumps in the next 6 s)
    bus.emit('hint', { id: 3, stage: 2 }); frame(); while (!kinds(4).length) frame(); bus.emit('hint', { id: 3, stage: 0 }); frame(); expect(kinds(4)).toHaveLength(0);
  });
  it('the water crashes on him where it took him, and only when it was the spray', () => {
    const { bus, scene, me, frame } = rig(); frame(); const crash = () => scene.getObjectByName('Crossing crash')!; expect(crash().visible).toBe(false);
    me.pos = v3(88, 62, 691); frame(); bus.emit('playerReturned', { pos: v3(95, 75, 691), reason: 'water' }); frame(); expect(crash().visible).toBe(false); // (the river, short of it)
    me.pos = v3(83.8, 77, 690); frame(); bus.emit('playerReturned', { pos: v3(95, 75, 691), reason: 'water' }); me.pos = v3(95, 75, 691); frame(); expect(crash().visible).toBe(true);
    scene.updateMatrixWorld(true); const p = crash().getWorldPosition(new T.Vector3()); expect(p.z).toBeCloseTo(690, 3); expect(p.y).toBeCloseTo(77.9, 3); expect(p.x).toBeGreaterThan(83.4);
    const thrown = scene.getObjectByName('Crossing throw') as T.Mesh<T.BufferGeometry, T.ShaderMaterial>; expect(thrown.visible).toBe(true); // (and it is thrown back to where he is set down)
    expect(thrown.material.uniforms.from.value.toArray()).toEqual([83.8, 77.9, 690]); expect(thrown.material.uniforms.to.value.toArray()).toEqual([95, 75, 691]);
    for (let i = 0; i < CRASH * 60 + 1; i++) frame(); expect(crash().visible).toBe(false); expect(scene.getObjectByName('Crossing throw')!.visible).toBe(false);
  });
  it('only the spray changes his return: its water takes the place of the ink swipe and shakes the view; from the river, or in a level without a crossing, all is as it was', () => {
    const back = (from: [number, number, number], list?: Crossing[]) => { const { bus, me, frame, vfx } = rig(list); me.pos = v3(...from); frame(); bus.emit('playerReturned', { pos: v3(95, 75, 691), reason: 'water' }); frame();
      const o = vfx.shakeOffset(); return { swipes: (vfx as unknown as { strokes: { type: string; life: number }[] }).strokes.filter(s => s.life > 0 && s.type === 'spawn').length, shaken: Math.hypot(o.x, o.y) > 1e-4 }; };
    expect(back([83.8, 77, 690])).toEqual({ swipes: 0, shaken: true });
    expect(back([88, 62, 691])).toEqual({ swipes: 1, shaken: false }); expect(back([83.8, 77, 690], [])).toEqual({ swipes: 1, shaken: false });
  });
  it('a level without one draws and builds nothing; a new level takes the old one away', () => {
    const none = rig([]); none.frame(); expect(none.trail()).toBeUndefined();
    const { vfx, scene, frame, trail } = rig(); frame(); expect(trail()).toBeDefined(); vfx.setLevel({ backdrop: {} } as never); frame(); expect(trail()).toBeUndefined(); expect(scene.getObjectByName('Crossing spray')).toBeUndefined();
  });
});
