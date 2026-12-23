// A barred gate lifted (#449 `barredGate`): its court is cleared and the way on is open. A quiet line in the HUD's left
// column, under the power dials (where a pip's line shows; under that line when both are up) — never over a boss card
// or a fire warning. A gate opened by a resume or restore (`restored: true`) says nothing. No sound (the game has none).
// In the same place, the same way: a battle for a heart starts over while he lives (`battleReset`). The newest of the two is shown.
import type { EventBus } from '../core/events';
import type { GameEvents } from '../core/contract';
import { PALETTE as P } from '../core/palette';
import { streak } from '../render/vfx/brush';

type Ctx = CanvasRenderingContext2D;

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
