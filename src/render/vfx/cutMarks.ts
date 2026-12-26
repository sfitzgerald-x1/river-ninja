import type { GameEvents, GroundSampler } from '../../core/contract';
import { PALETTE as P } from '../../core/palette';
const CHIP = 'rgba(255,249,227,0.88)', NUMERAL = P.ink;
/** How long a mark takes to brush in, and to lift off once its cut has landed. */
export const CUT_IN = 0.1, CUT_OUT = 0.15;
/** An announced mark whose events never come is dropped this long past its `duration` (fail-safe only). */
const CUT_FAILSAFE = 0.25;
/** Offset from his feet and maximum strokes in the order chip. */
const BAR_FROM = 0.95, BARS = 5;
const MAX = 8;

type CutTell = GameEvents['groundTell'];

class Mark {
  live = false;
  owner = -1; portal = 0; index = 0;
  readonly at = { x: 0, y: 0, z: 0 };
  duration = 0.6; born = 0;
  /** Hold the caster's cue through the frame carrying groundTellEnd. */
  tellId = -1; announced = false; litAt = NaN; endSeen = false; endDone = false;
}

export class CutMarks {
  private readonly marks = Array.from({ length: MAX }, () => new Mark());
  /** Live marks (tests, budgets). */
  get count() { let n = 0; for (const k of this.marks) if (k.live) n++; return n; }
  /** Live marks drawn lit (tests). */
  get litCount() { let n = 0; for (const k of this.marks) if (k.live && k.litAt === k.litAt) n++; return n; }

  /** A new 'cutWedge' tell. `now` = the sim time to age it from when the event carries no `startTime`. */
  start(e: CutTell, now: number, sample?: GroundSampler) {
    let k = this.marks.find(x => !x.live);
    if (!k) { k = this.marks[0]; for (const x of this.marks) if (x.born < k.born) k = x; }
    k.live = true; k.owner = e.ownerId; k.portal = e.portalId ?? 0; k.index = e.index ?? 0;
    k.duration = Math.max(0.05, e.duration); k.born = e.startTime ?? now;
    // The Ronin's order chip stays, but no painted sector underneath it.
    if (k.index > 0) {
      k.at.x = e.a.x + Math.sin(e.yaw ?? 0) * BAR_FROM;
      k.at.z = e.a.z + Math.cos(e.yaw ?? 0) * BAR_FROM;
      k.at.y = (sample?.(k.at.x, k.at.z, e.a.y + 2)?.y ?? e.a.y) + 0.05;
    }
    k.tellId = e.tellId ?? -1; k.announced = !!e.litEvent && k.tellId >= 0; k.litAt = NaN; k.endSeen = k.endDone = false;
  }

  /** Clear an actor's marks: one feint portal's (`portal` given), or all of them. `spareLit`: a lit announced mark
   *  stays (it may have hurt on a step of this frame; its own `groundTellEnd` retires it). */
  clear(owner?: number, portal?: number, spareLit = false) {
    for (const k of this.marks) {
      if (!k.live || (spareLit && k.litAt === k.litAt)) continue;
      if (owner === undefined || (k.owner === owner && (portal === undefined || k.portal === portal))) k.live = false;
    }
  }
  /** Its `groundTellLit`: the cut lands now — drawn lit from this frame. */
  light(owner: number, tellId: number, time: number) {
    for (const k of this.marks) if (k.live && k.announced && k.owner === owner && k.tellId === tellId && k.litAt !== k.litAt) k.litAt = time;
  }
  /** Its `groundTellEnd`: drawn on the frame carrying it, gone after. */
  ended(owner: number, tellId: number) {
    for (const k of this.marks) if (k.live && k.announced && k.owner === owner && k.tellId === tellId && k.litAt === k.litAt) k.endSeen = true;
  }
  /** Whether `owner` still has a live mark (one that can still cut). */
  pending(owner: number) { for (const k of this.marks) if (k.live && k.owner === owner) return true; return false; }
  /** Its `groundTellCancel` (a feint's decoy at the cut, an aborted portal, his death): gone at once, never lit. */
  cancel(owner: number, tellId: number) {
    for (const k of this.marks) if (k.live && k.owner === owner && k.tellId === tellId) k.live = false;
  }

  /** Draw every live mark at sim time `time`; marks whose cut has landed lift off, then free their slot. */
  update(time: number, dead?: (owner: number) => boolean) {
    for (const k of this.marks) {
      if (!k.live) continue;
      if (k.endDone) { k.live = false; continue; } // (its end's own frame was drawn)
      const lit = k.announced && k.litAt === k.litAt;
      if (dead?.(k.owner) && !lit) { k.live = false; continue; }
      const age = time - k.born;
      // An announced mark ends on its events (a bounded fail-safe if they never come); any other on its clock.
      if (k.announced ? age > k.duration + CUT_FAILSAFE : age > k.duration + CUT_OUT) { k.live = false; continue; }
      if (lit && k.endSeen) k.endDone = true;
    }
  }

  /** Each string mark's place (一 二 三 …) as a small brush numeral on a paper chip at its floor point, on screen.
   *  `time` is the sim time the world marks were last drawn at. `seen`: whether the camera sees the floor point (a chip
   *  is drawn on the screen overlay, over everything: one whose floor is hidden behind a wall or a platform would
   *  float on that wall, so it is not drawn). Returns how many bars it drew (tests). */
  drawScreen(c: CanvasRenderingContext2D, time: number, project: (p: { x: number; y: number; z: number }) => { x: number; y: number; visible: boolean },
    seen?: (p: { x: number; y: number; z: number }) => boolean) {
    let drawn = 0;
    for (const k of this.marks) {
      if (!k.live || k.index <= 0) continue;
      const age = time - k.born;
      if (age < 0 || age > k.duration + CUT_OUT) continue;
      const fade = Math.min(1, age / CUT_IN) * (age > k.duration ? 1 - (age - k.duration) / CUT_OUT : 1);
      const p = project(k.at);
      if (!p.visible || (seen && !seen(k.at))) continue;
      const bars = Math.min(BARS, k.index), gap = 8, top = p.y - ((bars - 1) * gap) / 2;
      c.save(); c.globalAlpha = fade; c.lineCap = 'round';
      // The paper chip, then the bars: the lowest longest, as the numerals are written.
      c.fillStyle = CHIP; c.beginPath(); c.ellipse(p.x, p.y, 25, 9 + bars * 4.5, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = NUMERAL; c.lineWidth = 4.6;
      for (let b = 0; b < bars; b++) {
        const half = b === bars - 1 ? 14 : 10 + (b % 2);
        c.beginPath(); c.moveTo(p.x - half, top + b * gap + 0.8); c.lineTo(p.x + half, top + b * gap - 0.8); c.stroke();
        drawn++;
      }
      c.restore();
    }
    return drawn;
  }
}
