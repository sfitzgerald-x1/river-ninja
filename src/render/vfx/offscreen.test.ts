import * as T from 'three';
import { expect, it } from 'vitest';
import type { CharacterView, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3, type Vec3 } from '../../core/math';
import { END_FADE, EXPIRE_FADE, MAX_MARKS, OffscreenTells, markEllipse, markReach, markSize } from './offscreen';

const W = 960, H = 540;
/** A chase camera 6 m behind the player at the origin (facing -Z), pitched by `pitch` degrees (+ = looking up). */
function chase(pitch = -14, w = W, h = H) {
  const cam = new T.PerspectiveCamera(55, w / h, 0.1, 500);
  const p = (pitch * Math.PI) / 180;
  cam.position.set(0, 1.6 - Math.sin(p) * 6, 6 * Math.cos(p));
  cam.lookAt(0, 1.6, 0);
  cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  return cam;
}
const player = { id: 1, kind: 'player', pos: v3(), hp: 5, height: 1.75 } as CharacterView;
const enemy = (id: number, pos: Vec3, telegraph?: CharacterView['telegraph'], committed?: boolean) =>
  ({ id, kind: 'ninja', pos, hp: 3, telegraph, telegraphCommitted: committed } as CharacterView);
function setup() {
  const bus = new EventBus<GameEvents>(), tells = new OffscreenTells();
  tells.attach(bus); tells.readButtons = () => 0;
  const tell = (id: number, pos: Vec3, kind: GameEvents['enemyTelegraph']['kind'] = 'shoot', duration = 0.9) =>
    bus.emit('enemyTelegraph', { enemyId: id, pos, kind, duration });
  return { bus, tells, tell };
}
const angleOf = (t: OffscreenTells) => t.marks[0].angle;

it('marks nothing while the source is on screen', () => {
  const { tells, tell } = setup();
  const a = enemy(5, v3(1, 0, -8), 'shoot');
  tell(5, a.pos); tells.update(0.1, [player, a]); tells.layout(W, H, chase(), player);
  expect(tells.shown).toBe(0);
});

it('points behind the player down the screen, whatever the camera pitch (Sol: −14° to +26° flipped it)', () => {
  for (const pitch of [-35, -14, 0, 12, 26, 40]) {
    const { tells, tell } = setup();
    const a = enemy(5, v3(-1.5, 0, 22), 'shoot'); // behind and a little to the left
    tell(5, a.pos); tells.update(0.1, [player, a]); tells.layout(W, H, chase(pitch), player);
    expect(tells.shown).toBe(1);
    expect(Math.sin(angleOf(tells))).toBeGreaterThan(0.9); // down
    expect(Math.cos(angleOf(tells))).toBeLessThan(0); // and to the left
  }
  const side = setup();
  const b = enemy(6, v3(-20, 0, 0), 'slash');
  side.tell(6, b.pos); side.tells.update(0.1, [player, b]); side.tells.layout(W, H, chase(26), player);
  expect(Math.cos(angleOf(side.tells))).toBeLessThan(-0.9); // left stays left
});

it('clears an attack a hit cancels, but keeps a committed one to its blow', () => {
  const { tells, tell } = setup();
  const a = enemy(5, v3(0, 0, 22), 'shoot');
  tell(5, a.pos); tells.update(0.1, [player, a]); tells.layout(W, H, chase(), player);
  expect(tells.marks[0].alpha).toBe(1);
  a.telegraph = undefined; // a shuriken cancelled the draw (nonlethal)
  tells.update(0.05, [player, a]); tells.layout(W, H, chase(), player);
  expect(tells.marks[0].alpha).toBeLessThan(0.75); // fading from this very step
  tells.update(END_FADE, [player, a]); tells.layout(W, H, chase(), player);
  expect(tells.shown).toBe(0);
  const c = setup();
  const b = enemy(6, v3(0, 0, 22), 'slash', true);
  c.tell(6, b.pos, 'slash', 0.8);
  for (let i = 0; i < 7; i++) c.tells.update(0.1, [player, b]); // a hit lands but it is committed: telegraph stays
  c.tells.layout(W, H, chase(), player); expect(c.tells.marks[0].alpha).toBe(1);
});

