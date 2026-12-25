import * as T from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents, Level, ProjectileView } from '../../core/contract';
import { EventBus } from '../../core/events';
import { box3, v3, type Vec3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { END_FADE, EXPIRE_FADE, MAX_MARKS, MERGE_ANGLE, OffscreenTells, markEllipse, markReach, markSize } from './offscreen';
import { PALETTE } from '../../core/palette';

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

it('holds the knight through lunge and plant until the swipe, or until interrupted', () => {
  for (const interrupted of [false, true]) {
    const { tells, tell, bus } = setup(), cam = chase();
    const knight = enemy(7, v3(0, 0, -7), 'thrust');
    knight.ninjaClass = 'heavy';
    tells.bladeCovered = () => true;
    const frame = (anim: CharacterView['anim']) => {
      knight.anim = anim; tells.update(1/60, [player, knight]); tells.layout(W, H, cam, player); return tells.shown;
    };
    tell(7, knight.pos, 'thrust', .5);
    for (let i = 0; i < 30; i++) expect(frame('windup')).toBe(1);
    knight.telegraph = undefined;
    for (let i = 0; i < 12; i++) expect(frame('thrust')).toBe(1);
    for (let i = 0; i < 4; i++) expect(frame('attack')).toBe(1);
    if (!interrupted) bus.emit('swipe', { ownerId: 7, pos: knight.pos, dir: v3(0,0,1), planeNormal: v3(0,1,0), radius: 2.65, arc: 1, comboIndex: 0, air: false });
    expect(frame(interrupted ? 'stagger' : 'attack')).toBe(0);
  }
});

it('four earlier covered blades cannot change the arrow’s position, size, colour or pulse', () => {
  const run = (count: number) => {
    const { tells, tell } = setup(), views = [player];
    tells.bladeCovered = () => true; tells.unseen = () => true;
    for (let i = 0; i < count; i++) {
      const a = enemy(5+i, v3(1, 0, -9), 'slash');
      tell(a.id, a.pos, 'slash', .3); views.push(a);
    }
    const archer = enemy(10, v3(1, 0, -9), 'shoot');
    tell(10, archer.pos, 'shoot', .9); views.push(archer);
    tells.update(.1, views); tells.layout(W, H, chase(), player);
    expect(tells.shown).toBe(1 + count);
    expect(tells.marks[0]).toMatchObject({ blade: false, quiet: false, over: true });
    return tells.marks[0];
  };
  expect(run(4)).toEqual(run(0));
});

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

it('nine warnings at once, the shuriken last: none of the nine is missing, and as its moment nears it has a full mark', () => {
  for (const kind of ['throw', 'shoot', 'fire'] as const) {
    const { tells, tell } = setup(), views: CharacterView[] = [player], at = (i: number) => -0.2 + i * 0.45;
    // (every kind of warning there is among the eight; three strike before it)
    const kinds = ['slash', 'rush', 'slam', 'thrust', 'sweep', 'leap', 'slash', 'rush'] as const;
    for (let i = 0; i < 8; i++) { const e = round(10 + i, at(i), kinds[i]); views.push(e); tell(e.id, e.pos, kinds[i], i < 3 ? 0.9 : 1.5); tells.update(1 / 60, views); }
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
  // An arrow that lands at the same moment as a blade: before it. One that lands last of all is the quiet one, but it is there.
  const e = round(12, at[2], 'shoot'); views[3] = e; tell(12, e.pos, 'shoot', 2); tells.update(0.1, views); tells.layout(W, H, chase(), player);
  expect(tells.shown).toBe(5); expect(off(tells.marks[4].angle, at[2])).toBeLessThan(1e-6); expect(tells.marks[4].quiet).toBe(true);
  const tie = setup(), a = round(5, 0.5, 'slash'), b = round(6, 2.5, 'shoot'); tie.tell(5, a.pos, 'slash', 0.8); tie.tell(6, b.pos, 'shoot', 0.8); tie.tells.update(0.1, [player, a, b]); tie.tells.layout(W, H, chase(), player); expect(off(tie.tells.marks[0].angle, 2.5)).toBeLessThan(1e-6);
});

it('two from the same side share one stronger mark, in the colour of the one that strikes first', () => {
  const { tells, tell } = setup(), a = round(5, 1.5, 'slam'), b = round(6, 1.6, 'throw');
  tell(5, a.pos, 'slam', 0.3); tell(6, b.pos, 'throw', 0.9); tells.update(0.1, [player, a, b]); tells.layout(W, H, chase(), player);
  expect(tells.shown).toBe(1); expect(tells.marks[0].count).toBe(2); expect(tells.marks[0].quiet).toBe(false);
  const alone = (id: number, e: CharacterView, kind: 'slam' | 'throw') => { const q = setup(); q.tell(id, e.pos, kind, 0.9); q.tells.update(0.1, [player, e]); q.tells.layout(W, H, chase(), player); return q.tells.marks[0].color; };
  expect(tells.marks[0].color).toBe(alone(5, a, 'slam')); expect(tells.marks[0].color).not.toBe(alone(6, b, 'throw'));
});

it('one that ends early makes room at once: the quiet one is painted in full', () => {
  const { tells, tell } = setup(), views: CharacterView[] = [player], at = [0, 0.8, 1.6, 2.4, 3.2];
  at.forEach((a, i) => { const e = round(10 + i, a, 'slash'); views.push(e); tell(e.id, e.pos, 'slash', 0.6 + 0.1 * i); });
  tells.update(0.1, views); tells.layout(W, H, chase(), player); const last = () => shownBy(tells).find(k => off(k.angle, at[4]) < 1e-6)!; expect(last().quiet).toBe(true);
  views[2].telegraph = undefined; tells.update(1 / 60, views); tells.layout(W, H, chase(), player); expect(last().quiet).toBe(false); // (he was hit out of it)
  tells.update(END_FADE + 0.01, views); tells.layout(W, H, chase(), player); expect(tells.shown).toBe(4); expect(shownBy(tells).some(k => k.quiet)).toBe(false);
});

it('a charge from outside the picture keeps its mark while he runs, until he stops or comes into view; any other tell ends as before', () => {
  const at = (z: number, anim: string, telegraph?: CharacterView['telegraph']) => ({ ...enemy(5, v3(0, 0, z), telegraph), anim }) as CharacterView, cam = chase();
  const { tells, tell } = setup(), see = (a: CharacterView) => { tells.update(1 / 60, [player, a]); tells.layout(W, H, cam, player); return tells.shown; };
  tell(5, v3(0, 0, 24), 'rush', 0.65); for (let i = 0; i < 39; i++) see(at(24, 'windup', 'rush')); expect(see(at(24, 'windup', 'rush'))).toBe(1);
  for (let i = 0; i < 40; i++) expect(see(at(24 - i * 0.25, 'rush')), `running, frame ${i}`).toBe(1);
  expect(see(at(-8, 'rush'))).toBe(0); expect(see(at(12, 'rush'))).toBe(1); // (in view: he himself is seen)
  let n = 0; while (see(at(12, 'idle')) && n < 60) n++; expect(n / 60).toBeLessThan(END_FADE + 0.05);
  const slash = setup(); slash.tell(5, v3(0, 0, 24), 'slash', 0.65); for (let i = 0; i < 39; i++) { slash.tells.update(1 / 60, [player, at(24, 'windup', 'slash')]); } for (let i = 0; i < 14; i++) slash.tells.update(1 / 60, [player, at(24, 'rush')]); slash.tells.layout(W, H, cam, player); expect(slash.tells.shown).toBe(0);
});

it('sits out by the edge in the lower corners, never past it, on a desktop and on a phone either way up', () => {
  for (const [w, h] of [[1280, 720], [960, 540], [844, 390], [390, 844]]) for (let deg = 0; deg < 360; deg += 3) {
    const { tells, tell } = setup(), a = enemy(5, v3(30 * Math.cos(deg * Math.PI / 180), 0, 30 * Math.sin(deg * Math.PI / 180)), 'rush'), r = markReach(markSize(w, h), 1); tell(5, a.pos, 'rush'); tells.update(0.2, [player, a]); tells.layout(w, h, chase(-14, w, h), player); if (!tells.shown) continue;
    const m = tells.marks[0]; expect(m.x - r).toBeGreaterThanOrEqual(0); expect(m.x + r).toBeLessThanOrEqual(w); expect(m.y - r).toBeGreaterThanOrEqual(0); expect(m.y + r).toBeLessThanOrEqual(h);
    const e = markEllipse(w, h); if (deg >= 30 && deg <= 60) expect(Math.hypot((m.x - e.cx) / e.rx, (m.y - e.cy) / e.ry), `${w}x${h} at ${deg}`).toBeGreaterThan(1.1); // (out past the ellipse, towards the corner)
  }
});

describe('a chop from outside the picture (Sol on #541: its sign clears as he takes off, and no ring marks his landing any more)', () => {
  // As the berserker and the Bandit King publish it: 'slam' while they wind up; on the take-off step the sign clears, `dropStart` and the
  // 'landing' tell go out; on the landing step it is lit, and ended.
  const tellId = 9, at = (z: number, telegraph?: CharacterView['telegraph'], y = 0) => ({ ...enemy(5, v3(0, y, z), telegraph), anim: telegraph ? 'windup' : 'fall' }) as CharacterView, cam = chase();
  const chop = (flight: number, dt = 1 / 60) => {
    const { bus, tells, tell } = setup(), see = (a: CharacterView, d = dt) => { tells.update(d, [player, a]); tells.layout(W, H, cam, player); return tells.shown; };
    tell(5, v3(0, 0, 20), 'slam', 0.7); for (let t = 0; t < 0.7; t += dt) expect(see(at(20, 'slam'))).toBe(1);
    bus.emit('dropStart', { ownerId: 5, from: v3(0, 0, 20), to: v3(0, 0, 13), duration: flight, radius: 3 });
    bus.emit('groundTell', { ownerId: 5, kind: 'landing', a: v3(0, 0, 13), radius: 3.5, duration: flight + 0.15, dangerStart: flight, startTime: 0.7, tellId, litEvent: true });
    return { bus, see };
  };
  const land = (bus: EventBus<GameEvents>) => { bus.emit('groundTellLit', { ownerId: 5, tellId }); bus.emit('groundTellEnd', { ownerId: 5, tellId }); };
  const fades = (see: (a: CharacterView) => number, a: CharacterView) => { let n = 0; while (see(a) && n < 180) n++; return n / 60; };
  for (const [who, flight] of [['the berserker', 0.55], ['the Bandit King', 0.6]] as const) for (const fps of [60, 30]) it(`${who} at ${fps} frames a second: the mark is there on every frame of his leap, and gone soon after he is down`, () => {
    const { bus, see } = chop(flight, 1 / fps); let n = 0; for (let t = 0; t < flight; t += 1 / fps) { expect(see(at(20 - 7 * t / flight, undefined, 2)), `${t.toFixed(2)} s in the air`).toBe(1); n++; } expect(n / fps).toBeGreaterThanOrEqual(flight - 1e-6);
    land(bus); expect(fades(see, at(13))).toBeLessThan(END_FADE + 0.05);
  });
  it('held back by hit-stop it waits for the landing itself, not for a clock; but never for ever', () => { let { bus, see } = chop(0.55); for (let i = 0; i < 54; i++) expect(see(at(14, undefined, 1))).toBe(1); land(bus); expect(fades(see, at(13))).toBeLessThan(END_FADE + 0.05); ({ bus, see } = chop(0.55)); const n = fades(see, at(14, undefined, 1)); expect(n).toBeGreaterThan(1); expect(n).toBeLessThan(0.55 + 0.5 + END_FADE + 0.05); }); // (its landing never comes: half a second past its time)
  it('called off in the air it goes at once; another leap of his, or another man\'s, does not end it; his death does', () => {
    let { bus, see } = chop(0.55); see(at(18, undefined, 1)); bus.emit('groundTellCancel', { ownerId: 5, tellId: 8 }); bus.emit('groundTellEnd', { ownerId: 6, tellId }); for (let i = 0; i < 14; i++) expect(see(at(17, undefined, 1))).toBe(1);
    bus.emit('groundTellCancel', { ownerId: 5, tellId }); expect(fades(see, at(17))).toBeLessThan(END_FADE + 0.05); ({ bus, see } = chop(0.55)); see(at(18)); expect(see({ ...at(17), hp: 0 } as CharacterView)).toBe(0);
  });
  it('a player set back by water or a hazard while the leap is in the air leaves the mark behind; the next attack has its own', () => {
    const { bus, see } = chop(0.55); for (let i = 0; i < 12; i++) expect(see(at(18, undefined, 1))).toBe(1);
    bus.emit('playerReturned', { from: v3(0, -2, 1), to: v3(0, 0, 0), reason: 'water' } as unknown as GameEvents['playerReturned']); for (let i = 0; i < 30; i++) expect(see(at(16, undefined, 1)), `frame ${i} after his return`).toBe(0);
    land(bus); expect(see(at(13))).toBe(0); bus.emit('enemyTelegraph', { enemyId: 5, pos: v3(0, 0, 20), kind: 'slam', duration: 0.7 }); expect(see(at(20, 'slam'))).toBe(1);
  });
  it('as he leaps into view it steps aside for the man himself', () => { const { see } = chop(0.55); expect(see(at(18, undefined, 1))).toBe(1); expect(see(at(-8, undefined, 1))).toBe(0); });
  it('the Hollow Ronin\'s dash (told as a rush, run as a thrust) keeps its mark to its end as well', () => {
    const { tells, tell } = setup(), see = (anim: string, telegraph?: CharacterView['telegraph']) => { tells.update(1 / 60, [player, { ...enemy(5, v3(0, 0, 20), telegraph), anim } as CharacterView]); tells.layout(W, H, cam, player); return tells.shown; };
    tell(5, v3(0, 0, 20), 'rush', 0.5); for (let i = 0; i < 30; i++) see('windup', 'rush'); for (let i = 0; i < 14; i++) expect(see('thrust')).toBe(1); let n = 0; while (see('recover') && n < 60) n++; expect(n / 60).toBeLessThan(END_FADE + 0.05);
  });
});

it('on a small upright phone no mark lies under the full screen button, nor under the word on the pause button', () => {
  // Read as they lie there: both are beside the touch layer, not in it, and "Menu" hangs out of its button's box.
  const w = 360, h = 640, box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom, width: right - left, height: bottom - top }), there: Record<string, ReturnType<typeof box>> = { '.rn-touch-pause': box(303, 90, 351, 138), '.rn-touch-pause span': box(300, 130, 354, 150), '.rn-touch-fullscreen': box(248, 90, 296, 138) };
  vi.stubGlobal('document', { querySelectorAll: (q: string) => q.split(',').map(k => there[k.trim()]).filter(Boolean).map(b => ({ getBoundingClientRect: () => b })) });
  // (`draw` is what reads the buttons)
  const paper = new Proxy({}, { get: () => () => {}, set: () => true }) as unknown as Parameters<OffscreenTells['draw']>[0]; let seen = 0;
  try {
    for (let deg = 0; deg < 360; deg += 3) {
      const bus = new EventBus<GameEvents>(), tells = new OffscreenTells(); tells.attach(bus); const a = (deg * Math.PI) / 180, from = v3(20 * Math.sin(a), 0, 20 * Math.cos(a)), foe = enemy(5, from, 'shoot');
      bus.emit('enemyTelegraph', { enemyId: 5, pos: from, kind: 'shoot', duration: 0.9 }); tells.update(0.1, [player, foe]); tells.draw(paper, w, h, 0, chase(-14, w, h), player, 1 / 60); if (!tells.shown) continue; seen++;
      const m = tells.marks[0], r = markReach(markSize(w, h), 1); for (const [name, b] of Object.entries(there)) { const dx = m.x - Math.max(b.left, Math.min(b.right, m.x)), dy = m.y - Math.max(b.top, Math.min(b.bottom, m.y)); expect(Math.hypot(dx, dy), `${name} at ${deg}°`).toBeGreaterThanOrEqual(r - 0.5); }
    }
    expect(seen).toBeGreaterThan(40);
  } finally { vi.unstubAllGlobals(); }
});
it('a leap already in the air is ranked by when he lands, among wind-ups from other sides', () => {
  const { bus, tells, tell } = setup(), at = [0, 0.8, 1.6, 2.4, 3.2], views: CharacterView[] = [player];
  at.forEach((a, i) => { const e = round(10 + i, a, 'slash'); views.push(e); tell(e.id, e.pos, i === 4 ? 'slam' : 'slash', [0.5, 0.6, 0.7, 0.8, 0.3][i]); });
  tells.update(0.1, views); bus.emit('groundTell', { ownerId: 14, kind: 'landing', a: v3(), radius: 3, duration: 1.1, dangerStart: 1, tellId: 3, litEvent: true }); views[5].telegraph = undefined;
  tells.update(0.05, views); tells.layout(W, H, chase(), player); expect(tells.shown).toBe(5); expect(off(tells.marks[4].angle, at[4])).toBeLessThan(1e-6); // (0.95 s to go: the last of the five)
  tells.update(0.9, views.slice(0, 1).concat(views[5])); tells.layout(W, H, chase(), player); expect(off(tells.marks[0].angle, at[4])).toBeLessThan(1e-6);
});

