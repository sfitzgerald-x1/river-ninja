import { ABILITY_ORDER, BOSS_NAMES, BOSS_ORDER, type AbilityId, type AbilityView, type GameEvents, type HudView, type RunResult, type RunView } from '../core/contract';
import { PALETTE as P } from '../core/palette';
import { clamp } from '../core/math';
import { streak } from '../render/vfx/brush';
import { dye, seal, summit } from './crest';

type Ctx = CanvasRenderingContext2D;
const type = '"Iowan Old Style", Georgia, serif';
const script = '"Kaiti SC", "Baskerville", Georgia, serif';
const roman = ['I', 'II', 'III', 'IV'];
export const powers = {
  berserk: ['X', 'Berserk'], fire: ['R', 'Dragon’s Breath'], phase: ['F', 'Phase'],
} as const satisfies Record<AbilityId, readonly [string, string]>;
/** How each power is won (the moment its boss falls). */
export const earnedFrom = {
  berserk: 'defeat the Bandit King', fire: 'defeat the Dragon Empress', phase: 'defeat the Hollow Ronin',
} as const satisfies Record<AbilityId, string>;
const lockedCue = ABILITY_ORDER.map(id => `Locked · ${earnedFrom[id]}`);
/** Seconds the locked cue shows, and the least gap between two for the same power. */
export const LOCKED_CUE = 1.5, LOCKED_GAP = 1.2;
const instructions = ['Invincible for 5 seconds · 30 s cooldown', 'Blast foes back · hold for charge attack', 'Move: phase jump · Stand still: vanish (uses the charge)'];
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
  c.fillText(unlock ? `${powers[ABILITY_ORDER[index]][1]}    ·    ${key}` : bossName, 24, 25, 294);
  if (unlock) {
    c.font = `bold 17px ${type}`; c.strokeStyle = P.paper; c.lineWidth = 4; c.lineJoin = 'round';
    c.strokeText(instructions[index], 0, 69); c.fillStyle = P.ink; c.fillText(instructions[index], 0, 69);
  }
  c.restore();
}

/** Quiet running total, opposite the health brush. `deaths` (a label, when the run tracks them): a small line under
 *  the kills, faint while it is 0 and in dark red once he has fallen. */
export function counter(c: Ctx, w: number, scale: number, time: string, kills: number, deaths?: string, died = false) {
  c.save(); c.translate(w - 15, 17); c.scale(scale, scale);
  c.globalAlpha = 0.8; pull(c, -192, 16, 245, 36, P.paper);
  if (deaths) pull(c, -96, 40, 100, 20, P.paper);
  c.globalAlpha = 1;
  c.textAlign = 'right'; c.fillStyle = P.ink; c.font = `bold 20px ${type}`; c.fillText(time, -80, 21);
  pull(c, -75, 14, 17, 2.2, P.scarfRed);
  c.font = `bold 15px ${type}`; c.fillText(`${kills} ${kills === 1 ? 'kill' : 'kills'}`, -3, 20, 53);
  if (deaths) {
    c.globalAlpha = died ? 1 : 0.42; c.fillStyle = died ? P.enemyRedDark : P.ink;
    c.font = `bold 13px ${type}`; c.fillText(deaths, -3, 43, 80);
  }
  c.restore();
}
/** The run's best kill streak, on the end screens (none below a streak of 3, the first tier). */
let bestFor = -1, bestText = '';
const bestLabel = (best: number) => {
  if (best !== bestFor) { bestFor = best; bestText = best >= 3 ? `   ·   best streak ${best}` : ''; }
  return bestText;
};
/** "N deaths", the same words on the running HUD and the end screens. */
export const deathsLabel = (n: number) => `${n} ${n === 1 ? 'death' : 'deaths'}`;

/** How long a refused press's "no" lasts on its dial, s. */
export const DENIED = 0.32;
/** The "no" over a dial, k = 0..1 through it: its ink washed pale at once, a red brush strike through it drawn in the
 *  first quarter, both gone by the end. Not the padlock (that is "locked"). */
