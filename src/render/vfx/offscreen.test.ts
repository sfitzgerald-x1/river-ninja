import * as T from 'three';
import { expect, it } from 'vitest';
import type { CharacterView, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3, type Vec3 } from '../../core/math';
import { END_FADE, EXPIRE_FADE, MAX_MARKS, MERGE_ANGLE, OffscreenTells, markReach, markSize } from './offscreen';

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
  const lost = setup(); // an attacker with no view at all: the event's own duration
  lost.tell(7, v3(0, 0, 22), 'slam', 0.6);
  lost.tells.update(0.5, [player]); lost.tells.layout(W, H, chase(), player); expect(lost.tells.marks[0].alpha).toBe(1);
  lost.tells.update(0.1 + EXPIRE_FADE, [player]); lost.tells.layout(W, H, chase(), player); expect(lost.tells.shown).toBe(0);
});

it('never raises a mark for a wind-up a hit cancelled between updates (Sol: it rose after the hit)', () => {
  const { tells, tell } = setup();
  const a = enemy(5, v3(0, 0, 22), 'shoot');
  tell(5, a.pos); // the draw starts…
  a.telegraph = undefined; // …and a nonlethal shuriken cancels it before VFX next updates
  for (let i = 0; i < 20; i++) { tells.update(1 / 60, [player, a]); tells.layout(W, H, chase(), player); expect(tells.shown).toBe(0); }
  // A mark is never drawn between the event and its first update either.
  const b = setup(); const e = enemy(6, v3(0, 0, 22), 'shoot');
  b.tell(6, e.pos); b.tells.layout(W, H, chase(), player); expect(b.tells.shown).toBe(0);
});

it('trusts the legacy Shogun’s live tell too: a poise break that cancels his sweep before the first update raises nothing (Sol)', () => {
  const { tells, tell } = setup();
  const shogun = { id: 9, kind: 'shogun', pos: v3(0, 0, 22), hp: 300, telegraph: 'sweep' } as CharacterView; // no `boss` tag
  tell(9, shogun.pos, 'sweep', 0.9);
  shogun.telegraph = undefined; // a nonlethal poise break cancels the sweep before VFX updates
  for (let i = 0; i < 30; i++) { tells.update(1 / 60, [player, shogun]); tells.layout(W, H, chase(), player); expect(tells.shown).toBe(0); }
  // And a sweep he does show is live until he drops it.
  const b = setup(); const s2 = { ...shogun, telegraph: 'sweep' } as CharacterView;
  b.tell(9, s2.pos, 'sweep', 0.9); b.tells.update(0.3, [player, s2]); b.tells.layout(W, H, chase(), player); expect(b.tells.marks[0].alpha).toBe(1);
  s2.telegraph = undefined; b.tells.update(0.05, [player, s2]); b.tells.update(END_FADE, [player, s2]); b.tells.layout(W, H, chase(), player); expect(b.tells.shown).toBe(0);
});

it('merges marks from the same direction and caps how many show', () => {
  const { tells, tell } = setup();
  const a = enemy(5, v3(0, 0, 22), 'shoot'), b = enemy(6, v3(1, 0, 24), 'slash');
  tell(5, a.pos); tell(6, b.pos); tells.update(0.1, [player, a, b]); tells.layout(W, H, chase(), player);
  expect(tells.shown).toBe(1); expect(tells.marks[0].count).toBe(2);
  const many = setup(); const views: CharacterView[] = [player];
  for (let i = 0; i < 7; i++) { const t = (i / 7) * 2 * Math.PI; const e = enemy(10 + i, v3(Math.sin(t) * 20, 0, 8 + Math.cos(t) * 14), 'slash'); views.push(e); many.tell(e.id, e.pos); }
  many.tells.update(0.1, views); many.tells.layout(W, H, chase(), player);
  expect(many.tells.shown).toBeGreaterThan(1); expect(many.tells.marks.slice(0, many.tells.shown).filter(k => !k.quiet).length).toBeLessThanOrEqual(MAX_MARKS);
});

/** A canvas that records what the painter paints: every stroked segment as discs of half its line width (round caps
 *  and joins), sampled along it, and every filled arc as a disc, in screen space. */
