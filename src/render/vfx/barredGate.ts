// A barred gate lifting (#449 `barredGate`): World Art draws the bar rising over `liftIn` and its lock seal turning; this is
// the ink dust it shakes loose, along the REAL bar (the level's `barredGates[].bar` boxes: the event carries only their
// centre). At the lift: a burst off the bar's foot along its whole length and flecks off its top; through `liftIn`: a
// thinning trickle from the foot; at `liftIn`, as it clears: a low settling puff. A gate opened by a resume or restore
// (`restored: true`) is drawn already open by World Art: no dust. Fixed slots, puffs through one callback: no allocation.
import type { GameEvents, Level } from '../../core/contract';
import type { Box3, Rng } from '../../core/math';

/** What a puff is: the burst off the foot, a fleck off the top, the trickle through the lift, the settle as it clears. */
export const enum GatePuff { Burst, Top, Trickle, Settle }
export type GatePuffSink = (x: number, y: number, z: number, kind: GatePuff, strength: number) => void;

/** Spacing (m) of the burst along the foot, of the top flecks and the settle; seconds between trickles. */
const BURST_STEP = 0.45, SPARSE_STEP = 0.9, TRICKLE_EVERY = 0.08;
const SLOTS = 4;

type Slot = { active: boolean; id: number; start: number; liftIn: number; bars: readonly Box3[] | null; x: number; y: number; z: number; burst: boolean; next: number };

export class GateDust {
  private bars = new Map<number, readonly Box3[]>();
  private slots: Slot[] = Array.from({ length: SLOTS }, () => ({ active: false, id: -1, start: 0, liftIn: 1.2, bars: null, x: 0, y: 0, z: 0, burst: false, next: 0 }));

  /** The level's barred gates (their bar boxes, by id). */
  setGates(gates: Level['barredGates']) {
    this.bars.clear();
    for (const g of gates ?? []) this.bars.set(g.id, g.bar);
  }
  clear() { for (const s of this.slots) s.active = false; }
  get active() { for (const s of this.slots) if (s.active) return true; return false; } // (asked every frame)

  /** A live lift starts its dust (once per gate: a second event for it restarts nothing); a restored one draws none. */
  begin(e: GameEvents['barredGate'], time: number) {
    if (e.restored) return;
    if (this.slots.some(s => s.active && s.id === e.gateId)) return;
    let slot = this.slots[0];
    for (const s of this.slots) if (!s.active) { slot = s; break; } else if (s.start < slot.start) slot = s;
    slot.active = true; slot.id = e.gateId; slot.start = time; slot.liftIn = e.liftIn > 0 ? e.liftIn : 1.2;
    slot.bars = this.bars.get(e.gateId) ?? null; slot.x = e.pos.x; slot.y = e.pos.y; slot.z = e.pos.z;
    slot.burst = false; slot.next = time;
  }

  step(time: number, rand: Rng, puff: GatePuffSink) {
    for (const s of this.slots) {
      if (!s.active) continue;
      const k = (time - s.start) / s.liftIn;
      if (k < -0.05) continue; // (stamped a tick ahead of the frame: it starts on the next)
      if (!s.burst) {
        s.burst = true;
        this.along(s, BURST_STEP, false, puff, GatePuff.Burst);
        this.along(s, SPARSE_STEP, true, puff, GatePuff.Top);
      }
      if (k >= 1) {
        // Clear: it settles, and is done.
        this.along(s, SPARSE_STEP, false, puff, GatePuff.Settle);
        s.active = false;
        continue;
      }
      while (s.next <= time) {
        s.next += TRICKLE_EVERY;
        this.pick(s, rand, puff, 1 - k);
      }
    }
  }

  /** Points along each bar's foot (or top), its long axis, every `step` m (at least two, its ends inset). */
  private along(s: Slot, step: number, top: boolean, puff: GatePuffSink, kind: GatePuff) {
    if (!s.bars?.length) {
      // No bar known (a fake event): a 3 m foot along x under its centre.
      for (let u = -1.5; u <= 1.5 + 1e-9; u += step) puff(s.x + u, top ? s.y + 1.5 : s.y - 1.5 + 0.12, s.z, kind, 1);
      return;
    }
    for (const b of s.bars) {
      const alongX = b.max.x - b.min.x >= b.max.z - b.min.z, len = alongX ? b.max.x - b.min.x : b.max.z - b.min.z;
      const n = Math.max(2, Math.round(len / step) + 1), y = top ? b.max.y : b.min.y + 0.12;
      const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
      for (let i = 0; i < n; i++) {
        const u = (alongX ? b.min.x : b.min.z) + 0.1 * len + (0.8 * len * i) / (n - 1);
        puff(alongX ? u : cx, y, alongX ? cz : u, kind, 1);
      }
    }
  }
  /** One random point on a bar's foot. */
  private pick(s: Slot, rand: Rng, puff: GatePuffSink, strength: number) {
    if (!s.bars?.length) { puff(s.x + rand.range(-1.5, 1.5), s.y - 1.5 + 0.12, s.z, GatePuff.Trickle, strength); return; }
    const b = s.bars[Math.floor(rand.next() * s.bars.length) % s.bars.length];
    const alongX = b.max.x - b.min.x >= b.max.z - b.min.z;
    puff(alongX ? rand.range(b.min.x, b.max.x) : (b.min.x + b.max.x) / 2, b.min.y + 0.12, alongX ? (b.min.z + b.max.z) / 2 : rand.range(b.min.z, b.max.z), GatePuff.Trickle, strength);
  }
}
