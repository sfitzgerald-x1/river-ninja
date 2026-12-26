// Cinematic entrances: a boss or battle keeper steps in, the camera leaves the player for 2 to 3 s, frames him from low down,
// shows his name (HudView.bossEntrance) and glides back behind the player. Pure: no three, no render, no ui, no DOM.
//
// TIME STANDS STILL while one is `active`: the caller does not step the sim, so nobody is hurt and no clock runs (Berserk,
// cooldowns, burns, streaks, the 10 s outside a battle). Only `onStep` moves anything. The caller's loop, once per fixed step:
//
//   const raw = input.sample(dt);
//   const { ended } = entrance.step(dt, raw, tapped);
//   if (entrance.active || ended) {
//     if (ended) entrance.applyCamera(cam, sim.physics, level.bounds);   // the player's camera is back before he aims with it
//     return;                                                            // no sim.step
//   }
//   sim.step(entrance.filterInput(raw), dt);
//
// and once per drawn frame: `if (entrance.active) entrance.applyCamera(cam, …); else cam.follow(…);`
import type { GameEvents, HudView, InputState } from '../core/contract';
import type { CameraRig } from '../core/camera';
import { emptyInput } from '../core/input';
import { clamp, copy3, dist3, lerp3, type Box3, type Vec3 } from '../core/math';
import type { PhysicsWorld } from '../core/physics';

export type BossEntranceSpec = GameEvents['bossEntrance'];

/** s after an entrance, skipped or not, before any enemy may open a warning. */
export const ENTRANCE_GRACE_S = 1.5;

/** The shot, in shares of an entrance's duration. */
const SHOT = {
  /** the glide out takes this much of it, and the glide back as much again */
  glide: 0.2,
  /** the eye drifts this share of the way toward the keeper over the whole entrance */
  dolly: 0.05,
  /** a glide leaves the player's own camera exactly as it is, and is wholly kept clear of walls from this weight on */
  clearFrom: 0.1,
} as const;
/** m from the look-at point that the eye keeps at least, however near a wall is. */
const NEAREST = 0.8;
/** m the eye stays inside the level's bounds, horizontally. */
const BOUNDS_INSET = 0.5;

export interface BossEntranceHooks {
  /** May one begin now? While it says false (the player is on his way back from water or a fall, the last keeper has only just
   *  fallen) the entrance waits, and begins in the first step() in which it says true. */
  canStart?: () => boolean;
  /** Once, as it begins: hold the battle, clear what is in the air. */
  onStart?: (spec: BossEntranceSpec) => void;
  /** Each step while it plays: move the entrance's own choreography, and nothing else. */
  onStep?: (spec: BossEntranceSpec, progress: number, dt: number) => void;
  /** It was skipped: put everybody where the choreography would have ended. `onEnd` follows. */
  onSkip?: (spec: BossEntranceSpec) => void;
  /** Once, as it ends either way (it is no longer `active` by then): release the battle after ENTRANCE_GRACE_S. */
  onEnd?: (spec: BossEntranceSpec, skipped: boolean) => void;
}

export interface ClearCameraOptions {
  /** m the eye stays in front of whatever blocks its line (0.35). */
  margin?: number;
  /** m the eye stays over the ground (0.4). */
  floorClear?: number;
  /** The level's bounds: the eye never leaves them. */
  bounds?: Box3;
}

/** Clamp into [lo, hi]; the middle where the two have crossed (bounds narrower than their insets). */
const within = (v: number, lo: number, hi: number): number => (lo > hi ? (lo + hi) / 2 : clamp(v, lo, hi));
const intoBounds = (p: Vec3, b: Box3): Vec3 => ({
  x: within(p.x, b.min.x + BOUNDS_INSET, b.max.x - BOUNDS_INSET),
  y: within(p.y, b.min.y, b.max.y),
  z: within(p.z, b.min.z + BOUNDS_INSET, b.max.z - BOUNDS_INSET),
});

