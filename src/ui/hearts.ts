// Kill-earned heart pips (the user: "you start with 4 heart pips. When you kill 10 enemies you get another, with a small
// message which will encourage you to keep fighting … up to 3 additional (7 in total)"). The game counts the run's unique
// kills (`HudView.run.uniqueKills`) and says so with `maxHealthUp` (gained: a new pip, filled; not gained: the current values after a (re)spawn,
// resume or restore — no message). Here: the pip row's layout for 4–7 pips, the new pip's ink bloom, the short line by
// the health bar, and a quiet "kills / next" brush stroke filling toward the next pip (hidden at the last).
import type { EventBus } from '../core/events';
import type { GameEvents } from '../core/contract';
import { clamp } from '../core/math';
import { PALETTE as P } from '../core/palette';
import { streak } from '../render/vfx/brush';

type Ctx = CanvasRenderingContext2D;

/** The line shown when a pip is earned. */
export const HEART_LINE = 'Your soul strengthens from the will of your fallen foes';
/** Seconds the line shows (fading in and out); seconds the new pip's bloom takes. */
export const LINE_TIME = 2.5, BLOOM_TIME = 0.9;
/** A full row is at most this wide (px, before the HUD's scale): 4 and 5 pips keep their 24 px; 6 and 7 narrow, so the
 *  row stays "a small health bar". */
export const PIP_ROW = 136;

/** The row for `maxHp` pips: how many slots, and each slot's pitch (px). */
export function pipLayout(maxHp: number) {
  const slots = clamp(Math.round(maxHp) || 1, 1, 7);
  return { slots, w: Math.min(24, PIP_ROW / slots) };
}

export class Hearts {
  /** The run's unique kills: the game's own count (`HudView.run.uniqueKills`, each frame), else its last `maxHealthUp`.
   *  The HUD never counts kills itself (the game knows which ids it has already counted). */
  private kills = 0;
  /** The next pip's kill count (null: all earned) and the last one's (the stroke fills between them): the game's own, from
   *  `maxHealthUp`. The HUD keeps no thresholds, so a change to them needs nothing here. */
  private nextAt: number | null = null;
  private prevAt = 0;
  /** Whether the game has said where the count stands (a `maxHealthUp`: it sends one after every spawn, resume and
   *  restore). Until then there is nothing to show. */
  private known = false;
  private bloomSlot = -1;
  private bloomAge = 9;
  private lineAge = 9;
  /** The "kills / next" label, rebuilt only when either number changes (no string per frame). */
  private label = '';
  private labelKey = -1;

  clear() {
    this.kills = 0; this.nextAt = null; this.prevAt = 0; this.known = false;
    this.bloomSlot = -1; this.bloomAge = this.lineAge = 9;
  }
  attach(bus: EventBus<GameEvents>) {
    return [
      bus.on('maxHealthUp', e => this.up(e)),
      bus.on('runStart', () => this.clear()),
    ];
  }
  up(e: GameEvents['maxHealthUp']) {
    this.kills = Math.max(0, e.kills);
    // `prevAt` (the last pip's count, 0 before the first) is read untyped until the contract has it. Without it: the kill
    // that earned the pip; the same step as before (a respawn); else from 0.
    const last = (e as { prevAt?: number }).prevAt;
    this.prevAt = last ?? (e.gained ? this.kills : this.known && e.nextAt === this.nextAt ? this.prevAt : 0);
    this.nextAt = e.nextAt; this.known = true;
    if (e.gained) { this.bloomSlot = pipLayout(e.maxHp).slots - 1; this.bloomAge = 0; this.lineAge = 0; }
    // A sync (spawn, respawn, restore) ends any gain still showing: a pip earned in the death beat says nothing after.
    else { this.bloomSlot = -1; this.bloomAge = this.lineAge = 9; }
  }
  /** `uniqueKills`: the game's unique count this frame (`HudView.run.uniqueKills`), when it gives one. */
  update(dt: number, uniqueKills?: number) {
    this.bloomAge += dt; this.lineAge += dt;
    if (uniqueKills !== undefined) this.kills = Math.max(0, uniqueKills);
  }

  /** The run's unique kills now, as the game counts them. */
  count() { return this.kills; }
  /** Toward the next pip, 0..1; null when all are earned or the game hasn't said yet. */
  progress() {
    if (!this.known || this.nextAt === null) return null;
    return clamp((this.count() - this.prevAt) / Math.max(1, this.nextAt - this.prevAt), 0, 1);
  }
  /** The line's strength now (0 when not showing): in over 0.3 s, out over its last 0.6 s. */
  lineAlpha() {
    const a = this.lineAge;
    if (a >= LINE_TIME) return 0;
    return Math.min(1, a / 0.3, (LINE_TIME - a) / 0.6);
  }
  blooming() { return this.bloomAge < BLOOM_TIME ? this.bloomSlot : -1; }

  /** In the health bar's transform: the new pip's ink bloom (a splash opening over it, a paper glint crossing it). */
  drawBloom(c: Ctx, w: number) {
    if (this.bloomAge >= BLOOM_TIME || this.bloomSlot < 0) return;
    const k = this.bloomAge / BLOOM_TIME, x = this.bloomSlot * w + w / 2;
    c.save();
    c.globalAlpha = 0.55 * (1 - k); c.fillStyle = P.ink;
    c.beginPath(); c.ellipse(x, 0, w * (0.45 + 0.9 * k), 9 + 9 * k, 0, 0, Math.PI * 2); c.fill();
    c.globalAlpha = 1 - k; c.fillStyle = P.scarfRed;
    c.fillRect(this.bloomSlot * w + 1, -5, (w - 3) * Math.min(1, k * 2.5), 9);
    c.globalAlpha = 0.9 * (1 - k); c.fillStyle = P.eyeWhite;
    c.fillRect(this.bloomSlot * w + 1 + (w - 4) * Math.min(1, k * 2.5), -5, 2, 9);
    c.restore();
  }
  /** In the health bar's transform, after its pips: "kills / next" with a short brush underline filling toward the next
   *  pip. Hidden once all are earned. */
  drawProgress(c: Ctx, slots: number, w: number) {
    const p = this.progress();
    if (p === null) return;
    const row = slots * w - 1, x = row + 7;
    c.save();
    // A short brush underline under the label, filling scarlet toward the next pip.
    c.globalAlpha = 0.3; c.fillStyle = P.ink; c.fillRect(x, 8, 36, 2);
    c.globalAlpha = 0.95; c.fillStyle = P.scarfRed; c.fillRect(x, 7.5, 36 * p, 3);
    c.globalAlpha = 0.78; c.fillStyle = P.ink; c.font = 'italic 11px Georgia, serif'; c.textBaseline = 'middle';
    const shown = Math.min(this.count(), this.nextAt!), key = shown * 1000 + this.nextAt!;
    if (key !== this.labelKey) { this.labelKey = key; this.label = `${shown} / ${this.nextAt}`; }
    c.fillText(this.label, x, 1);
    c.restore();
  }
  /** In the HUD's left column (its own scale), under the abilities: the line, quiet ink on a paper streak. */
  drawLine(c: Ctx, x: number, y: number) {
    const a = this.lineAlpha();
    if (a <= 0) return;
    c.save();
    c.globalAlpha = 0.8 * a; c.translate(x - 14, y + 2); streak(c, 300, 22, P.paper, 77); c.translate(14 - x, -y - 2);
    c.globalAlpha = a; c.fillStyle = P.ink; c.font = 'italic 14px Georgia, serif'; c.textBaseline = 'middle';
    c.fillText(HEART_LINE, x, y);
    c.restore();
  }
}
