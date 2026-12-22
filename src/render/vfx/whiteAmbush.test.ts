import * as T from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterView, GameEvents, HudView, Level, ScreenProjector } from '../../core/contract';
import { EventBus } from '../../core/events';
import { v3 } from '../../core/math';
import { InkHud } from '../../ui';
import { CueQueue } from '../../ui/cues';
import { InkVfx } from './index';
import { clearWhites, noteBodies, noteWhite, onlySilentTells, silent, silentAt, WHITE_AMBUSH } from './whiteAmbush';

afterEach(() => { WHITE_AMBUSH.on = false; clearWhites(); vi.unstubAllGlobals(); });

/** `court`: a white assassin that does not arrive in view (a palace court's); `plain`: an ordinary phantom of the road */
type Kind = 'white' | 'court' | 'plain' | 'red' | 'ghost' | 'echo';
/** One enemy's whole strike through the real InkVfx, frame by frame: how much is drawn in each batch, and every call on the
 *  2D overlay. `none`: the same enemy standing there, with no arrival and no strike. */
function strike(kind: Kind, z: number, on: boolean | ((frame: number) => boolean), none = false) {
  let calls = 0;
  const ctx = new Proxy({ canvas: {}, globalAlpha: 1, createRadialGradient: () => ({ addColorStop() {} }) } as Record<string, unknown>, {
    get(t, k) { return Reflect.get(t, k) ?? (() => { calls++; }); }, set(t, k, v) { t[k as string] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  vi.stubGlobal('Path2D', class {});
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }), querySelectorAll: () => [] });
  const bus = new EventBus<GameEvents>(), vfx = new InkVfx(), scene = new T.Scene(), camera = new T.PerspectiveCamera(60, 16 / 9, 0.1, 400);
  camera.position.set(0, 2, 0); camera.updateMatrixWorld(true);
  vfx.attach(bus); vfx.init(scene, camera);
  const v = new T.Vector3();
  const project: ScreenProjector = p => { v.set(p.x, p.y, p.z).project(camera); return { x: (v.x + 1) * 480, y: (1 - v.y) * 270, visible: v.z > -1 && v.z < 1 && Math.abs(v.x) <= 1.2 && Math.abs(v.y) <= 1.2 }; };
  const group = kind === 'ghost' ? 70 : 12;
  vfx.setLevel({ backdrop: {} as Level['backdrop'], spawns: { enemies: [
    { id: 5, groupId: group, class: kind === 'red' ? 'blade' : 'phantom' }, ...(kind === 'ghost' ? [{ id: 6, groupId: 70, boss: 'hollowRonin' }] : []),
  ] } as unknown as Level['spawns'] });
  bus.emit('runStart', {} as GameEvents['runStart']);
  const him = { id: 1, kind: 'player', pos: v3(0, 0, -6), vel: v3(0, 0, 0), yaw: 0, anim: 'idle', height: 1.7, hp: 5, maxHp: 5, grounded: true } as CharacterView;
  const frames: { world: number; overlay: number }[] = [];
  const batches = ['Ink ribbons', 'Ink stamps', 'Ink drops', 'Ink decals'].map(n => scene.getObjectByName(n) as T.InstancedMesh | undefined).filter(m => m);
  for (let i = 0; i < 60; i++) {
    WHITE_AMBUSH.on = typeof on === 'function' ? on(i) : on;
    const t = i / 60, at = v3(2, 0, z), tell = !none && i >= 2 && t - 2 / 60 < 0.8;
    const it = { id: 5, kind: 'ninja', ninjaClass: kind === 'red' ? 'blade' : 'phantom', ...(kind === 'echo' ? { summonedBy: 40 } : {}), ...(kind === 'white' ? { snowAssassin: true, arrivesInView: true } : kind === 'court' ? { snowAssassin: true } : {}), pos: at, vel: v3(0, 0, 0), yaw: 0,
      anim: 'idle', height: 1.7, hp: 3, maxHp: 3, grounded: true, ...(tell ? { telegraph: 'leap', strikeAim: { pos: v3(0, 0, -6), yaw: 0 } } : {}) } as CharacterView;
    if (i === 2 && !none) {
      bus.emit('hunt', { huntId: 1, state: 'started', awake: 1 } as GameEvents['hunt']);
      bus.emit('awareness', { enemyId: 5, level: 'alert', pos: at } as GameEvents['awareness']);
      bus.emit('teleport', { actorId: 5, phase: 'appear', from: at, to: at, duration: 0.5 });
      bus.emit('enemyTelegraph', { enemyId: 5, pos: at, kind: 'leap', duration: 0.8 });
      bus.emit('groundTell', { ownerId: 5, kind: 'chain', a: v3(-3, 0, -8), b: v3(3, 0, -8), halfWidth: 0.3, hurtHeight: 0.7, duration: 1.05, dangerStart: 0.8, tellId: 1, litEvent: true, startTime: t } as GameEvents['groundTell']);
    }
    vfx.update(1 / 60, [him, it], t);
    calls = 0; vfx.drawScreen(ctx, 960, 540, t, project);
    frames.push({ world: batches.reduce((n, m) => n + m!.count, 0), overlay: calls });
  }
  vfx.dispose();
  return frames;
}
/** The puff is the end of its 0.5 s arrival. */
const PUFF = 31;