/** Where an eye that wants to be at `wantEye` may be: in front of whatever stands between it and `lookAt`, over the ground and
 *  inside the bounds. */
export function clearCamera(
  physics: Pick<PhysicsWorld, 'raycast' | 'groundHeight'> | null,
  lookAt: Vec3,
  wantEye: Vec3,
  opts: ClearCameraOptions = {},
): Vec3 {
  const { margin = 0.35, floorClear = 0.4, bounds } = opts;
  // (into the bounds first: moved sideways after the ray, it could end up behind a wall the ray never met)
  let eye = bounds ? intoBounds(wantEye, bounds) : copy3(wantEye);
  if (physics) {
    const far = dist3(lookAt, eye);
    const hit = far > 1e-6 ? physics.raycast(lookAt, eye) : null;
    if (hit) eye = lerp3(lookAt, eye, Math.min(far, Math.max(NEAREST, hit.t * far - margin)) / far);
    const floor = physics.groundHeight(eye.x, eye.z, eye.y + 1.5).y;
    eye.y = Math.max(eye.y, floor + floorClear);
  }
  return bounds ? intoBounds(eye, bounds) : eye;
}

const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2);

export interface EntranceJolt {
  /** Progress (0..1) at which the landing impact hits. */
  at: number;
  /** Length of the jolt in progress units (0..1). */
  duration: number;
  /** Peak vertical/lateral camera displacement (m). */
  amount: number;
}

/** What one entrance does its own way; whatever is left out is as the constructor was told. */
export interface EntranceBeat {
  /** null: none in this one. */
  jolt?: EntranceJolt | null;
  /** Optional title card for the four garden leaders (`HudView.bossEntrance.title`). */
  title?: NonNullable<HudView['bossEntrance']>['title'];
  /** Mid-fight entrances (`amid`): cannot be skipped at all — no key, no tap, no hint (Captain 09826063). */
  noSkip?: boolean;
}

/** Seconds after any skippable entrance begins before a freshly pressed skip input is accepted (Captain 09826063). */
export const SKIP_GUARD_S = 0.8;

export class BossEntrance {
  /** Ids of the entrances already watched or skipped: only these can be skipped. */
  readonly seen: Set<string>;
  /** Cut to the shot and back instead of flying there. */
  reducedMotion: boolean;
  private readonly hooks: BossEntranceHooks;
  private readonly skipHint: string;
  private readonly jolt: EntranceJolt | null;
  private spec: BossEntranceSpec | null = null;
  /** The playing one's own. */
  private beat: EntranceBeat = {};
  /** Triggered, not begun yet, in their order. */
  private readonly waiting: { spec: BossEntranceSpec; beat: EntranceBeat }[] = [];
  private elapsed = 0;
  /** Space skipped it and has not been let go since: the player must not jump with it. */
  private swallowJump = false;
  /** True once jump has been observed released since this entrance began (a jump held from before never skips). */
  private jumpSeenUp = false;
  /** The player's camera as the entrance found it (null: none taken, or given back). */
  private home: { position: Vec3; target: Vec3; fov?: number; endPos?: Vec3; endYaw?: number } | null = null;
  /** When a multi-shot entrance ends (or is skipped) before `applyCamera` ran, remember the last `lookAt` so the next `applyCamera` still aims the player's camera at it. */
  private pendingLookAt: Vec3 | null = null;
  /** In onEnd the return shot is ready but applyCamera has not given it back yet. */
  get returnEye(): Vec3 | undefined {
    return this.home ? copy3(this.home.endPos ?? this.home.position) : undefined;
  }
  /** True when the current entrance followed a `chain: true` entrance directly (hard cut in, no glide from player). */
  private chainedIn = false;
  /** True for the single handoff frame after a `chain: true` entrance ends before the follow-up season entrance triggers (Garrison 6ea997a6). */
  private chainPending = false;

