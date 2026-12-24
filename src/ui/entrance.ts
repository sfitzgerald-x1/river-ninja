import type { HudView } from '../core/contract';
import { clamp } from '../core/math';

type Ctx = CanvasRenderingContext2D;
type Entrance = NonNullable<HudView['bossEntrance']>;
const paper = '#fff5de';
const unit = (v: number) => clamp(v, 0, 1);

/** Quiet skip cue during a boss entrance, shown only from the second viewing on (user: no stylized title). */
export function entrance(c: Ctx, width: number, height: number, view: Entrance, touch: boolean) {
  const t = view.progress;
  if (!view.skippable || !(t > 0 && t < 0.96)) return;
  const fade = unit(t / 0.12) * unit((0.96 - t) / 0.18);
  const x = width * 0.056;
  c.save();
  c.globalAlpha *= fade * 0.85;
  c.textAlign = 'right';
  c.textBaseline = 'alphabetic';
  c.font = `${clamp(width * 0.015, 12, 16)}px Georgia,serif`;
  c.lineWidth = 3;
  c.strokeStyle = '#15141ac9';
  c.fillStyle = paper;
  const hint = view.skipHint ?? (touch ? 'Tap to skip' : 'Space to skip');
  c.strokeText(hint, width - x, height * 0.94);
  c.fillText(hint, width - x, height * 0.94);
  c.restore();
}
