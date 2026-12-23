// The power card: when a boss falls and his power is the player's, a small ink card says what it is, its key,
// when to use it, and plays a tiny looping ink demo of the move. The game keeps running behind it (it never pauses
// and never takes input): it waits until the fight is over, and goes on the player's next attack, throw or power,
// or after a few seconds.
//
// It shows only for a power the HUD has SEEN locked and then unlocked in play, so practice starts (powers granted
// at load) and resumed runs (powers already won) never show one. `?powercard=berserk|fire|phase` on the game page
// shows that card at once for review; it then stays until the player acts.
import { ABILITY_ORDER, type AbilityId, type AbilityView, type GameEvents, type HudView } from '../core/contract';
import type { EventBus } from '../core/events';
import { clamp } from '../core/math';
import { PALETTE as P } from '../core/palette';
import { streak } from '../render/vfx/brush';
import { keycap, keyWidth } from './controls';
import { seal } from './crest';
import { powers } from './run';
import type { Portrait } from './portrait';
import { usesTouchControls } from './touch/hints';

type Ctx = CanvasRenderingContext2D;
const serif = '"Iowan Old Style", Georgia, serif';

/** Seconds a card stays without input, how calm the fight must have been before one shows, and its fades. */
export const CARD_LIFE = 6.5, CARD_CALM = 3, CARD_IN = 0.28, CARD_OUT = 0.32;
/** Longest a ready card waits on a portrait still warming before it shows without the demo, s. */
export const PORTRAIT_WAIT = 1.5;
/** A card that has just appeared is not dismissed by the very swing that was already under way. */
const CARD_GRACE = 0.35;

/** The card's two lines for a power, from the live ability view where it carries the number. */
export function cardLines(id: AbilityId, view?: AbilityView, touch = false): [string, string] {
  if (id === 'berserk') {
    const cd = Math.round(view?.cooldownMax || 30);
    return ['5 s invincible, attacks at double speed.', `${cd} s cooldown.`];
  }
  if (id === 'fire') {
    const n = Math.round(view?.chargesMax || 3);
    return ['Blast foes back; hold for charge attack.', `${n} charges, slow refill.`];
  }
  const key = touch ? 'tap' : 'F';
  return [`Move + ${key}: phase jump.`, `Stand still + ${key}: vanish until you strike (uses the charge).`];
}

const CARD_W = 572, CARD_H = 172;
/** The card's top and scale. Below the health and power dials in portrait (they take the top-left corner), near the top otherwise. */
const place = (w: number, h: number) => ({ y: w < h ? Math.max(190, h * 0.2) : Math.max(70, h * 0.14), scale: Math.min(clamp(Math.min(w / 1280, h / 720) * 1.12, 0.72, 1.3), (w - 20) / CARD_W) });

export class PowerCard {
  /** The card showing (ABILITY_ORDER index), its age, and whether it is the review flag's (stays until an action). */
  index = -1; age = 0; out = -1; pinned = false;
  private queue: number[] = [];
  private seenLocked = [false, false, false];
  private wasUnlocked = [false, false, false];
  private calm = 0;
  private views: AbilityView[] | undefined;
  private lines: [string, string] = ['', ''];
  private touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  private player = -1;
  /** The live portrait of the player playing the power: ONE for the session, built and warmed while the page is idle
   *  after startup (never in the frame a boss falls), reused by every card, released only when the HUD goes. Browser only. */
  private portrait?: Portrait;
  private drawn = false;
  /** Whether this card plays the demo (the portrait was warm when it showed; else text and seal only, no pop-in). */
  private demo = false;
  /** Seconds a ready card has waited on a portrait still warming; bounded by PORTRAIT_WAIT. */
  private waited = 0;
  /** The run is live (the player stepped out of the opening ink swipe): from then on the portrait's warm-up only
   *  runs while the game is paused, never in play. Before it, the loading veil hides the work. */
  private live = false;
  /** Builds the portrait; absent in tests and wherever WebGL is not available. Kept across HUD re-attach. */
  makePortrait?: () => Portrait;
  /** Milliseconds of warm-up work allowed per frame: behind the loading veil, and while paused. */
  static readonly LOADING_BUDGET = 24;
  static readonly PAUSED_BUDGET = 8;
  private build() {
    if (this.portrait || !this.makePortrait) return;
    try { this.portrait = this.makePortrait(); } catch { this.makePortrait = undefined; }
  }
  /** The portrait's build and warm-up (a parallel compile, a rehearsal of each demo, the ink settling), in steps
   *  time-boxed to `budget` ms; only ever called behind the loading veil or while paused. */
  private warm(budget: number) {
    const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const start = now();
    if (!this.portrait) { this.build(); if (now() - start >= budget) return; }
    const p = this.portrait;
    if (!p) return;
    while (!p.warmed && !p.failed && !p.waiting && now() - start < budget) p.warmUp();
  }

