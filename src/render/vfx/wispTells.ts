// The wisps' tells (the Hollow Ronin's ghost ninjas; `groundTell` kinds 'wispRise' and 'wispStrike', #395):
//  - 'wispRise': where a wisp will rise (a disc at `a`, `radius`, `duration` s). It never hurts: a cold paper-talisman
//    circle brushed round, four paper slips (ofuda) at its quarters and a pale seep — no dark edge, nothing like a cut.
//    Called off (`groundTellCancel`, its `tellId`) before it completes, it fades out where it is.
//  - 'wispStrike': only the charge path, never a projection of the planted cut.
import * as T from 'three';
import type { CharacterView, GameEvents, GroundSampler } from '../../core/contract';
import { type Batch, Stamp } from './ink';

type Tell = GameEvents['groundTell'];

const LANE = 18;
const paper = new T.Color('#f3f7fa'), seep = new T.Color('#a9c4dc'), mist = new T.Color('#dfe9f2');

/** How long a tell brushes in; a lit cut and a cancelled warning lift off; the rise's circle is drawn round. */
export const WISP_IN = 0.08, WISP_OUT = 0.14, WISP_DROP = 0.25, RISE_DRAW = 0.5;
/** An announced strike whose events never come is dropped this long past its `duration` (fail-safe only). */
const WISP_FAILSAFE = 0.25;

// The rise: rim points, the four slips, seep points.
const R_RIM = 16, R_SLIPS = 4, R_SEEP = 5, R_POINTS = R_RIM + R_SLIPS + R_SEEP;
const MAX_RISE = 4, MAX_STRIKE = 3;
/** Stamps the tells can draw at most at once (the cut-mark batch makes room for them). */
export const WISP_STAMPS = MAX_RISE * (R_RIM * 2 + R_SLIPS * 2 + R_SEEP) + MAX_STRIKE * LANE;

const ice = new T.Color('#88dcff'), moon = new T.Color('#e7fbff');
class Rise {
  funeral = false; ground = 0;
  live = false; owner = -1; tellId = -1; x = 0; z = 0; radius = 1; duration = 1.2; born = 0; dropAt = NaN;
  readonly pts = new Float32Array(R_POINTS * 6);
}
class Strike {
  live = false; owner = -1; tellId = -1;
  yaw = 0; halfWidth = 0.35;
  readonly pts = new Float32Array(LANE * 6);
  duration = 1.3; danger = 1; born = 0; dropAt = NaN; lane = 0;
  /** ANNOUNCED (`litEvent` + `tellId`): lit only on its `groundTellLit` (`litAge`: its age then), drawn through the
   *  frame carrying its `groundTellEnd`, then gone; never lit or ended on a clock. */
  announced = false; litAge = NaN; endSeen = false; endDone = false;
}

/** A tell's age at `time` (from its cast tick). An event stamped a tick ahead of the frame counts as just cast. */
const ageAt = (time: number, born: number) => { const a = time - born; return a >= 0 ? a : a >= -2 / 60 - 1e-6 ? 0 : NaN; };

export class WispTells {
  private readonly rises = Array.from({ length: MAX_RISE }, () => new Rise());
  private readonly strikes = Array.from({ length: MAX_STRIKE }, () => new Strike());
  private readonly m = new T.Matrix4(); private readonly s = new T.Vector3(); private readonly n = new T.Vector3();
  private readonly along = new T.Vector3(); private readonly side = new T.Vector3(); private readonly p = new T.Vector3();
  private decals?: Batch;
  private funeralSeen = false;

  /** Live tells (tests). */
  get count() { let n = 0; for (const r of this.rises) if (r.live) n++; for (const k of this.strikes) if (k.live) n++; return n; }

  /** A 'wispRise' or 'wispStrike' tell; false for any other kind. `now`: the sim time to age it from without `startTime`. */
  start(e: Tell, now: number, sample?: GroundSampler) {
    if (e.kind === 'wispRise') { this.rise(e, now, sample); return true; }
    if (e.kind === 'wispStrike') { this.strike(e, now, sample); return true; }
    return false;
  }

