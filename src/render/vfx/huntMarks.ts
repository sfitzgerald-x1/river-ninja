import { BODY_SIZE, type CharacterView, type GameEvents, type GroundSampler, type ScreenProjector } from '../../core/contract';
import type { Vec3 } from '../../core/math';
import { PALETTE as P } from '../../core/palette';
import { silent } from './whiteAmbush';

type GroundTell = GameEvents['groundTell'];

/** Samples along a hunt line's length (each a ground point at its centre, and its two edges ± its half-width). */
const STEPS = 12;
/** The most hunt lines open at once (a hunt has at most three strikers). */
const SLOTS = 6;
/** Lift above the sampled ground (m): the outline lies on the floor, not in it. */
const LIFT = 0.03;
/** Its end stakes' height (m): seen from a low chase camera the band is almost edge-on, so each end is marked upright. */
const STAKE = 0.55;
/** The chain's height over its line (m): shin-high, below its hurt height — something low to jump or roll. */
const CHAIN_H = 0.35;
/** Its band's least width on screen (px): seen edge-on from a low camera it never thins to a hairline. */
const BAND_PX = 10;
/** Its stakes' least height on screen (px): still marked from ten metres off. */
const STAKE_PX = 16;
const BAND_DASH = [16, 9];
/** The cut's outline on screen (px): its colour, over a wider ink underlay — a FIXED width, so it reads ten metres off. */
const CUT_PX = 6, CUT_INK_PX = 10;
/** His silhouette's half-width as a share of his height (the capsule cut from marks behind him). */
const BODY_R = 0.2;
const DASH = [9, 6], NO_DASH: number[] = [];

/** An arrival's spot: a small ring on the floor round where the hunter appears (m). */
const SPOT_R = 0.6;
/** The cut's hit volume (#478 `strikeAim`): a 2 m XZ sector, ±60° about its yaw, from the cutter's feet. */
const CUT_R = 2, CUT_HALF = Math.PI / 3;
/** Its ground warning is the sector grown by this all round (as `cutWedge`'s `pad`): the player box's half-diagonal. */
const CUT_PAD = Math.SQRT2 * BODY_SIZE.player.radius;
/** Points round a ring (the spot's, the cut's). */
const RING = 72;

/** A hunter's cut, from its CURRENT view (#478 `strikeAim`: published from its 'appear' — or its 'leap' telegraph for a
 *  strike opened on foot — through the step its cut executes; during the tell the pose the leap would use if launched
 *  then, fixed at launch, exact on the cut's step; cleared the step after, or on a cancel): its feet `pos` and facing
 *  `yaw`. Else `leapTo` facing the hunter's own yaw in the leap (a hunt without the field). Never `aim` (the player's
 *  throw direction). Null when neither is published. */
export function cutOf(v: CharacterView | undefined): { x: number; y: number; z: number; yaw: number } | null {
  const aim = v?.strikeAim;
  if (aim && Number.isFinite(aim.pos.x) && Number.isFinite(aim.pos.z)) return { x: aim.pos.x, y: aim.pos.y, z: aim.pos.z, yaw: aim.yaw };
  const leap = (v as (CharacterView & { leapTo?: { x: number; y: number; z: number } }) | undefined)?.leapTo;
  if (!leap || !Number.isFinite(leap.x) || !Number.isFinite(leap.z)) return null;
  return { x: leap.x, y: leap.y, z: leap.z, yaw: v?.yaw ?? 0 };
}

/** How far he can still get on the ground in `left` s (the Lead's rule): his sprint (12.5 m/s, MOVE.sprintSpeed) for all
 *  of it, plus both his dashes chained (the 6 m step into the 7 m Rush): a fan for a cut he could not quite reach costs
 *  nothing, an unmarked one he could is what the rule forbids. Render never imports mechanics: huntMarks.test.ts checks both against tuning.ts. */
