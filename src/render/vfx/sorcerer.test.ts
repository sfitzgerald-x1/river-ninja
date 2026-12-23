import * as T from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterView, FireZoneView, GameEvents, ProjectileView } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { InkVfx } from './index';
import { Stamp } from './ink';
import { FLAMES, flameOf, handFlame, isTumbling, palmOf } from './sorcerer';

afterEach(() => vi.unstubAllGlobals());
const him = (o: Record<string, unknown> = {}) => ({ id: 5, kind: 'ninja', ninjaClass: 'sorcerer', pos: v3(0, 1.5, -6), vel: v3(0, 0, 0), yaw: 0, anim: 'levitate', height: 1.75, hp: 3, maxHp: 3, ...o }) as unknown as CharacterView;

/** The real InkVfx, and every colour in its batches this frame. */
function rig(palette?: string) {
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) }) as unknown as CanvasRenderingContext2D;
  vi.stubGlobal('Path2D', class {}); vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400);
  camera.position.set(0, 2, 2); camera.updateMatrixWorld(true); if (palette) scene.userData.sorcererPalette = palette;
  vfx.attach(bus); vfx.init(scene, camera);
  const count = (color: T.Color) => ['Ink ribbons', 'Ink stamps', 'Ink drops', 'Ink decals'].reduce((n, name) => {
    const m = scene.getObjectByName(name) as T.InstancedMesh | undefined; if (!m?.instanceColor) return n;
    for (let i = 0; i < m.count; i++) if (Math.abs(m.instanceColor.getX(i) - color.r) + Math.abs(m.instanceColor.getY(i) - color.g) + Math.abs(m.instanceColor.getZ(i) - color.b) < 1e-4) n++;
    return n;
  }, 0);
  const player = { id: 1, kind: 'player', pos: v3(0, 0, 0), vel: v3(0, 0, 0), yaw: 0, anim: 'idle', height: 1.7, hp: 5, maxHp: 5, grounded: true } as CharacterView;
  let t = 0;
  const frame = (views: CharacterView[] = [], shots: ProjectileView[] = [], zones?: FireZoneView[]) => { t += 1 / 60; vfx.update(1 / 60, [player, ...views], t, shots, zones); };
  /** What burns on the ground (lowFire.ts): how many flames, how many of them his, and the colours his are drawn in. */
  const low = () => { const m = scene.getObjectByName('Low fire') as T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>, n = m.visible ? m.geometry.instanceCount : 0, a = m.geometry.getAttribute('aShape'), f = m.geometry.getAttribute('aFoot'); return { n, his: Array.from({ length: n }, (_, i) => a.getW(i)).filter(Boolean).length, at: Array.from({ length: n }, (_, i) => ({ x: f.getX(i), z: f.getZ(i) })), u: m.material.uniforms }; };
  /** The small flames standing on the ground this frame, in one colour. */
  const small = (color: T.Color, x = 0, z = 0, R = 99) => { const m = scene.getObjectByName('Ink stamps') as T.InstancedMesh, tile = m.geometry.getAttribute('params'), q = new T.Matrix4(), out: { x: number; z: number }[] = []; for (let i = 0; i < m.count; i++) { if (tile.getY(i) !== Stamp.Bead || Math.abs(m.instanceColor!.getX(i) - color.r) + Math.abs(m.instanceColor!.getY(i) - color.g) + Math.abs(m.instanceColor!.getZ(i) - color.b) > 1e-4) continue; m.getMatrixAt(i, q); const [px, py, pz] = [q.elements[12], q.elements[13], q.elements[14]]; if (py < 1 && Math.hypot(px - x, pz - z) < R) out.push({ x: px, z: pz }); } return out; };
  return { bus, vfx, scene, count, frame, low, small };
}
const ring = (ownerId: number, x: number, z = -6) => ({ ownerId, kind: 'fireRing', a: v3(x, 0, z), radius: 2.2, halfWidth: 0.7, duration: 1.7, dangerStart: 1.2, tellId: 1, litEvent: true, hurtHeight: 0.6 }) as GameEvents['groundTell'];
const CRIMSON = new T.Color('#a3241a'), LINE_RED = new T.Color('#e3310b'), HER_GOLD = new T.Color('#ffbd42');
const WARM = ['#ff6721', '#ffbd42', '#ffce59', '#ff8121', '#d21e0a', '#e3310b'].map(c => new T.Color(c));
const SCARLET = new T.Color('#d21e0a'), HER_ORANGE = new T.Color('#ff6721');

