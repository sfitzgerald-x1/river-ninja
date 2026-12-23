// Fort gate controller (owned by the captain). One owner for PhysicsWorld.setDynamicSolids.
// With `swing` (the game), a gate shuts BEHIND the player, never on him or in his face (user: "the doors just clip shut, which is awkward"):
//  1. wait: after bossEngaged, until the player is inside the courtyard, nobody is in the doorway, and (until HOLD_S
//     has passed) no living body is within CLEAR_M of the gate box and the camera rig's collision segment doesn't cross it;
//  2. swing: emit `gate` { closed: false, closeIn } and let the renderer swing the leaves for `Fort.gateCloseTime`
//     (default 0.9 s); the leaves are NOT solid during the swing, and `closed` stays false for every listener;
//  3. solid: at the end of the swing the same checks run again; if they pass, the gate becomes a dynamic solid and
//     `gate` { closed: true } is emitted. If they fail (the player backed out, someone stepped into the doorway, the
//     camera swung outside before HOLD_S) the swing is aborted: `gate` { closed: false } (swing back open) and the wait
//     resumes. On bossDefeated / bossDisengaged it opens (`gate` { closed: false }) from any phase.
// Wards: a fort's `wards` boxes are solid exactly while its gate is solid (added in the same step, removed with it).
// The gate never starts (or completes) its swing while a body is inside a ward box, so a ward never turns solid on anyone.
// Door line (with `swing`): a player cannot hold a gate or ward open by standing on its line. Once the close has been
// pending for GATE_NUDGE_HOLD_S solely because the PLAYER's body overlaps the gate box or a ward box while his centre is
// inside the fort, the controller emits `gateNudge` each step with an inward axis to clear floor; the player motor
// floors his speed along it (GATE_NUDGE_SPEED) until the line is clear, and the swing runs behind him as usual. Any
// other body on the line still holds it. If a nudge makes under GATE_NUDGE_MIN_PROGRESS in GATE_NUDGE_PROGRESS_S the
// next clear inward axis is tried; with none left, nothing is emitted (a named limit, not a silent push into a wall).
// Run arenas: each fort's `seal` boxes are solid from construction (level load) until that fort's boss is defeated,
// then removed for good (`gate` event with seal: true).
import type { Fort, Solid } from './contract';
import { segmentBox, type Box3, type Vec3 } from './math';
import type { Sim } from './sim';

/** How far (m, horizontally) every body must be from the gate box before the leaves start to swing. */
export const GATE_CLEAR_M = 2.5;
/** Seconds after engage when the wait gives up on the clearance and camera checks (the doorway itself must still be
 *  empty and the player inside the courtyard). */
export const GATE_HOLD_S = 3;
/** Default swing time when a fort doesn't give `gateCloseTime`. */
export const GATE_SWING_S = 0.9;
/** Seconds the close must have been held SOLELY by the player's body on the gate / ward line (centre inside) before
 *  `gateNudge` starts. A clean walk-in clears the line in under 0.5 s and never sees a nudge. */
export const GATE_NUDGE_HOLD_S = 0.9;
/** The speed (m/s, a walk) the player motor floors his velocity at along a `gateNudge` axis. */
export const GATE_NUDGE_SPEED = 3;
/** A nudge axis that moves the player less than this (m) in GATE_NUDGE_PROGRESS_S is abandoned for the next one. */
export const GATE_NUDGE_MIN_PROGRESS = 0.3;
export const GATE_NUDGE_PROGRESS_S = 1;
/** The longest way off (m) a nudge may take along one axis; longer ones (sliding the length of a strip) are not inward. */
export const GATE_NUDGE_MAX_CLEAR = 3;
/** The horizontal axes a nudge may take: +x, -x, +z, -z, then the four diagonals. */
const D = Math.SQRT1_2;
const AXES: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  // diagonals, last resort: a corner where two perpendicular strips meet and no straight axis ends clear of both
  [D, D],
  [D, -D],
  [-D, D],
  [-D, -D],
];
const STRAIGHT = 4;

