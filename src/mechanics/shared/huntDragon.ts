// The hunting fire dragon: ONE dragon of fire a boss casts. It coils on the spot (its warning), then flies low over the
// ground after the player for a few seconds; one hit and it bursts, and water puts it out. It leaves no
// fire behind (it never touches fireField).
// It knows nothing about its caster: the owner says when a hit is allowed (`mayHurt`) and ends it (`end`).
//
// WHY IT STRIKES: near him (`strikeRange`) it slows down and turns almost on the spot, like a snake. Without that, one
// well-timed roll (3.8 m) always escaped, at any turn radius of the chase. A wider body was refused: what burns must be
// drawn that wide. The strike is slower than his run (8.5 m/s), so running away from it still works.
//
//   const dragon = new HuntDragon({ ownerId, at, yaw, mayHurt });
//   dragon.update(ctx);              // once per step, by its owner
//   dragon.view()                    // what is drawn: `line` is the very polyline the hit test uses; null once it is gone
//   if (twoWaysOut(ctx, player.pos, at)) …   // may it be cast here at all?
import type { Actor, SimContext } from '../../core/contract';
import type { Box3, Vec3 } from '../../core/math';
import { angleDiff, box3, clamp, distXZ, forwardFromYaw, lerp, wrapAngle, yawOf } from '../../core/math';
import { deliverHit, makeHit, type MechanicsHitInfo } from './damage';
import { stealthOf } from './perception';
import { isPlayerActor } from './player';
import { FIRE, HUNT_DRAGON, MOVE } from './tuning';

export interface HuntDragonNumbers {
  /** s: it coils where it was born, moves nowhere, hurts nobody. */
  coil: number;
  /** s of flight after the coil. */
  hunt: number;
  /** m/s in the chase. */
  speed: number;
  /** m: in the chase it turns at most speed / turnRadius rad/s. */
  turnRadius: number;
  /** m: nearer than this to him (its head to his feet, on the ground plane) it strikes like a snake. */
  strikeRange: number;
  /** m/s in the strike: slower than his run (8.5), so running away from it still works. */
  strikeSpeed: number;
  /** m: in the strike it turns at most strikeSpeed / strikeTurnRadius rad/s. */
  strikeTurnRadius: number;
  /** m of body behind the head that hurts (measured on the ground plane, like every distance to its line). */
  length: number;
  /** m to each side of its centre line. */
  halfWidth: number;
  /** m above the ground under it: a single jump (2.2 m) does not clear it, a double jump (3.8 m) does. */
  hurtHeight: number;
  damage: number;
  /** m: never born nearer than this to the player. The CASTER keeps this rule when it picks `at`; the dragon does not check it. */
  minBirth: number;
}

// (the numbers live in tuning.ts, with what each one answers)
export { HUNT_DRAGON };

/** 'water': the ground under its head lay under water (over a deck or a bridge it flies on). */
export type HuntDragonEnd = 'hit' | 'berserk' | 'wall' | 'water' | 'time' | 'owner';

export interface HuntDragonSpec {
  ownerId: number;
  /** Where it is born (on the ground). */
  at: Vec3;
  yaw: number;
  /** May its owner's fire hurt `victim` on this step? false = not now, asked again next step.
   *  A PURE QUESTION: it is asked on every step he is inside the shape, also on steps where the hit is then rolled through,
   *  so asking must not count as a hit (start no cooldown here). That a hit landed the owner learns from `endedBy() === 'hit'`. */
  mayHurt: (ctx: SimContext, victim: Actor) => boolean;
  numbers?: Partial<HuntDragonNumbers>;
}

export interface HuntDragonView {
  phase: 'coil' | 'hunt';
  /** 0..1 through the coil; 1 while it hunts. */
  coilT: number;
  /** Its centre line on the ground, head first, at most `length` long: EXACTLY what the hit test uses. In the coil: just the head. */
  line: Vec3[];
  halfWidth: number;
  hurtHeight: number;
  yaw: number;
  /** Seconds of flight left. */
  lifeLeft: number;
  /** It flies by the strike's numbers (near him; after losing him in a strike, until it burns out). Never in the coil. */
  striking: boolean;
  /** It has lost him (still Phase, or no living player): it flies straight on until it burns out. */
  lost: boolean;
}

