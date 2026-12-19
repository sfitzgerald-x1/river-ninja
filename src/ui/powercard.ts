// The power card: when a boss's power is claimed at the shrine bell, a small ink card says what it is, its key,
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
import { crescent, streak } from '../render/vfx/brush';
import { keycap, keyWidth } from './controls';
import { seal } from './crest';
import { powers } from './run';

type Ctx = CanvasRenderingContext2D;
const serif = '"Iowan Old Style", Georgia, serif';

/** Seconds a card stays without input, how calm the fight must have been before one shows, and its fades. */
export const CARD_LIFE = 6.5, CARD_CALM = 3, CARD_IN = 0.28, CARD_OUT = 0.32;
/** A card that has just appeared is not dismissed by the very swing that was already under way. */
const CARD_GRACE = 0.35;
/** Demo loop lengths (seconds). */
const LOOP = [2.6, 2.8, 3.0];

/** The card's two lines for a power, from the live ability view where it carries the number. */
export function cardLines(id: AbilityId, view?: AbilityView, touch = false): [string, string] {
  if (id === 'berserk') {
    const cd = Math.round(view?.cooldownMax || 30);
    return ['5 s invincible, attacks at double speed.', `${cd} s cooldown · open it in a crowd.`];
  }
  if (id === 'fire') {
    const n = Math.round(view?.chargesMax || 3);
    return ['Blast foes back; hold to charge it bigger.', `${n} charges, slow refill.`];
  }
  const key = touch ? 'tap' : 'F';
  return [`Move + ${key} to hop (half a charge).`, `Stand still + ${key}: vanish until you strike (full charge).`];
}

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

  /** Review flag: show this card at once. */
  force(id: AbilityId) {
    const i = ABILITY_ORDER.indexOf(id);
    if (i >= 0) this.show(i, true);
  }

  attach(bus: EventBus<GameEvents>) {
    const mine = (id: number) => this.player >= 0 && id === this.player;
    // The player's own action dismisses it (never consumed: the action still happens).
    const act = (owner: number) => { if (mine(owner)) this.dismiss(); };
    const threat = () => { this.calm = 0; };
    return [
      bus.on('swipe', e => mine(e.ownerId) ? act(e.ownerId) : threat()),
      bus.on('throw', e => mine(e.ownerId) ? act(e.ownerId) : threat()),
      bus.on('abilityUsed', e => act(e.ownerId)),
      bus.on('hit', e => { if (mine(e.targetId)) threat(); }),
      bus.on('bossEngaged', threat),
      bus.on('runStart', () => this.reset()),
      bus.on('runEnd', () => this.reset()),
    ];
  }

  reset() {
    if (!this.pinned) { this.index = -1; this.out = -1; } // the review card outlives the run's own start
    this.queue.length = 0; this.calm = 0;
    this.seenLocked.fill(false); this.wasUnlocked.fill(false);
  }

  dismiss() {
    if (this.index < 0 || this.out >= 0 || this.age < CARD_GRACE) return;
    this.out = 0;
  }

  update(dt: number, v: HudView) {
    dt = Math.max(0, dt); // the game's first HUD frame can hand in a negative step
    this.player = v.player?.id ?? -1;
    this.views = v.abilities;
    // A power seen locked and now unlocked was just claimed in play.
    for (const a of v.abilities ?? []) {
      const i = ABILITY_ORDER.indexOf(a.id);
      if (i < 0) continue;
      if (!a.unlocked) this.seenLocked[i] = true;
      else if (this.seenLocked[i] && !this.wasUnlocked[i] && !this.queue.includes(i)) this.queue.push(i);
      this.wasUnlocked[i] = a.unlocked;
    }
    const quiet = !v.boss && !v.dead && !v.paused && (!v.run || v.run.state === 'running');
    this.calm = quiet ? this.calm + dt : 0;
    if (this.index < 0 && this.queue.length && this.calm >= CARD_CALM) this.show(this.queue.shift()!, false);
    if (this.index < 0 || v.paused) return;
    this.age += dt;
    if (this.out >= 0) { this.out += dt; if (this.out >= CARD_OUT) this.index = -1; }
    else if (!this.pinned && this.age >= CARD_LIFE) this.out = 0;
  }

  private show(i: number, pinned: boolean) {
    this.index = i; this.age = 0; this.out = -1; this.pinned = pinned;
    const id = ABILITY_ORDER[i];
    let view: AbilityView | undefined;
    for (const a of this.views ?? []) if (a.id === id) view = a;
    this.lines = cardLines(id, view, this.touch);
  }

  /** The card, near the top of the screen and clear of the fight. */
  draw(c: Ctx, w: number, h: number) {
    if (this.index < 0) return;
    const i = this.index, id = ABILITY_ORDER[i];
    const fadeIn = clamp(this.age / CARD_IN, 0, 1), fadeOut = this.out >= 0 ? 1 - clamp(this.out / CARD_OUT, 0, 1) : 1;
    const k = fadeIn * fadeOut;
    if (k <= 0) return;
    const W = 572, H = 172;
    const scale = Math.min(clamp(Math.min(w / 1280, h / 720) * 1.12, 0.72, 1.3), (w - 20) / W);
    c.save();
    // Below the health and power dials in portrait (they take the top-left corner), near the top otherwise.
    c.translate(w / 2, (w < h ? Math.max(190, h * 0.2) : Math.max(70, h * 0.14)) + (1 - fadeIn) * -14);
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
    c.translate(82, 118);
    demo(c, i, this.age % LOOP[i]);
    c.restore();
    // The seal, the name and how to use it.
    c.save(); c.translate(214, 46); seal(c, i, 0, 0, 1.05, 1, true); c.restore();
    c.textAlign = 'left'; c.fillStyle = P.enemyRedDark; c.font = `italic bold 14px ${serif}`;
    c.fillText('Power claimed', 244, 30);
    c.fillStyle = P.ink; c.font = `italic bold 36px ${serif}`;
    c.fillText(powers[id][1], 242, 64, 200);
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

// ---- the demos: a 164 x 144 frame, origin on the ground line at its middle ------------------------------------------

const ease = (t: number) => { t = clamp(t, 0, 1); return 1 - (1 - t) ** 3; };
const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a), 0, 1);