  constructor(opts: { seen?: Iterable<string>; reducedMotion?: boolean; hooks?: BossEntranceHooks; skipHint?: string; jolt?: EntranceJolt } = {}) {
    this.seen = new Set(opts.seen ?? []);
    this.reducedMotion = opts.reducedMotion ?? false;
    this.hooks = opts.hooks ?? {};
    this.skipHint = opts.skipHint ?? 'Space: skip';
    this.jolt = opts.jolt ?? null;
  }

  /** One is playing: the caller must not step the sim. */
  get active(): boolean {
    return this.spec !== null;
  }
  /** True during the handoff gap after a `chain: true` entrance ended while waiting for the follow-up entrance on the next step (keeps last camera frame & hides HUD; Garrison 6ea997a6). */
  get chaining(): boolean {
    return this.chainPending && this.spec === null;
  }
  get current(): BossEntranceSpec | null {
    return this.spec;
  }
  /** 0..1 while active, 0 when idle. */
  get progress(): number {
    if (!this.spec) return 0;
    return this.spec.duration > 0 ? clamp(this.elapsed / this.spec.duration, 0, 1) : 1;
  }
  /** Mid-fight (`noSkip`) entrances cannot be skipped; others require `SKIP_GUARD_S` (0.8 s) and either `skipFirst` or having been seen. */
  get skippable(): boolean {
    return this.spec !== null && !this.beat.noSkip && this.elapsed >= SKIP_GUARD_S - 1e-9 && (!!this.spec.skipFirst || this.seen.has(this.spec.id));
  }
  /** For RunSave.seenEntrances: sorted, each once. */
  seenIds(): string[] {
    return [...this.seen].sort();
  }

  /** Begin this entrance now, or as soon as `canStart` allows and those before it are over. One that plays or waits already is
   *  not taken twice. `beat` is for this one alone. */
  trigger(spec: BossEntranceSpec, beat: EntranceBeat = {}): void {
    if (this.spec?.id === spec.id || this.waiting.some((w) => w.spec.id === spec.id)) return;
    if (!this.spec && !this.waiting.length && this.mayStart()) this.begin(spec, beat);
    else this.waiting.push({ spec, beat });
  }

  /** Abort the active entrance immediately on death/reset (does not mark unseen entrances as seen, does not fire `onSkip`). */
  abort(): void {
    this.chainPending = false;
    const spec = this.spec;
    if (!spec) return;
    const known = this.seen.has(spec.id);
    this.finish(spec, true);
    this.chainPending = false;
    if (!known) this.seen.delete(spec.id);
  }

  /** Skip it at once, outside step() (a touch button); call applyCamera() after it. True if it was skipped. */
  requestSkip(): boolean {
    const spec = this.spec;
    if (!spec || !this.skippable) return false;
    this.hooks.onSkip?.(spec);
    this.finish(spec, true);
    return true;
  }

  /** Once per fixed step, also while idle, with the raw input and before filterInput(). */
  step(dt: number, input: InputState, tapSkip = false): { skipped: boolean; ended: boolean } {
    if (!this.spec) {
      if (this.swallowJump && !input.down.jump && !input.pressed.jump) this.swallowJump = false;
      if (!this.waiting.length || !this.mayStart()) return { skipped: false, ended: false };
      const next = this.waiting.shift()!;
      this.begin(next.spec, next.beat);
    }
    const spec = this.current;
    if (!spec) return { skipped: false, ended: false };
    if (!input.down.jump && !input.pressed.jump) this.jumpSeenUp = true;
    if (this.skippable && ((this.jumpSeenUp && input.pressed.jump) || tapSkip)) {
      if (input.pressed.jump || input.down.jump) this.swallowJump = true;
      this.requestSkip();
      return { skipped: true, ended: true };
    }
    this.elapsed += dt;
    this.hooks.onStep?.(spec, this.progress, dt);
    // (written so that a duration that is no number ends at once instead of never; 1e-9: sixtieths do not add up exactly)
    if (this.elapsed < spec.duration - 1e-9) return { skipped: false, ended: false };
    this.finish(spec, false);
    return { skipped: false, ended: true };
  }