export interface GateControllerOptions {
  /** Dynamic solids of another owner, composed into the one list (the barred gates' bars, src/core/barredGates.ts). */
  extraSolids?: () => readonly Solid[];
  /** The swing behaviour above. The game turns it on. Off (default: tests and POC pages): the legacy close: solid as
   *  soon as nobody overlaps the gate box, one `gate { closed: true }` event, no swing. */
  swing?: boolean;
  /** The camera rig's collision segment, look-at point → unobstructed eye (ThirdPersonCamera.target → idealEye), so
   *  a gate never becomes solid across it (the rig would snap in). Absent = not checked. Only used with `swing`. */
  camera?: () => { from: Vec3; to: Vec3 } | null;
}

type Phase = { kind: 'wait'; since: number } | { kind: 'swing'; since: number; until: number };
interface Nudge {
  /** Seconds the close has been held solely by the player's body (centre inside). */
  held: number;
  last: number;
  /** Index into AXES, or -1 while none is chosen. */
  axis: number;
  /** Bitmask of AXES abandoned for lack of progress. */
  failed: number;
  since: number;
  x: number;
  z: number;
}

export class GateController {
  private phases = new Map<number, Phase>();
  private closed = new Map<number, Solid[]>();
  private sealed = new Map<number, Solid[]>();
  private nextSolidId = 900_000;
  private nudges = new Map<number, Nudge>();
  /** Forts whose door-line nudge has fired in this engagement: no second grace (any later overlap is nudged at once)
   *  and, once he is clear, the swing starts without waiting out GATE_HOLD_S. Cleared when the fort opens or seals. */
  private nudged = new Set<number>();
  private lines = new Map<number, Box3[]>();
  private readonly pick = { d: 0 };
  private readonly isFree = (box: Box3) => this.sim.physics.isFree(box);
  private readonly seg = { x: 0, y: 0, z: 0 };

  constructor(
    private readonly sim: Sim,
    private readonly opts: GateControllerOptions = {},
  ) {
    const ev = sim.events;
    // (a leaf right under a lintel that sheds the player sheds him too: a gate is one piece to him. In the game that is the Bandit King's, world/ascent/build.ts)
    const lintels = sim.level.solids.filter((s) => s.tag === 'seal-lintel' && s.slideTop === true).map((s) => s.box);
    const sheds = (b: Box3) => lintels.some((t) => Math.abs(t.min.y - b.max.y) < 0.05 && t.min.x < b.max.x && t.max.x > b.min.x && t.min.z < b.max.z && t.max.z > b.min.z);
    for (const f of sim.level.forts)
      if (f.seal?.length)
        this.sealed.set(f.id, f.seal.map((box) => ({ id: this.nextSolidId++, box, material: 'stone', tag: 'seal', group: f.id, ...(sheds(box) ? { slideTop: true } : {}) })));
    if (this.sealed.size || opts.extraSolids?.().length) this.apply();
    ev.on('bossEngaged', (e) => {
      const f = this.fort(e.fortId);
      if (f?.gate && !this.closed.has(f.id) && !this.phases.has(f.id)) this.phases.set(f.id, { kind: 'wait', since: this.sim.time });
    });
    const open = (fortId: number) => {
      const phase = this.phases.get(fortId);
      this.phases.delete(fortId);
      this.nudges.delete(fortId);
      this.nudged.delete(fortId);
      const wasSolid = this.closed.delete(fortId);
      if (wasSolid) this.apply();
      // the renderer was told the leaves are closing / closed: swing them open again
      if (wasSolid || phase?.kind === 'swing') ev.emit('gate', { fortId, closed: false });
    };
    ev.on('bossDefeated', (e) => {
      open(e.fortId);
      if (this.sealed.delete(e.fortId)) {
        this.apply();
        ev.emit('gate', { fortId: e.fortId, closed: false, seal: true });
      }
    });
    ev.on('bossDisengaged', (e) => open(e.fortId));
  }