/** Tolerance on sim-time comparisons (as fire.ts): ctx.time is itself a sum of steps. */
const EPS = 1e-9;
/** m: longest sub-step of the head's flight. */
const SUB_STEP = 0.1;
/** m: the head follows ground that rises at most this much in one sub-step. */
const HEAD_RISE = 0.6;
/** The box that must be free round the head: half width, and from / to above the ground the head is on. It starts above
 *  HEAD_RISE: its front reaches a step before the head is up on it, and a step it can climb must not burst it. */
const HEAD_BOX = { half: 0.3, from: 0.65, to: 1.2 };
/** m: feet this far under its ground are still touched. */
const HURT_BELOW = 0.6;
/** m above the ground and above his feet: between these two points nothing solid may stand, or he is sheltered. */
const REACH_UP = 0.5;
const KNOCKBACK = 2;

export class HuntDragon {
  readonly numbers: Readonly<HuntDragonNumbers>;
  private readonly spec: HuntDragonSpec;
  /** The path flown, head first, cut at exactly `length`: the hit test reads it and the view copies it. */
  private readonly path: Vec3[];
  private yaw: number;
  /** ctx.time of the first update: its one clock. */
  private born: number | null = null;
  private lastTime = -Infinity;
  private lost = false;
  private striking = false;
  private ended: HuntDragonEnd | null = null;
  /** Bodies that refused a hit and have not left its shape since: they are asked (`conditional`), not hit. */
  private readonly evaders = new Set<number>();
  private readonly headBox: Box3 = box3(0, 0, 0, 0, 0, 0);

  constructor(spec: HuntDragonSpec) {
    this.spec = spec;
    this.numbers = Object.freeze({ ...HUNT_DRAGON, ...spec.numbers });
    this.path = [{ ...spec.at }];
    this.yaw = spec.yaw;
  }

  alive(): boolean {
    return this.ended === null;
  }

  endedBy(): HuntDragonEnd | null {
    return this.ended;
  }

  /** The ONE place that ends it from outside (the owner's death, a phase change, a reset). Safe to repeat. */
  end(): void {
    this.burst('owner');
  }

  /** Once per step; a second call at the same ctx.time does nothing. */
  update(ctx: SimContext): void {
    if (!this.alive() || ctx.time === this.lastTime) return;
    this.lastTime = ctx.time;
    this.born ??= ctx.time;
    const n = this.numbers;
    const age = ctx.time - this.born;
    const hunting = age >= n.coil - EPS;
    const player = ctx.player;
    const head = this.path[0];
    const dist = player ? distXZ(head, player.pos) : Infinity;
    if (!this.lost) {
      // (once it has lost him this stands: it flies on at the speed of that step)
      if (hunting) this.striking = dist < n.strikeRange;
      // lost for good: he may reappear, it never turns again. In the coil he may vanish and come back
      if (!player || !player.alive() || (hunting && stealthOf(player).phased === true)) this.lost = true;
    }
    // (while he only blinks it keeps its heading)
    const wish = player && !this.lost && !unseen(player) && dist > 1e-6 ? yawOf({ x: player.pos.x - head.x, y: 0, z: player.pos.z - head.z }) : this.yaw;
    if (!hunting) {
      this.yaw = wish;
      return;
    }
    if (age >= n.coil + n.hunt - EPS) return this.burst('time');
    const speed = this.striking ? n.strikeSpeed : n.speed;
    const most = (speed / (this.striking ? n.strikeTurnRadius : n.turnRadius)) * ctx.dt;
    this.yaw = wrapAngle(this.yaw + clamp(angleDiff(this.yaw, wish), -most, most));
    const stopped = this.fly(ctx, speed * ctx.dt);
    if (stopped) return this.burst(stopped);
    this.trim();
    this.touch(ctx);
  }