  /** What the player may do with this input: nothing while one plays; no jump until the Space that skipped it is let go. */
  filterInput(input: InputState): InputState {
    if (this.active) {
      return {
        ...emptyInput(),
        cameraYaw: input.cameraYaw,
        cameraPitch: input.cameraPitch,
        cameraPos: input.cameraPos,
        aimDir: input.aimDir,
        ...(input.fovY !== undefined ? { fovY: input.fovY } : {}),
        ...(input.aspect !== undefined ? { aspect: input.aspect } : {}),
      };
    }
    if (!this.swallowJump) return input;
    return { ...input, down: { ...input.down, jump: false }, pressed: { ...input.pressed, jump: false } };
  }

  /** Put the camera where the shot has it. Call it in every frame while active, and once more after it has ended, which gives
   *  the player's camera back as it was (or, for multi-shot entrances, behind the player looking toward the last `lookAt` point). */
  applyCamera(cam: Pick<CameraRig, 'position' | 'target'> & { yaw?: number; fov?: number }, physics: Pick<PhysicsWorld, 'raycast' | 'groundHeight'> | null, bounds?: Box3): void {
    const spec = this.spec;
    if (!spec) {
      // Handoff gap after a `chain: true` entrance: keep its last camera frame untouched until the follow-up entrance begins (Garrison 6ea997a6).
      if (this.chainPending) return;
      if (this.home) {
        cam.position = this.home.endPos ?? this.home.position;
        cam.target = this.home.target;
        if (this.home.endYaw !== undefined && typeof cam.yaw === 'number') cam.yaw = this.home.endYaw;
        if (this.home.fov !== undefined && typeof cam.fov === 'number') cam.fov = this.home.fov;
        this.home = null;
        this.pendingLookAt = null;
      } else if (this.pendingLookAt) {
        const end = aimedBehind({ position: copy3(cam.position), target: copy3(cam.target) }, this.pendingLookAt);
        cam.position = end.position;
        if (typeof cam.yaw === 'number') cam.yaw = end.yaw;
        this.pendingLookAt = null;
      }
      return;
    }
    // (one that follows straight on another finds the first one's shot in `cam`, and keeps the camera already taken)
    const home = (this.home ??= { position: copy3(cam.position), target: copy3(cam.target), ...(typeof cam.fov === 'number' ? { fov: cam.fov } : {}) });
    this.pendingLookAt = null;

    if (spec.shots && spec.shots.length > 0) {
      this.applyMultiShot(spec, spec.shots, home, cam, physics, bounds);
      return;
    }
    if (home.fov !== undefined && typeof cam.fov === 'number') cam.fov = home.fov;

    const p = this.progress;
    const drift = this.reducedMotion ? 0 : SHOT.dolly * p;
    const shot = clearCamera(physics, spec.lookAt, lerp3(spec.camPos, spec.lookAt, drift), { bounds });
    // 0 = the player's camera, 1 = the shot (chainedIn skips the glide-in; chain skips the glide-out)
    const inEdge = this.chainedIn ? 1 : p;
    const outEdge = spec.chain ? 1 : 1 - p;
    const w = this.reducedMotion ? 1 : easeInOutCubic(clamp(Math.min(inEdge, outEdge) / SHOT.glide, 0, 1));
    if (w >= 1) {
      cam.position = shot;
      cam.target = copy3(spec.lookAt);
    } else {
      const target = lerp3(home.target, spec.lookAt, w);
      const way = lerp3(home.position, shot, w);
      // (the player's camera may stand where clearCamera would not have it, e.g. behind a slim trunk: eased in, or it would jump)
      cam.position = lerp3(way, clearCamera(physics, target, way, { bounds }), Math.min(1, w / SHOT.clearFrom));
      cam.target = target;
    }
    this.applyJolt(cam, p);
  }