  /** Call once per sim step (after Sim.step). */
  step(): void {
    if (!this.phases.size) return;
    const now = this.sim.time;
    for (const [id, phase] of this.phases) {
      const f = this.fort(id);
      if (!f?.gate) {
        this.phases.delete(id);
        this.nudges.delete(id);
        continue;
      }
      if (!this.opts.swing) {
        // legacy close: solid the moment the doorway is empty
        if (this.bodyIn(f.gate, 0) || this.wardOccupied(f)) continue;
        if (f.wards?.length && !this.playerInside(f)) continue; // never ward a player out (preview pages included)
        this.makeSolid(f, f.gate);
        continue;
      }
      // the door-line rule runs while waiting AND while the leaves swing (stepping back on mid-swing is nudged too)
      this.nudge(f, now);
      if (phase.kind === 'swing' && now < phase.until - 1e-9) continue; // leaves still swinging
      // a nudge already walked him off the line: the swing need not wait out the clearance hold (a body IN the doorway
      // or on a ward still stops it)
      const held = now - phase.since >= GATE_HOLD_S - 1e-9 || this.nudged.has(id);
      const clear =
        this.playerInside(f) &&
        !this.bodyIn(f.gate, 0) &&
        !this.wardOccupied(f) &&
        (held || (!this.bodyIn(f.gate, GATE_CLEAR_M) && !this.cameraCrosses(f.gate)));
      if (phase.kind === 'wait') {
        if (!clear) continue;
        const swing = f.gateCloseTime ?? GATE_SWING_S;
        this.phases.set(id, { kind: 'swing', since: phase.since, until: now + swing });
        this.sim.events.emit('gate', { fortId: id, closed: false, closeIn: swing });
        continue;
      }
      if (clear) {
        this.makeSolid(f, f.gate);
        continue;
      }
      const pl = this.player();
      const timeHeld = now - phase.since >= GATE_HOLD_S - 1e-9;
      const playerCaused =
        pl !== null &&
        !this.otherOnLine(pl, this.lineBoxes(f)) &&
        // only the player: nothing else that would itself stop the close (before the hold: the camera rig across the
        // doorway, another body near it) — those never engage the rule
        (timeHeld || (!this.cameraCrosses(f.gate) && !this.otherNear(pl, f.gate, GATE_CLEAR_M))) &&
        (this.overlapsAny(pl.bounds(), this.lineBoxes(f)) || !this.playerInside(f));
      // blocked at the end of the swing only by the player: the door-line rule engages. If he is ON the line, the
      // leaves hold at the end of their swing (not solid) while he is nudged off, and seal on the first step he is clear.
      if (playerCaused) this.nudged.add(id); // the door-line rule engages: no hold for his next touch of the line
      // ON the line with his centre INSIDE: hold (he is nudged off at once). Centre outside: no nudge applies, so reopen.
      if (playerCaused && pl && this.playerInside(f) && this.overlapsAny(pl.bounds(), this.lineBoxes(f))) continue;
      // he is OUTSIDE (rolled or stepped back out): swing back open — a visually shut door must never be passable
      // blocked at the end of the swing by anyone else (an enemy, the camera): swing back open and keep waiting
      this.phases.set(id, { kind: 'wait', since: phase.since });
      this.sim.events.emit('gate', { fortId: id, closed: false });
    }
  }

  private makeSolid(f: Fort, box: Box3): void {
    this.phases.delete(f.id);
    this.nudges.delete(f.id);
    this.nudged.delete(f.id);
    const solids: Solid[] = [{ id: this.nextSolidId++, box, material: 'wood', tag: 'gate', group: f.id }];
    for (const w of f.wards ?? []) solids.push({ id: this.nextSolidId++, box: w, material: 'stone', tag: 'ward', group: f.id });
    this.closed.set(f.id, solids);
    this.apply();
    this.sim.events.emit('gate', { fortId: f.id, closed: true });
  }

