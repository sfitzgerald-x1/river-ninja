// The line at a crossing that needs a power (`hint`; the user: "we should find a way to hint at using phaze though so players
// dont get stuck"). It reads the event alone and decides nothing: stage 1 and 2 show it, 0 hides it. With no sound in the
// game, a first fall also says that the water is harmless.
import type { EventBus } from '../core/events';
import type { GameEvents } from '../core/contract';
import { clamp } from '../core/math';
import { PALETTE as P } from '../core/palette';
import { streak } from '../render/vfx/brush';
import { keycap, keyWidth } from './controls';
import { powers } from './run';

type Ctx = CanvasRenderingContext2D;
/** What the line says, in order; `key` is drawn as a keycap, just where he needs it (first, it would read as the jump's). */
export type Part = { text: string } | { key: string };
export const FIRST_FALL = 'The water carries you back';
/** Seconds the first fall's words show; the line's fades. */
export const FALL_TIME = 3.2, FADE = 0.18;
export function hintParts(lacksPower: boolean, touch: boolean): Part[] {
  if (lacksPower) return [{ text: 'Phase is needed here: the Hollow Ronin’s power' }];
  return touch ? [{ text: 'Jump, then Phase through the spray' }] : [{ text: 'Jump, then' }, { key: powers.phase[0] }, { text: 'Phase through the spray' }]; // (on touch the button itself pulses)
}

export class CrossingHint {
  private at = -1; private on = false; private lacks = false; private alpha = 0; private fall = Infinity;
  attach(bus: EventBus<GameEvents>) {
    return [
      bus.on('hint', e => {
        if (e.firstFall) this.fall = 0;
        if (e.stage) { this.at = e.id; this.on = true; this.lacks = !!e.lacksPower; } else if (e.id === this.at) this.on = false;
      }),
      bus.on('playerRespawn', () => { this.on = false; }), bus.on('runStart', () => this.clear()), bus.on('runEnd', () => this.clear()),
    ];
  }
  clear() { this.on = false; this.alpha = 0; this.fall = Infinity; }
  update(dt: number) { const d = Math.max(0, dt); this.alpha = clamp(this.alpha + (this.on ? d : -d) / FADE, 0, 1); this.fall += d; }
  /** While it or the first fall's words show, they have the captions' place: no other lesson (sprinting over water) beside them. */
  get showing() { return this.alpha > 0 || this.fall < FALL_TIME; }
  draw(c: Ctx, w: number, h: number, touch: boolean) {
    const scale = Math.min(clamp(h / 720, 0.82, 1.28), w / 470), y = h - (touch ? 150 : 74) * scale;
    if (this.alpha > 0) row(c, hintParts(this.lacks, touch), w / 2, y, scale, this.alpha);
    const f = this.fall < FALL_TIME ? Math.min(1, this.fall / FADE, (FALL_TIME - this.fall) / 0.5) : 0;
    if (f > 0) row(c, [{ text: FIRST_FALL }], w / 2, y - 46 * scale, scale * 0.82, f);
  }
}
/** The captions' own look: words in ink on a brushed paper streak, a red stroke beneath. */
function row(c: Ctx, parts: Part[], x: number, y: number, scale: number, alpha: number) {
  c.save(); c.translate(x, y + (1 - alpha) * 6); c.scale(scale, scale); c.globalAlpha = alpha; c.textAlign = 'left';
  c.font = 'italic bold 24px "Iowan Old Style", Georgia, serif';
  const gap = 9, wide = parts.map(p => ('key' in p ? keyWidth(p.key) : c.measureText(p.text)?.width ?? 12 * p.text.length)), all = wide.reduce((a, b) => a + b, gap * (parts.length - 1));
  c.translate(-all / 2, 0);
  c.save(); c.translate(-0.17 * all - 34, 6); c.globalAlpha = alpha * 0.9; streak(c, 1.34 * all + 68, 40, P.paper, 902); c.restore(); // (a brush's ends run dry: the words lie on its full middle)
  let at = 0;
  parts.forEach((p, i) => {
    c.save(); c.translate(at, 0);
    if ('key' in p) keycap(c, p.key);
    else { c.font = 'italic bold 24px "Iowan Old Style", Georgia, serif'; c.lineJoin = 'round'; c.strokeStyle = P.paper; c.lineWidth = 4; c.strokeText(p.text, 0, 7); c.fillStyle = P.ink; c.fillText(p.text, 0, 7); }
    c.restore(); at += wide[i] + gap;
  });
  c.translate(-4, 20); streak(c, (all + 8) * alpha, 3.6, P.scarfRed, 127); c.restore();
}