function deniedMark(c: Ctx, k: number) {
  const fade = 1 - clamp((k - 0.5) / 0.5, 0, 1);
  c.save();
  c.globalAlpha *= 0.5 * fade; c.fillStyle = P.paper;
  c.beginPath(); c.arc(0, 0, 20, 0, Math.PI * 2); c.fill();
  c.globalAlpha = fade; c.lineCap = 'round';
  const reach = 13 * clamp(k / 0.25, 0, 1);
  c.beginPath(); c.moveTo(-13, -13); c.lineTo(-13 + 2 * reach, -13 + 2 * reach);
  c.strokeStyle = P.ink; c.lineWidth = 5.2; c.stroke();
  c.strokeStyle = P.enemyRed; c.lineWidth = 2.6; c.stroke();
  c.restore();
}

function slot(c: Ctx, index: number, skill: AbilityView, touch: boolean) {
  if (!skill.unlocked) {
    c.save(); c.globalAlpha *= 0.62; c.fillStyle = P.paper;
    c.beginPath(); c.arc(0, 0, 18, 0, Math.PI * 2); c.fill();
    seal(c, index, 0, 0, 0.8, 0); c.restore(); return;
  }
  const { cooldown, cooldownMax, charges = 0, chargesMax = 0, active = 0 } = skill;
  const key = powers[skill.id][0];
  // A partially filled dial is not a lockout if there's a pip left to spend.
  const refill = clamp(1 - cooldown / Math.max(cooldownMax, 0.001), 0, 1);
  const phase = skill.id === 'phase';
  const timer = active > 0 ? clamp(active / 5, 0, 1) : refill;
  seal(c, index, 0, 0, 1, phase ? 0 : timer, charges > 0);
  if (phase) {
    // Two split outer strokes show spendable halves, never fractional refill.
    // A thin inner sweep is the timer (remaining veil or next recharge).
    for (let j = 0; j < 2; j++) {
      const start = Math.PI * (j - 0.5);
      c.strokeStyle = charges * 2 > j ? dye[index] : P.washDeep; c.lineWidth = 3.8;
      c.beginPath(); c.arc(0, 0, 20, start + 0.09, start + Math.PI - 0.09); c.stroke();
    }
    if (active > 0 || cooldown > 0) {
      c.strokeStyle = P.eyeWhite; c.lineWidth = 1.4;
      c.beginPath(); c.arc(0, 0, 16, -Math.PI / 2, Math.PI * (2 * timer - 0.5)); c.stroke();
    }
  }
  c.textAlign = 'center'; c.font = `bold 16px ${type}`; c.lineWidth = 3;
  if (active > 0 || (cooldown > 0 && !charges)) {
    const text = active > 0 ? `${Math.ceil(active)}s` : String(Math.ceil(cooldown));
    if (active > 0) {
      c.fillStyle = phase ? '#19304c' : P.scarfRed; c.beginPath(); c.arc(0, 0, 15, 0, Math.PI * 2); c.fill();
    }
    c.strokeStyle = active > 0 && !phase ? P.enemyRedDark : P.ink; c.strokeText(text, 0, 5);
    c.fillStyle = P.eyeWhite; c.fillText(text, 0, 5);
  }
  for (let j = 0; !phase && j < chargesMax; j++) {
    const x = (j - (chargesMax - 1) / 2) * 11;
    c.fillStyle = P.ink; c.beginPath(); c.arc(x, 26, 5, 0, 7); c.fill();
    c.fillStyle = j < charges ? dye[index] : P.washDeep;
    c.beginPath(); c.arc(x, 26, j < charges ? 3.4 : 1.6, 0, 7); c.fill();
  }
  if (!touch) {
    c.strokeStyle = P.paper; c.strokeText(key, 0, 48); c.fillStyle = P.ink; c.fillText(key, 0, 48);
  }
}

/**
 * Ink Fire held to charge, round its dial: a ring in three arcs, one per level. Arcs below the level the release
 * would cast are full; the current one fills with progress toward the next; the ring burns hotter (orange, then his
 * scarf red at level 3) and pulses while R is held. Drawn round the dial only, clear of the shuriken row above.
 */