  /** The door-line rule: count the time the close is held solely by the player's body (centre inside) and, past
   *  GATE_NUDGE_HOLD_S, emit `gateNudge` along an inward axis that clears every box he overlaps. */
  private nudge(f: Fort, now: number): void {
    const pl = this.player();
    const boxes = this.lineBoxes(f);
    let state = this.nudges.get(f.id);
    const b = pl?.bounds();
    // SOLELY the player's body: he is on the line with his centre inside, no other body is on it, and nothing else would
    // hold the close (before GATE_HOLD_S: no other body near the doorway, the camera rig not across it)
    const sole =
      pl !== null &&
      b !== undefined &&
      this.playerInside(f) &&
      this.overlapsAny(b, boxes) &&
      !this.otherOnLine(pl, boxes) &&
      // once a nudge has fired, those other holds no longer stop the close, so they no longer stop the nudge either
      (this.nudged.has(f.id) ||
        now - (this.phases.get(f.id)?.since ?? now) >= GATE_HOLD_S - 1e-9 ||
        (!this.otherNear(pl, f.gate, GATE_CLEAR_M) && !(f.gate && this.cameraCrosses(f.gate))));
    if (!sole || !pl || !b) {
      // off the line (or not solely his): the active axis and its progress windows end, but the hold ACCUMULATES over
      // the engagement (cleared only at open / seal / disengage), so stepping on and off the line in spells shorter
      // than GATE_NUDGE_HOLD_S can't keep it from ever filling (movement battery: the 0.3 s step-back rhythm)
      if (state) {
        state.axis = -1;
        state.failed = 0;
        state.since = 0;
        state.last = now;
      }
      return;
    }
    if (!state) {
      state = { held: 0, last: now, axis: -1, failed: 0, since: 0, x: 0, z: 0 };
      this.nudges.set(f.id, state);
    }
    const dt = Math.min(0.1, Math.max(0, now - state.last));
    state.last = now;
    state.held += dt;
    if (state.held < GATE_NUDGE_HOLD_S - 1e-9 && !this.nudged.has(f.id)) return; // no second grace
    const cx = (b.min.x + b.max.x) / 2;
    const cz = (b.min.z + b.max.z) / 2;
    // progress: NET displacement over each GATE_NUDGE_PROGRESS_S window (timed with the same per-step cap, so a
    // sim.time jump never ends a window early), kept across axis switches, so two axes that undo each other (a corner
    // where +x and -x alternate) are caught: a window with under GATE_NUDGE_MIN_PROGRESS of net travel masks the axis
    // in use at its end, and the next window masks the next
    if (state.axis >= 0) {
      state.since += dt;
      if (state.since >= GATE_NUDGE_PROGRESS_S - 1e-9) {
        if (Math.hypot(cx - state.x, cz - state.z) < GATE_NUDGE_MIN_PROGRESS - 1e-6) state.failed |= 1 << state.axis; // tolerance: exactly 0.3 m counts as progress
        state.since = 0;
        state.x = cx;
        state.z = cz;
      }
    } else {
      state.since = 0;
      state.x = cx;
      state.z = cz;
    }
    // re-pick every step: what he overlaps changes as he moves
    const axis = nudgeAxis(f, b, boxes, state.failed, this.pick, this.isFree);
    state.axis = axis;
    if (axis < 0) return; // no clear inward axis left: a named limit, never a push into a wall
    const [ax, az] = AXES[axis];
    this.nudged.add(f.id);
    this.sim.events.emit('gateNudge', { fortId: f.id, actorId: pl.id, dir: { x: ax, y: 0, z: az }, minClear: this.pick.d });
  }

  /** The gate box and the fort's ward boxes: the line a body can hold. */
  private lineBoxes(f: Fort): Box3[] {
    let l = this.lines.get(f.id);
    if (!l) this.lines.set(f.id, (l = gateLineBoxes(f)));
    return l;
  }

