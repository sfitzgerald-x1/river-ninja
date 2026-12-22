import type { CharacterView, GameEvents, GroundSampler, ScreenProjector } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { PALETTE as P } from '../../core/palette';

type GroundTell = GameEvents['groundTell'];

/** Samples along a hunt line's length (each a ground point at its centre, and its two edges ± its half-width). */
const STEPS = 12;
/** The most hunt lines open at once (a hunt has at most three strikers). */
const SLOTS = 6;
/** Lift above the sampled ground (m): the outline lies on the floor, not in it. */
const LIFT = 0.03;

/** An arrival's spot: a small ring on the floor round where the hunter appears (m). */
const SPOT_R = 0.6;
/** The cut's reach round its landing point when only `leapTo` says where (the boss coder: a 2 m strike radius). */
const CUT_R = 2;
/** Points round a ring (the spot's, the cut's). */
const RING = 32;

/** Where a hunter's cut will land and how far it reaches, from its CURRENT view (the strike may re-aim until its leap):
 *  `aim` (to be published on hunt members while their tell is open: its point and reach, read untyped until the contract
 *  has it), else `leapTo` in the leap. Null when the view says neither. */
export function cutOf(v: CharacterView | undefined): { x: number; y: number; z: number; r: number } | null {
  const view = v as (CharacterView & { aim?: { x: number; y: number; z: number }; aimReach?: number; leapTo?: { x: number; y: number; z: number } }) | undefined;
  const p = view?.aim ?? view?.leapTo;
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) return null;
  const r = view?.aim && Number.isFinite(view.aimReach) && view.aimReach! > 0 ? view.aimReach! : CUT_R;
  return { x: p.x, y: p.y, z: p.z, r };
}

class Arrival {
  live = false;
  owner = -1;
  /** Its strike resolved: 1 queued (drawn on the next frame), 2 that frame drawn (gone at the next update). */
  ended = 0;
  /** It has been seen telegraphing (its view caught up with its 'appear'). */
  seen = false;
  x = 0; y = 0; z = 0;
  /** The spot's ring on the floor: [x, y, z] × RING. */
  ring = new Float64Array(RING * 3);
}

class Line {
  live = false;
  owner = -1;
  tellId = -1;
  lit = false;
  /** Its groundTellEnd: 1 queued (drawn on the next frame), 2 that frame drawn (gone at the next update). */
  ended = 0;
  /** Ground points of its two edges, STEPS + 1 each: [x, y, z] flat. */
  left = new Float64Array((STEPS + 1) * 3);
  right = new Float64Array((STEPS + 1) * 3);
}

/** THE HUNT'S WARNINGS OVER THE CANES (the Mechanics Lead's fairness rule for the hunters' forest): a hunter's warning on
 *  the ground must be visible from the camera for its whole live time, even through the dense canes (opaque, depth-
 *  writing stems and sprays). It is drawn on the 2D overlay, above every scene pass and post, as the perspective outline
 *  of its REAL ground footprint: at its true place and reach, so his dodge reads where the line is.
 *  Lines: a phantom's `fireLine` tell while a hunt is active (the sprint chain's stand-in). Shown from its `groundTell`,
 *  stronger once `groundTellLit`; on `groundTellEnd` drawn on that frame and gone from the next; on `groundTellCancel`
 *  gone on that frame (withdrawn on the step the hunt withdraws it). Fixed slots, no allocation per frame. */
export class HuntMarks {
  private hunts = new Set<number>();
  private lines = Array.from({ length: SLOTS }, () => new Line());
  private arrivals = Array.from({ length: SLOTS }, () => new Arrival());
  private sample?: GroundSampler;
  /** The cut's outline this frame, sampled on the floor: [x, y, z] × RING. */
  private cutRing = new Float64Array(RING * 3);
  private p: Vec3 = { x: 0, y: 0, z: 0 };
  /** A section's four projected corners (a projector may reuse one result object: copied out at once). */
  private qx = new Float64Array(4); private qy = new Float64Array(4);

  /** Whether any hunt is running (its marks are drawn over the canes only then). */
  get active() { return this.hunts.size > 0; }
  /** Live lines (tests). */
  get count() { let n = 0; for (const l of this.lines) if (l.live) n++; return n; }
  /** Live arrivals (tests). */
  get arriving() { let n = 0; for (const a of this.arrivals) if (a.live) n++; return n; }
  setGroundSampler(sample?: GroundSampler) { this.sample = sample; }

