// Instrument the REAL game without editing it: wrap the prototypes of the classes the game wires together (Loop, Sim,
// PhysicsWorld, the ink renderers, VFX, HUD, post) and the WebGLRenderer instance they draw with, BEFORE the game's
// entry module runs. Each wrapper adds its wall time to a Probe channel. Call `instrument()` once, then
// `await import('../game/main')`.
import type * as THREE from 'three';
import type { Actor, HitResult, Level } from '../core/contract';
import { DrawPrograms } from './programs';
import { ThirdPersonCamera, type FollowOptions } from '../core/camera';
import { Loop, type LoopHooks } from '../core/loop';
import { PhysicsWorld } from '../core/physics';
import { Sim } from '../core/sim';
import type { Vec3 } from '../core/math';
import { InkCharacterRenderer } from '../render/characters';
import { InkPost } from '../render/ink';
import { InkVfx } from '../render/vfx';
import { InkWorldRenderer } from '../render/world';
import { InkHud } from '../ui';
import { Probe, type Channel } from './probe';
import { countRekeys } from './rekeys';
import { describeError } from './window';

/** Hooks a scripted run installs: it drives the player before each fixed step and the camera before each follow. */
export interface Driver {
  /** Before each fixed step's INPUT SAMPLE (the game samples input before Sim.step): scripted key events sent here are
   *  read by that same step — never left latched for a step after the measurement closed. */
  beforeInput?(dt: number): void;
  beforeStep?(sim: Sim, dt: number): void;
  beforeFollow?(cam: ThirdPersonCamera, feet: Vec3, dt: number): FollowOptions | undefined;
  afterFrame?(frameMs: number): void;
}

export interface Captured {
  sim: Sim | null;
  player: Actor | null;
  camera: ThirdPersonCamera | null;
  renderer: THREE.WebGLRenderer | null;
  scene: THREE.Scene | null;
  three: THREE.PerspectiveCamera | null;
  post: InkPost | null;
  world: InkWorldRenderer | null;
  /** performance.now() when the player first stepped out of the ink swipe (the game is interactive) */
  spawnAt: number;
  /** performance.now() when the first frame rendered */
  firstFrameAt: number;
  /** performance.now() when the game module finished evaluating (level, sim, nav, renderers built) */
  bootedAt: number;
  /** InkWorldRenderer.init wall time (ms; the synchronous part — the forest streams in after) */
  worldInitMs?: number;
  /** the attack workload: the player's incoming hits LAND (hurt, knockback, the attacker's landed state) but can never
   *  kill (HP lifted for the hit, then set to max); `refill()` also tops HP up after hazards */
  invulnerable: boolean;
  /** HP back to max (when `invulnerable`; the driver calls it every step) */
  refill(): void;
  driver: Driver | null;
  /** a driver hook threw: it is detached (the game keeps running) and the error is reported here */
  driverError(e: unknown): void;
  /** Count program re-keys per material for a measurement window (src/perf/rekeys.ts): call the returned stop() in
   *  `finally`; drop the returned map once reported. */
  countRekeys(): () => Map<object, number>;
  /** called with the level just before the world renderer builds it (the stress generator adds decor here) */
  beforeWorldInit?: (level: Level) => void;
  /** after world.init (its scene built): the far-field costing adds its meshes here */
  afterWorldInit?: (level: Level, scene: THREE.Scene) => void;
  onDriverError?: (e: unknown) => void;
}

const now = () => performance.now();

type AnyFn = (this: unknown, ...a: unknown[]) => unknown;

function wrap(proto: object, name: string, probe: Probe, ch: Channel): void {
  const p = proto as Record<string, AnyFn>;
  const orig = p[name];
  if (typeof orig !== 'function') {
    console.warn(`[perf] cannot instrument ${name}: not a prototype method`);
    return;
  }
  p[name] = function (this: unknown, ...a: unknown[]) {
    const t0 = now();
    try {
      return orig.apply(this, a);
    } finally {
      probe.add(ch, now() - t0);
    }
  };
}

const PHYSICS = ['querySolids', 'isFree', 'groundHeight', 'zonesAt', 'inZone', 'waterAt', 'moveAndCollide', 'raycast', 'lineOfSight'];