  /** Any living body other than `pl` within `margin` (horizontally) of the gate box? */
  private otherNear(pl: { id: number }, box: Box3 | undefined, margin: number): boolean {
    if (!box) return false;
    for (const a of this.sim.actors) {
      if (a.id === pl.id || !a.alive()) continue;
      const o = a.bounds();
      if (o.min.x < box.max.x + margin && o.max.x > box.min.x - margin && o.min.z < box.max.z + margin && o.max.z > box.min.z - margin && o.min.y < box.max.y && o.max.y > box.min.y)
        return true;
    }
    return false;
  }

  private overlapsAny(b: Box3, boxes: readonly Box3[]): boolean {
    for (const box of boxes) if (overlap(b, box)) return true;
    return false;
  }

  /** Is any living body other than `pl` on the line (gate or ward box)? Such a body holds the close as before. */
  private otherOnLine(pl: { id: number }, boxes: readonly Box3[]): boolean {
    for (const a of this.sim.actors) {
      if (a.id === pl.id || !a.alive()) continue;
      if (this.overlapsAny(a.bounds(), boxes)) return true;
    }
    return false;
  }

  /** Solid (the swing has finished and the leaves block). */
  isClosed(fortId: number): boolean {
    return this.closed.has(fortId);
  }

  /** Engaged but not yet solid: waiting for the doorway to clear, or the leaves swinging. */
  isClosing(fortId: number): boolean {
    return this.phases.has(fortId);
  }

  /** Are this fort's wards up (solid)? True exactly while the gate is solid and the fort has wards. */
  isWarded(fortId: number): boolean {
    return (this.closed.get(fortId)?.length ?? 0) > 1;
  }

  /** Is this run arena's way onward still sealed (its boss not yet defeated)? */
  isSealed(fortId: number): boolean {
    return this.sealed.has(fortId);
  }

  /** Is any living body inside one of the fort's ward boxes? Like the doorway, the gate (and with it the wards) never
   *  turns solid on a body: core's push-out picks the shortest axis and knows nothing about which side is the arena, so
   *  a body caught in a ward at activation could be ejected outside it or left embedded. The swing waits (and the end of
   *  the swing re-checks) until every body is off the ward line, airborne ones included. Not relaxed by GATE_HOLD_S. */
  private wardOccupied(f: Fort): boolean {
    for (const w of f.wards ?? []) if (this.bodyIn(w, 0)) return true;
    return false;
  }

  /** Any living body within `margin` (horizontally) of the box? */
  private bodyIn(box: Box3, margin: number): boolean {
    for (const a of this.sim.actors) {
      if (!a.alive()) continue;
      const b = a.bounds();
      if (
        b.min.x < box.max.x + margin &&
        b.max.x > box.min.x - margin &&
        b.min.z < box.max.z + margin &&
        b.max.z > box.min.z - margin &&
        b.min.y < box.max.y &&
        b.max.y > box.min.y
      )
        return true;
    }
    return false;
  }

  /** Is the player (if any) inside the fort (horizontally): its `sealInside` box, else its courtyard? A gate never shuts
   *  with him outside. */
  private playerInside(f: Fort): boolean {
    const pl = this.player();
    if (!pl) return true;
    const b = pl.bounds();
    const x = (b.min.x + b.max.x) / 2;
    const z = (b.min.z + b.max.z) / 2;
    const c = f.sealInside ?? f.courtyard;
    return x >= c.min.x && x <= c.max.x && z >= c.min.z && z <= c.max.z;
  }

  /** Does the camera rig's collision segment cross the gate box? */
  private cameraCrosses(box: Box3): boolean {
    const seg = this.opts.camera?.();
    if (!seg) return false;
    this.seg.x = seg.to.x - seg.from.x;
    this.seg.y = seg.to.y - seg.from.y;
    this.seg.z = seg.to.z - seg.from.z;
    const hit = segmentBox(seg.from, this.seg, box);
    return hit !== null && hit.t >= 0 && hit.t <= 1;
  }

