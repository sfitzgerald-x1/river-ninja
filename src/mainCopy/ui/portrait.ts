// The power card's portrait: the real player model, in its own small WebGL view, playing the power he just claimed.
// A private scene with the game's own character renderer and ink VFX, driven by a scripted player view and the same
// events the game raises (abilityUsed, swipe, teleport, throw, projectileImpact), rendered into a small canvas the
// card draws. One for the session: built and warmed only behind the loading veil or while paused (the card's warm-up
// gate), and only rendered while a card is on screen. One view object, one views array, one projectile: nothing per frame.
import * as T from 'three';
import { type AbilityId, type CharacterView, type GameEvents, type ProjectileView } from '../core/contract';
import { EventBus } from '../core/events';
import { InkCharacterRenderer } from '../render/characters';
import { InkVfx } from '../render/vfx';

/** Pixel size of the portrait (the card's demo frame is 164 x 144). */
export const PORTRAIT_W = 246, PORTRAIT_H = 216;
/** Loop lengths per power (seconds). */
export const PORTRAIT_LOOP: Record<AbilityId, number> = { berserk: 3.4, fire: 3.0, phase: 3.6 };
const REHEARSAL: readonly AbilityId[] = ['berserk', 'fire', 'phase'];

const ME = 1;
const hero = (): CharacterView => ({
  id: ME, kind: 'player', pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, anim: 'idle', animTime: 0,
  animProgress: 0, comboIndex: 0, charge: 0, grounded: true, wallNormal: null, climbDir: null, height: 1.7, hp: 5, maxHp: 5,
  invulnerable: false, hitFlash: 0, awareness: 'unaware', hidden: false, aim: null, targetId: null,
});

/** What happens at a moment of a power's loop: the pose to show and the events to raise when it starts. */
export interface Beat { at: number; apply(v: CharacterView, t: number, p: Portrait): void }