  /** `groundTellCancel`: the wisp sends it for a mark whose cut was never DELIVERED — before its danger, or on its
   *  ignition tick or in the spacing hold after (it died before its cut landed). However lit the cut already was, it
   *  fades out as a harmless warning: no cold blue, no flash, nothing that reads as a landed cut. A rise called off
   *  before it completes fades out where it is. */
  cancel(owner: number, tellId: number, time: number) {
    for (const r of this.rises) {
      if (!r.live || r.owner !== owner || r.tellId !== tellId || r.dropAt === r.dropAt) continue;
      r.dropAt = Math.max(0, ageAt(time, r.born) || 0);
    }
    for (const k of this.strikes) {
      if (!k.live || k.owner !== owner || k.tellId !== tellId || k.dropAt === k.dropAt) continue;
      // Authoritative whenever it arrives: never inferred from the tell's age (#409).
      k.dropAt = Math.max(0, ageAt(time, k.born) || 0);
    }
  }
  /** Whether `owner` still has a strike that can cut (live, not called off). */
  pending(owner: number) { for (const k of this.strikes) if (k.live && k.owner === owner && k.dropAt !== k.dropAt) return true; return false; }
  /** Clear one wisp's tells, or all. */
  clear(owner?: number) {
    if (owner === undefined || owner === 7716) this.funeralSeen = false;
    for (const r of this.rises) if (owner === undefined || r.owner === owner) r.live = false;
    for (const k of this.strikes) if (owner === undefined || k.owner === owner) k.live = false;
  }
  /** Whether the strike with this owner and tell is lit at `time` (tests). */
  lit(owner: number, time: number) {
    for (const k of this.strikes) if (k.live && k.owner === owner && k.dropAt !== k.dropAt && this.isLit(k, ageAt(time, k.born))) return true;
    return false;
  }
  /** Its `groundTellLit` (on its contact tick, before the cut's damage): lit from this frame. */
  light(owner: number, tellId: number, time: number) {
    for (const k of this.strikes) if (k.live && k.announced && k.owner === owner && k.tellId === tellId && k.litAge !== k.litAge && k.dropAt !== k.dropAt) k.litAge = Math.max(0, ageAt(time, k.born) || 0);
  }
  /** Its `groundTellEnd`: drawn on the frame carrying it, gone after. */
  ended(owner: number, tellId: number) {
    for (const k of this.strikes) if (k.live && k.announced && k.owner === owner && k.tellId === tellId && k.litAge === k.litAge) k.endSeen = true;
  }
  private isLit(k: Strike, age: number) {
    return k.announced ? k.litAge === k.litAge : age >= k.danger && age <= k.duration;
  }

  private rise(e: Tell, now: number, sample?: GroundSampler) {
    let r = this.rises.find(x => !x.live);
    if (!r) { r = this.rises[0]; for (const x of this.rises) if (x.born < r.born) r = x; }
    r.live = true; r.owner = e.ownerId; r.x = e.a.x; r.z = e.a.z;
    r.radius = Math.max(0.3, e.radius ?? 1); r.duration = Math.max(0.1, e.duration); r.born = e.startTime ?? now;
    r.tellId = e.tellId ?? -1; r.dropAt = NaN;
    // An outside hit can send him back to this very grave on full health. Only the opening gets light.
    r.funeral = r.owner === 7716 && !this.funeralSeen && Math.hypot(r.x - 112, r.z - 560.4) < .3;
    if (r.owner === 7716) this.funeralSeen = true;
    r.ground = e.a.y;
    for (let i = 0; i < R_RIM; i++) this.put(r.pts, i, e.a, (i / R_RIM) * Math.PI * 2, r.radius * 0.92, sample);
    for (let i = 0; i < R_SLIPS; i++) this.put(r.pts, R_RIM + i, e.a, Math.PI / 4 + (i * Math.PI) / 2, r.radius * 1.12, sample);
    for (let i = 0; i < R_SEEP; i++) this.put(r.pts, R_RIM + R_SLIPS + i, e.a, (i / R_SEEP) * Math.PI * 2 + 0.4, i ? r.radius * 0.45 : 0, sample);
  }

  private strike(e: Tell, now: number, sample?: GroundSampler) {
    if (!e.b) return;
    let k = this.strikes.find(x => !x.live);
    if (!k) { k = this.strikes[0]; for (const x of this.strikes) if (x.born < k.born) k = x; }
    const dx = e.b.x - e.a.x, dz = e.b.z - e.a.z, len = Math.hypot(dx, dz);
    k.live = true; k.owner = e.ownerId; k.tellId = e.tellId ?? -1;
    k.yaw = len > 1e-3 ? Math.atan2(dx, dz) : (e.yaw ?? 0);
    k.halfWidth = Math.max(0.1, e.halfWidth ?? 0.35); k.duration = Math.max(0.1, e.duration);
    k.danger = Math.min(k.duration, Math.max(0, e.dangerStart ?? 0)); k.born = e.startTime ?? now; k.dropAt = NaN;
    k.announced = !!e.litEvent && k.tellId >= 0; k.litAge = NaN; k.endSeen = k.endDone = false;
    // The lane: dabs every ~0.55 m from a, stopping short of b (the wedge is the danger, the path is not).
    k.lane = len > 0.6 ? Math.min(LANE, Math.floor((len - 0.4) / 0.55)) : 0;
    for (let i = 0; i < k.lane; i++) {
      const f = (i + 0.5) / k.lane * Math.max(0, len - 0.4) / len;
      this.put(k.pts, i, { x: e.a.x + dx * f, y: e.a.y + (e.b.y - e.a.y) * f, z: e.a.z + dz * f }, k.yaw, 0, sample);
    }
  }

