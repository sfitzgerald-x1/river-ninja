import type { AbilityId, AnimState, ControlCue as CoreCue, GameEvents, HudView } from '../core/contract';
import type { EventBus } from '../core/events';
import { onlySilentTells, silent } from '../render/vfx/whiteAmbush';

// Remain exhaustive on both sides of the staged core affordance rollout.
export type ControlCue = CoreCue | AbilityId | 'heavy' | 'launcher';

const basics: ControlCue[] = ['move', 'jump', 'sprint', 'dodge', 'sneak'];
const timing: ControlCue[] = ['cutArrow', 'plunge', 'assassinate', 'dropAttack'];
const melee: ControlCue[] = ['sprintAttack', 'slideAttack', 'heavy', 'launcher', 'dodge', 'attack'];
const parkour: ControlCue[] = ['mantle', 'wallJump', 'climb', 'wallRun', 'waterRun', 'swim', 'doubleJump'];
const combat: ControlCue[] = ['heavy', 'launcher', 'attack', 'charge', 'berserk', 'fireCharge', 'fire', 'phase', 'lockOn', 'throw', 'switchTarget'];
const lessons: ControlCue[] = [...basics, ...timing, ...parkour, ...combat, 'slide'];
const motion: Partial<Record<AnimState, ControlCue>> = {
  walk: 'move', run: 'move', sprint: 'sprint', sneak: 'sneak', crouch: 'sneak', slide: 'slide',
  climb: 'climb', wallRun: 'wallRun', wallRunUp: 'wallRun',
  mantle: 'mantle', waterSkim: 'waterRun', swim: 'swim',
};
const mastery = 3;
type Progress = Partial<Record<ControlCue, number>>;

/** One transient lesson at a time, independent of the always-available mouse escape hatch.
 * Only player actions count, never elapsed time, enemy events or held animation frames. */
export class CueQueue {
  current?: ControlCue;
  alpha = 0;
  locked?: boolean;
  lockAge = 0;
  resetShown = false;
  private uses: Progress = {};
  /** What is said once in a save, and has been. */
  private said = new Set<string>();
  private shown = new Set<ControlCue>();
  private prior = new Set<ControlCue>();
  private available = new Set<ControlCue>();
  private player?: number;
  private age = 0;
  private delayed = 0;
  private success = false;
  private lastMotion?: ControlCue;
  private lastTarget: number | null = null;
  private encounter = 0;
  private absent = { heavy: 0, launcher: 0 };
  private wall = 0;
  private dodge = 0;
  private plunge = 0;
  private arrows = new Set<number>();
  private paused = false;
  /** The Fire level last held (a release from level 2 or 3 is a charged cast). */
  private fireHeld = 0;