function charging(c: Ctx, f: NonNullable<HudView['fireCharge']>, time: number) {
  // Over the top of the dial only (from lower left round to lower right), leaving its charge pips below clear.
  const r = 24.5, top = Math.PI * 5 / 6, gap = 0.16, arc = Math.PI * 4 / 9;
  const hot = f.level >= 3 ? P.scarfRed : '#ff8121', pulse = f.holding ? 0.78 + 0.22 * Math.sin(time * 9) : 1;
  c.save(); c.lineCap = 'round';
  for (let j = 0; j < 3; j++) {
    const a0 = top + j * arc + gap / 2, span = arc - gap;
    const fill = j < f.level - 1 ? 1 : j === f.level - 1 ? clamp(f.progress, 0, 1) : 0;
    c.strokeStyle = P.ink; c.lineWidth = 6.5; c.globalAlpha = 0.4;
    c.beginPath(); c.arc(0, 0, r, a0, a0 + span); c.stroke();
    c.globalAlpha = 1;
    if (j < f.level) {
      // A level reached: its arc inked whole, in the heat of that level.
      c.strokeStyle = P.ink; c.lineWidth = 6.5; c.beginPath(); c.arc(0, 0, r, a0, a0 + span * Math.max(fill, j < f.level - 1 ? 1 : 0.08)); c.stroke();
      c.globalAlpha = pulse; c.strokeStyle = hot; c.lineWidth = 3.4;
      c.beginPath(); c.arc(0, 0, r, a0, a0 + span * Math.max(fill, j < f.level - 1 ? 1 : 0.08)); c.stroke();
      c.globalAlpha = 1;
    }
  }
  c.restore();
}
/** A kill's ink reaching this ability: a pale ink drop sweeping INSIDE its dial (its cooldown arcs run outside), and
 *  the seconds it gained under the key. */
function spillTick(c: Ctx, index: number, k: number, label: string) {
  const top = -Math.PI / 2, sweep = Math.PI * 1.4 * Math.min(1, k * 2.2), fade = 1 - k * k;
  c.save(); c.lineCap = 'round'; c.globalAlpha *= fade;
  c.strokeStyle = P.ink; c.lineWidth = 5.5; c.beginPath(); c.arc(0, 0, 12.5, top, top + sweep); c.stroke();
  c.strokeStyle = P.eyeWhite; c.lineWidth = 2.6; c.beginPath(); c.arc(0, 0, 12.5, top, top + sweep); c.stroke();
  c.fillStyle = P.eyeWhite; c.beginPath(); c.arc(Math.cos(top + sweep) * 12.5, Math.sin(top + sweep) * 12.5, 2.6, 0, 7); c.fill();
  c.textAlign = 'center'; c.font = `bold 12px ${type}`; c.lineWidth = 3; c.strokeStyle = P.paper;
  c.strokeText(label, 0, 64 + 6 * k); c.fillStyle = P.ink; c.fillText(label, 0, 64 + 6 * k);
  c.restore();
}

/** All temporal state is cosmetic. The game supplies elapsed run time and remaining
 * cooldowns, including during a pause, so no second game clock can drift here. */