  private player() {
    for (const a of this.sim.actors) if (a.faction === 'player' && a.alive()) return a;
    return null;
  }

  /** Recompose the dynamic-solid list (call when `extraSolids` changed). */
  refresh(): void {
    this.apply();
  }

  private apply(): void {
    const list: Solid[] = [];
    for (const s of this.sealed.values()) list.push(...s);
    for (const c of this.closed.values()) list.push(...c);
    if (this.opts.extraSolids) list.push(...this.opts.extraSolids());
    this.sim.physics.setDynamicSolids(list);
  }

  private fort(id: number): Fort | undefined {
    return this.sim.level.forts.find((f) => f.id === id);
  }
}


function overlap(b: Box3, box: Box3): boolean {
  return (
    b.min.x < box.max.x && b.max.x > box.min.x && b.min.z < box.max.z && b.max.z > box.min.z && b.min.y < box.max.y && b.max.y > box.min.y
  );
}

/** How far (m) a body box must move along the horizontal unit axis (ax, az) (straight or diagonal) to clear every box of `boxes` it overlaps,
 *  plus 5 cm. 0 if it overlaps none. */
export function clearAlong(b: Box3, boxes: readonly Box3[], ax: number, az: number): number {
  let d = 0;
  for (const box of boxes) {
    if (!overlap(b, box)) continue;
    // travel along (ax, az) until separated on x OR on z, whichever comes first
    const tx = ax > 0 ? (box.max.x - b.min.x) / ax : ax < 0 ? (b.max.x - box.min.x) / -ax : Infinity;
    const tz = az > 0 ? (box.max.z - b.min.z) / az : az < 0 ? (b.max.z - box.min.z) / -az : Infinity;
    const need = Math.min(tx, tz);
    if (need > d) d = need;
  }
  return d > 0 ? d + 0.05 : 0;
}

/** The gate box and the fort's ward boxes: the line a body can hold. */
export function gateLineBoxes(f: Fort): Box3[] {
  return f.gate ? [f.gate, ...(f.wards ?? [])] : [...(f.wards ?? [])];
}

/** The nudge axis for a body box `b` on fort `f`'s line: among +x, -x, +z, -z (AXES order; skipping bits set in
 *  `failed`), the one with the shortest way off every overlapped box of `boxes` whose end point keeps the body's centre
 *  inside the fort (`sealInside` ?? courtyard). -1 if none. Returns an index into GATE_NUDGE_AXES. */