describe('Sol on 1d30e586: an attacker outside the picture always has his arrow', () => {
  it('the Empress\'s fire line keeps its arrow from her release to its blow, though her pose no longer shows it; called off, it goes', () => {
    for (const end of ['blow', 'cancel'] as const) {
      const { bus, tells, tell } = setup(), her = enemy(9, v3(0, 4, 24)), see = () => { tells.update(1 / 60, [player, her]); tells.layout(W, H, chase(), player); return tells.shown; };
      bus.emit('groundTell', { ownerId: 9, kind: 'fireLine', a: v3(0, 0, 20), b: v3(0, 0, -6), halfWidth: 1.7, duration: 0.5, dangerStart: 0.5, tellId: 7, litEvent: true }); tell(9, her.pos, 'fire', 0.5);
      for (let i = 0; i < (end === 'blow' ? 30 : 12); i++) expect(see(), `frame ${i}`).toBe(1);
      if (end === 'blow') { bus.emit('groundTellLit', { ownerId: 9, tellId: 7 }); bus.emit('groundTellEnd', { ownerId: 9, tellId: 7 }); } else bus.emit('groundTellCancel', { ownerId: 9, tellId: 7 });
      let n = 0; while (see() && n < 60) n++; expect(n / 60, end).toBeLessThan(EXPIRE_FADE + 0.05);
    }
    // Somebody else's strike does not hold it, nor the mark of where a wisp will rise.
    const { bus, tells, tell } = setup(), her = enemy(9, v3(0, 0, 24)); bus.emit('groundTell', { ownerId: 8, kind: 'fireLine', a: v3(), b: v3(0, 0, 9), halfWidth: 1, duration: 0.5, tellId: 3 }); bus.emit('groundTell', { ownerId: 9, kind: 'wispRise', a: v3(), radius: 1, duration: 0.5, tellId: 4 });
    tell(9, her.pos, 'fire', 0.5); tells.update(1 / 60, [player, her]); tells.layout(W, H, chase(), player); expect(tells.shown).toBe(0);
  });
  it('one straight overhead is at the top and stays there as he shifts; far off, a height changes nothing', () => {
    const at = (x: number, y: number, z: number) => { const { tells, tell } = setup(), a = enemy(5, v3(x, y, z), 'slam'); tell(5, a.pos, 'slam'); tells.update(0.1, [player, a]); tells.layout(W, H, chase(), player); expect(tells.shown).toBe(1); return { ...tells.marks[0] }; };
    const top = at(0, 14, 0); expect(Math.sin(top.angle)).toBeLessThan(-0.99);
    for (let k = 0; k < 24; k++) { const a = k * Math.PI / 12, m = at(0.002 * Math.cos(a), 14, 0.002 * Math.sin(a)); expect(Math.hypot(m.x - top.x, m.y - top.y)).toBeLessThan(2); }
    let was = at(-16, 14, 0.4); for (let x = -16; x <= 16; x += 0.05) { const m = at(x, 14, 0.4); expect(Math.hypot(m.x - was.x, m.y - was.y), `at ${x.toFixed(2)}`).toBeLessThan(40); was = m; }
    expect(at(-12, 9, 20).angle).toBeCloseTo(at(-12, 0, 20).angle, 6);
  });
  it('an attacker taken out of the game takes his arrow with him; one who never had a view keeps his for as long as he announced', () => {
    const { tells, tell } = setup(), a = enemy(5, v3(0, 0, 22), 'slash'); tell(5, a.pos, 'slash', 2); tells.update(0.1, [player, a]); tells.layout(W, H, chase(), player); expect(tells.shown).toBe(1);
    tells.update(1 / 60, [player]); tells.layout(W, H, chase(), player); expect(tells.shown).toBe(0);
    const never = setup(); never.tell(6, v3(0, 0, 22), 'slash', 0.6); for (let i = 0; i < 30; i++) { never.tells.update(1 / 60, [player]); never.tells.layout(W, H, chase(), player); expect(never.tells.shown).toBe(1); }
  });
  it('the blade that strikes first is painted in full, before four shots that land later', () => {
    const { tells, tell } = setup(), at = [0, 0.8, 1.6, 2.4, 3.2], views: CharacterView[] = [player];
    at.forEach((a, i) => { const e = round(10 + i, a, i ? 'shoot' : 'slash'); views.push(e); tell(e.id, e.pos, i ? 'shoot' : 'slash', i ? 1 + 0.1 * i : 0.4); }); tells.update(0.1, views); tells.layout(W, H, chase(), player);
    expect(off(tells.marks[0].angle, 0)).toBeLessThan(1e-6); expect(tells.marks[0].quiet).toBe(false); expect(tells.shown).toBe(5);
  });
  it.each(['rush', 'slash', 'leap', 'slam', 'thrust', 'sweep', 'throw', 'shoot', 'fire'] as const)('a %s from outside the picture has a certain mark: in a crowd, held past its time, and when the camera turns away in the middle of it', kind => {
    const { tells, tell } = setup(), him = round(30, 1.6, kind), views: CharacterView[] = [player, him]; tell(30, him.pos, kind, 0.5);
    [-0.2, 0.1, 0.4, 0.7, 1, 2.2, 2.5, 2.8, 3.1, 3.4].forEach((a, i) => { const e = round(40 + i, a, 'shoot'); // (none near enough to share his mark)
      views.push(e); tell(e.id, e.pos, 'shoot', 0.3); });
    for (let i = 0; i < 54; i++) { tells.update(1 / 60, views); tells.layout(W, H, chase(), player); expect(shownBy(tells).some(k => off(k.angle, 1.6) < 1e-6), `frame ${i}`).toBe(true); } // (0.4 s past its announced end, his view still showing it)
    const turn = setup(), a = enemy(5, v3(0, 0, -14), kind), cam = chase(); turn.tell(5, a.pos, kind, 1); for (let i = 0; i < 12; i++) turn.tells.update(1 / 60, [player, a]); turn.tells.layout(W, H, cam, player); expect(turn.tells.shown).toBe(0);
    cam.position.set(0, 3, -6); cam.lookAt(0, 1.6, 0); cam.updateMatrixWorld(); turn.tells.update(1 / 60, [player, a]); turn.tells.layout(W, H, cam, player); expect(turn.tells.shown).toBe(1); expect(turn.tells.marks[0].alpha).toBe(1);
  });
  // Every strike the game announces on the ground, with no `enemyTelegraph` and nothing in his view: a mark of its own from its first frame to its end.
  const ground = { 'the Empress\'s fire line': { kind: 'fireLine', b: v3(0, 0, -6), halfWidth: 1.7, duration: 0.5, dangerStart: 0.5 }, 'her ring': { kind: 'fireRing', radius: 8, halfWidth: 1.1, duration: 2.3, dangerStart: 0.7 },
    'her falling dragon': { kind: 'meteor', duration: 1, dangerStart: 1 }, 'the sorcerer\'s ring': { kind: 'fireRing', radius: 2, halfWidth: 0.7, duration: 1.7, dangerStart: 1.2 }, 'the Shogun\'s fire line': { kind: 'fireLine', b: v3(0, 0, -6), halfWidth: 1.4, duration: 0.7, dangerStart: 0.5 },
    'a thrown fire\'s landing': { kind: 'fireDisc', radius: 2.2, duration: 0.5, dangerStart: 0.5 }, 'a wisp\'s cut': { kind: 'wispStrike', b: v3(0, 0, 4), radius: 2.6, duration: 0.8, dangerStart: 0.6 }, 'the Hollow Ronin\'s marked cut': { kind: 'cutWedge', radius: 2.6, duration: 0.7, dangerStart: 0.5 },
    'a charge': { kind: 'rushLane', b: v3(0, 0, 4), halfWidth: 0.9, duration: 0.8, dangerStart: 0.25 }, 'the Bandit King\'s leap': { kind: 'landing', radius: 3.5, duration: 0.75, dangerStart: 0.6 } };
  it.each(Object.entries(ground))('%s, announced on the ground alone, has its arrow all along; it goes when that ends', (_name, e) => {
    const { bus, tells } = setup(), him = enemy(9, v3(0, 0, 24)), see = () => { tells.update(1 / 60, [player, him]); tells.layout(W, H, chase(), player); return tells.shown; };
    bus.emit('groundTell', { ownerId: 9, tellId: 7, litEvent: true, a: v3(0, 0, 2), ...e } as unknown as GameEvents['groundTell']);
    for (let i = 0; i < Math.round(e.dangerStart * 60); i++) expect(see(), `frame ${i}`).toBe(1); expect(Math.sin(tells.marks[0].angle)).toBeGreaterThan(0.99); // (to him, not to where it lands)
    bus.emit('groundTellLit', { ownerId: 9, tellId: 7 }); bus.emit('groundTellEnd', { ownerId: 9, tellId: 7 }); let n = 0; while (see() && n < 60) n++; expect(n / 60).toBeLessThan(END_FADE + 0.05);
  });
  it('a mark never jumps: where his direction flips it slides round in about 0.15 s; a new one is at once where it belongs', () => {
    const { tells, tell } = setup(), a = enemy(5, v3(0.001, 14, 8), 'slam'), see = () => { tells.update(1 / 60, [player, a]); tells.layout(W, H, chase(), player); return { ...tells.marks[0] }; }; tell(5, a.pos, 'slam', 3); see(); let was = see();
    const fresh = (x: number) => { const q = setup(), e = enemy(5, v3(x, 14, 8), 'slam'); q.tell(5, e.pos, 'slam', 3); q.tells.update(0.1, [player, e]); q.tells.layout(W, H, chase(), player); return q.tells.marks[0].angle; };
    expect(off(was.angle, fresh(0.001))).toBeLessThan(1e-6);
    a.pos = v3(-0.001, 14, 8); let n = 0; do { const m = see(); expect(off(m.angle, was.angle)).toBeLessThanOrEqual(Math.PI / 0.15 / 60 + 1e-9); was = m; n++; } while (off(was.angle, fresh(-0.001)) > 1e-6 && n < 60); expect(n / 60).toBeLessThan(0.17);
  });
  /** The chase camera turned about him by `yaw`. */
  const looking = (yaw: number) => { const cam = chase(); cam.position.applyAxisAngle(new T.Vector3(0, 1, 0), yaw); cam.lookAt(0, 1.6, 0); cam.updateMatrixWorld(); return cam; };
  const bearing = (id: number, a: number, y: number, kind: 'slash' | 'shoot') => enemy(id, v3(10 * Math.sin(a), y, 10 * Math.cos(a)), kind), DEG = Math.PI / 180;
  it('after the camera has turned 69° in half a second a new shot 64° from a slash has its own mark (Sol on c3ec4263), from wherever it turned', () => {
    let cases = 0;
    for (let from = 0; from < 360; from += 10) for (const turn of [-69, 69]) for (const apart of [-64, 64]) {
      const { tells, tell } = setup(), a = bearing(5, from * DEG, 0, 'slash'), b = bearing(6, (from + apart) * DEG, 0, 'shoot'), end = looking(turn * DEG);
      const q = setup(); q.tell(5, a.pos, 'slash', 3); q.tell(6, b.pos, 'shoot', 3); q.tells.update(0.1, [player, a, b]); q.tells.layout(W, H, end, player); if (q.tells.shown !== 2) continue; // (one of them is on screen)
      cases++; tell(5, a.pos, 'slash', 3); for (let f = 0; f <= 30; f++) { tells.update(1 / 60, [player, a]); tells.layout(W, H, looking(turn * DEG * f / 30), player); }
      tell(6, b.pos, 'shoot', 3); tells.update(1 / 60, [player, a, b]); tells.layout(W, H, end, player); expect(tells.shown, `from ${from}°, turned ${turn}°, ${apart}° apart`).toBe(2);
    }
    expect(cases).toBeGreaterThan(40);
  });
  it('and after four full turns the same way: 64° apart two marks, 10° apart still one', () => {
    // (47° above him he is never on screen, so his mark goes round and round)
    for (const way of [-1, 1]) for (const [apart, marks] of [[64, 2], [-64, 2], [10, 1], [-10, 1]]) for (let last = 0; last < 360; last += 30) {
      const { tells, tell } = setup(), a = bearing(5, 0, 11, 'slash'), b = bearing(6, apart * DEG, 11, 'shoot'), frames = 4 * 156 + Math.round(last * 156 / 360); tell(5, a.pos, 'slash', 30); let cam = looking(0);
      for (let f = 0; f <= frames; f++) { cam = looking(way * 2 * Math.PI * f / 156); tells.update(1 / 60, [player, a]); tells.layout(W, H, cam, player); expect(tells.shown).toBe(1); expect(Math.abs(tells.marks[0].angle)).toBeLessThanOrEqual(Math.PI + 1e-9); }
      tell(6, b.pos, 'shoot', 3); tells.update(1 / 60, [player, a, b]); tells.layout(W, H, cam, player); expect(tells.shown, `${way > 0 ? 'left' : 'right'}, ${last}° more, ${apart}° apart`).toBe(marks);
    }
  });
  it('the marks\' ellipse is made once for a screen, not once a frame', () => { const e = markEllipse(W, H); expect(markEllipse(W, H)).toBe(e); const cx = e.cx; expect(markEllipse(1280, 720).cx).not.toBe(cx); });
});

