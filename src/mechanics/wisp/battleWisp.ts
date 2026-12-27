// THE GARDEN's WISPS (the Mechanics Lead's garden-battle.md, 1 and 4): act 4's own. Three rise at the lake's edge as the act opens, and one more where each
// of its whites and reds falls, 1.5 s after his fall. At most four are up at once: whoever is owed one meanwhile waits until one falls. Never an eighth.
// Every one rises IN THE PLAYER's PICTURE and at least 5 m from him, on the battle's ground, behind the wisp's own mark ('wispRise'). What each does
// once it has risen is wisp.ts's (WispHost.garden: its full part in the battle).
//
// The keeper names the act whose ground they keep to. Whoever runs the battle calls `start` as it opens, `step` once per sim step from then on, `leaves` for whoever
// breaks off, `end` as the battle is won, and `reset` as it starts over. FALLEN means seen dead here (hp 0) after he was seen alive in this act, as in
// enemies/battle.ts: one who is merely gone has not fallen.
import type { Actor, Level, SimContext } from '../../core/contract';
import { distXZ, type Box3, type Vec3 } from '../../core/math';
import type { PhysicsWorld } from '../../core/physics';
import { squadFor, type Squad } from '../enemies';
import { battleOf, onGround, standsBy } from '../shared/battle';
import { inPicture } from '../shared/perception';
import { ghostSpotOk, WISP, WispActor, type WispFlock, type WispHost } from './wisp';

export const GARDEN_WISP = {
  /** wisps that rise as the act opens */
  initialCount: 3,
  /** s from a ninja's fall to his wisp's rise (its mark, then WISP.rise.time until it can act) */
  riseDelay: 1.5,
  /** At most so many up at once, the rising ones included. */
  maxAlive: 4,
  /** ... and so many in one attempt: the first three, and one for each of the act's two whites and two reds. */
  totalCap: 7,
  /** m from the player, at least, to a place of rise */
  minRiseDist: 5,
  /** In a battle with named rise areas, leave him another metre. */
  areaRiseDist: 6,
  /** m between the named spots of the first ones, and from the places they take instead to any other wisp */
  spotGap: 5,
  /** m from a later one's place of rise to any other wisp */
  bodyGap: 1.5,
  /** s after which a place is looked for again where there was none (he looks at a wall, or away from the ground) */
  retry: 0.25,
  /** the search round the named spot, or round where he fell: circles `step` m apart, out to `reach` m */
  search: { step: 1, reach: 40 },
  /** m over the floor at which its mark must be in the picture (its chest too: WISP.chest) */
  markHeight: 0.1,
} as const;

export interface GardenWispSpec {
  readonly groupId: number;
  /** where the first ones rise, at the lake's edge: at least GARDEN_WISP.initialCount, on the ground, spotGap m apart */
  readonly spots: readonly Vec3[];
  /** Where any wisp may rise, including one owed for a fall elsewhere. Absent: the whole ground as before. */
  readonly areas?: readonly { x0: number; z0: number; x1: number; z1: number }[];
  /** ids of the act's whites and reds: for each of them that falls, one wisp */
  readonly members: readonly number[];
  /** the act's keeper: as he falls it is all over, in that very step. Absent: only `end` says so. */
  readonly keeper?: number;
}

/** A wisp still to rise. */
interface Owed {
  /** sim time from which it may */
  readonly due: number;
  /** where, if the place is fit: a named spot, or the body of the one who fell (it may still slide) */
  readonly near: { readonly pos: Vec3 };
  readonly gap: number;
  /** the fallen one's id; null: one of the first */
  readonly of: number | null;
}

export class GardenWisps implements WispFlock {
  readonly leadAim = WISP.charge.leadAim;
  readonly windup = WISP.charge.windup;
  private readonly ground: readonly Box3[];
  private readonly members: ReadonlySet<number>;
  private readonly host: WispHost;
  private physics: PhysicsWorld | null = null;
  private on = false;
  private readonly up: WispActor[] = [];
  private owed: Owed[] = [];
  /** wisps granted in this attempt: risen, or still owed */
  private granted = 0;
  private rose = 0;
  private askAt = -Infinity;
  /** its keeper stood by in the step before */
  private keeperWaits = false;
  private chargeOwner: WispActor | null = null;
  /** who has been seen alive in this act (the actor himself, not his id) */
  private stood = new WeakSet<Actor>();
  /** whose fall has been counted, or never will be (he breaks off) */
  private readonly settled = new Set<number>();