export class RunInk {
  touch = false;
  private age = Infinity;
  private index = 0;
  private boss = '';
  private introActor?: number;
  private tick = -1;
  private label = '';
  private deaths?: number; private deathLabel?: string;
  clear() { this.age = Infinity; this.introActor = undefined; this.spillAge = 9; this.lockAge = Infinity; this.deniedAge.fill(Infinity); }
  /** A kill's ink spill: the recharge it granted each ability, ticked on that ability's dial. */
  private spillAge = 9;
  private spillGain = [0, 0, 0];
  private spillLabel = ['', '', ''];
  spill(e: GameEvents['inkSpill']) {
    for (let i = 0; i < ABILITY_ORDER.length; i++) {
      const s = e[ABILITY_ORDER[i]];
      this.spillGain[i] = s > 0 ? s : 0;
      this.spillLabel[i] = s > 0 ? `+${s < 10 ? s.toFixed(1).replace(/\.0$/, '') : Math.round(s)}s` : '';
    }
    this.spillAge = 0;
  }
  /** A refused press (`abilityDenied`: no room, wrong state, or on cooldown; no cost paid): a short "no" on that power's
   *  dial — a shake, its ink washed pale, a red strike through it — for DENIED seconds. A repeat restarts it (one per
   *  dial, nothing stacks); a locked power never shows it (its own note says how to earn it). */
  private deniedAge = [Infinity, Infinity, Infinity];
  denied(id: AbilityId) {
    const i = ABILITY_ORDER.indexOf(id);
    if (i >= 0) this.deniedAge[i] = 0;
  }
  /** Study/test: seconds since that power's last refused press. */
  deniedFor(id: AbilityId) { return this.deniedAge[ABILITY_ORDER.indexOf(id)]; }
  /** Locked-power cue: shown under that power's dial; a repeat press of the same key within LOCKED_GAP is ignored. */
  private lockAge = Infinity; private lockIndex = 0; private now = 0;
  private lockAt = [-Infinity, -Infinity, -Infinity];
  locked(id: AbilityId) {
    const i = ABILITY_ORDER.indexOf(id);
    if (i < 0 || this.now - this.lockAt[i] < LOCKED_GAP) return;
    this.lockAt[i] = this.now; this.lockIndex = i; this.lockAge = 0;
  }
  /** Study/test: the locked cue showing now, if any. */
  get lockedCue() { return this.lockAge < LOCKED_CUE ? lockedCue[this.lockIndex] : undefined; }
  introduce(index: number, name: string, actor: number) {
    this.age = 0; this.index = index; this.boss = name; this.introActor = actor;
  }
  dismissIntro(actor: number) { if (this.introActor === actor) this.clear(); }
  /** A boss's name or a NEW ABILITY announcement is still on screen. */
  get announcing() { return this.age < 3.7; }
  unlock(index: number) {
    this.age = 0; this.index = index; this.boss = ''; this.introActor = undefined;
  }
  /** A cosmetic clock (the charge ring's pulse). */
  private clock = 0;
  update(dt: number) {
    this.age += dt; this.spillAge += dt; this.clock += dt; this.lockAge += dt; this.now += dt;
    for (let i = 0; i < 3; i++) this.deniedAge[i] += dt;
  }
  draw(c: Ctx, w: number, h: number, scale: number, elapsed?: number, kills = 0, abilities?: readonly AbilityView[], hidden = false, deaths?: number,
    fireCharge?: HudView['fireCharge']) {
    if (elapsed !== undefined) {
      const tick = Math.floor(elapsed);
      if (tick !== this.tick) { this.label = clock(tick); this.tick = tick; }
      if (deaths !== this.deaths) { this.deaths = deaths; this.deathLabel = deaths === undefined ? undefined : deathsLabel(deaths); }
      counter(c, w, Math.min(scale, (w - 34) / 362), this.label, kills, this.deathLabel, (deaths ?? 0) > 0);
    }
    if (abilities?.length) {
      c.save(); c.translate(17 + 27 * scale, 17 + (hidden ? 121 : 83) * scale);
      c.scale(scale, scale);
      for (const skill of abilities) {
        const i = ABILITY_ORDER.indexOf(skill.id);
        const no = skill.unlocked && this.deniedAge[i] < DENIED ? this.deniedAge[i] / DENIED : -1;
        c.save(); c.translate(54 * i + (no >= 0 ? Math.sin(no * Math.PI * 5) * 3.4 * (1 - no) : 0), 0); slot(c, i, skill, this.touch);
        if (no >= 0) deniedMark(c, no);
        if (skill.id === 'fire' && fireCharge && skill.unlocked) charging(c, fireCharge, this.clock);
        if (this.spillAge < 0.9 && this.spillGain[i] > 0 && skill.unlocked) spillTick(c, i, this.spillAge / 0.9, this.spillLabel[i]);
        c.restore();
      }
      if (!this.touch && this.lockAge < LOCKED_CUE) { // touch shows the reason beside its padlocked button
        // Brushed in under the pressed power's dial, fading out over its last third.
        const k = this.lockAge, alpha = Math.min(1, k / 0.12) * (1 - clamp((k - LOCKED_CUE * 0.66) / (LOCKED_CUE * 0.34), 0, 1));
        c.save(); c.globalAlpha *= alpha; c.translate(54 * this.lockIndex - 20, 38);
        c.save(); c.translate(-8, -6); streak(c, 252, 9, P.paper, 92 + this.lockIndex); c.restore();
        c.font = `italic bold 15px ${type}`; c.textAlign = 'left'; c.fillStyle = P.enemyRedDark;
        c.fillText(lockedCue[this.lockIndex], 0, 0, 240);
        c.restore();
      }
      c.restore();
    }
    if (this.age < 3.7) inscription(c, w, h, this.age, this.index, this.boss, this.boss ? undefined : this.touch ? 'Tap' : powers[ABILITY_ORDER[this.index]][0]);
  }
}