describe('a thrown fire that will land outside the picture (the sorcerer\'s fan on an upright phone)', () => {
  const w = 390, h = 844, him = (o: object = {}) => ({ ...enemy(9, v3(0, 4, -12)), ...o }) as CharacterView;
  /** He is in the picture; two bolts come down either side of it, 0.95 and 1.35 s from now. */
  const fan = (spots: [number, number, number][] = [[-5, -1, 0.95], [5, -1, 1.35]], size: [number, number] = [w, h]) => {
    const { bus, tells } = setup(); let foe: CharacterView[] = [him()]; spots.forEach(([x, z, t], i) => bus.emit('groundTell', { ownerId: 9, kind: 'fireDisc', a: v3(x, 0, z), radius: 1.2, duration: t, dangerStart: t, tellId: 20 + i, litEvent: true } as unknown as GameEvents['groundTell']));
    return { bus, tells, views: (v: CharacterView[]) => { foe = v; }, see: () => { tells.update(1 / 60, [player, ...foe]); tells.layout(size[0], size[1], chase(-14, ...size), player); return tells.shown; } };
  };
  it('each has an arrow to its spot, one left and one right, from the throw until the ground there burns; he, in the picture, has none', () => {
    const { bus, tells, see } = fan(); let n = 0; for (let i = 0; i < 57; i++) { expect(see(), `frame ${i}`).toBe(2); const x = tells.marks.slice(0, 2).map(k => Math.cos(k.angle)).sort((a, b) => a - b); expect(x[0]).toBeLessThan(-0.7); expect(x[1]).toBeGreaterThan(0.7); }
    expect(Math.cos(tells.marks[0].angle)).toBeLessThan(0); // (the one that lands first comes first)
    bus.emit('groundTellLit', { ownerId: 9, tellId: 20 }); while (see() === 2 && n < 60) n++; expect(n / 60).toBeLessThan(END_FADE + 0.05); for (let i = 0; i < 20; i++) expect(see()).toBe(1); expect(Math.cos(tells.marks[0].angle)).toBeGreaterThan(0.7);
    bus.emit('groundTellLit', { ownerId: 9, tellId: 21 }); for (n = 0; see() && n < 60; n++); expect(n / 60).toBeLessThan(END_FADE + 0.05);
  });
  it('one that lands in the picture has none: the same two on a wide screen', () => { const { see } = fan(undefined, [1280, 720]); for (let i = 0; i < 40; i++) expect(see()).toBe(0); });
  it('a bolt cut in the air takes its own arrow with it and no other; the thrower\'s death takes none; one never settled does not stay', () => {
    const { bus, tells, see, views } = fan(); for (let i = 0; i < 12; i++) see(); bus.emit('groundTellCancel', { ownerId: 9, tellId: 21 }); for (let i = 0; i < 14; i++) see(); expect(see()).toBe(1); expect(Math.cos(tells.marks[0].angle)).toBeLessThan(-0.7);
    bus.emit('hit', { targetId: 9, killed: true } as unknown as GameEvents['hit']); views([him({ hp: 0 })]); expect(see()).toBe(1); views([]); expect(see()).toBe(1); let n = 0; while (see() && n < 200) n++; expect(n / 60).toBeLessThan(0.95 + 0.5 + END_FADE + 0.05);
  });
  it('two spots on the same side share one, doubled; the thrower outside the picture keeps his own as well', () => {
    const same = fan([[5, -1, 0.95], [6, -1, 0.95]]); for (let i = 0; i < 6; i++) same.see(); expect(same.see()).toBe(1); expect(same.tells.marks[0].count).toBe(2);
    const { views, see } = fan(); views([him({ pos: v3(0, 4, 20) })]); see(); expect(see()).toBe(3);
  });
});