  constructor(level: Level, private readonly spec: GardenWispSpec) {
    const { groupId, spots, members, keeper } = spec, name = `[wisps] battle ${groupId}`;
    const battle = battleOf(level, groupId);
    const act = keeper === undefined ? undefined : battle?.acts?.find((a) => a.keeper === keeper);
    const actGround = act?.roams ? battle?.ground : act?.ground;
    const ground = actGround ?? battle?.ground;
    if (!ground) throw new Error(`${name} has no ground for its wisps`);
    const first = spots.slice(0, GARDEN_WISP.initialCount);
    if (first.length < GARDEN_WISP.initialCount) throw new Error(`${name}: ${first.length} spots for its first ${GARDEN_WISP.initialCount} wisps`);
    first.forEach((a, i) => {
      if (!onGround(act?.ground ?? ground, a.x, a.z)) throw new Error(`${name}: spot ${i + 1} is outside its ground`);
      if (first.some((b, k) => k < i && distXZ(a, b) < GARDEN_WISP.spotGap)) throw new Error(`${name}: spot ${i + 1} is nearer than ${GARDEN_WISP.spotGap} m to another`);
    });
    this.ground = ground;
    // Autumn owes only the three waiting for the Lady's release, never another for a fallen member.
    const autumn = keeper !== undefined && level.spawns.enemies.some(e => e.id === keeper && e.sorceressSeason === 'autumn');
    this.members = new Set(autumn ? [] : members);
    this.host = {
      id: keeper ?? members[0] ?? -1, // (whose they are: only that there is someone is ever read)
      battleGroup: groupId,
      garden: true,
      actGround,
      alive: () => this.on,
      wispQuiet: () => false,
      plannedCuts: () => [],
      wispInCourt: (p) => onGround(ground, p.x, p.z),
      wispSquad: (): Squad | null => (this.physics ? squadFor(this.physics, groupId) : null),
    };
  }

  // ---------------------------------------------------------------- the one charge claim (WispFlock)
  chargeFree(w: WispActor): boolean {
    return this.chargeOwner === null || this.chargeOwner === w;
  }
  claimCharge(w: WispActor): void {
    this.chargeOwner = w;
  }
  releaseCharge(w: WispActor, now: number): void {
    if (this.chargeOwner !== w) return;
    this.chargeOwner = null;
    this.host.wispSquad()?.turn?.end(w.id, now);
  }

  // ---------------------------------------------------------------- for whoever runs the battle
  /** Those up now, the rising ones included. */
  active(): WispActor[] {
    return this.up.filter((w) => w.active());
  }
  counts(): { risen: number; up: number; owed: number } {
    return { risen: this.rose, up: this.active().length, owed: this.owed.length };
  }

  /** ACT 4 OPENS: the first ones rise in this very step. */
  start(ctx: SimContext): void {
    if (this.on) return;
    this.on = true;
    for (const pos of this.spec.spots.slice(0, GARDEN_WISP.initialCount)) this.owe({ due: ctx.time, near: { pos }, gap: GARDEN_WISP.spotGap, of: null });
    this.step(ctx);
  }

  /** Once per sim step. Nothing before `start` and after `end`. */
  step(ctx: SimContext): void {
    this.physics = ctx.physics;
    for (let i = this.up.length - 1; i >= 0; i--) if (this.up[i].gone()) this.up.splice(i, 1);
    if (!this.on) return;
    if (!ctx.player?.alive() || this.keeperFell(ctx)) return this.end(ctx);
    // (while its keeper stands by nothing rises, nor in the very step they are free: the leader first. Nobody is watched meanwhile: for who falls then none ever rises)
    const waited = this.keeperWaits;
    this.keeperWaits = this.spec.keeper !== undefined && standsBy(ctx.physics, { id: this.spec.keeper });
    if (waited || this.keeperWaits) return;
    this.watch(ctx);
    if (ctx.time < this.askAt - 1e-9) return;
    for (const o of [...this.owed].sort((a, b) => a.due - b.due)) {
      if (this.active().length >= GARDEN_WISP.maxAlive || ctx.time < o.due - 1e-9) return;
      const at = this.place(ctx, ctx.player, o);
      if (!at) {
        this.askAt = ctx.time + GARDEN_WISP.retry;
        return;
      }
      this.owed = this.owed.filter((q) => q !== o);
      this.raise(ctx, ctx.player, at, o.of);
    }
  }