  /** Multi-shot playback (`spec.shots`): hard cuts between shots, even point-to-point motion within each shot,
   *  and from the last shot's `until` to `duration` a smooth return behind the player aimed at the last `lookAt`
   *  (skipped when `spec.chain` is true, so the next entrance hard-cuts straight in while keeping `home`). */
  private applyMultiShot(
    spec: BossEntranceSpec,
    shots: readonly NonNullable<BossEntranceSpec['shots']>[number][],
    home: { position: Vec3; target: Vec3; fov?: number; endPos?: Vec3; endYaw?: number },
    cam: Pick<CameraRig, 'position' | 'target'> & { yaw?: number; fov?: number },
    physics: Pick<PhysicsWorld, 'raycast' | 'groundHeight'> | null,
    bounds?: Box3,
  ): void {
    const lastShot = shots[shots.length - 1];
    const lastLookAt = lastShot.lookAt[lastShot.lookAt.length - 1] ?? spec.lookAt;
    const lastEye = lastShot.camPos[lastShot.camPos.length - 1] ?? spec.camPos;
    if (!spec.chain && !home.endPos) {
      const end = aimedBehind(home, lastLookAt);
      home.endPos = end.position;
      home.endYaw = end.yaw;
    }
    const t = this.elapsed;
    // Active shot (hard cut between shots; within a shot, points are evenly spread over [start, until])
    let start = 0;
    for (const s of shots) {
      if (t < s.until - 1e-9) {
        const span = Math.max(1e-6, s.until - start);
        const u = this.reducedMotion ? 1 : clamp((t - start) / span, 0, 1);
        const look = samplePath(s.lookAt, u, spec.lookAt);
        const eye = samplePath(s.camPos, u, spec.camPos);
        cam.position = clearCamera(physics, look, eye, { bounds });
        cam.target = look;
        if (typeof cam.fov === 'number' && home.fov !== undefined) cam.fov = s.fov ?? home.fov;
        this.applyJolt(cam, this.progress);
        return;
      }
      start = s.until;
    }
    // Chained entrance: hold the final shot's end frame until the next entrance takes over (no return glide to player)
    if (spec.chain) {
      cam.position = clearCamera(physics, lastLookAt, lastEye, { bounds });
      cam.target = copy3(lastLookAt);
      if (typeof cam.fov === 'number' && home.fov !== undefined) cam.fov = lastShot.fov ?? home.fov;
      return;
    }
    // Return leg: from lastShot.until to spec.duration, glide back behind the player looking toward lastLookAt
    const retSpan = Math.max(1e-6, spec.duration - lastShot.until);
    const r = this.reducedMotion ? 1 : easeInOutCubic(clamp((t - lastShot.until) / retSpan, 0, 1));
    const fromEye = clearCamera(physics, lastLookAt, lastEye, { bounds });
    if (r >= 1) {
      cam.position = copy3(home.endPos!);
      cam.target = copy3(home.target);
    } else {
      const target = lerp3(lastLookAt, home.target, r);
      const way = lerp3(fromEye, home.endPos!, r);
      cam.position = lerp3(way, clearCamera(physics, target, way, { bounds }), Math.min(1, (1 - r) / SHOT.clearFrom));
      cam.target = target;
    }
    if (home.endYaw !== undefined && typeof cam.yaw === 'number') cam.yaw = home.endYaw;
    if (home.fov !== undefined && typeof cam.fov === 'number') {
      const fromFov = lastShot.fov ?? home.fov;
      cam.fov = fromFov + (home.fov - fromFov) * r;
    }
  }