  /** Review flag: show this card at once. */
  force(id: AbilityId) {
    const i = ABILITY_ORDER.indexOf(id);
    if (i >= 0) { this.build(); this.show(i, true); }
  }

  attach(bus: EventBus<GameEvents>) {
    const mine = (id: number) => this.player >= 0 && id === this.player;
    // The player's own action dismisses it (never consumed: the action still happens).
    const act = (owner: number) => { if (mine(owner)) this.dismiss(); };
    const threat = () => { this.calm = 0; this.threatened = true; };
    return [
      bus.on('swipe', e => mine(e.ownerId) ? act(e.ownerId) : threat()),
      bus.on('throw', e => mine(e.ownerId) ? act(e.ownerId) : threat()),
      bus.on('abilityUsed', e => act(e.ownerId)),
      bus.on('hit', e => { if (mine(e.targetId)) threat(); }),
      bus.on('bossEngaged', threat),
      bus.on('runStart', () => this.reset()),
      bus.on('runEnd', () => this.reset()),
      bus.on('playerSpawn', e => { if (e.reason === 'start') this.live = true; }),
    ];
  }

  reset() {
    if (!this.pinned) { this.index = -1; this.out = -1; } // the review card outlives the run's own start
    this.queue.length = 0; this.calm = 0; this.threatened = false;
    this.seenLocked.fill(false); this.wasUnlocked.fill(false);
  }
  /** The HUD is going: release the portrait and its WebGL context. */
  dispose() { this.index = -1; this.out = -1; this.queue.length = 0; this.release(); }
  private release() { this.portrait?.dispose(); this.portrait = undefined; this.drawn = false; this.demo = false; }
  private threatened = false;

  dismiss() {
    if (this.index < 0 || this.out >= 0 || this.age < CARD_GRACE) return;
    this.out = 0;
  }

  /** `busy`: the HUD is still announcing something (the power's own NEW ABILITY banner): the card waits for it. */
  update(dt: number, v: HudView, busy = false) {
    dt = Math.max(0, dt); // the game's first HUD frame can hand in a negative step
    this.player = v.player?.id ?? -1;
    this.views = v.abilities;
    // A hybrid device switches to touch wording on its first touch, even mid-card (the card is not restarted).
    if (!this.touch && usesTouchControls(v)) {
      this.touch = true;
      if (this.index >= 0) {
        const id = ABILITY_ORDER[this.index];
        this.lines = cardLines(id, this.views?.find(a => a.id === id), true);
      }
    }
    // A power seen locked and now unlocked was just claimed in play.
    for (const a of v.abilities ?? []) {
      const i = ABILITY_ORDER.indexOf(a.id);
      if (i < 0) continue;
      if (!a.unlocked) this.seenLocked[i] = true;
      else if (this.seenLocked[i] && !this.wasUnlocked[i] && !this.queue.includes(i)) this.queue.push(i);
      this.wasUnlocked[i] = a.unlocked;
    }
    const quiet = !busy && !v.boss && !v.dead && !v.paused && (!v.run || v.run.state === 'running');
    this.calm = quiet ? this.calm + dt : 0;
    // Combat resumes while a card is up: it steps aside (fading), and if it had little time on screen it comes back
    // once things are calm again.
    if (this.index >= 0 && !this.pinned && this.out < 0 && (this.threatened || v.boss)) {
      if (this.age < CARD_LIFE * 0.5 && !this.queue.includes(this.index)) this.queue.unshift(this.index);
      this.out = 0;
    }
    this.threatened = false;
    if (!this.live) this.warm(PowerCard.LOADING_BUDGET);
    else if (v.paused) this.warm(PowerCard.PAUSED_BUDGET);
    // A card ready to show waits for a warming portrait, but only so long: past PORTRAIT_WAIT (or if the model failed)
    // it shows with its text and seal alone.
    if (this.index < 0 && this.queue.length && this.calm >= CARD_CALM) {
      const p = this.portrait, warm = !!p && p.warmed;
      this.waited = warm || !p || p.failed ? 0 : this.waited + dt;
      if (warm || !p || p.failed || this.waited >= PORTRAIT_WAIT) { this.waited = 0; this.show(this.queue.shift()!, false); }
    }
    if (this.index < 0 || v.paused) return;
    this.age += dt;
    if (this.out >= 0) { this.out += dt; if (this.out >= CARD_OUT) this.close(); }
    else if (!this.pinned && this.age >= CARD_LIFE) this.out = 0;
    if (this.index >= 0 && this.demo && this.portrait) this.drawn = this.portrait.frame(dt) || this.drawn;
  }

  /** The card is gone (the portrait stays, warm, for the next one). */
  private close() { this.index = -1; this.drawn = false; this.demo = false; }