  /** Draw every live tell at sim time `time`; expired ones free their slot. */
  draw(time: number, decals: Batch, dead?: (owner: number) => boolean, actor?: (id: number) => CharacterView | undefined, camera?: T.Camera) {
    this.decals = decals;
    for (const r of this.rises) {
      if (!r.live) continue;
      const age = ageAt(time, r.born), dropped = r.dropAt === r.dropAt;
      const v = r.funeral ? actor?.(r.owner) : undefined;
      const light = v?.ninjaClass === 'wisp' && v.maxHp === 3 && camera;
      if ((dropped && age > r.dropAt + WISP_DROP) || age > r.duration + (light ? 1 : WISP_OUT)) { r.live = false; continue; }
      if (!(age >= 0)) continue;
      if (light) {
        if (!v.hidden && v.hp > 0) {
          const fade = 1 - T.MathUtils.smoothstep(age, r.duration, r.duration + 1);
          this.graveLight(r, v, light, age, fade * (dropped ? Math.max(0, 1 - (age - r.dropAt) / WISP_DROP) : 1));
        }
        continue;
      }
      const fade = Math.min(1, age / WISP_IN) * (dropped ? Math.max(0, 1 - (age - r.dropAt) / WISP_DROP) : age > r.duration ? 1 - (age - r.duration) / WISP_OUT : 1);
      // A dropped rise stops where it was: no further brushing round or filling in.
      const at = dropped ? Math.min(age, r.dropAt) : age;
      const ripe = Math.min(1, at / r.duration), drawn = Math.min(1, at / RISE_DRAW);
      // The circle brushed round (a pale stroke over a cold seep line), then the slips and the seep filling in.
      const arc = (2 * Math.PI * r.radius * 0.92) / R_RIM * 1.25;
      for (let i = 0; i < R_RIM; i++) {
        if (i / R_RIM > drawn) break;
        this.stamp(r.pts, i, r.x, r.z, 1, arc, 0.16, seep, 0.75 * fade);
        this.stamp(r.pts, i, r.x, r.z, 1, arc * 0.9, 0.06, paper, 0.9 * fade);
      }
      for (let i = 0; i < R_SLIPS; i++) {
        const a = fade * Math.min(1, Math.max(0, (at - 0.15 * i) / 0.3));
        this.stamp(r.pts, R_RIM + i, r.x, r.z, 0, 0.34, 0.14, paper, 0.92 * a);
        this.stamp(r.pts, R_RIM + i, r.x, r.z, 0, 0.22, 0.03, seep, 0.9 * a);
      }
      for (let i = 0; i < R_SEEP; i++) {
        this.stamp(r.pts, R_RIM + R_SLIPS + i, r.x, r.z, i % 2 as 0 | 1, r.radius * (0.55 + 0.5 * ripe), r.radius * (0.4 + 0.4 * ripe), mist, 0.32 * fade * ripe);
      }
    }
    for (const k of this.strikes) {
      if (!k.live) continue;
      if (k.endDone) { k.live = false; continue; } // (its end's own frame was drawn)
      // A dead caster's warning fades; a lit announced cut stays (it may have hurt on a step of this frame) until its end.
      if (dead?.(k.owner) && k.dropAt !== k.dropAt && !(k.announced && k.litAge === k.litAge)) k.dropAt = Math.max(0, ageAt(time, k.born) || 0);
      const age = ageAt(time, k.born);
      const dropped = k.dropAt === k.dropAt;
      // Announced: ended by its events (a bounded fail-safe past its duration if they never come); else on its clock.
      if ((dropped && age > k.dropAt + WISP_DROP) || age > k.duration + (k.announced && !dropped ? WISP_FAILSAFE : WISP_OUT)) { k.live = false; continue; }
      if (!(age >= 0)) continue;
      const fade = Math.min(1, age / WISP_IN) * (dropped ? Math.max(0, 1 - (age - k.dropAt) / WISP_DROP) : !k.announced && age > k.duration ? 1 - (age - k.duration) / WISP_OUT : 1);
      const lit = !dropped && this.isLit(k, age);
      const ripe = k.danger > 0 ? Math.min(1, age / k.danger) : 1;
      // The lane: faint, pale, only until the dash is done.
      const laneA = fade * (lit ? 0 : 0.22 * (1 - 0.6 * ripe));
      for (let i = 0; i < k.lane; i++) this.stamp(k.pts, i, NaN, NaN, 0, 0.5, k.halfWidth * 2 * 0.9, mist, laneA, k.yaw);
      if (k.endSeen) k.endDone = true; // (its end's own frame is drawn; the next is not)
    }
  }

