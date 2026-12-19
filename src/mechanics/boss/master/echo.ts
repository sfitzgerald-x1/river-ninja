// P3 — THE RONIN'S VANISH WITH PHANTOMS, in the Shogun master's stage 2 (the user's final boss: "all three"). On every
// second shadow step of stage 2 he vanishes and two PHANTOM ECHOES rise at two other spots round the player; each starts
// a cut with its FULL tell, they land in turn, and he reappears from a third spot with his own cut, last.
//
// An echo is his power, not fodder (`CharacterView.summonedBy` = his id): it is never a kill (any hit dissolves it and is
// reported killed: false), never counted by streaks, spill or finishers. It has no body contact. It deals HALF his cut
// (1 pip) through HIS damage gate (the squad spacing: never two landings within his minHitSpacing). It DISSOLVES over
// ECHO.dissolve s — harmless and untargetable — on any hit, at ECHO.life s, or when his own strike goes active; he
// removes it at once on his death, a reset, the armour break or any cancelled attack.
import type { Actor, AnimState, CharacterView, HitInfo, HitResult, SimContext } from '../../../core/contract';
import { BODY_SIZE } from '../../../core/contract';
import type { Box3, Vec3 } from '../../../core/math';
import { clamp } from '../../../core/math';
import { yawToward } from '../../shared/targeting';
import { PHANTOM } from '../../shared/tuning';

/** The echo's timeline (s from its start) and size: the phantom's own (BODY_SIZE.ninja), visibly smaller than him. */
export const ECHO = {
  appear: 0.25, // presence 0 → 1 (a portal; no body to hit until hittablePresence)
  tell: 0.5, // the slash tell, FULL length (enemyTelegraph 'slash'; the view's telegraph 'slash')
  dissolve: 0.35, // presence 1 → 0, harmless and untargetable
  life: 3.0, // at most
  radius: BODY_SIZE.ninja.radius,
  height: BODY_SIZE.ninja.height,
  reach: PHANTOM.strikeRadius, // 2.0 m, the phantom's own cut
  arcDeg: PHANTOM.strikeArcDeg, // 120°
  damage: 1, // half his cut's 2
  stagger: 0.3 + 1 / 60, // s between the three cuts (echo, echo, him): ≥ 18 ticks (a spawned actor joins a step late)
  // where they rise: first in front of the camera (° from its forward, as seen from the player), else round his portal
  frontDegs: [40, -40, 70, -70, 15, -15, 100, -100] as readonly number[],
  fallbackDegs: [120, -120, 90, -90, 150, -150] as readonly number[],
} as const;

/** What the echo needs of its summoner. */
export interface EchoOwner {
  readonly id: number;
  alive(): boolean;
  /** The cut lands: his gate decides (spacing), he delivers it with the echo as the attacker. */
  echoCut(ctx: SimContext, echo: MasterEcho): void;
}

type Seq = 'wait' | 'appear' | 'tell' | 'dissolve' | 'gone';

export class MasterEcho implements Actor {
  readonly kind = 'ninja' as const;
  readonly faction = 'enemy' as const;
  readonly pos: Vec3;
  readonly vel: Vec3 = { x: 0, y: 0, z: 0 };
  yaw: number;
  /** no body: it never pushes or is pushed (shared separation) */
  readonly noBodyContact = true;
  private seq: Seq = 'wait';
  private t = 0;
  private age = 0;
  private presence = 0;
  private struck = false;
  private anim: AnimState = 'idle';
  private animTime = 0;

  constructor(
    readonly id: number,
    readonly owner: EchoOwner,
    at: Vec3,
    target: Vec3,
    /** s before it starts to rise (the second echo waits, so the landings are spaced) */
    private readonly delay: number,
    private readonly targetId: number,
  ) {
    this.pos = { ...at };
    this.yaw = yawToward(at, target);
  }

  /** Has it cut already (or is it past cutting)? */
  get spent(): boolean {
    return this.struck || this.seq === 'dissolve' || this.seq === 'gone';
  }
  /** The time from now to its cut (Infinity once spent). */
  cutIn(): number {
    if (this.spent) return Infinity;
    if (this.seq === 'wait') return this.delay - this.t + ECHO.appear + ECHO.tell;
    if (this.seq === 'appear') return ECHO.appear - this.t + ECHO.tell;
    return ECHO.tell - this.t;
  }
  /** Fade out now (a hit, his strike, its life): harmless and untargetable from this tick. */
  dissolve(ctx: SimContext): void {
    if (this.seq === 'dissolve' || this.seq === 'gone') return;
    if (this.seq === 'wait') {
      this.seq = 'gone';
      return;
    }
    this.seq = 'dissolve';
    this.t = 0;
    ctx.events.emit('teleport', { actorId: this.id, phase: 'vanish', from: { ...this.pos }, to: { ...this.pos }, duration: ECHO.dissolve });
  }
  /** Removed at once (his death, a reset, the armour break, a cancelled attack). */
  remove(): void {
    this.seq = 'gone';
  }

