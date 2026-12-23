import * as T from 'three';
import { expect, it } from 'vitest';
import type { CharacterView, Decor, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3, type Vec3 } from '../../core/math';
import { CalledMark, FADE_OUT, LIFE } from './calledMark';
import { OffscreenTells, markReach, markSize } from './offscreen';

const paper = new Proxy({} as Record<string, unknown>, { get: (t, k) => t[k as string] ?? (() => {}), set: (t, k, x) => { t[k as string] = x; return true; } }) as unknown as CanvasRenderingContext2D;
const player = { id: 1, kind: 'player', pos: v3(), hp: 5, height: 1.75 } as CharacterView;
const red = (id: number, pos: Vec3, more: Partial<CharacterView> = {}) => ({ id, kind: 'ninja', pos, hp: 3, height: 1.75, ...more }) as CharacterView;
/** The chase camera behind him, looking toward −z; the reds 11 and 12 are the group 7. */
function rig(o: { w?: number; h?: number; decor?: Decor[]; clear?: (a: Vec3, b: Vec3) => boolean } = {}) {
  const { w = 1280, h = 720 } = o, bus = new EventBus<GameEvents>(), mark = new CalledMark(), tells = new OffscreenTells(), cam = new T.PerspectiveCamera(55, w / h, 0.1, 500);
  cam.position.set(0, 3, 6); cam.lookAt(0, 1.6, 0); cam.updateMatrixWorld(true); mark.groupOf = id => (id === 11 || id === 12 ? 7 : 3); mark.setTrees(o.decor); tells.readButtons = () => 0; tells.attach(bus); mark.attach(bus);
  const call = (from: Vec3, groupId = 7) => bus.emit('gateAlarm', { groupId, gate: v3(), from });
  const frame = (dt: number, reds: CharacterView[] = []) => { const views = [player, ...reds]; tells.update(dt, views); mark.update(dt, views, cam, o.clear ?? (() => true)); tells.draw(paper, w, h, 0, cam, player, dt); mark.draw(paper, w, h, cam, player, tells); return mark.drawn; };
  return { bus, mark, tells, call, frame, w, h };
}
const tree = (x: number, z: number): Decor => ({ id: 1, kind: 'pine', pos: v3(x, 0, z), yaw: 0, scale: 1, seed: 1 });