describe('the sorcerer\'s fire', () => {
  it('his four flames are nobody else\'s: far from every orange, red and gold, and from the Ronin\'s pale blues', () => {
    const taken = ['#d21e0a', '#ff6721', '#ffce59', '#ff8121', '#ff3d12', '#e3310b', '#ffbd42', '#b8e6f2', '#69dafa', '#62e4ff'].map(c => new T.Color(c));
    for (const [name, f] of Object.entries(FLAMES)) for (const c of [f.edge, f.body]) for (const o of taken)
      expect(Math.hypot(c.r - o.r, c.g - o.g, c.b - o.b), `${name} against #${o.getHexString()}`).toBeGreaterThan(0.35);
  });
  it('wears the palette Characters publishes; the chosen black and violet until it does, or for a name it does not know', () => {
    const s = new T.Scene(); expect(flameOf(s)).toBe(FLAMES.ochre); expect(flameOf(undefined)).toBe(FLAMES.ochre);
    s.userData.sorcererPalette = 'mulberry'; expect(flameOf(s)).toBe(FLAMES.mulberry); s.userData.sorcererPalette = 'pink'; expect(flameOf(s)).toBe(FLAMES.ochre);
  });
  it('the flame in his hand grows through the charge, goes with the release, and is out while he is struck, open to a blow or dead', () => {
    const at = (castPhase: string, castT: number) => handFlame(him({ castPhase, castT }));
    const grow = [handFlame(him()), at('charge', 0), at('charge', 0.3), at('charge', 0.7), at('charge', 1)];
    for (let i = 1; i < grow.length; i++) expect(grow[i]).toBeGreaterThan(grow[i - 1]);
    expect(at('charge', 1)).toBe(1); expect(at('release', 1)).toBeCloseTo(handFlame(him()), 9);
    for (const o of [{ hp: 0 }, { presence: 0 }, { anim: 'hurt' }, { anim: 'stagger' }, { exposed: true }]) expect(handFlame(him(o)), JSON.stringify(o)).toBe(0);
  });
  it('sits just over his own published palm; beside him before one is published', () => {
    const s = new T.Scene(), out = new T.Vector3(); s.userData.sorcererPalms = new Map([[5, v3(1, 2, 3)]]);
    expect(palmOf(s, him(), out).toArray()).toEqual([1, 2.12, 3]);
    s.userData.sorcererPalms = new Map(); palmOf(s, him(), out); expect(Math.hypot(out.x, out.z + 6)).toBeLessThan(0.7); expect(out.y).toBeGreaterThan(2);
  });
  it.each(['plum', 'teal', 'mulberry', 'ochre'] as const)('%s: his hand, his bolts and his patch burn in it, never in the Empress\'s orange', palette => {
    const { bus, count, frame, low } = rig(palette), f = FLAMES[palette];
    frame([him({ castPhase: 'charge', castT: 1 })]); expect(count(f.body)).toBeGreaterThan(0); expect(count(f.heart)).toBeGreaterThan(0);
    frame([him({ hp: 0 })]); const cold = count(f.body); expect(cold).toBe(0);
    bus.emit('throw', { ownerId: 5, projectileId: 90, pos: v3(0, 1, -5), vel: v3(0, 0, 14), kind: 'fireBolt' });
    const shot = { id: 90, kind: 'fireBolt', owner: 'enemy', pos: v3(0, 1, -4), vel: v3(0, 0, 14) } as unknown as ProjectileView;
    frame([him({ hp: 0 })], [shot]); expect(count(f.body)).toBeGreaterThan(0); expect(count(HER_ORANGE)).toBe(0);
    bus.emit('fireZone', { id: 70, ownerId: 5, faction: 'enemy', pos: v3(1, 0, -4), radius: 0.75, duration: 2.5 } as GameEvents['fireZone']);
    const zone = { id: 70, pos: v3(1, 0, -4), radius: 0.75, duration: 2.5, age: 0.2, faction: 'enemy' } as FireZoneView;
    const his = () => { const l = low(); expect(l.n).toBeGreaterThan(8); expect(l.his).toBe(l.n); expect(l.u.uEdge.value.equals(f.edge)).toBe(true); expect(l.u.uBody.value.equals(f.body)).toBe(true); for (const c of [...WARM, SCARLET]) expect(count(c), c.getHexString()).toBe(0); };
    frame([him({ hp: 0 })], [], [zone]); his();
    // He dies while it burns, and leaves the scene: it is still his.
    for (let i = 0; i < 40; i++) frame([], [], [{ ...zone, age: 0.3 + i / 60 }]);
    his();
  });
  it('his ring: small flames in his colours over the whole disc it will burn, none past it; lit, it burns in them; no red and no orange, before or after', () => {
    for (const palette of ['mulberry', 'ochre'] as const) {
      const { bus, count, frame, low, small } = rig(palette), f = FLAMES[palette], v = him({ castPhase: 'release', castT: 1, castPattern: 'ring' }), none = () => { for (const c of [...WARM, SCARLET, CRIMSON, LINE_RED, HER_GOLD]) expect(count(c), c.getHexString()).toBe(0); };
      frame([v]); bus.emit('groundTell', { ...ring(5, 3), radius: 2, reach: Array.from({ length: 96 }, () => 2) } as GameEvents['groundTell']);
      for (let i = 0; i < 60; i++) { frame([v]); const at = [...small(f.small, 3, -6, 6), ...small(f.spark, 3, -6, 6)]; expect(at.length, `frame ${i}`).toBeGreaterThan(20); for (const q of at) expect(Math.hypot(q.x - 3, q.z + 6)).toBeLessThan(2.05); expect(low().n).toBe(0); none();
        if (i % 20 === 0) for (let r = 0; r <= 1.9; r += 0.3) for (let k = 0; k < 16; k++) { const x = 3 + r * Math.cos(k * Math.PI / 8), z = -6 + r * Math.sin(k * Math.PI / 8); expect(Math.min(...at.map(q => Math.hypot(q.x - x, q.z - z))), `frame ${i}, ${r.toFixed(1)} m`).toBeLessThan(1.1); } }
      bus.emit('groundTellLit', { ownerId: 5, tellId: 1 }); frame([v]); frame([v]); const l = low(); expect(l.n).toBeGreaterThan(40); expect(l.his).toBe(l.n); for (const q of l.at) expect(Math.hypot(q.x - 3, q.z + 6)).toBeLessThan(2); none();
    }
  });
  it('a bolt of his that will leave a fire: small flames where it will land from the moment it is thrown, then his patch in the same places; cut, they go out', () => {
    const f = FLAMES.ochre, disc = { ownerId: 5, kind: 'fireDisc', tellId: 8, litEvent: true, a: v3(2, 0, -5), radius: 0.75, dangerStart: 0.5, duration: 0.5, hurtHeight: 0.6 } as GameEvents['groundTell'], v = him({ hp: 3 });
    for (const cut of [false, true]) {
      const { bus, frame, low, small } = rig(), there = () => [...small(f.small, 2, -5, 3), ...small(f.spark, 2, -5, 3)]; frame([v]); expect(there()).toHaveLength(0);
      bus.emit('groundTell', disc); frame([v]); expect(there().length).toBeGreaterThan(4); for (let i = 0; i < 20; i++) { frame([v]); for (const q of there()) expect(Math.hypot(q.x - 2, q.z + 5)).toBeLessThan(0.76); expect(low().n).toBe(0); }
      if (cut) { bus.emit('groundTellCancel', { ownerId: 5, tellId: 8 }); for (let i = 0; i < 14; i++) frame([v]); expect(there()).toHaveLength(0); expect(low().n).toBe(0); continue; }
      bus.emit('groundTellLit', { ownerId: 5, tellId: 8 }); bus.emit('fireZone', { id: 80, ownerId: 5, faction: 'enemy', pos: v3(2, 0, -5), radius: 0.75, duration: 2.5, dangerStart: 0.5, hurtHeight: 0.6 } as GameEvents['fireZone']); bus.emit('groundTellEnd', { ownerId: 5, tellId: 8 });
      frame([v]); expect(there().length).toBeGreaterThan(4); expect(low().n).toBe(0); for (let i = 0; i < 32; i++) frame([v]); expect(there()).toHaveLength(0); const l = low(); expect(l.n).toBeGreaterThan(8); expect(l.his).toBe(l.n);
    }
  });
  it('the same for anyone else\'s thrown fire, in the fire\'s own colours; it goes out by itself if nothing is ever heard of it', () => {
    const { bus, frame, small, low } = rig(), boss = { ...him({ id: 3 }), kind: 'shogun', ninjaClass: undefined, boss: 'shogun' } as unknown as CharacterView, spark = new T.Color('#ffce59'), there = () => small(spark, 2, -5, 3).length; frame([boss]);
    bus.emit('groundTell', { ownerId: 3, kind: 'fireDisc', tellId: 1, litEvent: true, a: v3(2, 0, -5), radius: 2.2, dangerStart: 0.3, duration: 0.3 } as GameEvents['groundTell']); frame([boss]); expect(there()).toBeGreaterThan(12); expect(small(FLAMES.ochre.small, 2, -5, 3)).toHaveLength(0);
    for (let i = 0; i < 48; i++) frame([boss]); expect(there()).toBe(0); expect(low().n).toBe(0);
  });
  it('his wind-up glints in his violet, never in the fire orange', () => {
    const { bus, count, frame } = rig(), v = him({ castPhase: 'charge', castT: 0.5, telegraph: 'fire', grounded: false }); frame([v]); const calm = count(FLAMES.ochre.spark);
    bus.emit('enemyTelegraph', { enemyId: 5, pos: v.pos, kind: 'fire', duration: 1.2 }); for (let i = 0; i < 20; i++) frame([v]);
    expect(count(FLAMES.ochre.spark)).toBeGreaterThan(calm); for (const c of WARM) expect(count(c), c.getHexString()).toBe(0);
  });
  it('seven casters at once: every ring is warned and every ring is lit; the pool never takes a live one', () => {
    const { bus, vfx, scene, frame, low } = rig(), all = Array.from({ length: 7 }, (_, i) => him({ id: 20 + i, pos: v3(6 * i - 18, 1.5, -14) }));
    const live = () => (vfx as unknown as { warnings: { remaining: number; owner: number }[] }).warnings.filter(w => w.remaining > 0).map(w => w.owner).sort();
    frame(all); for (const v of all) bus.emit('groundTell', ring(v.id, v.pos.x, -14)); const ink = scene.getObjectByName('Ink stamps') as T.InstancedMesh; for (let i = 0; i < 70; i++) { frame(all); expect(ink.count, `frame ${i}`).toBeLessThan(ink.instanceMatrix.count); }
    expect(live()).toEqual(all.map(v => v.id));
    for (const v of all) bus.emit('groundTellLit', { ownerId: v.id, tellId: 1 }); frame(all); frame(all);
    expect(live()).toEqual(all.map(v => v.id)); expect(low().n).toBeGreaterThan(7 * 40); expect(low().n).toBeLessThan(1500);
    const stamps = scene.getObjectByName('Ink stamps') as T.InstancedMesh; // (and none of their strokes were cut off)
    expect(stamps.count).toBeLessThan(stamps.instanceMatrix.count);
  });
  it('struck in the air: his flame bursts once and ink whirls round him; the whirl ends with it, and the flame comes back', () => {
    const { bus, scene, count, frame } = rig(), f = FLAMES.ochre, ribbons = () => (scene.getObjectByName('Ink ribbons') as T.InstancedMesh).count;
    frame([him({ castPhase: 'charge', castT: 0.6 })]); const calm = ribbons(); expect(count(f.heart)).toBeGreaterThan(0); expect(count(f.spark)).toBe(0);
    const hurt = him({ anim: 'hurt', grounded: false }); expect(isTumbling(hurt)).toBe(true);
    bus.emit('enemyTelegraph', { enemyId: 5, pos: v3(0, 1.5, -6), kind: 'fire', duration: 0 }); frame([hurt]);
    expect(count(f.heart)).toBe(0); expect(ribbons()).toBe(calm + 6); const burst = count(f.spark); expect(burst).toBeGreaterThan(10);
    frame([hurt]); expect(count(f.spark)).toBeLessThanOrEqual(burst); // (one burst, not one a frame)
    frame([him()]); expect(ribbons()).toBe(calm); expect(count(f.heart)).toBeGreaterThan(0);
    expect(isTumbling(him({ anim: 'hurt', grounded: true }))).toBe(false); expect(isTumbling(him({ anim: 'hurt', grounded: false, hp: 0 }))).toBe(false);
    // A light blow while he charges only sets him back: no whirl, and his fire stays; a heavy one throws him out of it.
    const light = him({ anim: 'hurt', grounded: false, castPhase: 'charge', castT: 0.6 }); expect(isTumbling(light)).toBe(false); expect(handFlame(light)).toBe(handFlame(him({ castPhase: 'charge', castT: 0.6 }))); expect(handFlame(light)).toBeGreaterThan(0);
    const heavy = him({ anim: 'stagger', grounded: false, castPhase: undefined }); expect(isTumbling(heavy)).toBe(true); expect(handFlame(heavy)).toBe(0);
  });
  it('killed in the air: his fire goes out, and he lands in one puff of dust', () => {
    const { scene, count, frame } = rig(), all = () => ['Ink stamps', 'Ink drops', 'Ink ribbons'].reduce((n, m) => n + (scene.getObjectByName(m) as T.InstancedMesh).count, 0);
    frame([him({ grounded: false })]); frame([him({ grounded: false, hp: 0 })]); expect(count(FLAMES.ochre.heart)).toBe(0); const falling = all();
    const down = him({ grounded: true, hp: 0 }); frame([down]); const puff = all(); expect(puff).toBeGreaterThan(falling + 10);
    for (let i = 0; i < 5; i++) frame([down]); expect(all()).toBeLessThanOrEqual(puff);
  });
  it.each([['deep water: a splash', 0.8, 0, true], ['water too shallow to float him: dust', 0.25, 0, false], ['a deck over deep water: dust', 0.8, 3, false], ['dry ground: dust', NaN, 0, false]])('killed over %s', (_, depth, over, wet) => {
    const { vfx, scene, frame } = rig(), all = () => ['Ink stamps', 'Ink drops', 'Ink ribbons'].reduce((n, m) => n + (scene.getObjectByName(m) as T.InstancedMesh).count, 0);
    vfx.setPhysics({ waterAt: () => (depth === depth ? { surfaceY: 0, depth } : null), querySolids: () => [], groundHeight: () => ({ y: over, solid: null }) } as never);
    frame([him({ grounded: false })]); frame([him({ grounded: false, hp: 0 })]); const falling = all();
    frame([him({ grounded: true, hp: 0, pos: v3(0, over, -6) })]); const marks = all() - falling; if (wet) expect(marks).toBeGreaterThan(130); else { expect(marks).toBeGreaterThan(10); expect(marks).toBeLessThan(60); }
  });
  it('anyone else\'s bolt and patch keep the fire\'s own colours', () => {
    const { bus, count, frame, low } = rig('plum'), red = { ...him({ id: 6 }), ninjaClass: 'blade' } as CharacterView;
    frame([red]); bus.emit('throw', { ownerId: 6, projectileId: 91, pos: v3(0, 1, -5), vel: v3(0, 0, 14), kind: 'fireBolt' });
    bus.emit('fireZone', { id: 71, ownerId: 6, faction: 'enemy', pos: v3(1, 0, -4), radius: 0.75, duration: 2.5 } as GameEvents['fireZone']);
    frame([red], [{ id: 91, kind: 'fireBolt', owner: 'enemy', pos: v3(0, 1, -4), vel: v3(0, 0, 14) } as unknown as ProjectileView], [{ id: 71, pos: v3(1, 0, -4), radius: 0.75, duration: 2.5, age: 0.2, faction: 'enemy' } as FireZoneView]);
    expect(count(FLAMES.plum.body)).toBe(0); expect(count(HER_ORANGE)).toBeGreaterThan(0); expect(low().n).toBeGreaterThan(8); expect(low().his).toBe(0);
  });
});