  /** Same depth-tested batch as the old circle, below every weapon and warning. No rim. */
  private graveLight(r: Rise, v: CharacterView, camera: T.Camera, age: number, fade: number) {
    const a = fade * T.MathUtils.smoothstep(age, 0, .15);
    if (a < .01) return;
    const centre = R_RIM + R_SLIPS;
    this.stamp(r.pts, centre, NaN, NaN, 0, 6, 5, ice, a, -.38, Stamp.Mist);
    this.stamp(r.pts, centre, NaN, NaN, 0, 4, 3, moon, a, -.38, Stamp.Mist);

    // A wash behind the hood, not over the face. The feet can lift well above the snow.
    const rise = v.anim === 'rise' ? v.animProgress : 1;
    const crown = v.pos.y - r.ground + v.height * T.MathUtils.smoothstep(rise, 0, .85);
    const high = Math.max(.35, crown);
    this.n.set(camera.position.x - r.x, 0, camera.position.z - r.z).normalize();
    this.side.set(this.n.z, 0, -this.n.x);
    this.p.set(r.x, r.ground + high * .54, r.z).addScaledVector(this.n, -.68);
    this.m.compose(this.p, camera.quaternion, this.s.set(4.8, 2.6 + high, 1));
    this.decals!.add(this.m, ice, a, Stamp.Mist);
    this.m.compose(this.p, camera.quaternion, this.s.set(3.3, 2 + high, 1));
    this.decals!.add(this.m, moon, a, Stamp.Mist);
    // Uneven rising veils: stretch the atlas's watercolour blooms, never a hard shaft.
    for (let i = 0; i < 9; i++) {
      const u = (i * .382 + age * .62) % 1;
      const drift = Math.sin(i * 7.1 + age * 2.8);
      this.p.set(r.x, r.ground + u * (high + .68), r.z).addScaledVector(this.n, -.54)
        .addScaledVector(this.side, (i - 4) * .29 + .16 * drift);
      this.along.set(0, 1, 0).addScaledVector(this.side, .18 * drift);
      this.m.makeBasis(this.side, this.along, this.n).scale(this.s.set(.48 + .24 * u, 1.6 + u, 1)).setPosition(this.p);
      this.decals!.add(this.m, i % 3 ? moon : ice, a * Math.sin(Math.PI * u), Stamp.Mist);
    }
  }

  /** Sample the floor once for point `i` at `d` m from `o` along `ang` (yaw: 0 = +Z). */
  private put(pts: Float32Array, i: number, o: { x: number; y: number; z: number }, ang: number, d: number, sample?: GroundSampler) {
    const x = o.x + Math.sin(ang) * d, z = o.z + Math.cos(ang) * d;
    const g = sample?.(x, z, o.y + 2);
    const k = i * 6;
    pts[k] = x; pts[k + 1] = g?.y ?? o.y; pts[k + 2] = z;
    pts[k + 3] = g?.normal.x ?? 0; pts[k + 4] = g?.normal.y ?? 1; pts[k + 5] = g?.normal.z ?? 0;
  }
  /** One floor stamp at point `i`: along the radius from (cx, cz) (`cross` 0) or across it (1); NaN centre: along `yaw`. */
  private stamp(pts: Float32Array, i: number, cx: number, cz: number, cross: 0 | 1, length: number, width: number, color: T.Color, alpha: number, yaw = 0, tile: Stamp = Stamp.Brush) {
    if (alpha <= 0.01 || !this.decals) return;
    const o = i * 6;
    this.n.set(pts[o + 3], pts[o + 4], pts[o + 5]);
    let ax: number, az: number;
    if (cx === cx) { const dx = pts[o] - cx, dz = pts[o + 2] - cz, d = Math.hypot(dx, dz); ax = d > 1e-4 ? dx / d : Math.sin(yaw); az = d > 1e-4 ? dz / d : Math.cos(yaw); }
    else { ax = Math.sin(yaw); az = Math.cos(yaw); }
    if (cross) this.along.set(az, 0, -ax); else this.along.set(ax, 0, az);
    this.along.projectOnPlane(this.n).normalize();
    this.side.crossVectors(this.n, this.along);
    this.p.set(pts[o], pts[o + 1], pts[o + 2]).addScaledVector(this.n, 0.05);
    this.m.makeBasis(this.along, this.side, this.n).scale(this.s.set(length, width, 1)).setPosition(this.p);
    this.decals.add(this.m, color, alpha, tile);
  }
}
