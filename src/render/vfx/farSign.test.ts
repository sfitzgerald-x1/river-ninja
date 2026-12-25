import * as T from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents, Level } from '../../core/contract';
import { EventBus } from '../../core/events';
import { box3, v3 } from '../../core/math';
import { PhysicsWorld } from '../../core/physics';
import { terrainFromFn } from '../../core/terrain';
import { bowOf, drawsBow, flashes, LOCK, OPEN, paintSign, PEAK, signHeight } from './farSign';
import { InkVfx } from './index';
import { PALETTE as P } from '../../core/palette';

afterEach(() => vi.unstubAllGlobals());
const her = (z: number, o: object = {}) => ({ id: 5, kind: 'ninja', ninjaClass: 'archer', pos: v3(1, 0, z), vel: v3(), yaw: 0, aim: v3(0, 0.1, 0.995), anim: 'bowDraw', animProgress: 0, telegraph: 'shoot', height: 1.7, hp: 2, maxHp: 2, grounded: true, ...o }) as unknown as CharacterView;
/** The real InkVfx looking down −z from (0, 2, 6), the player at the origin. `sees`: what the world's solids say about the line between them. */
function rig(aspect = 16 / 9, sees: (to: { y: number }) => boolean = () => true) {
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) });
  vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const vfx = new InkVfx(), scene = new T.Scene(), camera = new T.PerspectiveCamera(60, aspect, 0.1, 400), bus = new EventBus<GameEvents>(); camera.position.set(0, 2, 6); camera.updateMatrixWorld(true); vfx.attach(bus); vfx.init(scene, camera); vfx.setGroundSampler(() => ({ y: 0, normal: { x: 0, y: 1, z: 0 } }));
  (vfx as unknown as { physics: unknown }).physics = { queryInto: () => 0, lineOfSight: (_from: unknown, to: { y: number }) => sees(to), waterAt: () => null, groundHeight: () => ({ y: 0, solid: null }), terrainHeight: () => 0, raycast: () => null };
  const player = { id: 1, kind: 'player', pos: v3(), vel: v3(), yaw: 0, anim: 'idle', height: 1.7, hp: 5, maxHp: 5, grounded: true } as CharacterView; let t = 0;
  /** Her sign this frame, as it goes to the layer over the picture: its part of the picture's height (0: none), and where in the world it hangs. */
  const see = (v: CharacterView) => { t += 1 / 60; vfx.update(1 / 60, [player, v], t, []); const q = (vfx as unknown as { farSigns: { x: number; y: number; z: number; share: number }[] }).farSigns; return { share: q[0]?.share ?? 0, at: q[0], n: q.length }; };
  /** How often that layer is painted at the place the projector gives. */
  const painted = (visible: boolean) => { let n = 0; const paper = new Proxy({ canvas: {}, createRadialGradient: () => ({ addColorStop() {} }), translate: (x: number, y: number) => { if (x > 123 && x < 150 && y < 45 && y > 20) n++; /* (beside it) */ } } as Record<string, unknown>, { get: (o, k) => Reflect.get(o, k) ?? (() => {}), set: () => true }) as unknown as CanvasRenderingContext2D; vfx.drawScreen(paper, 1280, 720, t, () => ({ x: 123, y: 45, visible })); return n; };
  /** Paints the layer over the picture (1280 x 720, as wide as the camera sees) and gives a place's pixel there. */
  const screen = (p: { x: number; y: number; z: number }) => { const project = (o: { x: number; y: number; z: number }) => { const q = new T.Vector3(o.x, o.y, o.z).project(camera); return { x: (q.x + 1) * 640, y: (1 - q.y) * 360, visible: q.z < 1 }; }; vfx.drawScreen(ctx as unknown as CanvasRenderingContext2D, 1280, 720, t, project as never); return project(p); };
  return { see, bus, vfx, scene, player, screen, painted, world: (physics: PhysicsWorld) => { (vfx as unknown as { physics: unknown }).physics = physics; } };
}

