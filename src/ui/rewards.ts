// The kill rewards on the HUD: the streak counter (count, tier seals, a flourish on a new tier, a quiet fade when it
// ends), the score weight of a streak kill (×1.5 / ×2 / ×3), and the whole-pip heal brushed into the health bar.
import { pipLayout } from './hearts';
import type { GameEvents, HudView } from '../core/contract';
import { clamp } from '../core/math';
import { PALETTE as P } from '../core/palette';
import { crescent, streak } from '../render/vfx/brush';

type Ctx = CanvasRenderingContext2D;
const type = '"Iowan Old Style", Georgia, serif';
/** Heal tints by source: a finisher in his scarf's red, a boss's reward in gold, a stealth kill in deep indigo, a shrine in moss green, a well in water blue-green. */
const healTint: Record<GameEvents['heal']['source'], string> = { finisher: P.scarfRed, boss: P.gold, assassination: '#2b3f7a', shrine: '#3f6b4f', well: '#2a7f8a' };
/** Labels, made once (no string per frame). */
const counts = Array.from({ length: 100 }, (_, i) => String(i));
const weights: Record<string, string> = { '1.5': '×1.5', '2': '×2', '3': '×3' };

/** A full heal's hearts: seconds between one and the next, and each one's glow. */
const HEART = 0.14, GLOW = 0.5;

export class Rewards {
  /** The streak as last shown (kept through its fade when it ends). */
  private count = 0;
  private tier = 0;
  /** 1 at a new tier, decaying: the flourish. */
  private rise = 0;
  /** 1 when the streak ends, decaying: the fade (the last count stays on screen meanwhile). */
  private ending = 0;
  private live = false;
  /** The last streak kill's weight label and its age. */
  private weight = '';
  private weightAge = 9;
  /** The heal: first and last pip filled (0-based slots of five), its tint and its age. */
  private healFrom = 0;
  private healTo = 0;
  private healTint: string = P.scarfRed;
  private healAge = 9;
  /** The full heal at the Shogun's doors (`gateHeal`): the first slot it refills, and its age. */
  private fillFrom = 0;
  private fillAge = 9;