const ease = (t: number) => { t = clamp(t, 0, 1); return 1 - (1 - t) ** 3; };
const span = (age: number, from: number, to: number) => ease((age - from) / (to - from));
/** Seconds after runEnd until the death screen is complete. */
export const FALLEN_IN = 1;

/** Death: a light wash over the fallen body, not a page. The block sits in the
 * upper half so the body (screen centre / lower centre) stays clear, and the
 * title is brushed in left to right as the veil arrives. */
function fallen(c: Ctx, w: number, h: number, room: number, score: Pick<RunResult, 'time' | 'kills' | 'bosses' | 'deaths'>, age: number, best = 0) {
  const veil = span(age, 0, 0.9);
  const s = Math.min(1.4, w / 385, room * 0.55 / 170), cy = room * 0.36;
  c.save();
  c.globalAlpha = 0.28 * veil; c.fillStyle = P.paper; c.fillRect(0, 0, w, h);
  // A soft band of paper behind the text only.
  const top = cy - 105 * s, bottom = cy + 140 * s, band = c.createLinearGradient(0, top, 0, bottom);
  band.addColorStop(0, `${P.paper}00`); band.addColorStop(0.32, `${P.paper}6b`);
  band.addColorStop(0.72, `${P.paper}6b`); band.addColorStop(1, `${P.paper}00`);
  c.globalAlpha = veil; c.fillStyle = band; c.fillRect(0, top, w, bottom - top);
  c.textAlign = 'center'; c.translate(w / 2, cy); c.scale(s, s);
  // Paper halo keeps ink legible over dark scenery under a light veil.
  c.shadowColor = P.paper; c.shadowBlur = 14 * s;
  const brush = span(age, 0.12, 0.72);
  if (brush > 0) {
    c.save(); c.beginPath(); c.rect(-200, -90, 400 * brush, 120); c.clip();
    c.globalAlpha = Math.min(1, brush * 2.2); c.translate(-8 * (1 - brush), 0);
    c.fillStyle = P.ink; c.font = `italic bold 76px ${script}`; c.fillText('Fallen', 0, 0);
    c.restore();
  }
  const stroke = span(age, 0.45, 0.9);
  if (stroke > 0) {
    c.save(); c.beginPath(); c.rect(-125, 0, 250 * stroke, 30); c.clip();
    c.shadowBlur = 0; pull(c, -118, 13, 236, 3.4, P.scarfRed); c.restore();
  }
  const text = span(age, 0.55, 1);
  if (text > 0) {
    c.globalAlpha = text; c.translate(0, 8 * (1 - text)); c.fillStyle = P.ink;
    c.font = `bold 40px ${type}`; c.fillText(clock(score.time, true), 0, 66, 335);
    c.font = `bold 20px ${type}`;
    c.fillText(`${score.kills} ${score.kills === 1 ? 'kill' : 'kills'}   ·   ${score.bosses}/4 bosses defeated`
      + (score.deaths !== undefined ? `   ·   ${deathsLabel(score.deaths)}` : '') + bestLabel(best), 0, 100, 350);
  }
  c.restore();
  return span(age, 0.6, 1);
}

/** Single run above the game's DOM share link. Its bottom is at 84% of the
 * viewport; leave room for the label to wrap on narrow portrait displays.
 * `age`: seconds since runEnd. Death fades in over FALLEN_IN; victory is immediate. */