/** A brushed ninja: crouch 0..1 lowers him, lean tips him, red = an enemy's tunic. */
function figure(c: Ctx, x: number, crouch: number, lean: number, enemy = false, alpha = 1) {
  c.save(); c.translate(x, 0); c.rotate(lean); c.globalAlpha *= alpha;
  const hip = -26 + crouch * 9, chest = hip - 22;
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.strokeStyle = enemy ? P.enemyRed : P.ink; c.lineWidth = 8;
  c.beginPath(); c.moveTo(0, hip); c.lineTo(1.5, chest); c.stroke();
  c.lineWidth = 4.8; c.strokeStyle = P.ink;
  c.beginPath(); c.moveTo(0, hip); c.lineTo(-7 - crouch * 4, -1); c.moveTo(0, hip); c.lineTo(8 + crouch * 4, -1); c.stroke();
  c.beginPath(); c.moveTo(1.5, chest + 4); c.lineTo(11, chest + 13 + crouch * 3); c.moveTo(1, chest + 4); c.lineTo(-8, chest + 14); c.stroke();
  c.fillStyle = P.ink; c.beginPath(); c.arc(2, chest - 8, 6.4, 0, Math.PI * 2); c.fill();
  // scarf: the player's red, an enemy's black, streaming back
  c.strokeStyle = enemy ? P.ink : P.scarfRed; c.lineWidth = 3;
  c.beginPath(); c.moveTo(-1, chest - 3); c.quadraticCurveTo(-14, chest - 6, -22, chest + 2); c.stroke();
  c.restore();
}

function burst(c: Ctx, x: number, y: number, r: number, n: number, alpha: number, color: string, seed: number) {
  c.save(); c.translate(x, y); c.globalAlpha *= alpha; c.strokeStyle = color; c.lineCap = 'round';
  for (let j = 0; j < n; j++) {
    const a = (j / n) * Math.PI * 2 + seed, len = r * (0.55 + 0.45 * Math.abs(Math.sin(j * 7.3 + seed)));
    c.lineWidth = 2 + 2.5 * Math.abs(Math.sin(j * 3.1 + seed));
    c.beginPath(); c.moveTo(Math.cos(a) * r * 0.35, Math.sin(a) * r * 0.35); c.lineTo(Math.cos(a) * len, Math.sin(a) * len); c.stroke();
  }
  c.restore();
}

function puff(c: Ctx, x: number, k: number, color: string) {
  if (k <= 0 || k >= 1) return;
  c.save(); c.globalAlpha *= 1 - k;
  for (let j = 0; j < 7; j++) {
    const a = j * 0.9, r = 6 + 18 * k;
    c.fillStyle = color; c.beginPath(); c.arc(x + Math.cos(a) * r * 0.8, -26 + Math.sin(a) * r * 0.9, 5 * (1 - k * 0.5), 0, Math.PI * 2); c.fill();
  }
  c.restore();
}

