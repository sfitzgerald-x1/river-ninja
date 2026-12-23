// A reminder at the collapsed bridge: he can Phase as he runs (the user: "If the player falls 3 times, add a reminder cue that
// they can phase shift when running"). It reads the `hint` event alone and decides nothing: the game counts his falls and
// sends a stage for as long as it is to show, 0 to take it away. Without the power there is nothing to remind him of.
import type { EventBus } from '../core/events';
import type { GameEvents } from '../core/contract';
import { clamp } from '../core/math';
import { PALETTE as P } from '../core/palette';
import { streak } from '../render/vfx/brush';
import { keycap, keyWidth } from './controls';
import { powers } from './run';
import { gap, taken } from './keepers';

type Ctx = CanvasRenderingContext2D;
/** What the line says, in order; `key` is drawn as a keycap, just where he needs it. */
export type Part = { text: string } | { key: string };
/** In two rows, for a narrow screen; on a wide one they stand in one. The words are the captain's. */
export const hintRows = (touch: boolean): [Part[], Part[]] => [[{ text: 'Phase while you run:' }], touch ? [{ text: 'hold a direction and tap Phase' }] : [{ text: 'hold a direction and press' }, { key: powers.phase[0] }]];
const FADE = 0.18;

export class PhaseHint {
  private at = -1; private on = false; private alpha = 0;
  private room?: ReturnType<typeof taken>; private size = ''; private age = 0;
  attach(bus: EventBus<GameEvents>) {
    return [
      bus.on('hint', e => { if (e.stage && !e.lacksPower) { this.at = e.id; this.on = true; } else if (e.id === this.at) this.on = false; }),
      bus.on('playerRespawn', () => { this.on = false; }), bus.on('runStart', () => this.clear()), bus.on('runEnd', () => this.clear()),
    ];
  }
  clear() { this.on = false; this.alpha = 0; }
  update(dt: number) { const d = Math.max(0, dt); this.age += d; this.alpha = clamp(this.alpha + (this.on ? d : -d) / FADE, 0, 1); }
  /** While it shows, it has the captions' place: no other lesson beside it. */
  get showing() { return this.alpha > 0; }
  draw(c: Ctx, w: number, h: number, touch: boolean) {
    if (!this.showing) return;
    const scale = clamp(h / 720, 0.82, 1.28);
    if (!touch) return line(c, hintRows(false), w, h - 74 * scale, scale, this.alpha);
    if (!this.room || this.age > 1 || this.size !== `${w}x${h}`) {
      this.room = taken(); this.age = 0; this.size = `${w}x${h}`;
    }
    // Beside the powers in landscape; above their padded bounds in portrait.
    const base = h - 150 * scale;
    const y = w > h ? base : Math.max(170 * scale, Math.min(base, this.room.top - 5 - 40 * scale));
    const [left, right] = gap(w, y - 60 * scale, y + 40 * scale, this.room.all);
    c.save(); c.translate(left, 0);
    line(c, hintRows(true), right - left, y, scale, this.alpha);
    c.restore();
  }
}
/** The captions' own look: words in ink on a brushed paper streak, a red stroke beneath. */
function line(c: Ctx, rows: Part[][], w: number, y: number, scale: number, alpha: number) {
  c.save(); c.globalAlpha = alpha; c.textAlign = 'left'; const font = 'italic bold 24px "Iowan Old Style", Georgia, serif'; c.font = font;
  const gap = 9, wide = (p: Part) => ('key' in p ? keyWidth(p.key) : c.measureText(p.text)?.width ?? 12 * p.text.length), sum = (r: Part[]) => r.reduce((a, p) => a + wide(p), gap * (r.length - 1)), fits = (n: number) => Math.min(scale, (w - 24) / (n * 1.15));
  if (fits(sum(rows.flat())) >= 0.72 * scale) rows = [rows.flat()];
  const all = Math.max(...rows.map(sum)), fit = fits(all), up = 34 * (rows.length - 1); c.translate(w / 2, y + (1 - alpha) * 6); c.scale(fit, fit); // (the last row keeps the captions' place)
  c.save(); c.translate(-0.67 * all - 34, 6 - up / 2); c.globalAlpha = alpha * 0.9; streak(c, 1.34 * all + 68, 40 + 1.1 * up, P.paper, 902); c.restore(); // (a brush's ends run dry: the words lie on its full middle)
  rows.forEach((r, i) => {
    let at = -sum(r) / 2; for (const p of r) {
      c.save(); c.translate(at, 34 * i - up);
      if ('key' in p) keycap(c, p.key);
      else { c.font = font; c.lineJoin = 'round'; c.strokeStyle = P.paper; c.lineWidth = 4; c.strokeText(p.text, 0, 7); c.fillStyle = P.ink; c.fillText(p.text, 0, 7); }
      c.restore(); at += wide(p) + gap;
    }
  });
  const last = sum(rows[rows.length - 1]); c.translate(-last / 2 - 4, 20); streak(c, (last + 8) * alpha, 3.6, P.scarfRed, 127); c.restore();
}
