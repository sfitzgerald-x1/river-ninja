import { ABILITY_ORDER, BOSS_NAMES, BOSS_ORDER, type AbilityId, type AbilityView, type GameEvents, type HudView, type RunResult, type RunView } from '../core/contract';
import { PALETTE as P } from '../core/palette';
import { clamp } from '../core/math';
import { streak } from './still';
import { dye, seal, summit } from './crest';
import { clock, deathsLabel } from './runFormat';
import { victory } from './victory';
export { clock, deathsLabel, clearTime, shortDate } from './runFormat';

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
function pull(c: Ctx, x: number, y: number, w: number, h: number, color: string) {
  c.save(); c.translate(x, y); streak(c, w, h, color, 730); c.restore();
}

function heading(c: Ctx, text: string, x: number, y: number, color: string) {
  c.fillStyle = color; c.font = `bold 14px ${type}`; c.letterSpacing = '2.5px';
  c.fillText(text, x, y); c.letterSpacing = '0px';
}

/** Writes every line of the signs once where nobody sees it: the first use of a font costs 7 to 20 ms, and it fell on the picture in which a boss engages. */
export function readyFonts() {
  const c = globalThis.document?.createElement?.('canvas').getContext('2d');
  if (!c) return;
  for (const name of Object.values(BOSS_NAMES)) { c.font = `italic bold 39px ${script}`; c.fillText(name, 0, 40, 294); }
  for (const id of ABILITY_ORDER) { c.font = `italic bold 37px ${script}`; c.fillText(powers[id][1], 0, 40, 294); }
  c.font = `bold 14px ${type}`; c.fillText('BOSS NEW ABILITY', 0, 40);
  c.font = `bold 17px ${type}`;
  for (const line of instructions) { c.strokeText(line, 0, 40); c.fillText(line, 0, 40); }
  c.font = 'italic 52px Georgia, serif'; c.strokeText('Aa', 0, 40); c.fillText('Aa', 0, 40); // (the line under a name in the entrances)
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
  const timer = active > 0 ? clamp(active / (phase ? 10 : 5), 0, 1) : refill; // (at most 10 s invisible, 5 s of berserk)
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

export function results(c: Ctx, w: number, h: number, run: RunView, age = Infinity, best = 0, touch = false) {
  const score: RunResult | RunView = run.result ?? run, won = run.state === 'won';
  // The run's deaths: the finished result's, else the live view's. A victory with no count is a deathless one: until
  // run resume, a death ends the run.
  const deaths = score.deaths ?? run.deaths ?? (won ? 0 : undefined);
  if (won && !(run.result?.completed && score.bosses < BOSS_ORDER.length)) {
    victory(c, w, h, run, best, touch, age);
    return;
  }
  // Fallen and chapter finishes retain the stacked pair of links.
  const room = Math.max(1, h * 0.84 - (w < 460 ? 150 : 112));
  if (!won) return hint(c, w, h, fallen(c, w, h, room, { time: score.time, kills: score.kills, bosses: score.bosses, deaths }, age, best), touch);
  // A chapter: a journey run that finished at the first closed arena, every boss before it beaten (fewer than all).
  let scale = Math.min(1.55, w / 385, room / 486);
  const wrap = awaitsWidth(c, score.bosses) > (w * 0.9) / scale;
  if (wrap) scale = Math.min(1.55, w / 385, room / 512);
  c.save(); c.globalAlpha = 0.925; c.fillStyle = P.paper; c.fillRect(0, 0, w, h); c.globalAlpha = 1;
  c.textAlign = 'center'; c.save(); c.translate(w / 2, room / 2); c.scale(scale, scale);
  summit(c, 0, -115, 1.05, true);
  c.fillStyle = P.ink; c.font = CHAPTER_FONT;
  c.fillText('To be continued', 0, 34, 360);
  pull(c, -146, 45, 306, 4, P.scarfRed);
  c.font = `bold 45px ${type}`; c.fillText(clock(score.time, true), 0, 102, 335);
  c.font = `bold 22px ${type}`;
  c.fillText(`${score.kills} ${score.kills === 1 ? 'kill' : 'kills'}   ·   ${score.bosses}/4 bosses defeated` + bestLabel(best), 0, 142, 350);
  c.font = AWAITS_FONT; c.fillStyle = P.ink;
  if (wrap) {
    c.fillText(awaitsName(score.bosses), 0, 178, 360);
    c.fillText(COMING, 0, 204, 360);
    c.translate(0, 60);
  } else {
    c.fillText(awaits(score.bosses), 0, 178);
    c.translate(0, 34);
  }
  if (deaths === 0) {
    // The flourish is earned: only a run that really never fell.
    c.font = `italic bold 24px ${script}`; c.fillStyle = P.enemyRedDark;
    c.fillText('No deaths', 0, 185);
    pull(c, -93, 177, 34, 2.7, P.scarfRed); pull(c, 62, 177, 34, 2.7, P.scarfRed);
  } else if (deaths !== undefined) {
    c.font = `bold 22px ${type}`; c.fillStyle = P.enemyRedDark;
    c.fillText(deathsLabel(deaths), 0, 182, 350);
  }
  c.restore(); c.restore();
  hint(c, w, h, 1, touch);
}

const COMING = 'the rest of the mountain is coming';
const CHAPTER_FONT = `italic bold 52px ${script}`;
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