  constructor(private readonly key = 'river-ninja.lessons.v1') {
    try {
      const stored = JSON.parse(localStorage.getItem(key) ?? '{}');
      for (const id of lessons) {
        const n = stored?.[id];
        if (Number.isInteger(n) && n > 0 && n <= mastery) this.uses[id] = n;
      }
      if (Array.isArray(stored?.said)) for (const id of stored.said) if (typeof id === 'string') this.said.add(id);
    } catch { /* Private storage or a malformed save: teach in memory. */ }
  }
  private save() {
    try { localStorage.setItem(this.key, JSON.stringify(this.said.size ? { ...this.uses, said: [...this.said] } : this.uses)); } catch { /* optional persistence */ }
  }
  told(id: string) { return this.said.has(id); }
  tell(id: string) { if (!this.said.has(id)) { this.said.add(id); this.save(); } }
  private clear() {
    this.current = this.lastMotion = undefined; this.lastTarget = null;
    this.absent.heavy = this.absent.launcher = 0;
    this.age = this.alpha = this.delayed = this.encounter = this.wall = this.dodge = this.plunge = 0;
    this.success = false; this.shown.clear(); this.available.clear(); this.prior.clear(); this.arrows.clear();
  }
  private reset = (e: KeyboardEvent) => {
    if (e.code !== 'KeyZ' || e.repeat || e.metaKey || e.ctrlKey || e.altKey || !this.paused) return;
    this.clear(); this.uses = {}; this.said.clear(); this.save(); this.resetShown = true;
  };
  private pause(on: boolean) {
    if (this.paused === on) return;
    this.paused = on; this.resetShown = false;
    if (typeof window === 'undefined') return;
    if (on) window.addEventListener('keydown', this.reset);
    else window.removeEventListener('keydown', this.reset);
  }
  private used(id: ControlCue) {
    if (this.paused) return;
    if (this.current === id) this.success = true;
    this.shown.add(id);
    const n = this.uses[id] ?? 0;
    if (n < mastery) { this.uses[id] = n + 1; this.save(); }
  }
  attach(bus: EventBus<GameEvents>) {
    this.clear(); this.locked = undefined; this.player = undefined;
    return [
      () => this.pause(false),
      bus.on('playerRespawn', () => this.clear()),
      bus.on('runStart', () => this.clear()),
      bus.on('abilityUsed', e => { if (e.ownerId === this.player) this.used(e.id); }),
      bus.on('jump', e => {
        if (e.id === this.player) this.used(e.kind === 'ground' ? 'jump' : e.kind === 'double' ? 'doubleJump' : 'wallJump');
      }),
      bus.on('dodge', e => { if (e.id === this.player) { this.used('dodge'); this.dodge = 0.65; } }),
      bus.on('perfectDodge', e => { if (e.id === this.player && !this.dodge) this.used('dodge'); }),
      bus.on('wallContact', e => { if (e.id === this.player) this.wall = 0.65; }),
      bus.on('swipe', e => {
        if (e.ownerId !== this.player) return;
        const kind = (e as { kind?: string }).kind;
        this.used(kind === 'sprint' ? 'sprintAttack' : kind === 'slide' ? 'slideAttack'
          : e.style === 'heavy' || e.style === 'launcher' ? e.style : 'attack');
      }),
      bus.on('dropStart', e => { if (e.ownerId === this.player) this.used('dropAttack'); }),
      bus.on('chargeRelease', e => { if (e.ownerId === this.player) this.used('charge'); }),
      bus.on('throw', e => {
        if (e.ownerId === this.player) {
          if (e.kind === undefined || e.kind === 'shuriken') this.used('throw');
        } else if (e.kind === 'arrow') {
          // Misses may expire without an impact event.
          if (this.arrows.size >= 64) this.arrows.delete(this.arrows.values().next().value!);
          this.arrows.add(e.projectileId);
        }
      }),
      bus.on('projectileImpact', e => this.arrows.delete(e.projectileId)),
      bus.on('deflect', e => {
        if (e.attackerId === this.player && this.arrows.delete(e.targetId)) this.used('cutArrow');
      }),
      bus.on('assassinate', e => { if (e.attackerId === this.player) this.used(this.plunge > 0 ? 'plunge' : 'assassinate'); }),
      // (a white ninja's ambush sets off no hint, with WHITE_AMBUSH on: "tap to dodge" would warn of it)
      bus.on('enemyTelegraph', e => { if (!silent(e.enemyId)) this.encounter = 7; }),
      bus.on('awareness', e => { if (e.level === 'alert' && !silent(e.enemyId)) this.encounter = 7; }),
      bus.on('lockOn', e => {
        // A non-null → non-null change can also be an automatic retarget on
        // death or despawn. Do not award switch mastery without an input signal.
        if (e.targetId !== null && this.lastTarget === null) this.used('lockOn');
        this.lastTarget = e.targetId;
      }),
    ];
  }