describe('WHITE_AMBUSH: a white ninja\'s strike is never announced', () => {
  it('is off by default', () => { expect(WHITE_AMBUSH.on).toBe(false); });
  for (const [where, z] of [['in front of the camera', -11], ['behind the camera', 6]] as const) {
    it(`on, ${where}: up to its puff of ink every frame is exactly an empty scene's, on the ground, over it and on the overlay; the puff stays (where the camera sees it)`, () => {
      const empty = strike('white', z, true, true), hidden = strike('white', z, true), shown = strike('white', z, false);
      expect(hidden.slice(0, PUFF)).toEqual(empty.slice(0, PUFF));
      expect(hidden.map(f => f.overlay)).toEqual(empty.map(f => f.overlay)); // (nothing on the overlay at any time)
      if (z < 0) expect(Math.max(...hidden.slice(PUFF).map(f => f.world))).toBeGreaterThan(Math.max(...empty.slice(PUFF).map(f => f.world)) + 20);
      // (the same strike with it off does draw: the scene would catch a warning)
      expect(shown.slice(4, PUFF).every((f, i) => f.world > empty[i + 4].world && f.overlay > empty[i + 4].overlay)).toBe(true);
    });
  }
  it.each(['court', 'plain'] as const)('a phantom without `arrivesInView` (%s) keeps every warning with the switch on', kind => {
    for (const z of [-11, 6]) {
      const on = strike(kind, z, true), empty = strike(kind, z, true, true);
      expect(on).toEqual(strike(kind, z, false));
      expect(on.slice(4, PUFF).every((f, i) => f.world > empty[i + 4].world && f.overlay > empty[i + 4].overlay)).toBe(true);
    }
  });
  it.each(['red', 'ghost', 'echo'] as const)('changes nothing for a %s (a red ninja, a ghost of the Hollow Ronin\'s fight, a boss\'s echo)', kind => {
    for (const z of [-11, 6]) expect(strike(kind, z, true)).toEqual(strike(kind, z, false));
  });
  it('flipped on in the middle of a strike: the warning is gone on that frame', () => {
    const empty = strike('white', -11, true, true), flipped = strike('white', -11, i => i >= 15);
    expect(flipped[14].overlay).toBeGreaterThan(empty[14].overlay);
    expect(flipped.slice(15).map(f => f.overlay)).toEqual(empty.slice(15).map(f => f.overlay));
  });
  it('sets off no fight hint on the HUD ("tap to dodge"); any other enemy\'s does', () => {
    const bus = new EventBus<GameEvents>(), q = new CueQueue(), fighting = () => (q as unknown as { encounter: number }).encounter > 0; q.attach(bus);
    const tell = (enemyId: number) => { bus.emit('awareness', { enemyId, level: 'alert', pos: v3(0, 0, 0) } as GameEvents['awareness']); bus.emit('enemyTelegraph', { enemyId, pos: v3(0, 0, 0), kind: 'leap', duration: 0.8 }); };
    noteWhite(9, true); WHITE_AMBUSH.on = true;
    tell(9); expect(fighting()).toBe(false); tell(8); expect(fighting()).toBe(true);
  });
  it('the HUD\'s throw mark and its "tap to dodge" skip a white ninja, never a red one beside him', () => {
    const body = (id: number, x: number, telegraph?: string) => ({ id, kind: 'ninja', hp: 3, height: 1.7, pos: v3(x, 0, 0), telegraph }) as unknown as CharacterView;
    const chest = (x: number) => v3(x, 1.2, 0), q = new CueQueue();
    const offered = (views: CharacterView[]) => { noteBodies(views); (q as unknown as { collect(v: HudView, dt: number): void }).collect({ affordances: ['dodge', 'attack'] } as unknown as HudView, 0); return (q as unknown as { available: Set<string> }).available; };
    noteWhite(5, true); noteBodies([body(5, 0, 'leap'), body(6, 1.2)]);
    expect(silentAt(chest(0))).toBe(false); expect(onlySilentTells()).toBe(false); // (off: as before)
    expect(offered([body(5, 0, 'leap')]).has('dodge')).toBe(true);
    WHITE_AMBUSH.on = true; noteBodies([body(5, 0, 'leap'), body(6, 1.2)]);
    expect(silentAt(chest(0))).toBe(true); expect(silentAt(chest(1.2))).toBe(false); expect(silentAt(chest(9))).toBe(false);
    expect([...offered([body(5, 0, 'leap'), body(6, 1.2)])]).toEqual(['attack']);
    expect(offered([body(5, 0, 'leap'), body(6, 1.2, 'slash')]).has('dodge')).toBe(true);
  });
  it.each([[5, false], [6, true]] as const)('InkHud draws the throw mark on enemy %i: %s (5 is white, 6 red)', (id, drawn) => {
    let calls = 0;
    const c = new Proxy({} as Record<string, unknown>, { get: (t, k) => Reflect.get(t, k) ?? ((...a: unknown[]) => { calls++; return k === 'measureText' ? { width: 50 } : k === 'createLinearGradient' || k === 'createRadialGradient' ? { addColorStop() {} } : a[0]; }), set: (t, k, v) => { t[k as string] = v; return true; } }) as unknown as CanvasRenderingContext2D;
    const draw = (throwTarget: HudView['throwTarget']) => {
      const hud = new InkHud('test.whiteAmbush'); hud.attach(new EventBus<GameEvents>());
      const v = { hp: 5, maxHp: 5, shuriken: 3, shurikenMax: 5, charge: 0, boss: null, hidden: false, prompt: null, paused: false, dead: false, lockOn: null, throwTarget } as unknown as HudView;
      hud.update(1 / 60, v); calls = 0; hud.draw(c, 1280, 720, 1, () => ({ x: 640, y: 360, visible: true })); return calls;
    };
    noteWhite(5, true); WHITE_AMBUSH.on = true;
    noteBodies([5, 6].map(n => ({ id: n, kind: 'ninja', hp: 3, height: 1.7, pos: v3(n, 0, 0) }) as unknown as CharacterView));
    expect(draw(v3(id, 1.2, 0)) > draw(null)).toBe(drawn);
  });
  it('knows a white ninja by id only while it is one', () => {
    noteWhite(9, true); expect(silent(9)).toBe(false); WHITE_AMBUSH.on = true; expect(silent(9)).toBe(true); expect(silent(8)).toBe(false);
    noteWhite(9, false); expect(silent(9)).toBe(false);
  });
});