function recorder() {
  const discs: [number, number, number][] = [];
  let m = [1, 0, 0, 1, 0, 0]; const stack: number[][] = []; let path: [number, number][][] = [];
  const at = (x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const ctx = {
    lineWidth: 1, globalAlpha: 1, strokeStyle: '', fillStyle: '', lineCap: '', lineJoin: '',
    save() { stack.push(m.slice()); }, restore() { m = stack.pop()!; },
    translate(x: number, y: number) { m = [m[0], m[1], m[2], m[3], m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; },
    rotate(a: number) { const c = Math.cos(a), s = Math.sin(a); m = [m[0] * c + m[2] * s, m[1] * c + m[3] * s, -m[0] * s + m[2] * c, -m[1] * s + m[3] * c, m[4], m[5]]; },
    beginPath() { path = []; }, moveTo(x: number, y: number) { path.push([at(x, y)]); }, lineTo(x: number, y: number) { path[path.length - 1].push(at(x, y)); },
    stroke() {
      for (const pts of path) for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)) + 1;
        for (let k = 0; k <= n; k++) discs.push([x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n, ctx.lineWidth / 2]);
      }
    },
    arc(x: number, y: number, r: number) { path.push([at(x, y)]); path[path.length - 1].push([r, -1]); },
    fill() { for (const pts of path) if (pts[1]?.[1] === -1) discs.push([pts[0][0], pts[0][1], pts[1][0]]); },
  };
  return { ctx, discs };
}

it('keeps every painted pixel of an urgent, doubled mark clear of the screen edge, the touch buttons and the player', () => {
  for (const [w, h] of [[960, 540], [390, 844]] as const) {
    // The touch cluster as the game lays it out: 960x540 has the ability column from x 724, 390x844 the lower third.
    const buttons = w > h ? [[724, 150, 960, 540], [660, 300, 960, 540]] : [[150, 560, 390, 844], [0, 700, 150, 844]];
    let drawn = 0;
    for (let a = 0; a < 2 * Math.PI; a += 0.11) {
      const { tells, tell } = setup();
      tells.readButtons = (out) => { buttons.forEach(([x0, y0, x1, y1], i) => out.set([x0 - 4, y0 - 4, x1 + 4, y1 + 4], i * 4)); return buttons.length; };
      // Two attackers from the same direction (a doubled mark), at the very end of their tells (full urgency).
      const e = enemy(5, v3(Math.sin(a) * 25, 0, 6 + Math.cos(a) * 25), 'slash'), f = enemy(6, v3(Math.sin(a) * 26, 0, 6 + Math.cos(a) * 26), 'slash');
      tell(5, e.pos, 'slash', 0.8); tell(6, f.pos, 'slash', 0.8);
      tells.update(0.79, [player, e, f]);
      const cam = chase(-14, w, h), rec = recorder();
      tells.draw(rec.ctx as never, w, h, 0, cam, player, 1);
      if (!tells.shown) continue; // on screen
      drawn++;
      expect(tells.marks[0].count).toBe(2); expect(tells.marks[0].urgency).toBeGreaterThan(0.95);
      const pf = new T.Vector3(0, 0, 0).project(cam), ph = new T.Vector3(0, 1.75, 0).project(cam);
      const fy = (1 - pf.y) / 2 * h, hy = (1 - ph.y) / 2 * h, fx = (pf.x + 1) / 2 * w, half = Math.max(18, Math.abs(fy - hy) * 0.32);
      const solids = [...buttons, [fx - half, hy - 6, fx + half, fy + 6]];
      for (const [x, y, r] of rec.discs) {
        expect(x - r).toBeGreaterThanOrEqual(0); expect(x + r).toBeLessThanOrEqual(w);
        expect(y - r).toBeGreaterThanOrEqual(0); expect(y + r).toBeLessThanOrEqual(h);
        for (const [x0, y0, x1, y1] of solids) {
          const qx = Math.max(x0, Math.min(x, x1)), qy = Math.max(y0, Math.min(y, y1));
          expect(Math.hypot(x - qx, y - qy)).toBeGreaterThanOrEqual(r - 0.5);
        }
      }
      // markReach is exactly the painted reach: some disc touches it, none passes it.
      const m = tells.marks[0], reach = markReach(markSize(w, h), 2);
      const far = Math.max(...rec.discs.map(([x, y, r]) => Math.hypot(x - m.x, y - m.y) + r));
      expect(far).toBeLessThanOrEqual(reach + 0.5); expect(far).toBeGreaterThan(reach - 1.5);
    }
    expect(drawn).toBeGreaterThan(20);
  }
});

// The captain: no enemy paints his attack on the ground any more, so this mark is the only warning of one from outside the picture.
/** An attacker 25 m from the player at screen bearing `a` (0 right, π/2 behind); outside the picture from -0.2 round by the back to 3.4. */
const round = (id: number, a: number, kind: CharacterView['telegraph']) => enemy(id, v3(Math.cos(a) * 25, 0, Math.sin(a) * 25), kind);
const off = (a: number, b: number) => { const d = Math.abs(a - b) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d); };
const shownBy = (t: OffscreenTells) => t.marks.slice(0, t.shown);

