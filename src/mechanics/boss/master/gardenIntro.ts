// THE SHOGUN IN THE GARDEN'S OPENING SCENE: a picture of him, not a fighter. He sits on his seal, looks up, dissolves into
// ink, re-forms in the gate and walks up the stairs out of sight. The fight's Shogun is ./master.ts; nothing is shared.
// He is not an `Actor`: no body, no receiver of hits, no place in the Sim. The scene steps him and draws his view.
import type { CharacterView, GameEvents } from '../../../core/contract';
import type { EventBus } from '../../../core/events';
import type { Vec3 } from '../../../core/math';
import { add3, clamp, copy3, len3, lenXZ, lerp3, scale3, sub3, v3 } from '../../../core/math';
import { yawToward } from '../../shared/targeting';

/** Where he is at a second of the scene. */
export interface GardenIntroPoint {
  readonly pos: Vec3;
  readonly at: number;
}

/** Everything may be left out. All times are seconds of the scene. */
export interface GardenIntroConfig {
  id?: number;
  /** Where he sits, and the way he faces there. */
  seal?: Vec3;
  sealYaw?: number;
  /** Where he re-forms, and the way he faces there (absent: toward the walk's first point away from the gate). */
  gate?: Vec3;
  gateYaw?: number;
  /** The walk, in order of time. Absent: 4 m on from the gate, then 8 m up the stairs, 4.2 → 6.7 s. Whoever changes
   *  `times` gives a walk to match: it should begin once he is whole, and end by `endAt`. */
  walk?: readonly GardenIntroPoint[];
  times?: {
    /** His head is up. */
    lookEnd?: number;
    vanishAt?: number;
    vanishDur?: number;
    appearAt?: number;
    appearDur?: number;
    /** He is gone. */
    endAt?: number;
  };
}

/** His look is the master's: `height` is MH there, and the model is scaled from it. */
const HEIGHT = 2.5;
const RADIUS = 0.45;
/** m: shorter than this is standing still. */
const STILL = 1e-6;

/** 0 → 1 over `dur` seconds from `from`. */
const ramp = (t: number, from: number, dur: number): number => (dur > 0 ? clamp((t - from) / dur, 0, 1) : t >= from ? 1 : 0);

type Pose = Pick<CharacterView, 'pos' | 'vel' | 'yaw' | 'anim' | 'animTime' | 'animProgress' | 'presence'>;

export class GardenIntroShogun {
  readonly id: number;
  private readonly seal: Vec3;
  private readonly sealYaw: number;
  private readonly gate: Vec3;
  private readonly gateYaw: number;
  /** The gate, at the moment he is whole there, then the walk. */
  private readonly path: readonly GardenIntroPoint[];
  private readonly times: Required<NonNullable<GardenIntroConfig['times']>>;

  private sceneTime: number | null = null;
  private sitTime = 0;
  private vanished = false;
  private appeared = false;

  constructor(config: GardenIntroConfig = {}) {
    const t = config.times ?? {};
    this.id = config.id ?? 9901;
    this.seal = copy3(config.seal ?? v3(31, 80, 866));
    this.sealYaw = config.sealYaw ?? Math.PI;
    this.gate = copy3(config.gate ?? v3(0, 80, 891));
    this.times = {
      lookEnd: t.lookEnd ?? 2.0,
      vanishAt: t.vanishAt ?? 3.0,
      vanishDur: t.vanishDur ?? 0.6,
      appearAt: t.appearAt ?? 3.6,
      appearDur: t.appearDur ?? 0.6,
      endAt: t.endAt ?? 6.7,
    };
    const walk = config.walk ?? [
      { pos: this.gate, at: 4.2 },
      { pos: add3(this.gate, v3(0, 0, 5)), at: 5.4 }, // walks into gatehouse as leaves shut
      { pos: add3(this.gate, v3(0, 6.8, 17.3)), at: 5.4 }, // hidden jump to upper third of stairs behind shut leaves
      { pos: add3(this.gate, v3(0, 10.0, 21.3)), at: 6.7 }, // calm climb to forecourt
    ];
    this.path = [{ pos: this.gate, at: this.times.appearAt + this.times.appearDur }, ...walk].map((p) => ({ pos: copy3(p.pos), at: p.at }));
    const ahead = this.path.find((p) => lenXZ(sub3(p.pos, this.gate)) > STILL);
    this.gateYaw = config.gateYaw ?? (ahead ? yawToward(this.gate, ahead.pos) : 0);
  }