describe('sorcerer fire in flight, independent of his gather sign', () => {
  function cast() {
    const { bus, tells, tell } = setup(), cam = chase();
    const caster = enemy(5, v3(0, 3, 21)); caster.ninjaClass = 'sorcerer';
    const launch = (id: number, pos = v3(0, 4, 21), vel = v3(0,-2,-14)): ProjectileView => {
      bus.emit('throw', { ownerId:5, projectileId:id, kind:'fireBolt', pos, vel });
      return { id, kind:'fireBolt', owner:'enemy', pos, vel, spin:0, stuck:false };
    };
    const see = (...shots: ProjectileView[]) => {
      tells.update(1/60,[player,caster],shots); tells.layout(W,H,cam,player); return tells.shown;
    };
    return { bus,tells,tell,caster,launch,see,cam };
  }
  it('marks the ball at its projection behind a post until the player steps clear', () => {
    const { tells,launch,see,cam,caster } = cast();
    const world = new PhysicsWorld({
      terrain: terrainFromFn(-16,-16,1,33,33,() => 0),
      solids: [{ id: 1, box: box3(-0.2,0,-2,0.2,5,-1.8), material: 'wood' }],
    } as unknown as Level);
    tells.sees = (x,y,z) => world.lineOfSight(cam.position,v3(x,y,z));
    const q = launch(1,v3(0,1,-6),v3(0,0,14));
    for (let i=0; i<6; i++) {
      q.pos.z += 14/60;
      expect(see(q)).toBe(1);
      const projected = new T.Vector3().copy(q.pos).project(cam);
      expect(tells.marks[0]).toMatchObject({ over:true, alpha:1, count:1, color:'#e8481c' });
      expect(tells.marks[0].sx).toBeCloseTo((1+projected.x)*W/2);
      expect(tells.marks[0].sy).toBeCloseTo((1-projected.y)*H/2);
    }
    const moved = { ...player, pos:v3(2,0,0) };
    cam.position.x = 2; cam.updateMatrixWorld();
    tells.update(0.05,[moved,caster],[q]); tells.layout(W,H,cam,moved);
    expect(tells.shown).toBe(0);
  });
  it('warns for all 12 frames of a covered 0.2 s flight and stops on impact', () => {
    const { tells,launch,see } = cast();
    tells.sees = () => false;
    const q = launch(1,v3(0,1,-2.8),v3(0,0,14));
    for (let i=0; i<12; i++) {
      q.pos.z = -2.8 + i*14/60;
      expect(see(q)).toBe(1); expect(tells.marks[0].over).toBe(true);
    }
    q.stuck = true; expect(see(q)).toBe(0);
  });
  it('bridges a glimpse at the post edge, then clears within 50 ms', () => {
    const { tells,launch,see } = cast();
    const q = launch(1,v3(0,1,-6),v3(0,0,14));
    let clear = true; tells.sees = () => clear;
    expect(see(q)).toBe(0);
    for (const visible of [false,true,false,true]) {
      clear = visible; expect(see(q)).toBe(1);
    }
    see(q); expect(see(q)).toBe(0);
  });
  it('keeps overlap with its ball and switches between local and edge without doubling', () => {
    const { tells,launch,see } = cast();
    const q = launch(1,v3(0,1,-4),v3(0,0,14)), other = launch(2,v3(2,1,-6),v3(0,0,14));
    tells.sees = x => x !== 0;
    expect(see(q,other)).toBe(1);
    other.pos.z = -2;
    expect(see(q,other)).toBe(1); expect(tells.marks[0].sx).toBeCloseTo(W/2);
    q.pos.x = 14;
    expect(see(q,other)).toBe(1); expect(tells.marks[0].over).toBe(false);
    q.pos.x = 0;
    expect(see(q,other)).toBe(1); expect(tells.marks[0].over).toBe(true);
    expect(see(other)).toBe(0);
  });
  it('the third volley behind him warns for at least half a second with the gather already out', () => {
    const { tells,tell,caster,launch,see } = cast();
    caster.telegraph = 'fire'; tell(5,caster.pos,'fire'); expect(see()).toBe(1);
    caster.telegraph = undefined;
    for (let f=0; f<30; f++) see(); // the gather and its ordinary fade have ended
    for (let i=0; i<3; i++) {
      const q = launch(i+1); let frames = 0;
      for (let f=0; f<90; f++) {
        q.pos.z = 21-14*f/60; q.pos.y = 4-2*f/60;
        if (see(q)) { frames++; expect(tells.marks[0].count).toBe(1); }
      }
      expect(frames).toBeGreaterThanOrEqual(30);
      expect(see()).toBe(0);
    }
  });
  it('one mark follows the nearest; no mark while in frame, then the next ball takes over', () => {
    const { tells,launch,see } = cast();
    const far = launch(1,v3(21,1,5),v3(-14,0,0)), near = launch(2,v3(10,1,0),v3(-14,0,0));
    expect(see(far,near)).toBe(1); expect(tells.marks[0].count).toBe(1);
    expect(Math.cos(angleOf(tells))).toBeGreaterThan(.95);
    far.pos = v3(0,1,21); far.vel = v3(0,0,-14);
    near.pos = v3(0,1,-4); near.vel = v3(0,0,14); expect(see(far,near)).toBe(1);
    expect(Math.sin(angleOf(tells))).toBeGreaterThan(.95);
    near.stuck = true; expect(see(far,near)).toBe(1); expect(Math.sin(angleOf(tells))).toBeGreaterThan(.95);
    expect(see()).toBe(0);
  });
  it('ends on passing, impact or reset even with the caster gone', () => {
    const { bus,caster,launch,see } = cast();
    const q = launch(1); caster.hp = 0; expect(see(q)).toBe(1);
    q.pos = v3(15,1,-2); expect(see(q)).toBe(0);
    const r = launch(2); expect(see(r)).toBe(1); r.stuck = true; expect(see(r)).toBe(0);
    const last = launch(3); expect(see(last)).toBe(1); bus.emit('runStart',{at:0}); expect(see(last)).toBe(0);
  });
  it('one sorcerer gets one mark at 19 degrees, two at 21 degrees, even inside the ordinary merge angle', () => {
    const { launch,see } = cast();
    const a = launch(1), b = launch(2);
    for (const degrees of [19,21,19]) {
      b.pos.x = b.pos.z*Math.tan(degrees*Math.PI/180);
      expect(see(a,b)).toBe(degrees > 20 ? 2 : 1);
    }
  });
  it('a visible ball alone has no mark; a ball 10 m behind flying away has none either', () => {
    const { launch,see } = cast();
    expect(see(launch(1,v3(0,1,-4),v3(0,0,14)),launch(2,v3(0,1,10),v3(0,0,14)))).toBe(0);
  });
  it('an active cage keeps its ground sign after his pose ends, just as before', () => {
    const { bus,tell,caster,see } = cast();
    caster.telegraph = 'fire'; tell(5,caster.pos,'fire'); expect(see()).toBe(1);
    bus.emit('groundTell',{ownerId:5,tellId:7,kind:'fireCage',a:caster.pos,radius:5,duration:2});
    caster.telegraph = undefined;
    for (let f=0; f<60; f++) expect(see()).toBe(1);
  });
  it('uphill bolts warn; rain from the same caster never does, even when it turns down', () => {
    const { caster,launch,see } = cast();
    caster.castPattern = 'bolts';
    const bolt = launch(1,v3(0,-4,15),v3(0,5,-14)); expect(see(bolt)).toBe(1);
    caster.castPattern = 'fan';
    const rain = launch(2,v3(0,-4,15),v3(0,5,-14)); expect(see(bolt,rain)).toBe(1);
    caster.castPattern = undefined; rain.pos.y = 6; rain.vel.y = -5; expect(see(rain)).toBe(0);
    caster.ninjaClass = 'blade'; expect(see(launch(3))).toBe(0);
  });
});

