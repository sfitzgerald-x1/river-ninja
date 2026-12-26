// A WAVE DOWN A WALL (the Mechanics Lead's garden battle, sections 3 and 7A): six reds stand up on a wall's top, are seen there, leap down in
// plain sight, and begin nothing for a moment after they land. One WallWave is one wave; the caller asks step() once per sim step until it has begun.
//
// It needs no hook in ninja.ts: each red's own update() is bracketed (drive), nothing in him is replaced. On the top and in the air he STANDS BY
// (shared/battle.ts) during his own update alone: guard up, facing the player, starting nothing. Everybody else's blows find him as ever, because
// outside his own update he does not stand by. Gravity, landing, reactions and death are his own; only the way outward is moved here, through the
// physics (his own steering refuses, rightly, to step off a wall this high).
import { BODY_SIZE, type EnemySpawn, type SimContext } from '../../core/contract';
import { clamp, distXZ, forwardFromYaw, type Vec3 } from '../../core/math';
import { setStandsBy } from '../shared/battle';
import { inPicture } from '../shared/perception';
import { MOVE, NINJA } from '../shared/tuning';
import type { NinjaActor } from './ninja';
import { squadFor } from './squad';

export const WALL_WAVE = {
  /** reds in one wave */
  waveSize: 6,
  /** s they stand on the wall's top, as the sign, before anyone moves */
  signTime: 2.0,
  /** s a stretch that was outside his picture must have been in it before its signTime counts */
  inPictureHold: 0.5,
  /** s after which one comes down anyway, seen or not */
  signMaxWait: 4.0,
  /** m (XZ) from the player to a descent point, its top and its floor, when it is chosen */
  minDescentDist: 12,
  /** s after his feet touch the floor in which he begins nothing */
  landingQuiet: 1.0,
  /** m between two chosen points, on the top and on the floor */
  minSpacing: 2,
  /** the share of "straight ahead" (cosine to the camera's yaw, level) a point must exceed: 0 = nothing at his side or behind him */
  minFront: 0,
  /** m/s upward as he leaps off: a hop that is seen, and clears the lip */
  leapUp: 5,
  /** m/s outward at the most */
  leapOut: NINJA.chaseSpeed,
  /** s from leaving the wall's top to touching the floor, clamped for any wall height (Lead 3aed0ee3: 8 m, 11 m, 18 m) */
  descentMin: 1.5,
  descentMax: 2.5,
  /** m/s reference descent rate before clamping into [descentMin, descentMax] */
  descentRate: 8,
  /** s of initial upward hop before controlled descent speed takes over */
  hopTime: 0.15,
  /** m below the top at which he has left it (knocked off it during the sign, or landed) */
  offTop: 1,
} as const;

export interface DescentPoint {
  /** feet, on the wall's top */
  readonly top: Vec3;
  /** feet, on the floor below, clear of the wall */
  readonly floor: Vec3;
  /** the way he faces on the top */
  readonly yaw: number;
}

/** 'sign': on the top. 'coming': in the air. 'down': he has landed (quiet until `quietTo`, then an ordinary red). 'dead': wherever it was. */
export type WaveMemberPhase = 'sign' | 'coming' | 'down' | 'dead';
export interface WaveMember {
  readonly ninja: NinjaActor;
  readonly point: DescentPoint;
  readonly phase: WaveMemberPhase;
  /** sim time he left the top (null: not yet) */
  readonly leftAt: number | null;
  /** sim time his feet touched the floor (null: not yet) */
  readonly landedAt: number | null;
  /** sim time from which he may begin something (Infinity: not known yet) */
  readonly quietTo: number;
}
export interface WallWaveState {
  /** 'choosing': no fit stretch of wall yet. 'sign': somebody still stands on the top. 'coming': the rest are on their way. 'down': all have landed or died. */
  phase: 'choosing' | 'sign' | 'coming' | 'down';
  /** sim time they stood up (null: not yet) */
  signAt: number | null;
  /** somebody still on the top has not been in the player's picture long enough for his sign to count: for an arrow or a call at the screen's edge */
  unseen: boolean;
}
export interface WallWaveSpec {
  /** the battle's group: it must share a turn (Level.battles), or nothing could keep the landing quiet */
  readonly groupId: number;
  /** one spawn id for each red, at most WALL_WAVE.waveSize */
  readonly ids: readonly number[];
  readonly points: readonly DescentPoint[];
}

interface Member {
  ninja: NinjaActor;
  point: DescentPoint;
  phase: WaveMemberPhase;
  leftAt: number | null;
  landedAt: number | null;
  quietTo: number;
  /** sim time of his first step on the top */
  signAt: number | null;
  /** he has been in the picture without a break since */
  seenSince: number | null;
  /** his signTime counts from here */
  countsFrom: number | null;
  /** target descent duration (s) clamped to [descentMin, descentMax] for his wall height */
  descentTime: number;
}

const EPS = 1e-6;
/** Where he is looked for: his head. (His feet on a wall's top are hidden from below by its edge.) */
export const headAt = (feet: Vec3): Vec3 => ({ x: feet.x, y: feet.y + NINJA.eyeHeight, z: feet.z });