export function nudgeAxis(
  f: Fort,
  b: Box3,
  boxes: readonly Box3[],
  failed = 0,
  out?: { d: number },
  isFree?: (box: Box3) => boolean,
): number {
  const c = f.sealInside ?? f.courtyard;
  const cx = (b.min.x + b.max.x) / 2;
  const cz = (b.min.z + b.max.z) / 2;
  // the end point keeps his centre inside, is not a slide along a strip, and (given `isFree`, the world's solids) has
  // room for his body (lifted for a step)
  const inside = (d: number, ax: number, az: number) => {
    if (d > GATE_NUDGE_MAX_CLEAR) return false;
    const ex = cx + ax * d;
    const ez = cz + az * d;
    if (ex < c.min.x || ex > c.max.x || ez < c.min.z || ez > c.max.z) return false;
    if (!isFree) return true;
    return isFree({ min: { x: b.min.x + ax * d, y: b.min.y + 0.35, z: b.min.z + az * d }, max: { x: b.max.x + ax * d, y: b.max.y, z: b.max.z + az * d } });
  };
  let best = -1;
  let bestD = Infinity;
  // 1. one straight axis off the WHOLE line (neighbours included) that keeps his centre inside
  for (let i = 0; i < STRAIGHT; i++) {
    if (failed & (1 << i)) continue;
    const [ax, az] = AXES[i];
    const d = clearLine(b, boxes, ax, az);
    if (!(d > 0) || d >= bestD || !inside(d, ax, az)) continue;
    best = i;
    bestD = d;
  }
  // 2. else (a corner where two strips meet): one axis off ONE overlapped box, into no box he isn't already on; the
  //    next step re-picks for what remains (e.g. off the west strip along +x, then off the north strip along -z)
  if (best < 0)
    for (const box of boxes) {
      if (!overlap(b, box)) continue;
      for (let i = 0; i < STRAIGHT; i++) {
        if (failed & (1 << i)) continue;
        const [ax, az] = AXES[i];
        const d = clearAlong(b, [box], ax, az);
        if (!(d > 0) || d >= bestD || !inside(d, ax, az)) continue;
        // the whole leg (the body swept from here to the end point), not just its end, must touch no strip he isn't on
        let entersNew = false;
        for (const o of boxes) if (!overlap(b, o) && sweepHits(b, ax * d, az * d, o)) entersNew = true;
        if (entersNew) continue;
        best = i;
        bestD = d;
      }
    }
  // 3. else a diagonal off the whole line (the sum of two perpendicular strips' inward normals), its swept leg touching
  //    no strip he isn't on
  if (best < 0)
    for (let i = STRAIGHT; i < AXES.length; i++) {
      if (failed & (1 << i)) continue;
      const [ax, az] = AXES[i];
      const d = clearLine(b, boxes, ax, az);
      if (!(d > 0) || d >= bestD || !inside(d, ax, az)) continue;
      let entersNew = false;
      for (const o of boxes) if (!overlap(b, o) && sweepHits(b, ax * d, az * d, o)) entersNew = true;
      if (entersNew) continue;
      best = i;
      bestD = d;
    }
  if (out) out.d = best < 0 ? 0 : bestD;
  return best;
}

/** How far (m) body `b` must travel along (ax, az) to be clear of EVERY box of the line, neighbours it would run into
 *  included (iterated: clearing one box may land it in the next along the same axis), plus 5 cm. 0 if it overlaps none.
 *  Infinity if it never clears within 8 boxes. */
export function clearLine(b: Box3, boxes: readonly Box3[], ax: number, az: number): number {
  let d = clearAlong(b, boxes, ax, az);
  if (d === 0) return 0;
  for (let k = 0; k < 8; k++) {
    const moved = { min: { x: b.min.x + ax * d, y: b.min.y, z: b.min.z + az * d }, max: { x: b.max.x + ax * d, y: b.max.y, z: b.max.z + az * d } };
    const more = clearAlong(moved, boxes, ax, az);
    if (more === 0) return d;
    d += more;
  }
  return Infinity;
}

/** The axes a nudge may take, in `nudgeAxis` index order: +x, -x, +z, -z. */
export const GATE_NUDGE_AXES = AXES;

/** Does body `b`, translated by (dx, dz) over t ∈ [0, 1], ever overlap `box` (open intervals; y must overlap)? A
 *  swept-AABB test: the box grown by the body's half extents against the body's centre moving along the segment. */
export function sweepHits(b: Box3, dx: number, dz: number, box: Box3): boolean {
  if (!(b.min.y < box.max.y && b.max.y > box.min.y)) return false;
  const hx = (b.max.x - b.min.x) / 2;
  const hz = (b.max.z - b.min.z) / 2;
  const cx = (b.min.x + b.max.x) / 2;
  const cz = (b.min.z + b.max.z) / 2;
  let t0 = 0;
  let t1 = 1;
  const slab = (c: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-12) return c > lo && c < hi;
    let a = (lo - c) / d;
    let z = (hi - c) / d;
    if (a > z) [a, z] = [z, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, z);
    return t0 < t1;
  };
  return slab(cx, dx, box.min.x - hx, box.max.x + hx) && slab(cz, dz, box.min.z - hz, box.max.z + hz);
}