describe('an archer\'s arrow from outside the picture: its mark stays until it has landed or passed him (the Lead)', () => {
  /** She stands `at`, draws, lets go at the player from the origin's height; `aside` m beside him; `see` = one frame of 1/60 s. */
  const shot = (at: Vec3, aside = 0) => {
    const { bus, tells, tell } = setup(), a = enemy(5, at, 'shoot'), from = v3(at.x, at.y + 1.4, at.z), to = v3(aside, 0.9, 0), d = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z), k = 34 / d;
    const arrow = { id: 77, kind: 'arrow', owner: 'enemy', pos: { ...from }, vel: v3((to.x - from.x) * k, (to.y - from.y) * k, (to.z - from.z) * k), spin: 0, stuck: false } as ProjectileView; let up = false;
    const see = (cam = chase()) => { if (up && !arrow.stuck) { arrow.pos.x += arrow.vel.x / 60; arrow.pos.y += arrow.vel.y / 60; arrow.pos.z += arrow.vel.z / 60; } tells.update(1 / 60, [player, a], up ? [arrow] : []); tells.layout(W, H, cam, player); return tells.shown; };
    tell(5, at); for (let i = 0; i < 54; i++) see();
    const loose = () => { a.telegraph = undefined; up = true; bus.emit('throw', { ownerId: 5, projectileId: 77, pos: { ...from }, vel: { ...arrow.vel }, kind: 'arrow' }); };
    return { bus, tells, a, arrow, see, loose, flight: Math.ceil(d / 34 * 60), gone: () => { up = false; } };
  };
  it('from 40 m behind him it is there on every frame of its flight, until the arrow itself has come into the picture; and it does not come back when that has passed', () => {
    const s = shot(v3(6, 0, 39.5), 0.8), cam = chase(), v = new T.Vector3(), inPicture = () => { v.set(s.arrow.pos.x, s.arrow.pos.y, s.arrow.pos.z).project(cam); return v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1; };
    expect(s.flight).toBeGreaterThan(68); s.loose(); let n = 0, came = -1; for (let i = 0; i < s.flight + 40; i++) { const shown = s.see(cam); if (inPicture() && came < 0) came = i; if (came < 0) { expect(shown, `frame ${i}`).toBe(1); expect(s.tells.marks[0].alpha, `frame ${i}`).toBe(1); n++; } else expect(shown, `frame ${i}`).toBe(0); }
    expect(n).toBeGreaterThan(50); expect(s.flight - came).toBeLessThan(14);
  });
  it('a wall or the ground takes it, it meets him, his sword turns it, it has passed him: on that very frame the mark is gone (the captain)', () => {
    for (const how of ['stuck', 'gone', 'turned', 'passed'] as const) { const s = shot(v3(0, 0, 40)); s.loose(); for (let i = 0; i < 20; i++) expect(s.see(), how).toBe(1); if (how === 'stuck') s.arrow.stuck = true; else if (how === 'turned') { s.arrow.vel.x *= -1; s.arrow.vel.z *= -1; } else if (how === 'passed') { s.arrow.pos.x = 30; s.arrow.pos.z = -3; } else s.gone(); for (let i = 0; i < 30; i++) expect(s.see(), `${how}, frame ${i}`).toBe(0); }
  });
  it('she draws again while her last arrow is in the air: one mark, never doubled, with the arrow first and then with her (the captain)', () => {
    const s = shot(v3(0, 0, 40), 0.8), dir = () => s.tells.marks[0]; s.loose(); for (let i = 0; i < 30; i++) s.see(); s.a.pos = v3(-38, 0, 6); s.a.telegraph = 'shoot'; s.bus.emit('enemyTelegraph', { enemyId: 5, pos: s.a.pos, kind: 'shoot', duration: 1.4 });
    let withArrow = 0; for (let i = 0; i < 20; i++) { expect(s.see()).toBe(1); expect(dir().count).toBe(1); expect(Math.sin(dir().angle)).toBeGreaterThan(0.9); withArrow++; } expect(withArrow).toBe(20);
    s.arrow.stuck = true; for (let i = 0; i < 25; i++) { expect(s.see(), `frame ${i}`).toBe(1); expect(dir().count).toBe(1); expect(dir().alpha).toBe(1); } expect(Math.cos(dir().angle)).toBeLessThan(-0.9);
  });
  it('in the picture but behind something solid the arrow tells of nothing: the mark hangs at its place until the camera sees it (Sol)', () => {
    const s = shot(v3(0, 0, -39.5), 0.8), cam = chase(); let wall = true; s.tells.sees = () => !wall; s.loose(); let there = 0; for (let i = 0; i < 40; i++) { expect(s.see(cam), `hidden, frame ${i}`).toBe(1); expect(s.tells.marks[0].over).toBe(true); there++; } expect(there).toBe(40);
    wall = false; let left = 0; while (s.see(cam) && left < 60) left++; expect(left).toBeLessThan(14); // (a moment, for one that slips in and out of sight)
    const t = shot(v3(0, 0, -39.5), 0.8); t.loose(); for (let i = 0; i < 40; i++) expect(t.see(cam), `in plain sight, frame ${i}`).toBe(0);
  });
  it('a steep one that is level with his chest has not passed him yet: the mark stays until it is past all of him (Sol)', () => {
    const s = shot(v3(0, 34, 14), 0); s.loose(); for (let i = 0; i < 10; i++) expect(s.see()).toBe(1); const v = s.arrow.vel, k = Math.hypot(v.x, v.y, v.z), along = (d: number) => { s.arrow.pos.x = v.x / k * d; s.arrow.pos.y = 0.85 + v.y / k * d; s.arrow.pos.z = v.z / k * d; s.arrow.pos.x -= v.x / 60; s.arrow.pos.y -= v.y / 60; s.arrow.pos.z -= v.z / 60; return s.see(cam); }, cam = chase(); s.tells.sees = () => false;
    expect(along(0.2)).toBe(1); expect(along(0.6)).toBe(1); expect(along(1.4)).toBe(0);
  });
  it('it hits in the very step it was let go, and no picture ever shows it: no mark is left behind (Sol)', () => {
    const s = shot(v3(0, 0, 40)); s.loose(); s.gone(); for (let i = 0; i < 20; i++) expect(s.see(), `frame ${i}`).toBe(0);
  });
  it('a new draw does not touch the mark of the arrow that still flies: as strong as before, then hers from where her draw has got to (Sol)', () => {
    const s = shot(v3(0, 0, 40), 0.8); s.loose(); for (let i = 0; i < 30; i++) s.see(); const before = s.tells.marks[0].urgency; expect(s.tells.marks[0].alpha).toBe(1); s.a.telegraph = 'shoot'; s.bus.emit('enemyTelegraph', { enemyId: 5, pos: s.a.pos, kind: 'shoot', duration: 1.4 });
    for (let i = 0; i < 20; i++) { expect(s.see()).toBe(1); expect(s.tells.marks[0].alpha, `frame ${i}`).toBe(1); expect(s.tells.marks[0].urgency).toBeGreaterThanOrEqual(before); }
    s.arrow.stuck = true; expect(s.see()).toBe(1); expect(s.tells.marks[0].alpha).toBe(1); expect(s.tells.marks[0].urgency).toBeCloseTo(21 / 60 / 1.4, 1);
    const t = shot(v3(0, 0, 40), 0.8); t.loose(); for (let i = 0; i < 30; i++) t.see(); t.a.telegraph = 'shoot'; t.bus.emit('enemyTelegraph', { enemyId: 5, pos: t.a.pos, kind: 'shoot', duration: 1.4 }); for (let i = 0; i < 5; i++) t.see(); t.a.telegraph = undefined; for (let i = 0; i < 5; i++) expect(t.see()).toBe(1); t.arrow.stuck = true; for (let i = 0; i < 20; i++) expect(t.see(), 'her draw was broken off meanwhile').toBe(0);
  });
  it('at its weakest a mark is still at four fifths of its strength, however urgent, and it beats all the same (the lead)', () => {
    const { tells, tell } = setup(), a = enemy(5, v3(0, 0, 40), 'shoot'), cam = chase(); let low = 1, high = 0;
    const ctx = new Proxy({ globalAlpha: 1, strokeStyle: '' } as Record<string, unknown>, { get: (t, k) => k in t ? t[k as string] : k === 'stroke' ? () => { if (t.strokeStyle === PALETTE.enemyRed) { low = Math.min(low, t.globalAlpha as number); high = Math.max(high, t.globalAlpha as number); } } : () => {} });
    for (const duration of [0.9, 4]) { tell(5, a.pos, 'shoot', duration); for (let i = 0; i < duration * 60 - 2; i++) { tells.update(1 / 60, [player, a]); if (i > 8) tells.draw(ctx as never, W, H, i / 60, cam, player, 1 / 60); } }
    expect(low).toBeGreaterThan(0.795); expect(low).toBeLessThan(0.82); expect(high).toBeGreaterThan(0.98);
    // five at once: the one too many is small and still, but it warns of a blow like the others, and is no fainter than they are at their weakest
    const many = setup(), foes = [0, 0.8, 1.6, 2.4, 3.2].map((q, i) => round(20 + i, q, 'slash')); foes.forEach((f, i) => many.tell(20 + i, f.pos, 'slash', 0.9 + 0.3 * i)); low = 1; let quiet = 0;
    for (let i = 0; i < 40; i++) { many.tells.update(1 / 60, [player, ...foes]); if (i < 9) continue; many.tells.draw(ctx as never, W, H, i / 60, cam, player, 1 / 60); quiet += many.tells.marks.slice(0, many.tells.shown).filter(k => k.quiet).length; }
    expect(quiet, 'one of them is quiet').toBeGreaterThan(20); expect(low).toBeGreaterThan(0.795);
  });
  it('it points to where the arrow is, however the camera turns in its flight and wherever she has gone', () => {
    const s = shot(v3(0, 0, 40), 0.8); s.loose(); s.a.pos = v3(-30, 0, -20); let seen = 0;
    for (let i = 0; i < 40; i++) { const yaw = i * 0.05, cam = chase(); cam.position.set(6 * Math.sin(yaw), 3, 6 * Math.cos(yaw)); cam.lookAt(0, 1.6, 0); cam.updateMatrixWorld(); if (!s.see(cam)) continue; if (i < 12) continue; const f = cam.getWorldDirection(new T.Vector3()).setY(0).normalize(), side = s.arrow.pos.x * -f.z + s.arrow.pos.z * f.x, ahead = s.arrow.pos.x * f.x + s.arrow.pos.z * f.z, want = Math.atan2(-ahead, side), got = s.tells.marks[0].angle; expect(Math.abs(Math.atan2(Math.sin(got - want), Math.cos(got - want))), `frame ${i}`).toBeLessThan(0.12); seen++; } expect(seen).toBeGreaterThan(15);
  });
  it('she falls while it is in the air: it still comes, and so does its mark. Meant for somebody else, or a draw that a hit broke: none', () => {
    const s = shot(v3(0, 0, 40)); s.loose(); for (let i = 0; i < 10; i++) s.see(); s.a.hp = 0; s.bus.emit('hit', { attackerId: 1, targetId: 5, killed: true } as GameEvents['hit']); for (let i = 0; i < 20; i++) expect(s.see()).toBe(1);
    const other = shot(v3(0, 0, 40)); (other.a as { targetId?: number }).targetId = 9; other.see(); other.loose(); for (let i = 0; i < 20; i++) expect(other.see()).toBe(0);
    const broken = shot(v3(0, 0, 40)); broken.a.telegraph = undefined; for (let i = 0; i < 2 + Math.ceil(END_FADE * 60); i++) broken.see(); expect(broken.see()).toBe(0);
  });
  it('she stands in the picture and he sees the arrow come: no mark; it flies out of the picture beside him: none from behind', () => {
    const s = shot(v3(1, 0, -38), 0.8); s.loose(); for (let i = 0; i < s.flight + 30; i++) expect(s.see(), `frame ${i}`).toBe(0);
  });
  it('of two it is the arrow that is with him sooner whose mark comes first', () => {
    const s = shot(v3(0, 0, 40)); s.loose(); for (let i = 0; i < 50; i++) s.see(); const b = enemy(6, v3(-30, 0, 0), 'shoot'); s.bus.emit('enemyTelegraph', { enemyId: 6, pos: b.pos, kind: 'shoot', duration: 0.9 }); s.tells.update(1 / 60, [player, s.a, b], [s.arrow]); s.tells.layout(W, H, chase(), player); expect(s.tells.shown).toBe(2); expect(Math.sin(s.tells.marks[0].angle)).toBeGreaterThan(0.9);
  });
});

