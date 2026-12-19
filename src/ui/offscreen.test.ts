import { expect, it } from 'vitest';
import type { CharacterView, GameEvents, HudView, ScreenProjector } from '../core/contract';
import { EventBus } from '../core/events';
import { v3, type Vec3 } from '../core/math';
import { FADE_OUT, MAX_MARKS, OffscreenTells, markEllipse } from './offscreen';

// A chase camera 6 m behind the player at the origin, looking along -Z; behind it, three's projection mirrors.
const W = 960, H = 540;
const camera = (w = W, h = H): ScreenProjector => (p: Vec3) => {
  const depth = 6 - p.z, f = h * 0.9;
  const x = w / 2 + (p.x / depth) * f, y = h / 2 - ((p.y - 2) / depth) * f;
  const ndcX = (x / w) * 2 - 1, ndcY = 1 - (y / h) * 2;
  return { x, y, visible: depth > 0.1 && Math.abs(ndcX) <= 1.2 && Math.abs(ndcY) <= 1.2 };
};
function setup(touch = false) {
  const bus = new EventBus<GameEvents>(), tells = new OffscreenTells();
  tells.attach(bus);
  const view = { player: { id: 1, pos: v3() } as CharacterView, hp: 5, maxHp: 5, shuriken: 0, shurikenMax: 0, charge: 0, boss: null,
    hidden: false, prompt: null, paused: false, dead: false, lockOn: null, mouseLocked: touch ? undefined : true } as HudView;
  const tell = (enemyId: number, pos: Vec3, kind: GameEvents['enemyTelegraph']['kind'] = 'slash', duration = 0.5) =>
    bus.emit('enemyTelegraph', { enemyId, pos, kind, duration });
  return { bus, tells, view, tell };
}

it('marks nothing while the source is on screen', () => {
  const { tells, view, tell } = setup();
  tell(5, v3(1, 0, -6)); tells.update(0.1, view); tells.layout(W, H, camera(), view);
  expect(tells.shown).toBe(0);
});

it('points down the screen at an attacker behind the camera, and toward one past the edge', () => {
  const { tells, view, tell } = setup();
  tell(5, v3(0.5, 0, 9)); tells.update(0.1, view); tells.layout(W, H, camera(), view);
  expect(tells.shown).toBe(1);
  const m = tells.marks[0];
  expect(m.y).toBeGreaterThan(H / 2); expect(Math.sin(m.angle)).toBeGreaterThan(0.9); // straight behind: bottom
  const left = setup();
  left.tell(6, v3(-14, 0, 0)); left.tells.update(0.1, left.view); left.tells.layout(W, H, camera(), left.view);
  expect(left.tells.shown).toBe(1); expect(left.tells.marks[0].x).toBeLessThan(W / 2); expect(Math.cos(left.tells.marks[0].angle)).toBeLessThan(-0.9);
});

it('merges marks from the same direction and caps how many show', () => {
  const { tells, view, tell } = setup();
  tell(5, v3(0, 0, 9)); tell(6, v3(0.6, 0, 10)); tells.update(0.1, view); tells.layout(W, H, camera(), view);
  expect(tells.shown).toBe(1); expect(tells.marks[0].count).toBe(2);
  const many = setup();
  for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; many.tell(10 + i, v3(Math.sin(a) * 12, 0, 9 + Math.cos(a) * 4)); }
  many.tells.update(0.1, many.view); many.tells.layout(W, H, camera(), many.view);
  expect(many.tells.shown).toBeLessThanOrEqual(MAX_MARKS); expect(many.tells.shown).toBeGreaterThan(1);
});

it('lasts the tell, fades after it, and ends with the attacker or a death', () => {
  const { bus, tells, view, tell } = setup();
  tell(5, v3(0, 0, 9), 'sweep', 0.6);
  tells.update(0.5, view); tells.layout(W, H, camera(), view); expect(tells.marks[0].alpha).toBe(1);
  tells.update(0.25, view); tells.layout(W, H, camera(), view); expect(tells.marks[0].alpha).toBeLessThan(1); expect(tells.marks[0].alpha).toBeGreaterThan(0);
  tells.update(FADE_OUT, view); tells.layout(W, H, camera(), view); expect(tells.shown).toBe(0);
  tell(7, v3(0, 0, 9)); bus.emit('hit', { attackerId: 1, targetId: 7, killed: true } as never);
  tells.update(0.05, view); tells.layout(W, H, camera(), view); expect(tells.shown).toBe(0);
});

it('follows a teleport mid-tell: appearing in view, the mark goes', () => {
  const { bus, tells, view, tell } = setup();
  tell(5, v3(0, 0, 9)); tells.update(0.05, view); tells.layout(W, H, camera(), view); expect(tells.shown).toBe(1);
  bus.emit('teleport', { actorId: 5, phase: 'appear', from: v3(0, 0, 9), to: v3(0, 0, -5), duration: 0.25 });
  tells.layout(W, H, camera(), view); expect(tells.shown).toBe(0);
});

it('keeps its marks clear of the HUD corners, the boss bar and the touch buttons (960x540, 390x844)', () => {
  for (const [w, h, touch] of [[960, 540, false], [960, 540, true], [390, 844, true]] as const) {
    const e = markEllipse(w, h, touch);
    for (let a = 0; a < Math.PI * 2; a += 0.05) {
      const x = e.cx + Math.cos(a) * e.rx, y = e.cy + Math.sin(a) * e.ry;
      expect(x).toBeGreaterThan(30); expect(x).toBeLessThan(w - 30);
      expect(y).toBeGreaterThan(90); // below the health and dials
      expect(y).toBeLessThan(h - 80); // above the boss bar
      if (!touch) continue;
      // The touch cluster: the bottom-right block (landscape) or the bottom band (portrait).
      if (w > h) expect(x > w - Math.min(w, h) * 0.38 && y > h * 0.45).toBe(false);
      else { expect(y).toBeLessThan(h * 0.67); if (Math.sin(a) > 0.95) expect(y).toBeGreaterThan(h * 0.6); } // above the cluster, low
    }
  }
});
