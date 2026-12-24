import * as T from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { OPEN } from './farSign';
import { InkVfx } from './index';
import { Stamp } from './ink';
import { FLAMES, staffLight } from './sorcerer';

afterEach(() => vi.unstubAllGlobals());
const F = FLAMES.ochre, him = (z: number, o: object = {}) => ({ id: 5, kind: 'ninja', ninjaClass: 'sorcerer', pos: v3(0, 3, z), vel: v3(), yaw: 0, anim: 'levitate', height: 1.75, hp: 3, maxHp: 3, castPhase: 'charge', castT: 0.5, ...o }) as unknown as CharacterView;
/** The real InkVfx looking down −z from (0, 2, 6), and what it paints within 0.05 m of his crook, by tile: its size (m) and its part of the picture's height. */
function rig(aspect = 16 / 9, sees?: (to: { y: number }) => boolean) {
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) });
  vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const vfx = new InkVfx(), scene = new T.Scene(), camera = new T.PerspectiveCamera(60, aspect, 0.1, 400); camera.position.set(0, 2, 6); camera.updateMatrixWorld(true); vfx.attach(new EventBus<GameEvents>()); vfx.init(scene, camera); vfx.setGroundSampler(() => ({ y: 0, normal: { x: 0, y: 1, z: 0 } })); if (sees !== undefined) (vfx as unknown as { physics: unknown }).physics = { lineOfSight: (_from: unknown, to: { y: number }) => sees(to), waterAt: () => null, groundHeight: () => ({ y: 0, solid: null }), terrainHeight: () => 0, raycast: () => null };
  const player = { id: 1, kind: 'player', pos: v3(), vel: v3(), yaw: 0, anim: 'idle', height: 1.7, hp: 5, maxHp: 5, grounded: true } as CharacterView, tips = new Map<number, T.Vector3>(); scene.userData.sorcererTips = tips; let t = 0;
  const see = (v: CharacterView, staff = true) => {
    const crook = new T.Vector3(v.pos.x + 0.9, v.pos.y + 1.9, v.pos.z); tips.clear(); if (staff) tips.set(v.id, crook); t += 1 / 60; vfx.update(1 / 60, [player, v], t, []);
    const m = scene.getObjectByName('Ink stamps') as T.InstancedMesh, tile = m.geometry.getAttribute('params'), q = new T.Matrix4(), at = new T.Vector3(), size = (k: number) => { let s = 0; for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, q); if (tile.getY(i) === k && at.setFromMatrixPosition(q).distanceTo(crook) < 0.05) s = Math.max(s, across(q)); } return s; };
    // The star wherever it lies along the camera's ray through the crook (it comes forward, past the plants): its part of the picture's height, and how deep.
    const zoom = camera.projectionMatrix.elements[5] / 2, eye = camera.position, ray = crook.clone().sub(eye).normalize(); let share = 0, low = Infinity;
    for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, q); at.setFromMatrixPosition(q); low = Math.min(low, at.y); if (tile.getY(i) === Stamp.Star && at.clone().sub(eye).normalize().distanceTo(ray) < 1e-3) { share = Math.max(share, zoom * across(q) / (eye.z - at.z)); } }
    share = Math.max(share, (vfx as unknown as { farSigns: { share: number }[] }).farSigns[0]?.share ?? 0); // (far off it goes to the layer over the picture)
    return { star: size(Stamp.Star), core: size(Stamp.Bead), glow: size(Stamp.Mist), share, low, decals: (scene.getObjectByName('Ink decals') as T.InstancedMesh).count };
  };
  /** His charge on the layer over the picture: px across, of a picture 720 high (0: none). */
  const over = (v: CharacterView) => { see(v); return (vfx as unknown as { charges: { size: number }[] }).charges[0]?.size ?? 0; };
  return { see, over };
}
/** How large a flat picture is, m: its width or height, whichever is more (its third axis is 1 whatever its size). */
const across = (m: T.Matrix4) => { const e = m.elements; return Math.max(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6])); };
/** The mean over a third of a second: its flicker taken out. */
const mean = (f: () => number) => { let s = 0; for (let i = 0; i < 20; i++) s += f(); return s / 20; };