export function demo(c: Ctx, index: number, t: number) {
  // the ground: one dry stroke
  c.save(); c.translate(-80, 2); streak(c, 160, 3, P.washDeep, 11); c.restore();
  if (index === 0) {
    // Berserk: brace, ink erupts, the aura holds, two quick cuts (double speed).
    const crouch = Math.sin(Math.PI * span(t, 0, 0.5)) * 0.9;
    const erupt = span(t, 0.38, 0.9), aura = t > 0.4 ? 1 - span(t, 2.2, 2.6) : 0;
    if (aura > 0) {
      c.save(); c.globalAlpha *= aura;
      for (let j = 0; j < 9; j++) {
        const a = -Math.PI / 2 + (j - 4) * 0.32 + 0.08 * Math.sin(t * 13 + j);
        const r0 = 20, r1 = 40 + 8 * Math.sin(t * 9 + j * 2);
        c.strokeStyle = j % 3 === 0 ? P.scarfRed : P.ink; c.lineWidth = 3.5; c.lineCap = 'round';
        c.beginPath(); c.moveTo(Math.cos(a) * r0, -28 + Math.sin(a) * r0); c.lineTo(Math.cos(a) * r1, -28 + Math.sin(a) * r1); c.stroke();
      }
      c.restore();
    }
    if (erupt > 0 && erupt < 1) {
      burst(c, 0, -30, 18 + 46 * ease(erupt), 16, 1 - erupt, P.ink, 0.3);
      c.save(); c.globalAlpha *= 1 - erupt; c.strokeStyle = P.scarfRed; c.lineWidth = 3;
      c.beginPath(); c.arc(0, -28, 14 + 30 * ease(erupt), 0, Math.PI * 2); c.stroke(); c.restore();
    }
    figure(c, 0, crouch, 0);
    for (const [at, flip] of [[1.1, 1], [1.38, -1], [1.66, 1], [1.94, -1]] as const) {
      const k = span(t, at, at + 0.22);
      if (k > 0 && k < 1) { c.save(); c.translate(12, -34); c.scale(flip, 1); c.globalAlpha *= 1 - k; crescent(c, 26, -1.3 + k * 0.6, 2.2, 6, P.ink, 9); c.restore(); }
    }
    return;
  }
  if (index === 1) {
    // Fire: hold to charge (three marks fill), release, a burst that throws two foes back.
    const charge = span(t, 0.1, 1.0), fly = span(t, 1.0, 1.3), boom = span(t, 1.3, 1.75), back = ease(span(t, 1.3, 1.7));
    const reset = span(t, 2.4, 2.8);
    const shove = back * 12 * (1 - reset);
    figure(c, -48, 0.3, 0);
    figure(c, 22 + shove, 0, 0.45 * back * (1 - reset), true, 1 - reset * 0.4);
    figure(c, 42 + shove * 1.3, 0, 0.55 * back * (1 - reset), true, 1 - reset * 0.4);
    if (t < 1.0) {
      c.save(); c.translate(-34, -36);
      for (let j = 0; j < 3; j++) {
        const fill = clamp(charge * 3 - j, 0, 1);
        c.strokeStyle = j === 2 && fill >= 1 ? P.scarfRed : P.gold; c.lineWidth = 3.4; c.globalAlpha = 0.3 + 0.7 * fill;
        c.beginPath(); c.arc(0, 0, 8, -Math.PI / 2 + j * 2.1, -Math.PI / 2 + j * 2.1 + 1.8 * fill); c.stroke();
      }
      c.globalAlpha = 1; c.fillStyle = P.scarfRed; c.beginPath(); c.arc(0, 0, 2 + 3 * charge, 0, Math.PI * 2); c.fill();
      c.restore();
    }
    if (fly > 0 && fly < 1) {
      const x = -34 + 60 * fly;
      c.save(); c.strokeStyle = P.ink; c.lineWidth = 5; c.lineCap = 'round';
      c.beginPath(); c.moveTo(x - 22, -36); c.lineTo(x, -36); c.stroke();
      c.fillStyle = P.scarfRed; c.beginPath(); c.arc(x, -36, 6, 0, Math.PI * 2); c.fill(); c.restore();
    }
    if (boom > 0 && boom < 1) {
      c.save(); c.globalAlpha *= 1 - boom;
      c.fillStyle = P.scarfRed; c.globalAlpha *= 0.5; c.beginPath(); c.arc(30, -30, 34 * ease(boom), 0, Math.PI * 2); c.fill();
      c.restore();
      burst(c, 30, -30, 14 + 34 * ease(boom), 14, 1 - boom, P.ink, 1.1);
    }
    return;
  }
  // Phase: a hop (gone here, there in a puff), then stand still and fade to a ghost, then strike out of it.
  const hop = t >= 0.55, x = hop ? 8 : -44;
  const vanish = span(t, 1.3, 1.8), strike = span(t, 2.3, 2.55), reset = span(t, 2.75, 3.0);
  puff(c, -44, span(t, 0.45, 0.85), P.ink);
  puff(c, 8, span(t, 0.55, 0.95), P.washDeep);
  const alpha = t < 0.45 ? 1 : t < 0.6 ? 0 : t < 2.3 ? 1 - 0.8 * vanish : 1 - reset;
  if (t >= 1.3 && t < 2.3) {
    c.save(); c.globalAlpha *= vanish;
    for (let j = 0; j < 5; j++) {
      const y = -10 - ((t * 30 + j * 13) % 50);
      c.strokeStyle = '#6aa7c4'; c.lineWidth = 2; c.beginPath(); c.moveTo(x - 10 + j * 5, y); c.quadraticCurveTo(x - 6 + j * 5, y - 6, x - 10 + j * 5, y - 12); c.stroke();
    }
    c.restore();
  }
  figure(c, x, 0.15, 0, false, alpha);
  if (strike > 0 && strike < 1) { c.save(); c.translate(x + 14, -34); c.globalAlpha *= 1 - strike; crescent(c, 28, -1.4 + strike * 0.7, 2.4, 7, P.ink, 5); c.restore(); }
}
