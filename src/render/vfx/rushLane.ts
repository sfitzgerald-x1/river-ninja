// The ground a committed straight charge can hurt (`groundTell` 'rushLane', #489: the ronin's draw slash, the berserker's
// rush): exactly the published rectangle a → b, 2 × `halfWidth` wide, square ends, nothing added (it already includes the
// body). One look for every enemy: nothing here reads who sent it.
//  - warning: a crimson fill in a dark ink border with a pale line in it (so it stands out on snow, on fallen leaves and on
//    grass), and pale arrowheads pointing where he will go, lighting one after another as the moment nears;
//  - lit (only on `groundTellLit`): the red that means "it hurts now", with a white flash; drawn through the frame that
//    carries `groundTellEnd`, then gone. Called off (`groundTellCancel`): it fades at once, never lit.
// The floor is sampled ONCE, on a grid, when the tell is cast. Every piece keeps its true size in XZ on a slope, and is
// lifted clear of a crease under it.
import * as T from 'three';
import type { GameEvents, GroundSampler } from '../../core/contract';
import { PALETTE as P } from '../../core/palette';
import { type Batch, Stamp } from './ink';

const ink = new T.Color(P.ink), pale = new T.Color('#fff4dc'), white = new T.Color('#ffffff');
/** The warning's crimson (a fire ring's warning's own) and the lit red. */
export const LANE_WARN = new T.Color('#a3241a'), LANE_LIT = new T.Color('#e3310b');

const COLS = 4, MAX_ROWS = 32, ROW = 0.55, ARROW_GAP = 1.5, MAX_ARROWS = 12;
/** Height above the floor (m), a border's width, its pale line's width. */
const LIFT = 0.05, BORDER = 0.17, HAIR = 0.055;
const IN = 0.05, OUT = 0.12, FLASH = 0.12;
/** If its events never come (they always do): how long past `duration` it may stand, warning or lit. */
const FAILSAFE = 1.5;
const PER_LANE = MAX_ROWS * COLS + 2 * (2 * MAX_ROWS + 2 * COLS) + 4 * MAX_ARROWS;
/** Room for six lanes at once. */
export const LANE_STAMPS = 6 * PER_LANE;

class Lane {
  live = false; owner = -1; tellId = -1;
  ax = 0; az = 0; ux = 0; uz = 1; len = 1; half = 1; rows = 2;
  born = 0; danger = 0; duration = 1; litAt = NaN; dropAt = NaN; endSeen = false; endDone = false;
  readonly h = new Float32Array((MAX_ROWS + 1) * (COLS + 1));
}
const ageAt = (time: number, born: number) => Math.max(0, time - born);

export class RushLanes {
  private readonly lanes = [new Lane(), new Lane()];
  private readonly m = new T.Matrix4(); private readonly x = new T.Vector3(); private readonly y = new T.Vector3(); private readonly z = new T.Vector3(0, 1, 0);
  private readonly tint = new T.Color();
  private decals?: Batch;