/**
 * `n` points for a wave, or null while there are not as many: each far enough from the player, in front of him and apart from the others. First those in
 * his picture, the nearest to its middle first; what is missing from the rest of what lies in front of him. Never one behind his back.
 */
export function chooseDescent(ctx: SimContext, points: readonly DescentPoint[], n: number): DescentPoint[] | null {
  const he = ctx.player;
  if (!he) return null;
  const f = forwardFromYaw(ctx.input.cameraYaw);
  const fit = points.flatMap((p) => {
    const d = distXZ(p.top, he.pos);
    if (Math.min(d, distXZ(p.floor, he.pos)) < WALL_WAVE.minDescentDist) return [];
    const front = ((p.top.x - he.pos.x) * f.x + (p.top.z - he.pos.z) * f.z) / d;
    if (front <= WALL_WAVE.minFront) return [];
    return [{ p, front, seen: inPicture(ctx, headAt(p.top)) }];
  });
  fit.sort((a, b) => Number(b.seen) - Number(a.seen) || b.front - a.front);
  const out: DescentPoint[] = [];
  for (const { p } of fit) {
    if (out.length === n) break;
    if (out.every((q) => distXZ(q.top, p.top) >= WALL_WAVE.minSpacing && distXZ(q.floor, p.floor) >= WALL_WAVE.minSpacing)) out.push(p);
  }
  return out.length === n ? out : null;
}

/** Target descent duration (s) from wall top to floor, clamped to [descentMin, descentMax] for any wall height. */
export const descentDuration = (height: number): number => clamp(height / WALL_WAVE.descentRate, WALL_WAVE.descentMin, WALL_WAVE.descentMax);

export class WallWave {
  /** Even slideTop holds a live sign. The mixed tide uses the same pin as a red wave,
   * rising from behind the coping instead of standing from a seated rest. */
  static pin(man: Pick<NinjaActor, 'pos' | 'vel'>, top: Vec3, rise = 1): void {
    Object.assign(man.pos, top);
    man.pos.y -= 1.9 * (1 - Math.min(1, rise));
    Object.assign(man.vel, { x: 0, y: 0, z: 0 });
  }
  private readonly wave: Member[] = [];
  private asking = 0;

  /** `make`: a red for this spawn (createNinja with the level and its weapons). He is put into the simulation here. */
  constructor(
    private readonly spec: WallWaveSpec,
    private readonly make: (spawn: EnemySpawn) => NinjaActor,
  ) {
    if (spec.ids.length < 1 || spec.ids.length > WALL_WAVE.waveSize) throw new Error(`[enemies] a wall wave is 1 to ${WALL_WAVE.waveSize} reds, not ${spec.ids.length}`);
  }

  get members(): readonly WaveMember[] {
    return this.wave;
  }

  /** Once per sim step, before it: chooses the points as soon as there are enough, and puts the reds on the wall. Afterwards it does nothing. */
  step(ctx: SimContext): void {
    if (this.wave.length > 0 || !ctx.player?.alive()) return;
    const { groupId, ids, points } = this.spec;
    // (without a shared turn nothing could hold a landed red back: better no wave at all than one that strikes as it lands)
    const squad = squadFor(ctx.physics, groupId);
    if (!squad.turn) throw new Error(`[enemies] wall wave: group ${groupId} is no battle of this level, so it has no shared turn`);
    const chosen = chooseDescent(ctx, points, ids.length);
    if (!chosen) {
      this.asking += ctx.dt;
      for (const id of ids) squad.wallRequests.set(id, this.asking);
      return;
    }
    chosen.forEach((point, i) => {
      // (seated until his first step, in which he learns of the player: so he STANDS UP on the top)
      const ninja = this.make({ id: ids[i], kind: 'ninja', pos: { ...point.top }, yaw: point.yaw, groupId, rest: 'sit' });
      const m: Member = { ninja, point, phase: 'sign', leftAt: null, landedAt: null, quietTo: Infinity, signAt: null, seenSince: null, countsFrom: null, descentTime: descentDuration(Math.max(1, point.top.y - point.floor.y)) };
      const own = ninja.update.bind(ninja);
      const ownView = ninja.view.bind(ninja);
      const reeling = (): boolean => {
        const a = ninja.debug().action;
        return a !== 'none' && a !== 'standUp';
      };
      ninja.update = (c: SimContext): void => this.drive(c, m, own);
      // (on a slideTop wall top he is held as the sign: show him standing, never falling)
      ninja.view = () => {
        const v = ownView();
        return m.phase === 'sign' && ninja.alive() && !reeling()
          ? { ...v, grounded: true, anim: v.anim === 'fall' || v.anim === 'jump' ? 'idle' : v.anim }
          : v;
      };
      this.wave.push(m);
      ctx.spawnActor(ninja);
    });
  }

  state(): WallWaveState {
    const on = this.wave.filter((m) => m.phase === 'sign');
    const phase = !this.wave.length ? 'choosing' : on.length ? 'sign' : this.wave.some((m) => m.phase === 'coming') ? 'coming' : 'down';
    return { phase, signAt: this.wave[0]?.signAt ?? null, unseen: on.some((m) => m.signAt !== null && m.countsFrom === null) };
  }

