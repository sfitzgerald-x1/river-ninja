// A barred gate lifted (#449 `barredGate`): its court is cleared and the way on is open. A quiet line in the HUD's left
// column, under the power dials (where a pip's line shows; under that line when both are up) — never over a boss card
// or a fire warning. A gate opened by a resume or restore (`restored: true`) says nothing. No sound (the game has none).
// In the same place, the same way: a battle for a heart starts over while he lives (`battleReset`). The newest of the two is shown.
import type { EventBus } from '../core/events';
import type { GameEvents, HudView } from '../core/contract';
import { clamp } from '../core/math';
import { PALETTE as P } from '../core/palette';
import { streak } from '../render/vfx/brush';

type Ctx = CanvasRenderingContext2D;

export const AWAY_LINE = 'Return to the fight';
export const SEAL_LINE = 'Return to the seal';

/** The keeper slot supplies its font, scale and touch-safe position. The sim owns the entire clock. */
export function drawBattleAway(c: Ctx, away: NonNullable<HudView['battleAway']> | null, wide: number) {
  const text = away ? AWAY_LINE : SEAL_LINE;
  if (!text.trim()) return;
  c.save(); c.globalAlpha = 1; c.translate(-wide / 2, 0);
  c.save(); c.translate(-30, 4); c.globalAlpha = .9; streak(c, wide + 60, 44, P.paper, 611); c.restore();
  c.lineJoin = 'round'; c.lineWidth = 4; c.strokeStyle = P.paper; c.fillStyle = P.ink;
  c.strokeText(text, 0, 8); c.fillText(text, 0, 8);
  if (!away) { c.restore(); return; }
  const fraction = away.of > 0 ? clamp(away.left / away.of, 0, 1) : 0;
  c.translate(-4, 21);
  c.save(); c.globalAlpha = .35; streak(c, wide + 8, 3.4, P.ink, 213); c.restore();
  if (fraction > 0) streak(c, (wide + 8) * fraction, 7.5, P.scarfRed, 213);
  c.restore();
}

/** The line shown when a barred gate lifts. */
export const GATE_LINE = 'The way is open';
/** The line shown when a battle starts over: why they all stand there again, whole. */
export const BATTLE_LINE = 'The battle starts over';
/** Seconds the line shows (fading in and out). */
export const GATE_LINE_TIME = 2.2;

export class GateCue {
  private age = 9;
  private line = GATE_LINE;

  clear() { this.age = 9; }
  attach(bus: EventBus<GameEvents>) {
    return [
      bus.on('barredGate', e => { if (!e.restored) { this.age = 0; this.line = GATE_LINE; } }),
      bus.on('battleReset', () => { this.age = 0; this.line = BATTLE_LINE; }),
      bus.on('runStart', () => this.clear()),
      bus.on('playerRespawn', () => this.clear()),
    ];
  }
  update(dt: number) { if (this.age < 9) this.age += Math.max(0, dt); }
  /** 0..1: in over 0.25 s, held, out over the last 0.6 s. */
  alpha() {
    const a = this.age;
    if (!(a < GATE_LINE_TIME)) return 0;
    return Math.min(1, a / 0.25, (GATE_LINE_TIME - a) / 0.6);
  }
  /** In the HUD's left column (its own scale): quiet ink on a short paper streak. */
  draw(c: Ctx, x: number, y: number) {
    const a = this.alpha();
    if (a <= 0) return;
    c.save();
    c.globalAlpha = 0.8 * a; c.translate(x - 14, y + 2); streak(c, this.line === GATE_LINE ? 150 : 188, 22, P.paper, 91); c.translate(14 - x, -y - 2);
    c.globalAlpha = a; c.fillStyle = P.ink; c.font = 'italic 14px Georgia, serif'; c.textBaseline = 'middle';
    c.fillText(this.line, x, y);
    c.restore();
  }
}