  /** These break off and leave (BattleStep.breakOff): whatever becomes of them now, no wisp rises for them. */
  leaves(ids: readonly number[]): void {
    for (const id of ids) this.settled.add(id);
  }

  /** The act is over (its keeper fell, the battle is won, the player died): nothing more rises, and those up fade in this step, their marks and the turn with them. */
  end(ctx: SimContext): void {
    this.physics = ctx.physics;
    this.on = false;
    this.owed = [];
    for (const w of this.up) w.dissolve(ctx);
    this.chargeOwner = null;
  }

  /** The battle starts over: all of them gone at once, and nothing of the attempt kept. */
  reset(ctx: SimContext): void {
    this.end(ctx);
    for (const w of this.up) w.remove(ctx);
    this.up.length = 0;
    this.granted = this.rose = 0;
    this.askAt = -Infinity;
    this.keeperWaits = false;
    this.stood = new WeakSet();
    this.settled.clear();
  }

  // ---------------------------------------------------------------- who is owed one
  private owe(o: Owed): void {
    if (this.granted >= GARDEN_WISP.totalCap) return;
    this.granted++;
    this.owed.push(o);
  }
  private keeperFell(ctx: SimContext): boolean {
    let fell = false;
    for (const a of ctx.actors) {
      if (a.id !== this.spec.keeper) continue;
      if (a.hp() > 0) this.stood.add(a);
      else if (this.stood.has(a)) fell = true;
    }
    return fell;
  }
  private watch(ctx: SimContext): void {
    for (const a of ctx.actors) {
      if (!this.members.has(a.id) || a.id === this.spec.keeper) continue;
      // (hp, not alive(): a white between two portals lives)
      if (a.hp() > 0) this.stood.add(a);
      else if (this.stood.has(a) && !this.settled.has(a.id)) {
        this.settled.add(a.id);
        this.owe({ due: ctx.time + GARDEN_WISP.riseDelay, near: a, gap: GARDEN_WISP.bodyGap, of: a.id });
      }
    }
  }

  // ---------------------------------------------------------------- the rise
  private raise(ctx: SimContext, p: Actor, at: Vec3, of: number | null): void {
    const w = new WispActor(ctx.nextId(), this.host, at, this, of, p.pos);
    this.up.push(w);
    this.rose++;
    ctx.spawnActor(w);
    this.host.wispSquad()?.join(w);
    w.publishRise(ctx);
  }
  /** The named place itself, else the nearest fit one round it (on circles `search.step` m apart). Null: none now. */
  private place(ctx: SimContext, p: Actor, o: Owed): Vec3 | null {
    const { x, z } = o.near.pos, { step, reach } = GARDEN_WISP.search;
    // (from the lower of the two: one who fell on a wall's top has his wisp on the floor below, where the player can get at it)
    const from = Math.min(o.near.pos.y, p.pos.y) + 1.5;
    const here = this.fit(ctx, p, x, z, from, o.gap);
    if (here) return here;
    for (let r = step; r <= reach; r += step) {
      const n = Math.ceil((2 * Math.PI * r) / step);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 2 * Math.PI, q = this.fit(ctx, p, x + Math.sin(a) * r, z + Math.cos(a) * r, from, o.gap);
        if (q) return q;
      }
    }
    return null;
  }
  /** May one rise here: on the ground, far enough from him and from the others, a body's room, and in his picture, its mark and its chest? (The dear questions last.) */
  private fit(ctx: SimContext, p: Actor, x: number, z: number, from: number, gap: number): Vec3 | null {
    const { areas } = this.spec;
    if (areas && !areas.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1)) return null;
    const min = areas ? GARDEN_WISP.areaRiseDist : GARDEN_WISP.minRiseDist;
    if (!onGround(this.ground, x, z) || Math.hypot(x - p.pos.x, z - p.pos.z) < min) return null;
    if (this.up.some((w) => w.active() && Math.hypot(x - w.pos.x, z - w.pos.z) < gap)) return null;
    const { y } = ctx.physics.groundHeight(x, z, from);
    if (!Number.isFinite(y)) return null;
    for (const h of [WISP.chest, GARDEN_WISP.markHeight]) if (!inPicture(ctx, { x, y: y + h, z })) return null;
    const at = { x, y, z };
    return ghostSpotOk(ctx, this.host, at) ? at : null;
  }
}