  bounds(): Box3 {
    return { min: { x: this.pos.x - ECHO.radius, y: this.pos.y, z: this.pos.z - ECHO.radius }, max: { x: this.pos.x + ECHO.radius, y: this.pos.y + ECHO.height, z: this.pos.z + ECHO.radius } };
  }
  /** Hittable only while risen and not dissolving (presence ≥ the phantom's hittablePresence). */
  private hittable(): boolean {
    return (this.seq === 'appear' || this.seq === 'tell') && this.presence >= PHANTOM.hittablePresence - 1e-9;
  }
  /** Alive (lockable, a target) only while risen: from its first dissolve tick it is no target — the lock picker and
   *  `lockStillValid` skip it (review of bc60809) */
  alive(): boolean {
    return this.seq === 'appear' || this.seq === 'tell';
  }
  gone(): boolean {
    return this.seq === 'gone';
  }
  hp(): number {
    return this.hittable() ? 1 : 0;
  }
  maxHp(): number {
    return 1;
  }
  awareness(): 'alert' {
    return 'alert';
  }
  canBeAssassinatedBy(): boolean {
    return false;
  }
  receiveHit(hit: HitInfo, ctx: SimContext): HitResult {
    if (!this.hittable()) return { applied: false, damage: 0, killed: false };
    void hit;
    this.dissolve(ctx); // ONE hit: it dissolves — never a kill
    return { applied: true, damage: 0, killed: false };
  }

  update(ctx: SimContext): void {
    const dt = ctx.dt;
    if (this.seq === 'gone') return;
    if (!this.owner.alive()) {
      this.remove();
      return;
    }
    this.t += dt;
    if (this.seq !== 'wait') this.age += dt;
    if (this.seq !== 'dissolve' && this.age >= ECHO.life - 1e-9) this.dissolve(ctx);
    switch (this.seq) {
      case 'wait':
        if (this.t >= this.delay - 1e-9) {
          this.seq = 'appear';
          this.t = 0;
          ctx.events.emit('teleport', { actorId: this.id, phase: 'appear', from: { ...this.pos }, to: { ...this.pos }, duration: ECHO.appear });
        }
        break;
      case 'appear':
        this.presence = clamp(this.t / ECHO.appear, 0, 1);
        if (this.t >= ECHO.appear - 1e-9) {
          this.presence = 1;
          this.seq = 'tell';
          this.t = 0;
          const tgt = ctx.actors.find((a) => a.id === this.targetId);
          if (tgt) this.yaw = yawToward(this.pos, tgt.pos);
          ctx.events.emit('enemyTelegraph', { enemyId: this.id, pos: { ...this.pos }, kind: 'slash', duration: ECHO.tell });
        }
        break;
      case 'tell':
        if (this.t >= ECHO.tell - 1e-9) {
          this.struck = true;
          this.owner.echoCut(ctx, this);
          this.dissolve(ctx);
        }
        break;
      case 'dissolve':
        this.presence = clamp(1 - this.t / ECHO.dissolve, 0, 1);
        if (this.t >= ECHO.dissolve - 1e-9) this.seq = 'gone';
        break;
    }
    const a: AnimState = this.seq === 'tell' ? 'windup' : this.struck && this.seq === 'dissolve' && this.t < 0.15 ? 'attack' : this.seq === 'appear' || this.seq === 'dissolve' ? 'shadowStep' : 'idle';
    if (a !== this.anim) {
      this.anim = a;
      this.animTime = 0;
    } else this.animTime += dt;
  }

  view(): CharacterView {
    const progress = this.seq === 'appear' ? clamp(this.t / ECHO.appear, 0, 1) : this.seq === 'tell' ? clamp(this.t / ECHO.tell, 0, 1) : this.seq === 'dissolve' ? clamp(this.t / ECHO.dissolve, 0, 1) : 0;
    return {
      id: this.id,
      kind: 'ninja',
      ninjaClass: 'phantom',
      summonedBy: this.owner.id,
      pos: { ...this.pos },
      vel: { x: 0, y: 0, z: 0 },
      yaw: this.yaw,
      anim: this.anim,
      animTime: this.animTime,
      animProgress: progress,
      comboIndex: 0,
      charge: 0,
      grounded: true,
      wallNormal: null,
      climbDir: null,
      height: ECHO.height,
      hp: this.hp(),
      maxHp: 1,
      invulnerable: !this.hittable(),
      hitFlash: 0,
      awareness: 'alert',
      hidden: false,
      aim: null,
      targetId: this.targetId,
      ...(this.presence < 1 ? { presence: this.presence } : {}),
      ...(this.seq === 'tell' ? { telegraph: 'slash' as const, telegraphCommitted: true } : {}),
    };
  }
}