  /** One step. `sceneTime`: seconds into the scene, null before it. A `teleport` is told on the step that reaches its time;
   *  a scene skipped to its end tells none, for nobody is there to appear. */
  step(dt: number, sceneTime: number | null, events?: Pick<EventBus<GameEvents>, 'emit'>): void {
    this.sitTime += dt;
    this.sceneTime = sceneTime;
    if (sceneTime === null || this.done()) return;
    const { vanishAt, vanishDur, appearAt, appearDur } = this.times;
    if (!this.vanished && sceneTime >= vanishAt) {
      this.vanished = true;
      events?.emit('teleport', { actorId: this.id, phase: 'vanish', from: copy3(this.seal), to: copy3(this.gate), duration: vanishDur, entrance: 'seatedShogun' });
    }
    if (!this.appeared && sceneTime >= appearAt) {
      this.appeared = true;
      events?.emit('teleport', { actorId: this.id, phase: 'appear', from: copy3(this.seal), to: copy3(this.gate), duration: appearDur, entrance: 'seatedShogun' });
    }
  }

  /** Player skips the scene: ends it at once and cancels any open dissolve/appear portal. */
  skip(events?: Pick<EventBus<GameEvents>, 'emit'>): void {
    const active = this.vanished && !this.done() && (this.sceneTime ?? 0) < this.times.appearAt + this.times.appearDur;
    if (active) {
      const where = (this.sceneTime ?? 0) < this.times.appearAt ? copy3(this.seal) : copy3(this.gate);
      events?.emit('teleportCancelled', { actorId: this.id, pos: where, reason: 'skipped' });
    }
    this.sceneTime = this.times.endAt;
  }

  /** As he is after the last step; null once he is gone. */
  view(): CharacterView | null {
    return this.viewAt(this.sceneTime, this.sitTime);
  }

  /** True once he has walked out of the scene. */
  done(): boolean {
    return this.sceneTime !== null && this.sceneTime >= this.times.endAt;
  }

  /** Back on his seal, before the scene. */
  reset(): void {
    this.sceneTime = null;
    this.sitTime = 0;
    this.vanished = this.appeared = false;
  }

  /** His view at any moment, whatever was stepped. `sitTime`: seconds he has sat (his breathing: the scene never restarts it). */
  viewAt(sceneTime: number | null, sitTime: number): CharacterView | null {
    if (sceneTime !== null && sceneTime >= this.times.endAt) return null;
    const pose = this.poseAt(sceneTime, sitTime);
    return {
      id: this.id,
      kind: 'shogun',
      boss: 'shogun',
      ...pose,
      ...(pose.anim !== 'sit' ? { stance: 'guard' as const } : {}),
      comboIndex: 0,
      charge: 0,
      grounded: true,
      wallNormal: null,
      climbDir: null,
      height: HEIGHT,
      radius: RADIUS,
      // (no health and no lock: no bar is drawn for him, and nothing aims at him)
      hp: 0,
      maxHp: 0,
      untargetable: true,
      invulnerable: false,
      hitFlash: 0,
      awareness: 'unaware',
      hidden: false,
      aim: null,
      targetId: null,
    };
  }

  private poseAt(t: number | null, sitTime: number): Pose {
    const { lookEnd, vanishAt, vanishDur, appearAt, appearDur } = this.times;
    if (t === null || t < vanishAt + vanishDur) {
      return {
        pos: copy3(this.seal),
        vel: v3(),
        yaw: this.sealYaw,
        anim: 'sit',
        animTime: sitTime,
        animProgress: t === null ? 0 : ramp(t, 0, lookEnd),
        presence: t === null || t < vanishAt ? 1 : 1 - ramp(t, vanishAt, vanishDur),
      };
    }
    if (t < appearAt + appearDur) {
      return {
        pos: copy3(this.gate),
        vel: v3(),
        yaw: this.gateYaw,
        anim: 'idle',
        animTime: t - (vanishAt + vanishDur),
        animProgress: 0,
        presence: ramp(t, appearAt, appearDur),
      };
    }
    return this.walkAt(t);
  }

  /** Along the path by time. He keeps his last heading while he stands, or goes straight up. */
  private walkAt(t: number): Pose {
    let place = this.gate;
    let vel = v3();
    let yaw = this.gateYaw;
    let moving = false;
    let since = this.times.vanishAt + this.times.vanishDur; // when this anim began: he has stood since he re-formed
    for (let i = 1; i < this.path.length; i++) {
      const a = this.path[i - 1];
      const b = this.path[i];
      const dur = b.at - a.at;
      place = b.pos;
      if (dur <= 0) continue;
      const way = sub3(b.pos, a.pos);
      const goes = len3(way) > STILL;
      if (goes !== moving) since = a.at;
      moving = goes;
      if (lenXZ(way) > STILL) yaw = yawToward(a.pos, b.pos);
      if (t < b.at) {
        place = lerp3(a.pos, b.pos, (t - a.at) / dur);
        if (goes) vel = scale3(way, 1 / dur);
        return { pos: copy3(place), vel, yaw, anim: goes ? 'walk' : 'idle', animTime: t - since, animProgress: 0, presence: 1 };
      }
    }
    // (past the last point, before `endAt`: he stands there)
    if (moving) since = this.path[this.path.length - 1].at;
    return { pos: copy3(place), vel, yaw, anim: 'idle', animTime: t - since, animProgress: 0, presence: 1 };
  }
}
