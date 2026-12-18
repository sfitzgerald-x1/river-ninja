import type { AbilityView, RunView } from '../core/contract';
import { PALETTE as P } from '../core/palette';
import { clamp } from '../core/math';
import { streak } from '../render/vfx/brush';
import { dye, seal, summit } from './crest';

type Ctx = CanvasRenderingContext2D;
const type = '"Iowan Old Style", Georgia, serif';
const script = '"Kaiti SC", "Baskerville", Georgia, serif';
const roman = ['I', 'II', 'III', 'IV'];
const skills = ['Rush', 'Ink Fire', 'Shadow Step'];
export const keys = ['V', 'G', 'Z'];
const instructions = ['Rush forward', 'Hold to charge · release to throw', 'Teleport through danger'];
const pad = (v: number) => String(v).padStart(2, '0');
export function clock(seconds: number, precise = false) {
  const ticks = Math.round(seconds * 1000);
  return `${pad(Math.floor(ticks / 60000))}:${pad(Math.floor(ticks / 1000) % 60)}` +
    (precise ? `.${String(ticks % 1000).padStart(3, '0')}` : '');
}

function pull(c: Ctx, x: number, y: number, w: number, h: number, color: string) {
  c.save(); c.translate(x, y); streak(c, w, h, color, 730); c.restore();
}

function heading(c: Ctx, text: string, x: number, y: number, color: string) {
  c.fillStyle = color; c.font = `bold 14px ${type}`; c.letterSpacing = '2.5px';
  c.fillText(text, x, y); c.letterSpacing = '0px';
}

/** Opening pull at the top of the view leaves enemy and ground tells unobstructed. */
export function inscription(c: Ctx, w: number, h: number, age: number, index: number, bossName: string, key?: string) {
  const unlock = key !== undefined;
  const dur = unlock ? 3.7 : 2.45;
  if (age >= dur) return;
  const a = clamp(age / 0.24, 0, 1), t = 1 - (1 - a) ** 3;
  const scale = Math.min(1.22, (w - 12) / 603, h / 620, w >= 850 ? (w - 414) / 510 : 1);
  const top = w < 850 && h > 520 ? Math.min(212, 138 + 54 * scale) : Math.max(64, 92 * scale);
  c.save(); c.translate(w / 2, top); c.scale(scale, scale);
  c.globalAlpha = Math.min(a, (dur - age) * 2.8);
  c.save(); c.beginPath(); c.rect(-360, -72, 720 * t, 144); c.clip();
  pull(c, -370, -14, 753, 96, P.ink); pull(c, -347, 12, 718, 85, P.ink);
  pull(c, -181, 42, 388, 3, dye[index]); c.restore();
  c.globalAlpha *= t; c.translate(-12 * (1 - t), 0);
  c.textAlign = 'center'; seal(c, index, -167, 0, 1.5);
  heading(c, unlock ? 'NEW ABILITY' : `BOSS   ${roman[index]}   /   IV`, 25, -14, dye[index]);
  c.fillStyle = P.eyeWhite; c.font = `italic bold ${unlock ? 37 : 39}px ${script}`;
  c.fillText(unlock ? `${skills[index]}    ·    ${key}` : bossName, 24, 25, 294);
  if (unlock) {
    c.font = `bold 17px ${type}`; c.strokeStyle = P.paper; c.lineWidth = 4; c.lineJoin = 'round';
    c.strokeText(instructions[index], 0, 69); c.fillStyle = P.ink; c.fillText(instructions[index], 0, 69);
  }
  c.restore();
}

/** Quiet running total, opposite the health brush. */
export function counter(c: Ctx, w: number, scale: number, time: string, kills: number) {
  c.save(); c.translate(w - 15, 17); c.scale(scale, scale);
  c.globalAlpha = 0.8; pull(c, -192, 16, 245, 36, P.paper); c.globalAlpha = 1;
  c.textAlign = 'right'; c.fillStyle = P.ink; c.font = `bold 20px ${type}`; c.fillText(time, -80, 21);
  pull(c, -75, 14, 17, 2.2, P.scarfRed);
  c.font = `bold 15px ${type}`; c.fillText(`${kills} ${kills === 1 ? 'kill' : 'kills'}`, -3, 20, 53);
  c.restore();
}