describe('the light in the sorcerer\'s staff', () => {
  it('fills with his charge, stands still with it and falls back with it; no star until the spell is about to come', () => {
    const { see } = rig(), at = (castT: number) => ({ core: mean(() => see(him(-6, { castT })).core), glow: see(him(-6, { castT })).glow }); let was = at(0);
    for (const t of [0.25, 0.5, 0.75, 1]) { const now = at(t); expect(now.core).toBeGreaterThan(was.core); expect(now.glow).toBeGreaterThan(was.glow); was = now; } expect(at(0.5).core).toBeLessThan(was.core); expect(at(0.5).core).toBeCloseTo(at(0.5).core, 1);
    for (const z of [3, -2, -6]) { const far = z < 2; expect(see(him(z, { castT: 1 })).star).toBe(0); expect(see(him(z, { castT: 1 })).share).toBe(0); const now = see(him(z, { castT: 0.72, telegraph: 'fire' })); if (far) expect(now.share, 'the glint beside the ball').toBeGreaterThan(0.9 * OPEN); else expect(now.star, 'close by, the star in the crook').toBeGreaterThan(0.15); }
  });
  it('from 15 to 40 m too the light itself tells how far the charge is: a spark at first, four times as large when full; close by no larger than before', () => {
    const { see } = rig(), px = (d: number, castT: number) => { const m = mean(() => see(him(6 - d, { castT })).core); return 720 * m / 1.7 / (2 * d * Math.tan(Math.PI / 6)); }; // (its bright core in px of a picture 720 high)
    for (const d of [15, 20, 28]) { expect(px(d, 1), `${d} m, full`).toBeGreaterThan(12); expect(px(d, 0), `${d} m, empty`).toBeLessThan(0.3 * px(d, 1)); let was = 0; for (const t of [0, 0.2, 0.4, 0.6, 0.8, 1]) { const now = px(d, t); expect(now).toBeGreaterThan(was); was = now; } }
    expect(px(40, 1)).toBeGreaterThan(8); expect(mean(() => see(him(-2, { castT: 1 })).core) / 1.7).toBeLessThan(0.24);
  });
  it('from afar it burns on the layer over the picture too, where no ink line hides it: from 8 to 60 m calm, half and full differ at a glance there, full it is half again as wide as his crook, and close by there is none', () => {
    const { over } = rig(); for (const d of [8, 11, 13, 25, 40, 60]) { const at = (castT: number) => mean(() => over(him(6 - d, { castT }))); expect(at(1), `${d} m, full`).toBeGreaterThan(Math.max(13, 1.4 * 0.45 * 720 / (2 * d * Math.tan(Math.PI / 6)))); /* (his crook: 0.45 m) */ expect(at(0.15)).toBeLessThan(0.55 * at(0.5)); expect(at(0.5)).toBeLessThan(0.62 * at(1)); expect(at(0)).toBeGreaterThan(2); let was = 0; for (const t of [0, 0.25, 0.5, 0.75, 1]) { const now = at(t); expect(now).toBeGreaterThan(was + 0.6); was = now; } }
    for (const d of [2, 3.9]) expect(over(him(6 - d, { castT: 1 })), `${d} m`).toBe(0); expect(over(him(-20, { castT: 1, castPhase: 'release' }))).toBe(0); expect(rig(16 / 9, () => false).over(him(-20, { castT: 1 })), 'behind a wall').toBe(0);
  });
  it('distinguishes the storm at the crook and on the distant overlay without leaving a recharge light', () => {
    const { see, over } = rig();
    const cast = (z: number, castPattern: string) => him(z, { castPattern, telegraph: 'fire', castT: 0.8 });
    expect(mean(() => see(cast(3, 'fan')).core)).toBeGreaterThan(1.5 * mean(() => see(cast(3, 'bolts')).core));
    expect(mean(() => over(cast(-10, 'fan')))).toBeGreaterThan(1.5 * mean(() => over(cast(-10, 'bolts'))));
    expect(over(him(-10, { castPhase: undefined, castPattern: undefined }))).toBe(0);
  });
  it('is out as soon as he no longer charges: released, struck out of it, dead, hidden, or without his staff', () => {
    for (const o of [{ castPhase: 'release' }, { castPhase: undefined }, { hp: 0 }, { hidden: true }, { presence: 0 }, { anim: 'stagger', grounded: false }]) expect(staffLight(him(-6, { telegraph: 'fire', ...o })), JSON.stringify(o)).toBeNull();
    const { see } = rig(); expect(see(him(-6, { telegraph: 'fire' })).share).toBeGreaterThan(0); expect(see(him(-6, { telegraph: 'fire', castPhase: 'release' })).share).toBe(0); expect(see(him(-6, { telegraph: 'fire' }), false).core).toBe(0);
  });
  it('from its first frame on the star keeps its size on the screen from 24 to 60 m, on a wide screen and an upright phone', () => {
    for (const aspect of [16 / 9, 390 / 844]) { const { see } = rig(aspect); for (const d of [24, 30, 45, 60]) for (const castT of [0, 0.6, 1]) for (let i = 0; i < 20; i++) expect(see(him(6 - d, { castT, telegraph: 'fire' })).share, `${d} m, ${castT}`).toBeGreaterThan(0.83 * OPEN); }
  });
  it('far off it shows whenever he can be hit from there: the staff or he himself in sight past what is solid; behind a wall it does not', () => {
    const v = him(-54, { castT: 1, telegraph: 'fire' }); expect(rig(16 / 9, () => true).see(v).share).toBeGreaterThan(OPEN); expect(rig(16 / 9, () => false).see(v).share).toBe(0);
    expect(rig(16 / 9, to => to.y < 4.5).see(v).share).toBeGreaterThan(OPEN); // (his staff reaches into the wall beside him)
  });
  it('close by it stays small: never over him or the player, however near he hangs', () => {
    const { see } = rig(); for (const d of [2, 4, 8, 12]) for (let i = 0; i < 20; i++) { const v = see(him(6 - d, { castT: 1, telegraph: 'fire' })); expect(v.star, `${d} m`).toBeLessThan(0.95); expect(v.share, `${d} m`).toBeLessThan(0.3); expect(v.core).toBeLessThan(0.42 * Math.max(1, d / 9)); /* (never larger on the screen than at 9 m) */ }
  });
  it('lays nothing on the ground', () => { const { see } = rig(); for (const o of [{}, { telegraph: 'fire' }]) for (let i = 0; i < 30; i++) { const v = see(him(-6, { castT: 1, ...o })); expect(v.decals).toBe(0); expect(v.low).toBeGreaterThan(2); } });
  it('is his violet', () => { expect(F.edge.b).toBeGreaterThan(F.edge.r); expect(F.edge.r).toBeGreaterThan(F.edge.g); });
});