  /** Take a 'rushLane' tell; false for any other kind. A live lane is never overwritten: the pool grows. */
  start(e: GameEvents['groundTell'], now: number, sample?: GroundSampler): boolean {
    if (e.kind !== 'rushLane') return false;
    const { a, b, halfWidth = 0 } = e;
    if (!b || !(halfWidth > 0) || !(e.duration > 0)) return true;
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    if (len < 1e-3) return true;
    let k = this.lanes.find(l => l.live && l.owner === e.ownerId && l.tellId === (e.tellId ?? -1)) ?? this.lanes.find(l => !l.live);
    if (!k) this.lanes.push(k = new Lane());
    k.live = true; k.owner = e.ownerId; k.tellId = e.tellId ?? -1;
    k.ax = a.x; k.az = a.z; k.ux = dx / len; k.uz = dz / len; k.len = len; k.half = halfWidth;
    k.rows = Math.min(MAX_ROWS, Math.max(2, Math.ceil(len / ROW)));
    k.born = e.startTime ?? now; k.danger = Math.max(0, e.dangerStart ?? 0); k.duration = e.duration;
    k.litAt = NaN; k.dropAt = NaN; k.endSeen = k.endDone = false;
    for (let i = 0; i <= k.rows; i++) for (let j = 0; j <= COLS; j++) {
      const u = len * i / k.rows, v = halfWidth * (2 * j / COLS - 1), y = a.y + (b.y - a.y) * i / k.rows;
      const g = sample?.(k.ax + k.ux * u + k.uz * v, k.az + k.uz * u - k.ux * v, y + 1.2);
      k.h[i * (COLS + 1) + j] = g?.y ?? y;
    }
    return true;
  }
  private each(owner: number, tellId: number | undefined, f: (k: Lane) => void) {
    for (const k of this.lanes) if (k.live && k.owner === owner && k.tellId === (tellId ?? -1)) f(k);
  }
  light(owner: number, tellId: number | undefined, now: number) { this.each(owner, tellId, k => { if (k.dropAt !== k.dropAt && k.litAt !== k.litAt) k.litAt = now; }); }
  ended(owner: number, tellId: number | undefined) { this.each(owner, tellId, k => { k.endSeen = true; }); }
  /** Called off. A lit lane is never cancelled (the contract): it stands until its end. */
  cancel(owner: number, tellId: number | undefined, now: number) { this.each(owner, tellId, k => { if (k.litAt !== k.litAt && k.dropAt !== k.dropAt) k.dropAt = now; }); }
  /** Whether `owner` has a lane on the ground (warning or lit): his charge's true shape is showing. */
  pending(owner: number) { for (const k of this.lanes) if (k.live && k.owner === owner && k.dropAt !== k.dropAt) return true; return false; }
  clear(owner?: number) { for (const k of this.lanes) if (owner === undefined || k.owner === owner) k.live = false; }

  draw(time: number, decals: Batch, dead?: (owner: number) => boolean) {
    this.decals = decals;
    for (const k of this.lanes) {
      if (!k.live) continue;
      if (k.endDone) { k.live = false; continue; } // (its end's own frame was drawn)
      const lit = k.litAt === k.litAt, age = ageAt(time, k.born);
      if (!lit && k.dropAt !== k.dropAt && dead?.(k.owner)) k.dropAt = time;
      const gone = k.dropAt === k.dropAt ? (time - k.dropAt) / OUT : 0;
      if (gone >= 1 || age > k.duration + FAILSAFE) { k.live = false; continue; }
      const fade = (lit ? 1 : Math.min(1, 0.4 + 0.6 * age / IN)) * (1 - Math.max(0, gone));
      const ripe = k.danger > 0 ? Math.min(1, age / k.danger) : 1, flash = lit ? Math.max(0, 1 - (time - k.litAt) / FLASH) : 0;
      const du = k.len / k.rows, dv = 2 * k.half / COLS;
      // The fill: overlapping strokes along the lane, none past its true edges.
      this.tint.copy(lit ? LANE_LIT : LANE_WARN); if (flash > 0) this.tint.lerp(white, 0.45 * flash);
      for (let i = 0; i < k.rows; i++) for (let j = 0; j < COLS; j++) {
        const u0 = Math.max(0, (i - 0.2) * du), u1 = Math.min(k.len, (i + 1.2) * du);
        const v0 = Math.max(-k.half, (j - 0.12) * dv - k.half), v1 = Math.min(k.half, (j + 1.12) * dv - k.half), v = (v0 + v1) / 2;
        this.strip(k, u0, v, u1, v, v1 - v0, this.tint, (lit ? 0.92 : 0.62 + 0.16 * ripe) * fade, Stamp.Stroke, 0);
      }
      // The arrowheads: where he will go. In the warning they light one after another, from him to the end.
      const arrows = Math.min(MAX_ARROWS, Math.max(1, Math.floor((k.len - 0.5) / ARROW_GAP))), wing = 0.52 * k.half, deep = Math.min(0.6, 0.55 * k.half, k.len * 0.3);
      for (let n = 0; n < arrows; n++) {
        const tip = (n + 0.5) / arrows * (k.len - deep) + deep, on = lit || ripe * 1.1 >= tip / k.len;
        for (let s = -1; s <= 1; s += 2) {
          this.strip(k, tip - deep, s * wing, tip, 0, on ? 0.3 : 0.24, ink, (on ? 0.9 : 0.55) * fade, Stamp.Stroke, 0.012);
          this.strip(k, tip - deep, s * wing, tip, 0, on ? 0.17 : 0.1, pale, (on ? 1 : 0.6) * fade, Stamp.Stroke, 0.018);
        }
      }
      // The border, inside the true edges: dark ink with a pale line down its middle.
      const at = k.half - BORDER / 2, hair = lit ? HAIR * 1.5 : HAIR;
      for (let i = 0; i < k.rows; i++) for (let s = -1; s <= 1; s += 2) {
        const u0 = Math.max(0, (i - 0.1) * du), u1 = Math.min(k.len, (i + 1.1) * du);
        this.strip(k, u0, s * at, u1, s * at, BORDER, ink, 0.95 * fade, Stamp.Stroke, 0.012);
        this.strip(k, u0, s * at, u1, s * at, hair, pale, 0.95 * fade, Stamp.Stroke, 0.018);
      }
      for (let j = 0; j < COLS; j++) for (let e = 0; e < 2; e++) {
        const u = e ? k.len - BORDER / 2 : BORDER / 2, v0 = Math.max(-k.half, (j - 0.1) * dv - k.half), v1 = Math.min(k.half, (j + 1.1) * dv - k.half);
        this.strip(k, u, v0, u, v1, BORDER, ink, 0.95 * fade, Stamp.Stroke, 0.012);
        this.strip(k, u, v0, u, v1, hair, pale, 0.95 * fade, Stamp.Stroke, 0.018);
      }
      if (k.endSeen) k.endDone = true;
    }
  }