  view(): HuntDragonView | null {
    if (!this.alive()) return null;
    const n = this.numbers;
    const age = this.born === null ? 0 : this.lastTime - this.born;
    const coiling = age < n.coil - EPS;
    return {
      phase: coiling ? 'coil' : 'hunt',
      coilT: coiling ? clamp(age / n.coil, 0, 1) : 1,
      line: this.path.map((p) => ({ ...p })),
      halfWidth: n.halfWidth,
      hurtHeight: n.hurtHeight,
      yaw: this.yaw,
      lifeLeft: coiling ? n.hunt : Math.max(0, n.coil + n.hunt - age),
      striking: this.striking,
      lost: this.lost,
    };
  }

  /** The first end stands. */
  private burst(by: HuntDragonEnd): void {
    this.ended ??= by;
  }

  /** Move the head `dist` along its heading, on the ground. Returns what ended it on the way, or null. */
  private fly(ctx: SimContext, dist: number): 'wall' | 'water' | null {
    const at = this.path[0];
    // born on water: only its first step has to ask, every later start was asked as the end of a sub-step
    if (this.path.length === 1 && underWater(ctx, at.x, at.z, at.y + HEAD_RISE)) return 'water';
    const f = forwardFromYaw(this.yaw);
    const steps = Math.max(1, Math.ceil(dist / SUB_STEP - EPS));
    const d = dist / steps;
    for (let i = 0; i < steps; i++) {
      const from = this.path[0];
      const x = from.x + f.x * d;
      const z = from.z + f.z * d;
      const ground = ctx.physics.groundHeight(x, z, from.y + HEAD_RISE).y;
      let y = ground;
      if (y - from.y > HEAD_RISE + EPS) return 'wall'; // (terrain is reported however high it is)
      if (!this.headFits(ctx, x, y, z)) {
        // off a ledge: the ledge behind it still stands in the box at the lower ground, so it glides on at its height first
        if (y >= from.y || !this.headFits(ctx, x, from.y, z)) return 'wall';
        y = from.y;
      }
      if (inWater(ctx, x, z, ground)) return 'water'; // (the ground, not `y`: gliding off a bank it is over the river already)
      this.path.unshift({ x, y, z });
    }
    return null;
  }

  private headFits(ctx: SimContext, x: number, y: number, z: number): boolean {
    const b = this.headBox;
    b.min.x = x - HEAD_BOX.half;
    b.max.x = x + HEAD_BOX.half;
    b.min.y = y + HEAD_BOX.from;
    b.max.y = y + HEAD_BOX.to;
    b.min.z = z - HEAD_BOX.half;
    b.max.z = z + HEAD_BOX.half;
    return ctx.physics.isFree(b);
  }

  /** Cut the path at exactly `length` behind the head (the last point slides along its own segment). */
  private trim(): void {
    const p = this.path;
    let left = this.numbers.length;
    for (let i = 1; i < p.length; i++) {
      const seg = distXZ(p[i - 1], p[i]);
      if (seg < left) {
        left -= seg;
        continue;
      }
      const t = seg > 0 ? left / seg : 0;
      p[i].x = lerp(p[i - 1].x, p[i].x, t);
      p[i].y = lerp(p[i - 1].y, p[i].y, t);
      p[i].z = lerp(p[i - 1].z, p[i].z, t);
      p.length = i + 1;
      return;
    }
  }

  private touch(ctx: SimContext): void {
    for (const a of ctx.actors) {
      if (a.faction === 'enemy' || !a.alive()) continue;
      const near = this.nearest(a);
      if (!near) {
        this.evaders.delete(a.id); // out of its shape: the next touch starts afresh
        continue;
      }
      if (unseen(a) || standsInWater(ctx, a) || !this.reaches(ctx, near, a) || !this.spec.mayHurt(ctx, a)) continue;
      if (!this.alive()) return; // (its owner ended it while answering)
      this.hurt(ctx, a);
      if (!this.alive()) return;
    }
  }