export function instrument(probe: Probe): Captured {
  const cap: Captured = { countRekeys, world: null, post: null, sim: null, player: null, camera: null, renderer: null, scene: null, three: null, spawnAt: 0, firstFrameAt: 0, bootedAt: 0, invulnerable: false, refill: () => undefined, driver: null,
    driverError(e) {
      // never throws: it runs inside the game loop's frame, before the loop schedules its next one
      cap.driver = null;
      try {
        console.error('[perf] driver failed:', describeError(e));
      } catch {
        /* a console that cannot print it */
      }
      try {
        cap.onDriverError?.(e);
      } catch (inner) {
        try {
          console.error('[perf] driver-failure reporter threw:', describeError(inner));
        } catch {
          /* nothing left to report with */
        }
      }
    },
  };

  // --- the loop: frame boundaries, fixed steps, the render hook --------------------------------------------------
  let frameStart = -1;
  let lastFrameTs = -1;
  const origStart = Loop.prototype.start;
  Loop.prototype.start = function (this: Loop) {
    const self = this as unknown as { hooks: LoopHooks };
    const hooks = self.hooks;
    self.hooks = {
      step(dt) {
        const t0 = now();
        if (frameStart < 0) frameStart = t0;
        try {
          cap.driver?.beforeInput?.(dt);
        } catch (e) {
          cap.driverError(e); // (as for every driver hook: never escapes the game loop)
        }
        hooks.step(dt);
        probe.add('step', now() - t0);
        probe.add('steps', 1);
      },
      render(alpha, frameDt) {
        const t0 = now();
        if (frameStart < 0) frameStart = t0;
        hooks.render(alpha, frameDt);
        const t1 = now();
        if (!cap.firstFrameAt) cap.firstFrameAt = t1;
        probe.add('cpu', t1 - frameStart);
        frameStart = -1;
        // the rAF timestamp of this frame (shared by every rAF callback this frame): the interval the player sees
        const ts = (document.timeline?.currentTime as number | null) ?? t0;
        const frameMs = lastFrameTs < 0 ? 16.7 : ts - lastFrameTs;
        lastFrameTs = ts;
        probe.endFrame(frameMs, cap.renderer?.info as never);
        try {
          cap.driver?.afterFrame?.(frameMs);
        } catch (e) {
          cap.driverError(e); // never let a driver hook escape the game loop (it would stop scheduling frames)
        }
      },
    };
    return origStart.call(this);
  };

  // --- the sim: actors (player vs AI), the scripted driver ----------------------------------------------------------
  const wrapped = new WeakSet<object>();
  const origAdd = Sim.prototype.add;
  Sim.prototype.add = function (this: Sim, actor: Actor) {
    cap.sim = this;
    if (!wrapped.has(actor)) {
      wrapped.add(actor);
      const isPlayer = actor.faction === 'player';
      const ch: Channel = isPlayer ? 'player' : 'ai';
      const upd = actor.update.bind(actor);
      actor.update = (ctx) => {
        const t0 = now();
        try {
          upd(ctx);
        } finally {
          probe.add(ch, now() - t0);
        }
      };
      if (isPlayer && !cap.player) {
        cap.player = actor;
        const hit = actor.receiveHit.bind(actor);
        const health = (actor as { health?: { hp: number; max: number } }).health;
        cap.refill = () => {
          if (cap.invulnerable && health && health.hp > 0) health.hp = health.max;
        };
        actor.receiveHit = (h, c): HitResult => {
          if (!cap.invulnerable) return hit(h, c);
          if (!health) return { applied: false, damage: 0, killed: false }; // (no health to lift: evade, as before)
          // the hit lands as in play (hurt, knockback, mercy window; the attacker sees it land) but cannot kill
          health.hp = 1e9;
          try {
            return hit(h, c);
          } finally {
            health.hp = health.max;
          }
        };
      }
    }
    return origAdd.call(this, actor);
  };
  const origStep = Sim.prototype.step;
  Sim.prototype.step = function (this: Sim, input, dt) {
    cap.sim = this;
    try {
      cap.driver?.beforeStep?.(this, dt);
    } catch (e) {
      cap.driverError(e);
    }
    return origStep.call(this, input, dt);
  };

  // --- physics: outermost query calls only (queries call each other) -----------------------------------------------
  let depth = 0;
  const pp = PhysicsWorld.prototype as unknown as Record<string, AnyFn>;
  for (const name of PHYSICS) {
    const orig = pp[name];
    if (typeof orig !== 'function') continue;
    pp[name] = function (this: unknown, ...a: unknown[]) {
      if (depth++ > 0) {
        try {
          return orig.apply(this, a);
        } finally {
          depth--;
        }
      }
      const t0 = now();
      try {
        return orig.apply(this, a);
      } finally {
        depth--;
        probe.add('physics', now() - t0);
      }
    };
  }

  // --- the camera: capture it, let a driver steer it ---------------------------------------------------------------
  const origFollow = ThirdPersonCamera.prototype.follow;
  ThirdPersonCamera.prototype.follow = function (this: ThirdPersonCamera, feet, dt, physics, opts) {
    cap.camera = this;
    let o: FollowOptions | undefined;
    try {
      o = cap.driver?.beforeFollow?.(this, feet, dt);
    } catch (e) {
      cap.driverError(e);
    }
    return origFollow.call(this, feet, dt, physics, o ?? opts);
  };

  // --- renderers ---------------------------------------------------------------------------------------------------
  const cp = InkCharacterRenderer.prototype as unknown as object;
  wrap(cp, 'sync', probe, 'chars');
  wrap(cp, 'syncProjectiles', probe, 'chars');
  wrap(InkVfx.prototype, 'update', probe, 'vfx');
  wrap(InkVfx.prototype, 'drawScreen', probe, 'vfx');
  wrap(InkHud.prototype, 'update', probe, 'hud');
  wrap(InkHud.prototype, 'draw', probe, 'hud');
  wrap(InkWorldRenderer.prototype, 'update', probe, 'world');

  // post.render = the scene render + the post passes; the scene part is subtracted below
  let sceneInPost = 0;
  const origPost = InkPost.prototype.render;
  // GPU time: by default ONE timer query spans the whole post render (the scene + every post pass) and lands in gpuScene,
  // and no other query opens in the frame (pond reflection passes, rendered during world.update, are not in GPU time). On ANGLE / Metal, summing one query per
  // renderer.render() call over-counts (≈ 1.4 ms on the journey, more with each extra pass), so a build with one more
  // post pass read ≈ 1 ms slower than it was (the cane trial, 2026-12-21). `&gpuspan=0`: the old per-call split
  // (gpuScene = the scene render, gpuPost = the other render calls), for comparison only.
  const gpuSpan = typeof location === 'undefined' || new URLSearchParams(location.search).get('gpuspan') !== '0';
  InkPost.prototype.render = function (this: InkPost, ...a: Parameters<InkPost['render']>) {
    sceneInPost = 0;
    cap.post = this;
    const t0 = now();
    if (gpuSpan) probe.gpuSpan('gpuScene', () => origPost.apply(this, a));
    else origPost.apply(this, a);
    probe.add('post', now() - t0 - sceneInPost);
  };

  // WebGLRenderer methods are per-instance (assigned in its constructor): patch the instance the world renderer gets
  const origInit = InkWorldRenderer.prototype.init;
  InkWorldRenderer.prototype.init = function (this: InkWorldRenderer, level, scene, renderer, events) {
    cap.scene = scene;
    cap.world = this;
    if (cap.renderer !== renderer) instrumentRenderer(renderer);
    cap.beforeWorldInit?.(level);
    const t0 = now();
    origInit.call(this, level, scene, renderer, events);
    cap.worldInitMs = now() - t0;
    probe.note(`world.init ${cap.worldInitMs.toFixed(0)} ms`);
    cap.afterWorldInit?.(level, scene);
  };

  const drawPrograms = new DrawPrograms();
  function instrumentRenderer(renderer: THREE.WebGLRenderer): void {
    cap.renderer = renderer;
    probe.attachGl(renderer.getContext() as WebGL2RenderingContext);
    // the draw that created a program (shadow passes included: they draw through renderBufferDirect with the real
    // object and its depth material), so a mid-run compile names its object even when no scene material owns it
    const rbd = renderer.renderBufferDirect.bind(renderer);
    const props = (renderer as unknown as { properties: { get(o: object): { currentProgram?: unknown } } }).properties;
    renderer.renderBufferDirect = ((cam: THREE.Camera, sc: THREE.Scene | null, geometry: THREE.BufferGeometry, material: THREE.Material, object: THREE.Object3D, group: unknown) => {
      rbd(cam, sc as never, geometry, material, object, group as never);
      // the program this draw used: recorded (key + object together) the first time any draw uses it
      drawPrograms.afterDraw(props.get(material).currentProgram, () => {
        const path: string[] = [];
        for (let p: THREE.Object3D | null = object; p && path.length < 3; p = p.parent) path.unshift(p.name || p.type);
        const im = object as THREE.InstancedMesh;
        return `${path.join('>')} [${material.type}${sc ? '' : ', shadow pass'}]${im.isInstancedMesh ? ` instanced×${im.count}` : ''}`;
      });
    }) as typeof renderer.renderBufferDirect;
    const render = renderer.render.bind(renderer);
    renderer.render = (scene: THREE.Object3D, camera: THREE.Camera) => {
      drawPrograms.beginRender(renderer.info.programs ?? []);
      const main = scene === cap.scene;
      if (main) cap.three = camera as THREE.PerspectiveCamera;
      // per-call GPU queries only with &gpuspan=0; by default the post span times the frame, and the render calls outside
      // it (pond reflections during world.update) are EXCLUDED from GPU time by design: a second query per frame is what
      // over-counts on ANGLE / Metal. Their draws still count in calls / tris.
      const t0 = now();
      if (gpuSpan) render(scene, camera);
      else probe.gpuSpan(main ? 'gpuScene' : 'gpuPost', () => render(scene, camera));
      const dt = now() - t0;
      if (drawPrograms.created().length) attributePrograms(renderer, scene, dt);
      drawPrograms.prune(renderer.info.programs ?? []);
      if (main) {
        probe.add('scene', dt);
        sceneInPost += dt;
      }
      probe.add('calls', renderer.info.render.calls);
      probe.add('tris', renderer.info.render.triangles);
    };
    const sm = renderer.shadowMap as unknown as { render: AnyFn };
    const shadow = sm.render;
    sm.render = function (this: unknown, ...a: unknown[]) {
      const t0 = now();
      try {
        return shadow.apply(this, a);
      } finally {
        probe.add('shadow', now() - t0);
      }
    };
  }

  /** Which scene objects the programs compiled during this render call are for (a first-use compile's culprit). */
  function attributePrograms(renderer: THREE.WebGLRenderer, scene: THREE.Object3D, ms: number): void {
    const created = drawPrograms.created();
    const fresh = new Set(drawPrograms.createdPrograms());
    const props = (renderer as unknown as { properties: { get(o: object): { currentProgram?: unknown; programs?: Map<string, unknown> } } }).properties;
    const hits = new Map<string, number>();
    const why = new Set<string>();
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        if (!fresh.has(props.get(mat).currentProgram as never)) continue;
        const path: string[] = [];
        for (let p: THREE.Object3D | null = o; p && p !== scene; p = p.parent) path.unshift(p.name || p.type);
        const k = `${path.slice(-3).join('>')} [${mat.type}${mat.name ? ':' + mat.name : ''}]`;
        hits.set(k, (hits.get(k) ?? 0) + 1);
        // a material that already had a program got a NEW variant: which program parameters changed?
        const pp = props.get(mat);
        if (pp.programs && pp.programs.size > 1 && why.size < 6) {
          const cur = (pp.currentProgram as { cacheKey?: string }).cacheKey ?? '';
          const diffs: string[] = [];
          for (const key of pp.programs.keys()) {
            if (key === cur) continue;
            const a = key.split(',');
            const b = cur.split(',');
            const d: string[] = [];
            for (let i = 0; i < Math.max(a.length, b.length) && d.length < 4; i++) if (a[i] !== b[i]) d.push(`#${i} ${String(a[i]).slice(0, 24)}→${String(b[i]).slice(0, 24)}`);
            diffs.push(d.join(' '));
          }
          why.add(`${k} (${pp.programs.size} variants): ${diffs.join(' / ')}`);
        }
      }
    });
    const list = [...hits].map(([k, n]) => (n > 1 ? `${k} ×${n}` : k));
    const other = fresh.size - hits.size;
    probe.events.push({
      frame: probe.frame,
      t: now(),
      kind: 'program',
      detail: `compiled in a ${ms.toFixed(0)} ms render: ${list.slice(0, 8).join('; ') || '—'}${other > 0 ? ` (+${other} not on a scene material: shadow depth / internal)` : ''}${why.size ? ` | VARIANTS (key fields old→new): ${[...why].join(' ; ')}` : ''} | DRAWN FOR: ${created.slice(0, 8).map((c) => `${c.object} → ${c.label}`).join(' ; ')} ${probe.where}`,
      ms,
      created: created.map((c) => ({ key: c.key, label: c.label, object: c.object })),
    });
  }

  return cap;
}