it('follows the attacker live, ends with its death, and falls back to the event duration without view tells', () => {
  const { bus, tells, tell } = setup();
  const a = enemy(5, v3(0, 0, 22), 'slash');
  tell(5, a.pos, 'slash'); tells.update(0.05, [player, a]); tells.layout(W, H, chase(), player); expect(tells.shown).toBe(1);
  a.pos = v3(0, 0, -6); tells.update(0.05, [player, a]); tells.layout(W, H, chase(), player); expect(tells.shown).toBe(0); // teleported into view
  a.pos = v3(0, 0, 22); bus.emit('hit', { attackerId: 1, targetId: 5, killed: true } as never);
  tells.update(0.05, [player, a]); tells.layout(W, H, chase(), player); expect(tells.shown).toBe(0);
  const old = setup();
  const b = enemy(7, v3(0, 0, 22)); // a class whose view never shows `telegraph`
  old.tell(7, b.pos, 'slam', 0.6);
  old.tells.update(0.5, [player, b]); old.tells.layout(W, H, chase(), player); expect(old.tells.marks[0].alpha).toBe(1);
  old.tells.update(0.1 + EXPIRE_FADE, [player, b]); old.tells.layout(W, H, chase(), player); expect(old.tells.shown).toBe(0);
});

it('merges marks from the same direction and caps how many show', () => {
  const { tells, tell } = setup();
  const a = enemy(5, v3(0, 0, 22), 'shoot'), b = enemy(6, v3(1, 0, 24), 'slash');
  tell(5, a.pos); tell(6, b.pos); tells.update(0.1, [player, a, b]); tells.layout(W, H, chase(), player);
  expect(tells.shown).toBe(1); expect(tells.marks[0].count).toBe(2);
  const many = setup(); const views: CharacterView[] = [player];
  for (let i = 0; i < 7; i++) { const t = (i / 7) * 2 * Math.PI; const e = enemy(10 + i, v3(Math.sin(t) * 20, 0, 8 + Math.cos(t) * 14), 'slash'); views.push(e); many.tell(e.id, e.pos); }
  many.tells.update(0.1, views); many.tells.layout(W, H, chase(), player);
  expect(many.tells.shown).toBeGreaterThan(1); expect(many.tells.shown).toBeLessThanOrEqual(MAX_MARKS);
});

it('keeps each mark’s painted extent clear of the touch buttons and the player at 960x540 and 390x844', () => {
  for (const [w, h] of [[960, 540], [390, 844]] as const) {
    const reach = markReach(markSize(w, h));
    // The touch cluster as the game lays it out: 960x540 has the ability column from x 724, 390x844 the lower third.
    const buttons = w > h ? [[724, 150, 960, 540], [660, 300, 960, 540]] : [[150, 560, 390, 844], [0, 700, 150, 844]];
    for (let a = 0; a < 2 * Math.PI; a += 0.13) {
      const { tells, tell } = setup();
      tells.readButtons = (out) => { buttons.forEach(([x0, y0, x1, y1], i) => out.set([x0 - 4, y0 - 4, x1 + 4, y1 + 4], i * 4)); return buttons.length; };
      const e = enemy(5, v3(Math.sin(a) * 25, 0, 6 + Math.cos(a) * 25), 'slash');
      tell(5, e.pos); tells.update(0.1, [player, e]);
      const cam = chase(-14, w, h);
      tells.draw({ save() {}, restore() {}, translate() {}, rotate() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {} } as never, w, h, 0, cam, player, 1);
      if (!tells.shown) continue; // on screen
      const m = tells.marks[0];
      expect(m.x - reach).toBeGreaterThanOrEqual(0); expect(m.x + reach).toBeLessThanOrEqual(w);
      expect(m.y - reach).toBeGreaterThan(markEllipse(w, h).cy - markEllipse(w, h).ry - reach - 1);
      for (const [x0, y0, x1, y1] of buttons) {
        const qx = Math.max(x0 - 4, Math.min(m.x, x1 + 4)), qy = Math.max(y0 - 4, Math.min(m.y, y1 + 4));
        expect(Math.hypot(m.x - qx, m.y - qy)).toBeGreaterThanOrEqual(reach - 0.5);
      }
      // The player's silhouette: feet and head projected, the mark's extent outside it.
      const f = new T.Vector3(0, 0, 0).project(cam), hd = new T.Vector3(0, 1.75, 0).project(cam);
      const fy = (1 - f.y) / 2 * h, hy = (1 - hd.y) / 2 * h, fx = (f.x + 1) / 2 * w, half = Math.max(18, Math.abs(fy - hy) * 0.32);
      const qx = Math.max(fx - half, Math.min(m.x, fx + half)), qy = Math.max(hy - 6, Math.min(m.y, fy + 6));
      expect(Math.hypot(m.x - qx, m.y - qy)).toBeGreaterThanOrEqual(reach - 0.5);
    }
  }
});