  private show(i: number, pinned: boolean) {
    this.index = i; this.age = 0; this.out = -1; this.pinned = pinned; this.drawn = false;
    // The review flag's card plays the demo as soon as the model is in; a card in play only if it was warm.
    this.demo = !!this.portrait && !this.portrait.failed && (pinned || this.portrait.warmed);
    if (this.demo) this.portrait!.play(ABILITY_ORDER[i]);
    const id = ABILITY_ORDER[i];
    let view: AbilityView | undefined;
    for (const a of this.views ?? []) if (a.id === id) view = a;
    this.lines = cardLines(id, view, this.touch);
  }

  /** How far the card is there (0..1), and where its foot is on a screen of this size: a line of the HUD that shares its place stands
   *  under it for as long. */
  standing(w: number, h: number) {
    const there = this.index < 0 ? 0 : clamp(this.age / CARD_IN, 0, 1) * (this.out >= 0 ? 1 - clamp(this.out / CARD_OUT, 0, 1) : 1), at = place(w, h);
    return { there, foot: at.y + (CARD_H + 10) * at.scale };
  }
  /** The card, near the top of the screen and clear of the fight. */
  draw(c: Ctx, w: number, h: number) {
    if (this.index < 0) return;
    const i = this.index, id = ABILITY_ORDER[i];
    const fadeIn = clamp(this.age / CARD_IN, 0, 1), fadeOut = this.out >= 0 ? 1 - clamp(this.out / CARD_OUT, 0, 1) : 1;
    const k = fadeIn * fadeOut;
    if (k <= 0) return;
    const W = CARD_W, H = CARD_H, { y, scale } = place(w, h);
    c.save();
    c.translate(w / 2, y + (1 - fadeIn) * -14);
    c.scale(scale, scale); c.translate(-W / 2, 0); c.globalAlpha = k;
    // Paper: a solid sheet (so every word stays legible over any scene), its top and foot brushed ragged,
    // and a scarf-red rule along the foot. It is brushed open left to right as it comes in.
    const open = clamp(fadeIn * 1.4, 0, 1);
    c.save(); c.globalAlpha *= 0.95; c.fillStyle = P.paper; c.fillRect(-6, 6, (W + 12) * open, H - 4);
    c.translate(-12, 8); streak(c, (W + 24) * open, 16, P.paper, 301);
    c.translate(0, H - 8); streak(c, (W + 24) * open, 14, P.paper, 302);
    c.restore();
    c.save(); c.translate(6, H + 4); streak(c, (W - 12) * fadeIn, 3.4, P.scarfRed, 77); c.restore();
    // The demo, in its own pale frame on the left.
    c.save(); c.translate(14, 14);
    c.fillStyle = P.washLight; c.globalAlpha *= 0.55; c.fillRect(0, 0, 164, 144); c.globalAlpha /= 0.55;
    c.beginPath(); c.rect(0, 0, 164, 144); c.clip();
    if (this.portrait && this.drawn) c.drawImage(this.portrait.canvas, -10, -6, 184, 162);
    else { c.globalAlpha *= 0.25; seal(c, i, 82, 70, 1.4, 1, true); }
    c.restore();
    // The seal, the name and how to use it.
    c.save(); c.translate(214, 46); seal(c, i, 0, 0, 1.05, 1, true); c.restore();
    c.textAlign = 'left'; c.fillStyle = P.enemyRedDark; c.font = `italic bold 14px ${serif}`;
    c.fillText('Power claimed', 244, 30);
    const name = powers[id][1];
    c.fillStyle = P.ink; c.font = `italic bold ${name.length > 10 ? 31 : 36}px ${serif}`;
    c.fillText(name, 242, 64, W - 104 - 252);
    // Its key (or, on touch, its button).
    c.save(); c.translate(W - 104, 52);
    if (this.touch) {
      c.save(); c.translate(26, -6); seal(c, i, 0, 0, 0.82, 1, true); c.restore();
      c.font = `italic 13px ${serif}`; c.fillStyle = P.ink; c.textAlign = 'center'; c.fillText('tap', 26, 28);
    } else {
      keycap(c, powers[id][0]);
      c.font = `italic 13px ${serif}`; c.fillStyle = P.ink; c.textAlign = 'left';
      c.fillText('to use', keyWidth(powers[id][0]) + 8, 5);
    }
    c.restore();
    c.fillStyle = P.ink; c.font = `16.5px ${serif}`; c.textAlign = 'left';
    c.fillText(this.lines[0], 196, 108, W - 206);
    c.fillText(this.lines[1], 196, 134, W - 206);
    c.fillStyle = P.washDeep; c.font = `italic 12px ${serif}`;
    c.fillText(this.touch ? 'Attack or tap a power to close' : 'Attack or use a power to close', 196, 160);
    c.restore();
  }
}