export function results(c: Ctx, w: number, h: number, run: RunView, age = Infinity, best = 0, touch = false) {
  const score: RunResult | RunView = run.result ?? run, won = run.state === 'won';
  // The run's deaths: the finished result's, else the live view's. A victory with no count is a deathless one: until
  // run resume, a death ends the run.
  const deaths = score.deaths ?? run.deaths ?? (won ? 0 : undefined);
  // Above the share link (16 % up) and the game's Play again pill above it (on every end screen).
  const room = Math.max(1, h * 0.84 - (w < 460 ? 150 : 112));
  if (!won) return hint(c, w, h, fallen(c, w, h, room, { time: score.time, kills: score.kills, bosses: score.bosses, deaths }, age, best), touch);
  // A chapter: a journey run that finished at the first closed arena, every boss before it beaten (fewer than all).
  const chapter = !!run.result?.completed && score.bosses < BOSS_ORDER.length;
  // The local leaderboard: beside the card on a wide screen (a landscape phone too), under it on a narrow one.
  const board = run.leaderboard, side = !!board && w / h >= 1.3, below = !!board && !side;
  let tall = chapter ? 486 : 446;
  const fit = (t: number) => {
    const width = side ? w * 0.6 : w;
    let s = Math.min(1.55, width / 385, room / t);
    // The next-boss line: one line at its natural width when the screen has room for it, else two (a phone).
    if (chapter && awaitsWidth(c, score.bosses) > (width * 0.9) / s) { tall = 512; s = Math.min(1.55, width / 385, room / 512); }
    return s;
  };
  let scale = fit(tall), lay = board ? boardLayout(w, room, tall, scale, side, board.length, run) : null;
  if (lay && below) scale = lay.cardScale;
  c.save(); c.globalAlpha = 0.925; c.fillStyle = P.paper; c.fillRect(0, 0, w, h); c.globalAlpha = 1;
  const cx = side ? w * 0.31 : w / 2;
  const cy = lay && below ? (room - (scale * (tall + 12) + lay.s * lay.h)) / 2 + (scale * tall) / 2 : room / 2;
  if (board && lay) {
    if (side) leaderboard(c, w * 0.7, room / 2 - (lay.s * lay.h) / 2, lay.s, board, lay.rows, run);
    else leaderboard(c, w / 2, cy + scale * (tall / 2 + 12), lay.s, board, lay.rows, run);
  }
  c.textAlign = 'center'; c.save(); c.translate(cx, cy); c.scale(scale, scale);
  summit(c, 0, won ? -115 : -100, 1.05, won);
  if (!won) c.translate(0, 15);
  c.fillStyle = P.ink; c.font = chapter ? CHAPTER_FONT : TITLE_FONT;
  c.fillText(chapter ? 'To be continued' : won ? 'Victory' : 'Defeated', 0, 34, 360);
  pull(c, -146, 45, 306, 4, P.scarfRed);
  c.font = `bold 45px ${type}`; c.fillText(clock(score.time, true), 0, 102, 335);
  c.font = `bold 22px ${type}`;
  c.fillText(`${score.kills} ${score.kills === 1 ? 'kill' : 'kills'}   ·   ${score.bosses}/4 bosses defeated` + bestLabel(best), 0, 142, 350);
  if (chapter) {
    // Who waits behind the shut door, and that the climb goes on.
    c.font = AWAITS_FONT; c.fillStyle = P.ink;
    if (tall === 512) { // the next-boss line on two lines (fit() chose it)
      c.fillText(awaitsName(score.bosses), 0, 178, 360);
      c.fillText(COMING, 0, 204, 360);
      c.translate(0, 60);
    } else {
      c.fillText(awaits(score.bosses), 0, 178); // natural width: it fits
      c.translate(0, 34);
    }
  }
  if (won && deaths === 0) {
    // The flourish is earned: only a run that really never fell.
    c.font = `italic bold 24px ${script}`; c.fillStyle = P.enemyRedDark;
    c.fillText('No deaths', 0, 185);
    pull(c, -93, 177, 34, 2.7, P.scarfRed); pull(c, 62, 177, 34, 2.7, P.scarfRed);
  } else if (won && deaths !== undefined) {
    c.font = `bold 22px ${type}`; c.fillStyle = P.enemyRedDark;
    c.fillText(deathsLabel(deaths), 0, 182, 350);
  }
  c.restore(); c.restore();
  hint(c, w, h, 1, touch);
}