  /** The point of its centre line nearest to the middle of his feet, or null when he is outside its shape (too far from the
   *  line, or from the ground at that point). */
  private nearest(a: Actor): Vec3 | null {
    const b = a.bounds();
    const x = (b.min.x + b.max.x) / 2;
    const z = (b.min.z + b.max.z) / 2;
    const p = this.path;
    let best = Infinity;
    const at: Vec3 = { ...p[0] };
    for (let i = 1; i < p.length; i++) {
      const dx = p[i].x - p[i - 1].x;
      const dz = p[i].z - p[i - 1].z;
      const l2 = dx * dx + dz * dz;
      const t = l2 > 0 ? clamp(((x - p[i - 1].x) * dx + (z - p[i - 1].z) * dz) / l2, 0, 1) : 0;
      const px = p[i - 1].x + dx * t;
      const pz = p[i - 1].z + dz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d >= best) continue;
      best = d;
      at.x = px;
      at.y = lerp(p[i - 1].y, p[i].y, t);
      at.z = pz;
    }
    const up = b.min.y - at.y;
    return best <= this.numbers.halfWidth && up >= -HURT_BELOW && up <= this.numbers.hurtHeight ? at : null;
  }

  /** A wall shelters him: its body is wider than its head, so its shape alone would burn through a thin one. */
  private reaches(ctx: SimContext, from: Vec3, a: Actor): boolean {
    const b = a.bounds();
    return ctx.physics.lineOfSight({ x: from.x, y: from.y + REACH_UP, z: from.z }, { x: (b.min.x + b.max.x) / 2, y: b.min.y + REACH_UP, z: (b.min.z + b.max.z) / 2 });
  }

  private hurt(ctx: SimContext, a: Actor): void {
    const hit: MechanicsHitInfo = makeHit({ id: this.spec.ownerId, pos: this.path[0] }, a, { kind: 'enemyFire', damage: this.numbers.damage, knockback: KNOCKBACK });
    if (this.evaders.has(a.id)) {
      // he evaded it in this same pass: ask until he could be hurt, so one roll is never rewarded step after step.
      // Only the player answers a conditional hit; anyone else is left alone until he has left the shape.
      if (!isPlayerActor(a)) return;
      const asked = deliverHit(ctx, a, { ...hit, conditional: true });
      if (asked.evadedBy === 'berserk') return this.burst('berserk');
      if (!asked.withheld) return;
    }
    const res = deliverHit(ctx, a, hit);
    if (res.applied) this.burst('hit');
    else if (res.evadedBy === 'berserk') this.burst('berserk');
    else this.evaders.add(a.id);
  }
}

/** Not there to be followed or touched on this step: the still Phase, a Phase step's blink, a spawn-in. */
function unseen(a: Actor): boolean {
  const s = stealthOf(a);
  return s.phased === true || s.untargetable === true;
}

/** Does ground at height `ground` lie under enough water to put fire out? `waterAt().depth` is measured from the riverbed
 *  and knows no deck, so the depth is taken from the ground itself; without a deck it is the very test of fire.ts. */
function inWater(ctx: SimContext, x: number, z: number, ground: number): boolean {
  const w = ctx.physics.waterAt(x, z);
  return !!w && w.surfaceY - ground > FIRE.waterDepth;
}

/** The same, for the highest ground at or below `fromY`. */
const underWater = (ctx: SimContext, x: number, z: number, fromY: number): boolean => inWater(ctx, x, z, ctx.physics.groundHeight(x, z, fromY).y);

/** As fire.ts asks it for a body: at the middle of his feet. The ground under them counts, not their height: a jump out of
 *  the water stays safe, a man on a bridge does not stand in the river. */