  clear() {
    this.count = this.tier = this.rise = this.ending = 0; this.live = false;
    this.weight = ''; this.weightAge = this.healAge = this.fillAge = 9;
  }
  streak(e: GameEvents['streak']) {
    if (e.count <= 0) return;
    if (e.tier > this.tier) this.rise = 1;
    this.count = e.count; this.tier = e.tier; this.live = true; this.ending = 0;
  }
  end() {
    this.weightAge = 9; // the weight belonged to the streak that just ended
    if (!this.live) return;
    this.live = false; this.ending = 1;
  }
  kill(e: GameEvents['playerKill']) {
    const label = weights[String(e.weight)];
    if (label) { this.weight = label; this.weightAge = 0; } else this.weightAge = 9; // an unweighted kill clears it
  }
  /** `hp` / `maxHp` AFTER the heal (the view that follows it). */
  heal(e: GameEvents['heal'], view: HudView | null) {
    const slots = view ? pipLayout(view.maxHp).slots : 5, per = view && view.maxHp > 0 ? slots / view.maxHp : 1;
    const to = view ? Math.round(clamp(view.hp + e.amount, 0, view.maxHp) * per) : slots;
    this.healTo = clamp(to - 1, 0, slots - 1);
    this.healFrom = clamp(to - Math.max(1, Math.round(e.amount * per)), 0, this.healTo);
    this.healTint = healTint[e.source]; this.healAge = 0;
  }
  /** The full heal at the Shogun's doors: his whole row is full; its last `amount` pips refill one after another. */
  gateHeal(e: GameEvents['gateHeal'], view: HudView | null) {
    const slots = view ? pipLayout(view.maxHp).slots : 5, per = view && view.maxHp > 0 ? slots / view.maxHp : 1;
    this.fillFrom = clamp(slots - Math.max(1, Math.round(e.amount * per)), 0, slots - 1); this.fillAge = 0;
  }
  /** The filled slots to DRAW: a full heal's hearts come in one by one (HEART s each) — never more than he has. */
  shown(filled: number) { return Math.min(filled, this.fillFrom + this.fillAge / HEART); }
  update(dt: number, view: HudView) {
    this.rise = Math.max(0, this.rise - dt / 0.7);
    this.ending = Math.max(0, this.ending - dt / 0.9);
    this.weightAge += dt; this.healAge += dt; this.fillAge += dt;
    // The view is the truth (a run reset, a resumed run).
    const s = view.streak;
    if (s && s.count > 0) { this.count = s.count; this.tier = Math.max(this.tier, s.tier); this.live = true; this.ending = 0; }
    else if (s && this.live) this.end();
    if (!this.live && !this.ending) this.tier = 0;
  }
  /** Under the running total at the top right: the count, the tier seals, and the weight of the last streak kill. */
  draw(c: Ctx, w: number, scale: number) {
    const alpha = this.live ? 1 : this.ending;
    if (alpha <= 0 || this.count <= 0) return;
    c.save(); c.translate(w - 15, 17 + 66 * scale); c.scale(scale, scale); c.globalAlpha = alpha;
    const pop = 1 + 0.35 * Math.sin(Math.PI * Math.min(1, (1 - this.rise) * 1.4)) * (this.rise > 0 ? 1 : 0);
    c.globalAlpha = 0.8 * alpha;
    c.save(); c.translate(-158, -2); streak(c, 160, 28, P.paper, 311); c.restore();
    c.globalAlpha = alpha;
    // The tier seals: up to three red brush stamps, the newest flourishing in.
    for (let i = 0; i < 3; i++) {
      const on = i < this.tier;
      c.save(); c.translate(-112 + i * 15, 10); c.rotate(-0.5);
      if (on && i === this.tier - 1 && this.rise > 0) c.scale(pop, pop);
      c.fillStyle = on ? P.scarfRed : P.ink; c.globalAlpha = alpha * (on ? 1 : 0.18);
      c.fillRect(-2.5, -7, 5, 14);
      c.restore();
    }
    // The count, and its label.
    c.textAlign = 'right'; c.fillStyle = P.ink;
    c.save(); c.translate(-46, 17); if (this.rise > 0) c.scale(pop, pop);
    c.font = `bold 22px ${type}`; c.fillText(counts[Math.min(99, this.count)], 0, 0); c.restore();
    c.font = `italic bold 13px ${type}`; c.globalAlpha = alpha * 0.75; c.fillText('streak', -3, 15, 40);
    // A flourish on a new tier: a red brush ring opening round the seals.
    if (this.rise > 0) {
      c.save(); c.translate(-97, 10); c.globalAlpha = alpha * this.rise; c.scale(0.01, 0.01);
      crescent(c, 1500 + (1 - this.rise) * 1300, -0.4, 5.6, 220 * this.rise, P.scarfRed, 17); c.restore();
    }
    // The ending: a dry stroke struck through the count as it fades.
    if (!this.live && this.ending > 0) {
      c.save(); c.globalAlpha = this.ending; c.translate(-80, 11); c.rotate(-0.12);
      streak(c, 64 * Math.min(1, (1 - this.ending) * 3), 2.6, P.ink, 91); c.restore();
    }
    // The last streak kill's score weight, rising and fading beside the count.
    if (this.weightAge < 1.2 && this.weight) {
      const k = this.weightAge / 1.2;
      c.globalAlpha = alpha * (1 - k * k); c.fillStyle = P.scarfRed; c.font = `bold 14px ${type}`;
      c.fillText(this.weight, -132, 8 - 8 * k, 40);
    }
    c.restore();
  }
  /** Inside the health bar's transform (vitality's): the healed pips brushed in, source-tinted, over 0.8 s — only those
   *  still filled now (`filled` slots of five): a hit right after the heal empties them and the brush stops there. */
  drawHeal(c: Ctx, filled: number, w = 24) {
    // A full heal: each heart glows in the lamps' gold as it comes in, and settles.
    for (let i = this.fillFrom; i < Math.ceil(filled); i++) {
      const age = this.fillAge - i * HEART + this.fillFrom * HEART;
      if (age < 0 || age >= GLOW) continue;
      c.save(); c.globalAlpha = 0.85 * (1 - age / GLOW); c.fillStyle = P.gold; c.fillRect(i * w - 1, -8, w + 1, 16 - 0.45 * i); c.restore();
    }
    if (this.healAge >= 0.8) return;
    const k = this.healAge / 0.8, fill = Math.min(1, k * 3), glow = 1 - k;
    c.save();
    for (let i = this.healFrom; i <= Math.min(this.healTo, Math.ceil(filled) - 1); i++) {
      const delay = (i - this.healFrom) * 0.12, f = clamp((fill - delay) * 1.4, 0, 1);
      if (f <= 0) continue;
      c.globalAlpha = glow; c.fillStyle = this.healTint;
      c.fillRect(i * w - 1, -8, w + 1, 16 - 0.45 * i);
      c.globalAlpha = 1; c.fillStyle = P.scarfRed;
      c.fillRect(i * w + 1, -5, (w - 3) * f, 9 - 0.45 * i);
      c.globalAlpha = glow; c.fillStyle = P.eyeWhite;
      c.fillRect(i * w + 1 + (w - 3) * f - 2, -5, 2, 9 - 0.45 * i);
    }
    c.restore();
  }
}