export const RUN_SPEED = 12.5, DASHES = 6 + 7;
export const reachIn = (left: number) => RUN_SPEED * Math.max(0, left) + DASHES;
/** XZ distance (m) from (x, z) to a cut's drawn (padded) area; 0 inside it. */
export function cutDistance(cut: { x: number; z: number; yaw: number }, x: number, z: number) {
  const dx = x - cut.x, dz = z - cut.z, r = Math.hypot(dx, dz);
  let d = Math.atan2(dx, dz) - cut.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
  let out = Math.max(0, r - CUT_R);
  if (Math.abs(d) > CUT_HALF) { // (outside its angle: to its nearer side)
    const b = cut.yaw + (d > 0 ? CUT_HALF : -CUT_HALF), ux = Math.sin(b), uz = Math.cos(b);
    const t = Math.max(0, Math.min(CUT_R, dx * ux + dz * uz));
    out = Math.hypot(dx - t * ux, dz - t * uz);
  }
  return Math.max(0, out - CUT_PAD);
}
/** A cut's own area (unpadded) sampled evenly, [metres from its feet, bearing off its yaw]: IN_FRAME of these must be in
 *  frame for its outline alone to warn of it. (Never judged by the outline's points: they crowd into its rounded corners,
 *  so half a metre of pad showing at the edge counted as a quarter of it.) */