  private rearmStroke(id: 'heavy' | 'launcher', dt: number) {
    // A strike recovery, hit-stop or momentary targeting gap isn't a new encounter.
    if (this.available.has(id)) { this.absent[id] = 0; return; }
    if (this.prior.has(id) && this.current === id) this.shown.add(id);
    this.absent[id] += dt;
    if (this.absent[id] >= 1.25) this.shown.delete(id);
  }
  private collect(v: HudView, dt: number) {
    const now = this.prior;
    this.prior = this.available; this.available = now; now.clear();
    const a = v.player;
    if (v.affordances) {
      for (const id of v.affordances) now.add(id);
      if (now.has('dodge') && onlySilentTells()) now.delete('dodge'); // (combat offers it for any wind-up in reach)
    } else {
      // Older clients have no proximity queries. Don't suggest an enemy or a
      // climbable wall just because a player can swing a sword or jump.
      if (a?.grounded ?? true) for (const id of basics) now.add(id);
      if (a?.anim === 'jump' || a?.anim === 'fall') now.add('doubleJump');
      if (a?.anim === 'sprint') now.add('slide');
      if (a?.anim === 'ledgeHang' || a?.anim === 'shimmy') now.add('mantle');
      else if (this.wall || a?.wallNormal) now.add('wallJump');
      if (this.encounter || v.lockOn || v.boss || v.charge) {
        now.add('attack'); now.add('charge');
        if (v.shuriken) now.add('throw');
        if (!v.lockOn) now.add('lockOn');
      }
    }
    // Only combat knows if this target can be launched. Never infer it from attack.
    if ((this.uses.heavy ?? 0) < mastery) now.delete('launcher');
    if (v.abilities) for (const a of v.abilities) {
      const ready = a.unlocked && !a.active && (a.charges !== undefined ? a.charges > 0 : a.cooldown <= 0);
      if (!ready) now.delete(a.id);
      else if (v.boss || this.encounter || v.lockOn) now.add(a.id);
    }
    if (v.prompt && /assassinate|plunge/i.test(v.prompt)) {
      if (/plunge/i.test(v.prompt) || (!v.affordances && a && !a.grounded)) now.add('plunge');
      if (!now.has('plunge')) now.add('assassinate');
    }
    if (now.has('plunge')) this.plunge = 1.5;
    // Re-arm contextual lessons only on a new opportunity. Basics get one
    // invitation per life, rather than cycling forever when the player is idle.
    this.rearmStroke('heavy', dt); this.rearmStroke('launcher', dt);
    for (const id of this.prior) {
      if (id !== 'heavy' && id !== 'launcher' && !now.has(id) && !basics.includes(id)) this.shown.delete(id);
    }
  }
  private ready(id: ControlCue) {
    return this.available.has(id) && !this.shown.has(id) && (this.uses[id] ?? 0) < mastery ? id : undefined;
  }
  private first(group: ControlCue[]) {
    for (const id of group) if (this.ready(id)) return id;
  }
  /** `quiet`: the bridge's reminder has the captions' place. No lesson starts, runs out or counts as shown behind them. */
  update(dt: number, v: HudView, quiet = false) {
    this.pause(v.paused && !v.dead);
    if (v.paused || v.dead) return;
    if (this.locked !== v.mouseLocked) { this.locked = v.mouseLocked; this.lockAge = 0; }
    this.lockAge += dt;
    const player = v.player;
    if (player) this.player = player.id;
    if ((player?.presence ?? 1) < 1) return;
    this.wall = Math.max(0, this.wall - dt); this.dodge = Math.max(0, this.dodge - dt);
    this.plunge = Math.max(0, this.plunge - dt); this.encounter = Math.max(0, this.encounter - dt);
    const treading = player?.anim === 'swim' && Math.hypot(player.vel.x, player.vel.z) < 0.5;
    // A charged Fire: held to level 2 or 3, then released.
    const held = v.fireCharge?.holding ? v.fireCharge.level : 0;
    if (!held && this.fireHeld >= 2) this.used('fireCharge');
    this.fireHeld = held;
    const action = player && !treading ? motion[player.anim] : undefined;
    if (action && action !== this.lastMotion) this.used(action);
    this.lastMotion = action;
    if (quiet) return;
    this.collect(v, dt);
    // A live interaction owns the caption. Don't spend unrelated lessons behind it.
    // Distant lock/throw targets don't interrupt the first movement lessons.
    const fighting = this.encounter || v.lockOn || v.boss || this.available.has('attack') || this.available.has('charge');
    const urgent = v.prompt ? this.ready('plunge') ?? this.ready('assassinate') : this.first(timing) ?? (v.charge ? this.ready('charge') : undefined)
      ?? (v.affordances ? this.first(melee) : undefined) ?? this.first(parkour)
      ?? (fighting ? this.first(combat) : undefined);
    const candidate = v.prompt ? urgent : urgent ?? this.first(basics) ?? this.ready('slide') ?? this.first(combat);
    const active = this.current;
    if (active) {
      this.age += dt;
      const interrupted = (v.prompt || urgent) && active !== urgent;
      if (this.success || interrupted || !this.available.has(active) || this.age >= 4.2) {
        this.alpha = Math.max(0, this.alpha - dt * (interrupted ? 18 : 6));
        if (!this.alpha) {
          if (this.available.has(active) && !interrupted) this.shown.add(active);
          this.delayed = this.success ? 0.25 : 0.68;
          this.current = undefined; this.success = false;
        }
        return;
      }
    } else {
      this.delayed -= dt;
      if (!candidate || (!urgent && (this.delayed > 0 || (this.locked === false && this.lockAge < 2.4)))) return;
      this.current = candidate; this.age = 0;
    }
    this.alpha = Math.min(1, this.alpha + dt * (urgent ? 13 : 5));
  }
}