it('points to where they were called from, for two seconds, then fades and is gone', () => {
  for (const [from, side] of [[v3(-30, 0, 0), 'left'], [v3(30, 0, 0), 'right'], [v3(0, 0, 30), 'down']] as const) {
    const r = rig(); r.call(from); let d = r.frame(0.2); expect(d.alpha).toBe(1); const at = { ...d };
    if (side === 'left') { expect(d.x).toBeLessThan(0.2 * r.w); expect(Math.cos(d.angle)).toBeLessThan(-0.9); }
    if (side === 'right') { expect(d.x).toBeGreaterThan(0.8 * r.w); expect(Math.cos(d.angle)).toBeGreaterThan(0.9); }
    if (side === 'down') { expect(d.y).toBeGreaterThan(0.6 * r.h); expect(Math.sin(d.angle)).toBeGreaterThan(0.9); }
    for (let t = 0.2; t < LIFE - FADE_OUT - 0.11; t += 0.1) { d = r.frame(0.1); expect(d, 'it stands still').toEqual(at); }
    for (let i = 0; i < 6; i++) d = r.frame(0.1); expect(d.alpha).toBe(0); expect(r.mark.live).toBe(false);
  }
});
it('the newest alarm wins, and there is never more than one', () => {
  const r = rig(); r.call(v3(-30, 0, 0)); r.frame(1.4); r.call(v3(30, 0, 0)); const d = r.frame(0.2); expect(d.x).toBeGreaterThan(0.8 * r.w); expect(d.alpha).toBe(1); expect(r.frame(1.2).alpha).toBe(1);
});
it('he sees one of them: no mark. Hidden by something solid, by a crown, by the edge of the picture, or another group: the mark', () => {
  const from = v3(0, 0, -30), near = red(11, v3(1, 0, -28)), far = red(12, v3(60, 0, -28));
  const alpha = (o: Parameters<typeof rig>[0], reds: CharacterView[]) => { const r = rig(o); r.call(from); r.frame(0.02, reds); let a = 0; for (let i = 0; i < 5; i++) a = r.frame(0.1, reds).alpha; return a; };
  expect(alpha({}, [near]), 'in clear sight').toBe(0); expect(alpha({}, [near, far]), 'one of two is enough').toBe(0);
  expect(alpha({ clear: () => false }, [near]), 'a trunk or a wall between').toBe(1); expect(alpha({}, [far]), 'out of the picture').toBe(1); expect(alpha({}, [red(20, v3(1, 0, -28))]), 'somebody else').toBe(1);
  expect(alpha({}, [{ ...near, hp: 0 }]), 'dead').toBe(1); expect(alpha({}, [{ ...near, presence: 0 }]), 'not there yet').toBe(1);
});
it('a crown hides them although it is no solid; beside it, or under it, he sees them', () => {
  const seen = (pos: Vec3, decor: Decor[]) => { const r = rig({ decor }); r.call(v3(0, 0, -30)); for (let i = 0; i < 6; i++) r.frame(0.1, [red(11, pos)]); return r.mark.drawn.alpha === 0; };
  const high = v3(0, 7, -30), low = v3(0, 0, -30), here = [tree(0, -15)]; expect(seen(high, [])).toBe(true); expect(seen(high, here)).toBe(false); expect(seen(low, here), 'under the crown').toBe(true); expect(seen(high, [tree(12, -15)]), 'beside it').toBe(true);
});
it('the place is in the picture, but they are hidden: the drop hangs over it and points down', () => {
  const r = rig({ clear: () => false }); r.call(v3(4, 0, -30)); const d = r.frame(0.3, [red(11, v3(4, 0, -30))]); expect(d.alpha).toBe(1); expect(d.angle).toBeCloseTo(Math.PI / 2, 9); expect(d.x).toBeGreaterThan(0.5 * r.w); expect(d.x).toBeLessThan(0.7 * r.w);
});
it('it is smaller than an attack mark and never lies on one, on a button or on him', () => {
  for (const [w, h] of [[1280, 720], [390, 844], [844, 390]]) for (let k = 0; k < 24; k++) {
    const a = k * Math.PI / 12, at = v3(25 * Math.sin(a), 0, 25 * Math.cos(a)), r = rig({ w, h }), him = red(30, at, { telegraph: 'shoot' }), box = [w * 0.78, h * 0.6, w * 0.95, h * 0.78];
    r.tells.readButtons = out => { out.set(box); return 1; }; r.bus.emit('enemyTelegraph', { enemyId: 30, pos: at, kind: 'shoot', duration: 1 }); r.call(at); const d = r.frame(0.2, [him]), reach = markReach(d.size, 1);
    expect(d.alpha).toBe(1); expect(d.size).toBeLessThan(markSize(w, h)); for (let i = 0; i < r.tells.shown; i++) { const m = r.tells.marks[i]; expect(Math.hypot(m.x - d.x, m.y - d.y), `${w}x${h}, ${k}`).toBeGreaterThanOrEqual(reach + m.reach - 1e-6); }
    const qx = Math.max(box[0], Math.min(d.x, box[2])), qy = Math.max(box[1], Math.min(d.y, box[3])); expect(Math.hypot(d.x - qx, d.y - qy)).toBeGreaterThanOrEqual(reach - 1e-6); expect(d.x).toBeGreaterThan(reach); expect(d.x).toBeLessThan(w - reach); expect(d.y).toBeGreaterThan(reach); expect(d.y).toBeLessThan(h - reach);
  }
});
it('off: without an alarm it stays asleep and never touches the canvas, whatever the attack marks do', () => {
  const r = rig({ decor: [tree(0, -15)] }), him = red(30, v3(-25, 0, 0), { telegraph: 'shoot' }), touched: PropertyKey[] = [];
  const bare = new Proxy({}, { get: (_, k) => { touched.push(k); return () => {}; }, set: (_, k) => { touched.push(k); return true; } }) as CanvasRenderingContext2D;
  r.bus.emit('enemyTelegraph', { enemyId: 30, pos: him.pos, kind: 'shoot', duration: 1 }); r.frame(0.2, [him]); expect(r.tells.shown).toBe(1); const marks = structuredClone(r.tells.marks);
  r.mark.draw(bare, r.w, r.h, new T.PerspectiveCamera(), player, r.tells); expect(touched).toEqual([]); expect(r.mark.live).toBe(false); expect(r.tells.marks).toEqual(marks);
});
it('gone with his death, a return, a new run', () => {
  for (const e of ['playerDied', 'playerRespawn', 'playerReturned', 'runStart', 'runEnd'] as const) { const r = rig(); r.call(v3(-30, 0, 0)); expect(r.frame(0.3).alpha).toBe(1); r.bus.emit(e, {} as never); expect(r.frame(0.02).alpha, e).toBe(0); }
});