  /** A hunter's marked arrival (`teleport` 'appear' of a phantom during a hunt): its spot, from this step. */
  appear(e: GameEvents['teleport'], hunter: boolean) {
    if (e.phase !== 'appear' || !this.active || !hunter) return false;
    const a = this.arrivals.find(k => k.live && k.owner === e.actorId) ?? this.arrivals.find(k => !k.live) ?? this.arrivals[0];
    a.live = true; a.owner = e.actorId; a.ended = 0; a.seen = false;
    a.x = e.to.x; a.y = e.to.y; a.z = e.to.z;
    this.ringOn(a.ring, a.x, a.y, a.z, SPOT_R);
    return true;
  }
  /** Its strike resolved (its swipe; a hit or deflect it dealt): drawn on that frame, gone from the next. */
  struck(owner: number) { for (const a of this.arrivals) if (a.live && a.owner === owner && !a.ended) a.ended = 1; }
  /** Called off (`teleportCancelled`, a vanish, its death): gone at once. */
  withdraw(owner: number) { for (const a of this.arrivals) if (a.live && a.owner === owner) a.live = false; }
  /** Each frame, from the current views: an arrival whose hunter is gone, dead, or no longer telegraphing (its tell
   *  dropped with no strike) is withdrawn on that frame. */
  follow(actor: (id: number) => CharacterView | undefined) {
    for (const a of this.arrivals) {
      if (!a.live || a.ended) continue;
      const v = actor(a.owner);
      if (!v || v.hp <= 0) { a.live = false; continue; }
      if (v.telegraph) a.seen = true;
      else if (a.seen) a.live = false;
    }
  }

  hunt(e: GameEvents['hunt']) {
    if (e.state === 'started') this.hunts.add(e.huntId);
    else { this.hunts.delete(e.huntId); if (!this.hunts.size) this.clear(); }
  }

  /** A ground tell: kept if it is a hunter's line (`hunter`: its owner is a phantom) during a hunt. */
  tell(e: GroundTell, hunter: boolean, sample?: GroundSampler) {
    if (!this.active || !hunter || e.kind !== 'fireLine' || !e.b || !(e.halfWidth! > 0) || e.tellId === undefined) return false;
    let line = this.lines.find(l => l.live && l.owner === e.ownerId && l.tellId === e.tellId) ?? this.lines.find(l => !l.live);
    if (!line) { // (all slots taken: the oldest gives way — never more than a hunt's strikers in practice)
      line = this.lines[0];
    }
    const { a, b } = e, half = e.halfWidth!;
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    if (len < 1e-3) return false;
    const sx = -dz / len * half, sz = dx / len * half; // (across it)
    for (let i = 0; i <= STEPS; i++) {
      const t = i / STEPS, cx = a.x + dx * t, cz = a.z + dz * t, cy = a.y + (b.y - a.y) * t;
      for (const [side, out] of [[1, line.left], [-1, line.right]] as const) {
        const x = cx + sx * side, z = cz + sz * side;
        const y = sample?.(x, z, cy + 1)?.y;
        out[i * 3] = x; out[i * 3 + 1] = (Number.isFinite(y) ? y! : cy) + LIFT; out[i * 3 + 2] = z;
      }
    }
    line.live = true; line.owner = e.ownerId; line.tellId = e.tellId; line.lit = false; line.ended = 0;
    return true;
  }
  lit(owner: number, tellId: number) { for (const l of this.lines) if (l.live && l.owner === owner && l.tellId === tellId) l.lit = true; }
  /** Its end: drawn on the frame carrying it, gone after (`drawn`, then `update`). */
  ended(owner: number, tellId: number) { for (const l of this.lines) if (l.live && l.owner === owner && l.tellId === tellId && !l.ended) l.ended = 1; }
  /** Called off: gone at once, never drawn again. */
  cancel(owner: number, tellId: number) { for (const l of this.lines) if (l.live && l.owner === owner && l.tellId === tellId) l.live = false; }
  /** A new run: no hunt is running, nothing drawn. */
  reset() { this.hunts.clear(); this.clear(); }
  /** Every mark of one hunter (its death), or all. */
  clear(owner?: number) {
    for (const l of this.lines) if (owner === undefined || l.owner === owner) l.live = false;
    for (const a of this.arrivals) if (owner === undefined || a.owner === owner) a.live = false;
  }
  /** A frame was drawn: an ended line has now had its frame. */
  drawn() {
    for (const l of this.lines) if (l.live && l.ended === 1) l.ended = 2;
    for (const a of this.arrivals) if (a.live && a.ended === 1) a.ended = 2;
  }
  /** The next frame starts: marks whose end was drawn go. */
  update() {
    for (const l of this.lines) if (l.live && l.ended === 2) l.live = false;
    for (const a of this.arrivals) if (a.live && a.ended === 2) a.live = false;
  }