describe('a spell gathering behind cover', () => {
  const spell = (ninjaClass: 'sorcerer' | 'sorceress', id = 5) => her(-18, {
    id, ninjaClass, targetId: 1, castPhase: 'charge', anim: 'idle', castT: .8, telegraph: 'fire',
  });
  it.each(['sorcerer', 'sorceress'] as const)('%s: the mark hands off immediately to either visible part, and stops on cancellation', kind => {
    const { see, bus, vfx, scene, screen, world } = rig(), v = spell(kind);
    const tip = new T.Vector3(1.6, 2.6, -18);
    scene.userData.sorcererTips = new Map([[5, tip]]);
    scene.userData.sorceressWards = new Map([[5, { centre: tip }]]);
    const frame = (left: number, right: number) => {
      world(new PhysicsWorld({ terrain: terrainFromFn(-30, -30, 1, 61, 61, () => 0),
        solids: [{ id: 1, box: box3(left, 0, -16.1, right, 5, -16), material: 'wood' }], zones: [], rivers: [] } as unknown as Level));
      see(v); screen(v.pos); return vfx.offscreen.shown;
    };
    bus.emit('enemyTelegraph', { enemyId: v.id, pos: v.pos, kind: 'fire', duration: 1.2 });
    expect(frame(0, 2)).toBe(1);
    expect(vfx.offscreen.marks[0]).toMatchObject({ count: 1, color: '#7a35ee', over: true, alpha: 1 });
    expect(frame(0, 1.2), 'only the weapon visible').toBe(0);
    expect(frame(0, 2)).toBe(1);
    expect(frame(1.2, 2), 'only the body visible').toBe(0);
    expect(frame(3, 4), 'in the clear').toBe(0);
    v.targetId = 7; expect(frame(0, 2)).toBe(0);
    v.targetId = 1; expect(frame(0, 2)).toBe(1);
    v.telegraph = undefined; expect(frame(0, 2)).toBe(0);
  });
  it('keeps separate marks for overlapping casters, not for the quiet part of the staff refill', () => {
    const { bus, vfx, player, screen } = rig(16 / 9, () => false);
    const a = spell('sorcerer'), b = spell('sorceress', 6);
    for (const v of [a, b]) bus.emit('enemyTelegraph', { enemyId: v.id, pos: v.pos, kind: 'fire', duration: 1 });
    const frame = () => { vfx.update(1/60, [player, a, b], 1, []); screen(a.pos); return vfx.offscreen.shown; };
    expect(frame()).toBe(2);
    const [m, n] = vfx.offscreen.marks;
    expect(Math.hypot(m.x - n.x, m.y - n.y)).toBeGreaterThan(m.reach);
    a.telegraph = b.telegraph = undefined; b.castPhase = 'release';
    expect(frame()).toBe(0);
  });
});