/** Rows the board shows (the game keeps ten), its design width and row pitch (px before its scale). */
export const BOARD_ROWS = 10, BOARD_W = 350, ROW_H = 21;
const BOARD_TITLE = 'Your clears', NEW_BEST = 'New best', THIS_RUN = 'this run';
const BOARD_HEAD = ['#', 'Time', 'Kills', 'Deaths', 'Date'] as const;
/** The columns' centres (design px from the board's centre). */
const COL = [-148, -72, 8, 78, 148] as const;
const THIS_RUN_FONT = `italic bold 17px ${script}`;
const ROW_FONT = `bold 17px ${type}`, HEAD_FONT = `italic 14px ${type}`, BOARD_TITLE_FONT = `italic bold 24px ${script}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** The board's height (design px) for `rows` entries, with this run's own line beneath when `extra`. */
export function boardHeight(rows: number, extra: boolean) { return 58 + rows * ROW_H + (extra ? 34 : 0); }
/** Its rows' text is never drawn smaller than this (CSS px); the compact board shows at most this many rows. */
export const MIN_ROW_PX = 10, COMPACT_ROWS = 5;
const ROW_PX = 17, MIN_CARD = 0.42;
/** Whether this run needs its own line beneath `rows` shown entries (unranked, or placed below them). */
const extraLine = (run: RunView, rows: number) => !!run.result && (run.rank == null || run.rank > rows);
/** How the board fits: its rows (all, or the compact top five when all would print too small), its scale and height,
 *  and the card's scale when they stack. Row text stays at least MIN_ROW_PX. */
export function boardLayout(w: number, room: number, tall: number, cardScale: number, side: boolean, entries: number, run: RunView) {
  const minS = MIN_ROW_PX / ROW_PX + 1e-3;
  const tryRows = (rows: number) => {
    const h = boardHeight(rows, extraLine(run, rows));
    if (side) {
      // Its column: 36 % of the width, or up to half when that's what keeps the rows readable (the card, centred at 31 %
      // and at most 60 % wide, still clears it).
      const tall = (room - 20) / h, s = Math.min(1.55, (w * 0.36) / BOARD_W, tall);
      return { rows, h, s: s >= minS ? s : Math.min(1.55, (w * 0.5) / BOARD_W, tall), cardScale,
        ok: Math.min(1.55, (w * 0.5) / BOARD_W, tall) >= minS };
    }
    // Stacked: one scale for both when the rows read at it; else the board keeps readable rows and the card gives way.
    const shared = Math.min(cardScale, room / (tall + 12 + h));
    if (shared >= minS) return { rows, h, s: shared, cardScale: shared, ok: true };
    const s = Math.min(minS, (w - 16) / BOARD_W), card = Math.min(cardScale, (room - s * h) / (tall + 12));
    return { rows, h, s, cardScale: card, ok: card >= MIN_CARD && s >= minS };
  };
  // All the rows when they read; else the compact board, five rows and fewer until they do — down to this run's own
  // line alone (with its rank, or "this run").
  const all = Math.min(entries, BOARD_ROWS);
  let best = tryRows(all);
  for (let rows = Math.min(all - 1, COMPACT_ROWS); rows >= 0 && !best.ok; rows--) best = tryRows(rows);
  return best;
}
/** A clear time as m:ss.s. */
export function clearTime(seconds: number) {
  const tenths = Math.round(seconds * 10), m = Math.floor(tenths / 600), sec = (tenths % 600) / 10;
  return `${m}:${sec < 10 ? '0' : ''}${sec.toFixed(1)}`;
}
/** A short date ("Dec 20"). */
export function shortDate(at: number) { const d = new Date(at); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; }
const count = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
/** The cells of each row, made once per board (not per frame): the game builds a new board when it changes. */
let cellsFor: readonly RunResult[] | null = null, cellsRun: RunResult | undefined, cells: string[][] = [], runCells: string[] = [];
function rowCells(r: RunResult, rank: string) { return [rank, clearTime(r.time), count(r.kills), String(r.deaths ?? 0), shortDate(r.at)]; }

/** The local leaderboard, centred at (x, top) at `s`: its title (with "New best" for a first place), a header, the rows
 *  (this run's highlighted), and this run's own line beneath when it didn't place. */
function leaderboard(c: Ctx, x: number, top: number, s: number, board: readonly RunResult[], rows: number, run: RunView) {
  if (cellsFor !== board || cellsRun !== run.result) {
    cellsFor = board; cellsRun = run.result;
    cells = board.slice(0, BOARD_ROWS).map((r, i) => rowCells(r, String(i + 1)));
    runCells = run.result ? rowCells(run.result, run.rank == null ? '—' : String(run.rank)) : [];
  }
  const mine = run.rank ?? 0;
  c.save(); c.translate(x, top); c.scale(s, s); c.textAlign = 'center';
  c.fillStyle = P.ink; c.font = BOARD_TITLE_FONT; c.fillText(BOARD_TITLE, mine === 1 ? -44 : 0, 22);
  if (mine === 1) {
    // A quiet seal of red ink beside the title: the best clear on this browser.
    c.font = `italic bold 19px ${script}`; c.fillStyle = P.enemyRedDark; c.fillText(NEW_BEST, 82, 22);
    pull(c, 46, 29, 74, 2.2, P.scarfRed);
  }
  c.globalAlpha = 0.62; c.fillStyle = P.ink; c.font = HEAD_FONT;
  for (let k = 0; k < 5; k++) c.fillText(BOARD_HEAD[k], COL[k], 48);
  c.globalAlpha = 1; pull(c, -BOARD_W / 2, 54, BOARD_W, 2, P.ink);
  c.font = ROW_FONT;
  for (let i = 0; i < rows; i++) {
    const y = 58 + (i + 1) * ROW_H - 5;
    if (i + 1 === mine) {
      c.save(); c.globalAlpha = 0.28; pull(c, -BOARD_W / 2 - 6, y - 7, BOARD_W + 12, 17, P.scarfRed); c.restore();
      c.fillStyle = P.enemyRedDark;
    } else { c.fillStyle = P.ink; c.globalAlpha = 0.86; }
    for (let k = 0; k < 5; k++) c.fillText(cells[i][k], COL[k], y);
    c.globalAlpha = 1;
  }
  if (runCells.length && extraLine(run, rows)) {
    // This run beneath the shown rows: unranked ("this run"), or placed below a compact board (its own rank).
    const y = 58 + rows * ROW_H + 28;
    c.globalAlpha = 0.45; pull(c, -BOARD_W / 2 + 40, y - 21, BOARD_W - 80, 1.4, P.ink); c.globalAlpha = 1;
    c.fillStyle = P.enemyRedDark;
    for (let k = 1; k < 5; k++) c.fillText(runCells[k], COL[k], y);
    // The label at the rows' own base size (ROW_PX), so the layout's 10 px floor holds for it too.
    if (run.rank == null) { c.font = THIS_RUN_FONT; c.fillText(THIS_RUN, COL[0] - 4, y); }
    else c.fillText(runCells[0], COL[0], y);
  }
  c.restore();
}

const COMING = 'the rest of the mountain is coming';
const TITLE_FONT = `italic bold 65px ${script}`, CHAPTER_FONT = `italic bold 52px ${script}`;
const AWAITS_FONT = `italic bold 21px ${script}`;
const awaitsLabel: string[] = [], awaitsNameLabel: string[] = [], awaitsWide: number[] = [];
/** The one-line next-boss label's natural width in AWAITS_FONT, measured once per boss. */
function awaitsWidth(c: Ctx, bosses: number) {
  if (awaitsWide[bosses] === undefined) {
    c.save(); c.font = AWAITS_FONT; awaitsWide[bosses] = c.measureText(awaits(bosses)).width; c.restore();
  }
  return awaitsWide[bosses];
}
/** "The <next boss> awaits" (made once per boss). */
function awaitsName(bosses: number) {
  const next = BOSS_ORDER[Math.max(0, Math.min(BOSS_ORDER.length - 1, bosses))];
  return (awaitsNameLabel[bosses] ??= `${BOSS_NAMES[next]} awaits —`);
}
/** "The <next boss> awaits — the rest of the mountain is coming" (made once per boss). */
function awaits(bosses: number) {
  return (awaitsLabel[bosses] ??= `${awaitsName(bosses)} ${COMING}`);
}

/** Below the share link, independent of the height of the printed score. */
function hint(c: Ctx, w: number, h: number, alpha: number, touch: boolean) {
  if (alpha <= 0) return;
  c.save(); c.globalAlpha = alpha; c.textAlign = 'center';
  c.translate(w / 2, h * 0.92);
  const s = Math.min(1.25, w / 325, h / 370); c.scale(s, s);
  c.shadowColor = P.paper; c.shadowBlur = 10 * s;
  c.fillStyle = P.ink; c.font = `bold 18px ${type}`;
  c.fillText(touch ? 'Tap to play again' : 'R   /   Space   /   Click    ·    Play again', 0, 3, 300);
  c.shadowBlur = 0; pull(c, -95, 14, 211, 2.7, P.scarfRed); c.restore();
}
