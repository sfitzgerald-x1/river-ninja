// The mark on a locked enemy. Within reach: three turning brush strokes and a solid diamond at his chest. Out of reach (HudView.lockOutOfReach: a
// locked shuriken would drop short, or, while Fire is charged, he is beyond its bolt): the same mark come undone, seen at once and without a word:
// thinner, paler, its strokes short with wide gaps between them, further out, and the diamond hollow. It never moves him or says no: it is a fact.
import { PALETTE as P } from '../core/palette';
import { crescent } from '../render/vfx/brush';

type Ctx = CanvasRenderingContext2D;
/** s the mark takes from one state to the other. */
export const TURN = 0.12;

export class LockMark {
  /** 0 within reach .. 1 out of it, as drawn now. Not a number until it is first drawn on a lock: that starts in its state at once. */
  private far = NaN;
  /** s left of the flick: he let go of a Fire charge at somebody it cannot reach (abilityDenied): nothing was thrown, and the mark says why. */
  private flick = 0;
  /** A new lock, or none. */
  reset() { this.far = NaN; this.flick = 0; }
  denied() { if (this.far > 0) this.flick = 0.22; }
  update(dt: number, outOfReach: boolean) {
    const to = outOfReach ? 1 : 0, step = Math.max(0, dt) / TURN; this.flick = Math.max(0, this.flick - Math.max(0, dt));
    this.far = Number.isNaN(this.far) ? to : to > this.far ? Math.min(to, this.far + step) : Math.max(to, this.far - step);
  }
  /** `turn`: how far the strokes have turned; `r`: their radius within reach. */
  draw(c: Ctx, x: number, y: number, turn: number, r: number) {
    const k = this.far || 0, mix = (a: number, b: number) => a + (b - a) * k, shake = this.flick > 0 ? 5 * Math.sin(this.flick * 75) * (this.flick / 0.22) : 0;
    c.save(); c.translate(x + shake, y); c.rotate(turn); c.globalAlpha = mix(1, 0.72);
    const out = r + mix(0, 6), sweep = mix(1.58, 0.62), ink = mix(1.67, 0.72), from = (1.58 - sweep) / 2; // (each stroke shrinks to its own middle)
    for (let i = 0; i < 3; i++) {
      c.rotate(2 * Math.PI / 3);
      crescent(c, out + 1, from - (ink - sweep - 0.09) / 2, ink, mix(6, 3.4), P.ink, 46 + i);
      crescent(c, out, from, sweep, mix(3.3, 1.5), P.eyeWhite, 46 + i);
    }
    // The diamond: solid while a throw reaches him, a thin outline when it does not.
    c.fillStyle = P.ink; frame(c, mix(4, 5.2), 1.5); c.fillStyle = P.eyeWhite; frame(c, mix(2.5, 3.7), 1.3);
    if (k < 1) { c.globalAlpha *= 1 - k; c.fillRect(-2.5, -2.5, 5, 5); }
    c.restore();
  }
}
/** The outline of a square, `half` px from its middle to each side, `w` thick, inside it. */
function frame(c: Ctx, half: number, w: number) { c.fillRect(-half, -half, 2 * half, w); c.fillRect(-half, half - w, 2 * half, w); c.fillRect(-half, w - half, w, 2 * (half - w)); c.fillRect(half - w, w - half, w, 2 * (half - w)); }