describe('the glint on a drawn bow', () => {
  it('from the first frame of the draw until the arrow leaves it has at least its size on the screen, from 24 to 44 m, on a wide screen and an upright phone', () => {
    for (const aspect of [16 / 9, 390 / 844]) for (const d of [24, 30, 40, 44]) { const { see } = rig(aspect); for (let i = 0; i <= 54; i++) expect(see(her(6 - d, { animProgress: i / 54 })).share, `${d} m, ${i}`).toBeGreaterThan(0.93 * OPEN); expect(see(her(6 - d, { anim: 'bowRelease', telegraph: undefined })).share).toBe(0); }
  });
  it('grows until her aim is fixed', () => { const { see } = rig(), mean = (p: number) => { let s = 0; for (let i = 0; i < 20; i++) s += see(her(-30, { animProgress: p })).share; return s / 20; }; expect(mean(0.4)).toBeGreaterThan(1.1 * mean(0)); expect(mean(0.72)).toBeGreaterThan(1.1 * mean(0.4)); expect(mean(0.72)).toBeCloseTo(1.4 * PEAK, 2); });
  it('as her aim is fixed it does not grow, it flashes twice, both within the 0.25 s before the arrow leaves', () => {
    let lit = 0, before = false; for (let i = 0; i <= 54; i++) { const f = flashes(i / 54), on = f > 0; if (i / 54 < LOCK) expect(f).toBe(0); if (on && !before) lit++; before = on; } expect(lit).toBe(2); expect(flashes(LOCK)).toBe(1);
    const { see } = rig(); for (let i = 40; i <= 54; i++) expect(see(her(-30, { animProgress: i / 54 })).share).toBeLessThan(1.07 * 1.4 * PEAK);
  });
  it('clears blossom with an ink edge around both white strokes, at least 31 px at handoff and 52 px at lock', () => {
    const { see } = rig();
    for (const d of [19, 24, 40]) for (const t of [0, LOCK]) {
      const q = see(her(6 - d, { animProgress: t })).at;
      expect(q.share * 720).toBeGreaterThan(t ? 52 : 31);
      expect(q).toMatchObject({ bow: true });
    }
    const layers: string[] = [];
    const c = new Proxy({ fillStyle: '', globalAlpha: 0, fill() { if (this.globalAlpha === 1) layers.push(this.fillStyle); } },
      { get: (o,k) => Reflect.get(o,k) ?? (() => {}) });
    paintSign(c as unknown as CanvasRenderingContext2D, 0, 0, 40, 'red', 'white', 0, true);
    expect(layers).toEqual([P.ink, P.ink, 'red', 'red', 'white', 'white']);
  });
  it('the shared base sign stays beside the weapon and scales up on phones', () => {
    // Every corner of the painted strokes, on the screen, for a sign at (0, 0).
    const box = (size: number, flash: number) => { let m = [1, 0, 0, 1, 0, 0], left = 0, right = 0, up = 0, down = 0; const st: number[][] = [], mul = (b: number[]) => { const a = m; m = [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]]; };
      const at = (x: number, y: number) => { const X = m[0] * x + m[2] * y + m[4], Y = m[1] * x + m[3] * y + m[5]; left = Math.min(left, X); right = Math.max(right, X); up = Math.min(up, Y); down = Math.max(down, Y); };
      paintSign({ save: () => st.push(m), restore: () => { m = st.pop()!; }, translate: (x: number, y: number) => mul([1, 0, 0, 1, x, y]), rotate: (a: number) => mul([Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]), beginPath() {}, closePath() {}, fill() {}, moveTo: at, lineTo: at } as unknown as CanvasRenderingContext2D, 0, 0, size, '#c8231c', '#fff', flash); return { left, right, up, down }; };
    expect(OPEN * signHeight(1280, 720)).toBeCloseTo(24); expect(PEAK * signHeight(1280, 720)).toBeCloseTo(40); for (const [w, h] of [[390, 844], [844, 390], [360, 640]]) expect(OPEN * signHeight(w, h)).toBeGreaterThanOrEqual(24);
    for (const flash of [0, 1]) { const b = box(40, flash); expect(b.left, 'over her').toBeGreaterThan(-7); expect(b.down).toBeLessThan(14); expect(b.right).toBeLessThan(44); expect(b.up).toBeGreaterThan(-48); expect(b.right - b.left).toBeGreaterThan(18); }
  });
  it('goes by her view alone: broken off, dead, hidden or withdrawn she has none, nor has another\'s wind-up', () => {
    expect(drawsBow(her(-30))).toBe(true); for (const o of [{ telegraph: undefined }, { telegraph: 'slash' }, { hp: 0 }, { hidden: true }, { presence: 0 }, { ninjaClass: 'bandit' }, { kind: 'player' }]) expect(drawsBow(her(-30, o)), JSON.stringify(o)).toBe(false);
    const { see } = rig(); expect(see(her(-30)).share).toBeGreaterThan(0); expect(see(her(-30, { telegraph: undefined })).share).toBe(0);
  });
  it('near by it is not drawn: there her own glint shows, as it did', () => { const { see } = rig(); for (const d of [4, 8, 13]) expect(see(her(6 - d, { animProgress: 0.7 })).share, `${d} m`).toBe(0); });
  it('hangs on her bow, on the layer over the picture, where no plant and no ink line covers it', () => {
    const { see, painted } = rig(), v = her(-34), q = see(v), bow = bowOf(v, new T.Vector3()); expect(q.n).toBe(1); expect(Math.hypot(q.at.x - bow.x, q.at.y - bow.y, q.at.z - bow.z)).toBeLessThan(1e-9); expect(painted(true)).toBe(1); expect(painted(false)).toBe(0);
    see(her(-34, { telegraph: undefined })); expect(painted(true)).toBe(0);
  });
  it('shows whenever she can hit him: her bow or she herself in sight past what is solid; behind a wall it does not', () => {
    expect(rig(16 / 9, () => false).see(her(-34)).share).toBe(0); expect(rig(16 / 9, to => to.y < 1.2).see(her(-34)).share).toBeGreaterThan(0.9 * OPEN); // (her bow in a wall beside her)
    expect(rig(16 / 9, to => to.y > 1.2).see(her(-34)).share).toBeGreaterThan(0.9 * OPEN); // (she behind a parapet, the bow above it)
  });
  it('a trunk between them, in the game\'s own physics: no sign while it hides her, bow and body; one step beside it, there it is', () => {
    const level = { name: 'a trunk', bounds: box3(-60, -10, -60, 60, 40, 60), terrain: terrainFromFn(-60, -60, 2, 61, 61, () => 0), solids: [{ id: 1, box: box3(0.4, 0, -32.5, 1.5, 9, -31.4), material: 'wood' }], zones: [], rivers: [], decor: [], spawns: { player: v3(), playerYaw: 0, enemies: [] }, forts: [], checkpoints: [] } as unknown as Level;
    const { see, world } = rig(); world(new PhysicsWorld(level)); for (const t of [0, 0.5, 0.72, 1]) expect(see(her(-34, { animProgress: t })).share, `behind it, ${t}`).toBe(0);
    for (const x of [-0.6, 2.6]) expect(see(her(-34, { pos: v3(x, 0, -34) })).share, `beside it, x ${x}`).toBeGreaterThan(0.9 * OPEN);
  });
  it('a beam before the camera alone hides nothing: he stands in her line, so he is warned (meant so: the captain); with both views blocked there is no sign', () => {
    const at = (...solids: { id: number; box: ReturnType<typeof box3>; material: string }[]) => new PhysicsWorld({ name: 'a beam', bounds: box3(-60, -10, -60, 60, 40, 60), terrain: terrainFromFn(-60, -60, 2, 61, 61, () => 0), solids, zones: [], rivers: [], decor: [], spawns: { player: v3(), playerYaw: 0, enemies: [] }, forts: [], checkpoints: [] } as unknown as Level);
    // (the camera stands 6 m behind him, 2 m up: the beam lies between them, above his head; the wall between him and her)
    const beam = { id: 1, box: box3(-4, 1.5, 2, 4, 2.6, 3), material: 'wood' }, wall = { id: 2, box: box3(-4, 0, -12, 6, 6, -11), material: 'stone' }, physics = at(beam), her34 = her(-34, { animProgress: 0.5 });
    expect(physics.lineOfSight({ x: 0, y: 2, z: 6 }, { x: 1, y: 1.02, z: -34 }), 'the camera sees her').toBe(false); expect(physics.lineOfSight({ x: 0, y: 1.19, z: 0 }, { x: 1, y: 1.02, z: -34 }), 'he sees her').toBe(true);
    const a = rig(); a.world(physics); expect(a.see(her34).share).toBeGreaterThan(0.9 * OPEN); const b = rig(); b.world(at(beam, wall)); expect(b.see(her34).share).toBe(0);
  });
  it('over a low wall the camera sees her bow alone, he sees nothing of her: the sign is there (Sol on fabfa675); a hand higher, and neither view is left', () => {
    const behind = (height: number) => new PhysicsWorld({ name: 'a low wall', bounds: box3(-60, -10, -60, 60, 40, 60), terrain: terrainFromFn(-60, -60, 2, 61, 61, () => 0), solids: [{ id: 1, box: box3(-6, 0, -12.2, 8, height, -11.8), material: 'stone' }], zones: [], rivers: [], decor: [], spawns: { player: v3(), playerYaw: 0, enemies: [] }, forts: [], checkpoints: [] } as unknown as Level);
    const v = her(-34, { animProgress: 0.5 }), bow = bowOf(v, new T.Vector3()), chest = { x: 1, y: 1.02, z: -34 }, he = { x: 0, y: 1.19, z: 0 }, camera = { x: 0, y: 2, z: 6 }, low = behind(1.65);
    expect([low.lineOfSight(he, bow), low.lineOfSight(he, chest), low.lineOfSight(camera, chest), low.lineOfSight(camera, bow)], 'he: bow, chest; the camera: chest, bow').toEqual([false, false, false, true]);
    const a = rig(); a.world(low); expect(a.see(v).share).toBeGreaterThan(0.9 * OPEN); const b = rig(); b.world(behind(1.8)); expect(b.see(v).share).toBe(0);
  });
  it('a beam hides her from him and from the camera: no glint, but the mark hangs at her place in the picture, from the first frame until she lets go (Sol, 36 m)', () => {
    for (const d of [10, 16, 24, 36, 44]) {
      const { see, bus, vfx, screen } = rig(16 / 9, () => false); bus.emit('enemyTelegraph', { enemyId: 5, pos: v3(1, 0, 6 - d), kind: 'shoot', duration: 0.9 });
      for (let i = 0; i <= 54; i++) { const v = her(6 - d, { animProgress: i / 54 }); expect(see(v).share).toBe(0); const at = screen(v3(v.pos.x, v.pos.y + 2.1, v.pos.z)), o = vfx.offscreen, m = o.marks[0]; expect(o.shown, `${d} m, step ${i}`).toBe(1); expect(m.over).toBe(true); expect(m.alpha).toBeGreaterThan(i > 5 ? 0.99 : 0); expect(Math.abs(m.x - at.x)).toBeLessThan(2 * m.reach); expect(Math.abs(m.y - at.y)).toBeLessThan(2 * m.reach); }
      for (let i = 0; i < 14; i++) { see(her(6 - d, { anim: 'bowRelease', telegraph: undefined })); screen(v3()); } expect(vfx.offscreen.shown, 'the arrow has left').toBe(0);
    }
  });
  it('where he sees the glint, or her near by, there is no mark in the picture', () => {
    for (const d of [10, 16, 24, 36]) { const { see, bus, vfx, screen } = rig(); bus.emit('enemyTelegraph', { enemyId: 5, pos: v3(1, 0, 6 - d), kind: 'shoot', duration: 0.9 }); for (let i = 0; i <= 54; i++) { see(her(6 - d, { animProgress: i / 54 })); screen(v3()); expect(vfx.offscreen.shown, `${d} m`).toBe(0); } }
  });
  it('a draw is called off and she jabs on the next step: nothing of the old mark lights up again (Sol on 4adbb53d)', () => {
    const { see, bus, vfx, screen } = rig(16 / 9, () => false), said = (kind: 'shoot' | 'slash') => bus.emit('enemyTelegraph', { enemyId: 5, pos: v3(1, 0, -10), kind, duration: 0.9 }), look = () => { screen(v3()); return vfx.offscreen.shown; };
    said('shoot'); for (let i = 0; i < 12; i++) { see(her(-10)); look(); } expect(look()).toBe(1); see(her(-10, { anim: 'idle', telegraph: undefined })); look();
    said('slash'); for (let i = 0; i < 20; i++) { see(her(-10, { anim: 'windup', telegraph: 'slash' })); expect(look(), `frame ${i}`).toBe(0); }
  });
  it('she turns to somebody else in the middle of the draw: no glint and no mark for him, in the picture or at its edge', () => {
    for (const hidden of [false, true]) for (const z of [-24, 30]) { const { see, bus, vfx, screen } = rig(16 / 9, () => !hidden); bus.emit('enemyTelegraph', { enemyId: 5, pos: v3(1, 0, z), kind: 'shoot', duration: 0.9 }); const signs = (o: object) => { const s = see(her(z, o)).share; screen(v3()); return (z < 0 ? s : 0) + vfx.offscreen.shown; };
      expect(signs({ targetId: 1 }), 'at him').toBeGreaterThan(0); expect(signs({ targetId: null }), 'nobody named: at him').toBeGreaterThan(0); for (let i = 0; i < 5; i++) expect(signs({ targetId: 77 }), `hidden ${hidden}, z ${z}`).toBe(0); }
  });
  it('and back at him, without a word: the sign is there again on that very frame, and for the rest of the draw (Sol on 81a74631)', () => {
    for (const hidden of [false, true]) for (const z of [-24, 30]) { const { see, bus, vfx, screen } = rig(16 / 9, () => !hidden), where = `hidden ${hidden}, z ${z}`; bus.emit('enemyTelegraph', { enemyId: 5, pos: v3(1, 0, z), kind: 'shoot', duration: 0.9 });
      const signs = (i: number, targetId: number) => { const s = see(her(z, { targetId, animProgress: i / 54 })).share; screen(v3()); const o = vfx.offscreen; return (z < 0 ? s : 0) + (o.shown ? o.marks[0].alpha : 0); }; let back = 0;
      for (let i = 0; i <= 54; i++) { const at = i >= 6 && i < 12 ? 77 : 1, n = signs(i, at); if (at === 77) expect(n, `${where}, step ${i}`).toBe(0); else { expect(n, `${where}, step ${i}`).toBeGreaterThan(0); if (i >= 12) back++; } } expect(back).toBe(43);
      for (let i = 0; i < 14; i++) { see(her(z, { anim: 'bowRelease', telegraph: undefined })); screen(v3()); } expect(vfx.offscreen.shown, 'the arrow has left').toBe(0); }
  });
  it('a draw that was never aimed at him leaves no mark as it ends, called off or loosed; one that was fades as ever (Sol on e4e90826)', () => {
    for (const hidden of [false, true]) for (const z of [-24, 30]) for (const end of ['idle', 'bowRelease']) for (const whom of [77, 1]) { const { see, bus, vfx, screen } = rig(16 / 9, () => !hidden), where = `hidden ${hidden}, z ${z}, ${end}, at ${whom}`; bus.emit('enemyTelegraph', { enemyId: 5, pos: v3(1, 0, z), kind: 'shoot', duration: 0.9 });
      const marks = (o: object) => { see(her(z, o)); screen(v3()); return vfx.offscreen.shown; }; for (let i = 0; i <= 30; i++) { const n = marks({ targetId: whom, animProgress: i / 54 }); if (whom === 77) expect(n, `${where}, step ${i}`).toBe(0); }
      let after = 0; for (let i = 0; i < 20; i++) after += marks({ targetId: null, anim: end, telegraph: undefined }) ? 1 : 0; if (whom === 77) expect(after, where).toBe(0); else if (hidden || z > 0) expect(after, where).toBeGreaterThan(3); }
  });
});