const AREA: readonly (readonly [number, number])[] = [[0.3, 0], ...[0.8, 1.4, 1.9].flatMap(r => [-0.9, -0.45, 0, 0.45, 0.9].map(b => [r, b * CUT_HALF] as const))];
const IN_FRAME = 0.25;
/** A strike's length when its telegraph was not seen (s): its whole tell and leap, so its cue errs on the early side. */
const FULL_TELL = 0.8;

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
  /** Metres above the ground nothing of it is drawn over (its `hurtHeight`). */
  top = Infinity;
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
 *  Lines: a 'chain' tell (#479, a hunter's snare), or its stand-in, a phantom's `fireLine` while a hunt is active. Shown from its `groundTell`,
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
  /** Whether anything may be drawn: a hunt running, or a chain still up. */
  get drawing() { return this.active || this.count > 0; }
  /** Whether `owner` still has a chain that can trip. */
  pending(owner: number) { for (const l of this.lines) if (l.live && l.owner === owner) return true; return false; }
  /** Live lines (tests). */
  get count() { let n = 0; for (const l of this.lines) if (l.live) n++; return n; }
  /** Live arrivals (tests). */
  get arriving() { let n = 0; for (const a of this.arrivals) if (a.live) n++; return n; }
  setGroundSampler(sample?: GroundSampler) { this.sample = sample; }

  /** When each hunter's open strike cuts (sim s), from its 'leap' telegraph (a marked arrival's or one opened on foot). */
  private cutsAt = new Map<number, number>();
  telegraph(e: GameEvents['enemyTelegraph'], now: number) { if (e.kind === 'leap') this.cutsAt.set(e.enemyId, now + e.duration); }
  /** THE CUTS HE COULD STILL RUN INTO BUT CANNOT SEE (the Lead's rule): for every hunter's cut whose area is not in
   *  frame while his feet are within `reachIn` (its time left) of it, `fn` gets the middle of its area and whether it is
   *  committed. In frame its outline warns; out of frame and out of his reach nothing more is needed. */
  eachHiddenCut(views: readonly CharacterView[], feet: Vec3, now: number, w: number, h: number, project: ScreenProjector,
    fn: (middle: Vec3, committed: boolean) => void) {
    if (!this.active) return;
    for (const v of views) {
      if (v.ninjaClass !== 'phantom' || v.hp <= 0 || !v.strikeAim || silent(v.id)) continue;
      const cut = cutOf(v)!, at = this.cutsAt.get(v.id);
      const left = at === undefined ? FULL_TELL : Math.min(at - now, FULL_TELL);
      if (cutDistance(cut, feet.x, feet.z) > reachIn(left)) continue;
      const p = this.p;
      let seen = 0;
      for (const [r, b] of AREA) {
        p.x = cut.x + r * Math.sin(cut.yaw + b); p.y = cut.y + LIFT; p.z = cut.z + r * Math.cos(cut.yaw + b);
        const s = project(p);
        if (s.visible && s.x >= 0 && s.x <= w && s.y >= 0 && s.y <= h) seen++;
      }
      if (seen >= IN_FRAME * AREA.length) continue;
      p.x = cut.x + Math.sin(cut.yaw) * CUT_R / 2; p.y = cut.y; p.z = cut.z + Math.cos(cut.yaw) * CUT_R / 2;
      fn(p, !!v.telegraphCommitted);
    }
  }

  /** A hunter's marked arrival (`teleport` 'appear' of a phantom during a hunt): its spot, from this step. */
  appear(e: GameEvents['teleport'], hunter: boolean) {
    if (e.phase !== 'appear' || !this.active || !hunter) return false;
    const a = this.arrivals.find(k => k.live && k.owner === e.actorId) ?? this.arrivals.find(k => !k.live) ?? this.arrivals[0];
    a.live = true; a.owner = e.actorId; a.ended = 0; a.seen = false;
    a.x = e.to.x; a.y = e.to.y; a.z = e.to.z;
    this.ringOn(a.ring, a.x, a.y, a.z, SPOT_R);
    return true;
  }
  /** Each live arrival's hunter and spot (the screen cue that stands for it off-screen, after its portal's stroke). */
  eachArrival(fn: (owner: number, spot: Vec3) => void) {
    for (const a of this.arrivals) if (a.live && !silent(a.owner)) { this.p.x = a.x; this.p.y = a.y; this.p.z = a.z; fn(a.owner, this.p); }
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
    else {
      this.hunts.delete(e.huntId);
      if (this.hunts.size) return;
      // Its warnings go with it; a LIT chain only on its own groundTellEnd (it may come before or after this, same step).
      for (const l of this.lines) if (!l.lit) l.live = false;
      for (const a of this.arrivals) a.live = false;
    }
  }

  /** A ground tell: kept if it is a 'chain', or a hunter's `fireLine` stand-in (`hunter`: its owner is a phantom) in a hunt. */
  tell(e: GroundTell, hunter: boolean, sample?: GroundSampler) {
    if (e.kind !== 'chain' && !(e.kind === 'fireLine' && hunter && this.active)) return false;
    if (!e.b || !(e.halfWidth! > 0) || e.tellId === undefined) return false;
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
    line.live = true; line.owner = e.ownerId; line.tellId = e.tellId; line.lit = false; line.ended = 0; line.top = e.hurtHeight ?? Infinity;
    return true;
  }
  lit(owner: number, tellId: number) { for (const l of this.lines) if (l.live && l.owner === owner && l.tellId === tellId) l.lit = true; }
  /** Its end: drawn on the frame carrying it, gone after (`drawn`, then `update`). */
  ended(owner: number, tellId: number) { for (const l of this.lines) if (l.live && l.owner === owner && l.tellId === tellId && !l.ended) l.ended = 1; }
  /** Called off: gone at once, never drawn again. */
  cancel(owner: number, tellId: number) { for (const l of this.lines) if (l.live && l.owner === owner && l.tellId === tellId) l.live = false; }
  /** A new run: no hunt is running, nothing drawn. */
  reset() { this.hunts.clear(); this.cutsAt.clear(); this.clear(); }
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
  /** Draw every live mark over the scene. `player` (his feet and height) and `eye` (the camera): a mark farther from the
   *  camera than he is has his silhouette (a capsule, feet to head) cut out of it, so he reads in front of it. */
  draw(c: CanvasRenderingContext2D, project: ScreenProjector, actor?: (id: number) => CharacterView | undefined,
    player?: { pos: Vec3; height: number }, eye?: Vec3, views?: readonly CharacterView[]) {
    // Every hunter's cut with a published `strikeAim` (its arrival tracked or not: a strike opened on foot has no
    // 'appear'), drawn even at presence 0; its lifetime is the field's.
    if (views && this.active) for (const v of views) {
      if (v.ninjaClass !== 'phantom' || v.hp <= 0 || !v.strikeAim || silent(v.id)) continue;
      const cut = cutOf(v)!;
      c.save(); c.lineJoin = 'round';
      if (player && eye) this.behind(c, project, player, eye, cut.x, cut.y, cut.z);
      this.sectorOn(this.cutRing, cut.x, cut.y, cut.z, cut.yaw);
      this.cutPath(c, project, !!v.telegraphCommitted);
      c.restore();
    }
    for (const a of this.arrivals) {
      if (!a.live || silent(a.owner)) continue;
      c.save(); c.lineJoin = 'round';
      if (player && eye) this.behind(c, project, player, eye, a.x, a.y, a.z);
      // its spot: a small ink ring with a red heart
      this.ringPath(c, a.ring, project, 0.3, P.enemyRed, true);
      // a thin line from its spot to its cut; the cut itself from `leapTo` only when no `strikeAim` is published (drawn above)
      const v = actor?.(a.owner), cut = cutOf(v);
      if (cut) {
        if (!v?.strikeAim || !views) {
          this.sectorOn(this.cutRing, cut.x, cut.y, cut.z, cut.yaw);
          this.cutPath(c, project, !!v?.telegraphCommitted);
        }
        this.groundLine(c, a, cut, project);
      }
      c.restore();
    }
    for (const l of this.lines) {
      if (!l.live || silent(l.owner)) continue;
      c.save(); c.lineJoin = 'round'; c.lineCap = 'round';
      if (player && eye) { const m = STEPS / 2; this.behind(c, project, player, eye, this.mid(l, m, 0), this.mid(l, m, 1), this.mid(l, m, 2)); }
      this.chain(c, l, project);
      c.restore();
    }
  }
  /** One chain (the Lead's read of the proof): LOUD for its whole tell, low on the ground, and strung / taut at a glance.
   *  - on the ground: its real band (2 × halfWidth) as a dark contact wash with ink edges, a centre stroke of at least
   *    BAND_PX so it never thins to a hairline edge-on; lit, it turns red;
   *  - the chain itself at CHAIN_H (shin height) over its centre line, with ticks down to the snow every other sample:
   *    strung (its warning) it sags and is dashed ink with a faint red; taut (lit: it trips) it is straight, heavy, a
   *    bright red core;
   *  - its two ends staked: the anchor (a, the hunter's end) with a knot, the far end plain. */
  private chain(c: CanvasRenderingContext2D, l: Line, project: ScreenProjector) {
    // strung: amber (it reads against the dark stems and, over its ink, against the snow), dashed; taut: red, solid
    const p = this.p, red = l.lit ? P.scarfRed : P.gold;
    // 1. the band on the ground: its true footprint
    for (let i = 0; i < STEPS; i++) {
      if (!this.at(l.left, i, project, 0) || !this.at(l.left, i + 1, project, 1) || !this.at(l.right, i + 1, project, 2) || !this.at(l.right, i, project, 3)) continue;
      const qx = this.qx, qy = this.qy;
      c.beginPath(); c.moveTo(qx[0], qy[0]); for (let k = 1; k < 4; k++) c.lineTo(qx[k], qy[k]); c.closePath();
      c.globalAlpha = l.lit ? 0.5 : 0.45; c.fillStyle = red; c.fill();
      c.beginPath(); c.moveTo(qx[0], qy[0]); c.lineTo(qx[1], qy[1]); c.moveTo(qx[3], qy[3]); c.lineTo(qx[2], qy[2]);
      if (i === 0) { c.moveTo(qx[0], qy[0]); c.lineTo(qx[3], qy[3]); }
      if (i === STEPS - 1) { c.moveTo(qx[1], qy[1]); c.lineTo(qx[2], qy[2]); }
      c.globalAlpha = 0.9; c.strokeStyle = P.ink; c.lineWidth = 2.4; c.stroke();
    }
    // its weight from its first frame, at any distance: a centre stroke of a FIXED screen width over an ink underlay
    this.centre(c, l, project, () => 0, BAND_PX + 4, P.ink, 0.9, !l.lit, BAND_DASH);
    this.centre(c, l, project, () => 0, BAND_PX, red, 1, !l.lit, BAND_DASH);
    // 2. the chain at shin height: strung (sagging, dashed) or taut (straight, heavy)
    const high = Math.min(CHAIN_H, l.top - LIFT);
    const sag = (t: number) => l.lit ? high : high * (0.3 + 0.7 * Math.abs(2 * t - 1));
    this.centre(c, l, project, sag, l.lit ? 7 : 4.5, P.ink, 0.95, !l.lit);
    this.centre(c, l, project, sag, l.lit ? 3.6 : 1.8, red, l.lit ? 1 : 0.8, !l.lit);
    // 3. ticks from the chain down to the snow (its height reads against the ground)
    c.beginPath();
    for (let i = 1; i < STEPS; i += 2) {
      this.midInto(l, i); const gy = p.y;
      const lo = project(p); const lx = lo.x, ly = lo.y, lv = lo.visible;
      p.y = gy + sag(i / STEPS); const hi = project(p);
      if (lv && hi.visible) { c.moveTo(hi.x, hi.y); c.lineTo(lx, ly); }
    }
    c.globalAlpha = 0.85; c.strokeStyle = P.ink; c.lineWidth = 1.6; c.setLineDash([]); c.stroke();
    // 4. its ends staked: the anchor (the hunter's end) knotted, the far end plain
    for (const i of [0, STEPS]) {
      this.midInto(l, i);
      const lo = project(p); const lx = lo.x, ly = lo.y, lv = lo.visible;
      p.y += Math.min(STAKE, l.top - LIFT); const hi = project(p);
      if (!lv || !hi.visible) continue;
      // at least STAKE_PX tall on screen, up along its own direction (straight up if it projects to a point)
      let hx = hi.x, hy = hi.y; const sl = Math.hypot(hx - lx, hy - ly);
      if (sl < STAKE_PX) { if (sl > 1e-6) { hx = lx + (hx - lx) / sl * STAKE_PX; hy = ly + (hy - ly) / sl * STAKE_PX; } else { hx = lx; hy = ly - STAKE_PX; } }
      c.beginPath(); c.moveTo(lx, ly); c.lineTo(hx, hy);
      c.globalAlpha = 0.95; c.strokeStyle = P.ink; c.lineWidth = 5; c.stroke();
      c.globalAlpha = 1; c.strokeStyle = red; c.lineWidth = 2.2; c.stroke();
      if (i === 0) { // the anchor's knot
        c.beginPath(); c.arc(hx, hy, 5, 0, Math.PI * 2);
        c.globalAlpha = 1; c.fillStyle = P.ink; c.fill(); c.lineWidth = 2; c.strokeStyle = red; c.stroke();
      }
    }
  }
  /** Stroke a polyline along the line's centre, `h(t)` m above the floor at t ∈ [0, 1]. */
  private centre(c: CanvasRenderingContext2D, l: Line, project: ScreenProjector, h: (t: number) => number, width: number, color: string, alpha: number, dashed: boolean, dash = DASH) {
    const p = this.p;
    c.beginPath();
    let prev = false;
    for (let i = 0; i <= STEPS; i++) {
      this.midInto(l, i); p.y += h(i / STEPS);
      const s = project(p);
      if (s.visible) { if (prev) c.lineTo(s.x, s.y); else c.moveTo(s.x, s.y); }
      prev = s.visible;
    }
    c.setLineDash(dashed ? dash : NO_DASH);
    c.globalAlpha = alpha; c.strokeStyle = color; c.lineWidth = width; c.stroke();
    c.setLineDash(NO_DASH);
  }
  /** Its centre's ground point `i` into this.p. */
  private midInto(l: Line, i: number) {
    const p = this.p;
    p.x = (l.left[i * 3] + l.right[i * 3]) / 2; p.y = (l.left[i * 3 + 1] + l.right[i * 3 + 1]) / 2; p.z = (l.left[i * 3 + 2] + l.right[i * 3 + 2]) / 2;
  }
  private mid(l: Line, i: number, axis: number) { return (l.left[i * 3 + axis] + l.right[i * 3 + axis]) / 2; }
  /** A mark at (x, y, z) farther from the camera than the player: clip his silhouette (a capsule round his body, feet to
   *  head, projected) out of what follows, so he draws in front of it. */
  private behind(c: CanvasRenderingContext2D, project: ScreenProjector, player: { pos: Vec3; height: number }, eye: Vec3, x: number, y: number, z: number) {
    const dm = Math.hypot(x - eye.x, y - eye.y, z - eye.z), dp = Math.hypot(player.pos.x - eye.x, player.pos.y - eye.y, player.pos.z - eye.z);
    if (!(dm > dp)) return;
    const p = this.p;
    p.x = player.pos.x; p.y = player.pos.y; p.z = player.pos.z;
    const f = project(p); const fx = f.x, fy = f.y, fv = f.visible;
    p.y += player.height; const h = project(p);
    if (!fv || !h.visible) return;
    const len = Math.hypot(h.x - fx, h.y - fy);
    if (!(len > 1)) return;
    const r = len * BODY_R / player.height, ang = Math.atan2(h.y - fy, h.x - fx) + Math.PI / 2;
    c.beginPath();
    c.rect(-1e5, -1e5, 2e5, 2e5);
    c.moveTo(h.x + r * Math.cos(ang), h.y + r * Math.sin(ang));
    c.arc(h.x, h.y, r, ang, ang + Math.PI); // round his head
    c.arc(fx, fy, r, ang + Math.PI, ang + 2 * Math.PI); // round his feet
    c.closePath();
    c.clip('evenodd');
  }
  /** The cut's ground warning: its sector (CUT_R, ±CUT_HALF about `yaw`, apex at (x, z)) grown by CUT_PAD all round,
   *  as RING points on the floor. The sector is convex, so its grown outline in each direction n is the sector's
   *  furthest point that way plus CUT_PAD · n: the outer arc, both sides and the rounded apex, exactly. */
  private sectorOn(out: Float64Array, x: number, y: number, z: number, yaw: number) {
    for (let i = 0; i < RING; i++) {
      const t = i / RING * Math.PI * 2, nx = Math.sin(t), nz = Math.cos(t); // (direction at bearing t, yaw convention)
      let d = t - yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      let sx = 0, sz = 0;
      if (Math.abs(d) <= CUT_HALF) { sx = CUT_R * nx; sz = CUT_R * nz; } // (on its arc)
      else {
        const c = (b: number) => CUT_R * Math.cos(d - b); // (a corner's reach that way)
        const b = d > 0 ? CUT_HALF : -CUT_HALF;
        if (c(b) > 0) { sx = CUT_R * Math.sin(yaw + b); sz = CUT_R * Math.cos(yaw + b); } // (its nearer corner, else the apex)
      }
      const px = x + sx + CUT_PAD * nx, pz = z + sz + CUT_PAD * nz;
      const g = this.sample?.(px, pz, y + 1)?.y;
      out[i * 3] = px; out[i * 3 + 1] = (Number.isFinite(g) ? g! : y) + LIFT; out[i * 3 + 2] = pz;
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
  /** The cut's area, LOUD for its whole tell: amber while its aim can still move, solid red once the hunter has committed
   *  to the leap (its landing fixed) — the chain's strung / taut colours. */
  private cutPath(c: CanvasRenderingContext2D, project: ScreenProjector, committed: boolean) {
    this.ringPath(c, this.cutRing, project, committed ? 0.5 : 0.4, committed ? P.scarfRed : P.gold, false, CUT_PX, CUT_INK_PX);
  }
  /** Fill (translucent) and ink-rim a ground ring, segment by segment wherever both ends are in front of the camera. */
  private ringPath(c: CanvasRenderingContext2D, ring: Float64Array, project: ScreenProjector, fillAlpha: number, red: string, heavy: boolean,
    width = heavy ? 1.6 : 1.3, inkWidth = heavy ? 3.4 : 3) {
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
    c.globalAlpha = 0.85; c.strokeStyle = P.ink; c.lineWidth = inkWidth; c.stroke();
    c.globalAlpha = 0.95; c.strokeStyle = red; c.lineWidth = width; c.stroke();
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