describe('hidden Ronin warning (signHidden)', () => {
  const stage = (at = v3(0, 0, -7), kind: 'rush' | 'slash' = 'rush') => { const { tells, tell, bus } = setup(), a = enemy(5, at, kind), cam = chase(); tell(5, at, kind, 0.9); return { tells, bus, a, cam, see: (hid: boolean) => { a.signHidden = hid; tells.update(1 / 60, [player, a]); tells.layout(W, H, cam, player); return tells.shown; } }; };
  it('uses the full pulse immediately and clears when the field is omitted', () => {
    const s = stage();
    expect(s.see(true)).toBe(1);
    expect(s.tells.marks[0].alpha).toBe(1);
    delete s.a.signHidden;
    s.tells.update(1 / 60, [player, s.a]);
    s.tells.layout(W, H, s.cam, player);
    expect(s.tells.shown).toBe(0);
  });
  it('follows repeated cover changes without a second grace period', () => {
    for (const kind of ['rush', 'slash'] as const) { const s = stage(undefined, kind); for (let i = 0; i < 48; i++) { const hid = Math.floor(i / 6) % 2 === 1; expect(s.see(hid), `${kind}, frame ${i}`).toBe(hid ? 1 : 0); if (hid) { const m = s.tells.marks[0]; expect(m.over).toBe(true); expect(m.quiet).toBe(false); expect(Math.sin(m.angle)).toBeCloseTo(1, 5); } } }
  });
  it('through his lunge too, when his tell is over; and gone at once when it ends, when he falls, and for one who only stands there', () => {
    const s = stage(); for (let i = 0; i < 54; i++) expect(s.see(true)).toBe(1); s.a.telegraph = undefined; s.a.anim = 'rush'; for (let i = 0; i < 30; i++) { expect(s.see(true), `lunge, frame ${i}`).toBe(1); expect(s.tells.marks[0].alpha).toBe(1); } s.a.anim = 'idle'; for (let i = 0; i < 20; i++) expect(s.see(false), `after it, frame ${i}`).toBe(0);
    const t = stage(); for (let i = 0; i < 20; i++) t.see(true); t.a.hp = 0; expect(t.see(true)).toBe(0); const idle = setup(), b = enemy(6, v3(0, 0, -7), undefined); b.signHidden = true; for (let i = 0; i < 10; i++) { idle.tells.update(1 / 60, [player, b]); idle.tells.layout(W, H, chase(), player); expect(idle.tells.shown, 'no warning was ever given').toBe(0); }
  });
  it('from the picture\'s edge into the picture, hidden: one mark on every frame, never none and never two', () => {
    const s = stage(v3(-26, 0, -3)); let edge = 0, over = 0; for (let i = 0; i < 50; i++) { s.a.pos.x += 0.55; const { x, y, z } = new T.Vector3(s.a.pos.x, 1.2, s.a.pos.z).project(s.cam), inside = z < 1 && Math.abs(x) <= 1 && Math.abs(y) <= 1; expect(s.see(inside), `frame ${i}`).toBe(1); if (s.tells.marks[0].over) over++; else edge++; } expect(edge).toBeGreaterThan(5); expect(over).toBeGreaterThan(5);
  });
});