  /** Draw every live line over the scene: a translucent band, an ink rim and red edges (stronger lit), section by section
   *  wherever all four corners are in front of the camera. */
  draw(c: CanvasRenderingContext2D, project: ScreenProjector, actor?: (id: number) => CharacterView | undefined) {
    for (const a of this.arrivals) {
      if (!a.live) continue;
      c.save(); c.lineJoin = 'round';
      // its spot: a small ink ring with a red heart
      this.ringPath(c, a.ring, project, 0.3, P.enemyRed, true);
      // the cut: its outline round where it will land, from the hunter's current view, and a thin line to it
      const cut = cutOf(actor?.(a.owner));
      if (cut) {
        this.ringOn(this.cutRing, cut.x, cut.y, cut.z, cut.r);
        this.ringPath(c, this.cutRing, project, 0.2, P.enemyRed, false);
        this.groundLine(c, a, cut, project);
      }
      c.restore();
    }
    for (const l of this.lines) {
      if (!l.live) continue;
      c.save();
      c.lineJoin = 'round';
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < STEPS; i++) {
          if (!this.at(l.left, i, project, 0) || !this.at(l.left, i + 1, project, 1) || !this.at(l.right, i + 1, project, 2) || !this.at(l.right, i, project, 3)) continue;
          const qx = this.qx, qy = this.qy;
          c.beginPath(); c.moveTo(qx[0], qy[0]); for (let k = 1; k < 4; k++) c.lineTo(qx[k], qy[k]); c.closePath();
          if (pass === 0) { c.globalAlpha = l.lit ? 0.42 : 0.24; c.fillStyle = l.lit ? P.scarfRed : P.enemyRed; c.fill(); }
          else {
            // its two long edges (and its ends), not the section joins
            c.globalAlpha = l.lit ? 0.95 : 0.8; c.strokeStyle = P.ink; c.lineWidth = 3.2;
            c.beginPath(); c.moveTo(qx[0], qy[0]); c.lineTo(qx[1], qy[1]); c.moveTo(qx[3], qy[3]); c.lineTo(qx[2], qy[2]);
            if (i === 0) { c.moveTo(qx[0], qy[0]); c.lineTo(qx[3], qy[3]); }
            if (i === STEPS - 1) { c.moveTo(qx[1], qy[1]); c.lineTo(qx[2], qy[2]); }
            c.stroke();
            c.globalAlpha = l.lit ? 1 : 0.85; c.strokeStyle = l.lit ? P.scarfRed : P.enemyRed; c.lineWidth = 1.4; c.stroke();
          }
        }
      }
      c.restore();
    }
  }
  /** A ring of RING ground points round (x, z) at radius r, each on the floor under it. */
  private ringOn(out: Float64Array, x: number, y: number, z: number, r: number) {
    for (let i = 0; i < RING; i++) {
      const t = i / RING * Math.PI * 2, px = x + r * Math.cos(t), pz = z + r * Math.sin(t);
      const g = this.sample?.(px, pz, y + 1)?.y;
      out[i * 3] = px; out[i * 3 + 1] = (Number.isFinite(g) ? g! : y) + LIFT; out[i * 3 + 2] = pz;
    }
  }
  /** Fill (translucent) and ink-rim a ground ring, segment by segment wherever both ends are in front of the camera. */
  private ringPath(c: CanvasRenderingContext2D, ring: Float64Array, project: ScreenProjector, fillAlpha: number, red: string, heavy: boolean) {
    // the fill: the polygon of its visible points (only when the whole ring is in front)
    let all = true;
    for (let i = 0; i < RING && all; i++) all = this.at(ring, i, project, 0);
    if (all) {
      c.beginPath();
      for (let i = 0; i < RING; i++) { this.at(ring, i, project, 0); if (i) c.lineTo(this.qx[0], this.qy[0]); else c.moveTo(this.qx[0], this.qy[0]); }
      c.closePath(); c.globalAlpha = fillAlpha; c.fillStyle = red; c.fill();
    }
    c.beginPath();
    for (let i = 0; i < RING; i++) {
      if (!this.at(ring, i, project, 0) || !this.at(ring, (i + 1) % RING, project, 1)) continue;
      c.moveTo(this.qx[0], this.qy[0]); c.lineTo(this.qx[1], this.qy[1]);
    }
    c.globalAlpha = 0.85; c.strokeStyle = P.ink; c.lineWidth = heavy ? 3.4 : 3; c.stroke();
    c.globalAlpha = 0.95; c.strokeStyle = red; c.lineWidth = heavy ? 1.6 : 1.3; c.stroke();
  }
  /** A thin ground line from the arrival spot to where its cut lands (sampled on the floor). */
  private groundLine(c: CanvasRenderingContext2D, a: Arrival, cut: { x: number; y: number; z: number }, project: ScreenProjector) {
    const p = this.p, n = 10;
    c.beginPath();
    let prev = false;
    for (let i = 0; i <= n; i++) {
      const t = i / n; p.x = a.x + (cut.x - a.x) * t; p.z = a.z + (cut.z - a.z) * t;
      const g = this.sample?.(p.x, p.z, a.y + (cut.y - a.y) * t + 1)?.y;
      p.y = (Number.isFinite(g) ? g! : a.y + (cut.y - a.y) * t) + LIFT;
      const s = project(p);
      if (s.visible) { if (prev) c.lineTo(s.x, s.y); else c.moveTo(s.x, s.y); }
      prev = s.visible;
    }
    c.globalAlpha = 0.7; c.strokeStyle = P.ink; c.lineWidth = 2; c.setLineDash([6, 5]); c.stroke(); c.setLineDash([]);
  }
  /** Project ground point `i` of `buf` into corner `k`; false when it is behind the camera. */
  private at(buf: Float64Array, i: number, project: ScreenProjector, k: number) {
    const p = this.p; p.x = buf[i * 3]; p.y = buf[i * 3 + 1]; p.z = buf[i * 3 + 2];
    const s = project(p);
    this.qx[k] = s.x; this.qy[k] = s.y;
    return s.visible;
  }
}