  /** One red's step, around his own. */
  private drive(ctx: SimContext, m: Member, own: (ctx: SimContext) => void): void {
    const n = m.ninja, turn = squadFor(ctx.physics, this.spec.groupId).turn;
    if (m.phase === 'dead') return own(ctx);
    if (!n.alive()) {
      m.phase = 'dead';
      turn?.hold(n.id, ctx.time); // (a fresh red may take his id: he is not to inherit the hold)
      return own(ctx);
    }
    if (m.phase === 'down') {
      // (told again in every step, right before his own: the battle's runner may have set a shorter one since)
      if (ctx.time < m.quietTo - EPS) turn?.hold(n.id, m.quietTo);
      return own(ctx);
    }
    if (m.signAt === null) {
      m.signAt = ctx.time;
      if (ctx.player?.alive()) n.notice(ctx, { ...ctx.player.pos }, 'group');
    }
    if (m.phase === 'sign') this.sign(ctx, m);
    if (m.phase === 'coming') this.outward(ctx, m);
    turn?.hold(n.id, Infinity);
    setStandsBy(ctx.physics, n.id, true);
    const act = n.debug().action;
    const pin = n.alive() && (
      (m.phase === 'sign' && (act === 'none' || act === 'standUp'))
      || (m.phase === 'coming' && act === 'none')
    );
    n.pinnedOnWall = pin;
    try {
      own(ctx);
    } finally {
      n.pinnedOnWall = false;
      setStandsBy(ctx.physics, n.id, false);
    }
    // (a wall top that sheds the player (slideTop) must still hold the wave during its sign, including standUp; a blow's action lets him fall off)
    if (m.phase === 'sign' && n.alive() && (n.debug().action === 'none' || n.debug().action === 'standUp')) {
      WallWave.pin(n, m.point.top);
    }
    // his feet touch the floor (or whatever he was knocked onto below the top: from there he goes on as any red)
    if (m.phase === 'coming' && n.alive() && n.pos.y <= m.point.top.y - WALL_WAVE.offTop && n.view().grounded) {
      m.phase = 'down';
      m.landedAt = ctx.time;
      // (one knocked off early is quiet no shorter than if he had stood the sign out)
      m.quietTo = Math.max(ctx.time, this.signOver(m)) + WALL_WAVE.landingQuiet;
      turn?.hold(n.id, m.quietTo);
    }
  }

  /** When his sign is over, as far as it is known now. */
  private signOver(m: Member): number {
    return Math.min((m.countsFrom ?? Infinity) + WALL_WAVE.signTime, m.signAt! + WALL_WAVE.signMaxWait);
  }

  private sign(ctx: SimContext, m: Member): void {
    const n = m.ninja, now = ctx.time;
    if (n.pos.y < m.point.top.y - WALL_WAVE.offTop) {
      // knocked off the wall by a blow: he is on his way down already
      m.phase = 'coming';
      m.leftAt = now;
      return;
    }
    const seen = inPicture(ctx, headAt(n.pos));
    m.seenSince = seen ? (m.seenSince ?? now) : null;
    if (m.countsFrom === null && m.seenSince !== null && (m.seenSince === m.signAt || now - m.seenSince >= WALL_WAVE.inPictureHold - EPS)) m.countsFrom = now;
    if (now < this.signOver(m) - EPS) return;
    // (his sign seen and over, he still goes only where the player sees it, until the longest wait is up)
    if (!seen && now < m.signAt! + WALL_WAVE.signMaxWait - EPS) return;
    if (n.debug().action !== 'none') return; // (he reels from a blow: when he stands again)
    m.phase = 'coming';
    m.leftAt = now;
    n.vel.y = WALL_WAVE.leapUp;
    ctx.events.emit('jump', { id: n.id, pos: { ...n.pos }, kind: 'ground' });
  }

  /** This step's part of the way out and down to his floor point, so he lands in [descentMin, descentMax] s whatever the wall's height. */
  private outward(ctx: SimContext, m: Member): void {
    const n = m.ninja, { floor } = m.point, dt = ctx.dt;
    if (n.debug().action !== 'none') return;
    const elapsed = ctx.time - (m.leftAt ?? ctx.time);
    const rem = Math.max(dt, m.descentTime - elapsed);
    const dx = floor.x - n.pos.x, dz = floor.z - n.pos.z, far = Math.hypot(dx, dz);
    if (far >= EPS) {
      const speed = Math.min(far / rem, WALL_WAVE.leapOut);
      const vel = { x: (dx / far) * speed, y: 0, z: (dz / far) * speed };
      ctx.physics.moveAndCollide({ pos: n.pos, vel, radius: BODY_SIZE.ninja.radius, height: BODY_SIZE.ninja.height }, dt, { wasGrounded: false });
    }
    if (elapsed >= WALL_WAVE.hopTime) {
      const dy = Math.max(0, n.pos.y - floor.y);
      n.vel.y = -(dy / rem) + MOVE.gravity * dt;
    }
  }
}