export function slot(c: Ctx, index: number, unlocked: boolean, remaining: number, duration: number, charging = 0) {
  if (!unlocked) {
    c.save(); c.globalAlpha *= 0.62; c.fillStyle = P.paper;
    c.beginPath(); c.arc(0, 0, 18, 0, Math.PI * 2); c.fill();
    seal(c, index, 0, 0, 0.8, 0); c.restore(); return;
  }
  const ready = remaining <= 0, key = keys[index];
  seal(c, index, 0, 0, 1 + 0.2 * charging, ready ? charging || 1 : clamp(1 - remaining / Math.max(duration, 0.001), 0, 1));
  c.textAlign = 'center'; c.font = `bold 16px ${type}`; c.lineWidth = 3;
  if (!ready) {
    c.strokeStyle = P.ink; c.strokeText(String(Math.ceil(remaining)), 0, 5);
    c.fillStyle = P.paper; c.fillText(String(Math.ceil(remaining)), 0, 5);
  }
  c.strokeStyle = P.paper; c.strokeText(key, 0, 39); c.fillStyle = P.ink; c.fillText(key, 0, 39);
}

type Skill = Omit<AbilityView, 'id'>;

/** All temporal state is cosmetic. The game supplies elapsed run time and remaining
 * cooldowns, including during a pause, so no second game clock can drift here. */
export class RunInk {
  private age = Infinity;
  private index = 0;
  private boss = '';
  private introActor?: number;
  private tick = -1;
  private label = '';
  clear() { this.age = Infinity; this.introActor = undefined; }
  introduce(index: number, name: string, actor: number) {
    this.age = 0; this.index = index; this.boss = name; this.introActor = actor;
  }
  dismissIntro(actor: number) { if (this.introActor === actor) this.clear(); }
  unlock(index: number) {
    this.age = 0; this.index = index; this.boss = ''; this.introActor = undefined;
  }
  update(dt: number) { this.age += dt; }
  draw(c: Ctx, w: number, h: number, scale: number, elapsed?: number, kills = 0, powers?: readonly Skill[], hidden = false) {
    if (elapsed !== undefined) {
      const tick = Math.floor(elapsed);
      if (tick !== this.tick) { this.label = clock(tick); this.tick = tick; }
      counter(c, w, Math.min(scale, (w - 34) / 362), this.label, kills);
    }
    if (powers?.length) {
      c.save(); c.translate(17 + 27 * scale, 17 + (hidden ? 121 : 83) * scale);
      c.scale(scale, scale);
      for (let i = 0; i < Math.min(3, powers.length); i++) {
        const a = powers[i]; slot(c, i, a.unlocked, a.cooldown, a.cooldownMax, a.charging);
        c.translate(54, 0);
      }
      c.restore();
    }
    if (this.age < 3.7) inscription(c, w, h, this.age, this.index, this.boss, this.boss ? undefined : keys[this.index]);
  }
}

/** Single run above the game's DOM share link. Its bottom is at 84% of the
 * viewport; leave room for the label to wrap on narrow portrait displays. */
export function results(c: Ctx, w: number, h: number, run: RunView) {
  const score = run.result ?? run, won = run.state === 'won';
  const room = Math.max(1, h * 0.84 - (w < 460 ? 104 : 64));
  const scale = Math.min(1.55, w / 385, room / 446);
  c.save(); c.globalAlpha = 0.925; c.fillStyle = P.paper; c.fillRect(0, 0, w, h); c.globalAlpha = 1;
  c.textAlign = 'center'; c.save(); c.translate(w / 2, room / 2); c.scale(scale, scale);
  summit(c, 0, won ? -115 : -100, 1.05, won);
  if (!won) c.translate(0, 15);
  c.fillStyle = P.ink; c.font = `italic bold 65px ${script}`;
  c.fillText(won ? 'Victory' : 'Defeated', 0, 34);
  pull(c, -146, 45, 306, 4, P.scarfRed);
  c.font = `bold 45px ${type}`; c.fillText(clock(score.time, true), 0, 102, 335);
  c.font = `bold 22px ${type}`;
  c.fillText(`${score.kills} ${score.kills === 1 ? 'kill' : 'kills'}   ·   ${score.bosses}/4 bosses defeated`, 0, 142, 350);
  if (won) {
    c.font = `italic bold 24px ${script}`; c.fillStyle = P.enemyRedDark;
    c.fillText('No deaths', 0, 185);
    pull(c, -93, 177, 34, 2.7, P.scarfRed); pull(c, 62, 177, 34, 2.7, P.scarfRed);
  }
  c.restore();
  // Below the share link, independent of the height of the printed score.
  c.translate(w / 2, h * 0.92);
  const hint = Math.min(1.25, w / 325, h / 370); c.scale(hint, hint);
  c.fillStyle = P.ink; c.font = `bold 18px ${type}`;
  c.fillText('R   /   Space   /   Click    ·    New run', 0, 3, 300);
  pull(c, -95, 14, 211, 2.7, P.scarfRed); c.restore();
}
