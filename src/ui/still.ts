// The HUD's brush strokes, kept. A stroke is a fixed function of its arguments and the opacity it is laid on with, but
// painting one takes hundreds of canvas calls (a `streak` 552 lineTo), and the HUD lays the same ones down every frame.
// The first time a stroke is asked for it is painted as ever; the second time (so it is not one that moves) its hairs
// are kept as Path2D; from then on only its fills are issued: the same outlines, colours, opacities and order.
// It keeps the strokes, not a picture of the HUD: the overlay is cleared each frame and the VFX paint under the HUD, and
// blending a picture of translucent ink over them rounds differently from laying the ink on them.
import { crescent as paintCrescent, streak as paintStreak } from '../render/vfx/brush';

type Ctx = CanvasRenderingContext2D;
interface Hair { path: Path2D; color: string; alpha: number }
interface Stroke { a: number; b: number; from: number; sweep: number; color: string; alpha: number; hairs: Hair[] | null }
interface Shelf { strokes: Stroke[]; next: number }
/** Strokes remembered per seed (the pause sheet's keys share one, in nine widths). */
const ROOM = 24;

/** Takes a stroke down: just what brush.ts asks of a context. */
class Pen {
  globalAlpha = 1; fillStyle = '';
  readonly hairs: Hair[] = [];
  private path = new Path2D();
  beginPath() { this.path = new Path2D(); }
  moveTo(x: number, y: number) { this.path.moveTo(x, y); }
  lineTo(x: number, y: number) { this.path.lineTo(x, y); }
  arc(x: number, y: number, r: number, from: number, to: number) { this.path.arc(x, y, r, from, to); }
  fill() { this.hairs.push({ path: this.path, color: this.fillStyle, alpha: this.globalAlpha }); }
}

/** The stroke if it was asked for before; else null, and it is remembered. One that moves asks for a new one each frame:
 *  those take each other's places, before that of any kept one. */
function find(shelves: Map<number, Shelf>, seed: number, a: number, b: number, from: number, sweep: number, color: string, alpha: number): Stroke | null {
  let shelf = shelves.get(seed);
  if (!shelf) shelves.set(seed, shelf = { strokes: [], next: 0 });
  const { strokes } = shelf;
  for (let i = 0; i < strokes.length; i++) {
    const s = strokes[i];
    if (s.a === a && s.b === b && s.from === from && s.sweep === sweep && s.alpha === alpha && s.color === color) return s;
  }
  if (strokes.length < ROOM) { strokes.push({ a, b, from, sweep, color, alpha, hairs: null }); return null; }
  let at = shelf.next;
  for (let i = 0; i < ROOM; i++) { const j = (shelf.next + i) % ROOM; if (!strokes[j].hairs) { at = j; break; } }
  shelf.next = (at + 1) % ROOM;
  const s = strokes[at];
  s.a = a; s.b = b; s.from = from; s.sweep = sweep; s.color = color; s.alpha = alpha; s.hairs = null;
  return null;
}

/** Leaves the context as brush.ts does: its opacity as it was, the last hair's colour. */
function lay(c: Ctx, hairs: readonly Hair[], alpha: number) {
  let color = '';
  for (let i = 0; i < hairs.length; i++) {
    const h = hairs[i];
    if (h.color !== color) c.fillStyle = color = h.color;
    c.globalAlpha = h.alpha; c.fill(h.path);
  }
  c.globalAlpha = alpha;
}

/** Without a working Path2D (tests, headless tools) every stroke is painted. */
const canKeep = () => typeof Path2D !== 'undefined' && typeof Path2D.prototype.lineTo === 'function';
const streaks = new Map<number, Shelf>(), crescents = new Map<number, Shelf>();

/** brush.ts's `streak`, kept while it does not change. */
export function streak(c: Ctx, length: number, width: number, color: string, seed = 0) {
  const alpha = c.globalAlpha, s = canKeep() ? find(streaks, seed, length, width, 0, 0, color, alpha) : null;
  if (!s) { paintStreak(c, length, width, color, seed); return; }
  if (!s.hairs) {
    const pen = new Pen(); pen.globalAlpha = alpha;
    paintStreak(pen as unknown as Ctx, length, width, color, seed); s.hairs = pen.hairs;
  }
  lay(c, s.hairs, alpha);
}

/** brush.ts's `crescent`, kept while it does not change. */
export function crescent(c: Ctx, r: number, start: number, sweep: number, width: number, color: string, seed: number) {
  const alpha = c.globalAlpha, s = canKeep() ? find(crescents, seed, r, width, start, sweep, color, alpha) : null;
  if (!s) { paintCrescent(c, r, start, sweep, width, color, seed); return; }
  if (!s.hairs) {
    const pen = new Pen(); pen.globalAlpha = alpha;
    paintCrescent(pen as unknown as Ctx, r, start, sweep, width, color, seed); s.hairs = pen.hairs;
  }
  lay(c, s.hairs, alpha);
}