  /** The sampled floor at `u` m along the lane and `v` m across it. */
  private height(k: Lane, u: number, v: number) {
    const fu = Math.min(k.rows, Math.max(0, u / k.len * k.rows)), fv = Math.min(COLS, Math.max(0, (v / k.half + 1) / 2 * COLS));
    const i = Math.min(k.rows - 1, Math.floor(fu)), j = Math.min(COLS - 1, Math.floor(fv)), s = fu - i, t = fv - j, w = COLS + 1;
    return (k.h[i * w + j] * (1 - t) + k.h[i * w + j + 1] * t) * (1 - s) + (k.h[(i + 1) * w + j] * (1 - t) + k.h[(i + 1) * w + j + 1] * t) * s;
  }
  /** One stroke from (u0, v0) to (u1, v1), `width` m wide, on the floor's slope under it: exact in XZ, and lifted until
   *  no part of it (its corners, sides, ends and middle) is under the floor. */
  private strip(k: Lane, u0: number, v0: number, u1: number, v1: number, width: number, color: T.Color, alpha: number, tile: Stamp, lift: number) {
    const du = u1 - u0, dv = v1 - v0, l = Math.hypot(du, dv);
    if (l < 1e-4 || width < 1e-4 || alpha <= 0.01) return;
    const pu = -dv / l * width, pv = du / l * width, cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
    const hl = (this.height(k, u1, v1) - this.height(k, u0, v0)), hw = (this.height(k, cu + pu / 2, cv + pv / 2) - this.height(k, cu - pu / 2, cv - pv / 2)), hc = this.height(k, cu, cv);
    let up = 0;
    for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) {
      const s = i / 4, t = j / 2; up = Math.max(up, this.height(k, cu + du * s + pu * t, cv + dv * s + pv * t) - (hc + hl * s + hw * t));
    }
    this.x.set(k.ux * du + k.uz * dv, hl, k.uz * du - k.ux * dv); this.y.set(k.ux * pu + k.uz * pv, hw, k.uz * pu - k.ux * pv);
    this.m.makeBasis(this.x, this.y, this.z).setPosition(k.ax + k.ux * cu + k.uz * cv, hc + up + LIFT + lift, k.az + k.uz * cu - k.ux * cv);
    this.decals!.add(this.m, color, alpha, tile);
  }
}