export class Portrait {
  readonly canvas: HTMLCanvasElement;
  private renderer: T.WebGLRenderer;
  private scene = new T.Scene();
  private camera = new T.PerspectiveCamera(30, PORTRAIT_W / PORTRAIT_H, 0.1, 60);
  private cast = new InkCharacterRenderer();
  private vfx = new InkVfx();
  readonly bus = new EventBus<GameEvents>();
  readonly view = hero();
  private views: CharacterView[] = [this.view];
  readonly bolt: ProjectileView = { id: 900, kind: 'fireBolt', owner: 'player', pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, spin: 0, stuck: false };
  private bolts: ProjectileView[] = [];
  private noBolts: ProjectileView[] = [];
  private time = 0;
  /** The power playing, how far into its loop, and the last beat already raised this loop. */
  id: AbilityId | null = null; t = 0; private fired = -1;
  private ready = false;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = PORTRAIT_W; this.canvas.height = PORTRAIT_H;
    this.renderer = new T.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1); this.renderer.setSize(PORTRAIT_W, PORTRAIT_H, false);
    this.renderer.setClearColor(0x000000, 0);
    this.scene.add(new T.HemisphereLight(0xf4ecdc, 0x6b6458, 1.6));
    const sun = new T.DirectionalLight(0xfff6e8, 1.4); sun.position.set(3, 6, 4); this.scene.add(sun);
    this.camera.position.set(4.3, 1.75, 5.4); this.camera.lookAt(0.7, 0.9, 0);
    this.cast.init(this.scene); this.vfx.init(this.scene, this.camera);
    this.cast.attach(this.bus, () => this.time); this.vfx.attach(this.bus, () => this.time);
    const ready = this.cast.ready;
    if (!ready) { this.failed = true; return; }
    // The model's arrival only marks it loaded: building the player from it (the first sync) is a warm-up step, so it
    // waits for the loading veil or a pause like the rest, never landing between frames in play.
    ready.then(() => { this.loaded = true; }, () => { this.failed = true; }); // no model: the card goes on without its demo
  }
  /** The model failed to load (or the portrait broke): it will never draw; the card shows its text and seal. */
  failed = false;
  /** The model is in (not yet built into the player: see warmUp). */
  private loaded = false;

  /** Spreads the GPU's first-use cost over idle steps after startup, long before any card: once the model is in, one
   *  step starts a parallel compile of every material, then each step plays a tenth of a second of each demo in turn
   *  (so every pipeline its effects use is built here, not in a card's frames), and a last step lets the ink settle.
   *  True once warm. */
  warmed = false;
  private warmStage = 0;
  /** Waiting on the model or on the driver's parallel compile: nothing to do this frame. */
  get waiting() { return !this.failed && (!this.loaded || this.warmStage === 1); }
  private rehearsing = 0;
  private rehearsed = 0;
  warmUp(): boolean {
    if (this.warmed || !this.loaded || this.failed) return this.warmed;
    try {
      if (!this.ready) {
        // First sync a player before any event (the renderer needs the actor to exist to take its events).
        this.cast.sync(this.views, 0, this.time); this.ready = true;
        return false;
      }
      if (this.warmStage === 0) {
        this.warmStage = 1;
        this.compileAll().then(() => { this.warmStage = 2; }, () => { this.warmStage = 2; });
        return false;
      }
      if (this.warmStage === 1) return false; // the driver is still compiling, off the main thread where it can (see waiting)
      if (this.rehearsing < REHEARSAL.length) {
        const id = REHEARSAL[this.rehearsing];
        if (this.id !== id) { this.play(id); this.rehearsed = 0; }
        this.frame(0.1); this.rehearsed += 0.1;
        if (this.rehearsed >= PORTRAIT_LOOP[id]) this.rehearsing++;
        return false;
      }
      // Let the rehearsal's ink run out (no render), so a card's first frame starts clean.
      this.id = null; reset(this.view);
      for (let i = 0; i < 25; i++) { this.time += 0.1; this.cast.sync(this.views, 0.1, this.time); this.vfx.update(0.1, this.views, this.time, this.noBolts); }
      this.warmed = true;
    } catch { this.failed = true; }
    return this.warmed;
  }
  /** Compiles every material in the portrait's scene, the ink batches hidden while empty included (three skips
   *  invisible objects), and uploads their textures, so a card's first frames compile nothing. */
  private compileAll(): Promise<unknown> {
    const hidden: T.Object3D[] = [];
    this.scene.traverse(o => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    let done: Promise<unknown> = Promise.resolve();
    try {
      // compileAsync builds the programs now and resolves once the driver has finished them (in parallel where the
      // driver can), so making the hidden batches visible only for this call is enough.
      done = this.renderer.compileAsync(this.scene, this.camera);
      this.scene.traverse(o => {
        const m = (o as T.Mesh).material;
        for (const mat of Array.isArray(m) ? m : m ? [m] : []) {
          for (const v of Object.values(mat as unknown as Record<string, unknown>)) if (v instanceof T.Texture) this.renderer.initTexture(v);
          const u = (mat as T.ShaderMaterial).uniforms;
          if (u) for (const k in u) if (u[k].value instanceof T.Texture) this.renderer.initTexture(u[k].value);
        }
      });
    } finally { for (const o of hidden) o.visible = false; }
    return done;
  }
  /** Start (or restart) a power's loop. */
  play(id: AbilityId) { this.id = id; this.t = 0; this.fired = -1; this.edges = 0; this.bolts = this.noBolts; }

  /** Advance and render one frame; false while the model is still loading. */
  frame(dt: number): boolean {
    if (!this.ready || !this.id || this.failed) return false;
    dt = Math.min(Math.max(dt, 0), 0.1);
    this.time += dt; this.t += dt;
    const loop = PORTRAIT_LOOP[this.id];
    if (this.t >= loop) { this.t -= loop; this.fired = -1; this.edges = 0; this.bolts = this.noBolts; }
    const beats = SCRIPTS[this.id];
    for (let i = this.fired + 1; i < beats.length && beats[i].at <= this.t; i++) this.fired = i;
    // The pose of the latest beat reached (each beat's apply sets every field it owns; the rest stay as left).
    reset(this.view);
    for (let i = 0; i <= this.fired; i++) beats[i].apply(this.view, this.t - beats[i].at, this);
    this.cast.sync(this.views, dt, this.time);
    this.vfx.update(dt, this.views, this.time, this.bolts);
    this.renderer.render(this.scene, this.camera);
    return true;
  }

  /** Raise `fn` once per loop (`key` < 31 names the moment). */
  edge(key: number, fn: () => void) {
    if (this.edges & (1 << key)) return;
    this.edges |= 1 << key; fn();
  }
  private edges = 0;
  /** The bolt is drawn while it flies. */
  flying(on: boolean) { this.bolts = on ? this.inFlight : this.noBolts; }
  private inFlight: ProjectileView[] = [this.bolt];

  /** Everything it holds goes: the cast, the ink, the renderer and its WebGL context (released, not left to the GC). */
  dispose() {
    this.ready = false;
    this.cast.dispose(); this.vfx.dispose(); this.renderer.dispose();
    // Losing the context can block for a while on software GL (2.2 s on SwiftShader): do it when the page is idle,
    // never in the frame that closes the card.
    const renderer = this.renderer;
    const lose = () => renderer.forceContextLoss();
    const idle = (globalThis as { requestIdleCallback?: (fn: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (idle) idle(lose, { timeout: 2000 }); else setTimeout(lose, 0);
  }
}

function reset(v: CharacterView) {
  v.pos.x = 0; v.pos.y = 0; v.pos.z = 0; v.vel.x = v.vel.y = v.vel.z = 0;
  v.yaw = Math.PI / 2; v.anim = 'idle'; v.animTime = 0; v.animProgress = 0; v.comboIndex = 0; v.grounded = true; v.aim = null;
  v.berserk = undefined; v.phased = undefined; v.presence = undefined; v.attackPhase = undefined;
  v.motorAnim = undefined; v.motorAnimTime = undefined;
}

// ---- the loops ---------------------------------------------------------------------------------------------------
// Facing +X (yaw π/2): the camera sees him three-quarter from the front-right.

const dir = { x: 1, y: 0, z: 0 };
const at = (x: number, y = 0, z = 0) => ({ x, y, z });

const SCRIPTS: Record<AbilityId, Beat[]> = {
  // Berserk: the brace and ink eruption, the aura, then a few quick (double-speed) cuts.
  berserk: [
    { at: 0, apply: v => { v.anim = 'idle'; } },
    { at: 0.35, apply: (v, _t, p) => {
      v.berserk = true;
      p.edge(1, () => p.bus.emit('abilityUsed', { ownerId: ME, id: 'berserk', pos: at(0, 1, 0), dir }));
    } },
    ...[0, 1, 2, 3].map((n): Beat => ({ at: 1.3 + n * 0.3, apply: (v, t, p) => {
      v.berserk = true; v.anim = 'swipe'; v.comboIndex = n; v.animTime = t; v.animProgress = Math.min(1, t / 0.3);
      v.attackPhase = t < 0.08 ? 'startup' : t < 0.18 ? 'active' : 'recovery';
      p.edge(10 + n, () => p.bus.emit('swipe', { ownerId: ME, pos: at(0, 1.1, 0), dir, planeNormal: at(0, 1, 0), radius: 1.5, arc: 2.2, air: false, comboIndex: n } as GameEvents['swipe']));
    } })),
    { at: 2.5, apply: v => { v.berserk = true; v.anim = 'idle'; } },
  ],
  // Fire: the cast, the bolt flying out, and its burst.
  fire: [
    { at: 0, apply: v => { v.anim = 'idle'; } },
    { at: 0.35, apply: (v, t) => {
      v.anim = 'cast'; v.aim = dir; v.animTime = t; v.animProgress = Math.min(1, t / 0.7); v.motorAnim = 'idle'; v.motorAnimTime = t;
    } },
    { at: 1.05, apply: (v, t, p) => {
      v.anim = 'idle';
      p.edge(2, () => {
        p.bus.emit('abilityUsed', { ownerId: ME, id: 'fire', pos: at(0.55, 1.25, 0), dir });
        p.bus.emit('throw', { ownerId: ME, projectileId: p.bolt.id, pos: at(0.55, 1.25, 0), vel: at(14, 0, 0), kind: 'fireBolt' });
      });
      const k = Math.min(t, 0.2);
      p.bolt.pos.x = 0.55 + 14 * k; p.bolt.pos.y = 1.25; p.bolt.pos.z = 0; p.bolt.vel.x = 14;
      p.flying(t < 0.2);
      if (t >= 0.2) p.edge(3, () => p.bus.emit('projectileImpact', { projectileId: p.bolt.id, pos: at(3.35, 1, 0), normal: at(-1, 0, 0), onEntity: false, level: 2, radius: 1.8 }));
    } },
  ],
  // Phase: a hop (gone in ink, back further along), then standing still and fading to a ghost, then back.
  phase: [
    { at: 0, apply: v => { v.anim = 'idle'; v.pos.x = -1.2; } },
    { at: 0.45, apply: (v, t, p) => {
      p.edge(4, () => {
        p.bus.emit('abilityUsed', { ownerId: ME, id: 'phase', pos: at(-1.2, 1, 0), dir, to: at(1.2, 0, 0) });
        p.bus.emit('teleport', { actorId: ME, phase: 'vanish', from: at(-1.2, 0, 0), to: at(1.2, 0, 0), duration: 0.22 });
      });
      v.pos.x = -1.2; v.presence = 0; v.anim = 'jump'; v.grounded = false; v.animTime = t;
    } },
    { at: 0.67, apply: (v, t, p) => {
      p.edge(5, () => p.bus.emit('teleport', { actorId: ME, phase: 'appear', from: at(-1.2, 0, 0), to: at(1.2, 0, 0), duration: 0.22 }));
      v.pos.x = 1.2; v.anim = t < 0.25 ? 'land' : 'idle'; v.animTime = t; v.presence = 1;
    } },
    { at: 1.4, apply: (v, t) => { v.pos.x = 1.2; v.phased = true; v.presence = Math.max(0.15, 1 - t / 0.5); } },
    { at: 3.0, apply: (v, t) => { v.pos.x = 1.2; v.presence = Math.min(1, 0.15 + t / 0.3); } },
  ],
};

