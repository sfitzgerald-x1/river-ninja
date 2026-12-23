import { expect, it } from 'vitest';
import type { GameEvents, HudView } from '../core/contract';
import { EventBus } from '../core/events';
import { PALETTE as P } from '../core/palette';
import { InkHud } from './index';
import { LockMark, TURN } from './lockMark';

/** What the mark paints, by colour: every corner's distance from the middle, the angles its strokes cover (of 360) and the strongest alpha; and its heart. */
function look(m: LockMark) {
  let a = [1, 0, 0, 1, 0, 0]; const st: { a: number[]; alpha: number; fill: string }[] = [], mul = (b: number[]) => { const q = a; a = [q[0] * b[0] + q[2] * b[1], q[1] * b[0] + q[3] * b[1], q[0] * b[2] + q[2] * b[3], q[1] * b[2] + q[3] * b[3], q[0] * b[4] + q[2] * b[5] + q[4], q[1] * b[4] + q[3] * b[5] + q[5]]; };
  const white = { far: 0, near: Infinity, cover: new Set<number>(), alpha: 0 }; let heart = 0, path: [number, number][] = [], x = 0;
  const c = { globalAlpha: 1, fillStyle: '', save() { st.push({ a, alpha: c.globalAlpha, fill: c.fillStyle }); }, restore() { const q = st.pop()!; a = q.a; c.globalAlpha = q.alpha; c.fillStyle = q.fill; }, translate(u: number, v: number) { if (!st[1]) x = u; mul([1, 0, 0, 1, u, v]); }, rotate(t: number) { mul([Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t), 0, 0]); }, scale(u: number, v: number) { mul([u, 0, 0, v, 0, 0]); },
    beginPath() { path = []; }, closePath() {}, moveTo(u: number, v: number) { path.push([a[0] * u + a[2] * v + a[4] - x, a[1] * u + a[3] * v + a[5]]); }, lineTo(u: number, v: number) { c.moveTo(u, v); }, fill() { if (c.fillStyle !== P.eyeWhite || c.globalAlpha < 0.05) return; white.alpha = Math.max(white.alpha, c.globalAlpha); for (const [u, v] of path) { const r = Math.hypot(u, v); white.far = Math.max(white.far, r); white.near = Math.min(white.near, r); white.cover.add(Math.floor((Math.atan2(v, u) + Math.PI) * 180 / Math.PI)); } }, fillRect(u: number, v: number, w: number, h: number) { if (c.fillStyle === P.eyeWhite && u < 0 && v < 0 && u + w > 0 && v + h > 0) heart = c.globalAlpha; } }; // (its heart: what covers the very middle)
  m.draw(c as unknown as CanvasRenderingContext2D, 0, 0, 0, 23); return { r: white.far, thick: white.far - white.near, cover: white.cover.size, alpha: white.alpha, heart, x };
}
const at = (out: boolean) => { const m = new LockMark(); m.update(1 / 60, out); return m; };

it('out of reach the mark comes undone: short strokes with wide gaps, thinner, paler, further out, its diamond hollow', () => {
  const near = look(at(false)), far = look(at(true));
  expect(near.cover).toBeGreaterThan(180); expect(far.cover).toBeLessThan(0.55 * near.cover); expect(far.cover).toBeGreaterThan(60); // (degrees of the round; still three strokes)
  expect(far.thick).toBeLessThan(0.75 * near.thick); expect(far.alpha).toBeLessThan(0.8 * near.alpha); expect(far.r).toBeGreaterThan(near.r + 3); expect(near.heart).toBe(1); expect(far.heart).toBe(0);
});
it('takes 0.12 s from one to the other and back, whatever the frame rate; a new lock starts in its own state at once', () => {
  for (const dt of [1 / 144, 1 / 60, 1 / 30]) { const m = at(false); let t = 0; while (look(m).heart > 0) { m.update(dt, true); t += dt; expect(t).toBeLessThan(0.3); } expect(t).toBeGreaterThanOrEqual(TURN - 1e-9); expect(t).toBeLessThan(TURN + 1.01 * dt); for (let q = 0; q < TURN + dt; q += dt) m.update(dt, false); expect(look(m)).toEqual(look(at(false))); }
  const m = at(false); m.reset(); m.update(1 / 60, true); expect(look(m).heart).toBe(0);
});
it('in the HUD: by its view alone; from the first frame of a charge beyond the fire, and closed again as he lets it go', () => {
  const hud = new InkHud('test.lock'), bus = new EventBus<GameEvents>(); hud.attach(bus); const mark = (hud as unknown as { lockMark: LockMark }).lockMark;
  const step = (o: Partial<HudView>, n = 1) => { for (let i = 0; i < n; i++) hud.update(1 / 60, { hp: 3, maxHp: 5, shuriken: 3, shurikenMax: 5, charge: 0, boss: null, hidden: false, prompt: null, paused: false, dead: false, lockOn: { x: 0, y: 1, z: 30 }, ...o } as HudView); return look(mark).heart; };
  bus.emit('lockOn', { targetId: 4 }); expect(step({})).toBe(1); expect(step({ lockOutOfReach: true })).toBeLessThan(1); expect(step({ lockOutOfReach: true }, 10)).toBe(0); expect(step({}, 10)).toBe(1);
  step({ lockOn: null }); bus.emit('lockOn', { targetId: 5 }); expect(step({ lockOutOfReach: true })).toBe(0); // (locked beyond reach: undone from its first frame)
});
it('a fire he lets go at somebody out of its reach flicks it for a moment; within reach, and for any other refusal, it does not', () => {
  const run = (out: boolean, e: GameEvents['abilityDenied']) => { const hud = new InkHud('test.lock2'), bus = new EventBus<GameEvents>(); hud.attach(bus); const mark = (hud as unknown as { lockMark: LockMark }).lockMark, step = () => hud.update(1 / 60, { hp: 3, maxHp: 5, shuriken: 3, shurikenMax: 5, charge: 0, boss: null, hidden: false, prompt: null, paused: false, dead: false, lockOn: { x: 0, y: 1, z: 30 }, lockOutOfReach: out } as HudView);
    bus.emit('lockOn', { targetId: 4 }); step(); bus.emit('abilityDenied', e); let most = 0; for (let i = 0; i < 13; i++) { step(); most = Math.max(most, Math.abs(look(mark).x)); } for (let i = 0; i < 6; i++) step(); expect(look(mark).x).toBe(0); return most; };
  expect(run(true, { ability: 'fire', reason: 'state' })).toBeGreaterThan(2); expect(run(false, { ability: 'fire', reason: 'state' })).toBe(0); expect(run(true, { ability: 'fire', reason: 'cooldown' })).toBe(0); expect(run(true, { ability: 'phase', reason: 'state' })).toBe(0);
});