function standsInWater(ctx: SimContext, a: Actor): boolean {
  const b = a.bounds();
  return underWater(ctx, (b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2, b.min.y);
}

// ---------------------------------------------------------------------------
// May it be cast here? Room to run.
// ---------------------------------------------------------------------------
/** What a running player can cross: samples every `every` m, his body (radius, from / to above the ground), a step up,
 *  a drop, and water (m deep over the floor he runs on, so a deck over a river is floor). The step is the motor's own: he
 *  walks up that much and no more. The body starts just above it: his front reaches a step he can take before his feet are
 *  up, and would end the run there. Only 1 mm above (core's contact tolerance), or a step between the two would be neither
 *  floor nor wall and he would run through it. */
const RUN = { every: 0.5, radius: 0.35, from: MOVE.stepHeight + 0.001, to: 1.6, stepUp: MOVE.stepHeight, drop: 1, water: 0.4 };
const RAYS = 24;
const MAX_RUN = 12;
/** A way out leads within this of straight away from the threat, and two of them are further apart than `APART`. */
const AWAY = (100 * Math.PI) / 180;
const APART = (60 * Math.PI) / 180;

const rayYaw = (i: number, rays: number): number => (i / rays) * Math.PI * 2;

/** Clear straight runs from `from` (feet), in `rays` directions: metres of floor a running player has, up to `max`.
 *  Run i leads along yaw i / rays · 2π. */
export function clearRuns(ctx: SimContext, from: Vec3, o: { rays?: number; max?: number; inside?: (p: Vec3) => boolean } = {}): number[] {
  const rays = o.rays ?? RAYS;
  const max = o.max ?? MAX_RUN;
  const start = ctx.physics.groundHeight(from.x, from.z, from.y + RUN.stepUp).y;
  const samples = Math.ceil(max / RUN.every - EPS);
  const out: number[] = [];
  for (let i = 0; i < rays; i++) {
    const f = forwardFromYaw(rayYaw(i, rays));
    let y = start;
    let clear = 0;
    for (let k = 1; k <= samples; k++) {
      const d = Math.min(max, k * RUN.every);
      const p = { x: from.x + f.x * d, y: 0, z: from.z + f.z * d };
      p.y = ctx.physics.groundHeight(p.x, p.z, y + RUN.stepUp).y;
      if (!runnable(ctx, p, y) || (o.inside && !o.inside(p))) break;
      y = p.y;
      clear = d;
    }
    out.push(clear);
  }
  return out;
}

/** Can he run on to `p` (on the ground), coming from ground at `y`? */
function runnable(ctx: SimContext, p: Vec3, y: number): boolean {
  if (p.y - y > RUN.stepUp + EPS || y - p.y > RUN.drop + EPS) return false;
  const water = ctx.physics.waterAt(p.x, p.z);
  if (water && water.surfaceY - p.y > RUN.water) return false;
  const over = Math.max(p.y, y); // (stepping down, his body passes over the ledge he leaves)
  const body = box3(p.x - RUN.radius, over + RUN.from, p.z - RUN.radius, p.x + RUN.radius, over + RUN.to, p.z + RUN.radius);
  if (!ctx.physics.isFree(body)) return false;
  body.min.y = p.y; // (zones are tested from the feet: a low kill volume counts)
  return !ctx.physics.inZone(body, 'killVolume') && !ctx.physics.inZone(body, 'deepWater');
}

/** The design's rule: at least two directions with `need` m (12) of clear floor, both leading away from `threat` (within
 *  100° of straight away from it), and more than 60° apart.
 *  It knows walls, drops, water and kill zones, but NOT fire or guards: the caster's `inside` must refuse both. */
export function twoWaysOut(ctx: SimContext, from: Vec3, threat: Vec3, o: { need?: number; inside?: (p: Vec3) => boolean } = {}): boolean {
  const need = o.need ?? MAX_RUN;
  const runs = clearRuns(ctx, from, { rays: RAYS, max: need, inside: o.inside });
  // (a threat on the very spot has no "away": every direction leads away from it)
  const away = distXZ(from, threat) > 1e-6 ? yawOf({ x: from.x - threat.x, y: 0, z: from.z - threat.z }) : null;
  const ways: number[] = [];
  for (let i = 0; i < runs.length; i++) {
    const yaw = rayYaw(i, RAYS);
    if (runs[i] < need - EPS || (away !== null && Math.abs(angleDiff(away, yaw)) > AWAY + EPS)) continue;
    if (ways.some((w) => Math.abs(angleDiff(w, yaw)) > APART + EPS)) return true;
    ways.push(yaw);
  }
  return false;
}
