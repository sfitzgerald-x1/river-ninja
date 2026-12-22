// THE SHARED FIGHTER for benches of courts with white assassins in them (test-only: nothing in the game imports this file).
// `decentBot` (bench.ts) fights blades: it rolls only on an ordinary wind-up that starts within 3.2 m, and its harnesses put
// the camera 0.5 m behind his chest, or at the world's origin when it has nothing to do. A white assassin strikes out of a
// PORTAL, which that bot never answers, and chooses its arrival by what the CAMERA sees. So:
//   GameEye     — the game's ThirdPersonCamera behind every input he gives, idle ones too; a step with it far from him throws.
//   fighterBot  — decentBot's attacks, and one answer to every strike, wind-up or portal, through a replaceable `notice`.
// decentBot itself is unchanged: rows taken with it stay comparable with each other, and not with rows taken with this.
//
//   const eye = new GameEye(sim.physics, player, yaw), bot = fighterBot({ eye, seed, physics: sim.physics, view: viewOf(all) });
//   each step:  queued.push(bot.decide(senseFor(sim, player, foes, events)));
//                                      // null = nothing to do
//               input = eye.see(queued.length > lag ? queued.shift()! : null);  sim.step(input, FIXED_DT);
//   scripted walking goes through eye.see(input) as well.
import type { Actor, CharacterView, InputState } from '../../core/contract';
import { FIXED_DT } from '../../core/contract';
import { ThirdPersonCamera } from '../../core/camera';
import { scriptedInput } from '../../core/input';
import { Rng, yawOf, type Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { MOVE, PHANTOM } from '../shared/tuning';
import { chestOf } from '../shared/targeting';
import { decentBot, hintFor, type BenchEvent, type BotMaker, type BotSense, type RhythmHint } from './bench';

/** m from his shoulder point (feet + 1.5 m): the camera sits 6.5 m behind it and lags a sprinter by about 1 m more. */
export const EYE_GUARD = 9;

export interface EyeView {
  pos: Vec3;
  forward: Vec3;
  yaw: number;
  /** vertical, degrees */
  fov: number;
  aspect: number;
}

export class GameEye {
  readonly cam = new ThirdPersonCamera();
  /** the farthest it has been from his shoulder point, m */
  farthest = 0;
  private readonly restPitch = this.cam.pitch;
  constructor(private readonly physics: PhysicsWorld, private readonly him: Actor, yaw = 0) {
    this.cam.snap(him.pos, yaw);
  }
  /** The input as the game would send it: the camera turned to its heading, following him, its position, pitch and forward
   *  published. `null` (nothing to do, or a decision still on its way): no keys, the camera where it was looking. */
  see(input: InputState | null): InputState {
    const i = input ?? scriptedInput([], [], [], this.cam.yaw);
    this.cam.yaw = i.cameraYaw;
    // (a bot's pitch is the elevation of what it looks at; the player's camera rests tilted down by restPitch)
    this.cam.pitch = input ? Math.max(this.cam.minPitch, Math.min(this.cam.maxPitch, this.restPitch + i.cameraPitch)) : this.cam.pitch;
    this.cam.follow(this.him.pos, FIXED_DT, this.physics);
    i.cameraPos = { ...this.cam.position };
    i.cameraPitch = this.cam.pitch;
    i.aimDir = this.cam.forward();
    const p = this.him.pos, c = this.cam.position;
    const d = Math.hypot(c.x - p.x, c.y - (p.y + 1.5), c.z - p.z);
    this.farthest = Math.max(this.farthest, d);
    if (!(d <= EYE_GUARD)) throw new Error(`CAMERA GUARD: the camera is ${d.toFixed(1)} m from his shoulder, at (${c.x.toFixed(1)}, ${c.y.toFixed(1)}, ${c.z.toFixed(1)}) — he is at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`);
    return i;
  }
  view(): EyeView {
    return { pos: { ...this.cam.position }, forward: this.cam.forward(), yaw: this.cam.yaw, fov: this.cam.fov, aspect: 16 / 9 };
  }
}

const DOWN = new Set(['dead', 'assassinated', 'finished']);
/** What the bot is told on a step: `foes` are the enemies the harness lets him fight (awake, near enough, …). */
export function senseFor(sim: { time: number; projectiles: readonly unknown[] }, player: Actor, foes: readonly Actor[], events: BenchEvent[]): BotSense {
  const p = player as unknown as { view(): CharacterView; hud(): { hp: number; shuriken: number; abilities?: BotSense['abilities']; prompt?: string | null }; faction: string };
  const hud = p.hud();
  return {
    t: sim.time, me: p.view(), hp: hud.hp, ammo: hud.shuriken, abilities: hud.abilities ?? [], prompt: hud.prompt,
    enemies: foes.filter((e) => e.alive()).map((e) => (e as unknown as { view(): CharacterView }).view()).filter((v) => !DOWN.has(v.anim)),
    projectiles: (sim.projectiles as { view(): BotSense['projectiles'][number] }[]).map((q) => q.view()).filter((v) => v.owner !== p.faction && !v.stuck),
    events,
    dist: (v) => Math.hypot(v.pos.x - player.pos.x, v.pos.z - player.pos.z),
    chest: (v) => ({ x: v.pos.x, y: v.pos.y + 1, z: v.pos.z }),
    aim: (target, down = [], pressed = [], released = []) => {
      const from = chestOf(player), d = { x: target.x - from.x, y: target.y - from.y, z: target.z - from.z }, l = Math.hypot(d.x, d.y, d.z) || 1;
      const inp = scriptedInput(down as never, pressed as never, released as never, yawOf(d));
      inp.cameraPitch = Math.asin(Math.max(-1, Math.min(1, d.y / l))); // (GameEye.see publishes the camera from these)
      return inp;
    },
  };
}
/** An enemy's view while it lives, inside a portal too: `FighterOptions.view`. */
export const viewOf = (foes: readonly Actor[]) => (id: number): CharacterView | null => {
  const a = foes.find((q) => q.id === id) as unknown as { hp(): number; view(): CharacterView } | undefined;
  return a && a.hp() > 0 ? a.view() : null;
};

export type StrikeKind = 'windup' | 'portal';
/** One strike against him, on this step. */
export interface StrikeNow {
  id: number;
  kind: StrikeKind;
  /** sim seconds: now, when its warning opened, when its leap launches (a portal strike), when its cut lands */
  t: number;
  shownAt: number;
  launchesAt: number | null;
  landsAt: number;
  /** the enemy on this step (a white in its portal has little `presence` yet), and a portal's arrival point */
  enemy: { pos: Vec3; yaw: number; presence: number; anim: string };
  arrival: Vec3 | null;
  him: { pos: Vec3; vel: Vec3; yaw: number };
  eye: EyeView;
  /** nothing solid between the camera and `p`? (being in the frame is the model's to judge) */
  clear(p: Vec3): boolean;
  /** one number in [0, 1) for this strike, the same whatever model runs */
  u: number;
}
/** 'in' = toward the striker (a portal) or the nearest enemy (a wind-up); 'moving' = the way he already moves, else 'in'. */
export type RollWay = 'in' | 'moving' | 'left' | 'right' | 'back';
/** Called on EVERY step while a strike is open and unanswered: when he rolls and which way, or null (not noticed so far). The
 *  latest answer counts until its time comes. */
export type Notice = (s: StrikeNow) => { at: number; way: RollWay } | null;

const REACT = (u: number) => 0.25 + (u * 2 - 1) * 0.04;
/** decentBot's reaction, 0.25 s ± 0.04 after the warning opens, for a portal as for a wind-up; he notices every strike.
 *  AGAINST A PORTAL THIS IS TOO EARLY: the cut lands 0.8 s after the warning and the roll covers him for 0.3 s, so it lands
 *  about as often as on a player who does not roll (fighter.test.ts prints the split). */
export const everyStrike: Notice = (s) => ({ at: s.shownAt + REACT(s.u), way: 'in' });
/** The same reaction, to what threatens him: a wind-up as it starts, a portal's strike as the white LEAPS out of it. */
export const onLaunch: Notice = (s) => ({ at: (s.launchesAt ?? s.shownAt) + REACT(s.u), way: 'in' });

/** The player who WAITS FOR THE BLOW: he has seen the warning for 0.25 s at least and rolls `lead` s before it lands (the length
 *  the enemy's own `enemyTelegraph` gives), ± 0.04. For long tells: a heavy's, a boss's. */
export const beforeBlow = (lead = 0.15, way: RollWay = 'in'): Notice => (s) => ({ at: Math.max(s.shownAt + 0.25, s.landsAt - lead + (s.u * 2 - 1) * 0.04), way });
/** onLaunch, for what he can SEE: from the leap on (a wind-up: from its start) `sees` is asked on every step, and he rolls
 *  0.25 s ± 0.04 after the first step that says yes; a strike he never sees he never answers. One per fight (it remembers). */
export function onSeenLeap(sees: (s: StrikeNow) => boolean): Notice {
  const seen = new Map<string, number>();
  return (s) => {
    if (s.t < (s.launchesAt ?? s.shownAt) - 1e-9) return null;
    const k = `${s.id}:${s.shownAt}`;
    if (!seen.has(k) && sees(s)) seen.set(k, s.t);
    const at = seen.get(k);
    return at === undefined ? null : { at: at + REACT(s.u), way: 'in' };
  };
}

export interface FighterOptions {
  eye: GameEye;
  seed: number;
  physics: PhysicsWorld;
  /** any enemy's view by id, those inside a portal too (`sense.enemies` leaves them out until they have a body) */
  view(id: number): CharacterView | null;
  notice?: Notice;
  /** an ordinary wind-up is a strike against him when it starts within this distance, m (default 3.2, decentBot's; a boss's rush
   *  starts farther off) */
  windupWithin?: number | ((v: CharacterView) => number);
  /** when that wind-up's blow arrives, sim s (default: when its warning ends). For one that must cross the ground first: a
   *  charge's `shownAt + duration + (distance − reach) / speed` */
  blowAt?: (w: { view: CharacterView; shownAt: number; duration: number; distance: number }) => number;
  /** the share of strikes he does not answer at all (default 0.2, decentBot's) */
  miss?: number;
  hint?: RhythmHint;
  /** his attacks (default `decentBot(hint)`: light swings only, which a guard throws back; `withHeavyPlay(…)` answers one) */
  swords?: BotMaker;
  /** OPTION (off): he goes for an enemy only while nothing solid is between them, or was not in the last second */
  sightGate?: boolean;
}
export type HitWhy = 'no roll' | 'missed (by the dice)' | 'too early' | 'too late';
export interface StrikeLog {
  id: number;
  kind: StrikeKind;
  shownAt: number;
  landsAt: number;
  /** when his roll began (the `dodge` event), when it was asked for, and what became of the strike */
  rolledAt: number | null;
  askedAt: number | null;
  hitAt: number | null;
  why: HitWhy | null;
}

interface Open extends StrikeLog { launchesAt: number | null; arrival: Vec3 | null; u: number; missed: boolean; plan: { at: number; way: RollWay } | null; done: boolean }

export function fighterBot(o: FighterOptions): { decide(s: BotSense): InputState | null; strikes: StrikeLog[] } {
  const notice = o.notice ?? everyStrike, miss = o.miss ?? 0.2;
  const swords = (o.swords ?? decentBot(o.hint ?? hintFor()))(new Rng(o.seed));
  // (a stream of its own, two numbers a strike whatever the model answers: every model meets the same jitter and misses)
  const dice = new Rng(o.seed * 6151 + 29);
  const strikes: Open[] = [];
  const prev = new Map<number, string>(), told = new Map<number, { t: number; duration: number }>(), seenAt = new Map<number, number>();
  const chest = (p: Vec3): Vec3 => ({ x: p.x, y: p.y + 1, z: p.z });
  const open = (id: number, kind: StrikeKind, shownAt: number, duration: number, arrival: Vec3 | null) => {
    const u = dice.next(), missed = dice.next() < miss;
    strikes.push({ id, kind, shownAt, landsAt: shownAt + duration, launchesAt: kind === 'portal' ? shownAt + duration - PHANTOM.leapTime : null, arrival, u, missed, plan: null, done: false, rolledAt: null, askedAt: null, hitAt: null, why: null });
  };
  return {
    strikes,
    decide(s) {
      // what became of the open strikes, and the new ones
      const appeared = new Map<number, Vec3>();
      for (const e of s.events) {
        const p = e.p as { id?: number; actorId?: number; enemyId?: number; attackerId?: number; targetId?: number; damage?: number; phase?: string; to?: Vec3; duration?: number; kind?: string };
        if (e.type === 'dodge' && p.id === s.me.id) {
          const q = strikes.filter((k) => k.askedAt !== null && k.rolledAt === null).pop();
          if (q) q.rolledAt = e.time;
        } else if (e.type === 'teleport' && p.phase === 'appear') appeared.set(p.actorId!, { ...p.to! });
        else if (e.type === 'enemyTelegraph') {
          told.set(p.enemyId!, { t: e.time, duration: p.duration! });
          const at = appeared.get(p.enemyId!);
          if (at) open(p.enemyId!, 'portal', e.time, p.duration!, at);
        } else if (e.type === 'teleportCancelled') {
          for (const k of strikes) if (k.id === p.actorId && k.landsAt >= e.time) k.done = true;
        } else if (e.type === 'hit' && p.targetId === s.me.id && (p.damage ?? 0) > 0) {
          const k = strikes.filter((q) => q.id === p.attackerId && q.hitAt === null && Math.abs(e.time - q.landsAt) < 0.5).pop();
          if (!k) continue;
          k.hitAt = e.time;
          k.done = true;
          k.why = k.rolledAt !== null ? (k.rolledAt + MOVE.dodgeIFrameEnd < e.time ? 'too early' : 'too late') : k.missed ? 'missed (by the dice)' : k.askedAt !== null || (k.plan && k.plan.at > e.time) ? 'too late' : 'no roll';
        }
      }
      for (const n of s.enemies) {
        // (a wind-up: decentBot's rule — it starts within `windupWithin`; its length from the warning's own event)
        const within = typeof o.windupWithin === 'function' ? o.windupWithin(n) : (o.windupWithin ?? 3.2);
        if (n.anim === 'windup' && prev.get(n.id) !== 'windup' && s.dist(n) < within) {
          const w = told.get(n.id), duration = w && s.t - w.t < 0.1 ? w.duration - (s.t - w.t) : 0.5;
          open(n.id, 'windup', s.t, o.blowAt ? o.blowAt({ view: n, shownAt: s.t, duration, distance: s.dist(n) }) - s.t : duration, null);
        }
        prev.set(n.id, n.anim);
      }
      // who he fights: decentBot's sense, with the wind-ups renamed so that only `notice` answers them (still a threat to it)
      let foes = s.enemies;
      if (o.sightGate) {
        for (const n of foes) if (o.physics.lineOfSight(chest(s.me.pos), chest(n.pos))) seenAt.set(n.id, s.t);
        foes = foes.filter((n) => s.t - (seenAt.get(n.id) ?? -Infinity) <= 1);
      }
      const near = foes.reduce<CharacterView | null>((b, e) => (!b || s.dist(e) < s.dist(b) ? e : b), null);
      // the open strikes, asked on every step until he rolls or they are over
      const eye = o.eye.view();
      let roll: Open | null = null;
      for (const k of strikes) {
        if (k.done || k.missed || k.askedAt !== null) continue;
        if (s.t > k.landsAt + 0.05) { k.done = true; continue; }
        const v = o.view(k.id);
        if (!v) { k.done = true; continue; }
        const now = notice({
          id: k.id, kind: k.kind, t: s.t, shownAt: k.shownAt, launchesAt: k.launchesAt, landsAt: k.landsAt,
          enemy: { pos: { ...v.pos }, yaw: v.yaw, presence: v.presence ?? 1, anim: v.anim }, arrival: k.arrival,
          him: { pos: { ...s.me.pos }, vel: { ...s.me.vel }, yaw: s.me.yaw }, eye, clear: (p) => o.physics.lineOfSight(eye.pos, p), u: k.u,
        });
        if (now) k.plan = now;
        if (!roll && k.plan && k.plan.at <= s.t + 1e-9) roll = k;
      }
      if (roll) {
        roll.askedAt = s.t;
        const v = o.view(roll.id)!, way = roll.plan!.way;
        const speed = Math.hypot(s.me.vel.x, s.me.vel.z);
        if (way === 'moving' && speed > 1) {
          // (the stick, not the camera: the nearest of eight directions to the way he moves, seen from where the camera looks)
          const a = Math.atan2(s.me.vel.x, s.me.vel.z) - eye.yaw, f = Math.cos(a), r = -Math.sin(a);
          const keys = [...(f > 0.38 ? ['forward'] : f < -0.38 ? ['back'] : []), ...(r > 0.38 ? ['right'] : r < -0.38 ? ['left'] : [])];
          return scriptedInput(keys as never, ['dodge'], [], eye.yaw);
        }
        const to = roll.kind === 'portal' ? v.pos : (near ?? v).pos;
        return s.aim(chest(to), [way === 'in' || way === 'moving' ? 'forward' : way], ['dodge']);
      }
      if (!near) return null;
      return swords({ ...s, enemies: foes.map((n) => (n.anim === 'windup' ? { ...n, anim: 'attack' as CharacterView['anim'] } : n)) });
    },
  };
}