it('nine warnings at once, the shuriken last: it has a full mark, and none of the nine is missing', () => {
  for (const kind of ['throw', 'shoot', 'fire'] as const) {
    const { tells, tell } = setup(), views: CharacterView[] = [player], at = (i: number) => -0.2 + i * 0.45;
    for (let i = 0; i < 8; i++) { const e = round(10 + i, at(i), 'slash'); views.push(e); tell(e.id, e.pos, 'slash', 0.8); tells.update(1 / 60, views); }
    const steel = round(30, at(8), kind); views.push(steel); tell(30, steel.pos, kind, 0.9);
    for (let f = 0; f < 30; f++) {
      tells.update(1 / 60, views); tells.layout(W, H, chase(), player); if (f < 5) continue;
      const marks = shownBy(tells), mine = marks.find(k => off(k.angle, at(8)) < 1e-6)!;
      expect(mine, `${kind}, frame ${f}`).toBeDefined(); expect(mine.quiet).toBe(false); expect(mine.alpha).toBe(1);
      for (let i = 0; i < 9; i++) expect(marks.some(k => off(k.angle, at(i)) < MERGE_ANGLE), `warning ${i}`).toBe(true);
      expect(marks.reduce((n, k) => n + k.count, 0)).toBe(9); expect(marks.filter(k => !k.quiet)).toHaveLength(MAX_MARKS);
      // and none covers another
      for (let i = 0; i < marks.length; i++) for (let j = 0; j < i; j++) expect(Math.hypot(marks[i].x - marks[j].x, marks[i].y - marks[j].y)).toBeGreaterThan(0.8 * (marks[i].reach + marks[j].reach));
    }
  }
});

it('five at once from different sides: all five show, and the one that lands last is the quiet one', () => {
  const { tells, tell } = setup(), views: CharacterView[] = [player], at = [0, 0.8, 1.6, 2.4, 3.2], lands = [0.7, 0.5, 1.4, 0.9, 0.6];
  at.forEach((a, i) => { const e = round(10 + i, a, 'slash'); views.push(e); tell(e.id, e.pos, 'slash', lands[i]); });
  tells.update(0.1, views); tells.layout(W, H, chase(), player);
  const marks = shownBy(tells); expect(marks.map(k => at.findIndex(a => off(a, k.angle) < 1e-6))).toEqual([1, 4, 0, 3, 2]); expect(marks.map(k => k.quiet)).toEqual([false, false, false, false, true]);
  // An arrow among them, though it lands last of all: painted in full, before every blade.
  const e = round(12, at[2], 'shoot'); views[3] = e; tell(12, e.pos, 'shoot', 2); tells.update(0.1, views); tells.layout(W, H, chase(), player);
  expect(off(tells.marks[0].angle, at[2])).toBeLessThan(1e-6); expect(tells.shown).toBe(5); expect(tells.marks[4].quiet).toBe(true);
});

it('two from the same side share one stronger mark, in the colour of what flies', () => {
  const { tells, tell } = setup(), a = round(5, 1.5, 'slam'), b = round(6, 1.6, 'throw');
  tell(5, a.pos, 'slam', 0.3); tell(6, b.pos, 'throw', 0.9); tells.update(0.1, [player, a, b]); tells.layout(W, H, chase(), player);
  expect(tells.shown).toBe(1); expect(tells.marks[0].count).toBe(2); expect(tells.marks[0].quiet).toBe(false);
  const alone = setup(); alone.tell(6, b.pos, 'throw', 0.9); alone.tells.update(0.1, [player, b]); alone.tells.layout(W, H, chase(), player); expect(tells.marks[0].color).toBe(alone.tells.marks[0].color);
});

it('one that ends early makes room at once: the quiet one is painted in full', () => {
  const { tells, tell } = setup(), views: CharacterView[] = [player], at = [0, 0.8, 1.6, 2.4, 3.2];
  at.forEach((a, i) => { const e = round(10 + i, a, 'slash'); views.push(e); tell(e.id, e.pos, 'slash', 0.6 + 0.1 * i); });
  tells.update(0.1, views); tells.layout(W, H, chase(), player); const last = () => shownBy(tells).find(k => off(k.angle, at[4]) < 1e-6)!; expect(last().quiet).toBe(true);
  views[2].telegraph = undefined; tells.update(1 / 60, views); tells.layout(W, H, chase(), player); expect(last().quiet).toBe(false); // (he was hit out of it)
  tells.update(END_FADE + 0.01, views); tells.layout(W, H, chase(), player); expect(tells.shown).toBe(4); expect(shownBy(tells).some(k => k.quiet)).toBe(false);
});