  private applyJolt(cam: Pick<CameraRig, 'position' | 'target'>, p: number): void {
    const jolt = this.beat.jolt === undefined ? this.jolt : this.beat.jolt;
    if (!this.reducedMotion && jolt && p >= jolt.at && p < jolt.at + jolt.duration) {
      const u = (p - jolt.at) / jolt.duration;
      const decay = (1 - u) * (1 - u);
      const dy = -Math.sin(u * Math.PI * 3) * jolt.amount * decay;
      const dx = Math.sin(u * Math.PI * 5) * jolt.amount * 0.35 * decay;
      cam.position = { x: cam.position.x + dx, y: cam.position.y + dy, z: cam.position.z };
      cam.target = { x: cam.target.x + dx * 0.5, y: cam.target.y + dy * 0.6, z: cam.target.z };
    }
  }

  /** For HudView.bossEntrance; null when idle. */
  hudView(skipHint?: string): HudView['bossEntrance'] {
    if (!this.spec) return null;
    return {
      progress: this.progress,
      skippable: this.skippable,
      ...(this.skippable ? { skipHint: skipHint ?? this.skipHint } : {}),
      ...(this.beat.title ? { title: this.beat.title } : {}),
    };
  }

  private mayStart(): boolean {
    return this.hooks.canStart?.() ?? true;
  }
  private begin(spec: BossEntranceSpec, beat: EntranceBeat, chainedIn = false): void {
    if (this.chainPending) {
      chainedIn = true;
      this.chainPending = false;
    }
    this.spec = spec;
    this.beat = beat;
    this.elapsed = 0;
    this.jumpSeenUp = false;
    this.chainedIn = chainedIn;
    this.hooks.onStart?.(spec);
  }
  private finish(spec: BossEntranceSpec, skipped: boolean): void {
    this.seen.add(spec.id);
    const chaining = !!spec.chain;
    if (!chaining && spec.shots && spec.shots.length > 0) {
      const last = spec.shots[spec.shots.length - 1];
      const look = last.lookAt[last.lookAt.length - 1] ?? spec.lookAt;
      if (this.home && !this.home.endPos) {
        const end = aimedBehind(this.home, look);
        this.home.endPos = end.position;
        this.home.endYaw = end.yaw;
      } else if (!this.home) {
        this.pendingLookAt = copy3(look);
      }
    }
    this.spec = null;
    this.elapsed = 0;
    this.chainedIn = false;
    this.chainPending = chaining;
    this.hooks.onEnd?.(spec, skipped);
    // If `onEnd` triggered a follow-up entrance directly during a chain, mark it chainedIn so it hard-cuts in with no player glide.
    if (chaining && this.spec) {
      this.chainedIn = true;
      this.chainPending = false;
    }
    else if (chaining && !this.spec && this.waiting.length && this.mayStart()) {
      const next = this.waiting.shift()!;
      this.begin(next.spec, next.beat, true);
    }
  }
}

/** Evenly interpolate along a shot's point list (`u` in 0..1); one point stands still. */
function samplePath(pts: readonly Vec3[], u: number, fallback: Vec3): Vec3 {
  if (!pts.length) return copy3(fallback);
  if (pts.length === 1) return copy3(pts[0]);
  const s = clamp(u, 0, 1) * (pts.length - 1);
  const i = Math.min(Math.floor(s), pts.length - 2);
  return lerp3(pts[i], pts[i + 1], s - i);
}

/** Place the player's camera behind `home.target` at the same horizontal distance and height, looking toward `lookAt`. */
function aimedBehind(home: { position: Vec3; target: Vec3 }, lookAt: Vec3): { position: Vec3; yaw: number } {
  const dx = lookAt.x - home.target.x, dz = lookAt.z - home.target.z;
  const r = Math.hypot(home.position.x - home.target.x, home.position.z - home.target.z);
  const dy = home.position.y - home.target.y;
  const yaw = Math.hypot(dx, dz) > 1e-4 ? Math.atan2(dx, dz) : Math.atan2(home.target.x - home.position.x, home.target.z - home.position.z);
  return {
    yaw,
    position: { x: home.target.x - Math.sin(yaw) * r, y: home.target.y + dy, z: home.target.z - Math.cos(yaw) * r },
  };
}
